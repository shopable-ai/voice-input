# 多段语音修复网页验收

2026 年 12 月 2 日，中国标准时间。Google Chrome 158.0.8127.91，正式 React Native Web 入口经 Expo Metro 运行。源码基线 050b62796f4359c49e36941902b69f8d71b58cfe，测试使用当天工作区的未提交实现。[参与实测的源码散列](web-source.sha256)

## 预览与复测

Mac96 上的 Qwen 2.5 1.5B 权重摘要为 65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b。独立 Ollama 实例从现有目录读取该权重。两端均只监听回环地址。保持以下 SSH 会话运行。

    ssh -T -o BatchMode=yes -o ExitOnForwardFailure=yes -L 127.0.0.1:11436:127.0.0.1:11436 mac96 'OLLAMA_HOST=127.0.0.1:11436 OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_NUM_PARALLEL=2 ollama serve'

在 apps/voice-input-mobile 启动正式开发入口。

    EXPO_PUBLIC_VOICE_REFINEMENT_TRIAL=1 VOICE_INPUT_OLLAMA_URL=http://127.0.0.1:11436 npm run web -- 8104 8105

打开 http://127.0.0.1:8104/。在「更多操作 → 语音段」单独授权文字试用，页面随即预热。录音仍在语音设置里单独授权实际 FunASR 和麦克风。松手获得终稿并保存原文后可以录下一段。通过头部计数或更多菜单打开语音段抽屉。段内展示原文、实际差异、可选择的词库结果和合法建议。手选后冻结，待前段确定后顺序写入。原文可复制，最近一次写入且锚点有效的段可恢复到原文。刷新后可审阅已保存原文，文字授权需要重新开启。

准备本机 Playwright 和 Chrome 后运行。已为 Playwright 安装配套 Chromium 时可省略浏览器路径。调试查询参数 ?refinement-fixture=1 仅在显式启用的开发预览中开放合成终稿和 SQLite 对账。VOICE_FAULTS_ONLY=1 或 VOICE_REAL_ONLY=1 分别执行故障和真实模型矩阵。用 VOICE_BROWSER_EVIDENCE 指定输出路径。

    VOICE_BROWSER_EXECUTABLE='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node evidence/r2.2-multisegment/check-browser.cjs
    node tests/trial-persistence.test.cjs

## Mac24Dev 正式网页 UI 复测

