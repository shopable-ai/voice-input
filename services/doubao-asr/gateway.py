#!/usr/bin/env python3
"""One Voice Input recording per Doubao ASR 2.0 optimized streaming connection."""

import argparse
import asyncio
import json
import logging
import os
import re
import signal

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import WebSocketException
from websockets.protocol import State

import doubao


LOOPBACK = "127.0.0.1"
PCM_LIMIT = 16_000 * 2 * 65
LOG = logging.getLogger("voice_input.doubao_asr")
LOG.setLevel(logging.WARNING)  # Never inherit debug logging of WebSocket headers or PCM.


class ClientError(ValueError):
    pass


class DirectConnection(connect):
    def process_redirect(self, exc):
        # Never follow HTTP redirects with credentials or a pending recording.
        return exc


def upstream_connection(url, api_key):
    return DirectConnection(url, additional_headers=doubao.headers(api_key), proxy=None,
                            open_timeout=4, close_timeout=1, compression=None,
                            max_size=doubao.WIRE_LIMIT, logger=LOG)


def control(raw):
    if isinstance(raw, str):
        try:
            data = json.loads(raw)
            if isinstance(data, dict):
                return data
        except (ValueError, RecursionError):
            pass
    raise ClientError("invalid control frame")


def recording(raw):
    msg = control(raw)
    name = msg.get("wav_name")
    if (not isinstance(name, str) or not 1 <= len(name) <= 256 or not name.strip()
            or re.search(r"[\ud800-\udfff]", name)
            or msg.get("mode") != "online" or msg.get("is_speaking") is not True
            or msg.get("audio_fs") != 16000 or msg.get("wav_format") != "pcm"
            or msg.get("text_mode") not in (None, "snapshot")):
        raise ClientError("invalid start message")
    return name, msg.get("text_mode") == "snapshot"


def is_stop(raw):
    if isinstance(raw, bytes):
        if not 0 < len(raw) <= 1920 or len(raw) % 2:
            raise ClientError("invalid PCM frame")
        return False
    msg = control(raw)
    if len(msg) != 1 or msg.get("is_speaking") is not False:
        raise ClientError("invalid stop message")
    return True


