# GOAL：Voice Input · Desktop Receiver R2.1-A — 独立应用架构与历史能力重建
任务 ID VOICE-INPUT-DESKTOP-RECEIVER-R2.1-A
正式仓库：https://github.com/shopable-ai/voice-input；分支 main；以包含本合同的最新 main 为准，先确认 HEAD、并行提交及已有工作区修改。
## 原始目标（不得漂移）
手机独立语音识别、手势 Markdown、纠错、最终文本，可靠发送至已授权电脑并在明确授权的编辑位置自动输入。恢复历史有价值能力、不复制旧 Python 缺陷。新 Receiver 是独立桌面应用（同仓库，不同 app/module/进程/安装生命周期）；不得把代码混到旧 GameJoyPad Desktop 的 apps/desktop/main.go。保留 R1.22 手机交互与 R1.24 ASR 主线。
## 必读真相层与执行边界
- 本目录 README.md（架构裁决、独立性、ISO01–08，优先于旧 R1/R2 同宿主方案）。
- ../prototype-preview/LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md（LF01–18、LB01–10，已抽取历史恢复源码；不重复寻找旧 handler）。
- ../prototype-preview/DESKTOP-RECEIVER-R2-DESIGN.zh-CN.md（两阶段设计）、DESKTOP-RECEIVER-API.zh-CN.md（共用线协议候选）、DESKTOP-RECEIVER-TEST-MATRIX.zh-CN.md（DR01–48）、ASR-STATE-MACHINE.zh-CN.md §2.3、tests/desktop-receiver-r2/。
- ../desktop/README.md、go.mod、main.go/hotkey.go/菜单栏 helper 仅在具体技术决策需要时只读参考；禁止修改、导入或依赖旧应用。旧源码关键证据已归档，20/20 隔离观察不是生产测试。当前新目录只有文档，未创建生产应用。
## 第一阶段 A：MD 驱动功能重建（本轮优先实际开发）
1. A0 独立工程与基线
   - 核验新路径/并行工作，建立独立 Go module（默认上述 README 候选）、cmd/desktop-receiver/main.go、最小 internal 目录、构建/测试/发布脚本及 README 实际命令。无实测依赖前不堆框架；先 headless 测核心，按需加最小管理 UI。
   - 独立 app ID/进程/安装/配置/凭据/数据/端口/IPC/单实例锁。旧 apps/desktop/ 与 ASR 服务不作为依赖；不复制或修改旧 main.go，不增 --receiver 分支，不占19527/8765，不启用无认证8088。验证 ISO01–07，旧应用未启动/同时运行均测试。
   - LF01–18→代码→接口→验收→实际证据，LB01–10 反向测试，DR01–48 关联；记录 PASS/FAIL/BLOCKED/NOT_STARTED。历史研究不重复。
2. A1 配对、网络与持久化
   - 基于共用 v1 API 实现独立 LAN HTTPS、可信 pin/短时邀请、双方授权、凭据存储、撤销、设备发现/历史地址/身份、可信健康。无安全短码实现则按可信 QR/完整串；不使用 trust-all 或旧 GET。
   - 实现持久 inbox/ledger、严格 schema/UTF8/hash、deliveryId/pairingEpoch/sequence、ACK、状态查询、未派发取消，事务、丢ACK、崩溃、容量、并发、重启与原目标恢复；不静默补发。手机只做必要协议适配，不改原手势/UI/ASR资源主线。
3. A2 核心历史产品能力（不能止于收件箱）
   - 连续真实自动插入：手机最终段、普通文本、换行/H1–H4/列表/待办/引用/加粗、前后缀、修订/全文发送，保持原样中文/英文/emoji。手势上滑有声取消本段，可信静音仅条件撤销上一段。受控编辑器先验证，至少另验证一个用户明确授权日常编辑目标（候选浏览器草稿或原生编辑器）。不能安全支持标 BLOCKED，手动复制降级不算完整恢复。
   - 绑定目标和本地授权、单应用租约、持久 intent/可信 APPLIED/UNKNOWN、焦点变化暂停、无盲删/重复注入/自动提交、真实插入证明；选择 macOS 首次技术尖峰，旧 Windows 能力另实测，不未经验证宣称跨平台。
   - 最小菜单栏/管理窗口；配对、授权列表、启用/暂停、目标状态、最近接收/复制/退出。禁止为了 UI 引入 ASR 依赖或重构旧 app。
4. A3 历史快捷动作
   - LF13/14 单独需求/本地规则/假 launcher 测试，普通语音正文不隐式触发；真实动作须用户明确授权，未决定默认禁用并标未完成；不提供通用远程 execute。未使用历史 helper 不机械迁移。
5. A4 实际验收与提交
   - 在 apps/desktop-receiver 独立执行 go test ./...（含 race/故障注入）、go build ./cmd/desktop-receiver；真实命令、工具链、设备、日志、构建产物、网络/DB/权限证据。真实手机→接收→自动插入→条件撤销；多台电脑/断网/重复/安全测试；无设备或权限标 BLOCKED，不冒充通过。
   - 阶段一通过后再进入第二阶段。不得先扩大范围、用抽象评分或 mock 替代真实能力。
## 第二阶段 B（以 A 的实测为输入，不重复执行 A）
优化目标绑定/常驻界面、按证据扩展原生/浏览器适配器与平台，完善快捷动作（用户确认后）、多设备、安装/升级、性能与资源。记录 p50/p95/p99、失败/UNKNOWN/重复/丢稿和 idle RSS/CPU；实际数据决定优化。严格保持独立应用边界，评估共享中性库需有两个真实消费者与明确合同。
## 发布及质量门
角色化架构设计目标95+，当前自评96（非独立专家或生产验收）；按 README 的扣分及反方否决复审。ISO/LF/LB/DR 实机门禁分别验收，任一越权/误投/误删/重复副作用/伪成功/静默补发/丢稿/旧应用回归或 Receiver 强制依赖 ASR 即否决。
所有有效成果直接提交正式仓库 main；提交前检查最新 HEAD、并行变更，不 force、不覆盖旧工作；回读 SHA/diff 和新目录实际文件。报告完成、未完成、真实证据、扣分、阻塞、下一轮仅差量任务。不把设计文档、参考 fixture 或空目录视为已完成功能。
