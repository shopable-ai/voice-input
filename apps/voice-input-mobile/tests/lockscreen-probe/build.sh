#!/bin/bash
# SDK-only experiment. No install or production build hooks.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/36.0.0:$PATH"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
art=../../android/app/src/main/res/drawable-nodpi
out="$PWD/build"
mkdir -p "$out"
tmp=$(mktemp -d "$out/work.XXXXXX")
trap 'rm -r "$tmp"' EXIT
mkdir -p "$tmp/res/drawable-nodpi" "$tmp/src" "$tmp/classes"
# Use the app artwork. Some macOS versions silently skip SVG conversion in sips.
cp "$art/cloud_dawn.png" "$tmp/res/drawable-nodpi/dawn.png"
cp "$art/cloud_orb.png" "$tmp/res/drawable-nodpi/orb.png"
aapt2 compile --dir "$tmp/res" -o "$tmp/res.zip"
aapt2 link -I "$platform" --manifest AndroidManifest.xml --java "$tmp/src" -o "$tmp/app.apk" "$tmp/res.zip"
javac --release 11 -classpath "$platform" -d "$tmp/classes" "$tmp/src/dev/yulian/cloudprobe/R.java" ./*.java
d8 --min-api 33 --lib "$platform" --output "$tmp" "$tmp/classes/dev/yulian/cloudprobe/"*.class
(cd "$tmp" && zip -q app.apk classes.dex)
zipalign -p 4 "$tmp/app.apk" "$tmp/aligned.apk"
# Disposable test key. Use a fresh AVD for each build.
keytool -genkeypair -keystore "$tmp/demo.p12" -storepass android -alias demo -keyalg RSA -validity 7 -dname 'CN=AVD only' >/dev/null
apksigner sign --ks "$tmp/demo.p12" --ks-pass pass:android --out "$tmp/probe.apk" "$tmp/aligned.apk"
apksigner verify "$tmp/probe.apk"
mv "$tmp/probe.apk" "$out/probe.apk"
shasum -a 256 "$out/probe.apk"
