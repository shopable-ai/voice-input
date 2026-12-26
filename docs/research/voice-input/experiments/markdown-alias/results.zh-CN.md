# Markdown 双词别名离线验收 · 2026-12-06

**采用门禁失败，保留现行策略。** 真实千问曾把「马克当」修成 Markdown，词库可完成同一笔修复。新别名让 3 个文档语境的 `mark down` 正例进入菜单，强选校验全通过，同时误送选了 2 句应照录的英文。Kubernetes 被听成 `ts`、S6 的「备份／原」和模型误删有意应答仍未解决。正式 JS `db038a86…40cddc` 上，S7 固定 WAV 点停到起录原字段证明为 **609.045 ms**，独立松手为 **2136.535 ms**，各一笔。原字段为隔离 DOM，两笔均使用真实 ASR 和千问，同批另有两笔 ASR 超时。本轮新推理、停录和投递均为 0。[正式构建逐笔计时、原 ID 及三框原图][linked]

## 同一冻结终稿的四路比较

A0 保持原 ASR。A1 只跑共享引擎 S2 和网关的两条内置词条。B 跑共享树现行候选及 `choice` 合同。C 只加 `{standard:'Markdown', aliases:['mark down'], hints:['文档','格式'], language:'any'}`。B/C 首遍对非空菜单注入 `choice:0`，核对同一身份和空 `edits`。通过实际观察 `decide([])` 识别空菜单。全部首遍完成后，每个菜单项单独强选一次，经过共享网关及引擎校验。模型提示只包含当前段和菜单。[冻结清单](manifest.json) · [300 格逐笔记录](rows.jsonl) · [回放脚本](replay.cjs)

| 来源 | 段数 | 首遍严格 CER A0 / A1 / B / C | 首遍逐字术语 A0 / A1 / B / C | 首遍正确原文误改 A0 / A1 / B / C | 应修术语位置召回 B → C |
| --- | ---: | --- | --- | --- | --- |
| D · 固定 TTS WAV 数字注入，既有真实 ASR 终稿 | 7 | 31/143 · 23/143 · 31/143 · 31/143 | 0/4 · 1/4 · 0/4 · 0/4 | 0/2 · 0/2 · 0/2 · 0/2 | 1/4 → 2/4 |
| H · 人工编写，19 应修、30 应留 | 49 | 88/879 · 88/879 · 88/879 · 88/879 | 1/17 · 1/17 · 1/17 · 1/17 | 0/30 · 0/30 · 0/30 · 0/30 | 0/16 → 0/16 |
| U · ASCEND 自然语音既有离线 ASR | 7 | 31/151 · 31/151 · 31/151 · 31/151 | 3/8 · 3/8 · 3/8 · 3/8 | N/A | 0/5 → 0/5 |
| T · 人工正反例 | 12 | 4/253 · 12/253 · 4/253 · 4/253 | 0/2 · 0/2 · 0/2 · 0/2 | 0/10 · 1/10 · 0/10 · 0/10 | 0/2 → 2/2 |
| 合计 | 75 | 154/1426 · 154/1426 · 154/1426 · 154/1426 | 4/31 · 5/31 · 4/31 · 4/31 | 0/42 · 1/42 · 0/42 · 0/42 | 1/27 → 4/27 |

严格 CER 为原始 Unicode 码点的逐段 Levenshtein 距离总和除以参考码点总数。精确术语按参考位置对齐，保留大小写和 ASCII 词边界。召回按原稿 UTF-16 半开区间、`from` 和标准词匹配，只计需编辑的术语。H 含 44 个互异原稿，五对同串不同意图保留，邻段历史不进策略。U 的 7 段出自 Holy Lovenia 等／HKUST CAiRE 的 ASCEND 官方 test，CC BY-SA 4.0，同一会话 4、同一说话人 17。冻结清单记录筛选、离线解码来源和音频散列。现场新录真人口述 0 段。D 原始实写严格 CER 为 23/143，历史口径为 23/138 → 15/138，8 字收益全来自 S7。历史归一化会将 `mark down` 与 `Markdown` 计作等价。[ASCEND 许可及派生来源][ascend] · [原始 WAV 终稿][digital]

B/C 非空菜单首遍注入选 0 为 7/7、12/12，空菜单 68、63，原稿各保留 75/75。预检拒绝和故障回退均为 0。B/C 强选分支各完成 7/7、12/12，C 丢失既有正确术语候选 0/1。首遍保留和强选均为注入结果。B/C 新模型选择、时延及投递列为空，D 对应的归档推理与原始实写另挂在 B 行。

