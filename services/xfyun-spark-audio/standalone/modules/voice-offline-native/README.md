# VoiceOfflineNative

本地 Expo Android 模块。只接收录完的 PCM，在手机进程内解码。模块不请求权限，不联网，不写音频、原文或识别日志。录音权限、原录音的管理、文稿持久化及格式化由调用方负责。

## 集成

1. 将整个目录复制到隔离工程的 `apps/voice-input-mobile/modules/voice-offline-native/`。沿用应用现有的 Expo 本地模块自动链接和 Maven Central。
2. 将官方 `vosk-model-small-cn-0.22.zip` 的原始目录解压到本模块 `android/src/main/assets/`。应有 `vosk-model-small-cn-0.22/am/final.mdl` 等 14 个文件，保留原始 README、大小写和零字节的 `ivector/online_cmvn.conf`。无需 uuid。压缩包的 SHA-256 为 `3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba`。
3. 使用自有原生构建。模块固定引入 `com.alphacephei:vosk-android:0.3.75@aar` 和 `net.java.dev.jna:jna:5.18.1@aar`。保留应用的 ABI 设置，确保包含 `arm64-v8a`。检查交付包内该 ABI 的 `libvosk.so`、`libjnidispatch.so` 及模型文件。模块自带 R8 consumer rules。

首次加载在 `noBackupFilesDir/voice-offline/` 解包，约需 65.2 MiB 额外空间。模型缓存按文件校验 SHA-256，用进程内互斥和文件锁保护，校验后才将暂存目录改名发布。冷加载自动修复缺失或损坏的缓存。更换模型时需同步调整文件清单与摘要。

## JS 接口

```ts
import { requireNativeModule } from 'expo-modules-core';

const engine = requireNativeModule<{
  prepare(): Promise<void>;
  recognize(pcm: Uint8Array): Promise<string>;
  cancel(): Promise<void>;
  release(): Promise<void>;
}>('VoiceOfflineNative');
```

- `prepare()` 预热并复用模型。`recognize()` 也会按需加载。输入为单声道 16 kHz、PCM16LE 裸字节，最多 2,080,000 字节，不含 WAV 头。
- 每段独立创建识别器。按顺序取每次端点的完整结果及最后尾部，非空片段用一个空格连接，保留片段内分词。空输入、全零 PCM 或无识别文本返回空串。每次只接收一段，重入返回 `offline-busy`。
- `await engine.cancel()` 取消该实例尚未完成的预热和识别，保留已加载模型。被取消的 Promise 以 `cancelled` 拒绝。取消是协作式的，不能抢占正在执行的单次原生调用。等待取消完成再启动下一段，调用方也应检查本段是否仍有效。
- `await engine.release()` 取消任务并关闭模型，保留磁盘缓存，可再次使用。Expo 销毁时自动关闭并退出工作线程。
- 失败仅返回固定错误码。输入错误为 `offline-too-long` 或 `offline-invalid-pcm`。模型文件、私有存储和模型加载分别为 `offline-model-assets`、`offline-model-storage` 和 `offline-model-load`。其余错误为 `offline-native`、`offline-unavailable`、`offline-decode` 或 `offline-release`。解码失败整段拒绝，调用方不要自动改投其他服务。

## 验证

集成模型后可从隔离工程的 Android 目录运行 `./gradlew :voice-offline-native:testDebugUnitTest`。解包测试使用原模型，解码和并发测试用可控替身。真机验收还需在飞行模式下检查冷启动、静音、带停顿且末尾无停顿的普通话录音、取消后重试及释放后重新加载。
