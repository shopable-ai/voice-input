"""Loopback-only FunASR experiment. The deployed listener is unchanged."""

import asyncio
from collections import OrderedDict, deque
from dataclasses import dataclass, field
import json
import time
from uuid import UUID

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

from streaming_server import CHUNK_BYTES, FRAME_BYTES, config, start_session

MAX_PCM_BYTES = 65 * 16000 * 2
RECORDING_BLOCKS = MAX_PCM_BYTES // CHUNK_BYTES + 1  # Includes the final call.
MAX_PENDING_RESULTS = 13


def attempt_id(hello):
    value = start_session(hello)
    if str(UUID(value)) != value:
        raise ValueError('expected a canonical UUID in wav_name')
    return value


class Trace:
    def __init__(self, output):
        self.output = output

    def __call__(self, component, event, attempt=None, **details):
        if self.output is not None:
            print(json.dumps(dict(component=component, event=event, attemptId=attempt,
                                  monoNs=time.monotonic_ns(), **details)), file=self.output)


@dataclass(frozen=True)
class Limits:
    sessions: int = 8
    total_pending: int = 36
    session_pending: int = 12
    wait_seconds: float = 12

    @classmethod
    def voice_input(cls, wait_seconds=12):
        # Android retries can send a sealed recording as fast as the socket accepts it.
        # Keep a full recording per session and a global PCM budget for three of them.
        return cls(total_pending=3 * RECORDING_BLOCKS, session_pending=RECORDING_BLOCKS,
                   wait_seconds=wait_seconds)

    def __post_init__(self):
        if min(self.sessions, self.total_pending, self.session_pending) < 1 or not 0 < self.wait_seconds < 70:
            raise ValueError('invalid lab limits')


@dataclass
class Block:
    index: int
    pcm: bytes
    final: bool
    queued_at: float


@dataclass(eq=False)
class Session:
    attempt: str
    results: asyncio.Queue
    failure: asyncio.Future
    waiting: deque = field(default_factory=deque)
    cache: dict = field(default_factory=dict)
    timer: asyncio.TimerHandle | None = None
    active: bool = True
    running: bool = False


