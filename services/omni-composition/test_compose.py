"""Offline CLI tests with a byte fixture, a fake environment and no sockets."""

import base64
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import io
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import wave

import compose


PCM = bytes(1920) + b"\x01\x02"  # one mobile frame and a one-sample tail
NAME = "local-utterance"
ORIGINAL = "  测试甲说“不能交付”。\n保留 v2 和 12 元。 "
DRAFT = "测试乙说“可以交付”。保留 v3 和 13 元。"
ALLOW = ["--allow-upload", "cn-beijing"]


def chunk(name, value):
    return name + struct.pack("<I", len(value)) + value + bytes(len(value) % 2)


def wav(pcm=PCM, *, rate=16000, extra=b""):
    fmt = struct.pack("<HHIIHH", 1, 1, rate, rate * 2, 2, 16)
    body = b"WAVE" + chunk(b"fmt ", fmt) + chunk(b"LIST", b"private") + chunk(b"data", pcm) + extra
    return chunk(b"RIFF", body)


def record():
    base = {"mode": "online", "text_mode": "snapshot", "wav_name": NAME}
    return {"wav_name": NAME, "pcm_sha256": hashlib.sha256(PCM).hexdigest(), "protect": ["测试甲"],
            "events": [dict(base, text="旧字幕", is_final=False), {"is_speaking": False},
                       dict(base, text=ORIGINAL, is_final=True, through_samples=961)]}


def completion():
    return {"object": "chat.completion", "model": "qwen3.8-omni-flash",
            "choices": [{"index": 0, "finish_reason": "stop", "message": {
                "role": "assistant", "content": DRAFT, "reasoning_content": "private"}}],
            "usage": {"prompt_tokens": 12, "completion_tokens": 5, "total_tokens": 17,
                      "prompt_tokens_details": {"audio_tokens": 10, "text_tokens": 2, "extra": "private"}}}


class ComposeTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(tmp.cleanup)
        self.audio = Path(tmp.name) / "private.wav"
        self.audio.write_bytes(wav())
        self.asr = self.audio.with_suffix(".json")
        self.asr.write_text(json.dumps(record()), encoding="utf-8")
        self.route15 = ["--asr-final", str(self.asr)]
        fake_os = patch.object(compose, "os")
        self.addCleanup(fake_os.stop)
        self.env = fake_os.start()
        self.env.environ = {"DASHSCOPE_WORKSPACE_ID": "llm-fixture", "DASHSCOPE_API_KEY": "private"}
        https = patch.object(compose.http.client, "HTTPSConnection")
        self.addCleanup(https.stop)
        self.connect = https.start()
        self.connection = self.connect.return_value
        self.response = self.connection.getresponse.return_value.__enter__.return_value
        self.response.status = 200
        self.response.length = None
        self.response.read.return_value = json.dumps(completion()).encode()

    def invoke(self, *flags, expected=0):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = compose.main([str(self.audio), *flags])
        self.assertEqual(code, expected, err.getvalue())
        for value in ("private", str(self.audio), NAME, "旧字幕"):
            self.assertNotIn(value, out.getvalue() + err.getvalue())
        if expected:
            self.assertEqual(out.getvalue(), "")
            self.assertNotIn(ORIGINAL.strip(), err.getvalue())
            self.assertNotIn(DRAFT, err.getvalue())
            self.assertTrue(err.getvalue())
            return
        self.assertEqual(err.getvalue(), "")
        report = json.loads(out.getvalue())
        self.assertIs(report["direct_write"], False)
        self.assertFalse({"mode", "text_mode", "text", "is_final", "through_samples"} & report.keys())
        return report

    def test_offline_by_default_both_routes(self):
        self.env.environ = None  # an accidental lookup would fail
        for flags, route in (([], 14), (self.route15, 15)):
            self.assertEqual(self.invoke(*flags), {"route": route, "status": "validated_offline",
                                                   "direct_write": False, "samples": 961})
        self.connect.assert_not_called()

    def test_requires_exact_upload_authorization_and_region(self):
        for flags in (["--allow", "cn-beijing"], ["--allow-upload", "other"], ALLOW + ALLOW):
            with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as exc:
                compose.main([str(self.audio), *flags])
            self.assertEqual(exc.exception.code, 2)
        for workspace, key in (("", "private"), ("wrong.domain", "private"), ("llm-fixture", "")):
            self.env.environ = {"DASHSCOPE_WORKSPACE_ID": workspace, "DASHSCOPE_API_KEY": key}
            self.invoke(*ALLOW, expected=1)
        self.connect.assert_not_called()

    def test_14_one_text_only_request_exact_pcm_no_metadata(self):
        report = self.invoke(*ALLOW)
        self.assertEqual((report["route"], report["draft"], report["status"]), (14, DRAFT, "review_only"))
        self.assertNotIn("original", report)
        self.assertEqual(report["usage"]["prompt_tokens_details.audio_tokens"], 10)
        self.connect.assert_called_once_with("llm-fixture.cn-beijing.maas.aliyuncs.com", timeout=30)
        self.connection.request.assert_called_once()
        method, path, raw, headers = self.connection.request.call_args.args
        self.assertEqual((method, path), ("POST", "/compatible-mode/v1/chat/completions"))
        self.assertEqual(headers, {"Content-Type": "application/json", "Authorization": "Bearer private"})
        body = json.loads(raw)
        url = body["messages"][0]["content"][0]["input_audio"]["data"]
        self.assertEqual(body, {"model": "qwen3.8-omni-flash", "modalities": ["text"], "stream": False,
                                "reasoning_effort": "none", "messages": [{"role": "user", "content": [
                                    {"type": "input_audio", "input_audio": {"format": "wav", "data": url}},
                                    {"type": "text", "text": compose.PROMPT}]}]})
        prefix, encoded = url.split(",")
        self.assertEqual(prefix, "data:audio/wav;base64")
        wire = base64.b64decode(encoded, validate=True)
        self.assertEqual(len(wire), 44 + len(PCM))
        with wave.open(io.BytesIO(wire)) as source:
            self.assertEqual(source.getparams()[:4], (1, 2, 16000, 961))
            self.assertEqual(source.readframes(961), PCM)
        self.connection.close.assert_called_once()

    def test_15_snapshot_replaces_preview_and_asr_never_sent(self):
        report = self.invoke(*self.route15, "--allow-upload", "ap-southeast-1")
        self.assertEqual((report["route"], report["original"], report["draft"]), (15, ORIGINAL, DRAFT))
        self.assertEqual(set(report["changed_fields"]),
                         {"numbers", "quotes", "negations", "terms_or_code", "protected_literals"})
        self.connect.assert_called_once_with("llm-fixture.ap-southeast-1.maas.aliyuncs.com", timeout=30)
        self.connection.request.assert_called_once()
        self.assertEqual(self.connection.request.call_args.args[2], compose.request_body(PCM))
        self.assertEqual(self.audio.read_bytes(), wav())
        self.assertEqual(json.loads(self.asr.read_bytes()), record())

    def test_15_only_stop_and_final_are_required_in_events(self):
        entry = record()
        entry["events"].pop(0)
        del entry["protect"]
        self.asr.write_text(json.dumps(entry), encoding="utf-8")
        answer = completion()
        answer["choices"][0]["message"]["content"] = ORIGINAL.strip()
        self.response.read.return_value = json.dumps(answer).encode()
        report = self.invoke(*self.route15, *ALLOW)
        self.assertEqual(report["original"], ORIGINAL)
        self.assertEqual(report["changed_fields"], [])

    def test_invalid_wav_rejected_before_upload(self):
        for raw in (wav(b""), wav(bytes(64)), wav(PCM[:-1]), wav()[:-1], wav() + b"extra",
                    wav(rate=8000), wav(extra=chunk(b"data", PCM)), wav(b"x" * (compose.PCM_LIMIT + 2))):
            self.audio.write_bytes(raw)
            self.invoke(*ALLOW, expected=1)
        self.connect.assert_not_called()

    def test_15_missing_stop_early_duplicate_cancelled_and_wrong_segment(self):
        preview, stop, final = record()["events"]
        records = [dict(record(), events=events) for events in (
            [], [stop], [preview, final], [final, stop], [stop, stop, final], [stop, final, final],
            [stop, final, preview], [dict(stop, cancelled=True), final], [stop, dict(final, error="private")],
            [stop, dict(final, wav_name="other")], [stop, dict(final, text_mode="delta")],
            [stop, dict(final, is_final=1)], [stop, dict(final, text="  ")], [stop, dict(final, text="x" * 100001)],
            [stop, {k: v for k, v in final.items() if k != "through_samples"}],
            *([stop, dict(final, through_samples=n)] for n in (960, 962, True, 961.0, "961")),
        )]
        records.extend([dict(record(), pcm_sha256=hashlib.sha256(PCM[::-1]).hexdigest()),
                        dict(record(), protect=["absent"]), dict(record(), cancelled=True)])
        for index, entry in enumerate(records):
            with self.subTest(index=index):
                self.asr.write_text(json.dumps(entry), encoding="utf-8")
                self.invoke(*self.route15, *ALLOW, expected=1)
        self.connect.assert_not_called()

    def test_cancel_timeout_no_draft_retry_or_original_change(self):
        before = self.asr.read_bytes()
        for exc, status in ((KeyboardInterrupt(), 130), (TimeoutError("private"), 1)):
            self.connection.reset_mock()
            self.connection.getresponse.side_effect = exc
            self.invoke(*self.route15, *ALLOW, expected=status)
            self.connection.request.assert_called_once()
            self.connection.close.assert_called_once()
            self.assertEqual(self.asr.read_bytes(), before)

    def test_http_failure_no_redirect_or_retry(self):
        for status in (307, 401, 429, 503):
            self.connect.reset_mock()
            self.response.status = status
            self.invoke(*ALLOW, expected=1)
            self.connect.assert_called_once()
            self.connection.request.assert_called_once()
            self.response.read.assert_not_called()
            self.connection.close.assert_called_once()

    def test_incomplete_or_unexpected_response_never_produces_output(self):
        choice = completion()["choices"][0]
        message = choice["message"]
        for bad in (dict(completion(), error="private"), dict(completion(), model="other"),
                    dict(completion(), choices=[choice, choice]), dict(completion(), object="chat.completion.chunk"),
                    dict(completion(), choices=[dict(choice, finish_reason="length")]),
                    *(dict(completion(), choices=[dict(choice, message=dict(message, **patches))])
                      for patches in ({"audio": {}}, {"tool_calls": [{}]}, {"refusal": "private"}, {"content": ""}))):
            self.response.read.return_value = json.dumps(bad).encode()
            self.invoke(*self.route15, *ALLOW, expected=1)
        for raw in (b'{"key":1,"key":2}', b'{"private":', b"x" * (compose.JSON_LIMIT + 1)):
            self.response.read.return_value = raw
            self.invoke(*ALLOW, expected=1)
        self.response.read.return_value = json.dumps(completion()).encode()
        self.response.length = len(self.response.read.return_value) + 1
        self.invoke(*ALLOW, expected=1)


if __name__ == "__main__":
    unittest.main()
