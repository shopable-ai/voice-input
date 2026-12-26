"""Offline only. No socket, credential, recorded voice or external test data."""

import asyncio
import base64
from contextlib import nullcontext, redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import wave

import probe


PCM = b"\x01\x00"
COMMIT = {"type": "input_audio_buffer.committed", "item_id": "in", "previous_item_id": None}
USER = {"type": "conversation.item.created", "item": {"role": "user", "id": "in", "type": "message"}}
RAW = {"type": probe.ASR + "completed", "item_id": "in", "content_index": 0, "transcript": "可以吗"}
DELTA = {"type": probe.ASR + "delta", "item_id": "in", "content_index": 0, "text": "可", "stash": "以嘛"}
RESPONSE = {"id": "r", "modalities": ["text"], "status": "in_progress"}
CREATED = {"type": "response.created", "response": RESPONSE}
OUTPUT = {"id": "out", "type": "message", "role": "assistant", "status": "completed",
          "content": [{"type": "text", "text": "可以吗？"}]}
ASSISTANT = {"type": "conversation.item.created", "previous_item_id": "in", "item": OUTPUT}
TEXT = {"type": "response.text.done", "response_id": "r", "output_index": 0, "content_index": 0,
        "item_id": "out", "text": "可以吗？"}
DONE = {"type": "response.done", "response": {**RESPONSE, "status": "completed", "output": [OUTPUT],
                                           "usage": {"input_tokens": 5, "output_tokens": 3}}}


class Replay:
    def __init__(self, *, config=None, during=(), on_commit=(COMMIT, USER, RAW),
                 on_create=(CREATED, ASSISTANT, TEXT, DONE)):
        self.config = config or {}
        self.during, self.on_commit, self.on_create = during, on_commit, on_create
        self.sent = []
        self.inbox = asyncio.Queue()
        self.inbox.put_nowait({"type": "session.created", "session": {"id": "s"}})

    async def send(self, raw):
        event = json.loads(raw)
        self.sent.append(event)
        kind = event["type"]
        if kind == "session.update":
            events = [{"type": "session.updated", "session": {"id": "s", "model": probe.MODEL,
                       **event["session"], **self.config}}]
        elif kind == "input_audio_buffer.append":
            events, self.during = self.during, ()
        elif kind == "input_audio_buffer.commit":
            events = self.on_commit
        elif kind == "response.create":
            events = self.on_create
        else:
            raise AssertionError(kind)
        for message in events:
            self.inbox.put_nowait(message)

    async def recv(self):
        event = await self.inbox.get()
        if isinstance(event, BaseException):
            raise event
        return json.dumps(event)


