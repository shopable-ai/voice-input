# R2.1-A1：独立接收核心实际验收与追踪

当前 Mac 96 小应用验收见 [Voice Input Receiver 0.9.0 · QA-01 至 QA-07](../../voice-input-mobile/evidence/opendesk-receiver-2026-12-03/ACCEPTANCE.zh-CN.md)。

2026-12-01；基线 `5204fbd86d76101906e1d41acb051183a769d6b5`。本轮交付可运行候选，不是阶段一发布通过。原正式 LF/LB/DR/ISO 定义保持不变。下列 L2 PASS 仅指明确的真实 Go/TCP/磁盘子场景；未实现 NOT_STARTED、已有部分证据 PARTIAL、缺真实设备/权限 BLOCKED。不把历史观察、测试发送器或 HTTP 200 算作手机/外部输入验收。

## 1. 实际执行记录
环境：Linux amd64 容器，Go 1.23.2，CGO_ENABLED=1，无旧 desktop/ASR/Python/PortAudio 生产依赖。标准库 Go module；无第三方 Go 依赖，因而无需空 go.sum。macOS Keychain 使用带 darwin+cgo build tag 的 Security.framework 适配，未在 macOS 编译或验证；其他系统生产启动拒绝，不允许明文私钥回退。测试 Python/Chromium 仅为测试工具。

- `go test -race -count=1 -v ./...`：11 个测试函数全部 PASS，两个 package；无 race 报告。`go vet ./...` 退出 0；`go build -trimpath -o /tmp/voice-input-receiver ./cmd/desktop-receiver` 成功，Linux 二进制 8.6M，SHA256 `598c158481552100db4167a68d200328a71200239476de72088f87903a65d0d7`。`go list -deps ./...` 无 funasr/portaudio/python 匹配。
- `CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build ...` 成功，仅证明不含 Keychain 的 stub 交叉编译；不是 macOS 生产构建、运行或权限证明。
- `python tests/process_smoke.py /tmp/voice-input-receiver`：实际独立 Go 进程、TCP loopback、TLS1.3、屏幕邀请等价的本机管理 API、SPKI 正/反校验（错误 pin 不发送凭据）、批准、绑定、3 段 Markdown/CRLF/emoji 原样持久写入、重复请求/撤销、手改冲突、撤权、优雅退出均 PASS。实际受控文稿事务，不是浏览器可视呈现，也不是真机手机发送。测试使用独立临时状态及短时凭据，退出清理。
- `python tests/browser_smoke.py /tmp/voice-input-receiver`：最初实际 Chromium 启动后页面导航被环境策略 `ERR_BLOCKED_BY_ADMINISTRATOR` 拒绝；本机界面尚未通过可视化验收。保留可复跑脚本，去除测试输出中的管理能力串、默认不关闭浏览器 sandbox。更新后的脚本待有正常 Chromium 环境重跑；不绕过策略。
- `python tests/perf_smoke.py /tmp/voice-input-receiver`：100 次实际顺序 HTTPS 回环请求，1008 UTF-8 bytes/条，约 0.12s 间隔；POST→持久 APPLIED 返回 p50=7.39 ms、p95=15.24 ms、p99=24.08 ms、max=40.87 ms，失败/重复/丢稿 0/0/0；负载后 RSS 14100 kB，2s idle 单核 CPU 0.00%。仅短时容器回环，不含手机/ASR/真实 LAN/浏览器显示，非发布性能证明。
- `-dev-loopback -listen 192.168.1.12:0` 实际启动拒绝。普通 Linux 生产模式无安全存储支持；禁止用测试模式开 LAN。

