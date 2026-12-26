# 话就绪交付进度与实收证据

## 12 月 26 日 F7.7 · 语文口头作业同机预览

[产品方向](voice-input-language-practice-roadmap.zh-CN.md) · [雨中的换书角](previews/voice-practice-homework/index.html) · [测试、修正和十张原图](previews/voice-practice-homework/evidence/README.md)。Chromium 159，单文件 ca022c8673e4。三档视口复跑故事复述、班会演讲、两遍模拟录放、选择其一、逐项人评、缺证复核与家长问题。仅 VP21–VP24 的同机网页分项通过。正式端、实际师生授权、真实交件、VP25–VP28 与付费均待验。下一步用成人虚构作业比较原有批注和定向追问的复核耗时、独立重讲及换题效果。

没有真实发送端、学校收件人或电脑目标。未改安装、配对、面板实收及光标直写。P1–P10、XF01–XF06、AR01–AR06、VP01–VP20 均沿用各自记录。

## 12 月 26 日 F4.1 · 云海晨光交互预览

[专项需求与 V01–V07](voice-input-visual-design/PRD.zh-CN.md) · [三方评审](voice-input-visual-design/design-review.zh-CN.md) · [新旧对照](voice-input-visual-design/orbit/compare.png) · [19 秒演示](voice-input-visual-design/orbit/preview.mp4) · [原图和逐项核对](voice-input-visual-design/orbit/README.md)。独立网页脚本 fe20b3e41d31、云海样式 be3e2ebd2619。Chromium 和 WebKit 共 20 组回归通过，另查桌面双引擎。空稿留白、文字同轴、24 段收展、双轨公转、声纹切换和减动均在预览内核对。保留[上一轮提示渐隐报告](voice-input-visual-design/focus/README.md)。

无真实发送端。目标为本页的本地、面板与光标三份模拟文稿。没有开麦、配对、实收或原字段直写。P1–P10、XF01–XF06、AR01–AR06 沿用原结论。下一步在真机上检查免按入口辨识、拇指遮挡、减动和功耗，正式投递仍按实际目标读回验收。

## 12 月 26 日 · 话就绪定名与显示核对

[命名规范](product-naming.md) · [渠道、24 张原图、预期与实测](../apps/voice-input-mobile/evidence/brand-2026-12-26/README.md)。标准 Android 0.1.0（1）未签名 APK 88c3aa75 简中「话就绪」、默认 Huajiuxu，通过 APK 校验。开发版仅核对编译资源。Pixel 5 原有私有 QA「语后本机」保持原安装，本轮未操作手机。iOS 仅核对三语资源。待同渠道真机复核 U10、L10N-01 与系统权限显示。

本轮发送端为隔离 Web 桥接和 Go 测试发送器，目标为本机回环接收器的开发文稿。名称、配对与开发文稿回归通过。未向用户电脑、OpenDesk 实装面板或系统光标发送。P1–P10、XF01–XF06、AR01–AR06 的原设备与实际目标结论沿用各自记录。历史版本保留原名。

## 12 月 26 日 F7 · 从文稿练习，停下直接回听

