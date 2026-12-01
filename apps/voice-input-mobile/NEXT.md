# GOAL：Voice Input Mobile R1 — 独立 React Native 手机语音输入应用首次实现

任务 ID：VOICE-INPUT-MOBILE-R1-RN
正式仓库：https://github.com/shopable-ai/voice-input；唯一分支 main。
新应用唯一目录：apps/voice-input-mobile/。本文件为本任务唯一接续入口。
初始核验基线 3c449c878ae77e3cc2f5f04029728d631c384d0f。本次仅创建执行合同，不代表 RN 工程已经初始化或构建通过。

## 1. 原始产品目标（不得漂移）
手机是无线语音输入设备：用户在手机全屏语音区任意触点起手，使用方向/距离手势及触觉选择 Markdown 格式，实时查看转写，松手后等待完整最终文字；未选择电脑写入本地持久文稿，选择已授权电脑默认自动发送至原电脑绑定的实际编辑位置。支持多电脑切换、自动发现/历史设备、全文、条件撤销/修订、断线保稿、可靠去重，后续可组合纠错管道。独立桌面接收器只负责文字接收与实际输入；ASR 服务与接收器分离，优先复用已工作的本地/公司 ASR 服务，不重建识别服务。

## 2. 本轮解决的用户需求及唯一责任
创建真正可安装、可运行的独立 React Native + TypeScript 手机 App；优先完成真实手机语音→手势 Markdown→一次本地持久文稿提交，再接入已存在的桌面 Receiver。旧 apps/mobile 是 GameJoyPad RN 0.73 migration starter（无 ios/android/Metro，HomeScreen 识别入口禁用），明确不是正式新 App；apps/prototype-preview/voice-input.html 是已确认的交互参考，不是生产 App。新目录不能仅复制旧 JSX 或套 WebView 原型。
本轮负责新手机项目、原型复现、已有核心迁移及手机侧真实接入；桌面功能开发、ASR 服务/模型选型和竞品全量替代验证不在本轮重新执行。用户已明确选择新独立 RN 工程，R3.0 全量替代验证不再阻塞手机工程初始化；仍优先复用合规成熟模块。禁止替换已工作的识别服务或重写 Go Receiver。Android 为建议首个可构建验收平台（如实际用户设备为 iOS 则切换首验平台），保留 iOS/Android 正式工程；不强制同时拥有两台真机，不声称未构建的平台已通过。

## 3. 已完成资产，禁止重复实现
- UI：../prototype-preview/voice-input.html、PRD.md、TEST.md 是产品交互基线；如历史 R1.22 文件另有来源，先比对用户确认的新版本，不退回旧布局/需求。保留默认竖屏、紧凑设备栏、高亮、只读手机 IP、扫描抽屉、文稿区拖动分隔、图标、全屏任意触点、方向文字/档位/短长震动、语音转写与手势反馈分离。不要引入旧 docs/voice-input-mobile-requirements.md 中与已确认预览冲突的早期取舍。
- 语音与数据：../mobile/src/services/resourceLifecycle.js、segmentLifecycle.js、localDraftJournal.js、receiverOutbox.js；已有 R1.24 39 受控/SQLite 场景及 receiver outbox 9 项磁盘测试（含 SIGKILL）。它们是可复用业务核心，非已接入真机的 App。读取 ../prototype-preview/R1.24-EXECUTION-STATE.zh-CN.md 与旧测试，保留语义、迁移记录及回归。允许提取单一维护的共享包或将经验证代码迁入新应用并明确旧版冻结；不要维护两套活跃核心，不直接依赖旧 App UI/运行工程，不把 node:sqlite/Node crypto 当作 RN 原生实现。
- 桌面：../desktop-receiver/ 已有独立 Go/TLS v1、授权/账本、外部 VS Code 精确追加及末段撤销；代码基线 5dbb4aaff87f732cdd23b37e0fef6e457566c656，CI https://github.com/shopable-ai/voice-input/actions/runs/46688974115。真实 Linux VS Code+测试发送器通过，非真手机或 Mac 验收。复用 ../prototype-preview/DESKTOP-RECEIVER-API.zh-CN.md，不另立协议。
- ASR：../../docs/voice-input-asr/NEXT-ASR-BENCHMARK.md 持有现行部署核验、服务契约与模型性能研究职责；用户报告现有 ASR 已工作，实际地址/协议必须以授权配置/实测为准，不能将仓库示例当可达服务。已有 services/funasr HTTP 与 Runtime WS 不同。消费 ASR 专项已产出的 MOBILE-ASR-API（如已存在）或最小已核实契约，不重复全模型研究。

