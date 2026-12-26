"""Route 08 tests. Only synthetic buffers, real loopback sockets and in-process doubles."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import Mock

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from two_pass_models import CHUNK_BYTES, FRAME_BYTES, MODEL_FILES, Final, Fixture, ParaformerPair, load_pair
from two_pass_server import FRAME_LIMIT, MAX_SESSIONS, PCM_LIMIT, TEXT_LIMIT, TwoPassService, listen


START = dict(mode="online", wav_name="attempt", is_speaking=True, wav_format="pcm", audio_fs=16000,
             chunk_size=[5, 10, 5], chunk_interval=10, text_mode="snapshot")
STOP = '{"is_speaking":false}'
ORIGIN = "http://127.0.0.1:8081"
CHUNK = bytes(range(256)) * (CHUNK_BYTES // 256)
TAIL = b"\x02\x80"


class RecordingFixture(Fixture):
    def __init__(self):
        super().__init__("revise")
        self.chunks = []
        self.recordings = []

    def preview(self, pcm, cache, previous):
        self.chunks.append((pcm, cache))
        return super().preview(pcm, cache, previous)

    def finish(self, pcm):
        self.recordings.append(pcm)
        return super().finish(pcm)


async def send_pcm(socket, data):
    for offset in range(0, len(data), FRAME_BYTES):
        await socket.send(data[offset:offset + FRAME_BYTES])


class TransportTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.model = RecordingFixture()
        worker = self.enterContext(ThreadPoolExecutor(max_workers=1))
        self.service = TwoPassService(self.model, worker)
        server = await self.enterAsyncContext(listen(self.service, 0, [ORIGIN]))
        self.url = f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}/asr"

    async def open(self, start=START, *, origin=None):
        socket = await self.enterAsyncContext(connect(self.url, proxy=None, origin=origin))
        if start is not None:
            await socket.send(json.dumps(start))
        return socket

    async def expect_closed(self, socket, code):
        with self.assertRaises(ConnectionClosed):
            await asyncio.wait_for(socket.recv(), 2)
        self.assertEqual(socket.close_code, code)

    async def snapshot(self, socket, text, samples=None, name="attempt", legacy=False):
        message = json.loads(await asyncio.wait_for(socket.recv(), 2))
        expected = dict(mode="online", wav_name=name, text=text, is_final=samples is not None)
        if not legacy:
            expected["text_mode"] = "snapshot"
        if samples is not None:
            expected["through_samples"] = samples
        self.assertEqual(message, expected)
        if samples is not None:
            await self.expect_closed(socket, 1000)

    async def test_revisions_replaced_by_one_complete_decode_including_one_sample_tail(self):
        socket = await self.open(origin=ORIGIN)
        await send_pcm(socket, CHUNK)
        await self.snapshot(socket, "今天测试语候")
        other = CHUNK[::-1]
        await send_pcm(socket, other)
        await self.snapshot(socket, "今天测试语后输入法")
        self.assertEqual(self.model.recordings, [])
        await socket.send(TAIL)
        await socket.send(STOP)
        await self.snapshot(socket, "今天测试语后输入法二遍识别。", 19201)
        self.assertEqual(self.model.recordings, [CHUNK + other + TAIL])
        self.assertEqual([pcm for pcm, _ in self.model.chunks], [CHUNK, other])
        self.assertIs(self.model.chunks[0][1], self.model.chunks[1][1])

    async def test_short_hold_exact_boundary_and_legacy_final_only(self):
        for data in (CHUNK[:640], CHUNK, CHUNK + TAIL):
            socket = await self.open({k: v for k, v in START.items() if k != "text_mode"})
            await send_pcm(socket, data)
            await socket.send(json.dumps({"is_speaking": False, "through_samples": len(data) // 2}))
            await self.snapshot(socket, "今天测试语后输入法二遍识别。", len(data) // 2, legacy=True)
            self.assertEqual(self.model.recordings[-1], data)
        self.assertEqual(self.model.chunks, [])

    async def test_empty_offline_text_never_reuses_preview(self):
        self.model.scenario = "silence"
        socket = await self.open()
        await send_pcm(socket, CHUNK)
        await self.snapshot(socket, "今天测试语候")
        await socket.send(STOP)
        await self.snapshot(socket, "", 9600)

    async def test_reject_text_for_digital_silence(self):
        self.model.finish = Mock(return_value=Final("unexpected", 320))
        socket = await self.open()
        await socket.send(bytes(640))
        await socket.send(STOP)
        await self.expect_closed(socket, 1011)

    async def test_stop_while_preview_in_flight_does_not_lose_queued_tail(self):
        started, resume = threading.Event(), threading.Event()
        self.addCleanup(resume.set)

        def slow_preview(*args):
            started.set()
            resume.wait(3)
            return "obsolete"

        self.model.preview = slow_preview
        socket = await self.open()
        await send_pcm(socket, CHUNK)
        self.assertTrue(await asyncio.to_thread(started.wait, 1))
        await send_pcm(socket, CHUNK + TAIL)
        await socket.send(STOP)
        await (await socket.ping())
        resume.set()
        await self.snapshot(socket, "今天测试语后输入法二遍识别。", 19201)
        self.assertEqual(self.model.recordings, [CHUNK + CHUNK + TAIL])

    async def test_cancel_before_stop_isolated_from_next_recording(self):
        first = await self.open()
        await send_pcm(first, CHUNK)
        await self.snapshot(first, "今天测试语候")
        await first.close()
        second = await self.open(dict(START, wav_name="next"))
        data = CHUNK[::-1]
        await send_pcm(second, data)
        await self.snapshot(second, "今天测试语候", name="next")
        await second.send(STOP)
        await self.snapshot(second, "今天测试语后输入法二遍识别。", 9600, "next")
        self.assertEqual(self.model.recordings, [data])
        self.assertIsNot(self.model.chunks[0][1], self.model.chunks[1][1])

    async def test_invalid_control_frames_and_missing_or_malformed_audio(self):
        for start in (dict(START, mode="2pass"), dict(START, audio_fs=8000), dict(START, wav_name=""),
                      dict(START, is_speaking=1), dict(START, text_mode="delta"), []):
            await self.expect_closed(await self.open(start), 1008)
        for frames in ((STOP,), (b"",), (b"a",), (bytes(1922),), (TAIL, "bad"), (TAIL, "{}"),
                       (TAIL, '{"is_speaking":false,"through_samples":true}'),
                       (TAIL, '{"is_speaking":false,"through_samples":2}'),
                       (TAIL, '{"is_speaking":true,"is_speaking":false}'),
                       (TAIL, '{"is_speaking":false,"cancel":true}')):
            with self.subTest(frames=len(frames)):
                socket = await self.open()
                for frame in frames:
                    await socket.send(frame)
                await self.expect_closed(socket, 1008)
        self.assertEqual(self.model.recordings, [])

    async def test_pcm_limit_accepts_exact_size_and_rejects_one_more_sample(self):
        data = bytes(PCM_LIMIT)
        for extra in (False, True):
            socket = await self.open()
            await send_pcm(socket, data)
            if extra:
                await socket.send(TAIL)
                await self.expect_closed(socket, 1008)
            else:
                await socket.send(STOP)
                await self.snapshot(socket, "", PCM_LIMIT // 2)
        self.assertEqual(self.model.recordings, [data])

    async def test_frame_count_limit_for_tiny_messages(self):
        socket = await self.open()
        for _ in range(FRAME_LIMIT + 1):
            await socket.send(TAIL)
        await self.expect_closed(socket, 1008)
        self.assertEqual(self.model.recordings, [])

    async def test_preview_error_and_malformed_or_failed_offline_never_commit(self):
        self.model.preview = Mock(side_effect=RuntimeError("private"))
        socket = await self.open()
        await send_pcm(socket, CHUNK)
        await self.expect_closed(socket, 1011)
        self.assertEqual(self.model.recordings, [])
        for result in (RuntimeError("private"), None, Final("early", 0), Final("late", 2),
                       Final("bool", True), Final(1, 1), Final("🙂" * (TEXT_LIMIT // 2 + 1), 1)):
            self.model.finish = Mock(side_effect=[result])
            socket = await self.open()
            await socket.send(TAIL)
            await socket.send(STOP)
            await self.expect_closed(socket, 1011)
            self.assertNotIn("private", socket.close_reason)

    async def test_failure_and_short_coverage_after_visible_preview(self):
        for scenario in ("fail", "short"):
            self.model.scenario = scenario
            socket = await self.open()
            await send_pcm(socket, CHUNK)
            await self.snapshot(socket, "今天测试语候")
            await socket.send(TAIL)
            await socket.send(STOP)
            await self.expect_closed(socket, 1011)

    async def block_decode(self):
        started, resume = threading.Event(), threading.Event()
        self.addCleanup(resume.set)

        def decode(pcm):
            started.set()
            resume.wait(3)
            return Final("late", len(pcm) // 2)

        self.model.finish = decode
        socket = await self.open()
        await socket.send(TAIL)
        await socket.send(STOP)
        self.assertTrue(await asyncio.to_thread(started.wait, 1))
        return socket, resume

    async def test_stop_then_extra_pcm_or_duplicate_stop_rejects_pending_decode(self):
        for extra in (STOP, TAIL):
            socket, resume = await self.block_decode()
            await socket.send(extra)
            await self.expect_closed(socket, 1008)
            resume.set()

    async def test_cancel_during_decode_discards_late_text_and_reuses_worker(self):
        socket, resume = await self.block_decode()
        await socket.close()
        await self.expect_closed(socket, 1000)
        self.assertTrue(self.service.inference_lock.locked())
        self.model.finish = Fixture("revise").finish
        second = await self.open()
        await second.send(TAIL)
        await second.send(STOP)
        resume.set()
        await self.snapshot(second, "今天测试语后输入法二遍识别。", 1)

    async def test_idle_and_offline_deadline_close_without_final(self):
        self.service.idle_timeout = self.service.final_timeout = 0.1
        await self.expect_closed(await self.open(), 1011)
        socket, resume = await self.block_decode()
        await self.expect_closed(socket, 1011)
        self.assertTrue(self.service.inference_lock.locked())
        resume.set()

    async def test_admission_origin_and_path(self):
        for url, origin, status in ((self.url, "http://localhost:9999", 403), (self.url + "/x", None, 404)):
            with self.assertRaises(InvalidStatus) as error:
                await connect(url, origin=origin, proxy=None)
            self.assertEqual(error.exception.response.status_code, status)
        for _ in range(MAX_SESSIONS):
            await self.open()
        await self.expect_closed(await self.open(None), 1013)


class ModelTest(unittest.TestCase):
    def test_online_delta_and_offline_input_are_independent(self):
        online, offline = Mock(), Mock()
        pair = ParaformerPair(online, offline)
        cache = {}
        online.generate.return_value = [{"text": "草稿"}]
        self.assertEqual(pair.preview(CHUNK, cache, "前文"), "前文草稿")
        self.assertIs(online.generate.call_args.kwargs["cache"], cache)
        self.assertIs(online.generate.call_args.kwargs["is_final"], False)
        offline.generate.return_value = [{"text": "独立整段"}]
        self.assertEqual(pair.finish(CHUNK + TAIL), Final("独立整段", 9601))
        args = offline.generate.call_args.kwargs
        self.assertEqual(set(args), {"input"})
        self.assertEqual((args["input"] * 32768).astype("<i2").tobytes(), CHUNK + TAIL)
        online.generate.assert_called_once()
        offline.generate.assert_called_once()

    def test_bad_outputs_fail_closed(self):
        offline = Mock()
        for output in ([], None, [{}], [{"text": 1}], [{"text": "a"}, {"text": "b"}],
                       [{"text": "draft", "is_final": False}], [{"text": "draft", "mode": "online"}],
                       [{"text": "bad", "through_samples": 0}],
                       [{"text": "bad", "error": "incomplete"}]):
            offline.generate.return_value = output
            with self.assertRaises(RuntimeError):
                ParaformerPair(None, offline).finish(TAIL)

    def test_missing_same_or_bad_weights_refused_before_funasr_import(self):
        with tempfile.TemporaryDirectory() as tmp:
            first, second = Path(tmp, "online"), Path(tmp, "offline")
            for target in (first, second):
                with self.assertRaises(ValueError):
                    load_pair(first, target, 1)
            for directory in (first, second):
                directory.mkdir()
                for name in MODEL_FILES:
                    (directory / name).touch()
            with self.assertRaisesRegex(ValueError, "weights"):
                load_pair(first, second, 1)