class TestTurn(unittest.IsolatedAsyncioTestCase):
    async def test_snapshot_and_exact_short_tail(self):
        ws = Replay(during=[DELTA, DELTA, {**DELTA, "text": "可以", "stash": "吗"}])
        pcm = PCM * 640 + b"\x7f\xff"
        result = await probe.compare(ws, "mixed", pcm)
        self.assertEqual([e["type"] for e in ws.sent], ["session.update", "input_audio_buffer.append",
                         "input_audio_buffer.append", "input_audio_buffer.commit", "response.create"])
        settings = ws.sent[0]["session"]
        self.assertIsNone(settings["turn_detection"])
        self.assertEqual(settings["input_audio_transcription"], {})
        self.assertEqual(settings["modalities"], ["text"])
        self.assertEqual(ws.sent[-1]["response"], {"modalities": ["text"]})
        chunks = [base64.b64decode(e["audio"], validate=True) for e in ws.sent if "audio" in e]
        self.assertEqual(chunks, [pcm[:1280], pcm[1280:]])
        self.assertEqual(result["asr"], {"mode": "online", "wav_name": "mixed", "text_mode": "snapshot",
                                         "text": "可以吗", "is_final": True, "through_samples": 641})
        self.assertEqual(result["generated_text"], "可以吗？")
        self.assertEqual([e["text"] for e in result["previews"]], ["可以嘛", "可以吗"])
        self.assertTrue(all(not e["is_final"] for e in result["previews"]))
        self.assertTrue(result["preview_before_stop"])
        self.assertEqual(result["usage"]["input_tokens"], 5)

    async def test_response_can_finish_first_without_partial_asr(self):
        added = {"type": "response.output_item.added", "response_id": "r", "output_index": 0, "item": OUTPUT}
        part = {**TEXT, "type": "response.content_part.done", "part": OUTPUT["content"][0]}
        item = {**added, "type": "response.output_item.done"}
        ws = Replay(on_commit=[COMMIT, USER], on_create=[CREATED, added, ASSISTANT, TEXT, part, item, DONE, RAW])
        result = await probe.compare(ws, "test", PCM)
        self.assertIsNone(result["first_preview_ms"])
        self.assertFalse(result["preview_before_stop"])
        self.assertEqual(result["asr"]["text"], RAW["transcript"])
        self.assertEqual(result["generated_text"], TEXT["text"])

    async def test_inconsistent_generated_parts(self):
        part = {"type": "text", "text": "不同"}
        for event in ({**TEXT, "type": "response.content_part.done", "part": part},
                      {"type": "response.output_item.done", "response_id": "r", "output_index": 0,
                       "item": {**OUTPUT, "content": [part]}}):
            ws = Replay(on_create=[CREATED, ASSISTANT, TEXT, event, DONE])
            with self.subTest(event=event), self.assertRaisesRegex(probe.Rejected, "text_mismatch"):
                await probe.compare(ws, "test", PCM)

    async def test_session_must_be_manual_text_with_transcription(self):
        for config in ({"model": "other"}, {"id": "old"}, {"turn_detection": {}}, {"modalities": ["audio"]},
                       {"input_audio_transcription": None}, {"enable_search": True}):
            ws = Replay(config=config)
            with self.subTest(config=config), self.assertRaises(probe.Rejected):
                await probe.compare(ws, "test", PCM)
            self.assertEqual(len(ws.sent), 1)

    async def test_premature_terminal_and_cancel_do_not_commit(self):
        for event, error in ((RAW, probe.Rejected), (COMMIT, probe.Rejected),
                             (asyncio.CancelledError(), asyncio.CancelledError), (EOFError(), EOFError)):
            ws = Replay(during=[event])
            with self.subTest(event=event), self.assertRaises(error):
                await probe.compare(ws, "test", PCM * 961)
            self.assertEqual(ws.sent[-1]["type"], "input_audio_buffer.append")

    async def test_wrong_item_duplicates_errors_and_empty_transcript(self):
        for events in ([RAW], [COMMIT, COMMIT], [COMMIT, RAW, RAW], [COMMIT, RAW, DELTA],
                       [COMMIT, {**RAW, "item_id": "old"}], [COMMIT, {**RAW, "transcript": " "}],
                       [COMMIT, {"type": probe.ASR + "failed"}], [{"type": "error"}]):
            with self.subTest(events=events), self.assertRaises(probe.Rejected):
                await probe.compare(Replay(on_commit=events), "test", PCM)

    async def test_unrelated_or_unsuccessful_generation(self):
        for patch_response in ({"id": "old"}, {"status": "cancelled"}, {"status": "failed"},
                               {"status": "incomplete"}, {"modalities": ["audio", "text"]},
                               {"output": [{**OUTPUT, "id": "old"}]}, {"output": [{**OUTPUT, "content": [
                                   {"type": "text", "text": " "}]}]}):
            last = {**DONE, "response": {**DONE["response"], **patch_response}}
            with self.subTest(response=last), self.assertRaises(probe.Rejected):
                await probe.compare(Replay(on_create=[CREATED, ASSISTANT, last]), "test", PCM)
        for events in ([CREATED, {**ASSISTANT, "previous_item_id": "old"}, DONE], [CREATED, DONE],
                       [CREATED, ASSISTANT, {**TEXT, "text": "不同"}, DONE], [CREATED, CREATED],
                       [CREATED, ASSISTANT, DONE, DONE]):
            with self.subTest(events=events), self.assertRaises(probe.Rejected):
                await probe.compare(Replay(on_commit=[COMMIT], on_create=events), "test", PCM)

    async def test_no_fallback_on_missing_terminal_or_silence(self):
        for ws in (Replay(on_commit=[COMMIT]), Replay(on_create=[CREATED, ASSISTANT, TEXT])):
            with self.assertRaises(TimeoutError):
                await probe.compare(ws, "test", PCM, final_timeout=0.01)
        with self.assertRaisesRegex(probe.Rejected, "text_on_silence"):
            await probe.compare(Replay(), "silence", bytes(2))

    async def test_batch_isolation_and_redaction(self):
        out = io.StringIO()
        sockets = [nullcontext(Replay(on_create=[OSError("private")])), nullcontext(Replay())]
        with patch.object(probe, "prompt_key", return_value="offline"), redirect_stdout(out), \
                patch.object(probe, "connect_cloud", side_effect=sockets) as dial:
            code = await probe.run([("a", PCM), ("b", PCM)], "beijing")
        self.assertEqual((code, dial.call_count), (1, 2))
        first, second = map(json.loads, out.getvalue().splitlines())
        self.assertNotIn("private", out.getvalue())
        self.assertNotIn("asr", first)
        self.assertNotIn("generated_text", first)
        self.assertEqual(second["asr"]["wav_name"], "b")

    async def test_cancel_after_asr_stops_batch_without_output(self):
        out = io.StringIO()
        ws = Replay(on_create=[CREATED, asyncio.CancelledError()])
        with patch.object(probe, "prompt_key", return_value="offline"), redirect_stdout(out), \
                patch.object(probe, "connect_cloud", return_value=nullcontext(ws)) as dial:
            with self.assertRaises(asyncio.CancelledError):
                await probe.run([("a", PCM), ("b", PCM)], "singapore")
        self.assertEqual(dial.call_count, 1)
        self.assertEqual(out.getvalue(), "")


class TestCLI(unittest.TestCase):
    def test_local_preflight_and_explicit_opt_in(self):
        with TemporaryDirectory(dir=Path(__file__).parent) as tmp, patch.object(probe, "run") as run:
            path = Path(tmp) / "test.wav"
            with wave.open(str(path), "wb") as f:
                f.setparams((1, 2, 16000, 0, "NONE", "NONE"))
                f.writeframes(PCM * 4)
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(probe.main([str(path)]), 0)
            self.assertTrue(json.loads(out.getvalue())["local_only"])
            for flags in (["--region", "beijing"], ["--send-approved"], ["--send", "--region", "beijing"]):
                with self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
                    probe.main([*flags, str(path)])
            bad = Path(tmp) / "truncated.wav"
            bad.write_bytes(path.read_bytes()[:-2])
            with self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
                probe.main(["--send-approved", "--region", "singapore", str(path), str(bad)])
            run.assert_not_called()

    def test_invalid_wav(self):
        with TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            path = Path(tmp) / "bad.wav"
            for hz, pcm in ((8000, PCM), (16000, b""), (16000, PCM + b"x"), (16000, PCM * 1040001)):
                with wave.open(str(path), "wb") as f:
                    f.setparams((1, 2, hz, 0, "NONE", "NONE"))
                    f.writeframes(pcm)
                with self.assertRaises(probe.Rejected):
                    probe.read_wav(path)


if __name__ == "__main__":
    unittest.main()
