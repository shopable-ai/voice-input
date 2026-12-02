# Voice Input Mobile R1.2 本地验收进度

2026-12-02（中国标准时间） · VOICE-INPUT-MOBILE-R1.2-LOCAL-BASELINE-ACCEPTANCE

继续入口为 [NEXT.md](../../NEXT.md)。

## Pixel 5 续测（2026-12-02）

**单段手机语音闭环已跑通，连续可用性待验收。** 用 Pixel 5 真实麦克风接收 Mac 扬声器播放的非敏感中文样音，在手机上查看字幕和终稿，点「采用原文并写入」，重启后读回正文。全部操作在隔离验收应用内完成，原应用及文稿保持原状。

| 环节 | 实测结果 |
| --- | --- |
| 录音与实时字幕 | Android 录音权限实际弹出并授予。手机通过 USB 回环连接真实 FunASR Paraformer 中文流式模型 v2.0.4。长样音录制时显示「今天我们测试手机语音输入请」，文稿保持空白。 |
| 终稿与降级 | 「你好，语音测试」的声学样音得到终稿「你好语音测试」。设备日志显示首条字幕 1823 ms，松手到终稿 878 ms，发送 75200 个采样。另一次出现终稿超时，文稿保持为空。 |
| 确认与强停恢复 | 含噪段的待确认结果在强停后恢复，放弃后未写稿。清晰段强停后仍可确认。确认一次后，冷启和重新安装同签名验收包均读回同一正文。原生 SQLite 核对原文和写入相同，`COMMITTED=1`，`SKIPPED=3`，待确认 0。 |

[录音中的实时字幕](android-native-followup/live-captions.png) · [确认前的终稿与空文稿](android-native-followup/confirmation.png) · [强停冷启后的已保存文稿](android-native-followup/reopened-draft.png)

- USB Pixel 5，Android 13。基线源码 `20079c9779b9d7c652fcb5001019bb590e02426e`，包 ID `com.shopable.voiceinput.mobile.acceptance`。内嵌正式入口并启用现有 USB ASR 开关的本地 APK SHA-256 为 `c7f65f6d23d776029fc8677744ec53b9d5e0f9a2fa54957f875c9ad22e86024c`。测试流量限 Mac 本机 USB 回环。
- 嵌入调试包的 LogBox 浮层一度遮挡确认点击。关闭浮层后按正常按钮确认，确认包只在临时入口尝试过滤环境告警，SHA-256 `0e12fa461fb83e652f9f8e68e7d768f0c4b9be1a8dae51283fcda05da12d4edf`。恢复原验收 APK 后再次冷启并读回。调试入口改动未进入应用源码。
- 待完成十段真人口述、不同格式及连续使用，复现并定位终稿超时，再验正式 WSS、真机触觉和手机到已授权电脑投递。

## 先前验收记录

## 设备、构建与测试记录

- 本地从参考提交 04323b31fbbb24f36b1f015c416cb51ab538d330 快进到 a8534f784a4018fc395c8936ed70f7570b7510f4。保留原有桌面、服务及原型并行修改。用于安装的 APK 来自同应用源码的 169563d6477672dac5592f1ed4057e2079a28382，后续提交只改验收文档。核对 CI 与本地手机、Android 和共享核心源码无差异。
- Node 24.14.0、npm 11.9.0、Node SQLite 3.51.2。四条命令均退出 0。npm ci 安装 456 个包，报告 3 项中危依赖告警。npm test 含 12 种手势、11 种格式、164 条 R2 断言、14 组 R2.1 实际 Node SQLite、26 组 R2.2 受控 HTTPS。npm run verify:legacy 共 48 个场景，npm run typecheck 通过。
- Android 平台有 ADB、JDK 17、SDK 37.0 / Build Tools 37.0.0 和 NDK 27.1。使用 GitHub Actions 46798849123 的 APK，压缩包按 GitHub artifact 元数据核对 SHA-256 为 6bcc14136de2b13acc0908d75ec72c95e2038dd171addc27aa2c3f7b869785c0。解包 app-debug.apk SHA-256 为 f28c86ca9909cf7fd7a52706fcfd064d0bdfc13269f0f274821ac15f0cd5dbc8。使用本机 Metro 8092，USB 反向映射设备 8081。另执行本机 Gradle :app:assembleDebug。C++ 阶段报 No space left on device，AAR 元数据检查另报 expo-log-box 的生成文件缺失。本机构建未出包，启动证据来自已校验的 CI APK。
- Xcode 26.6 已安装，本机没有已安装的 iOS Simulator runtime。上述 CI 的 iOS 编译成功，本轮实机运行只覆盖 Android。

