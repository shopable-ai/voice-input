#!/usr/bin/env python3
"""One Voice Input recording per XFYUN IAT V2.0 WebSocket task."""

import argparse
import asyncio
import base64
from dataclasses import dataclass
from email.utils import formatdate
import hmac
import json
import logging
import os
import re
import signal
from urllib.parse import urlencode

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, WebSocketException


HOST = "iat.cn-huabei-1.xf-yun.com"
PATH = "/v1"
APP_PATH = "/asr"
PCM_CHUNK = 1280  # 40 ms of 16 kHz mono PCM16.
PCM_LIMIT = 16_000 * 2 * 60
TEXT_LIMIT = 100_000
ENV_NAMES = ("XFYUN_IAT_APP_ID", "XFYUN_IAT_API_KEY", "XFYUN_IAT_API_SECRET")
LOG = logging.getLogger("voice_input.xfyun_iat_v2")
# The transport logs the signed request line and frame payloads at DEBUG.
# Keep it detached even if the embedding application enables root logging.
WIRE_LOG = logging.Logger("voice_input.xfyun_iat_v2.wire")
WIRE_LOG.disabled = True


class FixedEndpoint(connect):
    def process_redirect(self, exc):
        # One signed request to the selected service, even on HTTP 3xx.
        return exc


class ClientProtocolError(ValueError):
    pass


class UpstreamError(ValueError):
    pass


@dataclass(frozen=True, repr=False)
class Credentials:
    app_id: str
    api_key: str
    api_secret: str

    @classmethod
    def environment(cls):
        return cls.validate(tuple(os.environ.get(name, "").strip() for name in ENV_NAMES))

    @staticmethod
    def valid(value):
        return bool(re.fullmatch(r"[A-Za-z0-9_.~+/=-]{1,256}", value))

    @classmethod
    def validate(cls, values):
        for name, value in zip(ENV_NAMES, values, strict=True):
            if not cls.valid(value):
                raise ValueError(f"Set a valid {name} before starting the gateway")
        return cls(*values)

    def signed_url(self, date=None):
        date = date or formatdate(usegmt=True)
        source = f"host: {HOST}\ndate: {date}\nGET {PATH} HTTP/1.1"
        signature = base64.b64encode(hmac.digest(self.api_secret.encode(), source.encode(), "sha256")).decode()
        auth = (f'api_key="{self.api_key}", algorithm="hmac-sha256", '
                f'headers="host date request-line", signature="{signature}"')
        query = urlencode({"host": HOST, "date": date, "authorization": base64.b64encode(auth.encode()).decode()})
        return f"wss://{HOST}{PATH}?{query}"


def message_object(raw):
    if not isinstance(raw, str):
        raise ValueError("expected a text frame")
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("expected an object")
    return data


def open_recording(raw):
    try:
        msg = message_object(raw)
        wav_name = msg.get("wav_name")
        if (not isinstance(wav_name, str) or not 1 <= len(wav_name) <= 256
                or msg.get("mode") != "online" or msg.get("is_speaking") is not True
                or msg.get("wav_format") != "pcm" or msg.get("audio_fs") != 16000
                or msg.get("text_mode") not in (None, "snapshot")):
            raise ValueError()
        return wav_name, msg.get("text_mode") == "snapshot"
    except ValueError:
        raise ClientProtocolError("invalid start message") from None


def is_stop(raw):
    if not isinstance(raw, str):
        return False
    try:
        if message_object(raw).get("is_speaking") is False:
            return True
    except ValueError:
        pass
    raise ClientProtocolError("invalid stop message")


def audio_frame(app_id, seq, status, pcm):
    result = {
        "header": {"app_id": app_id, "status": status},
        "payload": {"audio": {"encoding": "raw", "sample_rate": 16000, "channels": 1,
                              "bit_depth": 16, "seq": seq, "status": status,
                              "audio": base64.b64encode(pcm).decode()}},
    }
    if status == 0:
        result["parameter"] = {"iat": {
            "domain": "spark_asr_v2", "language": "zh_cn", "accent": "mandarin",
            "bos": 60000, "eos": 60000, "dwa": "wpgs",
            "result": {"encoding": "utf8", "compress": "raw", "format": "json"},
        }}
    return json.dumps(result, separators=(",", ":"))


