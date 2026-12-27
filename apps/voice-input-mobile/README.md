# Yulian Mobile · 语链

Current execution status and USB Pixel 5 voice-to-draft results are available in [NEXT.md](NEXT.md) and the [direct-save acceptance record](evidence/direct-voice/ACCEPTANCE.zh-CN.md).

## Historical R1.1 build checkpoint

**NOT RELEASE READY.** React Native + TypeScript source, not an HTML/WebView app. Actual Android and iOS prebuilds and npm lockfile are committed; SDK compatibility, TypeScript, Metro bundle and iOS CocoaPods installation passed CI. Android first APK build failed at plugin resolution; Android retry was in progress at the last verified observation; actual iOS Xcode simulator compilation passed (`** BUILD SUCCEEDED **`). No verified APK/app installation or live ASR. Read [NEXT.md](NEXT.md), the only continuation contract.

## Product
Use the phone as a wireless voice input device; hold anywhere in the voice area, choose Markdown with 8 directions/near-far, and write local drafts or send to the selected authorized computer. This increment implements the local-mode native UI and integration candidate first. The remote path remains disabled.

## Source
- src/App.tsx: native local draft preview/edit/copy/clear, draggable splitter, full voice area, fixed dual rings, moving mic, status and haptic calls, settings and system-reported IP. No dummy online PCs or simulated recognition.
- src/controller.ts: capture lease, unique segment, format captured at the end of recording, terminal ASR validation, cancellation and direct local save for both ASR routes.
- src/capture.ts: native expo-audio PCM WAV adapter; checks 16 kHz mono int16, finalized file and native stop. Native interruption/release proof must be verified before product use.
- src/asr.ts and src/streamingAsr.ts: opt-in HTTPS multipart /recognize and WSS live Chinese captions. Users configure and authorize the deployed service.
- src/storage.ts: native SQLite adapter for draft and original ASR transactions, legacy pending-segment recovery, and persisted settings and split.
- src/pipeline.ts: identity-only extension interface. No AI or alternative ASR model.
- ../../packages/voice-input-core/: canonical shared core; old imports are forwarding shims. No old UI or receiver code replaced. Shared resource/outbox code retained byte-identical; structured gesture opt-in for new journal/reducer, legacy default stays plain.
- tests/: runnable controlled cases and new Node SQLite test. See logs; historical regression rerun successfully in actual Node/SQLite CI.

## Build (commands, not results)
Pinned direct dependencies: Expo SDK 58.1.0 / RN 0.88.1 / React 19.3.0, TypeScript. Expo is chosen as native-module/prebuild tooling (not Expo Go as a shipping app). SDK 58 official matrix https://docs.expo.dev/versions/latest/ and https://expo.dev/changelog/sdk-58; audio https://docs.expo.dev/versions/v58.0.0/sdk/audio/; SQLite https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/. JDK 17 preferred; use actual SDK/Gradle/Xcode declared by generated project. Node 22.16+ for tests using node:sqlite. Native folders are actual Expo-generated sources imported and verified by SHA; do not regenerate them blindly.
```sh
cd apps/voice-input-mobile
npm ci
npx expo install --check
npm run typecheck
npm test
npm run verify:legacy
# Both native projects and lockfile are committed; do not run prebuild --clean blindly.
npm run android:debug-key
cd android && ./gradlew :app:assembleDebug
cd ..
# on macOS with supported Xcode/CocoaPods:
npm run ios
```
Use the committed package-lock.json with npm ci. Both generated native projects are already committed, excluding artifacts, machine-specific config and signing secrets. Expo SDK compatibility check and TypeScript passed on corrected pins. Native compile/install must still be proven separately.

### Android 讯飞直连

在「设置 → 语音服务」选择「讯飞直连」，输入已开通讯飞语音听写大模型（中英）V2.0 的 AppID、APIKey 和 APISecret。保存后开启「允许录音直发讯飞」。凭据只加密保存在当前安装内，换凭据或切回直连后需要重新授权。请通过手机表单录入凭据，避免把密钥放进源代码、构建参数或聊天。

