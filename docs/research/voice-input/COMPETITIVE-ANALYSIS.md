# Voice Input R3.1 — 12项核心竞品、能力与真实需求
2026-12-02；基线 3c449c878ae77e3cc2f5f04029728d631c384d0f；[目录与证据分级](PRODUCT-CATALOG.md)；[固定源码定位](../../voice-input-open-source-research.md)。本轮为桌面深研而非安装实测；留存机制是功能推导，不是用户留存数据。官方声明A、第三方B、社区/厂商规模C、本轮无第三方R。

2026-12-23 补充 [手机语音到电脑光标的竞品调研](PHONE-TO-DESKTOP-COMPETITORS.zh-CN.md)，汇集停录直写、录中同步和文本整理的公开证据与待实测项。

## 核心12项（按研究主题）
|对象/任务/持续使用机制假设|核心功能与减少操作成本|差距/局限|可迁移与复用条件|主动不做|
|---|---|---|---|---|
|Typeless：口述即成文，减少修改|改口、去重复、结构、词典、应用风格|过度整理可能改变原意；历史同步非手机到电脑光标|同语料对照保真；显式手势优先；无可确认代码API|不复制UI/云历史/自动生成|
|Wispr Flow：跨应用办公与AI提示词，少打字|轻声、词典、混语、段落、改口、首次使用引导|云端/价格/版本质量波动；多电脑定向未证实|学习短引导和质量；无复用代码证据|不做会议和企业后台|
|Superwhisper：专业可控听写/编程|语音与语言模型分开、模式、coding agents、本地模型|离线AI部分模式、模型配置及端侧成本|现有逻辑分层、按需单请求、四预设；不依赖专有接口|不做MCP生态和自动执行|
|Aqua Voice：技术名词/多语跨应用|上下文、实时档、语音编辑、iOS动作按钮|Android无障碍权限、服务端处理；实时高档付费|用户批准词表优先，学习动作/状态提示|不默认读屏上传|
|豆包输入法：中文混语日常听写|方言、轻声、术语、整理（官网声明）|语义补全可能改变要求；IME切换成本|中文免费基线；样本对照|不造完整键盘或自训模型|
|Voltip：手机电脑协同|配对、ASR、nonce与注入分层；已有固定源码|AGPL；音频/文字路径、幂等与焦点未实测|学习配对、平台测试边界；已有实现无缺口不替换|不迁移Rust/Tauri；nonce≠完整防重放|
|Handy：免费本地桌面听写|快捷键、可换模型；稳定版v0.10.2、27资产|桌面ASR非手机；模型许可另核|本地质量和快速操作基线；MIT逐文件审查|不重建桌面ASR|
|BiBi Keyboard：Android识别服务|RecognitionService/AIDL/sessionId回调；已有固定源码|权限、Pro、终态/安装成本|有缺口才验证标准API、取消/迟到/连续100段；Apache许可另审模型|不引入IME/LSPosed/悬浮层|
|CapsWriter-Offline：中文术语与长听写|音近热词、角色润色、v2.6|同音误修、模型/词典许可|相同语料比较确定性词典、音近候选；固定源码已保存|不搬Python应用/模型|
|TypeWhisper：按应用定制听写|应用/域名/快捷键Workflows、多引擎词典历史（开发者自述）|工作流复杂、最近release预发行、GPL|新管道标杆；四预设、原文及单请求；待专项源码定位|不做DAG，不引入GPL代码|
|Transcribro：Android本地隐私|本地键盘/识别服务、ISC|最近release 2025-08，中文/接口待核|有缺口时与BiBi比较；保留现有手势|不同时维护两套集成|
|AudioPen：长口述到文稿|原文/重写强度/长度/自定义风格|高强度可能改变代码/需求、结构漂移|主动全文优化、保留原文/变体|不造录音历史库、会议助手|

