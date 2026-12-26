# VoiceOfflineNative

本地 Expo Android 模块。每次接收一段 PCM，在手机进程内解码。录音期间由 [OfflinePreview](../../src/offlinePreview.ts) 读取最近最多 3 秒的音频，新增至少 500 毫秒且模型空闲时才再次识别。一次只解码一个窗口。录音满 14 秒后，调度器可在两次预览之间另行识别互不重叠的连续区间。按每个区间的第 7–11 秒寻找低能量边界，尾部至少留 3 秒。停录时停止预览，等待当前调用结束。短段按完整 WAV 定稿。长段逐字节核对已处理的 PCM，再识别完整余段。缓存不符直接失败，预处理失败或余段无字需要独立整段重识别。全部调用共用一个工作线程，停录后的工作受原有 8 秒截止约束。重叠字幕不参与定稿。模块不请求权限，不联网，不写音频、原文或识别日志。录音权限、原录音的管理、文稿持久化及格式化由调用方负责。

## 识别模型和构建

应用通过 Expo 自动注册本模块。识别固定使用 SenseVoice Small 中文模式和 sherpa-onnx 1.12.20。随包资源包括 2024-07-17 的量化识别模型、词表和 Silero VAD 人声检测模型。人声检测只判断是否整段拒绝，保留录音首尾。手机不下载模型，不切换到远端服务。Android 构建者在移动项目中运行 `python3 scripts/prepare-android-mandarin.py` 获取并校验固定版本的公开构建输入。重复执行复用校验通过的文件。Gradle 在打包前校验原生库、模型和词表，签名前后使用原有 APK 检查工具复核内嵌资源。

模型安装到应用私有目录，首次使用需要约 230 MiB 空间。按文件校验 SHA-256，串行解包，原子改名。冷启重新校验，文件不齐或损坏时从随包副本恢复。识别器只在单个工作线程调用，取消后不得提交晚到结果。每段录音以 16 kHz 单声道 PCM16LE 输入。低能量或非语音段不保存文字。

- [识别引擎源码与许可](https://github.com/k2-fsa/sherpa-onnx/tree/v1.12.20) · [人声检测](https://github.com/snakers4/silero-vad) · [运行库](https://github.com/microsoft/onnxruntime)
- [模型来源](https://github.com/FunAudioLLM/SenseVoice) · [量化发行包](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) · [发行包所指的授权说明](https://github.com/modelscope/FunASR#license)

公开分发前需核对许可和第三方声明。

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
- 模型在同一工作线程复用，每段独立创建识别流。先确认人声片段中有持续的有效音量，再将原始整段交给解码器。环境中有旁人谈话时仍可能收进去。空输入、全零 PCM 或无识别文本返回空串。每次只接收一段，重入返回 `offline-busy`。
- `await engine.cancel()` 取消该实例尚未完成的预热和识别，保留已加载模型。被取消的 Promise 以 `cancelled` 拒绝。取消是协作式的，不能抢占正在执行的单次原生调用。等待取消完成再启动下一段，调用方也应检查本段是否仍有效。
- `await engine.release()` 取消任务并关闭模型，保留磁盘缓存，可再次使用。Expo 销毁时自动关闭并退出工作线程。
- 失败仅返回固定错误码。输入错误为 `offline-too-long` 或 `offline-invalid-pcm`。模型文件、私有存储和模型加载分别为 `offline-model-assets`、`offline-model-storage` 和 `offline-model-load`。其余错误为 `offline-native`、`offline-unavailable`、`offline-decode` 或 `offline-release`。解码失败整段拒绝，调用方不要自动改投其他服务。

## 验证

集成模型后可从手机工程的 Android 目录运行 `./gradlew :voice-offline-native:testDebugUnitTest`。解包测试使用原模型，解码和并发测试用可控替身。真机验收还需在飞行模式下检查冷启动、静音、带停顿且末尾无停顿的普通话录音、取消后重试及释放后重新加载。
