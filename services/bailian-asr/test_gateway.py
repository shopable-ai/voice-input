import asyncio
import json
import unittest
from unittest.mock import patch
from uuid import UUID

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from fixture import address, event, local_gateway, mock_bailian, sentence
from gateway import Cloud, DirectConnection, listen
from protocol import ClientError, PCM_LIMIT, Transcript, UpstreamError, check_pcm


START = {"mode": "online", "wav_name": "attempt", "wav_format": "pcm", "audio_fs": 16000,
         "is_speaking": True, "chunk_size": [5, 10, 5], "chunk_interval": 10, "text_mode": "snapshot"}
STOP = '{"is_speaking":false}'
PCM = bytes(range(240)) * 8
TAIL = b"\x10\x00"
ORIGIN = "http://127.0.0.1:8082"


async def recv(socket):
    return await asyncio.wait_for(socket.recv(), 2)


class GatewayTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.pending = asyncio.Queue()
        self.url = await self.server()

    async def server(self, *, compare=False, start_timeout=2, final_timeout=2):
        async def vendor(socket):
            self.pending.put_nowait(socket)
            await socket.wait_closed()

        gateway = await self.enterAsyncContext(local_gateway(vendor, compare_only=compare,
                                              start_timeout=start_timeout, final_timeout=final_timeout))
        server = await self.enterAsyncContext(listen(gateway, 0, [ORIGIN], fixture=True))
        return address(server)

    async def start(self, url=None, *, compare=False, name="attempt"):
        endpoint = (url or self.url) + ("/compare" if compare else "/asr")
        client = await self.enterAsyncContext(connect(endpoint, proxy=None, origin=ORIGIN))
        await client.send(json.dumps({**START, "mode": "compare-06" if compare else "online", "wav_name": name}))
        await client.send(PCM)
        upstream = await asyncio.wait_for(self.pending.get(), 2)
        run = json.loads(await recv(upstream))
        task = run["header"]["task_id"]
        self.assertEqual(UUID(task).version, 4)
        self.assertEqual(run["header"], {"action": "run-task", "task_id": task, "streaming": "duplex"})
        self.assertEqual(run["payload"], {
            "task_group": "audio", "task": "asr", "function": "recognition", "input": {},
            "model": "qwen-audio-3.1-asr-flash-message",
            "parameters": {"sample_rate": 16000, "format": "pcm", "intermediate_result_enabled": True,
                           "disfluency_removal_enabled": compare},
        })
        return client, upstream, task

    async def active(self, *args, **kwargs):
        client, upstream, task = await self.start(*args, **kwargs)
        await upstream.send(event(task, "task-started"))
        self.assertEqual(await recv(upstream), PCM)
        return client, upstream, task

    async def stop(self, client, upstream, task):
        await client.send(TAIL)
        await client.send(STOP)
        self.assertEqual(await recv(upstream), TAIL)
        self.assertEqual(json.loads(await recv(upstream)), {
            "header": {"action": "finish-task", "task_id": task, "streaming": "duplex"}, "payload": {"input": {}},
        })

    async def closed(self, client, code):
        with self.assertRaises(ConnectionClosed) as error:
            await recv(client)
        self.assertEqual(error.exception.rcvd.code, code)

    async def quiet(self, socket):
        with self.assertRaises(TimeoutError):
            await asyncio.wait_for(socket.recv(), 0.025)

    async def test_05_start_barrier_revisions_two_sentences_tail_and_one_final(self):
        client, upstream, task = await self.start()
        await self.quiet(upstream)
        await upstream.send(event(task, "task-started"))
        self.assertEqual(await recv(upstream), PCM)
        await upstream.send(event(task, "result-generated", {"output": {"sentence": {
            "heartbeat": True, "sentence_id": 0, "text": "ignored"}}}))
        await upstream.send(sentence(task, 1, ""))
        base = {"mode": "online", "wav_name": "attempt", "text_mode": "snapshot", "is_final": False}
        for draft in ("白练", "百炼"):
            await upstream.send(sentence(task, 1, draft))
            self.assertEqual(json.loads(await recv(client)), {**base, "text": draft})
        for _ in range(2):
            await upstream.send(sentence(task, 1, "百炼", True))
        await upstream.send(sentence(task, 2, "识别"))
        self.assertEqual(json.loads(await recv(client)), {**base, "text": "百炼识别"})
        await self.quiet(client)
        await self.stop(client, upstream, task)
        await upstream.send(sentence(task, 2, "实时测试。", True))
        self.assertEqual(json.loads(await recv(client)), {**base, "text": "百炼实时测试。"})
        await self.quiet(client)
        await upstream.send(event(task, "task-finished", {"output": {}, "usage": {"total_tokens": 11}}))
        self.assertEqual(json.loads(await recv(client)), {**base, "text": "百炼实时测试。", "is_final": True,
                                                          "through_samples": 961})
        await self.closed(client, 1000)
        await self.closed(upstream, 1000)

    async def test_06_only_explicit_comparison_is_accepted_and_no_snapshot_is_writable(self):
        url = await self.server(compare=True)
        for path in ("/", "/asr", "/compare?mode=online"):
            with self.assertRaises(InvalidStatus) as denied:
                await connect(url + path, proxy=None)
            self.assertEqual(denied.exception.response.status_code, 404)
        async with connect(url + "/compare", proxy=None) as client:
            await client.send(json.dumps(START))
            await self.closed(client, 1008)
        self.assertTrue(self.pending.empty())
        client, upstream, task = await self.active(url, compare=True)
        base = {"mode": "compare-06", "wav_name": "attempt", "direct_write": False}
        await upstream.send(sentence(task, 1, "嗯，百炼"))
        self.assertEqual(json.loads(await recv(client)), {**base, "event": "preview", "comparison_text": "嗯，百炼"})
        await self.stop(client, upstream, task)
        await upstream.send(sentence(task, 1, "百炼", True))
        self.assertEqual(json.loads(await recv(client)), {**base, "event": "preview", "comparison_text": "百炼"})
        await upstream.send(event(task, "task-finished"))
        self.assertEqual(json.loads(await recv(client)), {**base, "event": "complete", "comparison_text": "百炼",
                                                          "through_samples": 961})
        await self.closed(client, 1000)

    async def test_invalid_start_no_audio_bad_pcm_or_switch_injection_never_dials(self):
        for replacement in ({"mode": "compare-06"}, {"disfluency_removal_enabled": True},
                            {"audio_fs": 8000}, {"wav_name": " "}, {"text_mode": "delta"}):
            async with connect(self.url + "/", proxy=None) as client:
                await client.send(json.dumps({**START, **replacement}))
                await self.closed(client, 1008)
        for frame in (STOP, b"", b"x", bytes(1922)):
            async with connect(self.url + "/", proxy=None) as client:
                await client.send(json.dumps(START))
                await client.send(frame)
                await self.closed(client, 1008)
        self.assertTrue(self.pending.empty())

    async def test_untrusted_origin_and_unknown_paths(self):
        for path, origin, status in (("/asr", "https://untrusted.test", 403), ("/compare", ORIGIN, 404),
                                     ("/asr?polish=1", ORIGIN, 404)):
            with self.assertRaises(InvalidStatus) as denied:
                await connect(self.url + path, proxy=None, origin=origin)
            self.assertEqual(denied.exception.response.status_code, status)
        self.assertTrue(self.pending.empty())

    async def test_bad_tail_or_stop_does_not_finish(self):
        for frame in (b"odd", bytes(1922), b"", "{", '{"is_speaking":0}', '{"is_speaking":false,"cancel":true}'):
            client, upstream, _ = await self.active()
            await client.send(frame)
            await self.closed(client, 1008)
            await self.closed(upstream, 1011)

    async def test_message_after_stop_aborts_before_final(self):
        for extra in (STOP, TAIL):
            client, upstream, task = await self.active()
            await self.stop(client, upstream, task)
            await client.send(extra)
            await self.closed(client, 1008)

    async def test_cancellation_during_start_and_after_preview_closes_without_finish(self):
        client, upstream, _ = await self.start()
        await client.close()
        # websockets uses 1011 for exceptional exits, including cancellation.
        await self.closed(upstream, 1011)
        client, upstream, task = await self.active()
        await upstream.send(sentence(task, 1, "临时"))
        self.assertFalse(json.loads(await recv(client))["is_final"])
        await client.close()
        await self.closed(upstream, 1011)

    async def test_early_terminal_despite_stable_sentence_fails(self):
        client, upstream, task = await self.active()
        await upstream.send(sentence(task, 1, "不能写", True))
        self.assertFalse(json.loads(await recv(client))["is_final"])
        await upstream.send(event(task, "task-finished"))
        await self.closed(client, 1011)

    async def test_wrong_start_event_or_identity_never_releases_audio(self):
        for kind in ("task-started", "task-failed", "task-finished", "result-generated"):
            client, upstream, task = await self.start()
            await upstream.send(event("other" if kind == "task-started" else task, kind))
            await self.closed(client, 1011)
            await self.closed(upstream, 1011)

    async def test_wrong_task_failure_bad_json_and_premature_disconnect(self):
        for kind in ("task-failed", "task-started", "task-finished", "result-generated", "malformed", "close"):
            with self.subTest(kind=kind):
                client, upstream, task = await self.active()
                await self.stop(client, upstream, task)
                await upstream.send(sentence(task, 1, "不能写", True))
                self.assertFalse(json.loads(await recv(client))["is_final"])
                if kind == "close":
                    await upstream.close()
                elif kind == "malformed":
                    await upstream.send("[]")
                else:
                    await upstream.send(event("other" if kind == "task-finished" else task, kind))
                await self.closed(client, 1011)
        self.assertTrue(self.pending.empty())

    async def test_silence_empty_partial_missing_or_conflicting_sentence_fails(self):
        for case in ("silence", "empty", "partial", "gap", "conflict"):
            with self.subTest(case=case):
                client, upstream, task = await self.active()
                await self.stop(client, upstream, task)
                if case == "empty":
                    await upstream.send(sentence(task, 1, " \n", True))
                else:
                    if case != "silence":
                        await upstream.send(sentence(task, 2 if case == "gap" else 1, "临时", case != "partial"))
                        self.assertFalse(json.loads(await recv(client))["is_final"])
                    if case == "conflict":
                        await upstream.send(sentence(task, 1, "变化", True))
                    else:
                        await upstream.send(event(task, "task-finished"))
                await self.closed(client, 1011)

    async def test_start_and_finish_timeouts_do_not_retry(self):
        url = await self.server(start_timeout=0.1, final_timeout=0.1)
        client, upstream, _ = await self.start(url)
        await self.closed(client, 1011)
        await self.closed(upstream, 1011)
        client, upstream, task = await self.active(url)
        await self.stop(client, upstream, task)
        await upstream.send(sentence(task, 1, "稳定", True))
        self.assertFalse(json.loads(await recv(client))["is_final"])
        await self.closed(client, 1011)
        self.assertTrue(self.pending.empty())

    async def test_concurrent_recordings_have_independent_task_and_utterance_ids(self):
        one = await self.active(name="first")
        two = await self.active(name="second")
        self.assertNotEqual(one[2], two[2])
        for (client, upstream, task), name in ((two, "second"), (one, "first")):
            await self.stop(client, upstream, task)
            await upstream.send(sentence(task, 1, name, True))
            await upstream.send(event(task, "task-finished"))
            for final in (False, True):
                reply = json.loads(await recv(client))
                self.assertEqual((reply["wav_name"], reply["text"], reply["is_final"]), (name, name, final))

    async def test_ego_fixture_live_correction_before_stop(self):
        async def vendor(socket):
            await mock_bailian(socket, delay=0.01)

        async with local_gateway(vendor) as gateway, listen(gateway, 0, [ORIGIN], fixture=True) as server:
            async with connect(address(server) + "/", proxy=None, origin=ORIGIN) as client:
                await client.send(json.dumps(START))
                await client.send(PCM)
                for expected in ("白练", "百炼"):
                    preview = json.loads(await recv(client))
                    self.assertEqual((preview["text"], preview["is_final"]), (expected, False))
                await self.quiet(client)
                await client.send(TAIL)
                await client.send(STOP)
                replies = [json.loads(raw) async for raw in client]
                self.assertEqual([r["is_final"] for r in replies], [False, True])
                self.assertEqual(replies[-1]["text"], "百炼，嗯，实时测试。")
                self.assertEqual(replies[-1]["through_samples"], 961)