## 2. 已实现与关键决定
- `cmd/desktop-receiver/` 独立 Go 入口；显式 IP/独立端口、拒绝旧端口及公开/通配绑定、TLS1.3、独立本机 loopback 管理监听、0700 用户目录、0600 文件、Unix flock、独立生命周期。管理链接带一次进程级随机能力，终端仅本地显示，不得写共享日志或对外复制。支持 macOS Keychain 候选（native cgo 尚未验证）；无 secure store 时拒绝生产。
- `internal/receiver/receiver.go`：v1 路由、120s 本地邀请（完整串，base64url 无 padding 的 16-byte inviteSecret / 32-byte clientToken；SPKI SHA256 小写 hex；服务器存 token 编码串 SHA256，不存原 token）、本地批准、可恢复 claim、身份/epoch scope、拒绝旧接口、严格 schema/Unicode/hash、顺序与幂等、接收/查询/撤销/撤权、容量/配对与 peer 初步限速。编码及 anchor `rangeUnit=utf8_bytes` 需在正式手机联调确认，未改共享 API 文档。暂未有 mDNS/自动扫描/客户端 outbox。
- 持久层选 Go 标准库 JSON 快照原子 temp→fsync→rename→dir fsync，非 SQLite。接收先独立提交 ledger/sequence/receipt，再在同一文件的第二个原子事务一起写受控文稿与 APPLIED/range/hash/revision；无外部 OS 副作用，提交不确定时冻结写入不 ACK，重启不静默重放。跨进程崩溃点、磁盘满和高负载仍待验；全量快照与轮询存在规模成本，不假定满足峰值性能。
- 受控目标为本应用服务端权威文稿（明确绑定 peer/当前文稿 revision，5s 管理轮询续期，重启/暂停/撤权失效，绑定时只读末尾追加，解除后手工 CAS 保存）。条件撤销仅最后一个精确已应用范围/原 revision/hash/epoch，原子删除含分隔符，不支持通用盲粘贴/盲删。`RECEIVED` 不是 `APPLIED`；未绑定、超文稿容量或租约过期时只接收，近期收件提供复制候选，不自动重放旧段。需补待处理列表/显式恢复、浏览器关闭/多标签/选择验证及真正外部目标。
- Local HTML 为初步本地管理 UI，不是原生菜单栏，不经实测不称可用；`actions.go` 仅本地规则规划器和 fake 测试，无路由、实际启动、普通正文匹配或任意命令执行。

## 3. 追踪矩阵（阶段一发布状态）
测试简称：`TLS`=TestTLSProtocolControlledEditor；`WIRE`=TestStrictWireAndAuthorization；`DUP`=TestConcurrentDuplicateAndSameText；`UNDO`=TestHeldCancelRevocationAndEditConflict；`IO`=TestStoreFailureDoesNotAck；`PIN`=TestInviteExpiryAndUntrustedTLS + TestStableSPKIPin；`DRAFT`=TestLiteralDraftAndMarkdown；`LOCK`=TestIndependentInstanceLock + TestAddressPolicy；`ACTION`=TestActionPlanFakeOnly；`PROC`=process_smoke；`PERF`=perf_smoke；`UI`=browser_smoke (BLOCKED)。代码路径为 `internal/receiver/receiver.go`（Open/commit/LAN/claim/peer/receive/undo/Local），`cmd/desktop-receiver/`（入口/锁/Keychain），`internal/receiver/actions.go`（规则）。

| ISO | 状态 | 证据/剩余 |
|---|---|---|
| ISO01 | PASS Linux 独立构建层 | build/test/deps；macOS cgo 未通过实测 |
| ISO02 | PARTIAL | PROC 独立进程，真实手机/外部输入 BLOCKED |
| ISO03 | PARTIAL | LOCK、独立端口/目录；两应用同时运行未测 |
| ISO04 | PARTIAL | PROC 退出、TLS 重新 Open；真实安装升级卸载未测 |
| ISO05 | 待提交差异核验 | 本轮仅新应用目录；旧应用未构建 |
| ISO06 | PARTIAL | PERF 及依赖图，真实 macOS idle 未测 |
| ISO07 | PARTIAL | Linux build/运行命令；native app ID/签名/包/权限未测 |
| ISO08 | PARTIAL/BLOCKED | TLS/UNDO/PROC；UI、外部目标、真机未通过 |

| LF | 状态 | 实现/证据及剩余 |
|---|---|---|
| LF01 | PARTIAL | main/LAN/PROC；mDNS/真实手机 LAN 连接未做 |
| LF02 | PARTIAL | peer/health/WIRE；手机 UI 未联调 |
| LF03 | NOT_STARTED 客户端 | 历史地址缓存/自动重定位/双电脑 |
| LF04 | PARTIAL | receive/TLS/PROC 三段自动文稿事务，UI/实际外部目标 BLOCKED |
| LF05 | PARTIAL | receive/DUP 同文不同 ID；手机最终段联调未做 |
| LF06 | PARTIAL | 不改正文、UNDO 拒绝旧锚点；显式修订原子替换未实现 |
| LF07–09 | PASS L2 | DRAFT/TLS/PROC，换行/标题/列表/引用/加粗/CRLF；实际手机手势及 UI 仍未验 |
| LF10–11 | PARTIAL | undo/UNDO/PROC 原子条件撤销和手改拒绝；手机上滑/外部目标未验，任意远端删除不做 |
| LF12 | PASS L2 | DRAFT 显式全文新 ID 原样追加；手机全文发送未验 |
| LF13–14 | PARTIAL | actions.go/ACTION fake only；真实启动默认禁用，未授权 |
| LF15 | PARTIAL | 受控事务与 Local 复制候选；外部适配、真实剪贴板/UI BLOCKED |
| LF16 | 不迁移 | 历史未调用 helper 非已证用户能力 |
| LF17 | PARTIAL | undo 未派发 CAS 取消；手机 ASR 上滑取消/可信静音联调未做 |
| LF18 | PARTIAL | TLS/WIRE/DUP/IO/UNDO/PROC；真实断线、进程 kill、手机 outbox、安全存储未验 |

