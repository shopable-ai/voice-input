# GOAL：Voice Input R2.1-A2-DEV-B — 手机真实投递与剩余产品闭环

## 2026-12-02 执行更新

本机 `apps/desktop-receiver` 继续使用独立 Go 进程。当前任务只覆盖该目录。mac96 的 OpenDesk 脚本应用、旧 `apps/desktop` 和正式手机工作包各自独立。当前配对交互改为局域网 6 位匹配码，无电脑逐次审批。数字匹配只建立可信身份与接收凭据，实际写入仍需明确绑定目标。当前仅私有 LAN，无公网配对入口。

桌面默认在后台运行，`-open-management` 按需打开本机管理页。macOS 用两步确认绑定具体窗口和文本框，关闭管理页后仍能连续写入。外部原生文本框与桌面 v1 协议的验收见 [tests/README.md](tests/README.md)。原有 VS Code 条件撤销保持独立，通用 AX 目标当前只支持插入。下一步以正式手机的实际发送接入和真机联调为主。

正式 React 和 USB Pixel 5 的 `电脑连接` 已有界面。下一工作包在手机应用内接通发现、手动地址、匹配协议、平台安全存储、持久 outbox 和最终文字投递，并用两台物理电脑验证发现、失联、换 IP 后原身份重定位。不要把旧回环夹具或 mac96 OpenDesk 的本机桥接视为正式手机通道。下方标为“未实现 / 未验”的旧行保留为历史背景，当前实测以 [tests/README.md](tests/README.md) 末节为准。

> **手机开发职责更新：** 新正式 RN 手机应用唯一执行入口 [apps/voice-input-mobile/NEXT.md](../voice-input-mobile/NEXT.md)。本页仅继续桌面端缺口（实际 Mac、编辑器修订/恢复、接收端发现及接口配合）；原 A2-DEV-B 的手机原生工程/UI/ASR adapter/outbox 集成已转交新目录，不在旧 apps/mobile 或本工作包重复实施。历史状态与测试证据保留。

正式仓库 shopable-ai/voice-input；唯一分支 main；正式桌面应用 apps/desktop-receiver/。
已实测代码基线 5dbb4aaff87f732cdd23b37e0fef6e457566c656；CI https://github.com/shopable-ai/voice-input/actions/runs/46688974115 。以最新 main 为准，保留并行修改。

## 原始目标（不得漂移）
手机负责真实语音识别、手势 Markdown、文字纠错、最终文本生成和可靠投递；独立轻量电脑接收器负责可信发现/配对及经本地明确授权的外部编辑器连续输入。支持全文、条件修订与撤销、断线恢复、防重复及不误投。一次配对及目标绑定后连续使用。独立 Go module、配置、进程和发布，不依赖电脑 ASR、Python、FunASR、PortAudio；旧 GameJoyPad Desktop、R1.22 交互、R1.24 ASR 主线及并行应用不得被覆盖。

## 已完成：不得重新实施
- A1 独立 Go 接收器、TLS1.3、配对/授权撤销、持久账本、序列、幂等、receipt、受控文稿及条件撤销、本机管理基础。既有历史 LF/LB/DR/ISO 需求和矩阵继续有效。
- 并行 72551994dc3fa783e6b5ef19f538a2912ef6c7a6：mobile receiverOutbox.js 持久 SQLite 发送核心；本轮 5dbb4aaff87f732cdd23b37e0fef6e457566c656 补 ACK 后 GET 刷新、lane 查询与串行、精确 UTF8 anchor/hash 校验，9 项真实磁盘测试含 SIGKILL。核心不是原生手机连接/ASR，不重复重建。
- 139ab877459f77b1ccafb8b06d291ee24a1cc803、038a5410974d74391e40628cb539a6fd026f8683：internal/receiver/external.go、adapters/vscode/ 正式外部候选，独立短期 scoped 本机凭据、明确文档租约、UNKNOWN 持久先行、一次性 attempt、实际读回证明、精确末段条件逆操作/操作幂等；默认关闭，需 -enable-vscode-candidate。
- 5b1abf03f76c8c7e2adb205ce4c7df144cbf746f：真实 VS Code 1.96.4 extension-host + 独立 Go HTTPS 进程 + pinned TLS 测试发送器。三段实际追加、中文/英文/Emoji/Markdown、同文异 ID、全文、重复请求、条件末段撤销、旧版本拒绝均通过。测试直接调用正式 adapter/core 与本机 scoped 路由，不是人工 command palette 或完整轮询交互测试，更不是真机手机。
- 最新代码 CI 两个 job 成功：14 Go 测试/race/vet/build，7 组独立进程测试，4 编辑器逻辑测试，9 outbox 测试，真实 VS Code 宿主通过。证据见 tests/README.md 最后一节。保留既有测试，不另建体系。

