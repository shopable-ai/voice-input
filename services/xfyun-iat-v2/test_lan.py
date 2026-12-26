"""Offline LAN listener tests. No files, ARP commands, listeners or audio."""

import asyncio
import json
import subprocess
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch, sentinel

from websockets.datastructures import Headers

import lan
from gateway import Gateway


ROOT = Path('/mock/voice-input')
NETWORK = dict(host='dictation.local', bind='192.168.1.10', client='192.168.1.11', peer='02:aa:bb:cc:dd:ee')
HOST = 'dictation.local:18769'
ORIGIN = 'https://' + HOST
STREAM = '/asr/04/xfyun-iat-v2/r1'
ENTRY = dict(id='04', name='讯飞听写 V2.0', processor='xfyun-iat-v2', revision='r1',
             endpoint='wss://' + HOST + STREAM)


def listener(**changes):
    data = json.dumps({**NETWORK, **changes}).encode()
    with patch.object(Path, 'read_bytes', autospec=True, return_value=data) as read:
        result = lan.PhoneListener(ROOT)
        read.assert_called_once_with(ROOT / 'network.json')
        return result


class NetworkTest(unittest.TestCase):
    def test_only_private_ipv4(self):
        for ip in ('10.1.2.3', '172.16.0.1', '172.31.255.254', '192.168.1.2'):
            with self.subTest(ip=ip):
                self.assertEqual(lan.private_address(ip), ip)
        for ip in ('0.0.0.0', '127.0.0.1', '169.254.1.1', '172.15.0.1', '172.32.0.1', '192.0.2.1', '::1'):
            with self.subTest(ip=ip), self.assertRaises(ValueError):
                lan.private_address(ip)

    def test_dedicated_host_and_single_phone(self):
        for changes in (dict(host='dictation.example'), dict(host='a.b.local'), dict(host='a.local:443'),
                        dict(bind='0.0.0.0'), dict(client='192.0.2.2'), dict(client=NETWORK['bind']),
                        dict(peer='*'), dict(peer='aa:bb:cc')):
            with self.subTest(**changes), self.assertRaises(ValueError):
                listener(**changes)

    @patch.object(lan.subprocess, 'check_output')
    def test_peer_lookup_must_match_and_fails_closed(self, arp):
        address, peer = NETWORK['client'], NETWORK['peer']
        arp.return_value = f'? ({address}) at {peer.upper()} on en0'
        self.assertTrue(lan.known_peer(address, peer))
        arp.assert_called_once_with(['/usr/sbin/arp', '-n', address], text=True,
                                    stderr=subprocess.DEVNULL, timeout=0.5)
        for outcome in (f'? ({address}) at 02:aa:bb:cc:dd:ef on en0', '', 'incomplete',
                        OSError(), subprocess.TimeoutExpired('arp', 0.5), subprocess.CalledProcessError(1, 'arp')):
            with self.subTest(outcome=outcome):
                arp.side_effect = [outcome]
                self.assertFalse(lan.known_peer(address, peer))


def respond(status, body):
    return SimpleNamespace(status=status, body=body, headers=Headers({'Content-Type': 'text/plain'}))


class PhoneGateTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.phone = listener()
        self.peer = self.enterContext(patch.object(lan, 'known_peer', return_value=True))
        self.enterContext(patch.object(lan.asyncio, 'to_thread', side_effect=lambda fn, *args: fn(*args)))
        self.state = self.enterContext(patch.object(lan, 'read_state', return_value=(
            dict(enabled=True, recommended='04'), 'fixture')))

    async def request(self, path, *, client=NETWORK['client'], hosts=(HOST,), origins=()):
        headers = Headers([('Host', h) for h in hosts] + [('Origin', o) for o in origins])
        # HTTP requests expose no audio or WebSocket methods to the gate.
        connection = SimpleNamespace(remote_address=(client, 50000), respond=respond)
        return await self.phone.gate(connection, SimpleNamespace(path=path, headers=headers))

    async def check_status(self, enabled, recommended):
        for path, expected in (
            ('/voice-input/asr-discovery.json', dict(version=1, recommended=recommended,
                                                     services=[ENTRY] if enabled else [])),
            ('/voice-input/asr-health.json', dict(version=1, ready=enabled, service='voice-input-asr', **ENTRY)),
        ):
            result = await self.request(path)
            self.assertEqual(result.status, 200)
            self.assertEqual(result.headers['Content-Type'], 'application/json; charset=utf-8')
            self.assertEqual(result.headers['Cache-Control'], 'no-store')
            self.assertEqual(json.loads(result.body), expected)

    async def test_reject_untrusted_requests_before_reading_state(self):
        for path in (lan.DIRECTORY, lan.HEALTH, STREAM):
            for changes in (dict(client='192.168.1.12'), dict(hosts=()), dict(hosts=('other.local:18769',)),
                            dict(hosts=(HOST, HOST)), dict(origins=('http://' + HOST,)),
                            dict(origins=('https://other.local:18769',)), dict(origins=(ORIGIN, ORIGIN))):
                with self.subTest(path=path, **changes):
                    result = await self.request(path, **{'origins': (ORIGIN,), **changes})
                    self.assertEqual(result.status, 403)
        self.peer.assert_not_called()
        self.state.assert_not_called()

    async def test_same_ip_different_peer_cannot_query_or_stream(self):
        self.peer.return_value = False
        for path in (lan.DIRECTORY, lan.HEALTH, STREAM):
            self.assertEqual((await self.request(path, origins=(ORIGIN,))).status, 403)
        self.peer.assert_called_with(NETWORK['client'], NETWORK['peer'])
        self.state.assert_not_called()

    async def test_only_exact_routes(self):
        for path in ('/', '/asr', '/recognize', STREAM + '/', STREAM + '?x=1', '/asr/04/xfyun-iat-v2/r2',
                     lan.DIRECTORY + '/', lan.HEALTH + '?x=1'):
            with self.subTest(path=path):
                self.assertEqual((await self.request(path, origins=(ORIGIN,))).status, 404)

    async def test_origin_required_for_stream_only(self):
        await self.check_status(True, '04')
        self.assertEqual((await self.request(STREAM)).status, 403)
        self.assertIsNone(await self.request(STREAM, origins=(ORIGIN,)))
        self.state.assert_called_with(ROOT / 'state.json')

    async def test_next_request_honors_pause_and_resume_independent_of_recommendation(self):
        self.state.return_value = dict(enabled=False, recommended='04'), 'paused'
        await self.check_status(False, 'offline')
        self.assertEqual((await self.request(STREAM, origins=(ORIGIN,))).status, 403)
        self.state.return_value = dict(enabled=True, recommended='offline'), 'resumed'
        await self.check_status(True, 'offline')
        self.assertIsNone(await self.request(STREAM, origins=(ORIGIN,)))

    async def test_unreadable_or_invalid_state_disables_stream(self):
        for error in (FileNotFoundError(), PermissionError(), ValueError()):
            with self.subTest(error=error):
                self.state.side_effect = error
                await self.check_status(False, 'offline')
                self.assertEqual((await self.request(STREAM, origins=(ORIGIN,))).status, 403)

    async def test_private_handler_stop_before_audio_never_dials(self):
        dial = Mock(side_effect=AssertionError('unexpected upstream connection'))
        gateway = Gateway(sentinel.credentials, dial=dial)
        loop = asyncio.get_running_loop()
        with (
            patch.object(lan, 'PhoneListener', return_value=self.phone),
            patch.object(self.phone, 'tls', return_value=sentinel.tls),
            patch.object(loop, 'add_signal_handler', side_effect=lambda sig, stop: stop()),
            patch.object(lan, 'serve') as serve,
        ):
            await lan.run_private(gateway, ROOT, sentinel.logger)
        serve.assert_called_once()
        (handle, bind, port), options = serve.call_args
        self.assertEqual((bind, port), (NETWORK['bind'], 18769))
        self.assertIs(options['ssl'], sentinel.tls)
        self.assertEqual(options['origins'], [ORIGIN])
        self.assertEqual(options['process_request'], self.phone.gate)
        self.assertIsNone(await self.request(STREAM, origins=(ORIGIN,)))
        start = dict(mode='online', wav_name='empty', is_speaking=True, wav_format='pcm', audio_fs=16000)
        socket = SimpleNamespace(recv=AsyncMock(side_effect=[json.dumps(start), '{"is_speaking":false}']),
                                 send=AsyncMock())
        await handle(socket)
        dial.assert_not_called()
        socket.send.assert_awaited_once()
        self.assertEqual(json.loads(socket.send.await_args.args[0]),
                         dict(mode='online', wav_name='empty', text='', is_final=True, through_samples=0))
