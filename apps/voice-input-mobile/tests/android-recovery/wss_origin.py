#!/usr/bin/env python3
"""Loopback origin for a temporary WSS tunnel used by physical Android acceptance."""

import argparse
import asyncio
from hmac import compare_digest
from http import HTTPStatus
from http.client import HTTPConnection, HTTPException
import ipaddress
import json
import os
from pathlib import Path
import re
from secrets import token_urlsafe
import signal
import ssl
import sys

from websockets.asyncio.server import serve

FUNASR = Path(__file__).resolve().parents[4] / 'services/funasr'
sys.path[:0] = [str(FUNASR / 'recovery_lab'), str(FUNASR)]
from listener import Trace, relay_handler


def private_output(path, flags):
    return os.open(path, flags, 0o600)


def backend_ready(port):
    connection = HTTPConnection('127.0.0.1', port, timeout=1)
    try:
        connection.request('GET', '/health')
        response = connection.getresponse()
        health = json.loads(response.read(2048))
        return (response.status == 200 and health.get('status') == 'ok' and
                health.get('mode') == 'online' and health.get('model') == 'paraformer-zh-streaming')
    except (OSError, HTTPException, ValueError, AttributeError):
        return False
    finally:
        connection.close()


async def run(args):
    path = '/asr' if args.discovery else '/asr/' + token_urlsafe(24)
    authority = str(args.bind) + (f':{args.port}' if args.port != 443 else '')
    endpoint = 'wss://' + authority + path
    backend_port = int(args.backend.removesuffix('/').rsplit(':', 1)[1])
    done = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, done.set)

    async def authorize(connection, request):
        if args.discovery and ipaddress.IPv4Address(connection.remote_address[0]) not in args.allow_peer:
            return connection.respond(HTTPStatus.FORBIDDEN, 'Peer not allowed')
        if args.discovery and request.path == '/voice-input/asr-health.json':
            ready = await asyncio.to_thread(backend_ready, backend_port)
            response = connection.respond(HTTPStatus.OK if ready else HTTPStatus.SERVICE_UNAVAILABLE, json.dumps({
                'version': 1, 'service': 'voice-input-asr', 'ready': ready,
                'name': 'FunASR development', 'endpoint': endpoint,
            }))
            del response.headers['Content-Type']
            response.headers['Content-Type'] = 'application/json'
            response.headers['Cache-Control'] = 'no-store'
            if args.web_origin and request.headers.get('Origin') == args.web_origin:
                response.headers['Access-Control-Allow-Origin'] = args.web_origin
                response.headers['Vary'] = 'Origin'
            print(f'asr-health ready={str(ready).lower()}', flush=True)
            return response
        if not compare_digest(request.path.encode('utf-8'), path.encode('ascii')):
            return connection.respond(HTTPStatus.NOT_FOUND, 'Not found\n')

    tls = None
    if args.cert:
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version = ssl.TLSVersion.TLSv1_2
        tls.load_cert_chain(args.cert, args.key)

    with open(args.trace, 'x', buffering=1, opener=private_output) as output:
        async with serve(relay_handler(args.backend, Trace(output)), str(args.bind), args.port, ssl=tls,
                         process_request=authorize, compression=None, max_size=8192,
                         max_queue=4, close_timeout=1) as server:
            port = server.sockets[0].getsockname()[1]
            with open(args.ready, 'x', opener=private_output) as ready:
                ready.write(json.dumps(dict(port=port, path=path)) + '\n')
            await done.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--backend', required=True, help='dedicated FunASR ws://127.0.0.1:PORT origin')
    parser.add_argument('--bind', default='127.0.0.1', type=ipaddress.IPv4Address, help='loopback or isolated private LAN address')
    parser.add_argument('--cert', type=Path, help='TLS chain for a direct WSS route')
    parser.add_argument('--key', type=Path, help='TLS server key')
    parser.add_argument('--port', default=0, type=int, help='explicit listener port for isolated development')
    parser.add_argument('--discovery', action='store_true', help='publish readiness for the development /asr route')
    parser.add_argument('--allow-peer', type=ipaddress.IPv4Address, action='append', default=[],
                        help='source IP of an explicitly authorized test client, repeat for multiple clients')
    parser.add_argument('--web-origin', help='exact permitted Expo Web origin for the discovery response')
    parser.add_argument('--ready', type=Path, required=True, help='new private file for port and path')
    parser.add_argument('--trace', type=Path, required=True, help='new private file for relay metadata')
    args = parser.parse_args()
    if not re.fullmatch(r'ws://127\.0\.0\.1:[1-9][0-9]{0,4}/?', args.backend):
        parser.error('backend must be a dedicated loopback WebSocket')
    private_lan = any(args.bind in ipaddress.IPv4Network(network) for network in
                      ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))
    if bool(args.cert) != bool(args.key) or not (args.bind.is_loopback or (args.cert and private_lan)):
        parser.error('non-loopback routes require TLS and an explicit private LAN address')
    if not 0 <= args.port <= 65535 or (args.discovery and not (private_lan and args.port and args.cert and args.allow_peer)):
        parser.error('discovery requires a private LAN address, fixed port, TLS, and a test-client allowlist')
    if args.web_origin and not args.discovery:
        parser.error('web origin is only used with discovery')
    if args.ready.exists() or args.trace.exists():
        parser.error('ready and trace paths must be unused')
    asyncio.run(run(args))


if __name__ == '__main__':
    main()
