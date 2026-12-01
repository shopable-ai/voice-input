# GOAL：Voice Input · Desktop Receiver R2 — 第一阶段历史功能等价重建，第二阶段现代化优化

> **已由 R2.1 新应用执行合同替代，不再直接执行本文。** 最新且唯一桌面 Receiver 实施入口：[apps/desktop-receiver/NEXT.md](../desktop-receiver/NEXT.md)。原 R2 阶段目标保留为历史记录；本文内旧工程复用/同应用部署要求失效。

任务 ID VOICE-INPUT-DESKTOP-RECEIVER-R2；仓库 https://github.com/shopable-ai/voice-input；main；以包含本合同的最新 main 为基线。
原始目标：手机作为独立语音输入设备，自动投递最终 Markdown 至已授权电脑，并可靠输入用户明确绑定的桌面编辑位置。保留原功能、不复制旧 Python 实现，复用现有 Go 项目；不改 R1.22 手机 UI、R1.24 ASR 主线。
先读 LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md（LF01–LF18、LB01–LB10）、DESKTOP-RECEIVER-R2-DESIGN.zh-CN.md、DESKTOP-RECEIVER-API.zh-CN.md、DESKTOP-RECEIVER-ARCHITECTURE.zh-CN.md、DESKTOP-RECEIVER-TEST-MATRIX.zh-CN.md、ASR-STATE-MACHINE §2.3、tests/desktop-receiver-r2/。R1 的旧 handler 缺证已由用户上传恢复源码补充；不要重复旧仓库搜索。当前两 Python AST valid，隔离20/20观察（含缺陷），生产未运行；R2 候选设计96/100（非独立认证/生产分）。
## 第一阶段 A：MD 驱动恢复并真实完成原功能
A0 核验当前 main、已有代码/本地修改、LF/LB/DR 对应关系；将每条需求绑定实现文件/测试用例/实际证据；禁止修改历史源码或启动未经认证的旧 LAN 8088。
A1 在现有 Go 工程实现 receiver-only（ASR不可达也可用）、TLS pin/配对/身份/撤权、发现/缓存/重连、持久 inbox/outbox、严格 schema、ID/hash/sequence、可信 ACK/查询/取消、崩溃和容量；保留19527本机服务。
A2 不以复制作为完成：实际手机→桌面受控编辑器连续自动插入，完成普通段、换行、H1–H4、列表、待办、引用、加粗、最终修订、全文发送、上滑取消与条件撤销。至少再验证一个明确授权的真实日常编辑目标（优先受控浏览器草稿）；不能安全支持则标 BLOCKED，不冒充完全恢复。手动复制只降级。
A3 LF13/14 快捷动作独立恢复：本地白名单、明确意图和确认、配置/假 launcher fixture；外部真实动作须获本地明确授权才验证，用户未确认是否恢复时默认禁用，保留未完成项。不引入任意 execute 或文本前缀隐式动作。未调用遗留 helper 不迁移。
A4 实际 go test/build、DB kill/restart、丢ACK/重复/乱序/撤权/焦点竞争/中文emoji/Markdown、旧缺陷反向测试、真实手机和桌面证据；每项 PASS/FAIL/BLOCKED/NOT_STARTED，未真机不声称功能完成。完成并核验 main 提交、剩余差量。
## 第二阶段 B：第一阶段证据基础上的现代化实现
B1 结合实际瓶颈与用户日常编辑器，精简菜单栏/托盘、一次目标绑定/持续输入、明确切换/暂停，不重复原功能研究。
B2 按 T1/T2/T3 能力分级扩展浏览器/原生适配器；逐平台真实验证输入、焦点、权限、剪贴板保护、条件逆操作与故障未知结果。缺原子能力降级，不盲粘贴或删除，不自动提交消息。
B3 仅在动作需求确认后完善独立动作库；多手机/多电脑及性能优化，按 DR01–DR48 实测 p50/p95/p99、失败率/UNKNOWN/重复/丢稿、系统资源。
B4 多角色评审、反方攻击与否决门禁；目标设计/实际验收95+，分开评分，严禁凑分。提交 main，核验 SHA/diff/测试证据，后续提示词只含未完成差量。
