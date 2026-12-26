"""Deterministic fault injection and mobile-controller integration for the lab."""

import asyncio
import json
from pathlib import Path
import threading
from uuid import uuid4

from listener import BoundedListener, Limits, MAX_PCM_BYTES, RECORDING_BLOCKS, Session
from replay import CHUNK_BYTES, FRAME_BYTES, hello, listeners, ms, replay, statistics
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed


class Observed:
    def __init__(self, trace):
        self.trace = trace
        self.events = []
        self.changed = asyncio.Event()

    def __call__(self, component, event, attempt=None, **fields):
        self.events.append(dict(component=component, event=event, attemptId=attempt, **fields))
        self.trace(component, event, attempt, **fields)
        self.changed.set()

    def select(self, component, event, attempt):
        return [item for item in self.events if item['component'] == component and
                item['event'] == event and item['attemptId'] == attempt]

    async def expect(self, event, attempt, component='service'):
        async with asyncio.timeout(5):
            while not (items := self.select(component, event, attempt)):
                await self.changed.wait()
                self.changed.clear()
        return items[0]


class Fixture:
    def __init__(self):
        self.release = threading.Event()
        self.worker = None

    def recognize(self, audio, cache, final):
        thread = threading.get_ident()
        if self.worker is not None:
            assert self.worker == thread
        self.worker = thread
        marker = int.from_bytes(audio[:2], 'little') if audio else cache['marker']
        assert cache.setdefault('marker', marker) == marker
        size = cache.get('bytes', 0) + len(audio)
        cache['bytes'] = size
        if marker == 1 and size == CHUNK_BYTES:
            assert self.release.wait(12), 'test did not release the blocked inference'
        return f'夹具确认{size}' if final else ''


