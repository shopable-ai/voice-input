# F4.5 云海亮屏与系统屏保 · 2026-12-27

**Pixel 5 原安装** [USB 盘点与指纹](se01a/pixel5-inventory.txt)。机主原系统 Android 13，用户 0，原包 0.1.20（20）指纹与本地同签归档一致。当前未设置安全锁，原包没有云海组件。未覆盖、未改设置、未采音，真机四种前态未测。

**SE01d 独立收音验证** [逐项记录与系统用麦对照](se01d/README.md)。仅空白模拟器，禁用宿主收音。锁定下主动按住可读缓冲，预先禁用系统麦克风时出现系统提示，尚未通过。下方 SE01a 的快捷按钮与专页仍为无麦体验。

## 新批 · 动态待机、通知、屏保与停止收音尝试

**[播放动态版连续录像](se01a/motion/motion.mp4)** · [超时及熄屏恢复](se01a/motion/interruption.mp4) · [锁屏与系统手势](se01a/motion/edges.mp4) · [报告和全部证据](se01a/motion/README.md)。2.20–16.30 秒之间能看到无人触摸时的自然运动。Android 15 AVD 动态无麦专页 6365a698e595 仅在云海前台时零点击按球 2/2，两次先有系统过渡。通知冷启与充电屏保来自单独静景探针。下方读流为历史结果，新 SE01d 在无法确认系统开关时一律停用，SE01e 只有隔离逻辑测试。

## SE01a · Android 15 隔离模拟器，手势版

**[播放从熄屏到取消验证的连续录像（20 秒）](se01a/compare/wake.mp4)** · [按住中熄屏后的再次亮屏（8 秒）](se01a/compare/again.mp4) · [逐项原图、时间、锁态和录像核验](se01a/compare/README.md)

熄屏前云海已经在前台时，亮屏后无需额外操作就能按球 **2/2**，两次都能看到短暂系统过渡。从[桌面](se01a/compare/desktop.mp4)、[系统设置](se01a/compare/settings.mp4)、[模拟进程回收](se01a/compare/reclaimed.mp4)亮屏各 **0/1**，均停在系统大时钟。备用入口须下拉一次、点一次[「云海待机」](se01a/compare/shade.png)，两次都能[在仍锁定时进入](se01a/compare/reentered.png)。

球内[松手](se01a/compare/released.png)、[滑出取消](se01a/compare/slide.png)均保持锁定。从下方空白处上滑进入[系统验证](se01a/compare/handoff.png)，[取消后回云海](se01a/compare/returned.png)。再次上滑并验证成功后[回到桌面](se01a/compare/home.png)，凭据输入未录。此批为 [`b32aa374` 隔离构建](se01a/compare/events.txt)，**仅手势体验，不开麦**。完整应用、机主原安装真机和真人实时速记另验。

## Android 16 原生实验 v1–v3 · 历史范围

**先看同一轮的两张原图**　[亮屏直接显示云海](v3/awake.png) → [仍锁定时按住](v3/held.png)。这次熄屏前云海已在前台。另一条路径的[大时钟与通知](v2/fromHome.png)需要先点「打开云海」，按主需求计为未直达。原生实验没有上滑请求解锁，也没有从熄屏开始的连续视频。另有[上滑交互示意](../../../../docs/voice-input-visual-design/cloudsea/lockscreen.html)，只演示手势。

