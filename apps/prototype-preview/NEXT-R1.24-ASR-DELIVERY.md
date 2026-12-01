# GOAL：Voice Input R1.24 — ASR 适配与可靠投递最小闭环
任务 VOICE-INPUT-R1.24-ASR-DELIVERY-IMPLEMENTATION；shopable-ai/voice-input main。
原始目标：连续语音手势结构化输入，可靠本地/已授权电脑投递，不串段、不误删、不重复输入。保持 apps/prototype-preview/voice-input.html；其标题仍R1.19，R1.22已确认行为与候选文件是否同步待核验，必要 UI 修改须先取得原基线。
读取本目录 HISTORICAL-ASR-AUDIT.zh-CN.md、ASR-DELIVERY-PRD.zh-CN.md、ASR-STATE-MACHINE.zh-CN.md、ASR-DELIVERY-TEST-MATRIX.zh-CN.md、ASR-REGRESSION-CASES.zh-CN.md、PRD.md、TEST.md。R1.23 静态审计及设计完成，参考模型26/26；生产未验收。不要重跑已完成静态审计；历史接收器未找到、旧GitLab历史未导入。
按依赖执行：
  A. 恢复
    A1 安全同步main；核验HTML blob并保留其他修改。
    A2 核实真实ASR协议/终态/PCM/session；找旧电脑项目或授权设备接收程序。
  B. P0语音段
    B1 adapter fixture、空final、start/stop交接、段revision及真实PCM。
    B2 reducer、独立timer、冻结、可信静音；T01–T14/T27–T29。
    B3 真机实麦短句及连续双段，保留日志。
  C. 管道及本地
    C1 本地词库、可选一次AI、保护字段、失败策略及目标序。
    C2 本地事务/撤销锚点；T15–T18/T22–T24/T34。
  D. 安全接收
    D1 配对、持久outbox/inbox、可信ACK/查询；受控编辑器。
    D2 UNKNOWN/崩溃、同ID去重、条件撤销；T19–T21/T25–T26/T30–T32/T36。
  E. 验收
    E1 真实参数实验T35、既有HTML回归T33；不重构UI。
    E2 每项证据/失败/修复提交；设计评分与发布状态分开，P0失败否决。
交付最小可运行实现、差量提交、测试证据、阻塞、下一轮唯一增量提示词。缺服务/授权设备时标BLOCKED，不以mock替代真机。