class Gateway:
    def __init__(self, dial, *, enable_ddc=False, pace=doubao.CHUNK / 32_000, final_timeout=7):
        self.dial = dial
        self.enable_ddc = enable_ddc
        self.pace = pace
        self.final_timeout = final_timeout

    async def handle(self, client):
        try:
            name, snapshots = recording(await asyncio.wait_for(client.recv(), 5))

            async def reply(text, samples=None):
                msg = {"mode": "online", "wav_name": name, "text": text, "is_final": samples is not None}
                if snapshots:
                    msg["text_mode"] = "snapshot"
                if samples is not None:
                    msg["through_samples"] = samples
                await client.send(json.dumps(msg, ensure_ascii=False, separators=(",", ":")))

            first = await asyncio.wait_for(client.recv(), 8)
            if is_stop(first):
                await reply("", 0)
                return
            if client.state is not State.OPEN:
                return
            async with asyncio.timeout(85), self.dial() as upstream:
                if client.state is State.OPEN:
                    await self.transcribe(client, upstream, first, reply, snapshots)
        except ClientError as exc:
            await client.close(code=1008, reason=str(exc))
        except (OSError, TimeoutError, doubao.ProtocolError, WebSocketException):
            if client.state is State.OPEN:
                await client.close(code=1011, reason="recognition unavailable or incomplete")

    async def transcribe(self, client, upstream, first, reply, snapshots):
        transcript = doubao.Transcript()
        await upstream.send(doubao.start_frame(self.enable_ddc))
        acknowledged = asyncio.Event()
        tail_samples = None

        async def upload():
            nonlocal tail_samples
            await acknowledged.wait()
            loop = asyncio.get_running_loop()
            next_send = loop.time()
            received = sent = 0
            pending = bytearray()
            raw = first
            while True:
                stop = is_stop(raw)
                if not stop:
                    received += len(raw)
                    if received > PCM_LIMIT:
                        raise ClientError("recording too long")
                    pending.extend(raw)
                # Reserve up to 200 ms. Even an exact multiple ends on real audio.
                while len(pending) > doubao.CHUNK or (stop and pending):
                    last = stop and len(pending) <= doubao.CHUNK
                    chunk = bytes(pending[:doubao.CHUNK])
                    del pending[:doubao.CHUNK]
                    await asyncio.sleep(max(0, next_send - loop.time()))
                    if client.state is not State.OPEN:
                        return
                    await upstream.send(doubao.audio_frame(chunk, last=last))
                    sent += len(chunk)
                    next_send = loop.time() + self.pace
                if stop:
                    if sent != received:
                        raise doubao.ProtocolError("incomplete upload")
                    tail_samples = sent // 2
                    # Closing cancels. Any additional client message invalidates this recording.
                    await asyncio.wait_for(client.recv(), self.final_timeout)
                    raise ClientError("message after stop")
                raw = await asyncio.wait_for(client.recv(), 8)

        async def download():
            ack = transcript.accept(await asyncio.wait_for(upstream.recv(), 4))
            if ack.last or ack.text:
                raise doubao.ProtocolError("invalid acknowledgement")
            acknowledged.set()
            previous = ""
            while True:
                result = transcript.accept(await upstream.recv())
                if result.last:
                    result.check_tail(tail_samples)
                    return result.text
                if snapshots and result.text is not None and result.text != previous:
                    await reply(result.text)
                    previous = result.text

        sender = asyncio.create_task(upload())
        reader = asyncio.create_task(download())
        closed = asyncio.create_task(client.wait_closed())
        tasks = (sender, reader, closed)
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            if closed in done or client.state is not State.OPEN:
                return
            if sender in done:
                sender.result()
                return
            await reply(reader.result(), tail_samples)
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


def listener(gateway, port, origins, *, fixture=False):
    def gate(connection, request):
        if request.path == "/health":
            status = {"status": "fixture" if fixture else "configured", "model": "bigmodel_async",
                      "enable_nonstream": True, "enable_ddc": gateway.enable_ddc}
            response = connection.respond(200, json.dumps(status) + "\n")
            del response.headers["Content-Type"]
            response.headers["Content-Type"] = "application/json"
            response.headers["Cache-Control"] = "no-store"
            return response
        if request.path != "/asr":
            return connection.respond(404, "Not found\n")

    return serve(gateway.handle, LOOPBACK, port, process_request=gate, origins=[None, *origins],
                 max_size=8192, compression=None, close_timeout=1, logger=LOG)


def arguments(parser, default_port):
    parser.add_argument("--port", type=int, default=default_port)
    parser.add_argument("--allow-origin", action="append", default=[], help="Exact browser Origin, repeatable")
    parser.add_argument("--enable-ddc", action="store_true", help="Enable optional speech disfluency removal")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("invalid port")
    return args


async def run(gateway, args, *, fixture=False):
    stopped = asyncio.Event()
    for signum in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(signum, stopped.set)
    async with listener(gateway, args.port, args.allow_origin, fixture=fixture):
        mode = "offline fixture" if fixture else "CLOUD"
        print(f"Doubao 07 {mode} ws://{LOOPBACK}:{args.port}/asr", flush=True)
        await stopped.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--cloud", action="store_true", required=True,
                        help="Send recordings to the paid cloud API. For offline testing use fixture.py.")
    args = arguments(parser, 18787)
    api_key = os.environ.get("DOUBAO_ASR_API_KEY", "")
    if not re.fullmatch(r"[!-~]{1,512}", api_key):
        parser.error("missing or invalid DOUBAO_ASR_API_KEY")
    gateway = Gateway(lambda: upstream_connection(doubao.ENDPOINT, api_key), enable_ddc=args.enable_ddc)
    asyncio.run(run(gateway, args))


if __name__ == "__main__":
    main()
