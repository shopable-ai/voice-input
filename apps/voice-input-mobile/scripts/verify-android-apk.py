#!/usr/bin/env python3
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile


PACKAGE = 'com.shopable.voiceinput.mobile'
LAUNCHER = f'{PACKAGE}.MainActivity'
ABI = 'arm64-v8a'
HERMES_MAGIC = bytes.fromhex('c61fbc03c103191f')
SOUNDS = ('gesturecancel', 'gesturefar', 'gesturenear', 'gesturereturn',
          'voicecancel', 'voicecomputer', 'voicefailure', 'voicepending',
          'voicestart', 'voicestop', 'voicesuccess')
MODULES = {
    'expo.modules.audio.AudioModule',
    'expo.modules.voiceoffline.VoiceOfflineNativeModule',
    'expo.modules.localization.LocalizationModule',
    'expo.modules.sqlite.SQLiteModule',
    'expo.modules.voicereceiver.VoiceReceiverNativeModule',
    'expo.modules.voicerecording.VoiceRecordingNativeModule',
    'expo.modules.voicetext.VoiceTextNativeModule',
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(command):
    result = subprocess.run(command, text=True, capture_output=True)
    require(result.returncode == 0, result.stderr.strip() or result.stdout.strip()
            or f'{Path(command[0]).name} exited with {result.returncode}')
    return result.stdout


def read_identity(badging):
    identity = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", badging, re.M)
    require(identity, 'Missing APK identity')
    package, code, version = identity.groups()
    return package, int(code), version


def read_signers(apksigner, apk):
    result = run([apksigner, 'verify', '--print-certs', apk])
    signers = re.findall(r'^(?:V[\d.]+ )?Signer(?: #\d+)?:? certificate SHA-256 digest: ([0-9a-f]{64})$',
                         result, re.M)
    require(signers, 'No verified signing certificate')
    return sorted(set(signers))


MODEL = 'sensevoice-2024-07-17'
MODEL_SHA = 'c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51'


def verify_offline(apk, bundle):
    for name, digest in [('model.int8.onnx', MODEL_SHA),
                         ('silero_vad.onnx', '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'),
                         ('tokens.txt', 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc')]:
        with apk.open(f'assets/{MODEL}/{name}') as data:
            require(hashlib.file_digest(data, 'sha256').hexdigest() == digest, 'Model mismatch: ' + name)
    for library in ('libsherpa-onnx-jni.so', 'libonnxruntime.so'):
        data = apk.read(f'lib/{ABI}/{library}')
        require(data[:4] == bytes.fromhex('7f454c46') and data[18:20] == bytes.fromhex('b700'),
                'Invalid offline ARM64 library: ' + library)
    require(b'VoiceOfflineNative' in bundle, 'Offline adapter missing from Hermes')


def verify_iat(aapt2, path, resources, apk, bundle, directory):
    # Verify the actual APK without including the private hostname in the report.
    def resource(name):
        found = re.search(r'resource (0x[0-9a-f]+) ' + name + r'\s+\(\) \(file\) (\S+)', resources)
        require(found, 'Missing ' + name)
        return found.groups()

    trust_id, trust_file = resource('xml/voice_lan_trust')
    ca_id, ca_file = resource('raw/voice_lan_ca')
    manifest = run([aapt2, 'dump', 'xmltree', '--file', 'AndroidManifest.xml', path])
    require(re.search(r':networkSecurityConfig\(0x[0-9a-f]+\)=@' + trust_id, manifest), 'Inactive LAN trust policy')
    policy = run([aapt2, 'dump', 'xmltree', '--file', trust_file, path])
    source = directory / 'qa-res'
    host = ElementTree.parse(source / 'xml/voice_lan_trust.xml').findtext('./domain-config/domain')
    require(host and re.fullmatch(r'[a-z0-9-]{1,63}\.local', host) and
            re.findall(r"T: '([^']+)'", policy) == [host] and 'includeSubdomains=false' in policy and
            'cleartextTrafficPermitted=false' in policy and 'src=@' + ca_id in policy and
            apk.read(ca_file) == (source / 'raw/voice_lan_ca.pem').read_bytes(), 'LAN trust mismatch')
    require(f'https://{host}:18769'.encode() in bundle and b'/asr/04/xfyun-iat-v2/r1' in bundle and
            b'text_mode' in bundle and b'through_samples' in bundle, 'Missing IAT r1 preset or snapshot protocol in Hermes')


def verify(args):
    sdk_path = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')
    require(sdk_path, 'Set ANDROID_HOME to the Android SDK path')
    sdk = Path(sdk_path)
    versions = [path for path in (sdk / 'build-tools').iterdir()
                if re.fullmatch(r'\d+\.\d+\.\d+', path.name) and (path / 'aapt2').is_file()]
    require(versions, 'Install stable Android SDK Build Tools')
    build_tools = max(versions, key=lambda path: tuple(map(int, path.name.split('.'))))
    aapt2 = build_tools / 'aapt2'
    apksigner = build_tools / 'apksigner'
    apkanalyzer = sdk / 'cmdline-tools/latest/bin/apkanalyzer'
    require(apkanalyzer.is_file(), 'Install Android SDK cmdline-tools; apkanalyzer is required')
    directory = args.iat_qa_dir or Path(__file__).resolve().parent.parent
    config = json.loads((directory / 'app.json').read_text())['expo']

    badging = run([aapt2, 'dump', 'badging', args.apk])
    package, code, version = read_identity(badging)
    expected = config['android']['package']
    if args.iat_qa_dir:
        require(re.fullmatch(re.escape(PACKAGE) + r'\.groupedqa[a-f0-9]{32}', expected), 'Wrong IAT QA channel')
    else:
        require(expected == PACKAGE, 'Wrong standard channel')
    require(package == expected, f'Wrong application ID: {package}')
    require((code, version) == (config['android']['versionCode'], config['version']),
            f'Wrong candidate version: {version} ({code})')
    launchers = re.findall(r"^launchable-activity: name='([^']+)'", badging, re.M)
    require(launchers == [LAUNCHER], f'Unexpected launchable activities: {launchers}')
    require(not re.search(r'^application-debuggable\b', badging, re.M), 'Debuggable APK')
    labels = dict(re.findall(r"^application-label(-zh-CN)?:'([^']+)'", badging, re.M))
    expected_labels = ({'': 'Yulian (Test)', '-zh-CN': '语链内测'} if args.iat_qa_dir else
                       {'': 'Yulian', '-zh-CN': '语链'})
    require(labels == expected_labels, f'Unexpected launcher labels: {labels}')

    signers = []
    if args.installed_apk:
        installed_package, installed_code, _ = read_identity(run([aapt2, 'dump', 'badging', args.installed_apk]))
        require(installed_package == expected, f'Wrong installed application ID: {installed_package}')
        require(code >= installed_code, f'Candidate would downgrade version code {installed_code} to {code}')
        signers = read_signers(apksigner, args.apk)
        require(signers == read_signers(apksigner, args.installed_apk), 'Installed signing certificate mismatch')
    else:
        result = subprocess.run([apksigner, 'verify', args.apk], capture_output=True)
        require(result.returncode != 0, 'Signing belongs to the distribution channel. Expected an unsigned APK.')

    resources = run([aapt2, 'dump', 'resources', args.apk])
    sound_files = dict(re.findall(r'^\s*resource 0x[0-9a-f]+ raw/assets_sounds_(\w+)\s*\n'
                                 r'\s*\(\) \(file\) (\S+)', resources, re.M))
    with ZipFile(args.apk) as apk:
        require(apk.testzip() is None, 'APK contains damaged ZIP data')
        require(len(apk.namelist()) == len(set(apk.namelist())), 'APK contains duplicate ZIP entries')
        abis = {name.split('/')[1] for name in apk.namelist() if name.startswith('lib/') and name.endswith('.so')}
        require(abis == {ABI}, f'Expected an ARM64 APK, found {sorted(abis)}')
        for library in ('libhermesvm.so', 'libexpo-sqlite.so', 'libvoice_receiver.so'):
            require(apk.getinfo(f'lib/{ABI}/{library}').file_size > 0, f'Empty library: {library}')
        bundle = apk.read('assets/index.android.bundle')
        require(len(bundle) > 128 and bundle.startswith(HERMES_MAGIC), 'Expected an embedded Hermes bundle')
        if args.iat_qa_dir:
            verify_iat(aapt2, args.apk, resources, apk, bundle, directory)
        verify_offline(apk, bundle)
        for sound in SOUNDS:
            require(sound in sound_files, f'Missing packaged feedback sound: {sound}')
            require(apk.getinfo(sound_files[sound]).file_size > 0, f'Empty packaged feedback sound: {sound}')

    dex = run([apkanalyzer, 'dex', 'packages', '--defined-only', args.apk])
    classes = {line.split()[-1] for line in dex.splitlines() if line.startswith('C d ')}
    require(MODULES <= classes, f'Missing native modules in DEX: {sorted(MODULES - classes)}')
    with args.apk.open('rb') as apk_file:
        apk_digest = hashlib.file_digest(apk_file, 'sha256').hexdigest()
    return dict(package=package, version_name=version, version_code=code, launcher=LAUNCHER,
                abi=ABI, debuggable=False, apk_sha256=apk_digest, model_sha256=MODEL_SHA,
                embedded_js_sha256=hashlib.sha256(bundle).hexdigest(),
                hermes_version=int.from_bytes(bundle[8:12], 'little'),
                sounds=list(SOUNDS), native_modules=sorted(MODULES),
                signing_certificates=signers, stage='usb-update' if signers else 'unsigned',
                **({'iat_preset': '04/xfyun-iat-v2/r1'} if args.iat_qa_dir else {}))


def main():
    parser = argparse.ArgumentParser(description='Verify the packaged standard Android APK.')
    parser.add_argument('apk', type=Path)
    parser.add_argument('--iat-qa-dir', type=Path, help='Verify the private QA app.json, LAN trust and IAT preset')
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--unsigned', action='store_true', help='Check the unsigned APK to hand off for signing')
    mode.add_argument('--installed-apk', type=Path, help='Require the same verified signer as the installed APK')
    try:
        print(json.dumps(verify(parser.parse_args()), indent=2))
    except (BadZipFile, KeyError, OSError, ValueError) as exc:
        parser.exit(1, f'APK verification failed: {exc}\n')


if __name__ == '__main__':
    main()