| 阶段 | 实际观察 | 剩余验收 |
|---|---|---|
| T1 安装、启动 | USB Pixel 5 / Android 13 / arm64。adb install 返回 Success。am start -W 返回 Status: ok、COLD、TotalTime: 1461，确认 MainActivity 在前台。一次强停后再次冷启成功。独立观察到 ReactNativeJS Running main。 | iOS 实装，正式发布配置。 |
| T2 UI 与手势 | 上方白色文稿区，下方浅绿语音区和双环手柄，顶栏有本地文稿、全屏及设置。ADB 向下拖分隔线后命中区从 y=1090–1129 移到 y=1357–1396（1080×2340 设备像素），语音区随之缩小。全屏切换、设置弹窗打开和返回均实测。 | Ego 同尺寸对照、全部方向与距离档、手柄归中、真机震感、文稿工具效果。 |
| T3 真实 ASR | Mac 上的既有 SSH 回环 HTTP /recognize 对原项目样音返回 is_final: true 对应的完整中文「你好今天我们测试中文语音识别」。本机既有流式服务健康检查返回 online、paraformer-zh-streaming、v2.0.4。 | 现有 APK 要求已授权 HTTPS /recognize，部署自带本机 HTTP/WS。临时 HTTPS 回环桥只用 Mac 客户端完成样音验证。手机录音、授权、部分字幕、确认与十段口述均待测。 |
| T4 原生持久化 | 真机应用私有目录生成 voice-input-mobile-r1.sqlite、WAL、SHM。Node 磁盘测试已覆盖相同文字、回滚和进程强终止。 | 真机文稿写入、重复段、复制/编辑/清空、重启和强停后的原文对账。 |
| T5 独立接收器 | 原生 Go 二进制在 macOS 实际启动。process_smoke.py 7 项回环验证通过，涵盖 TLS 1.3、批准、收件、受控文稿原样写入、幂等、撤销与撤权。perf_smoke.py 100/100，p50 19.45ms、p95 25.11ms，零失败、重复和丢失。go test -race 14 项、go vet、VS Code 替身 4 项通过。 | 正式手机 App 电脑页只读取 IP。历史、发现、配对、选择、自动/手动投递及实际外部编辑器均未接通。 |

### 真机截图及日志摘录

截图从 ADB 直接采集，裁去系统通知栏。文稿截图取自分隔线操作后的界面。

- [Android 本地文稿和语音区](android-home.png)
- [Android 全屏语音区](android-fullscreen.png)
- [Android 设置](android-settings.png)

	host adb install: Performing Streamed Install / Success
	device am start -W: Status: ok / LaunchState: COLD / TotalTime: 1461
	ReactNativeJS I: Running "main" with {"rootTag":1,"initialProps":{},"fabric":true}

本次首个应用进程的 AndroidRuntime、ReactNative、ReactNativeJS、ExpoModulesCore 筛选未观察到 ERROR 或 FATAL。仅覆盖这一段启动窗口。

### 缺陷与未闭合项

- **R12-ASR-01，手机到既有识别服务缺可用路径。** 在真机设置查看 HTTPS /recognize，检查当前实际部署，HTTP 服务可从 SSH 回环调用，WS 服务在本机回环。预期手机可通过受信任和已授权的协议调用，录音中显示字幕。当前源为松手后 HTTPS 文件上传，未接入流式。没有提交应用修复。功能线复用现有实时服务，复测真麦克风与输出。项目样音转写只计服务连通性。
- **R12-RECEIVER-01，独立浏览器自测在绑定验证处中止。** 真实 macOS 接收器配对批准后，运行 tests/browser_smoke.py。预期脚本继续验证绑定状态，实测第 58 行 wait_for_function 受管理页 CSP 拒绝。独立 Chromium 探针还观察到 textarea 将 CRLF 规范化为 LF，后续严格 CRLF DOM 断言需要重新定位。服务端真实回环保留 CRLF。本轮未修改桌面测试，外部编辑器无通过记录。
- 当前没有正式应用代码改动。下一批真实复现后逐项记录修复文件、复测与回归。

## 评分

源码分来自三次独立只读审查，基线 a8534f7。运行分按各维度已实测环节给分，未实测环节记零证据分。运行分只覆盖手机，独立后端或接收器结果不计入手机链路分数。

| 维度 | 源码 /100 | 手机运行 /100 | 主要依据或缺口 |
|---|---:|---:|---|
| 产品可用性 | 52 | 25 | 基础入口可用，真实语音和电脑闭环待测 |
| React Native 工程 | 82 | 35 | 实际 Fabric 启动和渲染，未覆盖异常和终态 |
| 原生平台与生命周期 | 64 | 40 | Android 安装冷启、强停后重新打开，音频释放和 iOS 未验 |
| 语音输入 | 74 | 0 | 当前手机无真录音与真实转写证据 |
| UI/UX 与盲操作 | 64 | 40 | 真机布局、分隔线、全屏与设置可操作，方向/近远和震感待验 |
| 数据可靠性 | 82 | 10 | 真机 SQLite 及 WAL 创建，文稿业务恢复待验 |
| 安全与隐私 | 66 | 15 | 真机默认授权关闭，真实传输、重定向与备份待验 |
| 测试覆盖 | 69 | 20 | 实机启动和部分 UI 有证据，剩余链路无设备回归 |
| 性能与实际输入效率 | 47 | 0 | 未测手机首字、终稿时延、盲操正确率和连续输入效率 |
| **算术平均** | **66.67** | **20.56** | **基础产品验收未通过。** |
