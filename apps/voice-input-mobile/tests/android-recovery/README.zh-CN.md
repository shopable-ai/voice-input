# R2.5-A Android 原生恢复验收

运行环境为隔离 Android 调试包，默认包名为 `com.shopable.voiceinput.mobile.r25arecovery`。JS 调试构建设置 `EXPO_PUBLIC_R25A_TEST_PORT=28767`，并保留 `VoiceInputPcm` 和 `[voice-recovery]` 日志。宿主回放监听绑定 `127.0.0.1:0`。设备 reverse 固定使用 28767，只在运行期间指向本次新分配的宿主端口。端口已有映射时退出。

### 选择已有隔离包或更新

`acceptance.py` 和 `policy.py` 只操作 `--serial` 指定设备上的 Android 用户 0，要求当前用户为 0 且设备类型与 `--device-kind` 一致。USB 真机缺少目标隔离包时停止，即使传了 `--allow-replace` 也不会新装。日常调试按[原位更新验收](../../../../docs/android-usb-update-acceptance.zh-CN.md)执行。

- 复用已装隔离包时省略 `--apk`，无需本地 APK 或签名工具。`true_wss.py` 的 `--apk` 始终只用于核对实装文件摘要。
- 覆盖已有隔离包时传 `--apk <isolated.apk> --aapt <build-tools/aapt> --allow-replace`。仅当该包只安装在用户 0 下，且临时拉取的已装 base APK 与候选包名均为指定隔离包、签名证书集合相同、候选版本码不低于已装版本码时，才允许覆盖。其他用户也装有同包时会拒绝覆盖，因为各用户共用 APK。
- 只有确认是模拟器且目标包不存在时才允许首次安装，使用 `--device-kind emulator --apk <isolated.apk> --aapt <build-tools/aapt>`。首次配置可另加 `--configure --grant-microphone`。

安装时使用同一目录下的 `aapt` 和 `apksigner`，省略 `--aapt` 时从 PATH 查找。安装前复查设备类型、用户与安装路径，安装成功后读回用户 0 的 base APK 并核对 SHA-256。检查或安装失败即停止，不卸载、清数据、强制降级或换包重试。操作期间保持设备独占，避免并发切换用户或改动安装。

### 构建隔离 APK

从独立临时源码副本进入 `apps/voice-input-mobile`。设好 `JAVA_HOME` 和 `ANDROID_HOME` 后执行。下面仅修改 Expo 生成的 `android` 目录。关闭原生开发服务器查找，保留嵌入的调试 JS 和受控测试端口。

```sh
npm ci
CI=1 npx --no-install expo prebuild --platform android --no-install
python3 - <<'PY'
from pathlib import Path
path = next(Path('android/app/src/main').rglob('MainApplication.kt'))
source = path.read_text()
key = '      context = applicationContext,'
assert key in source
if 'useDevSupport = false,' not in source:
    path.write_text(source.replace(key, key + '\n      useDevSupport = false,'))
PY
cd android
CI=1 EXPO_PUBLIC_R25A_TEST_PORT=28767 ./gradlew --console=plain --max-workers=3 \
  -I ../tests/android-recovery/build.gradle -PreactNativeArchitectures=arm64-v8a :app:assembleDebug
```

产物在 `android/app/build/outputs/apk/debug/app-debug.apk`。`build.gradle` 测试配置指定隔离应用 ID。在测试包内从「偏好设置」选简体中文，或在支持按应用语言的 Android 上用 `adb -s "$SERIAL" shell cmd locale set-app-locales com.shopable.voiceinput.mobile.r25arecovery --user 0 --locales zh-CN`。

### 本地自测

进入本目录，使用 Python 3.11 或更高版本。`python3 -B -m unittest -v test_android_install` 只用标准库和模拟命令输出，不调用 ADB、SDK 或网络。其余夹具测试使用 FunASR 仓库同版的 websockets，按需监听宿主回环地址。

```sh
recovery_venv=$(mktemp -d /private/tmp/r25a-fixture-python.XXXXXX)
python3 -m venv "$recovery_venv"
python3 -B -c 'from pathlib import Path; [compile(p.read_bytes(), str(p), "exec") for p in map(Path, ("acceptance.py", "policy.py"))]'
"$recovery_venv/bin/python" -m pip install websockets==17.4
"$recovery_venv/bin/python" -B -m unittest -v test_android_install test_fixture test_wss_evidence
node --test controller.cjs
```

### Android 实测

使用空闲的 USB 实体设备、简体中文界面和已装的隔离包。通过隔离包的语音服务设置填写 `ws://127.0.0.1:28767/`、授权识别服务并允许麦克风。识别语言使用中文。首轮真机验收可先跑 `ui` 和 `cold`。以下命令假定隔离包已准备妥当，`SERIAL`、`MIC_FIXTURE_WAV` 为操作者自行设定的变量。

