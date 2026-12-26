# R3.1 三条独立业务链路
共享录音/识别/纠错能力；终点不同，SaaS 不在核心输入关键路径。参见 [时序图](document-sync-timeline.svg)。

## D1 电脑投递
```mermaid
sequenceDiagram
participant P as 手机
participant R as ASR/修复/排版
participant Q as 目标FIFO/恢复
participant T as 电脑目标
P->>Q: 起录冻结身份目标1，预留 seq1
P->>R: 松手冻结格式1
P->>Q: 起录冻结 seq2
P->>R: 松手格式2
R->>Q: 2先就绪（等待1）
R->>Q: 1就绪，持久化最终payload/hash
Q->>T: 授权及焦点核验，投递1
T-->>Q: APPLIED/PROVED 或 FAILED/UNKNOWN
alt 已证明1成功
Q->>T: 投递2（同目标顺序）
else 明确未执行
Q-->>P: 失败反馈，原身份重试
else 未知
Q-->>P: 核对回执，停止同目标后续投递
end
Q-->>P: 按段反馈
```
处理可并行，发送串行；严格保留原有 ASR/AI 自动采用门禁和原文；失败不默认自动降级采用有语义变化的文本。取消/迟到结果不可投递。用户不必等后台完成才能下一次按下，但必须由正式捕获 lease 证明安全。目标选择电脑而不是绑定任意云文档。桌面输入成功不等于用户已按发送；绝不自动提交目标软件消息。
## D2 当前稿
```mermaid
sequenceDiagram
participant P as 手机
participant R as 语音引擎
participant J as 本地journal
P->>J: 恢复 local-draft
P->>R: 连续录音并冻结格式
R->>J: seq顺序追加，原文/版本检查
J-->>P: 原子保存成功或明确失败
P->>J: 手动编辑/撤销/复制/清空保护
J-->>P: 持久化确认
Note over P,J: 下次启动恢复同一稿，不需要账号
```
## D3 SaaS
```mermaid
sequenceDiagram
participant M as 手机文档
participant S as SaaS服务
participant W as 网页编辑器
M->>S: 用户主动保存副本、鉴权
S-->>M: docId,revision
W->>S: 打开同一 docId
S-->>W: 最新正文/revision
W->>S: 自动保存 If-Match + mutationId
alt 成功
S-->>W: 新revision
M->>S: 再次打开
S-->>M: 已确认正文
else 失败或冲突
S-->>W: 未保存/409
W->>W: 保留未确认编辑，重试或导出
end
```
低频：录音中抽屉/设置/设备禁用；处理阶段目标被冻结，切换后旧结果不污染新目标；当前稿未决本地追加时暂锁破坏性编辑；云文档单独编辑，不做跨文档异步语音路由。任何账号/云失败都不能改变核心语音目标。

## R3.2 MVP 与目标时序分离
上方 D1 时序是长期连续输入目标；用户认可独立运行但要求首版避免复杂化。参见 [两阶段对照图](cross-screen-input-phases.svg) 和 [分阶段路线](PRODUCT-ARCHITECTURE-ROADMAP.zh-CN.md)。最简 MVP：手机录音→有效 ASR→按已冻结手势排版→既有 v1 可靠投递→真实输入回执/声震→再录。先串行可接受作为候选，保留身份、授权、幂等、原文、失败/未知恢复，不删除已存在能力。待真实瓶颈与门禁证据后，再引入录音/后处理重叠、可选电脑模型服务及按序投递。不将上文并行目标当首版任务清单。
