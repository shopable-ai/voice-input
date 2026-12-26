"""Deterministic protocol tests. The --fixture command never opens a socket."""

import asyncio
import base64
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch

import spark_audio as cli


MARKER = 'synthetic-marker'
PCM = b'\x01\x00' * 16000 + b'\x02\x00'
FLAGS = ['--allow-upload', '--remaining-tokens', '1000']


def chunk(name, body):
    return name + struct.pack('<I', len(body)) + body + bytes(len(body) % 2)


def wav(pcm=PCM, rate=16000, extra=b''):
    fmt = struct.pack('<HHIIHH', 1, 1, rate, rate * 2, 2, 16)
    chunks = chunk(b'fmt ', fmt) + chunk(b'LIST', MARKER.encode()) + chunk(b'data', pcm) + extra
    return chunk(b'RIFF', b'WAVE' + chunks)


def events(text='对照生成稿。'):
    ids = {'response_id': 'round', 'item_id': 'item'}
    return [
        {'type': 'session.created', 'session': {'model': 'spark-audio', 'input_audio_format': 'raw'}},
        *[{'type': 'response.text.delta', 'delta': piece, 'output_index': 0, 'content_index': 0, **ids}
          for piece in [text[:2], text[2:]]],
        {'type': 'response.text.done', 'text': text, **ids},
        {'type': 'response.done', 'response': {'id': 'round', 'status': 'completed',
         'output': [{'status': 'completed', 'type': 'message', 'id': 'item'}],
         'usage': {'total_tokens': 50, 'input_tokens': 44, 'output_tokens': 6, 'other': MARKER}}},
    ]


class MockSocket:
    def __init__(self, replies, early=None):
        self.replies = list(replies)
        self.early = early
        self.sent = []
        self.closed = False

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        self.closed = True

    async def send(self, data):
        self.sent.append(json.loads(data))

    async def recv(self):
        if self.sent and self.sent[-1]['type'] != 'input_audio_buffer.commit':
            if self.early is None:
                await asyncio.Future()
            return json.dumps(self.early)
        if not self.replies:
            raise ConnectionError(MARKER)
        event = self.replies.pop(0)
        if isinstance(event, BaseException):
            raise event
        return json.dumps(event) if isinstance(event, dict) else event


def invoke(*, data=None, replies=None, flags=FLAGS, token=MARKER, early=None, use_file=True):
    ws = MockSocket(events() if replies is None else replies, early)
    out, err = StringIO(), StringIO()
    with (tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {cli.BINDING: token}, clear=True),
          patch.object(cli, 'connection', return_value=ws) as connect, redirect_stdout(out), redirect_stderr(err)):
        path = Path(tmp) / (MARKER + '.wav')
        path.write_bytes(wav(b'\x01\x00' * 100) if data is None else data)
        original = path.read_bytes()
        status = cli.main(([str(path)] if use_file else []) + flags)
        assert path.read_bytes() == original
    assert not err.getvalue() and MARKER not in out.getvalue()
    report = json.loads(out.getvalue())
    assert report['original'] is None and report['direct_write'] is False
    assert connect.call_count <= 1 and (not connect.called or ws.closed)
    if status:
        assert 'generated_text' not in report and report['status'] == 'rejected'
    return report, ws, connect.call_count, status


class PreflightTests(unittest.TestCase):
    def blocked(self, reason, **kwargs):
        row, ws, calls, code = invoke(**kwargs)
        self.assertEqual((row['error'], ws.sent, calls, code), (reason, [], 0, 1))

    def test_no_permission_only_validates_never_reads_credentials(self):
        with patch.object(cli, 'credential') as read:
            row, _, calls, code = invoke(flags=[], data=wav())
            read.assert_not_called()
        self.assertEqual((row['status'], row['samples'], row['last_chunk_bytes'], calls, code),
                         ('validated_offline', 16001, 2, 0, 0))
        self.assertNotIn('generated_text', row)

    def test_no_authorization_via_abbreviation_or_arguments(self):
        for flags in [['--allow', '--remaining-tokens', '1'], ['--remaining-tokens', '1'],
                      ['--bearer', MARKER], FLAGS + ['extra.wav'], ['--check-config']]:
            with self.subTest(flags=flags):
                self.blocked('invalid_arguments', flags=flags)

    def test_quota_missing_or_nonpositive(self):
        for flags in [['--allow-upload'], FLAGS[:-1] + ['0'], FLAGS[:-1] + ['-1']]:
            self.blocked('quota_unconfirmed_or_empty', flags=flags)

    def test_missing_and_unsafe_binding(self):
        for token in ['', ' ', 'bad\nheader', 'Bearer ' + MARKER]:
            self.blocked('credential_unavailable', token=token)

    def test_check_config_never_connects(self):
        row, _, calls, code = invoke(flags=['--check-config'], use_file=False)
        self.assertEqual((row['status'], calls, code), ('configured_offline', 0, 0))
        self.blocked('credential_unavailable', token='', flags=['--check-config'], use_file=False)

    def test_silence(self):
        self.blocked('digital_silence', data=wav(bytes(64000)))

    def test_riff_length_and_audio_format(self):
        for data in [b'', wav()[:-1], wav() + b'x', chunk(b'RIFF', b'WAVE' + b'\0' * 4)]:
            self.blocked('invalid_wav', data=data)
        self.blocked('expected_16k_mono_pcm16', data=wav(rate=8000))

    def test_bad_data_chunks(self):
        for data in [wav(b''), wav(b'\1'), wav(PCM * 10), wav(extra=chunk(b'data', b'\1\0'))]:
            self.blocked('invalid_pcm', data=data)


