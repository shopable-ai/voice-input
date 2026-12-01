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
