#!/bin/bash
# Build a separate, restricted microphone experiment. Never install on a phone.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
src="$here/../../../android/app/src"
pkg=com/shopable/voiceinput/mobile
: "${ANDROID_HOME:?}" "${JAVA_HOME:?}" "${1:?Pass an empty temporary output directory}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/36.0.0:$PATH"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
cd "$1"
mkdir classes
aapt2 link -I "$platform" --manifest "$here/AndroidManifest.xml" --min-sdk-version 31 --target-sdk-version 36 -o app.apk
javac -encoding UTF-8 --release 8 -classpath "$platform" -d classes "$here/CaptureProbe.java"     "$src/main/java/$pkg/CloudGesture.java" "$src/cloudCapture/java/$pkg/"*.java
d8 --min-api 31 --lib "$platform" --output . classes/"$pkg"/*.class
zip -q app.apk classes.dex
zipalign -p 4 app.apk aligned.apk
keytool -genkeypair -keystore demo.p12 -storepass android -alias demo -keyalg RSA -validity 7 -dname 'CN=Disposable AVD only' >/dev/null
apksigner sign --ks demo.p12 --ks-pass pass:android --out capture.apk aligned.apk
apksigner verify capture.apk
shasum -a 256 capture.apk
aapt dump permissions capture.apk
