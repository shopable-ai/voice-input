"""Online transport regression checks. No weights, downloads or microphone."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
import threading
import unittest

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosedError

from streaming_server import CHUNK_INTERVAL, CHUNK_SIZE, FRAME_BYTES, OnlineService


class Model:
    def __init__(self):
        self.calls = []
        self.entered = threading.Event()
        self.release = threading.Event()
        self.release.set()

    def generate(self, *, input, cache, is_final, **options):
        self.calls.append((len(input), is_final, bool(cache)))
        cache['seen'] = True
        self.entered.set()
        if not self.release.wait(5):
            raise TimeoutError('test did not release model')
        return [{'text': '尾' if is_final else ''}]


class Transport(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.model = Model()
        self.server_socket = None
        self.done = asyncio.Event()
        worker = ThreadPoolExecutor(max_workers=1)
        self.addCleanup(worker.shutdown)
        service = OnlineService(self.model, worker)

        async def handler(ws):
            self.server_socket = ws
            await service.handle(ws)
            self.done.set()

        server = await self.enterAsyncContext(serve(handler, '127.0.0.1', 0))
        self.url = 'ws://127.0.0.1:' + str(server.sockets[0].getsockname()[1])

    async def start(self, name='s7'):
        ws = await self.enterAsyncContext(connect(self.url, proxy=None))
        await ws.send(json.dumps(dict(mode='online', is_speaking=True, wav_name=name,
                                      chunk_size=CHUNK_SIZE, chunk_interval=CHUNK_INTERVAL)))
        return ws

    async def complete(self, ws, name='s7'):
        await ws.send('{"is_speaking":false}')
        frames = [json.loads(msg) async for msg in ws]
        self.assertEqual(frames, [dict(mode='online', wav_name=name, text='尾', is_final=True)])

    async def test_abandoned_backlog_and_next_session(self):
        # End the transport while one silent chunk is running. The second chunk
        # and stop are already buffered. Neither can produce a usable result.
        self.model.release.clear()
        ws = await self.start()
        try:
            for _ in range(CHUNK_INTERVAL):
                await ws.send(bytes(FRAME_BYTES))
            self.assertTrue(await asyncio.to_thread(self.model.entered.wait, 3))
            for _ in range(CHUNK_INTERVAL):
                await ws.send(bytes(FRAME_BYTES))
            await ws.send('{"is_speaking":false}')
            await ws.close()
            await asyncio.wait_for(self.server_socket.wait_closed(), 3)
        finally:
            self.model.release.set()
        await asyncio.wait_for(self.done.wait(), 3)
        self.assertEqual(self.model.calls, [(9600, False, False)])
        fresh = await self.start('new')
        await fresh.send(bytes(2))
        await self.complete(fresh, 'new')
        self.assertEqual(self.model.calls[-1], (960, True, False))

    async def test_exact_chunk_flushes_cache_once(self):
        ws = await self.start()
        for _ in range(CHUNK_INTERVAL):
            await ws.send(bytes(FRAME_BYTES))
        await self.complete(ws)
        self.assertEqual(self.model.calls, [(9600, False, False), (0, True, True)])

    async def test_partial_tail_is_padded(self):
        ws = await self.start()
        await ws.send(bytes(42))
        await self.complete(ws)
        self.assertEqual(self.model.calls, [(960, True, False)])

    async def test_empty_session_is_not_inferred(self):
        ws = await self.start()
        await ws.send('{"is_speaking":false}')
        self.assertEqual([json.loads(m) async for m in ws], [dict(mode='online', wav_name='s7', text='', is_final=True)])
        self.assertFalse(self.model.calls)

    async def test_unaligned_frame_is_rejected(self):
        ws = await self.start()
        await ws.send(bytes(3))
        with self.assertRaises(ConnectionClosedError):
            await ws.recv()
        self.assertEqual(ws.close_code, 1008)
        self.assertFalse(self.model.calls)


if __name__ == '__main__':
    unittest.main()
