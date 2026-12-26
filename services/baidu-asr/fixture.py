"""Simulate only the Baidu peer. No cloud dial or access to real credentials."""
import argparse
import asyncio
import json

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from gateway import Gateway, LOG, run
from protocol import PACKET, obj, start

SCENARIOS = ('normal', 'early', 'timeout', 'disconnect', 'missing', 'silence', 'error', 'short')


def event(text, index=0, begin=0, end=None):
    data = {'type': 'MID_TEXT' if end is None else 'FIN_TEXT', 'err_no': 0,
            'result': text, 'sn': f'fixture_ws_{index}'}
    if end is not None:
        data.update(start_time=begin, end_time=end)
    return json.dumps(data)


async def peer(socket, scenario):
    try:
        init = obj(await socket.recv())
        assert init == obj(start())
        total = 0
        while True:
            message = await socket.recv()
            if isinstance(message, str):
                if obj(message) == {'type': 'CANCEL'}:
                    return
                assert obj(message) == {'type': 'FINISH'}
                break
            assert total % PACKET == 0 and 0 < len(message) <= PACKET and len(message) % 2 == 0
            total += len(message)
            if total == PACKET and scenario != 'silence':
                for item in (event('请用马克档'), event('请用马克当'), event('请用马克当格式。', end=120),
                             event('第二具', 1), event('第二句', 1)):
                    await socket.send(item)
                    await asyncio.sleep(0.12)
                if scenario == 'early':
                    await asyncio.sleep(3.0)
                    return
        if scenario == 'timeout':
            await socket.wait_closed()
        elif scenario == 'disconnect':
            await socket.close(1011)
        elif scenario == 'error':
            await socket.send(json.dumps({'type': 'FIN_TEXT', 'err_no': 3302, 'err_msg': 'fixture'}))
        elif scenario in ('normal', 'short'):
            end = (total + 31) // 32 - (100 if scenario == 'short' else 0)
            await socket.send(event('第二句。', 1, 120, end))
        # missing = normal close with open draft. silence = no replies at all.
    except ConnectionClosed:
        pass


async def main(args):
    async with serve(lambda socket: peer(socket, args.scenario), '127.0.0.1', 0,
                     compression=None, close_timeout=1, logger=LOG) as server:
        port = server.sockets[0].getsockname()[1]

        def local():
            return connect(f'ws://127.0.0.1:{port}', proxy=None, compression=None, close_timeout=1, logger=LOG)

        await run(Gateway(local, timeout=1.25), args.port, args.allow_origin)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=0)
    parser.add_argument('--scenario', choices=SCENARIOS, default='normal')
    parser.add_argument('--allow-origin', action='append', default=[])
    asyncio.run(main(parser.parse_args()))
