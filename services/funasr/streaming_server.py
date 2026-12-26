#!/usr/bin/env python3
"""FunASR online WebSocket transport for one push-to-talk hold per connection."""

import argparse
import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
import logging
from pathlib import Path
import signal

import numpy as np
from funasr import AutoModel
from websockets.asyncio.server import ServerConnection, serve
from websockets.exceptions import ConnectionClosed
from websockets.protocol import State


SAMPLE_RATE = 16000
FRAME_BYTES = 1920  # 60 ms of mono PCM16.
CHUNK_SIZE = [5, 10, 5]
CHUNK_INTERVAL = 10
CHUNK_BYTES = FRAME_BYTES * CHUNK_INTERVAL
MODEL_REVISION = "v2.0.4"
LOG = logging.getLogger("funasr.streaming")


def config(message):
    if not isinstance(message, str):
        raise ValueError("expected a JSON control message")
    data = json.loads(message)
    if not isinstance(data, dict):
        raise ValueError("expected a JSON control object")
    return data


def start_session(message):
    init = config(message)
    if (
        init.get("mode") != "online"
        or init.get("is_speaking") is not True
        or init.get("chunk_size") != CHUNK_SIZE
        or init.get("chunk_interval") != CHUNK_INTERVAL
        or init.get("audio_fs", SAMPLE_RATE) != SAMPLE_RATE
        or init.get("wav_format", "pcm") != "pcm"
    ):
        raise ValueError("expected online mode, [5,10,5]/10, and 16 kHz PCM")
    wav_name = init.get("wav_name", "microphone")
    if not isinstance(wav_name, str):
        raise ValueError("expected a string wav_name")
    return wav_name


class OnlineService:
    def __init__(self, model, worker):
        self.model = model
        # AutoModel generates using mutable runtime config shared by all sessions.
        self.worker = worker

    def recognize(self, pcm, cache, is_final):
        if is_final and 0 < len(pcm) < FRAME_BYTES:
            # Paraformer 1.4.29 skips feature extraction on final inputs shorter
            # than 960 samples. Padding lets it hear the entire short frame.
            pcm = pcm.ljust(FRAME_BYTES, b"\0")
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        result = self.model.generate(
            input=samples,
            cache=cache,
            chunk_size=CHUNK_SIZE.copy(),
            encoder_chunk_look_back=4,
            decoder_chunk_look_back=1,
            is_final=is_final,
        )
        return result[0].get("text", "") if result else ""

    async def handle(self, socket: ServerConnection):
        try:
            wav_name = start_session(await socket.recv())
            await self.transcribe(socket, wav_name)
        except ConnectionClosed:
            return
        except ValueError as error:
            await socket.close(code=1008, reason=str(error)[:120])
        except Exception:
            LOG.exception("Streaming recognition failed for connection %s", socket.id)
            await socket.close(code=1011, reason="streaming recognition failed")

    async def transcribe(self, socket, wav_name):
        cache = {}
        pending = bytearray()
        loop = asyncio.get_running_loop()

        async def send_result(pcm, is_final):
            text = ""
            if pcm or cache:
                text = await loop.run_in_executor(
                    self.worker, self.recognize, pcm, cache, is_final
                )
            if text or is_final:
                await socket.send(json.dumps({
                    "mode": "online",
                    "wav_name": wav_name,
                    "text": text,
                    "is_final": is_final,
                }, ensure_ascii=False))

        async for message in socket:
            # recv() may still yield buffered PCM and a stop after disconnect.
            # Don't queue more work on the sole inference worker for a dead peer.
            if socket.state is not State.OPEN:
                return
            if isinstance(message, str):
                if config(message).get("is_speaking") is not False:
                    raise ValueError("expected is_speaking:false to end the session")
                await send_result(bytes(pending), True)
                return

            if not 0 < len(message) <= FRAME_BYTES or len(message) % 2:
                raise ValueError("expected an aligned PCM frame of up to 1920 bytes")
            pending.extend(message)
            # Count samples so a short final frame remains in the terminal call.
            if len(pending) >= CHUNK_BYTES:
                await send_result(bytes(pending[:CHUNK_BYTES]), False)
                del pending[:CHUNK_BYTES]


def health(socket, request):
    if request.path == "/health":
        response = socket.respond(200, json.dumps({
            "status": "ok",
            "mode": "online",
            "model": "paraformer-zh-streaming",
            "model_revision": MODEL_REVISION,
        }) + "\n")
        del response.headers["Content-Type"]
        response.headers["Content-Type"] = "application/json"
        return response
    return None


async def run(args):
    model = AutoModel(
        model=str(args.model_dir.resolve()), device="cpu", ncpu=args.cpu_threads,
        disable_update=True, disable_pbar=True, disable_log=True,
    )
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="paraformer") as worker:
        service = OnlineService(model, worker)
        # Initialize CPU kernels on the same worker before reporting readiness.
        loop = asyncio.get_running_loop()
        cache = {}
        await loop.run_in_executor(worker, service.recognize, bytes(CHUNK_BYTES), cache, False)
        await loop.run_in_executor(worker, service.recognize, b"", cache, True)

        stopped = asyncio.Event()
        for signum in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(signum, stopped.set)
        async with serve(
            service.handle, "127.0.0.1", args.port, process_request=health,
            compression=None, max_size=8192, close_timeout=2,
        ):
            LOG.info("Ready on ws://127.0.0.1:%d (Paraformer %s)", args.port, MODEL_REVISION)
            await stopped.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--port", type=int, default=18767)
    parser.add_argument("--cpu-threads", type=int, default=4)
    args = parser.parse_args()
    if not (args.model_dir / "model.pt").is_file():
        parser.error("--model-dir must point to a provisioned model from streaming-model.sh")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
