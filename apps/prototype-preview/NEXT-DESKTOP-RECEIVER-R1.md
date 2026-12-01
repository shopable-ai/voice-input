# GOAL：Voice Input · Desktop Receiver R1 — 从手机端与历史接口反推桌面接收端、配对及可靠输入契约

> **R2.1 架构裁决（2026-12-01）**：桌面接收器为同仓库内独立应用，正式实现目录 `apps/desktop-receiver/`，唯一后续执行入口 [NEXT.md](../desktop-receiver/NEXT.md)，目录及依赖边界见 [README.md](../desktop-receiver/README.md)。旧 `apps/desktop/` 为独立 GameJoyPad Desktop（录音/ASR/编辑器/快捷键），本专项只读参考，不在其 main.go、internal、配置、构建或进程中增加 Receiver。此前 R1/R2 的同宿主/同进程/旧工程内 receiver-only 分支等建议已废止。历史源码事实与共用通信/可靠投递契约仍有效；阶段一须验证真实自动输入及条件撤销，手动复制仅降级。 **本文件仅为历史研究执行合同，不再直接执行。**

任务 ID：VOICE-INPUT-DESKTOP-RECEIVER-R1
正式仓库：https://github.com/shopable-ai/voice-input
分支：main；调研基线 c1dd995113260571db1abcccd43c56188509d073，以执行时最新 main 为准。
本专项与 R1.24 手机 ASR 实施并行；不替代 NEXT.md 的主线入口，不重复 ASR 历史审计，不修改已确认的 R1.22 手机 UI。

## 0. 原始产品目标
手机独立完成语音识别、手势 Markdown 排版及可选纠错；用户选择已授权电脑后，每个最终确认段自动投递到该电脑。桌面端负责被发现、配对、持续接收、可靠反馈及经授权交给用户指定编辑环境。手机没有配对也可独立使用。本专项首先逆向研究和设计桌面端，输出可实施且可验收的合同，不把设计、模拟、接口建议当作生产功能。

## 1. 真相层与现有证据（先读已知，按缺口查）
- apps/prototype-preview/PRD.md §2、§6.1、§6.2、§6.2.2、§11；voice-input.html（当前仓库 blob f6dd814785f467c5ece1a142e242c2719cd72326，标题 R1.19；R1.22 原文件未核实）；HISTORICAL-ASR-AUDIT.zh-CN.md；ASR-DELIVERY-PRD.zh-CN.md；ASR-STATE-MACHINE.zh-CN.md §2；ASR-DELIVERY-TEST-MATRIX.zh-CN.md；NEXT-R1.24-ASR-DELIVERY.md。
- 固定历史 TodoUser repo shopable-ai/todo-user commit 4edb7d0b59f008684c43f6c6213cf46d8d6e548b 的 src/modules/todo/views/document-ai.vue：L699–761 checkAlive/autoCheckAlive，L791–863 sendText/add2Md，L910–929 delaySend，L949–978 setConfigPC；L443起 onShowCode，L480–482 Socket sendGroup 注释；L346–380 配置持久化。历史 GET /text/input query：text/origin/action/preEnter/doEnter/doDelete/wrapper/prefix/postfix/reSend，timeout 1000ms；旧健康探测与输入共用入口，旧接收器真实实现、响应语义、注入、ACK、幂等、撤销及配对均未证。必要时读具体函数、构建历史请求 fixture（不对真实编辑器发测试旧 GET）；不重复上轮无结果的组织全量搜索。
- apps/desktop/README.md 已确认 Go WebView 应用及 macOS helper，现有 build/start/config；优先核查 apps/desktop/main.go、hotkey.go、main_standalone.go、main_fyne.go、service/hotkey_server.go、ui/、AiPromptHelper/macos/、index.html、go.mod 和现有平台脚本。hotkey_server.go L45–68 监听 127.0.0.1:19527，/toggle-voice-popup、/start-recording、/stop-recording、/health、/status 是本机录音控制；main_standalone.go L741–742 注册 / 和 /ws，主要 ASR。不是已证手机接收端，禁止直接对 LAN 暴露旧快捷键服务。判断哪些入口实际构建及哪些为遗留，按真实文件与行号建立追踪矩阵。
- 上轮 S01–S12 手机资源层问题由实际源码+替身复现，T01–T56 是生产验收合同，均未完成；桌面专项不重复修手机采集层。旧 /text/input handler 与 R1.22 原文件仍 BLOCKED；只有具体旧仓库/授权设备线索才有限补查。
- 每条结论标 SOURCE（代码证据）、INFERRED（行为推导）、PROPOSED（新版设计）或 BLOCKED（缺证），附源文件/commit/行号。旧参数并不证明服务实际行为，新版接口名/端口/状态码均属建议，最终须校验。