class ComparisonTests(unittest.TestCase):
    def rejected(self, replies, reason, **kwargs):
        row, _, calls, code = invoke(replies=replies, **kwargs)
        self.assertEqual((row['error'], calls, code), (reason, 1, 1))

    def test_one_commit_first_frame_prompt_and_unpadded_tail(self):
        row, ws, calls, code = invoke(data=wav())
        self.assertEqual((calls, code, row['status'], row['delta_count']), (1, 0, 'review_only', 2))
        self.assertEqual(row['generated_text'], '对照生成稿。')
        self.assertEqual(row['usage'], {'input_tokens': 44, 'output_tokens': 6, 'total_tokens': 50})
        self.assertEqual([e['type'] for e in ws.sent], ['input_audio_buffer.append'] * 2 + ['input_audio_buffer.commit'])
        self.assertEqual(len({e['event_id'] for e in ws.sent}), 3)
        first, tail, commit = ws.sent
        self.assertEqual(first['text'], cli.PROMPT)
        self.assertEqual(set(first), {'type', 'audio', 'text', 'event_id'})
        self.assertEqual(set(tail), {'type', 'audio', 'event_id'})
        self.assertEqual(set(commit), {'type', 'event_id'})
        self.assertEqual(base64.b64decode(first['audio']), PCM[:32000])
        self.assertEqual(base64.b64decode(tail['audio']), PCM[32000:])
        self.assertNotIn(MARKER, str(ws.sent))

    def test_missing_usage_not_counted_as_zero(self):
        replies = events()
        replies[-1]['response'].pop('usage')
        row, *_ = invoke(replies=replies)
        self.assertIsNone(row['usage'])

    def test_wrong_session_does_not_send(self):
        for change in [{'model': 'iat'}, {'input_audio_format': 'other'}]:
            replies = events()
            replies[0]['session'].update(change)
            row, ws, *_ = invoke(replies=replies)
            self.assertEqual((row['error'], ws.sent), ('session_mismatch', []))

    def test_early_error_prevents_remaining_upload_and_commit(self):
        for early, reason in [({'type': 'error', 'error': {'code': 'auth_failed'}}, 'auth_or_rate_limit'),
                              (events()[1], 'unexpected_before_commit')]:
            row, ws, *_ = invoke(data=wav(), early=early)
            self.assertEqual(row['error'], reason)
            self.assertEqual([e['type'] for e in ws.sent], ['input_audio_buffer.append'])

    def test_error_details_and_unknown_codes_not_echoed(self):
        for code, reason in [('auth_failed', 'auth_or_rate_limit'), ('audit_blocked', 'provider_error'),
                             ('engine_timeout', 'timeout'), (MARKER, 'provider_error')]:
            error = {'type': 'error', 'error': {'code': code, 'message': MARKER, 'param': MARKER}}
            self.rejected(events()[:-1] + [error], reason)

    def test_reflected_credentials_and_links_block_text(self):
        for text in ['回显' + MARKER, 'Bearer test', 'APIKey abc', 'https://example.test', 'wss://example.test']:
            self.rejected(events(text), 'sensitive_output')

    def test_empty_or_inconsistent_text(self):
        self.rejected(events('   '), 'invalid_text')
        replies = events()
        replies[-2]['text'] = '额外输出'
        self.rejected(replies, 'inconsistent_text')

    def test_partial_text_not_released_after_timeout_or_disconnect(self):
        for failure, reason in [(TimeoutError(MARKER), 'timeout'), (ConnectionError(MARKER), 'transport_or_protocol_error')]:
            for count in [2, 4]:
                self.rejected(events()[:count] + [failure], reason)

    def test_malformed_event_never_returns_partial_text(self):
        self.rejected(events()[:2] + [MARKER], 'invalid_json')
        self.rejected(events()[:2] + [b'binary'], 'protocol_error')
        self.rejected(events()[:2] + ['[]'], 'protocol_error')

    def test_mismatched_response_or_item(self):
        for i, field in [(1, 'response_id'), (2, 'item_id'), (3, 'response_id'), (3, 'item_id')]:
            replies = events()
            replies[i][field] = 'another'
            self.rejected(replies, 'id_mismatch')
        for item in [True, False]:
            replies = events()
            response = replies[-1]['response']
            (response['output'][0] if item else response)['id'] = 'different'
            self.rejected(replies, 'id_mismatch')

    def test_missing_or_repeated_text_done(self):
        replies = events()
        self.rejected(replies[:-2] + replies[-1:], 'missing_text_done')
        self.rejected(replies[:-1] + replies[-2:], 'missing_response_done')

    def test_incomplete_response_or_output(self):
        for item in [True, False]:
            replies = events()
            response = replies[-1]['response']
            (response['output'][0] if item else response)['status'] = 'failed'
            self.rejected(replies, 'incomplete')
        replies = events()
        replies[-1]['response']['output'] *= 2
        self.rejected(replies, 'invalid_output')

    def test_cancellation_is_terminal(self):
        row, _, calls, code = invoke(replies=events()[:3] + [KeyboardInterrupt()])
        self.assertEqual((row['error'], calls, code), ('cancelled', 1, 130))


if __name__ == '__main__':
    if sys.argv[1:] == ['--fixture']:
        row, _, _, code = invoke(data=wav())
        print(json.dumps({'source': 'mock', **row}, ensure_ascii=False))
        raise SystemExit(code)
    unittest.main()
