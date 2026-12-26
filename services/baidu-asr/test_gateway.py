"""Offline tests. All WebSocket peers are bound to ephemeral loopback ports."""
import asyncio
from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, InvalidStatus

from auth import AuthError, Tokens, exchange
from credentials import Credentials, NAMES, save
from fixture import event, peer
from gateway import Gateway, LOG, listener
from probe import cer, probe, sample
from protocol import InvalidClient, Incomplete, Transcript, is_stop, obj, open_recording, start

BEGIN = {'is_speaking': True, 'mode': 'online', 'wav_name': 'test', 'audio_fs': 16000,
         'wav_format': 'pcm', 'text_mode': 'snapshot'}
STOP = '{"is_speaking": false}'
FRAME = b'\x00\x01' * 960
ORIGIN = 'http://127.0.0.1:19150'


class ProtocolTests(unittest.TestCase):
    def test_start(self):
        self.assertEqual(obj(start()), {'type': 'START', 'data': {
            'model': 'qianfan-asr-v1', 'format': 'pcm', 'sample': 16000}})
        self.assertEqual(open_recording(json.dumps(BEGIN)), 'test')

    def test_bad_start(self):
        for change in ({'wav_name': ''}, {'mode': '2pass'}, {'audio_fs': 8000}, {'channels': 2},
                       {'bit_depth': 8}, {'wav_format': 'wav'}, {'is_speaking': 1}, {'text_mode': 'delta'}):
            with self.subTest(change=change), self.assertRaises(InvalidClient):
                open_recording(json.dumps({**BEGIN, **change}))

    def test_invalid_audio_and_controls(self):
        for bad in (b'', b'a', FRAME + b'00', '{}', '[]', '{', '{"is_speaking":0}',
                    '{"is_speaking":false,"error":1}'):
            with self.assertRaises(InvalidClient):
                is_stop(bad)
        self.assertTrue(is_stop(STOP))
        self.assertFalse(is_stop(b'00'))

    def test_revision_replays_and_repeated_words(self):
        t = Transcript()
        first = event('你好。', 0, 0, 160)
        self.assertEqual(t.accept(event('拟好'), 5120), '拟好')
        self.assertEqual(t.accept(first, 5120), '你好。')
        self.assertEqual(t.accept(event('拟', 1), 5120), '你好。拟')
        self.assertIsNone(t.accept(first, 5120))
        with self.assertRaises(Incomplete):
            t.finish(2000)
        self.assertEqual(t.accept(event('你好。', 1, 160, 320), 5120), '你好。你好。')
        self.assertEqual(t.finish(5120), '你好。你好。')

    def test_malformed_events(self):
        for raw in ('[]', '{', b'{}', '{}', event('foo', 2), event(' ', end=1), event('x', end=201),
                    event('x', end=0), event('x', end=True), event('x' * 100001), event('\0'),
                    event('x').replace('MID_TEXT', 'ERROR'), event('x').replace('"err_no": 0', '"err_no": false')):
            with self.assertRaises(Incomplete):
                Transcript().accept(raw, 3200)

    def test_gap_conflict_foreign_and_stale_sentence(self):
        t = Transcript()
        t.accept(event('a', end=60), 960)
        for raw in (event('b', 2), event('b', end=60), event('a', 0), event('b', 1, 30, 50),
                    event('b', 1).replace('fixture_ws', 'other_ws')):
            with self.assertRaises(Incomplete):
                t.accept(raw, 1920)

    def test_nonzero_tail_does_not_count_as_silence(self):
        t = Transcript()
        t.accept(event('字', end=40), 960)
        self.assertEqual(t.finish(640), '字')
        for last in (0, 641, 960):
            with self.assertRaises(Incomplete):
                t.finish(last)

    def test_private_file_creation_and_guards(self):
        with TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True):
            path = Path(tmp) / 'keys' / 'test.json'
            save(('fixtureA', 'fixtureB'), path)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertNotIn('fixtureA', repr(Credentials.load(path)))
            with self.assertRaises(FileExistsError):
                save(('fixtureC', 'fixtureD'), path)
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                Credentials.load(path)
            path.chmod(0o600)
            path.parent.chmod(0o755)
            with self.assertRaises(ValueError):
                Credentials.load(path)

    def test_no_combining_credential_sources(self):
        with TemporaryDirectory() as tmp, patch.dict(os.environ, {NAMES[0]: 'fixtureA'}, clear=True):
            path = Path(tmp) / 'test.json'
            save(('fixtureC', 'fixtureD'), path)
            with self.assertRaises(ValueError):
                Credentials.load(path)

    @patch('auth.HTTPSConnection')
    def test_oauth_fails_closed(self, connection):
        creds = Credentials('exampleA', 'exampleB')
        result = connection.return_value.getresponse.return_value
        for status, raw in [(302, b''), (401, b'{}'), (200, b'{"error":"exampleA"}'), (200, b'not-json')]:
            result.status, result.read.return_value = status, raw
            with self.assertRaises(AuthError) as failure:
                exchange(creds)
            self.assertNotIn('exampleA', str(failure.exception))
        self.assertEqual(connection.return_value.request.call_args.args, ('POST', '/oauth/2.0/token'))


