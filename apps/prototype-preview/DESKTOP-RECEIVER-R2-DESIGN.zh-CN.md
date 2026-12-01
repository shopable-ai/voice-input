# Desktop Receiver R2 — 基于已恢复历史需求的现代化方案

> **R2.1 架构裁决（2026-12-01）**：桌面接收器为同仓库内独立应用，正式实现目录 `apps/desktop-receiver/`，唯一后续执行入口 [NEXT.md](../desktop-receiver/NEXT.md)，目录及依赖边界见 [README.md](../desktop-receiver/README.md)。旧 `apps/desktop/` 为独立 GameJoyPad Desktop（录音/ASR/编辑器/快捷键），本专项只读参考，不在其 main.go、internal、配置、构建或进程中增加 Receiver。此前 R1/R2 的同宿主/同进程/旧工程内 receiver-only 分支等建议已废止。历史源码事实与共用通信/可靠投递契约仍有效；阶段一须验证真实自动输入及条件撤销，手动复制仅降级。

2026-12-01；前序 c3b8ff386fcaa1598dab97bedc07de8e6d476e00。本文件调整 R1 分期与产品优先级；保留 DESKTOP-RECEIVER-API/ARCHITECTURE/TEST-MATRIX 作为安全与可靠交付基础。原始功能基线 LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md；旧 handler 已提供恢复版本。禁止复制旧实现。手机 R1.22、R1.24 保持不变。
## 1 产品真相
不是手机发文件给电脑的收件箱；而是手机充当独立语音输入设备，用户通过手势快速格式化，文本尽可能立即进入已授权电脑的明确输入位置。旧代码已证明尝试 Ctrl+V、实际回车/删除、动态修订与快捷动作。这修正 R1 把自动输入完全留到 P1 的不足：阶段一必须有真实自动插入（受控目标）和条件撤销；手动复制只是降级，不是完整产品。
## 2 两阶段交付
### 第一阶段 A：原功能重建（MD 驱动、可运行）
A0 固定来源、LF/LB 需求矩阵、golden fixture、受控测试编辑器；不直接运行旧 0.0.0.0 服务，不修改上传旧源码。
A1 在 apps/desktop-receiver/ 新建独立 Go 应用及核心，独立于录音、ASR/Python；TLS pin/配对授权、发现、历史设备、持久 inbox/ledger、严格字段/序列/ACK/取消。按 R1 API，不再发旧 query；P0 构建 macOS，随后 Windows 原生验证，历史 Windows Ctrl+V 仅参考。
A2 受控编辑器/本产品 WebView 明确会话绑定，直接 apply transaction，文本插入、换行、H1–H4、列表/待办/引用/加粗、同段修订、全文、上一段撤销；三段连续真实自动输入，用户不每次复制。UI 显示已接收/已插入/待确认。受控编辑器不能冒充任意外部应用，阶段一另选择至少一个用户日常真实编辑环境（优先浏览器草稿适配；或原生编辑器）建立实际已授权输入证据；若无法安全证明，降级手动并标该项 BLOCKED，不宣布全部旧体验恢复。
A3 语音快捷动作从正文拆分：搜索/打开应用/目录，独立结构化 actionIntent、桌面本地白名单、明确用户确认、假 launcher 合同测试；实际外部启动仅用户明确批准后在自有环境验收。不得把旧配置的文本前缀直接变成无确认自动命令。若用户不再需要，明确标为经确认移除，不默默遗漏。未调用 helper 不要求迁移。
A4 运行 LF01–LF18、LB01–LB10 与 DR 对应矩阵；真实手机→真实 receiver→受控编辑器/明确实际目标，故障/重复/断网/重启/错投等门禁；所有不确定/未获授权路径不执行；交付代码+实际日志。阶段一是能力等价而非 bug 等价。
### 第二阶段 B：重新设计高效率体验（不再重复恢复）
B1 菜单栏/托盘轻量常驻，默认最近授权电脑；本地绑定目标只做一次，允许连续输入会话，焦点变化/锁屏/目标关闭/撤权失效自动暂停；用户可在本地明确切换绑定。避免每段重复确认但禁止无目标盲粘贴。
B2 适配器按证据分级：T1 本产品编辑器/浏览器草稿事务可证明应用和范围逆操作；T2 原生 AX/UIA/AT-SPI 能明确定位并验证目标时按应用准入（探测可写/编辑控件/版本）；T3 不支持事务或可验证输入的应用只允许用户主动复制/粘贴，或本地显式逐次确认的受限实验，不标 APPLIED，自动模式不启用。不同平台不做虚假通用兼容。外部浏览器扩展仅用户明确授予站点/页面/控件，不需要新发布产品，评估与现有扩展/原生 bridge 的最小集成，禁止触发 submit。
B3 自定义动作库（若阶段一确认保留）：本地规则编辑、字面匹配、搜索模板、应用/目录选择、预览/确认、撤销授权与审计；独立于文本链路，不让 ASR/AI 决定是否执行。
B4 多台电脑/多手机、跨网缓存性能、受控目标切换、原生支持矩阵、实测 p95/p99；不增加无用日志界面、不引入云依赖。
## 3 核心架构与三种目标
Phone: ASR→Final/Format→Outbox→TLS/Identity→Receiver durable Inbox→ApplyCoordinator→Adapter→receipt。
新 Go 应用拥有独立 module、cmd/desktop-receiver/main.go、生命周期、配置、凭据、数据库、发布包与独立监听；核心 internal/receiver、internal/platform、internal/ui 按实际依赖拆分。旧 apps/desktop 的 macOS helper/WebView/构建仅只读参考，不导入 funasr-demo，不共享旧配置/运行/发布，不复用 hotkey.go 盲粘贴、不对外开放19527。架构裁决见 ../desktop-receiver/README.md。
编辑器事务 Apply(snapshot, targetAnchor, localConsentGeneration, operationId)；目标绑定设备、sender、epoch、app/process instance、window/document generation、element、revision、range/hash；空选区默认插入，替换需明确用户意图和可验证范围；唯一 apply lease，真实可证时 APPLIED，不能证明时 UNKNOWN 并暂停。撤销以实际插入段/分隔符为单位，与手机上滑语义一致；非事务 OS effect 前 durable intent，重启不可盲重放。旧 doEnter 转纯文本换行；旧 doDelete 不等同键盘；旧 action replace 不处理未确定文本跨端修订。
系统剪贴板是全局共享资源；Apple changeCount 可检测所有权变化，不提供通用原子 CAS；AXIsAttributeSettable 只证明属性是否可改，不保证通用范围事务；Windows UIA 多种 pattern 的可写能力因控件而异。参考 https://developer.apple.com/documentation/applicationservices/1459972-axuielementisattributesettable ，https://developer.apple.com/documentation/appkit/nspasteboard/changecount?changes=_1 ，https://learn.microsoft.com/en-us/windows/apps/dev-tools/winapp-cli/ui-automation 。逐平台验证，不从文档推断本项目已可用。
## 4 API 决策
继续 R1 v1 Delivery/Receipt：deliveryId/segmentId/senderId/targetDeviceId/pairingEpoch/sequence/payload/payloadHash/formatVersion，严格 JSON/UTF8/hash，kind segment/draft。R1 /v1/pairing、/health、/voice-input/segments、/undo、/operations 保持候选，不立平行协议。无需旧 GET 兼容；历史 fixture 仅离线翻译用于测试。阶段一先完成协议与受控 adapter。
历史搜索/启动是不同能力域：不加到普通文本 Delivery，也不复用 format/undo。阶段一由本地动作注册/受控 fake 验证，候选 ActionIntent {operationId, actionId, typedQuery?, targetDeviceId, pairingEpoch, explicitUserIntent:true}；仅已授权且本地明确批准的 allowlisted capability，可搜索 HTTPS 模板（严格 URL encode）或打开本机固定选择的应用/目录；不接受远端路径、任意 URL、脚本、命令行或按键。explicitUserIntent 只是请求声明不是授权证明。网络路由需独立 threat model/权限/本地确认/幂等评审，本轮不定版，不在现有 receiver 打开任意 execute 接口；若确认不需要快捷动作，阶段一仅恢复文档/fixture。
## 5 历史 R2 功能迁移方案比较（独立应用选址由 R2.1 裁决）
角色化评分（设计评审，不是独立专家或生产测试）。权重原功能覆盖25、效率25、安全可靠25、工程复用15、维护/测试10。
| 方案 | 覆盖 | 效率 | 安全可靠 | 复用 | 维护 | 总 |
|---|---:|---:|---:|---:|---:|---:|
| A 原 Python 修复+直接发布 |22|23|10|8|5|68|
| B R1 先收件箱/手动复制，自动输入后期 |18|15|24|14|9|80|
| C 纯通用模拟粘贴/前台跟随 |23|24|12|12|6|77|
| D 原功能 MD 基线+Go 独立模块+受控自动输入+按证据扩展 |25|24|24|14|9|96|
选择 D。设计估分96/100，仅针对能力、分期、风险门禁、架构和可追踪性；扣4：真实外部编辑器覆盖与首次配对效率1、跨平台/OS 崩溃与安全证明1、新应用 Go 打包与平台权限1、完整契约与实机测试尚待1。R1 93 是当时不同权重及证据不足下的自评，不是实际测试分；96 不代表生产达到95。生产验收仍未完成，不用主观评分掩盖阻塞。
多角色反方：产品质疑只做复制→阶段一要求真实自动输入；历史兼容质疑丢失动作→LF13/14独立恢复、需明确决策；ASR质疑逐次更新→最终段唯一快照；桌面质疑通用注入→能力分级、目标绑定与降级；网络质疑重连→原身份+原ID+用户恢复；安全质疑自动动作→普通正文永不触发、桌面白名单/确认；测试质疑 mock→真实设备/编辑器/DB层独立验收；运维质疑两个应用→同仓库独立构建/发布/运行、共享协议而非进程，无ASR依赖。误投/误删/越权/重复副作用/伪成功/静默补发/正文触发动作/已确认内容丢失任一否决。
## 6 设计与实施证据边界
阶段一未实施生产 receiver；原恢复源码20项隔离断言证明旧函数行为（含缺陷），不是 Windows 运行。阶段二为新版候选设计，依赖阶段一实机证据；数字短码、自动剪贴板恢复、全平台通用输入、无感通用撤销均不得承诺。需要确认用户日常目标应用（可先自有编辑器与受控浏览器草稿）及是否恢复快捷动作；不因缺偏好阻塞安全基础实现，未确认动作默认关闭。
