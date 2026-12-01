# Desktop Receiver R1 — 逆向审计、架构与专家评审

> **R2.1 架构裁决（2026-12-01）**：桌面接收器为同仓库内独立应用，正式实现目录 `apps/desktop-receiver/`，唯一后续执行入口 [NEXT.md](../desktop-receiver/NEXT.md)，目录及依赖边界见 [README.md](../desktop-receiver/README.md)。旧 `apps/desktop/` 为独立 GameJoyPad Desktop（录音/ASR/编辑器/快捷键），本专项只读参考，不在其 main.go、internal、配置、构建或进程中增加 Receiver。此前 R1/R2 的同宿主/同进程/旧工程内 receiver-only 分支等建议已废止。历史源码事实与共用通信/可靠投递契约仍有效；阶段一须验证真实自动输入及条件撤销，手动复制仅降级。


> **2026-12-01 R2 接续更新：** 用户已提供历史 aiPhone.exe 恢复版 main.py、TextHelper.py、config.txt，旧 handler 接口已由实际恢复源码与20项隔离断言补证（原始发行物和真实Windows运行仍未证）。旧文中“未定位”是R1历史状态；新版两阶段顺序以 [R2设计](DESKTOP-RECEIVER-R2-DESIGN.zh-CN.md) 与 [R2执行合同](NEXT-DESKTOP-RECEIVER-R2-MD-DRIVEN.md) 为准，先按 [历史功能需求基线](LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md) 实现并真实验证，自动输入不再全部推迟至第二阶段。原R1安全/ACK合同保留。