class Transcript:
    def __init__(self):
        self.parts = {}
        self.seen = set()
        self.sequence = -1
        self.latest = None
        self.sid = None

    def accept(self, raw):
        try:
            event = message_object(raw)
            header = event["header"]
            sid = header.get("sid")
            if sid is not None:
                if not isinstance(sid, str) or not sid or self.sid not in (None, sid):
                    raise ValueError()
                self.sid = sid
            code, status = header["code"], header["status"]
            if type(code) is not int or code != 0 or type(status) is not int or status not in (0, 1, 2):
                raise ValueError()
            envelope = event.get("payload", {}).get("result")
            if envelope is not None:
                encoded = envelope.get("text", "")
                if not isinstance(encoded, str):
                    raise ValueError()
                if encoded:
                    result = message_object(base64.b64decode(encoded, validate=True).decode())
                    ret = result.get("ret", 0)
                    if type(ret) is not int or ret != 0:
                        raise ValueError()
                    sequence = result.get("sn", envelope.get("seq"))
                    if type(sequence) is not int or not 0 <= sequence <= 999999:
                        raise ValueError()
                    # A stale result must not contribute either text or terminal status.
                    if sequence < self.sequence:
                        return None
                    mode = result.get("pgs", envelope.get("pgs", "apd"))
                    if mode not in ("apd", "rpl"):
                        raise ValueError()
                    if not isinstance(result["ws"], list):
                        raise ValueError()
                    words = []
                    for token in result["ws"]:
                        best = token["cw"][0]["w"]
                        if not isinstance(best, str):
                            raise ValueError()
                        words.append(best)
                    text, replacement = "".join(words), None
                    if mode == "rpl":
                        rg = result.get("rg", envelope.get("rg"))
                        if (not isinstance(rg, list) or len(rg) != 2 or any(type(n) is not int for n in rg)
                                or not 0 <= rg[0] <= rg[1] < sequence):
                            raise ValueError()
                        replacement = tuple(rg)
                    if sequence == self.sequence:
                        if self.latest != (text, replacement):
                            raise ValueError()
                    else:
                        if replacement is not None:
                            start, end = replacement
                            # A previous replacement can remove parts without erasing their history.
                            if end - start + 1 > len(self.seen) or any(
                                    key not in self.seen for key in range(start, end + 1)):
                                raise ValueError()
                            replaced = [key for key in self.parts if start <= key <= end]
                            if not replaced:
                                raise ValueError()
                            for key in replaced:
                                del self.parts[key]
                        self.parts[sequence] = text
                        self.seen.add(sequence)
                        self.sequence = sequence
                        self.latest = text, replacement
                elif "seq" in envelope:
                    sequence = envelope["seq"]
                    if type(sequence) is not int or not 0 <= sequence <= 999999:
                        raise ValueError()
                    if sequence < self.sequence:
                        return None
            text = "".join(self.parts[key] for key in sorted(self.parts))
            if len(text) > TEXT_LIMIT or len(self.parts) > 4096:
                raise ValueError()
            return text, status == 2
        except (AttributeError, IndexError, KeyError, TypeError, ValueError):
            raise UpstreamError("invalid or unsuccessful XFYUN result") from None


