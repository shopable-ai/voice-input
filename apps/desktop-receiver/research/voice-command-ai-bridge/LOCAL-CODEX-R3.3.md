# Voice Input R3.3 — 本地 Codex 测试、剩余实现与验收唯一入口

任务：VOICE-INPUT-R3.3-VOICE-COMMAND-IMPLEMENTATION
正式仓库：shopable-ai/voice-input；唯一分支 main。
网页端审计基线 e70cf8cbb27493815ed0e4883b5a666a8ceed153。执行时核对最新 main 和本文件的实际提交，勿覆盖并行工作。

## 0. 原始目标与门禁

手机按住、说话、拖动、松手，每个有效确认段按原 ASR final/修复/Markdown/outbox 合同自动送到起录锁定的已配对电脑；已绑定且焦点正确的 Codex 文本框是普通输入目标。十段独立顺序投递，不等待整稿、不自动提交 Codex 任务。恢复旧四搜索/三应用/三目录及固定 Codex 新对话操作。快捷指令使用同一入口、原始 final 严格字面候选、独立确认和本机授权。默认关闭预授权一步直达。

禁止新任务草稿、Codex 专用模式、第二接收器/常驻服务、任意远程 shell/按键/路径/URL、CLI/SDK/App Server 前置、全局盲粘贴、静默改投/补发。真实未确认的副作用必须 UNKNOWN；任何误触、越权、误投、丢稿、重复副作用或伪成功一票否决。

## 1. 网页端 R3.3 实际差量与边界（以代码及 CI 为准）

- actions.go：提取纯 actionTarget，复用原 PlanAction 校验和 URL 参数编码；非授权 dry-run 与授权规划明确分开。
- voice_commands.go：在已有私有 state.json 原子持久化快照内新增规则配置、配置 revision 乐观并发控制、四搜索及六个历史名称占位、两个 Codex 名称候选；全部默认停用，无历史 Windows 路径自动迁移。只允许固定 HTTPS 和本机绝对规范路径的配置候选，不验证实际存在或 app 身份；新对话禁止启用/授权。
- 确定性保留语法目前只接受「电脑指令，」全角逗号；搜索在固定短语后切片并编码参数，固定动作精确匹配（允许结尾单个中文句号）。不做 regex 用户规则、LLM 识别或自动执行。短语重叠/重复 ID 拒绝。此语法仍需真实语音误触和易用性验收。
- 本机管理 /manage/commands 在现有 Host/Origin、管理 bearer、互斥和持久快照保护内，支持 CRUD、启停、单条规则单配对代 grant/revoke、冲突检查和 dry-run。修改规则撤销授权，撤销配对代使其 grant 不再有效；不改变配对码窗口。manage.html 只加折叠入口，目标为本机手填固定路径（非原生选择器），dry-run 明示无实际动作。
- planVoiceCommand 是内部尚未接线的受控规划候选，验证原文匹配、独立确认布尔值、启停、有效 peer/epoch、配置 revision 与 PlanAction。布尔值不是可由远程请求提供的安全授权凭证；不得直接把它暴露到 LAN。尚未实现手机规则投影、实际确认绑定、共享动作/文字 lane、动作执行 ledger、可信 launcher、新对话适配或盲反馈接线。
- 原 LAN /v1/voice-input/segments 和 native_input.go 未改：任何文字（即使字面等于保留语法）仍是普通文字；无 LAN action 路由，没有远程动作副作用。R3.3 不能称生产功能完成。
- 新测试 voice_commands_test.go：10 历史模板、授权/改版/重启/撤权、CRUD/冲突、不安全目标、无 LAN 动作、十段 controlled editor 文本与重复 ID。process_smoke.py 额外验证实际接收器本机配置 API 和拒绝远程动作。manage-command-smoke.py 是待运行的真实浏览器+隔离接收器管理页脚本；preview-smoke.py 原 R3.2.1 原型保持。测试创建不等于通过；以 exact SHA 的运行日志为证据。
- 审计：正式 RN src/ComputerSettings.tsx 中查找电脑/配对码/保存并选用仍 disabled，controller.ts 原 final 到本地 store；原 NEXT 的 native TLS/pinning、持久 outbox、实际手机投递等基础缺口不是本专项可绕过的已完成工作。先检查本地并行成果，基础工作以各自 NEXT 为 owner。网页端未验证真实 Codex 版本、项目、AX composer 或新对话能力。

