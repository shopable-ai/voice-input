# F4.5 云海亮屏直达与锁屏速记

2026-12-27 · 技术验证阶段 · [可操作的亮屏示意](../apps/prototype-preview/cloudsea/lockscreen.html) · [Android 模拟器原图与日志](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/README.md)

**手机亮起，第一眼就是云海。** 屏幕上可以有时间，语音球已经能按。想说话就按住，松手后仍锁定。想进手机就从下方空白区上滑，由系统完成解锁，回到本来要用的手机界面。进入云海前应当零点击，也无需预先点通知。机主开启一次后，尽量覆盖日常每次亮屏。只支持熄屏前主动留在云海时，要向用户说清这个条件。

## 应用入口和系统边界复核

[12 月 27 日动态实录、系统冲突与分区核对](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01a/motion/README.md) · [收音阻断](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01a/motion/disabled/system.txt)。**当前专页可体验按压和进入手机，不能开始听写。**

| 入口与起点 | 真实调用和限制 |
| --- | --- |
| 解锁首页，文字区轻点 | [App.tsx](../apps/voice-input-mobile/src/App.tsx) 的 tapLocalVoice 限本地文稿、本机普通话或已授权的讯飞直连，且空闲、能重录、无编辑、浮层、阻断或待处理结果。触发时重查去向及设置。本地文稿只指定保存去向，直连仍会向识别服务发送音频。 |
| 解锁首页，电脑文字区 | canTapToRecord 和 canUseFocusedShortcut 检查自动指向或选定电脑、接收能力、阻断与待查状态。未满 300 ms 且位移始终小于 12 个逻辑单位才算轻点。具备原字段能力时，竖直至少 60、横偏至多竖距 65% 可上滑撤销、下滑换行。另查原字段、写入范围与回执。 |
| 解锁首页，按住麦克风 | beginPointer 按下即请求起录，movePointer 和 releasePointer 调用[格式分类](../packages/voice-input-core/gesture.js)。上取消、左右切标题、下选换行，斜向有列表、待办、引用和加粗。可滑回普通文字。松手按最后格式收尾，预检中松手终止请求。阻断时只能练习或处理配置。短按松手不能保持录音。 |
| 解锁首页，免长按结束 | 录音中的「停止」经 accessibleActivate 调用 finish('plain')。预检或起录中为「取消本段」。多指、手势移交按取消处理。AppState 离开 active 挂起或取消，[Android 采集模块](../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt) 在 Activity 退后台或销毁请求停录。单独的 Android blur 回调只取消快捷滑动，不能据此保证所有遮挡都停麦。 |
| 锁屏专页，文字与球 | [Activity](../apps/voice-input-mobile/android/app/src/main/java/com/shopable/voiceinput/mobile/CloudStandbyActivity.java) 经 dispatchTouchEvent → touch → [CloudGesture](../apps/voice-input-mobile/android/app/src/main/java/com/shopable/voiceinput/mobile/CloudGesture.java)。文字没有录音或停止回调。球内单指即高亮，轻点松手同样结束，10 秒取消。历史触点滑出后即使移回也不恢复。仅整页说明可供读屏读取。无格式、听写、旧稿、存储或投递。 |
| 下方空白与系统手势 | 限安全区高度 80%–94%，横向每侧留出至少 24 dp 和 10% 宽度。抬手上移至少 64 dp 且大于横偏的 1.5 倍，途中横偏超过 64 dp 或下移超过 32 dp 即取消。只有这里调用 enterPhone。失焦、多指、全遮挡或 API 29 起部分遮挡取消。保留边缘导航、下拉和系统验证。 |
| 快捷按钮、充电屏保、通知、网页 | [CloudStandbyTile](../apps/voice-input-mobile/android/app/src/main/java/com/shopable/voiceinput/mobile/CloudStandbyTile.java) 在用户点击时打开无麦独立任务。充电屏保和通知来自[另一实验包](../apps/voice-input-mobile/tests/lockscreen-probe/)，不在主应用清单。网页的时间轴、示例字和波形没有接入 Android。 |

