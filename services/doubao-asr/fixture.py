#!/usr/bin/env python3
"""Offline EGO fixture. Both the real gateway and its mock vendor bind to loopback."""

import argparse
import asyncio
from contextlib import asynccontextmanager
import gzip
import json
import struct

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

import gateway


FIRST = "豆包留式"
REVISED = "豆包流式。"
FINAL = "豆包流式。二遍识别完成。"
SCENARIOS = ("normal", "empty", "early", "error", "short", "timeout")
MOCK_PATH = "/api/v3/sauc/bigmodel_async"


def response(seq, data):
    payload = gzip.compress(json.dumps(data, ensure_ascii=False).encode())
    flags = 0x93 if seq < 0 else 0x91
    return struct.pack(">BBBBiI", 0x11, flags, 0x11, 0, seq, len(payload)) + payload


def snapshot(seq, text, samples, definite):
    return response(seq, {"audio_info": {"duration": samples // 16}, "result": {
        "text": text, "utterances": [{"text": text, "definite": definite}] if text else [],
    }})


def unpack(raw):
    if not isinstance(raw, bytes) or len(raw) < 8 or int.from_bytes(raw[4:8], "big") != len(raw) - 8:
        raise ValueError("invalid client packet")
    return raw[:4], gzip.decompress(raw[8:])


async def mock_vendor(socket, scenario):
    try:
        request = socket.request
        if (request.path != MOCK_PATH or request.headers.get("X-Api-Key") != "fixture-only"
                or request.headers.get("X-Api-Resource-Id") != "volc.seedasr.sauc.duration"
                or request.headers.get("X-Api-Sequence") != "-1" or not request.headers.get("X-Api-Request-Id")
                or not request.headers.get("X-Api-Connect-Id")):
            raise ValueError("unexpected handshake")
        header, config = unpack(await socket.recv())
        params = json.loads(config)["request"]
        if (header != b"\x11\x10\x11\x00" or params["enable_nonstream"] is not True
                or params["result_type"] != "full" or params["model_name"] != "bigmodel"):
            raise ValueError("unexpected configuration")
        await socket.send(response(1, {"code": 20000000, "audio_info": {"duration": 0}}))
        samples = 0
        async for raw in socket:
            header, pcm = unpack(raw)
            last = header == b"\x11\x22\x01\x00"
            if (not 0 < len(pcm) <= 6400 or len(pcm) % 2
                    or (not last and (header != b"\x11\x20\x01\x00" or len(pcm) != 6400))):
                raise ValueError("unexpected audio frame")
            samples += len(pcm) // 2
            if scenario == "early":
                if not last:
                    await socket.send(snapshot(-2, FINAL, samples, True))
                return
            if last:
                if scenario == "timeout":
                    await socket.wait_closed()
                elif scenario == "error":
                    await socket.send(struct.pack(">IIII", 0x11F01000, 45000001, 4, 0x6E756C6C))
                else:
                    duration_samples = samples - 320 if scenario == "short" else samples
                    await socket.send(snapshot(-4, "" if scenario == "empty" else FINAL, duration_samples, True))
                return
            if samples == 3200:
                await socket.send(snapshot(2, FIRST, samples, False))
            if samples == 6400:
                # A stable sentence still isn't a recording terminal.
                await socket.send(snapshot(3, REVISED, samples, True))
    except ConnectionClosed:
        pass
    except (ValueError, KeyError, OSError):
        await socket.close(code=1008, reason="fixture protocol mismatch")


@asynccontextmanager
async def local_upstream(handler):
    async with serve(handler, gateway.LOOPBACK, 0, origins=[None], compression=None,
                     close_timeout=1, max_size=8192) as server:
        port = server.sockets[0].getsockname()[1]
        url = f"ws://127.0.0.1:{port}{MOCK_PATH}"
        yield lambda: gateway.upstream_connection(url, "fixture-only")


async def run(args):
    async with local_upstream(lambda socket: mock_vendor(socket, args.scenario)) as dial:
        app = gateway.Gateway(dial, enable_ddc=args.enable_ddc)
        await gateway.run(app, args, fixture=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--scenario", choices=SCENARIOS, default="normal")
    asyncio.run(run(gateway.arguments(parser, 18777)))
