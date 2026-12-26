"""Mac-only, single-LAN-client delivery of the production IAT gateway."""
import asyncio
from ipaddress import IPv4Address, IPv4Network
import json
import logging
from pathlib import Path
import re
import signal
import ssl
import subprocess

from websockets.asyncio.server import serve
from local_control import read_state

DIRECTORY = '/voice-input/asr-discovery.json'
HEALTH = '/voice-input/asr-health.json'
STREAM = '/asr/04/xfyun-iat-v2/r1'
PORT = 18769
LOG = logging.getLogger('voice_input.iasr.lan')


def private_address(value):
    address = IPv4Address(value)
    if not any(address in IPv4Network(block) for block in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
        raise ValueError('Private LAN addresses required')
    return str(address)


def known_peer(address, expected):
    # Restrict DHCP address reuse on the trusted, directly connected Mac LAN.
    try:
        row = subprocess.check_output(['/usr/sbin/arp', '-n', address], text=True,
                                      stderr=subprocess.DEVNULL, timeout=0.5)
        return row.split()[3].lower() == expected
    except (OSError, IndexError, subprocess.SubprocessError):
        return False


def settings(path):
    try:
        data, _ = read_state(path)
        return data['enabled'], data['recommended'] if data['enabled'] else 'offline'
    except (ValueError, OSError):
        pass
    return False, 'offline'


def response(connection, data):
    result = connection.respond(200, json.dumps(data, ensure_ascii=False))
    del result.headers['Content-Type']
    result.headers['Content-Type'] = 'application/json; charset=utf-8'
    result.headers['Cache-Control'] = 'no-store'
    return result


class PhoneListener:
    def __init__(self, directory):
        self.directory = Path(directory)
        network = json.loads((self.directory / 'network.json').read_bytes())
        if not re.fullmatch(r'[a-z0-9-]{1,63}\.local', network['host']):
            raise ValueError('Use a dedicated .local host')
        self.bind = private_address(network['bind'])
        self.client = private_address(network['client'])
        self.peer = network['peer']
        if self.client == self.bind or not re.fullmatch(r'(?:[0-9a-f]{1,2}:){5}[0-9a-f]{1,2}', self.peer):
            raise ValueError('Provide a single LAN phone')
        self.authority = network['host'] + ':' + str(PORT)
        self.origin = 'https://' + self.authority
        self.entry = dict(id='04', name='讯飞听写 V2.0', processor='xfyun-iat-v2', revision='r1',
                          endpoint='wss://' + self.authority + STREAM)

    def tls(self):
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(self.directory / 'tls.pem', self.directory / 'tls.key')
        return context

    async def gate(self, connection, request):
        if (connection.remote_address[0] != self.client or request.headers.get_all('Host') != [self.authority]
                or request.headers.get_all('Origin') not in ([], [self.origin])
                or not await asyncio.to_thread(known_peer, self.client, self.peer)):
            return connection.respond(403, 'Private LAN only')
        enabled, recommended = settings(self.directory / 'state.json')
        if request.path == DIRECTORY:
            LOG.info('Phone directory enabled=%s recommendation=%s', enabled, recommended)
            return response(connection, dict(version=1, recommended=recommended, services=[self.entry] if enabled else []))
        if request.path == HEALTH:
            LOG.info('Phone status enabled=%s', enabled)
            return response(connection, dict(version=1, ready=enabled, service='voice-input-asr', **self.entry))
        if request.path != STREAM:
            return connection.respond(404, 'Not found')
        if not enabled or request.headers.get_all('Origin') != [self.origin]:
            return connection.respond(403, 'Not available')
        # One session, one upstream. A later recommendation or pause never
        # redirects a running utterance or queues a retry.
        return None


async def run_private(gateway, directory, wire_log):
    listener = PhoneListener(directory)
    stopped = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(sig, stopped.set)

    async def handle(socket):
        LOG.info('Phone WSS opened')
        await gateway.handle(socket)
        LOG.info('Phone WSS finished')

    async with serve(handle, listener.bind, PORT, ssl=listener.tls(), process_request=listener.gate,
                     origins=[listener.origin], max_size=8192, compression=None, close_timeout=1, logger=wire_log):
        LOG.info('Serving private TLS directory and WSS')
        await stopped.wait()
