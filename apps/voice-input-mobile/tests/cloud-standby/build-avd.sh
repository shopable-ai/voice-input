#!/bin/bash
# Build only the real tile + activity on a disposable, blank AVD. Never a phone update.
set -eu
main="$(cd "$(dirname "$0")/../../android/app/src/main" && pwd)"
: "${ANDROID_HOME:?}" "${JAVA_HOME:?}" "${1:?Pass an empty temporary output directory}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/36.0.0:$PATH"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
cd "$1"
mkdir classes src res
python3 - "$main/AndroidManifest.xml" <<'PY'
import sys
import xml.etree.ElementTree as xml
xml.register_namespace('android', 'http://schemas.android.com/apk/res/android')
pkg = 'com.shopable.voiceinput.mobile'
root = xml.Element('manifest', package=pkg)
app = xml.SubElement(root, 'application')
for element in xml.parse(sys.argv[1]).find('application'):
    if element.get('{http://schemas.android.com/apk/res/android}name', '').startswith('.CloudStandby'):
        app.append(element)
assert len(app) == 2
with open('AndroidManifest.xml', 'w') as out:
    out.write(xml.tostring(root, encoding='unicode').replace('$' + '{applicationId}', pkg))
PY
for folder in values values-v27 drawable drawable-nodpi; do
    mkdir "res/$folder"
    cp "$main/res/$folder/"*cloud_* "res/$folder/"
done
aapt2 compile --dir res -o res.zip
aapt2 link -I "$platform" --manifest AndroidManifest.xml --min-sdk-version 24 --target-sdk-version 36 --java src -o app.apk res.zip
javac -encoding UTF-8 --release 8 -classpath "$platform" -d classes src/com/shopable/voiceinput/mobile/R.java "$main"/java/com/shopable/voiceinput/mobile/Cloud*.java
d8 --min-api 24 --lib "$platform" --output . classes/com/shopable/voiceinput/mobile/*.class
zip -q app.apk classes.dex
zipalign -p 4 app.apk aligned.apk
keytool -genkeypair -keystore demo.p12 -storepass android -alias demo -keyalg RSA -validity 7 -dname 'CN=Disposable AVD only' >/dev/null
apksigner sign --ks demo.p12 --ks-pass pass:android --out cloud.apk aligned.apk
apksigner verify cloud.apk
shasum -a 256 cloud.apk
aapt dump permissions cloud.apk