class BoundedListener:
    def __init__(self, recognize, executor, trace, limits=Limits()):
        self.recognize = recognize
        self.executor = executor
        self.trace = trace
        self.limits = limits
        self.sessions = set()
        self.ready = OrderedDict()
        self.pending = 0
        self.available = asyncio.Event()
        self.stopping = False
        self.loop = asyncio.get_running_loop()

    def note(self, session, event, **details):
        self.trace('service', event, session.attempt, pending=self.pending,
                   sessionPending=len(session.waiting), sessions=len(self.sessions), **details)

    def abort(self, session, reason):
        if not session.active:
            return
        session.active = False
        self.sessions.remove(session)
        self.ready.pop(session, None)
        removed = len(session.waiting)
        self.pending -= removed
        session.waiting.clear()
        self.arm_wait_timer(session)
        while not session.results.empty():
            session.results.get_nowait()
        if not session.running:
            session.cache.clear()
        self.note(session, 'work_reclaimed', reason=reason, removed=removed,
                  running=int(session.running))

    def reject(self, session, reason, code=1013):
        # A queued timer callback may run after the connection has closed.
        if not session.active or session.failure.done():
            return
        self.note(session, 'overload' if code == 1013 else 'failed', reason=reason)
        self.abort(session, reason)
        session.failure.set_result((code, reason))

    def arm_wait_timer(self, session):
        if session.timer is not None:
            session.timer.cancel()
            session.timer = None
        if session.waiting:
            deadline = session.waiting[0].queued_at + self.limits.wait_seconds
            session.timer = self.loop.call_at(deadline, self.reject, session, 'queue wait expired')

    def enqueue(self, session, index, pcm, final):
        self.note(session, 'block_ready', block=index, bytes=len(pcm), final=final)
        if self.pending >= self.limits.total_pending:
            self.reject(session, 'global queue full')
            return False
        if len(session.waiting) >= self.limits.session_pending:
            self.reject(session, 'session queue full')
            return False
        session.waiting.append(Block(index, pcm, final, self.loop.time()))
        self.pending += 1
        if len(session.waiting) == 1:
            if not session.running:
                self.ready[session] = None
            self.arm_wait_timer(session)
        self.note(session, 'block_enqueued', block=index, bytes=len(pcm), final=final)
        self.available.set()
        return True

    async def run_worker(self):
        # Only this coroutine submits to the executor. A disconnected call may finish
        # on the thread, so releasing a session never starts a second call in parallel.
        while not self.stopping:
            await self.available.wait()
            while self.ready:
                session, _ = self.ready.popitem(last=False)
                block = session.waiting[0]
                if self.loop.time() - block.queued_at >= self.limits.wait_seconds:
                    self.reject(session, 'queue wait expired')
                    continue
                session.waiting.popleft()
                self.pending -= 1
                self.arm_wait_timer(session)
                session.running = True
                self.note(session, 'block_started', block=block.index, final=block.final)
                try:
                    text = ''
                    if block.pcm or session.cache:
                        text = await self.loop.run_in_executor(
                            self.executor, self.recognize, block.pcm, session.cache, block.final,
                        )
                except Exception:
                    if session.active:
                        self.reject(session, 'inference failed', code=1011)
                else:
                    if session.active and (text or block.final):
                        try:
                            session.results.put_nowait((text, block.final))
                        except asyncio.QueueFull:
                            self.reject(session, 'result queue full')
                finally:
                    session.running = False
                    self.note(session, 'block_finished', block=block.index, final=block.final,
                              abandoned=not session.active)
                    if session.active and session.waiting:
                        self.ready[session] = None
                    elif not session.active:
                        session.cache.clear()
            self.available.clear()

    def stop_worker(self):
        self.stopping = True
        self.available.set()

    async def read(self, socket, session):
        pcm = bytearray()
        index = frames = total = 0
        last_pcm_at = None
        stopped = False
        while True:
            message = await (socket.recv() if stopped else asyncio.wait_for(socket.recv(), 5))
            if stopped:
                raise ValueError('data received after stop')
            if isinstance(message, str):
                if config(message).get('is_speaking') is not False:
                    raise ValueError('expected stop marker')
                stopped = True
                self.note(session, 'last_pcm', frames=frames, bytes=total, receivedMonoNs=last_pcm_at)
                self.note(session, 'stop_received', frames=frames, bytes=total,
                          running=int(session.running))
                if not self.enqueue(session, index, bytes(pcm), True):
                    return
                continue
            if not 0 < len(message) <= FRAME_BYTES or len(message) % 2:
                raise ValueError('invalid PCM frame')
            frames += 1
            last_pcm_at = time.monotonic_ns()
            total += len(message)
            if total > MAX_PCM_BYTES:
                raise ValueError('PCM limit exceeded')
            if frames == 1:
                self.note(session, 'first_pcm', bytes=len(message))
            pcm.extend(message)
            if len(pcm) >= CHUNK_BYTES:
                if not self.enqueue(session, index, bytes(pcm[:CHUNK_BYTES]), False):
                    return
                index += 1
                del pcm[:CHUNK_BYTES]

    async def send(self, socket, session):
        while True:
            text, final = await session.results.get()
            await socket.send(json.dumps(dict(mode='online', wav_name=session.attempt,
                                              text=text, is_final=final), ensure_ascii=False))
            if final:
                self.note(session, 'final_sent')
                return

    async def handle(self, socket):
        session = None
        tasks = []
        close_code = 1000
        reason = 'finished'
        try:
            attempt = attempt_id(await asyncio.wait_for(socket.recv(), 5))
            if len(self.sessions) >= self.limits.sessions:
                self.trace('service', 'overload', attempt, reason='session limit',
                           sessions=len(self.sessions), pending=self.pending)
                await socket.close(1013, 'session limit')
                return
            session = Session(attempt, asyncio.Queue(maxsize=MAX_PENDING_RESULTS),
                              self.loop.create_future())
            self.sessions.add(session)
            self.note(session, 'accepted')
            tasks = [asyncio.create_task(self.read(socket, session)),
                     asyncio.create_task(self.send(socket, session))]
            done, _ = await asyncio.wait([*tasks, session.failure], return_when=asyncio.FIRST_COMPLETED)
            if session.failure in done:
                close_code, reason = session.failure.result()
            else:
                for task in done:
                    task.result()
        except ConnectionClosed as error:
            reason = 'peer closed'
            close_code = error.rcvd.code if error.rcvd else 1006
        except (ValueError, TimeoutError):
            close_code, reason = 1008, 'invalid or idle stream'
        finally:
            if session is not None:
                self.abort(session, reason)
                session.failure.cancel()
                self.note(session, 'closed', code=close_code, reason=reason)
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            if close_code in (1008, 1011, 1013):
                await socket.close(close_code, reason)


