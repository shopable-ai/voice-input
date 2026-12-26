"""Loopback integration tests for the optional websockets transport."""

import asyncio
import base64
import json
import unittest
from unittest.mock import patch

import spark_audio as cli
from test_spark_audio import MARKER, PCM, events

try:
    from websockets.asyncio.server import serve
    from websockets.exceptions import InvalidStatus
except ImportError:
    serve = None


@unittest.skipIf(serve is None, 'Requires websockets 17.4')
class TransportTests(unittest.IsolatedAsyncioTestCase):
    async def test_target_and_redirect_policy(self):
        target = cli.connection(MARKER)
        self.assertEqual(target.uri, 'wss://tokens.xf-yun.com/omni/v1/realtime')
        self.assertIsNone(target.proxy)
        self.assertTrue(target.logger.disabled)
        attempts = []

        async def redirect(ws, request):
            attempts.append(request.path)
            response = ws.respond(302, 'redirect')
            response.headers['Location'] = '/other'
            return response

        async def unexpected(ws):
            attempts.append('unexpected')

        async with serve(unexpected, '127.0.0.1', 19172, process_request=redirect):
            with patch.object(cli, 'ENDPOINT', 'ws://127.0.0.1:19172/probe'), self.assertRaises(InvalidStatus):
                await cli.compare(PCM, MARKER)
        self.assertEqual(attempts, ['/probe'])

    async def test_one_websocket_round_and_handshake(self):
        frames, handshakes = [], []

        async def mock(ws):
            handshakes.append(ws.request.headers.get('Authorization') == 'Bearer ' + MARKER)
            created, *reply = events()
            await ws.send(json.dumps(created))
            async for raw in ws:
                frame = json.loads(raw)
                frames.append(frame)
                if frame['type'] == 'input_audio_buffer.commit':
                    for event in reply:
                        await ws.send(json.dumps(event))
                    return

        async with serve(mock, '127.0.0.1', 19172):
            with patch.object(cli, 'ENDPOINT', 'ws://127.0.0.1:19172/probe'):
                report = await asyncio.wait_for(cli.compare(PCM, MARKER), timeout=3)
        self.assertEqual(handshakes, [True])
        self.assertEqual(len(frames), 3)
        self.assertEqual(b''.join(base64.b64decode(e['audio']) for e in frames[:2]), PCM)
        self.assertEqual(report['generated_text'], '对照生成稿。')
