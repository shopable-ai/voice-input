#!/usr/bin/env python3
"""Actual gateway + loopback-only mock Bailian WebSocket in one process. No key or cloud dial."""

import argparse
import asyncio
from contextlib import asynccontextmanager
import json

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from gateway import Gateway, LOOPBACK, arguments, listen, run

SCENARIOS = ("normal", "early", "failed", "empty", "unfinished", "timeout")


def event(task, kind, payload=None):
    return json.dumps({"header": {"task_id": task, "event": kind}, "payload": payload or {}})


def sentence(task, index, text, end=False):
    return event(task, "result-generated", {"output": {"sentence": {
        "sentence_id": index, "text": text, "sentence_end": end,
    }}})


async def mock_bailian(socket, scenario="normal", delay=0.5):
    try:
        start = json.loads(await socket.recv())
        task = start["header"]["task_id"]
        polished = start["payload"]["parameters"]["disfluency_removal_enabled"]
        await socket.send(event(task, "task-started"))
        if scenario == "early":
            await socket.send(event(task, "task-finished"))
            return
        if not isinstance(await socket.recv(), bytes):
            return
        await socket.send(sentence(task, 1, "白练"))
        await asyncio.sleep(delay)
        await socket.send(sentence(task, 1, "百炼"))
        async for frame in socket:
            if isinstance(frame, bytes):
                continue
            finish = json.loads(frame)["header"]
            if finish["action"] != "finish-task" or finish["task_id"] != task:
                return
            if scenario == "failed":
                await socket.send(event(task, "task-failed"))
                return
            if scenario == "timeout":
                await socket.wait_closed()
                return
            text = "百炼实时测试。" if polished else "百炼，嗯，实时测试。"
            await socket.send(sentence(task, 1, "" if scenario == "empty" else text,
                                       end=scenario != "unfinished"))
            await asyncio.sleep(delay / 2)
            await socket.send(event(task, "task-finished", {"output": {}}))
            return
    except ConnectionClosed:
        pass  # client cancellation or deliberate protocol error


def address(server):
    return f"ws://{LOOPBACK}:{server.sockets[0].getsockname()[1]}"


@asynccontextmanager
async def local_gateway(vendor, *, compare_only=False, **timeouts):
    async with serve(vendor, LOOPBACK, 0, origins=[None], compression=None, close_timeout=1) as upstream:
        def dial():
            return connect(address(upstream), proxy=None, compression=None, close_timeout=1)

        yield Gateway(dial, compare_only=compare_only, **timeouts)


async def check(gateway):
    """Self-contained single recording, including a one-sample tail."""
    compare = gateway.compare_only
    async with listen(gateway, 0, [], fixture=True) as server:
        url = address(server) + ("/compare" if compare else "/")
        async with connect(url, proxy=None) as client:
            await client.send(json.dumps({"mode": "compare-06" if compare else "online",
                                          "wav_name": "fixture", "is_speaking": True,
                                          "wav_format": "pcm", "audio_fs": 16000, "text_mode": "snapshot"}))
            await client.send(bytes(1920))
            await client.send(bytes(2))
            await client.send('{"is_speaking":false}')
            replies = []
            async for raw in client:
                print(raw)
                replies.append(json.loads(raw))
            field = "comparison_text" if compare else "text"
            final = "百炼实时测试。" if compare else "百炼，嗯，实时测试。"
            if ([r[field] for r in replies] != ["白练", "百炼", final, final]
                    or replies[-1]["through_samples"] != 961
                    or (compare and any("is_final" in r or "text" in r or r["direct_write"] for r in replies))
                    or (compare and [r["event"] for r in replies] != ["preview"] * 3 + ["complete"])
                    or (not compare and [r["is_final"] for r in replies] != [False] * 3 + [True])):
                raise RuntimeError("fixture contract mismatch")


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", choices=SCENARIOS, default="normal")
    parser.add_argument("--check", action="store_true", help="Exercise a successful recording on ephemeral ports and exit")
    args = arguments(parser, fixture=True)
    if args.check and args.scenario != "normal":
        parser.error("--check requires --scenario normal")

    async def vendor(socket):
        await mock_bailian(socket, args.scenario, delay=0 if args.check else 0.5)

    async with local_gateway(vendor, compare_only=args.compare_only) as gateway:
        if args.check:
            async with asyncio.timeout(5):
                await check(gateway)
        else:
            await run(gateway, args, fixture=True)


if __name__ == "__main__":
    asyncio.run(main())
