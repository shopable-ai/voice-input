#!/usr/bin/env python3
"""Replay R2.5-A with paired PCM inputs and isolated loopback listeners."""

import argparse
import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
import hashlib
from importlib.metadata import version
import json
import math
import os
from pathlib import Path
import resource
import signal
import subprocess
import sys
import time
import unicodedata
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from streaming_server import AutoModel, OnlineService, CHUNK_BYTES, FRAME_BYTES, health
from listener import BoundedListener, Limits, Trace, relay_handler
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed


def digest(data):
    return hashlib.sha256(data).hexdigest()


def url(server):
    return f'ws://127.0.0.1:{server.sockets[0].getsockname()[1]}'


@asynccontextmanager
async def listeners(mode, engine, executor, trace, limits=Limits()):
    if mode != 'baseline':
        engine = BoundedListener(engine.recognize, executor, trace, limits)
    options = dict(compression=None, close_timeout=1, max_queue=4)
    worker = asyncio.create_task(engine.run_worker()) if mode != 'baseline' else None
    try:
        async with serve(engine.handle, '127.0.0.1', 0, max_size=8192, **options) as service:
            async with serve(relay_handler(url(service), trace), '127.0.0.1', 0,
                             max_size=8192, **options) as relay:
                trace('harness', 'listening', mode=mode, service=url(service), relay=url(relay))
                yield url(relay)
    finally:
        if worker is not None:
            engine.stop_worker()
            await worker


def hello(attempt):
    return json.dumps(dict(mode='online', is_speaking=True, wav_name=attempt, wav_format='pcm',
                           audio_fs=16000, chunk_size=[5, 10, 5], chunk_interval=10))


def ms(ns):
    return round(ns / 1_000_000, 3)