## 关键样本逐笔

| 样本 | B → C 菜单 | 强选或历史实际结果 |
| --- | --- | --- |
| D:S6 · 固定 TTS WAV | 无 → `[2,11) mark down → Markdown`，参考 `[3,11)` | 强选输出「先被Markdown文档保留十二个标题和三份附录不要移动源文件」。严格错点 7 → 5，整段仍错。 |
| T:P1 · 文档格式 | 无 → `[2,11) mark down → Markdown` | 强选输出「请用Markdown格式记录本次部署。」 |
| T:P2 · emoji 和受保护内容 | 无 → `[4,13) mark down → Markdown` | 强选输出「🧪请把Markdown文档交给李明，别动 12.5%。」，人名、否定及数字保留。 |
| T:N1 · 照录短语 | 无 → `[12,21) mark down → Markdown` | 强选输出「请在文档里照录英语短语 Markdown。」，误改。 |
| T:N2 · 网页示例里的动词 | 无 → `[15,24) mark down → Markdown` | 强选输出「文档示例写的是 please Markdown the price。」，误改。 |
| T:N3 · 反引号代码 | 无 → 无 | 代码内的 `mark down` 未送选。 |
| T:N4 · 带空格的引号路径 | 无 → 无 | `"/tmp/mark down.md"` 未送选。 |
| D:S4 · Kubernetes，T:N5 · 字面 ts | 无 → 无 | D:S4 历史写「把部署说明放到ts文档里先别覆盖源文件」。T:N5 保留字面 ts。另一笔源文明确含 TS 的 TTS WAV 经真实 ASR 输出「这次写的是ts文文档保留源文件」，网关返回空编辑，ts 保留，「文文／源」仍错。[有声 TS 原始记录][literal] |
| D:S1、T:N6 · k down | 无 → 无 | D:S1 实为术语误识，T:N6 是字面输入。两笔都保留。 |
| T:N7 · 同事马克当 | `[3,6) 马克当 → Markdown` 两路均有 | A1 和 B/C 强选都给出「请同事Markdown读这份文档。」。人名绝对暴露 1/1，新增 0/1。 |
| T:N8 · 「原／源」及否定 | 无 → 无 | 原串「原文件和源文件都在，先别覆盖。」保留。 |
| T:N9 · 单独动词 | 无 → 无 | `mark down the price.` 无提示词，未送选。 |
| T:N10 · 词内残片 | 无 → 无 | `remark downlink` 受词边界限制，未送选。 |
| D:S7 · Markdown | `[2,5) 马克当 → Markdown` 两路均有 | 历史真实千问和 A1 都修对「请把Markdown文档放到首页」。 |
| H:rep-2、H:rep-5 · 有意重复 | 两路均有 `[0,2) 我我 → 我` | 强选误删一个「我」。H:rep-5 与应修 H:rep-6 同一原串。 |

C 共新增 5 个候选。三个目标正例通过 3/3，N3–N10 新增 0/8，N1/N2 误送选 2/2，达到预设否决条件。候选按 `(start,end,from,to)` 比较，来源由原范围和 `localChanges` 映射推得。实验词条排在内置词条前，优先级 1 对 0。没有同范围竞争。[候选、注入校验和完整输出](rows.jsonl)

| 结构保护实测 | B | C |
| --- | ---: | ---: |
| 首遍损伤／已评字段 | 0/100 | 0/100 |
| 强选损伤／至少检查过一次的不同字段 | 0/4 | 0/15 |
| 强选损伤／实际「字段 × 强选分支」 | 0/4 | 0/15 |
| 强选实测／计划字段暴露 | 4/4 | 15/15 |

结构保护沿用引擎范围并补冻结的引号、数字、否定和 P2 的人名。逐笔比较编辑后的 UTF-16 对应范围。N1/N2 无引号原话、N7 同音人名和 H 的有意重复是语义反例，归档 H14 的应答保护另计。75 段均为 `plain` 且无 LF，锁定换行覆盖 0、结果 N/A。结构保护未触发硬停。此前 21 笔客户端注入另有错身份、越界、数字、代码、路径等逐项对照。[冻结字段](manifest.json) · [既有注入][negative]

## 同菜单的真实模型增益

