# Desktop Receiver R1 — 通信协议 v1（候选）

> R2.1 实现所有权：[独立 apps/desktop-receiver](../desktop-receiver/README.md)，不得接入旧 apps/desktop；API 字段与安全语义不变。下文 P0/P1 表示能力门禁，按最新 [NEXT.md](../desktop-receiver/NEXT.md) 的阶段一必须覆盖接收、真实受控自动插入及条件撤销；手动复制不是完整阶段一。

2026-12-01，源码基线 8c0de46b6c6150a55ded49c2b40b7de793f9fd25。PROPOSED；与 ASR-STATE-MACHINE §2.3、ASR-DELIVERY-PRD 共用字段，不代表旧接口。正式联调前确认双方序列域、hash、错误/状态，不平行另立版本。
## 1 发现与加密认证
HTTPS JSON/TLS1.3，禁明文、trust-all、重定向、0-RTT 变更、UPnP/公网、任意网页 CORS；独立 LAN listener/mux（用户明确允许的局域网接口），非 19527 快捷键/8765 ASR/8088 历史；端口配置/分配后 mDNS 发布。Host/Origin 不代替认证；拒绝非必要 Origin，管理只本地 UI/受权限保护 IPC。mDNS/DNS-SD 候选 _voice-input._tcp.local，SRV+TXT major=1、短期实例名，不发布凭据/文稿/授权列表；广播不可信。已授权历史地址优先→mDNS重定位原身份→用户明确触发有限扫描（实际前缀、初值并发16/3秒、取消、IPv6不暴力扫描）→手工地址。缓存沿 PRD §6.2.2，网络代隔离，自动探测只针对已授权身份，不补发不改投。
参考 [RFC6763](https://www.rfc-editor.org/info/rfc6763/)、[RFC8446](https://www.rfc-editor.org/rfc/rfc8446)、[RFC9382](https://www.rfc-editor.org/rfc/rfc9382.html)（informational SPAKE2，不代表 vetted 实现）。
## 2 配对
首次创建随机 UUID deviceId 和长期 TLS key。私钥/手机凭据存 OS secure store，失败禁止明文 fallback；证书 SPKI SHA256 pin 从电脑屏幕可信 QR/完整手工串取得，包含 version,endpoint,targetDeviceId,pin,inviteId,128-bit CSPRNG inviteSecret。手机验证预置 pin、证书有效期及握手持钥证明；不以发现返回 pin 建信任，不跳过证书验证；地址变化仍校验同 pin/id。续期同 key 可保 pin，换 key/DB丢失重新配对。邀请本地发起、初始120s、一次 claim、重开废弃旧；每邀请/源/全局限速（5次失败/分钟、全局20/分钟起测，防分布式/DoS），不记 secret。手机先在 secure store 存 256-bit 随机 clientToken（pending），pinned TLS claim 时传 token，服务器只存 SHA256(token)、常量时间校验；本地显示手机名/ID短指纹，双方批准后事务生成独立 pairingEpoch UUID、激活 token。丢回包用 pending token 查 claim/health，不能重复建 peer；重启未批准邀请失效，已批准事务仍可恢复。scope receive/query/cancel/self_revoke；本地 apply consent 永不通过远端授予。数字短码仅在经审查 PAKE（协议库、身份/版本绑定、双向 key confirmation、测试向量）通过才开放；禁止明文 PIN/截短证书指纹代替。QR/完整串较长是待确认 UX。
状态 NEW→INVITED→CLAIMED/PENDING_LOCAL_APPROVAL→ACTIVE 或 DENIED/EXPIRED；ACTIVE→REVOKED；重新配对新 epoch。服务器每次请求与入库/apply 前重新核验 token/epoch/sender/target/scope；旧 epoch 永久拒绝；撤权不能承诺已越过副作用边界的操作未发生。
## 3 路由与 JSON
pinned TLS 公共仅最少设备信息，未获得 pin 仅发现候选，手工地址须可信邀请；无需为探测关闭 TLS 验证。JSON UTF-8、Content-Type application/json、响应 no-store；拒绝重复 key/非法 UTF8/孤立 surrogate/未知字段/压缩。以下成功体为示例，实际 UUID。
| Method / path | 鉴权、输入 | 输出 |
|---|---|---|
| GET /v1/device/info | pinned TLS，无 bearer | 200 {version:1,deviceId,name,capabilities:["receive","copy"],pairingOpen:true} |
| POST /v1/pairing/claim | pin；{version,inviteId,inviteSecret,senderId,senderName,targetDeviceId,clientToken} | 202 {claimId,state:"PENDING_LOCAL_APPROVAL",expiresInSeconds:120}；同 claim 原凭据幂等；异 token/sender 拒绝；批准只本地 |
| GET /v1/pairing/claims/{claimId} | pin+pending bearer、仅自身 | 200 {state:"ACTIVE",pairingEpoch,senderId,targetDeviceId,scopes} 或 pending/denied/expired |
| GET /v1/health | active bearer + epoch；仅首次恢复允许 token 查询自身 epoch | 200 {version:1,deviceId,senderId,pairingEpoch,receiveReady:true,applyReady:false,capabilities:["receive","copy"]}；DB不可写503 |
| POST /v1/voice-input/segments | bearer + X-Voice-Pairing-Epoch；Delivery | 202 新 durable receipt；200 同完整请求已知 receipt；不再次应用 |
| GET /v1/voice-input/segments/{deliveryId} | bearer+epoch、本人 | 200 当前 receipt；404 不存在/非本人、410退休 |
| POST /v1/voice-input/segments/{deliveryId}/undo | bearer+epoch；UndoRequest | 200 已取消/已证明撤销；202 P1本地待审；409/423拒绝/未知 |
| GET /v1/voice-input/operations/{operationId} | bearer+epoch、本人 | 200 操作结果/revision、404不存在 |
| POST /v1/pairing/revoke | bearer+epoch；{operationId,pairingEpoch} | 200 durable 撤权；丢回包后凭据失效需本地确认，不自动重配 |
GET 健康不投递；没有 remote apply/execute/pressKey/submit 路由。P0 查询即可，WS/SSE 后续可选。
## 4 Delivery/Receipt 线契约
~~~json
{"version":1,"deliveryId":"11111111-1111-4111-8111-111111111111","segmentId":"22222222-2222-4222-8222-222222222222","senderId":"33333333-3333-4333-8333-333333333333","targetDeviceId":"44444444-4444-4444-8444-444444444444","pairingEpoch":"55555555-5555-4555-8555-555555555555","sequence":7,"kind":"segment","formatVersion":1,"payload":"abc","payloadHash":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"}
~~~
~~~json
{"version":1,"deliveryId":"11111111-1111-4111-8111-111111111111","segmentId":"22222222-2222-4222-8222-222222222222","senderId":"33333333-3333-4333-8333-333333333333","targetDeviceId":"44444444-4444-4444-8444-444444444444","pairingEpoch":"55555555-5555-4555-8555-555555555555","sequence":7,"payloadHash":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad","receiptId":"66666666-6666-4666-8666-666666666666","state":"RECEIVED","revision":1,"applyStatus":"NOT_REQUESTED"}
~~~
| 字段 | 规则 |
|---|---|
| version,formatVersion | integer 1；未知版426，无降级；不重格式化 |
| deliveryId/segmentId/senderId/targetDeviceId/pairingEpoch | UUID；每业务操作唯一 deliveryId、段/全文快照 segmentId；身份与认证绑定；明确再次发送新 ID |
| sequence | 1..2^53-1；(senderId,targetDeviceId,pairingEpoch) 持久单调；允许取消/跳过产生 gap |
| kind | segment 或 draft（显式全文），禁止命令/删除/任意按键 |
| payload | 合法 Unicode scalar 的 UTF8 原样；不 NFC、不 trim、不 LF/CRLF 转换；拒绝零字节/NUL，允许结构换行；纯文本 |
| payloadHash | lowercase 64hex SHA256(精确 payload UTF8 bytes)，非 JSON 序列化，服务重算 |
| targetBindingId | 可选。对两步本地授权的 macOS AX 输入框，手机起录时从已认证的 `GET /v1/health` 冻结该 UUID，并与原投递写入同一条 outbox 记录。只有该配对的已确认输入框就绪时，健康响应才提供此字段。 |
| receiptId,revision | 稳定 UUID，初始1，状态事务+1；手机验证 ID/hash/epoch/sequence/身份，拒绝旧 revision 降级 |
| state,applyStatus | 如下；可带 errorCode/appliedAnchor（非明文） |
同 deliveryId 同全部不可变字段（逐字段或 RFC8785 canonical JSON digest）返原 receipt；同 ID 异 hash/sequence/kind/元数据409；跨 peer 隐藏记录；同文本不同 ID合法。同 lane sequence 异 ID冲突；先查已知 ID 再校验序列，新 ID 必须 > maxAcceptedSequence。手机每 lane 单派发 owner；前段持久 ACK 或明确取消/放弃且无未决效果后推进，不靠跳号掩盖 UNKNOWN。接收事务写 inbox/ledger/maxSequence/receipt/ordinal，一次 commit 后才 ACK；失败不推进。丢 ACK 同请求查询/重传不产生 OS 副作用。
带 `targetBindingId` 的新投递在接收开启、原绑定已更换或消失时，随原序号持久记录 `NOT_APPLIED / REJECTED`，`errorCode` 为 `TARGET_BINDING_CHANGED`，无写入及应用锚点。手机按原 ID 查询该结果，保留原文供用户明确处理，收到回执后队列可继续处理新记录。原绑定仍在但临时失焦，或接收暂停时返回 `503 NOT_READY`；同 ID 的已知回执先于当前绑定检查返回。带绑定的成功回执以原绑定 UUID 作为 macOS AX `appliedAnchor.documentId`。旧客户端省略该字段时沿用 v1 接收行为。

状态组合：
- RECEIVED/NOT_REQUESTED：P0 持久接收。若账本证明原段只进入接收箱、从未绑定自动应用，已认证回执可携带 `copyOnly: true`。旧记录按原 ID 查询时可补读此属性，原 receiptId 和 revision 保持相同。主动复制不改变回执，外部编辑器等待处理的记录不带此属性。
- RECEIVED/HELD：P1 等待本地授权；CAS→APPLYING/IN_PROGRESS（先持久 intent+锚点+consentGeneration）。
- APPLIED/PROVED：可信目标范围/版本/内容或受控事务证明；NOT_APPLIED/REJECTED：明确无效果，只有本地显式许可及新 apply attempt 才可再执行。
- UNKNOWN/UNCERTAIN：崩溃、结果不明；阻断同目标自动输入（可收件）；仅可信证明可转 APPLIED/NOT_APPLIED；用户跳过记录独立决议，不伪造结果。重启 APPLYING→UNKNOWN，禁止盲重放。
- CANCELLED/CANCELLED：未派发 CAS；UNDONE/UNDONE：真实条件逆操作证明；撤销崩溃也 UNKNOWN 并留 undo intent。远端没有 apply 权限。
## 5 Undo/撤权
UndoRequest {version:1,operationId:UUID,deliveryId:UUID,targetDeviceId:UUID,pairingEpoch:UUID,expectedReceiptRevision:1,payloadHash:64hex,appliedAnchor?:{documentId,documentGeneration,revision,rangeStart,rangeEnd,rangeUnit,rangeHash,targetRef}}。绑定 owner/原 ID/hash/目标/epoch；未派发 RECEIVED CAS取消，与 apply intent 只有一方胜出。APPLYING/UNKNOWN→423先查；APPLIED仅支持受控原子 inverse 的 adapter、本地明确授权、同文档代/版本/目标/范围/内容 hash（含分隔符）、未改变选择/光标等条件；不满足409，无盲退格/Ctrl+Z。rangeUnit 由适配器声明。operationId 同请求幂等，异参冲突，查询独立。撤权原子失效 token/consent；不删除 ledger；已经过副作用边界记录真实 UNKNOWN/结果。
## 6 错误、限额、重试
错误 {version:1,error:{code:"ID_CONFLICT",retryable:false,requestId:"uuid",message:"脱敏固定文案"}}；HTTP 200/在线状态不是可信 ACK。
| HTTP | code | 决策 |
|---|---|---|
|400|INVALID_REQUEST/HASH_MISMATCH|保留稿，修客户端|
|401|AUTH_REQUIRED/INVALID_TOKEN|停止，明确恢复配对|
|403|SCOPE_DENIED/EPOCH_REVOKED/TARGET_MISMATCH|拒绝旧身份、不改投|
|404|NOT_FOUND|可信查询；未知ID不证明未应用|
|409|ID_CONFLICT/SEQUENCE_CONFLICT/STALE_SEQUENCE/ANCHOR_CONFLICT|拒绝覆盖/迟到，人工|
|410|INVITE_EXPIRED/RETIRED|新邀请或永久拒绝退休|
|413/415|PAYLOAD_TOO_LARGE/UNSUPPORTED_MEDIA|保留，不自动拆分|
|423|APPLY_UNKNOWN/APPLY_IN_PROGRESS/PAIRING_PENDING|查询/本地解决|
|426|VERSION_UNSUPPORTED|升级，无旧 GET fallback|
|429|RATE_LIMIT|Retry-After/有界原ID重传|
|503/507|NOT_READY/STORE_FULL|不ACK、不推进，保留 outbox|
|5xx/timeout|UNCONFIRMED|原 ID/hash 查询/同操作有限传输重传，不盲重执行|
起测：连接1s/ACK2s、同一在线操作最多3次原 ID 重传（0.5/1/2s jitter）；断线转待发送由用户重试，不静默补发；GET 1/2/4s 有界15s后人工。body256KiB/payload UTF8 64KiB/header16KiB、peer10req/s burst20、全局32连接，read/header/write/idle timeout；配对更严。10k未退休 records 或64MiB正文起测，满拒绝新写；可导出/清已处理正文但保 ledger，达到 ledger 上限人工归档/新 epoch 且旧 epoch永久拒绝。P0不TTL删除防重；P1双方可信 retirement watermark（未决/UNKNOWN不退休、低序永远拒绝）后才压缩。均未测。测试夹具不是生产服务。