def pcm(marker, blocks, tail=46):
    return marker.to_bytes(2, 'little') * ((blocks * CHUNK_BYTES + tail) // 2)


async def send(socket, attempt, data, *, stop=True):
    await socket.send(hello(attempt))
    for offset in range(0, len(data), FRAME_BYTES):
        await socket.send(data[offset:offset + FRAME_BYTES])
    if stop:
        await socket.send('{"is_speaking":false}')


async def reply(socket, attempt):
    async with asyncio.timeout(5):
        while True:
            data = json.loads(await socket.recv())
            assert data['wav_name'] == attempt
            if data['is_final']:
                return data['text']


async def overload_code(socket):
    try:
        await asyncio.wait_for(socket.recv(), 5)
    except ConnectionClosed as error:
        assert error.rcvd and error.rcvd.code == 1013
        return error.rcvd.code
    raise AssertionError('expected 1013')


async def disconnect_and_survive(executor, trace):
    fixture = Fixture()
    abandoned, survivor = str(uuid4()), str(uuid4())
    tail = pcm(2, 1)
    async with listeners('candidate', fixture, executor, trace) as endpoint:
        async with connect(endpoint) as first, connect(endpoint) as second:
            try:
                await send(first, abandoned, pcm(1, 4))
                await trace.expect('block_started', abandoned)
                await trace.expect('stop_received', abandoned)
                await send(second, survivor, tail)
                assert (await trace.expect('stop_received', survivor))['pending'] == 5
                first.transport.abort()
                reclaimed = await trace.expect('work_reclaimed', abandoned)
                assert reclaimed['removed'] == 4 and reclaimed['running'] == 1
                assert reclaimed['pending'] == 2 and reclaimed['sessionPending'] == 0
            finally:
                fixture.release.set()
            assert await reply(second, survivor) == f'夹具确认{len(tail)}'
    assert len(trace.select('service', 'block_started', abandoned)) == 1
    assert trace.select('service', 'block_finished', abandoned)[0]['abandoned']
    assert not trace.select('service', 'final_sent', abandoned)
    assert len(trace.select('service', 'final_sent', survivor)) == 1
    assert (await trace.expect('work_reclaimed', survivor))['pending'] == 0
    closed = await trace.expect('close_forwarded', abandoned, 'relay')
    assert closed['side'] == 'client'
    return dict(abandoned=abandoned, survivor=survivor, pendingReclaimed=4, runningAtCancel=1,
                cancelledStartsAfterClose=0, cancelledFinals=0, pendingAfterSurvivor=0)


async def assert_overload(executor, trace, reason, limits, running_pcm, rejected_pcm):
    fixture = Fixture()
    active, rejected = str(uuid4()), str(uuid4())
    async with listeners('candidate', fixture, executor, trace, limits) as endpoint:
        async with connect(endpoint) as first, connect(endpoint) as second:
            try:
                await send(first, active, running_pcm, stop=reason != 'queue wait expired')
                await trace.expect('block_started', active)
                await send(second, rejected, rejected_pcm)
                code = await overload_code(second)
                event = await trace.expect('overload', rejected)
                assert event['reason'] == reason, event
                assert not trace.select('service', 'block_started', rejected)
            finally:
                fixture.release.set()
    assert not trace.select('service', 'final_sent', rejected)
    return dict(attemptId=rejected, code=code, reason=reason, finalSent=False,
                pendingAtRejection=event['pending'])


async def sealed_retry(executor, trace):
    fixture = Fixture()
    attempt = str(uuid4())
    data = b'\x01\x00' * (MAX_PCM_BYTES // 2)
    async with listeners('candidate', fixture, executor, trace, Limits.voice_input()) as endpoint:
        async with connect(endpoint) as socket:
            try:
                await send(socket, attempt, data)
                await trace.expect('block_started', attempt)
                stop = await trace.expect('stop_received', attempt)
                assert stop['bytes'] == MAX_PCM_BYTES
                assert stop['running'] == 1 and stop['sessionPending'] == RECORDING_BLOCKS - 2
            finally:
                fixture.release.set()
            assert await reply(socket, attempt) == f'夹具确认{len(data)}'
    started = trace.select('service', 'block_started', attempt)
    assert [item['block'] for item in started] == list(range(RECORDING_BLOCKS))
    assert len(trace.select('service', 'final_sent', attempt)) == 1
    assert (await trace.expect('work_reclaimed', attempt))['pending'] == 0
    return dict(attemptId=attempt, bytes=len(data), blocks=len(started), queuedAtStop=stop['sessionPending'])


async def verify(_args, executor, writer):
    trace = Observed(writer)
    listener = BoundedListener(Fixture().recognize, executor, trace)
    # Run an already-dispatched wait callback after connection teardown.
    closed = Session(str(uuid4()), asyncio.Queue(), asyncio.get_running_loop().create_future())
    listener.sessions.add(closed)
    listener.abort(closed, 'peer closed')
    closed.failure.cancel()
    listener.reject(closed, 'queue wait expired')
    assert closed.failure.cancelled() and not trace.select('service', 'overload', closed.attempt)
    cancelled = await disconnect_and_survive(executor, trace)
    checks = [await assert_overload(executor, trace, 'session limit', Limits(sessions=1),
                                    pcm(1, 1), pcm(2, 1)),
              await assert_overload(executor, trace, 'session queue full', Limits(session_pending=2),
                                    pcm(1, 1), pcm(2, 3)),
              await assert_overload(executor, trace, 'global queue full', Limits(total_pending=2),
                                    pcm(1, 1), pcm(2, 3)),
              await assert_overload(executor, trace, 'queue wait expired', Limits(wait_seconds=0.3),
                                    pcm(1, 1), pcm(2, 1))]
    fixture = Fixture()
    counts = {}
    async with listeners('candidate', fixture, executor, trace) as endpoint:
        samples = [await replay(endpoint, pcm(2 + index, 2), trace, 'serial', interval=0)
                   for index in range(20)]
        counts['serial20'] = statistics(samples)
        assert counts['serial20']['final'] == 20
        for row in samples:
            attempt = row['attemptId']
            enqueued = trace.select('service', 'block_enqueued', attempt)
            assert sum(block['bytes'] for block in enqueued) == row['bytes']
            assert enqueued[-1]['bytes'] == 46 and enqueued[-1]['final']
            assert [item['block'] for item in trace.select('service', 'block_started', attempt)] == [0, 1, 2]
            assert len(trace.select('service', 'final_sent', attempt)) == 1
        async def stagger(index):
            await asyncio.sleep(index * 0.025)
            return await replay(endpoint, pcm(31 + index, 2), trace, 'stagger', interval=0)
        staggered = await asyncio.gather(*(stagger(index) for index in range(3)))
        counts['stagger3'] = statistics(staggered)
        assert counts['stagger3']['final'] == 3
        for index, row in enumerate(staggered):
            assert row['textSha256'] == samples[index]['textSha256']
        near_limit = pcm(42, 98, 59 * 32000 - 98 * CHUNK_BYTES)
        near = await replay(endpoint, near_limit, trace, 'near-limit', interval=0.002)
        counts['nearLimitSingle'] = statistics([near])
        assert near['outcome'] == 'final'
        blocks = trace.select('service', 'block_enqueued', near['attemptId'])
        assert len(blocks) == 99 and sum(block['bytes'] for block in blocks) == len(near_limit)
        assert blocks[-1]['bytes'] == 6400 and blocks[-1]['final']
    return dict(cancelled=cancelled, lateQueueTimerIgnored=True, overload=checks, successfulReplay=counts,
                sealedRetry=await sealed_retry(executor, trace), cancelledBeforeFinal=1, overloadRejected=4)


async def mobile(args, executor, writer):
    from replay import OnlineService, build_inputs, load_model
    from hashlib import sha256

    trace = Observed(writer)
    fault = args.mobile_fault
    if args.model_dir:
        inputs_dir = args.out / 'inputs'
        inputs_dir.mkdir()
        audio = build_inputs(inputs_dir, args.clips)['tail']
        fixture = OnlineService(load_model(args), executor)
        loop = asyncio.get_running_loop()
        cache = {}
        await loop.run_in_executor(executor, fixture.recognize, bytes(CHUNK_BYTES), cache, False)
        await loop.run_in_executor(executor, fixture.recognize, b'', cache, True)
    else:
        audio = pcm(1 if fault else 18, 1)
        fixture = Fixture()
    input_path = args.out / 'controlled-input.pcm'
    input_path.write_bytes(audio)
    probe = Path(__file__).resolve().parents[3] / 'apps/voice-input-mobile/evidence/r2.5-a-service/mobile-attempt.cjs'
    limits = Limits(wait_seconds=0.3 if fault == 'overload' else args.wait_seconds)
    async with listeners('candidate', fixture, executor, trace, limits) as endpoint:
        child = await asyncio.create_subprocess_exec('node', str(probe), '--url', endpoint,
            '--format', 'h2', *(('--pcm', str(input_path)) * args.serial),
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        try:
            stdout, stderr = await asyncio.wait_for(child.communicate(), max(40, args.serial * 20))
        finally:
            if fault:
                fixture.release.set()
            if child.returncode is None:
                child.kill()
                await child.wait()
        (args.out / 'mobile.jsonl').write_bytes(stdout)
        (args.out / 'mobile-stderr.txt').write_bytes(stderr)
        assert child.returncode == int(bool(fault)), f'mobile probe exited {child.returncode}'
    records = [json.loads(line) for line in stdout.splitlines()]
    attempts = [row for row in records if row['event'] == 'attempt_done']
    assert len(attempts) == len({row['attempt_id'] for row in attempts}) == args.serial
    summary = []
    for row in attempts:
        attempt = row['attempt_id']
        assert row['verified']
        for component, event in [('relay', 'stop_received'), ('relay', 'stop_forwarded'),
                                 ('service', 'stop_received')]:
            assert len(trace.select(component, event, attempt)) == 1, (component, event)
        for component in ['relay', 'service']:
            assert trace.select(component, 'stop_received', attempt)[0]['bytes'] == len(audio)
        client_times = {item['event']: int(item['mono_ns']) for item in records if item['attempt_id'] == attempt}
        observed = dict(attemptId=attempt, outcome=row['outcome'], operationStatus=row['operation_status'],
                        releaseToOutcomeMs=ms(client_times['attempt_done'] - client_times['release']))
        if fault:
            assert row['outcome'] == 'failed' and row['operation_status'] != 'COMMITTED'
            assert not trace.select('service', 'final_sent', attempt)
            assert 'completion_feedback' not in client_times
            close = await trace.expect('close_observed', attempt, 'relay')
            assert close['side'] == ('service' if fault == 'overload' else 'client')
            if fault == 'overload':
                assert close['code'] == 1013
            else:
                assert observed['releaseToOutcomeMs'] >= 7900
            observed['relayCloseCode'] = close['code']
        else:
            assert row['operation_status'] == 'COMMITTED'
            for component, event in [('service', 'final_sent'), ('relay', 'final_received'),
                                     ('relay', 'final_forwarded')]:
                assert len(trace.select(component, event, attempt)) == 1, (component, event)
            observed['releaseToReadbackMs'] = ms(client_times['sqlite_readback'] - client_times['release'])
            observed['stopToFinalMs'] = ms(client_times['final_received'] - client_times['marker_sent'])
        summary.append(observed)
    return dict(attempts=summary, model='real' if args.model_dir else 'fixture', fault=fault,
                pcmSha256=sha256(audio).hexdigest(), bytes=len(audio), clientEvents=len(records))
