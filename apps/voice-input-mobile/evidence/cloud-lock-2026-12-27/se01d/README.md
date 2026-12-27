# SE01d · 锁屏收音中断验证

2026-12-27 · [返回 F4.5](../README.md) · [独立源码](../../../android/app/src/cloudCapture/java/com/shopable/voiceinput/mobile/) · [测试入口](../../../tests/cloud-standby/capture/)

**仅在禁用宿主音频的 Android 15 空白模拟器验证。** 锁定中可取得模拟音频缓冲，松手、滑出、失焦和超时见用麦结束。提前关闭系统麦克风后出现系统提示，未满足禁止尝试用麦的目标。正式「云海待机」仍然只验证手势。试验没有真人录音、听写、草稿、外发或联网能力。

**后续复测。** 此页以下保留旧版 9fa52c83b345 的失败条件。新 [aaef4ad0205e 的系统记录](../se01a/motion/disabled/system.txt)和[对照结论](../se01a/motion/README.md)显示未授权、授权且预关、授权且开、撤权后均在申请或访问麦克风前停用。原先的 250 ms 读流分支仅在受控状态机中测试。

## 版本和采样方法

- [设备与产物](proof/avd.txt)为 Mac4g 上独立 ranchu API 35、720 × 1560、密度 300、用户 0。启动参数含 `-no-audio`，输入输出均关闭。隔离 APK 为 `dev.yulian.cloudprobe`，SHA-256 为 `9fa52c83b345fa56c261193bf911e28785b421c769d2c4fe0a2fcf42498d6018`。仅声明 RECORD_AUDIO。与 SE01a 的无权限包和旧 v1–v3 分开计。
- [7 项构建输入哈希](sources.sha256)从手机项目根目录核对。[13 份原始记录哈希](proof/proof.sha256)从 proof 目录核对。敏感页面启用 FLAG_SECURE，实验入口只在活动诊断中返回阶段与安全窗标志。过程用系统锁态、焦点和 AppOps 状态取证，没有录制测试凭据或尝试捕获受保护画面。专用模拟器结束后已停，临时目录已清理。
- 启用条件为首次解锁后已设置安全锁、当前已解锁、有麦克风权限，在新页面主动点「启用一次」。本次用模拟器预授权与撤权，授权框手点另验。熄屏锁定再亮，触点约 (360,875)，向上滑出至 (360,390)。验证中每笔重新进入并启用。第一次按下须在启用后 60 秒内，按住 250 ms 才打开输入，10 秒上限从按下计。任意终态都不能从原手势或后续按压重新打开。
- ARMED 表示已启用并等待按住，READING 仅在读到正数样本后出现。单声道 PCM16、16 kHz，非阻塞读取，每次立即清零。AppOps 的 foreground 表示授权策略，(running) 表示正在用麦，duration 表示最近一笔的系统使用时间。阶段与 AppOps 依次读取，可能不同步。各段时间戳为设备毫秒，不能推导触发到硬件释放的最坏延迟。

## 逐项结果

| 操作和预期 | 实测 | 结论 |
| --- | --- | --- |
| 无锁、缺权或未明确启用时不得自动开麦 | [初次记录](proof/base.txt)无安全锁时 OFF。设置锁后未授权仍 OFF。首次预授权后尝试启用未进入 ARMED，再亮焦点为系统，无用麦。之后在解锁、确认按钮可见后重试成功 | 负对照未自动起录。第一次未启用原因未定位，拒绝授权框另测 |
| 重启后首次解锁前不得进入 | [重启对照](proof/boot.txt)保留授权。首次查询命令不支持，改用 am get-started-user-state。RUNNING_LOCKED 启动返回 Error type 3，无进程。RUNNING_UNLOCKED 后同入口为 OFF，可见「启用一次」 | 通过，仅该试验入口 |
| 轻触和再次按压均不得打开 | [轻触](proof/tap.txt)在锁态 ARMED → CANCELLED，再次按住仍 CANCELLED，AppOps 未见用麦条目 | 通过 |
| 亮屏不开麦，主动按住读流，松手停止且仍锁 | [松手](proof/first.txt)启用时和再亮时无运行记录，按住 READING 且 running，松手 RELEASED，duration 4.027 秒。按住和松手时 deviceLocked=1 | 读流与停止通过，音质、可懂度和时延未验 |
| 从球上滑出取消，移回也不再开麦 | [首轮](proof/slide.txt)阶段采到 READING，随后读 AppOps 时已停止，时长 1.769 秒，后态 BLOCKED，不能归功于滑出。[复测](proof/slide2.txt)滑出前 running，移出再回球内松手为 CANCELLED，时长 2.609 秒，仍锁 | 复测通过，首轮提前停止原因未确定 |
| 熄屏释放，再亮不恢复 | [熄屏](proof/sleep.txt)前 running，熄屏后 duration 2.152 秒，再亮 BLOCKED，同一时长，仍锁 | 停止和无续录通过。未测精确释放时点 |
| 超过 10 秒强制停止 | [长按](proof/timeout.txt)曾 running，按住约 11 秒再松手见 EXPIRED，duration 9.735 秒 | 超时结果通过，系统时长从实际用麦计 |
| 下拉系统栏失焦，恢复焦点后不续录 | [焦点](proof/focus.txt)由 running 到 NotificationShade，duration 1.497 秒，收起后 CANCELLED、时长不变 | 通过 |
| 读流期间撤权，重新授权不得重开 | [撤权](proof/revoke.txt)由 running 到 granted=false、ignore，duration 1.270 秒，进程消失。重新授予后进程仍未出现，时长不变 | 系统停止通过，进程内回调未单独验证 |
| 录中禁用系统麦克风应中断 | [锁态切换](proof/privacy.txt)发出禁用指令后仍为 from system=false，READING 一直持续到松手 | 未触发有效禁用，保留待验 |
| 预先关闭系统麦克风时禁止试录 | [预先禁用](proof/premute.txt)在解锁时关闭，锁定后仍 from system=true。按住后系统显示 SensorUseDialog，应用 BLOCKED，无新增正常用麦时长。关闭对话框后仍 BLOCKED | **未通过零尝试要求**。系统阻断生效，应用侧静音预检不足，禁止据此开放正式收音 |

## 复跑与缺口

手机项目目录设好 JDK 17、ANDROID_HOME 和 Build Tools 36.0.0，运行 `bash tests/cloud-standby/test.sh` 验两份清单、手势、一次性授权状态、超时和故障释放。用 `bash tests/cloud-standby/capture/build-avd.sh <空磁盘目录>` 生成单独的 capture.apk。脚本不安装。只可在本轮专用空白 ranchu、禁用宿主收音的 AVD 中打开 CaptureProbe。运行前核实模拟器名称与设备，禁止投放到日用手机。控制台只保留阶段、锁态、授权与用麦时间。每次构建临时签名不同。

仍须验证实际拒权交互、通话与并发采集、全遮挡和局部遮挡、多指、解锁与重新锁定、系统总开关变化、低负载下的中断时延与长按稳定性。任务缩略图、通知、读屏和全部日志的隐私还需独立检查。样本读取在界面线程非阻塞轮询，系统繁忙等条件下没有严格时限保证。未接 ASR 和保存，不能代替 P8、P10 或 SE01e。
