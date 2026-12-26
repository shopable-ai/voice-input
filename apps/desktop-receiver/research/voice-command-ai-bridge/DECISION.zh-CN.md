# Voice Input R3.2.1 · 纠偏决策与保留的历史证据

任务 VOICE-INPUT-R3.2-VOICE-COMMAND-AI-BRIDGE｜2026-12-04｜S0 候选设计，非生产实现。
当前裁决：Codex 是普通输入目标，逐段发送不变；只补固定快捷指令，独立 AI 草稿/整稿投递方案已撤销。下列 §1–4 保留上一轮真实静态/外部资料证据，不能外推为本轮实测。

## 1. 审计基线与证据强度

Voice Input main = 91f0535ef753c5a18b4020399e7cccdf83caf448，与接续提交一致。OpenDesk master = 800be8fed77aba2dc69bf0850f7b8a942ff3d189。通过 GitHub 核对路径与源码，不运行生产代码。主 PRD、接收器 PRD、专项 PRD、历史功能与历史源码 MD、两个 HTML、native_input.go、actions.go/test、NEXT、盲反馈 PRD 均已取得并核对与专项相关片段（大型 HTML/PRD 非逐行全审）。旧 aiphone-legacy/main.py/config.txt 与 aiphone/main.py 已取得并参照原已归档源码。历史文档不是重新实测。正式管理页 manage.html 实际为六位匹配码、输入目标、授权手机；旧桌面 HTML 仍是早期 QR/审批模拟及收件箱，不代表生产 UI。本轮只在该 HTML 管理窗口增量添加入口，将配对模拟说明校正为六位码，不重做页面或生产管理页。手机 HTML 保持不变。

证据等级：D=官方文档；S=静态源码；H=仓库已有历史实测（不外推）；M=本轮模拟；R=本轮真实设备。Mac96 只读窗口查询尝试返回 MCP SSE probe 429，未获得窗口或版本，未执行任何桌面操作。R 全部 NOT_RUN/BLOCKED。OpenDesk targets.js 注释记录 Codex 26.1023，仅历史适配基线，不是当前安装版本。

## 2. 历史映射与缺口

| 历史规则/代码 | 新版复用点 | 差量 |
|---|---|---|
| 百度、谷歌、哔哩哔哩、淘宝四种搜索 | actions.go PlanAction search，url.Values.Encode；旧 config 精确模板见 LEGACY-VOICE-COMMAND-SOURCE | 本机审批模板、HTTPS host、启停、按手机授权、参数界限、系统打开与诚实回执 |
| 打开讯飞语记、QQ、语音文档（Typora） | PlanAction open_application | 用户本机选择实际应用、签名/包身份核对，旧 Windows 路径不可直接部署 |
| 打开麦克风手机版、电脑版、APP 三个目录 | PlanAction open_directory | 用户选择并固定本机目录、canonical 路径及符号链接变化校验 |
| Python regex 前缀、lstrip、webbrowser.open | 复用规则业务语义，不复用代码 | 精确字面边界、显式意图、原文保持、无任意命令，拒绝盲目 open ok |
| TextHelper append/replace/doEnter | 现有普通文本 v1/native_input、VS Code 条件撤销 | 旧全局按键禁止迁移；Enter 不等于提交 |
| AI 新建/继续/提交 | 无历史能力；OpenDesk 有草稿能力 | 仅真实缺口新增适配 |

actions.go 仅局部 PlanAction：验证 locallyApproved、ExplicitUserIntent、UUID/设备/epoch、查询长度和 NUL；拒重复 ID、任意远程目录参数、非 HTTPS；没有前缀匹配、规则版本/启停/授权持久化、真实 launcher/HTTP 路由、持久动作账本。actions_test.go TestActionPlanFakeOnly 只是代码中模拟断言（本轮未运行 Go）。native_input.go 已有本机两步 binding + epoch/权限及 insertProved/insertUncertain，只有插入，不创建/提交 Codex。NEXT 现有手机/Mac 基础链路优先，不重派。

## 3. 官方能力证据（2026-12-04 查询）

