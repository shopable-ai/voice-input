# Voice Input R3.2.1 · 语音快捷指令与 Codex 协同（逐段直投纠偏）

> 2026-12-04｜任务 VOICE-INPUT-R3.2-VOICE-COMMAND-AI-BRIDGE｜状态：用户已纠正核心业务路径；具体指令语法及授权策略候选，生产未实施。取代 R3.2 中独立 AI 草稿、整稿冻结再发送、独立项目任务流程的设计。旧证据仍可按 Git 历史查阅：[R3.2 旧版完整历史快照](https://github.com/shopable-ai/voice-input/tree/de96d0ef1a32d2e3ac2cd1bd8b53c929509e418e/apps/desktop-receiver/research/voice-command-ai-bridge/)。不改主 PRD、ASR 状态机、正式业务代码或 NEXT 优先级。

## 1. 原始目标（不得漂移）

Voice Input 是跨屏输入工具。用户选择配对电脑，按住说话、拖动、松手，按既有 ASR/修复/Markdown/确认合同完成本段即自动发送，接收器向已绑定且焦点验证通过的目标输入本段。Codex 与 VS Code、文本编辑器等一样是输入目标。连续十段就是十段独立有序投递，不等待任务完成，不新增 AI 草稿、手机任务管理、整稿合并投递、独立任务入口或 SaaS。

Codex 的现有文本框就是提示词草稿；用户使用其原有提交操作。恢复历史语音快捷指令以减少在电脑上的打开、切换、新对话操作，复杂任务仍由 Codex 在自身授权与审批内完成。

![逐段直投与快捷指令的最小增量](research/voice-command-ai-bridge/core-product-architecture.zh-CN.svg)

## 2. 已有资产与代码事实

- [主 PRD](../prototype-preview/PRD.md) §2/§4.1/§6.1：起录锁目标，实时预览的有效松手确认本段，等待最终快照后自动投递；没有实时预览或点按录音等例外沿用原显式确认；后续录音不等待当前网络处理。
- [ASR 状态机](../prototype-preview/ASR-STATE-MACHINE.zh-CN.md)：READY→持久 journal/outbox→QUEUED/IN_FLIGHT/RECEIVED/APPLIED/UNKNOWN，同目标顺序、独立段 ID；不修改。
- [native_input.go](internal/receiver/native_input.go)：两步绑定、epoch/权限/焦点、insertProved/insertUncertain；静态证明插入合同，未证明当前实际 Codex 兼容。
- [历史源码](LEGACY-VOICE-COMMAND-SOURCE.zh-CN.md)、[LF13/LF14](../prototype-preview/LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md)：旧接收器在单段收到后按配置匹配，四搜索、三应用、三目录；复用确定性规则概念，不复制旧 regex/盲回执。
- [actions.go](internal/receiver/actions.go) 与 actions_test.go：PlanAction 已支持三类动作规划、显式意图、授权与编码校验；真实动作路由/launcher/持久授权未接通。
- OpenDesk 已有 Codex AX 目标识别与输入读回候选；只在现有通用接收器不足时复用适配差量，不引入第二接收器。
- [NEXT.md](NEXT.md) 和 [手机 NEXT](../voice-input-mobile/NEXT.md) 的基础真机链路仍优先。本专项不重派基础实现。

## 3. 修正后业务合同

普通段：原手势松手→原 ASR final/处理→原 v1 outbox→可信接收器→已绑定且焦点正确的编辑器（含 Codex）→原文字回执。任何普通输入不自动按 Enter，不等待“提交任务”。普通正文含打开 Codex、新对话、提交任务等字样只输入文本。

特殊段：同一录音入口、同一松手动作。仅针对本机已启用、已独立授权的规则，使用保留语法产生候选（例如“电脑指令，打开 Codex”）。匹配使用原始最终识别结果、精确规则和参数边界，先于 AI 修复，不能由 AI 将普通正文变成指令。手机最小匹配器只读取经授权规则投影、产生显式动作意图；桌面持有真实规则并二次校验，普通 v1 文本接口永不解释执行。无须永久切换模式、更多菜单或新增手势；默认保留语法只产生候选，独立确认才派发。可选语音确认需独立控制轮次、绑定候选 ID/原设备、时限及原授权，不把确认词当正文执行。确认 UI 可复用原结果提示，具体方式待真机选型。

对于用户明确启用的低风险规则，可研究一次授权的单段保留语法直接执行（仅打开固定应用/目录、审批后的 HTTPS 搜索）；默认关闭，须实测并由用户单独批准。单凭 ASR 不能分辨完全相同的字面正文与口令，不能承诺零误触；需要严格普通正文零执行时使用独立确认/一次性显式意图，并提供“按原文输入”消歧出口。未匹配/拒绝/未知保留原文，不静默改投。普通输入无额外动作。

## 4. 最小动作及配置

| 口述示例（保留语法候选） | 固定动作 |
|---|---|
| 电脑指令，谷歌搜索 语音识别框架 | 既有 search，编码参数 |
| 电脑指令，打开 Codex | 既有 open_application，核实应用 |
| 电脑指令，打开语音输入项目 | 既有 open_directory，固定本机目录 |
| 电脑指令，Codex 新对话 | 最小新增 open_new_conversation：本机验证目标及新输入界面；不发送任务、不清除原草稿 |

已打开 Codex 并正确绑定输入框时，直接连续口述普通提示词即可；继续已有对话由用户在 Codex 选择、验证现有输入绑定后继续，不需要任务 ID 列表或新增 continue API。预设项目导航只在真实需求与已验证 UI 支持时作为固定本机快捷操作。新对话仅打开界面，不等于创建持久 thread 或已提交任务。初版不实现远程提交；以后如用户确有需求，单独验证固定 submit 动作、明确确认、正确会话及文本 readback、单次回执，失败/未知禁止自动重发。不得按任意远端按键或默认绑定当前任意焦点。

管理窗口仍只加一个“快捷指令”入口；配对码窗口不增加功能，手机主页不新增常驻按钮。规则只需 phrase、kind、actionId、固定 targetRef、参数策略、enabled、revision、授权 peer/epoch、确认策略。默认关闭；变更撤销旧授权；本机 dry-run 不执行；无远程 shell、任意路径、URL、按键或脚本。保持历史四个搜索模板、三应用、三目录可配置，不迁移无效 Windows 路径。

## 5. 目标绑定、顺序及失败

打开/新对话是单个受控操作，不允许绕过已有绑定。执行前校验同一电脑、授权、应用/窗口、未发送草稿（非空默认拒绝新对话，保留原文）；执行后确认新界面及输入框。只有原有授权策略确实允许重建该目标绑定且身份可证时才切换，否则提示用户重新绑定。不能看到 Codex 在前台就盲写。

同设备动作与文字共享既有顺序/互斥约束：命令前的文本先完成；命令 pending 或 UNKNOWN 时禁止后续文字落到错误窗口。可以继续采集，沿原 pending 保留，未确认的绑定变化不得自动改投；成功反馈必须区分“应用已打开”与“输入目标已就绪”。不另建长任务队列，不静默补发、不覆盖原草稿。原文数据、段 ID、操作 ID、授权 epoch、规则 revision、内容 hash 不可变；同 ID 同内容返原回执，不同内容冲突拒绝；副作用前持久记账，超时未知仅查询/人工确认。

R2.5 声/震反馈沿用，分别确认本段已输入、快捷动作已完成、失败、结果未知；松手/HTTP ACK 不是成功。普通输入的 Markdown、取消、条件撤销和自动投递不变。

## 6. 技术路线与实施顺序

先在真实手机+Mac 验证现有普通逐段链路对 Codex composer（多段读回、Markdown、不自动发送）。这不是开发 Codex 适配器的理由；不支持时先补最小通用 AX/现有 OpenDesk 差量。然后恢复 search/open_application/open_directory，再验证一个固定 Codex 新对话 UI 操作（真实版本、实际菜单/快捷功能及后置界面，不猜快捷键）。优先现有已授权本机操作能力。

原官方 Remote/Voice、CLI/SDK/App Server 调研保留作替代/扩展参考，但不再作为本需求主链或前置阻塞。无必要不引入。S0 需求纠偏→S0b 普通 Codex 输入兼容性及新对话技术尖峰→S1 三类固定动作→S2 新对话最小动作（通过后即可满足核心需求）；远程提交另行可选，非本轮必做。任何生产修改须按已确认范围另行执行。

## 7. 评审及验收

[决策与旧研究证据](research/voice-command-ai-bridge/DECISION.zh-CN.md)；[六张纠正业务图](research/voice-command-ai-bridge/FLOWS.zh-CN.md)；[验收与角色自评](research/voice-command-ai-bridge/ACCEPTANCE.zh-CN.md)；[现有桌面交互预览](../prototype-preview/desktop-receiver-preview.html)。本轮设计目标≥95，旧错误模型的浏览器通过不代表本方案通过。普通逐段真实输入、顺序、盲反馈及新对话真实运行未验证；不得以设计评分代替独立专家/实测。关键误触、越权、误投、重复副作用、丢稿、伪成功一票否决。
