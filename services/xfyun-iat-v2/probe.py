#!/usr/bin/env python3
"""Run a loopback gateway probe with four approved synthetic WAV files."""

import argparse
import asyncio
import base64
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import getpass
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import warnings
import wave

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, WebSocketException

from gateway import APP_PATH, ENV_NAMES, PCM_CHUNK, WIRE_LOG, Credentials, Gateway, message_object, request_gate


CASES = {
    "mandarin": ("698f169d21dbe36fb8046fe5a9ce7a7e3bb13047f60545817156b0f538d548d1", "今天测试语音输入"),
    "english": ("ea4840095c09218ee1fbbb807210d40e3af5b19a38cf0654ace42a1b16f002c0", "The microphone is working."),
    "mixed": ("6b995b4d132be819a82616e3d2947c4af0a8544427d2c6ced10c53f237393e8c", "请打开项目 Hello World"),
    "silence": ("819f445ef53699513d23899abcdf1733555f73dc178f03e862b139e282feb355", ""),
}
CLIENT_FRAME = 1920


def read_sample(path, expected_hash=None):
    wav = path.read_bytes()
    if expected_hash and hashlib.sha256(wav).hexdigest() != expected_hash:
        raise ValueError(f"{path.name} does not match the approved WAV")
    with wave.open(io.BytesIO(wav), "rb") as source:
        if (source.getnchannels(), source.getsampwidth(), source.getframerate()) != (1, 2, 16000):
            raise ValueError(f"{path.name} must be 16 kHz mono PCM16")
        samples = source.getnframes()
        if not 0 < samples <= 160_000:
            raise ValueError(f"{path.name} must contain up to ten seconds of audio")
        pcm = source.readframes(samples)
    if len(pcm) != samples * 2:
        raise ValueError(f"{path.name} is truncated")
    if (path.stem == "silence") != (not any(pcm)):
        raise ValueError(f"{path.name} has unexpected silence or sound")
    return pcm


def approved_samples(directory):
    return [(name, read_sample(directory / f"{name}.wav", digest)) for name, (digest, _) in CASES.items()]


def preflight(samples):
    fields = {name: Credentials.valid(os.environ.get(name, "").strip()) for name in ENV_NAMES}
    return {"mode": "offline", "cloud_attempts": 0, "fields_ready": fields,
            "checked_utc": datetime.now(timezone.utc).isoformat(),
            "format": "PCM16LE mono 16000 Hz", "inputs": [
                {"case": name, "reference": CASES[name][1], "wav_sha256": CASES[name][0],
                 "pcm_sha256": hashlib.sha256(pcm).hexdigest(), "samples": len(pcm) // 2,
                 "client_tail_bytes": len(pcm) % CLIENT_FRAME or CLIENT_FRAME,
                 "upstream_tail_bytes": len(pcm) % PCM_CHUNK or PCM_CHUNK,
                 "all_zero": not any(pcm)} for name, pcm in samples]}


class WireObservation:
    def __init__(self, upstream):
        self.upstream = upstream
        self.pcm = hashlib.sha256()
        self.audio_lengths = []
        self.statuses = []
        self.sequences = []
        self.cloud_statuses = []
        self.cloud_error_codes = []
        self.cloud_replacements = 0

    async def send(self, raw):
        await self.upstream.send(raw)
        data = message_object(raw)["payload"]["audio"]
        pcm = base64.b64decode(data["audio"], validate=True)
        self.statuses.append(data["status"])
        self.sequences.append(data["seq"])
        self.audio_lengths.append(len(pcm))
        self.pcm.update(pcm)

    def __aiter__(self):
        return self.observe()

    async def observe(self):
        async for raw in self.upstream:
            self.observe_result(raw)
            yield raw

    def observe_result(self, raw):
        try:
            event = message_object(raw)
            header = event["header"]
            if type(header.get("code")) is int and header["code"] != 0:
                self.cloud_error_codes.append(header["code"])
            if type(header.get("status")) is int:
                self.cloud_statuses.append(header["status"])
            envelope = event.get("payload", {}).get("result") or {}
            if envelope.get("text"):
                result = message_object(base64.b64decode(envelope["text"], validate=True).decode())
                self.cloud_replacements += result.get("pgs", envelope.get("pgs")) == "rpl"
        except (AttributeError, KeyError, TypeError, ValueError):
            pass  # The production parser decides whether this result is usable.


