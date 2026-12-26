"""USB update tests with an in-memory device and no ADB process."""
import hashlib
from pathlib import Path
import sys
import tempfile
from unittest import TestCase, main
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import android_usb as usb


class UsbUpdate(TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.apk = Path(scratch.name) / 'release.apk'
        self.apk.write_bytes(b'new')
        self.current = b'old'
        self.installs = []
        self.package = usb.BASE
        self.first = '2026-12-02 11:08:30'
        self.owner = '0'
        self.present = True
        self.shared = False
        self.front = usb.BASE
        self.status = 'Success'
        self.verifier = self.enterContext(patch.object(usb, 'verify', side_effect=self.verify))

    def verify(self, apk, original, qa_dir):
        self.assertEqual(original.read_bytes(), self.current)
        return dict(package=self.package, version_name='0.1.1', stage='usb-update', apk_sha256=usb.digest(apk))

    def adb(self, *args):
        if args[0] == 'pull':
            self.scratch = args[2].parent
            args[2].write_bytes(self.current)
            return ''
        if args[0] == 'install':
            self.assertEqual(args[:-1], ('install', '-r', '--user', '0'))
            self.installs.append(args[-1].read_bytes())
            if self.status == 'Success':
                self.current = self.installs[-1]
            return self.status
        self.assertEqual(args[0], 'shell')
        if args[1:] == ('am', 'get-current-user'):
            return self.owner
        if args[1:4] == ('pm', 'list', 'packages'):
            self.assertEqual(args[4:], ('--user', '0', usb.BASE))
            return 'package:' + self.package + ('' if self.present else '.legacy')
        if args[1:3] == ('pm', 'path'):
            self.assertEqual(args[3:], ('--user', '0', self.package))
            return 'package:/data/app/~~a=/app-id==/base.apk'
        if args[1:3] == ('dumpsys', 'package'):
            return (f'    User 0: installed=true\n      firstInstallTime={self.first}\n'
                    f'    User 11: installed={str(self.shared).lower()}\n      firstInstallTime=other')
        if args[1:3] == ('dumpsys', 'activity'):
            return '  topResumedActivity=ActivityRecord{aa u0 ' + self.front + '/.MainActivity}'
        if args[1:4] == ('cmd', 'package', 'resolve-activity'):
            return self.package + '/.MainActivity'
        if args[1] == 'sha256sum':
            return hashlib.sha256(self.current).hexdigest() + '  ' + args[2]
        self.fail(f'Unexpected adb command {args}')

    def update(self, apply=True):
        return usb.update(self.adb, '0', self.apk, None, apply)

    def test_usb_selection(self):
        single = 'A device usb:1-1\nemulator-5554 device product:sdk\n'
        multiple = single + 'B device usb:1-2\n'
        self.assertEqual(usb.usb_serial(single, None), 'A')
        self.assertEqual(usb.usb_serial(multiple, 'B'), 'B')
        for listing in ('', multiple, 'A offline usb:1', 'A unauthorized usb:1', '1.2.3.4:5555 device'):
            with self.assertRaises(ValueError):
                usb.usb_serial(listing, None)

    def test_no_new_package_or_other_user(self):
        self.present = False
        with self.assertRaisesRegex(ValueError, 'missing'):
            self.update()
        self.owner = '11'
        with self.assertRaisesRegex(ValueError, 'user changed'):
            self.update()
        self.verifier.assert_not_called()
        self.assertEqual(self.installs, [])

    def test_preflight_and_unchanged_apk_never_install(self):
        self.assertEqual(self.update(False)['result'], 'verified-only')
        self.apk.write_bytes(self.current)
        self.assertEqual(self.update()['result'], 'already-installed')
        self.assertEqual(self.installs, [])
        self.assertFalse(self.scratch.exists())

    def test_rejected_candidate_cleans_up(self):
        self.verifier.side_effect = ValueError('signer mismatch')
        with self.assertRaisesRegex(ValueError, 'signer mismatch'):
            self.update()
        self.assertEqual(self.installs, [])
        self.assertFalse(self.scratch.exists())

    def test_wrong_foreground(self):
        self.front += '.dev'
        with self.assertRaisesRegex(ValueError, 'original app'):
            self.update()
        self.assertEqual(self.installs, [])

    def test_shared_package_is_read_only(self):
        self.shared = True
        self.assertEqual(self.update(False)['result'], 'verified-only')
        with self.assertRaisesRegex(ValueError, 'shared'):
            self.update()
        self.assertEqual(self.installs, [])

    def test_intervening_update(self):
        def change(*args):
            result = self.verify(*args)
            self.current = b'another build'
            return result
        self.verifier.side_effect = change
        with self.assertRaisesRegex(ValueError, 'changed during verification'):
            self.update()
        self.assertEqual(self.installs, [])

    def test_updates_only_the_verified_bytes(self):
        def change(*args):
            result = self.verify(*args)
            self.apk.write_bytes(b'concurrent rebuild')
            return result
        self.verifier.side_effect = change
        report = self.update()
        self.assertEqual(report['result'], 'updated')
        self.assertEqual(report['first_install'], self.first)
        self.assertEqual(self.installs, [b'new'])
        self.assertFalse(self.scratch.exists())

    def test_no_fallback_or_retry(self):
        self.status = 'Success\nFailure'
        with self.assertRaisesRegex(ValueError, 'unconfirmed'):
            self.update()
        self.assertEqual(self.installs, [b'new'])
        self.assertFalse(self.scratch.exists())

    def test_success_without_matching_readback_is_unconfirmed(self):
        self.status = 'Streaming\nSuccess'
        with self.assertRaisesRegex(ValueError, 'identity mismatch'):
            self.update()
        self.assertEqual(self.installs, [b'new'])


if __name__ == '__main__':
    main()
