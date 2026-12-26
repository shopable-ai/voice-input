# 手机能否一口气讲完，再分段识别？

2026 年 12 月 26 日 · [练习 PRD 第 1、3 节](../../voice-input-practice-prd.zh-CN.md)的技术依据。核对当前工作区源码、Android 与 Apple 原生文档，另用内存合成数据验证。未构建、安装、采音、访问用户文件或调用语音服务。[交付记录](../../voice-input-delivery-verification.zh-CN.md)中的配对、面板实收、光标直写及短句字幕仍分别计证，P1–P10、XF01–XF06、AR01–AR06、VP01–VP10 均无新增真机结论。

**手机具备前台长录的技术条件。现有听写入口不能保证跨过 60 秒继续录、保留全场并回听。** Android 已有独立采音线程和逐块写盘，iOS 有实时写缓存的接入点。计时器、单次识别容量、恢复清理各自生效。仅延长计时器仍可能在后续校验或清理时丢失长音频。

**建议先验证 Android 前台一次录完 → 停麦即可本机回听 → 按需分窗识别。** 用户在 01:00 不用碰屏幕。演讲、限时汇报和路演重视自然停顿与跨句衔接，最适合这个实验。逐句跟读、主动停下来查词仍保留松手续录。手头已有文件、需锁屏或边讲边切 App 时，优先验证单文件导入。普通听写照旧。

## 1. 当前手机入口会发生什么

