# 语音定稿与电脑投递纠错

2026 年 12 月 27 日 · [产品需求与功能树](voice-input-product-requirements.md#3-需求与功能树) · [关键验收条件](voice-input-ui-acceptance.md#c114-定稿修订与重复投递) · [交付进度](voice-input-delivery-verification.zh-CN.md#12-月-27-日--语音定稿与电脑投递纠错核查)

## 目标

手机说话时字幕可改词、重断句和补标点。正常松手或点「停止」后，原电脑只收到这一段的完整终稿一次，旧字幕不进入正文。故意重复口述两段相同的话，按两段分别写入。整个过程无需补点发送、核对、重选电脑或关闭浮层。面板实收和原光标直写分别签核。

## 旧版和当前实现对照

[旧手机链路矩阵](voice-input-legacy-mobile-send.zh-CN.md#发送链路矩阵)逐段核对摇杆、权限、原生桥、字幕、候选、HTTP、重连和预览，附[本地 APK 对照](voice-input-legacy-mobile-send.zh-CN.md#原生桥权限及安装包)及[现行 ASR 路线](voice-input-legacy-mobile-send.zh-CN.md#当前实际发端与差异)。历史三版源码回放与安装包静态内容分别记录。旧 Windows 实写仍缺同笔证据。

| 环节 | 已确认的行为 | 边界 |
| --- | --- | --- |
| 旧手机端发送（相邻 `todo-user-vue`） | `991681b4` 与 `25a6b724` 的 `src/modules/todo/views/document-ai.vue`。松手先将当前文字入队再停录。首候选启动固定 **600 ms** 窗口，后续候选不重计，超时取队尾。松手后满足回调条件的 `is_last` 会立即尝试发送并清空候选。`pgs=rpl` 映射为 `action=replace`，连同 `origin` 等经 `GET /text/input` 发送。 [既有源码审计](../apps/prototype-preview/HISTORICAL-ASR-AUDIT.zh-CN.md) | 窗口到期时可能先发临时稿，终稿晚到可再发一次。源码和旧 Android 安装包静态资源都能核对该逻辑。没有原手机与接收端同笔实写时序。 |
| 旧手机端讯飞识别（同一相邻仓库） | `e0c354e6` 的 `src-capacitor/android/app/src/main/java/com/todo6/SpeechXunfei.java` 启用 `dwa=wpgs` 和标点。收到 `rpl` 按 `rg` 清除旧片段，再以 `sn` 存入新片段、拼回全文，并将原文和 `is_last` 带给页面。`25a6b724` 的 `com/common/SpeechXunfeiPlugin.java` 也可核对。 | `voiceEnd` 和 `stopVoice` 成功都不代表终稿已到。`25a6b724` 的 Java 与 Vue 对回包封装的静态预期有差异。源码可确认设计，不能据此签核历史 App 实际联机。 |
| 2020 年 AI 麦克风接收端 | 仓库 `7fc39c8` 恢复的 Windows 代码有 `GET /text/input`，可追加、替换、删除、退格、前后回车、格式化和打开配置目标。详见下方逐项追踪。 [归档源码](../apps/aiphone-legacy/main.py#L31) · [恢复记录](../apps/aiphone-legacy/README.md) | Windows 备份单独证实电脑端接口。其中未包含原手机 App、网页或 ASR 源码。按字数退格及全局文本匹配可能误删，也无法证明写入目标。 |
| AI 麦克风恢复版 | 兼容旧 GET，并提供 `POST /text/input`。保留 `action=replace` 和同源延展。桌面模式先核对窗口和光标前已渲染原文。 [接口](../apps/aiphone/README.md#接口和指令配置) · [编辑器](../apps/aiphone/editor.py#L136) | 独立兼容入口，手机由重建网页调用系统输入法听写。没有语链的原投递 ID 和实写证明。 |
| 旧 React Native 参考 | Git `bd7a37d` 的 `apps/mobile/src/screens/HomeScreen/index.tsx` 在手势结束后停止采集，取当时已确认或临时文字形成 Markdown。 [旧版对照](voice-input-product-requirements.md#旧版做过什么) | 属 FunASR 原型，保留为旧行为参考，不能据此认定原手机发送协议或半秒策略。 |
| 语链 Android 讯飞直连 | 会话内按片段序号 `sn` 合并 `pgs=apd/rpl`，`rg` 表示被替换的片段序号范围。送完封存 PCM 和结束帧后收到成功终态，才返回完整文字并关闭会话。 [直连适配器](../apps/voice-input-mobile/src/xfyunStream.ts#L46) · [Android 定稿](../apps/voice-input-mobile/src/androidRecoveryController.ts#L416) | 这里的替换发生在识别缓冲区。直连采样数来自本地送帧，供应商实际收到的采样数没有独立证明。 |
| 语链讯飞网关 WSS | 网关也合并追加和范围替换。协商 `text_mode=snapshot` 后手机用完整快照覆盖临时文字，终帧需在结束标记之后并匹配 `through_samples`。未协商的旧网关客户端只收完整终稿。 [网关](../services/xfyun-iat-v2/gateway.py#L131) · [快照接收](../apps/voice-input-mobile/src/streamingAsr.ts#L105) | 普通 FunASR 有序增量保留现有语义。未声明快照的完整文本会被当作增量，须按 CX05–CX06 对各实际服务分别测。 |
| 语链正式发送端 | 开录前锁定目标，等合格终稿后按段确定载荷。各出口有一次定稿入队保护。面板单段补尾 LF。安全直写可在首次投递前按 AR01–AR06 应用已授权的文字整理。 [面板派发](../apps/voice-input-mobile/src/App.tsx#L1381) · [直写派发](../apps/voice-input-mobile/src/App.tsx#L1496) | 没有停录后固定 500 或 600 ms 的发送定时器。完整终态前继续等待，终态通过后进入正常队列。投递载荷封存后迟到的 ASR 或整理结果不触发补写。 |
| 语链正式电脑端 | `POST /v1/voice-input/segments` 接收 `segment`、`draft` 及适用的独立 LF。原 ID 可 GET 查询，同配对同 ID 同载荷重放复用原收件记录，改载荷走冲突。安全直写可按原证明执行受限撤销。 [接收路由](../apps/desktop-receiver/internal/receiver/receiver.go#L729) · [请求核验](../apps/desktop-receiver/internal/receiver/receiver.go#L900) · [撤销](../apps/desktop-receiver/internal/receiver/focused_undo.go) | 正式协议没有面板或直写的上屏后指定原笔替换入口。撤销和用旧 ID 再 POST 无法当作纠错使用。原 ID 查证依据实际应用和证明。 |

相邻仓库可用 `git -C ../todo-user-vue show 25a6b724:src/modules/todo/views/document-ai.vue` 复核。重点行是 655–675、791–821、910–929、1038–1053。`e0c354e6` 的讯飞旧 Java 回调及设置在 126–166、211–220 行。历史审计曾引用的 `4edb7d0b` 本地对象不可用，审计所列四个文件与本地 `25a6b724` 的 Git blob 相符。这些源码能独立证明调用方和执行分支，二者在原装机上的联机结果仍缺同笔证据。

## 旧接收操作矩阵

旧手机栏的行号均指 `25a6b724:src/modules/todo/views/document-ai.vue`。本地 `showMd` 在 HTTP 尝试后独立更新，即使请求失败也可能更新。`add2Md` 还调用 `push2ScreenApp` 推送 Markdown 预览。`991681b4` 的手机与 `document-show.vue` 有实际启用的 socket 预览连线，`e0c354e6` 和 `25a6b724` 的发送及显示绑定已注释，仍保留本地 `showMd`。预览和手机的振动反馈无法证明 Windows 实写。旧桌面普通操作返回 `errno: 0, data: "done"`，匹配快捷指令返回 `open ok`，缺必要参数时返回 `errno: 1000`。两种成功回包均无字段身份、范围或写后全文。

| 操作 | 旧手机调用及本地预览 | 旧 Windows 的范围和执行 |
| --- | --- | --- |
| `append` 与 `origin` | `sendText` 默认 `append`、空 `origin`。本地 Markdown 在同源时从新增文字去掉首处旧词，再追加（791–827、829–863）。 | `origin==lastText` 时在**格式化结果中全局去掉**上次原文字串，再粘贴。其他情况粘贴全部。`lastText` 跨请求、窗口和发送端共用。粘贴由剪贴板和 Ctrl+V 完成。 [路由](../apps/aiphone-legacy/main.py#L92-L100) · [键盘](../apps/aiphone-legacy/TextHelper.py#L10-L18) |
| `replace` | 讯飞 `pgs=rpl` 映射为 `replace`，带原文 `origin`。本地 Markdown 用 JS 字符串替换改首个匹配项，可命中较早同文（829–863、1038–1053）。 | 不按 `origin` 校验。按 `len(lastText)` 逐次退格，再粘贴 `prefix+text+postfix`。退格长度来自原文，包裹符、标点、多码点字符及相邻手工文字均没有范围保护。 [路由](../apps/aiphone-legacy/main.py#L92-L100) · [退格](../apps/aiphone-legacy/TextHelper.py#L93-L99) |
| `doDelete=1` | 上滑 `upBtn` 映射为 1。有临时字时仅清 `showTxt` 和预览字幕，不发 HTTP（796–799、930–944）。无临时字才请求电脑删除。`showMd` 另用 `delLastAword` 删除最后一段，倒查中文标点、英文逗号/句点/问号及 CR/LF，忽略最后一个字符，保留找到的分隔符（857、871–878）。 | 最先执行 `delLastAword()`。最多 100 轮 Shift+←、Ctrl+C，检查 `select[:-1]` 的 `，。？！` 和 CR/LF。遇到边界按分支缩选并处理相邻空白，或在复制到相同长度时结束，才对选区发退格。若耗尽且未找到边界或长度稳定条件，源码不发退格。没有确认复制来源、原笔或回读。CRLF 与单换行分支可能在同轮运行，实际选区依赖编辑器。 [路由](../apps/aiphone-legacy/main.py#L49-L64) · [边界扫描](../apps/aiphone-legacy/TextHelper.py#L37-L91) |
| `doDelete=N`（`N>1`） | 发送函数可透传，已查的手势映射只生成 1。本地 `add2Md` 对真值仍按删句处理，不按 N 数字退格。 | 对可解析的 N 重复 N 次 Backspace。0 或负数无正向循环。无字素、字段、次数上限或原投递校验。 [路由](../apps/aiphone-legacy/main.py#L53-L58) · [退格](../apps/aiphone-legacy/TextHelper.py#L93-L99) |
| `preEnter`、`doEnter` | 下滑近／远档对应 1／2 次后置回车，标题等手势用前置回车。预览生成 LF，每个计数最多六个，空文字遇 `- ` 或匹配 `/# /` 的标题时抑制后置 LF（834–848、930–944）。 | 分别在文本前／后发实际 Enter 键，非独立 LF 协议。空文字配 `- ` 或含 `##` 的前缀时跳过后置 Enter，单 `# ` 的判断与旧手机预览不同。快捷指令分支早返回，跳过后置 Enter。 [前置](../apps/aiphone-legacy/main.py#L60-L64) · [后置](../apps/aiphone-legacy/main.py#L102-L110) |
| `prefix`、`postfix`、`wrapper` | 标题、列表、待办、引用生成前缀，右下生成 `**`。`postfix` 可透传，已查手势未生成。预览可叠加前后缀和包裹符，将句末中文标点移出加粗符号（805–815、834–856、930–944）。 | `append` 的 `wrapper` 优先于前后缀，并调整句末标点。`replace` 实际粘贴前后缀包裹的原文，忽略 `wrapper`。只有包裹符且无其他有效参数不能通过入口检验。 [路由](../apps/aiphone-legacy/main.py#L49-L51) · [格式及落字](../apps/aiphone-legacy/main.py#L66-L100) |
| 快捷指令 | 上送普通识别文字，所查调用不带独立的指令动作字段。`add2Md` 按请求参数独立更新，不能从预览判断电脑是否打开目标。 | 先执行参数中的删除和前置 Enter，再以原文字按配置前缀匹配目标，执行 `webbrowser.open` 后提前返回。不会粘贴正文，不检查目标是否真的打开。 [分派](../apps/aiphone-legacy/main.py#L53-L90) · [历史配置](../apps/aiphone-legacy/config.txt) |
| `reSend=1` 与旧整稿入口 | `reSendMd()` 把当时 `showMd` 作为文字发给电脑。在 `add2Md` 开头跳过再次追加本地及推送预览（469–471、791–833）。`clearMd()` 只清本地稿并更新预览（472–476）。 | 路由不读 `reSend`。按普通文字及 `action/origin` 处理，无旧笔 ID、专用全文类型或去重。再次主动发同一稿可再次应用。 |
| 其他删除辅助函数 | 在已查发送路径未找到调用。 | `delTextArray` 和 `delStrByAll` 存在于归档助手，但未接到 `GET /text/input`，不计接口能力。 [辅助函数](../apps/aiphone-legacy/TextHelper.py#L20-L30) · [未接入分支](../apps/aiphone-legacy/TextHelper.py#L101-L133) |

## 当前接收与编辑能力

| 链路与状态 | 交付、格式与回执 | 删除、替换、撤销及换行边界 |
| --- | --- | --- |
| **AI 麦克风恢复版 · 历史兼容** | `apps/aiphone` 接受带 Bearer 的旧 GET 查询和 POST JSON。支持前后缀、包裹符和中文标点移出粗体。`reSend` 无去重语义，快捷指令先分流，预览模式只识别不打开目标。网页「发送、删除上一句、回车」调用该入口。 [路由](../apps/aiphone/main.py#L77-L116) · [网页](../apps/aiphone/static/app.js#L169-L187) | `doDelete=1` 按最多 100 字素的后缀找中文标点或 CR/LF，`2–100` 执行计数退格，前后 Enter 各至多 20 次。预览的计数退格按字素，macOS／Windows 桌面发系统键。显式替换或同源延展匹配窗口与上一笔渲染文本，扩选并复制一致才粘贴。`replace` 需非空新文，不能同时删句或前置 Enter。桌面无原字段身份、目标写后全文或持久投递账本。 [编辑器](../apps/aiphone/editor.py#L65-L90) · [桌面键盘和剪贴板](../apps/aiphone/desktop.py#L222-L265) |
| **Go 接收器 · 正式协议** | 严格 JSON 的 `POST /v1/voice-input/segments`，结构只接受有效的 `segment/draft/newline`。格式由手机预先渲染进载荷。正式路由不接受旧 GET 查询、`action`、`doDelete`、`preEnter/doEnter`、`reSend` 或快捷命令字段。同配对同 ID 同载荷查原记录，异载荷冲突，原回执凭原配对查询。同文不同段用不同 ID。 [路由](../apps/desktop-receiver/internal/receiver/receiver.go#L737-L768) · [校验及去重](../apps/desktop-receiver/internal/receiver/receiver.go#L900-L997) | 独立 `newline` 只允许聚焦模式的单个 LF，仅在安全目标验证后应用。`/undo` 有独立操作 ID，按原配对和原锚点判定。尚未应用的 `RECEIVED` 可走相应取消分支，无正文编辑；已应用的逆转由实际目标决定。无正式上屏后任意删除或带新文本的原笔替换。 [撤销路由](../apps/desktop-receiver/internal/receiver/receiver.go#L1097-L1190) |
| **OpenDesk 固定面板／仅接收 · 面板实收单验** | `segment` 追加一段且手机补尾 LF。两个显式入口各以独立 `draft` 发送点击时的完整 Markdown。Go 桥检查原面板、租约和尝试。兼容 ACK 允许省略 `rangeHash`，仍需独立读回实际目标。 [面板入口与证据](voice-input-ui-acceptance.md#mac96-手机配对与收件) · [ACK](../apps/desktop-receiver/internal/receiver/external.go#L305) · [宿主适配](../apps/desktop-receiver/adapters/opendesk) | Go 拒绝对已应用面板项使用 `/undo`，无上屏后替换和独立 LF。相邻 `clawdesk` 检出的 `6c188234` 在 `internal/voiceinputingress/ingress.go` 识别撤销及操作查询路由，`pairing.go` 的原生宿主没有分派这两项。归档启动器 0.16.1 有复制及最近五条淘汰，未见单条移除。受控重建清空列表但保留 SQLite 回执，Mac96 实装另核。 [归档夹具](../apps/voice-input-mobile/evidence/mac96-inbox-2026-12-27/README.md) |
| **OpenDesk 外部 AX 调用 · 独立候选** | 每次明确打开绑定原编辑框、末尾光标及一次调用。按原调用发送、写入并查证。与固定面板后台收件分验。 [桥与调用](../apps/desktop-receiver/internal/receiver/opendesk.go) | Go 对已应用的外部调用拒绝当前 `/undo`，也不支持该路的独立 LF 或原笔替换。不得把外部调用、日常面板和安全聚焦视为同一端。 |
| **受控文稿／VS Code · 条件末尾逆转** | Go 受控文稿按文档版本追加。VS Code 候选把一笔 Markdown 追加到绑定的末尾文稿，核对版本、正文和 UTF-8 范围。 [Go 的外部操作](../apps/desktop-receiver/internal/receiver/external.go) · [VS Code 核心](../apps/desktop-receiver/adapters/vscode/core.cjs) | 受控文稿尾部锚点或 VS Code 精确后缀的条件逆转已实现，手改／版本／锚点冲突拒绝。VS Code 用受限的末尾编辑验证自身范围；无任意删除、替换或正式聚焦独立 LF。旧 VS Code 宿主实测和本轮核心测试分别记录。 |
| **安全聚焦直写 · 协议及受控写入已实现，通用系统目标受限** | 开录前锁定原字段与捕获条件，实际应用后才给 `APPLIED / PROVED`。固定绑定 AX 是独立旧路径。当前通用 macOS AX 缺字段级条件写入器，接收器以 `UNSAFE_FOCUSED_TARGET` 拦新写，仍可查原笔。非 macOS 或无 CGO 构建没有 Go 原生写入器。 [能力门禁](../apps/desktop-receiver/tests/p4-focused-input-review.zh-CN.md) · [平台桩](../apps/desktop-receiver/internal/receiver/native_input_stub.go) | 声明能力的条件写入器可实测单 LF 和最近一笔语音逆转。要求原配对、原字段、原证明及写后读回。后续独立 LF 可证明重定位时保留。同一配对世代内，较新的聚焦 `segment`、`newline` 或 `draft` 仍待查时，撤销前笔返回 `423 APPLY_UNKNOWN`。见 [C09.5 隔离复验](#c095-较新聚焦写入待查)。原字段证明仅在进程存活时留存，旧操作结果可查。当前通用 macOS 也拒新 LF、撤销。 [逆转](../apps/desktop-receiver/internal/receiver/focused_undo.go) · [协议夹具](../apps/desktop-receiver/internal/receiver/focused_undo_test.go) |
| **语音快捷操作 · 分轨规划** | 历史搜索／打开目标由兼容端保留。正式普通听写只交付文字。[R3.2.1](../apps/desktop-receiver/VOICE-COMMAND-PRD.zh-CN.md)独立评估默认关闭的本机规则、授权和确认。 | 本轮不恢复任意退格、Enter 键或文本触发应用。快捷动作研究和上屏后修订候选分别立项。 |

原 ID 查询与撤销操作按原配对世代隔离。共享 Go 固定面板允许不同配对世代各有同一 UUID 的独立回执。聚焦及原生字段链路另有接收器范围的原 ID 冲突限制，不能把固定面板的结果外推到这些链路。 [共享面板夹具](../apps/desktop-receiver/internal/receiver/opendesk_shared_test.go#L105) · [原生调用冲突](../apps/desktop-receiver/internal/receiver/opendesk_delivery_lifecycle_test.go#L14)

## 问题树

- **A · 同一段在电脑重复，或终稿保留了旧词与旧标点。**
  - **A1 · 停录时或固定窗口到期取了临时文字。** 旧手机端和旧原型各有一条这样的路径。现行讯飞按终态交付，待用正式 App 跨越 500 与 600 ms 回包及真实尾词验收。关联 F2.3、F2.4、XF03、C11.4。
  - **A2 · 把完整快照误当增量，或接受了过时／冲突的终态。** 讯飞两路已有范围修订。修前两路均会忽略低序号词片，却仍接受该包的结束标记。受控复现了错误封存。现按片段序号一并过滤旧结束标记。最新序号的文字或替换范围冲突、范围缺少已接收片段或没有可替换片段时，本段失败。范围可跨先前被替换的片段及仍有效的片段。最新结果文字和范围相同，可随合规的结束标记确认一次。网关继续提供快照，不增加新的下游字段。该结论来自注入测试，未认定为实际讯飞服务故障。关联 CX05、CX06、C11.4。
  - **A3 · 回执丢失或重复事件让同一段应用两次。** 已有按段与投递 ID 的保护，待在同一次纠错实写复测。两段内容相同仍是两笔。关联 F5.3–F5.5、C11.2、C11.4。
  - **A4 · 旧候选和回调串段。** 两次松手落在同一个 600 ms 窗口时，两个候选可能只发队尾。下一段开录后，前段晚到的终态可覆盖字幕和清当前手势标识。三份页面源码均在隔离回放复现。现场回调顺序待验。现行用独立段与识别尝试，并按 C11.4 对照两段的字幕、POST 和收件顺序。
- **B · 终稿已上屏，事后发现有字需要修正。**
  - **B1 · ASR 或模型封存后才给出另一个结果。** 现行不自动修改。若复现实际供应商在标明终态后继续修订，先核对终态语义、版本和时序，再决定该路线怎样认定可提交终态。
  - **B2 · 用户确认桌面存在错字，希望删除或替换已写入的原段。** 旧 HTTP 同时有替换、按边界删除和计数退格。正式聚焦的撤销只逆转有证明的最近一笔，可能恢复被替换的原选区。CX08–CX09 的删除只评估空替换指定的证明范围，和现有撤销单独验收。
  - **B3 · 删错目标或回执不足以判断是否删过。** 旧接收器的全局 `lastText`、系统退格和标点扫描无法锁定原笔。现行不迁移这些远程指令。候选修订须校验配对、原字段、选区、范围及证明版本。冲突时保留用户手改、相邻语音、独立 LF 和其他设备内容。已发结果未知只查原操作。
- **C · 加等待影响连续听写，或把面板实收误判为直写通过。**
  - **C1 ·** 各记停录、尾帧、修订、有效终态、POST、电脑应用和手机取得证明的时间。用用户提到的约 500 ms 和旧版 600 ms 复现回包边界。若实际路线确有终态后修订，再对照有界等待与可验证终态。现阶段保持现行等待策略，超时或断流仍不得拿预览补写。
  - **C2 ·** 正式面板和有安全捕获能力的真实编辑器分别判定。仅配对、面板收件列表、隔离文件写入及模拟回执都不能签核系统光标直写。
  - **C3 ·** 主动发送全文、列表淘汰或清空、尚未应用时取消、精确撤销及原范围修订分别记账。旧 `reSend` 只跳过本地预览更新，现行 `draft` 是新投递，待查 GET 才是原笔查证。查看、复制或移除最近消息不改实际目标正文，也不改原投递回执。

  - **C4 · 旧连通探测与传输反馈混入写入判断。** 无文字探测可在候选发出前更换 URL，同段临时稿和终稿可分别发往不同设备。旧 HTTP 的真值错误体也能报成功，失败或乱序完成仍能改本地稿。三版隔离已证，实际旧 Windows 是否应用保持未知。现行按 F5.3–F5.5 及 C11.2 查原配对和原 ID，单独验连接探测、回执和目标读回。

## 需求与功能树对应

| 需求 | 既有功能归属 | 通过条件 |
| --- | --- | --- |
| 本段修订收敛 | F2.1、F2.3、F2.4 | 非终态和撤销尝试零写。网关全量覆盖、直连完整送帧及本段有效终态各按协议验证。合法终态保留最后的断句、标点和词。 |
| 一段一笔及安全恢复 | F5.3、F5.4、F5.5 | 原目标只应用一次。丢回执按 C11.2 查原 ID，禁止因纠错生成新投递或重发待查笔。同文不同段各有一笔。原字段和对照全文可验证，成功只在现有语音区反馈。 |
| 格式与独立 LF | F2.2、F3.5、F5.4 | Markdown 格式进终稿载荷。待机换行另建一笔且正文恰为一个 LF，单行框禁止模拟 Enter 提交。与段内或面板尾 LF 分别验证。 |
| 受限撤销及最近消息 | F3.5、F5.3–F5.5 | C09 在有写入器的原目标验最近一笔逆转及 LF 保留。C11.3 在面板验实收和主动全文，列表移除或清空时比对账本与正文。无能力路径说明原因，零改写。 |
| 上屏后显式修订（候选） | F3.5、F5.4、F5.5 的既有边界及 CX08–CX09 | 先验证使用需求。若实施，独立操作 ID 绑定原配对、原投递 ID、证明版本、字段、精确范围及原文。用户显式采用，原范围匹配才修改一次，独立读回并查该操作。改变焦点、手工编辑、换行、相邻段冲突或不确定时零改写。 |

## 待修项与分工

[当前发端两个 P0 隔离失败](voice-input-legacy-mobile-send.zh-CN.md#可复跑回归及未验事项)涉及 Android 在线超过 60 秒时正常停录抢先执行，及本机普通话仅缓存静音后把全部有声内容留到停录解码。按 P8、P10、AR05 追加边界验收，分别由手机采集与本机识别线处理。通用 WSS 的录中证据及豆包第二遍处理范围维持各部署待验。

| 优先级及地点 | 要解决的问题 | 完成证据与负责线 |
| --- | --- | --- |
| **现有 P0 发布门 · F2.3、F2.4、C11.4**。`src/xfyunStream.ts`、`services/xfyun-iat-v2/gateway.py` 和手机派发 | 两路旧序号终包、同序冲突和缺基线已有隔离归因与修正。保留正常结束和封存后迟到保护。下一步取实际供应商时序，核对候选构建一段只投递一次。 | 手机定稿线锁定运行版本及上游消息，按 XF03–XF05 和 P10 复跑。Mac96 线使用该候选取面板实收证据，P4 另取真实字段。 |
| **现有 P0 发布门 · F3.5、F5.4、P4**。[`native_input_darwin.go`](../apps/desktop-receiver/internal/receiver/native_input_darwin.go#L24)、`focused_undo.go` 和实际宿主 | Go 有聚焦路由与逆转合同，当前默认通用 macOS 缺可安全验证的字段级写入器。先在宿主认定实际走的是固定面板、外部调用还是可安全写原字段。凡声称支持直写的适配器，须提供可验证应用、单 LF 和条件撤销。 | Mac96 线负责实装、宿主代码和隔离真机。原目标、对照、全文、选区和同笔证明按 C08、C09、P4、P5 取证。能力仍缺时保留开录前阻断及待验状态。 |
| **Go 受控修复通过 · F3.5、F5.4、C09.5**。[`recordFocusedEdit`、`undoFocused`](../apps/desktop-receiver/internal/receiver/focused_undo.go#L34) | 修前跳过待查的聚焦 `draft`，旧语音的字段证明仍可用于撤销。现只要聚焦写入返回 `UNKNOWN`，就先释放该配对世代的内存证明。撤销时按持久化回执检查较新的未决写入。 | [修前与修后对照](#c095-较新聚焦写入待查)已核对三种待查写入和跨配对隔离。Mac96 实际宿主及 Pixel 5 正式入口仍按 P4、C09 单独验收。 |
| **现有交付证据 · F5.3、F5.5、P3、P5**。OpenDesk 宿主及 `adapters/opendesk` | 核实候选构建最近消息实际能做的操作，包括查看、复制、自然淘汰、退出清空，以及是否有单项移除。固定面板的交付合同只追加，不将列表操作接到实际正文或回执的删除。 | Mac96 线核实宿主与构建，按 C11.2、C11.3 记录不同入口、结果和隔离对照。本页保留已有实收证据及源码边界。 |
| **后续产品候选 · CX08–CX09**。`receiver.go` 的请求路由、`focused_undo.go` 的条件编辑边界和支持精确编辑的适配器 | 若手改成本值得引入显式原笔修订，单独设计新请求、操作账本和支持声明。先限一条可读回原范围的直写链路。原投递保留，旧载荷重放仍按原回执，修改后使用自己的操作证明。面板与通用系统剪贴板不随之获得能力。 | 产品决定是否立项，接收器线实现隔离协议与适配器回归，再交宿主线验实装。现有正式入口缺该能力是明确的候选缺口，不阻塞本段定稿。 |
| **历史兼容与独立规划**。`apps/aiphone`、R3.2.1 | 保留兼容接口的历史用途和隔离回归。不在正式听写恢复任意退格、独立前后 Enter 或隐式快捷命令。优先保留断句、标点、词和安全撤销的用户价值。 | 本轮完成文档和 Python 预览回归。快捷指令仍按独立产品决策与发布条件推进。 |

## 隔离回归与取证

| 分项 | 可复查的隔离条件 | 本轮结论 |
| --- | --- | --- |
| 旧手机时间窗与操作 | 固定对象 `991681b4`、`e0c354e6`、`25a6b724`，抽取发送、候选窗及 Markdown 函数，用虚拟时钟与 Axios 替身。比对 599／600／601 ms、同源修订、上滑有字／无字、前后格式和 `reSend`。同为 600 ms 时保留回调先后。 | 三份源码的隔离复放结论一致。静态回包形状差异、原手机到原 Windows 实写仍未验证。 |
| 兼容接口 | 仓库根目录 `python -m unittest discover -s apps/aiphone/tests`。 [新增测试](../apps/aiphone/tests/test_legacy_edit_contract.py) 经 Flask 测试客户端调用旧 GET，验证中文标点和 CR／LF、英文标点差异、组合字符与 Emoji 退格、格式／回车顺序和重复全文。 | 17 项通过，含新增 4 项。使用内存预览，未发系统键、触碰剪贴板或日用稿。 |
| 当前定稿及派发 | 手机目录 `node --experimental-strip-types --test tests/streaming-asr.test.cjs tests/xfyun-direct.test.cjs tests/focused-voice-overlap.test.cjs tests/receiver-dispatch.test.cjs`，网关目录 `python -m unittest -v test_gateway`。 | 纳入并发定稿修正后，手机 93 项、网关模块 19 项通过。限定源码与隔离上游，不代替真实服务或待交付构建。 |
| 正式目标和逆转（修前记录） | 接收器目录 `go test -count=1 ./...`。核对 `TestFocusedLineFeedProtocol`、`TestFocusedUndoUsesLatestVoiceProof`、`TestFocusedUndoUncertaintyAndRestart`、`TestExternalConditionalUndo` 和 `TestConcurrentDuplicateAndSameText`。另运行 `node --test adapters/vscode/core.test.cjs`。 | Go 常规套件及 VS Code 5 项通过。Go 覆盖单 LF、同文异笔、手改／失焦零误改、原选区文字恢复、独立 LF 保留及重放，C09.2 光标及选区恢复仍需实际读回。另用临时夹具复现下述 `draft` 待查误撤销。无新增真机结论。 |

### C09.5 较新聚焦写入待查

2026 年 12 月 27 日，独立复跑 [Go 聚焦撤销用例](../apps/desktop-receiver/internal/receiver/focused_undo_test.go#L320)。同一夹具先在 `AB` 中间写入「甲」，读到 `A甲B` 和 `APPLIED / PROVED`。再让后笔已派发但尚未改字，收到 `UNKNOWN / UNCERTAIN` 后撤销前笔。

| 条件 | 撤销结果 | 字段与账本 |
| --- | --- | --- |
| 修前 `1bc8b58`，同配对后发 `draft`「全文」 | **失败**，HTTP 200，`UNDONE / UNDONE` | 误删「甲」，正文变回 `AB`，累计写入 2 次，新增撤销操作 1 笔。同期 `newline`、`segment` 两轮均正确阻断 |
| 修后工作区，同配对分别后发 `draft`、`newline`、`segment` | **通过**，三轮均为 `423 APPLY_UNKNOWN` | 均保持 `A甲B`，累计写入 1 次。按两个投递 ID 查回的回执与各自原件一致。新增撤销操作 0 笔，查该操作 ID 返回 `404 NOT_FOUND` |
| 修后同一接收器，另一配对在对照字段发待查 `draft` | **通过**，原配对可撤销，HTTP 200，`UNDONE / UNDONE` | 原框回到 `AB`，累计写入 2 次。对照仍为 `control`，写入 0 次 |

本地证据位于 `apps/desktop-receiver/.runtime/c09-1227/`。核对 `before-receipts.txt`、`after-receipts.txt` 与 `check-results.json`，修前、修后 `focused_undo.go` 的 SHA-256 前缀分别为 `449b432dd6ac`、`d6ad67af091f`，测试文件均为 `bd051252569e`。Go 1.24.0 通过 `-overlay` 加载 `offline-receipts.patch` 对应的测试夹具，用合成配对和进程内 HTTP 处理器复跑清单中的 11 项，全部通过。加 `-race -count=3 -shuffle=on` 后 33 次均通过，链接器报告 `LC_DYSYMTAB` 警告。

[原证明与重放用例](../apps/desktop-receiver/internal/receiver/focused_undo_test.go#L176)还验证了失焦或手改时拒绝撤销，恢复原字段和正文后显式撤销保留独立 LF，重启后重放同一操作不再改字。夹具按 UTF-8 字节定位。Pixel 5 到 Mac96 TextEdit 的实际全文、UTF-16 选区、对照字段及手机反馈仍待验，P4 未签核。

## 交付判定

先用隔离夹具覆盖修订时间、旧包及丢回执，再用同一待交付手机和电脑构建从正式入口复跑 [C11.4](voice-input-ui-acceptance.md#c114-定稿修订与重复投递)。用例按实际识别路线和写入目标逐项记录。现有的 [XF01–XF06](xfyun-streaming-acceptance.zh-CN.md#关键-ui-测试条件)、[AR01–AR06](voice-input-ui-acceptance.md#自动文字修复直写验收) 和 [P1–P10](voice-input-delivery-verification.zh-CN.md#目前做到哪一步) 保留原判定。缺真实上游授权、正式直写能力、目标读回或原图时，相应分项保持待验。上屏后显式修订单独评估，定稿一次写入可独立验收。