```sh
recovery_output=$(mktemp -d /private/tmp/r25a-android-evidence.XXXXXX)
"$recovery_venv/bin/python" -B acceptance.py ui \
  --serial "$SERIAL" --device-kind physical --audio-wav "$MIC_FIXTURE_WAV" \
  --hold-ms 900 --out "$recovery_output/ui.json"
"$recovery_venv/bin/python" -B acceptance.py cold \
  --serial "$SERIAL" --device-kind physical --audio-wav "$MIC_FIXTURE_WAV" \
  --hold-ms 900 --out "$recovery_output/cold.json"
"$recovery_venv/bin/python" -B acceptance.py burst \
  --serial "$SERIAL" --device-kind physical --audio-wav "$MIC_FIXTURE_WAV" \
  --hold-ms 900 --out "$recovery_output/burst.json"
"$recovery_venv/bin/python" -B acceptance.py faults \
  --serial "$SERIAL" --device-kind physical --audio-wav "$MIC_FIXTURE_WAV" \
  --hold-ms 900 --out "$recovery_output/faults.json"
"$recovery_venv/bin/python" -B policy.py --check all \
  --serial "$SERIAL" --device-kind physical --audio-wav "$MIC_FIXTURE_WAV" \
  --hold-ms 900 --out "$recovery_output/policy.json"
```

用 `--audio-wav` 让 macOS 扬声器播放合成样音，或用 `--audio-command` 指定自定义本地播放程序。未传两项时，操作者负责提供声学信号。使用较短的合成音源以适配按住时长。可用 `--record X,Y` 跳过录音位置探测，用 `--h2 X,Y` 指定 H2 释放点。默认 H2 相对按下点向左 50dp。真机松手后用 UiAutomator 读取无障碍树。按住时通过 PCM 和可选截图复核，避免 Android 13 的 UiAutomator 接入中断触点。用例开始前在隔离包中处理已有的录音故障提示。

主屏用 `recording-recovery-status` 显示简短状态。有原音保留时显示「有录音未写入，可在语音服务设置中处理。」，没有原音时显示「这段录音未保存，请再说一次。」。从普通工具栏的设置进入「语音服务」。有待处理项时，面板顶部的「待处理录音」区 `voice-settings-pending-recordings` 只列出失败或原音不可用的段。失败段阻塞后续写入时，`recording-recovery-queue` 显示按序写入提示。主屏不应出现「查看录音」、重试、放弃或恢复抽屉。待处理区域和放弃确认不应出现连接地址、协议、错误码或 PCM 等诊断细节。

脚本在定位重试和放弃操作时，从同一份 Android 无障碍树读取按钮边界，核对可点、可访问名称包含段号、点击区域互不重叠，且宽高各至少 48dp。以 `adb shell wm density` 的覆盖密度为准，没有覆盖时使用物理密度。48dp 阈值四舍五入到设备像素。`displayDensityDpi` 记录有效密度，`recoveryTouchTargets` 记录操作、宽高、像素阈值和是否通过。TalkBack 的实际朗读与焦点顺序另行在真机上验证。

- `ui` 是四段录音的 UI 回归。正常录音时录音区位置固定。第一段识别中且第二段等待按序写入时，主屏显示「正在识别，可继续录音」。第三段触发 1013 拥塞，主屏只显示简短状态，随后仍可录制第四段。语音服务设置显示第三段和后续写入提示。放弃确认标明段号，取消后回到同一设置页，原音、待处理项和文稿保持原样。重试上传原 PCM，四段按采集顺序各写一次，设置保持打开并继续显示服务状态。再次冷启后，主屏和语音服务设置均无待处理控件。报告的 `uiChecks` 各项应为 `true`，`sqlite.markdownWrites` 为 4，重复、额外和遗漏写入均为 0。
- `cold` 在松手封存 H2 后、原截止前强停并重开。核对主屏状态和语音服务设置中的重启原因及原音状态。连点原段重试两次，核对只有一个新 WebSocket 尝试且重传 PCM 与封存原音一致。设置保持打开且仍显示服务状态。关闭设置后用同一合成文案录另一段，核对 SQLite、H2 和普通段各写一次，完成音请求均在提交读回后。终稿到期后记录旧连接是否还能接收服务器发送，再次冷启读回 Markdown 并核对主屏无恢复提示。
- `burst` 默认将第一段终帧延迟 9.5 秒，通过无障碍树核对正常识别时的主屏，再连续采集 19 段。核对 App 第一段终态和中继第二段首个有效 PCM 的时间顺序。20 段均已封存后，在语音服务设置核对失败段和后续写入提示，重试第一段。逐段核对封存与收包的字节数、摘要，以及所有写入范围、顺序和 Markdown。报告含 19 个原生释放到下一段首包间隔和样本数。中继有效首包默认要求至少 8 个振幅不低于 32 的 PCM16 样本。
- `faults` 依次注入识别超时、录音中中继关闭 1011 和停止后的服务拥塞 1013。核对语音服务设置中的原因、完整原音、服务状态和操作，检查断流后本地仍继续采集。放弃对话框显示段号并在确认后返回语音服务设置。最后额外录一段夹具音，待有效 PCM 检查点落盘后在按住时强停。重启后设置应显示部分原音可重试。再次强停后仅移开本用例刚生成的该段检查点，重启后设置应显示原音不可用、无法重试。确认清除后设置仍显示服务状态，关闭设置后主屏无恢复提示。所有故障段的 Markdown 写入数为 0。

