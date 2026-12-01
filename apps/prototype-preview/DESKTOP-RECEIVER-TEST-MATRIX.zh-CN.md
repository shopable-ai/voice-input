# Desktop Receiver R1 — 验收矩阵

> R2.1 验收在独立应用 `apps/desktop-receiver/` 实施，[ISO01–08](../desktop-receiver/README.md) 为新增隔离门禁。原 DR01–48 编号保留；P0/P1 是能力门禁，不再表示整个第一/第二阶段；阶段一须验真实自动插入和安全撤销，不仅复制。旧 handler 已由 R2 恢复源码补证（原始发行物/Windows 实机仍未验），见 LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md。

2026-12-01；源码 8c0de46b6c6150a55ded49c2b40b7de793f9fd25。DR01–DR48 均待真实执行；关联上游 T18–T26/T30–T32/T36、PRD A18，不重复 ASR 资源测试。
| ID | 场景 | 通过断言 |
|---|---|---|
| DR01 | 启动/ASR离线 | receiver-only 无录音依赖；DB/TLS/listener ready后才就绪 |
| DR02 | 单实例/端口冲突 | 旧19527不受影响，真实失败 |
| DR03 | 暂停/退出/休眠 | 停止新接收、落盘、无旧应用 |
| DR04 | 首次mDNS/手工 | 候选非授权，正确地址与版本 |
| DR05 | 历史缓存/热启动 | 优先验证已授权最近端点并测对照 |
| DR06 | DHCP/IP复用/同名 | 原pin+deviceId，无改投 |
| DR07 | 跨网同前缀/迟到回包 | 网络代隔离、取消，不越界 |
| DR08 | 防火墙/网络权限 | 清楚降级，手机本地可用 |
| DR09 | QR/手工邀请 | TLS pin、双方批准、凭据持久 |
| DR10 | 过期/重复/拒绝/限速 | 不授予业务token，无泄露 |
| DR11 | MITM/伪发现 | 错pin拒绝，无token/文稿泄露 |
| DR12 | 配对ACK丢失 | 恢复同epoch |
| DR13 | 伪token/epoch/target/sender | 拒绝，不写DB/不输入 |
| DR14 | 撤销/重配 | 旧epoch永不复活 |
| DR15 | 版本/HTTP/跨源 | 拒绝，禁旧GET降级 |
| DR16 | 中文/emoji/Markdown/CRLF | 字节/hash完全一致 |
| DR17 | 空/NUL/坏UTF8/重复key | 拒绝非法、保结构换行 |
| DR18 | 同ID同请求并发 | 唯一 durable record/receipt |
| DR19 | 同ID异hash/元数据 | 409不覆盖 |
| DR20 | 同文不同ID | 两条合法 |
| DR21 | 同sequence异ID/低序迟到 | 拒绝，合法gap |
| DR22 | DB commit前crash | 不ACK，重传正常 |
| DR23 | commit后ACK前crash | 重启同receipt，无重复应用 |
| DR24 | DB满/IO失败 | 不ACK/不推进，不丢手机稿 |
| DR25 | 断线/重连 | 原ID/hash/目标，人工重试 |
| DR26 | 伪ACK/旧revision | 手机拒绝 |
| DR27 | 多电脑切换 | 旧段锁定，其他电脑独立 |
| DR28 | 多手机并发 | 独立ledger，全局应用租约唯一 |
| DR29 | P0手动复制/真实粘贴 | 真实文字一致，receipt仍RECEIVED |
| DR30 | 清正文/旧ID重放 | 保ledger，不复活 |
| DR31 | 本地授权/密码/终端/锁屏 | 默认禁止、不越权 |
| DR32 | 焦点/窗口/控件/IME变化 | 不误投、不激活，保文字 |
| DR33 | 受控编辑器实际插入 | 范围/版本/hash证明才APPLIED |
| DR34 | intent后OS前crash | UNKNOWN，除非证明未应用 |
| DR35 | OS效果后receipt前crash | UNKNOWN，无二次输入 |
| DR36 | UNKNOWN与后续sender | 同目标暂停，其他电脑独立 |
| DR37 | undo与apply CAS | 仅一方成功 |
| DR38 | 手改/文档代/范围冲突 | 拒绝逆操作，合法逆操作可证明 |
| DR39 | 撤权与in-flight | 停止新intent，真实报告未知/结果 |
| DR40 | 剪贴板多格式/竞争/迟读 | 不覆盖用户新值，不安全禁用 |
| DR41 | 恶意Markdown/多行/代码 | 纯文本，不执行/提交/Enter |
| DR42 | 日志/网络包/存储 | 无明文凭据/稿件默认日志，TLS与ACL |
| DR43 | Windows/Linux实际构建权限 | 按平台实机，不凭脚本声称支持 |
| DR44 | 配对/撤权/键盘UX | 低干扰、可读状态、明确批准 |
| DR45 | 压力/限额/慢请求/扫描取消 | 资源有界、不阻塞UI |
| DR46 | 指标/基线对照 | 发现、pair、READY→RECEIVED/APPLIED分位与失败率 |
| DR47 | 证书/密钥/DB丢失/复制 | 原key验证，新key重配，旧epoch不复活 |
| DR48 | 桌面录音/快捷键并行 | 端口/资源隔离，无无关回归 |
## 测试分层与证据
L0 静态证据：本轮关键入口/旧调用侧/手机 HTML 与 PRD 审计；旧 handler 未证。L1 pure reference/历史调用回放：tests/desktop-receiver-r1/，不连接网络/DB/OS，不能替代 Go。L2 真 handler/TLS/SQLite：临时目录、可控时钟、并发、进程 kill/restart、持久 DB/丢 ACK，计划在 apps/desktop-receiver/ 下 go test -race ./...（尚无生产包）；记录工具链/driver/平台/原始日志。L3 P0 实机：至少一部 Android/iOS 与一台 macOS；另加第二台电脑验证发现、DHCP、身份/切换、重启、断网、撤权及真实粘贴。L4 P1：自有受控编辑器、真实范围/版本/hash证据、崩溃/焦点竞争/条件撤销，Windows/Linux分别验证。禁真实第三方应用自动提交/盲删实验。
## 性能
正常/弱网/重启每组合≥100段，冷/热启动分开；单调时钟 READY→durable RECEIVED/可信 APPLIED，p50/p95/p99、失败率、UNKNOWN/重复/丢稿数、RTT、fsync、CPU/RSS；失败样本不能被隐藏。起测目标：热启动可信在线P95≤2s（沿PRD）；正常LAN READY→RECEIVED P95≤350ms，受控 READY→APPLIED P95≤500ms，上游 release→APPLIED P95≤1200ms（AI单列），receiver-only RSS≤80MiB、idle CPU≤1%（按设备测）。均未实测。
## 发布门
P0 DR01–30、37未派发、39接收、41–42、44–48对应范围；P1 DR31–40及各适配器。误投/误删/越权/重复效果/伪成功/丢稿/静默补发一票否决。记录 PASS/FAIL/BLOCKED、环境、commit、命令、日志、实际与预期、根因、复测；fixture PASS 或设计分不是发布门。当前真实构建、设备、DB、网络、OS、权限、应用全未通过。