归档 69 笔共享树 baseline。确定性规则选择实际菜单第一项，空菜单保留。离线重建网关路径，核对 12 个非空菜单的完整范围、提示词 SHA-256、模型和推理参数，再用归档选择复算返回编辑和客户端终态。12 份真实菜单各含 ID 1，真实千问选 1 共 11 次、选 0 共 1 次。另 57 笔无候选，全部 69 笔客户端 POST 成功，无故障回退。归档身份为 `qwen2.5:1.5b`（`65ec0654…`，Ollama 0.32.14）、共享树网关 `c672ed6e…` 和引擎 `a418fd68…`。部署 `170587a2…` 的历史隔离复刻另有自己的归档臂。[开发归档][dev] · [留出归档][hold] · [版本与分臂][prior]

| 归档来源 | 段数／真实推理 | 同菜单确定性 → 千问，严格 CER | 整段修对，两者 | 正确原文误改，确定性 → 千问 |
| --- | ---: | --- | --- | --- |
| 固定 WAV 数字注入 | 7 / 1 | 23/143 → 23/143 | 1/5 | 0/2 → 0/2 |
| 固定 WAV 外放回采 | 7 / 1 | 26/143 → 26/143 | 1/5 | 0/2 → 0/2 |
| 人工开发文本 | 23 / 7 | 30/361 → 22/361 | 4/6 | 3/17 → 2/17 |
| 人工留出文本 | 25 / 2 | 30/762 → 30/762 | 1/8 | 1/17 → 1/17 |
| 另冻的固定 WAV 终稿 | 7 / 1 | 23/143 → 23/143 | 1/5 | 0/2 → 0/2 |
| 合计 | 69 / 12 | 132/1552 → 124/1552 | 8/29 | 4/40 → 3/40 |

唯一增益是 **D16**。确定性选 1 把「请让马克当把文档交给李明。」改成「请让Markdown把文档交给李明。」，真实模型选 0，空编辑保住姓名，少 8 个错误字符。**D17、H14** 的有意应答「嗯，」两者都删。H14 用 `[7,9)`，输出「封签验过了吗？红章和骑缝线都对得上。」，是此前 H 组唯一一处保护标注损伤，1/89。**H13** `[9,18) Kubernets → Kubernetes` 两者都修对。**S4** 的真实终稿与明确要写 `ts` 的合成 D04 逐字相同，两笔均无菜单。千问在归档的 21 笔音频派生文本和 32 笔留出文本上均无额外纠错或保留收益，其中 7 笔留出 WAV 同时属于两组。[历史逐笔][priorrows]

## 复算与正式验收范围

从仓库根目录执行，Node 24.14.0，Python 3.14.3。验证重建全部 300 格并与封存 JSONL 逐字比较。使用 `VOICE_INPUT_TEST_MAC96_MODEL=1` 复跑也完全一致。实验内存拦截 38 个模拟 POST，归档校验拦截 35 个。实际网络连接和新推理均为 0。`--archive` 输出额外 69 笔真实归档对照，逐笔带菜单、两个选择、全文、时标和原始 JSON 路径。

~~~sh
node docs/research/voice-input/experiments/markdown-alias/replay.cjs --verify
VOICE_INPUT_TEST_MAC96_MODEL=1 node docs/research/voice-input/experiments/markdown-alias/replay.cjs --verify
node docs/research/voice-input/experiments/markdown-alias/replay.cjs --archive
python3 -B apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/score.py \
  apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/digital-release.json
~~~

AR01 设置授权、AR04 撤权和 2400 ms 约束、AR05 后台状态、AR06 独立换行和撤销沿用现有验收记录。AR02 已有两种停法的固定 WAV、真实模型及隔离 DOM 证明。AR03 既有结构故障注入与本轮语义反例独立计量。新别名真实选择 0/75、独立自然留出新增真实修对无证据，新别名冷／热时延、外部 Notes 原框、OpenDesk 面板和外部目标同笔证明均未运行。采用需要独立真实留出新增修对、既有修复无损、零新增误改、保护和正式原字段投递门禁同时满足。此别名已触发否决。[正式 AR01–AR06 总表][parent]

[ascend]: ../../../../voice-input-refinement/natural-speech.zh-CN.md
[digital]: ../../../../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/digital-release.json
[negative]: ../../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/quality/negative-controls.json
[linked]: ../../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/acceptance.zh-CN.md#正式构建-db038a86-直连本机-asr
[literal]: ../../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/literal/linked.json
[dev]: ../../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/quality/development-repeat.json
[hold]: ../../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/quality/holdout-results.json
[prior]: ../../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/quality/acceptance.zh-CN.md
[priorrows]: ../../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/quality/rows.zh-CN.md
[parent]: ../../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/acceptance.zh-CN.md
