# GOAL：Voice Input · Desktop Receiver R2.1-A2 — 手机文字直接进入电脑编辑器（差量开发与本地验收）
任务 ID VOICE-INPUT-DESKTOP-RECEIVER-R2.1-A2
正式仓库 https://github.com/shopable-ai/voice-input；唯一分支 main；正式目录 apps/desktop-receiver/。以最新 main 为准，检查工作区并行修改，不强制推送。

## 原始目标（不得漂移）
独立轻量常驻桌面接收应用：手机 ASR/手势 Markdown/纠错生成最终文本；电脑安全发现/配对、可靠接收及在明确授权的实际编辑目标连续输入。恢复历史有效能力，不复制旧缺陷。独立 Go module、构建、配置、进程、发布；不修改 apps/desktop/main.go，不依赖旧 GameJoyPad、Python、FunASR、PortAudio 或电脑麦克风。保留 R1.22 手机交互及 R1.24 ASR 主线。并行 apps/aiphone/ 和 apps/aiphone-legacy/ 是独立历史恢复方案，只读参考，不合并其明文 HTTP 或盲按键路径。

## 已完成（不重做）
- 架构及历史 LF01–18、LB01–10、DR01–48、ISO01–08 基线已存；原始设计自评96，非生产分。
- R2.1-A1 新独立 Go module、TLS1.3 和本机管理双监听、完整邀请/批准、token hash/epoch、严格 JSON/UTF8/hash、接收账本/序列/幂等、可查询 receipt、条件取消/撤销、受控文稿原子事务、最小本机 HTML、限额/锁/权限、Keychain 候选与 fail-closed、快捷动作规划器/fake 测试。
- Linux Go 1.23.2 build、11个 Go test race PASS、vet PASS；真实独立进程及测试发送器通过 TLS pin/配对/三段自动持久文稿写入/重复/撤销/撤权/退出；100条回环性能实测。见 tests/README.md。
- 尚非实机产品。浏览器实际 UI 导航因当前容器策略 ERR_BLOCKED_BY_ADMINISTRATOR 阻塞；macOS CGO Keychain 未编译/验证；真实手机/实际日常外部编辑器、mDNS、重连、旧应用并行未验，严禁把回环或 stub 交叉编译算成发布成功。

## 必读执行合同
README.md、tests/README.md（实际状态与代码/测试追踪）、../prototype-preview/DESKTOP-RECEIVER-API.zh-CN.md、DESKTOP-RECEIVER-R2-DESIGN.zh-CN.md、DESKTOP-RECEIVER-TEST-MATRIX.zh-CN.md、LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md、ASR-STATE-MACHINE.zh-CN.md §2.3。沿同一 v1 协议，正式联调确认字段、base64url secret/token、SPKI hex 与 utf8_bytes anchor，不另立协议。

## 用户视角的最终成功
手机是一台无线语音键盘：用户选定已授权电脑，在手机连续说话、手势排版；每次最终文字立即出现在电脑已绑定的实际编辑目标，无需复制粘贴。连续三段、Markdown/中文/英文/Emoji 原样、纠错后的最终段不重复、已发送文本可安全条件撤销；断网不丢稿不改投、重试不重复、换焦点不误输。接收端自己的文稿仅用于第一层验证，不是最终产品。ChatGPT 草稿、VS Code、原生文本编辑器是候选目标，不表示已支持。首阶段至少真实支持一个经本地明确授权的日常外部编辑器。

