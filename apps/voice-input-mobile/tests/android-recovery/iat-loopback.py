"""Run the Android JS capture path with synthetic PCM, isolated WSS and a V2.0 peer."""
import argparse
import asyncio
import base64
import json
import os
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import time

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[3] / 'services/xfyun-iat-v2'))
from gateway import Gateway
from lan import HEALTH, STREAM, response
from test_gateway import TEST_CREDENTIALS, event


def check_live_text(report, expected, checkpoints):
    """Score accepted JS previews independently of PCM delivery and final readback."""
    client = report['androidJS']
    for stage, times, stop in (
        ('peer', report['peerPartialsMs'], report['beforeStop']['ms']),
        ('gateway', report['gatewayPartialsMs'], report['beforeStop']['ms']),
        ('socket', client['receivedMs'], client['releaseMs']),
        ('controller', client['previewsMs'], client['releaseMs']),
    ):
        if not times or times[0] >= stop:
            return f'{stage}: no partial before stop'
        if len(times) != len(expected) or times[-1] >= stop:
            return f'{stage}: missing or delayed revisions'
    if client['previewsMs'][0] > 1500:
        return 'controller: late first partial'
    if client['previews'] != expected:
        return 'controller: snapshot replacement mismatch'
    for point, count in zip(report['checkpoints'], checkpoints, strict=True):
        if point['received'] != count:
            return f"socket: stale at {point['ms']} ms"
        if point['accepted'] != count or point['text'] != expected[count - 1]:
            return f"controller: stale at {point['ms']} ms"
    return None


