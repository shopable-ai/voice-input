# 最小集成架构与代码处置（条件设计，不授权实现）
本轮没有真实产品缺口的 R 证据，只有源码语义差异，故不实施任何新模块。以下为验证失败后最小设计草案；每项须由具体失败用例授权。
## 处置
|资产/能力|决策与前提|
|---|---|
|ASR/模型训练、声学解码、流式 SDK|不自研引擎；优先直接使用豆包/Typeless等成熟应用；若要保留手势UI，验证 BiBi RecognitionService/AIDL、现有 FunASR 或平台标准 provider；只选一个首发合规可用 provider，其他不实现|
|通用密码学/TLS、网络底层、SQLite|用标准库/成熟依赖，不重写；保留现有 pinned TLS/安全存储及 durable outbox/ledger，除非候选通过相同门禁且成本更低|
|macOS输入|优先保留现有 VS Code adapter 及真实读回；如确缺普通编辑器，VibeCast MIT AXSupport/TextWriter 思想及可隔离 helper，Handy MIT 剪贴板串行/恢复参考；不导入盲全选或 Cmd+Z，不把 OS key event 成功当 APPLIED|
|Windows输入|未实测平台暂不扩大；PhoneMic Apache2 Win32 focus/SendInput 与 Handy MIT 平台模块参考，按具体编辑器验证|
|词典/纠错|CapsWriter MIT 热词/音近机制、PhoneMic 确定性词典及 OpenWhispr prompt budget 参考；Voltip/OpenLess AGPL 仅独立使用/设计参考；先跑样本再选具体算法，不造通用 LLM 框架|
|设备发现|优先平台 mDNS/NSD 库与历史缓存（VoiceSync 低热度只参考）；IP 是地址不是身份，旧配对身份/pin/epoch不变；只在授权LAN内有限扫描|
|旧 mobile UI/旧 ASR连接|冻结 HomeScreen/旧 Joystick、AudioService/WebSocketService 的替换性部分；未具备 native 项目且UI与确认原型不同；新 provider 通过后从调用路径停用旧 adapter，逐文件查引用/构建/回归才删。不要删 core/test|
|旧 desktop/aiphone/legacy/gamejoypad|历史/独立应用保留，不参与新产品依赖；无明确授权与回归前不物理删除|
|差异化手势/Markdown/盲操作/本地文稿|保留确认原型和业务核心；若完整产品通过硬需求则无需实现；否则只实现真实缺口|
## 最小接线（只有失败用例要求时）
手机 UI（现有 PRD 原型）→ Gesture intent（冻结格式）→ ASR provider adapter（start/stop/cancel、session/attempt/generation、partial/final/error、录音停止与帧完整证明）→ 已有 segmentLifecycle → 可选确定性词典/单次 AI（默认 off，原文与修订分离，用户可配置）→ Markdown renderer → LocalDraftJournal 或 ReceiverOutbox → pinned TLS/已授权目标 → 独立 Go receiver → 现有 VSCode adapter 或单一新平台 adapter → durable RECEIVED / APPLIED / UNKNOWN。
不因选择开源组件重建已有 core。ASR partial 只显示；release + stop proof + final + 身份匹配后冻结 final；明确超时进入待审不自动发送。自动投递前最终文本不可变，id/hash/seq/epoch/目标与重试绑定；新段不阻塞采集但目标 lane 有序。编辑器回执必须读回准确内容/目标版本/锚点，无法证明则 UNKNOWN；重试先查询，禁止未决盲重放；权限或焦点变化暂停，保留候选。
管道只采用最小接口：输入不可变原始段、术语/规则版本和格式意图；输出 raw/final/diagnostics，结构保真，未经用户确认不自动采用 AI 建议。禁止对 partial 润色后发送、禁止双重发送。通过真实语料衡量收益后才增加第二步。
## 退出条件
完整应用满足所有硬需求：停止手机/receiver 新开发，保留历史代码。接口接入验证通过：仅实施薄 adapter 与 UI 接线，验证完整事务。所有替代失败：恢复既有 R1/R2 尚未完成差量，不重新研发安全/识别引擎。代码删除是独立可逆后续变更，先基于调用图/测试证明无消费者。
