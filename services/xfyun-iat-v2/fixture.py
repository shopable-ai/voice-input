"""Run the production bridge against one deterministic loopback-only peer."""
import argparse
import asyncio
import base64
import json

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from gateway import Gateway, request_gate
from test_gateway import TEST_CREDENTIALS, event


async def vendor(socket, scenario="normal"):
    lengths = []
    try:
        async for packet in socket:
            audio = json.loads(packet)["payload"]["audio"]
            stage = audio["status"]
            lengths.append(len(base64.b64decode(audio["audio"], validate=True)))
            if stage == 0:
                if scenario == "silence":
                    continue
                await socket.send(json.dumps(event(1, ["请用马克档"])))
                await asyncio.sleep(0.4)
                await socket.send(json.dumps(event(2, ["请用马克当"], mode="rpl", rg=[1, 1])))
                if scenario in ("disconnect", "reject", "early"):
                    await asyncio.sleep(0.6)
                    if scenario == "reject":
                        await socket.send('{"header":{"code":10105,"status":2}}')
                    elif scenario == "early":
                        await socket.send(json.dumps(event(3, ["提前结束"], status=2)))
                    return
            if stage == 2:
                if scenario == "timeout":
                    await socket.wait_closed()
                    return
                await asyncio.sleep(0.45)
                terminal = event(3, ["   " if scenario == "silence" else "格式。"], status=2)
                await socket.send(json.dumps(terminal))
                if scenario == "duplicate":
                    await socket.send(json.dumps(terminal))
                return
    except ConnectionClosed:
        pass
    finally:
        print(json.dumps({"scenario": scenario, "bytes": sum(lengths), "frames": len(lengths),
                          "ends": lengths.count(0), "tail": next((n for n in reversed(lengths) if n), 0)}),
              flush=True)


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--allow-origin", required=True)
    parser.add_argument("--plan", nargs="+", choices=("normal", "duplicate", "timeout", "disconnect",
                                                     "reject", "silence", "early"))
    args = parser.parse_args()
    plan = iter(args.plan or ())

    async def peer(socket):
        await vendor(socket, next(plan, "unexpected" if args.plan else "normal"))

    async def gate(connection, request):
        if args.plan and request.path == "/late":
            await asyncio.sleep(3.5)
            return None
        if args.plan and request.path == "/refuse":
            return connection.respond(403, "refused")
        return request_gate(connection, request)

    async with serve(peer, "127.0.0.1", 0, max_queue=128, close_timeout=1) as upstream:
        url = f"ws://127.0.0.1:{upstream.sockets[0].getsockname()[1]}/v1"
        gateway = Gateway(TEST_CREDENTIALS, lambda: connect(url, proxy=None))
        async with serve(gateway.handle, "127.0.0.1", args.port, process_request=gate,
                         origins=[args.allow_origin], compression=None, max_size=8192):
            print(f"fixture ws://127.0.0.1:{args.port}/asr", flush=True)
            await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
