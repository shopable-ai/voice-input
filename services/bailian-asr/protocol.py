"""One full recording per Qwen-Audio-ASR-Message task (05 or comparison-only 06)."""

import json

MODEL = "qwen-audio-3.1-asr-flash-message"
SAMPLE_RATE = 16_000
PCM_LIMIT = SAMPLE_RATE * 2 * 65
FRAME_LIMIT = 1_920
TEXT_LIMIT = 100_000


class ClientError(ValueError):
    pass


class UpstreamError(ValueError):
    pass


def _object(raw, error):
    if isinstance(raw, str):
        try:
            obj = json.loads(raw)
            if isinstance(obj, dict):
                return obj
        except (ValueError, RecursionError):
            pass
    raise error("invalid JSON message")


def open_recording(raw, compare_only):
    msg = _object(raw, ClientError)
    allowed = {"mode", "is_speaking", "wav_name", "wav_format", "audio_fs", "text_mode",
               "chunk_size", "chunk_interval"}
    name = msg.get("wav_name")
    if (msg.keys() - allowed or not isinstance(name, str) or not name.strip() or len(name) > 256
            or msg.get("mode") != ("compare-06" if compare_only else "online")
            or msg.get("is_speaking") is not True or msg.get("text_mode") != "snapshot"
            or msg.get("wav_format") != "pcm" or msg.get("audio_fs") != SAMPLE_RATE):
        raise ClientError("invalid recording start")
    return name


def check_pcm(raw, sent):
    if (not isinstance(raw, bytes) or not 0 < len(raw) <= FRAME_LIMIT or len(raw) % 2
            or sent + len(raw) > PCM_LIMIT):
        raise ClientError("invalid PCM or recording limit exceeded")


def check_stop(raw):
    msg = _object(raw, ClientError)
    if msg.keys() != {"is_speaking"} or msg["is_speaking"] is not False:
        raise ClientError("invalid stop")


def response(name, text, compare_only, samples=None):
    if compare_only:
        # Never expose an online snapshot or a writable final, even to a misrouted client.
        data = {"mode": "compare-06", "wav_name": name, "direct_write": False,
                "event": "preview" if samples is None else "complete", "comparison_text": text}
    else:
        data = {"mode": "online", "wav_name": name, "text_mode": "snapshot",
                "text": text, "is_final": samples is not None}
    if samples is not None:
        data["through_samples"] = samples
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def command(task_id, action, *, compare_only=False):
    header = {"action": action, "task_id": task_id, "streaming": "duplex"}
    payload = {"input": {}}
    if action == "run-task":
        payload.update(task_group="audio", task="asr", function="recognition", model=MODEL,
                       parameters={"format": "pcm", "sample_rate": SAMPLE_RATE,
                                   "intermediate_result_enabled": True,
                                   "disfluency_removal_enabled": compare_only})
    return json.dumps({"header": header, "payload": payload})


def read_event(raw, task_id):
    event = _object(raw, UpstreamError)
    header, payload = event.get("header"), event.get("payload")
    if (not isinstance(header, dict) or header.get("task_id") != task_id
            or "error_code" in header or "error_message" in header
            or not isinstance(payload, dict)
            or header.get("event") not in ("task-started", "result-generated", "task-finished")):
        raise UpstreamError("failed or unexpected task event")
    return header["event"], payload


class Transcript:
    def __init__(self):
        self.parts = {}
        self.ended = set()
        self.text = ""

    def update(self, payload):
        output = payload.get("output")
        sentence = output.get("sentence") if isinstance(output, dict) else None
        if not isinstance(sentence, dict):
            raise UpstreamError("missing sentence")
        heartbeat = sentence.get("heartbeat", False)
        index = sentence.get("sentence_id")
        if heartbeat is True and type(index) is int and index == 0:
            return False
        text, end = sentence.get("text"), sentence.get("sentence_end")
        if (heartbeat is not False or type(index) is not int or not 1 <= index <= 4096
                or not isinstance(text, str) or type(end) is not bool):
            raise UpstreamError("invalid sentence")
        if index in self.ended and (not end or self.parts[index] != text):
            raise UpstreamError("conflicting stable sentence")
        if end:
            if not text.strip():
                raise UpstreamError("empty stable sentence")
            self.ended.add(index)
        self.parts[index] = text
        snapshot = "".join(self.parts[key] for key in sorted(self.parts))
        if len(snapshot.encode("utf-16-le")) > TEXT_LIMIT * 2:
            raise UpstreamError("snapshot too long")
        changed = snapshot != self.text
        self.text = snapshot
        return changed

    def complete(self):
        # Sentence ids start at one. A gap or an open sentence means audio may be missing.
        if not self.text.strip() or len(self.ended) != len(self.parts) or max(self.parts) != len(self.parts):
            raise UpstreamError("missing or unfinished transcript")
        return self.text