**为什么不能直接调用首页。** startVoice 依赖当前文稿，可选指向与接收端预检。startLockedVoice 固定本段配置和去向，可能准备网络连接、取电脑目标并注册终稿处理。[controller.begin / finish](../apps/voice-input-mobile/src/controller.ts) 与[运行时](../apps/voice-input-mobile/src/voiceRuntime.ts)涉及录音权限、文稿库、识别路线、失败恢复或发送。名称中的 Locked 不检查系统锁。完整应用的 MainApplication 仍初始化 React Native 与 Expo，独立任务没有提供进程隔离。完整应用的后台副作用仍须另验。

**锁态分流。** 首次解锁前不开放，之后按未设安全锁、未锁定、系统信任和设备仍锁定分别标明。生物识别或信任提前解除设备锁时，不算真锁听写。上滑时仍有键盘锁则交系统，已同时解除则走退出检查。只有设备锁和键盘锁都解除才交桌面并移除任务。失败、取消或重锁不打开私人首页。设置、配对、接续、换行、撤销和电脑发送都在解锁后使用。后台、回收和桌面没有自动接管入口。

**当前收音边界。** 下文 SE01d 的读缓冲属于旧试验。新独立构建对未知系统开关返回 PRIVACY_UNVERIFIED，不请求权限、不创建录音器。只在[本句逻辑](../apps/voice-input-mobile/src/cloudMemo.ts)测试 [OfflinePreview / OfflineFinal](../apps/voice-input-mobile/src/offlinePreview.ts) 的增量和已验证覆盖。主应用未引用它。10 秒录音上限、8 秒收尾上限、60 秒单条内存保留都是试验参数。真实权限、锁态、当前机主和隐私展示同意须由可信宿主提供。切人或禁用销毁实例，失焦等中断主动取消，解锁不触发读取。未接本机模型、私有持久存储和接续 UI。

## 12 月 27 日 SE01a 无麦专页

[亮屏到验证取消的连续录像](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01a/compare/wake.mp4) · [按前态对照的原图与记录](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01a/compare/README.md) · [Pixel 5 只读盘点](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01a/pixel5-inventory.txt)。以下为 Android 15 空白模拟器、隔离包 b32aa374ea62、通知关闭。系统已设置安全锁。按住只高亮，锁屏速记还不能用。

| 熄屏前 | 亮屏零点击可按 | 首屏与必要动作 |
| --- | --- | --- |
| 已进入云海待机并留在前台 | 2/2，零过渡 0/2 | 两次先有短暂系统过渡。云海出现至看到按住反馈约 0.80、0.99 秒，包含测试发起触摸的等待，未测最早响应点 |
| 桌面 | 0/1 | [系统时钟](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01a/compare/desktop.mp4)，需另进入 |
| 其他应用（设置） | 0/1 | [系统时钟](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01a/compare/settings.mp4)，需另进入 |
| 桌面，模拟回收 | 0/1 | [系统时钟](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01a/compare/reclaimed.mp4)。熄屏前进程消失，熄屏中已重建，不代表自然回收或无进程全程冷启 |

机主首次解锁后可主动添加「云海待机」。按钮已在首排时，实测下拉一次再点一次能从锁屏进专页，两次均在锁态进入。已在云海时球上滑出仅取消，松手、短滑仍锁。下方空白区上滑交系统，取消回云海，两次验证成功都回桌面。凭据输入未录，成功后核对锁态和焦点。代码调用 finishAndRemoveTask，完整任务栈移除另取证。离开专页后再次亮屏仍受前台条件限制。

Pixel 5 Android 13 机主用户 0 的 0.1.20（20）同签包 a13174b059b8 没有云海组件。设备支持安全锁，当前 secure=false、deviceLocked=0。未调整手机配置、未安装隔离包。四种真锁前态均未尝试。下一份完整同签包可先在原配置测「未设安全锁」、无麦手势与上滑回桌面，真锁、本人验证及生物识别另验。

### 旧批次 Android 16 探针

