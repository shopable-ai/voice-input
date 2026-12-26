"""Isolated fixture checks. These tests make no ADB calls."""

import asyncio
from hashlib import sha256
import json
import unittest
from unittest.mock import AsyncMock
from uuid import uuid4

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

from android import Android, CheckFailed
from journal import Snapshot, reconcile, retry_reservation
from replay import Plan, Replay
from telemetry import only, parse_log


async def begin(endpoint, signal=(400).to_bytes(2, "little", signed=True) * 960):
    socket = await connect(endpoint)
    id_ = str(uuid4())
    await socket.send(json.dumps(dict(wav_name=id_, mode="online", is_speaking=True,
        wav_format="pcm", audio_fs=16000, chunk_size=[5, 10, 5], chunk_interval=10)))
    await socket.send(signal)
    return socket, id_


class ReplayTest(unittest.IsolatedAsyncioTestCase):
    async def test_delayed_terminal_and_independent_second_attempt(self):
        fixture = Replay()
        gate = asyncio.Event()
        fixture.plans.extend((Plan("old", delay=0.08, gate=gate), Plan("same", duplicate_final=True)))
        async with fixture.listener() as listener:
            endpoint = f"ws://127.0.0.1:{listener.sockets[0].getsockname()[1]}/"
            old, _ = await begin(endpoint)
            await old.send('{"is_speaking":false}')
            await old.close()
            new, id_ = await begin(endpoint)
            await new.send('{"is_speaking":false}')
            replies = [json.loads(await new.recv()), json.loads(await new.recv())]
            self.assertEqual(replies[0], replies[1])
            self.assertEqual(replies[0]["wav_name"], id_)
            self.assertEqual(replies[0]["text"], "same")
            await new.close()
            gate.set()
        first, second = fixture.attempts
        self.assertLess(second.first_pcm_ns, first.final_at_ns)
        self.assertEqual(first.final_sent, 0)
        self.assertEqual(second.final_sent, 2)
        self.assertEqual(second.first_pcm_samples, 960)
        self.assertEqual(first.pcm_hash, second.pcm_hash)
        self.assertEqual(fixture.invalid, 0)

    async def test_transport_close_and_1013(self):
        fixture = Replay()
        fixture.plans.extend((Plan(close_code=1011, close_during_pcm=True), Plan(close_code=1013)))
        async with fixture.listener() as listener:
            endpoint = f"ws://127.0.0.1:{listener.sockets[0].getsockname()[1]}/"
            for code in (1011, 1013):
                socket, _ = await begin(endpoint)
                if code == 1013:
                    await socket.send('{"is_speaking":false}')
                with self.assertRaises(ConnectionClosed) as ctx:
                    await socket.recv()
                self.assertEqual(ctx.exception.rcvd.code, code)
        self.assertIsNone(fixture.attempts[0].stop_ns)
        self.assertIsNotNone(fixture.attempts[1].stop_ns)


class AndroidGuardTest(unittest.IsolatedAsyncioTestCase):
    async def test_existing_reverse_mapping_is_untouched(self):
        android = Android("unused", "unused")
        android.mappings = AsyncMock(return_value={"tcp:28767": "tcp:42001"})
        android.call = AsyncMock()
        with self.assertRaises(CheckFailed):
            async with android.reverse(42002):
                self.fail("should not map over a preexisting reverse")
        android.call.assert_not_awaited()

    async def test_only_the_owned_reverse_mapping_is_removed(self):
        android = Android("unused", "unused")
        original = {"tcp:18767": "tcp:40001"}
        mapped = {**original, "tcp:28767": "tcp:42002"}
        replaced = {**original, "tcp:28767": "tcp:42003"}
        for current, removal in ((mapped, True), (replaced, False)):
            android.mappings = AsyncMock(side_effect=(original, mapped, current))
            android.call = AsyncMock()
            async with android.reverse(42002):
                pass
            self.assertEqual(android.call.await_args_list[0].args, ("reverse", "--no-rebind", "tcp:28767", "tcp:42002"))
            self.assertEqual(android.call.await_count, 2 if removal else 1)
            if removal:
                self.assertEqual(android.call.await_args_list[-1].args, ("reverse", "--remove", "tcp:28767"))