## 当前任务状态及剩余差量
| 功能 | 状态 | 责任/证据 |
|---|---|---|
| 独立 Linux Go 接收核心、配对/去重 | DONE（限定已测层） | internal/receiver、进程与 CI；Mac Keychain 仍 BLOCKED |
| 持久手机发送核心/查询 | DONE（限定核心） | apps/mobile/src/services/receiverOutbox.js；9 项实际磁盘测试 |
| 手机可安装、真实 ASR 最终文本→投递 | NOT_STARTED/PARTIAL | apps/mobile 仍缺 ios/android/Metro，语音入口未接通；下一工作包 |
| mDNS/历史电脑/原身份换 IP | NOT_STARTED | desktop + mobile native discovery，可信 pin/设备 ID 才可更新地址 |
| 真实外部编辑器追加/全文/条件撤销 | DONE（Linux 编辑 API 子门禁） | adapters/vscode/tests/real_editor.cjs；真实 Mac/手机/交互式绑定仍 BLOCKED/未验 |
| 外部条件修订 | NOT_STARTED | 扩展原 v1 operation、revision、精确范围/hash，不做任意远端编辑 API |
| UNKNOWN/未派发显式恢复 | PARTIAL | 持久阻断及复制基础已有；无完整 reconciliation/abandon/恢复列表；当前全局外部绑定保守阻断 |
| 外部原样文本/目标能力 | PARTIAL | 首版本地 LF 文件 EOF；含 CR 明确拒绝并保留原文；非任意光标/ChatGPT/通用 AX |
| 管理界面 | PARTIAL | 现有批准/暂停/解绑/复制/当前目标及状态，完整交互、待处理恢复与退出 UI 待验/补齐 |
| 最终真实产品验收 | BLOCKED | 缺真实手机、Mac native/Keychain、LAN/双应用、实际故障/性能矩阵 |

## 唯一下一工作包 A2-DEV-B（不同时派发 A2-LOCAL）
1. 手机主线恢复可安装的最小原生工程/Metro，接入 R1.24 已有生命周期/最终快照，不重设计交互；实现可信 native TLS1.3 SPKI pin/secure store/SQLite adapter、pending token 和批准/claim/health 恢复。桌面 Bonjour/mDNS _voice-input._tcp.local major=1 仅候选，手机历史地址优先、网络代隔离、原 pin/设备 ID 认证、离线换 IP、撤权及取消；禁止 trust-all、发现即授权、自动重配/改投。
2. 最终文本与现有 outbox 的持久交接、单 owner、原 ID/序列/hash/epoch/目标；partial 不发送，重复 final 不重复；真实发送/GET 刷新/有界显式重试、断线保稿及用户恢复/放弃。使用现有 SQLite 核心与 v1 协议，新增仅缺失适配。
3. 保留真实 VS Code 追加/inverse，不重新实现。补已应用文字条件修订，UNKNOWN 显式用户决议/未派发列表/复制及原目标恢复，EOL 精确保留或安全拒绝，管理/绑定 UI 与轮询全链测试；审计 pause/revoke in-flight、焦点/手改/版本冲突、重复操作和崩溃结果。禁止盲按键、全局粘贴、误删、自动提交聊天。
4. 用已有 .github/workflows/voice-input-receiver.yml 与正式测试矩阵扩展回归；在当前环境真实运行可执行构建/测试，缺手机/Mac/权限列 BLOCKED 与确切命令。候选齐备后才生成 A2-LOCAL，进行 Mac CGO/Keychain、真手机/两电脑/LAN 故障、旧应用双运行、实际性能与发布验收。
5. 直接提交 main，核对 SHA/差异/CI；更新本文件唯一入口、README、tests/README，逐项记录 DONE/PARTIAL/BLOCKED/NOT_STARTED、代码/测试位置/实际结果/下一操作。

## 执行合同与门禁
必读 README.md、tests/README.md，按需读 ../prototype-preview/DESKTOP-RECEIVER-API.zh-CN.md、DESKTOP-RECEIVER-R2-DESIGN.zh-CN.md、DESKTOP-RECEIVER-TEST-MATRIX.zh-CN.md、LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md、ASR-STATE-MACHINE.zh-CN.md §2.3；保留原 DR/LF/LB/ISO 测试门禁。
最终用户验收：真实手机发现并配对→绑定 Mac 日常外部编辑器→连续说三段→原样文字/Markdown→重复请求无重复→条件修订/撤销→断网、换 IP、重启无丢稿或误投。真实 Linux 编辑器子门禁已通过，但尚无真实手机/Mac；阶段一 NOT PASSED。
越权、误投、误删、重复副作用、伪 APPLIED、静默补发、丢稿、破坏旧应用、电脑 ASR 强依赖一票否决。独立评估产品/架构/移动/桌面/网络安全/可靠性/交互/测试，100分制等权算术平均；提示词、架构、工程、实测评分分离。95 是目标，禁止虚构评分或实际证据。

## 候选后续专项（不替换本页当前执行入口）

2026-12-04：用户提出语音前缀指令与桌面 Codex 协同。历史代码/配置已归档 [源码提取](LEGACY-VOICE-COMMAND-SOURCE.zh-CN.md)；独立候选需求及 S0 研究门禁见 [专项 PRD](VOICE-COMMAND-PRD.zh-CN.md)。先完成/核实本页与正式手机 NEXT 的基础链路，不将候选自动派发为业务实施任务。后续单独审查、实测和确认范围；复用已有 PlanAction，不恢复无授权旧 HTTP/按键。