## 2. 执行任务树
A. 从调用端逆向接口与功能
    A1. 按用户操作→手机入口/调用→请求字段与默认值→推断接收端职责→响应证据→失败路径建立映射，覆盖扫描、配对、在线检查、切换电脑、自动投递、人工全文发送、断线、同 ID 重试、撤销、解除配对。
    A2. 对旧 text/origin/action/preEnter/doEnter/doDelete/wrapper/prefix/postfix/reSend 建字段矩阵：值域、组合、操作次序、空值、编码、多行/中文/Markdown、append/replace/delete 的真实调用侧语义、响应和未知项；回放至纯记录假接收器验证序列，不能把 mock 当旧真实服务。新版默认发送最终完整 Markdown，不直接执行历史删除/替换指令；是否需旧客户端兼容另评审，默认不开旧未认证 GET。
    A3. 审计当前 Go 桌面应用入口、平台能力、剪贴板/焦点/权限、可复用 UI/服务/构建、常驻生命周期；输出已有/可复用/需新建/不应复用表。
B. 产品形态与交互
    B1. 对比现有桌面 App 内置独立 receiver 模块、轻量独立常驻进程、复用历史服务等，按安装成本、资源、平台、可靠性、安全、可维护性评分；优先复用现有 Go 工程但不预设结论。建议 macOS 先验证（须确认实际可用环境），保留 Windows/Linux 平台适配。
    B2. 最小可用流程：启动/后台常驻→显示电脑名称与短时配对码/二维码（选择最简可靠方案）→手机同网发现→双方明确授权→手机发送→接收并保存→复制/用户手动粘贴→可选启用快捷插入。桌面常态保持轻量，不把完整手机端语音 UI 或知识库照搬；配对与已授权手机管理、服务状态、实际接收/失败、接收内容复制、授权撤销、开机启动选项；历史接收记录仅做可靠恢复所需，普通 UI 不堆日志。P0 接收与复制；P1 经明确授权的自动写入剪贴板/向目标编辑位置插入（默认不得改剪贴板或按发送键）；评审对原产品快速输入目标的适配。提供至少两个桌面紧凑布局方案/交互原型（如确有必要，单独新增预览，不覆盖手机 HTML）。
    B3. 区分电脑端自行录音的已有功能与手机输入 receiver；新模块不重复执行 ASR 或 AI，也不擅自再次格式化。
C. 发现、配对、安全与连接契约
    C1. 比较 mDNS/DNS-SD、已知地址优先探测、受限补充扫描和手工地址；沿 PRD §6.2.2 分离历史缓存、在线会话和可信身份；电脑广播最少信息，广播不是授权，DHCP/换网不改变设备身份。服务只对用户允许的局域网开放，独立端口/监听器与 loopback 快捷键服务隔离，支持防火墙、局域网权限、版本不兼容诊断。无公网自动开放。
    C2. 选择经过审查的加密认证与配对方案，短时一次性码/二维码绑定真实端点和双方确认，认证失败限速、防暴力/重放/MITM、凭据安全存储、稳定 deviceId + pairingEpoch、撤销及恢复；不自行发明密码学。对公开发现/健康仅返回最少非敏感信息；文稿/凭据不进入发现请求或默认日志。
    C3. 输出正式接口定义（可评审建议而非历史事实）：GET /v1/device/info（发现/版本/能力最小响应）、POST /v1/pairing/...（配对握手/确认按选型）、GET /v1/health（区分可达和认证可用）、POST /v1/voice-input/segments（已有主线建议）、GET /v1/voice-input/segments/{deliveryId}（可信查询）、独立撤销操作及状态查询、解除授权；可选择等价 RPC/WS，避免不必要接口。每接口写认证/授权、请求响应 JSON schema、错误码与状态、超时/重试、大小和速率限制、版本协商、幂等、日志脱敏、字段追溯和可执行 fixture。配对码不能长期当 Bearer token；不要凭空指定真实端口。