[直接练习](previews/voice-practice-listen/index.html) · [文稿入口](previews/voice-practice-listen/index.html#home) · [18 张原图及逐项结果](previews/voice-practice-listen/evidence/app/README.md) · [产品验收](voice-input-practice-prd.zh-CN.md#产品验收用例)

- 本地离线页面脚本 `9010917b9813`。Chromium 与 WebKit 各通过五种视口。模拟文稿从「更多操作」进入，未选听众也可开始。标记、暂停、继续、片段回听、换目标和只带一处提醒再练均可走通，完成后模拟文稿全文不变。第二轮双角色听辨实验移到 [study.html](previews/voice-practice-listen/study.html)，保留旧图与旧结论。
- [Chromium 原速播放](previews/voice-practice-listen/evidence/app/continuous.txt)的 95.8 与 154 秒合成音轨各启动一次，59、60、61 秒均处于本场，核对首尾。听鸟示例的约定由 75.7 秒移至开头，[13 段逐段样本不变](previews/voice-practice-listen/evidence/app/audio.txt)。这次没有真实发送端、接收目标、麦克风采集或模型评分。
- **正式端 VP01–VP16 待验。** 后续按授权分别测试真机连续采存、无引导首次使用、听者理解和独立重讲。P1–P10、XF01–XF06、AR01–AR06 与设备配对、面板实收、光标直写沿用各自证据。本页其余专项和历史批次不变。

## 12 月 26 日 F7.6 · 语练双语发音短练

[需求与试验](voice-input-pronunciation-prd.zh-CN.md) · [本机预览](previews/voice-practice-sounds/index.html) · [测试与 9 张原图](previews/voice-practice-sounds/evidence/README.md)。Chromium 159，页面脚本 ccbd87f9bd57。三档视口完成六组听辨、跟读与造句切换、模拟麦克风录制及回放、陪练卡隔离和清空。页面没有发送端或真实电脑目标。原产品名称、安装物、配对、面板实收和光标直写均无新增签核，P1–P10、XF01–XF06、AR01–AR06 及 VP01–VP16 沿用原记录。

VP17–VP19 仅网页分项通过，正式端 VP17–VP20 待验。下一步请教师校听题音，并用授权样音验证真机录放、原音隔离和新句听辨，再决定是否试用测评引擎。

## 12 月 26 日 F7 · 一场练习的听辨对照

**仅离线网页与合成音轨检查通过。正式端 VP01–VP16 全部待验。** [专项需求与用例](voice-input-practice-prd.zh-CN.md#产品验收用例) · [取舍与反证](research/voice-input/PRACTICE-DECISION.zh-CN.md) · [打开预览](previews/voice-practice-listen/index.html) · [两批原图、差异和复测](previews/voice-practice-listen/evidence/README.md)。本次无正式构建、实际发送端、电脑目标、录音或投递。P1–P10、XF01–XF06、AR01–AR06 及配对、面板实收和原光标直写结论各自沿用。

- 本地 Chromium 159.0.8154.113，页面脚本 `831f98f2d181`。r1 的句序重复、请求指向和空栏已修复，随机整场问题改为中性。r2 四视口静音解码并跨过一分钟，复核 21 张原图，角色笔记隔离、撤权显示和松手续录模拟通过。保留[旧 154 秒页面的 13 张原图与反例](previews/voice-practice-long/evidence/README.md)及[首版 126 秒人工分段](previews/voice-practice/evidence/README.md)。
- [四条合成音轨](previews/voice-practice-listen/evidence/AUDIO.md)每条 2,464,000 样本，只有重排或重写的固定差异。[相同音频、不同现场历时](previews/voice-practice-listen/evidence/limits.txt)说明文件不能证明连续性。[旧 Mac 流式回环](research/voice-input/PRACTICE-DESKTOP.zh-CN.md)只验客户端传输。[手机受控重组](research/voice-input/PRACTICE-MOBILE.zh-CN.md)只验短请求可覆盖长样本，均未证明实录、落盘与整场回听。
- 下一步另获授权后，分开验证 Android 前台采存与[录音机加同题对照](research/voice-input/PRACTICE-TRIAL.zh-CN.md)。看独立重讲后听者能否同时说对人手请求和外部权限限制。真实文件访问、模型、授权、协作和练习效果均未验。

## 12 月 26 日 Windows 11 · 目标与关键 UI 测试条件

[正式目标及逐项通过条件](voice-input-ui-acceptance.md#windows-11-系统记事本直写验收)已写入 F5.4 对应验收，见[分项进度与缺证](../apps/voice-input-mobile/evidence/windows11-2026-12-26/acceptance.zh-CN.md#windows-关键-ui-验收进度)。**记事本直写仍受阻。** P2 手填及 P3 面板的旧结果独立保留。下一步须先确认 Windows 正式小应用与手机能共同验证原字段，再用同一配对分别实测 P4 松手和点停，复验 P5 防误写与查证、P6 换行与撤销、P7 结果反馈。此次仅补验收标准，无新增真机交易，其他编号沿用原记录。

## 12 月 26 日 Windows 11 · OpenDesk 应用目录核对

**P4 记事本直写受阻。** [入口、两端能力及复测条件](../apps/voice-input-mobile/evidence/windows11-2026-12-26/acceptance.zh-CN.md#windows-应用目录与记事本直写) · [只读清单](../apps/voice-input-mobile/evidence/windows11-2026-12-26/entry/windows-inventory.json)。运行的是 OpenDesk 2.25.2 桌面宿主，未见接收器进程或该应用的有效链接。同套件随附 0.14.1 未启动。所查 9 份随附接收器只对面板绑定手机投递。Pixel 5 原安装 `fd96bcd6` 在捕获和入队时都要求 `macos_ax`。待 Windows 能安全捕获、校验并实写原字段，手机也能验证对应目标，再用隔离记事本分验松手、点停止及 P5 防误写。

**P2、P3**　此前 2.25.8 / 0.14.0 独立便携包手填配对通过。Android 通过 DNS-SD 查找，Windows 对应广播函数为空，自动发现未通过。Web 四笔仅证实隔离面板实收。本次无录音或投递，未改程序和安装。P1、P6–P10、XF01–XF06、AR01–AR06 沿用原记录。

## 12 月 26 日 · F2.1 长句字幕与停录回显

**P8、P10 · 受控 Web 通过，Android 真机待验。** [原图、逐字检查与分项结论](../apps/voice-input-mobile/evidence/caption-context-2026-12-26/acceptance.zh-CN.md)。Expo Web `87b848eb` 在 320 宽点停录音时可见百字末尾 28 字，保存后 38 字；390 宽按住录音可见 46 字，保存后 48 字。约 52 秒的文稿与电脑全屏均显示新词。隔离网页原字段三笔全文与回执相符，取消零写。Android「语后本机」候选 `d94a904b` 已通过机主 0 原包同签预检，未覆盖。待独占时段用同一入口原位更新，再核对实录字幕、停录终稿和隔离面板。P1–P7、P9、XF01–XF06、AR01–AR06 的真机和原目标结论沿用此前记录。

## 12 月 26 日 Windows 11 原版 · Pixel 5 配对与系统输入

**P2 手填配对通过，P4 记事本直写受阻。** [同入口原图和真机记录](../apps/voice-input-mobile/evidence/windows11-2026-12-26/acceptance.zh-CN.md#原版真机与系统输入)。Pixel 5 原安装 `fd96bcd6` 隔离用户连 Windows OpenDesk 2.25.8 / 0.14.0，自动查找未列出该机，手填六位码成功。手机只显示面板可写，下一段仍为本地。本批未录音或投递。目标是 OpenDesk 小应用启动并配对后直接写入系统记事本的原光标；先只读核对实际安装的小应用是否另有正式直写入口。P3 的旧面板结果不计入 P4。P5 及其余编号沿用此前证据。

## 12 月 26 日 Windows 11 原版面板与入口核对

**P2、P3、P5** · [双端原图、逐笔回执和对照框](../apps/voice-input-mobile/evidence/windows11-2026-12-26/acceptance.zh-CN.md)。Expo Web 与原版接收器 0.14.0 手填配对，暂停恢复后，两个单击全文、松手与点停共四笔写入独立 Windows 面板，合计 96 字节，取消零写。**P4** · 该程序未声明聚焦直写，外部应用输入仍受阻。Pixel 5 原安装的一笔实麦仅覆盖已撤回的 0.14.1。保留电脑原版，下一步只读核对以往 Mac 入口，补原版真机和异常场景。P1、P6–P10、XF01–XF06、AR01–AR06 沿用原有证据范围。

## 12 月 26 日设置试听与发送结果

**2026 年 12 月 26 日 · Pixel 5 机主 0「语后本机」原位更新为 0.1.20（20），实装 SHA-256 前八位 fd96bcd6。** [本轮分项、原图、回执与复测条件](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/acceptance.zh-CN.md) · [实装指纹](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/release/readback.sha256)。下文早期 0.1.20 和直连专项所核对的是更早构建。原图标、本机普通话、已选 OpenDesk 面板、可见原稿和反馈偏好在更新和再冷启后保留。结束时系统振动模式、扬声器媒体 5/25、App 声振双开。

| 范围 | 实测结果 | 结论和下一步 |
| --- | --- | --- |
| P1、P7、P9 · Android 实装 | 旧振动模式拦截与六种短音首次无播放分别修复。四组开关、恢复双开、再冷启共 [50 次试听](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/release/pixel/review.zh-CN.md)。28 次完整播放、22 次关声不播。电脑完成、失败及待确认共 18 次，零振动记录。默认偏好页内部滚动可达末项 | 系统输出通过。待同机现场听辨或外部回采、隔离实投、静音及切路复验。手势与拒绝开录触觉独立 |
| P2、P3、P5、P7、P9 · 原配对与隔离交易 | 原电脑在两入口均显示在线可写，查看位置为 OpenDesk 语音输入接收器「接收文字」。[受控 Web 交易](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/receiver/signed-final/review.zh-CN.md) 45 项通过，四笔隔离文件实收、原笔查询零重发。首次派发前受阻后，同 ID 显式发送可再次按真实回执发声。暂停冷启提示及窄屏大字配对已复测 | 原电脑本轮投递 0，历史指定句仍未知。需原 ID、隔离文稿、独立对照及真实图形面板全文。未补发或改投 |
| P4、P6、P8、P10、XF01–XF06、AR01–AR06 | [受控声音](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/release/web/review.zh-CN.md) 15 项通过、实体麦克风 1 项跳过。[聚焦语音并发](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/release/overlap.txt) 11 项通过，前笔自动发送等回执时下一段独立捕获，写入按序 | 受控传输不保证原生请求并行。正式 Mac 聚焦实写、独立 LF、撤销及真实识别、文字整理矩阵沿用既有门禁，无新增签核 |

## 12 月 26 日独立官网预览

**图书馆建议 · 规划示例**　从[连续切换修复](../apps/prototype-preview/tests/evidence/website-2026-12-26-links/README.md)接续。首页 7fff91492daa 与独立页 773496fb9279 的[原图、日志与复验记录](../apps/prototype-preview/tests/evidence/website-2026-12-26-library/README.md)覆盖 W01–W12。官网回归 30 组，示例离线和本机 HTTP 各 20 组通过。全部是浏览器中的自拟文字，无真实发送端、接收目标、开麦或提交。P1–P10、XF01–XF06、AR01–AR06 和正式练习验收沿用原记录。下一步请成人在没有候选答案的同类题里独立重述，核对听者能否说出请求、日期和时长。

**创作场景与连续播放** · [本轮网页用例、时序与 21 张原图](../apps/prototype-preview/tests/evidence/website-2026-12-26-market/README.md)对应单文件 b85b529ad693。两浏览器共 30 组通过。普通动效下手选后接着播放，390 宽 Chromium 的预约页实时时序在第 34.46 秒自动回到首幕，第 42.83 秒进入下一幕。新增「和 AI 做产品」「陪孩子编游戏」两轮预设口述对照。下一步按[机会分析](research/voice-input/OPPORTUNITY-RADAR.zh-CN.md)分别验证成人理解、次周复用与付费。没有真实发送端或接收目标，P1–P10、XF01–XF06、AR01–AR06 结论不变。

**第四轮网页预览** · [官网功能树与关键 UI 验收](voice-input-website-prd.zh-CN.md)和[逐项原图](../apps/prototype-preview/tests/evidence/website-2026-12-26-r4/README.md)对应单文件 7d67f8921637。Chromium 与 WebKit 共 30 组通过。首屏四幕、八向手势和指定场景入口均为本地示例。多台配对切换标为规划，Android 当前只保留一个生效配对。没有真机发送端和实际接收目标，P1–P10、XF01–XF06、AR01–AR06 沿用原有证据。下一步按官网专项 PRD 验证真人理解率和任务完成率，实际投放另测转化。

[第三轮网页证据](../apps/prototype-preview/tests/evidence/website-2026-12-26-r3/README.md)记录手机口述样例、文字处理与去向、语音排版、窄屏与上手指南。网页演示使用预设数据，未使用客户端、配对设备或真实投递。P1–P10、XF01–XF06、AR01–AR06 沿用各自原有证据与签核边界。

## 12 月 25 日实装基线

2026 年 12 月 25 日实装记录。**Pixel 5「语后本机」已原位更新到 0.1.20（20），机主已恢复本机普通话，文字去向保留原配对电脑的 OpenDesk 面板。** [按住无响应的实测、三笔面板写入和中文连续输入](../apps/voice-input-mobile/evidence/clean-caption-2026-12-25/acceptance.zh-CN.md)。原电脑已配对、在线、面板可写。既往指定原句缺少可关联的回执及目标读回，实收未知。通用 Mac 光标直写、独立换行及撤销继续阻断。

## Android 讯飞直连候选

**2026 年 12 月 26 日 · 14:00 机主回读及断网隔离复测。** [三包原图、预期与实测](../apps/voice-input-mobile/evidence/xfyun-direct-2026-12-26/isolated/acceptance.zh-CN.md) · [USB 核对、模拟器安装与本地恢复回执](../apps/voice-input-mobile/evidence/xfyun-direct-2026-12-26/isolated/verification.json)。下文保留各时间点的实装记录与当时的下一步。

| 范围与目标 | 本批实测 | 判定与下一步 |
| --- | --- | --- |
| P1、P9、XF01、XF06 · Pixel 5 用户 0，原应用 | 原包仍为 0.1.20（20）`fd96bcd6`。13:41 设备切至用户 17，14:00 回到 0，最终同签候选预检 `verified-only`。未开机主界面，未向 USB 手机安装 | 仅确认包身份。机主当前服务、去向、授权及凭据未知。此前本机普通话与 OpenDesk 面板仍是历史记录 |
| P1、P9、XF01、XF06 · 断网 Android 模拟器 → 未配对本地文稿 | 旧包恢复设置但无凭据时仍提示轻点，点击被拦。`792dbb50` 起冷启先核本机凭据版本。`46a5171d` 再验旧备份、撤权、假凭据遮蔽与保存、单独授权、原图标重开、键盘、短态和 320 dp 大字滚动 | 模拟器所测分项通过。真机隔离资料的设置、触摸及保留配对另验 |
| P8、P10、XF02–XF06 · 同模拟器和受控传输 | `792dbb50` 本机静音后切回已授权直连，旧失败提示挡住轻点。`46a5171d` 恢复入口，断网轻点提示未开录。配对待确认、读失败和握手中改去向均已补测。传输 32/32，Android 恢复 70/70 含直连 34 项，设置 21/21，全套回归通过 | **仅移动数据待验，仅外部 Wi-Fi 待验。** 未发真实音频，原离家失败尚未定因。用独占真机、本人在机配置的有效账号、约定非敏感样音和本批外发授权，分别验持续字幕、时延、尾词、唯一落稿、冷启全文和复网零补发。其余 P1–P10、XF01–XF06、AR01–AR06 结论不变 |

**签名后复查。** 并行字幕与离线预览工作改变了源码。适配两处字幕测试后，[14:13 工作区回归](../apps/voice-input-mobile/evidence/xfyun-direct-2026-12-26/isolated/recheck.txt)共 314 项 TAP 通过，签名时的套件有 311 项。原图结论限定在相应 APK，合并后另核实装。

**2026 年 12 月 26 日 · 后续实装补核。** 旧版行为与决策已留在主 PRD 的[讯飞听写沿革与迁移依据](voice-input-product-requirements.md#讯飞听写沿革与迁移依据)。下方 `689bba4a` 是 12:14 实装，`c9fb51fc` 是未安装的直连候选。后续声音任务在同一机主原包[原位更新](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/release/usb-apply.json)了另一个 0.1.20（20）构建。

| 用例与预期 | 实测和证据 | 结论与下一步 |
| --- | --- | --- |
| P1、P9、XF01 · 同版本核对具体安装物 | 发布 APK 的 SHA-256 与[实装回读](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/release/readback.sha256)相同，前八位 `fd96bcd6`。Hermes 摘要前八位 `ff78a1d6`，与[签名包记录](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/release/signed.json)一致。按该包 R8 映射及 DEX 确认 Expo 注册了 `VoiceXfyunNative`。内嵌 JS 含「讯飞直连」「允许录音直发讯飞」「轻点这里录音，或按住麦克风说话」及 `getStoredPairingEpoch`。 | 安装物核对通过。[同批冷启记录](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/acceptance.zh-CN.md#交付范围)仍为本机普通话和 OpenDesk 面板。未读取直连凭据。此处为已有产物复核，没有重新操作手机。 |
| P8、P10、XF02–XF06 · 开录、字幕、定稿和恢复 | 本次无新增直连实录或云端请求。 | 先用 `npm run android` 盘点并核对实装摘要。匹配时优先复用原安装，验假凭据、轻点与按住、冷启及恢复。仅移动数据待验，仅外部 Wi-Fi 待验。 |

**以下保留较早批次的原记录。**

**2026 年 12 月 26 日续测 · Pixel 5 有直连入口，仍选本机普通话和电脑。** 原安装由并行声音任务同包同签原位更新。直连专项只读盘点，没有切换机主设置、安装 APK、录音、调用真实讯飞或写电脑。离家原故障仍未复现。家庭网关不可达与上次选中的电脑不可写应分别排查。见[专项 PRD](voice-input-asr/ANDROID-XFYUN-DIRECT-PRD.zh-CN.md)、[包与设置脱敏核对](../apps/voice-input-mobile/evidence/xfyun-direct-2026-12-26/verification.json)及[实装回读](../apps/voice-input-mobile/evidence/audio-only-2026-12-26/pixel/final-readback.sha256)。

| 范围与预期 | 实测和证据 | 结论与下一步 |
| --- | --- | --- |
| P1、P9、XF01 · 机主 0 原包与识别入口 | Pixel 5 Android 13「语后本机」均为 0.1.20（20），首装时间不变。12 月 25 日包 `78629df5` 缺模块和入口。12 月 26 日 12:03 的 `8ccb5334` 和 12:14 的 `689bba4a` 含直连。现包核对 Expo 注册、DEX、Hermes 和 12:15 设置控件。麦克风已授权，「本机普通话」和电脑选中，「讯飞直连」与「本地文稿」未选。 | 当前无生效的直连授权。未打开直连表单、未读机主凭据，是否保存过未知。仅确认入口与选择。冷启、键盘、长表单滚动、安全区与原图逐项复核待验。 |
| P8、P10、XF01–XF03 · 手机直连 → 隔离文稿 | 更新候选 `c9fb51fc`（12:20，未签名、未安装）已编译并核对原生注册和内嵌 JS。实装 `689bba4a` 尚无轻点提示。修前冷启等电脑检查，修后由本机记录确认已选本地。无配对、电脑离线改本地、后台检查延迟三种场景均用[首页回调与隔离存储](../apps/voice-input-mobile/tests/android-recovery/controller.cjs)验点停，另验按住松手。临时字不落稿，有效结果含尾词只落一次，电脑恢复无补发。 | 受控逻辑通过。未验 Android 实触、屏幕字幕、真实 1.5 秒首字与 3 秒终稿、停顿续说和长段。并行源码变动后复跑测试，构建结论限定于所列包。 |
| P8、P10、XF02–XF05 · 换网和收尾 | [受控传输](../apps/voice-input-mobile/tests/xfyun-direct.test.cjs)覆盖两段间换网、会话存续、断流和迟到回包。校验 40 毫秒帧、短尾、一次结束标记、60 秒共 960000 采样及超限。缺尾、早到、取消与无有效文本不写稿。 | 受控通过。模拟连接状态不能证明真实蜂窝网络、外部 Wi-Fi 或物理切网可用。 |
| P8、P10、XF04–XF06 · 拒绝、撤权和失败原音 | 修前握手状态丢失，改为按阶段给排查项。[受控表单和连接](../apps/voice-input-mobile/tests/asr-options.test.cjs)验证授权、掩码、复用配置与拒绝提示。修复异常网关许可可绕过直连重试检查、读取原音时撤权可能卡在识别中的问题。冷启或复网无自动重传，绑定和授权相符才接受主动重试。 | 受控通过。额度和 IP 提示仅供排查。真机撤权、Keystore 读写、备份迁移、完全断网切本机的同构建证据待补。 |
| XF01、XF03 · 仅移动数据 → 本地文稿 | 本批未在关闭 Wi-Fi 后向讯飞发送样音。 | **待验**。独立记录首字、末词、松手与点停、全文和冷启读回。 |
| XF01、XF03 · 仅外部 Wi-Fi → 本地文稿 | 本批未在关闭移动数据后经非家庭 Wi-Fi 向讯飞发送样音。 | **待验**。单独取证，不复用移动数据结论。 |

**复验范围。** 在 `apps/voice-input-mobile` 运行 `npm run android` 只读盘点。Node 22.22.3 下 `npm run typecheck`、`npm test` 均通过，本次包含 Web 布局检查，无跳过。直连传输 24/24，Android 恢复 60/60，其中 `node --test --test-name-pattern='direct iFLYTEK' tests/android-recovery/controller.cjs` 24/24。`npm run test:discovery` 11/11，Android Python 测试 14/14。用原渠道资源执行 `npm run android:build -- -I ../scripts/iat-qa.gradle --offline`、未签名 APK 校验及单独的模块与文案检查。P2–P7、AR01–AR06 沿用原记录。未新增电脑配对、面板实收或光标直写结论。

**下一步。** 用可独占的同包同签交付构建与隔离资料按[设置原图门禁](mobile-settings-overlay-acceptance.zh-CN.md#布局与真机用例)先验假凭据界面和实际手势。真实云测需本批明确外发授权、约定的非敏感样音及本人在设备上配置已开通且有额度的账号。再按[离家用例](xfyun-streaming-acceptance.zh-CN.md#离开家庭网络的补充用例)排除家庭网络、VPN、USB 转发和代理，逐网取证。

**同日较早的受控基线**

**2026 年 12 月 26 日 · P8、P10、XF01–XF06 补充。** [跨网络听写 PRD](voice-input-asr/ANDROID-XFYUN-DIRECT-PRD.zh-CN.md)将移动数据、外部 Wi-Fi、已配对电脑离线后改用本地和中途换网分开验收。在 `apps/voice-input-mobile` 用 Node 22.22.3 运行 `node --experimental-strip-types --test tests/xfyun-direct.test.cjs`（8/8）及 `node --test --test-name-pattern='direct iFLYTEK' tests/android-recovery/controller.cjs`（3/3）。受控传输与隔离存储覆盖流式修订、尾帧、异常、取消及原凭据绑定恢复。未操作设备、录音、调用真实云端或写电脑。下一步核对实际安装和生效去向，分别补[跨网络真机证据](xfyun-streaming-acceptance.zh-CN.md#离开家庭网络的补充用例)。P1–P7、P9、AR01–AR06 无新增实测。

**此前直连候选记录**

本轮只读盘点 Pixel 5 机主的原安装。未更新 APK、未改设置、未录音、未请求真实讯飞，电脑投递为零。直连候选源码和发布用 Android Hermes 包均已验证。包的 SHA-256 为 1664c7c3621aac8c860c77fc4e4ce885dfe10e6708136f3fe99de562aa610717。

| 范围 | 本轮实测 | 判定与后续 |
| --- | --- | --- |
| P8、XF01–XF03 · Android 候选、受控讯飞响应 → 隔离本地文稿 | 原生 Kotlin 编译和 Expo 模块注册通过。受控响应验证录音中字幕修订、40 毫秒 PCM、短尾帧和一次结束标记。控制器仅在有效终稿到达后写入本地文稿，未尝试网关。 | 源码与受控测试通过。待用同签 APK 在关闭 Wi-Fi、电脑和网关不可达的条件下，以授权样音核对真实讯飞、原生字幕时序和全文读回。 |
| P9、P10、XF04–XF06 · 候选源码及隔离存储 | 类型检查、App 回归和发现回归通过。一项需要 Playwright 的布局检查跳过。取消和提前终包不写稿，撤权和换凭据后的旧音频重试被阻断。选择直连后原网关配置、授权和电脑配对值保留。 | 真机设置原图、键盘、冷启、Keystore 写入及系统备份迁移待验。按 [Android 直连子项](xfyun-streaming-acceptance.zh-CN.md#android-讯飞直连子项) 复测。 |
| P1–P7、AR01–AR06 · 原安装与原电脑 | 本轮无设备变更和原电脑实收。 | 原结论保留。未经同包同签原位更新及设备复跑，不标记交付完成。 |

## 0.1.20 识别恢复与面板字幕

| 构建、发送端与目标 | 本轮实测 | 判定与后续 |
| --- | --- | --- |
| P1、P2、P8、P9 · Pixel 5 机主 0 → 原电脑 | [原位更新](../apps/voice-input-mobile/evidence/clean-caption-2026-12-25/owner/install.json)前后均为在线识别未授权，按住触发阻断，麦克风权限已给。经机主选择改为本机普通话，重开设置和回到全屏后[原稿、待处理项和原去向保留](../apps/voice-input-mobile/evidence/clean-caption-2026-12-25/owner/return.json) | 机主恢复通过。未用机主资料录音或投递。原电脑历史[十笔汇总](../apps/voice-input-mobile/evidence/pixel5-retest-2026-12-25/audit/panel-aggregate.txt)不能代替指定句实收。按 P2、P3 核同笔 ID 和面板前后全文，不重发原句。 |
| P3、P5、P6、P8、P10 · 同安装独立用户 → Mac 隔离文件面板 | [实麦回采按住及松手](../apps/voice-input-mobile/evidence/clean-caption-2026-12-25/pixel20/panel-short.mp4)，两个全文入口各一笔。[三笔对账](../apps/voice-input-mobile/evidence/clean-caption-2026-12-25/pixel20/ledger.json)通过，识别区无成功行、无常驻练习行。切回本机再按住能出字，上滑取消未改稿。另有两笔来源未明的隔离单段，已单列、未转投。 | [免长按自动激活](../apps/voice-input-mobile/evidence/clean-caption-2026-12-25/pixel20/panel-stop-start.png)未起录，点停未执行。独立用户已移除，测试监听已关。原生点停、查原 ID、受控静音和真人长段待验。 |
| P3–P5、P7–P10 · 中文 Expo Web fc5cfe10 → 隔离文件及独立网页字段 | [设置、松手、点停、长按取消、查原笔、撤回授权](../apps/voice-input-mobile/evidence/clean-caption-2026-12-25/web/settings.json)及[切焦拒写](../apps/voice-input-mobile/evidence/clean-caption-2026-12-25/focused/focused.json)受控通过。成功反馈不占额外文字行。 | 识别和接收为模拟。实际声振和原电脑目标待验。XF01–XF06 无真实外发，AR01 仅核设置，AR02–AR06 无新真机结论。 |

### 振动模式反馈与面板暂停恢复

[本次修复与逐项验收](../apps/voice-input-mobile/evidence/feedback-and-receiver-2026-12-25/acceptance.zh-CN.md)按构建和实际目标记账。Pixel 5 原 0.1.20（20）只读盘点为振动模式、扬声器媒体 3/25，原 APK 指纹一致。旧代码在该状态阻止试听和结果音。候选改为振动下按媒体音量播放，静音和录音输出限制保留。Android 策略测试、Chrome 三种试听的数字音轨及重点回归通过。真机听感、震动和实录输出待验。

P2、P3、P5、P9 在受控 Chrome 复测暂停、恢复、换面板、两种停录、全文和原 ID 查询。已配对、在线可写、实际接收分别判定。在同一面板恢复前不发，换面板后需要明确重选。设置指向电脑端 OpenDesk 语音输入接收器的「接收文字」。原电脑未试发，历史指定原句实收仍未知。首轮 APK 已构建并验同签，更新后最终重打包受工作区讯飞原生模块编译问题阻断。未经实装，P1 与 P7 真机结论不更新。P4、P6、P8、P10、XF01–XF06 与 AR01–AR06 沿用原记录。

### 0.1.20 无声反馈续查与源码修复

机主报告投递无声。[本轮验收及证据](../apps/voice-input-mobile/evidence/delivery-audio-2026-12-25/acceptance.zh-CN.md)单列旧安装、源码回归和受控 Web。Pixel 5 仍为同一 0.1.20（20）安装，21:27 只读检查为系统振动、扬声器媒体 3/25、勿扰关闭。旧代码在该条件下拦截提示音。历史无声那一笔的系统状态、App 声振实值和原电脑回执仍待查。未操作机主界面、未改偏好、未发测试文字，也未安装本轮代码。

| 编号与构建范围 | 实测 | 结论与下一步 |
| --- | --- | --- |
| P7／SF04、PF02 · 源码及 Android 发布 JS | 连录时旧笔音效和当前字幕分离。结果待麦克风释放，已开始的 Android 短音在下次开麦前有界等待。系统或播放器拦截时在首页原状态区说明。队列回归及 Hermes 音效资源打包通过。 | 真机可听仍待验，机主旧安装的无声报告未结案。在同机比对三种试听和真实隔离面板投递，使用音轨或现场听感与同笔账本核对。 |
| P3、P5、P7、P9 · 受控 Web → 隔离面板 | 中文设置、两种停录、约 53 秒取消和原 ID 查证复跑通过。明确零写的单段即使后一笔已成功，重载仍可按原文和格式复制。派发层禁止 OpenDesk 待查重发。 | 原配对最近的明确零写单段可复制。未派发恢复用「发送本段」。已拒绝后的一键重发待接收端提供永久零写与去重契约。原生点停、实际声音、设置原图和原电脑全文不由本轮 Web 签核。 |
| P1、P2、P4、P6、P8、P10、XF01–XF06、AR01–AR06 | 只读盘点同一原安装，未使用原电脑或真实消息框。 | 沿用下文及 [0.1.20 实测](#0120-识别恢复与面板字幕)。原配对历史实收仍未知，正式直写、独立 LF、撤销及其余真机条件不变。 |

## 0.1.19 及更早交付摘要

Pixel 5 原图标「语后本机」当时原位更新至 0.1.19（19）。该批归还时机主选中本机普通话。0.1.17 只有松手后才启动本机识别。相同样音在 0.1.19 的[普通文稿](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/long.mp4)和[电脑全屏](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/panel-long.mp4)均在第一句未完时可读，按住 53.5 秒，松手前仍有新字。详见[分项证据](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/acceptance.zh-CN.md)。

**[中文 Web 设置回原稿和连续两段](#中文设置回原稿与连续输入)已受控通过，当时手机尚未安装该批修复。** 当时计划等独占时段，按[原机条件](#0119-设置退出与续录)核对设置、返回原稿和实际声音。0.1.19 的 Android 自动激活未进入录音，无样音开放环境回采出现额外落稿。用受控声场分别测纯静音、背景人声和真人 VO-08 五句各两遍，按[原生计时条件](voice-input-ui-acceptance.md#按住麦克风即时识别)分别核对实际开口、首个可读字、终稿和实写。真实讯飞沿用 [XF01–XF06](xfyun-streaming-acceptance.zh-CN.md#关键-ui-测试条件)，需新增授权。

**历史复测。Pixel 5 原生 0.1.17 → 同一 Wi-Fi 的 Mac 隔离文件面板实收 5 笔。** 两个全文入口各 1 笔，松手与点停止各 1 段，另 1 笔全文用于丢回执测试。查原 ID 零重发，[成功后直接回到首页](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/lookup-success.png)。机主原配对电脑在线、面板可写，原图形面板本次实收仍未独立读回。 当前通用 Mac 光标直写、独立换行和撤销保持关闭。测试监听已结束，下面的成功记录只证明对应测试时段。

0.1.17 时的待查问题为机主反馈句末或近一分钟才出字。本次已证实现有本机路径的原因。历史会话的网络上传时机没有同段证据。

**P2、P3 原目标仍待验。** 本次独占时已核对机主原配对、面板去向及本机普通话。在原电脑确认能隔离测试文稿并读回面板全文，记下写入前基线和对照。用无敏感测试稿实发，逐笔记录终稿、请求类型、实际追加、回执和截图。原笔状态不明只查原 ID。无法隔离或看不到目标正文时保留原配对、私稿及待验状态。

[产品功能树](voice-input-product-requirements.md#3-需求与功能树) · [P1–P10 真机条件](pixel5-retest-2026-12-25.zh-CN.md#关键-ui-测试条件) · [XF01–XF06 讯飞](xfyun-streaming-acceptance.zh-CN.md) · [直写、CS05 与 AR01–AR06](voice-input-ui-acceptance.md)

## 中文连续发送与声音反馈复测

2026 年 12 月 25 日，P2、P3、P5、P7、P9 续验。Pixel 5 机主 0 [只读盘点](../apps/voice-input-mobile/evidence/p5-recovery-2026-12-25/inventory.json)仍是原应用 0.1.19（19），本轮源码改动未装机。原配对曾在线可写。机主 Mac 图形面板不能独立读回，本轮发往原电脑 0 笔，既往那句话是否写入仍未知。正式消息输入框、独立 LF 和撤销继续安全阻断。无聊天消息提交。

| 构建与实际目标 | 预期及本轮实测 | 结论和证据 |
| --- | --- | --- |
| 中文 Expo Web，模拟识别与接收端，隔离文件面板 | 松手、点停止各追加本段和一个 LF，连接浮层和更多操作各追加一份全文。四笔对应四个 ID，实读正文及对照符合。首页直接显示结果，零投递窗，电脑成功音请求各一次。 | 受控通过。[中文原图和逐笔记录](../apps/voice-input-mobile/evidence/p5-recovery-2026-12-25/acceptance.zh-CN.md) · [原速录屏](../apps/voice-input-mobile/evidence/p5-recovery-2026-12-25/panel/panel.webm) |
| Expo Web，受控浏览器字段与回执 | 修前单段及全文待查误给复制，离线重选缺原因。修后原 ID 查询、明确零写复制、迟到成功保留新设置、离线重开提示恢复。切焦拒写，失败音请求一次，关声无播放请求。 | 受控通过。[测试摘要](../apps/voice-input-mobile/evidence/p5-recovery-2026-12-25/verification.json) · [中文拒写](../apps/voice-input-mobile/evidence/p5-recovery-2026-12-25/focused/web-focus-lost-after-capture.png) · [离线重开](../apps/voice-input-mobile/evidence/p5-recovery-2026-12-25/after/offline-reloaded.png) |

### 中文设置回原稿与连续输入

2026 年 12 月 25 日续验。**中文 Web 已能从设置回到原稿，连续两段各写一次。** [本批原图、预期、实测及逐笔结论](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/acceptance.zh-CN.md)和[核对摘要](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/verification.json)对应同一份 Web 构建，实收 JS 摘要前八位 d9922cfa。识别和接收服务均为模拟。

| 构建、发送端与实际目标 | 预期及实测 | 判定和证据 |
| --- | --- | --- |
| Pixel 5 机主用户 0，0.1.19（19） | [只读盘点](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/inventory.json)确认安装摘要与上次一致。没有新独占时段，设备变更和原电脑投递均为 0。 | **原电脑面板和消息框仍待验。** 之前的[三笔真实收件](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/ledger.json)来自隔离用户和 Mac 文件面板。 |
| P9、P2 中文 Expo Web，已有测试配对 | 主页、故障齿轮和更多操作进入设置，切页回顶、退出回焦。电脑连接显示生效识别方式、麦克风、提示音和面板去向。菜单快速回车曾误触全文，修后四次均零请求。 | E01、E02、S01–04 对应 Web 子项通过。[设置与布局](mobile-settings-overlay-acceptance.zh-CN.md#中文设置回原稿与防误投) · [焦点轨迹](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/web/menu-focus.json) |
| P3、P5、P7、P8、P10 中文 Web → 隔离文件 | 模拟 WSS。松手、点停止分别追加本段加 LF。52.788 秒仍可见「北站见」，52.992 秒上滑取消，未追加。独立连接浮层单击全文写一次，丢回执后只从更多操作查原 ID，查证成功自动收菜单。 | 三笔均 APPLIED / PROVED，对照不变，无自动发送窗。成功、成功、待查、查证成功各请求一次对应提示音。[原速录屏](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/web/settings.webm) · [账本](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/web/settings.json) |
| P4、P5、P7 中文 Web → 独立浏览器字段 | 模拟 HTTPS 整段。松手、点停止将「甲乙」依次写成「甲明天见。乙」「甲明天见。改到周日。乙」。光标 1 → 5 → 10。第三笔切焦后拒写，另一框、对照未变，零提交。 | 仅受控网页通过。两次成功、一次失败，零自动窗。[原速录屏](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/focused/focused.webm) · [字段和回执](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/focused/focused.json) · [声音去重与关声](../apps/voice-input-mobile/evidence/p9-zh-2026-12-25/sound/verification.json) |

旧图中提示核对的设备为兼容固定框，面板及支持安全直写的目标均未进入旧预览。原生免长按激活和点停、长按取消需用交付构建复测。取得独占时段和可隔离读回的原电脑文稿后再验真机音效、无底窗及同笔收件。原消息框仍需编辑器在实际编辑时原子校验原字段、全文、UTF-16 选区、连续有效捕获和期限，按 [Mac4g](native-direct-input-run.zh-CN.md#mac4g-跨应用执行与取证) 复验临写变化。

## 目前做到哪一步

**P1 · 12 月 25 日 USB 清理。** [机主安装清单和同包预检](android-usb-update-acceptance.zh-CN.md#2026-12-25-机主清理与更新预检)记录卸载 52 个旧测试包。清理前后保留「语后本机」0.1.17 与标准包，二者的安装指纹和首装时间均保持。0.1.18 在机主用户下仅做同签预检。该次清理未安装 0.1.18，配置和原目标实收按下列各次实测记录判定。

| 范围 | 可复核的结果 | 仍缺的证据 |
| --- | --- | --- |
| P1 手机实装 | [0.1.20 机主恢复](#0120-识别恢复与面板字幕)已完成。此前 Pixel 5 机主 0「语后本机」[0.1.17](#0117-真机投递与成功界面) 后继续[原位更新到 0.1.19](#0119-按住说话时的字幕)。此前 USB 只读复核 0.1.15（15）。实装 APK 的 SHA-256 与[原安装记录](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/apk-verification.json)一致。首次只读首页仅见「面板文稿」「未识别到内容」。升级和冷启保留机主文稿、配对、权限和可见偏好。 | 隐藏地址及完整升级矩阵仍缺证。[原位更新 U01–U10](android-usb-update-acceptance.zh-CN.md) |
| P2、P3、P5 原生配对与面板 | [0.1.20 三笔隔离实收](#0120-识别恢复与面板字幕)按实写和字幕分别核对。[实体 Pixel 和 Mac 同一 Wi-Fi](pixel5-lan-delivery-2026-12-25.zh-CN.md)用独立 Android 用户和文件面板。0.1.11 发现、错码拒绝及前导零六码通过。0.1.14 更多操作单击全文，0.1.15 沿用配对、连接浮层单击全文、实麦回采松手自动单段、取消零追加。复核[五笔原账本](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/panel-ledger.json)，仅末两笔属于 0.1.15。 0.1.17 另有[五笔原生实收](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/ledger.json)、手填、重连、离线重选、取消、原 ID 查询和成功无浮窗。 | 原电脑图形面板、换址去重与完整迟到回执矩阵。 |
| P2、P3、P5、CS05 正式网页 | 早前用真实 OpenDesk 接收代码和隔离文件面板，四笔全部读回。修复断开后首页误显示「电脑直写」。 | 标题已随 0.1.17 实装。[中文 Web 离线重开](#中文连续发送与声音反馈复测)已修复，真机原因提示待验。 |
| P4、P5 光标与防误写 | 12 月 4 日两台 Mac 有 TextEdit 正例，5 日再测发现临写前切焦或改文可误写。当前[安全检查](../apps/desktop-receiver/tests/p4-focused-input-review.zh-CN.md)保留阻断。[独立网页两次编辑与切焦拒写](#中文设置回原稿与连续输入)已读回。 | 待正式编辑器在同一次操作核对原字段、全文、UTF-16 选区及捕获连续性。再测两种停录、一个 LF、范围撤销、切焦后切回零误写。 |
| P6、P7、P9 手势、声音与布局 | [0.1.19 设置整图](mobile-settings-overlay-acceptance.zh-CN.md#0119-设置原图复核)已验默认竖屏短页收边、长页滚动及振动模式提示。[0.1.15 原生分项](pixel5-lan-delivery-2026-12-25.zh-CN.md#分项结果)已验标准字号页签单行、短卡、选电脑全屏、侧栏滚动和全屏取消。[中文 Web 侧栏、返回与提示音请求](#中文设置回原稿与连续输入)受控通过。 | 八向近远档、回中、真实可听反馈、大字、长名、横屏、键盘、读屏。保留[侧栏与独立底部浮层两套检查](mobile-settings-overlay-acceptance.zh-CN.md)。 |
| P8、P10 识别与恢复 | [0.1.19 本机实测](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/acceptance.zh-CN.md)短段可见、长段更新、上滑取消、隔离面板松手通过。[中文 Web 模拟跟读及长按取消](#中文设置回原稿与连续输入)已核原稿与面板。此前 [0.1.16 同签候选和隔离流式复测](../apps/voice-input-mobile/evidence/xfyun-streaming-2026-12-25/acceptance.zh-CN.md)修复预设缺失、尾音多读、网关节拍累积误差和异常终包。12.4 秒合成音频在停录前已有 99.29% 到模拟上游。0.1.15 有一段实麦准确，另有长句错识。 | 0.1.16 未安装，0.1.17 已含该轮流式改动。机主本轮选中本机普通话。网关未随该轮重启。历史语音的实际路由、真人准确率、免长按、纯静音、真机讯飞完整采样和真云终稿待验。历史 4 次真实外发额度已用完。 |
| AR01–AR06 文字整理 | [历史固定音频及改字](../apps/voice-input-mobile/evidence/mac96-ego-refinement-recheck-2026-12-04/acceptance.zh-CN.md)有证据。 | 当前手机同段真实 ASR、模型实际改字、安全原框及回执闭环待验。需独立授权和 P4 的安全目标。 |

## 0.1.19 按住说话时的字幕

**P1、XF01。** 原包同签 0.1.17 → 0.1.18 → [0.1.19 实装](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/b19/usb-update.json)。[回机主](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/b19/owner-return.json)确认可见原稿、待处理录音、麦克风、本机普通话、配对和面板去向均保留。原机主全屏已恢复，临时用户和隔离监听已清场。本批未重取密钥、未请求真实云服务。

**P8、P10、XF02–XF06。** [真机原图、原速录屏及逐项判定](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/acceptance.zh-CN.md)区分本机回采、模拟上游、网页字段和实体 Mac 隔离文件面板。[短段](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/short.mp4)首句未完[已读到「今天我」](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/short-first.png)，短停后看到改口，停录指示至终稿 1291 毫秒。普通长段[松手前见「北站见」](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/long-52600.png)，[重开 274 字一致](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/reopen.json)。普通与全屏的字幕区各观察到 96、90 次变化，最大间隔 1600、1887 毫秒，变化次数包含可能的重绘。两次长段的[录屏时序](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/timings.json)从停录状态到可见终稿分别为 1589 和 1177 毫秒。全屏「时经过」听成「石家路」，逐字准确失败。原生上滑取消无追加。[无样音的开放环境](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/ambient-result.json)本地 494 → 509，零落稿预期失败，未发往电脑，不能归因为纯静音误识。真实开口和真实讯飞均未计分。隔离 WSS 在 53 秒内停前已转交 99.53% 的采样。仅停后回字的反例判即时失败。

**P2、P3、P5。** 0.1.19 独立用户从正式 App 发送到本次 Mac 隔离文件面板。[三笔账本](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/ledger.json)含松手自动单段和两个单击全文，均核对实际先后全文、独立对照、唯一应用与 APPLIED / PROVED，成功无浮窗。点停仅网页和历史版本有正例。机主原图形面板实收、P4 通用 Mac 光标和 AR01–AR06 均不据此签核。

### 0.1.19 设置、退出与续录

12 月 25 日补充离线复核。**设置整体验收待验。** 本次对照源码、实装记录、原图及已有计数，没有新增设备操作、录音或外发。查[需求与用例对应](voice-input-product-requirements.md#设置任务与操作入口)和[同屏原图、像素与缺口](mobile-settings-overlay-acceptance.zh-CN.md#0119-设置原图复核)。

| 构建、发送端和实际目标 | 预期与实测 | 判定与下一步 |
| --- | --- | --- |
| P1、P2、P8 · 0.1.19 机主 0 → 原配对图形面板 | 原图标重开应保留已存状态。[冷启](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/b19/owner-cold.json)及[归还](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/b19/owner-return.json)记录原稿匹配、待处理保留、本机普通话、麦克风、同一电脑和面板可写 | 可见项通过。本批未向原电脑发送。偏好逐项、隐藏授权绑定和断网复网见 [P1／S06](mobile-settings-overlay-acceptance.zh-CN.md#权限与冷启的跨页对照)。原面板先隔离再核全文 |
| P9、P8 · 0.1.19 独立用户 → 本地文稿 | 应辨认服务、许可和下一段去向。[本机已选且网关在线](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/voice-top.png)，已授权对应麦克风。[未配对](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/devices.png)与[配对后](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/connections-top-masked.png)均选本地。[滚到末端](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/connections-end-masked.png)时页签固定，内容上移 44 px，电脑页短态和长态末端尾距各 35 px | 默认竖屏可见状态和上述几何通过。短页仍有成片余白。E01／E02 两入口、VS01 草稿与授权、S01–06 命中、回焦、键盘、大字横屏和独立浮层待验 |
| P3、P5、P6、P7 · 0.1.19 独立用户 → 隔离 Mac 文件面板 | [首页](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/panel-ready.png)应同时辨认本机字幕与面板去向。选面板后[松手](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/panel-long-final.png)、[连接浮层](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/full-sheet.png)、[更多操作](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/full-more.png)均[实收一次](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/ledger.json)。[上滑取消](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/pixel19/cancel.mp4)在本地稿上复核。设备页有系统振动模式提示 | 三笔通过，取消未改本地稿。原生自动激活失败，点停和同版待查恢复待验。八向拖动、提示音及震动仍需现场核对，录屏无音轨 |
| P8、P10 · 正式 Web 1d787e19… → 隔离网页字段，另测 Android 控制器 JS → 模拟上游 | 应区分送音、回字和读到新词。[Web 最终记录](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/web/final/results.json)的 56 张有中间字截图末词可见，另 1 张无中间字。[模拟链路](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/wss/verified-long.json)停前上游收到 99.53%，首次 JS 预览 396 ms | 仅上述分项通过。[仅停后回字](../apps/voice-input-mobile/evidence/voice-live-2026-12-25/wss/verified-final-only.json)判即时失败。真机实测不使用 JS 计时替代声学开口。原型及 Web 四页按[各构建归档](mobile-settings-overlay-acceptance.zh-CN.md#分平台及构建判定)独立复测 |

**保留两处差异。** 0.1.17 [面板待查](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/lookup-original.png)仍出现复制按钮，按 [CS07–08](voice-input-ui-acceptance.md#电脑与本地文稿状态验收)的待查仅查询要求失败，原 ID 查证成功与零重发分项保留。当前电脑失败录音提供「重试并保存到本地文稿」，[仅重试识别与恢复原目标](mobile-settings-overlay-acceptance.zh-CN.md#失败后回到原稿)仍缺独立证据。两项均须在待交付构建复查。

**下一批按依赖执行。** 先用隔离资料走 [P9 → P8 → P1](pixel5-retest-2026-12-25.zh-CN.md#设置复测顺序)，再查免长按、受控静音、真人和声振。AR01 可先测配置及本地试运行。真实讯飞和模型分别需本批明确授权。P4、P5 的安全原框可验证后才测真实直写、独立 LF、撤销及 AR02–06。

## 0.1.17 真机投递与成功界面

**P1 · 实装范围。** 2026 年 12 月 25 日，机主同意独占后，USB Pixel 5、Android 13、用户 0。从「语后本机」原图标冷启 0.1.15，刷新原配对确认可写。核对拉取的实装 APK 与原安装摘要、两包签名、包名、版本、Launcher、嵌入 Hermes、11 项声音、模型、原生模块及讯飞预设。17 时 17 分原位覆盖至 0.1.17（17），安装后 APK 摘要匹配，首装时间仍为 12 月 5 日 19 时 04 分 27 秒。原图标首次启动、再冷启，机主正文可见文本、原电脑名称与地址、下一段目标、麦克风授权、本机普通话、待处理录音项、可见偏好一致。两处连接界面均为「已配对 · 在线 · 可写入面板」，无需重新配对。回到机主后又对正文并恢复原全屏。隐藏的在线识别地址、授权范围、飞行模式、读屏、异常安装矩阵未完整核对，U01–U10 仅分项。0.1.16 未安装，本次实装包含该轮流式修改。后续工作树修改与其他候选另记。

[未签名检查](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/unsigned.json) · [同签候选与实装指纹](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/signed.json) · [构建时源码摘要](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/source.sha256) · [机主脱敏检查、隔离面板计数及布局](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/checks.json)

**P2、P3、P5 · 目标与口径。** 机主原配对指向另一台设备，更新前手机出现过「已写入面板文稿」，无待查菜单。无法从这台 Mac 读取对应图形面板、原 ID 及先后全文，所以不认定机主刚才的某一句已经抵达。未发送机主文稿。以下五笔由同一台 Pixel 5 的临时用户经同一 Wi-Fi 发往这台 Mac 的独立 OpenDesk 文件面板。接收实现为 6c188234 的 internal/voiceinputingress。A 与 B 两个面板分别从空白开始，共用同一测试配对，绑定不同。B 的测试进程只在正常写入并生成证明后将首个响应替换成 503。正文按手机实际保存值和终稿对账，区间按 UTF-8 字节计。每笔都核对 deliveryId、receiptId、APPLIED / PROVED、目标标识、摘要、写入前后全文与独立对照。5 笔均匹配，已关闭测试进程，临时用户已移除。未调用外部语音和文字服务。

| 入口和原图 | 预期 | 实测与判定 |
| --- | --- | --- |
| P2 [手填错码](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/wrong-masked.png) → [前导零六码](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/paired-masked.png) | 拒绝错码，正确码只建一条信任，配对本身不发稿 | 信任数 0 → 1，默认本地，面板写入 0，通过。 |
| P3 [电脑连接 → 发送当前文稿](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/full-sheet.png) | 一次点击，一笔全文，无核对与成功窗 | A 的 draft b9901810，回执 ced8dedf，范围 [0,18)。首页语音区反馈，通过。 |
| P3 [更多操作 → 发送到电脑](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/full-more.png) | 同一文稿再主动发送一次，使用新 ID | A 的 draft cf8e1edc，回执 23899531，范围 [18,36)。两次全文都与手机已保存文本逐字相符。键盘将测试串中的部分字符转换成全角等形式，原始按键串不作比较基准。通过。 |
| P5、P6 [选电脑后上滑取消](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/cancelled.png) | 选择和取消均零追加 | A 始终 2 笔，显示「已取消本段」，通过。 |
| P3、P10 [实麦按住松手](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/release.png) | 仅发本段及一个尾 LF，发送后可继续录音 | A 的 segment a9cafd6f，回执 3a4e30c5，范围 [36,80)。录音中仍 2 笔，松手后变 3 笔。投递通过。会议纪要样音出现明显错词和漏词，识别准确性失败。 |
| P3、P10 [语音区激活](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/startstop.png) → [点停止](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/stopped.png) | 仅发当段，成功不弹窗 | UI Automator 激活语音区后实触「停止」。A 的 segment ce716164，回执 0975098a，范围 [80,138)。录音中仍 3 笔，停止后变 4 笔。终稿「这是第二段本地文稿，请保留标题和换行。」带一个尾 LF。投递通过。两段均为扬声器样音由手机实麦回采，本机普通话识别。未做真人或 TalkBack 验收。 |
| CS05 [离线重选](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/offline-choice.png) → [恢复原面板](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/reconnected.png) → [另一次恢复时换面板](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/second-restored.png) | 离线选回已用电脑只保留意图，同一面板复连才恢复自动送达，换面板留在本地 | 暂停测试进程后冷启，切本地再选电脑，标题「电脑离线」。恢复并重开后为「面板文稿」，A 仍 4 笔。另一次关闭监听后重绑，选中「本地文稿」，B 仍 1 笔。去向和计数通过。首次离线截图语音区仍为本机离线识别提示，网络原因未同步显示，CS05 反馈仅部分通过。 |
| C11.2、P5 [待查原笔](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/lookup-original.png) → [成功瞬间](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/lookup-success.png) → [再次打开菜单](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/lookup-closed.png) | 已写入但回执丢失。重开后按原 ID 查证成功，无成功浮窗、遮罩或关闭步骤 | B 的 draft e611ac9b，回执 2a407c1b，范围 [0,120)。1 POST，1 GET，同一原笔。GET 后先截图，未点关闭或返回，首页语音区直接反馈，菜单撤下「查看投递」，仍只有 1 笔。通过。待查时面板仍有「复制待确认文字」，CS08 另验。 |
| P9 [侧栏](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/drawer-masked.png) → [滚动至尾](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/drawer-end-masked.png)和[独立连接浮层](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/paired-masked.png) | 简中四页签单行，侧栏贴安全区，尾距不超过 14 dp，连接浮层单验 | 1080 × 2340，440 dpi。外框 y=136–2208，标题及页签固定，内容移动 44 px，末项至白面底 33 px，约 12 dp，左下无遮挡。独立浮层保留手动全文入口。标准字号通过。 |

[五笔账本及原 ID 轨迹](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/ledger.json) · [面板 A](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/panel-A.md) · [对照 A](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/panel-A-control.md) · [面板 B](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/panel-B.md) · [对照 B](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/pixel/panel-B-control.md)。已逐张打开所列结果图。连接页遮挡私址、验证码和键盘，机主私稿原图不收录。

### 复现与防止回归

- **F5.3、F5.5。** [修前成功底窗](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/before-popup.png)是查询原笔结案后留下的投递窗。旧代码只把焦点移到回执标题，旧测试反而在窗内找成功文字。把断言改为成功后窗口消失，修前等 8 秒仍失败。现在只在可信应用证明成立时自动收起当前投递窗，状态在首页已有语音区显示。未决、失败保留恢复动作。回归须在任何手动关闭前检查首页、弹窗、遮罩和写入次数。详见 [C11.2](voice-input-ui-acceptance.md#c11-投递入口与原-id-查询)。
- **P2。** [原选中项](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/before-04-reselected.png)复网后[落回本地](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/before-05-reconnected.png)。离线缺少面板能力时，原逻辑清空两个批次字段，界面虽选电脑，重开后丢失选择。现把明确选择过的可写面板和配对身份关联。[离线重选](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/after-04-reselected.png)只记意图，[复连成功](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/after-05-reconnected.png)须同身份、同批次、同面板、认证可写。切回本地撤销意图。[修前](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/before-steps.json)和[修后状态](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/after-steps.json)均无自动录音或投递。Web 单选控件补齐选中语义。下一段去向只在电脑连接页展示，避免挤占其他设置页。聚焦直写模式的连接页不显示投递按钮。
- **本批 Expo Web。** 390 × 844，合成音轨和受控终稿。第一次模拟离线，恢复走真实认证，第二次关闭监听并重绑。取消零写，[待查](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/11-reopened.png) → [原笔查证](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/12-proved.png) → [重开](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/13-no-replay.png)。同一 Mac 的隔离面板实收 1 笔 segment f2969d5c，回执 fa2332a7。首次 POST 和自动 GET 的回复受控丢失，用户主动 GET 后仍只写 1 笔。调试中的七号、八号各一笔单列，最终九号仅计一次。[17 个检查点](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/steps.json) · [账本](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/ledger.json) · [实际面板](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/panel.md) · [对照](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/control.md)。设备栏[展开](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/09-unconfirmed.png)遮住部分正文，[收起](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/10-visible.png)后全文可见，[测量](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/web/layout.json)正文宽 360，左右各 15，分隔线 y=364，无横向溢出。
- [回归记录](../apps/voice-input-mobile/evidence/panel-reselect-2026-12-25/regression.txt)区分实装构建和后续工作树。真机 P4 仍受安全目标限制。P6 八向、P7 振动模式下实际声音、P8 及 XF01–XF06 真机流式、P9 大字长名和读屏、P10 识别恢复与 AR01–AR06 同段实测沿用各自门禁。

## 本轮配对和发送实测

以下为早于 0.1.17 的四笔网页测试。下文所记离线重选失败已在上节复验。

正式 Expo Web 简中 390 × 844、Chrome 与接收端在同一台 Mac。网页经项目的接收桥连接本机局域网接口。接收端是 OpenDesk 源码 `internal/voiceinputingress`（6c188234），用独立配置、测试进程和文件面板。实际使用配对、认证、传输和 SQLite 回执。模拟音轨与预设终稿只用于验证自动投递，不采集真实麦克风，不请求云服务。断开操作关闭测试监听，恢复时重新绑定面板。原配对电脑、手机及其他应用均未收到本批测试文字。

| 测试和原图 | 预期 | 实测与结论 |
| --- | --- | --- |
| P2 [错误码](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/01-wrong.png) → [正确码](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/02-paired.png) → [选择](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/03-selected.png) | 手填、错码可恢复、前导零六码只建立一笔，选择零发送 | 403 并提示核对，正确后仅一台，先留本地，选中后显示「面板文稿」。写入 0，通过。 |
| P3 [更多操作 → 发送到电脑](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/04-sent.png) | 一次点击，全文 A 原样写入 | draft 765f601b，字节 [0,45)，共 1 笔，通过。 |
| CS05 [原错误](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/before-offline.png) → [修后首页](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/05-home.png)和[连接浮层](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/05-offline.png) | 离线保留设备名，首页不声称能直写 | 修前首页「电脑直写」与连接页「离线」冲突。修后「电脑离线」及原设备名，全文 A 不变，通过。 |
| P2、P5 [恢复](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/06-restored.png) | 原身份重连，原笔零补发 | 配对批次和电脑身份未变，恢复「面板文稿」，仍为 1 笔，通过。 |
| P3 [电脑连接 → 发送当前文稿](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/07-received.png) → [重开](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/08-reopen.png) | 一次点击，全文 B 只写一次 | draft 4b156fea，[45,96)，重开仍为 2 笔，通过。 |
| P3 [按住中](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/09-live.png) → [松手](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/10-hold.png) | 录音期不写，松手只发本段 | 2 → 3 笔。segment afcde830，[96,124)，末尾一个 LF，通过。 |
| P3 [录音中](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/11-live.png) → [点停止](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/12-stop.png) → [再重开](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/13-final.png) | 键盘激活语音区后点「停止」，只发本段 | 3 → 4 笔。segment 7cad4100，[124,155)，末尾一个 LF，重开仍 4 笔，通过。 |

[13 个检查点与网页回执](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/checks.json) · [四笔目标前后全文、回执和写入范围](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/ledger.json) · [面板原文](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/panel.md) · [对照](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/control.md) · [源码摘要](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/source.sha256) · [回归结果](../apps/voice-input-mobile/evidence/mac-panel-reconnect-2026-12-25/regression.txt)

逐笔比对 deliveryId、receiptId、目标前后全文、UTF-8 区间和摘要。四个不同 ID 均为 APPLIED / PROVED，对照全程不变。两份手填全文均无尾换行，面板按原文紧接追加。关闭监听时测试进程清空内存设备列表，检查点中 devices 为 0，网页仍保留原配对。恢复后四笔的配对批次一致。原图均已打开复核，地址和配对码区域在截图时遮蔽。末段截图中展开的设备栏遮住部分文稿，全文以逐笔读回核对，窄屏正文可见性留给 P9 复查。

**复测范围。** 离线冷启可能缺失面板能力。原工具栏把有电脑且未识别为面板的情况都显示为直写。本次仅调整标题和副标题的显示优先级。离线切到本地再恢复仍为本地。另试过离线冷启、切本地、在能力未知时重选电脑，复网重开后 8 秒内未等到「面板文稿」。这条分支未通过，实际去向待 P2 复查。不得仅凭未知目标授予自动发送权限。类型检查通过，重点单测 30 通过、独立 OpenDesk 调用专项 1 跳过，网页 UI 7 通过。

## 为什么早期记录也写过成功

- 12 月 2–3 日，[早期固定接收框](../apps/voice-input-mobile/evidence/pixel-mac96-2026-12-02/OPENDESK-RECEIVER-ACCEPTANCE.zh-CN.md)有六笔显式实收。[正式目录后续版本](../apps/voice-input-mobile/evidence/opendesk-receiver-2026-12-03/ACCEPTANCE.zh-CN.md)测过暂停恢复与重启，跨地址查询曾失败。
- 12 月 3–4 日，[单机实写](../apps/voice-input-mobile/evidence/focused-input-resumed-2026-12-03/takeover/acceptance.zh-CN.md)及[双 Mac 直写](../apps/voice-input-mobile/evidence/reception-state-2026-12-04/acceptance.zh-CN.md)证明当时特定目标可用。12 月 5 日[临写前竞态](../apps/voice-input-mobile/evidence/mac4g-cross-app-focused-input-2026-12-05/acceptance.zh-CN.md)改变了后续交付判断。
- 12 月 25 日，[0.1.9 隔离模拟器](../apps/voice-input-mobile/evidence/pixel5-retest-2026-12-25/isolated/acceptance.zh-CN.md)和 0.1.11 真机仍把全文当作单段，0.1.14–15 改成单击发送 draft。后续[讯飞优化](xfyun-streaming-acceptance.zh-CN.md)验证了另一段链路。

接续时在本页更新当前结论、版本、发送端、目标和下一步，附同批证据。原编号保持不变，旧批次只保留它能证明的范围。

---

## 历史记录 · 12 月 25 日早期网页复核及原生续测

**Pixel 5 原生续测。** [0.1.15 实装、单击发送和隔离 LAN 的全文对账](pixel5-lan-delivery-2026-12-25.zh-CN.md)。以下保留前一轮网页和历史证据。

**本轮完成正式 Expo Web 的布局改动和重点回归。Pixel 5 仍运行原位安装的 0.1.11（11）。原配对电脑的实收、原生聚焦直写、自动文字修复后实写仍未签核。** 本轮没有操作手机触屏、替换安装、调整原配对、发送私人文稿或调用外部语音及文字服务。

### 现有证据的范围

| 环节 | 有证据的结果 | 还缺的同批验证 |
| --- | --- | --- |
| 局域网发现和配对 | [12 月 4–5 日的实体 Pixel 与隔离 Mac](../apps/voice-input-mobile/evidence/lan-pairing-2026-12-04/acceptance.zh-CN.md)跑过发现、错码、正确码、手填、冷启和换端口去重。0.1.11 保留原配对。 | 用待交付 App 和接收器重走真实局域网发现、配对和重连。在线只代表认证和网络状态。 |
| 面板与显式发送 | [0.1.9 隔离模拟器](../apps/voice-input-mobile/evidence/pixel5-retest-2026-12-25/isolated/acceptance.zh-CN.md)显式发送一次，文件面板读回一致且同笔回执为 APPLIED / PROVED。该笔请求类型为 segment。 | 原配对只显示可写 OpenDesk 面板，0.1.11 未发测试稿。面板自动收段、显式发送多段全文要分开查目标全文、请求类型和回执。 |
| 电脑光标直写 | [历史 Pixel 与 TextEdit](../apps/voice-input-mobile/evidence/reception-state-2026-12-04/acceptance.zh-CN.md)有样音实写证据。[后续测试](../apps/voice-input-mobile/evidence/mac4g-cross-app-focused-input-2026-12-05/acceptance.zh-CN.md)复现最后派发时改文或切焦仍可能误写。 | macOS 通用辅助功能缺少同时校验并写入的能力，当前接收器封闭新直写、换行和撤销。待有可执行条件写入的目标，再复跑原框和对照框。 |
| 离线与讯飞识别 | [0.1.10 有一段实体麦克风回采后本地落稿，0.1.11 样音标点恢复](../apps/voice-input-mobile/evidence/xfyun-pixel5-2026-12-25/acceptance.zh-CN.md)。讯飞命令行验证 4/4，三段有声终稿正确和一段静音空结果。手机 WSS 握手及免重编译切换有证据。 | 当前安装版的实麦短句和专名质量待验。手机实麦走讯飞并保存、重开还未闭环。四次外发授权已用完。 |
| 文字模型修复 | [历史 EGO 窄屏](../apps/voice-input-mobile/evidence/mac96-ego-refinement-recheck-2026-12-04/acceptance.zh-CN.md)的固定音频经 FunASR 和千问，将「马克当」修为 Markdown 并写入 TextEdit。 [历史 Pixel](../apps/voice-input-mobile/evidence/r2.2-native-lan-android/ACCEPTANCE.zh-CN.md)有真实模型手动审阅证据。 | 当前 Pixel、当前接收器同一段的真实 ASR、模型实际改字、原输入框自动写入、原句保留和回执都待验。 |

### 网页布局已验证

使用正式 Expo Web 开发入口、Chromium 和隔离测试配对。截图均为 320 × 640 的原始浏览器截图，已打开核对。构建变更前后的几何数据见[改前](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/web/layout-before.json)和[改后](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/web/layout-after.json)。

| 用例 | 预期与实测 |
| --- | --- |
| 设置页签 | 中文标准字号下四个页签同一行。实测由四行变为一行，每项 54.25 × 44，首个服务标题上移 168 像素。大字号和长译文可换行。 [改前](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/web/settings-before.png) · [改后](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/web/settings-after.png) |
| 电脑设置页尾 | 读到实际末项后保留 12 像素内容尾距，左下命中侧栏。 [电脑页原图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/web/settings-computers-end.png) |
| 右上电脑与摇杆 | 选中电脑进入全屏语音，切回本地时回到文稿。语音区域从 323 增至 588 像素高，摇杆中心可命中。短标签随内容缩到 86 像素，长名称单行省略且保留可访问全名。切换零开麦、零投递。 [改前](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/web/computer-before.png) · [改后](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/web/computer-after.png) |

手机端类型检查、仓库单元测试和桌面接收器测试通过。Web 桥接和发现回归 20 项通过，需独立安装的 OpenDesk invocation 专项 1 项跳过。正式网页的窄屏布局、设备栏键盘焦点、本地与电脑各录一段的路由、文字模型及 ASR 授权隔离专项通过。扩展网页首跑的目标切换用例仍预期分屏，更新后专项复跑通过。其余 9 条接收器 UI 断言及另跑的 6 条设置旧断言在改前构建也复现失败，仍保留待处理。[自动化汇总](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/web/regression-summary.txt)。本轮布局没有装到 Pixel 5，原生安全区、大字号、长页滚动和软键盘仍需用待交付包取原图。

### 早期计划 · 下一批按同一张验收表交付

沿用 RN/Expo、原型和接收器。网页先定交互并做受控回归，随后同批 APK 与真实电脑签核。已有 [P1–P10 真机清单](pixel5-retest-2026-12-25.zh-CN.md)、[设置门禁](mobile-settings-overlay-acceptance.zh-CN.md) 与[直写执行单](native-direct-input-run.zh-CN.md)。各项保留环境和构建号、预期、实测、原图及通过、失败或待验状态。

1. **识别。** 本机和讯飞分开记。真实麦克风跑短句、混说、数字与否定、静音，核对停录到终稿、保存及冷启读回。切换下一段生效，录音中保持当段配置。讯飞端到端只在有相应外发授权时跑。
2. **配对与面板。** 用独立空面板及对照资料，在同一局域网验证发现、正确码与错码、重连。分别走自动发送本段和显式发送全文。每笔核对唯一投递 ID、目标前后全文、对照字段、实写次数及同笔回执。选择、关闭、配对、预览均不产生写入。
3. **聚焦直写。** 先用可在写入时同时校验起录字段、全文和选区的正式目标。正常松手和点停止各实写一次，所需额外动作均为零。独立 LF 和范围撤销单独验。切焦、移光标及并发编辑应零误写。原字段必须可读回。
4. **文字修复。** 用同一录音段对账 ASR 原文、模型建议、采用文本与实写回执。显式授权后至少一段实际改字，同时保护数字、否定、专名和格式。超时、撤权或校验失败时，若原目标仍有效，只写原文一次。迟到结果零补写。按[自动文字修复验收](voice-input-ui-acceptance.md#自动文字修复直写验收)核对独立 2400 毫秒预算。
