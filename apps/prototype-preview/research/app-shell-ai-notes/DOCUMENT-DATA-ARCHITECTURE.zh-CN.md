# Local-first 数据架构 / 合同 v1（提案）

## 权威和实体
保留 packages/voice-input-core/localDraftJournal.js 的 vi_document、vi_operation、vi_voice_snapshot；vi_document.body/revision/generation 为本地权威。增加 vi_document_meta(doc_id PK FK, title, kind, created_at, updated_at, owner_scope, favorite, deleted_at, sync_opt_in)，vi_document_revision(doc_id, revision, generation, parent_revision, body_hash, body, title, metadata_snapshot, source_op_id UNIQUE, created_at)，vi_sync_outbox(op_id PK, doc_id, owner_scope, device_id, base_server_version, local_revision, payload_hash, payload, state, attempt, next_retry_at, created_at)，vi_sync_cursor(owner_scope, cursor)，vi_recovery_draft(doc_id, expected_revision, text, title, updated_at)。现有 segmentStore 表保持唯一权威，不复制原文到第二套可变表。新增外键/索引须在迁移测试中验证。

| 合同 | 必填字段及约束 |
|---|---|
| Document | id(UUID，新稿；旧 local-draft 特例), ownerScope(本地安装或已授权账户), title, kind, bodyMarkdown, createdAt, updatedAt, generation, localRevision, serverVersion|null, deletedAt|null, favorite |
| DocumentRevision | documentId, generation, revision, parentRevision, bodyHash, markdown, title/meta, sourceOpId, createdAt；不可变，恢复创建新 revision |
| VoiceSegment | segmentId, operationId, sessionId, documentId, documentGeneration, baseRevision, seq, targetId, formatIntent, rawText, correction/AI candidate, adoptedText, finalRevision, identityHash, lifecycle; 沿用现有 identity、保护校验 |
| SyncOperation | opId(UUID), documentId, ownerScope, deviceId, baseServerVersion, localRevision, payloadHash, kind(UPSERT/TOMBSTONE/RESTORE), body/meta snapshot, status, retryAt |
| DeliveryOperation | 独立既有 outbox，operationId, frozen targetId/auth generation, payloadHash, immutable final text, delivery status / receipt; 不读取活动文档或同步状态。UNKNOWN 不能盲重发。 |

本地 revision 是每文档的 CAS 版本，serverVersion 是服务端每文档条件提交版本，不混用；generation 用于现有清空/撤销/失效身份，删除与恢复不靠 clear。SQLite journal transaction 是原子性边界；revision 记录和 sync outbox 必须在正文同一事务内写入，不得发生提交后漏队列。检查现有 journal.tx 内外嵌套策略，优先引入 transaction 内部 hook/单事务接口而非嵌套 BEGIN。标题/收藏/删除也是 CAS 元数据版本；语音 append 顺序由现有 journal 管理。

## 无损迁移
1. 先读 schema_version/PRAGMA、校验 integrity，关闭捕获/投递新增入口，保持旧 db 备份并验证可恢复；不上传。
2. 单事务创建新增表/索引；若 local-draft 存在，保留 id、body、revision、generation、next_seq、resolved_seq、last_voice_op、所有 operation IDs/confirmation/refinement/outbox；新增一条 metadata 和当前基线 revision（历史不可推造）。未完成操作仍关联原 ID。禁止改主键/clear/重新导入导致重复。
3. 建立 activeDocId=local-draft（仅 UI 偏好）。没有旧库时仅创建一份空稿；重复迁移 INSERT-if-absent，按 schema marker 校验后提交。新增文档 UUID。未来若账户绑定要求全局 ID，使用稳定 ownerScope+local ID → server UUID 映射，不能原地修改旧操作键。
4. document(id)/pending(id)/pendingFinal(id)/trialSegments(id)/choose/flush/confirm/restore 等参数显式；捕获端在 reserve 读取当前文档一次，后续从 frozen operation identity 查 docId，不读 UI 当前值。回调按 ID 刷新 view。
5. migration 中断、磁盘满/损坏/旧 schema、重复运行、待确认段、撤销、历史版本和真实 native/Web SQLite 分别测试；失败回滚，保持只读或旧版恢复路径；不得 silent reseed。

## 同步接口（未搭建）
授权按 ownerScope 绑定服务端主体并校验文档归属；本地匿名无需账号；云端明确 opt-in，撤销后停队列但保留本地。建议 push(operation) -> APPLIED(serverVersion, receipt) / DUPLICATE(same receipt) / CONFLICT(remoteVersion, snapshot) / REJECTED(code); pull(cursor, limit) -> changes, nextCursor。TLS、鉴权、大小/类型校验、加密本地凭据、最小上传，仅明确选择的文档最终 Markdown/元数据，不上传录音、原始 ASR、词库、授权信息、诊断日志。模型授权和同步授权分别管理。

服务端对 (ownerScope,opId) 持久唯一幂等账本，重复 hash 相同返原 receipt，hash 不同拒绝；compare baseServerVersion 原子 CAS 同时存 receipt。丢 ACK 使用相同 opId+hash 查询/重放，不创建新操作。每文档 FIFO，指数退避+jitter，网络/5xx 可重试，401 停待重新授权，409/412 进入 CONFLICT。客户端确认时按 opId CAS；若本地已有更高版本只更新 ack/base，不覆盖正文。pull 只在本地无未决修改/语音及匹配版本时应用；否则保留两版、显式解决，不靠时间戳覆盖。cursor 和应用变更同事务。跨设备删除冲突不自动复活；冲突可保留副本或人工合并再基于最新 remoteVersion 提交；tombstone 留存策略需单独决策。分区、重复、掉线、重启、并发、乱序、权限撤销均需故障注入。

## 投递独立
仅 local target 执行本地稿追加；已授权 computer target 按原发送合同，允许用户明确的本地留稿但禁止因同步自动发送。既有电脑投递门禁保持关闭直到真机验收。云 ACK 不是电脑 APPLIED/PROVED；桌面成功不代表云保存；电脑失败不触发盲目重新发送。

