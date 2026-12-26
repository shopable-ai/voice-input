import asyncio
from contextlib import asynccontextmanager, redirect_stderr
import gzip
import io
import json
import os
import socket
import struct
import unittest
from unittest.mock import patch
from uuid import UUID

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, InvalidStatus

import doubao
import fixture
import gateway


ORIGIN = "http://127.0.0.1:18672"
START = {"mode": "online", "wav_name": "local-attempt", "is_speaking": True, "text_mode": "snapshot",
         "audio_fs": 16000, "wav_format": "pcm", "chunk_size": [5, 10, 5], "chunk_interval": 10}
STOP = '{"is_speaking":false}'
PCM = bytes(range(240)) * 8


def plain(flag, data):
    body = json.dumps(data).encode()
    return struct.pack(">BBBBI", 0x11, flag, 0x10, 0, len(body)) + body


class WireTest(unittest.TestCase):
    def test_handshake_and_configuration(self):
        self.assertEqual(doubao.ENDPOINT, "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async")
        fields = doubao.headers("fixture-only")
        self.assertEqual(fields["X-Api-Resource-Id"], "volc.seedasr.sauc.duration")
        self.assertEqual(fields["X-Api-Key"], "fixture-only")
        self.assertEqual(fields["X-Api-Sequence"], "-1")
        self.assertEqual(UUID(fields["X-Api-Request-Id"]).version, 4)
        self.assertEqual(UUID(fields["X-Api-Connect-Id"]).version, 4)
        self.assertNotEqual(fields, doubao.headers("fixture-only"))
        for ddc in (True, False):
            header, data = fixture.unpack(doubao.start_frame(ddc))
            self.assertEqual(header, bytes.fromhex("11 10 11 00"))
            self.assertNotIn(START["wav_name"].encode(), data)
            config = json.loads(data)
            self.assertEqual(config["audio"], {"format": "pcm", "codec": "raw", "rate": 16000,
                                               "bits": 16, "channel": 1})
            self.assertEqual(config["request"], {"model_name": "bigmodel", "result_type": "full",
                                                 "enable_nonstream": True, "enable_ddc": ddc,
                                                 "show_utterances": True})

    def test_no_cloud_by_default(self):
        with patch.object(os, "environ", {}), redirect_stderr(io.StringIO()), \
                patch.object(gateway, "upstream_connection") as dial:
            for argv in (["gateway.py"], ["gateway.py", "--cl"], ["gateway.py", "--cloud"]):
                with patch("sys.argv", argv), self.assertRaises(SystemExit) as error:
                    gateway.main()
                self.assertEqual(error.exception.code, 2)
            dial.assert_not_called()

    def test_unsequenced_full_snapshots_and_duration_rounding(self):
        transcript = doubao.Transcript()
        self.assertFalse(transcript.accept(plain(0x90, {"result": [{"text": "旧"}]})).last)
        for duration in (60, 61):
            result = transcript.accept(plain(0x92, {"result": {"text": "新"}, "is_last_package": True,
                                                   "audio_info": {"duration": duration}}))
            result.check_tail(961)
            self.assertEqual(result.text, "新")
            with self.assertRaises(doubao.ProtocolError):
                result.check_tail(None)
            with self.assertRaises(doubao.ProtocolError):
                result.check_tail(1280)

    def test_sequence_replay_and_conflicting_flags_fail(self):
        for seq in (1, 2, -2, 0):
            transcript = doubao.Transcript()
            transcript.accept(fixture.response(2, {}))
            with self.assertRaises(doubao.ProtocolError):
                transcript.accept(fixture.response(seq, {"result": {"text": "stale"}}))
        last = fixture.response(-3, {"result": {"text": "text"}})
        for packet in (last[:4] + struct.pack(">i", 3) + last[8:], b"\x11\x91" + last[2:]):
            with self.assertRaises(doubao.ProtocolError):
                doubao.Transcript().accept(packet)

    def test_documented_success_and_error_codes(self):
        text = {"text": "对照"}
        for code in (0, 20000000):
            good = fixture.response(-2, {"result": text, "code": code})
            self.assertEqual(doubao.Transcript().accept(good).text, "对照")
        for code in (False, 45000001, 45000002, 45000081, 55000031):
            with self.assertRaises(doubao.ProtocolError):
                doubao.Transcript().accept(fixture.response(-2, {"result": text, "code": code}))

    def test_malformed_or_oversized_results_never_finalize(self):
        correct = fixture.snapshot(-4, "ok", 960, True)
        bomb = gzip.compress(b" " * doubao.JSON_LIMIT + b"{}")
        packets = ["{}", b"", correct[:7], correct[:-1], correct + b"x", bytes([0x21]) + correct[1:],
                   b"\x11\x94" + correct[2:], correct[:2] + b"\x01" + correct[3:],
                   correct[:12] + b"!" * (len(correct) - 12),
                   correct[:8] + struct.pack(">I", len(bomb)) + bomb,
                   fixture.snapshot(-4, "ok", 960, False), fixture.snapshot(-4, "😃" * 50_001, 960, True)]
        for data in ({}, {"code": 1}, {"result": [{}, {}]}, {"result": {"text": None}},
                     {"result": {"text": "bad"}, "is_last_package": False},
                     {"result": {"text": "bad"}, "error": "unexpected"},
                     {"result": {"text": "bad"}, "audio_info": {"duration": None}},
                     {"result": {"text": "bad"}, "audio_info": {"duration": True}}):
            packets.append(plain(0x92, data))
        for i, packet in enumerate(packets):
            with self.subTest(i=i), self.assertRaises(doubao.ProtocolError):
                doubao.Transcript().accept(packet)


class BridgeTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        # Keep every integration test local even if the gateway defaults change.
        original = socket.socket.connect

        def local_only(sock, address):
            self.assertEqual(address[0], "127.0.0.1")
            return original(sock, address)

        self.enterContext(patch.object(socket.socket, "connect", local_only))

    @asynccontextmanager
    async def gateway_url(self, handler=None, *, scenario="normal", pace=0):
        if handler is None:
            async def handler(ws):
                await fixture.mock_vendor(ws, scenario)
        async with fixture.local_upstream(handler) as dial:
            app = gateway.Gateway(dial, pace=pace, final_timeout=0.18)
            async with gateway.listener(app, 0, [ORIGIN], fixture=True) as server:
                port = server.sockets[0].getsockname()[1]
                yield f"ws://127.0.0.1:{port}/asr"

    @asynccontextmanager
    async def session(self, handler=None, *, scenario="normal", legacy=False, pace=0):
        async with self.gateway_url(handler, scenario=scenario, pace=pace) as url:
            async with connect(url, origin=ORIGIN, proxy=None) as client:
                message = dict(START)
                if legacy:
                    del message["text_mode"]
                await client.send(json.dumps(message))
                yield client

    async def send_pcm(self, client, count=4):
        for _ in range(count):
            await client.send(PCM)

    async def read(self, client):
        return json.loads(await asyncio.wait_for(client.recv(), 2))

    async def closed(self, client, expected):
        with self.assertRaises(ConnectionClosed):
            await self.read(client)
        self.assertEqual(client.close_code, expected)

    async def test_revisable_fixture_and_one_final(self):
        async with self.session() as client:
            await self.send_pcm(client, 8)
            for expected in ("豆包留式", "豆包流式。"):
                self.assertEqual(await self.read(client), {"mode": "online", "wav_name": "local-attempt",
                                 "text_mode": "snapshot", "text": expected, "is_final": False})
            await client.send(b"tail")
            await client.send(STOP)
            self.assertEqual(await self.read(client), {"mode": "online", "wav_name": "local-attempt",
                             "text_mode": "snapshot", "text": "豆包流式。二遍识别完成。", "is_final": True,
                             "through_samples": 7682})
            await self.closed(client, 1000)

    async def test_actual_pcm_exactly_once_with_short_or_aligned_tail(self):
        async def capture(ws):
            await ws.recv()
            await ws.send(plain(0x90, {}))
            async for frame in ws:
                header, audio = fixture.unpack(frame)
                received.append((header, audio))
                if header[1] == 0x22:
                    await ws.send(plain(0x92, {"result": [{"text": "完整"}]}))
                    return

        for packets in ([b"ab"], [PCM], [PCM, b"tail"], [PCM[:240], PCM[240:], PCM, PCM, PCM[:640]], [PCM] * 10 + [b"ab"]):
            with self.subTest(lengths=list(map(len, packets))):
                received = []
                async with self.session(capture) as client:
                    for packet in packets:
                        await client.send(packet)
                    await client.send(STOP)
                    result = await self.read(client)
                    await self.closed(client, 1000)
                audio = b"".join(packets)
                self.assertEqual(b"".join(part for _, part in received), audio)
                self.assertEqual([h for h, _ in received], [bytes.fromhex("11 20 01 00")] * ((len(audio) - 1) // 6400)
                                 + [bytes.fromhex("11 22 01 00")])
                self.assertEqual(result["through_samples"], len(audio) // 2)
                self.assertTrue(result["is_final"])

    async def test_legacy_gets_final_only_and_empty_never_reuses_preview(self):
        async with self.session(legacy=True) as client:
            await self.send_pcm(client)
            await client.send(STOP)
            self.assertEqual(await self.read(client), {"mode": "online", "wav_name": "local-attempt",
                             "text": fixture.FINAL, "is_final": True, "through_samples": 3840})
        async with self.session(scenario="empty") as client:
            await self.send_pcm(client)
            self.assertEqual((await self.read(client))["text"], fixture.FIRST)
            await client.send(STOP)
            result = await self.read(client)
            self.assertEqual((result["text"], result["is_final"]), ("", True))

    async def test_no_upstream_for_rejected_or_empty_input(self):
        connected = asyncio.Event()

        async def unexpected(ws):
            connected.set()

        async with self.gateway_url(unexpected) as url:
            for target, origin in ((url + "?test", ORIGIN), (url, "https://untrusted.invalid")):
                with self.assertRaises(InvalidStatus):
                    async with connect(target, origin=origin, proxy=None):
                        self.fail("unauthorized upgrade")
            for start in [b"audio", "[]", json.dumps({**START, "wav_format": "wav"}),
                          json.dumps({**START, "text_mode": "delta"})]:
                async with connect(url, proxy=None) as client:
                    await client.send(start)
                    await self.closed(client, 1008)
        async with self.session(unexpected) as client:
            await client.send(STOP)
            self.assertEqual((await self.read(client))["through_samples"], 0)
        for invalid in (b"", b"x", b"x" * 1922, '{"is_speaking":0}', '{"is_speaking":false,"cancel":true}'):
            async with self.session(unexpected) as client:
                await client.send(invalid)
                await self.closed(client, 1008)
        self.assertFalse(connected.is_set())

    async def test_errors_early_short_and_timeout_never_finalize(self):
        for scenario in ("early", "short", "error", "timeout"):
            with self.subTest(scenario=scenario):
                async with self.session(scenario=scenario) as client:
                    await self.send_pcm(client)
                    if scenario != "early":
                        self.assertFalse((await self.read(client))["is_final"])
                        await client.send(STOP)
                    await self.closed(client, 1011)

    async def test_failed_ack_or_disconnect_never_finalize(self):
        async def vendor(ws):
            await ws.recv()
            await ws.send(ack)
            if ack == valid_ack:
                await ws.recv()

        valid_ack = fixture.response(1, {})
        for ack in (valid_ack, fixture.snapshot(-1, "bad", 960, True), b"bad"):
            async with self.session(vendor) as client:
                await self.send_pcm(client)
                await client.send(STOP)
                await self.closed(client, 1011)

    async def test_cancellation_closes_upstream_during_capture_and_after_stop(self):
        async def vendor(ws):
            await ws.recv()
            await ws.send(fixture.response(1, {}))
            async for frame in ws:
                headers.append(frame[:4])
                if frame[1] == 0x22 or not stopped:
                    ready.set()
            finished.set()

        for stopped in (False, True):
            headers, ready, finished = [], asyncio.Event(), asyncio.Event()
            async with self.session(vendor) as client:
                await self.send_pcm(client)
                if stopped:
                    await client.send(STOP)
                await asyncio.wait_for(ready.wait(), 1)
                await client.close()
                await asyncio.wait_for(finished.wait(), 1)
                self.assertEqual(sum(h[1] == 0x22 for h in headers), int(stopped))
                await self.closed(client, 1000)

    async def test_cancel_before_ack_sends_no_audio_and_closes_promptly(self):
        ready, finished = asyncio.Event(), asyncio.Event()
        frames = []

        async def vendor(ws):
            await ws.recv()
            ready.set()
            async for frame in ws:
                frames.append(frame)
            finished.set()

        async with self.session(vendor) as client:
            await self.send_pcm(client)
            await asyncio.wait_for(ready.wait(), 1)
            await client.close()
            await asyncio.wait_for(finished.wait(), 1)
            self.assertFalse(frames)

    async def test_duplicate_stop_and_overflow_do_not_finalize(self):
        async with self.session(scenario="timeout") as client:
            await self.send_pcm(client)
            await self.read(client)
            await client.send(STOP)
            await client.send(STOP)
            await self.closed(client, 1008)
        with patch.object(gateway, "PCM_LIMIT", 7680):
            async with self.session() as client:
                await self.send_pcm(client)
                await self.read(client)
                await client.send(b"xx")
                await self.closed(client, 1008)

    async def test_upstream_redirect_is_never_followed(self):
        visits = []

        def redirect(connection, request):
            visits.append(request.path)
            response = connection.respond(302, "redirect")
            response.headers["Location"] = "/other"
            return response

        async with serve(None, gateway.LOOPBACK, 0, process_request=redirect) as server:
            url = f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}/vendor"
            with self.assertRaises(InvalidStatus):
                async with gateway.upstream_connection(url, "fixture-only"):
                    self.fail("followed vendor redirect")
        self.assertEqual(visits, ["/vendor"])


if __name__ == "__main__":
    unittest.main()
