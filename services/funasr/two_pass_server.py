#!/usr/bin/env python3
"""Route 08. One WebSocket per hold, online previews and a full offline decode."""

import argparse
import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
import logging
from pathlib import Path
import signal

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed
from websockets.protocol import State

from two_pass_models import CHUNK_BYTES, FRAME_BYTES, Final, Fixture, load_pair


LOG = logging.getLogger("funasr.two_pass")
PCM_LIMIT = 65 * 16000 * 2
FRAME_LIMIT = 2048
TEXT_LIMIT = 100_000
MAX_SESSIONS = 2


class InvalidRequest(ValueError):
    pass


def control(raw):
    def unique(pairs):
        data = dict(pairs)
        if len(data) != len(pairs):
            raise InvalidRequest()
        return data

    if not isinstance(raw, str):
        raise InvalidRequest()
    try:
        data = json.loads(raw, object_pairs_hook=unique)
    except (ValueError, RecursionError):
        raise InvalidRequest() from None
    if not isinstance(data, dict):
        raise InvalidRequest()
    return data


def start(raw):
    msg = control(raw)
    name = msg.get("wav_name")
    if (not isinstance(name, str) or not 1 <= len(name) <= 256 or not name.isprintable()
            or msg.get("mode") != "online" or msg.get("is_speaking") is not True
            or msg.get("audio_fs") != 16000 or msg.get("wav_format") != "pcm"
            or msg.get("chunk_size") != [5, 10, 5] or msg.get("chunk_interval") != 10
            or msg.get("text_mode", "snapshot") != "snapshot"):
        raise InvalidRequest()
    return name, "text_mode" in msg