## 4. 按依赖执行的关键任务
A. 建立新 App：在最新 main 核对并行变更、新目录现状和本地未提交文件。选择执行时官方兼容 RN/TypeScript/JDK/Gradle/Xcode 版本，固定依赖/lockfile。建立独立应用名称、bundle/application ID、package.json、Metro、Android/iOS 原生工程、必要权限、构建入口、隔离数据目录。默认不引入不必要框架，不使用旧 app 标识或删除旧目录。能实际执行的 Android 构建、TS、单测必须真实运行；iOS/Mac 缺条件明确 BLOCKED。交付安装产物或可复跑构建命令，而非空 scaffold。

B. 实现已确认 UI：按当前 HTML/PRD 转写原生 RN 界面。未选设备本地文稿模式（可拖动分隔、记忆比例）；选设备默认全屏语音自动发送。手柄可移动、全语音区域起手、精确方向/近远档/触觉、实时转写与反馈分离；上滑有声取消，静音条件撤销仅在可信证明及有效 anchor 时启用。保持紧凑设备管理、设置关闭、只读 IP、历史优先、错误反馈；无多余首页文字、模拟在线或投递记录页面。按原型各尺寸、左右手和安全区建立截图/布局/手势验收；真实 UI 与 fixture 数据必须区分。

C. 本地语音闭环（首个可用产品门禁）：复用已工作的 ASR 服务和经过验证的 resource/segment/journal 核心。实现真实 microphone PCM/停止确认、native 权限/后台释放、provider adapter、partial/full final/修订归一化、唯一段与 generation、native SQLite/sha256、启动恢复及原子提交。真实连续三段：临时转写只显示，松手锁定格式，停止和整段终稿均可信后一次提交；Markdown 格式与预览一致；重启后文稿仍在，复制正确，同文两次均保留、重复回包不二次写入、取消/迟到/失败不污染文稿。若只有整段 HTTP，清楚标为松手后转写，不冒充流式；真实服务不可访问则保留安全适配、受控测试及具体 BLOCKED，不启用伪 ASR。先通过本地闭环再开放真实自动发送。
D. 手机电脑投递：复用现有 outbox 和正式 TLS v1，补 native pinned TLS/secure store、邀请/批准/claim/health、历史设备、mDNS 候选/用户授权范围内扫描、实际网段/网络代、IP 变化仍核验原 pin+deviceId；未授权不得投递。冻结开始时选择的目标与 epoch，最终格式化快照一次持久入队；可靠 GET receipt、原 ID/hash 有界重试、断线保留、不静默改投、不把 RECEIVED 当 APPLIED。真实连续三段通过 Receiver 到已授权编辑器是下一验收门禁；缺真实设备/桌面 discovery 或条件修订接口时，记录对端缺口交桌面专项，不在此重写桌面。手机安全撤销沿正式接口；不支持已应用替换的目标时明示限制，保留文稿。
E. 可组合文本处理接口：先保留原文/终稿/处理版本、明确词库/中英术语/AI纠错 pipeline 接口与失败回退，默认不多发、不为 UI 自研模型。真实本地闭环之后才启用已验证可用纠错，模型评估由 ASR 专项承担。
F. 验收与状态：执行关联已有测试、新 RN build/typecheck/单元/集成及可实际运行的模拟器/真机。按 UI、语音、SQLite、发送分别标 DONE/PARTIAL/BLOCKED/NOT_STARTED，精确写代码位置/执行命令/版本/日志/失败及下一动作。给安装/启动步骤、构建产物位置、实际截图，缺权限/设备标 BLOCKED。正式代码候选齐备才生成唯一的本地 Codex 测试修复验收提示词；否则只给剩余差量开发提示词，不派发重叠工作包。

## 5. 交付与安全
所有产品代码、README、测试与运行证据直接提交 main，保留旧 apps/mobile、apps/desktop、apps/aiphone、原型及并行 ASR/桌面研究成果；只允许必要的共享模块/测试和明确接口变更，记录迁移来源和 diff，不强推、不覆盖本地改动。更新本 NEXT 为唯一手机执行入口，核对提交 SHA、文件与真实测试。
硬否决：未授权录音/投递、误投、误删、重复副作用、丢稿、伪 final/伪 APPLIED、明文凭据/trust-all、伪真机验收。分别按原始目标/产品语义/范围/复用防重复/技术可行性/验收/并行边界/安全进行提示词百分制等权平均；工程和实测另行评分。95 是目标，不伪造分数或外部专家认证。最终报告用用户能否真正完成操作来表述，不以代码数量代替可用性。
