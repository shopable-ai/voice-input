# GOAL：Voice Input · Desktop Receiver R2.1-A2 — macOS / 手机联调 / 实际输入验收（差量）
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

## 发布门禁、提交与接续
任一越权、误投、误删、重复副作用、伪 APPLIED、静默补发、丢稿、破坏旧应用、强依赖 ASR/Python 一票否决。设计评分与实际验收评分分离，95是质量目标不是造分。实际缺手机、权限、工具链明确 BLOCKED，先完成可验项。代码、测试、实际日志与需求差量写正式 main，仅必要目录/共享协议/手机适配显式追踪；检查并行差异、非强推、核验提交 SHA、build/test/真实输入证据。最终只报告已做、未做、阻塞、实际得分、提交及剩余差量提示词。不重复本轮历史审计。