| LB | 反向证据 | 剩余 |
|---|---|---|
| LB01 | WIRE/LOCK/PROC：旧 GET/Origin/无凭据拒绝，TLS1.3 | 真机 LAN、Keychain、压力测试 |
| LB02 | WIRE/TLS：schema、健康、接收与应用状态区分 | 手机 ACK/health 联调 |
| LB03 | DUP/DRAFT：重复文字保留 | 最终 ASR 联调 |
| LB04 | UNDO/PROC：范围版本冲突拒绝 | 外部适配及显式修订 |
| LB05 | DRAFT/TLS：手机正文原样，不重排 | 手机手势联调 |
| LB06 | DUP/TLS：账本/顺序/reopen | 多手机并发、崩溃 kill、重启实测 |
| LB07 | ACTION/DRAFT：fake 规则、正文不触发 | 实际动作默认关闭 |
| LB08 | UNDO：无盲按键/剪贴板副作用 | 日常目标适配/权限/剪贴板竞争 |
| LB09 | WIRE/DRAFT：非法 UTF8/重复 key/限额/版本 | 极端规模、嵌套/恶意网络审计 |
| LB10 | PROC：TLS、权限文件、无默认文稿日志 | 包/日志隐私复核、Keychain、数据保留策略 |

| DR | 状态 | 证据或剩余 |
|---|---|---|
| DR01 | PARTIAL | PROC/独立构建；macOS ready 未验 |
| DR02 | PARTIAL | LOCK；实际双应用/端口冲突未验 |
| DR03 | PARTIAL | DRAFT/PROC pause/exit；休眠/真机未验 |
| DR04–08 | NOT_STARTED/BLOCKED | mDNS、历史缓存、DHCP 真机、跨网、防火墙/权限 |
| DR09 | PARTIAL | PROC 完整串/TLS/批准；Keychain/手机/QR 未验 |
| DR10–12 | PARTIAL | PIN、TLS claim 幂等与重新 Open 恢复、错误 pin；实际丢 ACK、拒绝状态和限速边界待测 |
| DR13–15 | PASS L2 | WIRE/PROC/TLS 认证、撤权、版本/旧接口/Origin；重新配对与完整客户端安全待测 |
| DR16–21 | PASS L2 | TLS/DRAFT/WIRE/DUP，CRLF/hash/重复/同文异ID/sequence gap 和迟到 |
| DR22–24 | PARTIAL | IO commit前故障、TLS reopen；SIGKILL、commit后丢ACK、真实磁盘满未验 |
| DR25–28 | PARTIAL/NOT_STARTED | 同原 ID 重传、身份隔离基础；真断网/伪ACK手机、多电脑、多手机并发未验 |
| DR29–30 | BLOCKED/NOT_STARTED | 真实剪贴板、清正文/retirement 未实现 |
| DR31–32 | PARTIAL | Local 授权租约、UNDO；原生焦点/锁屏/IME/外部目标未验 |
| DR33 | PASS L2 受控权威文稿事务 | TLS/PROC；浏览器 UI 呈现 BLOCKED，不算外部真实输入 |
| DR34–36 | NOT_STARTED 外部副作用 | 当前纯本地原子事务，无 OS 注入；外部 intent/UNKNOWN、kill 验收未实现 |
| DR37–39 | PARTIAL | UNDO/TLS/PROC；精确条件撤销/未派发取消/撤权；并发 CAS、in-flight 崩溃未专项验 |
| DR40 | BLOCKED | 实际剪贴板；无自动粘贴，不覆盖用户新剪贴板 |
| DR41 | PASS L2 | DRAFT 纯文本，无执行/submit/Enter 副作用 |
| DR42 | PARTIAL | PROC TLS、文件 mode、无默认正文日志；Keychain/完整隐私审计未验 |
| DR43–44 | BLOCKED | Windows/Linux 生产安全存储/权限，macOS 实机、UI 真机 |
| DR45–46 | PARTIAL | WIRE/PERF 有界请求、100条回环；真实压力/扫描取消/延迟、资源全矩阵未验 |
| DR47 | PARTIAL | PIN 稳定 SPKI 与 secure store fail-closed 代码；实际 Keychain/密钥/DB 丢失、复制/回滚未验 |
| DR48 | BLOCKED | 旧 desktop 同时运行与原快捷键回归未验 |

