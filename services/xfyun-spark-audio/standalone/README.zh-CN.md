# 语后输入法 · 早期离线候选归档

正式 Android 工程已经内置本机普通话。Pixel 5 的使用方法、实测版本和限制见[手机手测指南](../../../docs/voice-input-manual-test.zh-CN.md)。已有服务地址可以保留，直接在「设置 → 语音服务」选择「本机普通话」。

此目录记录早期 Vosk 隔离工程的实验。[旧报告和原图](../../../apps/voice-input-mobile/evidence/ego-xfyun-spark-audio-2026-12-24/standalone/acceptance.zh-CN.md)、[旧模块](modules/voice-offline-native/README.md) 和[旧差异](mobile.patch)仅适用于当时的源码快照。不要在当前工程重新套用这些差异。以下是复现早期实验的历史记录。

## 构建者复跑

从仓库根运行。需要现有项目锁定的 Node 依赖、Python 3、Git，Android 另需 JDK 17、SDK、NDK、Go 及 Gradle 依赖。默认模型来自仓库中被忽略的 .runtime/legacy-quick-docs/demo-vosk/vosk-model-small-cn-0.22.zip，也可用 --model 指定同一归档。构建时核对 SHA-256，随 APK 包含 14 个模型文件，设备首次加载会另占约 65 MiB。发行前需复核模型及第三方库授权、通知和签名。用受信任的原渠道签名，按 [USB 更新规范](../../../docs/android-usb-update-acceptance.zh-CN.md) 核对已装应用后原位更新。

~~~sh
ROOT="$PWD"
TOOLS="$ROOT/services/xfyun-spark-audio/standalone"
# Android 单独构建可去掉 --web npm。已有 npm 原始归档可换成 --web /path/vosk-browser-0.0.8.tgz。
APP=$(python3 "$TOOLS/stage.py" --web npm) || exit 1
cd "$APP" || exit 1
npm run typecheck && npm test && node --test "$TOOLS/test.cjs"
export CI=1 EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1
# 本机已安装的路径示例
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$JAVA_HOME/bin:$PATH"
(cd android && NODE_ENV=production ./gradlew --no-daemon --max-workers=2 -Porg.gradle.parallel=false -PreactNativeArchitectures=arm64-v8a :voice-offline-native:testDebugUnitTest :app:assembleRelease)
python3 -B "$TOOLS/verify.py" android/app/build/outputs/apk/release/app-release-unsigned.apk
~~~

stage.py 只写一个新临时工程。首次 Web 构建获取并校验固定的 vosk-browser 0.0.8，网页运行时从同源加载 JS 与模型。Android 只用 Maven 依赖和随包模型。已提供独立原生模块和三个适配文件，合入时由共用入口维护者检查 mobile.patch 涉及的 App、工具栏、语音设置、本地化、存储、控制器、语音识别及文稿校验。保留既有项目的包名、服务目录和默认值。用 git apply --check -p1 --directory=apps/voice-input-mobile services/xfyun-spark-audio/standalone/mobile.patch 可在根目录仅检查可合并性。勿把构建目录、临时签名、个人资料或模型归档提交进代码仓库。

### EGO 正式 Web 入口

在上面的同一终端和隔离工程运行。先确认端口空闲。测试使用新资料，不读取个人浏览器。自行试用可在 EGO 打开 http://127.0.0.1:19172 ，保留同一浏览器和端口。网页刷新、打开应用和加载资产都依赖开发服务器。只在模型就绪后验证过断网识别。

~~~sh
export NODE_PATH="$HOME/.nvm/versions/node/v24.14.0/lib/node_modules"
OUT=$(mktemp -d /private/tmp/yuho-ego.XXXXXXXX)
node scripts/web.cjs 19172 19173 >"$OUT/app.log" 2>&1 &
APP_PID=$!
(cd "$ROOT/apps/voice-input-mobile" && exec node scripts/web.cjs 19174 19175) >"$OUT/old.log" 2>&1 &
OLD_PID=$!
trap 'kill -TERM "$APP_PID" "$OLD_PID" 2>/dev/null || true' EXIT
for port in 19172 19174; do
  curl --fail --retry 40 --retry-delay 1 --retry-all-errors --silent --output /dev/null "http://127.0.0.1:$port/" || exit 1
done
node "$TOOLS/ego.cjs" "$OUT/first-use" --first-use
node "$TOOLS/ego.cjs" "$OUT/phone"
node "$TOOLS/upgrade.cjs" "$OUT/upgrade"
VOICE_WEB_SHA256=$(node -p "require('$OUT/phone/results.json').build[0]") python3 "$TOOLS/paired.py" "offline-$(date +%s)"
kill -TERM "$APP_PID" "$OLD_PID"
trap - EXIT
~~~

配对证据在隔离工程 evidence/settings-ui-2026-12-24/direct/ 下。旧版首启另用无预设的共用工程在 19170 和 19171 启动，传入已创建的空目录执行 baseline.cjs。旧版与候选的 Web 入口均需确保未设置额外 EXPO_PUBLIC 配置。为防止误处理私人音频，测试只使用仓库合成 S3 和隔离接收器，禁止接入实际服务。关闭测试进程后，按需保留证据、构建输入和产物，临时工程可以清理。
