# Voice Input（语后输入法）· 开源竞品与可复用技术决策

- 研究快照：2026-12-02（JST）；GitHub REST repository metadata 实际读取，Stars/Forks 非活跃用户数。
- 本仓库基线：`5b1abf03f76c8c7e2adb205ce4c7df144cbf746f`（main）。
- 目的：减少重复开发及长期维护，不以代码量或功能堆砌为目标。
- 证据等级：M=仓库元数据；D=已阅读公开文档；S=已抽查指定源文件；R=真实运行。本文无 R 级第三方证据；排名不代表可用性或安全验收。
- 既有权威需求仍为 [手机 PRD](../apps/prototype-preview/PRD.md)、[R1.24 状态](../apps/prototype-preview/R1.24-EXECUTION-STATE.zh-CN.md)、[桌面接收器 NEXT](../apps/desktop-receiver/NEXT.md)。本文仅补充竞品和复用决策，不修改已确认交互、不改变投递协议、不授权删除既有代码。
- 2026-12-02 用户最新反馈：现有手机版本通过 AI 辅助开发已接近完成，符合其个人实际操作需求，支持多电脑适配，匹配度较高。这是用户报告的产品进展，尚未以本轮源码和真机证据独立验收。现阶段以现有手机端为主线，竞品研究由整体替代转为质量对标与局部降本。

## 1. 竞品准入与维护规则

1. **Stars < 10 不进入正式竞品榜、对比矩阵或常规安装测试清单**。只在确有独特价值时保留一条技术参考和风险；不 Fork、不复制项目、不把它当可靠依赖。
2. Stars >= 10 是必要而非充分条件。先按实际用途分类，再在每类按 Stars 降序；另记录 forks、最近 push、许可证、发行物、测试和兼容性。没有维护或运行证据时只列候选。
3. 10–99 为探索候选，100–999 为专项参考，1000+ 优先研究社区成熟度；这是本项目暂定热度分层，不是质量评分。不得因为热度高就直接纳入运行依赖。
4. 数据刷新以 GitHub API https://api.github.com/repos/OWNER/REPO 为准，保留日期。无需反复进行全网泛搜索；下一阶段直接验证已选路径。来源不可访问则标未核验。
5. 仅保留能够对应现有需求或明确降低成本的设计。代码引入前核验固定 commit、具体文件许可证、第三方依赖、模型/服务条款及实际构建。不引入大规模跨语言框架迁移；未通过实验不得替换当前实现。

## 2. 直接竞品：手机识别/手机输入法 → 电脑文字

按 Stars 排序；均为未实测候选。