## 2. 先执行本机回归，勿重复已写代码

1. 在正确工作区检查 git status、remote、分支与当前 main；安全 fetch/fast-forward，不 reset/覆盖用户修改。阅读专项 PRD、LEGACY 源码、DECISION/FLOWS/ACCEPTANCE、原 ASR/盲反馈 PRD 以及两端 NEXT。核对本文件与实际代码/CI，已完成的差量不重做。
2. 从 apps/desktop-receiver 运行：
   - gofmt -l internal/receiver/actions.go internal/receiver/voice_commands.go internal/receiver/voice_commands_test.go（必要时 gofmt -w；原 receiver.go 仅最小修改，不全文件格式化）
   - go test -race -count=1 -v ./...
   - go vet ./...
   - go build -trimpath -o /tmp/voice-input-receiver ./cmd/desktop-receiver
   - python3 tests/process_smoke.py /tmp/voice-input-receiver
   - python3 research/voice-command-ai-bridge/manage-command-smoke.py /tmp/voice-input-receiver
   - python3 research/voice-command-ai-bridge/preview-smoke.py
   两个浏览器脚本需本机 Playwright + Chromium，可设置 CHROMIUM_PATH；检查 360/768/1440、键盘/读屏、管理与配对原功能、配置持久化、错误显示、未授权和刷新冲突。浏览器仅受控 UI 证据。
3. 运行原 workflow 的 VS Code core/真实宿主、旧 outbox tests；正式 mobile 只跑既有 npm test/typecheck/verify:legacy 等入口，核查 native build。仅修复本专项回归及与 owner 协调的真缺口，不重做基础系统。

## 3. 真实手机与 Codex 普通输入（先验）

使用用户实际批准的手机、电脑及无害临时项目，记录 OS/Codex 版本、app bundle/进程、真实项目与窗口身份，先核实普通链路的真实状态。若未接通，按原 NEXT 完成基础门禁或明确 BLOCKED，禁止用假发送器代替手机。复用现有 native AX 两步绑定、selectedText 读写及读回，不盲注入焦点。先验证三段，再十段（至少两段 >=15s）独立松手、中文/英文/Markdown/Unicode、已有内容、普通换行不提交、失焦/锁屏/切窗、撤销/原文恢复、断线与重复。记录每段最终快照 ID/hash、接收/应用结果与脱敏截图；不输出私有正文、凭证或路径。只有证据表明通用 AX 不兼容，才从 OpenDesk codex-prompt-shortcuts/targets.js 与 insert.js、voice-input-receiver 复用最小差量。严禁创建第二执行 owner。

## 4. 尚未完成的动作执行差量（基础就绪后实施）

A. 手机：最小已授权规则投影仅含 ID/phrase/kind/revision/参数策略，不暴露本机路径或凭据。对未修复且完整原始 final 匹配，先于 AI 修复；保留原始快照和原段 ID/hash/目标代。只有明确确认、绑定候选及版本才能生成独立动作意图，提供按原文输入/取消/失败保留；确认方式需真机验证。正文无额外网络/LLM/步骤。无真实 lane 时保持关闭。
B. 接收器：在现有可信 TLS/设备/epoch/scopes 下做窄动作入口，服务器二次匹配及规则 revision 校验。复用既有持久账本、每目标单 owner、冻结序列和操作 ID；同 ID 同内容返原回执，冲突拒绝；命令前文本完成，候选未决/UNKNOWN/换绑未证时后续段保留原 pending。执行前持久 UNKNOWN，崩溃后查询/人工解决而非再执行。不能把现有 text receipt 伪造成 action success。
C. 三类实际 launcher：先核实本机系统和 OpenDesk 可复用的已授权固定动作；本机选择 canonical 真实目标、检查 symlink/身份及变化（应用 bundle/签名等），不接受远程任意参数；搜索严格编码为固定 HTTPS 模板。操作系统 launch 请求成功仅说明请求被接受，无法证明应用/网页/目录实际就绪则 UNKNOWN。用无害本机目标实测。先前三类，后新对话。
D. 新对话：核实当前真实 Codex 窗口、项目和空草稿，非空/歧义/失焦默认拒绝并保留。核实当前可用菜单或官方可验证固定动作，禁止猜快捷键。执行后真实新输入框及上下文读回、验证原绑定策略；未就绪不写后续段；必要时人工按原机制重新绑定。未证实默认禁用。无自动任务提交。
E. 反馈及可靠性：原反馈事件分开文字 APPLIED、动作已证实、拒绝/失败、UNKNOWN；录音/HTTP ACK/应用启动不等于任务完成。验证两手机/两电脑、掉线/重启、授权撤销、并行 ASR、动作夹在两段文字中、非空草稿、UNKNOWN 不能重试、真实操作后截图及结果。保留普通段的撤销/格式/自动投递。
F. 以 ACCEPTANCE.zh-CN.md VC01–VC18 与原 BF/ASR/DR 门禁逐条核实。左右手各 >=30 次口令/普通语音，误触/误投/重复/丢稿 0；区分实际使用和 fixture，记录真实 P95/CPU/RSS 与普通路径零额外网络。缺权限/设备/可信 API 明确 BLOCKED，不能模拟成 PASS。