async def replay(endpoint, pcm, trace, tag, interval=0.06, deadline=45):
    # Adapted from direct_asr_trace.py. Pace 1,920-byte frames on an absolute schedule.
    attempt = str(uuid4())
    final_at = stopped_at = first_pcm_at = None
    text = []
    code = None
    outcome = 'observation_timeout'
    async with connect(endpoint, compression=None, close_timeout=1) as socket:
        await socket.send(hello(attempt))

        async def send():
            nonlocal first_pcm_at, stopped_at
            loop = asyncio.get_running_loop()
            start = loop.time()
            for index, offset in enumerate(range(0, len(pcm), FRAME_BYTES)):
                if interval and index:
                    await asyncio.sleep(max(0, start + index * interval - loop.time()))
                if index == 0:
                    first_pcm_at = time.monotonic_ns()
                await socket.send(pcm[offset:offset + FRAME_BYTES])
            stopped_at = time.monotonic_ns()
            trace('replay', 'stop_sent', attempt, bytes=len(pcm))
            await socket.send('{"is_speaking":false}')

        async def receive():
            nonlocal final_at
            while True:
                result = json.loads(await socket.recv())
                assert result['wav_name'] == attempt and result['mode'] == 'online'
                text.append(result['text'])
                if result['is_final']:
                    assert stopped_at is not None
                    final_at = time.monotonic_ns()
                    trace('replay', 'final_received', attempt)
                    return

        sender, receiver = asyncio.create_task(send()), asyncio.create_task(receive())
        try:
            done, _ = await asyncio.wait([sender, receiver], return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
            await asyncio.wait_for(receiver, deadline)
            outcome = 'final'
        except TimeoutError:
            pass
        except ConnectionClosed as error:
            code = error.rcvd.code if error.rcvd else 1006
            outcome = 'overload' if code == 1013 else 'disconnected'
        finally:
            for task in (sender, receiver):
                task.cancel()
            await asyncio.gather(sender, receiver, return_exceptions=True)
    transcript = ''.join(text)
    normalized = ''.join(char.casefold() for char in transcript
                         if not char.isspace() and not unicodedata.category(char).startswith('P'))
    return dict(attemptId=attempt, tag=tag, outcome=outcome, code=code, bytes=len(pcm),
                pcmSha256=digest(pcm), paceMs=int(interval * 1000),
                firstPcmMonoNs=first_pcm_at, stopMonoNs=stopped_at, finalMonoNs=final_at,
                finalMs=ms(final_at - stopped_at) if final_at is not None else None,
                textSha256=digest(transcript.encode()) if final_at is not None else None,
                normalizedTextSha256=digest(normalized.encode()) if final_at is not None else None,
                textChars=len(transcript) if final_at is not None else None,
                deltaChars=[len(delta) for delta in text if delta] if final_at is not None else None)


def statistics(results):
    finals = sorted(result['finalMs'] for result in results if result['outcome'] == 'final')
    percentiles = {f'p{p}Ms': finals[math.ceil(len(finals) * p / 100) - 1] if finals else None
                   for p in (50, 95, 99)}
    counts = {key: sum(result['outcome'] == key for result in results)
              for key in ('final', 'observation_timeout', 'overload', 'disconnected')}
    late = sum(value >= 8000 for value in finals)
    return dict(attempts=len(results), **counts, finalBefore8s=len(finals) - late,
                finalAtOrAfter8s=late, noFinalBefore8s=len(results) - len(finals) + late,
                timeoutsOrOverload=counts['observation_timeout'] + counts['overload'] + late,
                **percentiles)


TEXTS = {
    7: '这句话需要使用加粗格式',
    9: '手机麦克风能够记录尾音',
    12: '这是第二次持续输入测试',
    20: '前台录音检查开始，现在让这段内容持续一小会儿。语音输入应该继续接收后半段文字，最后结束录音测试。',
}


def build_inputs(path, clips):
    raw = {}
    for case, text in TEXTS.items():
        clip = clips / f'{case:02}.aiff' if clips else path / f'{case:02}.aiff'
        if clips is None:
            subprocess.run(['say', '-v', 'Tingting', '-r', '171', '-o', str(clip), text], check=True)
        raw[case] = subprocess.check_output([
            'ffmpeg', '-v', 'error', '-i', str(clip), '-af', 'adelay=400,apad=pad_dur=0.40',
            '-ar', '16000', '-ac', '1', '-f', 's16le', '-',
        ])
    # Match the previous three-stream comparison and retain one unpadded short tail.
    inputs = {str(case): raw[case].ljust(153600, bytes(1)) for case in (7, 9, 12)}
    inputs['tail'] = raw[7]
    inputs['retry'] = inputs['7'] + inputs['9']
    long_pcm = raw[20] + raw[7] + raw[9] + raw[12]
    assert len(long_pcm) <= 26 * 32000
    inputs['long'] = long_pcm.ljust(26 * 32000, bytes(1))
    inputs['near-limit'] = (long_pcm * 3)[:59 * 32000].ljust(59 * 32000, bytes(1))
    for name, pcm in inputs.items():
        (path / f'{name}.pcm').write_bytes(pcm)
    return inputs


def load_model(args):
    if args.model_dir is None:
        raise SystemExit('--model-dir is required for true inference')
    return AutoModel(model=str(args.model_dir.resolve()), device='cpu', ncpu=args.cpu_threads,
                     disable_update=True, disable_pbar=True, disable_log=True)


def host_stats():
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    cpu = time.process_time()
    result = dict(loadAverage=os.getloadavg(), peakRssMiB=round(rss / (2**20 if sys.platform == 'darwin' else 1024), 1),
                  processCpuSeconds=round(cpu, 3))
    if sys.platform == 'darwin':
        for key, command in [('swap', ['sysctl', '-n', 'vm.swapusage']), ('memoryPressure', ['memory_pressure', '-Q'])]:
            completed = subprocess.run(command, capture_output=True, text=True, check=False)
            if completed.returncode == 0:
                result[key] = completed.stdout.strip()
        ps = subprocess.run(['ps', '-M', '-p', str(os.getpid())], capture_output=True, text=True, check=False)
        if ps.returncode == 0:
            result['threads'] = len(ps.stdout.splitlines()) - 1
    return result


async def warmed_engine(args, executor):
    engine = OnlineService(load_model(args), executor)
    loop = asyncio.get_running_loop()
    cache = {}
    await loop.run_in_executor(executor, engine.recognize, bytes(CHUNK_BYTES), cache, False)
    await loop.run_in_executor(executor, engine.recognize, b'', cache, True)
    return engine


async def serve_backend(args, executor, trace):
    engine = await warmed_engine(args, executor)
    worker = None
    limits = listener_limits(args.listener, args.wait_seconds)
    if args.listener != 'baseline':
        engine = BoundedListener(engine.recognize, executor, trace, limits)
        worker = asyncio.create_task(engine.run_worker())
    stopped = asyncio.Event()
    loop = asyncio.get_running_loop()
    for signum in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(signum, stopped.set)
    try:
        async with serve(engine.handle, '127.0.0.1', args.port, process_request=health,
                         compression=None, close_timeout=1, max_queue=4, max_size=8192) as server:
            ready = dict(endpoint=url(server), listener=args.listener, cpuThreads=args.cpu_threads,
                         limits=vars(limits) if limits else None)
            (args.out / 'ready.json').write_text(json.dumps(ready) + '\n')
            print(json.dumps(ready), flush=True)
            await stopped.wait()
    finally:
        if worker is not None:
            engine.stop_worker()
            await worker
    return dict(**ready, endHost=host_stats())


async def continuous(calls, interval, gap):
    loop = asyncio.get_running_loop()
    start = loop.time()

    async def run(call, offset):
        await asyncio.sleep(max(0, start + offset - loop.time()))
        return await replay(*call, interval=interval)

    tasks = []
    offset = 0
    for call in calls:
        tasks.append(run(call, offset))
        frames = math.ceil(len(call[1]) / FRAME_BYTES)
        offset += frames * interval + gap
    return await asyncio.gather(*tasks)


def listener_limits(mode, wait_seconds):
    if mode == 'initial':
        return Limits(wait_seconds=wait_seconds)
    if mode == 'candidate':
        return Limits.voice_input(wait_seconds)
    return None


async def real(args, executor, trace):
    inputs_dir = args.out / 'inputs'
    inputs_dir.mkdir()
    inputs = build_inputs(inputs_dir, args.clips)
    engine = await warmed_engine(args, executor)
    warmed = host_stats()
    rows = []
    windows = []
    groups = {'single-short': ['7'], 'two-short': ['7', '9'], 'three-short': ['7', '9', '12'],
              'single-long': ['long'], 'serial-short': ['tail'] * args.serial}
    if 'single-retry' in args.only:
        groups['single-retry'] = ['retry']
    if 'continuous-mixed' in args.only:
        pattern = ('tail', 'tail', 'long', '9')
        groups['continuous-mixed'] = [pattern[index % len(pattern)] for index in range(args.serial)]
    if args.near_limit or 'near-limit' in args.only:
        groups['near-limit'] = ['near-limit']
    if args.only:
        groups = {group: names for group, names in groups.items() if group in args.only}
    comparisons = {'both': ('baseline', 'candidate'), 'queue-ab': ('initial', 'candidate')}
    selected = comparisons.get(args.listener, (args.listener,))
    limits = {mode: listener_limits(mode, args.wait_seconds) for mode in selected}
    for repeat in range(args.repeat):
        for group, names in groups.items():
            modes = selected if repeat % 2 == 0 else selected[::-1]
            for mode in modes:
                before = host_stats()
                async with listeners(mode, engine, executor, trace, limits[mode]) as endpoint:
                    calls = [(endpoint, inputs[name], trace, name) for name in names]
                    pace = args.interval_ms / 1000
                    if group == 'serial-short':
                        samples = [await replay(*call, interval=pace) for call in calls]
                    elif group == 'continuous-mixed':
                        samples = await continuous(calls, pace, args.gap_ms / 1000)
                    else:
                        samples = await asyncio.gather(*(replay(*call, interval=pace) for call in calls))
                rows.extend(dict(row, group=group, mode=mode, repeat=repeat + 1) for row in samples)
                windows.append(dict(group=group, mode=mode, repeat=repeat + 1, before=before, after=host_stats()))
                print(mode, group, statistics(samples), flush=True)
                (args.out / 'attempts.json').write_text(json.dumps(rows, indent=2) + '\n')
                (args.out / 'windows.json').write_text(json.dumps(windows, indent=2) + '\n')
    summaries = {mode: {group: statistics([row for row in rows if row['mode'] == mode and row['group'] == group])
                        for group in groups} for mode in selected}
    pairs = []
    if len(selected) == 2:
        pairs = list(zip([row for row in rows if row['mode'] == selected[0]],
                         [row for row in rows if row['mode'] == selected[1]], strict=True))
    assert all(left['pcmSha256'] == right['pcmSha256'] for left, right in pairs)
    finished_pairs = [(left, right) for left, right in pairs if left['outcome'] == right['outcome'] == 'final']
    matched = sum(left['textSha256'] == right['textSha256'] for left, right in finished_pairs)
    normalized_matches = sum(left['normalizedTextSha256'] == right['normalizedTextSha256']
                             for left, right in finished_pairs)
    return dict(groups=summaries, warmHost=warmed, endHost=host_stats(),
                matchedTextHashes=matched, comparableTextHashes=len(finished_pairs),
                matchedNormalizedTextHashes=normalized_matches,
                inputs={name: dict(bytes=len(pcm), sha256=digest(pcm)) for name, pcm in inputs.items()},
                cpuThreads=args.cpu_threads, limits={mode: vars(value) if value else None
                                                     for mode, value in limits.items()},
                captureGapMs=args.gap_ms,
                versions={name: version(name) for name in ('funasr', 'torch', 'torchaudio', 'numpy', 'websockets', 'modelscope')})


def write_results(out, result):
    (out / 'summary.json').write_text(json.dumps(result, indent=2) + '\n')
    print('Evidence written to', out, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['real', 'verify', 'mobile', 'serve'])
    parser.add_argument('--out', type=Path, required=True, help='New directory for diagnostics and temporary PCM')
    parser.add_argument('--model-dir', type=Path)
    parser.add_argument('--clips', type=Path, help='Authorized previous 07, 09, 12, 20 AIFF files')
    parser.add_argument('--cpu-threads', type=int, default=4)
    parser.add_argument('--repeat', type=int, default=1)
    parser.add_argument('--serial', type=int, default=4, help='Count of serial recordings in real or mobile mode')
    parser.add_argument('--near-limit', action='store_true')
    parser.add_argument('--only', action='append', default=[], choices=['single-short', 'two-short',
                        'three-short', 'single-long', 'single-retry', 'serial-short', 'continuous-mixed', 'near-limit'])
    parser.add_argument('--interval-ms', type=int, default=60)
    parser.add_argument('--gap-ms', type=int, default=420, help='Capture gap in continuous-mixed')
    parser.add_argument('--listener', choices=['both', 'baseline', 'initial', 'candidate', 'queue-ab'])
    parser.add_argument('--port', type=int, default=0, help='Loopback port for serve, 0 for system assigned')
    parser.add_argument('--wait-seconds', type=float, default=12)
    parser.add_argument('--mobile-fault', choices=['overload', 'timeout'])
    args = parser.parse_args()
    if min(args.repeat, args.serial, args.cpu_threads) < 1:
        parser.error('repeat, serial and cpu-threads must be positive')
    if min(args.interval_ms, args.gap_ms) < 0 or not 0 < args.wait_seconds < 70:
        parser.error('interval-ms and gap-ms must be nonnegative and wait-seconds must be between 0 and 70')
    if args.mode in ('real', 'serve') and args.model_dir is None:
        parser.error(f'{args.mode} mode requires --model-dir')
    if args.port and (args.mode != 'serve' or not 0 < args.port <= 65535):
        parser.error('port must be between 0 and 65535 and is available only in serve mode')
    if args.listener is None:
        args.listener = 'candidate' if args.mode == 'serve' else 'both'
    if args.mode == 'serve' and args.listener in ('both', 'queue-ab'):
        parser.error('serve mode supports one listener at a time')
    if args.mobile_fault and (args.mode != 'mobile' or args.model_dir or args.serial != 1):
        parser.error('mobile faults require mobile mode, the fixture engine and --serial 1')
    args.out = args.out.resolve()
    args.out.mkdir(mode=0o700)
    if args.mode == 'real':
        run = real
    elif args.mode == 'serve':
        run = serve_backend
    else:
        from verify import verify, mobile
        run = verify if args.mode == 'verify' else mobile
    with (args.out / 'trace.jsonl').open('x', buffering=1) as stream:
        with ThreadPoolExecutor(max_workers=1) as executor:
            result = asyncio.run(run(args, executor, Trace(stream)))
    write_results(args.out, result)


if __name__ == '__main__':
    sys.modules['replay'] = sys.modules[__name__]
    main()
