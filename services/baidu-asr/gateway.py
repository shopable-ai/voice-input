"""Local Voice Input WebSocket gateway for Baidu realtime ASR."""
import argparse
import asyncio
from contextlib import asynccontextmanager, suppress
import json
import logging
import signal
import uuid
from urllib.parse import urlencode

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, WebSocketException

from auth import AuthError, Tokens
from credentials import Credentials
from protocol import (ENDPOINT, MAX_BYTES, MODEL, PACKET, Incomplete, InvalidClient,
                      Transcript, is_stop, open_recording, start)

# The handshake URL contains a token. Keep all frame and exception details private.
LOG = logging.getLogger('voice_input.baidu')
LOG.addHandler(logging.NullHandler())
LOG.propagate = False
LOG.setLevel(logging.CRITICAL)


class DirectConnection(connect):
    def process_redirect(self, exc):
        return exc  # Do not redirect authenticated requests.


def baidu_dialer(credentials):
    tokens = Tokens(credentials)

    @asynccontextmanager
    async def dial():
        query = urlencode({'sn': str(uuid.uuid4()), 'access_token': await tokens.get()})
        async with DirectConnection(f'{ENDPOINT}?{query}', proxy=None, compression=None,
                                    open_timeout=4, close_timeout=1, max_size=512000, logger=LOG) as cloud:
            yield cloud

    return dial


class Gateway:
    def __init__(self, dial, *, timeout=8, pace=0.16):
        self.dial = dial
        self.timeout = timeout
        self.pace = pace

    async def handle(self, app):
        try:
            async with asyncio.timeout(85):
                name = open_recording(await asyncio.wait_for(app.recv(), 5))
                first = await asyncio.wait_for(app.recv(), 8)
                if is_stop(first):
                    raise InvalidClient()
                async with self.dial() as cloud:
                    if app.close_code is None:
                        await self.stream(app, cloud, first, name)
        except InvalidClient:
            await app.close(1008, 'invalid recording')
        except (AuthError, Incomplete, WebSocketException, OSError, TimeoutError):
            await app.close(1011, 'recognition unavailable or incomplete')

    async def stream(self, app, cloud, first, name):
        transcript = Transcript()
        loop = asyncio.get_running_loop()
        received = sent = last_signal = 0
        next_send = 0
        finished = False
        await cloud.send(start())

        async def reply(text, final=False):
            message = {'mode': 'online', 'wav_name': name, 'text_mode': 'snapshot',
                       'text': text, 'is_final': final}
            if final:
                message['through_samples'] = sent // 2
            await app.send(json.dumps(message, ensure_ascii=False))

        async def packet(data):
            nonlocal sent, next_send
            if next_send > loop.time():
                await asyncio.sleep(next_send - loop.time())
            if app.close_code is not None:
                raise Incomplete()
            await cloud.send(data)
            sent += len(data)
            next_send = loop.time() + self.pace

        async def upload():
            nonlocal received, last_signal, finished
            buf = bytearray()
            frame = first
            while not is_stop(frame):
                if received + len(frame) > MAX_BYTES:
                    raise InvalidClient()
                nonzero = len(frame.rstrip(b'\0'))
                if nonzero:
                    last_signal = (received + nonzero + 1) // 2
                received += len(frame)
                buf.extend(frame)
                if len(buf) >= PACKET:
                    await packet(bytes(buf[:PACKET]))
                    del buf[:PACKET]
                frame = await asyncio.wait_for(app.recv(), 8)
            if buf:
                await packet(bytes(buf))
            if not last_signal or sent != received:
                raise Incomplete()
            await cloud.send('{"type":"FINISH"}')
            finished = True
            # Any extra control or PCM after the marker invalidates the recording.
            await asyncio.wait_for(app.recv(), self.timeout)
            raise InvalidClient()

        async def read():
            previous = ''
            async for raw in cloud:
                snapshot = transcript.accept(raw, sent // 2)
                if not finished and snapshot is not None and snapshot != previous:
                    await reply(snapshot)
                    previous = snapshot
            # FIN_TEXT alone doesn't end a stream. Wait for the server's normal close.
            if not finished or cloud.close_code != 1000 or sent != received:
                raise Incomplete()
            return transcript.finish(last_signal)

        sender = asyncio.create_task(upload())
        reader = asyncio.create_task(read())
        closed = asyncio.create_task(app.wait_closed())
        tasks = (sender, reader, closed)
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            if closed in done or app.close_code is not None:
                return
            if sender in done:
                sender.result()
            await reply(reader.result(), final=True)
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            if not finished and cloud.close_code is None:
                with suppress(ConnectionClosed, OSError, TimeoutError):
                    await asyncio.wait_for(cloud.send('{"type":"CANCEL"}'), 0.5)


def gate(connection, request):
    if request.path == '/health':
        response = connection.respond(200, json.dumps({'status': 'configured', 'model': MODEL}))
        del response.headers['Content-Type']
        response.headers['Content-Type'] = 'application/json'
        response.headers['Cache-Control'] = 'no-store'
        return response
    if request.path != '/asr':
        return connection.respond(404, 'Not found')


def listener(gateway, port, origins):
    return serve(gateway.handle, '127.0.0.1', port, origins=[None, *origins],
                 process_request=gate, compression=None, close_timeout=1, max_size=8192, logger=LOG)


async def run(gateway, port, origins):
    stopped = asyncio.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(sig, stopped.set)
    async with listener(gateway, port, origins) as server:
        print(f'ws://127.0.0.1:{server.sockets[0].getsockname()[1]}/asr', flush=True)
        await stopped.wait()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=19153)
    parser.add_argument('--allow-origin', action='append', default=[])
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error('invalid port')
    try:
        credentials = Credentials.load()
    except (ValueError, OSError, RecursionError):
        parser.error('check private Baidu configuration with credentials.py')
    asyncio.run(run(Gateway(baidu_dialer(credentials)), args.port, args.allow_origin))