class Gateway:
    def __init__(self, credentials, dial=None, *, pace=0.040, final_timeout=10):
        self.credentials = credentials
        self.dial = dial or self.dial_xfyun
        self.pace = pace
        self.final_timeout = final_timeout

    def dial_xfyun(self):
        return FixedEndpoint(self.credentials.signed_url(), open_timeout=4, close_timeout=1,
                             compression=None, max_size=512_000, logger=WIRE_LOG)

    async def handle(self, downstream):
        try:
            wav_name, snapshots = open_recording(await asyncio.wait_for(downstream.recv(), 5))

            async def reply(text, *, final=False, samples=0):
                data = {"mode": "online", "wav_name": wav_name, "text": text, "is_final": final}
                if snapshots:
                    data["text_mode"] = "snapshot"
                if final:
                    data["through_samples"] = samples
                await downstream.send(json.dumps(data, ensure_ascii=False, separators=(",", ":")))

            first = await asyncio.wait_for(downstream.recv(), 8)
            if is_stop(first):
                await reply("", final=True)
                return
            check_pcm(first)
            async with self.dial() as upstream:
                if downstream.close_code is None:
                    await self.transcribe(downstream, upstream, first, reply, snapshots)
        except ClientProtocolError as error:
            await downstream.close(code=1008, reason=str(error))
        except ConnectionClosed:
            return
        except (OSError, TimeoutError, UpstreamError, WebSocketException):
            LOG.warning("XFYUN transcription unavailable or incomplete")
            await downstream.close(code=1011, reason="recognition unavailable or incomplete")

    async def transcribe(self, downstream, upstream, first, reply, snapshots):
        pcm_bytes = 0
        seq = 0
        deadline = None
        next_slot = earliest_send = 0.0
        buffer = bytearray()
        loop = asyncio.get_running_loop()

        async def frame(pcm, *, final=False):
            nonlocal seq, deadline, next_slot, earliest_send
            if not final:
                # Advance from the scheduled slot to avoid accumulating timer jitter.
                # Rebase after idle input and limit catch-up to 10% per frame.
                now = loop.time()
                slot = max(now, next_slot)
                delay = max(slot, earliest_send) - now
                if delay > 0:
                    await asyncio.sleep(delay)
                next_slot = slot + self.pace
                earliest_send = loop.time() + self.pace * 0.9
            if downstream.close_code is not None:
                raise UpstreamError("client closed")
            status = 2 if final else (0 if seq == 0 else 1)
            seq += 1
            try:
                await upstream.send(audio_frame(self.credentials.app_id, seq, status, pcm))
                if final:
                    deadline = loop.time() + self.final_timeout
            except ConnectionClosed:
                raise UpstreamError("closed while sending audio") from None

        async def send_audio():
            nonlocal pcm_bytes
            message = first
            while True:
                if is_stop(message):
                    if buffer:
                        await frame(bytes(buffer))
                    await frame(b"", final=True)
                    await asyncio.sleep(self.final_timeout)
                    raise TimeoutError("no cloud final")
                check_pcm(message)
                pcm_bytes += len(message)
                if pcm_bytes > PCM_LIMIT:
                    raise ClientProtocolError("audio exceeds XFYUN 60-second limit")
                buffer.extend(message)
                while len(buffer) >= PCM_CHUNK:
                    await frame(bytes(buffer[:PCM_CHUNK]))
                    del buffer[:PCM_CHUNK]
                try:
                    message = await asyncio.wait_for(downstream.recv(), 8)
                except ConnectionClosed:
                    return  # Closing the client also closes the cloud task.

        async def read_results():
            transcript = Transcript()
            previous = ""
            try:
                async for raw in upstream:
                    result = transcript.accept(raw)
                    if result is None:
                        continue
                    text, final = result
                    if final:
                        if deadline is None or downstream.close_code is not None:
                            raise UpstreamError("upstream ended before stop")
                        if loop.time() >= deadline:
                            raise TimeoutError("late cloud final")
                        await reply(text, final=True, samples=pcm_bytes // 2)
                        return
                    if snapshots and text != previous:
                        await reply(text)
                        previous = text
            except ConnectionClosed:
                if downstream.close_code is not None:
                    return
            raise UpstreamError("upstream disconnected before final")

        tasks = [asyncio.create_task(send_audio()), asyncio.create_task(read_results()),
                 asyncio.create_task(downstream.wait_closed())]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


def check_pcm(raw):
    if not isinstance(raw, bytes) or not 0 < len(raw) <= 1920 or len(raw) % 2:
        raise ClientProtocolError("invalid PCM frame")


def request_gate(connection, request):
    if request.path == "/health":
        # Configuration is present. This endpoint does not authenticate upstream.
        response = connection.respond(200, '{"status":"configured","model":"spark_asr_v2"}\n')
        del response.headers["Content-Type"]
        response.headers["Content-Type"] = "application/json"
        response.headers["Cache-Control"] = "no-store"
        return response
    if request.path != APP_PATH:
        return connection.respond(404, "Not found\n")
    return None


async def run(credentials, port, allowed_origins):
    stopped = asyncio.Event()
    for name in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(name, stopped.set)
    gateway = Gateway(credentials)
    async with serve(gateway.handle, "127.0.0.1", port, process_request=request_gate,
                     origins=[None, *allowed_origins],
                     max_size=8192, compression=None, close_timeout=1, logger=WIRE_LOG):
        LOG.info("Configured on loopback port %d", port)
        await stopped.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18769)
    parser.add_argument("--private-lan", metavar="DIRECTORY", help="Opt in to the dedicated TLS listener for one LAN phone")
    parser.add_argument("--allow-origin", action="append", default=[],
                        help="Exact trusted browser Origin, repeatable. Native clients are allowed without Origin.")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("port must be between 1 and 65535")
    try:
        credentials = Credentials.environment()
    except ValueError as error:
        parser.error(str(error))
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    if args.private_lan:
        if args.allow_origin or args.port != 18769:
            parser.error("The private listener fixes its port and Android Origin")
        from lan import run_private
        asyncio.run(run_private(Gateway(credentials), args.private_lan, WIRE_LOG))
    else:
        asyncio.run(run(credentials, args.port, args.allow_origin))


if __name__ == "__main__":
    main()
