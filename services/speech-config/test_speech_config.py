"""All credentials and home directories in these tests are disposable fixtures."""
from contextlib import redirect_stderr, redirect_stdout
import io
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import speech_config as config


class ConfigTest(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, {'HOME': str(self.home)}, clear=True))
        self.output = self.enterContext(redirect_stdout(io.StringIO()))
        self.enterContext(redirect_stderr(self.output))

    def save(self, service, region=None):
        values = {field: f'fixture-value-{i}' for i, field in enumerate(config.FIELDS[service])}
        with patch.object(sys.stdin, 'isatty', return_value=True), \
             patch('getpass.getpass', side_effect=values.values()):
            config.configure(service, region)
        return values

    def test_private_files_and_status(self):
        self.assertEqual(config.main(['status', 'baidu-asr']), 1)
        for service in config.FIELDS:
            region = 'cn-beijing' if service in config.REGIONAL else None
            values = self.save(service, region)
            path = config.location(service, region)
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual(stat.S_IMODE(path.parent.stat().st_mode), 0o700)
            self.assertEqual(config.load(service, region), values)
            self.assertEqual(config.main(['status', service]), 0)
        self.assertEqual(config.main(['status']), 0)
        self.assertNotIn('fixture-value', self.output.getvalue())

    def test_no_overwrite_or_partial_save(self):
        original = self.save('baidu-asr')
        with self.assertRaises(FileExistsError):
            self.save('baidu-asr')
        self.assertEqual(config.load('baidu-asr'), original)
        with patch.object(sys.stdin, 'isatty', return_value=True), \
             patch('getpass.getpass', side_effect=['fixture-app', 'fixture-key', '']):
            with self.assertRaises(SystemExit):
                config.main(['configure', 'xfyun-iat-v2'])
        self.assertFalse(config.location('xfyun-iat-v2').exists())

    def test_no_echo_fallback_or_cli_secret(self):
        with patch.object(sys.stdin, 'isatty', return_value=False), patch('getpass.getpass') as prompt:
            with self.assertRaises(SystemExit):
                config.main(['configure', 'doubao-asr'])
            prompt.assert_not_called()
        with self.assertRaises(SystemExit):
            config.main(['configure', 'doubao-asr', 'fixture-value'])
        self.assertNotIn('fixture-value', self.output.getvalue())

    def test_reject_unsafe_files(self):
        self.save('xfyun-iat-v2')
        path = config.location('xfyun-iat-v2')
        path.chmod(0o644)
        self.assertEqual(config.status(None), 1)
        path.chmod(0o600)
        path.parent.chmod(0o755)
        self.assertEqual(config.status('xfyun-iat-v2'), 1)
        path.parent.chmod(0o700)
        moved = path.rename(path.with_suffix('.other'))
        path.symlink_to(moved)
        self.assertEqual(config.status(None), 1)
        path.unlink()
        os.link(moved, path)
        self.assertEqual(config.status(None), 1)
        moved.unlink()
        folder = path.parent.rename(self.home / 'other')
        path.parent.symlink_to(folder, target_is_directory=True)
        self.assertEqual(config.status(None), 1)

    def test_reject_malformed_or_extra_keys(self):
        self.save('doubao-asr')
        path = config.location('doubao-asr')
        for raw in ['{}', '[]', '{"DOUBAO_ASR_API_KEY":null}', 'x' * 2050,
                    '{"DOUBAO_ASR_API_KEY":"fixture-value","PATH":"override"}',
                    '{"DOUBAO_ASR_API_KEY":"fixture-value","DOUBAO_ASR_API_KEY":"other"}']:
            path.write_text(raw)
            self.assertEqual(config.status('doubao-asr'), 1)
        self.assertNotIn('fixture-value', self.output.getvalue())

    def test_run_only_selected_group_and_never_add_flags(self):
        values = self.save('xfyun-iat-v2')
        with patch.dict(os.environ, {'DOUBAO_ASR_API_KEY': 'foreign', 'PYTHONPATH': 'foreign'}), \
             patch('os.execve') as execute:
            config.main(['run', 'xfyun-iat-probe', 'samples', '--preflight'])
            _, cmd, env = execute.call_args.args
            self.assertEqual(Path(cmd[2]), config.SERVICES / 'xfyun-iat-v2' / 'probe.py')
            self.assertEqual(cmd[3:], ['samples', '--preflight'])
            self.assertEqual(env, {'HOME': str(self.home), **values})
            self.assertNotIn('fixture-value', str(cmd))
            config.main(['run', 'xfyun-iat-v2', '--port', '18769'])
            self.assertTrue(execute.call_args.args[1][2].endswith('xfyun-iat-v2/gateway.py'))

    def test_refuse_conflicting_source_and_unknown_target(self):
        self.save('xfyun-iat-v2')
        with patch.dict(os.environ, {'XFYUN_IAT_API_KEY': 'other'}), patch('os.execve') as execute:
            for name in ['xfyun-iat-v2', '../other', 'qwen-realtime']:
                with self.assertRaises(SystemExit):
                    config.main(['run', name])
            execute.assert_not_called()

    def test_regional_binding_and_offline_tools(self):
        with patch('os.execve') as execute:
            for name in ['omni-composition', 'xfyun-spark-audio']:
                config.main(['run', name, 'sample.wav'])
                self.assertEqual(execute.call_args.args[2], {'HOME': str(self.home)})
            for name, flag in config.REGIONAL.items():
                values = self.save(name, 'cn-beijing')
                for args in [[flag, 'ap-southeast-1'], [flag, 'cn-beijing', flag, 'ap-southeast-1']]:
                    with self.assertRaises(SystemExit):
                        config.main(['run', name, *args])
                config.main(['run', name, flag, 'cn-beijing'])
                self.assertEqual(execute.call_args.args[2], {'HOME': str(self.home), **values})

    def test_original_offline_entrypoints_accept_files(self):
        self.save('baidu-asr')
        self.save('xfyun-spark-audio')
        for command in [['baidu-asr/credentials.py'],
                        ['speech-config/speech_config.py', 'run', 'xfyun-spark-audio', '--check-config']]:
            script = config.SERVICES / command[0]
            result = subprocess.run([sys.executable, '-B', str(script), *command[1:]],
                                    text=True, capture_output=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertNotIn('fixture-value', result.stdout + result.stderr)


if __name__ == '__main__':
    unittest.main()
