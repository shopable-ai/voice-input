#!/usr/bin/env bash
# Run ./run-jvm-tests.sh from here, or invoke it by path from any directory.
# Offline prerequisites: JDK 17+, cached project Gradle distribution and org.json,
# Android SDK 34+, and a previous debug or release build of expo-modules-core.
set -euo pipefail
shopt -s nullglob

tests=$(cd "$(dirname "$0")" && pwd -P)
src="$tests/../src/main/java/expo/modules/voicereceiver"
mobile=$(cd "$tests/../../../.." && pwd -P)
gradle_home=${GRADLE_USER_HOME:-$HOME/.gradle}
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}

if [[ -n ${JAVA_HOME:-} ]]; then
  java_bin="$JAVA_HOME/bin/java"
elif [[ -x /opt/homebrew/opt/openjdk@17/bin/java ]]; then
  java_bin=/opt/homebrew/opt/openjdk@17/bin/java
elif [[ -x '/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/java' ]]; then
  java_bin='/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/java'
else
  java_bin=java
fi

# nullglob drops missing alternatives. Prefer the last available matching jar.
receiver_jar() {
  local hint=$1 path found=''
  shift
  for path in "$@"; do
    if [[ -f "$path" ]]; then found=$path; fi
  done
  if [[ -z "$found" ]]; then
    printf 'Missing %s\n' "$hint" >&2
    return 1
  fi
  printf '%s\n' "$found"
}

wrapper="$mobile/android/gradle/wrapper/gradle-wrapper.properties"
archive=$(sed -n 's|^distributionUrl=.*/||p' "$wrapper")
dist="$gradle_home/wrapper/dists/${archive%.zip*}"
compiler=$(receiver_jar "Gradle Kotlin compiler under $dist" "$dist"/*/gradle-*/lib/kotlin-compiler-embeddable-*.jar)
lib=${compiler%/*}
stdlib=$(receiver_jar "Kotlin stdlib under $lib" "$lib"/kotlin-stdlib-[0-9]*.jar)
json_dir="$gradle_home/caches/modules-2/files-2.1/org.json/json"
json=$(receiver_jar "org.json under $json_dir" "$json_dir"/*/*/json-[0-9]*[0-9].jar)
android=$(receiver_jar "Android platform 34+ under $sdk/platforms" \
  "$sdk"/platforms/android-3[4-9]*/android.jar "$sdk"/platforms/android-[4-9][0-9]*/android.jar)
expo_build="$mobile/node_modules/expo-modules-core/android/build"
# A Kotlin-only build may have compiled Expo without packaging its classes.jar.
expo=''
for path in "$expo_build"/tmp/kotlin-classes/{debug,release} \
  "$expo_build"/intermediates/compile_library_classes_jar/{debug,release}/*/classes.jar; do
  if [[ -f "$path" || -f "$path/expo/modules/kotlin/Promise.class" ]]; then expo=$path; fi
done
if [[ -z "$expo" ]]; then printf 'Missing Expo modules core under %s\n' "$expo_build" >&2; exit 1; fi

out=$(mktemp -d /tmp/voice-receiver-jvm.XXXXXXXX)
cleanup() {
  if [[ -f "$out/tests.jar" ]]; then unlink "$out/tests.jar"; fi
  rmdir "$out"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

"$java_bin" -Xmx640m -cp "$lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
  -version -no-stdlib -no-reflect -jvm-target 17 -classpath "$android:$stdlib:$expo" \
  -d "$out/tests.jar" "$src"/{ReceiverVault,ReceiverDiscovery,ReceiverBindings,PointingSensors}.kt \
  "$tests"/{ReceiverBindingsTest,PointingSensorsTest}.kt

# The SDK's org.json classes are stubs. Use the JVM implementation at runtime.
for suite in ReceiverBindingsTestKt PointingSensorsTestKt; do
  "$java_bin" -cp "$out/tests.jar:$stdlib:$json:$android" "expo.modules.voicereceiver.$suite"
done
