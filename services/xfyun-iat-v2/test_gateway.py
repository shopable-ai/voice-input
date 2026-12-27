import asyncio
import base64
import json
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, InvalidStatus

from gateway import Credentials, Gateway, Transcript, UpstreamError, request_gate
from probe import run_case


TEST_CREDENTIALS = Credentials("fixture-app", "fixture-key", "fixture-secret")
START = {"mode": "online", "is_speaking": True, "wav_name": "attempt", "audio_fs": 16000,
         "wav_format": "pcm", "chunk_size": [5, 10, 5], "chunk_interval": 10}
STOP = '{"is_speaking":false}'


def event(seq, words, *, status=1, mode="apd", rg=None):
    body = {"sn": seq, "pgs": mode, "ws": [{"cw": [{"w": word}, {"w": "distractor"}]} for word in words]}
    if rg is not None:
        body["rg"] = rg
    return {"header": {"code": 0, "status": status}, "payload": {"result": {"status": status,
            "text": base64.b64encode(json.dumps(body).encode()).decode()}}}


INVALID_TERMINALS = {
    "conflicting words": event(3, ["不应写入"], status=2),
    "conflicting range": event(3, ["晚上"], status=2, mode="rpl", rg=[1, 1]),
    "missing baseline": event(4, ["不应写入"], status=2, mode="rpl", rg=[1, 3]),
    "self replacement": event(4, ["不应写入"], status=2, mode="rpl", rg=[4, 4]),
}


class BridgeTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.requests = []
        self.failures = []
        self.connections = 0
        self.up_closed = asyncio.Event()
        self.scenario = "normal"
        vendor = await serve(self.mock_xfyun, "127.0.0.1", 0)
        self.addAsyncCleanup(self.shutdown, vendor)
        vendor_url = f"ws://127.0.0.1:{vendor.sockets[0].getsockname()[1]}/v1"
        self.probe_gateway = Gateway(TEST_CREDENTIALS)
        self.probe_gateway.dial_xfyun = lambda: connect(vendor_url, proxy=None)
        self.gateway = Gateway(TEST_CREDENTIALS, lambda: connect(vendor_url, proxy=None), pace=0, final_timeout=0.12)
        server = await serve(self.gateway.handle, "127.0.0.1", 0, process_request=request_gate,
                             origins=[None, "https://trusted.test"])
        self.addAsyncCleanup(self.shutdown, server)
        self.url = f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}/asr"

    @staticmethod
    async def shutdown(server):
        server.close()
        await server.wait_closed()

    async def mock_xfyun(self, socket):
        self.connections += 1
        try:
            async for raw in socket:
                message = json.loads(raw)
                self.requests.append(message)
                stage = message["header"]["status"]
                if self.scenario == "incremental":
                    # Each revision depends on more audio, never on a timer or stop.
                    seq = message["payload"]["audio"]["seq"]
                    if stage == 2:
                        terminal = json.dumps(event(4, ["。"], status=2))
                        await socket.send(terminal)
                        await socket.send(terminal)
                        return
                    if seq == 1:
                        await socket.send(json.dumps(event(1, ["今天"])))
                    elif seq == 3:
                        await socket.send(json.dumps(event(2, ["侧试"])))
                    elif seq == 6:
                        await socket.send(json.dumps(event(3, ["测试"], mode="rpl", rg=[2, 2])))
                        await socket.send(json.dumps(event(2, ["旧结果"])))
                    continue
                if stage == 0:
                    if self.scenario == "early":
                        await socket.send(json.dumps(event(1, ["不能写"], status=2)))
                        return
                    if self.scenario == "denied":
                        await socket.send('{"header":{"code":10105,"status":2}}')
                        return
                    if self.scenario == "malformed":
                        await socket.send('{"header":{"code":0,"status":1},"payload":{"result":{"text":"?"}}}')
                        return
                    if self.scenario == "disconnect":
                        return
                    if self.scenario == "partial_disconnect":
                        await socket.send(json.dumps(event(1, ["未完成"])))
                    if self.scenario == "normal":
                        await socket.send(json.dumps(event(1, ["迅飞"])))
                        await socket.send(json.dumps(event(2, ["讯飞"], mode="rpl", rg=[1, 1])))
                        await socket.send(json.dumps(event(1, ["旧结果"])))
                    if self.scenario in INVALID_TERMINALS or self.scenario in ("stale terminal", "identical terminal"):
                        await socket.send(json.dumps(event(1, ["明天"])))
                        second = 3 if self.scenario in INVALID_TERMINALS else 2
                        await socket.send(json.dumps(event(second, ["晚上"])))
                        await socket.send(json.dumps(event(second, ["晚上"])))
                if stage == 2:
                    if self.scenario == "partial_disconnect":
                        return
                    if self.scenario == "timeout":
                        await socket.wait_closed()
                        return
                    if self.scenario == "silence":
                        await socket.send('{"header":{"code":0,"status":2}}')
                    elif self.scenario in INVALID_TERMINALS:
                        await socket.send(json.dumps(INVALID_TERMINALS[self.scenario]))
                    elif self.scenario == "stale terminal":
                        await socket.send(json.dumps(event(1, ["明天"], status=2)))
                        await socket.send('{"header":{"code":0,"status":2},"payload":{"result":{"seq":1}}}')
                        await socket.send(json.dumps(event(3, ["明天，晚上"], mode="rpl", rg=[1, 2])))
                        await socket.send(json.dumps(event(4, ["明天，晚上。"], status=2, mode="rpl", rg=[1, 3])))
                    elif self.scenario == "identical terminal":
                        await socket.send(json.dumps(event(2, ["晚上"], status=2)))
                    else:
                        await socket.send(json.dumps(event(3, ["测试", "。"], status=2)))
                    return
        finally:
            self.up_closed.set()

    async def start(self, socket, *, snapshots=True):
        await socket.send(json.dumps({**START, **({"text_mode": "snapshot"} if snapshots else {})}))

    async def read(self, socket):
        return json.loads(await asyncio.wait_for(socket.recv(), 2))

    async def test_signature_against_public_example(self):
        # Independent RFC HMAC fixture for the documented canonical request.
        url = urlsplit(TEST_CREDENTIALS.signed_url("Thu, 17 Sep 2026 01:38:38 GMT"))
        self.assertEqual((url.scheme, url.netloc, url.path), ("wss", "iat.cn-huabei-1.xf-yun.com", "/v1"))
        params = parse_qs(url.query)
        self.assertEqual(params["date"], ["Thu, 17 Sep 2026 01:38:38 GMT"])
        self.assertEqual(params["host"], [url.netloc])
        self.assertEqual(base64.b64decode(params["authorization"][0]).decode(),
                         'api_key="fixture-key", algorithm="hmac-sha256", headers="host date request-line", '
                         'signature="NbsD6Z8mqMeOxjkFqTf7CygV/Qg1+OALnH7biQ7YLJw="')

    async def test_streaming_replacement_tail_and_single_terminal(self):
        pcm = bytes(range(256)) * 7 + b"w" * 128
        tail = b"tail-PCM"
        async with connect(self.url) as client:
            await self.start(client)
            await client.send(pcm)
            first, corrected = await self.read(client), await self.read(client)
            self.assertEqual((first["text"], corrected["text"]), ("迅飞", "讯飞"))
            self.assertEqual((corrected["text_mode"], corrected["is_final"]), ("snapshot", False))
            await client.send(tail)
            await client.send(STOP)
            self.assertEqual(await self.read(client), {
                "mode": "online", "wav_name": "attempt", "text": "讯飞测试。", "text_mode": "snapshot",
                "is_final": True, "through_samples": (len(pcm) + len(tail)) // 2,
            })
            with self.assertRaises(ConnectionClosed):
                await self.read(client)
        frames = [r["payload"]["audio"] for r in self.requests]
        self.assertEqual([r["status"] for r in frames], [0, 1, 2])
        self.assertEqual([r["seq"] for r in frames], [1, 2, 3])
        self.assertEqual(len(base64.b64decode(frames[0]["audio"])), 1280)
        self.assertEqual(b"".join(base64.b64decode(r["audio"]) for r in frames), pcm + tail)
        self.assertEqual(self.requests[0]["parameter"]["iat"]["domain"], "spark_asr_v2")
        self.assertEqual(self.requests[0]["parameter"]["iat"]["dwa"], "wpgs")

    async def test_revisions_follow_new_audio_before_stop_and_cover_short_tail_once(self):
        self.scenario = "incremental"
        self.gateway.pace = 0.040
        pcm = b""
        async with connect(self.url, proxy=None) as client:
            await self.start(client)
            for chunks, count, text in (([1], 1, "今天"), ([2], 3, "今天侧试"), ([0, 3], 6, "今天测试")):
                for value in chunks:
                    chunk = bytes([value]) * 1920
                    pcm += chunk
                    await client.send(chunk)
                # Don't feed the next chunk until the whole snapshot arrives.
                self.assertEqual(await self.read(client), {
                    "mode": "online", "wav_name": "attempt", "text_mode": "snapshot",
                    "text": text, "is_final": False,
                })
                self.assertEqual(len(self.requests), count)
            tail = b"ab"
            await client.send(tail)
            await client.send(STOP)
            self.assertEqual(await self.read(client), {
                "mode": "online", "wav_name": "attempt", "text_mode": "snapshot",
                "text": "今天测试。", "is_final": True, "through_samples": (len(pcm) + len(tail)) // 2,
            })
            with self.assertRaises(ConnectionClosed) as closed:
                await self.read(client)
            self.assertEqual(closed.exception.rcvd.code, 1000)
        self.assertEqual(self.connections, 1)
        frames = [request["payload"]["audio"] for request in self.requests]
        self.assertEqual([frame["seq"] for frame in frames], list(range(1, 9)))
        self.assertEqual([frame["status"] for frame in frames], [0] + [1] * 6 + [2])
        chunks = [base64.b64decode(frame["audio"], validate=True) for frame in frames]
        self.assertEqual(list(map(len, chunks)), [1280] * 6 + [2, 0])
        self.assertEqual(b"".join(chunks), pcm + tail)

    async def test_stale_numbered_terminals_cannot_seal_a_newer_preview(self):
        self.scenario = "stale terminal"
        async with connect(self.url) as client:
            await self.start(client)
            await client.send(bytes(1280))
            self.assertEqual((await self.read(client))["text"], "明天")
            self.assertEqual((await self.read(client))["text"], "明天晚上")
            await client.send(STOP)
            corrected = await self.read(client)
            self.assertEqual((corrected["is_final"], corrected["text"]), (False, "明天，晚上"))
            terminal = await self.read(client)
            self.assertEqual((terminal["is_final"], terminal["text"], terminal["through_samples"]),
                             (True, "明天，晚上。", 640))
            with self.assertRaises(ConnectionClosed):
                await self.read(client)

    async def test_identical_latest_result_can_finish_after_stop(self):
        self.scenario = "identical terminal"
        async with connect(self.url) as client:
            await self.start(client)
            await client.send(bytes(1280))
            self.assertEqual((await self.read(client))["text"], "明天")
            self.assertEqual((await self.read(client))["text"], "明天晚上")
            await client.send(STOP)
            terminal = await self.read(client)
            self.assertEqual((terminal["is_final"], terminal["text"]), (True, "明天晚上"))

    def test_fully_superseded_range_cannot_append_another_version(self):
        transcript = Transcript()
        self.assertEqual(transcript.accept(json.dumps(event(1, ["明天晚上"]))), ("明天晚上", False))
        self.assertEqual(transcript.accept(json.dumps(event(2, ["明天，晚上"], mode="rpl", rg=[1, 1]))),
                         ("明天，晚上", False))
        with self.assertRaises(UpstreamError):
            transcript.accept(json.dumps(event(3, ["明天，晚上。"], status=2, mode="rpl", rg=[1, 1])))

    async def test_inconsistent_revisions_fail_without_a_final(self):
        for self.scenario in INVALID_TERMINALS:
            with self.subTest(scenario=self.scenario):
                async with connect(self.url) as client:
                    await self.start(client)
                    await client.send(bytes(1280))
                    self.assertEqual((await self.read(client))["text"], "明天")
                    self.assertEqual((await self.read(client))["text"], "明天晚上")
                    await client.send(STOP)
                    with self.assertRaises(ConnectionClosed) as closed:
                        await self.read(client)
                    self.assertEqual(closed.exception.rcvd.code, 1011)

    async def test_timer_jitter_does_not_accumulate_across_audio_frames(self):
        # Only the bridge sees this clock. WebSocket I/O and test timeouts stay real.
        self.gateway.pace = 0.040
        self.scenario = "silence"
        now = 100.0
        waits = []

        async def wake_late(delay):
            nonlocal now
            if delay == self.gateway.final_timeout:
                await asyncio.sleep(delay)
            else:
                waits.append(delay)
                now += delay + (0.018 if len(waits) == 10 else 0.002)

        with patch("gateway.asyncio", wraps=asyncio, FIRST_COMPLETED=asyncio.FIRST_COMPLETED) as clock:
            clock.get_running_loop.return_value = Mock(time=lambda: now)
            clock.sleep = wake_late
            async with connect(self.url, proxy=None) as client:
                await self.start(client)
                for _ in range(204):
                    await client.send(bytes(1920))
                await client.send(bytes(322))
                await client.send(STOP)
                self.assertEqual((await self.read(client))["through_samples"], 196001)
        # 306 full frames, a short tail and one unpaced end marker.
        self.assertEqual(len(self.requests), 308)
        self.assertEqual(len(waits), 306)
        self.assertGreaterEqual(min(waits), 0.036 - 1e-9)
        self.assertAlmostEqual(now - 100, 306 * self.gateway.pace + 0.002)

    async def test_legacy_client_receives_one_complete_delta(self):
        async with connect(self.url) as client:
            await self.start(client, snapshots=False)
            await client.send(b"x" * 1920)
            await client.send(STOP)
            result = await self.read(client)
            self.assertEqual((result["text"], result["through_samples"], result["is_final"]), ("讯飞测试。", 960, True))
            self.assertNotIn("text_mode", result)

    async def test_no_audio_does_not_open_cloud(self):
        async with connect(self.url) as client:
            await self.start(client)
            await client.send(STOP)
            result = await self.read(client)
            self.assertEqual((result["text"], result["through_samples"], result["is_final"]), ("", 0, True))
        self.assertEqual(self.connections, 0)

    async def test_live_probe_observes_framing_replacement_and_final(self):
        pcm = b"x" * 1920 + b"tail-PCM"
        result = await run_case(self.probe_gateway, "mandarin", pcm)
        self.assertTrue(result["protocol_passed"])
        self.assertTrue(result["upstream_pcm_exact"])
        self.assertEqual(result["upstream_audio_bytes"], len(pcm))
        self.assertEqual((result["client_tail_bytes"], result["upstream_tail_bytes"]), (8, 648))
        self.assertEqual((result["upstream_end_frames"], result["upstream_terminal_results"],
                          result["final_events"]), (1, 1, 1))
        self.assertEqual((result["upstream_revisions"], result["previews"]), (1, ["迅飞", "讯飞"]))
        self.assertEqual(result["final_text"], "讯飞测试。")

    async def test_live_probe_reports_vendor_rejection_without_retry(self):
        self.scenario = "denied"
        result = await run_case(self.probe_gateway, "english", b"x" * 1920)
        self.assertFalse(result["protocol_passed"])
        self.assertEqual(result["final_events"], 0)
        self.assertEqual(result["upstream_error_codes"], [10105])
        self.assertEqual(self.connections, 1)

    async def test_silence_terminal_no_text(self):
        self.scenario = "silence"
        async with connect(self.url) as client:
            await self.start(client)
            await client.send(bytes(1920))
            await client.send(STOP)
            result = await self.read(client)
            self.assertEqual((result["text"], result["through_samples"], result["is_final"]), ("", 960, True))

    async def test_refused_malformed_early_and_disconnected_cloud_fail(self):
        for scenario in ("denied", "malformed", "early", "disconnect"):
            with self.subTest(scenario=scenario):
                self.scenario = scenario
                async with connect(self.url) as client:
                    await self.start(client)
                    await client.send(b"x" * 1920)
                    with self.assertRaises(ConnectionClosed) as failure:
                        await self.read(client)
                    self.assertEqual(failure.exception.rcvd.code, 1011)
        self.assertEqual(self.connections, 4)

    async def test_disconnect_after_stop_never_promotes_a_preview(self):
        self.scenario = "partial_disconnect"
        async with connect(self.url, proxy=None) as client:
            await self.start(client)
            await client.send(bytes(1920))
            preview = await self.read(client)
            self.assertEqual((preview["text"], preview["is_final"]), ("未完成", False))
            await client.send(STOP)
            with self.assertRaises(ConnectionClosed) as failure:
                await self.read(client)
            self.assertEqual(failure.exception.rcvd.code, 1011)
        self.assertEqual(self.connections, 1)
        self.assertEqual([request["header"]["status"] for request in self.requests], [0, 1, 2])

    async def test_final_timeout_does_not_retry(self):
        self.scenario = "timeout"
        async with connect(self.url) as client:
            await self.start(client)
            await client.send(b"x" * 1280)
            await client.send(STOP)
            with self.assertRaises(ConnectionClosed) as failure:
                await self.read(client)
            self.assertEqual(failure.exception.rcvd.code, 1011)
        self.assertEqual(self.connections, 1)

    async def test_cancel_closes_upstream_without_sending_end(self):
        async with connect(self.url) as client:
            await self.start(client)
            await client.send(b"x" * 1920)
            self.assertFalse((await self.read(client))["is_final"])
            await client.close()
        await asyncio.wait_for(self.up_closed.wait(), 2)
        self.assertEqual([r["header"]["status"] for r in self.requests], [0])

    async def test_bad_input_is_rejected_before_cloud(self):
        async with connect(self.url) as client:
            await self.start(client)
            await client.send(b"x")
            with self.assertRaises(ConnectionClosed) as failure:
                await self.read(client)
            self.assertEqual(failure.exception.rcvd.code, 1008)
        self.assertEqual(self.connections, 0)

    async def test_unknown_browser_origin_is_rejected_before_cloud(self):
        with self.assertRaises(InvalidStatus) as failure:
            async with connect(self.url, origin="https://untrusted.test"):
                self.fail("untrusted browser connected")
        self.assertEqual(failure.exception.response.status_code, 403)
        self.assertEqual(self.connections, 0)


if __name__ == "__main__":
    unittest.main()