class ProtocolTest(unittest.TestCase):
    def test_regions_header_and_host_validation_without_network(self):
        for region in ("cn-beijing", "ap-southeast-1"):
            cloud = Cloud(region, "ws-fixture", "fixture-key")
            self.assertNotIn("fixture-key", repr(cloud))
            with patch("gateway.DirectConnection") as dial:
                cloud.dial()
                self.assertEqual(dial.call_args.args, (f"wss://ws-fixture.{region}.maas.aliyuncs.com/api-ws/v1/inference",))
                self.assertEqual(dial.call_args.kwargs["additional_headers"], {"Authorization": "Bearer fixture-key"})
                self.assertIsNone(dial.call_args.kwargs["proxy"])
            error = RuntimeError("redirect refused")
            self.assertIs(DirectConnection.process_redirect(None, error), error)
        for workspace in ("", "bad.test", "user@host", "host/path"):
            with self.assertRaises(ValueError):
                Cloud("cn-beijing", workspace, "fixture-key")

    def test_65_second_boundary(self):
        check_pcm(TAIL, PCM_LIMIT - 2)
        with self.assertRaises(ClientError):
            check_pcm(TAIL, PCM_LIMIT)

    def test_bad_sentence_fields_or_oversize_utf16(self):
        valid = {"sentence_id": 1, "text": "好", "sentence_end": False}
        for bad in ({"sentence_id": True}, {"sentence_id": 0}, {"sentence_end": 1}, {"text": None},
                    {"text": "🚀" * 50001}, {"heartbeat": True}):
            with self.assertRaises(UpstreamError):
                Transcript().update({"output": {"sentence": {**valid, **bad}}})


if __name__ == "__main__":
    unittest.main()