## 4. 发布否决与剩余风险
阶段一未通过。主要阻塞：macOS native Keychain 真实构建、真实手机 pinned TLS/outbox 与 LAN 发现、实际浏览器 UI 与一个独立日常编辑器、跨进程崩溃/双应用隔离。当前 JSON 快照成本、权限恢复、限额/拒绝状态和 UI 轮询需专项复审。未运行真实手机、未运行旧 GameJoyPad Desktop、未使用 macOS Accessibility、未验证第三方编辑器。不得将已通过子测试扩张为全 LF/LB/DR/ISO PASS。详细下一步见 ../NEXT.md。

## 5. R2.1-A2 增量证据 — 手机 outbox 核心（2026-12-01）

实际基线 `8bdcffd72effe2e73ccf862511ce05310a52e129`；Linux amd64，Node v22.16.0，内置 node:sqlite（实验性，仅测试驱动）。新增 `../../mobile/src/services/receiverOutbox.js` 和 `../../mobile/tests/receiver-r2.1/outbox.cjs`。使用实际磁盘 SQLite、BEGIN IMMEDIATE、synchronous=FULL、独立临时目录，真实子进程 SIGKILL，测试结束清理。不是手机原生 SQLite、网络或 Go Receiver 进程验收。

命令（仓库根）：`node apps/mobile/tests/receiver-r2.1/outbox.cjs`。退出 0；8 项 PASS。实际标准输出：
~~~text
PASS immutable UTF-8 wire, exact hash, lane sequence and duplicate enqueue
PASS reject NUL, lone surrogate, excess UTF-8 bytes and changed pin
PASS single lane dispatcher, no out-of-order or duplicate dispatch
PASS wrong pin, wrong target/hash, false APPLIED and stale attempt rejected
PASS lost ACK: explicit query or same-ID retry, never silent replay
PASS UNKNOWN blocks same lane and re-pair; independent computer allowed
PASS transaction abort preserves payload and next sequence
PASS real SIGKILL and SQLite reopen: unresolved attempt survives, no auto POST
8 tests passed; real SQLite disk and child SIGKILL; no native/TLS/phone claims
~~~
已执行文件 Git blob SHA：receiverOutbox.js `e1a5756b2a223a4d4797888ffa24efd8a332f70d`；outbox.cjs `a097ebba3b4ccec2282ebf1c30ba74236481e00f`。提交前与远端 blob 核对一致。

| 追踪 | 新证据 | 仍未完成 |
|---|---|---|
| DR16–21/LF05/LF18 | 手机核心精确 UTF8/hash、原始不可变 delivery、lane sequence、旧 ID 冲突、真实 SQLite | 真实手机 ASR 最终快照与 TLS/Go 联调 |
| DR22–25 | SQLite trigger 事务中止、手机核心实际 SIGKILL 后 reopen 保留未决 attempt 与正文，显式同 ID 重试 | 非物理磁盘满；未杀 Go receiver、未实际断网/丢网络 ACK |
| DR26 | 模拟 receipt 入参错 pin/id/hash/anchor/attempt、旧 revision 或状态回退拒绝 | 可信 native TLS、完整 JSON 边界、实际网络伪 ACK、已 ACK 后状态刷新 |
| DR27/36 | 多目标独立、同目标跨 epoch 的已知未决阻塞；真实 SQLite | 非真实多电脑或外部 editor intent/UNKNOWN；服务端全局目标租约未补 |
| DR28/45 | 单 lane 事务派发与有限持久容量 | 多手机真并发、规模性能、退役压缩仍未验 |
| ISO05 | 本轮限于 mobile 新增两个文件与 receiver 文档 | 本地旧应用构建/并行运行未测 |

核心采用与已有 LocalDraftJournal 一致的同步 SQLite 注入契约，不保存 bearer token。没有调用网络或修改 UI/ASR；原生 secure store/transport/独占 owner/私有 DB 目录及数据保护必须由实际平台补齐。尚缺受信凭据配对、历史地址、mDNS、真实 HTTP 错误/限速及重试调度、receipt 后续刷新/撤权/显式放弃和记录退役；UNKNOWN 未决不得盲重放。此候选只有 core-level evidence，不标记整个 DR/LF/ISO 通过。Go 源码未改，本轮未重新运行前序 Linux Go 测试。

本机执行尝试：CodexPro open_current_workspace 返回 UNAVAILABLE: McpServerError: Connection failed；Mac Desktop status 返回 UNAVAILABLE: MCP SSE probe returned 429 from openai.org。容器为 Linux，git ls-remote GitHub 返回 Could not resolve host。通过 GitHub connector 核对远端和提交，不声称本地工作区已同步。macOS native/UI/Keychain、真实手机、外部编辑器、旧应用双运行、实际局域网延迟仍 BLOCKED；mDNS、外部 intent/修订及 native mobile 接入尚未实现。阶段一未通过。原始矩阵继续有效。


## 6. R2.1-A2 实际外部编辑器及发送核心增量（最新状态，覆盖旧阶段对应项）

