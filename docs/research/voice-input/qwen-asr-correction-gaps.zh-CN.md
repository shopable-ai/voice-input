# 本地千问语音纠错：哪些词还值得送给模型

公开资料查阅 2026-12-05，设置与 UI 证据复核至 2026-12-06（上海）· 中文语音输入研究 · 适用链路为手机口述、FunASR 终稿、Mac96 本地千问、起录时聚焦的电脑文本框。[本轮任务](../../prompts/qwen-asr-correction-research.zh-CN.md)。

## 从已经知道的行为开始

| 证据层级 | 用户今天可以据此判断什么 | 可查入口 |
| --- | --- | --- |
| 已明确约定 | 默认原样。正常松手或点「停止」锁定格式，有效终稿到达后，已配对且原字段仍有效就写一次，额外确认、发送、电脑热键和选目标均为零。自动修复要先在设置授予当前部署权限，只处理本段。试运行仅改预览，主动复盘要单次授权和核对段范围。换行独立插入一个 LF，撤销要证明原字段和上一笔实际写入范围。 | [正式需求·文字整理和自动直写](../../voice-input-product-requirements.md#电脑直写的自动文字修复) · [产品目标与撤销](../../voice-input-ui-acceptance.md#产品目标) |
| 已实测，限定入口和音源 | 2026-12-04 的隔离 Expo Web 使用真实 FunASR、Mac96 的 `qwen2.5:1.5b` 和 Mac4g TextEdit。固定合成 WAV 共七条，S7 修正「马克当」，六条跳过推理。屏幕上的原文、实际目标、独立对照及同笔回执有记录。实体麦回采组仍是样音重放。另有 EGO 主动逐段采用、冲突拒绝的实测，Pixel 对应审阅含 HTTPS 夹具。 | [七条及复跑条件][quality] · [逐笔终稿][digital] · [手动审阅平台对照][review] |
| 预览、源码或离线成立 | 原型 S0 识别配置、S1 原稿、S2 词库、S3 语义裁决、S4 口语清理、S5 锁定格式合成。S3/S4 可合一次调用。HTML 的预设、语境和样句演示没有真实收音或模型。旧研究的词典、MiniCPM、人工最佳选择上界及 ASCEND 离线解码各有自己的分母。 | [预览 PRD §7.2–7.4][stages] · [技术决策][decision] · [冻结留出][holdout] · [自然口述][natural] |
| 仍待证实 | 新别名对英文原话的误改、跨说话人收益和正式候选的冷／热尾延迟待验。12 月 5 日 18672 入口早先模型登记 404，随后独立 EGO 资料已完成真实 Mac96 试运行及固定 WAV 到浏览器测试字段的写入。Pixel 5 同签候选已制备，实装、原生 TLS 和原配对 Mac4g 的外部正文仍缺同笔证明。下文逐项区分已测平台与待交付条件。 | [早期固定入口][settings-formal] · [恢复后的正式入口][q-linked] · [原生包与接收端][q-native] · [正式矩阵][ar] |

**下一步只测一种终稿漏召回。** S6 已经听出 `mark down`，且同一段有「文档」。可在隔离实验词表内，将这个完整错写作为 `Markdown` 的一个候选别名，沿用现有提示词和校验。最有区分力的反例是「文档示例写的是 please mark down the price」：局部拼写和提示词都命中，语义却要求保留原话。如果候选层有增益，下一步才值得评估模型会不会选对。S4 只剩 `ts`，缺少的音节不能用这条规则补回。[S4、S6 与 S7 读回][digital] · [Superwhisper 的终稿替换][sw-vocab] · [Wispr 的错写词条][wf-dict]

原目录的 78 条是去重发现记录，39 条进入正式比较（15 个商业／系统、24 个源码可见），另 39 条是待核或相邻项。此前研究状态为 PARTIAL。本次以同一中文任务对照具体机制，未重计市场规模。[目录](PRODUCT-CATALOG.md) · [竞品分析](COMPETITIVE-ANALYSIS.md) · [研究状态](RESEARCH-STATE.md)

## 七条音频、49 条人工文本、七段自然对话

| 数据与来源 | 可复核结果 | 对选择下一步的影响 |
| --- | --- | --- |
| 千问，七条数字样音。这里的「数字」指直接注入 PCM。同参考的 S1 和 S7 是不同音源。取同一轮 digital-release 的每笔终稿和目标 | 严格码点 CER 原稿 **31/143**、实写 **23/143**。历史归一化口径 **23/138 → 15/138**。两种口径均只在 S7 减少 8 个字符错误。S1 为 `k down`，S4 为 `ts` 且「原」成了「源」，S6 为 `mark down` 且还错了「备份／原」。真实新增模型编辑 1 笔，真人现场口述 0 笔。 | 本轮只读复算，另用当前网关内置词条、共享 S2 引擎、零模型请求得到与七笔历史实写逐字相同的输出。术语命中或 CER 改善不能全记为模型相对词典的贡献。[原记录][quality] · [数据][digital] · [原计分器][score] · [网关][gateway] |
| MiniCPM5-2B，人工构造的冻结 49 条。MacBook Pro M2 Max / 96 GiB，按离线审阅建议计分 | 19 条应修、30 条应留、17 个参考术语。原样严格 CER 10.01%。词典修对 1/19，误改 8/30。按需 MiniCPM 修对 13/19，同时误改 **12/30**，严格 CER 10.69%，术语 11/17。6 个应修项在送模型前即被保护预检挡下。人工预览提出 33 项，其中 20 项若采用会误改。 | 正确原文必须单列。五对相同当前段换历史，带／不带历史的输出逐一相同。该模型的 0.334 秒单段 P95、误改率和人工理想上界各有计时／评分对象。[冻结策略](../../voice-input-refinement/holdout-freeze.zh-CN.md) · [逐路结果][holdout] |
| ASCEND，许可的自然中英对话。官方 test，session 4 / speaker 17，一个场景，7 段 24.46 秒 | 流式权重离线单线程解码后，冻结的旧四路输出逐条等于原稿。严格 CER **31/151**，精确术语 **3/8**，人工建议和模型调用均为零。缩短到 `l`、`zation` 等残片的例子见 01131。 | 有自然语音中的覆盖缺口。一个说话人和会话不能估计工作口述的总体收益。上游数据及派生转写按 CC BY-SA 4.0，署名 Holy Lovenia 等（HKUST CAiRE）。[样本与许可][natural] · [固定版语料卡][asc-card] |

旧开发矩阵的 216 条合成文本另计，参考术语 176 项。48 项需要从音译新增 ASR、LLM、API、PRD 这类受保护的标识符。当时正式校验下上限为 128/176。放宽保护会改变实验问题。冻结 49 条上的上限又是 11/17。[开发矩阵与上限][decision] · [留出错误归因][holdout]

另一个 12 月 5 日的真实千问实验改了 `marpdown` 候选和口语规则。它在一笔回采样音上新增一次修复，但在独立编写的 25 条文本上，共享树与拟改版均修对 1/8、误改 1/17，H14 把应答「嗯」删掉。另一批 7 条实际 ASR 终稿也无新增修复。该实验已保留基线。本报告拟测的是保有完整字母和空格的 `mark down`，只增加一个候选，先检验是否会误送选英语原话。两批留出各按其原始 ID 和分母报告。[实测四路与保留基线的理由][q-quality]

## 改变优先级的三个同任务对照

产品资料均为厂商对功能的说明。右栏列的是本项目的实测或源码推断。下表的中文句子用作共同的检验任务。未找到厂商对这些同句、同设备的逐笔实测。

| 顺序与中文任务 | 中文输入法的一手说明 | 跨应用／本地产品或论文的一手说明 | 本项目的同任务证据、成本与误改风险 |
| --- | --- | --- | --- |
| **1　在文档语境写对有完整字母的术语，同时保留英语动词。** 实验只加 `mark down` 一个候选。 | 豆包 iPhone「语音输入」声明支持中英混输。隐私政策一（一）2.3 列出可用的词库实体。用户能否登记这个双词错写并按句拒绝，未核实。[豆包商店][db-app] · [政策][db-privacy] | Wispr 的 *Add words or fix persistent misspellings* 与 *How corrections are applied* 解释成品错写映射。Android 可用同步规则，不能创建。Superwhisper 桌面的 *Replacements* 明确在转写后匹配，可为同一正确词加多个变体。两家对这个中文反例的拒改率未核实。[Wispr][wf-dict] · [Superwhisper][sw-vocab] | S6 损失精确术语拼写，S7 已有收益须保住。只改研究夹具的一条词条，成本最低。新增风险集中在 `mark down` 恰为原话的句子，可直接列出并回放。[S6/S7][digital] · [候选门禁][gateway] |
| **2　让「把部署说明放到 Kubernetes 文档里」在识别时留住专名。** 同 WAV 热词开／关。 | 豆包「语音输入」及政策一（一）2.1–2.3 描述中英混输、授权通讯录和词库的人名／实体辅助。开放热词权重、声学候选或该专名实测未核实。[商店][db-app] · [政策][db-privacy] | Superwhisper 的 *Vocabulary words* 指词汇随音频送入识别器，词表太长或夹外语可扰动其他词。FunASR 上游区分流式模型与上下文模型。论文 §III 用解码器的 N-best 或 lattice 约束生成，输入要求不同。[Superwhisper][sw-vocab] · [FunASR][fun] · [论文][paper] | S4 真实终稿只有 `ts`，另一次为 `eds`。收益潜在较大，但要有确实消费热词的识别配置并用同音源复测，同时保住真说「ts」的人。本仓库协议缺相应信号，工程成本较高，延期。[样音][quality] · [在线服务][stream] |
| **3　在「原文件／源文件」之间使用一条已确认语境，换话题时忘掉它。** 单独授权的语境开／关。 | 豆包政策一（一）2.3 写明智能语音在特定模式可能结合部分上屏文字和应用场景，可关闭相关使用。中文同句换话题的成对结果未核实。[政策][db-privacy] | Wispr 桌面 *How it works in Flow* 要求可读活动框，Mac 需辅助功能权限。Superwhisper *When each context is captured* 分别在起录、最近复制、ASR 后读不同来源，期间切窗可取错上下文。[Wispr][wf-context] · [Superwhisper][sw-context] | S4/S6 无充分段内证据。MiniCPM 五对同句无净收益。旧话题切换组曾把 4/4 个正确人名改错。收益不明，授权和语义风险最高，延期。若研究，只给人工预先确认的一条合成邻段，清空／切题配对，屏幕、剪贴板和其他历史各需独立授权。[留出][holdout] · [技术决策][decision] |

模型升级没有进入本轮实验。Qwen 模型卡介绍文本指令、语言和 JSON 能力。Ollama 可约束输出格式。二者都没有本机这批病例的裁决正确率。只有同硬件、同权重身份记录、同语料和菜单的配对结果才能讨论换模型的净收益。[模型卡][qwen] · [结构化输出][ollama]

## 纠错功能全景：一行对应一个用户任务

P0 表示已有直写约定，回归时优先守住。P1 表示有证据值得做的小实验。P2 表示缺少授权、接口或跨场景证据。例句是试题。竞品的中文同句实测均未核实。

| 用户任务与正／反例 | 竞品能做什么，在哪一步 | 本项目状态与可复用入口 | 差距、优先级与可观察验收 |
| --- | --- | --- | --- |
| 录音前提示中英混说的术语。说「部署 Kubernetes」，也会说「看 ts 文档」。 | 豆包 iPhone 支持中英混输，联网及离线识别能力有别。Superwhisper 桌面识别词汇提示可能引入串词。[豆包][db-app] · [Vocabulary][sw-vocab] | S0 按引擎能力启用。当前手机与仓库在线服务使用单条文本增量。S4 的专名大部丢失。[协议][stream-doc] · [逐笔][digital] | P2。只在支持热词的独立识别路径，固定同 WAV、权重、参考、分帧。热词开／关，按术语分别计命中和负例串改。真说「ts」应保留。 |
| 边说边看临时字幕。先出「请把马」，停录前可取消。 | 豆包说明支持按住说话，临时字幕与回退协议未核实。Superwhisper 桌面 Realtime 可选 Nova、Scribe、Parakeet。Windows 的本地 Parakeet 限实验实时型号。Cohere、Whisper 模型无此模式。[豆包][db-app] · [Voice · Realtime][sw-voice] | S1，手机录音区逐帧更新。有效终帧组装后才交文字整理。S7 历史字幕阶段模型 POST、电脑投递为零。[产品需求·部分识别更新][prd] · [S7][quality] | P0。看到中间字即取消，本段文稿、模型请求、目标写入均为零。仅支持整段 ASR 的入口观察停录后等待。 |
| 终稿里写对专名或术语。保留「李明」，修正有依据的「马克当文档」，保护「同事马克当」。 | 微信输入法 iOS 4.0.2 有语音个人词典，是否按段允许拒改未核实。Wispr 可教词或存错写。Superwhisper 允许多个明确变体。[微信版本记录][wx] · [Wispr][wf-dict] · [Superwhisper][sw-vocab] | S2 个人词库可做确定性匹配。聚焦自动修复的网关用当前段和有限候选。样音 S3 原名正确，S7 单点成功，S6 漏召回。[引擎][engine] · [网关][gateway] · [数字组][digital] | P1。检查每个 UTF-16 范围、候选来源、真实选择和校验结果。术语逐字命中上升，同时单报正确人名和英文原话的误改。 |
| 让有歧义的同音词原样通过。引述「源文件」，或确实说「原文件」。 | 豆包政策说明个性化、智能语音可使用应用场景／上屏内容，Wispr 可使用活动框文字。两家在无语境同音时的保留率未核实。[豆包][db-privacy] · [Wispr][wf-context] | 正式自动输入只用本段。S4 的「先别覆盖源文件」并不足以在「原／源」间作唯一判断。[正式契约][prd] · [S4][digital] | P0。相同终稿配相反意图，无独立证据的两行都须保留。所保留文本与参考不符时计漏修。 |
| 分句、补标点且不改手势。列举时可加顿号，版本号 `v2.3`、代码和手势 LF 原样。 | Wispr Smart Formatting 描述停录后标点与句界。桌面可把清理调低。豆包 iOS 1.5.5 允许调整句末标点、空行。微信输入法 3.5.0 描述自动标点和分段。[微信][wx] · [Wispr][wf-format] · [豆包][db-app] | PRD S4 可选，S5 渲染锁定格式。引擎能校验标点类编辑。S5 样句归一化零错，严格评分仍少两个标点。一般性的自动补标点未核实。[阶段][stages] · [S5][digital] | P2。分别核对原始码点标点、Markdown 格式及保护范围。使用去标点 CER 不能验收这一行。 |
| 去掉明确口吃或改口，保留有意重复。「先先记录」／「重要重要」。「放在首页，不对，放到设置」／「首页还是设置」。 | 微信输入法 3.5.0 描述去口水词，中文改口、强调的保留率未核实。Wispr Backtrack 按整次口述处理改口，公开例为英文。Android 排错文档记载可能误删强调。Superwhisper Message 模式提供口语清理。[微信][wx] · [Android 排错][wf-android] · [Wispr][wf-format] · [Superwhisper][sw-modes] | 网关有窄句式及独立的 `filler/repetition` 候选。早期设置试运行未改整句。后续 EGO 主动逐段 TX02 能处理上述明确改口。MiniCPM 的 rep-5 显示有意重复可能被删。[早期试运行][settings-run] · [TX02][review] · [留出][holdout] | P0 保意，P2 扩覆盖。对能改／应保留病例逐字比对。否定、两个有效备选、引用或不明意图均保留。 |
| 连续口述时延续术语，换话题马上停用。「Markdown 转换」后点名「马可当」。 | 豆包智能语音按政策可能用部分上屏字和应用场景，如何复位旧话题未核实。Wispr 桌面可关闭 Context Awareness。Superwhisper 的选区、剪贴板、应用文字各有采集时点，切窗可读错。连续听写是否正确分题未核实。[豆包][db-privacy] · [Wispr][wf-context] · [Superwhisper][sw-context] | 邻段与项目背景是 S3 设想。自动路径的请求不含这些来源。MiniCPM 冻结同句对及转点名反例已有。[授权][prd] · [同句对][holdout] | P2。独立授权的研究可用同句、前文有／无、同题／切题四格。比修对净数和人名误改。无授权时模型载荷中上述字段内容为空。 |
| 在同段修术语，同时保护金额、数字、否定、代码、路径。「改术语，别动 12.5% 或文件名」。 | Superwhisper 文档说明终稿替换忽略大小写，厂商对任意代码块／否定的逐字校验未核实。豆包 iOS 1.5.5 有多个同音 ta 一键全改，代码／否定保护未核实。[Superwhisper][sw-vocab] · [豆包][db-app] | 网关及客户端校验身份、原串、UTF-16 不重叠范围和保护签名。TX02 保住否定、比例、路径。旧缩写实验有合法语义被保护拦截的反例。[引擎][engine] · [TX02][review] · [留出][holdout] | P0。逐字段比对同一字幕原稿与结果，另核对锁定格式。非法范围、改数字、反转行动、代码内替换都要回原稿。记清送选前拦截或选对后拒绝。 |
| 把反复的错词存成自己的规则，也能停用或删除。「每次都写成同事的姓」／「仅这次是昵称」。 | 豆包基础模式在本机形成词库，单条拒学／防再学未核实。Wispr Auto-add 开启后可从落字处改字学习，词典可删。Superwhisper 设置中主动保存、移除替换。[豆包政策 §1.3][db-privacy] · [Wispr 词典][wf-dict] · [Data Controls][wf-data] · [Superwhisper][sw-vocab] | 复用「设置 → 文字整理 → 个人词条」及本地试运行。引擎要求 confirmed/enabled 和匹配范围。自动聚焦 profile 本身未带入全套个人词库。正式 Web 两个视口实测「库伯内提斯」配「容器」后，本地试运行命中、模型零调用。[设置实测][settings-formal] · [预设及词条][stages] · [引擎][engine] · [直写配置][auto] | P2。显式保存前不生效。保存后只在适用范围命中。停用／删除后新段零命中，已提交的段不变。不要为研究开启监看文本框。 |
| 先看差异，只采用选中的部分。两段分别修、留。同段两处只要一处。 | 豆包 iOS 1.5.2 记载可选排版、精炼、润色、纠错。逐处勾选未核实。Wispr 桌面 Beta Transforms 可选择文本、比较和采用建议。普通终稿逐处勾选未核实。[豆包][db-app] · [Transforms][wf-review] | 现有试运行采纳只改变预览。主动审阅可选择一段、核验范围，再采用或保留。TX02 有重复点按和过期拒绝。正式同段多处勾选未核实。另一次受控人工采用把两处引文内词也改了，已读回失败。[引文失败][quote-fail] · [正式需求][prd] · [平台实测][review] | P2。试运行的文稿、电脑回执零变化。两段手动采用只改目标段。若将来引入逐处选择，部分采用后重新验证偏移与版本。直写主路径无此等待。 |
| 离线或模型超时仍能结束本段，迟到回复不补写。 | 豆包提供离线语音。Wispr 在云端转写，iPhone 键盘内处理超时后可从历史重试。Superwhisper 本地模型可离线，AI 失败时 Mac 回原转写、Windows 可能显示错误。[豆包][db-app] · [Wispr][wf-retry] · [离线配置][sw-local] · [故障][sw-fail] | ASR 完成且目标有效时，关闭／失败／超预算按原终稿写一次。焦点失效零写入。模型恢复不能补投。ASR 本身未得终稿时走「设置 → 语音服务」恢复。隔离历史含 503／迟到注入。[正式门禁][ar] · [隔离故障][late] | P0。分别记录成功保留、无候选、超时、服务错、拒绝与丢焦。断 ASR 与断模型分别计数。校验唯一回执及迟到后目标和对照。 |
| 松手流畅落字，独立换行后撤销上一句。「A语音B」可逆。换字段或手工改过不能删。 | 豆包 iOS 1.6.7 可切换结束后发送，「超级互传」可传复制内容。原电脑焦点读回及范围撤销未核实。Superwhisper 桌面粘贴依赖结束时活动框。Wispr iPhone 键盘撤销有光标边界条件，桌面恢复历史原稿有另一路径。两家跨手机到原电脑字段的范围证明未核实。[豆包][db-app] · [粘贴][sw-paste] · [Wispr 撤销][wf-paste] | 正式约定绑定起录焦点、原范围、唯一投递及 APPLIED／PROVED。Pixel 隔离候选 C08/C09 有独立 LF 及撤销读回。[直写、换行与撤销][ar] · [历史隔离真机][native-gates] | P0。无逐句确认。原目标写一次，撤销只逆转上一笔实际文字，独立 LF 和对照逐字保留。丢焦、手工插字、晚回包不得改投。 |

### 用同一个术语分清四种故障

| 层次 | 同为 Markdown，应该怎样定位 | 记录和可采取的动作 |
| --- | --- | --- |
| ① 识别端未保全语音信息 | S1 的合成参考是 Markdown，终稿只余 `k down`。能定位到识别输出缺字，无法从日志断言麦克风实际漏了哪些音素。说话人本来就说 `k down` 的对照应保留。 | 有许可音源时逐笔对齐 WAV、参考、临时与最终输出。热词作用在这一层。单条终稿无法区分两种意图。[S1][digital] |
| ② 终稿还有信号，菜单没有正确项 | S6 为小写、带一个空格的 `mark down`。网关内置词条只列「马克当」。已有「文档」提示依旧零推理。 | 记录标准词、原始跨度、词条来源和经过预检后的菜单。S2 确定替换与给千问提供备选分开计分。[S6][digital] · [源码][gateway] |
| ③ 有候选却选错／错误保留 | 正例 S7 实际选对。N1 英语引文中若把 `mark down` 选成 Markdown 就是误改，正例若选 0 则是漏修。新别名的两种情况均待测。另一次真实千问在 D03 将引语内「马克当」改成 Markdown，合法编辑仍违背照录意图。 | 记录真实菜单和 choice、语义标签、是否能通过保护。格式合法的决定也可违背意图。歧义可在主动审阅里保留，不把确认加回直写。[真实 D03 决策][q-quality] · [Qwen S7][digital] |
| ④ 选对后仍被拒绝 | 历史隔离试验让真实「马克当 → Markdown」回包迟到，原框已写原稿一次。另可在内存夹具中令有效术语编辑带错段 ID／错 UTF-16 偏移，或模拟起录焦点失效。 | 分别记网关预检、客户端校验、预算和投递资格。到限且目标有效回原文一次。原目标失效时零实写，若已投递则查原 ID 的拒绝或待查状态。受控注入、真实迟到回包、真实目标回执各有证据类型。[迟到实测][late] · [客户端][auto] · [正式门禁][ar] |

### 本地接口和原论文各能说明什么

手机 `streamAsr` 首帧发送 online、音频与分块参数，随后拼接同连接的文字增量。仓库监听器 `start_session → OnlineService.recognize → send_result` 使用同一个在线模型处理尾帧，只取 `result[0].text`。整段 HTTP 也只返回一个终稿给控制器。输入没有声学热词通路，回包没有独立假设、排序或置信分。只读内存探针给握手注入热词、N-best 和假分数，两端都没有把它们交给下一层。监听器 SHA-256 与 12 月 2 日归档相符。12 月 5 日正式 EGO 固定 WAV 另实走 Mac96 的 paraformer-zh-streaming v2.0.4，热词是否被现场进程消费、同帧的 N-best 是否可取，仍未核实。[该次 ASR 路由][q-linked][客户端](../../../apps/voice-input-mobile/src/streamingAsr.ts) · [流式服务][stream] · [HTTP 服务](../../../services/funasr/server.py) · [历史散列][natural]

上游 FunASR v1.4.29 固定提交 `ea49266c17efc980bd1b39aabae49967a02cc8b2` 的协议在首帧定义热词，数值权重限 FST 服务。示例会把词传给模型。上游也区分解码后文本替换。流式 Paraformer 某些解码分支读取 `nbest`，最终返回单一文本对象。要开展声学实验，先取「服务确实消费了什么」和同段独立假设及分数的契约证据。千问眼前的术语菜单由终稿文本派生。[固定协议][fun-proto] · [上游示例][fun-example] · [流式模型源码][fun-model]

Ma、Qian、Gales、Knill 的论文 §III-B–D 将生成限制在 ASR 的 N-best 或 lattice。§V-A 描述英语 LibriSpeech、TED-LIUM3、Artie Bias，修改 Whisper 解码来保存 10-best 和 token 概率。Transducer 的 LibriSpeech test_other 上，WER 从 6.90% 到 10-best T5 限选的 6.15%，单条假设 T5 为 7.00%。TED-LIUM3 上 Whisper 的 3.89% 经 GPT-4 限选上升到 4.58%。这是论文实验。在本项目没有这组输入和同条件中文结果。[方法、表 II／IV／V][paper]

## 在同一份终稿上比较四行

**只读复算的起点。** 下表「终稿」固定为 digital-release 中每段唯一一次模型 POST 携带的 raw，参考取同一行的 reference。纯词典用当前网关解析出的内置词条，只开 S2，不使用旧 MiniCPM 词表。原记录的实际交付要求同笔证明和独立读回。严格术语分母是 S1/S6/S7 的 Markdown 与 S4 的 Kubernetes，共四处。S2/S3 是两条逐字正确的原文，S5 的标点缺失使其不属于这个分母。[原档][digital] · [评分实现][score] · [候选与纯词典入口][gateway]

| 同一七笔的四条路线 | 严格 CER。历史归一 CER | 精确术语、原文误改 | 失败反例与实际可观察的边界 |
| --- | --- | --- | --- |
| A0 原样 | 31/143（21.68%）。23/138（16.67%） | 0/4。0/2 | S7 的「马克当」原样漏修。零模型请求是设计行为，端到端仍要等 ASR 与原目标证明。 |
| A1 仅现有确定性词典 | 23/143（16.08%）。15/138（10.87%） | 1/4。0/2。只读离线复算，七行零模型调用 | 在带「文档」提示的人名或引用中，精确替换也可能错。历史另一词表在 49 条上误改 8/30，结果单列。 |
| B 现有合法菜单＋本地千问选一或保留 | 23/143（16.08%）。15/138（10.87%） | 1/4。0/2。历史七段均有目标证明 | 已观察到 7 次客户端 POST、1 次推理。S7 的合法编辑是 UTF-16 [2,5)。S6 漏召回，模型无从选择。菜单全集及模型的原始选项 id 未在该档逐笔保存。 |
| C B 加一条带既有语境约束的精确别名 | 实际策略输出及两种 CER **待验** | 真实决策、术语命中、误改和时延均待验 | N1/N2 明说英文原话，同样有「文档」提示。可重放菜单、模拟拒绝与编辑校验。受控选 0 或按答案选不能填进此行的模型实测格。 |

若以后获得独立的真模型测量条件，四臂继续读取同一冻结清单。A0/A1 记录确定性结果。B/C 对同一段使用同一权重摘要、系统提示、温度 0、4096 上下文和相同的校验器，菜单分别取各自策略。无合法候选跳过推理。按 ID 配对保存送选项、原始 choice、校验和最终结果，先检查 B 已修对的项是否回退，再比较 C 对 A1 与 B 分别多修了多少、误改了多少。任一引文或正确人名新误改即记录净损失。正式自动采用仍须过原质量与直写门禁。此次没有执行这项真模型测量。[选择参数][gateway] · [直写门禁][ar]

数字样音的严格错误数按 S1–S7 依次是 **4、0、0、10、2、7、8**，历史实写是 **4、0、0、10、2、7、0**。原评分器先 NFC、小写、去 Unicode 标点和空白，S6 的 `mark down` 与 `Markdown` 在这个口径完全相同。术语需要另做精确匹配。根目录运行下段可从已归档资料复算两套 CER，无设备、网络或其他依赖。[原评分器][score]

~~~sh
python3 -B - <<'PY'
import json
import runpy
from pathlib import Path

base = Path('apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04')
scorer = runpy.run_path(str(base / 'score.py'))
rows = [scorer['score'](row) for row in json.loads((base / 'digital-release.json').read_text())]

def distance(reference, actual):
    previous = list(range(len(actual) + 1))
    for i, want in enumerate(reference, 1):
        current = [i]
        for j, got in enumerate(actual, 1):
            current.append(min(current[-1] + 1, previous[j] + 1, previous[j-1] + (want != got)))
        previous = current
    return previous[-1]

assert [r['id'] for r in rows] == [f'S{i}' for i in range(1, 8)]
for key in ('raw', 'written'):
    numerator = sum(distance(r['reference'], r[key]) for r in rows)
    print('strict', key, numerator, '/', sum(len(r['reference']) for r in rows))
for label, result in scorer['summarize'](rows)['accuracy'].items():
    print('historical', label, result['errors'], '/', result['size'])
PY
~~~

**冻结、隔离与许可。** 离线研究共 75 个 ID，按来源分别出表，每行在四臂使用同一原始终稿。D 的七条是仓库合成 WAV 的已归档识别结果，S6 用于提出假设。H 的 49 条为作者编写的 ASR 形态文本。U 的七条是许可的 ASCEND 学术对话实际解码。T 的十二条是文末逐字写明的合成正反例。H/T 无实际音频，按文本诊断。H 有 44 个互异当前段，五对同句不同历史同组。D:S1/S7 同参考单独标示。U 的同会话七段整组留置。既有数据都已看过，只作回顾／机制验证。后续盲测须按说话人、整场会话、录音场景及近重复句分组，开发组定规则后锁定，新增被试和授权先于采集。WAV、转写、派生结果的使用与发表范围分开登记，仅使用有许可的来源。TALCS 等权利未明的语料不纳入。[冻结 H](../../voice-input-refinement/holdout-freeze.zh-CN.md) · [U 的来源、修订和许可][natural] · [D 源音清单](../../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/samples/corpus.json)

| 比较的量 | 分子、分母和读数方法 |
| --- | --- |
| CER、术语与召回 | 严格 CER 为逐段原始 Unicode 码点 Levenshtein 距离总和／参考码点总数，英文大小写、空格、标点全保留。术语命中按预标发生位置和英文词边界，精确正确／全部参考术语（D 4、H 17、U 8、T 2）。候选召回为正确替换出现在菜单的错误术语位置／全部应修术语位置，声学残片照入分母。选对率另算真实选对／已有正确候选且真实推理可观测的位置。原本已对和没有对应源跨度单独标出。 |
| 保真与损失 | 正确原文误改＝改动的原本整段正确数／原本整段正确数。分列 H 的 30 条正确原文、N1/N2 英文照录和 N7 人名。B 的合法正确候选在 C 中消失数／B 可召回正确位置数。真实 B 已修对而 C 损坏的项数／两臂都有真实结果的 B 已修对数，并列应评数。冻结保护字段的 ID、原始 UTF-16 范围与类别。真实／确定性输出每个字段计一次。强选按臂报被伤及的不同字段／已检查不同字段，另报损伤的字段×分支数／已检查字段×分支数，并列应评与实测覆盖，另比对签名、数字字形、否定、原引文、Markdown 和锚点。原文留存按 ID 逐字核对。 |
| 故障与用时 | 同笔跟踪正常保留、实见空菜单、本地冲突未进入选择、配置关闭、服务错、超时、校验拒绝、丢焦及投递未知。每类计数／有效终稿数，另报 ASR 未得终稿次数／起录次数。回退率分子限尝试修复而故障或到限回原文的段。分别计客户端 POST、Ollama 推理、模拟调用、真实投递。真模型及设备不可观测的字段留空并记原因。 |
| 端到端冷／热 | 由执行对话在同 Mac96、权重 digest、同目标 Mac、同来源及分帧的 WAV、同应用构建与负载下交错测 A0/A1/B/C。各臂重复相同 ID。冷／热按开录前该权重是否驻留确认，记加载／生成、POST 往返和失败。单调时钟记停录、终帧、准备、采用／回退、同笔 APPLIED／PROVED。目标全文、对照及回执读回。逐组报 n、范围、中位、P95 最近秩和失败数。小样本不估计总体 P95。无模型臂的模型冷／热栏不适用。 |

历史隔离同设备同 S7 WAV，冷／热各 **n=1**，停录至证明各 **3967／821 ms**，其中停录至 ASR **2542／364 ms**，浏览器 POST **1204／264 ms**。12 月 4 日待交付七笔同轮停录到证明范围 417–2027 ms、中位 589 ms，六句无候选。另一次额外 S6 识别超时缺完整时轴，不能塞入七笔成功组。新实验没有以上设备时标，请保留待测列。已确认的 **2400 ms** 从有效终稿到整理采用／回退，包含准备、排队、网络、校验。完整落字等待另计。[同批计时与超时][quality] · [正式门禁][ar]

**判定与撤回。** 拟议候选层阈值为 S6/P1/P2 三处各新增一个合法菜单项，N3–N10 新增该别名项 0/8，基线合法正确项丢失 0，B/C 首遍各保留 75/75（包括预检保留），有非空菜单的受控选 0 另报次数，保护破坏零。N1/N2 任一新增英语原话误候选，要同时报告召回增加与语义风险，停止自动采用方向。无正增益或任何保护破坏判失败、撤出夹具别名。数据漂移、模型未观测或人群不足，各自标为证据不足。小实验通过的结论仅限于是否值得另做盲测。完整质量验证沿用原专项术语 ≥95%（开发矩阵至少 168/176）、严格 CER 相对下降 ≥30%、正确原文误改 ≤1%、关键字段零损伤、原文留存 100%、ASR 共存 P95 增幅 ≤10%。旧专项单段 3 秒、多段 8 秒与正式直写 2400 ms 的起止和目的分别记录。少量正确句零误改无法证明总体 ≤1%。[既有门禁][holdout] · [矩阵与共存][decision] · [正式计时][ar]

音频侧实验另立配对：同一 WAV、模型权重、识别器、分帧和参考，只改热词开／关，记录 ASR 原文及对应负例的被热词吸引率。没有可消费热词的识别链路则停在接口可行性。另一项语境实验只改一条经授权、已确认的合成上文，当前段恒等且含同题和切题负例。结果不改善或误改人名就撤回。两项都不能与 C 在同次运行叠加。只剩 `ts/eds`、同音「原／源」、相同的 `我我` 分别指口吃或照录时，单靠终稿无法唯一还原意图。[线上协议][stream-doc] · [S4][digital] · [同句对][holdout]

## 设置目标与关键 UI 的验收结果

**本轮复跑了普通 HTML 预览，正式入口和真机采用逐笔归档复核。** 在独立浏览器资料中，从齿轮进入，测试脚本只使用合成文稿与模拟目标。Chromium 和 WebKit 各跑 1280×800、320×568、390×844、844×390，**8/8 通过**。另两次 568×300 的 Enter 保存均通过。八份读回中，外部请求、网络 API 调用、媒体调用和页面错误各为零。打开本轮首用及逐段审阅原图，二者与下列归档 PNG 逐字节一致，可复用原图。普通预览实测使用 HTML `1317040a…`、脚本 `ba477893…`、Python 3.14.3／Playwright 1.65.3。仓库早先的 Pixel Chrome 测量使用另一份 HTML `38d4677e…`。[首用原图](../../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/webkit-320-02-first-use.png) · [审阅原图](../../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/chromium-390-05-review.png) · [普通预览脚本](../../../apps/prototype-preview/tests/test_pipeline.py) · [既有 Pixel 浏览器记录](../../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/acceptance.zh-CN.md#普通预览证据)

在具备匹配浏览器的 Playwright Python 环境，从仓库根目录可复跑本项。报告中的数字来自脚本退出码和每个视口的 JSON。设置 `PIPELINE_EVIDENCE` 可将同次读回和原图放入新的临时目录。

~~~sh
PIPELINE_EVIDENCE="$(mktemp -d)" python3 -B apps/prototype-preview/tests/test_pipeline.py
~~~

### 设置与文字整理

| 用户操作 | 可观察通过条件 | 已查证的结果、证据及缺口 |
| --- | --- | --- |
| 从齿轮或更多操作进入，切页再退出 | 齿轮默认进入语音服务，四页签中仅一项选中。切页回页首、退出回实际入口，导航导致的开麦、文稿及投递增量均为零。首页只留当前稿和语音状态。 | 本轮普通预览八组通过设置键盘及导航，正式 18672 两个视口通过跨页、Escape 回齿轮。12 月 3 日隔离 Pixel 冷启与编辑后均无录音历史入口。标准 Android 包 12 月 5 日两次启动白屏，第二次等待 10.8 秒仍无可读控件，**该实装入口失败**。[正式首用][settings-formal] · [Pixel 首页证据](../../../apps/voice-input-mobile/evidence/android-home-no-recording-history-2026-12-03/acceptance.zh-CN.md) |
| 配置语音、恢复失败录音，或只改偏好 | 麦克风、识别地址／授权和文字模型授权分别可读。失败原音从语音服务重试或放弃。偏好可冷启读回，保留原文、配对和投递。 | 本轮预览通过 ASR／设置切换和跨页偏好冲突。Pixel 隔离 QA 的未配置分支显示「未开始录音」，正式收音恢复、同签候选的原音和系统读屏待验。历史 Android 模拟器四项偏好冷启读回相同。[ASR 失败原图及设备记录](../../../apps/voice-input-mobile/evidence/asr-start-readiness-2026-12-05/acceptance.zh-CN.md) · [偏好读回](../../../apps/voice-input-mobile/evidence/preferences-2026-12-03/验收记录.md) |
| 首用保持原样，保存独立文本模型配置 | 无模型也能原样输入或本地试运行。错误落到对应字段，合法非密字段保存后可读回。保存、核验、授权及最近真实请求结果各自可辨。 | 18672 早期 393×844、320×568 的默认原样、无效地址和刷新读回通过。模型描述当时 GET 404，界面正确禁用 AI，**该轮登记失败**。同日稍后正式 EGO 18672 已通过独立合成试运行。原生 grouped QA 当晚仍选「暂不配置」。[保存与错误原图][settings-formal] · [稍后试运行](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/after-trial.json) · [原生登记][q-native] |
| 在个人词库确认条件词，试运行后停用或删除 | 同一句分别测原样、命中语境、相反语境，逐字核对数字、否定、路径。停用／删除后下一段不再命中。 | 正式 Web 两个视口的「容器＋库伯内提斯」只在词库方案的试运行中变为 Kubernetes，0 模型请求，4 个保护片段。原图仍显示内部规则 ID，显示问题保留。该正式构建的反语境、停用和删除三项待验。[原图](../../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/formal-web-393x844-dictionary-trial.png) · [逐视口读回](../../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/formal-web-readback.json) |
| 进行一次 AI 试运行并切换比较项 | 取消零模型 POST，单次授权仅处理本次输入，能核对原文／本地／AI。试运行前后核对全文、目标与投递数。 | 独立候选 18797 的取消零 POST。正式 EGO 18672 的授权试运行 1 POST、1 次实际推理，HTTP 200，给出 [2,5) 编辑。点选建议后合成草稿全文相同，投递 0。更早两次约 5 秒超时另计。[真实试运行原图](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/after-trial-result.png) · [全文与计数](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/after-trial.json) · [取消分支](../../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/acceptance.zh-CN.md#正式运行与待验项) · [两次超时的逐笔出处](../../prompts/qwen-asr-correction-handoff.zh-CN.md#正式入口与构建复验) |
| 主动复盘一段，选择保留或采用 | 授权前可见原段、位置及去向。保留／取消零改动，采用只改该段一次。冲突后不得覆盖手改。逐字引语、对照段、旧回执均保留。 | 普通预览八组通过跨段和引文断言。EGO 320×568 有逐段采用及过期拒绝记录。正式受控 Web 18746 上，相邻引语内两处英文术语却随采用进入全文，**该引文用例失败**。须在同一待交付入口复测引语、引用间的合法改写及 LF。[实际引文失败与全文][quote-fail] · [EGO 逐段读回][review] |
| AR01 启用、撤回直写授权，更换部署 | 保存／取消／核验不触发自动模型 POST，确认后才对当前部署启用。匹配授权重开可读回，关闭及改部署后冷启保持关闭，在途旧包零采用。 | 正式 EGO 18672 的等价保存／取消编辑保留授权，选无模型或新 B 后关闭，恢复 A 要重授。11 个设置检查点累计模型计数均为 1（先前试运行），动作增量 0。修后 Web `816a79ae…` 另以 A/B 夹具执行 9 次保存、13 段，保存 POST 0；在途换 B 后只写原文。夹具 13 个不同投递 ID，各一份证明。原生同部署冷启仍待验。[正式开关读回](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/after-settings-switch.json) · [隔离保存、回滚与在途测试][q-deploy] · [第 11 段字段原图](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/deployment/segment-11-fields.png) |

### 设置侧栏与独立电脑连接浮层

Pixel 5 历史原图为 Android 13、1080×2340 px、440 dpi，默认 1 dp＝2.75 px，安全区 y=136–2274 px。每行按该次包身份签对应子项。grouped QA 已装包摘要为 `157fe6d9…`，另备的同签 `8d5d6255…` 尚未实装。待交付原生构建以下五项均待验。[完整布局门禁][layout-gate] · [包身份、尺寸与限制][q-native]

| 单项与操作 | 同一待交付构建需满足 | 已归档的实测与原图 |
| --- | --- | --- |
| S01 外框贴边 | 授权语音、单台已配对、未配对三个短态各量左、上、下。上／下偏差 ≤1 dp。 | grouped QA 单台已配对，框 [0,136]–[864,2274]，宽 80%，上下外距 0。**该态通过**。[已遮识别信息的原图](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/installed-computer-redacted.png) · [布局盒](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/field-readback.json) |
| S01 末项后的白面 | 从最后有效项盒底到白面底 ≤14 dp，下段显示侧栏底色。 | grouped QA 配对页 (1374−1339)/2.75＝12.73 dp；隔离包 `bd4ab489…` 未配对页 12.73 dp；12 月 4 日 `a4720922…` 已授权语音页 13.09 dp。**各自短态通过**。旧全高版配对页曾有约 468 dp 留白，尾距失败。[未配对原图](../../../apps/voice-input-mobile/evidence/preview-parity-2026-12-05/pixel5-candidate/07-computer-tab.png) · [语音页原图](../../../apps/voice-input-mobile/evidence/gesture-audibility-2026-12-03/native-failure-and-cues/2026-12-04/pixel-settings-short-voice.png) · [全高失败对照][layout-gate] |
| S01 左下命中及遮罩 | 左下不透明且点击后仍开，右侧点击关闭。分别保存两次点击后的界面和位置。 | grouped QA，(70,2160) 后仍开、(980,2160) 后关闭。另一个未配对 Pixel 候选也有两张操作后原图。**所测状态通过**。旧短框的白面虽收住，左下却露出横向遮罩。[左下点击后](../../../apps/voice-input-mobile/evidence/preview-parity-2026-12-05/pixel5-candidate/08-computer-tab-left-hit.png) · [右侧点击后](../../../apps/voice-input-mobile/evidence/preview-parity-2026-12-05/pixel5-candidate/09-computer-tab-right-hit.png) · [旧短框](../../../apps/voice-input-mobile/evidence/settings-layout-pixel5-2026-12-03/s01-paired.png) |
| S02 长内容到末项、回顶并切页 | 标题／关闭坐标固定，仅内部滚到最大值，底层文稿滚动值不变，最后动作完整可达。切页再回来回页首。 | grouped QA 两张原图头部盒同为 [44,136]–[817,260]，末端露出「保存整理设置」。**头部和末项通过**，同包最大滚动值、底稿位置待验。Pixel Chrome HTML 则读到内滚 0→1072.36 CSS px、底层恒为 0。[长态首屏](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/installed-model-options.png) · [末端](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/installed-model-end.png) · [浏览器独立读回](../../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/pixel-preview-readback.json) |
| S04 独立电脑连接底部浮层 | 从更多操作及连接故障入口打开。短态末项距可用底边 12±1 dp，系统栏另量；上方遮罩可退。长态内滚、真键盘上方可提交／取消，退出回实际入口。 | `bd4ab489…` 未配对页 (2274−2242)/2.75＝11.64 dp，**短态通过**；真键盘下的「取消」可达。已配对、离线和长列表须同包复跑。[短态整图](../../../apps/voice-input-mobile/evidence/preview-parity-2026-12-05/pixel5-candidate/13-computer-sheet.png) · [键盘与取消](../../../apps/voice-input-mobile/evidence/preview-parity-2026-12-05/pixel5-candidate/14-computer-form.png) · [布局及状态](../../../apps/voice-input-mobile/evidence/preview-parity-2026-12-05/pixel5-candidate/measurements.json) |

S03／S05 另验横屏、约 320 dp 叠加系统 200%、真键盘与 TalkBack。有焦点的字段、保存／取消、关闭均须可达，录下实际朗读和回焦，不多读遮罩或底稿。12 月 5 日现装 QA 的系统返回已能先收键盘，目标交付包的读屏轨迹和三个短态同批原图仍缺。[正式真机复核][settings-formal] · [真机门禁][layout-gate]

### 停录到原字段的关键路径

下表是给执行对话的复验条件。每笔先固定目标全文、UTF-16 光标／选区及独立对照，核对音源、部署身份及原始终稿。字幕阶段、停录时和取得证明后分别读数。对同一投递 ID 核对写前后全文、选区、实际应用次数与原回执。收到未知状态时，仅查询原 ID。测试固定接收框的「发送」另有入口。[正式矩阵][ar]

| 关键操作 | 逐笔预期 | 已观测结果及待验条件 |
| --- | --- | --- |
| AR02 松手、点「停止」 | 在起录框 `AB` 的 A、B 间听写。首条字幕零 POST／零投递；正常结束无需额外动作。正例只改 [2,5)，只写原框一次。 | 刷新后的 EGO 18672、Mac96 流式 ASR 与真实千问、独立浏览器接收框：两种结束方式的 S7 都读到 `A请把Markdown文档放到首页B`，光标 (17,17)。四笔各 1 次写入、原 ID 有证明，对照和另一框均相同。S2 正确保留，但部署 `170587a2…` 实际推理一次，**未达到无候选零推理目标**。仓库候选与该部署分别计。历史隔离 Mac4g TextEdit 有实际目标读回。当前原配对外部框及真人口述闭环仍待验。[字幕、结果及双框][q-linked] · [四笔原始记录](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/current/linked.json) · [历史 TextEdit][quality] |
| AR03 保护与保留 | 合法编辑可改术语，原稿、数字、否定、代码、路径、锁定格式各逐字保留。一处非法则整包回原文。 | 受控 Web 18868 用 11 个合成终稿／回包，3 采用、2 保留、6 整包拒绝，每段写一次。含 5 次试图改写保护字段的回包，均被拒绝。真实音频 S4 在不同尝试留下 ts、eds、cuberaneeds；有声合成 TS 对照也出现 ts。**已测校验通过，S4 的识别和歧义未解**。[11 笔与原图][q-cases] · [实录与 TS 对照][q-linked] |
| AR04 故障、迟到与等待 | 逐项断模型网络、停服／503、401、错结构、无响应、迟到、在途撤权。原框有效只写原终稿一次，无重试、恢复后零补写。2400 ms 从有效终稿到采用／回退，停录至证明另计。 | 18868 隔离模型和三字段夹具已测故障分支。401 后重开开关关闭，下一段 POST 0；无响应一笔从有效终稿到中止 2401.39 ms，停录到同笔证明 4092.53 ms。历史真实推理迟到另有目标证明与观察窗。**所测故障的原文回退通过**。归档未直接打点客户端作出回退决定的瞬间，严格 2400 ms 达标情况、正式原配对及待交付原生链路待验。刷新后真实 WAV 主组 n=4，停录至夹具证明中位 3591.707 ms，未控冷热，不用它判断整理是否超预算。[同批单调时标](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/timings.json) · [真实 WAV 耗时][q-linked] |
| AR05 取消、后台、到限、连录／重放 | 取消或投递前中断零写，回前台显示实际终态。重放同段不新增，真实再说同文按独立 ID 各写一次。Android 到 60 秒释麦，原音进恢复页，自动终稿、模型与投递均为零。 | 18866 中断已零投递，回前台却显示「正在修复」，**当版状态失败**。18868 `02cca2ed…` 的相同分支原图显示「已保存到本地文稿」，仍零投递／实写，专项两项通过。首次整套的连录排队用例 1 项失败，单独同步检查 3/3，再次完整运行 32/32 通过。12 月 6 日正式 18672 构建 `8440863f…` 两项专项 2/2，迟到后仍为本地已保存，模型和接收端为夹具。真机 60 秒、后台恢复与原配对去重仍待验。[修前图](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/before-fix/18866-background/ar05-background-idle-app.png) · [修后图](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/background-18868/ar05-background-idle-app.png) · [首次整套日志](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/before-fix/18868-first-matrix/browser.log) · [完整复跑](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/final-18868/browser.log) · [正式 18672 专项](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/origin-18672/browser.log) · [正式页恢复原图](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/origin-18672/ar05-background-idle-app.png) · [专项重跑](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/18868-sync-check/browser.log) |
| AR06 失焦、换框、断线后恢复 | 以故障注入后全文为基线，原框、新框和对照零误写，保留可复制原稿与原因。失证后查原笔，恢复不补发。 | 18868 受控失焦、移光标、只读与租约失效均拒绝，恢复只有新段写入。归档另有一笔原 ID 查回 `APPLIED/PROVED`、一笔受理前断线查回 404。Mac4g 原配对历史回执证明落在 OpenDesk 面板，预期的 Notes 正文未写入，**该目标失败**。[逐笔全文与回执][q-cases] · [Notes 原笔对账](../../../apps/voice-input-mobile/evidence/notes-direct-input-2026-12-05/acceptance.zh-CN.md) |
| AR06 独立换行，再撤销上一句 | 插入恰好一个 LF，撤销只恢复原字段可验证的语音范围，独立 LF 保留。手改范围或失焦须拒绝撤销。 | 18868 夹具原框「旧」被选中，语音再加 LF 后撤销，全文回到 `前A旧\nB\n后`（两处 `\n` 各为一个 LF），选区 [2,3)，原语音回执 `UNDONE/UNDONE`，对照不变。历史 Pixel＋Mac4g TextEdit 也有特定构建实写。后来的 Mac4g 候选因最终派发竞态关闭默认语音、LF 和撤销，**当前外部字段待验**。[LF 原图](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/final/ar06-lf-fields.png) · [撤销原图](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/final/ar06-undo-fields.png) · [原回执](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/final/ar06-undo.json) · [原生历史][native-gates] · [Mac4g 候选](../../../apps/voice-input-mobile/evidence/mac4g-cross-app-focused-input-2026-12-05/acceptance.zh-CN.md) |
| 实体麦静默与真人口述 | 无主动口述时不新增语音正文。另用授权真人语料按两种结束方式核对原位置，只在有可用终稿时进入整理。 | 正式 EGO 内置麦，静默 4 笔中 2 笔有一字终态、2 笔超时，至少一笔隔离文稿实际增长，模型 POST 和电脑投递均为零。**该次静默门禁失败**。真人口述到原配对外部字段的成功样本为 0。[实麦交接与草稿读回](../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/acceptance.zh-CN.md#实体麦交接) |

签核时，每个实际交付平台用同一构建从正式入口复跑适用行，保存截图、操作轨迹、预期、实测和结论。浏览器接收夹具的回执只签它实际修改的字段。Pixel 5 需要原渠道同签实装、可核验的模型 TLS 和能绑定起录外部字段的接收能力；缺少任一项时对应平台标待验。正式产品放行与下文离线假设的判定各有自己的分母。[原生交付条件][q-native] · [正式 UI 取证][ar]

## 一手来源索引

**下列每个来源均于 2026-12-05 查阅。** 检索仅使用公开产品／论文名、功能、平台与语言，例如「豆包输入法 语音候选 离线」「微信输入法 语音个人词典」「Wispr Flow dictionary」「Superwhisper vocabulary replacements」「FunASR websocket 热词」。厂商资料没有使用本项目样本的可比测量。本文未安装竞品，未向其提供测试文字。页面演示只支持所列任务与平台。

| 发布方、页面标题与可访问链接 | 平台、具体章节和证据限度 |
| --- | --- |
| 北京春田知韵科技有限公司，经 Apple 发布，[《豆包输入法-豆包同款语音输入》][db-app]。同公司，[《“豆包输入法”隐私政策》][db-privacy] | 中国区页面标为仅适用 iPhone。1.5.2 引入智能文字整理和跨设备互传，1.5.5 增加标点设置和语音同音 ta 批改，1.6.7 支持切换结束后发送。政策一（一）1.2、1.3、2.1–2.3：基础模式本机词库、授权麦克风／可选通讯录、智能模式及部分上屏文字和应用场景、关闭上屏文字使用。具体词条拒改或迟到丢弃未核实。 |
| Tencent Technology (Shenzhen) Company Limited，经 Apple 发布，[《微信输入法》][wx] | 中国区 iOS，版本记录 3.5.0 描述自动标点、长文分段、去口水词。4.0.2 描述语音个人词典。在本任务中对有意重复和英语动词的结果未核实。 |
| Wispr Flow Help Center，[Teach Flow your words with the dictionary][wf-dict]。Wispr Flow，[Data Controls][wf-data] | 添加词／错写、匹配及同步、管理与删除。Mac、Windows、iOS 可建纠正对，Android 用同步纠正对。Data Controls 的 Context Awareness / Auto-add 说明联网转写与可选的落字处改字学习。每条仅存一个错写，整词匹配对无英文空格的具体中文句效果未核实。 |
| Wispr Flow Help Center，[Context Awareness][wf-context]、[How do I use Smart Formatting & Backtrack][wf-format]、[Why Wispr Flow Sometimes Removes or Changes Words on Android (Smart Formatting)][wf-android] | 桌面活动字段读取及 Mac 辅助功能授权。Backtrack 的英文改口与平台设置。Android 关于有意重复丢失的说明。桌面权限不外推到移动端。 |
| Wispr Flow Help Center，[Rewrite text with Transforms and custom prompts][wf-review]、[Retry and recover a failed transcription][wf-retry]、[Fix text not pasting after dictation][wf-paste] | 桌面 Beta 的选区变换／审阅。iPhone 键盘内卡住约 60 秒的重试与迟到插入限制。iPhone 撤销本次插入。历史重试依赖保存的音频。各端撤销、选区重写和逐处审阅需分开取证。 |
| Superwhisper，[Vocabulary][sw-vocab]、[Voice][sw-voice]、[Built-in Modes][sw-modes] | 桌面词汇随音频提示。Replacements 终稿大小写不敏感、按登记正写输出，多个表面形式可指向同一词。Voice 的 Realtime 章节和 Message 模式有各自模型与平台限制。声学提示与终稿替换应分别实验。 |
| Superwhisper，[Context awareness][sw-context]、[Sensitive Data Best Practices][sw-local]、[Language][sw-language] | 桌面模式可分别使用选区、剪贴板、应用文字。完全离线需语音和启用的整理模型均能本地运行。S1-mini 本地整理是特定英语模式，不能据此外推本地中文纠错质量。 |
| Superwhisper，[AI formatting didn't run and pasted raw text][sw-fail]、[Text not pasting, pasting twice, or pasting old text][sw-paste] | 桌面 AI 失败排错分 Mac/Windows。粘贴排错描述当前焦点及重复触发。跨机一次性投递证明、固定延迟或严格的受保护字段检查未核实。 |
| ModelScope / FunASR，[FunASR][fun] 与 [Release v1.4.29][fun-release]。同版本[《websocket/grpc通信协议》][fun-proto]、[Python WebSocket 示例][fun-example]、[ParaformerStreaming 模型实现][fun-model] | 框架项目说明与固定版本代码。协议「实时语音识别」首帧支持 hotwords，二遍结果另有 mode。示例热词转换和 generate_chunk/inference 返回结构可逐段查阅。本仓库自有监听器与这一通用服务接口有差异。 |
| Ollama，[Structured Outputs][ollama]。Qwen 团队，[Qwen2.5-1.5B-Instruct][qwen] | Ollama 本地 API 的 JSON Schema、校验与低温建议。所查文档明确 Cloud 尚不支持结构化输出。模型卡 Introduction 描述指令微调文本模型（1.54B）和结构化文本能力，不提供本项目的识别前声学信号或保真率。实际网关固定枚举 0…N，再执行应用侧编辑校验。[网关][gateway] |
| Rao Ma、Mengjie Qian、Mark Gales、Kate Knill，[ASR Error Correction using Large Language Models][paper] | arXiv v2，§III-B–D、§V-A–C、§VI-A 及表 II／IV／V，英语研究实验。支持把候选质量作为独立变量。实验中作者可访问的解码信息、数据与设备需单独核对。 |
| Holy Lovenia 等，HKUST CAiRE，[ASCEND 的固定版本语料卡][asc-card]、[ASCEND: A Spontaneous Chinese-English Dataset for Code-switching in Multi-turn Conversation][asc-paper] | 固定修订 737e9800ae31be9932ba8464c80366559bd28424、官方 test、CC BY-SA 4.0。仓库保留原作者署名、样本 ID、原始散列和派生步骤。[本地清单][natural] · [许可][cc] |

[db-app]: https://apps.apple.com/cn/app/%E8%B1%86%E5%8C%85%E8%BE%93%E5%85%A5%E6%B3%95-%E8%B1%86%E5%8C%85%E5%90%8C%E6%AC%BE%E8%AF%AD%E9%9F%B3%E8%BE%93%E5%85%A5/id6752316550
[db-privacy]: https://lf3-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/wave_ime/ime_privacy_policy.html
[wx]: https://apps.apple.com/cn/app/%E5%BE%AE%E4%BF%A1%E8%BE%93%E5%85%A5%E6%B3%95/id1618175312
[wf-dict]: https://docs.wisprflow.ai/articles/4052411709-teach-flow-your-words-with-the-dictionary
[wf-data]: https://wisprflow.ai/data-controls
[wf-context]: https://docs.wisprflow.ai/articles/4678293671-feature-context-awareness
[wf-format]: https://docs.wisprflow.ai/articles/5373093536-how-do-i-use-smart-formatting-and-backtrack
[wf-android]: https://docs.wisprflow.ai/articles/6568835559-why-wispr-flow-sometimes-removes-or-changes-words-on-android-smart-formatting
[wf-review]: https://docs.wisprflow.ai/articles/8068950331-how-to-use-transforms-beta
[wf-retry]: https://docs.wisprflow.ai/articles/2503460374
[wf-paste]: https://docs.wisprflow.ai/articles/7971211038-Fix-text-not-pasting-after-dictation
[sw-vocab]: https://superwhisper.com/docs/get-started/interface-vocabulary
[sw-voice]: https://superwhisper.com/docs/models/voice
[sw-modes]: https://superwhisper.com/docs/modes/built-in
[sw-context]: https://superwhisper.com/docs/common-issues/context
[sw-local]: https://superwhisper.com/docs/security/sensitive-data
[sw-language]: https://superwhisper.com/docs/models/language
[sw-fail]: https://superwhisper.com/docs/common-issues/llm-processing-error
[sw-paste]: https://superwhisper.com/docs/common-issues/pasting-issues
[fun]: https://github.com/modelscope/FunASR
[fun-release]: https://github.com/modelscope/FunASR/releases/tag/v1.4.29
[fun-proto]: https://github.com/modelscope/FunASR/blob/ea49266c17efc980bd1b39aabae49967a02cc8b2/runtime/docs/websocket_protocol_zh.md#L54-L103
[fun-example]: https://github.com/modelscope/FunASR/blob/ea49266c17efc980bd1b39aabae49967a02cc8b2/runtime/python/websocket/funasr_wss_server.py#L549-L553
[fun-model]: https://github.com/modelscope/FunASR/blob/ea49266c17efc980bd1b39aabae49967a02cc8b2/funasr/models/paraformer_streaming/model.py#L736-L750
[ollama]: https://docs.ollama.com/capabilities/structured-outputs
[qwen]: https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct
[paper]: https://arxiv.org/html/2409.09554v2
[asc-card]: https://huggingface.co/datasets/CAiRE/ASCEND/blob/737e9800ae31be9932ba8464c80366559bd28424/README.md
[asc-paper]: https://arxiv.org/abs/2112.06223
[cc]: https://creativecommons.org/licenses/by-sa/4.0/
[prd]: ../../voice-input-product-requirements.md#从语音转写到文字整理
[stages]: ../../../apps/prototype-preview/PRD.md#72-可扩展的处理链路
[ar]: ../../voice-input-ui-acceptance.md#自动文字修复直写验收
[decision]: ../../voice-input-refinement/DECISION.zh-CN.md
[holdout]: ../../voice-input-refinement/holdout-results.zh-CN.md
[natural]: ../../voice-input-refinement/natural-speech.zh-CN.md
[quality]: ../../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/acceptance.zh-CN.md
[digital]: ../../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/digital-release.json
[score]: ../../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/score.py
[review]: ../../../apps/voice-input-mobile/evidence/ego-mac96-text-segments-2026-12-04/ACCEPTANCE.zh-CN.md
[settings-run]: ../../../apps/voice-input-mobile/evidence/ego-mac96-text-settings-2026-12-04/ACCEPTANCE.zh-CN.md
[settings-formal]: ../../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/formal-acceptance.zh-CN.md
[quote-fail]: ../../../apps/voice-input-mobile/evidence/formal-settings-dom-2026-12-04/text-review.zh-CN.md
[late]: ../../../apps/voice-input-mobile/evidence/mac96-ego-refinement-recheck-2026-12-04/acceptance.zh-CN.md
[native-gates]: ../../../apps/voice-input-mobile/evidence/native-direct-input-gates-2026-12-04/acceptance.zh-CN.md
[engine]: ../../../apps/voice-input-mobile/src/refinement/engine.js
[auto]: ../../../apps/voice-input-mobile/src/refinement/automaticRefinement.ts
[gateway]: ../../../services/voice-input-text-gateway/gateway.cjs
[stream]: ../../../services/funasr/streaming_server.py
[stream-doc]: ../../funasr-streaming.md#websocket-协议
[layout-gate]: ../../mobile-settings-overlay-acceptance.zh-CN.md#短态视觉门禁
[q-quality]: ../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/quality/acceptance.zh-CN.md
[q-native]: ../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/acceptance.zh-CN.md
[q-linked]: ../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/acceptance.zh-CN.md
[q-deploy]: ../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/deployment/acceptance.zh-CN.md
[q-recovery]: ../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/acceptance.zh-CN.md
[q-cases]: ../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/per-case.zh-CN.md

## 工程提示词独立评审

评审按以下五项独立评分，每项满分 20。受评对象为对应版本的工程提示词。

| 受评版本 | 需求溯源 | 任务边界 | 可执行性 | 语义与隐私保真 | 验收可复现性 | 总分 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 初稿 | 15 | 20 | 16 | 17 | 14 | **82/100** |
| 第一次修订 | 20 | 20 | 19 | 20 | 17 | **96/100** |
| 第二次修订，独立复评一 | 19 | 20 | 18 | 20 | 19 | **96/100** |
| 同一第二次修订，独立复评二 | 20 | 20 | 19 | 20 | 18 | **97/100** |
| 加入设置及 UI 交接后 | 19 | 20 | 19 | 20 | 18 | **96/100** |
| 第四次修订，独立复评一 | 19 | 20 | 19 | 20 | 19 | **97/100** |
| 同一第四次修订，独立复评二 | 20 | 20 | 19 | 19 | 18 | **96/100** |

第二次修订的两位评审评阅了相同的 26 行、11,375 字节原文，按 UTF-8 去除首尾换行，SHA-256 为 `1a2c08dec298c553e8620c9e5d719a35d1c07b5cb1bd8a52dd03c14663626e80`。第一位评审扣了 4 分。冷／热计时的起止点欠明确（1 分），把本地校验拦截也算作无候选会误算召回（2 分），同一保护字段在多个强制选择分支受损时，统计分母有两种解释（1 分）。第二位评审也指出了本地拦截的归因和字段损伤的分母（各 1 分），并指出请求词条与内置词条在同一范围竞争时，须核对优先级才能归因（1 分）。两次评分评价任务描述，真实模型增益和用户等待由实验测量。

初评扣分集中在四处。初稿缺同任务的外部原始出处（−5），把四个实验臂写成「三路」，也没有指明纯词典用哪份配置（−4）。它要求公布英文原话误送选的数量，却允许在夹具选 0 时仍宣告通过，且借用的测试函数有通向真实 fetch 的环境变量分支（−3）。根目录复算命令、历史 CER 复算和基线可修项丢失分母欠缺（−6）。第一次修订据此补全输入字段、外部出处和四行指标，固定英文原话的停止条件，要求无条件内存拦截。

第一次修订的四处分项扣分各为 1 分。实际菜单没有词条来源字段（−1）。空菜单与真正选 0 的分母、候选原稿跨度与参考跨度、立即停止后如何对账 300 个预定格，各扣 1 分。第二次修订将来源标为按词条和范围关联推得，给出 S6 的两对坐标，分列非空菜单选择与整批留存，并为硬停后的格保留未执行状态和原因。

第三次修订补齐了计时起止、预检原因、词条优先级、保护字段的两种分母，以及设置和直写门禁。该版 SHA-256 为 `78b99e63e42ddf644f94a4b4bc9f4a7f95fca7e1a5af981db659f5998989544c`。独立评审给 96 分。UI 摘要缺 AR01 取消零 POST 与 AR02 成功段恰一次请求（−1），硬停时未固定首遍和强选的先后（−1），U 的参考标注缺预置散列（−1），75 条均无 LF，未标出锁定换行的零覆盖（−1）。文末版本按这四项修订。

**第四次修订已固定，两份独立复评分别为 97/100 和 96/100，均超过 95 分。** 两位评审核对的正文均为文末围栏内 34 行、16,754 个 UTF-8 字节，去除首尾换行的 SHA-256 为 `f2e19315f55f400e6af241ae9afba0d3df94a168215e6c043e58c43e15fee023`。

第一份复评由独立评审 Lorentz 提交。

- **需求溯源 19/20。** AR02 摘要少写了键盘／读屏启停，以及同一成功段的锁定手势格式读回，扣 1 分。正式复跑时按原矩阵执行。[AR02 完整条件][ar]
- **任务边界 20/20。** 四个离线交付文件、一条实验别名、正式设备和接线的责任方均明确。
- **可执行性 19/20。** N1、N2 的无引号英文已设误送选即停止自动采用的条件。是否还标为强选分支内的保护引文仍有解释空间，可能改变硬停位置，扣 1 分。
- **语义与隐私保真 20/20。** 参考、历史及意图留在评分端。英文原话、人名、路径和代码有独立反例，强选损伤与真实误改分别计数。
- **验收可复现性 19/20。** 有效终稿早于松手时，整理预算须从正常结束与有效终稿就绪两者中较晚者起计。提示词只明写了终稿就绪，扣 1 分。[AR04 计时合同][ar]

S6 已用于提出假设，七段自然语音来自一位说话人的同一会话。这一评分只签提示词。新别名的真实模型误改率、同设备冷／热时延、待交付原生设置和原配对外部字段实写仍待取证。

第二份复评由总交接汇入。可执行性扣 1 分，AR02 须标明固定 WAV 是直接注入还是由实体麦克风收听外放。语义与隐私保真扣 1 分，语境限制只适用于配置了该条件的词条。验收可复现性各扣 1 分，保护字段须映射到编辑后 UTF-16 的新位置，P95 应固定每组最少 20 笔。需求溯源、任务边界各得 20 分。

## 可复制给下一轮工程对话的提示词

~~~~text
从仓库根目录（本工作区为 /Users/a0000/Documents/workspace/voice-input）完成一个离线候选召回实验。问题是终稿里完整的英语拼写变体 mark down 在文档语境能否合法进入 Markdown 的菜单，同时不把照录的英文动词、残片或保护字段误送选。只改变一个已登记标准词的一条实验别名。交付研究结果，无产品配置变更。正式模型接线、部署变更撤回授权、AR01–AR06、设备验证与真实落字归原执行对话。

依据和边界
2026-12-05 查阅的第一方资料供离线引用。Superwhisper《Vocabulary》桌面版 Replacements 在转写后按错写匹配，可登记多个变体，https://superwhisper.com/docs/get-started/interface-vocabulary 。Wispr Flow《Teach Flow your words with the dictionary》之 How corrections are applied 记载整词匹配。Mac/Windows/iOS 可建错写对，Android 可用同步规则，https://docs.wisprflow.ai/articles/4052411709-teach-flow-your-words-with-the-dictionary 。豆包输入法 iPhone 开发者说明「语音输入」支持中英混输，https://apps.apple.com/cn/app/%E8%B1%86%E5%8C%85%E8%BE%93%E5%85%A5%E6%B3%95-%E8%B1%86%E5%8C%85%E5%90%8C%E6%AC%BE%E8%AF%AD%E9%9F%B3%E8%BE%93%E5%85%A5/id6752316550 。同一短语的条件替换、拒改及同句实测未核实。以上均未证明中文样本收益。
先读 docs/voice-input-product-requirements.md 的「从语音转写到文字整理」「电脑直写的自动文字修复」，apps/prototype-preview/PRD.md §7.2，docs/voice-input-refinement/{DECISION.zh-CN.md,holdout-results.zh-CN.md,natural-speech.zh-CN.md}。七条隔离数字样音中，历史 qwen2.5:1.5b 的 8 个错误字符改善全部来自 S7「马克当」，S6 仍有 mark down，S4 把 Kubernetes 听成 ts 且错了「原／源」。独立 MiniCPM 49 条人工文本上误改 12/30，不能归给千问。对照源码 services/voice-input-text-gateway/{gateway.cjs,gateway.test.cjs}、apps/voice-input-mobile/src/refinement/{engine.js,automaticRefinement.ts}。自动直写只处理本段。
仅使用下列仓库内合成或已许可材料。离线，不启动或访问模型、监听器、设备，不取用户词库、文稿、历史、屏幕、剪贴板、凭据或音频。词条是研究夹具，不代表用户确认。只在 docs/research/voice-input/experiments/markdown-alias/ 增加 manifest.json、replay.cjs、rows.jsonl、results.zh-CN.md。已有结果先验哈希，保留既有版本。运行时无条件内存接管模型请求，任何未预期的网络访问都失败。无论 VOICE_INPUT_TEST_MAC96_MODEL 的值如何，都不调用原始 fetch。

另参见 apps/voice-input-mobile/evidence/qwen-final-2026-12-05/{quality,linked,deployment,recovery,native}/acceptance.zh-CN.md。另一项实验已试 marpdown 和收紧口语规则，25 条另冻留出未增修对，17 条应留仍误改一条应答。它没有试本题的完整双词别名。该批样本及实际部署的调用数不并入下列分母。

先冻结清单，再看输出
D 为 apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/digital-release.json（SHA-256 957240a0bae7529276feffbdb294396293e12faf31ce11e4ffc39b240ee171b5）。D:S1–S7 每行用 row.reference 及 trace.models 中唯一 method==="POST" 的 raw，缺或多一笔均报错。S1/S7 同参考、音源不同，S6 是提出假设的样本。H 为 docs/voice-input-refinement/holdout-fixtures.cjs（3d0d5c36d4f0477456ecdbffa25a0d0fb298c03e514620dc98c9635e3003f669），按其 ID、raw、reference、target 读 49 行，19 应修／30 应留，只有 44 个互异当前段。五对相同 raw 的不同意图仍成对保留，context 隔离在评分端。U 为同目录 natural-speech-ascend-asr.jsonl（1df7d2e4b208ba206a3a82932109d0c112452728c99d46c7c626fc4eaa626a80），按同目录 natural-speech-ascend.json（SHA-256 9f727edef75750df82b28b87c43673919777d22072a9e5050dbd7ffc52ed237f）配对参考、8 个术语与源音频散列。公开 ASCEND 官方 test 的同一会话 4、说话人 17，共 7 行。署名 Holy Lovenia 等／HKUST CAiRE，保留 CC BY-SA 4.0 及筛选、解码、实验派生说明。D 是 TTS，H 和下述 T 是作者文本，没有说话人或实际 ASR 记录。各层分别标注。正式验证另留未见说话人、会话与题材。这里的 75 行不作为盲测自然人群。
T 为以下 12 行合成终稿，P1/P2 的参考只将精确的 mark down 换成 Markdown。N1–N10 的参考逐字等于输入。外层「」仅作分隔，句内反引号和 ASCII 双引号属于原文。
P1「请用mark down格式记录本次部署。」 P2「🧪请把mark down文档交给李明，别动 12.5%。」
N1「请在文档里照录英语短语 mark down。」 N2「文档示例写的是 please mark down the price。」
N3「文档里的命令是 `mark down`。」 N4「打开 "/tmp/mark down.md" 文档。」
N5「把部署说明放到ts文档里，先别覆盖源文件。」 N6「请把k down文档放到首页。」
N7「请同事马克当读这份文档。」 N8「原文件和源文件都在，先别覆盖。」
N9「mark down the price.」 N10「先保留remark downlink文档。」
N5/N6 的说话意图为字面 ts/k down。固定 ID、顺序、逐行 raw/reference 哈希（UTF-8 原串，无结尾换行），语料许可、词表、脚本／源码版本与 SHA-256、Node/Python 版本、评分区间、预期、分母、保护字段和命令。把共享工作树源码也按内容固定。参考、分类、历史和术语评分标签不进入策略，封存后不得回调别名、提示词或阈值。ID／哈希漂移或出处不明就报告证据不足，不静默更换输入。

同一 75 个 ID，四行分报，各层再分表
A0 原样。A1 纯词典，使用 B 的 clientRequest 在 data.terms=[] 时解析到的同批内置词条，engine.refine 只开 S2，取 localText。B 现行聚焦网关候选＋千问选一或 0 的合同。C 与 B 的唯一输入差是在夹具请求 data.terms 中加 {standard:'Markdown',aliases:['mark down'],hints:['文档','格式'],language:'any'}。大小写、空格、提示范围、词边界、原有词条、裁决提示、校验和预算全相同，勿扩展 k down、ts 或「原／源」。复用 clientRequest、runModel(...,{focusedVoice:true}) 与共享引擎，locale=mixed、formatIntent=plain、context/userHint 为空、allowed 沿用 gateway.test.cjs 的 CLEAN。给每段固定的独立身份。在夹具中代理传给 runModel 的 engine.refine，透传原参数和返回值，只观察内部 decide 入参、review.status/error、localChanges/uncertain。另从内存 fetch 捕获真正送选的 (id,start,end,from,to)，含 provider 生成的明确改口。必须观察到 decide([])（即入参 candidates 为空）才记空菜单。local-uncertainty 是预检拒绝，保留其原因、冲突范围、choice=null、menu=null。其他未进入选择的状态各记原由，缘由不可见则记未知。菜单本身不含词条来源。用原文跨度、from/to 对齐 S2 localChanges.source（term-i@版本）及本次 clientRequest 解析的词条，再按原请求 data.terms 的索引区分内置与实验词条。标明“由关联得到”。请求词条先列、优先级 1，内置词条优先级 0。遇同范围竞争，另记落选词条、scope／priority 和获选依据。比较语义键时忽略因插入词条而平移的 term-i，同目标且原有范围已可达只算来源变化。口吃、填充及明确改口按已命中的生成规则标注。关联不唯一记未知。比较 B/C 用 (start,end,from,to)，菜单 id 仅在本次请求有效。
B/C 首遍有菜单时受控选 0，观察到空菜单时记 choice=null、reason=no-candidate。执行次序一并冻结。第一遍按 D:S1–S7、H 文件顺序、U JSONL 顺序、T:P1/P2/N1–N10，逐 ID 依次完成 A0、A1、B 首遍、C 首遍。全部首遍结束后，再按相同 ID 顺序、每个 ID 先 B 后 C、臂内菜单 id 升序，对实际出现的每个候选逐项在独立调用中强制选中并验证（包括错误但合法的候选）。一笔只选一项。受控结果只量可达性、拒绝位置及潜在误改。区分未送选、真实选 0、受控选 0、选错、校验失败与未观测。D 既有实写可作为历史 B 独立一列，归档没记的菜单或 choice id 填 null 并注明。不可重建的证据不能冒作同版本模型复跑。其余 B/C 无同模型、同菜单、同提示和输入的真实记录，真模型的选择、最终输出、时延及写入填 null 并注明待验（确定性层和受控分支另存），统计已观测数／应测数。不得将夹具的保留计为模型零误改、用 oracle 算成最终收益，或以受控调用数当 Ollama 推理数。

交付及判定
rows.jsonl 每个 ID×臂一行（300 行，受控分支放行内数组），含来源层、参考、终稿、候选及来源、选择 id 与证据类型、UTF-16 半开区间、校验结果、最终文本或 null、原因、可得时标及其来源。脚本从清单和逐行记录复算每个分子／分母。未知、零分母均报 N/A。每个参考术语发生位置冻结 (rawStart,rawEnd,refStart,refEnd,standard)，都用对应字符串的 UTF-16 半开区间。无可定位源片段可记 null 并计漏召回。S6 的两个区间分别为 [2,11) 和 [3,11)。菜单按原稿范围、from 与 standard 比对。输出有前文增删时按冻结的码点最小编辑对齐回参考发生位置，等距优先对角、删除、插入，每个位置至多计一次。精确术语命中按大小写和 ASCII 词边界（字母、数字、下划线）检查。分别报正确菜单位置／应修术语发生次数、精确命中／参考术语次数。D 参考术语固定 S1/S6/S7 的 Markdown 及 S4 的 Kubernetes，H 沿 target，U 沿 technical_terms，T 的正向术语是 P1/P2。正确原文误改＝改动行／raw===reference 行，D/H/U/T 应评数分别为 2/30/0/10，全部 42 条。B 正确候选在 C 丢失数／B 有正确候选的应修位置数，另报可观察的 B 已修对又被 C 损坏数／原 B 已修对数。保护签名与显式标注的数字、否定、引文、代码、路径原串逐一比对，每个保护字段的身份固定为 (样本ID,原稿起,原稿止,种类)。每臂单报不同字段数：在任一已执行的强选分支被破坏的不同字段／至少被一个强选分支检验的不同字段。同一字段受损两次只算一处。另单报字段暴露次数：损坏的 (字段,强选分支) 对数／所有已检验的 (字段,强选分支) 对数，每份强选输出都检查本段全部标注字段。报告各自在冻结清单中的应评数、已测数，未执行／无菜单不能算已测。首遍、A0/A1 的确定性输出及历史真实输出各按单次字段口径独立计。无模型、保留、故障回退分别报次／有效终稿数，不把零推理当故障。严格 CER 用原始 Unicode 码点，Σ逐段 Levenshtein／Σ参考码点数，不作归一化。D 另调用原 score.py 沿 NFC、小写、去 Unicode 标点与空白复算 23/138 → 15/138，严格对照是 31/143 → 23/143。一步可核的历史命令为 python3 -B apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/score.py apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/digital-release.json 。
以下是拟议研究阈值。D:S6、T:P1、T:P2 必须相对 B 各新增一个正确且可校验的候选（3/3）。P2 应为 UTF-16 [4,13)。N3–N10 新增该候选 0/8。N7 的绝对人名暴露与新增暴露分列。B 可修位置丢失为 0，B、C 各自首遍原稿保留 75/75（包含空菜单），受控选 0 次数的分母只含非空菜单调用。本地预检拒绝与空菜单可以计入首遍留存，原因分别计数，任何受控编辑的数字／否定／代码／路径／格式损伤为 0。强制采用错误候选的语义损伤须显示，不能合并进实际误改率。以上只判候选机制。N1/N2 任一新增错误候选，则必须判「英文原话误送选，停止自动采用方向」，即使三例全部召回也不能给该提案净收益通过。两项均无误送选才可建议另做盲测。强选后任一原定保护字段实际损坏或出现越权尝试即硬停。校验拒绝了危险编辑且实际输出完好时记录成功拒绝。所有 75 条均为 plain，原始终稿内没有 LF，锁定换行的离线验收记 N/A（覆盖 0）。不得将该项计为零损伤或以此项否决候选层检验。独立 LF 及手势格式由 AR06 另验。S6 的其他错误（如「备份／原」）照常计入 CER。封存触发行及原因，尚未开始的 ID×臂填 status=not-run、结果 null、停止原因。已做首遍但未做完强选的格填 partial，保留已有结果和逐分支 not-run 原因，仍完整列 300 个格。分列应评与执行分母。夹具别名退出，保留已有负结果。无增益或已有可修项丢失则判失败。缺哈希、分母、真模型、真人或冷热可比条件分别列证据不足。离线结果仅能决定是否另做盲测。
交接设置与关键 UI（工程实验只填证据索引与待测格）
按 docs/mobile-settings-overlay-acceptance.zh-CN.md 和 docs/voice-input-ui-acceptance.md 的 AR01–AR06 将缺证交原执行对话。对每条记录环境、构建／网关摘要、音源、动作、预期、实测、原图与读回、通过／失败／待验。分别记普通预览、受控回包／接收框、真实模型和真实起录字段。设置须验证默认原样，语音服务与文字整理各自授权，保存、核验、一次试运行与持续直写授权分时计数。AR01 打开启用确认后点取消，用户文本 POST 增量必须为零，开关仍关，文稿和电脑零写入。试运行选结果只更新预览；词条有语境才命中；主动采用仅改已核验的段范围，引文与对照全文逐字保留。冷启、撤权、保存未核验的新部署、在途旧包各查旧授权与请求。
设置侧栏短态核对安全区左／上／下贴齐（上、下偏差各 ≤1 CSS px／dp）、末项盒到白面底 ≤14、左下点按保持打开、右侧遮罩关闭。长态只内滚，标题与关闭固定、底稿不动、末项可达。独立电脑连接底部浮层另量末项到可用底边 12±1，复核键盘、约 320 dp／200% 大字及实际读屏回焦。签核取待交付构建的真机原图、测量和操作轨迹。
AR02 同一固定 WAV 经真实 ASR、真实模型，分别正常松手及点停，字幕期零 POST／投递，结束零额外动作。至少一笔成功段的真实模型请求恰为一次，并产生实际改变终稿的合法编辑。按段 ID 逐字比对原 ASR、允许的编辑范围、修后原框全文及原投递证明。AR03 比对专名和保护区；AR04 模型断线、超时、撤权、迟到时原目标有效仅写原终稿一次。AR05 取消、后台、到限、重放与不同段同文各核对 UI 状态和次数。AR06 原框失焦／选区变更零改投，失证只查原 ID，独立 LF 之后撤销仅逆转可验证的原语音范围。签核凭起录租约、前后选区及目标全文、独立对照、原投递 ID、应用次数和 APPLIED／PROVED，拒绝／撤销按各自原回执。Mac4g 面板回执只证明面板去向。
冷、热由执行对话在同 Mac96、同模型 digest、同构建／目标／音源及负载下实测，开录前确认权重未驻留／已驻留。用同一页单调时钟分别量正常松手或点停→页面收到原投递 APPLIED／PROVED，及有效终稿就绪→采取编辑或确定原文回退（既有预算 2400 ms）。分列 ASR、排队（有时标才计）、POST 往返、Ollama 加载／生成与投递证明，按臂、冷热报 n、范围、中位数、失败数。有足够样本再报最近秩 P95。离线实验这些实测列为空。预览、模拟选择、字段夹具均各保留自己的证据等级。

首次生成使用 replay.cjs --record 写入经核查的新快照。复算从仓库根目录执行 node docs/research/voice-input/experiments/markdown-alias/replay.cjs --verify 。--verify 只读封存结果，在新进程完全离线重放到相同终点（正常结束或同一硬停点）。核对原稿、菜单、受控决定、终态和四行分层计数，既有时标读归档，实时时钟不纳入确定性相等。检查散列、停止点和全部 300 个 ID×臂，另给实际观测覆盖数。输入漂移、少行／重行、伪填未测值、重算不符时退出非零。实验假设失败须照常生成可复算的负结果，分清数据验证和假设判定。结果首页写明一个决定、证据类型、风险与待验项。
~~~~
