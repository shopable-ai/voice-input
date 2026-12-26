# 手机语音到电脑光标的竞品调研

归档于 2026-12-23。材料来自用户提供的另一段对话中的公开资料检索，本次补查了主要候选的官方说明和部分对照产品的原始来源。本文是[总竞品分析](COMPETITIVE-ANALYSIS.md)的专题补充。竞品均未在本轮安装实测。语后输入法的产品约定与发布判定见[手机到电脑的 UI 验收](../../voice-input-ui-acceptance.md#产品目标)。

## 先看结论

- **Android + Windows 优先看 PhoneMIC、Voltip、VoiceKeyboard。** PhoneMIC 最适合对照手机实时字幕和设备端中英混说，Voltip 适合对照松手直写及可选润色，VoiceKeyboard 适合对照复用手机输入法的最短路径。
- **把落字时机和落字目标分开看。** PhoneMIC 的按住模式在说话中同步修订电脑文字，点按模式才在停录后统一输入。Voltip 明确描述手机松手后由电脑识别并插入，但官方手机模式文档只明确了录中时长、音量和目标设备，未确认手机实时字幕。几款产品都需要实测开录后焦点变化时的行为。
- **缺少连续的双端实操证据。** 现有材料没有一段可核对秒点的连续画面，完整覆盖手机起录、手机临时字幕、正常停录、电脑原焦点框落字，并显示起录至落字未操作电脑。结论仅限本次材料和所列来源。

按录音入口、手机字幕、投递时机、电脑落点、识别位置、中英混说、整理与原文留存比对。官方文档可证明厂商明确描述了某种行为，模拟演示只说明设计，第三方报道只作线索。未知表示现有资料未确认。原材料中的 5 分匹配分未附逐项评分定义，归档保留候选顺序和可核对的行为描述。

## 主要候选

| 产品与证据 | 平台与识别 | 手机录中字幕 | 停录动作与电脑落点 | 整理与原文 |
| --- | --- | --- | --- | --- |
| [PhoneMIC](https://github.com/23J1633/PhoneMIC) · [使用说明](https://github.com/23J1633/PhoneMIC/blob/main/docs/usage.md) | Android 9+（ARM64）→ Windows 10/11（x64）。手机本地 Qwen3-ASR，模型随 APK 提供，官方明确支持中英混说。局域网模式传文字。 | 官方有录中预览说明及手机截图。 | 使用说明区分两种模式。按住时电脑文字可实时更新，松手定稿。点按模式再次点手机按钮停录后统一写入目标文本框。默认停录流程无需再点发送。 | 有轻量校正，未见独立 LLM 润色说明。手机保留文字历史，最多 200 条。未说明另存校正前文本。MIT。 |
| [Voltip](https://voltip.firlab.app/zh/phone/) · [项目仓库](https://github.com/sunerpy/voltip) · [开发者发布帖](https://www.bilibili.com/opus/1261957830811844616) | Android → Windows、macOS 或 Linux。手机持续传音频，按配对电脑的本地或云端设置识别。手机模式文档列有默认内置中继与自定义中继。支持中文规范化，同句中英混说待验。 | 手机明确显示时长、音量和目标电脑，停录后显示处理步骤与最终结果。录中转写字幕待验。 | 手机按住后松手即可启动出字流程，正常时插到电脑光标。无法插入时可落入电脑剪贴板或历史，应单独记录。 | [ASR 后可选 LLM 润色](https://voltip.firlab.app/zh/recognition/polish)，支持校对预设、自配服务商与本地模型。电脑[历史](https://voltip.firlab.app/zh/dictation/history)保留已记录的识别结果和处理后文本。AGPL-3.0，内置服务限制以官方说明为准。 |
| [VoiceKeyboard](https://ssyq-d6gujxews56a6921f-1304275900.tcloudbaseapp.com/vkb/) · 官方功能与安装说明 | Android 8+ → Windows 10/11（x64）。复用手机输入法，文字经局域网 WebSocket 传输。中英混说、识别在本地还是云端取决于输入法。 | 产品自身未单列字幕。输入法是否显示临时文字待验。 | 官方描述为按住手机语音键、松手后文字进入电脑当前焦点，电脑端依赖 AutoHotkey v2。 | 无需单独配置模型。未见独立润色和原稿保留说明。官网列 v0.3.0、免费、无需注册，手机包为调试签名。 |
| [Voicing](https://github.com/kevinlasnh/Voicing) · 官方 README | Android 手机输入法 → Windows 或 Linux，macOS 需自行构建且仍标为测试状态。同一局域网下发送文字到已选电脑，也有其他连接方式。中英混说待验。 | 未单列手机字幕。 | README 描述语音段结束自动发送到电脑光标，可选自动回车。也描述实时文字增量，需确认目标框何时第一次变化。 | 独立润色、原文留存未说明。README 声称支持撤销，恢复范围待实测。MIT。 |

**来源备注。** [23J1633/PhoneMIC](https://github.com/23J1633/PhoneMIC) 和旧调研中的 [franj/PhoneMic](https://github.com/franj/PhoneMic) 是两个项目。前者当前使用说明通过手机设置发现并选择电脑，原材料里的扫码步骤未沿用。Voltip 发布帖标注 2026-10-22，展示的是由电脑快捷键起录的桌面润色场景，不能据此判断手机端字幕。原材料给 PhoneMIC 和 VoiceKeyboard 标注的 2026-11-03 与 2026-10-17 分别为页面或检索日期，未作为产品发布日期使用。

## 近似流程与相邻产品

| 产品与证据 | 平台与数据路径 | 可对照的动作与差异 |
| --- | --- | --- |
| [投音 CastTone](https://touyin.xiaoyuboi.com/) · 官网功能说明与网页模拟 | iOS、Android → macOS、Windows。USB、Wi-Fi 或热点直连。官网称 Android 支持系统输入法语音上屏。 | 官网声明手机按住说话、松手直达电脑当前输入框，默认仅上屏。另有虚拟麦克风功能。两种模式的实际识别路径、手机字幕、中英混说和是否保留原文待验。 |
| [VoiceInput](https://github.com/ciddwd/VoiceInput/blob/main/README.zh-CN.md) · 官方 README | Android → Windows。macOS 和 Linux 直写为桩实现。局域网直连电脑，可配置 ASR 和 LLM 服务端点。 | 有 ASR 中间结果和可编辑缓冲区，可选原样或分档润色。流程含发送环节，手机录中字幕和松手自动投递待验。 |
| [落笔 Nextype](https://github.com/bi-boo/luobi-nextype) · 官方 README | iOS、Android → macOS、Windows。复用手机输入法，可使用官方中继或自建。 | 文字进电脑光标，手机需点发送。字幕、中英混说和整理能力随所用输入法而变。 |
| [Doubao Susurro](https://1299172402.github.io/doubao-susurro/) · 项目页 | 手机豆包应用 → Windows、macOS 或 Linux，豆包服务配合本地托盘。 | 项目说明支持中英混合。对照剪贴板粘贴与预先定位后自动填入两种流程。手机字幕、原文留存和项目自身的整理机制待核。 |
| [Vibe Key Mobile（声键）](https://github.com/Shiuwn/voice-pad) · 官方 README，[原检索线索](https://devtrends.site/en/projects/shiuwn/voice-pad/) | Android、iOS → Windows、macOS，局域网扫码连接。文档列本地识别和词表选项，各平台安装方式不同。 | 官方描述终端或编辑器里松手填入，回车提交另行触发。手机截图是模拟连接和示例文字。录中字幕、混说和其他应用兼容性待验。 |
| [YOURIO](https://yourio.app/zh-cn/) · 官网 | iOS、Android → macOS、Windows。手机识别，只向电脑传最终文字。普通清理在手机，增强模式可用云或自配服务。 | 跨设备模式由电脑按键起录。可对照手机转写与整理、原始转写留存策略待核。官网列设备端免费、自带 AI 服务免费额度和 Pro 2.99 美元/月。 |
| [FlowVoice](https://github.com/WestbrookLong/FlowVoice) · 官方 README | 手机浏览器与手机输入法 → Windows、macOS。局域网，可选隧道。 | 手机输入框的文字实时进电脑焦点，无需另按发送。适合作为录中同步对照，手机专门字幕与停录后单次投递未确认。 |

## 文本整理与英文侧参考

| 产品与证据 | 借鉴点 | 边界 |
| --- | --- | --- |
| [微信 PC 语音输入](https://cj.sina.com.cn/articles/view/1747383115/6826f34b020037fom) · 第三方报道 | Windows、macOS 桌面快捷键起录，实时转写和自动整理。来源称支持中英混合。 | 用于桌面中文体验对照。服务调用方式与原文留存未知。 |
| [Typeless](https://www.typeless.com/) · [官方定价](https://www.typeless.com/pricing) | 桌面和手机各自的跨应用听写，自动去口头禅、改口和结构化。官网声明支持语言混合。 | 跨设备历史同步未证明能把手机终稿投递到电脑光标。价格为公开页快照，Pro 年付折合 12 美元/月或月付 30 美元，Ultra 200 美元/成员/月。 |
| [SayIt](https://sayitapp.site/zh/) · 官网 | Windows、macOS 电脑快捷键输入。可对照桌面流式字幕、中英混说、ASR 原文与整理结果。本地、云 API 和自建服务均有说明。 | 电脑端流程。可用于观察改口、术语与 AI 提示词整理效果。 |

- [Spokenly](https://spokenly.app/docs/mobile-dictation) 的官网补证写明，手机点按起停，音频经服务中继给电脑识别，再写电脑光标。Mac App Store 版需在 Mac 上按键粘贴。手机临时字幕和跨设备模式下的中英混说待验。
- [SayThere](https://apps.apple.com/us/app/saythere/id6820922289) 的商店页描述由 iPhone 起录并实时写 Apple Silicon Mac，要求支持设备端英语识别。实时输入不可用时可粘贴一次。
- [Nimvo](https://apps.apple.com/us/app/nimvo-remote-control/id6826649334) 的商店页描述 iPhone 或 iPad 边说边写 Mac 焦点框。声明支持两种语言，未证实所需的同句中文和英文混说。

流程与调用次数分开记。手机直写相关产品中，Voltip 和 VoiceInput 明确描述转写后再进行可选 LLM 润色。SayIt 可作为同类桌面流程的对照。PhoneMIC 文档列出本地 ASR 和轻量校正。所列资料未明确说明由单次模型调用完成转写与整理。客户端即使只调用一次转写 API，服务端仍可能分别执行这两步。

## Voltip 与 Typeless 对照

2026-12-23 补充。线索来自用户摘录的文章，以下按两家官方文档整理。两者在通用听写、改口清理、词典和选区编辑上有可对照的功能。Voltip 还提供自选识别服务、可编辑预设和对外接口，可作为 Typeless 的开源替代候选。识别质量、停录时延、润色保真和各平台体验仍待同样本实测。手机直写继续按本专题的跨设备流程单独验证。

| 维度 | Typeless | Voltip |
| --- | --- | --- |
| 价格与部署 | [免费版](https://www.typeless.com/pricing)每周有字数限制。Pro 每成员年付折合 12 美元/月，月付 30 美元。 | [应用](https://github.com/sunerpy/voltip)采用 AGPL-3.0。[开发者介绍](https://meta.appinn.net/t/topic/94356)说明应用和内置服务免费、无需注册。正式版[内置云服务](https://voltip.firlab.app/zh/recognition/cloud)按设备计每日额度，文档快照为 60 分钟识别和 100 次润色。源码构建版无内置服务，自配服务按所选服务商规则计费。 |
| 识别位置与留存 | [隐私政策](https://www.typeless.com/privacy)声明录音和相关上下文在云端处理，返回结果后丢弃。开启历史云同步时可保存历史文本。 | 桌面可用[本机模型](https://voltip.firlab.app/zh/recognition/local)、内置云服务或自配服务商。[隐私说明](https://voltip.firlab.app/zh/privacy)列出默认开启的本机录音缓存，默认限 20 条、200 MB，可关闭或清理。本地 ASR 配云润色时，识别文本及所选上下文会发送给润色服务。 |
| 平台 | [下载页](https://www.typeless.com/downloads)列出 macOS、Windows、Linux、iOS、Android。 | Windows、macOS、Linux 和 [Android](https://voltip.firlab.app/zh/phone/)。Android 可作为电脑麦克风与键盘，也可单独听写并调用服务。iOS 仍列为[计划中](https://voltip.firlab.app/zh/roadmap)。 |
| 识别语言 | [官网](https://www.typeless.com/)声明支持 100 多种语言、自动识别与语言混合。 | [本机 Qwen3-ASR](https://voltip.firlab.app/zh/recognition/local)自动识别 30 种语言。其他本机模型和云服务按各自支持范围记录。 |
| 去口头禅、处理改口 | [听写](https://www.typeless.com/help/quickstart/dictate)会清理口头禅与重复，并保留改口后的表达。 | 开启 AI 润色时，默认的[「校对」预设](https://voltip.firlab.app/zh/recognition/polish)包括去口头禅、保留改口、纠错和补标点。逐句实时输入模式不做 AI 润色。 |
| 个人词典 | [词典](https://www.typeless.com/help/quickstart/history-and-dictionary)支持手动添加，也能从用户纠正中学习。 | [个人词典](https://voltip.firlab.app/zh/recognition/dictionary)最多 500 个词条，另有独立替换规则。识别服务是否接收术语表取决于所选模型及服务。 |
| 按应用调整语气 | [个性化](https://www.typeless.com/help/quickstart/personalization)按使用情境适应语气和风格。 | 桌面[「场景」](https://voltip.firlab.app/zh/recognition/scenes)可按应用和窗口标题匹配，覆盖预设、输出方式、语言等。Android 单独听写时手动选择场景。 |
| 选区语音改写 | [Ask anything](https://www.typeless.com/ask-anything)可对选中文字口述改写指令。 | [「语音编辑」](https://voltip.firlab.app/zh/dictation/voice-edit)按语音指令改写选区。短文通常直接替换，较长的改写结果可转入剪贴板。 |
| 听写翻译 | [Translate](https://www.typeless.com/help/quickstart/translate)可选输出语言。 | 内置[「中英互译」](https://voltip.firlab.app/zh/recognition/polish)，其他语言可用自定义润色预设并验证实际输出。 |
| Agent 管理词典与规则 | 已有自动词典学习。本次查阅的公开资料未确认有供外部 Agent 管理词典或规则的同类 MCP 接口。 | [MCP](https://voltip.firlab.app/zh/recognition/mcp)允许外部工具在授权范围内看命中和纠正线索、回测、编辑词条和建议规则。默认有待确认的规则和可撤销记录。Agent 可结合自己的项目上下文，Voltip 的公开说明未承诺自带跨对话记忆。 |
| 对外转写服务 | 本次查阅的公开资料未确认有 OpenAI 兼容转写端点。 | [本机服务](https://voltip.firlab.app/zh/recognition/service)和无桌面的 Linux `voltip-server` 提供 OpenAI 兼容的 `POST /v1/audio/transcriptions`，可使用所配识别和润色流程。项目 README 将 Paseo 列为接入示例。实际企业 Agent 兼容性待验。 |

### Voltip 桌面本机模型

按[官方本地识别文档](https://voltip.firlab.app/zh/recognition/local)的 2026-12-23 快照整理。在桌面「语音模型 → 本机」下载模型，表中大小来自 Voltip，运行内存和识别速度需要在目标电脑上测量。文章摘录的五项均有对应条目，官方文档还列了 MedASR。

| 模型 | 大小 | 语言 | 设备 | 作用与限制 |
| --- | ---: | --- | --- | --- |
| Qwen3-ASR 0.6B | 690 MB | 30 种，自动识别 | CPU 或 GPU | 通用听写，自带标点。 |
| Qwen3-ASR 1.7B | 1.7 GB | 30 种，自动识别 | CPU 或 GPU | 通用听写，自带标点。官方定位为较高精度、较慢。 |
| SenseVoice Small | 240 MB | 中文、英语、日语、韩语、粤语 | CPU | 轻量模型，带标点，规整数字写法。 |
| Paraformer | 227 MB | 中文（含方言）与英文混说 | CPU | 偏中文，不带标点。可另开 AI 润色补标点。 |
| 实时预览 | 169 MB | 中文、英文 | CPU | 「整段输出」时提供录中字幕。本地流式输出模式下也可提供句子识别结果，取决于所选输出模式和服务。 |
| MedASR | 128 MB | 英文 | CPU 或 GPU | 英文医学口述，整段识别。下载需同意上游使用条款，Voltip 不通过转写服务向其他程序提供该模型。 |

**试用时分别记录音频路径、文本路径和输出模式。** 桌面本机 ASR 可以在离线条件下与关闭润色的选项一起验证。对 Android 配对听写，先记录手机到电脑的音频传输，再确认电脑是否调用云 ASR 或云润色。官方[手机模式说明](https://voltip.firlab.app/zh/phone/)说明 Android 单独听写也要调用识别服务，当前没有手机端本机模型。实时预览表只反映桌面能力，手机录中字幕继续待验。

**对本项目的用途。** 用同一批中英混说、改口、数字和术语样本，比较原始识别、校对结果及手动返工。低资源电脑优先对照 SenseVoice Small 或 Paraformer 与 Qwen3-ASR 0.6B，记录首次加载、内存、停录到落字耗时及错漏。这个对照表用于选择试用对象，未形成迁移或集成决定。

## 后续试用与取证

本节为后续试用建议，目前均待实测。

| 设备组合 | 建议顺序 | 优先确认 |
| --- | --- | --- |
| Android + Windows | PhoneMIC → Voltip → VoiceKeyboard | PhoneMIC 分别试按住和点按。Voltip 核对手机是否有录中字幕，并用相同样本对照关闭润色和启用「校对」。VoiceKeyboard 验证手机输入法字幕、松手后的额外动作和混说质量。 |
| Android + macOS 或 Linux | Voltip 优先，Voicing 补测 | 确认桌面识别资源和中继条件、普通编辑器直写。Voicing 在 macOS 需自行构建，Linux 应记录桌面环境和目标应用。 |
| iPhone + macOS 或 Windows | 投音优先核对按住说话模式，再按平台评估 Spokenly | 先区分投音的麦克风桥接与语音键盘，确认字幕、识别端及是否默认只上屏。Spokenly 在 Mac 记录分发渠道。iPhone + Mac 可加测 SayThere 或 Nimvo 的实时输入。Voltip 的手机模式官方页只列 Android。 |

1. 先记录双端型号、系统与应用版本、安装来源、输入法、识别和润色设置、联网方式。配对后在普通编辑器或浏览器中放置目标光标，并准备一个保持原文的对照字段。
2. 用同一组合成语句，例如「明天下午三点开会，记得带 report」与「评审会上午十点，啊不对，下午两点，带上最新的 report」。按住模式用松手结束，点按模式用正常停止动作。把停录、文本插入、按回车提交分别记录。
3. 用连续双端录像记录起录、临时字幕、停止、目标首次变化和最终落字的秒点。从起录到落字不操作电脑。另跑焦点切换用例，记录是否仍写原字段、写到新字段、提示失败或退回剪贴板。保存目标全文、对照字段、手机回执或提示，缺少证据的项目保持待验。
4. 润色专项保留可取得的 ASR 原文和最终文本，记录改口、口头禅、时间数字与英文术语是否处理正确，并记下停录到最终落字的耗时。借鉴时用[本项目验收门禁](../../voice-input-ui-acceptance.md#产品目标)单独验证语后输入法。
