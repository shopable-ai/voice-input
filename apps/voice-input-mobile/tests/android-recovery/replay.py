"""Loopback FunASR protocol fixture. Audio is counted and never retained."""

import asyncio
from collections import deque
from dataclasses import dataclass, field
from hashlib import sha256
import json
from time import monotonic_ns
from uuid import UUID

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed


MAX_PCM_BYTES = 65 * 16000 * 2
PATH = "/"


@dataclass
class Plan:
    text: str = ""
    delay: float = 0
    close_code: int | None = None
    close_during_pcm: bool = False
    abort_transport: bool = False
    duplicate_final: bool = False
    gate: asyncio.Event | None = None


@dataclass
class Attempt:
    attempt_id: str
    plan: Plan
    first_pcm_ns: int | None = None
    first_pcm_samples: int = 0
    stop_ns: int | None = None
    close_ns: int | None = None
    close_code: int | None = None
    injected_code: int | None = None
    transport_aborted: bool = False
    final_at_ns: int | None = None
    final_sent: int = 0
    bytes_received: int = 0
    pcm_messages: int = 0
    pcm_hash: str | None = None


@dataclass
class Replay:
    plans: deque[Plan] = field(default_factory=deque)
    attempts: list[Attempt] = field(default_factory=list)
    unexpected: int = 0
    invalid: int = 0
    min_signal_samples: int = 8
    min_signal_amplitude: int = 32

    def listener(self):
        return serve(self.handle, "127.0.0.1", 0, max_size=8192, max_queue=8,
                     compression=None, close_timeout=1)

    def valid_pcm(self, raw):
        return sum(abs(int.from_bytes(raw[i:i + 2], "little", signed=True)) >= self.min_signal_amplitude
                   for i in range(0, len(raw), 2)) >= self.min_signal_samples

    async def observe_close(self, socket, item):
        await socket.wait_closed()
        item.close_ns = monotonic_ns()
        item.close_code = socket.close_code

    async def handle(self, socket):
        closed = None
        try:
            if socket.request.path != PATH:
                await socket.close(1008)
                return
            hello = json.loads(await asyncio.wait_for(socket.recv(), 5))
            attempt_id = hello["wav_name"]
            if (str(UUID(attempt_id)) != attempt_id or hello.get("mode") != "online"
                    or hello.get("is_speaking") is not True or hello.get("wav_format") != "pcm"
                    or hello.get("audio_fs") != 16000 or hello.get("chunk_size") != [5, 10, 5]
                    or hello.get("chunk_interval") != 10):
                raise ValueError("invalid online start")
            if not self.plans:
                self.unexpected += 1
                await socket.close(1008)
                return
            item = Attempt(attempt_id, self.plans.popleft())
            self.attempts.append(item)
            closed = asyncio.create_task(self.observe_close(socket, item))
            plan = item.plan
            digest = sha256()

            for _ in range(65 * 16000):
                message = await asyncio.wait_for(socket.recv(), 12)
                if isinstance(message, str):
                    if json.loads(message).get("is_speaking") is not False:
                        raise ValueError("invalid online stop")
                    item.stop_ns = monotonic_ns()
                    item.pcm_hash = digest.hexdigest()
                    break
                size = len(message)
                if not size or size > 1920 or size % 2 or item.bytes_received + size > MAX_PCM_BYTES:
                    raise ValueError("invalid PCM frame")
                item.bytes_received += size
                item.pcm_messages += 1
                digest.update(message)
                if item.first_pcm_ns is None and self.valid_pcm(message):
                    item.first_pcm_ns = monotonic_ns()
                    item.first_pcm_samples = size // 2
                if plan.abort_transport:
                    item.transport_aborted = True
                    socket.transport.abort()
                    return
                if plan.close_during_pcm:
                    item.injected_code = plan.close_code
                    await socket.close(plan.close_code)
                    return
            if item.stop_ns is None:
                raise ValueError("missing online stop")
            if plan.gate is not None:
                await asyncio.wait_for(plan.gate.wait(), 60)
            await asyncio.sleep(plan.delay)
            if plan.close_code is not None:
                item.injected_code = plan.close_code
                await socket.close(plan.close_code)
                return

            item.final_at_ns = monotonic_ns()
            final = json.dumps(dict(mode="online", is_final=True, wav_name=attempt_id, text=plan.text))
            for _ in range(2 if plan.duplicate_final else 1):
                await socket.send(final)
                item.final_sent += 1
        except ConnectionClosed:
            pass
        except (TimeoutError, AttributeError, KeyError, TypeError, ValueError):
            self.invalid += 1
            await socket.close(1008)
        finally:
            if closed is not None:
                if not closed.done():
                    await socket.close()
                await closed
