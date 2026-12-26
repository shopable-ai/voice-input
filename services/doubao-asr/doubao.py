"""Doubao ASR 2.0 optimized duplex protocol. One transcript per upstream socket."""

from dataclasses import dataclass
import gzip
import json
import struct
from uuid import uuid4
import zlib


PATH = "/api/v3/sauc/bigmodel_async"
ENDPOINT = "wss://openspeech.bytedance.com" + PATH
RESOURCE = "volc.seedasr.sauc.duration"
CHUNK = 6400  # 200 ms of 16 kHz mono PCM16.
WIRE_LIMIT = 512_000
JSON_LIMIT = 1_048_576


class ProtocolError(ValueError):
    pass


def headers(api_key):
    return {"X-Api-Key": api_key, "X-Api-Resource-Id": RESOURCE, "X-Api-Connect-Id": str(uuid4()),
            "X-Api-Request-Id": str(uuid4()), "X-Api-Sequence": "-1"}


def pack(header, payload):
    compressed = gzip.compress(payload, mtime=0)
    return header + struct.pack(">I", len(compressed)) + compressed


def start_frame(enable_ddc=False):
    config = {
        "user": {"uid": str(uuid4())},
        "audio": {"format": "pcm", "codec": "raw", "rate": 16000, "bits": 16, "channel": 1},
        "request": {"model_name": "bigmodel", "enable_nonstream": True, "enable_ddc": enable_ddc,
                    "show_utterances": True, "result_type": "full"},
    }
    return pack(b"\x11\x10\x11\x00", json.dumps(config).encode())


def audio_frame(pcm, *, last=False):
    if not 0 < len(pcm) <= CHUNK or len(pcm) % 2:
        raise ValueError("invalid audio packet")
    # No client sequence. Raw bytes, gzip. The last packet still carries PCM.
    return pack(b"\x11\x22\x01\x00" if last else b"\x11\x20\x01\x00", pcm)


@dataclass(frozen=True)
class Result:
    text: str | None
    last: bool
    duration_ms: int | None

    def check_tail(self, samples):
        if not self.last or self.text is None or samples is None:
            raise ProtocolError("unexpected terminal")
        # The service reports integer milliseconds, not an exact sample count.
        if self.duration_ms is not None and not samples // 16 <= self.duration_ms <= (samples + 15) // 16:
            raise ProtocolError("upstream audio duration mismatch")


def decode(raw):
    if (not isinstance(raw, bytes) or not 8 <= len(raw) <= WIRE_LIMIT or raw[0] != 0x11
            or raw[1] >> 4 != 9 or raw[2] not in (0x10, 0x11) or raw[3] != 0):
        # Includes server error frames (0xF). Never echo vendor payloads.
        raise ProtocolError("unsuccessful or invalid server packet")
    flags = raw[1] & 15
    if flags > 3:
        raise ProtocolError("unsupported flags")
    last = bool(flags & 2)
    offset, sequence = 4, None
    if flags & 1:
        sequence = struct.unpack_from(">i", raw, offset)[0]
        if not sequence or (sequence < 0) != last:
            raise ProtocolError("invalid response sequence")
        offset += 4
    if len(raw) < offset + 4 or struct.unpack_from(">I", raw, offset)[0] != len(raw) - offset - 4:
        raise ProtocolError("invalid response length")
    payload = raw[offset + 4:]
    if raw[2] == 0x11:
        stream = zlib.decompressobj(16 + zlib.MAX_WBITS)
        payload = stream.decompress(payload, JSON_LIMIT + 1)
        if len(payload) > JSON_LIMIT or not stream.eof or stream.unused_data:
            raise ProtocolError("invalid or oversized gzip")
    return sequence, last, json.loads(payload.decode("utf-8"))


class Transcript:
    def __init__(self):
        self.sequence = 0

    def accept(self, raw):
        try:
            sequence, last, data = decode(raw)
            if sequence is not None:
                if abs(sequence) <= self.sequence:
                    raise ProtocolError("out-of-order response")
                self.sequence = abs(sequence)
            if (not isinstance(data, dict) or data.get("error") is not None
                    or data.get("is_last_package", last) is not last):
                raise ProtocolError("invalid result envelope")
            # The service status table uses 20000000. The SDK represents success as 0.
            if "code" in data and (type(data["code"]) is not int or data["code"] not in (0, 20000000)):
                raise ProtocolError("unsuccessful result")
            audio = data.get("audio_info", {})
            duration = audio.get("duration")
            if "duration" in audio and (type(duration) is not int or duration < 0):
                raise ProtocolError("invalid duration")
            # The documented examples use both an object and a single-item list.
            result = data.get("result", {})
            if isinstance(result, list) and len(result) == 1:
                result = result[0]
            if not isinstance(result, dict):
                raise ProtocolError("ambiguous result")
            text = result.get("text")
            if last or "text" in result:
                if not isinstance(text, str) or len(text.encode("utf-16-le")) > 200_000:
                    raise ProtocolError("invalid transcript")
            utterances = result.get("utterances", [])
            if not isinstance(utterances, list) or any(
                not isinstance(u, dict) or (last and u.get("definite") is not True) for u in utterances
            ):
                raise ProtocolError("unfinished utterance")
            return Result(text, last, duration)
        except (AttributeError, ValueError, RecursionError, zlib.error):
            raise ProtocolError("invalid or unsuccessful Doubao result") from None
