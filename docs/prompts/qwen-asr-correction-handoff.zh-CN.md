# 本地千问语音纠错交接 · 2026-12-05 至 12-06

[执行提示词](qwen-asr-correction-implementation.zh-CN.md) · [联网研究与后续提示词任务](qwen-asr-correction-research.zh-CN.md)

## 找回的三项原始要求

| 对话 | 用户当时要解决的问题 | 本次如何验收 |
| --- | --- | --- |
| 本地语音修复方案、完成手机模型调用 | 在 96 GB 电脑上复用本地模型，修正同音、术语、中英混说和口误，保留原意，也考虑多段口述。 | 从正式手机或 Web 入口核对实际网关和模型。已有直写授权只覆盖当前终稿，多段上下文作为另行验证的研究问题。 |
| 语音直写复测：错字率与写入时延、完善语音纠错目标、命名与 UI 验收 | 用户想看实际改对什么、错在哪里、模型修一句要多久、何时才能在电脑看到字。 | 逐条展示 ASR 原文和落字，分开报告模型耗时、请求往返和停录到读回，区分固定样音、实体回采与真人口述。 |
| 语音服务与文字整理 · PRD 反方审计、手机识别成功但未写入备忘录｜设置目标与真机验收 | 用户需要分清识别、文字试运行、主动采用和正常停录直写，也要知道文字实际去了哪个框。 | 核对真实焦点、目标全文、对照、投递 ID 和回执。已保存配置、隔离试运行、面板已收到分别记录。 |