实际代码 SHA 5dbb4aaff87f732cdd23b37e0fef6e457566c656。GitHub Actions https://github.com/shopable-ai/voice-input/actions/runs/46688974115 两 job completed/success；candidate job 142790753628，real-editor-linux job 142790752908。此前首次真实编辑器成功 run 46688591585（代码 5b1abf03f76c8c7e2adb205ce4c7df144cbf746f，job 142789385515）。Linux/Xvfb、Go 1.23.2、Node 22.16.0、VS Code 1.96.4。

| 命令/位置 | 实际结果 |
|---|---|
| go test -race -count=1 -v ./... | 14/14 Go test 函数 PASS（11 原有+3 外部）；无 race 报告 |
| go vet ./...；go build -trimpath | PASS |
| python3 tests/process_smoke.py /tmp/voice-input-receiver | 独立真实 HTTPS 进程原有 7 组 PASS |
| adapters/vscode: node --check extension.cjs；node --test core.test.cjs | 4/4 PASS |
| 仓库根：node apps/mobile/tests/receiver-r2.1/outbox.cjs | 9/9 PASS，实际磁盘 SQLite、子进程 SIGKILL；新增 GET refresh/lane 串行/精确 anchor |
| adapters/vscode: xvfb-run -a node tests/real_runner.cjs | 实际 VS Code extension-host 退出0，真实 pinned TLS 测试发送器、独立 Go receiver、临时 Markdown 文件 |

真实宿主日志（首次 job 142789385515）：
~~~text
PASS actual VS Code document: three pinned-TLS deliveries, Unicode Markdown, same text twice, draft, idempotent retry
PASS actual VS Code conditional inverse, exact prefix preserved, duplicate undo no extra effect
PASS actual VS Code rejects stale document version and preserves manual edit
Exit code:   0
~~~
测试直接调用正式 adapter/editor、core 及 scoped API；未人工验收命令绑定或完整轮询事件。DBus 环境警告未影响真实编辑测试成功。测试发送器非手机，dev-loopback 非真实 LAN。CI 用测试依赖 @vscode/test-electron@2.4.1，非接收器生产依赖。

| 追踪 | 当前状态/位置 | 剩余 |
|---|---|---|
| LF04/DR31–36 | PARTIAL，真实 Linux 编辑器子门禁 PASS；internal/receiver/external.go、external_test.go、adapters/vscode/extension.cjs、core.cjs、tests/real_editor.cjs、tests/vscode_fixture.py | Mac、手机、完整绑定/轮询 UI、焦点/锁屏/IME/撤权 in-flight、UNKNOWN reconciliation |
| LF06 | NOT_STARTED 外部条件修订 | 原操作 ID、版本、范围/hash、可靠回执 |
| LF10–11/DR37–39 | PARTIAL，实际 Linux 精确 inverse、重复撤销无额外效果、手改保护 PASS | 真机手势/并发/崩溃与撤权故障 |
| LF07–09/LF12 | PARTIAL，实际 VS Code LF 中文/英文/Emoji/Markdown/draft PASS；受控文稿 CRLF PASS | 外部 CRLF 拒绝并保稿，精确 EOL 策略及真实手机手势 |
| LF15/DR29–30 | PARTIAL，管理状态/最新复制基础 | 未处理列表、恢复/放弃、剪贴板、退出交互 |
| LF03/DR04–08 | NOT_STARTED | 自动发现、历史、可信 DHCP 迁移 |
| LF18/DR22–28 | PARTIAL，outbox 真实 SQLite/SIGKILL/GET 刷新与 lane 串行；Go 外部 reopen 保留 UNKNOWN，不重放 | 手机 native/最终 ASR/断线/物理磁盘满/Go SIGKILL、多设备 |
| ISO01–08/DR43–48 | PARTIAL/BLOCKED | Mac CGO/Keychain、双应用、真实手机/LAN/资源仍未测 |

安全边界：显式用户授权、local file/LF/EOF、单租约，独立本机 adapter bearer 默认禁用，无 LAN apply 路由。pull 前持久 UNKNOWN 与唯一 attempt，只有真实文档版本/内容读回才 APPLIED；条件 inverse 仅精确末段与 prefix hash。崩溃不盲重放，pause/revoke 后不得声称已跨越副作用边界的输入未发生。UNKNOWN 暂保守阻断新外部租约，显式解决/放弃与条件修订尚缺，不能伪造完成。容器 git DNS 不通，本轮使用真实 GitHub CI；Mac/手机设备验收 BLOCKED。阶段一 NOT PASSED，唯一剩余任务见 NEXT.md。

## 7. 本机 macOS 独立接收器 · 2026-12-02

