# R3.1 数据边界与架构决策（候选）
决策：C，独立语音引擎 + 可恢复单一当前稿 + 可选 Cloud-authoritative SaaS 文档。首发可只做 D（核心输入＋当前稿），后续加 C 的 SaaS 服务，不引入完整 Local-first 文档复制体系。已有本地保护保留，不迁移删除。
## 比较
评分是角色设计估计，0–100 非实测。列分别为效率/操作简洁/文稿安全/投递可靠/维护成本/跨端编辑/弱网/隐私存储/商业化，算术均值：
| 方案 | 效率 | 操作 | 安全 | 投递 | 成本 | 编辑 | 弱网 | 隐私 | 商业 | 均值 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A 完整 Local-first |90|76|96|94|60|92|94|72|64|82.00|
| B 全部 Cloud-first |65|83|85|72|87|94|60|76|89|79.00|
| C 独立输入+当前稿+可选 SaaS |97|97|94|95|91|95|96|94|95|94.89|
| D 纯输入+当前稿 |98|98|94|96|98|40|98|98|66|87.33|
A 的离线优势被全量副本、outbox、冲突、迁移和成本抵消；B 让云/登录成为核心可用性风险；D 最轻首发但无跨端长期文档。C 的边界有额外接口和授权成本，尚待验证。
## 数据职责
| 数据 | 权威/生命周期 | 是否必须 |
|---|---|---|
| 临时转写、候选、原始音频 | 现有原文快照和必要恢复缓冲；音频在获授权的失败恢复需要时保留，成功后最小化；禁止默默上传云笔记 | 必要保护 |
| 未决语音/投递 | 原有 segmentStore、journal、outbox、operationId/身份/hash/状态；直到明确处置，不能为短期清理误删 | 必须 |
| 近期成功输入 | 当前会话按目标最近一段内存可见/复制；重启不要求显示 | 可短期 |
| 成功正文长期历史 | 默认不追加当前稿或正式文档、不默认建历史库；如将来增加可选历史，留存期/删除由用户决策 | 可选 |
| 当前稿 | 现有 local-draft SQLite journal，body/revision/generation 与相关操作身份；自动保存与恢复 | 必须 |
| SaaS 文档 | server ownerId+UUID,title,markdown,revision,createdAt,updatedAt,deletedAt；独立服务端权威 | 用户显式创建后 |
| SaaS 未保存编辑 | 必要的本地恢复缓冲：docId、baseRevision、内容、时间，ACK 后清除；不形成全量离线镜像 | 必须保护未确认稿 |
既有真实数据、快照、操作/回执不得擅自清理或迁移；新留存策略只针对未来写入，需显式批准且先审计旧保留合同。失败和未知不能按正常历史 TTL 删除；音频保留必须受权限、容量和隐私策略约束。
## 业务与接口
起录冻结 segmentId/sessionId/operationId/seq、targetId、authGeneration 和 profile；本地分支沿用 local-draft documentId/generation；电脑分支保留既有身份字段但不创建/更新正式 SaaS 文档。松手冻结格式，最终文本与 hash 不可变。每已授权目标保持 FIFO，前一项 UNKNOWN 阻止该目标后续执行；跨设备可独立，起录期间禁切换，松手/lease 释放后新任务才可选新目标。电脑接收端校验授权与焦点/会话绑定；不能证实当前目标编辑区域时停待用户处理，不把 RECEIVED 当 APPLIED/PROVED。仅已确认未执行可同 ID/hash 重试，ACK 丢失查回执，不盲重发；不自动按 Enter/提交消息。云笔记故障不影响本地/授权 LAN 输入；若实际选用云 ASR/模型，网络需求单独提示。
本地稿通过现有 journal 原子追加、编辑 CAS、原文/撤销保护，不新增多文档 migration、revision table、sync cursor/outbox。保留所有既有存储和投递门禁；若已有未决段需原机制恢复，禁止直接替换或清空。
SaaS 服务未来最小接口：GET /documents（分页、搜索）、POST /documents（显式创建，clientMutationId 去重）、GET /documents/:id、PATCH（If-Match revision + clientMutationId，原子校验 owner/version 与保存回执）、DELETE（软删除）、restore（期限待定）。服务端鉴权按 ownerId 隔离，TLS、容量限额、凭据保护、最小内容上传；不上传语音历史、音频/原始 ASR、词库、诊断或配对凭据。账号与模型授权分离；无账号不影响核心。编辑约500ms防抖，失败保留未确认缓冲；409/412 提示保存副本/导出后重新加载；不默认 CRDT、全量历史、后台双向合并、同步状态面板。并发只需要基础 CAS，ACK 不明先查询/同 mutationId 安全重试。退出或清除缓存前告知未保存，不能仅靠 beforeunload。
尚未实现真实服务/事务/身份迁移/焦点证据；建议保留简化决策但不宣布验收通过。

## R3.2 决策补充
用户已认可 D→C 分阶段。见 [架构基线及计算位置备选](PRODUCT-ARCHITECTURE-ROADMAP.zh-CN.md) 与 [产品架构图](product-architecture-roadmap.svg)。本文目标逻辑架构不强制处理发生在手机本机；电脑端模型服务作为独立可选 provider，现有 receiver v1 最终文本不可变合同不变。先 D0/D1 简单真实闭环，再按实际瓶颈引入 D2 并行与 AI，SaaS 是后续独立扩展。M2/M3 不得视为已实现、已获准启用或已过模型门禁。
