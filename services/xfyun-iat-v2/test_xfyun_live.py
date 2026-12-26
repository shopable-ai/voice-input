"""Local-only failure injection for the IAT bridge and the opt-in probes."""
import asyncio
from contextlib import asynccontextmanager, redirect_stdout
from io import StringIO
import json
import logging
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, InvalidStatus

from ego_gateway import ApprovedInput
from gateway import (ClientProtocolError, Credentials, ENV_NAMES, FixedEndpoint,
                     Gateway, Transcript, UpstreamError, WIRE_LOG)
import probe
from test_gateway import START, STOP, TEST_CREDENTIALS, event


class ProbeTest(unittest.IsolatedAsyncioTestCase):
    @patch.dict(os.environ, {ENV_NAMES[0]: 'private-test-marker', ENV_NAMES[1]: 'invalid marker', ENV_NAMES[2]: ''})
    def test_default_is_offline_and_live_blocks_partial_credentials(self):
        for extra, code in [([], 0), (['--preflight'], 0), (['--live'], 2)]:
            out = StringIO()
            with patch('sys.argv', ['probe.py', 'unused', *extra]), patch.object(probe, 'approved_samples', return_value=[]), \
                    patch.object(probe, 'run') as run, redirect_stdout(out):
                self.assertEqual(probe.main(), code)
                run.assert_not_called()
            self.assertNotIn('marker', out.getvalue())
            report = json.loads(out.getvalue())
            self.assertEqual(report['cloud_attempts'], 0)
            self.assertEqual(list(report['fields_ready'].values()), [True, False, False])

    def test_wrong_wav_never_reaches_prompt(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / 'mandarin.wav').write_bytes(bytes(61758))
            with self.assertRaisesRegex(ValueError, 'approved WAV'):
                probe.approved_samples(Path(folder))

    def test_prompt_never_reads_redirected_input(self):
        with patch('sys.stdin.isatty', return_value=False), patch('getpass.getpass') as read:
            with self.assertRaises(ValueError):
                probe.prompt_credentials()
            read.assert_not_called()

    async def test_browser_relay_blocks_replaced_extra_and_missing_pcm(self):
        for frames in [[b'XX'], [b'12', b'34', b'56'], [b'12', STOP]]:
            client = AsyncMock()
            client.recv.side_effect = [json.dumps(START), *frames]
            guarded = ApprovedInput(client, b'1234')
            await guarded.recv()
            for _ in frames[:-1]:
                await guarded.recv()
            with self.assertRaises(ClientProtocolError):
                await guarded.recv()

    async def test_one_failed_handshake_stops_the_entire_run_and_redacts(self):
        @asynccontextmanager
        async def refused():
            raise OSError('mock-private-request-data')
            yield
        bridge = Gateway(TEST_CREDENTIALS)
        bridge.dial_xfyun = refused
        with self.assertLogs('voice_input.xfyun_iat_v2', logging.DEBUG) as captured:
            reports = await probe.run(bridge, [(key, b'x' * 1920) for key in probe.CASES])
        self.assertEqual(len(reports), 1)
        self.assertEqual(reports[0]['failure_stage'], 'upstream_handshake')
        self.assertEqual(reports[0]['cloud_attempts'], 1)
        self.assertEqual(reports[0]['final_events'], 0)
        for marker in ('mock-private', 'fixture-', 'authorization=', 'signature='):
            self.assertNotIn(marker, str(captured.output) + str(reports) + repr(TEST_CREDENTIALS))
        self.assertFalse(WIRE_LOG.isEnabledFor(logging.DEBUG))

    async def test_no_redirect_to_another_recipient(self):
        paths = []
        async def gate(connection, request):
            paths.append(request.path)
            response = connection.respond(302, 'moved')
            response.headers['Location'] = '/other'
            return response
        async with serve(AsyncMock(), '127.0.0.1', 0, process_request=gate) as server:
            port = server.sockets[0].getsockname()[1]
            with self.assertRaises(InvalidStatus):
                async with FixedEndpoint(f'ws://127.0.0.1:{port}/iat', proxy=None, logger=WIRE_LOG):
                    self.fail('followed a redirect')
        self.assertEqual(paths, ['/iat'])

    def test_rejects_results_from_different_vendor_sessions(self):
        transcript = Transcript()
        for n in (1, 2):
            data = event(n, ['词'], status=n)
            data['header']['sid'] = str(n)
            if n == 1:
                self.assertEqual(transcript.accept(json.dumps(data)), ('词', False))
            else:
                with self.assertRaises(UpstreamError):
                    transcript.accept(json.dumps(data))


class BarrierTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.frames = []
        self.opens = 0
        self.end = asyncio.Event()
        self.ready = asyncio.Event()
        self.ready.set()
        self.closed = asyncio.Event()
        self.release = asyncio.Event()
        self.in_flight = False
        self.sent = asyncio.Queue()
        self.bridge = Gateway(TEST_CREDENTIALS, self.dial, pace=0, final_timeout=1)
        self.server = await serve(self.bridge.handle, '127.0.0.1', 0)
        self.addAsyncCleanup(self.shutdown)
        self.url = f'ws://127.0.0.1:{self.server.sockets[0].getsockname()[1]}/asr'

    async def shutdown(self):
        self.ready.set()
        self.release.set()
        self.server.close()
        await self.server.wait_closed()

    @asynccontextmanager
    async def dial(self):
        self.opens += 1
        await self.ready.wait()
        try:
            yield self
        finally:
            self.closed.set()

    async def send(self, raw):
        frame = json.loads(raw)['payload']['audio']
        self.frames.append(frame['status'])
        if frame['status'] == 0:
            await self.sent.put(json.dumps(event(1, ['预览'])))
        if frame['status'] == 2:
            self.end.set()
            if self.in_flight:
                await self.sent.put(json.dumps(event(2, ['迟到'], status=2)))
                await self.release.wait()

    async def __aiter__(self):
        while True:
            yield await self.sent.get()

    async def open_stream(self, name='one'):
        client = await connect(self.url, proxy=None)
        self.addAsyncCleanup(client.close)
        await client.send(json.dumps({**START, 'wav_name': name, 'text_mode': 'snapshot'}))
        await client.send(bytes(1920))
        return client

    async def preview_and_stop(self):
        client = await self.open_stream()
        self.assertFalse(json.loads(await asyncio.wait_for(client.recv(), 2))['is_final'])
        await client.send(b'12')
        await client.send(STOP)
        await asyncio.wait_for(self.end.wait(), 2)
        return client

    async def test_inflight_stop_must_complete_before_terminal(self):
        self.in_flight = True
        client = await self.preview_and_stop()
        with self.assertRaises(ConnectionClosed) as error:
            await asyncio.wait_for(client.recv(), 2)
        self.assertEqual(error.exception.rcvd.code, 1011)
        self.assertEqual(self.frames, [0, 1, 2])

    async def test_cancel_during_handshake_never_forwards_pcm(self):
        self.ready.clear()
        client = await self.open_stream()
        async with asyncio.timeout(2):
            while not self.opens:
                await asyncio.sleep(0.01)
        await client.close()
        self.ready.set()
        await asyncio.wait_for(self.closed.wait(), 2)
        self.assertEqual(self.frames, [])

    async def test_cancel_while_waiting_for_final_then_fresh_recording(self):
        client = await self.preview_and_stop()
        await client.close()
        await asyncio.wait_for(self.closed.wait(), 2)
        await self.sent.put(json.dumps(event(2, ['旧'], status=2)))
        self.assertEqual(self.sent.qsize(), 1, 'closed client consumed late final')
        self.sent = asyncio.Queue()  # a new upstream connection
        self.end.clear()
        client = await self.open_stream('two')
        self.assertEqual(json.loads(await client.recv())['text'], '预览')
        await client.send(STOP)
        await asyncio.wait_for(self.end.wait(), 2)
        await self.sent.put(json.dumps(event(2, ['新'], status=2)))
        final = json.loads(await asyncio.wait_for(client.recv(), 2))
        self.assertEqual((final['text'], final['wav_name'], final['through_samples']), ('预览新', 'two', 960))
        self.assertEqual(self.opens, 2)

    async def test_late_terminal_cannot_revive_timed_out_preview(self):
        self.bridge.final_timeout = 0.05
        client = await self.preview_and_stop()
        with self.assertRaises(ConnectionClosed) as error:
            await asyncio.wait_for(client.recv(), 2)
        self.assertEqual(error.exception.rcvd.code, 1011)
        await self.sent.put(json.dumps(event(2, ['旧'], status=2)))
        self.assertEqual(self.sent.qsize(), 1)
        self.assertEqual(self.opens, 1)

    async def test_revoke_while_paced_discards_backlog(self):
        self.bridge.pace = 0.5
        client = await self.open_stream()
        await client.recv()
        await client.send(bytes(1920))
        await client.close()
        await asyncio.wait_for(self.closed.wait(), 2)
        self.assertEqual(self.frames, [0])
        self.assertEqual(self.opens, 1)