## A2 本轮实际差量与唯一接续任务（2026-12-01）
- 基线 8bdcffd72effe2e73ccf862511ce05310a52e129；相对 16d1ec58ed07ec13b544125a013bbdfb261aad96 仅 NEXT.md 改动。未触及旧应用、R1.22 UI、R1.24 ASR 或其他并行项目。
- A2-DEV 已新增 `../mobile/src/services/receiverOutbox.js`：v1 SQLite 持久发送账本、原目标/pin/epoch/ID/hash、原序列、单 lane 派发、attempt 不复用、ACK 校验、UNKNOWN 阻塞、明确查询/同 ID 重试。8 项真实磁盘 SQLite 测试（含子进程 SIGKILL）通过。不得重写此核心；仅按后续实际缺陷修复。
- 当前仍是平台无关核心候选。未接入 RN 原生 transport、SQLite/secure-store adapter、ASR final 路径、设备列表、mDNS 或自动重试调度；未提供完整 receipt refresh/撤权/放弃/retirement UX。无网络副作用；`verifiedPin` 必须来自可信 native TLS，不得由 HTTP/发现/UI 提供；重启回收 attempt 前须证明旧 dispatcher 已结束。不能把接口入参检查当成 TLS 证明。
- 本机 CodexPro open_current_workspace 返回 UNAVAILABLE/Connection failed；Mac 桌面桥接 status 返回 SSE 429。当前可运行环境 Linux amd64；远端仓库可读写，但容器 git DNS 不通。真实 macOS CGO/Keychain/UI、真实手机、外部编辑器、双应用、真实磁盘满/LAN 延迟均 BLOCKED/未执行。手机目录缺 ios/android/Metro，HomeScreen 明确禁用语音，不能假定已可安装。
- 下一条已验证可复跑命令（Node 22.16.0，测试工具，不是手机生产依赖）：从仓库根运行 `node apps/mobile/tests/receiver-r2.1/outbox.cjs`。证据见 tests/README.md 的 A2 增量节。A2-DEV 未结束，不派发重复的完整 A2-LOCAL。
- 下一个差量工作包 A2-DEV-B：优先恢复可安装手机主线、接入真实 native pinned TLS/secure store/SQLite 与 final 快照到此 outbox；建立 mDNS/历史地址/网络代候选，固定原身份；补可信查询、撤权、未决记录的显式恢复及有界在线重试。并行可做 macOS AX 技术尖峰，但只有明确授权、真实效果可证才启用；没有真实设备不得声称通过。实机可达后才接续 A2-LOCAL 测试修复，保留原矩阵与一票否决。阶段一 NOT PASSED。

## 防止跨对话重复：两个互斥的工作包
- **A2-DEV（当前，网页端差量功能开发）**：核对现有代码与 tests/README.md 中未实现/PARTIAL 项；只补产品代码缺口，包括现有手机入口与 R1.24 的最小通信接入、可信发现/配对/历史设备/outbox、一个受控日常外部目标的安全 adapter 候选及真实可运行的接口与测试、最小管理功能。先选择最小可证明的目标，不盲目写通用 AX 或模拟按键；无法安全实现的 native 部分停用并给具体实机技术验证入口。执行当前环境能运行的 build、单元/集成/故障测试；已有 PASS 只在相关修改后回归，不重新研究或重建。将实际代码、失败与证据写 main，NEXT.md 标记每项完成/未完成、唯一责任工作包及下一条可执行命令。**网页开发完成仅表示代码候选就绪，不等于产品验收。**
- **A2-LOCAL（后续，本地 Codex 测试、修复、验收）**：以 A2-DEV 的实际提交和未通过清单为唯一输入，执行 macOS CGO/Keychain、实际 UI、真实手机与外部编辑器、双应用、故障注入及性能实机测试；只对失败项或确需本机技术验证的未完成 native 差量修改，不重新实现已完成协议/账本/手机 UI。仅在 A2-DEV 候选可构建且证据已提交后生成本地接续提示词；仍缺生产代码时保留 A2-DEV 差量，不同时派发重叠的提示词。缺外部设备/权限明确 BLOCKED。
- 截至实现提交 16d1ec58ed07ec13b544125a013bbdfb261aad96，apps/mobile/README.md 明确是 React Native 迁移 starter，缺 ios/android 工程及 Metro 配置。核验正式 Voice Input 产品入口、R1.24 已有生命周期与原生初始化实际情况；不假定手机可安装，不把网页原型当真机，不擅自覆盖 GameJoyPad 的既有体验。最小补齐必要构建/通信适配，原生实机配置和安装由本地工作包验收。

