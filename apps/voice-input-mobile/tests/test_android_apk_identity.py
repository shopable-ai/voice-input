"""Launcher resource and release verifier tests, without touching an installed app."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch
from xml.etree import ElementTree
import json
import os
import tempfile


ROOT = Path(__file__).resolve().parents[1]
SPEC = spec_from_file_location('verify_android_apk', ROOT / 'scripts/verify-android-apk.py')
verifier = module_from_spec(SPEC)
SPEC.loader.exec_module(verifier)


class AndroidUpdateIdentity(TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        sdk = Path(scratch.name)
        for relative in ('build-tools/36.0.0/aapt2', 'cmdline-tools/latest/bin/apkanalyzer'):
            file = sdk / relative
            file.parent.mkdir(parents=True, exist_ok=True)
            file.touch()
        self.enterContext(patch.dict(os.environ, ANDROID_HOME=str(sdk)))
        self.args = SimpleNamespace(apk=Path('candidate.apk'), installed_apk=Path('original.apk'),
                                    iat_qa_dir=None)
        app = json.loads((ROOT / 'app.json').read_text())['expo']
        self.code = app['android']['versionCode']
        self.badging = f"""package: name='{verifier.PACKAGE}' versionCode='{self.code}' versionName='{app['version']}'
launchable-activity: name='{verifier.LAUNCHER}'
application-label:'Yulian'
application-label-zh-CN:'语链'
"""
        self.run_tool = self.enterContext(patch.object(verifier, 'run'))

    def rejects(self, reason, *metadata):
        self.run_tool.side_effect = metadata
        with self.assertRaisesRegex(ValueError, reason):
            verifier.verify(self.args)

    def test_launcher_resources(self):
        source = ROOT / 'android/app/src'
        label = '{http://schemas.android.com/apk/res/android}label'
        for variant, default, chinese in [('main', 'Yulian', '语链'),
                                          ('iatQa', 'Yulian (Test)', '语链内测'),
                                          ('debug', 'Yulian (Dev)', '语链开发')]:
            manifest = 'main' if variant == 'iatQa' else variant
            app = ElementTree.parse(source / manifest / 'AndroidManifest.xml').find('application')
            self.assertEqual(app.get(label, '@string/app_name' if variant == 'debug' else None), '@string/app_name')
            for directory, expected in [('values', default), ('values-zh-rCN', chinese)]:
                resources = ElementTree.parse(source / variant / 'res' / directory / 'strings.xml')
                self.assertEqual(resources.findtext("string[@name='app_name']"), expected)

    def test_standard_labels(self):
        for default, chinese in [('YuHou Voice Input', '语后输入法'), ('Huajiuxu', '话就绪'),
                                 ('Yulian', '语练'), ('Yulian (Test)', '语链内测'),
                                 ('语后本机', '语后本机'), ('Yulian (Dev)', '语链开发')]:
            candidate = self.badging.replace('Yulian', default).replace('语链', chinese)
            self.rejects('Unexpected launcher labels', candidate)
        # Old installed names do not change the package or the required signing checks.
        old = self.badging.replace('Yulian', 'YuHou Voice Input').replace('语链', '语后输入法')
        self.rejects('No verified signing certificate', self.badging, old, '')

    def test_private_labels_are_channel_specific(self):
        package = verifier.PACKAGE + '.groupedqa' + 'a' * 32
        self.args.iat_qa_dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        app = json.loads((ROOT / 'app.json').read_text())
        app['expo']['android']['package'] = package
        (self.args.iat_qa_dir / 'app.json').write_text(json.dumps(app))
        qa = self.badging.replace(verifier.PACKAGE, package, 1)
        self.rejects('Unexpected launcher labels', qa)
        old = qa.replace('Yulian', '语后本机').replace('语链', '语后本机')
        self.rejects('Unexpected launcher labels', old)
        self.rejects('Unexpected launcher labels', qa.replace('语链', '语链内测'))
        private = qa.replace('Yulian', 'Yulian (Test)').replace('语链', '语链内测')
        self.rejects('No verified signing certificate', private, old, '')

    def test_other_package(self):
        other = self.badging.replace(verifier.PACKAGE, 'other.package')
        self.rejects('Wrong application ID', other)
        self.rejects('Wrong installed application ID', self.badging, other)

    def test_missing_original(self):
        self.rejects('Missing APK identity', self.badging, '')

    def test_downgrade(self):
        newer = self.badging.replace(f"versionCode='{self.code}'", f"versionCode='{self.code+1}'")
        self.rejects('downgrade', self.badging, newer)

    def test_certificate_mismatch(self):
        label = 'Signer #1 certificate SHA-256 digest: '
        self.rejects('signing certificate mismatch', self.badging, self.badging, label+'a'*64, label+'b'*64)


if __name__ == '__main__':
    main()