async def run_case(gateway, name, pcm):
    observation = None
    dial_failure = None

    @asynccontextmanager
    async def observe_dial():
        nonlocal observation, dial_failure
        try:
            async with gateway.dial_xfyun() as upstream:
                observation = WireObservation(upstream)
                yield observation
        except (TimeoutError, OSError, WebSocketException) as error:
            if observation is None:
                # Exception details may contain the signed URL.
                response = getattr(error, "response", None)
                dial_failure = {"type": type(error).__name__, "http_status": getattr(response, "status_code", None)}
            raise

    isolated = Gateway(gateway.credentials, dial=observe_dial, final_timeout=gateway.final_timeout)
    loop = asyncio.get_running_loop()
    results = []
    started = stopped = None
    close_code = None
    probe_error = None
    async with serve(isolated.handle, "127.0.0.1", 0, process_request=request_gate,
                     origins=[None], max_size=8192, compression=None, close_timeout=1, logger=WIRE_LOG) as server:
        port = server.sockets[0].getsockname()[1]
        async with connect(f"ws://127.0.0.1:{port}{APP_PATH}", proxy=None, logger=WIRE_LOG) as client:
            async def send():
                nonlocal started, stopped
                await client.send(json.dumps({
                    "mode": "online", "is_speaking": True, "wav_name": name,
                    "wav_format": "pcm", "audio_fs": 16000, "text_mode": "snapshot",
                    "chunk_size": [5, 10, 5], "chunk_interval": 10,
                }))
                started = loop.time()
                for offset in range(0, len(pcm), CLIENT_FRAME):
                    await client.send(pcm[offset:offset + CLIENT_FRAME])
                    await asyncio.sleep(max(0, started + min(offset + CLIENT_FRAME, len(pcm)) / 32000 - loop.time()))
                stopped = loop.time()
                await client.send('{"is_speaking":false}')

            async def receive():
                async for raw in client:
                    results.append((loop.time(), message_object(raw)))

            tasks = [asyncio.create_task(send()), asyncio.create_task(receive())]
            try:
                await asyncio.wait_for(asyncio.gather(*tasks), 23)
            except (TimeoutError, ConnectionClosed, ValueError) as error:
                probe_error = type(error).__name__
            finally:
                close_code = client.close_code
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)

    finals = [(at, event) for at, event in results if event.get("is_final") is True]
    previews = [(at, event) for at, event in results if event.get("is_final") is False]
    final_at, final = finals[0] if len(finals) == 1 else (None, {})
    final_text = final.get("text")
    wire_ok = observation is not None and (
        len(observation.statuses) >= 2
        and observation.statuses == [0] + [1] * (len(observation.statuses) - 2) + [2]
        and observation.sequences == list(range(1, len(observation.statuses) + 1))
        and observation.audio_lengths[-1] == 0
        and observation.audio_lengths[-2] == (len(pcm) % PCM_CHUNK or PCM_CHUNK)
        and observation.pcm.digest() == hashlib.sha256(pcm).digest()
    )
    passed = (wire_ok and observation.cloud_statuses.count(2) == 1 and not observation.cloud_error_codes
              and final_at is not None and stopped is not None and final_at >= stopped
              and close_code == 1000 and probe_error is None
              and final.get("through_samples") == len(pcm) // 2
              and all(event.get("wav_name") == name and event.get("text_mode") == "snapshot" for _, event in results)
              and isinstance(final_text, str) and bool(final_text.strip()) == (name != "silence"))
    failure = None
    if dial_failure:
        failure = "upstream_handshake"
    elif observation and observation.cloud_error_codes:
        failure = "upstream_rejected"
    elif not wire_ok:
        failure = "incomplete_audio_or_early_end"
    elif observation.cloud_statuses.count(2) != 1:
        failure = "missing_cloud_terminal"
    elif not passed:
        failure = "invalid_client_final"
    return {
        "reference": CASES[name][1], "failure_stage": failure,
        "cloud_attempts": int(observation is not None or dial_failure is not None),
        "upstream_statuses": observation.cloud_statuses if observation else [],
        "case": name, "protocol_passed": bool(passed), "error": probe_error, "close_code": close_code,
        "dial_failure": dial_failure, "input_samples": len(pcm) // 2,
        "client_tail_bytes": len(pcm) % CLIENT_FRAME or CLIENT_FRAME,
        "upstream_pcm_exact": bool(wire_ok),
        "upstream_audio_bytes": sum(observation.audio_lengths) if observation else None,
        "upstream_tail_bytes": (observation.audio_lengths[-2] if observation and
                                len(observation.audio_lengths) >= 2 and observation.statuses[-1] == 2 else None),
        "upstream_frames": len(observation.statuses) if observation else 0,
        "upstream_end_frames": observation.statuses.count(2) if observation else 0,
        "upstream_terminal_results": observation.cloud_statuses.count(2) if observation else 0,
        "upstream_revisions": observation.cloud_replacements if observation else 0,
        "upstream_error_codes": observation.cloud_error_codes if observation else [],
        "previews": [event["text"] for _, event in previews if isinstance(event.get("text"), str)],
        "preview_ms": [round((at - started) * 1000) for at, _ in previews] if started else [],
        "final_events": len(finals), "final_text": final_text,
        "through_samples": final.get("through_samples"),
        "first_preview_ms": round((previews[0][0] - started) * 1000) if previews and started else None,
        "stop_to_final_ms": round((final_at - stopped) * 1000) if final_at and stopped else None,
    }