合同与原始记录见[产品 PRD](../voice-input-product-requirements.md#从语音转写到文字整理)、[交互预览规格](../../apps/prototype-preview/PRD.md)、[AR01–AR06](../voice-input-ui-acceptance.md#自动文字修复直写验收)、[正式入口验收](../../apps/prototype-preview/tests/evidence/voice-text-product-review-2026-12-05/formal-acceptance.zh-CN.md)和[面板与备忘录的同笔对账](../../apps/voice-input-mobile/evidence/notes-direct-input-2026-12-05/acceptance.zh-CN.md)。

## 已有实测能说明什么

12 月 4 日隔离 Web 组有 7 条数字样音。修复前后字符错误从 23/138 降到 15/138，改善全部来自 S7「马克当 → Markdown」。S4 参考是「把部署说明放到Kubernetes文档里，先别覆盖原文件」，实际终稿落字是「把部署说明放到ts文档里先别覆盖源文件」。对同一段逐项记录音频、ASR 终稿、候选、选择、校验和目标读回，才能判断该改哪一层。[逐笔数据](../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/digital-release.json)

12 月 5 日隔离 Web 复跑同一句，各一笔冷、热。提示处理＋生成分别为 157、62 ms，模型总耗时 1117、204 ms，网页请求往返 1204、264 ms，停录到目标读回 3967、821 ms。冷机那一笔有 2542 ms 在等 ASR 终稿。该组真人直接口述 n=0。[计时原表](../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/acceptance.zh-CN.md#12-月-5-日改名后复跑)

## 正式入口与构建复验

正式 18672 的 AR01 在独立 EGO 中首次加载和四次刷新均读到 `db038a8628d6…`。13 个隔离录音段逐笔核对了原投递，9 次保存和 1 次取消的文字 POST 均为 0。同一构建的 EGO 受控回归 AR03–AR06 通过 32/32 项。`5a033dbe…` 对应先前的正式设置与试运行，`8440863f…` 对应上一轮连录和原 ASR 直写。[逐次保存与 13 段读回](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/deployment/ego-18672/segments.json) · [同构建 EGO 回归](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/ego-final/browser.log)

Mac24Dev 正式入口是 `http://127.0.0.1:18672/`。独立 EGO profile 从设置授权 Mac96 的 A 后，等价保存和取消编辑均保留授权。保存「暂不配置」或自定义 B 会关闭开关，刷新仍关闭；切回 A 后须重新授权。设置切换带来的文字 POST 增量是 0。另用同一套设置组件和隔离 A/B 请求计数做了 13 段回归，共有 9 次保存，覆盖保存失败回滚和在途授权撤回。切换后的新段向旧 A 及未授权 B 各发 0 笔。[正式设置回读](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/after-settings-switch.json) · [13 段双框、投递与迟到响应](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/deployment/acceptance.zh-CN.md)

Mac96 主网关 19443 的源码指纹为 `170587a2…`，共享树为 `c672ed6e…`。正式设置试运行第 108 笔发送合成句「请把马克当文档放到首页」，Ollama 完成一次推理，给出 UTF-16 范围 [2,5) 的「马克当 → Markdown」。页面 1268 ms，POST 往返 1256.588 ms，模型 1195 ms，其中加载 1031 ms。点选 AI 建议后，草稿全文仍为「校对前的隔离草稿 🟣」，电脑投递 0。此前两次试运行分别在约 5 秒超时，推理分派后没有完成记录。[实际编辑和前后全文](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/after-trial.json) · [第一次超时](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/before-trial.json) · [第二次超时](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/5000ms-second-trial.json)

授权失效专项用同一正式前端、受控 401 和独立浏览器接收字段复跑。修复前下一段仍发一次模型 POST；修复后开关关闭，下一段模型 POST 为 0。两次有意重复口述各自保留原文，目标共写两次，另一字段和对照字段完整保留。SQLite 与模型单测另覆盖 403、在途取消和重新授权后旧 401 迟到。[修复前](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/before-fix/ar04-auth.json) · [修复后](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/auth-update/ar04-auth.json) · [终局字段原图](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/auth-update/ar04-auth-fields.png)

当前三份源文件的正式 EGO 重测覆盖 11 个设置状态、两次刷新。主 JS 为 `5a033dbe…`，设置序列对 A、B 的文字请求和电脑投递均为 0。另起的正式设置试运行是网关第 123 笔，编辑范围仍为 UTF-16 [2,5)，UI 1973 ms、POST 1959.657 ms、Ollama 1890 ms（加载 1740 ms）。隔离草稿前后逐字相等，电脑投递 0。[刷新与源指纹](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/refresh-document.json) · [开关序列](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/refresh-settings-switch.json) · [第 123 笔试运行](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/final-trial.json)

AR05 的修前记录显示，上一段等模型时，第二次按住手柄没有取得租约，也没有采集 PCM。修后在支持聚焦输入的目标上可取得新租约和音频帧。另修复了后台中断后回到前台仍显示「正在修复」的问题。正式 18672 的后续构建 `8440863f…` 复验后显示「已保存到本地文稿」，原段零投递。正在录下一段时放出旧包，字幕保留「下一」，只有新段写入。隔离构建 18868（`02cca2ed…`）的 AR03–AR06 全量 32/32 项通过。Android 共享控制器另将每段的原始就绪时刻带入有序提交，40 ms 就绪的第二段等到 2441 ms 时已用完 2400 ms 预算，模型加载 0 次。[正式与隔离构建指纹](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/bundle-readback.json) · [正式回前台](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/origin-18672/ar05-background-idle.json) · [全量测试日志](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/final-18868/browser.log) · [Android 的有序提交回归](../../apps/voice-input-mobile/tests/android-recovery/controller.cjs)

## 同一录音段的真实纠错与读回

**正式 18672 的 `db038a86…` 构建**直连本机 FunASR 18767 和 Mac96 千问 19443。同一份固定 WAV 的「请把马克当文档放到首页」在两种结束方式下都成功修正。点停（网关 #141）与独立松手复跑（#144）各发一次模型请求，替换 UTF-16 `[2,5)`，原字段均只写一次，读回 `A请把Markdown文档放到首页B`、光标 17。两笔的停录至 ASR 分别为 247.230、1801.195 ms，模型 POST 往返 282.610、246.675 ms，停录至原 ID 证明 **609.045、2136.535 ms**。备用字段和对照字段各自保留起录时的全文，包括对照末尾的 LF。[六次尝试的预期、原图及读回](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/acceptance.zh-CN.md#正式构建-db038a86-直连本机-asr) · [松手复跑原始回执](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-ar01-hold-repeat/linked.json)

这批共 6 次尝试、4 笔取得隔离字段证明。连续四段中，S7 松手首笔 ASR 超时，S2 点停保住「不要删除三份旧合同」（751.885 ms），S7 点停修对术语，S4 松手照原样写入 `needs` 和「源文件」（2723.110 ms），参考的 `Kubernetes` 和「原文件」均漏修。四段中三笔有证明，中位 **751.885 ms**。四段之外，另一次独立 S7 松手也超时，随后单独重录成功。两笔超时均无本段模型 POST、无电脑写入，起录字段与选区保持原样。真人口述与外部 Notes 正文仍待验。[独立首试超时](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-direct-ar01-build/linked.json) · [连续四段](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-ar01-four/linked.json)

上一构建 `8440863f…` 走同一条原端口路线，四段有三笔同 ID 的 `APPLIED / PROVED`。S7 松手和点停分别在 **1713.005、1187.440 ms** 读回 `A请把Markdown文档放到首页B`，S2 在 **6612.700 ms** 读回 `A不要删除三份旧合同B`。S4 发了 81 个 PCM 帧，只收到临时字幕，8 秒到限，本段 0 模型请求、0 文字投递。[上一构建原端口逐笔证据](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-direct-current/linked.json) · [逐项结论及原图](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/acceptance.zh-CN.md#mac24dev-的原-asr-端口-18767)

在另一次单段诊断中，把同一个本机 WebSocket 接入回环观察器，按同一尝试 ID 得到 49 帧、93,184 字节和真实终帧。观察器测得 ASR 结束标记至终帧 439.572 ms，页面松手到隔离字段证明 858.585 ms。此前四次本机 S7 页面尝试在产品时限内均未得到终帧。各次失败与成功分别保留，单次快例不足以解释波动。[观察器两端时标](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-observed/asr-wire.json) · [同段目标证明](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-observed/linked.json)

另外两批四段样音由同一 Mac24Dev 正式页面 18672、Metro 18673 运行，隔离 EGO 经 18870 把音频流转发至 Mac96 的 FunASR。终稿由正式网关 19443 上的 `qwen2.5:1.5b` 处理。每段用起录租约、ASR 尝试 ID、模型回包、原投递 ID 和字段实际变更对齐。接收器是隔离浏览器页面，起点为 `A|B`，竖线表示光标。各段均在录音时零文字请求、零写入，正常结束后每段一次 POST、一次推理、一次 DOM 写入。原目标、第二字段和带末尾 LF 的对照字段均已独立读回。[逐段计时、全文与原图](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/acceptance.zh-CN.md) · [首批原始事件](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/linked.json)

| 录音与结束方式 | ASR 到实际落字 | 首批停录至证明 | 正式构建复跑停录至证明 | 原目标 UTF-16 光标 |
| --- | --- | ---: | ---: | ---: |
| S7 按住松手 | 「请把马克当文档放到首页」修成「请把Markdown文档放到首页」 | 1227 ms | 2601 ms | 17 |
| S2 点停止 | 「不要删除三份旧合同」原样写入 | 1773 ms | 2185 ms | 10 |
| S7 点停止 | 第二次「马克当」同样修成 `Markdown` | 2742 ms | 4602 ms | 17 |
| S4 按住松手 | `cuberaneeds` 与「源文件」均保留，参考中的 `Kubernetes` 和「原文件」漏修 | 3127 ms | 4582 ms | 29 |

正式构建复跑逐段核对了网关第 125–128 笔和两端原图。两批各四段，停录到同笔 `APPLIED / PROVED` 的中位数分别为 2257.613、3591.707 ms，收据由浏览器接收夹具生成。复跑停录到 ASR 终稿中位数为 2420.738 ms，模型 POST 往返中位数为 364.998 ms。单列的有声 TS 负例是合成固定 WAV，ASR 为「这次写的是ts文文档保留源文件」，模型给出空编辑。真正要说的 ts 得以保留，「文文」和「源」仍错。该段另计 2898 ms。[复跑四笔](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/current/linked.json) · [TS 的实际音频、终稿和投递](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/literal/linked.json)

## 本机麦克风与原生覆更准备

MacBook Air 内建麦克风按 48 kHz、单声道采集，EGO 临时 profile 在本机 18767 做了四次约 1.2 秒的无刻意发声测试。四次从 live 到 ended，模型 POST 和电脑投递均为 0。两次 ASR 各给一个码点，第三次使隔离草稿从 14 增至 16 个 UTF-16 码元。另两次超过页面 8 秒终稿时限，草稿逐字相同，其中一次关了提示音。严格静默通过 **0/4**。单独发送 1.2 秒全零 PCM，后端在结束帧后 14,549.233 ms 返回空终稿。真人口述纠错仍为 0 段。[实体麦第一笔](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/physical-silence.json) · [第二笔](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/physical-silence-second.json) · [第三笔全文差异](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/physical-silence-third.json) · [关闭提示音](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/physical-silence-cue-off.json) · [全零 PCM 时标](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/asr-digital-silence.json)

正式 EGO Default 的同源绑定查询返回 `200 null`。Pixel 5 用户 0 的 Notes 渠道当前实装 `157fe6d9…`，原配对指向 Mac4g OpenDesk 48448，只具备面板接收能力。64061 和 58846 的接收器可执行文件分别为 `99645eff…` 和 `0b91ca1f…`，与当前带 AX 并发写入限制的候选须分别验收。真实 Notes 正文仍缺起录焦点与同笔字段读回。[现场服务指纹](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/host-readback.json) · [手机配对与系统读回](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/field-readback.json)

12 月 6 日 00:23:55 核验的同签覆更候选为 `bd6efc346c43346f8d78b36da5f1ecff67a7ff8dd0017bfc520b0ffdab818e42`。按原 Notes 实装的 source map 恢复输入，SDK 复核 v2 同证书、16 KiB 对齐。742 个 ZIP 条目中只换了 Hermes bundle（`ddad86e4…`），898 个 Metro 源项次序一致。四处差异是设置面板、自动修复、存储和 `App.tsx`。应用入口带有聚焦连录起点以及 AR05 在 AppState 和窗口失焦／页面隐藏时恢复本地文稿提示的两处改动。`8d5d6255…` 是加入这两处提示前的旧候选。最终候选待安装，原生用途头及每段原始就绪时标已在共享源码测试，APK 沿用渠道原 DEX 和原生恢复控制器。手机的平台登记、私有 CA、Bearer、实际 HTTPS 请求及外部字段直写待实机验证。[同签包与来源](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/acceptance.zh-CN.md) · [证书、差异及离线测试](../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/candidate-provenance.json) · [Android 排队期限回归](../../apps/voice-input-mobile/tests/android-recovery/controller.cjs) · [HTTPS 用途头回归](../../apps/voice-input-mobile/tests/AndroidTextPurposeTest.java)

## 联网查证后列入的研究问题

下表右栏是针对本项目的待验证设想。来源为 2026 年 12 月 5 日查阅的官方产品文档、开发者说明或原始论文。

| 公开可查的做法 | 在语后输入法中要验证什么 |
| --- | --- |
| Wispr Flow 让用户确认自动发现的词、手动添加词条和指定触发词替换，还可关闭自动添加。[官方词典用法](https://docs.wisprflow.ai/articles/4052411709-teach-flow-your-words-with-the-dictionary) | 现有个人词库能否覆盖同一人的常见误听？从已确认的更正形成待选词条时，以姓名、引语及换话题测试误伤率。 |
| Superwhisper 的词汇功能区分识别提示和事后替换，一个目标词可登记多个误听写法。[官方词汇说明](https://superwhisper.com/docs/get-started/interface-vocabulary) | 分别测识别侧热词与识别后的候选召回。用「Kubernetes 被识别成 ts」及真正要说 ts 的负例判断能否安全区分。 |
| 豆包输入法开发者列有多语混输、断句与标点、按上下文修正、自定义词库。[开发者在中国区商店的说明](https://apps.apple.com/cn/app/%E8%B1%86%E5%8C%85%E8%BE%93%E5%85%A5%E6%B3%95-%E8%B1%86%E5%8C%85%E5%90%8C%E6%AC%BE%E8%AF%AD%E9%9F%B3%E8%BE%93%E5%85%A5/id6752316550) | 正常负句、显式改口和有意重复分别标注。单独统计原句本来正确却被改坏的条数。 |
| 受约束 ASR 纠错研究比较了在候选词序列和上下文偏置下的输出。Ollama 提供 JSON Schema 结构化输出，当前网关已用它限定 choice 的可选值。[原始论文](https://arxiv.org/abs/2409.09554) · [Ollama 文档](https://docs.ollama.com/capabilities/structured-outputs) · [现有网关](../../services/voice-input-text-gateway/gateway.cjs) | 在冻结输入上把「正确词是否进入候选」和「有候选时千问是否选对」分别计数。需多候选识别结果的方案先核实本项目流式服务是否提供该信号。 |

## 两轮独立提示词评审

两位独立 Codex AI 评审分别从工程验证与用户需求出发，各按来源、边界、执行、保真与隐私、可复现验收五项计分，每项满分 20。下表只评价提示词。工作区确实存在的模型配置和 USB 实装情况另行验收。

| 评审 | 实现提示词初评 → 复评 | 最终五项 | 研究提示词初评 → 复评 | 最终五项 |
| --- | --- | --- | --- | --- |
| 工程验证 | 90 → **97** | 19、20、19、20、19 | 93 → **98** | 20、20、20、20、18 |
| 用户需求与研究 | 94 → **97** | 19、20、20、20、18 | 92 → **98** | 20、20、20、19、19 |

复评文本 SHA-256 为实现 `329a59b3a8c393f7726be7a0034c01245c6d0005852819a79af16049fa100110`，研究 `7bc8f1596081f9168fc2c39c42c76950ae10c25c9e5948d0a8ae06786db0d722`。修订统一了逐字参考和冻结终稿，补了不变更配置时的授权对照、真实麦克风交接和各个 CER 的计算口径。

复评指出，四路比较仍可能把候选生成和模型裁决合算。要单报千问裁决的额外收益，须让确定性规则和千问选择同一组候选。术语按每次出现单独对齐，同时报告错点和整段；例如只修对 S4 的英文术语，仍是零个整段全对。研究对话的完整比较和下一条可复制的实验提示词见[竞品与纠错差距报告](../research/voice-input/qwen-asr-correction-gaps.zh-CN.md)。

研究产出的下一轮工程提示词比较文档语境 `mark down → Markdown` 的候选召回和有意说出 `please mark down the price` 的误送选次数。最终原文由两位独立 AI 评审给出 **97/100、96/100**，五项依次为 19、20、19、20、19 和 20、20、19、19、18。两人核对的是同一份 34 行、16,754 个 UTF-8 字节的第四次修订，去除首尾换行后的 SHA-256 为 `f2e19315f55f400e6af241ae9afba0d3df94a168215e6c043e58c43e15fee023`。复评仍指出，判定保护字段是否受损时要映射编辑后的 UTF-16 坐标，计时应明确音源和同条件样本数。旧版本分数与各次修订记录保留在评分表中。[可复制的最终提示词](../research/voice-input/qwen-asr-correction-gaps.zh-CN.md#可复制给下一轮工程对话的提示词) · [各版评分及扣分依据](../research/voice-input/qwen-asr-correction-gaps.zh-CN.md#工程提示词独立评审)
