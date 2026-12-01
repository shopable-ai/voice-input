# Voice Input R3.1 — 研究状态
任务 VOICE-INPUT-R3.1-GLOBAL-MARKET-INTELLIGENCE；2026-12-02；基线 3c449c878ae77e3cc2f5f04029728d631c384d0f。状态 PARTIAL（桌面研究已形成，证据不足、未达到95）。
|交付|状态|证据/差量|
|---|---|---|
|发现|DONE 限定首轮|78条记录，39正式比较（15商业/系统、24源码可见），39待核/相邻|
|产品数据库|PARTIAL|官方/REST/索引及未知字段；多数商店规模、定价、最后commit/发行未核|
|12项核心深研|DONE 限定公开证据|COMPETITIVE-ANALYSIS；无第三方运行|
|用户需求|PARTIAL|Reddit/HN、媒体及厂商；非代表样本|
|能力/战略/ROI|DONE 条件性|PRODUCT-STRATEGY；非实施授权|
|源码/许可|PARTIAL|沿用R3.0固定源码，新项仅元数据/公开文档；逐文件及模型待审|
|实际运行|未执行/证据阻塞|未取得真实手机版本来源、Mac及第三方安装；不重复Linux已通过项|
|95门禁|NOT PASSED|研究87.0，角色审计83.9；非独立专家|
|生产代码|NOT IN SCOPE|仅文档|
## 并行任务
从指定a28acc05c3c004e6e945d1c100b14e915b5dfc43至27393e6783f2408710680d1bb97601493b5d5806新增桌面测试/NEXT记录；写入前main又推进到3c449c878ae77e3cc2f5f04029728d631c384d0f，新增[ASR研究](../../voice-input-asr/ASR-REUSE-BLOG-DRAFT.zh-CN.md)和[NEXT](../../voice-input-asr/NEXT-ASR-BENCHMARK.md)，明确已有桌面ASR用户报告、复用服务/模型实测，不重做ASR。保留现有并行合同。随后 main 23e1c641b47e24b79e84d33f4b286a698788be09 新增[正式独立 RN 手机任务](../../../apps/voice-input-mobile/NEXT.md)并更新其他 NEXT 路由：旧 apps/mobile 仅保留可复用核心，新目录负责原生工程/UI/手机 ASR adapter/outbox；ASR 专项负责服务契约/基准，桌面专项负责接收端缺口。本轮仅文档，不初始化工程。
## 唯一接续优先任务（非新提示词）
继续已授权的[独立手机任务](../../../apps/voice-input-mobile/NEXT.md)：先核对实际满意手机版本的路径、commit/build及可复用成果，再以已工作ASR完成可安装真机的本地语音→手势Markdown→持久文稿闭环；通过后接现有接收器完成定向输入。沿该任务的既有验收和责任边界推进，不另发任务；不重写旧starter、不重建ASR/接收器。复用已通过Linux编辑器与磁盘测试。只有真实证据显示质量不足才启动现有F14/F15最小优化；市场研究后续仅补缺失字段/用户证据，非重复发现。95未达到，不发下一阶段新执行提示词。