环境为 Apple Silicon、macOS 26.5.1 (25F80)、Go 1.24.0、Chrome 158.0.8127.91 和 VS Code 1.145.2。发现和 Keychain 测试使用隔离状态目录。Chrome 截图为页面视口，尺寸 1440×900 与 1024×768。初读本机数据卷剩约 118 MiB，已利用 `/Volumes/VoiceR22Build` 的独立临时目录及可用构建缓存完成 CGO 构建，保留了用户数据。Keychain API 仍有弃用警告。测试驱动所需 Python、Playwright 和 cryptography 与接收器运行无关。

### 已有平台与目标证据

| 检查 | 实际观察与范围 |
|---|---|
| macOS Bonjour | 系统 `dns-sd -B/-L/-G` 在真实 `en0` 接口分辨两个同名 Keychain 接收器进程。TXT 只有 `major=1`，解析端口不同。停止一个收到移除事件，另一进程仍可达。以原状态重启时公告身份短名和端口变化，实际设备 UUID 和 SPKI 保持。关闭广播后手动端点仍可用。[平台日志](evidence/macos-2026-12-02/platform/bonjour-legacy-fixture.txt) · [监听拒绝](evidence/macos-2026-12-02/platform/lan-policy.txt) |
| 生产 Keychain 和独立启动 | 空 `PATH` 正常启动，无子进程，只有接收和管理两个监听。重启后证书和端口变化，旧 pin、设备 UUID、配对凭据仍能通过 TLS 1.3 请求认证，错误 pin 在发送凭据前拒绝。[Keychain 日志](evidence/macos-2026-12-02/platform/keychain-legacy-fixture.txt) |
| 真实 VS Code | 命令面板选择手机并显示精确文稿路径。取消绑定和解除绑定均只收件、文稿未变化。三个连续中文、英文、Emoji、多行 Markdown 投递分别从磁盘读回原样，最终 169 个 UTF-8 字节。同 ID 三次重试的回执各自不变。[绑定截图](evidence/macos-2026-12-02/platform/binding-consent.png) · [结果截图](evidence/macos-2026-12-02/platform/three-deliveries.png) · [精确读回](evidence/macos-2026-12-02/platform/readback.json) · [实测日志](evidence/macos-2026-12-02/platform/vscode-legacy-fixture.txt) |

Bonjour 双实例与最初 Keychain 记录使用早期测试配对。改成六位码后，生产模式再次在实际 Mac 私有地址、空 `PATH` 下运行，旧邀请入口关闭。Go 发送器完成无审批匹配、授权写入、磁盘读回、重复回执、重启同 pin/UUID/epoch 和撤权拒绝。真实 VS Code 窗口也用数字匹配重新跑过实际命令绑定、三段精确读回与解绑。[生产匹配和重启](evidence/macos-2026-12-02/platform/production-code.txt) · [VS Code 六位码复测](evidence/macos-2026-12-02/platform/vscode-code.txt)

共享工作树启用按需打开管理页后，又以生产参数和隔离 Keychain 在 Mac 私有接口启动，用真实 Chrome 显示 6 位码，Go 发送器免审批完成匹配，pinned `/v1/health` 确认已认证且尚无写入目标。当前共享树通过 Go race、vet 和 macOS CGO build。CPace 上游向量通过。此用例未授予系统 Accessibility 权限或对后台目标评分。[生产管理复测](evidence/macos-2026-12-02/platform/production-management.txt) · [Race](evidence/macos-2026-12-02/platform/race.txt) · [Vet](evidence/macos-2026-12-02/platform/vet.txt) · [Go 依赖说明](../internal/pairingcode/cpace/README.md)

### 正式手机和两套桌面实现

- 正式 React 当前构建的「电脑连接」经过 320×568、360×640、390×844、844×390、1280×800 实测。手动入口检查地址格式，查找和配对按钮不可用，用例监测到零接收器请求。控制器最后调用本地 `commitOriginal`。[实测日志](evidence/macos-2026-12-02/platform/mobile-web.txt) · [电脑入口](../../voice-input-mobile/src/ComputerSettings.tsx) · [写入入口](../../voice-input-mobile/src/controller.ts)
- USB Pixel 5 当前安装并运行正式工程的验收应用。并行工作包已实际检查电脑设置和弹窗，未发出正式配对或写入请求。iPhone 设备管理工具显示不可用。现有 native 文字模型 transport 仅服务纠错，通用 outbox 测试核心未接到此入口。[手机界面验收](../../voice-input-mobile/evidence/r1.2-web/COMPUTER-SETTINGS.zh-CN.md)
- 本机独立接收器的 Go 实现首次引入于 `16d1ec5`，投递继续使用 TLS 1.3、设备 ID、bearer、epoch、UUID、序列和 payload hash。mac96 的 `apps/voice-input-receiver` 属于另一个 OpenDesk 仓库，该工作包的主入口是脚本应用及本机监听/手测桥；暂无与本接收器等同的数字匹配、身份、回执和重试契约。两套实现未联调。
- 未验收：正式手机从发现到写入、两台物理电脑区分、手机真实断网/离线原稿与重连、DHCP 换 IP 后仍信任原电脑、IPv6 真机发现。单 Mac 双实例停启及浏览器离线测试各覆盖对应局部链路。