[分析与下一步](../../../../docs/voice-input-lockscreen-feasibility.zh-CN.md#验收与下一步) · [原生实验源码](../../tests/lockscreen-probe/)。均为 Android 16 Google APIs Play Store arm64 模拟器，API 36.1，720 × 1600，三个临时环境，分别构建。系统锁启用，有预授权的用例另测撤权。禁用宿主机声音输入（`-no-audio`、`hw.audioInput=no`）。样本数是 AudioRecord 返回的单声道样本数。首读未被系统静音只能证明接口状态。没有采集真人声音、验证音质、识别、持久化或投递。每批分开判断，未安装到日用机。

## v3 · 直接亮屏与遮挡诊断

[日志](v3/third.txt) · 实验 APK SHA-256 `4a3720e3b53363d5e92e100d5bfbfb5ce8e6631ff63dea28a932fa1d4f8f3e53`

| 子项与预期 | 原图与实测 | 结论 |
| --- | --- | --- |
| SE01a · 云海在前台时熄屏再亮，零次点击可按住 | [亮屏](v3/awake.png) → [按住](v3/held.png) → [松手](v3/released.png)。15:44:43.603 获得焦点，45.557 按中，45.685 首读 1111，silenced=false。50.059 松手释放，共 70420。按下、首读和释放均为 secure、locked、keyguard 三项 true，期间无通知启动事件 | 该前置下界面与读流通过。无法证明第一帧无闪屏，未验上滑和解锁 |
| SE01a · 从语音球滑出取消 | [取消](v3/cancel.png) 对应 reason=slide，4450 样本 | 取消释放通过。与从底部上滑分开 |
| SE01a、b · 桌面退出后查看亮屏首界面，再看有无备用入口 | [第一次](v3/fromHome.png) 系统锁屏未见入口，日志无通知启动。[重发后再锁](v3/lockretry.png) 可见通知，未再点按 | 两次均未直达。备用入口可见性不稳定，v3 冷启待复验 |
| SE01c · 充电闲置后的互动屏保，验证能否在原处按住 | [进入](v3/voiceDream.png) → [按住](v3/voiceHold.png)。系统自然启动 VoiceDream，非预览。15:45:51.505 窗口收到 hit=true、flags=1。遮挡保护拒绝触摸，无 dream recording | 本环境互动失败，保护生效。遮挡来源待查，保留过滤 |

## v2 · 通知备用入口与中断

[日志](v2/second.txt) · 实验 APK SHA-256 `0878add8f53eebfeecbee58fafeae11ff1f3440bb4cff51f8baec05e27f0fab4`

| 子项与预期 | 原图与实测 | 结论 |
| --- | --- | --- |
| SE01b · 后台进程结束后点通知进入专页 | [系统锁屏](v2/fromHome.png) → [进入并按住](v2/notificationHeld.png)。新进程 5155 收到 action=cloud.notification，锁定，首读 silenced=false，松手释放 46543 样本 | 该次点按进入通过，需一步。亮屏直达未通过 |
| SE01d · 收音中熄屏，释放且不续录 | [下一次亮屏](v2/nextWake.png)。reason=interrupted，15337 样本，恢复焦点后无自动起录 | 该次通过，共用上条入口 |
| SE01d · 撤权后按住须拒绝 | [解锁后授权提示](v2/denied.png) 和 activity denied，未再起录 | 该次通过 |
| SE01c · 纯观赏无麦，互动试按 | [纯观赏](v2/pure.png) 触摸退出，无录音。[互动](v2/testing.png) 自然触发，三次试按均未记录开麦，回到锁屏 | 观赏分项通过。互动失败，下一版加诊断 |

## v1 · 系统屏保对照

[日志](v1/first.txt) · 实验 APK SHA-256 `5cb3dd85f4ae419d2e9b0c1f1afe0938ad8e8dc6ba06536e0222f51ffd5f47ca`

| 子项与预期 | 原图与实测 | 结论 |
| --- | --- | --- |
| SE01c · 选云海，接电闲置，纯观赏无麦 | 模拟交流供电、15 秒超时，0 lux 出现[系统低光时钟](v1/dream.png)，改 600 lux 后出现[纯云海](v1/bright.png)，有 dream-start，触摸退出未起录。v2 初设 600 lux 也见低光时钟 | 能触发，系统也可能选别的屏保。没有得出照度阈值，SE01 功耗和真机触发待验 |

## 复跑边界

以下步骤仅适用于 v1–v3 原生实验。SE01a 隔离手势版的构建范围与素材见[单独报告](se01a/compare/README.md)。

1. 在资源足够的闲置 Mac 上准备 JDK 17、Android SDK 36 / Build Tools 36.0.0 和 macOS sips。设好 JAVA_HOME 和 ANDROID_HOME，在 [实验目录](../../tests/lockscreen-probe/) 执行 `bash build.sh`。只生成 `build/probe.apk` 并验签。临时测试签名逐次变化，源码对应 v3，旧版仅留证据。
2. 只用独立空白 ranchu AVD。确认目标为该模拟器后装入实验包，使用测试锁和模拟信号，首次解锁后授予麦克风、通知权限。不要在日用手机安装此包。普通亮屏先开实验页再熄屏，等真锁定再亮，按球、松开、再按、滑出。另从桌面和回收后台进程后锁屏，先录首屏，再测通知。不要用启动命令代替亮屏。
3. 分别切到两个系统屏保并等接电闲置自然超时。对照系统实际服务、预览标记、锁定状态、遮挡和首读事件。复跑撤权与中断。保留脱敏截图和 CloudProbe、DreamController 筛选日志，清除临时镜像、密钥和安装包。真机走仓库原应用覆盖流程，单独判定。
