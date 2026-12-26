#!/usr/bin/env python3
"""Bailian 05 speech gateway or isolated 06 comparison service."""

import argparse
import asyncio
from dataclasses import dataclass
import json
import logging
import os
import re
import signal
import uuid

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import WebSocketException

from protocol import (MODEL, SAMPLE_RATE, ClientError, Transcript, UpstreamError, check_pcm,
                      check_stop, command, open_recording, read_event, response)

LOOPBACK = "127.0.0.1"
REGIONS = ("cn-beijing", "ap-southeast-1")
LOG = logging.getLogger("voice_input.bailian_asr")
LOG.setLevel(logging.WARNING)


class DirectConnection(connect):
    def process_redirect(self, exc):
        # Keep audio and authorization tied to the configured deployment.
        return exc


@dataclass(frozen=True, repr=False)
class Cloud:
    region: str
    workspace: str
    api_key: str

    def __post_init__(self):
        if self.region not in REGIONS:
            raise ValueError("unsupported region")
        if not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", self.workspace):
            raise ValueError("set a valid BAILIAN_WORKSPACE_ID")
        if not re.fullmatch(r"[A-Za-z0-9_.~+/=-]{1,512}", self.api_key):
            raise ValueError("set a valid DASHSCOPE_API_KEY")

    def dial(self):
        host = f"{self.workspace}.{self.region}.maas.aliyuncs.com"
        return DirectConnection(f"wss://{host}/api-ws/v1/inference", proxy=None,
                       additional_headers={"Authorization": f"Bearer {self.api_key}"},
                       compression=None, max_size=512_000, open_timeout=4, close_timeout=1, logger=LOG)


async def until_closed(work, guard):
    """Stop both coroutines on first completion. Cancellation or bad input wins a tie."""
    job, monitor = asyncio.create_task(work), asyncio.create_task(guard)
    try:
        await asyncio.wait((job, monitor), return_when=asyncio.FIRST_COMPLETED)
        if monitor.done():
            return monitor.result()
        return job.result()
    finally:
        job.cancel()
        monitor.cancel()
        await asyncio.gather(job, monitor, return_exceptions=True)


class Gateway:
    def __init__(self, dial, *, compare_only=False, start_timeout=5, final_timeout=8):
        self.dial = dial
        self.compare_only = compare_only
        self.start_timeout = start_timeout
        self.final_timeout = final_timeout

    async def handle(self, client):
        try:
            async with asyncio.timeout(90):
                name = open_recording(await asyncio.wait_for(client.recv(), 5), self.compare_only)
                first = await asyncio.wait_for(client.recv(), 8)
                check_pcm(first, 0)  # no cloud connection for a stop without audio
                await until_closed(self.transcribe(client, name, first), client.wait_closed())
        except ClientError as error:
            await client.close(code=1008, reason=str(error))
        except (OSError, WebSocketException, UpstreamError, UnicodeError):
            # Don't echo exception details, transcripts, or upstream close reasons.
            if client.close_code is None:
                await client.close(code=1011, reason="recognition unavailable or incomplete")

    async def transcribe(self, client, name, first):
        task_id = str(uuid.uuid4())
        async with self.dial() as upstream:
            await upstream.send(command(task_id, "run-task", compare_only=self.compare_only))
            event, _ = read_event(await asyncio.wait_for(upstream.recv(), self.start_timeout), task_id)
            if event != "task-started":
                raise UpstreamError("missing task-started")
            sent = 0
            finished_sending = False

            async def send_audio():
                nonlocal sent, finished_sending
                frame = first
                loop = asyncio.get_running_loop()
                next_send = loop.time()
                while isinstance(frame, bytes):
                    check_pcm(frame, sent)
                    # Pace any backlog from the opening handshake, preserving the exact short tail.
                    await asyncio.sleep(max(0, next_send - loop.time()))
                    await upstream.send(frame)
                    sent += len(frame)
                    next_send = max(loop.time(), next_send + len(frame) / (2 * SAMPLE_RATE))
                    frame = await asyncio.wait_for(client.recv(), 8)
                check_stop(frame)
                await upstream.send(command(task_id, "finish-task"))
                finished_sending = True
                await asyncio.wait_for(client.recv(), self.final_timeout)
                raise ClientError("unexpected data after stop")

            async def read_results():
                transcript = Transcript()
                while True:
                    kind, payload = read_event(await upstream.recv(), task_id)
                    if kind == "task-finished":
                        if not finished_sending:
                            raise UpstreamError("early task-finished")
                        return transcript.complete()
                    if kind != "result-generated" or not sent:
                        raise UpstreamError("unexpected event before audio or duplicate start")
                    if transcript.update(payload):
                        await client.send(response(name, transcript.text, self.compare_only))

            text = await until_closed(read_results(), send_audio())
            if client.close_code is None:
                await client.send(response(name, text, self.compare_only, samples=sent // 2))


def listen(gateway, port, origins, *, fixture=False):
    paths = {"/compare"} if gateway.compare_only else {"/asr"}
    if fixture and not gateway.compare_only:
        paths.add("/")  # development Web client's fixed loopback route

    def gate(connection, request):
        if request.path == "/health":
            data = {"status": "fixture" if fixture else "configured", "model": MODEL,
                    "plan": "06" if gateway.compare_only else "05"}
            reply = connection.respond(200, json.dumps(data) + "\n")
            del reply.headers["Content-Type"]
            reply.headers["Content-Type"] = "application/json"
            reply.headers["Cache-Control"] = "no-store"
            return reply
        if request.path not in paths:
            return connection.respond(404, "Not found\n")
        return None

    return serve(gateway.handle, LOOPBACK, port, process_request=gate, origins=[None, *origins],
                 max_size=8192, compression=None, close_timeout=1, logger=LOG)


def arguments(parser, *, fixture=False):
    parser.add_argument("--port", type=int)
    parser.add_argument("--allow-origin", action="append", default=[], help="Exact Web Origin (repeatable)")
    parser.add_argument("--compare-only", action="store_true", help="Serve only 06 at /compare, never /asr")
    args = parser.parse_args()
    if args.port is None:
        args.port = 18771 if args.compare_only else (18767 if fixture else 18770)
    if not (0 if fixture else 1) <= args.port <= 65535:
        parser.error("invalid port")
    return args


async def run(gateway, args, *, fixture=False):
    stopped = asyncio.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(sig, stopped.set)
    async with listen(gateway, args.port, args.allow_origin, fixture=fixture) as server:
        port = server.sockets[0].getsockname()[1]
        path = "/compare" if gateway.compare_only else ("/" if fixture else "/asr")
        print(f"{'fixture' if fixture else 'cloud'} ws://{LOOPBACK}:{port}{path}", flush=True)
        await stopped.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region", required=True, choices=REGIONS)
    args = arguments(parser)
    try:
        cloud = Cloud(args.region, os.environ.get("BAILIAN_WORKSPACE_ID", ""),
                      os.environ.get("DASHSCOPE_API_KEY", ""))
    except ValueError as error:
        parser.error(str(error))
    asyncio.run(run(Gateway(cloud.dial, compare_only=args.compare_only), args))


if __name__ == "__main__":
    main()