源码基线 8c0de46b6c6150a55ded49c2b40b7de793f9fd25；历史 4edb7d0b59f008684c43f6c6213cf46d8d6e548b；2026-12-01。SOURCE=源码事实（非运行证明）；INFERRED=推导；PROPOSED=候选；BLOCKED=未证。旧接收器 handler 未定位；不重复之前无结果的全组织搜索。
## 1 历史接口证据
固定 [document-ai.vue](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-ai.vue)：
| 操作 | SOURCE 行与事实 | INFERRED/BLOCKED |
|---|---|---|
| 目标配置 | L148–173 单 baseUrl、默认 192.168.1.101:8088、明文 HTTP /text/input | 需电脑 HTTP 服务，真实旧进程/监听未知 |
| 持久化 | L346–385 本地 config/userConfig.json 与 localStorage | 历史只存地址，非身份/凭据 |
| 在线检查 | L699–724 GET 无参数、1000ms、异常吞掉；非 null 当可用 | 响应实际含义未知；不是授权/ACK |
| 网段扫描 | L725–761 autoCheckIp 空壳；旧 IPv4 前缀遍历1..255，旧址500ms/候选1000ms，truthy 回包改写目标 | 多电脑后回包抢占，不能沿用；真实本机 IP 获取未证 |
| 手工地址 | L949–978 配置 IP:port，默认8088，调用健康检查 | 发现与配对须分离 |
| 显示器房间号 | L443–482 手机生成8位数并保存，joinRoomWS/sendGroup emit 被注释 | 不是已证电脑认证 |
| ASR 修订 | L655–680 pgs=rpl→replace，否则append；isTouchEnd 且 final 或 origin==lastText 触发 delaySend | 远端可能需修订，但未证其锚点/行为 |
| 松手/延迟 | L1038–1057 先 delaySend(showTxt+手势)再 stopVoice；L910–929 首 timer 600ms不重置，pop 最后一项；final立即 send 并清队列，无 await | 不是标准 debounce，迟到/并发风险，不能推断旧服务器去重 |
| 发送 | L791–827 GET query，1000ms；先清草稿，等待请求/吞异常后仍 add2Md；失败提示与震动依据普通响应，更新 lastText | 手机本地可能前进但远端未知；无稳定 ID/可信 ACK |
| 全文重发 | L469–471 reSendMd；L833 reSend 跳过 add2Md | 重新发送全文不等同网络重试，旧端追加/替换未知 |
| 删除 | L796–802 doDelete+text 清临时稿不请求；无 text 时允许发删除；L857/L871–878 本地按标点截断 | 远端实际范围/效果未知，禁止盲删 |
### 旧字段逐项逆推（调用侧模型与真实服务分离）
| 字段 | SOURCE L791–863、930–945 | PROPOSED |
|---|---|---|
| text | 候选/全文；无文本无格式/删除/换行则不发送，空与 undefined 有边界差异 | 最终 payload 原样，不 trim，允许结构性换行 |
| origin | 缺省空；append 且 lastText==origin 时 resultText.replace(lastText,"") 仅去首个匹配 | 手机最终冻结，不传旧修订指令 |
| action | 缺省 append；rpl→replace；本地 replace(lastText,formatted) 首匹配而非尾部 | 仅 insert text，不开放任意 replace/delete |
| preEnter | 标题/列表等前1；本地最多6换行再拼 prefix | 手机生成真实换行，非按键 |
| doEnter | 1/2或标题后1；空列表/标题置0；本地最多6 | payload 内换行，不触发 Enter |
| doDelete | upBtn=1；有草稿只清草稿，无草稿发请求；本地标点截断 | 独立 operationId 条件取消/逆操作 |
| wrapper | **；本地移中文末尾标点到 ** 后 | 手机生成 Markdown，桌面不重包 |
| prefix | #/##/###/####、-、 - [ ]、> 等（含旧空格） | 原样 payload |
| postfix | 缺省空，换行在 postfix 之前；未见独立手势 | 原样 payload |
| reSend | 1+showMd，不更新本地文稿但仍请求 | 显式再次发送用新 ID；重传保持原 ID |
本地次序：guard→GET→add2Md；换行+prefix、换行+postfix、wrapper→append/replace→delete→lastText。首匹配替换可能错误修改旧重复内容；undefined 插入可能产生字面文本。GET query 有 URL 日志泄露风险，无认证、幂等、远端锚点。历史行为只做纯记录回放，不对真实编辑器或旧端点发送。
## 2 当前手机证据与主线
[PRD §6](https://github.com/shopable-ai/voice-input/blob/8c0de46b6c6150a55ded49c2b40b7de793f9fd25/apps/prototype-preview/PRD.md#L189-L258) 规定配对/缓存/重连/P0复制/P1插入；[voice-input.html](https://github.com/shopable-ai/voice-input/blob/8c0de46b6c6150a55ded49c2b40b7de793f9fd25/apps/prototype-preview/voice-input.html#L425-L466) localStorage、deliver/retryDelivery 模拟在线→sent/pending、undoPrevious 直接标 retracted；L693–700 固定 IP、模拟4台、地址校验，未做真实发现/配对/ACK。blob f6dd814785f467c5ece1a142e242c2719cd72326，既有记录标题 R1.19，R1.22 原文件仍未核实，保留不改。
ASR-STATE-MACHINE §2.3/L57–61、ASR-DELIVERY-PRD L5–14：共用 deliveryId/segmentId/senderId/targetDeviceId/pairingEpoch/sequence/payload/payloadHash/formatVersion；允许取消/明确跳过，重连不静默补发，UNKNOWN 阻断应用。并行 eaf325daebe67108bd6e56086c91218c124409d7 已修改 mobile 资源层/PRD/NEXT，未改桌面或本专项交付路径（compare 1 commit ahead），保留；S01–S12/T01–T56 不重复实施。实际 mobile outbox 线协议接入仍需联调。
## 3 Go 现有工程
固定 [apps/desktop](https://github.com/shopable-ai/voice-input/tree/8c0de46b6c6150a55ded49c2b40b7de793f9fd25/apps/desktop) 关键入口/平台源码审计，非全量编译/逐行形式审计。
| 源码 | SOURCE | 决策 |
|---|---|---|
| README L3–17,37–39；start.sh L6–33 | Go WebView+CGO/PortAudio，go build .，--hotkey；退出前台进程 | 复用工程/发布；新增 receiver-only 分支 |
| main.go L1,66–203 | !fyne；--hotkey 分流；可能启动 Python、远端 WS fatal；窗口 cleanup | 在 ASR 初始化前分流；不依赖 ASR |
| hotkey.go L72–185 | --hotkey 先识别器；127.0.0.1:19527 /toggle-voice-popup,/health,/status | LAN 独立 mux/监听；不扩大旧服务暴露 |
| service/hotkey_server.go L46–81,88–177 | 另一个固定 loopback19527，start/stop 等 | 不能从文件存在推断被当前入口启用；核查重复绑定 |
| hotkey.go L919–1006 | AppleScript 获取前台应用名，activate/set clipboard/Cmd+V；无目标仍直接粘贴，成功仅日志 | 不复用为远程入口；焦点、剪贴板、换行、真实效果均不可靠 |
| main_standalone.go L1,28–32,735–762 | standalone tag，/:port 默认8080、/ws ASR、CheckOrigin true | 不启用为 receiver；与 !fyne 入口可能冲突，实际 build 验证 |
| main_fyne.go L1,54–140 | fyne 旧入口 | 保留不扩展 |
| ui/webview.go L42–110,149–205,288–305; ui/window.go; ui/voice_popup.go L83–109 | 本地 UI、JS binding/主线程/弹窗 | 复用壳；独立 receiver UI，远程内容不进特权 binding |
| index.html L1560–1600,2197–2275 | navigator.clipboard/execCommand、ASR bindings | 复制 UX参考，不以 alert 证明效果 |
| AiPromptHelper/macos/AiPromptHelper/main.swift L6,177–233,289–395,529–542；Info.plist L23–26 | NSStatusItem、CGEvent tap、5秒健康检查、TCC提示、LSUIElement | 复用菜单栏壳/权限 UX；纯接收不启动全局键盘监听 |
| config/config.go L20–96；service/process_manager.go L34–89,145–188 | ASR 8765、配置、Python 子进程 | receiver 独立配置/安全凭据，不能用 ASR API key |
| build-client.sh/build-release.sh L39–85；build-windows.bat L28–32,76；helper build.sh | GOOS/CGO、HTML 资产、Swift .app | 同发布；先实测 macOS 签名/TCC/构建；脚本非成功证明 |
audio/、text/、ASR clients 属电脑自录音，不修改或引入 receiver。go.mod systray indirect 非托盘实现证明。真实运行、签名、跨平台与权限均 BLOCKED。
## 4 推荐架构
手机 outbox→HTTPS receiver→认证/校验→SQLite inbox+ledger durable tx→RECEIVED→收件箱→本地 ApplyCoordinator→平台适配→APPLIED/UNKNOWN。
建议 apps/desktop/internal/receiver/{discovery,pairing,transport,store,delivery,apply,platform}；main.go --receiver 分支或同工程 cmd/receiver（构建尖峰选一），同产品发布；核心包不 import CGO/ASR，store driver/持久策略实测。单实例锁、OS 用户数据目录、SQLite unique constraints + 事务；WAL/fsync 断电验证。表 receiver_meta(deviceId,keyRef), peers(senderId,epoch,tokenHash,scopes,revokedAt), lanes(senderId,epoch,maxSequence), messages(immutable fields,payloadRef,state,revision,receiptId,ordinal,intent,evidence), operations(operationId,requestDigest,result), audit(redacted), tombstones。
STOPPED→STARTING→READY_RECEIVE→PAUSED/DEGRADED→STOPPING→STOPPED。DB/key/TLS/listener 就绪后才 ready；mDNS失败可手工；端口冲突明确错误；停止时撤广告、禁止新请求、有界 drain/落盘。sleep/wake 重验端点；锁屏默认不应用。单 sender lane 按序；多 sender 独立接收，global ordinal UI排序；全局仅一个本地授权 apply lease，绑定 sender/epoch/target/consentGeneration；UNKNOWN 阻断同目标所有自动应用，仍可接收；撤权与 intent CAS；重启 APPLYING→UNKNOWN，旧未应用积压须本地授权恢复。OS 非事务，不伪造 exactly-once。
## 5 平台输入机制（候选与限制）
| 路径 | 效率/风险 | 选型 |
|---|---|---|
| 收件箱+主动复制/粘贴 | 中；外部实际粘贴不可证 | P0，不标 APPLIED |
| 受控编辑器事务 API | 高；精确版本/范围/hash、可条件逆操作 | P1 首验证目标 |
| 浏览器扩展受控草稿 | 高；tab/frame/document/element/revision；DOM改变非服务提交 | P1 可选，明确站点授权，禁止提交 |
| macOS AX | 高；TCC/可写属性、读回；任意应用不支持原子范围 | P1 按控件能力验收 |
| Windows UIA/ValuePattern/SendInput | 高；TextPattern 非通用可写，UIPI、焦点约束 | 分应用验收，拒绝受保护输入 |
| Linux AT-SPI/Wayland portal | 中；compositor/会话授权差异 | 分平台，缺能力手动 |
| 剪贴板+模拟粘贴 | 高；共享剪贴板、焦点、延迟读取、无通用证明 | 默认禁自动；仅本地 opt-in/兼容列表后实验 |
| 模拟逐键 | 低；Unicode、IME、多键副作用 | 不作默认 |
官方资料：[Apple AX](https://developer.apple.com/documentation/applicationservices/axuielement_h?changes=_5)、[NSPasteboard changeCount](https://developer.apple.com/documentation/appkit/nspasteboard/changecount?changes=_1)、[Windows ValuePattern](https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.valuepattern.valuepatterninformation.isreadonly?view=netframework-4.8.1)、[SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput)、[XDG RemoteDesktop](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.RemoteDesktop.html)。官方能力不等于本项目已实现。
Adapter: Probe(target)→capabilities; Prepare(snapshot,anchor,consentGeneration)→plan; ApplyOnce(plan,operationId)→provedApplied/provedNoEffect/uncertain; Inspect(operationId)→proof; UndoIfMatch(anchor,operationId)→proof/reject/uncertain。目标为进程(PID+启动标识、bundle/app ID)、用户会话、窗口、编辑元素、文档代、版本/选择范围/hash；不是应用名/标题。默认仅空选区；密码、终端、命令栏、锁屏、未知控件、IME composition、焦点变动拒绝；不自动激活别的应用。换行纯文本非 Enter 键；Markdown 不解析为命令/HTML。API成功/keypress/clipboard write 不是 APPLIED；需受控事务 ACK 或可信精确读回。通用焦点无法原子验证，不能开启无人值守。
剪贴板 P0 用户主动复制（告知覆盖/系统同步）。P1 临时粘贴实验保存可安全恢复的全 types/数据，确认目标实际消费、所有权/版本及值后才考虑恢复；延迟读取、惰性 provider、多格式、用户新值、检查恢复竞态须测。changeCount/Windows序列只能检测部分竞争，非 CAS；无法保证则禁自动恢复/拒绝此模式，不能覆盖新值。
## 6 反方审计与评分
角色化评审（非独立专家）：产品/UX18/20（邀请长串、P0仍手动）；桌面14/15（打包/TCC）；移动9/10（原生 pin/网络权限）；通信14/15（序列/ACK联调）；安全19/20（配对凭据/剪贴板实证）；可靠14/15（崩溃/DB/OS）；测试5/5（设计覆盖，非通过）。综合93/100；产品形态94，95目标未达，不凑分。
| 反方主张 | 否决/修正 |
|---|---|
| 旧 /text/input 最快 | 明文、无授权/ID、扫描改投/删除未知；拒绝默认兼容 |
| 6位码直接 HTTP | MITM/暴力，必须可信视觉高熵邀请+pin 或审查过的 PAKE |
| 同 ID 等于 exactly-once | DB幂等≠OS；写 intent，未知阻断，禁止盲重试 |
| 粘贴日志等于成功 | 错焦点、无回读；不标 APPLIED |
| 自动重连补发 | 原目标保留，人工恢复，不静默补发 |
| 多手机并发输入 | 单授权应用租约，不争夺焦点 |
| 永久全文记录 | 数据最小化、清正文保 ledger，容量背压 |
| 平台通用 Ctrl+V | 权限/控件/IME 差异，逐适配器实测 |
误投/误删/重复副作用/越权/伪成功/静默补发/已确认内容丢失一票否决。需安全配对尖峰、DB崩溃与受控编辑器/真机证据后再评。
