# 旧手机录音、识别与发送核查

2026 年 12 月 27 日 · [纠错问题树](voice-input-delivery-correction.zh-CN.md#问题树) · [旧电脑执行矩阵](voice-input-delivery-correction.zh-CN.md#旧接收操作矩阵) · [现行验收](voice-input-ui-acceptance.md#c114-定稿修订与重复投递)

旧手机已设计边说边更新字幕。讯飞给出的拼接、改词、重新断句和标点进入识别全文。旧页面同时有录音字幕、发送候选、HTTP 和 Markdown 预览四套状态。源码和合成回放证实它们可能不同步。原装旧手机经过真实服务再到 Windows 目标的同笔时序与实写仍缺证。

## 固定版本与证据等级

- **源码**来自相邻的 `todo-user-vue` 固定 Git 对象。下表的 Vue 行号默认指 `25a6b724:src/modules/todo/views/document-ai.vue`。回查点列在版本表。源码不能证明 SDK 内部行为。
- **静态包**只证明本机归档文件的构建内容。**隔离**用合成文字、虚拟时钟、替身 HTTP 和事件函数，全程无真实录音、网络、声音播放、桌面写入或浏览器手势。
- **联机待验**需要对应的安装包、真实服务及同笔实际目标证据。历史引文 `4edb7d0b` 本地对象不可用。原审计所列四份源码 blob 与固定对象 `25a6b724` 相符。

| 版本与 Vue blob | Vue 关键段 | 原生和网页边界 |
| --- | --- | --- |
| `991681b4` · 2023-09-30 · `b48c678848f9690ab374c607af085d47d30f841c` | 303–315 全文、清稿及 socket，375–448 摇杆，482–525 监听和探测，534–555 自动探测，584–604 发送，670–688 候选，727–805 启停与卸载 | Options API，`Plugins.SpeechXunfei`。该树无同版 Android Java 桥。手机与网页预览的 socket 绑定可达。 |
| `e0c354e6` · 2023-10-02 · `22220ef45c241e969e49ee11df8d335d64ea27ec` | 149–167 挂载卸载，342–354 全文、清稿及 socket，412–486 摇杆，511–561 监听和探测，569–590 自动探测，621–639 发送，707–725 候选，769–838 启停 | setup API，旧 `SpeechXunfei` 桥及 Android 迁移源码。手机和显示页的 socket 绑定注释掉，仍处理 `showMd`。 |
| `25a6b724` · 2026-08-04 · `e5971ed668b239dde70aa1bd5c3f1e3de2c0d1fd` | 18–37、60–79、387–401 模式，206–229 生命周期，552–639 摇杆，651–697 监听，699–761 探测，791–878 发送和预览，910–944 候选和格式，983–1058 启停 | 改用 `src/app-plugins/SpeechXunfeiPlugin.ts`，以 `registerPlugin('SpeechXunfeiPlugin')` 代理原生。无 Web 麦克风实现。socket 仍禁用。 |

可用 `git -C ../todo-user-vue show 25a6b724:src/modules/todo/views/document-ai.vue` 和 `git -C ../todo-user-vue rev-parse 25a6b724:src/modules/todo/views/document-ai.vue` 检查源码及 blob。原始识别资料见[历史 ASR 审计](../apps/prototype-preview/HISTORICAL-ASR-AUDIT.zh-CN.md)。

## 发送链路矩阵

| 入口和版本 | 事件及状态 | 请求或本地动作 | 边界、失败和证据 | 现行取舍 |
| --- | --- | --- | --- | --- |
| 三版页面及触控。25a 的 `config.ts:68` 注册 `document-ai` | 文章模式可开关 AI 语音，type 2 用电脑 IP，type 3 有房间码。PIXI 舞台按下设置 `isTouchEnd=false`，摇杆开始清 `showTxt`，按时间生成 `currSoundId`，舞台抬手置结束状态 | 页面调用原生 `startVoice`，启动动画与手势声振。type 2 起录还异步查电脑在线 | 名为 `isAndroidApp` 的判断实际用 Quasar Capacitor 标志。网页无当前页的原生录音支持，仍有页面和 HTTP 分支。源码，隔离起录与清字幕 | 保留最少操作、字幕和可辨认的接收设备。现行手机选电脑接收端或本地文稿，写入位置由电脑处理。 |
| e0/25a Android SDK 收音 | `startListening` 前清上一轮原生片段缓存，正常抬手通知 `stopListening`。SDK 按云端普通话 JSON 识别，有 4 秒前后 VAD、动态修订、标点及 WAV 输出配置 | Native SDK 接管收音，页面没有 PCM 送帧、累计采样、覆盖确认或第二次整段识别调用。约 55 秒提示音从手势计时，页面计时未主动触发停录 | `voiceEnd` 是端点提示。VAD 或 SDK 服务的实际截断、采样率、最长录音、尾音覆盖及 WAV 留存仍待证。源码，原生权限和生命周期见下文 | 继承识别价值。现行各路线按增量和尾音覆盖分别验证。 |
| 三版 `voiceResult` | 先解析 `event.data`。JS 只处理成功回包。未到发送条件时把全文放进 `showTxt`。部分结果或按住时早到的终态均可进字幕。终态会清 `currSoundId` | 手机临时字幕、30 ms 振动请求、`push2ScreenApp(type=temp)`。此分支零文字 HTTP。991 预览 socket 可达，e0/25a 的对应连接已注释 | e0/25a Java 组合 `ws/cw` 词片，按 `sn` 保存并按 `rg` 移除被替换片段，回传修订全文和旧 `origin`。同版桥可达性见下文。源码、替身回放 | 保留断句、补标点、术语和改口修订。临时字幕只更新本段。 |
| 三版 `handleVoiceUp → transParams → delaySend` | 抬手先排当时 `showTxt` 和格式参数，再调停录。松手后非终态只有在非空 `origin===lastText` 时入队。首条候选启 600 ms 窗口，后续不重计 | 到期只尝试队尾，随后清全队。空候选未带必要动作参数，零 HTTP。合格 `voiceEnd` 只提示结束 | 甲乙都在窗口内松手时共用一队，甲候选可被乙覆盖。乙起录后到达的甲终态也可覆盖乙字幕、清乙手势标识。原生是否如此交错仍待验。源码、隔离 | 保留结束自动提交、手势格式。现行每段独立，合法终态前零写。 |
| 三版松手后合格 `is_last` | 直接尝试发送，继承当前 `soundDic[currSoundId]`，清全队及定时器。`pgs=rpl` 置 `replace`，其余 `append`，携 `origin`。无段序号或重复终态保护 | 599 ms 一次终稿，600 ms 按回调先后为一或两次，601 ms 可先发临时稿再发终稿。重复终态可各发一次。空终态无动作时会清候选而仍留旧字幕 | 合成「马可笔」改为「Markdown」、重排逗号、补句号。终态早于松手时走字幕分支，抬手仍经队列。源码、隔离 | 继承最后的词和格式。现行旧终态、同序冲突、缺基线单测，封存后零自动修订。 |
| 三版 `upBtn`，以及系统取消 | 上滑距离达到 80 且落在指定角度，映射 `doDelete=1`。传给 `sendText` 的候选文字有值则仅清字幕，候选无字时走电脑删除 | 有字清本地与可用的 socket 临时行，零文字请求。无字可 GET 删除。早到非空终态可替掉原来排队的无字删除，窗口过后空终态可再生成一次删句 | 旧上滑无独立 SDK 取消。25a 的 `GameJoyPad.js:145–168, 294–303` 注册 `touchendoutside` 等结束处理，未见 `touchcancel` 专路。物理系统取消、失焦和外部抬手派发顺序待验。源码、隔离 | 当前录音取消零写。待机撤销只逆转仍可证明的上一笔，独立 LF 按 F3.5 验。 |
| 三版 `sendText` · 791–827 | 发出时读取共享 URL，无按段锁定。Axios 配置 1000 ms，无本笔自动重试。回调触发的候选或终态传 `mute=true` | `GET /text/input`。可带 `text/origin/action, preEnter/doEnter/doDelete, wrapper/prefix/postfix, reSend`。HTTP 结束后更新本地。真值应答且未静音时尝试调用旧 Android 振动桥，无桥用完成音。未静音且非默认地址的网络失败可出失败音 | 夹具的真值错误体 `errno=1000` 也会走正反馈。请求超时或断网仍改本地 `showMd`，后完成的旧请求可倒置本地顺序并覆盖 `lastText`。没有实际目标证明。源码、隔离 | 正式 POST 按配对和 ID 查证。明确失败及待查分别提示，复网不补发、不改投。 |
| 三版 `checkAlive / autoCheckAlive / setConfigPC` | 手填改地址。type 2 起录检查用无文字参数的 1000 ms GET。探测当前地址用 500 ms，无真值则并发试同网段候选。任一真值应答可改 URL，未见择首或验证身份 | 无参数 GET 计为探测，零语音投递。可能播匹配音、保存地址、提示成功。失败可出错音和 IP 设置提示，再发探测。e0/25a 的 `autoCheckIp` 只有注释 | 夹具中 B 先答改掉待发去向，随后 C 答，晚到终态取 C。底层 Wi-Fi 与真实换机待验。源码、隔离 | 保留连接查验。刷新及重新认证只影响下一主动段，旧笔不得跳到新电脑。 |
| 三版空字幕提示区 · 70–79、469–482、829–878 | 点提示区主动发 `showMd`。长按清本地稿、更新预览。`add2Md` 在普通请求完成后按共享 `lastText` 做串替换和格式处理 | `reSend=1` 跳过再次更新本地 Markdown，电脑仍走普通旧 GET。清稿零电脑请求。991 发送独立 socket 更新，e0/25a 预览连接未接通。25a 本地 Markdown 数据有更新，旧 jQuery 渲染已注释 | 无原投递重试或查询。旧预览、HTTP 真值及成功声振均不能证明实写。源码、隔离 | 两个适用的主动全文入口各为新 `draft`。原笔查询独立。列表、预览和正文分验。 |

表内列完 `sendText` 的三处调用。`reSendMd` 直接调用一次，`delaySend` 的立即分支和取队尾分支各一处。录音开始、字幕、`voiceEnd`、清稿、socket 和探测均无各自的文字请求。Vditor 保存、新建及回退自动保存走文档服务，与电脑投递分账。

## 原生桥、权限及安装包

- **991 源码。** `document-ai.vue:56–61, 482–509` 从 Capacitor `Plugins` 取 `SpeechXunfei`，期望 `event.data` 是 JSON 串。此固定树只有 Capacitor 配置，无 Android 插件源码。
- **e0 源码。** `src-capacitor/android/app/src/main/java/com/todo6/SpeechXunfei.java` 使用 `@NativePlugin`（40–41），`voiceResult / voiceEnd` 将 JSON 放入 `event.data`（263–271），与 Vue 的解析相符。`MainActivity.java:3–5` 是无显式注册的 `BridgeActivity`。源码声明 Capacitor 5、版本 1.0（1）、最低 SDK 25、目标 SDK 33。稍后的 `f289eff5` 已显式注册改名的 `SpeechXunfeiPlugin` 并加 TS 注册，仍使用 JSON 封装。e0 固定树缺可对应的实装注册证据。
- **25a 源码。** `src-capacitor/android/app/src/main/java/com/todo6/MainActivity.kt:33–42` 在 `super.onCreate` 前注册 `com/common/SpeechXunfeiPlugin.java`。Java `163–166、205–210、322–343` 发平铺字段，成功结果用 `return_code / is_last`，失败用 `returnCode`（147–159）。方法响应是 `returnCode / state`（303–318）。TS `3–24` 声明 `returnCode / isLast`。Vue `655–659、684–685` 仍对 `event.data` 做 JSON 解析，`995–1004` 检查旧的 `return_code` 并处理异常，未监听 `voiceError`。将平铺的普通转写文字直接送进监听器会报解析错误。隔离回放证实该静态差异，尚无同版实装影响证据。
- **SDK 采集与权限。** e0 的 `SpeechXunfei.java:57–84, 188–238` 及 25a 的 `SpeechXunfeiPlugin.java:41–76, 93–120, 232–282` 建立 SDK `SpeechRecognizer`。两版原生清单均声明麦克风和音频设置权限，旧 API 23+ 权限批次以外部存储权限为判断条件并包含麦克风。两处均未在初始化路径等待单独的录音授权确认。WAV 路径设置为外部存储 `/msc/iat.wav`，成功写盘、系统分区访问和各 Android 版本实用权限仍待验。Java 读取 `JsonParser.java:12–34` 的 `ws/cw` 首选词，e0 的 `126–166` 及 25a 的 `170–210` 实现 `sn/rg` 修订。
- **原生失败和释放。** e0 的 `91–116、242–273` 用原生提示处理 SDK 初始化及识别错误，启动返回码未交给页面，未见原生销毁钩子。25a 的 `147–159、286–354` 会拒绝失败的启动，识别错误发 `voiceError` 及 `voiceEnd`，桥销毁时执行 `cancel/destroy`。两版正常停止皆调用 `stopListening`。SDK `onEndOfSpeech`、正常 stop 返回及末帧 `isLast` 是三件事。三份 Vue 的卸载逻辑移除页面和 App 监听器，未见主动停录或清待发队列。原生未见暂停、独立用户取消、明确最长时长或前后台转换处理。系统触控取消、旧监听器残留、未执行的定时器和 SDK 默认时限在真实运行中如何交互，保持待验。

| 本机归档，相对相邻仓库 | APK 内可核的身份与桥 | 对应边界 |
| --- | --- | --- |
| `dist-app/aiphone.apk` | `com.todo6.md` 3.9.1（20231002），min 25 / target 25。`classes9.dex` 使用 `com.todo6.SpeechXunfeiPlugin` 和 JSON 封装。 | `b576d76d` 数字版本匹配，Gradle 包名为 `com.todo6`。无法认定同一源码构建。 |
| `src-capacitor/android/app/release/app-release.apk` | `com.todo6` 4.5.2（20250316），min 28 / target 34。`classes.dex` 的 `com.common.SpeechXunfeiPlugin` 发 JSON 封装。`classes2.dex` 注册插件。 | Capacitor 配置有服务端页面地址，APK 内页面无法证明实际运行的是哪份。 |
| `src-capacitor/android/app/build/outputs/apk/debug/app-debug.apk` | `com.todo6` 4.4.2（20250103），min 28 / target 36。`classes12.dex` 平铺事件兼带驼峰和下划线字段，两份打包页面用 `normalizeVoiceEvent`。 | 数字版本与 25a 相符，兼容逻辑与后续 `0a94aeea:src/modules/todo/views/document-ai.vue:653–660` 相符。不能当成 25a 的同版复现。 |

3.9.1 与 4.5.2 的 `assets/public/index.html` 和两份语音页面 JS 字节相同。入口引用 `document-ai.296ec7d5.js`，SHA-256 为 `1958bea2ff641a78cbf2918034eb532e1b27dfff08175d72506fc0a22686ad26`，另一份 `document-ai.d59a0b2a.js` 与本地 `src-capacitor/www/assets/` 副本相同。调试包 `document-ai-a0a2462c.js` 和 `document-ai-legacy-d66dd7bb.js` 则与本地 `app/src/main/assets/public/static/js/` 副本相同。可用 Python `zipfile`／`hashlib.sha256` 核对这些条目和 `assets/capacitor.config.json` 中是否配置远端页面。未执行 APK 或访问该地址。

三份归档中的两套 `libmsc.so` 与两份原生固定源码的对应 Git blob 字节一致。arm64 为 `b070e580f43f97197041242c7f0d4d23f5878730`，armv7 为 `e20b9fd0633be6920b94e44ee8a17cdf3c92904f`。本地 `app/libs/Msc.jar` 可对到 `ce8a8ffd` 的 blob `ce39afbd94ee8a787d6be7b35b52323ec3fff1ba`，三份固定树无此 JAR。JAR 和 APK 有 `1142` 构建标记，完整运行时 SDK 版本未取证。无构建记录或 source map 能将任一完整 APK 固定到三版源码，尚无原机安装签名及同笔运行证据。

归档 APK 的 SHA-256 按上表顺序如下。

```text
cf99238d81f3f856a185673cf66b39528f203263ee31bb5e0aa4b3cf30979b1b
bfb66074476f871d6b452fb958dc26a4b21ba6c07da95a9bed686129050d69a7
44c6fd55587ec18c1f91da588ee383f3e27bc99f1629d2184144358754347178
```

## 当前实际发端与差异

手机只选预期电脑及原配对或本地文稿。每段在收音前锁定去向，适用的实际写入绑定由接收端核验。Web 用 [AudioWorklet](../apps/voice-input-mobile/src/browserCapture.ts) 转换 16 kHz 单声道 PCM16，等待停采确认。Android 在线恢复控制器从原生 PCM 文件边录边读，正常停录封存并送剩余帧。[运行时路由](../apps/voice-input-mobile/src/voiceRuntime.ts) · [录音控制器](../apps/voice-input-mobile/src/controller.ts) · [Android 在线控制器](../apps/voice-input-mobile/src/androidRecoveryController.ts)

| 当前路线 | 录音中增量和修订 | 正常停录和采样边界 | 发布证据或失败分支 |
| --- | --- | --- | --- |
| Android 本机普通话 | 滚动 3 秒窗口，新增长度达到 500 ms 可排下一次解码。相邻窗口对齐后更新措辞。较长段用静音边界连续缓存 | 检查缓存与封存 PCM 一致，再补未识别的尾部，全程无外发 | 零覆盖的非静音段按失败处理。只有静音前缀的边界仍能绕过该条件，下文明示复现。 [本机预览和定稿](../apps/voice-input-mobile/src/offlinePreview.ts) |
| Android 讯飞直连 | 约 40 ms PCM 帧，`sn/pgs/rg` 修订同段快照 | 送完本地 PCM 尾帧和一次 status 2。旧序号终包忽略，同序冲突和无基线替换失败。完整本地送帧并有停录后终态才定稿 | 提交端的采样数不证明供应商实收。真实设备、移动网络与外部 Wi-Fi 按 XF 独立签核。 [直连适配器](../apps/voice-input-mobile/src/xfyunStream.ts) |
| 04 讯飞 WSS 网关 | 网关约 40 ms PCM 上游送帧，合并范围修订，手机按 `text_mode=snapshot` 覆盖预览 | 同一上下游会话收尾。结束标记后接受与网关 `through_samples` 一致的终态 | 无合法终态、冲突、缺基线或覆盖不符时失败，隔离结果沿用，真实上游待验。 [网关](../services/xfyun-iat-v2/gateway.py) · [WSS 客户端](../apps/voice-input-mobile/src/streamingAsr.ts) |
| 01 FunASR WSS | 仓库服务以 600 ms 的音频块推进同一模型缓存，并发有序文字增量。此处 600 ms 是音频块，跟旧手机发送候选窗无关 | 用同一模型缓存收尾剩余音频，当前仓库实现不送 `through_samples`。通用增量客户端可凭同会话的停后终帧落字 | 未验手填端点能仅在停后回字，客户端仍可能接受。另一受控边界是无覆盖计数的相同终态跨停录重放可能无法结案。须按实际服务检验录中字幕和尾音，不将其视为所有服务的现有故障。 [FunASR](../services/funasr/streaming_server.py) |
| 05 百炼、07 豆包、百度 WSS | 三条网关都给替换快照。百炼按句 ID 汇总，豆包和百度更新累计草稿 | 百炼等可核的句与任务结束。豆包最多留 200 ms 尾帧并核最后包覆盖。百度发送 `FINISH`，核最后信号覆盖和上游正常关闭 | 均按独立部署签核。07 的供应商请求启用 `enable_nonstream`，同一上游连接不证明服务商只解未处理尾部。须核供应商实际二遍覆盖范围后再签 P0。 [百炼](../services/bailian-asr/gateway.py) · [豆包](../services/doubao-asr/doubao.py#L37) · [百度](../services/baidu-asr/gateway.py) |
| 旧 HTTPS 整段、已声明 08、显式失败恢复 | 当前正式起录拒绝旧 HTTP，声明的 08 排除，无本轮可用的正式显式整段兼容入口 | Android 在保留可核原音且处理方、配置和授权匹配时，用户可在语音服务单独发起恢复尝试，成功只写本地文稿 | 取消和撤权关闭尝试、旧结果零采用。Web 与另一原生控制分支无此原音恢复。兼容是产品允许的独立例外，恢复不算正常终态，不重建原电脑投递。 [路线过滤](../apps/voice-input-mobile/src/asrRoute.ts) · [恢复控制器](../apps/voice-input-mobile/src/androidRecoveryController.ts#L351) |

[首页派发](../apps/voice-input-mobile/src/App.tsx#L1381)将本段合法终稿送一次 `POST /v1/voice-input/segments`，独立生成 ID，保留原身份与绑定。同文两段仍是两笔。上屏后旧 ASR、自动整理和重复终态均无补写入口。满足授权与能力的直写可在首次派发前用 AR01–AR06 的 限时文字整理。面板尾 LF、段内格式、独立 LF 和条件撤销分别核对。明确零写可走既有主动恢复。待查时 [投递与回执](../apps/voice-input-mobile/src/receiverDelivery.ts#L226) 可在该 POST 之后就原笔 GET 一次，手动操作仍只查同配对同 ID，禁止静默补发或换机代查。已验证同一配对的地址变化可使用原身份继续通信。普通网络响应、未应用收件或界面提示都不构成实写证明。

## 可复跑回归及未验事项

在语链仓库根目录运行以下命令。旧仓库存放于同级目录，三份固定对象与手机项目已安装的 TypeScript 为回放依赖。回放抽取原始 Vue 方法及摇杆回调，替身直接模拟开始、结束与事件顺序，网络请求不出进程。

```sh
node --test apps/prototype-preview/tests/legacy-mobile-send.test.cjs
LEGACY_SEND_TRACE=25a6b724 node --test --test-reporter spec apps/prototype-preview/tests/legacy-mobile-send.test.cjs
node --test apps/voice-input-mobile/tests/fixtures/sender-handoff-p0-probe.cjs
```

**旧版回放 40 项通过。** 三版核同一组 13 个情形，25a 额外测试原生平铺回包。原记录见 [25a 回调、请求和状态 JSONL](../apps/prototype-preview/tests/evidence/legacy-mobile-send-2026-12-27/25a6b724-timeline.jsonl)，`LEGACY_SEND_TRACE=1` 可输出全部三版。探测请求归类为连接检查。假 HTTP 应答、回放记载的声振调用和本地稿均不能推断有实写。

**当前手机常规回归 164 项通过。** 在 `apps/voice-input-mobile` 用 `node --experimental-strip-types --test` 运行 `tests/streaming-asr.test.cjs`、`tests/xfyun-direct.test.cjs`、`tests/focused-voice-overlap.test.cjs`、`tests/receiver-dispatch.test.cjs`、`tests/android-recovery/controller.cjs`。含前段旧回包、当前字幕隔离、原笔恢复、有效终稿和同笔派发。此计数和交付页的前批次重叠。

**以下表格保留修复前的隔离诊断。** [四项原始输出](../apps/prototype-preview/tests/evidence/legacy-mobile-send-2026-12-27/current-sender-diagnostics.tap)中的通过表示复现。后续工作区修复了两个 Android 边界，[可跑探针](../apps/voice-input-mobile/tests/fixtures/sender-handoff-p0-probe.cjs)已更新断言，[本轮结果](../apps/voice-input-mobile/evidence/realtime-p0-followup-2026-12-27/sender-probe.tap)与旧结果分存。两种通用 WSS 行为仍需结合实际部署独立验收。

| 位置与优先级 | 隔离复现 | 期望及归属 |
| --- | --- | --- |
| P0 · [Android 在线录音停止](../apps/voice-input-mobile/src/androidRecoveryController.ts#L213) | 只推进单调时间到 60,010 ms，保留待执行的 60 秒定时器，让正常停止先执行。普通 WSS 发结束信号、发送覆盖 960,160 采样，接受模拟终稿，向上层派发回调一次。没有 POST 或电脑实写 | P10、AR05 验收超时边界，超过录音上限即按中断处理，零正常终稿和投递。另测真实设备封存长度、停止手势与计时器先后。手机采集线负责。 |
| P0 · [本机普通话定稿](../apps/voice-input-mobile/src/offlinePreview.ts#L91) | 15 秒合成 PCM，只有开头 0.5 秒静音被记为覆盖，录中检查点解码失败，停录后解码全部 14.5 秒有声部分并返回文字 | P8、P10 验收前缀静音不代表有声内容已增量识别。录中未确认可用的有声覆盖时，不得在停录后把该段声学内容从头解码并正常提交。补失败恢复与合法短尾对照。手机本机识别线负责。 |
| 按部署验证 P0 · [通用 WSS 终态](../apps/voice-input-mobile/src/streamingAsr.ts#L105) | 假服务只在停录后给无覆盖计数的首个终态，手机仍定稿并触发派发回调一次。另轮在结束标记前后各发同一无计数终态，第二条被去重，8 秒后原笔失败，零派发 | 第一轮不满足 P8/P10，即使终稿可用。第二轮需结合服务定义核对终帧身份与覆盖，证明后才可接受。此处无实际部署或电脑结果，服务验收线按路线取录中字幕、覆盖和同笔终态。 |

**应保持缺证的项目。** 旧原装手机的权限、VAD 和长段边界、前后台、系统取消、SDK 回包顺序、实机反馈、断网后实际是否应用与旧 Windows 字段前后值均未知。若后续可在授权环境核实，先固定 APK 散列、包名、版本、签名、设备系统和 Web 资源来源，再用合成语句按显式目标取字幕、发包、实写和对照的同笔时序。当前 C11.2–C11.4、P1–P10、XF01–XF06、AR01–AR06 保留历次结论。接收器误撤销与 CX08–CX09 的产品候选仍由[对应负责线](voice-input-delivery-correction.zh-CN.md#待修项与分工)处理。