## 差量执行树（按依赖推进）
A2.0 基线与本地实测
- 安全同步最新 main；保留本地及并行修改；从新目录直接运行 go test -race ./...、go vet、go build。已有 PASS 只做回归，不重新研究。
- macOS 真实 CGO=1 编译/启动，Keychain 首次创建、重启持久、丢 key/DB、权限拒绝、证书续期与 pin 验证；无明文 fallback。独立端口/目录/锁/退出，禁止旧端口。先在实际设备跑 process_smoke 与 browser_smoke（正常 Chromium，不绕过策略），验证 UI 可见三段与条件撤销；修复失败。
A2.1 手机真实连接
- 在正式手机主线最小接入 pinned TLS + secure store pending token + 本地批准/claim recovery、mDNS 候选/历史地址优先/明确有限扫描、原身份 DHCP 重定位。不要修改已确认 R1.22 UI 或 R1.24 ASR 生命周期。
- 对齐 sender/target/epoch/sequence/原文 hash，原 target/outbox 有界重试、ACK revision 校验与无静默补发；真实手机→macOS 同 Wi-Fi，第二电脑错投/重连/撤权测试。确认局域网防火墙/权限。
A2.2 真实实际日常输入（发布关键）
- 先验本应用 UI，随后至少一个明确授权的真实外部日常编辑环境（原生编辑器或受控浏览器草稿）。受控编辑器不能冒充外部输入。macOS AX 或受控浏览器事务先技术尖峰；一次明确绑定，目标/文档/控件/版本/焦点/锁屏/IME 变化暂停，不能证明 APPLIED 则 UNKNOWN，不盲 paste/delete/submit/Enter。
- 实现必要的持久 intent/UNKNOWN、单 lease、条件撤销、已应用后明确修订（范围/revision/hash）、取消、全文、保留本地手改；未派发/未应用记录提供显式恢复和复制，禁止偷偷重放。实际三段连续插入及撤销，验证内容和光标，不对第三方应用提交消息或执行命令。
A2.3 补齐故障、安全和隔离
- 在真实进程做 commit前/后/ACK丢失 SIGKILL、磁盘满、撤权 in-flight、重复/乱序、多手机并发、锁竞争、状态损坏/密钥备份风险、拒绝邀请及限速测试；保持 ledger/原目标，未知效果不重放。审计 JSON 快照容量/性能和加密/本机文件、日志保密，必要时迁移有充分证据的持久层，不为架构引入依赖。
- 同时启动旧 GameJoyPad Desktop 与新应用，验证两个进程/端口/配置/资源/退出互不影响；核验旧应用入口/手机主线无不必要改动。macOS 实测 100+ 正常/弱网/断线/恢复每组合及 RSS/CPU/p50/p95/p99。
- 更新 tests/README.md 每个 ISO/LF/LB/DR 的 PASS/FAIL/BLOCKED/NOT_STARTED（层级明确）；第一阶段门禁全部真实通过方可进入第二阶段。快捷动作仍只有受控 fake 规则，未经用户确认默认关闭，无远程 execute。菜单栏/原生安装/跨平台/体验优化留第二阶段，但首阶段实际输入门禁不可延后。

## 独立评分与综合评分
每个评价维度独立按 0–100 分评分，说明证据、扣分与未验证项；综合分为所有适用维度百分制分数的算术平均（等权，不将不同满分的分值累加）。分别评估提示词/执行合同、架构设计与当前真实工程验收，不能用其中一个替代另一个。工程至少独立评价独立性、手机连接、接收可靠性、真实自动输入、条件修订撤销、产品交互、实际测试与隔离；没有实测证据的环节不得给满分或报 PASS。95 是目标，关键安全/实际自动输入门禁一票否决，平均分不能抵消失败。下一轮提示词先自审原始目标、语义清晰度、差量、防重复、环境分工与验收可执行性，目标≥95；角色化自评非第三方认证。

## 发布门禁、提交与接续
任一越权、误投、误删、重复副作用、伪 APPLIED、静默补发、丢稿、破坏旧应用、强依赖 ASR/Python 一票否决。设计评分与实际验收评分分离，95是质量目标不是造分。实际缺手机、权限、工具链明确 BLOCKED，先完成可验项。代码、测试、实际日志与需求差量写正式 main，仅必要目录/共享协议/手机适配显式追踪；检查并行差异、非强推、核验提交 SHA、build/test/真实输入证据。最终只报告已做、未做、阻塞、实际得分、提交及剩余差量提示词。不重复本轮历史审计。