| 项目 | Stars | Forks | 最近 push (UTC 日期) | 仓库许可证 | 定位/局限 |
| --- | ---: | ---: | --- | --- | --- |
| [Voltip](https://github.com/sunerpy/voltip) | 145 | 13 | 2026-12-01 | AGPL-3.0 | 多端听写，手机独立或配对作为麦克风/键盘；需验证手机识别后发送文字的准确路径；不直接复制现行代码到闭源产品 |
| [QAA AirType](https://github.com/QAA-Tools/qaa-airtype) | 87 | 18 | 2026-01-19 | MIT | 手机输入法 + 网页主题 + 电脑粘贴；Windows 优先，macOS 未验证 |
| [PhoneMic](https://github.com/franj/PhoneMic) | 82 | 15 | 2026-11-30 | Apache-2.0 | 手机输入法 + 扫码传输 + 上屏；主要 Windows，需核查依赖许可证及消息确认 |
| [VibeCast](https://github.com/Pls-1q43/VibeCast) | 54 | 8 | 2026-06-24 | MIT | 手机网页草稿与 macOS 指定应用同步，AI 编程；采用实时镜像语义，与本项目 final-only 不同 |

跨设备相邻竞品（不等于手机 ASR 后文字发送）：[CmdPalm](https://github.com/rahatsagor/CmdPalm)，238 Stars / 10 Forks，2026-11-27 push，AGPL-3.0；Mac 端识别手机音频，浏览器遥控、扫码配对、设备设置与暂停。仅比较配对、停止输入和跨设备体验，不作为手机 ASR 的直接替代。

## 3. 专项竞品/成熟模块候选（各类按热度排序）

### 桌面听写及文本处理

| 项目 | Stars | Forks | 许可证元数据 | 优先参考内容 |
| --- | ---: | ---: | --- | --- |
| [Handy](https://github.com/cjpais/Handy) | 41033 | 3866 | MIT | 本地 ASR、快捷键、全局上屏 |
| [FluidVoice](https://github.com/altic-dev/FluidVoice) | 13397 | 1015 | GPL-3.0 | macOS 原生体验、按场景增强 |
| [OpenWhispr](https://github.com/OpenWhispr/openwhispr) | 12504 | 1671 | MIT | 本地/云端模型、词典 |
| [Hex](https://github.com/anomalyco/hex) | 9330 | 661 | MIT | 简洁听写、快捷键、离线转写/上屏 |
| [VoiceInk](https://github.com/Beingpax/VoiceInk) | 7256 | 1037 | NOASSERTION | macOS 输入体验；许可证未确认，不引入代码 |
| [CapsWriter-Offline](https://github.com/HaujetZhao/CapsWriter-Offline) | 7182 | 681 | MIT | 中文热词、音素纠错、LLM 润色；先验证算法与依赖 |
| [OpenLess](https://github.com/Open-Less/openless) | 4209 | 410 | AGPL-3.0（当前默认 beta） | AI 文本处理、个性化字典、场景配置；现行代码仅作设计参考 |

### Android 语音识别

| 项目 | Stars | Forks | 许可证元数据 | 优先参考内容 |
| --- | ---: | ---: | --- | --- |
| [BiBi Keyboard](https://github.com/BryceWG/BiBi-Keyboard) | 930 | 64 | Apache-2.0 | **首选接口集成实验**；Kotlin、多 ASR、流式识别、备用引擎、标准 RecognitionService/AIDL |
| [Whisper To Input](https://github.com/j3soon/whisper-to-input) | 144 | 38 | GPL-3.0 | 中英日混输、可切换识别服务；较久未 push |

[FUTO Voice Input](https://github.com/futo-org/voice-input) 368 Stars / 33 Forks；源代码可见但为 FUTO Source First License 1.0（非一般宽松开源许可），开发重点转移到 FUTO Keyboard；仅作 Android 输入接口参考，当前文档明确不支持 SpeechRecognizer API，不进入开源复用榜。 

### 通用跨设备基础设施（非语音竞品）

- [LocalSend](https://github.com/localsend/localsend) 101766 Stars / 5912 Forks，Apache-2.0：设备发现、跨平台传输的设计参考；文件传输不能证明原生光标注入或可靠文本提交。
- [KDE Connect](https://github.com/KDE/kdeconnect-kde) 4212 Stars / 332 Forks，仓库许可证元数据未返回：设备信任、连接管理、远程输入；具体平台和功能需独立验证。

不把专项/通用模块的 Stars 和直接竞品混排后宣称功能覆盖。

### 3.1 商业产品体验标杆（与开源 Stars 榜分离）

**[Typeless](https://www.typeless.com/zh-cn) · P0 产品体验对标，不是代码依赖或整体替换候选。** 截至 2026-12-02，未确认可用于本项目复用的官方开源仓库或公开识别 API；Stars 准入门槛仅适用于开源仓库，商业产品不赋予虚构 Stars，也不混入开源排行。

- 官方首页与[口述使用指南](https://www.typeless.com/help/quickstart/dictate)：桌面与手机端直接在各自应用的文本框中听写。自动清理填充词和重复表达，理解口述中的自我修正，整理列表与步骤，个性词典、语种变体和按应用适配风格。官方首页宣称支持 macOS、Windows、Linux、iOS、Android；[下载页](https://www.typeless.com/downloads)实际列 macOS/Windows 与 App Store/Google Play，Linux 获取方式另核，不宣称已安装。
- [Android V2.5.0 发布记录（2026-08-26）](https://www.typeless.com/help/release-notes/android/keep-your-history-synced)：可启用跨设备历史同步。同步历史不等于把手机终稿自动投递到所选电脑当前光标；本轮未找到官方指南证实多电脑实时定向上屏、手势 Markdown 或盲操作震动能力，不据此断言完全不存在。
- [官方定价](https://www.typeless.com/zh-cn/pricing)：公开页显示 Free 每周 8000 词（中文页表述单词/字数不完全一致，以实际账户计量为准）；Pro 年付折合 12 USD/月，月付 30 USD/月，无限词数及跨设备云同步。仅作商业定位快照，非购买建议。
- 隐私：官方声明听写内容不用于训练、云端处理无数据保留，并提供历史同步选项；区分营销声明和实测，不把零保留等同于离线识别。引入 AI 处理时仍需尊重现有授权、原文保留与本地/云端选择。

| 能力 | 产品学习点 | 建议优先级/约束 |
| --- | --- | --- |
| 去口头禅、重复 | 对已确认转写做保守文本清理 | P0 质量对标；可关闭，不吞掉有意义重复 |
| 自我修正 | 识别改口后的最终意图 | P0 质量对标；保护否定、数字、技术要求，含歧义时保留或审阅 |
| 中英混输 | 中文口述英文 API、路径、项目名 | P0 质量对标；同一批真实样本比较 |
| 词典与个性化 | 用户确认后积累专业术语 | P1；禁止错误自动学习、支持范围/撤销 |
| 自动结构化 | 段落、标题、步骤、列表 | P1；显式手势 Markdown 优先于模型猜测 |
| 语气/场景 | 按场景选择文字优化方式 | P2；不另建复杂 UI，不影响现有快速路径 |
| 语音编辑、翻译 | 已选文本的修改与语言转换 | P2 或按需；独立操作，不混入默认听写 |

验收建议：不扩张当前 MVP，仅为后续质量优化建立小型固定样本集（口头禅、重复、自我修正、技术术语、中英混说、Markdown/代码保护）。比较原始识别、现有处理、Typeless 实际输出的意图保真、误删/误改、术语准确度、延迟与手工修正次数。未实测不宣称优于 Typeless；不复制其专有实现、不依赖未经官方确认的接口。

## 4. 经过抽查的关键技术资产（保存定位，不复制第三方代码）

### 4.1 BiBi Keyboard：避免自行维护整个 Android ASR

固定 commit `e8ba6247aed66ce91fcda9bf6c8ff8129232c023`。
- [标准 RecognitionService 实现](https://github.com/BryceWG/BiBi-Keyboard/blob/e8ba6247aed66ce91fcda9bf6c8ff8129232c023/app/src/main/java/com/brycewg/asrkb/api/AsrRecognitionService.kt)：已抽查继承 Android RecognitionService、权限检查和销毁时会话清理。
- [AIDL 服务契约](https://github.com/BryceWG/BiBi-Keyboard/blob/e8ba6247aed66ce91fcda9bf6c8ff8129232c023/app/src/main/aidl/com/brycewg/asrkb/aidl/IExternalSpeechService.aidl)：start/stop/cancel、sessionId、查询状态、外部 PCM 推送（16kHz 单声道 PCM16LE）。接口注释含 not_pro、busy、invalid、no_permission 等失败码，不能假设免费版可用。
- [回调契约](https://github.com/BryceWG/BiBi-Keyboard/blob/e8ba6247aed66ce91fcda9bf6c8ff8129232c023/app/src/main/aidl/com/brycewg/asrkb/aidl/ISpeechCallback.aidl)：state/partial/final/error/amplitude，均带 sessionId。不是识别结果完整性或幂等投递的证明。
- [接口测试工具](https://github.com/BryceWG/SpeechRecognizer-Tester)：上游 README 指向的测试入口，仅作为工具候选，不列竞品。

建议（后续可选能力，非当前主线阻塞项）：仅当现有 ASR 确有质量、稳定性或维护成本问题时，验证标准 Android SpeechRecognizer 显式选择服务组件，再考虑 AIDL adapter；现有 RN 手势 UI/段生命周期/文稿及投递保持独立。验证权限、服务发现、Pro 限制、按住/松手、取消、终态与迟到回调、前后台、连续 100 段、混合语言。外部服务独立安装与调用可能减少维护；不自动引入其 IME、悬浮窗、LSPosed、整套 Compose UI。若接口不能提供可靠终态或许可不满足，继续现有 ASR adapter，不重写项目。

### 4.2 Voltip：完整产品标杆，不是直接 Fork 决策

固定 commit `535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5`。
- [ASR crate](https://github.com/sunerpy/voltip/tree/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-asr)、[本地 ASR crate](https://github.com/sunerpy/voltip/tree/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-asr-local)：目录确认存在云端供应商和本地转写/VAD/流式接口，供 ASR adapter 边界参考。
- [配对 nonce ledger](https://github.com/sunerpy/voltip/blob/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-pairing/src/nonce_ledger.rs)：抽查确认有固定容量的近期 nonce 去重及测试；有淘汰窗口，不能代替完整重放保护、过期验证或身份绑定。
- [输入注入模块](https://github.com/sunerpy/voltip/tree/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-inject)：源码树含系统剪贴板、平台、选择区、session 和真实显示/剪贴板测试入口。具体平台行为未验收。
- [restore.rs](https://github.com/sunerpy/voltip/blob/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-inject/src/restore.rs)：抽查为 GNOME remote-desktop 权限恢复 token 存储，不是剪贴板恢复；有内存实现和日志不泄漏测试。
- 仅学习边界划分、凭据隔离、配对及平台注入测试。现行 AGPL-3.0，不能默认适合闭源复制或合并；独立运行、接口调用和分发分别核验许可义务。无须迁移 Go 接收器到 Rust/Tauri。

### 4.3 VibeCast：目标绑定、修订闸门、提交与输入分离

固定 commit `374e37b799dfc708e9c66c882fbdc35b859b2fe2`。
- [协议](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/shared/protocol.md)：目标焦点状态、会话、修订号、ACK、mirror/editor 两种语义；编辑器不能读取选区时应失败而非整页替换。
- [RevisionGate](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/mac/Sources/VibeCast/Session/RevisionGate.swift)：已抽查按目标记录单调修订号。
- [SendGate](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/mac/Sources/VibeCast/Session/SendGate.swift)：已抽查会话+目标+revision 去重、未应用 revision 不提交；内存集合不具备重启后持久幂等保证。
- 学习焦点检查、ACK 和纯逻辑闸门；保持现有 Voice Input final-only 契约，不引入实时镜像、自动回车或自动提交 ChatGPT/Codex。

### 4.4 PhoneMic / QAA：快速建立使用基线

- [PhoneMic 协议](https://github.com/franj/PhoneMic/blob/5f66dcb0fa790229e0d4b0df2389af674f483617/docs/wire-protocol.md)：公开设计记录编码与加密职责分离、握手、binary 消息；[测试目录](https://github.com/franj/PhoneMic/tree/5f66dcb0fa790229e0d4b0df2389af674f483617/tests) 含 E2EE 测试。文档部分阶段标已落地但未独立执行。纯文本场景无需为了二进制协议重写已有 Go/JSON 合同。
- [QAA README](https://github.com/QAA-Tools/qaa-airtype/blob/66a2877691868b30a9203643cc32bc82f4f8be5b/README.md)、[主题目录](https://github.com/QAA-Tools/qaa-airtype/tree/66a2877691868b30a9203643cc32bc82f4f8be5b/theme)：扫码、可更换 HTML UI、编辑停止后发送的参考。定时静默不能当作 ASR 最终确认；历史重发必须防止重复插入。跨网 relay 不在本轮目标。
- 优先真实使用测试，不把 Python 依赖栈引入已有 Go 接收器。

### 4.5 中文纠错

[CapsWriter-Offline](https://github.com/HaujetZhao/CapsWriter-Offline/tree/84912d5218ee5e51e216c54dc15a1cb0f466eb76) 与 OpenLess 仅作为热词、音近匹配、分场景润色候选。下一步用真实中英混输错误样本比较准确率、误修复率、延迟；保留原始 final、确定性规则与可选 LLM，保护 Markdown、代码、项目名、路径。不预先引入完整桌面应用或 LLM 编排系统。

## 5. 低热度技术备忘（非竞品表、非复用队列）

仅记录读过的 README 设计点。下列项目 Stars 均小于 10，不参加排名、对比、常规安装或整仓审计。

- [PhoneDeck](https://github.com/leolemon777/PhoneDeck)（7）：多台电脑自动发现及滑动切换；音频共享与本项目独立文本投递不同，保留单目标明确授权。
- [VoiceInput](https://github.com/ciddwd/VoiceInput)（3）：mDNS→UDP→手工 IP 降级、Go/Flutter 分层；macOS/Linux 注入未完成，不做接收器依赖。
- [VoiceSync](https://github.com/sedationh/VoiceSync)（2）：可调自动发送延迟、历史 IP、Bonjour；不能用 2 秒不变替代 final 或以历史 IP 代替设备身份。
- [Voice Keyboard](https://github.com/talongao/voice-keyboard)（1）：单文件桌面程序、手机网页摇杆和扫码；README 披露前台窗口漂移、曾丢字符和配对密钥/PIN 日志风险，不能照搬其实现。

这些思想若已在现有 PRD 或生产模块覆盖，不再创建重复任务。

## 6. 决策与执行顺序

- **现有产品主线优先（覆盖本文件旧替代优先顺序）**：用户反馈手机版本接近完成且符合实际需求，保留现有手势 UI、多电脑、ASR 与投递实现；先核对当前 main 的实现和真实验收状态，补齐未完成的端到端测试和缺陷，不回退到旧原型、不重写、不改变既定架构。不得仅因第三方 Stars 较高就替换可用代码。
- 竞品质量对标：Typeless 为 P0 文本质量标杆，Voltip 为跨设备产品参考；独立试用不阻塞当前版本收尾。PhoneMic/QAA/VibeCast 仅在有明确功能缺口时验证。
- 最小增量：BiBi 标准识别服务或合规 AIDL 作为备选 ASR provider；现有识别有已验证的缺陷或维护成本收益时才立项，保留现有 UI、资源/段契约。禁止并行另造全套 ASR。
- 桌面：继续以既有独立 Go 接收器为基线；先核验实际代码和已有测试状态，借鉴 VibeCast 闸门及 Voltip 平台测试思想，不重写或跨语言迁移。仅在实验表明成本更低且安全/许可通过时替换局部组件。
- 保护现有差异化：大面积手势/Markdown、盲操作、文稿、明确选择电脑、最终段可靠投递、可选纠错；已能满足需求的通用能力也保留。复用仅针对有证据的缺陷、成本或能力缺口，不能破坏这些需求。
- 本地验收门禁：真实 Android + Mac（按需要补 Windows）；取消/迟到回包、快速切段、权限拒绝、100 段连续输入、网络断开、同 ID 重试、焦点漂移、中英混输、Markdown 保真、未授权目标拒绝、无自动提交；逐条记录版本、环境、结果和失败日志。明确区分已接收/已插入/插入结果未知；不确定时不盲重试。
- 不凭 README、测试文件存在或 Stars 判定通过。不重复 R1.24 或桌面阶段已完成的测试；当前实测和代码复用决策未完成，不给工程 95+ 虚假评分。

**下一轮唯一优先任务：基于现有手机版本和桌面接收器，完成剩余真实端到端使用验收及缺陷收尾。** 先读取最新执行状态，避免重复已通过任务。Typeless 文本质量对标作为后续迭代研究，BiBi 接入 spike 和 Voltip 替代性实验降为有明确缺口才触发的可选任务；不先 Fork 第三方项目。

## 7. 来源与限制

GitHub REST 元数据和固定源码链接见上述表/章节；公开发现索引：[Awesome Voice Typing](https://github.com/primaprashant/awesome-voice-typing)、[Android Voice Keyboard Roundup](https://github.com/danielrosehill/Android-Voice-Keyboard-Roundup)。索引用于发现，不是竞品，也不作为实际运行证据。未做完整源码审计、依赖合规审计、下载/构建/真机实测；不得把本文当作已验收复用授权。本文保存链接、决策和测试入口，不 vendoring、不导入第三方源码、不创建每个候选的独立重复报告。

## 8. R3.1 扩展研究（2026-12-02）
[全球目录](research/voice-input/PRODUCT-CATALOG.md) 含78条发现记录、39正式比较，开源按类刷新真实Stars/Forks及部分release，保留既有固定源码。新增专项候选 TypeWhisper（1953 GPL-3.0，工作流设计参考）、Transcribro（771 ISC，Android接口候选，release较早）、OpenTypeless（715 MIT，文本增强）、Whisper IME（664 MIT）、Dictate Keyboard（343 Apache-2.0）。均未通过逐文件许可/实际运行，不引入代码。既有BiBi/CapsWriter/Voltip/VibeCast定位仍有效；现有手机/ASR工作版本无缺口则不集成。[竞品](research/voice-input/COMPETITIVE-ANALYSIS.md)、[战略](research/voice-input/PRODUCT-STRATEGY.md)、[状态](research/voice-input/RESEARCH-STATE.md)。R3.1 95门禁未达，替代验证非默认主线。