### 六位匹配的手机接口

1. Bonjour SRV 和手填 HTTPS 地址都可作为候选。首次连接使用 TLS 1.3，并检查证书有效期和服务器用途。可在同一连接以无凭据的 GET `/v1/device/info` 获取候选 `deviceId`。
2. 保持同一 TLS 连接，发 POST `/v1/pairing/start` 和 POST `/v1/pairing/finish`。两次请求各用版本 `1`。使用 CPace Ristretto255/SHA-512，6 位 ASCII 码是双方的 PRS，永远留在各自进程。CI 按 `Voice Input Pairing v1`、NUL、两个 36 字节 UUID（手机、电脑）、电脑实际叶证书的 32 字节 SPKI SHA-256、UTF-8 手机名拼接。SID 是以随机 32 字节 nonce 为 context、label `EXPORTER-Voice-Input-Pairing-v1` 导出的 32 字节 TLS exporter。CPace 角色 AD 是 `sender` 与 `receiver`。nonce、CPace message 和 token 都用无填充 base64url。精确 wire 结构和参考客户端在 [protocol.go](../internal/pairingcode/protocol.go) 与 [client.go](../internal/pairingcode/client.go)。
3. 手机认证 responder 后先将候选 pin、两端 UUID、随机 32 字节 pending token 存入平台安全存储，再同连接提交 proof 与 token。服务端验证成功、写入授权账本后返回 `ACTIVE` 和 epoch。错码、失效码和错误身份不建立授权。成功、取消、重新发码或失效会废弃本次会话。匹配码本身不用于投递。
4. 后续连接或恢复不确定的 finish 时先验证原 SPKI，再带保存的 token 请求 `/v1/health`，核对两端 UUID 与 epoch。健康检查可在省略 epoch 时恢复已写入的 epoch。原地址不可达时只重定位已授权身份，禁止以 Bonjour 候选替换 pin 或自动改投。手机最终文本继续通过 `/v1/voice-input/segments` 现有 v1 格式投递。

完整凭据邀请及审批路由只在 `-dev-loopback` 兼容历史测试夹具。正常接收器以 6 位码匹配，无逐次审批。配对后需确认外部文本框绑定，或通过可选 VS Code adapter 建立文稿租约。无目标时的 `RECEIVED` 回执只证明已收件，以 `APPLIED` 和目标读回判断实际写入。

复跑命令在 `apps/desktop-receiver` 执行。Python 依赖为 `playwright` 与 `cryptography`。`RECEIVER_UI_REAL_EXPIRY=1` 等待实际两分钟超时。

~~~sh
GOTOOLCHAIN=local CGO_ENABLED=1 go build -trimpath -o /tmp/voice-input-receiver ./cmd/desktop-receiver
go build -trimpath -o /tmp/voice-input-pair-sender ./tests/pair-sender
go test -race -count=1 -v ./... github.com/mendsec/cpace
go vet ./... github.com/mendsec/cpace
CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  RECEIVER_UI_EVIDENCE=/tmp/voice-input-ui RECEIVER_UI_REAL_EXPIRY=1 \
  python3 tests/browser_smoke.py /tmp/voice-input-receiver /tmp/voice-input-pair-sender
~~~

### 受控文稿管理页独立复审

实测对照 [旧界面 1440×900](evidence/macos-2026-12-02/baseline/1440x900-baseline.png) 与 [六位码界面 1440×900](evidence/macos-2026-12-02/desktop/1440x900-03-matching-code.png)，以及 [旧界面 1024×768](evidence/macos-2026-12-02/baseline/1024x768-baseline.png) 与 [六位码界面 1024×768](evidence/macos-2026-12-02/desktop/1024x768-03-matching-code.png)。第一次独立复审 93/100。按反馈调整了状态、引导、文本区高度和首屏内容后，第二次实测复审 96/100。评分只覆盖「受控文稿」页面。共享工作树的后续后台输入管理页由另一任务独立验收。

