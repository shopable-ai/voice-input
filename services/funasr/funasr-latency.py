#!/usr/bin/env python3
"""Replay the repository S7 sample against isolated, instrumented online servers."""

import argparse
import asyncio
from contextvars import ContextVar
import hashlib
import json
import os
from pathlib import Path
import platform
import signal
import socket
import subprocess
import sys
import tempfile
import time
import wave

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

MOBILE = Path(__file__).resolve().parents[2] / 'apps/voice-input-mobile'
WAV = MOBILE / 'evidence/web-voice-quality-latency-2026-12-04/samples/S7.wav'
SHA = '7e7460c1fa2fab6aad370269719d7965fc40c3e6ae1a28ba62fd0e6aa13036fd'
TEXT = '请把马克当文档放到首页'
DEADLINE = 8


def now():
    return round(time.time_ns() / 1e6, 2)


def load():
    return [round(n, 2) for n in os.getloadavg()]


def write(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n')


def instrument(args):
    # Only the disposable child imports Torch. Use the real worker, warmup,
    # framing and model. No transcript or audio in the server trace.
    import streaming_server as server
    import torch
    import logging
    from importlib.metadata import version

    current = ContextVar('trace', default=None)
    startup = {'python': platform.python_version(), 'threads': args.cpu_threads,
               'environment': {key: os.getenv(key) for key in (
                   'OMP_WAIT_POLICY', 'KMP_BLOCKTIME', 'VECLIB_MAXIMUM_THREADS',
                   'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'OMP_NUM_THREADS')},
               'versions': {p: version(p) for p in ('torch', 'numpy', 'funasr', 'websockets')},
               'load': load(), 'warmup': []}

    class Worker(server.ThreadPoolExecutor):
        def submit(self, fn, pcm, cache, final):
            row = {'queued': now(), 'bytes': len(pcm), 'final': final}
            trace = current.get()
            (trace['chunks'] if trace else startup['warmup']).append(row)

            def compute():
                row.update(start=now(), threadsBefore=torch.get_num_threads())
                begin, cpu = time.perf_counter(), time.process_time()
                try:
                    return fn(pcm, cache, final)
                finally:
                    row.update(end=now(), threadsAfter=torch.get_num_threads(),
                               elapsedMs=round((time.perf_counter() - begin) * 1000, 2),
                               processCpuMs=round((time.process_time() - cpu) * 1000, 2))
            return super().submit(compute)

    class Socket:
        def __init__(self, ws, trace):
            self.ws, self.trace = ws, trace

        @property
        def state(self):
            return self.ws.state

        async def __aiter__(self):
            async for frame in self.ws:
                if isinstance(frame, str):
                    self.trace['stopConsumed'] = now()
                else:
                    self.trace.setdefault('firstPcmConsumed', now())
                    self.trace['bytesConsumed'] += len(frame)
                yield frame

        async def send(self, frame):
            await self.ws.send(frame)
            self.trace['sends'].append({'at': now(), 'final': json.loads(frame)['is_final']})

    class Service(server.OnlineService):
        async def transcribe(self, ws, name):
            trace = dict(id=name, start=now(), load=load(), chunks=[], sends=[],
                         bytesConsumed=0, maxLoopLagMs=0)
            token = current.set(trace)
            loop = asyncio.get_running_loop()

            def tick(due):
                nonlocal timer
                t = loop.time()
                trace['maxLoopLagMs'] = max(trace['maxLoopLagMs'], round((t - due) * 1000, 2))
                timer = loop.call_at(t + .05, tick, t + .05)

            timer = None
            tick(loop.time())
            try:
                await super().transcribe(Socket(ws, trace), name)
            finally:
                timer.cancel()
                current.reset(token)
                trace.update(end=now(), endLoad=load(), state=ws.state.name)
                with (args.output / 'service.jsonl').open('a') as out:
                    print(json.dumps(trace), file=out)

    server.ThreadPoolExecutor = Worker
    server.OnlineService = Service
    serve = server.serve

    def listen(*a, **kw):
        startup.update(warmed=now(), mainThreads=torch.get_num_threads())
        write(args.output / 'startup.json', startup)
        return serve(*a, **kw)

    server.serve = listen
    logging.basicConfig(level=logging.INFO)
    asyncio.run(server.run(args))


async def replay(port, pcm, name):
    row = dict(id=name, bytes=len(pcm), sha256=hashlib.sha256(pcm).hexdigest(),
               load=load(), replies=[], maxFrameLagMs=0)
    async with connect(f'ws://127.0.0.1:{port}/', proxy=None, compression=None,
                       close_timeout=1) as ws:
        await ws.send(json.dumps(dict(mode='online', chunk_size=[5, 10, 5], chunk_interval=10,
                                      wav_name=name, is_speaking=True, wav_format='pcm',
                                      audio_fs=16000, text_mode='snapshot')))
        start = time.perf_counter()
        row['start'] = now()

        async def receive():
            async for raw in ws:
                data = json.loads(raw)
                row['replies'].append(dict(at=now(), elapsedMs=round((time.perf_counter()-start)*1000, 2),
                                           **data))

        reader = asyncio.create_task(receive())
        try:
            for pos in range(0, len(pcm), 1920):
                frame = pcm[pos:pos+1920]
                due = start + (pos + len(frame)) / 32000
                await asyncio.sleep(max(0, due - time.perf_counter()))
                await ws.send(frame)
                row['maxFrameLagMs'] = max(row['maxFrameLagMs'], round((time.perf_counter()-due)*1000, 2))
            row.update(stop=now(), stopMs=round((time.perf_counter()-start)*1000, 2))
            await ws.send('{"is_speaking":false}')
            await asyncio.wait_for(reader, DEADLINE)
        except (TimeoutError, ConnectionClosed) as exc:
            row['error'] = type(exc).__name__
        finally:
            reader.cancel()
            await asyncio.gather(reader, return_exceptions=True)
    frames = row['replies']
    finals = [f for f in frames if f['is_final']]
    row['firstPartialMs'] = next((f['elapsedMs'] for f in frames if f['text'] and not f['is_final']), None)
    if finals and 'stopMs' in row:
        row['stopToFinalMs'] = round(finals[0]['elapsedMs'] - row['stopMs'], 2)
    row['passed'] = ('error' not in row and len(finals) == 1 and finals[0] is frames[-1]
                     and 0 <= row['stopToFinalMs'] < DEADLINE * 1000
                     and all(f['wav_name'] == name and f['mode'] == 'online' for f in frames)
                     and ''.join(f['text'] for f in frames) == TEXT)
    return row


def run(args, threads, directory, pcm):
    directory.mkdir()
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(('127.0.0.1', args.port))
    env = dict(os.environ, HF_HUB_OFFLINE='1', MODELSCOPE_OFFLINE='1', TRANSFORMERS_OFFLINE='1',
               VECLIB_MAXIMUM_THREADS='1', OPENBLAS_NUM_THREADS='1', MKL_NUM_THREADS='1', OMP_NUM_THREADS='1')
    with tempfile.TemporaryFile() as log:
        before = now()
        proc = subprocess.Popen([sys.executable, '-B', __file__, '--worker', '--model-dir', str(args.model_dir),
                                 '--port', str(args.port), '--cpu-threads', str(threads), '--output', str(directory)],
                                env=env, stdout=log, stderr=log)
        try:
            while True:
                output = os.pread(log.fileno(), 65536, 0).decode(errors='replace')
                if proc.poll() is not None or now() - before > 180000:
                    raise RuntimeError(output[-1500:])
                if f'Ready on ws://127.0.0.1:{args.port} ' in output:
                    break
                time.sleep(.1)
            source = Path(__file__).with_name('streaming_server.py')
            meta = dict(start=before, ready=now(), cpus=os.cpu_count(), port=args.port, wavSha256=SHA,
                        serverSha256=hashlib.sha256(source.read_bytes()).hexdigest(), threads=threads,
                        mode='ego' if args.ego else 'pcm', cases=[])
            result = directory / 'results.json'
            write(result, meta)
            if args.ego:
                completed = subprocess.run(['node', '--test', 'tests/funasr-latency.acceptance.cjs'], cwd=MOBILE,
                                           env=dict(env, VOICE_TEST_FUNASR_PORT=str(args.port),
                                                    VOICE_ROUTE_EVIDENCE=str(directory.resolve())))
                meta['exitCode'] = completed.returncode
                del meta['cases']
                write(result, meta)
                return completed.returncode == 0
            for index, data in enumerate([pcm] * args.rounds + [pcm.ljust(171348, b'\0')]):
                name = 'padded' if index == args.rounds else f's7-{index + 1}'
                row = asyncio.run(replay(args.port, data, name))
                meta['cases'].append(row)
                write(result, meta)
                print(threads, name, row['firstPartialMs'], row.get('stopToFinalMs'), row['passed'], flush=True)
                # Do not add a second utterance to a backlogged worker on timeout.
                if 'error' in row:
                    trace = directory / 'service.jsonl'
                    cutoff = time.monotonic() + 30
                    while not trace.exists() or len(trace.read_text().splitlines()) <= index:
                        if time.monotonic() > cutoff:
                            return False
                        time.sleep(.1)
            return all(row['passed'] for row in meta['cases'])
        finally:
            proc.terminate()
            try:
                proc.wait(30)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model-dir', type=Path, required=True)
    parser.add_argument('--port', type=int, default=19180)
    parser.add_argument('--threads', nargs='+', type=int, choices=[1, 3], default=[1, 3])
    parser.add_argument('--rounds', type=int, default=3)
    parser.add_argument('--ego', action='store_true', help='run the EGO suite instead of raw PCM')
    parser.add_argument('--output', required=True, type=Path, help='new evidence directory')
    parser.add_argument('--worker', action='store_true', help=argparse.SUPPRESS)
    parser.add_argument('--cpu-threads', type=int, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if not (args.model_dir / 'model.pt').is_file() or args.rounds < 1 or not 0 < args.port < 65536:
        parser.error('check local model, rounds and port')
    if args.worker:
        return instrument(args)
    if args.ego and not all(os.environ.get(k) for k in ('VOICE_BROWSER_EXECUTABLE', 'VOICE_WEB_ORIGIN')):
        parser.error('--ego requires VOICE_BROWSER_EXECUTABLE and VOICE_WEB_ORIGIN')
    if hashlib.sha256(WAV.read_bytes()).hexdigest() != SHA:
        parser.error('S7 checksum changed')
    with wave.open(str(WAV)) as wav:
        pcm = wav.readframes(wav.getnframes())
    args.output.mkdir(parents=True)
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    results = [run(args, n, args.output / f'{i+1}-t{n}', pcm) for i, n in enumerate(args.threads)]
    return 0 if all(results) else 1


if __name__ == '__main__':
    sys.exit(main())
