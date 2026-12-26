"""One-shot Baidu realtime probe. No path input, no retries, no raw frames logged."""
import argparse
import asyncio
from contextlib import asynccontextmanager
import hashlib
import io
import json
from pathlib import Path
import time
import unicodedata
import wave

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from auth import AuthError
from credentials import Credentials
from gateway import Gateway, LOG, baidu_dialer, listener
from protocol import MODEL, obj

SAMPLE = (Path(__file__).resolve().parents[2] / 'apps/voice-input-mobile/evidence'
          / 'web-voice-quality-latency-2026-12-04/samples/S7.wav')
SHA256 = '7e7460c1fa2fab6aad370269719d7965fc40c3e6ae1a28ba62fd0e6aa13036fd'
REFERENCE = '请把Markdown文档放到首页'


def sample():
    data = SAMPLE.read_bytes()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError('S7 checksum mismatch')
    with wave.open(io.BytesIO(data)) as wav:
        if wav.getparams()[:4] != (1, 2, 16000, 45748):
            raise ValueError('S7 format mismatch')
        pcm = wav.readframes(wav.getnframes())
        if len(pcm) != 91496:
            raise ValueError('truncated S7')
        return pcm


def normalized(text):
    return ''.join(ch for ch in unicodedata.normalize('NFC', text).casefold()
                   if not ch.isspace() and not unicodedata.category(ch).startswith('P'))


def cer(text):
    ref, actual = normalized(REFERENCE), normalized(text)
    row = list(range(len(ref) + 1))
    for c in actual:
        next_row = [row[0] + 1]
        for i, r in enumerate(ref):
            next_row.append(min(row[i + 1] + 1, next_row[i] + 1, row[i] + (c != r)))
        row = next_row
    return round(row[-1] / len(ref), 5)


class Observe:
    def __init__(self, cloud, stats, elapsed):
        self.cloud = cloud
        self.stats = stats
        self.elapsed = elapsed
        self.audio = hashlib.sha256()

    @property
    def close_code(self):
        return self.cloud.close_code

    async def send(self, message):
        await self.cloud.send(message)
        if isinstance(message, bytes):
            self.audio.update(message)
            self.stats['bytes'] += len(message)
        else:
            self.stats[obj(message)['type']] = self.elapsed()

    async def __aiter__(self):
        async for raw in self.cloud:
            event = obj(raw)
            kind = event.get('type')
            row = {'ms': self.elapsed(), 'type': kind if kind in ('MID_TEXT', 'FIN_TEXT') else 'other'}
            for key in ('err_no', 'start_time', 'end_time'):
                if type(event.get(key)) is int:
                    row[key] = event[key]
            # Only successful ASR text from the fixed synthetic recording may be included.
            if row.get('err_no') == 0 and row['type'] != 'other' and isinstance(event.get('result'), str):
                row['text'] = event['result'][:128]
            self.stats['events'].append(row)
            yield raw


async def probe(dial, pcm):
    t0 = time.monotonic()
    stats = {'model': MODEL, 'sample': 'S7', 'sha256': SHA256, 'reference': REFERENCE,
             'utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'dials': 0,
             'events': [], 'bytes': 0, 'finalCount': 0, 'accepted': False}

    def elapsed():
        return round((time.monotonic() - t0) * 1000)

    @asynccontextmanager
    async def once():
        if stats['dials']:
            raise AuthError()
        stats['dials'] += 1
        try:
            async with dial() as cloud:
                stats['handshakeMs'] = elapsed()
                monitor = Observe(cloud, stats, elapsed)
                try:
                    yield monitor
                finally:
                    stats['cloudClose'] = monitor.close_code
                    stats['pcmMatched'] = monitor.audio.digest() == hashlib.sha256(pcm).digest()
        except AuthError:
            stats['authFailed'] = True
            raise
        except InvalidStatus as error:
            stats['httpStatus'] = error.response.status_code
            raise

    async with listener(Gateway(once), 0, []) as server:
        url = f'ws://127.0.0.1:{server.sockets[0].getsockname()[1]}/asr'
        try:
            async with asyncio.timeout(22), connect(url, proxy=None, logger=LOG) as app:
                await app.send(json.dumps({'mode': 'online', 'is_speaking': True, 'wav_name': 'S7',
                                           'wav_format': 'pcm', 'audio_fs': 16000, 'text_mode': 'snapshot'}))

                async def play():
                    for offset in range(0, len(pcm), 1920):
                        await app.send(pcm[offset:offset + 1920])
                        await asyncio.sleep(len(pcm[offset:offset + 1920]) / 32000)
                    await app.send('{"is_speaking":false}')
                    stats['stopMs'] = elapsed()

                playback = asyncio.create_task(play())
                try:
                    async for raw in app:
                        message = obj(raw)
                        if message['is_final']:
                            stats['finalCount'] += 1
                            stats['asrText'] = message['text']
                            stats['throughSamples'] = message['through_samples']
                            stats['stopToFinalMs'] = elapsed() - stats['stopMs']
                        else:
                            stats.setdefault('firstPreviewMs', elapsed())
                finally:
                    playback.cancel()
                    await asyncio.gather(playback, return_exceptions=True)
                    stats['gatewayClose'] = app.close_code
        except (ConnectionClosed, TimeoutError):
            pass
    stats['elapsedMs'] = elapsed()
    provider = ''.join(e.get('text', '') for e in stats['events'] if e['type'] == 'FIN_TEXT')
    if provider:
        stats['providerCer'] = cer(provider)
    stats['accepted'] = (stats.get('pcmMatched', False) and stats['finalCount'] == 1
                         and stats.get('throughSamples') == len(pcm) // 2 and stats.get('cloudClose') == 1000)
    if stats['accepted']:
        stats['cer'] = cer(stats['asrText'])
    return stats


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--send-s7-to-baidu-once', action='store_true')
    parser.add_argument('--quota-confirmed', action='store_true')
    args = parser.parse_args()
    try:
        pcm = sample()
        if not (args.send_s7_to_baidu_once and args.quota_confirmed):
            print('S7 verified offline. No upload. Confirm permission and available quota before enabling both flags.')
            raise SystemExit()
        report = asyncio.run(probe(baidu_dialer(Credentials.load()), pcm))
        print(json.dumps(report, ensure_ascii=False, indent=2))
        raise SystemExit(0 if report['accepted'] else 1)
    except Exception:
        raise SystemExit('Probe incomplete. Details suppressed. Do not retry without authorization.') from None
