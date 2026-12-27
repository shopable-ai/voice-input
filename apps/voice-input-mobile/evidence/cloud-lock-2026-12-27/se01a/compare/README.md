# SE01a · 亮屏、按球与上滑进入手机（2026-12-27）

[从真锁熄屏到取消验证 · 20 秒](wake.mp4) · [按住时熄屏后再亮 · 8 秒](again.mp4) · [返回 F4.5 证据索引](../../README.md)

**只有熄屏前云海已在前台时，两次亮屏都能直接按球。** 两次均有系统过渡。桌面、设置、模拟回收三组均停在大时钟。上滑可交给 Android 验证，取消回锁定云海，验证成功回桌面。本批仅验证隔离模拟器的无麦手势页，按住高亮不能用于录音。

## 构建与核验范围

- [设备和事件](events.txt)记录 Android 15 / API 35，ranchu AVD，720 × 1560，密度 300，用户 0，包名 `com.shopable.voiceinput.mobile`，`POST_NOTIFICATION: ignore`。安全锁已启用。各次熄屏采样均为 `Asleep`、`SCREEN_STATE_OFF`、`secure=true`、`deviceLocked=1`、`trusted=0`。
- [安装结果](log.txt)为成功。事件首行登记的隔离 APK SHA-256 为 `b32aa374ea623e4b91e07dfbc6c54ed7f628dca549ba207c7dc9a08f4f9994a1`。目录未留 APK，未重算包哈希。[源文件清单](sources.sha256)在 [android/app/src/main](../../../../android/app/src/main/) 逐项复算，核验时清单、4 个 Java 文件和 5 项资源共 **10/10** 匹配。
- [隔离构建脚本](../../../../tests/cloud-standby/build-avd.sh)只抽取快捷按钮与云海专页的组件声明，未带入主应用权限。[清单](../../../../android/app/src/main/AndroidManifest.xml)中专页声明 `showWhenLocked=true`、`exported=false`。该轮禁用宿主收音，页面写明「仅手势体验 · 不开麦」。完整 App、真机和真人语音另验。

## 亮屏直达与首帧