出门时把文字去向选为「本地文稿」。手机有可用互联网即可尝试实时听写，家里 Mac 网关无需开机。讯飞账号的权限、额度及 IP 白名单仍适用。发往电脑继续沿用现有配对和接收设置。本机普通话可在断网时手动切换。

[讯飞直连及真机验收](../../docs/xfyun-streaming-acceptance.zh-CN.md#android-讯飞直连子项)

### Build and verify the standard Android APK

From this directory, with the Android SDK and JDK configured, run:

```
npm run android:build
python3 scripts/verify-android-apk.py android/app/build/outputs/apk/release/app-release-unsigned.apk --unsigned
```

CI uploads the verified unsigned APK and its APK and embedded JavaScript fingerprints as `voice-input-mobile-arm64-unsigned-for-signing`. The distributor signs that APK through the original installation channel. Before a USB update, pull the installed APK and pass it to the verifier with `--installed-apk` in place of `--unsigned` to require a valid matching signature. The checked-in Android project contains the release build configuration. Android SDK command-line tools and Python 3.11 or later are required for APK verification.

### Keep configuration across Android development builds

Run `npm run android` for a read-only inventory of the connected USB phone. Open the configured app from its original icon and follow the [USB update preflight and acceptance criteria](../../docs/android-usb-update-acceptance.zh-CN.md). Use `npm run android -- --user 0 --apk "$SIGNED_APK"` to check a signed standard APK for the owner. For the private 语链内测 / Yulian (Test) channel, include `--iat-qa-dir "$QA_RESOURCE_DIR"` from the build. Add `--apply` to update the original installation. The tool skips identical APKs, rejects new installations, checks signing and version compatibility, and verifies the installed APK and first installation time. Use `--serial` to select among multiple USB devices.

The local build command reuses the project output and dependency caches, targets ARM64 and limits Gradle to two workers. For the existing private channel set `QA_RESOURCE_DIR` to the original configuration and run `npm run android:build -- -I ../scripts/iat-qa.gradle`. The private build keeps its application ID, version and LAN trust settings. Launcher labels come from `android/app/src/iatQa/res` so an older private overlay cannot restore the previous name. Verify and sign through that same channel. Keep `npm run android:dev` for an explicitly selected development emulator. It can create a separate application.

The local Metro-based Debug build uses `com.shopable.voiceinput.mobile.dev` and appears as 语链开发 in Simplified Chinese and Yulian (Dev) by default. The standard Android package keeps its Launcher component and icon. Android and iOS use 语链 in Simplified Chinese and Yulian in English and Japanese. The web tab follows the app language. Each QA application ID has its own storage and needs its own initial setup. Keep using the same installed app to reuse the saved speech service address and authorization in SQLite and the computer pairing protected by Android Keystore. Uninstalling the app or clearing its storage removes that setup. The speech WebSocket opens when a recording needs it, using the saved address.

## Web computer connection

For the local development session on ports 18872 and 18873, run `npm run web -- 18872 18873` from this directory. The browser connects to Metro through the web server's `/hot` WebSocket, so React component edits appear through Fast Refresh. Android and iOS development builds use Fast Refresh when connected to a compatible Metro server. Android QA APKs with embedded JavaScript require a rebuild and in-place update for source changes.

Run `npm run web` and open the loopback URL printed by the script. The Web connection requires Go on the machine running Expo. The local server builds the transport with the repository's pairing package on first use, then connects to the receiver over the LAN. Open the URL on that machine so the browser has a secure context for the microphone and cross-origin isolation for SQLite. A static Expo export needs a deployment-specific transport to pair or send.

To open the same Expo app on a phone on the same Wi-Fi, start the HTTPS listener with a certificate the phone's browser trusts. The certificate must cover the advertised private IP or the name in `VOICE_INPUT_WEB_TLS_HOSTNAME`. Set the optional client IP to limit the listener to one phone. Metro continues to listen locally.

```sh
VOICE_INPUT_WEB_LAN_HOST="$MAC_LAN_IP" \
VOICE_INPUT_WEB_LAN_CLIENT="$PHONE_LAN_IP" \
VOICE_INPUT_WEB_TLS_CERT="$CERTIFICATE_PEM" \
VOICE_INPUT_WEB_TLS_KEY="$PRIVATE_KEY_PEM" \
npm run web -- 8479 8480
```

Open the printed HTTPS URL on the phone and use Computers to find or add the receiver. Pair with the six-digit code from the Mac receiver. For recording, enter the authorized ASR URL in Voice Service and grant browser microphone access. The receiver bridge keeps Web pairing sessions in the running Expo process. Keep that process running to reuse the pairing across page reloads.

The discovery list comes from the Mac running the Expo server. Android native uses device-side DNS-SD. [Discovery paths, prerequisites and acceptance](../../docs/voice-input-lan-pairing.zh-CN.md)

Open **More actions → Computers**, discover the receiver or enter its LAN host and port, check its identity, then submit the six digits shown on the receiver. The connection uses TLS 1.3 and CPace authenticates the receiver's SPKI fingerprint. The receiver bearer stays in the local server process. The browser session can recover its binding after a reload. Restarting the local server requires a fresh pairing. Any old pending delivery still needs its original pairing.

For a paired receiver with focused input enabled, Web recordings save to the local draft. Open **More actions → Send to computer** and press **Send to computer** to send that draft to the current Mac text field. With a fixed destination or an OpenDesk invocation, use the review in the send panel to check the draft and the named target before submitting. Use **Check original delivery** if the result is unclear. Reconnecting preserves the original delivery for lookup.

## Actual use after successful build
1. Open **Settings → Voice service** from the top-left toolbar. Find the company service or enter its WSS or HTTPS /recognize address, apply the address, and authorize the service and microphone. See [SO 公司局域网使用说明](COMPANY-ASR.zh-CN.md) for setup.
   For a voice setup or service error, use the gear next to the transcript to open Voice service directly.
2. Hold and slide while speaking to choose a Markdown format. Release in the center, including after sliding back, to write a plain paragraph. On Web, focus the voice area and use Enter or Space to start and stop. In the native app, activate the voice area with TalkBack or VoiceOver. Each hands-free path writes a plain paragraph when a valid final transcript arrives. Swipe up to cancel a hold or use **Cancel segment** while waiting for the final.
3. Edit the Markdown draft to adjust the format of a saved paragraph. You can also copy or clear the draft or reopen the app to see the saved text. Use **Resume pending segment** to review a saved transcript from an older version and write it in its original format or discard it.
4. Device screen shows system IP only, not actual subnet/discovery. Pairing, native pinned TLS, remote queue and editor application are deliberately blocked until local gate and secure transport are verified. No auto-send path enabled.

## Historical R1.1 evidence and limitations
Actual CI logic gate: 58 groups/checks including real Node 22.16.0 / SQLite 3.49.1, historical compatibility, durable outbox child-process kill/reopen and localization. Actual SDK resolution/typecheck/Metro passed. See [NEXT.md](NEXT.md) for precise run IDs and current state. RN native SQLite, actual mic/session/haptics/locale layout, and actual desktop editor delivery are unverified. Local shell lacked SDK/network and local execution bridge unavailable; GitHub-hosted CI was used. No fake realtime, scan, pairing or auto-send. No release.

## Interface languages (R1.1 source)
The app has a separate persisted system/简体中文/English/日本語 interface preference. This does not change speech language or translate user content. Only zh/en speech values are supported by the repository HTTP candidate; mixed speech and Japanese ASR require a verified backend contract. Native permission text, Traditional Chinese, RTL and actual locale/layout acceptance remain unverified. `npm test` includes the i18n regression. Native builds and live delivery are not accepted without actual evidence.

## R1.1 actual CI evidence
Android source + npm lockfile imported and verified in 1a7cee336fe778f16c43ee523c4cd5a49eeebe2b; iOS source imported and verified in f0fe0450929c4a88bf4053d51803cd206c05624a. Android retry: https://github.com/shopable-ai/voice-input/actions/runs/46701403532 . iOS compile PASS: https://github.com/shopable-ai/voice-input/actions/runs/46700481489/job/142832288768 (simulator target, not installation). `npm run android:debug-key` generates only an ignored development key; no production signing. See NEXT.md for the authoritative latest observed status. No installation, live microphone, screenshot or real delivery claim.