@asynccontextmanager
async def harness(upstream, timeout=1.5):
    async with serve(upstream, '127.0.0.1', 0, compression=None, logger=LOG) as mock:
        def dial():
            return connect('ws://127.0.0.1:' + str(mock.sockets[0].getsockname()[1]), proxy=None, logger=LOG)
        async with listener(Gateway(dial, pace=0, timeout=timeout), 0, [ORIGIN]) as server:
            yield 'ws://127.0.0.1:' + str(server.sockets[0].getsockname()[1]) + '/asr'


async def session(url, pcm, stop=True):
    async with connect(url, origin=ORIGIN, proxy=None, logger=LOG) as app:
        await app.send(json.dumps(BEGIN))
        for offset in range(0, len(pcm), len(FRAME)):
            await app.send(pcm[offset:offset+len(FRAME)])
        if stop:
            await app.send(STOP)
        replies = []
        try:
            async with asyncio.timeout(6):
                async for raw in app:
                    replies.append(obj(raw))
        except ConnectionClosed:
            pass
        return replies, app.close_code


class WebSocketTests(unittest.IsolatedAsyncioTestCase):
    @patch('auth.exchange', return_value=('exampleA', 3600))
    async def test_cache(self, exchange_mock):
        tokens = Tokens(Credentials('fixtureA', 'fixtureB'))
        await asyncio.gather(tokens.get(), tokens.get())
        self.assertEqual(exchange_mock.call_count, 1)
        tokens.expires = 0
        await tokens.get()
        self.assertEqual(exchange_mock.call_count, 2)

    async def test_no_upstream_without_audio(self):
        called = []

        async def observe(ws):
            called.append(True)

        async with harness(observe) as url:
            self.assertEqual(await session(url, b''), ([], 1008))
        self.assertEqual(called, [])

    async def test_unauthorized_origin_and_query_path(self):
        async with harness(lambda ws: peer(ws, 'normal')) as url:
            for uri, origin, code in [(url, 'https://invalid.test', 403), (url + '?x=1', ORIGIN, 404)]:
                with self.assertRaises(InvalidStatus) as failure:
                    async with connect(uri, origin=origin, proxy=None, logger=LOG):
                        self.fail('unexpected connection')
                self.assertEqual(failure.exception.response.status_code, code)

    async def test_tail_exact_pcm_and_final_after_close(self):
        frames = []

        async def server(ws):
            frames.append(obj(await ws.recv()))
            async for raw in ws:
                if isinstance(raw, bytes):
                    frames.append(raw)
                else:
                    frames.append(obj(raw))
                    await ws.send(event('完成', end=321))
                    await ws.send(event('完成', end=321))
                    return

        pcm = FRAME * 5 + FRAME[:642]
        async with harness(server) as url:
            replies, code = await session(url, pcm)
        self.assertEqual(frames[0], obj(start()))
        self.assertEqual(frames[-1], {'type': 'FINISH'})
        self.assertEqual([len(b) for b in frames[1:-1]], [5120, 5120, 2])
        self.assertEqual(b''.join(frames[1:-1]), pcm)
        self.assertEqual(code, 1000)
        self.assertEqual(replies, [{'mode': 'online', 'wav_name': 'test', 'text_mode': 'snapshot',
                                    'text': '完成', 'is_final': True, 'through_samples': 5121}])

    async def test_digital_silence_never_yields_text(self):
        async def server(ws):
            await ws.recv()
            await ws.recv()
            await ws.send(event('误报', end=160))
        async with harness(server) as url:
            replies, code = await session(url, bytes(5760))
        self.assertEqual(code, 1011)
        self.assertFalse(any(r['is_final'] for r in replies))

    async def test_cancel_sends_cancel_not_finish(self):
        commands = []

        async def server(ws):
            async for raw in ws:
                if isinstance(raw, str):
                    commands.append(obj(raw)['type'])
                else:
                    await ws.send(event('临时'))

        async with harness(server) as url:
            async with connect(url, proxy=None, logger=LOG) as app:
                await app.send(json.dumps(BEGIN))
                for _ in range(3):
                    await app.send(FRAME)
                self.assertFalse(obj(await app.recv())['is_final'])
        self.assertEqual(commands, ['START', 'CANCEL'])

    async def test_timeout_disconnect_error_pending_and_short(self):
        for case in ('timeout', 'disconnect', 'error', 'missing', 'short', 'silence'):
            with self.subTest(case=case):
                async with harness(lambda ws: peer(ws, case), timeout=1) as url:
                    rows, code = await session(url, FRAME * 10)
                self.assertEqual(code, 1011)
                self.assertFalse(any(r['is_final'] for r in rows))

    async def test_clean_close_before_stop_is_not_final(self):
        async def server(ws):
            await ws.recv()
            await ws.recv()
            await ws.send(event('过早', end=160))
        async with harness(server) as url:
            replies, code = await session(url, FRAME * 3, stop=False)
        self.assertEqual(code, 1011)
        self.assertFalse(any(r['is_final'] for r in replies))

    async def test_error_after_final_sentence(self):
        async def server(ws):
            await ws.recv()
            while isinstance(await ws.recv(), bytes):
                pass
            await ws.send(event('暂定', end=180))
            await ws.close(1011)
        async with harness(server) as url:
            self.assertEqual(await session(url, FRAME * 3), ([], 1011))

    async def test_cloud_observation_replay_offline(self):
        # Only sanitized sentence data is replayed. No credentials or internet.
        root = Path(__file__).resolve().parents[2]
        saved = json.loads((root / 'apps/voice-input-mobile/evidence/ego-baidu-asr-2026-12-24/baidu-s7.json').read_text())
        self.assertEqual(cer(saved['events'][-1]['text']), 0.5)

        async def server(ws):
            await ws.recv()
            count = 0
            async for part in ws:
                if isinstance(part, str):
                    last = saved['events'][-1]
                    await ws.send(event(last['text'], end=last['end_time']))
                    return
                if count < 2:
                    await ws.send(event(saved['events'][count]['text']))
                count += 1
        async with serve(server, '127.0.0.1', 0, logger=LOG) as mock:
            def dial():
                return connect('ws://127.0.0.1:' + str(mock.sockets[0].getsockname()[1]), proxy=None, logger=LOG)
            replay = await probe(dial, sample())
        self.assertEqual([r['text'] for r in replay['events']], [r['text'] for r in saved['events']])
        self.assertEqual(replay['providerCer'], 0.5)
        self.assertLess(replay['firstPreviewMs'], replay['stopMs'])
        self.assertTrue(replay['pcmMatched'])
        self.assertEqual((replay['dials'], replay['finalCount'], replay['gatewayClose']), (1, 0, 1011))


if __name__ == '__main__':
    unittest.main()