给 `faults` 加 `--tcp-drop` 可改用录音中直接中断 TCP，夹具不发送 WebSocket 关闭帧。采集端与服务状态、原音、放弃和文稿对账的断言相同。

JSON 只保留脱敏断言、计数、布尔值、相对时序、控件尺寸和通过的选择器键。SQLite 和 WAL 在临时私有目录读回，摘要只在进程内核对。默认没有 PNG、原音、SQLite 或原始 logcat 输出。`--private-frames` 会在新建的私有目录保存关键帧供本地复核，原图含完整画面，未经裁剪和审阅不得随共享证据发出。JSON 有现有文件保护，失败也输出脱敏的断言名。

`policy.py` 还可用 `--check microphone` 或 `--check asr` 单独运行。系统权限操作只针对隔离包，麦克风权限在用例结束时恢复。识别服务撤权后原连接关闭，主屏显示原音保留状态。语音服务设置的待处理项提示「授权原识别服务后可重试」。改址后提示「恢复原服务设置并授权后可重试」。两种状态都不提供该段的重试或设置跳转。用例需要能逐字输入 ASCII 地址的键盘。它将地址临时改为同一隔离端口的 WSS 测试地址，核对新地址需要单独授权，而且授权后原录音仍没有重试。恢复原地址并重新授权，旧服务在显式重试前应收到 0 个新连接，重试上传的 PCM 摘要与原音一致。最终按原格式写入一次。

冷启已关闭旧 WebSocket 时，`oldFinalReachedOpenSocket=false` 表示夹具按时尝试发送，旧终帧没到达运行中的 App。`controller.cjs` 另行注入运行中已排队的迟到回调、存储不足、过期和路由改址。系统无线断网和可信 WSS 属于独立环境验收。

### 独立验收包与补充用例

指定其他隔离包时使用脚本允许的包名。例如原隔离包为 `com.shopable.voiceinput.mobile.r25accept20261203`，构建时增加 `-PvoiceInputRecoveryId=com.shopable.voiceinput.mobile.r25accept20261203`，执行测试时设置 `VOICE_INPUT_RECOVERY_TEST_PACKAGE=com.shopable.voiceinput.mobile.r25accept20261203`。真机上须与已有隔离包一致。

给 `burst` 传 `--burst-clips SHORT.wav MIXED.wav LONG.wav` 可用三个声学样音替换单一 WAV。第 2、3 段用同一中英混说样音，第 4、10、20 段用长样音。第 3、6、12、18 段用 H2 手势。`cancel` 用例在采到有效 PCM 后向上取消，核对连接在停采标记前关闭、SQLite 状态为 SKIPPED、Markdown 零增量，随后录一段 H2 确认可以继续写入。

### 可信 WSS 与真实 FunASR

按照[服务复跑说明](../../evidence/r2.5-a-service/dedicated-ab-2026-12-03.zh-CN.md)预热隔离 FunASR 后端。验证入口为手机的「语音服务」，填写 WSS 地址并显式授权。可用已经部署且使用 Android 系统信任证书的私有 WSS 路由。隔离局域网也可以使用含网关 IP SAN 的短期证书。把该验收 CA 的公开证书放入独立构建副本的 `android/app/src/debug/res/raw`，在 debug Manifest 上指定 Android Network Security Config，并在该配置的 `debug-overrides` 引用证书资源。若同一个包还跑 USB 夹具，在该 debug 配置内只对 `127.0.0.1` 启用明文。系统证书和正式安装独立于这个验收配置。

```sh
"$FUNASR_PYTHON" -B wss_origin.py --backend "$LOOPBACK_MODEL_WS" \
  --bind "$LAN_IP" --cert "$TLS_CHAIN" --key "$TLS_KEY" \
  --ready "$PRIVATE_WORK/origin.json" --trace "$PRIVATE_WORK/origin.jsonl"

"$FIXTURE_PYTHON" -B true_wss.py --serial "$SERIAL" --configure --wss-url "$PRIVATE_WSS_URL" \
  --segment h2 2500 "$FIRST_WAV" --segment plain 2200 "$SECOND_WAV" \
  --gap-ms 0 --out "$EVIDENCE/wss.json"
```

中继只开放新生成的随机路径。将屏幕截图中的地址裁掉，保护包含路由的准备文件。用例要求 Android 采集的下一段首个 PCM 早于至少一个前段已验收终帧，并核对最终 PCM 样本数、Markdown 原顺序、格式及 SQLite 写入区间。终帧接受到提交读回、提交读回到完成反馈请求使用设备侧事件。识别文字、原音与私有路由留在验收环境。
