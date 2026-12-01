# 当前资产与功能覆盖矩阵
基线 5b1abf03f76c8c7e2adb205ce4c7df144cbf746f；父提交 103b323d77e0bcfe832685cc674d162c4bfc9541 保留并行 outbox 改进及既有竞品研究。
## 现有项目
|资产|证据与缺口|决策|
|---|---|---|
|apps/prototype-preview/PRD.md、voice-input.html|已确认手势/Markdown/紧凑设备列表/本地文稿等需求；README/PRD 版本标 R1.15/1.15.1 与此前 R1.22 口头版本不一致，以实际确认原型行为及需求追踪为准，不擅自覆盖|保留|
|apps/mobile|RN0.73 starter，ios/android/Metro 缺；HomeScreen 明确禁用未完成真实语音；不是正式原型实现|冻结旧UI，必要时仅保留核心，先实测替代|
|resourceLifecycle.js、segmentLifecycle.js、localDraftJournal.js|R1.24 记录替身资源14、真实SQLite12、段+SQLite13通过；未接native PCM/真实provider/手势/启动恢复|保留算法/测试|
|receiverOutbox.js|旧记录真实SQLite与SIGKILL 8通过；并行更新 receipt refresh（未在本轮重跑）；缺 native pinned TLS、secure store、discovery、真实手机|保留，禁止重复实现|
|apps/desktop-receiver|标准库 Go，旧报告 Linux go test/vet/build、TCP TLS1.3/持久受控文稿、100次回环 p95=15.24ms；真实 LAN、macOS Keychain 生产、真手机未验|保留安全/投递基准|
|adapters/vscode/extension.cjs|核验外部 adapter 对目标/文档/版本/焦点及回执校验，真实 VS Code runner 固定1.96.4；本轮未运行，无实际测试结果不算 PASS|保留，复用测试入口|
|apps/desktop、apps/aiphone、apps/aiphone-legacy|独立历史产品/恢复源，与新 receiver 不能混同|不删、不混合；可退出正式产品发布路径|
|services/funasr|既有服务源码；本轮未核实服务器在线|可选 provider，不绑定桌面接收器|
## 候选矩阵
S=抽查有相关源码，不等于通过；D=文档宣称；U=未证实；G=语义有明确缺口；R=本轮真机通过（无）；S/G 表示有部分能力但不等价。VoiceSync 星数不足，仅在专项证据及测试行，不在正式竞品矩阵。
|能力|现有|Voltip|VibeCast|PhoneMic|QAA|Nextype|豆包/Typeless|
|---|---|---|---|---|---|---|---|
|手机真实ASR+final-only|核心S/真机U|S/G 远程音频路径另识别|S/G 手机IME快照|D/G 外部IME|D/G 外部IME|D/G 外部IME|D/外部接口U|
|全屏方向+近远档+Markdown+haptics|原型/真机U|U|U|U|U|U|U|
|本地完整文稿及可拖动区|原型/核心S|D/G 听写历史|S/G 草稿|U|U|U|D/G 历史|
|设备发现+缓存+切换|PRD/待接|U|D/配对G|D/U|D/U|D/U|D/G 账号同步|
|认证/加密/撤权/重连|核心S/真机U|S/U|S/G UserDefaults、TCP|S/U|S/U|S/U|D/U|
|最终快照只一次持久发送|核心S/真机U|S/U|S/G 内存 revision|S/G 逐字|U|U|U|
|已授权目标可证实写入|受控事务S/外部U|S/G Delivered可只是剪贴板|S/G 选区及可选撤销粘贴|S/G focus非文档证明|S/U|D/U|D/U|
|macOS/Windows原生输入|VSCode S / native U|S 多平台文件|S Mac / Win U|S Win / Mac U|S Win / Mac U|D 多端源/发布不全|D 本机输入|
|剪贴板并发保护|VSCode无需剪贴板/其他U|S/U|S/U|S SendInput路径/G|S/U|U|U|
|热词/中英/纠错可扩展|PRD/待接|S/U|依赖IME|S 词典|依赖IME|依赖IME|D 润色|
|开放接口可保留手机UI|现有v1|S 协议/AGPL审查|S 协议/安全差距|S WS/依赖审查|S HTTP/审查|S relay/AGPL|U|
没有候选被证实覆盖全部硬需求，未知不是缺失证明。专项 Handy/OpenWhispr/CapsWriter/OpenLess 不以桌面 ASR 高 Star 冒充远程替代；BiBi 外部 ASR 接口按既有研究固定版本作后备。