依[验收条件](../../../../../../docs/voice-input-ui-acceptance.md#云海亮屏与系统验证)，从锁定熄屏发出唤醒指令，预期仍锁定且无需点击、下拉或验证即可按球。每次亮屏只计一次。录像从黑屏开始，表内时间按各自 **WebM 原片**的视频帧显示时间戳计算，单位为秒，起点是片头。

| 熄屏前状态与录像 | 首个可见画面 → 首个完整页面 | 看到按住反馈或实际去向 | 零点击可按 / 尝试 |
| --- | --- | --- | --- |
| 云海前台，进程 7685，[首次亮屏](wake.mp4) · [事件](events.txt) | 1.685 [黑底状态栏](first-1.png) → 1.812 [云海](first-2.png)，过渡约 127 ms | 2.611 [高亮](held.png)，距云海出现 0.799 秒 | 1/1 通过 |
| 云海前台，进程 8613，按住中熄屏后[再亮](again.mp4) · [事件](extra.txt) | 1.792 灰底导航条 → 1.852 黑底状态栏 → 1.977 [云海待按](again.jpg)，过渡约 185 ms | 2.963 高亮，距云海出现 0.986 秒。4.339 [已松手](again.png) | 1/1 通过 |
| [桌面](desktop.mp4)，进程 7685 · [对照](controls.txt) | 1.540 灰底导航条 → 黑屏 → 1.717 [系统大时钟](desktop.png) | 直到片尾仍是锁屏，解锁后焦点回桌面 | 0/1 未通过 |
| [系统设置](settings.mp4)，进程 7685 · [对照](controls.txt) | 1.542 灰底导航条 → 黑屏 → 1.720 [系统大时钟](settings.png) | 直到片尾仍是锁屏，解锁后焦点回设置 | 0/1 未通过 |
| 桌面，[模拟回收](reclaimed.mp4) · [对照](controls.txt) | 1.800 首个可见画面即[系统大时钟](reclaimed.png) | 直到片尾仍是锁屏，之后手动打开快速设置 | 0/1 未通过 |

云海前台 **2/2** 零点击，首个可见画面直接是云海的次数为 **0/2**。这两段均未见系统大时钟。五段合计零点击 **2/5**、零过渡直达 **0/5**，只反映上述样本。回收组 `reclaimed-ready` 记录 `no-app-process`，`reclaimed-asleep` 已有进程 8613，亮屏时仍在。未覆盖自然回收或全程无进程。

[首次唤醒事件](events.txt)中，指令发出后 693 ms 请求触摸，1,235 ms 记录 `touch delivered`。日志中的命令时间与片头没有共用零点。高亮只说明该次按住已有可见反馈，未测最早可按阈值。

## 备用入口、手势与解锁

快捷按钮已在快速设置首屏。锁态下从屏幕顶部下拉一次、点「云海待机」一次，共 **2 个额外动作**，之后才按球。锁态进入 **2/2**，单列为备用。两次入口有前后原图和状态采样，未录下拉全过程。通知入口沿用[旧实验](../../README.md)，本批未点通知。

| 操作与预期 | 原图、录像节点和状态读回 | 结论 |
| --- | --- | --- |
| 首次下拉点按钮，进入时仍锁定 | [菜单](menu.png) → [已锁定云海](result.png) → [按球松手](tile-released.png)。[安装与首次进入](log.txt)的 `from-tile` 焦点为 CloudStandbyActivity，`deviceLocked=1` | 备用通过 |
| 模拟回收组从锁屏再点按钮，进入时仍锁定 | [下拉](shade.png) → [再次进入](reentered.png)。[对照](controls.txt)的 `shade → reentered` 焦点从 NotificationShade 转到专页，锁定值一直为 1 | 备用通过 |
| 球内按住、松手，保持锁定 | [主录像](wake.mp4)中[按住](held.png)后，原片 6.039 显示[已松手](released.png)。[事件](events.txt)的 `held / released` 均为锁定专页 | 通过 |
| 从球内向上滑出，只取消本次手势 | 原片 9.168 再次高亮，9.346 [已取消](slide.png)。[事件](events.txt)的 `slide` 仍为锁定专页，未转系统验证 | 通过 |
| 从下方空白处短滑，保持锁定 | [短滑后](short.png)仍显示「按住体验」。[补测](extra.txt)的 `short` 仍为锁定专页 | 结果通过，未留轨迹 |
| 从下方空白处完整上滑，交系统验证，取消应返回云海 | 原片 13.348 显示「向上滑动」，13.920 已见[系统 PIN 页](handoff.png)，输入框为空，保留 Emergency。17.081 [回云海](returned.png)显示「已取消验证」。[事件](events.txt)的 `system → cancelled` 焦点从系统回专页，均锁定 | 通过，主录像到此结束 |
| 再次上滑，通过验证后应解除锁定、退出专页并显示桌面 | [首次成功后](home.png)与[再亮后另一次成功](confirmed.png)均为桌面。[首次](events.txt)的 `reenter → unlock` 和[补测](extra.txt)的 `validation → confirmed` 均为 `deviceLocked=1 → 0`、`showing=true → false`，焦点为 Nexus Launcher。首次还记录桌面为 `topResumedActivity` | 两次解锁和去向通过。凭据输入未录，未保留完整任务栈，不能独立复核后台任务移除 |
| 持续按住超过 10 秒，预期取消 | [按住](timeout-start.png) → [已取消](timeout.png)，两图文件修改时间相隔 11 秒。[补测](extra.txt)的 `timeout` 仍锁定。[专页代码](../../../../android/app/src/main/java/com/shopable/voiceinput/mobile/CloudStandbyActivity.java)设定 10,000 ms | 取消结果符合预期。缺连续按压录像和触发时刻，10 秒精度待验 |
| 按住中熄屏，再亮时不自动恢复按住 | [熄屏前](interrupt.png)高亮。[补测](extra.txt)的 `interrupted` 为熄屏、焦点为空、仍锁定。[再亮录像](again.mp4)先显示「按住体验」，之后重新按球才高亮，[松手后](again.png)仍锁定 | 手势复位通过。录像从熄屏后开始，无法量出中断响应时间 |

静态截图和录屏未显示手指坐标。首轮成功后再锁的桌面对照见[状态记录](controls.txt)。未添加按钮、首次解锁前、无安全锁、提前信任或生物识别解锁、遮挡、多指、最近任务缩略图等均不据此签核。麦克风释放、本地实时字幕和解锁后接续另验。

## 连续录像核验

| 片段 | MP4 播放版（秒） | WebM 原片（秒） | 两版各自视频帧数 | 抽帧预览 |
| --- | --- | --- | ---: | --- |
| 首次亮屏至取消验证 | [20.111](wake.mp4) | [20.137](continuous.webm) | 321 | [开头](first.jpg) |
| 中断后再亮至重新松手 | [7.944](again.mp4) | [7.957](again.webm) | 128 | [开头](again.jpg) |
| 桌面 | [4.416](desktop.mp4) | [4.435](desktop.webm) | 49 | [首屏](desktop.jpg) |
| 系统设置 | [4.416](settings.mp4) | [4.428](settings.webm) | 49 | [首屏](settings.jpg) |
| 模拟回收 | [4.500](reclaimed.mp4) | [4.512](reclaimed.webm) | 50 | [首屏](reclaimed.jpg) |

逐张复看本目录 22 张 PNG、5 张抽帧图，并核对录像关键画面。用 ffprobe 8.0.1 检查流、时长和逐帧时间戳，用 ffmpeg 8.0.1 全流解码到空输出。**10/10 个文件均可解码至末尾**，视频均为 720 × 1560，显示时间戳严格递增。每组原片和播放版帧数一致，逐帧缩小到 72 × 156 对照灰度画面，顺序一致，对应时间戳最大相差约 41 ms。MP4 为 H.264，无音轨。WebM 为 VP9，含模拟器 Vorbis 音轨，不能据此推断应用收音。

初次按默认输出时基检查 `continuous.webm` 时，空输出报告两处重复 DTS。用 `-fps_mode passthrough -enc_time_base:v 1:1000` 保留毫秒精度复核，全部音视频流解码无报错，原文件未改动。

## 历史对照

- 更早试版（交接记录 `f1c8c2d2`）[按钮不可用](../old-tile.png)，[点后仍在菜单](../old-after.png)。本目录无该版完整包哈希记录。
- [旧版 `45b9a9cf`](../final/build.txt)位于 `final/`。锁屏点按钮先见[系统验证](../final/locktile.png)，[验证后](../final/post-tile-verify.png)才进入未锁定云海，[日志](../final/extra.txt)记录锁定值从 1 变为 0。该版锁态备用失败。以上两版均未并入本批次数。