class EvidenceTest(unittest.TestCase):
    def test_retry_requires_new_tail_position_and_preserves_audio(self):
        saved = dict(id="failed", seq=4, status="SKIPPED", state="failed", attempt_id="old",
                     format_intent="h2", bytes=640, audio_hash=sha256(bytes(640)).hexdigest(), sealed_at=90,
                     route_binding="route", expires_at=100)
        later = dict(id="later", seq=5, status="COMMITTED", state=None)
        before = Snapshot(dict(generation=1, revision=7, next_seq=6, body="later text"), [saved, later], {})
        skipped = dict(saved, state=None)
        retry = dict(saved, id="retry", seq=6, status="PENDING", state="recognizing", attempt_id="new")
        running = Snapshot(dict(before.document, next_seq=7), [skipped, later, retry], {})
        self.assertEqual(retry_reservation(before, running, saved, "new"), retry)

        invalid_rows = {
            "old ID reused": [dict(retry, id="failed", seq=4), later],
            "duplicate reservations": [skipped, later, retry, dict(retry, id="extra", seq=7)],
            "original still recoverable": [saved, later, retry],
            "changed release format": [skipped, later, dict(retry, format_intent="plain")],
        }
        for reason, rows in invalid_rows.items():
            with self.subTest(reason=reason), self.assertRaises(CheckFailed):
                retry_reservation(before, Snapshot(running.document, rows, {}), saved, "new")

    def test_distinct_operations_accept_same_text_at_expected_ranges(self):
        before = Snapshot(dict(generation=1, revision=7, next_seq=4, body="💬"), [], {})
        values = ("\n\n## sample\n", "sample")
        rows = []
        position = 2
        for index, (intent, content) in enumerate(zip(("h2", "plain"), values), 1):
            rows.append(dict(id=str(index), seq=3 + index, status="COMMITTED", kind="APPEND", raw_text="sample",
                             written_format=intent, inserted_text=content, range_start=position,
                             range_end=position + len(content), applied_revision=7 + index,
                             inserted_hash=sha256(content.encode()).hexdigest()))
            position += len(content)
        result = {}
        after = Snapshot(dict(generation=1, revision=9, body="💬" + "".join(values)), rows, {})
        reconcile(before, after, [("1", "h2", "sample"), ("2", "plain", "sample")], result)
        serialized = json.dumps(result)
        self.assertNotIn("sample", serialized)
        self.assertTrue(result["sqlite"]["markdownMatches"])
        rows[-1]["range_end"] += 1
        with self.assertRaises(CheckFailed):
            reconcile(before, after, [("1", "h2", "sample"), ("2", "plain", "sample")], result)

    def test_native_and_react_logcat_only_accept_known_ids(self):
        raw = (
            "1710000000.123456 51 52 D VoiceInputPcm: release id=aa-00 elapsedRealtimeMs=700 samples=640\n"
            "1710000000.124000 51 53 I ReactNativeJS: '[voice-recovery]', "
            "'{\"id\":\"aa-00\",\"event\":\"commit-readback\"}'\n"
            "1710000000.125000 51 53 I ReactNativeJS: '[voice-recovery]', "
            "'{\"id\":\"other\",\"event\":\"completion-requested\"}'\n"
        )
        events = parse_log(raw, {"aa-00"})
        self.assertEqual(len(events), 2)
        self.assertEqual(only(events, "aa-00", "release").epoch_ns, 1710000000123456000)
        self.assertEqual(only(events, "aa-00", "release").samples, 640)
        self.assertEqual(only(events, "aa-00", "commit-readback").line, 1)


if __name__ == "__main__":
    unittest.main()