## 5. 收尾

按真实证据分别给产品、交互、桌面架构、AI Native、安全、可靠性、测试七角色的内部评分（等权算术平均）；与独立评审、代码/CI、实机分开。各设计/代码/综合目标 >=95 是门禁，不是保底分。任何硬否决项未解决不得开放生产动作。保存实际测试、失败/修复、未运行、设备版本、截图和证据路径；直接提交 main（不强推、无并行覆盖），核对最终 SHA/远端内容/exact CI。保留两端 NEXT 优先级，本文件为本专项唯一入口。

## 6. 网页端实际 CI 证据与差量评审（2026-12-04）

- 代码提交 d2dfa396e72b2414fc2b30fae3ce6277019bd776，直接基于 e70cf8cbb27493815ed0e4883b5a666a8ceed153；[run 47319480519](https://github.com/shopable-ai/voice-input/actions/runs/47319480519) 两个作业成功。candidate 144994952300 日志确认 go test -race、go vet、Go 构建、真实独立进程 TLS/配置/授权/dry-run/无 LAN 动作路由、四组 VS Code 核心及九组旧 SQLite outbox PASS。新增 TestVoiceCommandHistoricalTemplates、TestVoiceCommandLocalManagementAndOrdinaryDelivery、TestVoiceCommandConfigInvalidAndCRUD 全部 PASS；十段受控文稿实际追加且重复 ID 无重复；配对撤销和重启配置测试通过。real-editor-linux 144994952618 的真实 Linux VS Code 文档三段、Unicode/Markdown、重复 ID、条件撤销、手工编辑冲突通过。不是手机或 Codex 的实际证据。
- 浏览器 CI 新增 660246ac10b5eb25907a988502079848ed0d73d9。首次 run 47319951633 的 browser-management 144996577689 在安装阶段失败：Playwright 1.51 不支持 ubuntu-latest 此时的 26.04；两套浏览器测试均未运行。未将该次失败当代码用例失败。修复专用浏览器 runner 为 ubuntu-24.04，不改其余作业。
- **最终工程及工作流验证提交 0b0ac61e3b963eac81d72e50b9d3dd8ef39545d7**：[run 47320158608](https://github.com/shopable-ai/voice-input/actions/runs/47320158608) completed SUCCESS，三个作业均成功。candidate [144997293221](https://github.com/shopable-ai/voice-input/actions/runs/47320158608/job/144997293221)，real-editor-linux [144997293656](https://github.com/shopable-ai/voice-input/actions/runs/47320158608/job/144997293656)，browser-management [144997293842](https://github.com/shopable-ai/voice-input/actions/runs/47320158608/job/144997293842)。实际 Chromium 134.0.6998.35：正式管理页由独立 Go 进程提供，360/768/1440 px 均 PASS（读取规则、搜索 dry-run、无配对禁授权、Codex 新对话禁用、窄屏增删、无横向溢出、无 JS pageerror）；旧 R3.2.1 原型三个宽度也 PASS（模拟新对话、普通逐段、原文出口、草稿保护、UNKNOWN 禁重试）。无系统应用启动、实际手机 ASR、macOS AX、Codex、语音命令实际执行证据。
- GitHub 连接器已核实代码及文档 blob；本地沙箱无法 DNS 访问 GitHub git clone，未在本地容器执行完整 Go/Chromium 测试；以上为 GitHub Actions 实际执行日志，不是模拟。新增 Go 文件尚未独立 gofmt 复核；本机先检查格式。OpenDesk master 仍为 800be8fed77aba2dc69bf0850f7b8a942ff3d189；复核 targets.js 的历史 Codex bundle/AXTextArea/深度策略、insert.js 的身份及读回，以及 voiceBuffer scope；仅作为后续通用 AX 不兼容时的最小复用参考，不新增第二输入 owner。
- 反方审查：原文字入口及 ASR/手势/手机代码未改；不将规则授权当独立操作确认，不把启动请求当成功，不将测试替身当真实设备。三类历史动作仍无 native launcher/共享动作账本/真实派发；保留语法目前通过 v1 正文接口发送仍是普通文字；正式手机规则投影、确认与同 lane 分流、新对话受控适配均未完成。生产动作必须保持关闭，R3.3 不能宣称完成。目标选择暂为本机绝对路径手填、单规则单配对代、固定全角逗号前缀，均为本轮最小候选裁决，待本机评估。
- R3.2.1 历史设计角色自评 96.43（非独立专家）。本轮整体验收准备度内部估分（不是独立专家认证/通过率）：产品78（真实动作未接通）、交互84（正式管理已测、手机确认未接线）、桌面架构87（原状态复用、共享动作 lane 缺口）、AI Native97（Codex 本身负责草稿/任务）、安全92（远程执行关闭、真实 launcher 权限/身份待证）、可靠性83（配置与文本实测通过、动作 UNKNOWN/顺序未接线）、测试91（CI/浏览器/真实 VS Code 已证，Mac/手机/Codex 未证）；612/7=87.43。已交付代码子范围内部估分93，尚缺 gofmt/真实动作实现和独立评审，不满足全量工程 >=95 门禁。
- 本节为证据记录，不更改测试通过的工程文件。证据提交采用 [skip ci]，不把文档提交本身宣称为新的 CI 运行。继续按 §2–5，只做实际剩余差量。

## 7. 本机执行检查点（2026-12-05，整体验收未通过）

- 确认远端起始 main df1c0f68567051b695e313b47987024533c3fa3c，保留并行工作树及两份 NEXT。并行候选已有原生配对和聚焦终稿投递，正式 main 手机仍未接线。终稿到 outbox 的持久交接、前序未决时的顺序，以及换绑时的目标身份仍有未解决风险。
- 本机修复快捷配置超出共享快照容量导致普通投递停写的问题，并补充回归。专项 Go 格式、race/vet/build、独立进程、Chromium 两套三宽度、VS Code 核心、旧 outbox 及正式手机逻辑与类型检查通过。
- 本机未识别到 USB Pixel 5。确认实际安装的 Codex 版本和可见窗口，尚无真实手机到 Codex 读回或新对话后置证据。P0 未闭环，三类历史动作和 Codex 新对话未接线，生产动作继续关闭。保留原十段独立自动投递和用户自行提交 Codex 的任务合同。
- [本次执行证据、风险和分项评审](LOCAL-ACCEPTANCE-2026-12-05.zh-CN.md) · [脱敏回归日志](LOCAL-REGRESSION-2026-12-05.txt)

## 8. Mac24Dev USB Pixel 5 补测（P0 未通过）

- Pixel 5 实际接在 Mac24Dev，Android 13，USB ADB 已授权。§7 的 USB 枚举来自 Mac96。Mac24Dev 的实际 Codex 为 com.openai.codex 26.1120.50957（30866），本次输入目标使用有现成配对的 Mac4g Codex 26.727.51351。
- 在 Mac4g 的独立验收项目上，经 Pixel 5 实体麦克风和实际 ASR 完成一次 6.7 秒按住松手。录音中接收器新增 0 笔。松手后同一投递在接收器和手机账本均为 UNKNOWN / UNCERTAIN，Codex 正文及光标保持原值，手机原文和 BLOCKED 出站记录均有 SQLite 读回。未重放该操作。
- 已观察到现有兼容性缺口。并行 Codex 候选使用整框 AXValue，旧写法和该候选已有同条件对照，仍需解决并发编辑覆盖风险，再经可追溯的候选 APK 和唯一接收器复验。同一配对上的未知投递需要查询或人工确认。三类固定动作、Codex 新对话和十段实机通过证据仍待取得。
- [实机环境、结果及后续门禁](LOCAL-PIXEL-CODEX-PILOT-2026-12-05.zh-CN.md) · [脱敏回执和输入框读回](LOCAL-PIXEL-CODEX-PILOT-2026-12-05.json) · [Codex 输入框实窗裁图](LOCAL-PIXEL-CODEX-PILOT-2026-12-05.png)

## 9. P0 防止延迟段写入替换的 AX 绑定

- 现有两步本地授权确认后，已认证的健康检查可向同一配对返回就绪的 AX 绑定 ID。持久 outbox 支持将起录时取得的 ID 随原文本、目标、序号写入同一条记录。绑定已更换或消失时，接收器持久记为确认未写入，回执可按原 ID 查询及去重。发件箱保留原文，收到确认未写入回执后允许新记录继续。手机核心要求成功回执证明相同的 AX 绑定和原文范围。
- 本机通过 Go race/vet/build、真实接收器进程、VS Code 核心 4/4、磁盘 SQLite outbox 10/10、Chromium 正式管理页及 R3.2.1 原型各 360/768/1440。新增 Go 回归覆盖换绑、重启、原回执查询、空 ID 和新目标独立投递。新增 SQLite 回归覆盖重启时保留绑定 ID、拒绝更改目标及拒绝不吻合的成功回执。
- 这一步验证接收器与共享 outbox。正式手机还需在起录时获取并消费绑定 ID；省略字段的旧 v1 客户端沿用既有行为。现有 Pixel 到 Codex 的 UNKNOWN 记录、通用 AX 写入兼容性、当前 APK 逐段实机以及真实快捷动作仍待验收。两份基础 NEXT 由原工作包维护。 [本轮脱敏回归摘要](LOCAL-AX-BINDING-REGRESSION.txt)
- AX 差量提交 `256481293f501d3877a8d90bf72f8bcd4f34d70e` 的接收器、真实 Linux VS Code 和 Chromium CI 均成功。并行移动 CI 的 Android job 在构建前被 Expo 兼容检查拦截，要求 Expo、Metro Runtime 和 File System 分别更新到 `58.1.1`、`58.0.18`、`58.0.16`。依照检查要求更新三项补丁版本及 lockfile。Node 22 上重新安装后，Expo 检查、手机 TypeScript、手机逻辑和旧链路回归均通过，实际 APK 构建和实机使用另见后续证据。 [接收器 CI](https://github.com/shopable-ai/voice-input/actions/runs/47380822952) · [触发依赖修复的 Android job](https://github.com/shopable-ai/voice-input/actions/runs/47380823035/job/145208142206)

## 10. Pixel 5「配置电脑」状态诊断（2026-12-05）

- `192.168.28.244:50189` 是 Mac96 OpenDesk 的历史配对端口，当前已关闭。同一接收器的重启验证实例在 `56973` 通过 TLS 1.3、原 SPKI 钉扎及 UUID 核对，服务只提供配对。手机旧文案将这种能力缺失误报为暂停或接收开关关闭。
- 当前 Pixel 前台仍是隔离 APK，实窗所选 Mac4g 的原文字接收器在线。既有 UNKNOWN 仍提示保留原投递。隔离的状态差量及主机回归已验证，正式 main 需要手机基础接入，候选 APK 已构建，未覆盖现有安装。真实 Codex 投递仍待通过。 [状态诊断、版本及回归](LOCAL-COMPUTER-STATUS-2026-12-05.zh-CN.md) · [Pixel 裁图](LOCAL-COMPUTER-STATUS-2026-12-05.png)

## 11. 防止已接收但尚未应用的前序段被越过（2026-12-05）

- 持久出站账本现在要求涉及已绑定 AX 目标的投递在前序 `RECEIVED` 仍无写入或拒绝证明时保留待发。同一电脑换配对也要等待，其他电脑的投递可独立进行。按原 ID 查询仍使用 GET。两条旧 v1 投递之间继续支持异步接收。
- 正式共享 outbox 的实盘 SQLite 回归 11/11。新增用例覆盖已绑定与旧记录两种先后顺序、重启、同一电脑换配对、独立电脑及确认未写入后原内容继续。用同一测试替换旧实现可复现失败。隔离手机候选的独立直写协议另验证 13/13 个 dispatch 用例、12/12 个旧 outbox 用例和 TypeScript。丢 POST 回执、UNKNOWN 和 RECEIVED 均阻挡后段，查询从未发出的 PENDING 记录不会把它改成 UNKNOWN。该候选使用每笔 invocationId，仍待与正式手机和桌面合同协调。
- 正式 Android 与 iOS 构建见 [移动 CI](https://github.com/shopable-ai/voice-input/actions/runs/47381803123)。旧的同包名状态候选与 Pixel 正式安装签名不同，保留现有安装、配对和数据。 [同包名 APK 签名核对](LOCAL-PIXEL-APK-SIGNING-CHECK.txt)
- 正式手机的起录绑定、原始 final 与 outbox 的持久交接仍在 P0。现有真实第 7 笔 UNKNOWN 保留，合规的 Codex 写入、新对话及三类历史真实动作仍待证；生产快捷动作保持关闭。

## 12. 独立手机候选的真实发现（2026-12-05）

- 仅切换 Android 包名的状态候选已通过 ARM64 release 构建、签名验证及 USB 侧装。Pixel 5 冷启动后从「设置 → 电脑连接 → 查找电脑」，真实发现 Mac96 和 Mac4g。保留正式 APK 和之前的验收包。两条扫描结果仍需分别验配对、能力识别及选择可写目标。 [版本和实测](LOCAL-PIXEL-SIDECAR-DISCOVERY-2026-12-05.zh-CN.md) · [脱敏实窗](LOCAL-PIXEL-SIDECAR-DISCOVERY-2026-12-05.png)

## 13. 独立评审与接收箱回执修正（2026-12-05）

- 独立代码复核确认旧 v1 ACK 行为、已绑定目标的顺序、原 ID GET 及不同电脑独立派发。复核同时发现旧版接收箱的 RECEIVED 可能与外部编辑器等待写入无法区分。接收器现在仅在持久账本证明该段只进入接收箱时返回 `copyOnly: true`。手机账本可用原配对、原 ID 和不变的 receiptId/revision 查询补齐此属性，后序可以继续。复制收件回执依然是 RECEIVED，只报告接收。实盘 SQLite 12/12，Go race/vet/build 和独立接收器进程通过。
- 独立评审保留一项阻断。同一设备重配会撤销旧 epoch，正常 GET 只能读取当前授权代。旧代在完成写入或拒绝前即被撤销时，新代无法核实原投递结果。安全拦截继续生效。正式手机还需在重配前提供原 ID 核对，并在旧凭据已经失效时提供受保护、可审计的人工处置。隔离候选也还需把未尝试的 PENDING 记录接到实际恢复入口。禁止重新发送 UNKNOWN 或解锁生产动作。

## 14. Pixel 5 的真实配对与目标恢复（2026-12-05）

- 在 Mac24Dev 的 USB Pixel 5 上，独立状态候选使用现有 Mac4g 直写接收器及新签发六位码完成配对。手机设置显示在线，接收器登记新增一个配对。手机冷启动恢复已选择的同一电脑。历史 Mac96 端口仍未恢复。 [配对与目标恢复实测](LOCAL-PIXEL-SIDECAR-PAIRING-2026-12-05.zh-CN.md) · [脱敏实窗](LOCAL-PIXEL-SIDECAR-PAIRING-2026-12-05.png)

- 候选包的语音服务仍需独立配置。未用该包录音或发送，旧 `UNKNOWN` 保留。正式手机持久交接和 Codex 写入、新对话、历史动作仍待验。
