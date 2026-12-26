"""Single browser probe. Relay only the approved mandarin PCM, never microphone data."""
import argparse
import asyncio
from contextlib import asynccontextmanager
import getpass
import hashlib
import json
from pathlib import Path
import wave

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve

from gateway import ClientProtocolError, Credentials, Gateway, WIRE_LOG, is_stop, request_gate
from probe import CASES, WireObservation, prompt_credentials, read_sample


class ApprovedInput:
    """Reject wrong, extra and incomplete frames before they reach the bridge."""
    def __init__(self, client, pcm):
        self.client = client
        self.pcm = pcm
        self.offset = None

    def __getattr__(self, name):
        return getattr(self.client, name)

    async def recv(self):
        raw = await self.client.recv()
        if self.offset is None:
            self.offset = 0
            return raw  # Gateway validates the control frame.
        if is_stop(raw):
            if self.offset != len(self.pcm):
                raise ClientProtocolError("incomplete sample")
            return raw
        if not raw or self.pcm[self.offset:self.offset + len(raw)] != raw:
            raise ClientProtocolError("unapproved sample")
        self.offset += len(raw)
        return raw


async def serve_once(pcm, credentials, local=None):
    upstream = Gateway(credentials)
    wire = None
    attempts = 0
    used = False
    finished = asyncio.Event()

    @asynccontextmanager
    async def dial():
        nonlocal wire, attempts
        attempts += 1
        async with (connect(local, proxy=None, logger=WIRE_LOG) if local else upstream.dial_xfyun()) as ws:
            wire = WireObservation(ws)
            yield wire

    async def handle(client):
        nonlocal used
        if used:
            await client.close(1008, "already used")
            return
        used = True
        try:
            await Gateway(credentials, dial).handle(ApprovedInput(client, pcm))
        finally:
            finished.set()

    def gate(connection, request):
        if request.path == "/probe-mode":
            return connection.respond(200, "rehearsal" if local else "cloud")
        return request_gate(connection, request)

    async with serve(handle, "127.0.0.1", 19142, origins=["http://127.0.0.1:19140"],
                     process_request=gate, max_size=8192, compression=None, logger=WIRE_LOG):
        print(("fixture" if local else "cloud") + " ws://127.0.0.1:19142/asr", flush=True)
        await asyncio.wait_for(finished.wait(), 120)
    ok = bool(wire and wire.pcm.digest() == hashlib.sha256(pcm).digest() and
              wire.statuses.count(2) == 1 and wire.cloud_statuses.count(2) == 1 and not wire.cloud_error_codes)
    print(json.dumps({"mode": "rehearsal" if local else "cloud", "cloud_attempts": 0 if local else attempts,
                      "complete": ok, "error_codes": wire.cloud_error_codes if wire else [],
                      "bytes": sum(wire.audio_lengths) if wire else 0}), flush=True)
    return 0 if ok else 1


async def rehearse(pcm):
    from fixture import vendor, TEST_CREDENTIALS
    async with serve(vendor, "127.0.0.1", 0, logger=WIRE_LOG) as peer:
        return await serve_once(pcm, TEST_CREDENTIALS, f"ws://127.0.0.1:{peer.sockets[0].getsockname()[1]}/v1")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("samples", type=Path)
    parser.add_argument("--prompt", action="store_true")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--live", action="store_true")
    mode.add_argument("--rehearse", action="store_true")
    args = parser.parse_args()
    try:
        pcm = read_sample(args.samples / "mandarin.wav", CASES["mandarin"][0])
        if args.rehearse:
            return asyncio.run(rehearse(pcm))
        credentials = prompt_credentials() if args.prompt else Credentials.environment()
        return asyncio.run(serve_once(pcm, credentials))
    except (EOFError, OSError, ValueError, wave.Error, getpass.GetPassWarning):
        parser.error("Check the sample, credential input, port and 120-second window. Do not retry automatically.")


if __name__ == "__main__":
    raise SystemExit(main())