| 熄屏前的状态 | 亮屏后的实测 | 对用户目标的判断 |
| --- | --- | --- |
| 云海专页已在前台 | [亮屏](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/v3/awake.png) → [按住](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/v3/held.png) → [松手](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/v3/released.png)。锁定中能读取模拟音频，期间没有点通知 | 条件性直达。首帧是否闪过系统页、真实听写和上滑解锁待验 |
| 已经回到桌面，后台进程被回收 | [系统大时钟和通知](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/v2/fromHome.png) 要先点通知。另一轮[连通知也没显示](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/v3/fromHome.png) | 未直达。在其他 App 内熄屏还需单测 |
| 接电闲置 | [纯云海](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/v1/bright.png) 能自然出现。互动版[触摸遭遮挡](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/v3/voiceHold.png) | 充电屏保可继续试，不能推导日常亮屏行为 |

## Android 实现边界

1. **先做锁屏专页。** 在现有安装包内用独立、默认关闭、无旧稿的原生 Activity 处理。机主首次解锁后选用并授权，允许主动进入云海待机。仅该页使用 [showWhenLocked](https://developer.android.com/reference/android/app/Activity#setShowWhenLocked(boolean))，它允许已经恢复到前台的页面显示在系统锁上。普通首页维持失焦停录。系统对[后台启动页面](https://developer.android.com/guide/components/activities/background-starts)有限制。普通第三方 App 无法据此保证从任意应用、进程回收或重启后每次一亮屏都抢到前台。若目标手机有厂商开放的锁屏入口，需另查公开授权、机型及分发条件。排除伪装闹钟、来电或依赖常驻覆盖层的设计。
2. **上滑单独处理。** 只有从底部系统手势区上方的空白处开始上滑，才隐藏字幕、释放麦克风，并由可见专页调用 [KeyguardManager.requestDismissKeyguard](https://developer.android.com/reference/android/app/KeyguardManager#requestDismissKeyguard(android.app.Activity,%20android.app.KeyguardManager.KeyguardDismissCallback))。系统按信任状态决定是否要验证。成功后复查设备锁定状态，结束独立专页任务，验证是否回到桌面或原任务，避免露出语链旧文稿。取消、失败或再次锁定保持安全页，无自动续录。指尖从球上起步再滑出只取消本句，不触发解锁。保留系统返回和紧急操作通道。网页示意只到交给系统这一步，不提供密码输入或模拟身份验证。
3. **分开记录备用入口。** 入口不可直达时，可选无正文的锁屏通知，点按只进安全页。实际要看权限、锁屏可见性和机型。[锁屏小组件](https://android-developers.googleblog.com/2025/03/widgets-on-lock-screen-faq.html)按设备支持情况另验。壁纸只负责背景。点一次或滑到另一页后才能操作，均单列步数，不能计为零点击。
4. **屏保另选。** [DreamService](https://developer.android.com/reference/android/service/dreams/DreamService) 的互动模式能接触摸，触发条件由系统决定。保留纯观赏无麦克风。互动版出现 [FLAG_WINDOW_IS_OBSCURED](https://developer.android.com/reference/android/view/MotionEvent#FLAG_WINDOW_IS_OBSCURED) 时维持[遮挡过滤](https://developer.android.com/reference/android/view/View#setFilterTouchesWhenObscured(boolean))，本次窗口命中、控件拒绝。遮挡来源尚未证实。安全触摸无法成立的机型只开放观赏和专页。

### Pixel 5 已查入口

按 [Android 快速设置](https://developer.android.com/develop/ui/views/quicksettings-tiles)与 [TileService](https://developer.android.com/reference/android/service/quicksettings/TileService) 的可见交互路径，API 34 起使用指向非导出专页的不可变 PendingIntent，旧版按系统接口启动。按钮不接收亮屏广播，也不因被系统绑定而开页。Android 14 起绑定快捷设置服务本身不提供后台拉起豁免。留在云海前台可省亮屏后的补操作，桌面等三组仍缺零操作入口。

实机报告 QUICK_TAP 能力。[Pixel 背面轻点两下](https://support.google.com/pixelphone/answer/7443425?hl=zh-Hans)即使配置成打开应用也有额外动作，且不能假定能在锁态启动非导出专页。勿把普通启动器接到锁屏。抬起或轻触唤醒只能改变唤醒方式。未找到这台 Android 13 设备向普通应用开放的任意前态亮屏接管接口。锁屏小组件需另在支持的系统上测可见页和操作数。

## 锁定时可以做什么

| 时点 | 拟议行为 |
| --- | --- |
| 亮屏、背景触摸、上滑或纯观赏 | 不开麦。无安全锁、重启后尚未首次解锁、权限缺失、麦克风被禁用时不试录。需要时提示解锁后设置 |
| 主动起录 | 仅限明确开启的本机速记。验证锁定、焦点、可见性、触摸来源和权限，处理误触、时限、通话和[音频输入竞争](https://developer.android.com/media/platform/sharing-audio-input)。不依赖[后台麦克风服务](https://developer.android.com/develop/background-work/services/fgs/service-types#microphone)监听。仅在机主接受旁观风险后展示当前这句话的实时临时字幕，无法安全展示或识别时明确不可用 |
| 松手或点停止 | 原会话收尾，立即隐藏字幕，仅将本段写入本机私有暂存区，设容量及清理策略。滑出、遮挡、失焦、熄屏、权限或锁状态变化时立即释放，取消未完成片段。无自动重开或补发 |
| 解锁后 | 上滑进手机无需强制打开语链。机主可再主动接续本段。旧稿、电脑名称、配对、设置、云端、电脑投递及撤销均在解锁后使用。锁前无法仅凭按住确认操作者身份。现有解锁态直写流程不增加确认步骤 |

**正式版接入点。** 保留 [App.tsx](../apps/voice-input-mobile/src/App.tsx) 的普通首页中断处理。检查 [voiceRuntime.ts](../apps/voice-input-mobile/src/voiceRuntime.ts) 和 [offlinePreview.ts](../apps/voice-input-mobile/src/offlinePreview.ts) 的增量与尾音流程，可复用 [离线识别核心](../apps/voice-input-mobile/modules/voice-offline-native/) 及[采集模块](../apps/voice-input-mobile/modules/voice-recording-native/)。单次解码无法覆盖当前约 500 ms 步进、3 秒滚窗和同会话收尾。先测约 228 MiB 模型的冷启动、首字延迟和内存。按住和免长按都按 [P0](voice-input-product-requirements.md#p0-实时听写发布要求) 和 [P8、P10](voice-input-ui-acceptance.md#按住麦克风即时识别) 验收。停录前可见随口述变化的临时字幕，失败如实提示，不以波形代替，不停录后二次整段识别、上传或静默回退。

**iPhone 另案。** [待机显示](https://support.apple.com/zh-cn/guide/iphone/iph878d77632/ios)适合横放充电展示。iOS 18 起另验用户选择的[锁屏控件](https://developer.apple.com/documentation/widgetkit/creating-controls-to-perform-actions-across-the-system)和 [AudioRecordingIntent](https://developer.apple.com/documentation/appintents/audiorecordingintent)。该意图起录时需同步启动并保持 Live Activity。锁定授权、手势与实收待真机验证，不能按同款全屏直达承诺。

## SE01d 独立验证进度

[逐项记录与受阻项](../apps/voice-input-mobile/evidence/cloud-lock-2026-12-27/se01d/README.md) · [独立收音源码](../apps/voice-input-mobile/android/app/src/cloudCapture/java/com/shopable/voiceinput/mobile/) · [无麦与收音状态回归](../apps/voice-input-mobile/tests/cloud-standby/test.sh)。收音试验独立于 main 源集，只有空白模拟器验证脚本选择它。现有快捷按钮、普通首页及其后台停录处理未接入此路径。试验使用单独的测试球和系统权限页，不含上滑验证、识别和暂存。

1. 仅 API 31 以上、首次解锁后，已设安全锁且此刻已解锁时可启用一次。授权本身不开麦。启用后 60 秒内在真锁定、可见、有焦点时从球上按住 250 ms，再查权限、系统静音、音频模式和其他录音会话。最多按 10 秒，持续查锁态、静音、输入竞争与系统静默标记。滑出、遮挡、多指、失焦、熄屏或解锁中断，回到原状态不重启。实验时限仅用于验证。
2. Android 15 模拟器中读到了模拟样本。按住后松手、滑出复测、熄屏、下拉系统栏、撤权和超时均能见到系统结束使用麦克风。轻触未开麦。重启后首次解锁前入口不可用。锁屏操作者身份不可证，实验不提供读取、保存、电脑或网络入口。
3. **总开关仍是阻断项。** 尝试在锁态切换未生效。解锁时预先禁用后，锁态按住仍触发系统 SensorUseDialog，未新增正常用麦时长。单查 AudioManager.isMicrophoneMute 无法在此机确定隐私开关。SDK 36、37 的公开 [SensorPrivacyManager](https://developer.android.com/reference/android/hardware/SensorPrivacyManager) 只有开关支持情况查询，不能把支持当作已启用。保留系统提示与保护，正式版本继续不开麦。另需验证录中禁用、竞争、通话、遮挡、多指和锁态改变，补真实事件时序与隐私检查。
4. SE01e 暂未接通。现有离线普通话逻辑 27 项受控回归通过，源码步进 500 ms、滚窗 3 秒，模型文件约 228 MiB。尚缺锁态冷载、录中字幕、原会话尾音、隔离暂存与主动接续。既有普通首页的点停错字和弱音仍按交付页分批核对。

## 验收与下一步

以下为新增探索子用例。[SE01、SE02 原条件](voice-input-future-directions.zh-CN.md#下一轮怎么判断)保留。优先 Android 真机。重构建和补充模拟优先选已配置且空闲的 Mac4g 或 Mac96。本机磁盘紧张，不在这里启动模拟器。按[原安装覆盖流程](android-usb-update-acceptance.zh-CN.md)先在手机目录执行 `npm run android` 盘点，不将实验包安装到日用机。

| 用例 | 下一步与通过条件 |
| --- | --- |
| SE01a 普通亮屏直达与上滑 | **最先做**。在原应用内先验无麦专页，通知关闭。分别从云海、桌面、其他 App、进程被系统回收后熄屏，确认真锁定，再按电源或抬起唤醒。记录每组尝试数、首个可操作页面、是否闪过时钟页、到可按的时间、进入点按数、实际锁态。零点击看到可用语音球才算该次直达。上滑一次后核对系统验证、取消、成功返回位置、再次熄亮屏。区分生物识别提前解锁。先取完整过程再拍原图，不从通知起拍 |
| SE01b 通知冷启 | 仅作备用对照。分别测授权、关闭、隐藏、回收进程、点后需系统验证。无内容泄漏，点按自身不开麦 |
| SE01c 充电屏保 | 分纯观赏与互动，确认系统服务、遮挡、低光、退出和锁态。按 SE01 同机静景与云海各试 30 分钟，记录触发率、耗电、温升、减动和夜间干扰。SE02 星点提醒独立待验 |
| SE01d 权限和中断 | 用无敏感内容测撤权、总开关、竞争、通话、多指、误触、熄屏、失焦、任务切换、重新锁定。核对麦克风立即释放，通知、日志、任务缩略图、截图与读屏无旧稿。禁止截屏的页面用合规外拍或脱敏状态证据，保留防护 |
| SE01e 本机实时速记与解锁接续 | SE01a 和安全边界成立后接真实收音和本地增量识别。按住、免长按、正常收尾、滑出取消、识别失败、验证取消和主动接续分别验。确认只保存有效本段一次，旧稿、电脑对照字段和外发计数不变 |

记录具体版本、设备与每次结果。不得记录解锁凭据或私人通知。个人设备不修改已有安全设置。真机与待交付构建缺证时保持待验，模拟器和网页都不能用于发布签核。
