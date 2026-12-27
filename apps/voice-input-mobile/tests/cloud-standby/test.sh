#!/bin/bash
# State tests run without an SDK. Also exercise the Android guard when SDK 36 is available.
set -eu
cd "$(dirname "$0")/../.."
if [ -n "${JAVA_HOME:-}" ]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
python3 - <<'PY'
from pathlib import Path
import os
import subprocess
import tempfile
import xml.etree.ElementTree as xml

pkg = 'com.shopable.voiceinput.mobile.'
source = Path('android/app/src')
main = source / 'main'
path = 'java/com/shopable/voiceinput/mobile'
tests = Path('tests/cloud-standby')
attr = '{http://schemas.android.com/apk/res/android}'
app = xml.parse(main / 'AndroidManifest.xml').find('application')
activities = {a.get(attr+'name'): a for a in app.findall('activity')}
assert [name for name, a in activities.items() if a.get(attr+'showWhenLocked') == 'true'] == ['.CloudStandbyActivity']
page = activities['.CloudStandbyActivity']
assert page.get(attr+'exported') == 'false' and page.get(attr+'excludeFromRecents') == 'true'
assert page.get(attr+'taskAffinity') == '$' + '{applicationId}.cloudStandby'
tile = next(s for s in app.findall('service') if s.get(attr+'name') == '.CloudStandbyTile')
assert tile.get(attr+'permission') == 'android.permission.BIND_QUICK_SETTINGS_TILE'
assert not any('CaptureProbe' in name or 'CloudCapture' in name for name in activities)
probe = xml.parse(tests / 'capture/AndroidManifest.xml')
assert [p.get(attr+'name') for p in probe.findall('uses-permission')] == ['android.permission.RECORD_AUDIO']
assert probe.find('application').get(attr+'allowBackup') == 'false'
assert next(a for a in probe.findall('application/activity') if a.get(attr+'name').endswith('$Screen')).get(attr+'exported') == 'false'
print('Cloud manifests passed', flush=True)
with tempfile.TemporaryDirectory(dir='android', prefix='cloud-tests-') as out:
    subprocess.run(['javac', '--release', '8', '-d', out, main/path/'CloudGesture.java',
                    source/'cloudCapture'/path/'CloudCaptureSession.java',
                    tests/'CloudGestureTest.java', tests/'capture/CloudCaptureSessionTest.java'], check=True)
    for case in ('CloudGestureTest', 'CloudCaptureSessionTest'):
        subprocess.run(['java', '-cp', out, pkg + case], check=True)
    sdk = os.getenv('ANDROID_HOME') or os.getenv('ANDROID_SDK_ROOT') or Path.home()/'Library/Android/sdk'
    platform = Path(sdk)/'platforms/android-36/android.jar'
    if platform.is_file():
        cp = os.pathsep.join([out, str(platform)])
        subprocess.run(['javac', '--release', '8', '-encoding', 'UTF-8', '-classpath', cp, '-d', out,
                        source/'cloudCapture'/path/'CloudMicrophone.java',
                        source/'cloudCapture'/path/'CloudCaptureActivity.java',
                        tests/'capture/CaptureProbe.java', tests/'capture/CloudMicrophoneTest.java'], check=True)
        subprocess.run(['java', '-cp', cp, pkg + 'CloudMicrophoneTest'], check=True)
    else:
        print('CloudMicrophone skipped (no SDK 36)')
PY