def prompt_credentials():
    if not sys.stdin.isatty():
        raise ValueError("credential prompts require a terminal with echo control")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        labels = ("AppID", "APIKey", "APISecret")
        values = tuple(getpass.getpass(f"{label} (hidden): ").strip() for label in labels)
    # Reuse the same validation as production without persisting the credentials.
    return Credentials.validate(values)


async def run(gateway, samples):
    reports = []
    for name, pcm in samples:
        result = await run_case(gateway, name, pcm)
        reports.append(result)
        if not result["protocol_passed"]:
            break
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("samples", type=Path, help="Directory with mandarin, english, mixed and silence WAV files")
    parser.add_argument("--prompt", action="store_true", help="Read credentials with terminal echo disabled")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--preflight", action="store_true", help="Offline checks only (default)")
    mode.add_argument("--live", action="store_true", help="Send the four approved samples once, stop on failure")
    args = parser.parse_args()
    try:
        samples = approved_samples(args.samples)
        checks = preflight(samples)
        if not args.live:
            print(json.dumps(checks, ensure_ascii=False, indent=2))
            return 0
        if not args.prompt and not all(checks["fields_ready"].values()):
            print(json.dumps({"mode": "live", "failure_stage": "credential_input", "cloud_attempts": 0,
                              "checked_utc": checks["checked_utc"], "fields_ready": checks["fields_ready"],
                              "cases": [], "unattempted": list(CASES)}, indent=2))
            return 2
        credentials = prompt_credentials() if args.prompt else Credentials.environment()
    except ValueError as error:
        parser.error(str(error))
    except (OSError, EOFError, wave.Error, getpass.GetPassWarning):
        parser.error("Cannot read approved WAV or hidden terminal input")
    try:
        reports = asyncio.run(run(Gateway(credentials), samples))
    except Exception:
        parser.error("Probe interrupted. Check the service counter before any further request.")
    print(json.dumps({"mode": "live", "finished_utc": datetime.now(timezone.utc).isoformat(),
                      "cloud_attempts": sum(r["cloud_attempts"] for r in reports),
                      "cases": reports}, ensure_ascii=False, indent=2))
    return 0 if all(report["protocol_passed"] for report in reports) else 1


if __name__ == "__main__":
    raise SystemExit(main())