def close_status(error):
    if error.rcvd is not None:
        code = error.rcvd.code
        if code in (1000, 1001, 1008, 1009, 1011, 1013):
            return code
    return 1011


def relay_handler(upstream_url, trace):
    """New loopback listener using the earlier asr_probe.py bidirectional relay."""
    async def relay(client):
        attempt = None
        try:
            hello = await asyncio.wait_for(client.recv(), 5)
            attempt = attempt_id(hello)
            async with connect(upstream_url, compression=None, max_queue=4, close_timeout=1) as upstream:
                await upstream.send(hello)
                trace('relay', 'hello_forwarded', attempt)

                async def pump(source, target, direction):
                    frames = total = 0
                    saw_partial = False
                    source_side, target_side = ('client', 'service') if direction == 'upstream' else ('service', 'client')
                    while True:
                        try:
                            message = await source.recv()
                        except ConnectionClosed as error:
                            return time.monotonic_ns(), source_side, error, target
                        event = None
                        details = {}
                        if direction == 'upstream':
                            if isinstance(message, bytes):
                                frames += 1
                                total += len(message)
                                if frames == 1:
                                    event = 'first_pcm'
                                    details = dict(frames=frames, bytes=total)
                            elif config(message).get('is_speaking') is False:
                                event = 'stop'
                                details = dict(frames=frames, bytes=total)
                        else:
                            result = config(message)
                            if result.get('is_final') is True:
                                event = 'final'
                            elif not saw_partial and result.get('text'):
                                event = 'partial'
                                saw_partial = True
                        if event:
                            trace('relay', f'{event}_received', attempt, **details)
                        try:
                            await target.send(message)
                        except ConnectionClosed as error:
                            return time.monotonic_ns(), target_side, error, source
                        if event:
                            trace('relay', f'{event}_forwarded', attempt, **details)

                tasks = [asyncio.create_task(pump(client, upstream, 'upstream')),
                         asyncio.create_task(pump(upstream, client, 'downstream'))]
                try:
                    done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                    _, side, error, peer = min((task.result() for task in done), key=lambda item: item[0])
                    code = close_status(error)
                    trace('relay', 'close_observed', attempt, side=side, code=code,
                          observedCode=error.rcvd.code if error.rcvd else 1006)
                finally:
                    for task in tasks:
                        task.cancel()
                    await asyncio.gather(*tasks, return_exceptions=True)
                await peer.close(code)
                trace('relay', 'close_forwarded', attempt, side=side, code=code)
        except ConnectionClosed:
            pass
        except (ValueError, TimeoutError):
            await client.close(1008, 'invalid or idle relay stream')
        except OSError:
            await client.close(1011, 'upstream unavailable')
        finally:
            if attempt is not None:
                trace('relay', 'closed', attempt)

    return relay
