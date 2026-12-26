# 话就绪手机端 · 本地验收

## 正式文字整理 · 2026-12-04

正式 Expo Web 的 Mac96 设置试运行和逐段授权均完成真实模型验证。Pixel 5 已安装当前 ARM64 候选，从正式设置完成受控 TLS 的取消、保留、采用和全文读回。Android 真实 Bearer 模型、原生故障复跑及 iOS 待验。[验收与复跑步骤](evidence/ego-mac96-text-segments-2026-12-04/ACCEPTANCE.zh-CN.md)

## 正式语音输入复现与验收 · 2026-12-03

Pixel 5 的旧边界包仍保有已停止的 USB 夹具授权。日常服务的 20 段实体麦克风声学回放有 15 段松手前字幕、8 段终帧、3 段按序提交，首超时为第 4 段。独立真实模型候选同轨迹有 13 段终帧、6 段提交。当前前台「Voice Input · 实麦试用」已核对 3 段短样音的实时字幕、完全匹配和准确一次写入。试用包复查时另有两段保留原音，先在待处理入口处理第 4 段空终稿。正式口述、真实服务容量、受控故障和 HTML／业务界面各自看对应证据。[复跑、状态及证据](evidence/real-voice-2026-12-03/ACCEPTANCE.zh-CN.md) · [交互映射和交付门禁](../../docs/voice-input-ui-acceptance.md#正式语音输入对照与交付门禁)

## 当前主线 · 实体手机投递到 Mac 聚焦文本框

用正式候选原生 App 配对一次。Mac 把光标放在待写文本框，手机正常松手或停止后，流式和整段识别的有效终稿均直接写入，无需额外授权或逐句确认发送。用实体手机真人口述取得首笔全文读回与原回执，再测跨应用、安全恢复、独立换行和撤销上一句。 [UI 门禁 C01–C09](../../docs/voice-input-ui-acceptance.md#六位码配对后直接输入验收) · [隔离候选实机证据](evidence/focused-input-current-2026-12-03/acceptance.zh-CN.md)

## Voice Input Receiver 0.9.0 · 2026-12-03

正式 Expo React 接收目标专项 12/12，桥接及传输专项 14/14。实际 Expo Web 向 Mac 96 的隔离小应用投递四笔，全部读回。正式 OpenDesk 应用目录已首装并启动 0.9.0，Pixel 5 独立原生包已安装。 [本轮逐项实测、版本和证据](evidence/opendesk-receiver-2026-12-03/ACCEPTANCE.zh-CN.md)

## 正式 Expo Web → Mac 96（2026-12-02）

本机 `npm run web` 接入 Bonjour、手输地址、六位码配对、显式发送和原 ID 回执恢复。EGO 对 Mac 96 隔离 OpenDesk 2.8.0 和 Voice Input Receiver 0.7.0 的实际测试框完成四笔对账。每个 ID 的 UTF-8 内容和最终 `APPLIED / PROVED` 回执均与小应用读回一致，逐笔只写一次。首笔为固定样音经实际 FunASR，真人口述待验。此入口通过 Expo 本机桥接连接 LAN，服务器重启需要重新配对。[同轮证据与逐项结果](evidence/ego-opendesk-mac96-2026-12-02/ACCEPTANCE.zh-CN.md)

## 固定接收框历史目标 · 手机向 OpenDesk 小应用输入（2026-12-02）

Mac 96 OpenDesk 2.8.0 与 Voice Input Receiver 0.7.0 的隔离真机验收独立复评 95/100。Pixel 5 的六笔实麦终稿均与小应用测试框实际值一致，其中第四笔在 Wi-Fi 恢复后由手机明确再次发送。首次设备配对后，小应用直接接收。TalkBack 实听待补。[版本、对账与扣分](evidence/pixel-mac96-2026-12-02/OPENDESK-RECEIVER-ACCEPTANCE.zh-CN.md)

验收目标是 Pixel 5 的正式 App 经实麦和实际 ASR，向 Mac 96 的 OpenDesk Voice Input Receiver 小应用发送核对过的终稿。小应用使用自己的普通测试框，接收时无需选择或授权任何外部窗口或文本目标。设备连接与麦克风许可按实际实现使用。验收保留正式安装与数据，优先用隔离手机包和隔离宿主。[验收清单与评分](evidence/pixel-mac96-2026-12-02/OPENDESK-RECEIVER-CHECKLIST.zh-CN.md) · [实际结果](evidence/pixel-mac96-2026-12-02/OPENDESK-RECEIVER-ACCEPTANCE.zh-CN.md)

Android 已配对时，临时字幕和未发送终稿留在内存。首次点发送才把正文和原 ID 持久写入 outbox，同一条记录按原配对身份查询或显式重试。首页显示电脑和投递状态，生产手机自动投递保持关闭。

至少三次实麦录制并显式发送。逐次比较手机终稿和小应用测试框的完整值，每段只出现一次。不可达时手机显示清楚状态，恢复后经明确操作只出现一次，原文字保留。覆盖中文、键盘和焦点、窄屏或大字号及 44×44 命中区。真机主路径和关键 UI 通过后，由独立评审按预先公布的五项等权标准评到 95/100（含）。

[本轮构建和验收](evidence/lan-preview-2026-12-02/ACCEPTANCE.zh-CN.md) · [固定接收框通过条件](../../docs/voice-input-ui-acceptance.md#固定接收框历史验收) · [投递和数据边界](RECEIVER-T4-SEAM.zh-CN.md)

## Mac 96 独立接收器的真机回归（2026-12-02）

正式 Android App 已接通生产接收器六位码、Android 独立安全存储及 ReceiverOutbox 显式发送。Pixel 5 发现并配对 Mac 96，冷启保留。在隔离安装包上，从实麦和真实 FunASR 获得的终稿经过 Expo SQLite、App 显式发送、Mac 96 正式局域网接收器与实际 VS Code 文稿，三笔均取得 APPLIED/PROVED；文件按三笔投递 ID 逐字节读回。指定短句仅一条有效，另外两笔有与测试音频无关的转写，T4 整体待通过。后续用安静环境重跑三条确认过的短句及同文不同段，完成真实发送中断网、回执丢失后的冷启查／明确重试及读屏。生产自动投递仍关闭。 [设备、构建、回执与结果](evidence/pixel-mac96-2026-12-02/ACCEPTANCE.zh-CN.md)

## 既有基础门禁（2026-12-02）

目标为正式手机基础产品闭环。正式应用在本目录，唯一集成分支为 main。先核查当前 main、Android 验收包与其源码 SHA。以下门禁状态来自[基础真机验收](evidence/mobile-foundation-gate/ACCEPTANCE.zh-CN.md)，本轮录音和设置按[当前交互回归](#当前交互回归2026-12-02)执行，写入和旧段恢复见[本地语音直写验收](#本地语音直写验收2026-12-02)。

| 门禁 | 本轮真实状态 |
| --- | --- |
| T1 启动和界面 | Pixel 5 原生调试包安装、冷启、竖屏布局、手柄、分隔线、全屏、设备页和设置已实测。设备选择、实体震感和发布包待验。 |
| T2 连续 ASR | 实体麦克风对十段扬声器回放连续产出实时字幕与终稿，完整匹配 2/10。混语术语、可信 WSS 和现场口述待验。后续可用经授权的预录真人音频扩大可重复的真实声学样本。 |
| T3 本地文稿 | 本轮十段采用文本顺序与 Markdown、原始转写均在 Expo SQLite 读回。强停冷启前后字节一致，取消及录音中强停保持既有文稿。网络断连终态和重连后下一段待验。 |
| T4 电脑输入 | 以 [Pixel 5 到 Mac 96 小应用测试框](evidence/pixel-mac96-2026-12-02/OPENDESK-RECEIVER-ACCEPTANCE.zh-CN.md) 的本轮证据为准。 |
| R2.3 | 第四轮 Chromium CI 已核实通过。新增 UX 已因用户实测反馈否决，等待确认可迁移设计。T1–T4 基础门禁未通过，正式 AI 自动修复、自动采用、电脑自动投递维持关闭。 |

**R2.5 反馈差量（继承本页 T1–T4，非新研发入口）：** [专项验收证据、BF-01～15 剩余事项](../prototype-preview/BLIND-FEEDBACK-ACCEPTANCE.zh-CN.md)。已实现本地开始/停止事实、成功/失败/待确认/取消、声音与震动开关及采集前音频保护；`5cee88dbe26d74a613f8da384140ab227987503c` 的 CI logic 通过（控制器 20/20，反馈调度 2/2），Android TypeScript/autolink/JS bundle 通过。仅下一阶段真机安装、BF 故障注入、听辨/触辨、录音完整性及失败修复；开始/手势目前真实录音期间只提供触觉，声音单通道门禁尚未通过。T4 接收和真实应用仍未接入，禁止提前启用。先读最新 main 和原有 T1–T4 证据，不重复实现 ASR/AI/Outbox/接收器。Android/iOS 构建最终状态查对应 CI，不能当作真机证据。

**R2.5-A 真机检查点（2026-12-02）。** Pixel 5 / Android 13 的 20 次连续声学回放中，13 段写入 Expo SQLite，10 段去除标点、空格并忽略大小写后完整匹配，7 段终稿超时且文稿未变。修复完成音重播、练习误报和写入失败无法原段重试，Pixel 5 已验证事务失败后显式重试按原 H2 写入一次，冷启保持一致。未播放测试语音时，有一次 FunASR 返回文字并落库，须在受控安静条件复测。声音单通道开始、反馈实际听辨和触辨、可信 WSS、T4 及专家评分仍待验。 [专项报告](../prototype-preview/BLIND-FEEDBACK-ACCEPTANCE.zh-CN.md#5-r25-a-真机验收2026-12-02) · [Pixel 5 逐段证据](evidence/r2.5-a-device/pixel5-acoustic-replay.json)

**下一阶段唯一接续提示词**

> 从正式 main 核对源码和实际 APK，运行适用回归。在 Pixel 5 隔离包和 Mac 96 隔离 OpenDesk 宿主按[本轮清单](evidence/pixel-mac96-2026-12-02/OPENDESK-RECEIVER-CHECKLIST.zh-CN.md)执行小应用真机验收。T1–T3 的本地录音、文稿与恢复验证沿用各自记录。仅按现有证据修复，更新本文件和 evidence，AI 自动修复、自动采用与电脑自动投递各沿用既有门禁。

## 当前交互回归（2026-12-02）

移除「下一段格式」的菜单项、面板、一次性格式状态及重置规则。按住并滑动继续选择本段格式，中心或回拖归中后松手写普通段。有效终稿直接写入一次，之后可编辑 Markdown 调整结构。已保存文稿和旧语音段沿用原有格式。

左端工具栏的「设置」打开设置侧栏。「更多操作」移除通用设置，保留「点击录音」。语音配置缺失或出错时，可从字幕旁齿轮就地打开语音服务设置。清空文稿、放弃旧待确认段的确认以及麦克风权限、单次文本授权、电脑配对各沿用原有流程。

先跑本地 Web，再用 Pixel 5（Android 13）隔离验收包复测，保留生产包和现有数据。覆盖方向松手写入、归中普通段、上滑和等待时取消、旧段按原格式明确采用或放弃。检查中央手柄按下开录、松手结束，以及 Web 用 Enter 或 Space 和原生读屏激活同一语音区开始及停止。各免长按路径的有效终稿写普通段。核对工具栏设置、语音故障入口、关闭后的焦点和更多菜单内容。按版本与设备记录结果。[完整验收条件](../../docs/voice-input-ui-acceptance.md)

## shopme 本地文本模型独立试验

[独立留出复验](../../docs/voice-input-refinement/holdout-results.zh-CN.md)在 shopme 对照了保留原文、现有词典、人工候选预览和按需 MiniCPM。49 条合成留出中，按需模型修对 13/19、误改 12/30，术语 11/17，严格 CER 从 10.01% 升至 10.69%。单段 P95 为 0.334 秒。相同当前段配不同历史的 10 条都没有跨段净收益，未启动 4B 升级。人工预览保持原文，33 个候选中有 13 个能修对，实际人工采纳待验。

[缩写保护复现与待决定设计](../../docs/voice-input-refinement/acronym-decision.zh-CN.md)证实正式编辑校验拦下全部 48 次精确缩写引入。原开发集分母为 176，现行保护下上限 128/176。待用户决定是否试点项目内逐次确认的本地缩写预览。原验收门槛和旧证据见[专项技术决策](../../docs/voice-input-refinement/DECISION.zh-CN.md)。手机基础、安全、独立文本授权以及生产开关沿用上文。

[ASR 非录音窗口回放](../../docs/voice-input-refinement/idle-window.md)用同 6 条许可英语数字交替测基线和延后推理，ASR 与热态 MiniCPM 推理零重叠，终稿 P95 增加 3.05%，低于 10% 小样本门槛。[自然技术口述补充](../../docs/voice-input-refinement/natural-speech.zh-CN.md)为一位说话者的 7 条许可中英对话，未触发候选，术语仍为 3/8，CER 仍为 20.53%。更广的真实混语覆盖、多段端到端时延和手机验收待补。

## 语音托盘、设置与提示音验收（2026-12-02）

语音区文案分别显示服务地址缺失或无效、服务未授权、麦克风问题、识别语言不匹配和运行失败。遇到可在设置中解决的问题，点字幕右侧的齿轮或轻点托盘打开语音设置。拖动托盘仍可练习格式手势，松手归中。服务断连、超时或未返回终稿时，也可点齿轮查看失败信息。提示音默认开启，可在「设置 → 偏好设置 → 识别提示音」关闭，开关随本地设置保存。写入成功使用 Todo User 的 `done.mp3`，本段失败使用 `fail.mp3`，录音开始和主动取消继续使用界面反馈。

| 场景 | 通过条件 |
| --- | --- |
| 缺少服务地址、地址无效、服务未授权、麦克风未授权或无法使用、流式语言不匹配 | 字幕区展示当前原因。齿轮具备 44×44 的最小触区和「打开语音设置」无障碍名称。轻点托盘可进入同一设置；拖动、拖回起点或中断手势均不打开设置，不申请麦克风或提交语音。 |
| 麦克风拒绝后恢复 | 设置提供重试。Android 和 iOS 在系统授权后回到应用，托盘恢复可录。 |
| 地址和权限可用 | 按住托盘能看到录音或实时字幕，拖动选择本段格式，松手后有效终稿追加到文稿一次，归中松手写普通段。免长按流程可用「停止」结束并写普通段。 |
| 识别成功、失败、取消和关闭提示音 | 写入成功播成功音；识别失败显示对应原因、播失败音并保留文稿。取消没有结果提示音。停用后重启，下一段可正常写稿且静音。 |

**历史验收。** Chrome 的 26 项 UI 检查通过，可用 `npm run test:ui:i18n` 复跑。关键托盘测试覆盖 320×568、360×640、390×844 和 844×390，HTTPS 识别使用受控响应。

Pixel 5（Android 13）的隔离验收包通过齿轮和托盘打开设置、手势归中、服务授权、麦克风拒绝及系统授权恢复。受控流式服务收到真机录音的 99,200 字节 PCM。向左松手写入一条 H2，模拟识别断连后文稿无额外写入。Android 系统记录了成功和失败两次独立的音频播放。实际 FunASR 此轮遇到终稿超时。iOS 真机仍需核对播放通道和静音开关行为。

## 本地语音直写验收（2026-12-02）

按住模式在正常松手时锁定手势格式，归中松手写普通段。「点击录音」、Web 键盘和原生读屏开始的录音停止后也写普通段。录音中的实时字幕、格式候选和手势反馈继续显示。流式和整段识别在有效终稿到齐后都直接追加到本地 Markdown 一次，保存后立即可录下一段。成功路径移除终稿确认弹窗及带勾选和关闭按钮的操作条，等待终稿期间提供「取消本段」。部分字幕、静音、识别失败、已取消、已超时和失效回包均不得落稿。同文的两个录音段各写一次，同段的重复回调、重试写入或重启恢复不得重复追加。

升级后已持久化的旧待确认段继续走原恢复入口。保留已保存文稿、旧段的原始 ASR 和格式，用户可明确选用原文写入或显式放弃。若有 AI 候选，须经既有差异审阅和明确选择才能采用。独立 AI 试运行及电脑自动投递各自沿用原有授权门禁。详见[手机需求](../../docs/voice-input-mobile-requirements.md#录音识别和写入)及[正式 PRD](../prototype-preview/PRD.md#正式手机应用本地语音直写2026-12-02)。

| 先前直写验收项 | 历史结果 |
| --- | --- |
| 流式及整段识别各覆盖按住松手、免长按停止。核对录音反馈、结束时锁定的格式、自动写一次、无确认控件，以及写入后接录下一段。 | Pixel 5 流式实测通过。整段 WAV 控制器受控通过，真机 HTTPS 待验。 |
| 收尾等待时取消，覆盖静音、断连或识别失败、超时和旧终稿迟到。取消当前段后仍能继续输入，已保存文稿逐字符不变。 | Pixel 5 通过等待取消、上滑取消和静音。识别失败、超时和迟到包由受控测试覆盖。 |
| 相同文本的两段各存一次，同段重复终稿或重启各不多写。核对本地 SQLite、Markdown 预览和复制。用旧库验证待确认原文显式写入或放弃、带差异的旧段须选择、已有文稿完整。 | Pixel 5 通过同文不同段、旧原文恢复、Markdown 预览和强停 SQLite 对账。同段重复回调、回滚及旧差异选择由自动化覆盖。本轮未复测复制及旧段显式放弃。 |
| 正式工程运行 `npm test`、`npm run verify:legacy`、`npm run typecheck`。优先用 USB Pixel 5 上的隔离验收包 `com.shopable.voiceinput.mobile.acceptance` 复测，记录版本、包校验值、测试时间、ASR 协议、脱敏画面和数据库对账。 | 三项命令通过。设备、APK、时序、截图和 SQLite 见[本轮验收记录](evidence/direct-voice/ACCEPTANCE.zh-CN.md)。 |

先前 Pixel 5 的实麦、真实 FunASR、手动确认及强停恢复属于旧版本的实测，详见[原验收记录](evidence/r1.2-local/ACCEPTANCE.zh-CN.md#pixel-5-续测2026-12-02)。新包安装保留原应用及文稿，签名不匹配时保留已有安装。

## 多语言版本目标与历史验收（2026-12-02）

首版以简体中文、英文和日文覆盖 Android、iOS 与 Web 的正式界面。已接入系统语言，保留显式选择，补齐网页语言标记、iOS 权限用途说明及短屏文本布局。EGO 正式 Web 已复跑三语、四种视口及 200% 文字，留存 39 张截图，独立评审 99/100。Chrome 多语言、设置与受控录音回归覆盖 SQLite、原文、授权、识别语种及错误恢复。[本轮 Web 验收](evidence/r1.2-web/localization/README.zh-CN.md) · [真机验收条件](LOCALIZATION.md)

## Android 独立文本模型与逐段审阅（2026-12-03）

文稿内「修复文字」已替换 Android「更多操作 → 语音段」。Pixel 5 上已核对真实 Mac 96 请求倒序归属、手动采用两条、断网和后台撤权、窄屏 200% 字号及强停对账。整体交互门禁以本轮报告为准。 [文稿内修复的步骤、真机证据和评分](evidence/r2.2-paragraph-android/ACCEPTANCE.zh-CN.md)

### 前一轮「语音段」入口

「更多操作 → 语音段」可打开已写入的 ASR 原稿、独立授权一条 HTTPS 模型请求、审阅和手动采用，或保留原文。原录音与原稿写入走既有链路。隔离 Mac 96 的 Ollama 通过授权 LAN 网关可用。Pixel 5 经 wlan0 直连 Mac 96。实体麦克风录音、实际 FunASR、独立授权、真实模型回包、手机手工采用和 Expo SQLite 读回已打通。设置页 30 个热机短文本 30/30 在 5 秒内可审阅。两条合成终稿倒序采用和强停冷启已在 Android 模拟器对账。真机剩余验收和发布门槛以本轮记录为准。原自动修复与自动采用门禁继续关闭。[Android 本轮记录](evidence/r2.2-native-lan-android/ACCEPTANCE.zh-CN.md) · [Mac 96 版本和网关计数](evidence/r2.2-native-lan-gateway/ACCEPTANCE.zh-CN.md)

## 先前 R2.2-C 本地验收（2026-12-02）

任务 VOICE-INPUT-MOBILE-R2.2-C-LOCAL-ACCEPTANCE，正式工程为本目录，集成分支为 `main`。参见[本轮真机验收记录](evidence/r2.2-c-local/ACCEPTANCE.zh-CN.md)和 [R2.2 技术记录](REFINEMENT-R2.2.md#r22-c-本地原生验收2026-12-02)。R2.2 验收未闭合。保留 R1.2 并行工作和以下历史记录。

| 当前能看到的结果 | 验收状态 |
| --- | --- |
| 手机录音、实时字幕、确认写稿、重启恢复 | Pixel 5 跑通一段中文声学样音，SQLite 核实写入一次。另有终稿超时，十段真人口述和连续复测待完成。 [手机证据](evidence/r1.2-local/ACCEPTANCE.zh-CN.md#pixel-5-续测2026-12-02) |
| AI 纠错 | Android 受控 HTTPS、原生安全存储和手动差异预览已验。修复版 CI 的 Android 和 iOS 编译已通过。真实文本模型调用仍为 0。 |
| 电脑输入 | 此历史用例保留。当前 OpenDesk 实测见本页首节。 |

优先完成 Pixel 5 的连续口述和终稿超时复测。R2.2 仍需补齐 iOS 真机的 Keychain、TLS 和生命周期，以及 Android 的备份与在途后台场景。原生门禁通过后，再登记已核验并获授权的真实文本服务，独立授权一段非敏感文字。正式自动修复、自动采用和电脑自动投递保持关闭。

### 多段候选修复网页试用（2026-12-02）

正式 Expo Web 入口已运行。Mac96 独立 Ollama 实例上，10 段合成终稿手动采用 5 条实际修改，另有 5 条明确保留。30 个热机短段全部在 5 秒内返回合法结果，页面 P50/P95 为 453/659 ms。共享实例在其他模型并行使用时未达门槛。网页故障、固定样音对照、源码与复测入口见[本轮验收记录](evidence/r2.2-multisegment/ACCEPTANCE.zh-CN.md)。Pixel 5 已通过 USB 可见。原生门禁和可信 HTTPS 模型部署仍待落实，未安装本轮验收 APK。

## 历史记录 · 并行 R1.2 基础产品本地验收（2026-12-02）

任务 VOICE-INPUT-MOBILE-R1.2-LOCAL-BASELINE-ACCEPTANCE。正式手机工程为本目录，正式桌面接收器为 `../desktop-receiver`，集成分支为 `main`。以下两条工作线属于同一次验收。本文件是唯一执行入口，下文 R1.1 与 R2.x 内容保留为历史记录。

1. **网页版 UI 对照。** 在 Ego 浏览器并排打开正式 App 的 Web 运行版和 [交互预览](../prototype-preview/voice-input.html)，按 [正式 PRD](../prototype-preview/PRD.md) §§4.1、4.2、11.1–11.3 对照布局及手势，正式 App 的本地写稿按上文[本地语音直写验收](#本地语音直写验收2026-12-02)执行。覆盖 320×568、360×640、390×844、844×390，验收竖屏文稿与语音区、分隔线、全屏、八方向/近远档、12 种动作、手柄位移及归中、设置与文稿工具。修复后复跑并保存同尺寸截图。物理震感在手机上复测。
2. **真实 ASR、字幕和文稿。** 复用 [既有流式 FunASR](../../docs/funasr-streaming.md) 的实际服务与协议。真机验证说话期间语音区出现实时字幕、临时文本不污染正文、流式及整段 HTTP 的有效终稿按结束时选定的格式直接写入本地 Expo SQLite 一次。用户可现场配合十段口述。覆盖长短句、中文、英文术语、中英混合、重复内容、取消、识别失败、强停恢复和清空，记录部署语言、时延和阻塞。

UI 工作线优先负责 `src/App.tsx` 的界面和交互。功能线负责录音、ASR、控制器以及存储，优先复用 `VoiceView`；需要共同修改的接线集中整合。两项都通过后做 Android 真机联合回归。真机本地闭环通过后，再接入独立桌面接收器和可靠投递。该完整闭环通过后再继续 R2.2、R2.3。正式 AI 修复保持关闭。

[本地验收进度、脱敏截图与测试记录](evidence/r1.2-local/ACCEPTANCE.zh-CN.md)。Android Pixel 5 已真实安装冷启动，已操作竖屏分隔线、全屏及设置。手机真实流式转写、十段口述、语音段持久化和手机到电脑投递待验收。

**Web 第一验收关卡（2026-12-02）**。正式 Expo Web 自动化通过桌面 1280×800、竖屏 390×844 和横屏 844×390。已验证设置保存、地址校验与改址撤销授权、麦克风拒绝与恢复、语言和文稿刷新保留。三个尺寸均用既有中文样音接真实本机 FunASR，确认前原 Markdown 不变，确认后写入一条 H2。断连、取消、超时和迟到回包另有受控验证。Ego 真人口述、Android 真机语音与本地存储、正式 ASR TLS 待验。[用例、复跑和截图](evidence/r1.2-web/settings-gate/README.zh-CN.md)。

**Codex 普通入口拖动复测（2026-12-02）**。内置浏览器复现 Expo SQLite 的 OPFS 文件句柄占用。正式页已提供原库重试和标明「未录音」的手势练习。对四种视口复测了分隔线 12 px 外观、44 px 中央命中、实拖和松手归中。内置浏览器真人口述与终稿确认待用户自行授权后验收。[原因、截图和手测步骤](evidence/r1.2-web/ordinary-page/README.zh-CN.md)。

**R1.2 Web 联合验收（2026-12-02）**。正式入口 8096，实际 HTML 原型 8128。四种尺寸的 Ego 对照已核验五个顶栏按钮和菜单焦点。普通入口的临时文稿通过编辑、复制原始 Markdown、刷新、清空确认和跨标签占用恢复。真人口述、实机震感及原生 SQLite 待验。[验收矩阵、Ego 同尺截图和复跑](evidence/r1.2-web/ordinary-page/JOINT.zh-CN.md)。

**R1.2 Web 正式截图复审（2026-12-02）**。修正设置焦点、横屏保存与字幕触区冲突，复跑四种尺寸及两行字幕。844×390 触控和鼠标、390×844 触控均通过同页连续录放、上滑取消、实际切标签和同文独立确认，刷新后的 Web SQLite 完整性检查通过。早期样音回归遇过终帧超时，上轮横屏麦克风启动失败未复现。用户授权与真人口述、实体震感及原生强停恢复继续按各自证据验收。[本轮截图、明细和手测](evidence/r1.2-web/final-review/README.zh-CN.md)。

**历史验收 · R1.2 设置窗口与录音入口（2026-12-02）**。设置的四种视口验证覆盖关闭、焦点返回、权限恢复、偏好即时保存，以及应用地址与服务授权的独立操作。「更多操作」提供「点击录音」和「下一段格式」，字幕在空闲和识别完成时使用整行。点击录音后可在语音区停止，麦克风启动和等待终稿时可取消。录音松手或停止后等待有效终稿写入，旧待确认段继续显式采用。[设计、截图、测试与复跑](evidence/r1.2-web/settings-window/README.zh-CN.md)。

## 历史执行记录（R1.1 至 R2.2）

Task ID: VOICE-INPUT-MOBILE-R1.1-NATIVE-INTEGRATION (remaining delta)
Repository: https://github.com/shopable-ai/voice-input, main only.
Formal app: apps/voice-input-mobile/. This is the single mobile continuation entry.
Initial baseline 23e1c641b47e24b79e84d33f4b286a698788be09. Shared core commit fa56dcb0c1f58667fd18f1bf48a5fab99710bd7f. Latest mobile source is in main; resolve exact SHA at start. Preserve parallel research and preview work.

## Original goal (no drift)
Phone is an efficient wireless voice input device. Hold anywhere in the full voice area, use direction/distance/haptic to produce Markdown, view realtime transcript, save local drafts when no PC selected or reliably auto-send the final segment to the authorized selected computer. Keep mobile ASR and independent desktop receiver separate. Local editor/clipboard/clear, draggable divider, device history/discovery/quick switch, manual full send, reliable retry, conditional cancel/undo, configurable correction. No old GameJoyPad UI reuse, WebView, fake live data, second receiver, duplicate core or model research.

## Current actual state (2026-12-02; latest verified checkpoint)
| Task | Status | Evidence / delta |
|---|---|---|
| Independent app / dependency resolution | PASS | RN 0.88.1 / Expo 58.1.0 / React 19.3.0 / TS 6.0.3, actual npm ci, expo install --check and typecheck passed. Committed canonical lockfile, Android and iOS projects verified. |
| Shared core / historical regression | PASS (logic/Node) | 58 groups/checks passed including actual SQLite, process kill/reopen, historical compatibility. No new duplicate core. Native mobile adapter is not covered by this PASS. |
| Local UI / localization | PARTIAL | Native vertical draft, gesture UI, split, settings and HTTP explicit confirmation source. Persisted system/zh-Hans/en/ja locale (93 messages, 12 format labels); no actual screenshot/device locale/haptic/gesture acceptance. |
| Native recording / ASR | PARTIAL + BLOCKED | Existing native WAV/HTTP candidate and lease; deployed authorized endpoint/protocol and actual microphone/session/realtime verification unavailable. Repository HTTP only zh/en; no mixed/ja ASR claim. |
| Local durable draft | PARTIAL | Native SQLite adapter and pending final source; shared real Node SQLite tests PASS, RN on-device persistence/restart/recovery not verified. |
| Receiver connection and delivery | NOT_STARTED (mobile integration) | Read-only device IP only. Existing shared outbox regression PASS; no real discovery, pairing, pinned TLS, target freeze, mobile outbox binding or editor receipt. |
| Text correction pipeline | R2.1 SOURCE/LOGIC PASS; DEVICE BLOCKED | Exact source 05682c067fb991b3e7a98c1ab2e4440c8fff4f7d: 164 R2 assertions, 14 R2.1 real Node/SQLite groups including child SIGKILL, historical regression and Android typecheck PASS. Production refinement gate closed; real native ASR/SQLite/UI acceptance and real text service pending. See R2.1 below. |
| Native generation and repository import | PASS | Android 35 files + npm lock imported 1a7cee336fe778f16c43ee523c4cd5a49eeebe2b; iOS 18 files imported f0fe0450929c4a88bf4053d51803cd206c05624a. Exact artifact-derived Git trees verified. |
| Android APK | IN_PROGRESS / no verified APK | First Gradle failure resolving Foojay 1.0.0; retry run 46701403532 job 142835625071 passed npm/SDK/typecheck/Metro/debug key setup, actual assembleDebug running at last observation. |
| iOS simulator compilation | PASS (compile only) | Run 46700481489 job 142832288768 completed successfully; actual Xcode 26.6 output `** BUILD SUCCEEDED **`, Debug-iphonesimulator/VoiceInput.app generated. No simulator install/launch, downloadable .app or device acceptance. |
| Emulator / real phone / editor | BLOCKED / NOT RUN | No installation, runtime screenshot, real mic or real editor delivery evidence. Local execution bridge unavailable. No release. |

## Prior evidence and ownership
Read README.md, ../prototype-preview/voice-input.html, PRD.md §§4.1, 4.2, 11.1–11.3, TEST.md, R1.24-EXECUTION-STATE.zh-CN.md, DESKTOP-RECEIVER-API.zh-CN.md; ../desktop-receiver/README.md, ../../docs/voice-input-asr/NEXT-ASR-BENCHMARK.md.
New core canonical paths ../../packages/voice-input-core/{resourceLifecycle,segmentLifecycle,localDraftJournal,receiverOutbox,gesture}.js. The old apps/mobile files are compatibility shims to the canonical source. Do not copy a second core. Existing old tests retain entry paths. Old UI, prototype and independent desktop code unchanged. R1.22 PRD is authoritative for the thin divider and no permanent undo button; don't reset to old UI. Parallel motion-lab is an optional visual study, not a new approved UI design.

## Only remaining tasks in dependency order
1. **Finish native build/install gate only.** First inspect already-running CI jobs [Android retry](https://github.com/shopable-ai/voice-input/actions/runs/46701403532/job/142835625071) and [iOS simulator compile](https://github.com/shopable-ai/voice-input/actions/runs/46700481489/job/142832288768). Do not regenerate committed native projects or lock, redo dependency migration, or repeat historical research. Use npm ci, npm test, npm run verify:legacy, npm run typecheck as regression commands after code changes. Actual Android build: npm run android:debug-key; cd android && ./gradlew :app:assembleDebug. Fix actual remaining dependency or compiler errors only; no TLS bypass, fake APK or arbitrary plugin replacement. Verify artifact SHA256, adb install and launch on real emulator/device, capture screenshot and logs; independently finish iOS Xcode compile/install. Review native capture APIs, hook stability, permission denial, start/stop overlap, watchdog, WAV integrity/redirect/cert/abort, native SQLite API and Android allowBackup/permissions/app identity; no production signing from debug key.
2. **Local voice first.** Use the ASR-specialist's actual authorized deployment and verified protocol (HTTP vs WS), not repository examples as deployment. Verify real microphone PCM/start/stop, 3+ actual segments in different formats, full text, one confirmed append, restart/recover pending final and local body, copy/edit/clear, duplicate/late responses, cancel, interruptions and failure. HTTP without visible realtime text requires explicit full final confirmation (implemented candidate); realtime visible may allow release once. Preserve original raw/processed/rendered boundaries, never enable static fake transcription. Confirm native capture/session/permission isolation and no loss or unsafe undo. Add actual realtime adapter only with verified service contract; test safe silence proof/conditional undo, no deletes when unknown. Fix pending confirmation/rollback and data retention based on actual SQLite and process kill tests.
3. **UI delta only.** Compare actual native screenshots at 320x568/360x640/390x844/844x390 with approved HTML/PRD, right/left hand, accessibility, touch/multi-touch/back/foreground, fixed anchors, short/long/double haptics, optional sound, thin 12pt visual separator/44pt isolated hit, no unwanted extra text/controls. Preserve vertical mode and confirmed gestures. Remote tabs only after real authorization; don't add fake online devices. Report actual score separately.
4. **Connect and send after local gate.** Reuse existing Receiver v1 and ReceiverOutbox. Add real network prefix, bounded discovery in user-authorized subnet/mDNS, history-first probing, pairing invitation/approval/claim, secure credential store and native certificate pinning, targetDeviceId/pin/epoch verification for changed IP; explicit selection, default auto-send, manual whole-draft send. Freeze target at gesture start, store final snapshot and outbox durably (atomic or proven recovery), receipt query and same ID/hash retry. Never retarget or claim HTTP/RECEIVED means APPLIED. Real phone to approved computer/editor, offline preservation, duplicate/retry/UNKNOWN. Receiver gaps belong to desktop task; ASR deployment/model benchmarking remains ASR specialist.
5. **Finalize:** actual pipeline only after core gate; no model research. Update this NEXT with verified status, actual source paths/test logs/remaining differences; non-force commit main and read back. No repeated historical research or separate conflicting task. Distinguish code, controlled fixture, actual SQL, typecheck, build, emulator, real phone and real editor. No release if any hard safety gate fails (misroute, loss, duplicate side effects, unsafe deletion, untrusted TLS, fake final/APPLIED).

## Evaluation
Roles: product, RN architecture, native, ASR, UI, data reliability, security, test. Score each /100 independently; arithmetic mean per evaluation type (contract, design, implementation, UI, live test); unknown must remain unscored or explicitly zero evidence, never falsely 95. Current source is incomplete, therefore next task is remaining development, not test-only handoff. Only when production source candidate is complete generate one local Codex test/fix/acceptance prompt. At the latest observation iOS simulator compilation passed, but there is no verified installation or real phone ASR/remote delivery.

## R1.1 native integration / multilingual delta (2026-12-02)
- Base verified at 90642ac901c19600a18a4466d909ee2d68e77080. This increment adds mobile UI localization (zh-Hans/English/Japanese), a persisted system/explicit locale preference, localized status/accessibility/gesture labels, and i18n regression cases. ASR language stays zh/en per existing HTTP contract; Japanese and mixed ASR are NOT claimed. Raw transcript and Markdown body are not translated. Traditional Chinese, RTL, OS permission localization and real device language switching/overflow remain follow-up; unknown system locale uses English.
- This environment actually returned DNS failures for git ls-remote (github.com) and npm view (registry.npmjs.org, EAI_AGAIN); Node 22.16.0/npm 10.9.2/JDK21 available, adb/Android SDK and Xcode absent. Local CodexPro bridge reported UNAVAILABLE. At that earlier checkpoint native build/projects/lock and live ASR/editor were BLOCKED; hosted CI subsequently resolved dependencies and generated both committed projects (see latest state above). Source checks do not replace native typecheck or device evidence. See CI workflow if present; only record actual run/artifact result, never assume the workflow succeeded.
- Preserve existing ASR /recognize zh/en contract and explicit final confirmation. Do not add unsupported auto/ja request values or guess deployment. Add language capability negotiation and mixed-language ASR/terminology evaluation only on verified service contract. Keep UI locale independent of ASR, stored transcript, Markdown and delivery.
- Continue in existing order above: actual dependency resolution/native projects/APK first, then local real ASR/SQLite, screenshot comparison in all UI locales and small viewport, then secure receiver. No production candidate, no test-only handoff yet.

### Historical CI evidence and correction (chronological; latest table above supersedes earlier states)
- Source commit 50a42a3a54be60ee6a70d78ef0874f2a1a2f8db7; initial native CI commit 494cf44a6c47e22fd36c4b3d890692de9644ac54. Run https://github.com/shopable-ai/voice-input/actions/runs/46699924453: Android job 142830286457 FAILED in environment step with `adb: command not found` (127), despite reported SDK path; dependency/build steps skipped. iOS was queued at query time. No APK. Corrected CI to treat adb as an installation-only prerequisite and execute actual registry-free Node/SQLite historical regression in an independent job; stale runs are superseded. Inspect latest native-gate run (not a promise of PASS). 
- Re-read exact committed i18n.js, i18n.test.cjs, App.tsx, controller.ts and shared gesture.js; executed actual committed i18n test using controlled V8 with assert/fs/path shims: 347 assertions PASS, 93 messages and 12 format labels. This is a controlled logic/static test, not Node runtime, native UI, SQLite device or real speech evidence. CI `logic` job is the actual Node gate.

### Second native CI run: real Node PASS, dependency compatibility FAIL
- https://github.com/shopable-ai/voice-input/actions/runs/46700204074 (source 4c265491c31acb08f2ca6b2038665ffed5ab3f8e), logic job https://github.com/shopable-ai/voice-input/actions/runs/46700204074/job/142831301183 PASS. Actual Node 22.16.0 / SQLite 3.49.1: npm test (10 groups/checks including i18n and structured SQLite), npm run verify:legacy (14 controlled resource, 12 real SQLite journal, 13 normalized segment/real SQLite, 9 receiver outbox tests including real SIGKILL and disk reopen) all pass. No device/ASR/editor claims. Do not rerun as a separate development task; keep regression in CI.
- Android job 142831300485: environment PASS (adb at SDK platform-tools); npm install actually installed 457 packages, Expo 58.0.26 / RN 0.88.1 resolved, but expo install --check FAILED: expected expo ~58.1.0, @types/react ~19.3.0, TypeScript ~6.0.3. Correct the three pins to exact expected minimum versions, retain other pins, rerun compatibility; do not use --force, --legacy-peer-deps or bypass check. Lockfile in ephemeral failed runner is not yet committed. iOS was still in dependency resolution at query. Native projects/APK/typecheck remain NOT_PROVEN.

### Third CI run: native Android generation and lockfile are real and committed
- Source fbc554327d037d0a56ba8465629ac6f922d4f61f, native gate https://github.com/shopable-ai/voice-input/actions/runs/46700481489. Android job 142832287863 PASS actual npm install, SDK check (`Dependencies are up to date`), TS 6.0.3 typecheck, Expo Android prebuild, npm ci using generated lock, second SDK/typecheck, Metro export (692 modules). Logic job 142832288423 PASS. Actual Gradle 9.4.1 download succeeded; `:app:assembleDebug` FAILED resolving org.gradle.toolchains.foojay-resolver-convention 1.0.0 in RN included build settings.gradle.kts line 16, after searching Maven Central/Google/Gradle Plugin Portal. Official plugin exists; do not bypass or replace it blindly. No APK produced. Retry with official portal HTTP probe and refreshed dependencies on committed native source; diagnostic success does not equal APK success. iOS job queued at last query; preserve that run, no iOS generation claim.
- Reviewed actual Android source/lock artifact 15517415792, ZIP SHA256 bf62763d72e21ee8510270367e88554c325c1020ec649940689b43e9c5097c83, package-lock SHA256 d12dc34e46a40ed19b821b8f37f4350bf5104ecdae687a757ebd93978739b594. One-time scoped import workflow https://github.com/shopable-ai/voice-input/actions/runs/46701015343 PASS, created commit 1a7cee336fe778f16c43ee523c4cd5a49eeebe2b; main read back. 35 Android files + lock. Reconstructed Git tree from downloaded artifact: android tree cc80a758650d4552761e9436f64836f351a8d2f5 and lock blob 112aaba0382969b252b88d3fd29cdd1820c977bb exactly match GitHub. No generated keystore, local machine config or build output imported. One-time write-permission workflow removed after success. Android source and lockfile now DONE; use npm ci, do NOT generate them again unless required by explicit source/config migration. The Android source is a prebuild result, not an accepted APK. 
- The generated template points at android/app/debug.keystore. Add a local debug-only provisioning script (ignored file, no production signing); native CI prepares it before Gradle. Initial template also includes generic app assets, storage/system alert permissions and backup defaults; review permissions, data retention/backup and launcher identity before release, no claim of production hardening. iOS native generation and true compile/install remain pending. Next actual blocker is external Gradle plugin resolution or subsequent actual compiler error, not npm or TypeScript. Then actual microphone/ASR and secure receiver in original order.

### Fourth CI run and iOS verified import
- Source 417a9d520118f907b37aa6c812d2f17931a4d523 added ignored debug-only key provisioning, official Gradle plugin portal probe, refreshed dependency resolution and isolated Android retry. Run 46701403532: actual Node/SQLite logic PASS, Android npm ci/SDK/TS/Metro/debug key preparation PASS, assembleDebug in progress at observation; no artifact yet verified. Prior plugin resolution failure remains historical, do not infer new outcome.
- Actual macOS run 46700481489 job 142832288768: real dependency resolution/TS, iOS prebuild and CocoaPods installation PASS; simulator compilation in progress at observation. Artifact 15515812358 ZIP SHA256 b0bde721c00b1ad5c44bff3f5415e04c00ec7beb61255246fc13e973e5fcac47, ios-source.tar.gz SHA256 4cc50f3e66ea406d7382656ae769d5c399b06bec14a6ce99587a6305e03fdac4, package-lock SHA256 exactly same as Android. Downloaded and independently reconstructed iOS Git tree ce1759e298cf8af4183d6d969e856be30d64d216. Scoped import 46702163123 PASS, main commit f0fe0450929c4a88bf4053d51803cd206c05624a, read-back tree exactly matches; 18 native files. Android tree cc80a758650d4552761e9436f64836f351a8d2f5 unchanged. Both one-time write workflows removed after import; no signing secrets, Pods, local config or build artifacts committed.
- Parallel PRD and preview commits including 7953d2b0ea5f451ac025a983dd874548ffe6f704 and 9ef4b98fa8113c0a5d6b19e260e1c15c593b9cfe preserved. Linux iOS fallback not committed; unnecessary once macOS generated source. Read latest PRD §7.4.2 and fixtures before implementing multilingual correction pipeline (raw/processed boundaries, separate authorization, protected fields and no forced translation). No redesign or replacement ASR model.
- Latest status is a snapshot, not future build success. No APK or .app downloaded, no device installation or screenshot, no live ASR or editor verification. A subsequent executor must first inspect the existing run results rather than start another scaffold or repeat generation.

### Evidence-based review (assistant self-review, eight perspectives, not external experts)
Product 82, RN architecture 88, native 72, ASR 48, UI 62, data reliability 82, security 63, test 77; equal-weight mean 71.75/100. Separate prompt contract 96, architecture 86, engineering implementation 73, interaction 62, actual end-to-end mobile runtime acceptance 0 (unverified, not a measured app failure); mean 63.4/100. These are provisional review scores, not empirical product ratings; no 95 acceptance until actual build/install/ASR/receiver hard gates pass. No test-only handoff until production candidate source is complete.

### Subsequent verified iOS compilation result
- https://github.com/shopable-ai/voice-input/actions/runs/46700481489/job/142832288768 completed success. Xcode 26.6 / iPhoneSimulator SDK 26.5 / deployment target 16.4; target VoiceInput bundle com.shopable.voiceinput.mobile; log at 2026-12-01T17:21:58.8325890Z `** BUILD SUCCEEDED **`. Real simulator `.app` product path recorded in CI, not published or installed. Next iOS delta is compile of the committed source as a regression then simulator installation/launch/screenshots, not native project generation. Scores above remain conservative because no runtime gate has passed.


## R2 text refinement — independent gated implementation (VOICE-INPUT-MOBILE-R2-TEXT-REFINEMENT)
- Status: PARTIAL / source candidate. Verified starting main c2d1fd109f96fca5f22ea4eb23d59d413acd6d3e. R1.1 device/native/ASR/receiver priorities above are unchanged. The earlier Android retry run 46701403532 reports success; this is not installation or current-commit acceptance.
- Added src/refinement/engine.js and typed boundary, RefinementPanel.tsx, localized catalog, configuration-only key in existing SQLite settings, regression tests. Settings → Text refinement is a local text trial only: four presets/custom S2–S4, confirmed scoped dictionary, context/prompt/service configuration draft, original/local/diff/uncertainty/final Markdown preview. No real model call, no credential entry or transfer grant, no production write/send, no changed ASR confirmation. S6 manual is explicitly not connected. Controller and production identity pipeline untouched.
- Engine: exact-span edits, bounded confirmed dictionary, context/scope/priority conflicts, non-cascading replacements, protected lexemes, per-stage schema and single-call injected provider contract, exact configuration binding, cancellation/timeout/late-response isolation, immutable preview selections using shared Markdown renderer. Provider contract ID is not evidence of a verified deployment; only HTTPS syntax is checked. The controlled provider is a test double, not a real API. Same-protection lexical comparison is not semantic proof; manual review only. CJK segmentation, command/path detection, negation semantics, language preservation and proper-name coverage require further adversarial evaluation.
- Evidence before commit: 82 controlled assertions in JS isolate with canonical Markdown renderer and provider/AbortController doubles; 88 additional localized keys checked in zh/en/ja. npm test includes R2 regression. At pre-commit checkpoint real Node/TypeScript/Metro/device/SQLite persistence/real model/real audio tests were not claimed; see verified post-commit CI evidence below. No real correction accuracy, latency, cost or 95 product acceptance score.
- Only remaining R2 delta: verify exact commit CI and native settings; persist/recover real raw/local/suggestion/final/rendered snapshots with document/segment versions after existing local gate; review UI in actual ASR confirmation without bypass; add verified deployment-specific HTTPS provider, separate explicit text transmission grant/secure credentials; concurrent processing with ordered frozen snapshots after shared lifecycle/outbox gates, no reprocess on retry. S6 manual full-document versioned workflow, dictionary import/export and real quality corpus/50+ consented spoken samples, CER/WER/term error/false edits/P50/P95/token cost. Reuse existing core; don't repeat presets, local dictionary engine, isolated trial panel, native generation or ASR research. Production enable remains OFF until all hard gates pass. See REFINEMENT-R2.md.

### Verified post-commit R2 CI evidence
- Source commit da77a42d360764b2db247dac010c67cb2721f842. [Logic job 142862916133](https://github.com/shopable-ai/voice-input/actions/runs/46708980232/job/142862916133) completed SUCCESS. Actual Node v22.16.0: npm test and npm run verify:legacy passed; exact log `R2 refinement controlled assertions: 82`, `i18n: 88 refinement labels PASS`; existing structured and legacy SQLite 3.49.1 regressions, segment and receiver outbox regressions passed. Provider input/output remains controlled test data, not real-model quality evidence.
- [Android job 142862916228](https://github.com/shopable-ai/voice-input/actions/runs/46708980232/job/142862916228): actual dependency resolution and TypeScript check completed SUCCESS. Latest observed job state: in_progress; JavaScript bundle step: success; APK step: not yet verified. iOS job latest state: queued. No installed device, live ASR, production snapshot persistence, live model or editor evidence. Production identity remains active. Do not rerun completed source gates as a standalone task; resume remaining gates only. This evidence-only commit does not change application source or test code.

### R2 adversarial safety delta (2026-12-02)
- Base 80f313ced22c8bfe55d2cfb9595f478f9607675d. Existing R2 source CI run 46708980232: logic, Android (actual APK build/upload), and iOS simulator compilation all completed success. No install/runtime claim; these results precede this safety change.
- Reproduced unsafe prior suggestions with exact base engine + controlled provider: 不要打开页面 → 不要关闭页面; full-width amount １２３ → ９９９; 保留草稿 → 删除文稿; arbitrary recognition deletion; keep → delete. None was sent or written to production.
- Hardened existing engine only: Unicode decimal digits and additional numeric context, Chinese/English/Japanese opposite-action lexemes, curly-apostrophe negatives, bounded nonempty lexical recognition replacements, separated filler deletion and narrow clause-start stutter checks. Other repetition is not automatically collapsed. Independent corrections beside protected fields and mixed-script technical terms remain possible. This is conservative and may increase false negatives; lexical safety is NOT semantic equivalence. Production identity, controller, SQLite, receiver and UI unchanged.
- Added 15 adversarial negative cases plus positive mixed-language/Markdown-adjacent regression cases in existing suite. Candidate exact source and canonical renderer executed in V8 with deterministic timer/AbortController doubles: 164 assertions PASS (not actual Node/real model/device, not a timing benchmark). New commit CI to be verified independently. Existing 82 assertions are included, not a second separate total.
- Remaining R2 work unchanged except this completed guard delta: real snapshot persistence/selection after local ASR gate, verified separate model API/auth/grant, concurrent ordered finalization, S6 manual versioned review, dictionary import/export, held-out real spoken corpus and quality/cost/latency evidence. Do not repeat the implemented guard, presets, trial panel or native generation. Keep production adoption OFF.


## R2.1 formal segment refinement — source candidate (2026-12-02)
Task VOICE-INPUT-MOBILE-R2.1-SEGMENT-REFINEMENT. Starting main a3029b3eff3322f29cd91b4c971ee69bbf0f36c9. See [REFINEMENT-R2.1.md](REFINEMENT-R2.1.md) for state contract and test commands. Do not reimplement the R2.0 engine, presets, dictionary, protection, trial panel or R1 native scaffolding.
- Source delta: capture-time immutable config binding + document/segment/attempt/sequence; canonical reducer receives raw. Verified READY saves original and existing HTTP confirmation transactionally. Existing journal has supplemental refinement metadata and a synchronous finalizer, preserving legacy hashes and the raw_text column. Explicit ASR acknowledgement and explicit selection are separate; original-only path remains one explicit user action. Finalized snapshot and Markdown insertion commit in one journal transaction. Late/invalid/cancelled reviews cannot rewrite it. Clear purges snapshots by generation. No independent DB, no model or receiver implementation, no external transmission.
- Native acceptance is still blocked: original ASR endpoint, real phone capture/SQLite/restart, on-device UI and editor delivery have not been established. NATIVE_REFINEMENT_GATE=false, explicit local opt-in additionally required; AI gate=false and no provider constructed. Controlled injected providers only in tests. Raw-only path is intended to remain active, but this source delta must pass real current-commit regression/typecheck/device tests before acceptance. No production 95 score claimed.
- Historical exact baseline logic job [143159386671](https://github.com/shopable-ai/voice-input/actions/runs/46792847848/job/143159386671) success; previous Android retry 46701403532 completed success, iOS baseline compilation success. These precede R2.1. Inspect latest commit CI, especially new tests/segment-refinement.test.cjs, before claiming PASS. Remaining R2.1 delta: address any failing current-commit tests, then native controlled/device review, raw preservation and actual SQLite recovery. If green, source ownership passes to R2.2 (verified separate text model contract, purpose-specific grant, secure credentials, actual invocation). Do not repeat R2.0/R2.1 source except defects. R2.3 owns ordered non-blocking integration/automatic adoption/outbox and real spoken quality evaluation. R1.1 real microphone and authorized ASR gate remains a prerequisite to enabling native refinement.

- First R2.1 exact-commit CI 793fee123eeeb15104d1cf5658eb8e6515ef079f: [logic 143166357416](https://github.com/shopable-ai/voice-input/actions/runs/46794867823/job/143166357416) actual Node 22.16.0: 164 R2 assertions, 94 localized labels, and first 8 real SQLite R2.1 groups PASS. Group 9 failed because the test attempted a company service with auth:none, which the existing engine intentionally rejects. Fixed fixture to use an injected bearer grant, retained and added explicit no-auth rejection test; no real credential/provider. Also reject inconsistent persisted HTTP confirmation/raw snapshot on reopen. Android job typecheck and JS bundle steps passed before fix; current correction CI must be read back. No change to native or real model gate.

- Second R2.1 exact source SHA 96449d606288cf427b2c99ade444379c513c94bb: [logic 143167152265](https://github.com/shopable-ai/voice-input/actions/runs/46795064889/job/143167152265) SUCCESS, actual Node 22.16.0/SQLite 3.49.1, 164 R2 assertions, 12 R2.1 real SQLite groups, npm test and npm run verify:legacy all PASS. Android actual dependency resolution/typecheck/Metro PASS, native assembly not yet observed. Follow-up targeted delta: fail closed on initialization read failure, test genuine cross-segment issued result, raw corruption and actual child SIGKILL recovery after acknowledgment and after final commit. Verify the new exact SHA, not this earlier green run. Gate remains closed; no real phone/model/editor evidence.

### Final observed R2.1 source acceptance (2026-12-02)
- Exact application/source/test SHA [05682c067fb991b3e7a98c1ab2e4440c8fff4f7d](https://github.com/shopable-ai/voice-input/commit/05682c067fb991b3e7a98c1ab2e4440c8fff4f7d). [Logic job 143168538643](https://github.com/shopable-ai/voice-input/actions/runs/46795477566/job/143168538643) completed SUCCESS: actual Node v22.16.0/SQLite 3.49.1, npm test + npm run verify:legacy; R2 164 controlled assertions, 94 refinement locale entries, R2.1 14 actual SQLite groups, including real child SIGKILL after ASR acknowledgement and after final commit (no duplicate), raw integrity corruption block, stale engine-issued cross-segment review, transaction rollback and raw recovery. Controlled transcripts/provider, not real ASR/model accuracy. [Android job 143168538953](https://github.com/shopable-ai/voice-input/actions/runs/46795477566/job/143168538953) actual dependency resolution and TypeScript check SUCCESS; Metro/APK not yet verified at observation. iOS job 143168539036 in progress; no current native build/install/device acceptance claim. Earlier intermediate native runs superseded by latest source change. This evidence-only commit does not change source/tests; skip CI to avoid canceling in-progress native work.
- R2.1 bounded source + logic scope COMPLETE; native production gate remains false. Remaining R2.1 device validation (real phone ASR, Expo SQLite restart/kill, review sheet/localization/accessibility, native backup/privacy policy) belongs with R1.1 local gate; not a reason to repeat source implementation. No true end-to-end rating, no release or automatic send. Real model integration next: R2.2 only, independently verify deployment/API/auth/TLS/authorization/revocation/credential storage and provider response contract; no actual provider until verified. Do not open the live gate, reimplement R2.0/R2.1 or expand into R2.3. If deployment absent, controlled adapter/tests and explicit blocker, no fabricated real service. R2.3 owns ordered non-blocking integration/auto-adopt/outbox and spoken quality evaluation. Existing R1.1 native and secure receiver responsibilities unchanged.


## R2.2 independent text model integration — partial source (2026-12-02)
Task VOICE-INPUT-MOBILE-R2.2-REAL-MODEL-INTEGRATION, baseline 04323b31fbbb24f36b1f015c416cb51ab538d330. See [REFINEMENT-R2.2.md](REFINEMENT-R2.2.md) for exact service boundary and tests. Previous exact R2.1 CI run 46795477566 now reports logic, Android and iOS jobs all completed success; this is historical compile/logic evidence, not native install, actual ASR or real text service acceptance.
- Historical desktop punctuation client is a /chat/completions candidate only; existing FunASR is ASR only. No verified/authorized live text deployment, credential or data policy. No real text call or model quality claim.
- Added one-shot exact-service/profile/original/attempt bound text grant and structured JSON protocol adapter, Node strict HTTPS reference transport and controlled TLS integration suite, optional RefinementPanel runtime with separate consent and cancellation/diff/diagnostics. Existing app supplies no verified native runtime, so remote trial stays disabled. No production gate changes, no draft/outbox side effects, no stored credential.
- Current source/tests pending exact-commit CI verification. Native secure vault/transport implementation and device verification, live deployment contract/authorization and real model request/response still BLOCKED/NOT RUN. Remaining R2.2 only: supply verified service dossier, implement native vault/strict transport and composition root, validate real authorized trial and actual device UI. Do not reimplement adapter, grant, previous engine or segment persistence except evidence-backed defects. R2.3 remains deferred, not a completion handoff.

### Initial R2.2 exact source CI (2026-12-02)
- Source [ed0a18f48b723edc7e858cbb2d4e8781787dbcb9](https://github.com/shopable-ai/voice-input/commit/ed0a18f48b723edc7e858cbb2d4e8781787dbcb9); [logic job 143178331496](https://github.com/shopable-ai/voice-input/actions/runs/46798437955/job/143178331496) completed SUCCESS: real Node 22.16.0, actual loopback TLS fixture 21 groups, R2 164 assertions, R2.1 14 real Node SQLite groups incl. actual child SIGKILL, 107 refinement labels, legacy regressions PASS. No actual model, no native network/vault evidence.
- [Android job 143178331713](https://github.com/shopable-ai/voice-input/actions/runs/46798437955/job/143178331713) actual dependency resolution, TS and JS bundle SUCCESS; build was in progress at observation. iOS in progress. No install or real ASR/model.
- Follow-up narrow hardening: revoke/reset when runtime changes, require canonical allowed route in new saved endpoint drafts, explicit missing/wrong bearer and local none, delayed vault cancellation, actual HTTPS plus actual SQLite review and write guards. Verify this new source SHA independently; no production gate change.

### Latest observed R2.2 bounded-source acceptance (2026-12-02)
- Exact application/test SHA [169563d6477672dac5592f1ed4057e2079a28382](https://github.com/shopable-ai/voice-input/commit/169563d6477672dac5592f1ed4057e2079a28382). [Logic job 143179912969](https://github.com/shopable-ai/voice-input/actions/runs/46798849123/job/143179912969) completed SUCCESS: real Node 22.16.0 / SQLite 3.49.1; npm test and npm run verify:legacy passed; R2 164 assertions, 107 refinement labels, R2.1 14 real Node SQLite groups (incl. real SIGKILL), R2.2 26 controlled actual HTTPS groups. New evidence includes actual wrong bearer, local no-auth, delayed vault read revocation, actual HTTPS + SQLite original preservation, no draft write before independent ASR acknowledgement and choice, immutable freeze/replay, unsafe suggestion rejected. All model responses are synthetic fixtures, not actual model or speech quality evidence.
- [Android job 143179913263](https://github.com/shopable-ai/voice-input/actions/runs/46798849123/job/143179913263): actual dependency resolution, TypeScript and JS bundle SUCCESS; APK build in progress at last observation. iOS job 143179913489 dependency resolution SUCCESS, simulator compilation not yet verified. No install/real phone. This evidence-only commit skips CI so as not to cancel in-progress builds; source and tests unchanged.
- Source/controlled protocol integration PASS. Real deployment verification/authorization BLOCKED (no actual authorized address/model/protocol/data policy/credential provisioning found in reviewed project or prior supplied context). Android/iOS secure vault and strict native transport not implemented; current app injects no runtime, remote button disabled, no external model calls. Native ASR/SQLite and production refinement gate remain closed. No actual model accuracy, latency, native credential security or delivery claim. Do not declare R2.2 complete or advance to R2.3. Only remaining R2.2 delta is native secure vault/transport + verified deployment/composition root + real authorized trial/device evidence. Reuse this adapter and tests, existing engine and segment store; do not regenerate native projects or repeat completed earlier work.

## R2.2-B native module candidate (2026-12-02; remaining delta)
- Prior exact-source CI run 46798849123 now reports all three jobs success, including Android debug APK build and iOS simulator compile. Parallel R1.2 evidence at b6a6c9f confirms prior APK install and cold start on Pixel 5 plus limited UI and SQLite file creation; actual microphone/ASR, document persistence/recovery, delivery, and iOS installation still unverified. Preserve evidence/r1.2-local/.
- Added local Expo native vault and one-shot HTTPS transport, JS native composition, registration/credential UI and controlled bridge contract regression. See REFINEMENT-R2.2.md R2.2-B. Native source candidate, NOT device accepted; no actual deployment or real model result. Do not reimplement R2.0/R2.1/R2.2-A or regenerate native projects. Recheck latest exact source CI and fix actual build defects only.
- Remaining R2.2: run platform-controlled acceptance of native storage, TLS, redirect/replay/timeout/cancel and UI on Android/iOS before real user-approved deployment registration/independent trial. Actual service details/authorization remain external blockers. Keep R1.1 ASR/SQLite gates and R2.3 closed; no automatic correction/delivery. Native security failure is a hard veto. Continue through this single NEXT.md; record exact SHA and actual evidence.

### R2.2-B actual CI checkpoint (2026-12-02)
- Source d2837c8ea775ab41de72001d4646c67a69922456 is committed and verified on main. Run 46801538049 logic completed SUCCESS: real Node/SQLite/HTTPS regression and new controlled bridge contract, 126 labels. Android TS/autolink/Metro PASS, native build in_progress/not concluded. Apple dependency/TS/autolink PASS, native build in_progress/not concluded. See REFINEMENT-R2.2.md for fixture command and platform test matrix. No new real device or actual AI model acceptance.
- Next work is local Codex native build/test/fix/acceptance of the existing source; do not create another R2.2 implementation. Use synthetic HTTPS fixture and credentials first, verify request counters/TLS/rotation/restart/cancel/no replay and settings review; only then configure the actual user-approved deployment locally and perform a separate consented non-sensitive trial. Preserve concurrent R1.2 device evidence and prioritize its basic real ASR/SQLite gate; do not unlock formal automatic correction/delivery or R2.3.