在正式 `npm run web` 入口使用 Google Chrome，预览为 [127.0.0.1:8118](http://127.0.0.1:8118/)。中英文及日文的尺寸、入口、滚动、焦点、点击、计数和布局原始测量见 [UI JSON](ui-rerun/matrix.json)。200% 检查在 Chrome 中对渲染文字和固定行高应用两倍缩放，视口、装饰及固定触区仍按 CSS px 测量。UI 用受控候选响应固定乱序，真实模型与实际流式 ASR 另有数据。

| 检查 | 复测依据 |
| --- | --- |
| 简体中文 320×568、360×640、390×844、430×932、844×390 | 每档分别测 100% 触控和 200% 鼠标，普通与全屏的更多菜单都进语音段。分别核对双环、语音区盒、12 px 分隔线和 44 px 命中区，实拖后用 Home 复位。 |
| 英文、日文 320×568 | 200% 文字下复测文字授权、计数、原文／建议、差异和采用按钮。 |
| 待修复、待审阅、待写入 | 第一、三段请求在途，第二段建议先到。点采用后第二段进入待写入，SQLite 文稿保持空，直到队首确定。 |
| 键盘和焦点 | Tab 找到可见焦点的计数入口，Enter 打开抽屉，Tab 和 Shift+Tab 循环留在抽屉，Escape 回到计数按钮或更多按钮。进入详情时焦点到返回按钮，返回列表时焦点回到原段。 |
| 抽屉长文与底部按钮 | 17 个队列段。滑到末行，从末行打开有长路径和多行原文的详情。测量抽屉和文本的横向溢出，以及末行和采用按钮的完整可达性。 |

修复前，320×568 队尾详情继承列表滚动偏移，100% 和 200% 分别为 922 和 1727 px。修复后切换时从原文顶部开始。英文和日文 200% 下抽屉内容原先分别溢出到 372 px 和 299 px，容器为 288 px。现在长操作文案可换行。手动编辑文稿令旧段恢复锚点失效，界面用当前修订号判断恢复入口，同时保留复制原文。数据层的恢复校验继续生效。[三处修复前测量与回归数据](ui-rerun/) · [本轮源码 SHA-256](web-ui-rerun-source.sha256)

复跑时在本目录运行：

~~~sh
EXPO_PUBLIC_VOICE_REFINEMENT_TRIAL=1 VOICE_INPUT_OLLAMA_URL=http://127.0.0.1:11436 npm run web -- 8118 8119
export NODE_PATH="$(npm root -g)"
export VOICE_WEB_ORIGIN=http://127.0.0.1:8118
VOICE_UI_EVIDENCE=/tmp/voice-r22-ui node evidence/r2.2-multisegment/check-ui.cjs
VOICE_BROWSER_EXECUTABLE='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  VOICE_BROWSER_EVIDENCE=/tmp/voice-r22-browser.json VOICE_REAL_SCREENSHOTS=/tmp/voice-r22-images \
  node evidence/r2.2-multisegment/check-browser.cjs
VOICE_BROWSER_CHANNEL=chrome npm run test:ui:i18n
npm run typecheck && npm test && npm run verify:legacy && node tests/trial-persistence.test.cjs
~~~

## 真实模型与数据对账

Mac24Dev 在修复后的正式入口重跑独立 Mac96 Qwen。连续 10 段合成终稿中，5 条实际改动在 UI 点击采用，5 条明确保留。逐段核对可见原文、建议、差异、采用文字、渲染 Markdown 和 SQLite 顺序。复制全文与 SQLite 正文逐字一致。有效锚点恢复原文后，冻结的采用快照仍可查阅。手动编辑后的失效锚点仍可复制原文，编辑后的文稿保留。30 个热机短段全部在 5 秒内返回合法结果，页面 P50/P95 为 928.93/2200.81 ms，Ollama 自报为 255.89/355.23 ms，网关往返为 300.33/461.37 ms。[本次独立实例 JSON](browser-mac96-ui-rerun.json) · [实际模型差异](ui-rerun/390x844-real-diff.png) · [采用与 Markdown](ui-rerun/390x844-real-adopted.png)

上轮数据保留下表，独立实例与共享服务各自统计。

| 采样 | 结果 |
| --- | --- |
| 连续 10 段合成终稿 | 10/10 通过原文和有序 Markdown 对账。5 条实际修改由人工按钮采用，5 条明确保留原文。零丢段、串段、重复写入，受测数字、否定、代码、路径及有意重复零误改。 |
| 30 个热机短段（≤120 字符） | 30/30 在 5 秒内返回合法结果。页面终稿确认到可审阅 P50/P95 为 452.57/659.25 ms，含原文落库、网络、模型、校验、审阅快照落库和 React 提交。 |
| Mac96 模型与上游往返 | Ollama 报告 P50/P95 为 244.59/376.70 ms。网关至 Mac96（含 SSH）P50/P95 为 284.50/432.88 ms。 |
| 626 字符长段 | 页面端 429.68 ms，实际采用一条合法修改，保留其余内容。 |
| 独立实例冷启动 | 预热前模型列表为空。页面预热 1362.24 ms，Ollama 总耗时 1266.75 ms，其中加载 957.88 ms。 |
| 共享 Ollama 对照 | 30 段中 16 段在 5 秒内返回合法结果。成功 P50/P95 为 4130.68/4684.36 ms，14 段截止回退。观测到不同模型交替驻留和多次 Qwen 权重重新加载。共享服务未达时延门槛。 |

热机短段从合成 ASR 终稿进入正式保存与修复路径起计，按最近秩统计。模型明确保留也计为合法结果。真实录音的 ASR 和连续负载单列。SQLite 对账覆盖原始终稿、当时采用文本、渲染后的 Markdown 和序号。[音频 A/B](AUDIO-AB.zh-CN.md) · [独立实例逐段数据](browser-mac96.json) · [共享实例对照](browser-shared.json)

## 浏览器实际录音

Chrome 文件麦克风使用仓库固定样音，本机 FunASR 提供流式识别，Mac96 提供 Qwen。修复关闭和开启各连续 10 段，20/20 在松手前显示实时字幕，启用组 10/10 模型明确保留。开启组的 9 次接录均在上一段模型回包前开始，均有上一段审阅在下一段录音中出现。首块 PCM 的开启／关闭组 P50 均为 190 ms，关闭／开启的字幕 P50 为 1435/1387 ms，下一次按下为 72/75 ms。开启组从实际 FunASR 终稿确认到可审阅的 P50/P95 为 317.83/596.59 ms。两组 Markdown 一致，刷新后按内容和顺序对账。关闭组早期也出现过独立于修复的 ASR 迟到与超时，保留在音频验收记录。[20 段原始数据](audio-compare-8104-ten.json)

## 浏览器故障与恢复

Mac24Dev 使用受控响应复跑，第二段先返回、第三段超时（页面 5044.53 ms）、迟到保护、主动取消、Chrome 网络切离线再恢复、坏 JSON、重复响应、刷新都通过。共 10 段逐条对账。另在正式词库设置添加条目，核对界面同时显示原文、词库文本和「迈克风 → 麦克风」差异，坏 JSON 后手选词库仍按序写入。保护字段负例由 `npm test` 的 HTTPS 合同回归覆盖，包含数字、否定和代码。[本次受控故障 JSON](browser-faults-ui-rerun.json)

第二段先完成且先选择，第一段完成选择后两段才按序落稿。第三段越过截止，原文从入库起可选，超时状态在 5020.96 ms 提交到界面。放行迟到响应后文稿逐字相同。另测逐段取消、浏览器断网与恢复联网、坏 JSON、双响应内容拒绝、刷新时取消请求并恢复原文，以及在既有词库设置新增词条后用词库回退。10 段重对账通过，零页面异常。Node 实际文件 SQLite 另测乱序、重复选择、迟到结果、进程强停、写入失败重开和旧记录恢复，共 4 组通过。[故障结果](browser-faults.json)

## Pixel 5 门禁

USB 可见 Pixel 5，Android 13 / API 33。现有验收包版本为 0.1.0，只读查询显示包有 ALLOW_BACKUP，应用私有 no_backup 目录存在。本轮未运行备份恢复，也未安装或运行新 APK。已配对的 iPhone 11 当前不可用。现行 NEXT 要求补齐 Android 备份和在途后台场景、iOS 真机 Keychain/TLS 与生命周期，并登记已核验、受设备信任的真实文本服务，再独立授权具体试运行。网页通过 SSH 使用 Mac96 的回环模型网关，手机端未有已登记的可信 HTTPS 模型部署。本轮 APK 散列、十段真机口述（含至少 15 秒真人段）、两次手动采用、故障、强停、手机时延和 Expo SQLite 对账待门禁及现场口述条件具备后执行。[当前门禁](../../NEXT.md#r22-c-原生验收检查点2026-12-02)

### Mac24Dev 接续核查

USB Pixel 5 再次在线。设备实装的隔离包 `com.shopable.voiceinput.mobile.acceptance` 为 0.1.0 (1)，2026-12-02 14:05:35（中国标准时间）安装。设备和本机留档 APK 的 SHA-256 均为 `b5227edf969f98cfb4e15287a9f692e6be23b0b5a3cee539d328101812fe86b1`。留档的 `App.tsx` 与 `voiceRuntime.ts` 源码散列不同于本轮工作区。只读查到了 Expo SQLite、WAL 和 SHM，未读取文稿。

| 原生项 | 接续状态及触发条件 |
| --- | --- |
| Android 备份和恢复 | 系统启用了 Backup Manager，当前默认是 Google 备份传输；设备同时提供 Android 本地传输。仍需用隔离验收包和本地测试传输实际核对安全存储排除及恢复。 |
| Android 在途切后台 | 现有设置页在转后台时撤回单次授权并取消请求。仍需用当前源码的隔离包和它所信任的受控 HTTPS，以保持在途的请求核查后台撤权、回前台和迟到结果。当前实装隔离包的 Manifest 无旧 USB 测试 CA 的网络配置。 |
| iOS Keychain、TLS、生命周期 | iPhone 11 仍不可用。待真机连通后以可信 HTTPS 复跑，核对 Keychain、后台撤权及迟到处理。 |
| 真机多段试用 | 原生运行时的多段试用入口恒为关闭。现有设置页单次试运行与录音队列独立，网页相对路径由 Expo 网关转发给 Mac96 回环 Ollama。待原生门禁通过并登记手机信任的真实 HTTPS 部署后，需要接入原生录音队列并独立授权文字。 |
| 10 段实录、≥15 秒真人段、手选 2 条、故障回退、强停、时延、原生 SQLite | 待上述原生接线和部署完成，准备本轮隔离 APK 及获授权真人口述，用当次 APK SHA-256 与源码清单对账。 |

只读复跑命令：

~~~sh
adb devices -l
adb -d reverse --list
adb -d shell 'pm path com.shopable.voiceinput.mobile.acceptance | cut -d: -f2 | xargs sha256sum'
adb -d shell bmgr enabled
adb -d shell bmgr list transports
xcrun devicectl list devices
~~~