D. 可靠接收与文字应用
    D1. 与 ASR-STATE-MACHINE §2 共用 deliveryId/segmentId/senderId/targetDeviceId/pairingEpoch/sequence/payload/payloadHash/version，定义规范 UTF-8/hash、同 ID 同 hash 去重、异 hash 冲突、可信 ACK，持久 inbox、序列、重启、容量和重放退休约定；手机 outbox 与桌面 inbox 输入输出契约一致，禁止平行定义冲突版本。
    D2. 区分 RECEIVED（持久接收）、APPLYING（副作用前持久 intent）、APPLIED（可信实际效果）、UNKNOWN（作用不确定）及明确未应用。应用动作按设备/发送者约定顺序执行。网络重传或查询不得导致再次 OS 输入；非事务 OS 注入崩溃窗口默认 UNKNOWN 并阻断该目标后续实际应用，可信消解或用户明确跳过才继续。离线重连仅原身份，不能静默补发。
    D3. 比较接收器内复制、授权剪贴板、原生辅助功能/平台 API、剪贴板+粘贴、浏览器扩展等途径；macOS Accessibility/TCC、Windows/Linux 能力以真实环境验证为准。焦点/应用/窗口/编辑控件变化、受保护输入、权限不足时停止并保留已接收文字；不能证明插入即不声称 APPLIED。不得自动执行 shell/命令或在 ChatGPT 等应用按发送/提交键。剪贴板还原需核对所有权/版本，不能覆盖期间用户的新剪贴板。
    D4. 撤销独立 operationId 与目标/范围/version/hash/原 deliveryId；未派发可 CAS 取消，在途/UNKNOWN 先查询；已应用只有可证明条件逆操作才撤销，缺能力返回拒绝，禁止盲发 Ctrl+Z 或退格。传统 append/replace/delete 不直接暴露为任意桌面控制能力。
E. 测试与验收
    E1. 构建调用侧 fixture、接口契约测试、受控接收器/编辑器、可控时钟、持久 DB 崩溃点与故障注入设计；明确实际运行的层级，保存命令、原始日志、基线、设备/环境/提交，缺依赖标 BLOCKED。
    E2. 覆盖首次发现、手工地址、配对成功/错误码/过期/拒绝、未授权与重放、身份冲突、换网/DHCP/缓存/重启、撤销授权、版本不兼容、多手机/多电脑、同文字不同 ID、重复 ID/hash 冲突、丢 ACK、乱序、电脑掉线/崩溃、队列容量、焦点变化、剪贴板竞争、实际插入证明、未知结果、安全撤销、日志隐私。
    E3. 使用自有受控文本编辑器证明实际文字插入，至少一部真实手机和一台授权电脑做端到端验收；多平台声明分别验收。记录发现到可信在线、pair、ready→RECEIVED→APPLIED p50/p95/p99，指标为实验目标非结论。没有真实手机/接收器不得用 mock、HTTP 200 或在线状态替代生产验收。
    E4. 多专家角色：产品、移动/桌面架构、Go/平台、网络与安全、可靠交付、测试与 UX；反方质疑旧接口兼容、未授权 LAN 服务、焦点竞争、幂等副作用、跨平台和过度设计。目标设计自评 ≥95/100，有权重扣分和证据限制，不冒充独立专家会议；误投、误删、重复 OS 副作用、越权、伪成功任一否决。

## 3. 交付与范围
在 apps/prototype-preview/ 下优先形成 DESKTOP-RECEIVER-PRD.zh-CN.md、DESKTOP-RECEIVER-API.zh-CN.md、DESKTOP-RECEIVER-ARCHITECTURE.zh-CN.md、DESKTOP-RECEIVER-TEST-MATRIX.zh-CN.md；必要时独立 preview/测试 fixture/证据目录。若已有同职责文件则合并，协议共用项回链 ASR 文档，避免重复真相。提交前核验 main，无覆盖并发修改；将有效成果写入正式仓库并回读 commit SHA。首轮为研究、需求、接口和架构合同，不擅自修改手机 UI、旧项目或上线未认证 LAN 服务；若需真实验证可做隔离的受控最小实验，不声称实现已经完成。后续实现任务单独列出依赖、P0/P1、代码位置和验收门禁，保留 R1.24 主线。
最终报告：事实/推导/建议/阻塞；旧接口反推矩阵；现有组件复用决策；桌面核心功能与 API；最小链路与安全门禁；综合/分项评分；完成/未完成、实际测试证据、仓库 SHA 和只含剩余差量的下一轮任务。
