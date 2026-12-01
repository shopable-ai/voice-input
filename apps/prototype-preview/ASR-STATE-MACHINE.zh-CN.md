# R1.23 段状态机与数据契约
设计合同，非生产实现。
```mermaid
flowchart TD
 A[STARTING] --> B[CAPTURING:草稿]
 B --> C[松手冻结格式]
 C --> D[WAIT_FINAL]
 D -->|有效final| E[FINALIZED]
 D -->|有语音上滑| F[CANCELLED]
 D -->|可信静音上滑| G[UNDO_CHECK]
 D -->|异常或超时| H[NEEDS_REVIEW或FAILED]
 D -->|普通静音| I[EMPTY]
 E --> J[PROCESSING]
 J --> K[READY]
 J -->|严格失败| H
 K --> L[LOCAL_COMMITTED]
 K --> M[QUEUED]
 M --> N[IN_FLIGHT]
 N --> O[RECEIVED]
 O --> P[APPLIED]
 N --> Q[UNKNOWN]
 Q -->|查询可信回执| O
 Q -->|明确未应用| M
 G -->|锚点验证| R[UNDONE]
 G -->|不满足| F
```
历史：手柄→共享缓存→松手→600ms候选→发送→迟到final可能再次发送。
新版：独立段→实时草稿→冻结意图→有效终态→词库/AI/校验→唯一快照→事务/可靠投递。
- STARTING/CAPTURING：权限、异步 start ack；若 release 早于 ack，记录停止意图、就绪后立即停止或取消，不留悬挂录音。早到 final 封存草稿，等确认手势。
- WAIT_FINAL：独立软/硬 timer；stop、release 重复幂等。可信 speech evidence 单调累积，空文本不得抹去有声证据。终态 revision 归一化，不过滤空终态。系统取消不触发撤销。
- FINALIZED/PROCESSING：冻结 rawText/revision；处理 token 绑定 segmentId、generation、配置版本、inputHash；取消/失败/超时使旧 token 失效。
- READY：唯一业务提交 CAS；同目标 sequence，文档事务及 journal 原子；人工恢复分配新操作。
- QUEUED/IN_FLIGHT/RECEIVED/APPLIED/UNKNOWN：分别是持久化、在途、可信持久接收、实际应用、结果未知；重复 ACK 无副作用。非事务 OS 副作用前持久 intent，重启无可信结果即 unknown；阻断同目标盲重试。
- CANCELLED/EMPTY/FAILED/NEEDS_REVIEW：不自动恢复发送，迟到结果仅供审计/主动查看；不得影响其他段。
- UNDO_CHECK：冻结 previousSegmentId，验证文档/设备/版本/范围/hash；与派发竞争 CAS。失败不修改内容。

Segment {sessionId,segmentId,attemptId,generation,sequence,targetId,documentId,configVersion,formatIntent,revision,speechEvidence,rawText,finalReason,state,previousSegmentId}
AsrEvent {sessionId,segmentId,attemptId,generation,revision,textSnapshot,terminalKind,speechEvidence,errorCode}；terminalKind=none|utteranceFinal|verifiedSilence|error|cancelled。
ProcessResult {segmentId,generation,inputHash,configVersion,appliedText,changes,status}
Delivery {deliveryId,segmentId,targetDeviceId,senderId,sequence,payload,payloadHash,attempt,state}
Receipt {deliveryId,targetDeviceId,payloadHash,state,receiptId,appliedAnchor?}
事件日志 {id,event,monotonicTime,revision,stateBefore,stateAfter,error}，默认不记明文。

## 2. R1.23 增量：资源、识别段与投递三层状态机（P0，2026-12-01）
本节细化前述图，不改变产品/UI。S01–S12 基线故障已在实际 TS 源码 + 替身环境复现，详见测试矩阵和证据。不能用单个 isRecording/isConnected 或当前段变量代替以下三层。

### 2.1 资源所有权（先于业务状态）
CaptureLease：IDLE → ACQUIRING → RECORDING → STOP_REQUESTED → DRAINING → RELEASED；任意未确认停止→QUARANTINED（隔离）→经原生确认释放/重建才 IDLE。DISPOSED 是资源终态；start/stop/dispose 幂等，原生异步操作串行，leaseId/generation 在调用前生成而非回调到达时生成。release/cancel/dispose 先于 start ack 时保存停止意图；迟到 ack 必须对其原 lease 清理，不得恢复当前录音；失败或超时禁止新 lease 复用未知录音器。采集停止确认、最后 PCM 帧排空、ASR end 信号写入和 utterance final 分别记录。每帧带 lease/attempt/帧序号、字节数；不允许漏帧后把空结果判为静音。录音器能力不足时串行交接并明确提示，不伪造并行采集。

