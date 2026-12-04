# Voice Input R3.2 · 产品与技术决策 / 证据记录

任务 VOICE-INPUT-R3.2-VOICE-COMMAND-AI-BRIDGE｜2026-12-04｜S0 候选设计，非生产实现。
原始目标：手机统一输入普通文字、确定性快捷指令与 AI 长任务，复杂操作交给现有 AI；不建 Agent、调度器或任意远控，不破坏旧手势/正文。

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

## 5. 真实场景与最小操作单元

| 场景 | 用户动作 | 系统事实 |
|---|---|---|
| 普通口述 | 按住说话，拖动/松手 | 原段流程；即使正文为“打开 Codex”仍只输入 |
| 预设应用/目录 | 更多→快捷指令→选择规则；明确选择后执行（单一已授权规则可点击启动） | 本机固定目标；不需要 LLM |
| 搜索 | 选规则后说查询，松手；确认预览若识别不确定 | 只编码关键词，禁止语音提供任意 URL |
| 通用语音前缀 | 更多→说指令→口述“谷歌搜索 …”→确认匹配 | 字面前缀只在一次性控制录入匹配，ASR final 原始结果；歧义拒绝；保留原文 |
| Codex 新任务 | 选择电脑+项目预设→多段说话→确认提交 | 一份独立草稿、多段顺序修复、一份冻结快照；未提交零启动 |
| 继续任务 | 选择已验证 thread ID→补充→明确提交 | 默认 Queue；若不能证明身份或任务忙且策略不支持，则阻止 |
| 失败/未知 | 听到结果信号，查看原目标与待处理 | 拒绝保留原文；未知不重试、不改投；人工/可信查询恢复 |

不依赖 LLM 推断动作、目标或是否提交。前缀严格字面（NFC/空白与限定末尾标点规范化，不做模糊/同音/AI 修复；中文有参模板允许词后空格或明确分隔，任意字面相连规则先声明语法；无参只接受整句）。同一目标内拒绝重复/互为前缀或规范化冲突，拒绝保留控制词；可用 UI 明选固定规则代替语音解析。规则选择或确认是有意控制，而不是普通段。多段草稿与普通 v1 outbox 独立，仍复用单段处理。用户可撤销草稿最近段，提交前冻结；已提交不撤销为“未发送”。草稿不自动改投。

## 6. 方案比较（设计自评，非独立专家）

桌面配置等权：配置效率/日常效率/简洁/安全/维护。
| 方案 | 五维 | 均分 | 裁决 |
|---|---|---:|---|
| A 管理窗口一个入口，按需弹层 | 96/97/98/96/96 | 96.6 | 推荐 |
| B 独立设置子页面 | 95/95/93/96/94 | 94.6 | 规则很多才考虑 |
| C 配置文件为主 | 82/97/99/89/85 | 90.4 | 仅导入/导出后续可选 |
| D 配对码窗口配置 | 87/91/78/85/85 | 85.2 | 责任混淆，排除 |

触发：裸前缀 低摩擦但误触硬否决；新增手势 可能破坏八方向/撤销，排除；已有更多菜单显式控制一次→按需确认 推荐；固定规则直选不需二次匹配（有参只输入参数）。仅在真实操作研究证明额外成本过高后再设计盲操作入口，不预占手势。
技术路线：官方 Remote/Voice 先实测（原生任务路径最短）；用户仍需统一输入时优先 OpenDesk/Go 已验证草稿；正式协议 App Server 小尖峰争取真实 thread+turn 回执；若证明桌面可见性且审批可用，采用协议替代不稳定 UI 提交；否则保留草稿+用户在官方 Codex 提交。CLI/SDK 只作独立运行可选，不把它伪称桌面任务；不自建 Agent。最小发布固定动作优先，Codex 草稿只补缺口；S3 自动提交继续需要额外门禁。

## 7. 最小配置与协议合同（设计）

本机规则 actionId, phrase, kind, targetRef, parameterPolicy, enabled, revision, allowedPeerEpochs。应用/目录本机选择；新建/继续的项目及 thread 从实际可验证来源手动选定。配对后仅同步经过授权的 actionId、显示名、短语/参数类型、revision；不传绝对路径、凭据、命令。默认关闭，授权与启用分离，更新后撤销旧规则版本 grant，设备暂停/撤权/锁屏/应用替换/路径变更拒绝。搜索 host 与参数本机审批、长度限制、编码；本机测试默认 dry-run。配置保存和动作执行分离；日志仅 ID、原因、耗时和 hash，不记正文、密钥、完整 URL。

操作封装 operationId、deviceId、pairingEpoch、actionId/ruleRevision、显式 intent、draftId/revision/hash、必要时固定 project/thread。认证后持久记账、同 ID 同内容只返回原 receipt，冲突拒绝。最终提交前冻结并回读原目标、快照与授权，单 owner 单飞；持久 DISPATCHING/UNKNOWN 后只发一次，查询身份/回执后才定结果。已接收不是已打开；系统 launcher 返回不证明 UI 可用，应用需观察正确进程/窗口，目录需目标证据，搜索若只能证明交给浏览器则只说“已交给浏览器”，不能保证结果加载。未开始可明确拒绝并保稿；可能发生副作用超时为 UNKNOWN，禁止盲重试。不得自动接续另一台设备。

盲反馈继承 R2.5：采集成功、识别结果、草稿保存、动作最终结果分别触发；不将 ACK、松手、模拟成功作为真实成功。复用现有 success/failure/unknown 区分，必要时独立短语播报动作及目标；不朗读正文、不增加十种震动。状态及回执查询可读屏；关闭两个通道明确盲操作受限。实际声/震辨识测试为硬门禁。