[App.startVoice](../../../apps/voice-input-mobile/src/App.tsx#L1134) 先检查输入去向及识别条件，再进 [createVoiceController](../../../apps/voice-input-mobile/src/voiceRuntime.ts#L51)。只有 Android 具备 `androidPcm`、启用恢复、在线流式、未传 `preview` 回调时，才走恢复分支。这里的 `preview` 包括[固定接收框待确认预览](../../../apps/voice-input-mobile/src/App.tsx#L1265)。看到实时字幕不代表使用了恢复分支。

| 路径 | 采样与储存 | 到限或失去前台 |
| --- | --- | --- |
| Android 本机普通话、HTTPS 整段、其他普通原生路径（含 iOS） | [useVoiceStream](../../../apps/voice-input-mobile/src/voiceRuntime.ts#L40) 请求 16 kHz、单声道、16 位。[WavDriver.start](../../../apps/voice-input-mobile/src/capture.ts#L48) 先起流再录到 cache。流式读 PCM 文件，整段写 WAV。[stop / waitForTail](../../../apps/voice-input-mobile/src/capture.ts#L93) 保存前最多等 350 ms 观察尾部增长。[cleanup](../../../apps/voice-input-mobile/src/capture.ts#L143) 在流停止后尝试删缓存。 | [LocalVoiceController.startCapture / finishCapture](../../../apps/voice-input-mobile/src/controller.ts#L178) 从启动确认附近计 60 s，[超时取消，松手另查单调时钟](../../../apps/voice-input-mobile/src/controller.ts#L224)。掉流或普通流式识别中断也会取消。成功保留文字，未见可回听整场的入口。 |
| Android 在线可恢复流式 | [AndroidRecoveryController.start](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L169) 开原生采集，[openLive](../../../apps/voice-input-mobile/src/androidPcm.ts#L117) 读已写入的前缀。初连失败可提前结束并尝试保存。若已连接再断流，记录失败原因，采集可继续到松手或到限，直连另提示仍在录音。 | [60 s 定时](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L212) 和 [suspendCapture](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L265) 都可触发中断。[seal](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L294) 对有效音频标失败、部分，缺有效音频仅记原因。未走正常定稿。 |
| 手机及平板浏览器的项目 Web 端 | [Web 入口](../../../apps/voice-input-mobile/src/voiceRuntime.web.ts#L39) 用普通控制器。[BrowserPcmCapture](../../../apps/voice-input-mobile/src/browserCapture.ts#L32) 以 AudioWorklet 收 PCM，预分配 2,080,000 B（65 s），溢出中断。停录最多等 500 ms 排空，整段拼 WAV Blob，[清理时置零](../../../apps/voice-input-mobile/src/browserCapture.ts#L184)。未见原音持久化。 | 仍按 60 s 取消。窗口失焦或 pagehide 会取消，[指针交互](../../../apps/voice-input-mobile/src/webPointer.ts#L64) 还处理页面隐藏。[能量检测](../../../apps/voice-input-mobile/src/browserPcmActivity.ts#L17) 用于过滤安静片段，无按停顿续期的录音计时器。 |

[AppState 非 active](../../../apps/voice-input-mobile/src/App.tsx#L640) 触发 Android 恢复中断并取消普通采集，其他路径走 [cancelPointer](../../../apps/voice-input-mobile/src/App.tsx#L947)。[项目配置](../../../apps/voice-input-mobile/app.json#L23) 声明支持平板，关闭后台录音。[Android 主清单](../../../apps/voice-input-mobile/android/app/src/main/AndroidManifest.xml#L6) 有麦克风权限，[iOS 使用说明](../../../apps/voice-input-mobile/ios/VoiceInput/Info.plist#L51) 有麦克风用途。未见项目专用后台麦克风服务或 iOS 后台音频配置。切后台、锁屏后的连续性均未获真机证明。

## 2. 最有价值的复用点和容易误判的限制

### Android 采集和失败恢复

1. [VoiceRecordingNativeModule.start](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt#L117) 检查前台、权限和空间。[createRecorder](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt#L373) 选择 MIC、16 kHz 单声道 PCM16，请求的设备缓冲至少 16,000 B。[PcmCapture.recordUntilStop / readOnce](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt#L300) 在独立线程循环，复用 [640 个样本的数组](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt#L249)，每次非阻塞读取后先追加到文件再通知。未见按总秒数或人声静默停录。连续 2 s **读不到数据**可中断，持续收到静音样本仍是有效读取。另查权限、可用空间和 Android 10 起的系统静音状态，后台或销毁[主动请求停止](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt#L62)。正常停止只[排空最多一个缓冲](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/PcmDrain.kt#L5)，需另验首尾。
2. [PcmStore.checkSpace](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/PcmStore.kt#L51) 启动检查 64 MiB 保留量加 1,920,000 B（60 s 预算），运行中检查 64 MiB。该预算只用于空间检查。`noBackupFilesDir/voice-input-pcm` 中的 `.part` 逐块增长。约每 500 ms 尝试[同步文件、记录字节数和摘要](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/PcmStore.kt#L199)，结束改名为 `.pcm`。[inspect](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/PcmStore.kt#L136) 只恢复可校验的前缀。摘要无法复制时会重新读整个前缀。同步和重读占用采集线程，长录时须测写盘阻塞、漏采和耗电。校验通过只证明已写入部分一致。
3. [valid](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L57) 要求 640 至 2,080,000 B、偶数字节和有效的摘要格式。[队列限制](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L15)为待处理最多 24 条、32 MiB（新开一条按 65 s 预留）。超过 65 s 即使已落盘，也可能被判缺失，随后[清理](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L510)。有效失败录音[封存起 24 小时](../../../apps/voice-input-mobile/src/androidRecordingStore.ts#L77)，重试不续期，须匹配原授权与处理方。[设置 → 语音服务](../../../apps/voice-input-mobile/src/PendingRecordings.tsx#L57) 提供重试和丢弃。[replay](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L391) 把 PCM 重新送给识别器，没有用户试听功能。成功提交后[请求删音频](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L585)。

**练习应使用独立目录。** [restore](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L607) 会枚举原生 [PcmStore.ids](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/PcmStore.kt#L186)，清理听写表未认领的文件。把练习放到同一目录只换 ID 前缀，冷启动仍可能误删。练习需独立存储与索引，不能借用听写失败队列。

### 时间、单次识别与本机模型

| 环节 | 当前约束和后果 |
| --- | --- |
| 开录前与连接 | 在线入口的 [prepareVoiceAsr](../../../apps/voice-input-mobile/src/asrReadiness.ts#L7) 有 [3 s 预检](../../../apps/voice-input-mobile/src/App.tsx#L1178)，批量探测或预建连接失败可阻止开录。[普通 WSS](../../../apps/voice-input-mobile/src/streamingAsr.ts#L43) 与[直连](../../../apps/voice-input-mobile/src/xfyunStream.ts#L112) 另设 5 s 连接保护，可复用预建连接，不能相加推算采音时长。[Android 直连传输](../../../apps/voice-input-mobile/modules/voice-text-native/android/src/main/java/expo/modules/voicetext/VoiceXfyunNativeModule.kt#L63) 还配置连接 4 s、调用和写入各 5 s、心跳 15 s。 |
| 停录收尾 | [普通 complete](../../../apps/voice-input-mobile/src/controller.ts#L268) 等停录确认后给终稿 8 s，包含文件检查和解码或请求。[恢复 seal](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L294) 进入封存时起算 8 s，含停录和封存。[手动重试](../../../apps/voice-input-mobile/src/androidRecoveryController.ts#L350) 共用检查与终稿预算，直连另加 5 s 和至多 60 s 的音频时长，按接近实时的节奏发送。 |
| 整段 WAV | [batchFrames](../../../apps/voice-input-mobile/src/capture.ts#L133) 读整文件。[recognizeWav / validateWav](../../../apps/voice-input-mobile/src/asr.ts#L24) 分别检查 100–4,000,000 B 和 PCM16 单声道 16 kHz 的 320–1,040,000 帧。本机路径还会整块取数据。HTTP 路由在停录后提交，具体服务端上限未知。 |
| Android 本机普通话 | [Android 入口](../../../apps/voice-input-mobile/src/App.tsx#L1041) 选中并加载模型才可离线识别。[OfflinePreview.pump](../../../apps/voice-input-mobile/src/offlinePreview.ts#L130) 步长至少 0.5 s、最近最多 3 s，忙时跳过。[OfflineFinal.advance / finish](../../../apps/voice-input-mobile/src/offlinePreview.ts#L32) 约在 7–11 s 找低能量边界预解码，仍保留音频块、对照完整 WAV，失败可回退全段。[普通控制器](../../../apps/voice-input-mobile/src/controller.ts#L285)另拒绝超过 960,000 个样本。[OfflineWorker.submit](../../../apps/voice-input-mobile/modules/voice-offline-native/android/src/main/java/expo/modules/voiceoffline/OfflineWorker.kt#L23) 一次只接一个识别任务，单次最多 65 s。[离线模型模块](../../../apps/voice-input-mobile/modules/voice-offline-native/expo-module.config.json)仅注册 Android。已有分块优化尚不能处理任意长录音。 |
| 流式单请求 | [streamVoiceAsr](../../../apps/voice-input-mobile/src/onlineAsr.ts#L14) 分流。[通用适配](../../../apps/voice-input-mobile/src/streamingAsr.ts#L1) 标准帧 1,920 B（60 ms），通常限 65 s，识别为 04 讯飞网关时限 60 s。[讯飞直连](../../../apps/voice-input-mobile/src/xfyunStream.ts#L95) 标准帧 1,280 B（40 ms），[上限](../../../apps/voice-input-mobile/src/xfyunStream.ts#L4) 1,920,000 B。`bos/eos` 参数不会给采集续期。项目流式路径限制中文。其他实际服务时限按[专项对照](../../voice-input-practice-prd.zh-CN.md#1-现状与边界)逐项核实。 |

## 3. 原生 API 能支持哪些设计

下表是官方 API 能力，核对日期为 2026 年 12 月 26 日。所查录音 API 没有给出跨机型保证的最长时长。前台录多久仍取决于空间、权限、系统中断和持续写盘能力。即使采集完全离线，转写、音频分析和语言支持仍要逐项验证。

| 用途 | Android 手机和平板 | iPhone 和 iPad |
| --- | --- | --- |
| 应用自建连续录音 | [AudioRecord](https://developer.android.com/reference/android/media/AudioRecord) 允许开录、连续读取、主动停止。应用须及时取走缓冲并自行写文件，需要 `RECORD_AUDIO`。可试 [getTimestamp（API 24 起）](https://developer.android.com/reference/android/media/AudioRecord#getTimestamp%28android.media.AudioTimestamp,%20int%29) 核对帧位置与单调时间。每次重新启动录音计数归零，时间戳不可用时保留未知间隙。 | [AVAudioRecorder](https://developer.apple.com/documentation/avfaudio/avaudiorecorder) 可写指定文件，[record()](https://developer.apple.com/documentation/avfaudio/avaudiorecorder/record%28%29) 可录到用户主动 [stop() 关文件](https://developer.apple.com/documentation/avfaudio/avaudiorecorder/stop%28%29)。配置音频会话、麦克风用途并取得录音许可。iOS 17 起可用 [AVAudioApplication](https://developer.apple.com/documentation/avfaudio/avaudioapplication/requestrecordpermission%28completionhandler%3A%29)。[项目最低部署目标 16.4](../../../apps/voice-input-mobile/ios/VoiceInput.xcodeproj/project.pbxproj#L289) 还需考虑[旧许可接口](https://developer.apple.com/documentation/avfaudio/avaudiosession/requestrecordpermission%28_%3A%29)。停录后可用 [AVAudioFile](https://developer.apple.com/documentation/avfaudio/avaudiofile) 分段读帧。 |
| 后台、锁屏和抢占 | [Android 9 起](https://developer.android.com/media/platform/sharing-audio-input) 既无前台界面也无前台服务时可能只收到静音。若以后要后台持续采集，须遵循[前台服务声明](https://developer.android.com/develop/background-work/services/fgs/declare)和[麦克风类型限制](https://developer.android.com/develop/background-work/services/fgs/service-types#microphone)。面向 Android 14+ 声明 `microphone`、`FOREGROUND_SERVICE` 和 `FOREGROUND_SERVICE_MICROPHONE`，有使用期间的麦克风授权，在可见时由用户[启动并提供通知](https://developer.android.com/develop/background-work/services/fgs/launch)。一般不能从后台新开。 | [录音会话类别](https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/record) 说明切后台或锁屏继续采集需配置 `UIBackgroundModes` 的 `audio`。仅录音类别会抑制输出，回听需调整会话。仍须处理[系统中断](https://developer.apple.com/documentation/avfaudio/avaudiosession/interruptionnotification)和[音频路由变化](https://developer.apple.com/documentation/avfaudio/avaudiosession/routechangenotification)。 |
| 用户选一份已有音频 | [GetContent](https://developer.android.com/reference/androidx/activity/result/contract/ActivityResultContracts.GetContent) 传 `audio/*`，取得单个 `content://` URI，用 `ContentResolver.openInputStream` 按流读取。也可用 [ACTION_OPEN_DOCUMENT](https://developer.android.com/training/data-storage/shared/documents-files) 和 `CATEGORY_OPENABLE`。不选目录、不申请整库权限，默认不持久化外部授权。 | [UIDocumentPickerViewController（iOS 14 起）](https://developer.apple.com/documentation/uikit/uidocumentpickerviewcontroller/init%28foropeningcontenttypes%3Aascopy%3A%29) 设 `forOpeningContentTypes: [.audio], asCopy: true`，设 [allowsMultipleSelection 为 false](https://developer.apple.com/documentation/uikit/uidocumentpickerviewcontroller/allowsmultipleselection)。[UTType.audio](https://developer.apple.com/documentation/uniformtypeidentifiers/uttype-swift.struct/audio) 只是类型过滤，需验证文件实际能否解码。 |

**项目仍缺导入链路。** 检查 [src](../../../apps/voice-input-mobile/src/)、[自有模块](../../../apps/voice-input-mobile/modules/)、原生入口和[依赖](../../../apps/voice-input-mobile/package.json#L31)，未见把用户选择的长音频接入解码、复盘和导出的流程。现有录音 URI 由应用自己产生。文件导入无需开麦，选择文件不授予上传权。优先从已在设备上的授权单文件读入。云盘提供方可能需要下载，离线不可读时提示先备好本机副本。按实际大小和解码预算限流，先测 WAV PCM16，再测 M4A/AAC、不同声道与采样率。无法解码、来源有访问限制或授权不足就停止，清除临时副本，保留原件。导入只能确认可解码的播放时长，原场暂停、剪辑和真实墙钟历时未知。

## 4. 最少改造和取舍（规划）

1. **练习单独拥有麦克风。** 由用户选按住分段或点按连续。与听写互斥，录音无需在线预检和配对，不写听写文稿、不投递电脑。先在 Android 复用采集循环及检查点机制，使用独立目录、索引、容量检查与清理规则。iOS 先验证现有流写文件，若无法可靠封存，再试原生录音后读文件。本次建议仅试前台。点停止、按住模式松手、来电、切后台或撤麦权限时关麦，标最后可核实的样本和中断原因。用户明确续录才开新段。默认只留本次，明确保存后才持久保留，放弃或退出未保存时清理，冷启动按练习自己的策略处理残留。
2. **先听，再等文字。** 录制文件或导入文件保留原采样率、通道和解码位置，识别所需 16 kHz 单声道另做映射。自录时记下首个样本对应的单调时刻，录到时长按已验证样本并集计算。能量低、系统禁音、未录和用户暂停分别记录。原音可独立定位、循环回听。没有可信对齐则只定位到片段，缺原音时不评停顿、语调或发音，缺字不推断读错。分窗不决定评分时长。
3. **给识别器有限范围的只读输入。** 先在停录后顺序处理，避免网络或模型拖慢采集。[PcmReader.frame](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt#L196) 目前从文件头顺序读，[openReader](../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt#L171) 对封存音频要求字节数匹配整份检查点。增加按样本范围读取，或顺序读加有限重叠缓存。每窗按授权范围和服务限制截取，重叠与尾帧计入上限。一个窗口对应一次请求，本机普通话先串行，未支持的语言仍可录、听、自评。云端另授权，离线或断流只标该窗未转写，复网不自动补发。若试实时字幕，识别跟不上先暂停字幕并记录缺口，不能停采或无限积压。
4. **重试不改变原音。** 按轮次、来源、样本起止、配置版本和尝试 ID 绑定结果，拒绝迟到旧尝试、缺尾或重复终稿。仅在时间和词证据一致时合并重叠文本，无法判定时保留两侧候选并提供跨界回听。传输覆盖完整也可能漏词。反馈附时间、原句及可用材料位置，修改目标另起一轮。导出文本或原音分别授权，删除练习清理派生物和待处理任务，不删外部原件。

**合成对照。** 另取 132 s 连续样本，与旧预览的 126 s 自然历时分开计。按每 45 s 主动停一次的对照方案，段间需要 2 次停和 2 次续，间隙未录。连续采集段间操作为零，若原音无缺失，可回听 00:59–01:01 以及切窗处的完整停顿。16 kHz PCM16 单声道每秒 32,000 B，132 s 占 4,224,000 B，10 分钟占 19.2 MB，另计原件、临时转换及磁盘余量。10 分钟是压力测试点，发布上限待定。

| 识别输入（秒，左闭右开） | 样本数 | 如何处理 |
| --- | ---: | --- |
| A `[0, 45)` | 720,000 | 原音从 0 起连续，末秒也供下一窗使用 |
| B `[44, 89)` | 720,000 | 重叠 1 s。首次模拟终稿少覆盖一个样本，拒收，另起 B2 重试同一范围 |
| C `[88, 132)` | 704,000 | 重叠 1 s，保留短尾至末样本 |

三个有效请求的输入合计 134 s，去重后 132 s，即 2,112,000 样本。若计入 B 首次完整输入则处理 179 s，音频轴仍是 132 s。实时节奏的服务若停录后串行重放可能让用户再等一场，先开放回听，另测首条反馈及全部转写耗时。

## 5. 已验证与下一次验证

在 `apps/voice-input-mobile` 用现有 Node 22.22.3 运行。仅使用模拟时钟、模拟采集与连接、进程内数据，未加载真实语音样本。

```sh
node --test --test-name-pattern='60-second recording watchdog|offline limit rejects|60 s limit interrupts|sealing the stopped PCM|background after release|disconnect during recording|an initial streaming connection timeout|space, microphone, revoke' tests/direct-voice.test.cjs tests/android-recovery/controller.cjs
node --experimental-strip-types --test tests/xfyun-direct.test.cjs
node --experimental-strip-types tests/streaming-asr.test.cjs
node tests/pcm-worklet.test.cjs
```

- [普通控制器](../../../apps/voice-input-mobile/tests/direct-voice.test.cjs#L619)和[恢复控制器](../../../apps/voice-input-mobile/tests/android-recovery/controller.cjs#L167)定向 **11/11** 通过。含超时取消与中断、离线多一个样本、初连失败、已连接后断流、后台、容量、过期及收尾截止。模拟时钟跨一分钟不等于采满一分钟。
- [直连](../../../apps/voice-input-mobile/tests/xfyun-direct.test.cjs#L295) **32/32** 通过，[流式适配](../../../apps/voice-input-mobile/tests/streaming-asr.test.cjs#L141) 和 [Web PCM](../../../apps/voice-input-mobile/tests/pcm-worklet.test.cjs#L8) 均通过。核对 60 s 的 960,000 个采样与超限处理、尾帧、终稿、取消及 Web 采样率转换。
- 下方一次性实验调用现有 [streamAsr](../../../apps/voice-input-mobile/src/streamingAsr.ts#L12)，启用 04 的 60 s 约束。单次读取 132 s 时，模拟连接先收到 60 s 数据才报超限。必须在读取前限定窗口和授权范围。分窗时 B 首次回执因缺一个样本被拒绝，重试后重组结果与输入逐字节相同。输出 `samples 720000 720000 704000 unique 2112000`。切窗和重试由实验脚本提供，未验证真实采集、服务、词对齐或回听。

<details>
<summary>复跑 132 秒实验（同目录，纯内存模拟）</summary>

```sh
node --experimental-strip-types --input-type=commonjs <<'NODE'
const check=require('node:assert/strict'), {streamAsr}=require('./src/streamingAsr.ts');
const rate=32000, src=Buffer.alloc(132*rate);
for(let i=0;i<src.length;i+=2) src.writeUInt16LE((i/2)%65521,i);
global.WebSocket=class {static OPEN=1; constructor(){throw Error('network disabled')}};
async function run(id,a,b,miss=0){
  const pcm=src.subarray(a*rate,b*rate), frames=[];
  let pos=0, stops=0;
  const socket={readyState:1,close(){},send(x){if(typeof x!=='string') frames.push(x); else if(!JSON.parse(x).is_speaking) stops++}};
  const s=streamAsr('',id,(n,flush)=>{
    if(pos>=pcm.length||(!flush&&pos+n>pcm.length))return null;
    const start=pos; pos=Math.min(pos+n,pcm.length); return pcm.subarray(start,pos);
  },()=>{},()=>{},false,undefined,undefined,socket,true);
  await Promise.resolve(); s.end(pcm.length);
  if(id==='all') check.equal(Buffer.concat(frames).length,60*rate);
  socket.onmessage?.({data:JSON.stringify({mode:'online',wav_name:id,text:'ok',is_final:true,text_mode:'snapshot',through_samples:pcm.length/2-miss})});
  check.equal((await s.result).framesSent,pcm.length/2);check.equal(stops,1);
  const data=Buffer.concat(frames);check.deepEqual(data,pcm);return data;
}
(async()=>{
  await check.rejects(run('all',0,132),/stream-send-failed/);
  const a=await run('A',0,45);await check.rejects(run('B1',44,89,1),/stream-contract-mismatch/);
  const b=await run('B2',44,89), c=await run('C',88,132);
  const recovered=Buffer.concat([a,b.subarray(rate),c.subarray(rate)]);check.deepEqual(recovered,src);
  console.log('samples',a.length/2,b.length/2,c.length/2,'unique',recovered.length/2);
})().catch(e=>{console.error(e);process.exitCode=1});
NODE
```

</details>

**后续需独立授权的验证，均待验**

| 优先级 | 怎么验 | 什么结果会改变选择 |
| --- | --- | --- |
| 先验本机长录 | 同一 Android 手机前台断网，分别跑 59/60/61、132、600 s，另测平板与 iOS。标记首尾、跨窗词和长静音，核对样本、单调历时、首尾回听、缺口提示、峰值内存、写盘延迟、存储、温升与耗电。 | 漏采无提示、首尾损失、越界自动停录或资源不可接受，先保留手动续录和单文件导入。 |
| 再验恢复和隔离 | 模拟磁盘不足、进程终止、来电、后台、锁屏、撤权、模型忙及迟到终稿。验可恢复前缀、未知缺口、未保存清理、无误删听写或已保存练习、无自动开麦和外发。用授权本地文件测取消选择、损坏、仅在线可取和不同格式。 | 若反复切应用是核心场景，先扩导入兼容。只有导入仍妨碍任务，才单独评估后台录音。 |
| 最后验复盘价值 | 同稿同目标交叉比较手动、连续和导入，记录被迫停手次数、边界词遗漏、停顿误判、定位到原音的耗时和第二遍能否改对一处。 | 若连续录并未减少打断或改善可定位反馈，维持可选。若仅首条文字太迟，再试边录边做本机分窗。 |
