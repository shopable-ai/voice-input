# Voice Input R3.1 — 全球产品目录（初轮桌面研究）
2026-12-02 JST；main 3c449c878ae77e3cc2f5f04029728d631c384d0f。78 条去重发现记录（含系统及相邻参考），39 条正式比较（15 商业/系统，24 源码可见，其中VoiceInk许可待核）；39 条待核/相邻，不是通过准入的独立产品。非全球穷尽。正式比较按类别与研究价值，开源各类按Stars排序；不跨商业/开源混排。
## 证据约定
A=官方文档/商店/仓库元数据；B=媒体/独立数据；C=厂商自报规模、社区或目录；R=真实运行（本轮无R）。表1官方功能/价格为A；规模若厂商自报为C，商店为A，Sensor Tower媒体引用为B；未证实功能不当作不存在。访问日2026-12-02，抓取日期可能更早。维护：官网可访问不等于有稳定发行；未列最后版本/维护日期未知。商业默认专有/未证实可复用代码。源码项以GitHub为官方入口、用户数/发行包收费未知，Stars非用户；字段未列均未知。项目用途、迁移与风险为分析，不是实测。
## 商业/系统（15）
|产品/官网|用户/场景|平台声明|收费|规模|能力|局限及迁移方向|来源|
|---|---|---|---|---|---|---|---|
|[Typeless](https://www.typeless.com/)|办公/提示词|Mac/Win/Linux/iOS/Android|免费限量；Pro $12/月年付或$30月付；Ultra $200/月|美国iOS 752评分，PH 2.3k关注（较早抓取）|改口、去冗余、词典、结构、风格|云同步不是定向投递，防过度改写|https://www.typeless.com/pricing ; https://apps.apple.com/us/app/typeless-ai-voice-keyboard/id6749257650|
|[Wispr Flow](https://wisprflow.ai/)|办公/AI开发|Mac/Win/iOS/Android|免费；Pro $15/月/$144年|GP 1M+下载；美国iOS 20K评分；2025-10至2026-04移动下载>250万|改口、术语、轻声、多语言、自动段落|云端、各端差异；学习首次使用路径|https://docs.wisprflow.ai/articles/9559327591-flow-plans-and-whats-included ; https://play.google.com/store/apps/details?id=com.wispr.flowapp ; https://apps.apple.com/us/app/wispr-flow/id6497229487 ; https://techcrunch.com/2026/05/09/voice-ai-in-india-is-hard-wispr-flow-is-betting-on-it-anyway/|
|[Superwhisper](https://superwhisper.com/)|开发/隐私|Mac/Win/Linux/iOS/Android（文档声明）|免费/Pro/买断，具体价待核|官方称数十万人，口径未知|ASR/LLM分离、模式、coding agents、本地模型|离线AI限部分模式，配置成本；学习四预设|https://superwhisper.com/docs/get-started/introduction ; https://superwhisper.com/docs/get-started/coding-agents ; https://superwhisper.com/docs/billing/plans|
|[Aqua Voice](https://aquavoice.com/ja)|开发/跨应用|Mac/Win/iOS/Android|2000词试用；Pro $10/月年付；Max $19/月年付|日本GP 1万+、148评价、4.5；11月末抓取|屏幕上下文、实时档、指令、iOS动作按钮|权限和云端，实时档付费；不默认读屏|https://aquavoice.com/pricing ; https://aquavoice.com/ja/changelog ; https://play.google.com/store/apps/details?hl=ja&id=com.aquavoice.android|
|[Monologue](https://www.monologue.to/)|Apple办公/开发|Mac/iPhone/iPad/Watch|免费/Pro；常规年价$144|未知|听写、文稿、MCP/API/CLI|会议非目标、定向上屏未知|https://www.monologue.to/|
|[Willow Voice](https://willowvoice.com/)|办公/开发|Mac/Win/iOS；Android候补|免费/订阅，价未知|官方称150k+专业用户|听写/Scribe/iOS键盘|避免生成替代原意；移动覆盖有限|https://www.producthunt.com/products/willow-voice|
|[Spokenly](https://spokenly.app/)|开发/隐私|Mac/Win/Linux/iOS/Android（官网）|免费本地/BYOK，Local+/Pro|官方称100k+ active，周期未知|流式、本地、混语、指令和历史|端间能力待核；不建完整历史库|https://spokenly.app/|
|[Voice In](https://dictanote.co/voicein/)|网页/ChatGPT|Chrome/Edge|免费60分钟/日；Plus|官网称700k+用户、2900+评价|网页听写、标点、AI Transform|电脑麦克风、浏览器范围；学习短路径|https://dictanote.co/voicein/|
|[AudioPen](https://www.audiopen.ai/)|作者/长口述|Web/Mac/Win/iOS/Android/Chrome|免费/Prime|官方称200k+用户|原文、重写强度、长度、风格|强改写可能改变需求；全文主动处理|https://www.audiopen.ai/|
|[豆包输入法](https://ime.doubao.com/pc)|中文技术输入|PC/移动（移动商店待核）|免费（第三方对比）|未知|方言、术语、混输、轻声、整理|语义补全有风险；不做完整IME|https://tingdong.app/zh/compare/wechat-doubao-voice-input|
|[Gboard](https://play.google.com/store/apps/details?id=com.google.android.inputmethod.latin)|移动通用键盘|Android；高级功能限Pixel/语言|免费|GP 10B+整个键盘累计下载|语音编辑、纠错、部分端内|高级语种表不含中文；非公开ASR API|https://support.google.com/gboard/answer/11197787?hl=en|
|[Apple Dictation](https://support.apple.com/guide/iphone/dictate-text-iph2c0651d2/27/ios/27)|系统听写|iPhone，Mac另核|系统内置|未知|部分语言端内、键盘共用|设备/语言限制；不等于可调用API|https://support.apple.com/guide/iphone/dictate-text-iph2c0651d2/27/ios/27|
|[Windows Voice Access/Typing](https://support.microsoft.com/en-us/accessibility/windows/voice-access/voice-access-frequently-asked-questions-faqs)|系统/无障碍|Win11 Access、Win10/11 Typing|内置|未知|Access离线控制，Typing在线|不混淆两者；桌面麦克风|https://support.microsoft.com/en-us/accessibility/windows/voice-access/set-up-voice-access ; https://support.microsoft.com/en-us/windows/privacy/speech-voice-activation-inking-typing-and-privacy|
|[Talon](https://talonvoice.com/)|免手编程|Mac/Win/Linux X11|免费/Talon+|未知|命令与听写分离、自定义语法|学习成本；不做整套电脑控制|https://talonvoice.com/|
|[いきなりAI 音声タイピング](https://www.sourcenext.com/product/ikinari-ai/voice-typing/)|日本办公/提示词|PC，OS版本待核|价未知|未知|本地听写、按键/免长按、去填充词|日语/中英质量未测|https://www.sourcenext.com/product/ikinari-ai/voice-typing/?i=pt_new-arrival|
## 源码可见（24）
实际GitHub REST metadata 2026-12-02（每仓库 https://api.github.com/repos/OWNER/REPO）。push为pushed_at UTC日期，非最后源码commit；均非archived；部分releases?per_page=1抽查。功能来自既有[固定源码研究](../../voice-input-open-source-research.md)及[Awesome Voice Typing](https://github.com/primaprashant/awesome-voice-typing)等目录，后者为C级发现；非全仓审计。用户/场景：直接=手机到电脑，桌面=本地或云听写用户，移动=Android/iOS本地或键盘用户。借鉴列是功能与迁移方向，不能代替实际使用。
|类别|产品/仓库|Stars|Forks|许可|push UTC|主语言|平台|能力/借鉴|局限|发行抽查|
|---|---|---:|---:|---|---|---|---|---|---|---|
|直接|[Voltip](https://github.com/sunerpy/voltip)|145|13|AGPL-3.0|2026-12-01|Rust|手机/桌面|配对、ASR和注入分层|手机文本路径及许可待验|v0.3.2 2026-12-01|
|直接|[QAA AirType](https://github.com/QAA-Tools/qaa-airtype)|87|18|MIT|2026-01-19|HTML|手机/Web/Win|扫码发送、简化UI|终态/Mac未验；维护较久|未知|
|直接|[PhoneMic](https://github.com/franj/PhoneMic)|82|15|Apache-2.0|2026-11-30|Python|手机/Win|扫码/上屏|不引入Python；ACK待验|未知|
|直接|[VibeCast](https://github.com/Pls-1q43/VibeCast)|54|8|MIT|2026-06-24|Swift|手机Web/Mac|草稿镜像、revision gate|镜像不同于final-only|未知|
|桌面|[Handy](https://github.com/cjpais/Handy)|41033|3866|MIT|2026-11-27|Rust|Mac/Win/Linux|本地引擎、快捷键|不能替代手机；模型许可|v0.10.2 2026-11-24|
|桌面|[FluidVoice](https://github.com/altic-dev/FluidVoice)|13397|1015|GPL-3.0|2026-12-01|Swift|Mac为主|原生交互、模式|GPL；其他平台待核|未知|
|桌面|[OpenWhispr](https://github.com/OpenWhispr/openwhispr)|12504|1671|MIT|2026-12-01|JavaScript|Mac/Win/Linux|本地/云、词典|模型/依赖审查|v1.12.2 2026-11-25|
|桌面|[Hex](https://github.com/anomalyco/hex)|9330|661|MIT|2026-12-01|Rust|桌面|简洁听写|dev默认分支非稳定版|未知|
|桌面|[VoiceInk](https://github.com/Beingpax/VoiceInk)|7256|1037|NOASSERTION|2026-12-01|Swift|Mac|按应用、插入、词典|源码公开但许可待核|未知|
|桌面|[CapsWriter-Offline](https://github.com/HaujetZhao/CapsWriter-Offline)|7182|681|MIT|2026-09-14|Python|Win|音近热词、中文离线、角色|误修/依赖许可|v2.6 2026-05-30|
|桌面|[Epicenter Whispering](https://github.com/EpicenterHQ/epicenter)|4852|393|AGPL-3.0|2026-12-01|Rust（整仓）|Mac/Win/Linux/Web|本地优先、变换与原文分开|整仓Stars；历史MIT与当前不同|整仓CLI预发行，子应用未知|
|桌面|[OpenLess](https://github.com/Open-Less/openless)|4209|410|AGPL-3.0|2026-12-01|Rust|Mac/Win|词典、清理预设|beta默认，AGPL|未知|
|桌面|[OpenSuperWhisper](https://github.com/Starmel/OpenSuperWhisper)|3188|298|MIT|2026-11-24|Swift|Mac|原生本地模型|发行较早，桌面非目标|0.1.0 2026-03-03|
|桌面|[TypeWhisper](https://github.com/TypeWhisper/typewhisper-mac)|1953|166|GPL-3.0|2026-12-01|Swift|Mac|应用/域名工作流、词典|GPL，预发行|v1.9.0-daily.20261201 pre|
|桌面|[VoxType](https://github.com/peteonrails/voxtype)|1845|227|MIT|2026-12-01|Rust|Linux|多引擎/CJK/Wayland|Linux非优先|未知|
|桌面|[Muesli](https://github.com/Muesli-HQ/muesli)|1678|158|MIT|2026-12-01|Swift|Mac|词典和本地/云|实测依赖未知|未知|
|桌面|[Amical](https://github.com/amicalhq/amical)|1664|147|MIT|2026-11-24|TypeScript|Mac/Win|按应用格式|上下文授权/质量未验|未知|
|桌面|[OpenTypeless](https://github.com/tover0314-w/opentypeless)|715|139|MIT|2026-11-30|Rust|Mac/Win/Linux|润色、翻译、选区/BYOK|非Typeless官方|v1.1.93 2026-11-30|
|移动|[BiBi Keyboard](https://github.com/BryceWG/BiBi-Keyboard)|930|64|Apache-2.0|2026-11-22|Kotlin|Android|多ASR、RecognitionService/AIDL|Pro/权限/final语义|v4.7.0 2026-11-22|
|移动|[Transcribro](https://github.com/soupslurpr/Transcribro)|771|39|ISC|2026-11-12|Kotlin|Android|端内键盘/识别服务|中文、外部接口、发行待验|7 2025-08-07|
|移动|[Whisper IME](https://github.com/woheller69/whisperIME)|664|44|MIT|2026-11-30|Java|Android|离线键盘/App|模型/发热/延迟|未知|
|移动|[Offline Voice Input](https://github.com/notune/android_transcribe_app)|359|64|MIT|2026-10-17|Java|Android|本地实时字幕和键盘|中文/外部接口未知|未知|
|移动|[Dictate Keyboard](https://github.com/DevEmperor/DictateKeyboard)|343|131|Apache-2.0|2026-11-26|Kotlin|Android/Wear OS|多引擎、可选重写|不移植IME，发行无资产|v6.5.0 2026-11-26|
|移动|[Diction](https://github.com/DictionLabs/Diction)|258|19|MIT|2026-11-27|Go|iOS自托管键盘|自托管接口|iOS限制/数据路径待核|未知|
VoiceInk为NOASSERTION，单列源码可见而非已确认开源。Epicenter是整仓Stars而非Whispering单应用。默认分支/预发行不是可用性证明；许可须核实际文件、模型、依赖及分发。
## 待核/相邻（39）
以下为发现来源，不一定官网；未核字段均未知，不入正式对比/开源排行榜。历史数值不作当前排名；低于10星不纳入。
|候选|来源|专项/风险|
|---|---|---|
|微信输入法|[来源](https://z.weixin.qq.com/)|官网本轮打不开；第三方对比见听懂键盘；离线/智能整理待核|
|讯飞输入法|[来源](https://srf.xunfei.cn/)|官网仅标题；语音与用户数据待核|
|搜狗输入法|[来源](https://shurufa.sogou.com/)|官网仅标题；跨设备/语音待核|
|百度输入法|[来源](https://post.smzdm.com/p/al3xg4o0/)|中文IME，鸿蒙适配发现|
|小艺输入法|[来源](https://post.smzdm.com/p/al3xg4o0/)|鸿蒙IME，待官方|
|听懂键盘|[来源](https://tingdong.app/zh/compare/wechat-doubao-voice-input)|iOS/iPadOS翻译及原文/智能切换，厂商自述|
|Dictāta|[来源](https://rushtechhub.com/best-ai-dictation-software/)|跨平台待官方|
|Fast Dictate|[来源](https://rushtechhub.com/best-ai-dictation-software/)|跨平台待官方|
|Sprecho|[来源](https://rushtechhub.com/best-ai-dictation-software/)|欧洲托管待官方|
|Rhino Voice|[来源](https://rushtechhub.com/best-ai-dictation-software/)|低成本待官方|
|Voicy|[来源](https://dupple.com/learn/best-ai-dictation-software)|听写待官方|
|MacWhisper|[来源](https://magpieindex.com/guides/best-ai-dictation-apps)|本地听写/转写，待官方|
|Dragon|[来源](https://www.audiopen.ai/guides/best-dictation-apps)|专业听写，现代版本待官方|
|Loqui|[来源](https://www.producthunt.com/products/loqui-2/alternatives)|Mac语气听写，PH 85关注|
|TalkTastic|[来源](https://www.producthunt.com/products/loqui-2/alternatives)|上下文听写待核|
|Openbroca|[来源](https://openbroca.com/blog/best-ai-dictation-apps-2026)|厂商自述Mac听写|
|Blip AI|[来源](https://www.blipai.app/blog/best-ai-dictation-apps)|厂商自述听写|
|Voice Gecko|[来源](https://www.producthunt.com/categories/ai-dictation-apps/all)|离线候选|
|Voiskey|[来源](https://www.reddit.com/r/ProductivityApps/comments/1y6ws2n/best_dictation_app_for_iphone/)|用户提及iOS键盘，待核|
|LotusQ|[来源](https://www.producthunt.com/categories/ai-dictation-apps/all)|近期听写发现|
|Voice Cursor|[来源](https://www.producthunt.com/categories/ai-dictation-apps/all)|近期语音控制发现|
|FUTO Voice Input|[来源](https://github.com/futo-org/voice-input)|历史368/33 Source First受限，开发转FUTO Keyboard，不进开源榜|
|Whisper To Input|[来源](https://github.com/j3soon/whisper-to-input)|历史144/38 GPL-3.0，混语，维护待刷|
|CmdPalm|[来源](https://github.com/rahatsagor/CmdPalm)|238/10 AGPL-3.0 Rust 2026-11-27；手机传音频非直投文字|
|Ghost Pepper|[来源](https://github.com/matthartman/ghost-pepper)|3242/194 Swift 2026-07-27；许可未知|
|Yap|[来源](https://github.com/FrigadeHQ/yap)|483/35 MIT Swift 2026-11-19 v0.1.17；Apple SpeechAnalyzer|
|SpeakoFlow|[来源](https://github.com/AbhishekBarali/SpeakoFlow)|411/47 MIT Rust 2026-10-31；离线与助手|
|Typeflux|[来源](https://github.com/mylxsw/typeflux)|401/45 AGPL Swift 2026-11-29；中文多引擎|
|nerd-dictation|[来源](https://github.com/ideasman42/nerd-dictation)|1951/170 GPL Python 2025-10-10；Linux|
|Chirp|[来源](https://github.com/Whamp/chirp)|CPU Windows本地，Stars未知|
|Koe|[来源](https://github.com/missuo/koe)|Mac词典，Stars未知|
|MacParakeet|[来源](https://github.com/moona3k/macparakeet)|Mac多引擎，Stars未知|
|Freestyle|[来源](https://github.com/freestyle-voice/freestyle)|多引擎，Stars未知|
|Pindrop|[来源](https://github.com/watzon/pindrop)|Mac离线，Stars未知|
|Talk-type|[来源](https://github.com/cyx2333hhh/talk-type)|混语，Stars未知|
|LocalSend|[来源](https://github.com/localsend/localsend)|历史101766/5912 Apache-2.0，相邻传输/发现|
|KDE Connect|[来源](https://github.com/KDE/kdeconnect-kde)|历史4212/332，许可待核；远程输入相邻|
|Vocalinux|[来源](https://github.com/jatinkrmalik/vocalinux)|Linux，Stars未知|
|Murmure|[来源](https://github.com/Kieirra/murmure)|本地词典，Stars未知|
Voquill REST未返回有效元数据，待核正确仓库；OutLoud 实测REST为1 star/0 forks，MIT，2026-11-20 push，只保留[技术线索](https://github.com/maxnowack/OutLoud)，不入池/榜/整仓研究。其他低星见既有备忘。会议、录音、字幕、独立ASR模型不计竞品。
## 搜索及限制
实际检索英文/中文/日文、GitHub索引与REST、App Store美国区、Google Play、Product Hunt、AlternativeTo、Reddit、HN、Qiita、中文社区、厂商文档/定价、独立报道。Microsoft Store专项搜索未得到可核验记录；日本ATOK/Simeji、中国商店、印度/欧洲本地市场、绝大部分用户量/完整版本与评论样本仍缺。下一次只补未知字段，不重建名单。
