# R2.1-A1：独立接收核心实际验收与追踪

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