def stop(raw, size):
    msg = control(raw)
    count = msg.get("through_samples", size // 2)
    if (msg.keys() - {"is_speaking", "through_samples"} or msg.get("is_speaking") is not False
            or size == 0 or type(count) is not int or count != size // 2):
        raise InvalidRequest()


class TwoPassService:
    def __init__(self, model, worker, *, final_timeout=7, idle_timeout=8):
        self.model = model
        self.worker = worker
        self.sessions = asyncio.Semaphore(MAX_SESSIONS)
        self.inference_lock = asyncio.Lock()
        self.final_timeout = final_timeout
        self.idle_timeout = idle_timeout

    async def infer(self, method, *args):
        # A cancelled Python await cannot interrupt native inference. Keep its
        # slot until the real job exits, with no backlog in the executor.
        await self.inference_lock.acquire()
        try:
            job = asyncio.get_running_loop().run_in_executor(self.worker, method, *args)
        except Exception:
            self.inference_lock.release()
            raise

        def complete(done):
            self.inference_lock.release()
            if not done.cancelled():
                # A disconnected session no longer awaits this future. Consume
                # late exceptions so asyncio won't log raw model diagnostics.
                done.exception()

        job.add_done_callback(complete)
        return await asyncio.shield(job)

    async def handle(self, socket):
        if self.sessions.locked():
            await socket.close(1013, "recognizer busy")
            return
        async with self.sessions:
            try:
                async with asyncio.timeout(80):
                    name, snapshots = start(await asyncio.wait_for(socket.recv(), 5))
                    await self.transcribe(socket, name, snapshots)
            except ConnectionClosed:
                return
            except InvalidRequest:
                await socket.close(1008, "invalid recording")
            except Exception:
                LOG.warning("Recognition unavailable or incomplete")
                await socket.close(1011, "recognition unavailable or incomplete")

    async def transcribe(self, socket, name, snapshots):
        audio = bytearray()
        ready = asyncio.Event()
        loop = asyncio.get_running_loop()
        final_deadline = None

        async def receive():
            nonlocal final_deadline
            frames = 0
            while True:
                async with asyncio.timeout(self.idle_timeout):
                    raw = await socket.recv()
                if isinstance(raw, str):
                    stop(raw, len(audio))
                    final_deadline = loop.time() + self.final_timeout
                    ready.set()
                    # Race the decode against cancellation, extra data or timeout.
                    async with asyncio.timeout_at(final_deadline):
                        await socket.recv()
                    raise InvalidRequest()
                frames += 1
                if (not 0 < len(raw) <= FRAME_BYTES or len(raw) % 2
                        or len(audio) + len(raw) > PCM_LIMIT or frames > FRAME_LIMIT):
                    raise InvalidRequest()
                audio.extend(raw)
                if snapshots:
                    ready.set()
                # recv() may not suspend while draining buffered frames. Give
                # other sessions and cancellation timers a turn during bursts.
                if frames % 64 == 0:
                    await asyncio.sleep(0)

        async def reply(text, count=None):
            if not isinstance(text, str) or len(text.encode("utf-16-le")) > 2 * TEXT_LIMIT:
                raise RuntimeError("invalid snapshot")
            message = dict(mode="online", wav_name=name, text=text, is_final=count is not None)
            if snapshots:
                message["text_mode"] = "snapshot"
            if count is not None:
                message["through_samples"] = count
            await socket.send(json.dumps(message, ensure_ascii=False, separators=(",", ":")))

        async def recognize():
            cache = {}
            offset = 0
            previous = ""
            while final_deadline is None:
                if not snapshots or len(audio) - offset < CHUNK_BYTES:
                    ready.clear()
                    await ready.wait()
                    continue
                chunk = bytes(audio[offset:offset + CHUNK_BYTES])
                offset += CHUNK_BYTES
                async with asyncio.timeout(7):
                    text = await self.infer(self.model.preview, chunk, cache, previous)
                if final_deadline is None and text != previous:
                    await reply(text)
                    previous = text
            # Skip any outstanding draft chunks. The offline model sees the
            # original contiguous buffer including the last partial frame.
            return await self.infer(self.model.finish, bytes(audio))

        reader = asyncio.create_task(receive())
        decoder = asyncio.create_task(recognize())
        try:
            await asyncio.wait((reader, decoder), return_when=asyncio.FIRST_COMPLETED)
            if reader.done():
                reader.result()  # Protocol errors and disconnects take priority.
            final = decoder.result()
            if (final_deadline is None or loop.time() >= final_deadline
                    or not isinstance(final, Final) or type(final.through_samples) is not int
                    or final.through_samples != len(audio) // 2 or (final.text and not any(audio))):
                raise RuntimeError("missing full offline result")
            if socket.state is State.OPEN:
                await reply(final.text, final.through_samples)
        finally:
            reader.cancel()
            decoder.cancel()
            await asyncio.gather(reader, decoder, return_exceptions=True)


def listen(service, port, allowed_origins):
    def gate(socket, request):
        if request.path == "/health":
            status = {"status": "ok", "mode": "2pass", "fixture": isinstance(service.model, Fixture)}
            if status["fixture"]:
                status["scenario"] = service.model.scenario
            response = socket.respond(200, json.dumps(status) + "\n")
            del response.headers["Content-Type"]
            response.headers["Content-Type"] = "application/json"
            response.headers["Cache-Control"] = "no-store"
            return response
        if request.path != "/asr":
            return socket.respond(404, "Not found\n")
        return None

    return serve(service.handle, "127.0.0.1", port, process_request=gate,
                 origins=[None, *allowed_origins], max_size=8192, max_queue=16,
                 compression=None, open_timeout=5, close_timeout=1, logger=LOG)


async def run(args):
    loop = asyncio.get_running_loop()
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="two-pass") as worker:
        if args.fixture:
            model = Fixture(args.fixture)
        else:
            model = await loop.run_in_executor(worker, load_pair, args.online_dir, args.offline_dir,
                                               args.cpu_threads)
        stopped = asyncio.Event()
        for sig in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(sig, stopped.set)
        async with listen(TwoPassService(model, worker), args.port, args.allow_origin):
            LOG.info("Ready on ws://127.0.0.1:%d/asr (fixture=%s)", args.port, args.fixture)
            await stopped.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18808)
    parser.add_argument("--online-dir", type=Path)
    parser.add_argument("--offline-dir", type=Path)
    parser.add_argument("--cpu-threads", type=int, default=4)
    parser.add_argument("--allow-origin", action="append", default=[], help="Exact browser Origin, repeatable")
    parser.add_argument("--fixture", choices=("revise", "silence", "short", "fail"))
    args = parser.parse_args()
    if not 1 <= args.port <= 65535 or not 1 <= args.cpu_threads <= 16:
        parser.error("expected port 1..65535 and cpu-threads 1..16")
    if args.fixture and (args.online_dir or args.offline_dir):
        parser.error("fixture and model directories are mutually exclusive")
    if not args.fixture and not (args.online_dir and args.offline_dir):
        parser.error("provide both --online-dir and --offline-dir or an explicit --fixture")
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    try:
        asyncio.run(run(args))
    except ValueError as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
