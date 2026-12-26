"""Inspect a USB device or update its configured Android installation in place."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


BASE = 'com.shopable.voiceinput.mobile'
MOBILE = Path(__file__).resolve().parents[1]


def require(ok, message):
    if not ok:
        raise ValueError(message)


def run(*command):
    result = subprocess.run(command, text=True, capture_output=True, timeout=180)
    require(result.returncode == 0, result.stderr.strip() or result.stdout.strip() or 'Command failed')
    return result.stdout.strip()


def usb_serial(devices, serial):
    usb = [row.split() for row in devices.splitlines() if ' usb:' in row]
    matches = [row for row in usb if serial is None or row[0] == serial]
    require(len(matches) == 1 and matches[0][1] == 'device',
            'Expected one authorized USB device. Check adb devices -l and select it with --serial.')
    return matches[0][0]


def digest(apk):
    with apk.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def packages(adb, user):
    raw = adb('shell', 'pm', 'list', 'packages', '--user', user, BASE)
    return {line[8:] for line in raw.splitlines() if line == 'package:' + BASE or
            line.startswith('package:' + BASE + '.')}


def foreground(adb):
    activities = adb('shell', 'dumpsys', 'activity', 'activities')
    match = re.search(r'(?m)^\s*(?:topResumedActivity|mResumedActivity|ResumedActivity)=[^\n]*? u\d+ ([\w.]+)/',
                      activities)
    return match[1] if match else None


def inspect(adb, package, user):
    require(adb('shell', 'am', 'get-current-user') == user, 'Android user changed')
    installed = packages(adb, user)
    require(package in installed, 'Original app missing for this Android user. No new installation allowed.')
    path = adb('shell', 'pm', 'path', '--user', user, package)
    require(re.fullmatch(r'package:/data/app/[\w./=+~-]+/base\.apk', path), 'Expected one installed base APK')
    apk = path[8:]
    detail = adb('shell', 'dumpsys', 'package', package)
    users = re.findall(r'(?m)^[ \t]*User (\d+): .*\binstalled=true\b', detail)
    record = re.search(rf'(?m)^[ \t]*User {user}: .*\binstalled=true\b.*$', detail)
    require(record, 'Missing package user record')
    block = re.split(r'(?m)^[ \t]*User \d+:', detail[record.end():], maxsplit=1)[0]
    first = re.search(r'firstInstallTime=([^\n]+)', block)
    require(first, 'Cannot confirm first install time for this user')
    activity = adb('shell', 'cmd', 'package', 'resolve-activity', '--brief', '--user', user,
                   '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', package)
    expected = {package + '/' + BASE + '.MainActivity'}
    if package == BASE:
        expected.add(package + '/.MainActivity')
    require(activity and activity.splitlines()[-1] in expected, 'Unexpected launcher')
    sha = adb('shell', 'sha256sum', apk).partition(' ')[0]
    require(re.fullmatch('[a-f0-9]{64}', sha), 'Cannot confirm installed APK fingerprint')
    return dict(path=apk, sha=sha, first=first[1].strip(), packages=installed, users=users)


def verify(candidate, installed, qa_dir):
    command = [sys.executable, MOBILE / 'scripts/verify-android-apk.py', candidate, '--installed-apk', installed]
    if qa_dir:
        command.extend(['--iat-qa-dir', qa_dir])
    return json.loads(run(*command))


def update(adb, user, apk, qa_dir, apply):
    config = json.loads(((qa_dir or MOBILE) / 'app.json').read_text())['expo']
    package = config['android']['package']
    require(re.fullmatch(re.escape(BASE) + (r'\.groupedqa[a-f0-9]{32}' if qa_dir else ''), package),
            'Unexpected application ID in app.json')
    before = inspect(adb, package, user)
    # Keep verified bytes stable even if a parallel build replaces its output.
    with tempfile.TemporaryDirectory(prefix='voice-usb-', dir=MOBILE / 'android') as directory:
        installed = Path(directory) / 'installed.apk'
        candidate = Path(directory) / 'candidate.apk'
        adb('pull', before['path'], installed)
        require(digest(installed) == before['sha'], 'Installed APK changed during transfer')
        shutil.copyfile(apk, candidate)
        report = verify(candidate, installed, qa_dir)
        require(report['package'] == package and report['stage'] == 'usb-update' and
                report['apk_sha256'] == digest(candidate), 'Candidate verification failed')
        require(inspect(adb, package, user) == before, 'Installation changed during verification')
        summary = dict(user=user, package=package, version=report['version_name'],
                       first_install=before['first'], sha256=report['apk_sha256'])
        if not apply or before['sha'] == report['apk_sha256']:
            return dict(summary, result='already-installed' if before['sha'] == report['apk_sha256'] else 'verified-only')
        # APK code is shared across Android users, even with install --user.
        require(before['users'] == [user], 'The app is shared with another Android user. Update blocked.')
        require(foreground(adb) == package, 'Open the original app on the phone before applying the update')
        require(adb('shell', 'am', 'get-current-user') == user, 'Android user changed')
        try:
            result = adb('install', '-r', '--user', user, candidate)
            require(result.splitlines()[-1:] == ['Success'], 'ADB did not report success')
            after = inspect(adb, package, user)
            require(after['sha'] == report['apk_sha256'] and after['first'] == before['first'] and
                    after['packages'] == before['packages'] and after['users'] == [user],
                    'Post-update identity mismatch')
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            raise ValueError('Update unconfirmed. Inspect the device before retrying. ' + str(error)) from error
        return dict(summary, result='updated')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--serial', help='ADB serial for a specific USB device')
    parser.add_argument('--user', type=int, help='Expected foreground Android user, required for --apply')
    parser.add_argument('--apk', type=Path, help='Check a signed APK against the existing installation')
    parser.add_argument('--iat-qa-dir', type=Path, help='Private build configuration for the existing local QA channel')
    parser.add_argument('--apply', action='store_true', help='Install the verified update if its fingerprint differs')
    args = parser.parse_args()
    if args.apply and (args.user is None or not args.apk):
        parser.error('--apply requires --user and --apk')
    if args.iat_qa_dir and not args.apk:
        parser.error('--iat-qa-dir requires --apk')
    if not (os.getenv('ANDROID_HOME') or os.getenv('ANDROID_SDK_ROOT')):
        sdk = Path.home() / 'Library/Android/sdk'
        if sdk.is_dir():
            os.environ['ANDROID_HOME'] = str(sdk)
    try:
        serial = usb_serial(run('adb', 'devices', '-l'), args.serial)

        def adb(*command):
            return run('adb', '-s', serial, *command)

        user = adb('shell', 'am', 'get-current-user')
        require(user.isdecimal() and (args.user is None or str(args.user) == user), 'Unexpected Android user')
        if args.apk:
            result = update(adb, user, args.apk, args.iat_qa_dir, args.apply)
        else:
            installed = packages(adb, user)
            active = foreground(adb)
            result = dict(result='inventory-only', user=user, foreground=active if active in installed else None,
                          package_count=len(installed), packages=sorted(installed))
        print(json.dumps(result, indent=2))
    except (ValueError, KeyError, OSError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f'USB check failed: {error}\n')


if __name__ == '__main__':
    main()