ConnectionLease：DISCONNECTED → CONNECTING → OPEN → CLOSING → CLOSED，连接尝试/Socket 回调/心跳/重连 timer 各捕获 connectionGeneration 与实例；仅当前所有者可改状态/发送；CONNECTING 单飞共享 promise；显式关闭先撤销重连授权、失效 generation 并清理全部 timer/listener、结束未结算连接 promise；旧 close/error/message 不影响新实例。允许按授权重连不等于允许复用旧识别尝试或补发旧音频。发送返回 typed result: accepted-by-transport / rejected / uncertain；accepted 不等于服务已消费。音频帧或 end 失败须使该 attempt 进入失败/待确认，而非假终稿；无可验证 resume 契约不跨连接继续拼帧。连接与录音资源互相独立，不阻断本地已确认稿的读取/编辑。

### 2.2 段事件与动态修正
单一串行 reducer 接收不可变 envelope {eventId, segmentId, attemptId, generation, connectionGeneration, captureLeaseId, revision, type, payloadHash, ingressMonotonicTime}；先身份校验再状态转移，不允许把旧回调贴上当前 ID。ASR adapter 由提供方协议转换 delta/rpl 或 fullSnapshot；sn/rg 的包含边界、序号域和替换位置须用真实协议 fixture 核实。对重复 eventId+相同 hash 幂等；同 revision 不同内容、非法范围或缺片无法恢复时标契约冲突，保留原候选，拒绝自动提交；乱序可按提供方序号有界重排，只有完整 snapshot 可跨缺口恢复；终态不得被更旧 partial 覆盖。记录合法修正前后完整草稿和对应 revision，不对整个文稿做字符串替换。
provider chunk final、子句 final、用户段 final 三者不能混同。按住期间若引擎提前终止但用户仍说话，能隔离时开启同段新 attempt/子句并按音频范围合并；不能保证完整覆盖则待确认，不能默默截断后半句。整段识别或无实时预览沿用 PRD 显式确认。用户手势与完整终稿两条件齐备才可冻结，计时器与 final 用同一 reducer 序列化；软等待不提交，硬截止前已进入队列的有效终稿先于超时结算，截止后即使 timer 延迟触发也不得自动提交；按单调时钟实测，后台/重启不得把旧定时器当新许可。终态冲突、错误、权限拒绝、录音不完整和 unknown 均非 verifiedSilence。
verifiedSilence 需同时满足用户上滑、授权采集健康、帧完整且有可靠无语音证据、引擎终止语义已核实、无任何单调累积 speech evidence；引擎不支持可靠静音证明时关闭自动撤销能力并给反馈。有声上滑可立即取消业务，但仍必须释放实际采集资源。

### 2.3 提交、排序、撤销、恢复
业务段与资源异步独立：WAIT_FINAL/PROCESSING 不占录音租约，只有实际资源交接可以阻塞下一段采集；同目标序列按已确认/跳过/明确取消等决议推进，其他目标独立。READY 进入唯一 durable CAS 边界，取消在事务之前生效；事务提交后只允许受条件约束的撤销，不再声称取消。DB 事务同步 journal 与文稿 append 或 outbox；唯一约束为 operationId + 目标，不靠文本相同去重；序列分配、状态和 ACK 恢复跨重启一致。原始 ASR、处理结果、格式意图与最终 hash 分离；本地 Markdown 分隔符按事务内最新文档上下文生成，记录实际插入范围及前后 revision。文档清空/删除/重建推进 documentGeneration；旧 pending 不自动写入新代文稿，手动恢复需明确新 operationId/锚点，旧操作留下可审计决议；待确认旧段恢复不可偷偷插入已越过的序列，默认明确追加新操作。
电脑 outbox 各 target lane 只有一个派发所有者，持久 CAS 按序取 head；已离线待发送保留原目标，按基础 PRD 明确重试，自动重连不是自动补发许可。区分同 ID 无副作用协议重传/可信状态查询/实际应用重执行。RECEIVED 只证明接收器持久账本，APPLIED 必须有可信应用证明；UNKNOWN 仅可查询或经验证无重复应用的协议重传，禁止盲目再执行 OS 注入。同目标应用队列在效果 UNKNOWN 时暂停，除非已可信消解或用户明确跳过并留下审计；另目标不阻塞。首次仅一发送者/目标链路，跨发送者全局顺序另立接收端合并契约。
授权 targetDeviceId + pairingEpoch 与凭据绑定；冻结时有效不表示发送时仍有效，派发、重传、接收器应用前均重新核验；撤销授权后旧队列不可自动改投/恢复旧 epoch。客户端 close/abort 不证明远端无效果，远端已持久接收需状态查询。幂等 ledger 保留至发送者重试上限/退休 watermark 已达成可信协议；未达成不得 TTL 删除后把旧 ID 当新请求。消息/音频大小、缓存容量设硬上限与可恢复背压；不能丢弃已确认文本。
撤销是独立 operationId、目标/文档代、上一成功段 ID、版本/范围/内容 hash；起录冻结候选，执行时再校验。候选之后若有新提交或手改，默认冲突拒绝而非改删最新段；撤销范围包含实际分隔符。本地原子条件逆操作；远程未知/在途先查询；未发送可 CAS 撤回，已应用需接收器具备条件逆操作，否则拒绝。不可撤销的已应用内容不假装成功撤回。
