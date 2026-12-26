# 真实 App 到 Mac 4G 与 Mac96 的验收目标

## Mac 4G 优先验收聚焦直写

在实体手机的待交付原生 App 里配对一次。用户在 Mac 4G 的 TextEdit、Safari 或 Script Editor 放好光标或选区，在手机正常按住说话后松手，或点击录音后点「停止」。每笔有效终稿自动写入**起录时的字段和范围**一次。从停止录音到实写，额外的确认、发送、选目标和电脑热键动作均为零。录音、临时字幕及等待识别时目标和账本保持原样。收到原投递的 APPLIED / PROVED，且实际目标已读回确认时，手机显示一次写入成功。

## Mac96 验收 OpenDesk 交付入口

从正式 OpenDesk 应用目录找到并打开「Voice Input Receiver」。记录宿主版本、实际加载的小应用版本、运行进程、工作模式和 helper 指纹，核对实际运行的 helper 在图形会话中已获辅助功能权限，再以面板展示的身份完成原生 App 配对。聚焦直写沿用 Mac 4G 的录音和读回通过线。验证关闭管理面板后继续直写，退出宿主后接收停止，正常重开保留原身份、配对和回执。带旧暂停记录升级、重连和重启后，仍按当前认证健康结果判断能否接收。固定「接收文字」框从核对终稿后显式发送，另走历史 QA-01 至 QA-07。 [正式聚焦直写交付门禁](opendesk-voice-input-receiver-prd.zh-CN.md#正式聚焦直写交付门禁) · [固定接收框专项](opendesk-voice-input-receiver-prd.zh-CN.md#5-验收用例)

## 关键 UI 与写入条件

| 条件 | 操作 | 通过线 |
| --- | --- | --- |
| C01 / S01 配对与开录 | 未配对按住录音。走发现和手填，试错码、失效码和有效六位码。关闭设置、冷启手机 | 按下期间可打开配对入口，零开麦、零投递。错码和失效码有恢复提示。成功后展示同一电脑身份，冷启零补发。 |
| C10 连接状态与升级 | 用同批 Pixel 原生 App 分别在 Mac 4G 和正式 OpenDesk 入口执行新配对、重连、手机与接收器冷启、旧暂停升级，覆盖离线、身份失效、权限及焦点。对照健康、捕获和原回执 | 已选电脑只显示一个与认证健康相符的状态，「可连接」和「拒绝接收」零并存。旧暂停升级后零阻塞，旧暂停直写版提示更新，旧固定框提示到电脑开启接收。健康连接通过当次焦点捕获才开麦，受阻有原因和动作，零误写。恢复动作零补发，新段写一次。 [C10 子项](voice-input-ui-acceptance.md#连接状态原生回归) |
| C02 / C03 正常结束和换目标 | 同一配对跑两种结束操作、流式及整段识别。依次在 TextEdit 行中、Safari 多行选区及单行框、Script Editor 正文操作 | 目标全文逐字等于原文按起录范围插入或替换终稿的预期。相邻字段及原窗口全文一致。每笔目标实写一次，无提交、执行或 Enter 事件。 |
| S02–S07 / C04 拒绝与对账 | 无有效焦点、辅助功能缺失、离线、失焦后回原框、只读／密码、录音取消、ASR 空或失败。写入后模拟丢回执，冷启再查询 | 已知开录阻塞给出原因和动作，零采集。任何拒绝均零误写。已产生的有效稿件可恢复，断网或重启零补发。待查按同一电脑、同一投递 ID 核验，正文至多写入一次。 |
| C08 / C09 换行与撤销 | 多行框「换行」，单行框同操作。连录两笔后撤销，再换框或手改后尝试 | 多行只增加一个 LF。单行零修改、零 Enter、零提交。撤销只移除最近仍可验证的原语音范围，保留前一段、独立 LF 和对照。 |
| C05–C07 / S08 原生 UI | 默认尺寸、320 dp／200% 字号和软键盘下完成连接，依次查看录音、处理中、成功、断线和待查。用 TalkBack 走同一路径 | 触区至少 44 × 44 dp，关键文本完整、控件可见或纵向滚动可达。状态播报一次，关层回到入口。健康直写无终稿确认弹层。 |
| Mac 管理 UI | Mac 4G 正常／窄窗，以及 Mac96 的 640 × 580、480 × 520 和 200% 字号，用键盘及 VoiceOver 对照授权、配对、状态和故障 | 设备名、接收状态、完整六位码及有效期可辨，权限入口可操作。聚焦直写面板无暂停或恢复接收控件。键盘顺序合理，焦点可见，长内容可滚动，接收时焦点留在原目标。 |

逐笔留手机及 Mac 前后原图、目标和对照全文、光标或选区、终稿来源、脱敏投递 ID、实际回执及写入次数。用同批待交付构建复跑核心路径并打开原图核对。实体手指和真人口述、实体麦克风采集扬声器样音、受控 ASR 和固定文本诊断各自记录。缺证对应项保持待验。 [真机执行单](native-direct-input-run.zh-CN.md) · [完整 UI 矩阵](voice-input-ui-acceptance.md)

## 本批交付状态

| 入口 | 本批还需的证据 | 状态 |
| --- | --- | --- |
| Mac 4G 独立 Intel 接收器 | C10 的旧暂停升级、离线和原配对冷启复连已取证。同批 Pixel 实麦样音在 TextEdit 完成两种录音结束方式、LF 和撤销。真人口述、其它字段、其余 C10 子项及完整 UI 门禁仍待签核。 | 部分通过。 [本批状态证据与全文对账](../apps/voice-input-mobile/evidence/reception-state-2026-12-04/acceptance.zh-CN.md) |
| Mac96 正式 OpenDesk 小应用 | 正式目录 0.11.0 安装、辅助功能、Pixel 六位码配对、TextEdit 两种结束方式、LF 与撤销均有本批实测。逐笔原图、真人口述、其它字段与完整 C10 和 UI 门禁待验。 | 部分通过。 [本批实装与原生证据](../apps/voice-input-mobile/evidence/reception-state-2026-12-04/acceptance.zh-CN.md#mac96-正式-opendesk-小应用) |

Pixel 优先从原签名或安装渠道原位更新并保留文稿、配对和设置。使用隔离 Release 时记录其版本、签名或包标识差异及未覆盖的原安装状态。下列既有结果按各自版本和来源保留，实麦样音的识别准确性与实写一致性分别记录。

## 2026 年 12 月 4 日实测

### Mac 4G · Pixel 5 原生聚焦直写

Mac 4G 为 macOS 12.7.6 Intel，运行独立 Go 接收器 desktop-receiver-darwin-amd64，SHA-256 为 7200e9adc0e67510f4d079009f75f8f0947a596e8e859527515e71ca0cc3052f。Pixel 5 为 Android 13，实装隔离 Release 包 com.shopable.voiceinput.mobile.standardqa20261204 0.1.0 (1)，APK 指纹为 2a313baaa771ff99812bda6c187af1600198db6d9009e82d6d5b2b969c20a511。沿用 Mac 4G 配对，经 Wi-Fi 投递。ADB 激活 App 的录音动作，实体麦克风收扬声器样音，走已配置的真实流式 ASR。打开双端原图核对。手机原图和录屏含既有草稿，留在私有取证目录 /private/tmp/voice-dual-mac4g.0qN8f84q。

| 用例 | 预期 | 实测与结论 |
| --- | --- | --- |
| C01 / C02 / C08 / C09 TextEdit | 手填配对在冷启后保留。两种录音结束均自动写入原光标。独立 LF 和撤销精确 | 同一 APK 和接收器此前已完成错码、正确手填及冷启，对账了两笔 TextEdit 实写、一个 LF 和撤销最近一笔。原字段以外零改动。这些子用例通过。 [实机记录](../apps/voice-input-mobile/evidence/native-direct-input-gates-2026-12-04/acceptance.zh-CN.md) |
| C02 / C03 Safari 多行 | 点「停止」后只替换选区，写入一次 | 起录选区为第 9–18 位的 [REPLACE]，录音期间零投递。停止后全文为「B-prefix 语音输入验收蓝京飞过海面 B-suffix」，单行和对照不变。手机显示已写入，原回执 17021ee20ac6，APPLIED / PROVED。实写通过。 [之前](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/safari-click-before.png) · [之后](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/safari-click-after.png) · [对账](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/safari-click.json) |
| C02 / C03 Safari 单行 | 切到同页另一输入框，松手后只插入原光标 | 起录光标 10，只有单行字段更新，先前多行终稿和对照保持原样。手机显示已写入，原回执 b96824cb75a8，APPLIED / PROVED，Enter 和提交均为 0。实写通过。 [之前](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/safari-hold-before.png) · [之后](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/safari-hold-after.png) · [对账](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/safari-hold.json) |
| C02 / C03 Script Editor | 换应用后一次替换正文选区，另一文稿不变 | 同一配对按住再松手，原选区 18,9，读回全文恰为预期替换，光标移到 30,0。独立读回对照原样。手机显示已写入，原回执 a7e72420e71d，APPLIED / PROVED。实写通过。 [之前](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/script-hold-before.png) · [之后](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/script-hold-after.png) · [对照](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/script-control.png) · [对账](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/script-hold.json) |
| C08 Safari 单行换行 | 拒绝换行，零 Enter 或表单提交 | 点「换行」后字段、选区、Enter 和提交计数不变。手机提示聚焦多行文本框。原回执为 NOT_APPLIED / REJECTED / NEWLINE_UNSUPPORTED。通过。 [窗口](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/single-lf-mac-after.png) · [对账](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/safari-single-lf.json) |
| C04 / S03 Safari 只读与密码 | 开录被拦截，零投递，字段原样 | 实际聚焦只读框、密码框各按住一次，抬手前已提示聚焦可编辑输入框。两次均零新增投递，字段及计数不变。拒绝通过，系统麦克风事件待验。 [只读截图](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/readonly-mac-after.png) · [只读对账](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/readonly.json) · [密码截图](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/password-mac-after.png) · [密码对账](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/password.json) |
| C04 / S06 Safari 录音中换焦点 | 目标和新字段均零误写，手机提示保留终稿 | 多行框起录后切到可编辑对照。停止后手机提示原输入框、内容或选区已变化，原文已保留。所有字段及计数不变，原回执为 NOT_APPLIED / REJECTED / FOCUS_CHANGED。通过。 [原焦点](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/switch-focus-mac-before.png) · [切换后](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/switch-focus-mac-after.png) · [对账](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac4g/switch-focus.json) |

三笔新实写均只新增一笔投递，电脑逐字匹配该笔 ASR 终稿。三笔的样音识别均有偏差，例如「蓝鲸」识别成「蓝京」。样音识别准确性失败。标准包原位更新仍缺原签名或原安装渠道。真人口述、整段识别、丢回执冷启、布局与读屏门禁待复验。 [标准包差异](../apps/voice-input-mobile/evidence/standard-pixel-mac96-2026-12-04/acceptance.zh-CN.md)

### Mac96 · OpenDesk 实装与聚焦直写候选

| 检查 | 预期与实测 | 结论 |
| --- | --- | --- |
| 运行宿主与已安装入口 | 正式目录和运行宿主均为 OpenDesk 2.12.0 build 1。目录登记 Voice Input Receiver 0.9.8，运行时目录的 ARM64 helper 与包内指纹相同。包用 -enable-opendesk 启动面板适配器，本轮两次检查均无正式 Receiver 运行进程。 | 实装版本核实，待从目录启动复验。 [实装证据](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac96/installed.json) |
| 0.11.0 ARM64 包与协议 | 包含聚焦直写标记，15 个小应用源文件与本地 ClawDesk 逐字节相符。2.12.0 的 validate 和 doctor 检查通过。开发回环完成 TLS 配对，受控编辑器逐字读回中文、Emoji 和多行 Markdown。同 ID 查询和重复提交返回同一回执，撤销后原凭据被拒绝。 | 包和回环协议通过。 [包校验](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac96/validate.json) · [Doctor](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac96/doctor.json) · [回环对账](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac96/dev-control-report.json) |
| 0.11.0 标准模式 | SSH 会话第一次启动超时。用已登录图形域的隔离 LaunchAgent 启动同一候选 helper，管理接口 HTTP 200，报告支持聚焦直写，辅助功能状态为 permission-required。结束后清理本轮服务和测试身份。 | 标准 helper 启动通过，聚焦字段实写待授权。 [SSH 启动](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac96/loopback-report.json) · [图形域启动](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac96/aqua-startup.json) |
| 正式目录、真实 App 与 UI | Mac96 图形桌面有活跃的 WorkBuddy QA，截图权限预检未通过。正式目录保留 0.9.8。候选目录启动、Pixel 投递和目标实写原图待收集。 | 待验。现场从正式目录加载 0.11.0，授权实际运行的 helper，再配对和真人口述，按本页条件对账。 [图形会话核对](../apps/voice-input-mobile/evidence/dual-mac-e2e-2026-12-04/mac96/gui-preflight.txt) |