| 项目 | 第二次实际得分 | 实测证据及扣分 |
|---|---:|---|
| 层次、对齐与可读性 | 25/25 | 两种尺寸的初始、六位码与长设备名，中英混排无横向溢出。[初始](evidence/macos-2026-12-02/desktop/1024x768-01-initial.png) · [匹配成功](evidence/macos-2026-12-02/desktop/1024x768-05-paired.png) |
| 配对引导及核心任务 | 24/25 | 匹配后自动显示绑定入口，测试失败提示实际下一步。评分构建里连接时旧提示尚存，后续已修复并增加断言。[暂不能写入](evidence/macos-2026-12-02/desktop/1024x768-02-input-failed.png) · [绑定后读回](evidence/macos-2026-12-02/desktop/1024x768-06-input-success.png) |
| 离线、权限、过期与恢复 | 19/20 | 错码、取消、撤权、浏览器断连与重连保稿、管理权限失效实测。评分时仍缺当次构建的 120 秒过期，未计该分。[取消](evidence/macos-2026-12-02/desktop/1024x768-04-cancelled.png) · [过期](evidence/macos-2026-12-02/desktop/1024x768-12-expired.png) · [断连](evidence/macos-2026-12-02/desktop/1024x768-08-offline-draft.png) · [重连](evidence/macos-2026-12-02/desktop/1024x768-09-reconnected-draft.png) · [撤权](evidence/macos-2026-12-02/desktop/1024x768-10-revoked.png) · [权限失效](evidence/macos-2026-12-02/desktop/1024x768-11-management-permission.png) |
| 键盘、焦点、对比、辅助标签 | 14/15 | Tab、Shift+Tab、回车、Chromium 可访问性树、代表性文字及焦点颜色对比通过。VoiceOver 实际播报未验。[焦点](evidence/macos-2026-12-02/desktop/1024x768-01b-keyboard-focus.png) · [双视口日志](evidence/macos-2026-12-02/desktop/browser.txt) |
| 窗口尺寸与布局 | 14/15 | 两种尺寸下核心操作可见。1024×768 展开高级设备管理后，底部可滚动，评分时未全部进入首屏。[正常尺寸输入](evidence/macos-2026-12-02/desktop/1440x900-06-input-success.png) · [短窗输入](evidence/macos-2026-12-02/desktop/1024x768-06-input-success.png) |

独立分数保留为实际评分构建的 96/100。最终运行覆盖真实 120 秒过期与双视口，复测了连接成功后清除旧提示。投递硬门槛有受控文稿与真实 VS Code 的目标授权、逐段读回、撤权和幂等证据。正式手机客户端及双物理机仍未完成，整体验收继续开放。

## 8. 按需管理与后台 macOS 输入 · 2026-12-02

在 macOS 26.5.1、Apple Silicon 上运行真实接收器。发送端由 Go `tests/pair-sender` 完成六位码配对，由 Python 测试驱动在带 SPKI 校验的 TLS 1.3 连接上提交 v1 正文。目标是独立 AppKit 进程中的两个真实 `NSTextView` 窗口。接收器具有辅助功能权限，管理操作由 Chromium 执行。

- 正式管理界面仅包含接收、配对、设备和输入设置，管理状态不返回正文。倒计时和待确认期间返回 `503 NOT_READY`，错误的确认 ID 被拒绝。
- 二次确认后关闭管理页，跨过开发编辑器的 5 秒租约周期。三段中文、英文、Emoji 和多行 Markdown 在光标处原样写入，由目标进程直接读回。既有前缀和后缀完整，同 ID POST 回执相同且没有重复插入。前台应用、窗口及文本焦点保持原状。
- 切到另一个窗口时，两个窗口均保持原文，接收器返回可重试的 `503 NOT_READY`。切回原窗口后相同投递 ID 只写入一次。Go 测试另覆盖未确认、确定未写入和读回不确定的持久回执。进程重启后查询或重发原 ID 仍返回 `UNKNOWN`。
- 另用隔离状态目录启动生产进程，验证真实 Keychain、生产根页面、仅本用户可读的管理定位文件、`-open-management` 调用系统浏览器，以及退出后失效。
- Go race、vet、有/无 CGO 测试、独立进程 TLS 烟测、Chromium 开发页烟测和 VS Code 核心测试均通过。

在 `apps/desktop-receiver` 下复跑。需要 Swift 编译器、Python 的 `playwright`/`cryptography`、Chromium 和接收器的辅助功能权限。测试会在倒计时期间激活临时文本窗口，运行时请保持桌面空闲。

~~~sh
CGO_ENABLED=1 go build -trimpath -o /tmp/voice-input-receiver ./cmd/desktop-receiver
go build -trimpath -o /tmp/voice-input-pair-sender ./tests/pair-sender
CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  python3 tests/native_input_smoke.py /tmp/voice-input-receiver /tmp/voice-input-pair-sender
~~~

原生输入烟测使用 `-dev-loopback` 的临时身份和生产管理页 `/manage`，覆盖正式 AX 输入路径。当前正式手机 App 缺少配对和投递接入，仍需真机局域网发现、配对、ASR 生成正文、发送及断线重试验收。TextEdit、浏览器输入框等日常应用兼容性，以及锁屏和输入法组合态尚待实测。