async def run(cert, key, case):
    long = case == 'long'
    chunks = 1325 if long else 310
    revisions = {5: '周三开会', 55: '周四开会', 210: '，继续讨论预算'}
    if long:
        revisions.update({530: '，周五核对每个小组提供的资料', 780: '，下周整理需要跟进的会议纪要',
                          1030: '，月底复查几个重点项目的进展', 1250: '，最后确认交付日期'})
    expected = []
    for seq, word in revisions.items():
        expected.append(word if seq <= 55 else expected[-1] + word)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)
    report = {'case': case, 'source': 'synthetic PCM16, 16 kHz' + ('' if long else ', 5–6 s silent'),
              'cloudCalls': 0, 'peerPartialsMs': [], 'gatewayPartialsMs': [], 'checkpoints': [],
              'health': 0, 'connections': 0, 'upstreams': 0, 'gateway': [], 'peer': []}
    received, forwarded = bytearray(), bytearray()
    start = None

    def ms():
        return round((time.monotonic() - start) * 1000)

    async def gate(connection, request):
        if request.path == HEALTH:
            report['health'] += 1
            return response(connection, dict(version=1, service='voice-input-asr', ready=True, id='04',
                            processor='xfyun-iat-v2', revision='r1', endpoint='wss://fixture.local:18769' + STREAM))
        if request.path != STREAM:
            return connection.respond(404, 'Unexpected route')

    class Observed:
        def __init__(self, socket):
            self.socket = socket

        def __getattr__(self, name):
            return getattr(self.socket, name)

        async def send(self, wire):
            message = json.loads(wire)
            if message['is_final']:
                report['gatewayFinalMs'] = ms()
            elif message['text'].strip():
                report['gatewayPartialsMs'].append(ms())
            await self.socket.send(wire)

        async def recv(self):
            nonlocal start
            data = await self.socket.recv()
            if isinstance(data, bytes):
                received.extend(data)
                report['gateway'].append([ms(), len(data) // 2])
            elif start is None:
                start = time.monotonic()
                msg = json.loads(data)
                assert msg['is_speaking'] and msg['text_mode'] == 'snapshot'
                report['attempt'] = msg['wav_name']
            else:
                assert json.loads(data) == {'is_speaking': False}
                report.setdefault('stopMs', []).append(ms())
            return data

    async def peer(socket):
        report['upstreams'] += 1
        async for wire in socket:
            audio = json.loads(wire)['payload']['audio']
            seq, status = audio['seq'], audio['status']
            pcm = base64.b64decode(audio['audio'], validate=True)
            assert seq == len(report['peer']) + 1
            assert status == (2 if not pcm else 0 if seq == 1 else 1)
            report['peer'].append([ms(), len(pcm) // 2])
            forwarded.extend(pcm)
            if status == 2:
                report['peerFinalMs'] = ms()
                tail = expected[-1] + '。' if case == 'final-only' else '。'
                await socket.send(json.dumps(event(len(expected) + 1, [tail], status=2)))
                return
            if seq in revisions and case != 'final-only':
                report['peerPartialsMs'].append(ms())
                replace = dict(mode='rpl', rg=[1, 1]) if seq == 55 else {}
                revision = event(len(report['peerPartialsMs']), [revisions[seq]], **replace)
                await socket.send(json.dumps(revision))

    async with serve(peer, '127.0.0.1', 0) as upstream:
        url = f'ws://127.0.0.1:{upstream.sockets[0].getsockname()[1]}/v1'
        gateway = Gateway(TEST_CREDENTIALS, lambda: connect(url, proxy=None))

        async def handle(socket):
            report['connections'] += 1
            await gateway.handle(Observed(socket))

        async with serve(handle, '127.0.0.1', 0, ssl=context, process_request=gate) as server:
            # Only change routing in the test transport. TLS verification stays enabled.
            child = await asyncio.create_subprocess_exec('node', HERE / 'iat-loopback.cjs',
                str(server.sockets[0].getsockname()[1]), case, stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, env={'PATH': os.environ['PATH'], 'NODE_EXTRA_CA_CERTS': str(cert)})
            try:
                async with asyncio.timeout(chunks * .04 + 25):
                    async for line in child.stdout:
                        data = json.loads(line)
                        if 'checkpoint' in data:
                            # Sample both endpoints at this signal, independently of their clock origins.
                            report['checkpoints'].append(dict(data['checkpoint'], gatewayMs=ms(),
                                                              gateway=len(received)//2, peer=len(forwarded)//2))
                        elif data.get('beforeStop') is True:
                            report['beforeStop'] = dict(ms=ms(), received=len(received)//2, forwarded=len(forwarded)//2)
                            child.stdin.write(b'continue\n')
                            await child.stdin.drain()
                        else:
                            report['androidJS'] = data
                    assert await child.wait() == 0
            finally:
                if child.returncode is None:
                    child.kill()
                    await child.wait()
    client = report['androidJS']
    assert client['attempt'] == report['attempt']
    assert report['health'] == report['connections'] == report['upstreams'] == len(report['stopMs']) == 1
    assert received == forwarded == b''.join(bytes([0 if not long and 125 <= i < 150 else i % 251 + 1]) * 1280
                                              for i in range(chunks)) + b'Z' * 274
    assert report['beforeStop']['forwarded'] >= len(received) // 2 * .95
    frames, tail = divmod(len(received) // 2, 960)
    assert [n for _, n in client['frames']] == [n for _, n in report['gateway']] == [960] * frames + [tail]
    assert [n for _, n in report['peer']] == [640] * chunks + [137, 0]
    assert client['readbackText'] == expected[-1] + '。'
    assert client['releaseMs'] <= client['markerMs'] <= client['finalMs'] <= client['committedMs']
    points = [5, 15, 25, 35, 45, 53] if long else [5, 6, 12.4]
    for point, seconds in zip(report['checkpoints'], points, strict=True):
        assert point['captured'] == seconds * 16000
        assert point['gateway'] >= point['peer'] >= point['captured'] * .95, point
    streams = dict(androidJS=client['frames'], gateway=report['gateway'], peer=report['peer'])
    report['maxGapMs'] = {key: max(b[0] - a[0] for a, b in zip(frames, frames[1:]) if b[1])
                          for key, frames in streams.items()}
    counts = [2, 3, 4, 5, 6, 7] if long else [2, 2, 3]
    failure = check_live_text(report, expected, counts)
    report['livePreviewFailure'] = failure
    report['livePreviewPassed'] = failure is None
    if case == 'final-only':
        assert failure == 'peer: no partial before stop'
        assert not (client['receivedMs'] or client['previewsMs'] or report['gatewayPartialsMs'])
    else:
        assert failure is None, failure
    report['frameColumns'] = ['ms from gateway start', 'samples, zero means end marker']
    report['byteExact'] = True
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--case', choices=('short', 'long', 'final-only'), default='short')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        cert, key = Path(work) / 'cert.pem', Path(work) / 'key.pem'
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                        '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
                        '-keyout', key, '-out', cert], check=True, stderr=subprocess.PIPE)
        asyncio.run(run(cert, key, args.case))