- D1 [Remote connections](https://learn.chatgpt.com/docs/remote-connections)：同账号/工作区、可信配对，选择主机、项目、启动/继续、查看任务、审批；Mac/Windows host，iOS/Android，取决于 rollout。不能推导第三方 app 可直接调用 Remote。
- D2 [Changelog](https://learn.chatgpt.com/docs/changelog)：Codex Remote GA 26.623，QR 一对一认证；不等于本机版本。
- D3 [官方 Remote 工程指南 2026-06-23](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)：项目、branch/worktree、Queue vs Steer、任务控制。默认 Queue；不默认接管正在执行的 turn。
- D4 [ChatGPT Work and Codex](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)：桌面支持 Voice 启动与协调任务；手机 Remote 不同于 cloud/桌面 Live；Android 具体语音/听写与多段草稿需真机核对。
- D5 [CLI reference](https://developers.openai.com/codex/cli/reference)：exec、resume SESSION_ID、stdin 提示词等；CLI 自身任务可验证，不自动等于桌面任务。不得把语音拼接 shell，不使用 --last 或自动提高权限。
- D6 [SDK](https://learn.chatgpt.com/docs/codex-sdk)：start/run、resumeThread、持久 thread ID。仅程序化线程，桌面可见性不明。
- D7 [App Server](https://learn.chatgpt.com/docs/app-server)：initialize、thread/start/list/resume/read、turn/start、事件/状态、审批；本机 stdio、版本化协议，固定 cwd/权限与明确 ID。独立 app-server 进程是否共享桌面会话索引、历史和当前进程，须实测。禁止暴露 app-server 到 LAN、公网，禁止写私有 SQLite/伪造 desktop 记录/复制登录凭据。
- D8 [Codex as a platform 2026-08-19](https://developers.openai.com/blog/codex-as-a-platform)：CLI、SDK、App Server 分层选型，不建新 harness。官方 URL 路由/第三方分享扩展接口未证实，不假设 codex:// 或私有快捷键。

## 4. OpenDesk 复用审计

固定基线 [OpenDesk](https://github.com/shopable-ai/opendesk/tree/800be8fed77aba2dc69bf0850f7b8a942ff3d189)。
- apps/codex-prompt-shortcuts/targets.js：com.openai.codex 历史 profile、AXTextArea、深度 64、PID/窗口校验。实际新版本名称可能不同。
- insert.js：discoverRuntimeEditor/createPasteInserter、焦点/目标、readback/caret、IME、原草稿检查、Shift+Enter soft break；明确不发送普通 Enter。复用逻辑与既有本机调用边界；不是已暴露的 Codex task API。
- AUTOMATION.zh-CN.md：app automation list/grant/call/revoke，instance ref + expectedPackagePath，scopes 和持久回执；现有 prompts.* 仅词库管理，不能当任务接口。
- apps/voice-input-receiver/voice-buffer.js、buffer-automation.js、controlled-draft.js、CROSS-APP-VOICE-BUFFER-R2.zh-CN.md；快捷栏 voice-buffer-client.js。现有 status/copy 范围为本机授权、session/revision、用户点击复制、不消费、不自动发送；历史 R2.1 记录 Mac loopback/clipboard/TextEdit 等实测，不证明真实手机或 Codex 提交。可复用接口设计/原文恢复和测试，不引入第二个生产 receiver 或复制凭据。
- HOST-CAPABILITY-DESIGN.zh-CN.md：独立 App Mode 与 Go 接收器曾作对照，不要求本专项迁移宿主。Go 保持正式；若已装 OpenDesk 且可提供窄本机 adapter，才使用 scoped IPC；否则 Go 原生 AX 插入候选。两者择一执行 owner，绝不双发送。

## 5. 本轮用户纠偏（2026-12-04）

主 PRD §2/§4.1/§6.1 与 ASR-STATE-MACHINE 已明确有效松手后单段确认、final/修复、唯一 outbox 与按序自动投递，不等待其他段。旧 aiphone-legacy/main.py L80–90 正是在收到单段时匹配配置，而不是手机累计整份任务。native_input.go 仍为既有目标绑定/插入。上轮独立 AI 草稿、选择项目后多段累计、冻结全稿再发送、依赖任务 API 的推理与这些合同冲突，用户明确指出；撤销，不进入实施。历史版本：[R3.2 旧版完整历史快照](https://github.com/shopable-ai/voice-input/tree/de96d0ef1a32d2e3ac2cd1bd8b53c929509e418e/apps/desktop-receiver/research/voice-command-ai-bridge/)。

| 场景 | 最小操作 |
|---|---|
| 已绑定 Codex 输入框 | 每次说话松手，原流程自动投递本段 |
| 打开 Codex | 同一录音入口说保留指令，走固定 open_application |
| 新对话 | 同一入口说保留指令，验证现有窗口、草稿与新输入界面；不提交 |
| 继续对话 | 在 Codex 选择并验证现有目标，继续普通段 |
| 提交任务 | 使用 Codex 自己的提交功能；远程 submit 不纳入第一版 |

## 6. 方案比较（内部设计自评，非独立认证）

| 候选 | 结论 |
|---|---|
| 旧独立 AI 草稿/整稿发送 | 否决：改变原有输入语义，重复实现 Codex 草稿 |
| 普通逐段输入 + 固定快捷动作 | 推荐：仅差量，复用既有输入/动作合同 |
| 裸“打开 Codex”等前缀 | 否决：正常正文易误触 |
| 同一入口保留语法 + 独立确认（默认） | 推荐：不需每次进菜单、不抢手势；确认可候选语音或原结果提示 |
| 已本机明确授权的低风险保留语法一步执行 | 仅可选候选：必须实测误触，无法从相同字面区分意图；默认关 |

此前桌面管理单入口的低频配置设计可保留，手机不强制新增菜单入口。原官方 Remote/Voice、CLI、SDK、App Server 研究仅备用；没有真实缺口不推进协议适配。优先测试已绑定的 Codex 输入框能否复用当前接收器；只有最小新对话操作需要新验证。不得猜应用快捷键、自动执行任意按键或认为窗口焦点即授权。新对话先保护非空草稿，成功后原授权策略重新验证目标；动作未决时后续段保留在原 pending，不自动重定向。

## 7. 差量合同

保留原 ASR、Markdown、outbox、设备配对、native_input、条件撤销、声音震动。新增：本机规则配置及授权、受控规则投影、单段特殊语法候选及明确确认、PlanAction 二次校验、固定 launcher、持久动作回执、可验证的新对话操作及绑定交接。动作与文本保持独立意图，但复用同一可信连接及顺序/互斥约束；正文 v1 永不执行。仅必要差量，无独立 AI 草稿、额外任务管理器、任务 API 前置、自动 submit 或自动重绑。详见专项 PRD 及验收。