来源： [Typeless](https://www.typeless.com/) [价格](https://www.typeless.com/pricing) [Wispr商店](https://play.google.com/store/apps/details?id=com.wispr.flowapp) [Superwhisper文档](https://superwhisper.com/docs/get-started/introduction) [coding agents](https://superwhisper.com/docs/get-started/coding-agents) [Aqua更新](https://aquavoice.com/ja/changelog) [Aqua Android隐私](https://aquavoice.com/ja/android) [豆包](https://ime.doubao.com/pc) [AudioPen](https://www.audiopen.ai/) [TypeWhisper开发者](https://www.reddit.com/r/macapps/comments/1umikks/os_typewhisper_150_opensource_macos_dictation/)；开源见目录及既有固定源码。访问2026-12-02，未独立测精度、速度或留存。
## 能力地图及矩阵
A公开声明；S源码；T本项目受控测试；D需求/用户反馈；?未确认（非不存在）。本/云为识别方式，平台限制另核。
|对象|识别|上下文/应用|改口/去冗余|词典|手势Markdown/盲操作|原文/文稿|手机选电脑并投递|确认/撤销/防重|处理模式|
|---|---|---|---|---|---|---|---|---|---|
|Typeless|A云|A|A|A|?|A历史|?|?|A场景|
|Wispr|A云|A|A|A|?|A历史相关|?|?|A风格|
|Superwhisper|A本/云|A|A模式|A|?|A历史|?|?|A自定义|
|Aqua|A云/实时|A屏幕|A|A|?|?|?|?|A指令|
|豆包|A云/离线另核|?|A整理|A术语|?|?|?|?|A整理|
|Voltip|A本/云|?|?|?|?|?|A配对，路径待验|S nonce非全文幂等|S模块|
|Handy|A本|?|?|?|?|?|?|?|A引擎|
|BiBi|A本/云|?|A可选|?|?|?|?|S session非投递|S provider|
|CapsWriter|A本|?|A角色|A音近|?|A历史|?|?|A角色|
|TypeWhisper|A本/云|A|A|A|?|A历史|?|?|A工作流|
|Transcribro|A本|?|?|?|?|?|?|?|?|
|AudioPen|A语音处理|A风格|A|?|?|A原文/稿|?|?|A强度|
|Voice Input|D/T生命周期夹具|D明确目标|D可选|D|D设计/HTML模拟|D/T本地与outbox核心|D用户报告；正式发现未完|T核心/VS Code子门禁|D四预设/分层|

完整地图：采集（按住/点按/持续、静音、流式/final、多语言/离线降级）；处理（口误同音/英文术语、口头禅/改口、标点段落标题/列表/Markdown、个人/项目词典、翻译、上下文/管道）；交互（单手、全屏手势、触觉/快捷键/悬浮球、条件撤销、文稿、读屏、语音指令）；设备（发现、配对、历史缓存、换IP、绑定目标/幂等、断网恢复、授权、安全）；质量商业（上手、时延、准确/保真、手工返工、稳定、隐私、付费/留存）。未知不填勾；Gboard纠错选择及指令 [官方](https://support.google.com/gboard/answer/11197787?hl=en) 有型号/语种限制；[Talon](https://talonvoice.com/) 区分命令和听写；[Windows](https://support.microsoft.com/en-us/accessibility/windows/voice-access/voice-access-frequently-asked-questions-faqs) 区分离线Access与在线Typing；[Voice In](https://dictanote.co/voicein/) 学习网页短路径。
## 用户需求与反证
|场景|直接/间接来源与日期|强度、原因与决策|
|---|---|---|
|终稿等待|[Reddit](https://www.reddit.com/r/macapps/comments/1qjnqss/wispr_flow_is_solid_but_is_there_any_alternatives/) 2026-01-23一用户称VoiceInk结束后多等2–4秒|个案非测速；流式/final取舍，测stop-to-ready/APPLIED，禁止partial抢发|
|价格与本地隐私|[Reddit](https://www.reddit.com/r/macapps/comments/1n00fmc/which_is_the_best_app_on_mac_for_speechtotext/) 用户称贵但愿付；[HN](https://news.ycombinator.com/item?id=44942731) 2025-08-18 本地/开源讨论591点/152评论快照|方向信号，非转化率；默认原样/BYOK可选，先测成本|
|起始目标与结束焦点不同|同HN用户希望文字进开始说话时的文本框|直接需求个案；冻结目标、不要盲粘贴|
|名称反复识别错、调参负担|[Reddit](https://www.reddit.com/r/Productivitycafe/comments/1y63eqq/wisprflow_alternative/) 2026-11末反馈|个案且可能推广；词典可确认撤回、少预设|
|自动排版过强|[Reddit](https://www.reddit.com/r/ProductivityApps/comments/1y6ws2n/best_dictation_app_for_iphone/) 2026-11末用户称随意消息被整理成列表|个案；手势优先、原文保留、可关AI|
|混语与非母语|[TechCrunch](https://techcrunch.com/2026/05/09/voice-ai-in-india-is-hard-wispr-flow-is-betting-on-it-anyway/) 2026-05-09 印英混语采用及印度移动占比|间接信号，不能外推中文付费市场；保护技术词、数字、否定|
|不同应用插入差异|[TypeWhisper开发者说明](https://www.reddit.com/r/macapps/comments/1umikks/os_typewhisper_150_opensource_macos_dictation/) 2026年7月|厂商自述，非独立用户；先明确授权目标，禁止危险通用回退|
|手机优先、多电脑、盲操作|本项目用户实际报告/PRD；Voltip/PhoneMic/VibeCast的供给|单用户强需求、市场规模未知；替代有桌面快捷键/手机麦克风/远程键盘；任务级对照|
|长提示词/AI编程|Superwhisper coding agents/Aqua/Spokenly公开定位，项目用户|供给与个人需求，非独立留存；测试段落、验收清单和路径|
需求样本非代表性，有自选择/推广偏差；未获得评论总体、外部访谈及付费意愿量化。不能宣称任何组合全球唯一。
## 市场证据
Wispr Flow GP 1M+、美国iOS约20K评分；Sensor Tower经TechCrunch报道2025-10至2026-04移动下载>2.5M（上表来源）；2026-08-17融资2.8亿美元、估值20亿美元（[Reuters](https://www.reuters.com/technology/wispr-flow-valued-2-billion-latest-funding-round-2026-08-17/)、[TechCrunch](https://techcrunch.com/2026/08/17/wispr-raises-280m-at-2b-valuation-as-it-looks-beyond-dictation/)）。融资不等于市场规模/收入；下载非MAU；Gboard整键盘非语音量；厂商自报不混排。价格为访问日快照。未查到可证实TAM，不做定量预测。
