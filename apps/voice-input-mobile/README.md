# Voice Input Mobile — R1 source candidate

Current execution status and USB Pixel 5 voice-to-draft results are available in [NEXT.md](NEXT.md) and the [direct-save acceptance record](evidence/direct-voice/ACCEPTANCE.zh-CN.md).

## R1.1 build checkpoint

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
npm run android
# on macOS with supported Xcode/CocoaPods:
npm run ios
```
Use the committed package-lock.json with npm ci. Both generated native projects are already committed, excluding artifacts, machine-specific config and signing secrets. Expo SDK compatibility check and TypeScript passed on corrected pins. Native compile/install must still be proven separately.

## Actual use after successful build
1. Open settings, grant microphone permission, and authorize a verified WSS online Chinese or HTTPS /recognize service.
2. Hold and speak, then release with the chosen format. With Hands-free, tap Stop to finish with the selected format. The valid final transcript is saved directly to the local Markdown draft. Swipe up to cancel a hold or tap Cancel segment while waiting for the final.
3. Edit, copy or clear the Markdown draft and reopen the app to see the saved text. Use Resume pending segment if an older version left a saved transcript with a pending decision.
4. Device screen shows system IP only, not actual subnet/discovery. Pairing, native pinned TLS, remote queue and editor application are deliberately blocked until local gate and secure transport are verified. No auto-send path enabled.

## Evidence and limitations
Actual CI logic gate: 58 groups/checks including real Node 22.16.0 / SQLite 3.49.1, historical compatibility, durable outbox child-process kill/reopen and localization. Actual SDK resolution/typecheck/Metro passed. See [NEXT.md](NEXT.md) for precise run IDs and current state. RN native SQLite, actual mic/session/haptics/locale layout, and actual desktop editor delivery are unverified. Local shell lacked SDK/network and local execution bridge unavailable; GitHub-hosted CI was used. No fake realtime, scan, pairing or auto-send. No release.

## Interface languages (R1.1 source)
The app has a separate persisted system/简体中文/English/日本語 interface preference. This does not change speech language or translate user content. Only zh/en speech values are supported by the repository HTTP candidate; mixed speech and Japanese ASR require a verified backend contract. Native permission text, Traditional Chinese, RTL and actual locale/layout acceptance remain unverified. `npm test` includes the i18n regression. Native builds and live delivery are not accepted without actual evidence.

## R1.1 actual CI evidence
Android source + npm lockfile imported and verified in 1a7cee336fe778f16c43ee523c4cd5a49eeebe2b; iOS source imported and verified in f0fe0450929c4a88bf4053d51803cd206c05624a. Android retry: https://github.com/shopable-ai/voice-input/actions/runs/46701403532 . iOS compile PASS: https://github.com/shopable-ai/voice-input/actions/runs/46700481489/job/142832288768 (simulator target, not installation). `npm run android:debug-key` generates only an ignored development key; no production signing. See NEXT.md for the authoritative latest observed status. No installation, live microphone, screenshot or real delivery claim.
