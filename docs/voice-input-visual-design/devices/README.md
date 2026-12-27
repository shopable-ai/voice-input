# 云海电脑选择 · F4.1、F5.2 与 V07

[打开交互预览](../preview.html) · [390 × 844 菜单原图](add-computer/computer-390.png) · [V07 验收条件](../../voice-input-ui-acceptance.md#首页快速切换电脑关键-ui-条件)

## 加号打开电脑连接

2026 年 12 月 27 日，按[旧交互文件](../../../apps/prototype-preview/voice-input.html)复用「添加或管理电脑」。已打开下列原图核对。[页面校验值](add-computer/preview.sha256) · [热区、去向与收件](add-computer/devices.json)

| 操作与原图 | 预期 | 实测与结论 |
| --- | --- | --- |
| [首页](add-computer/simulation-390-idle.png) → [设置](add-computer/simulation-390-settings.png) | 顶部无模拟说明和占位，说明仍可查阅 | 顶栏贴近上方安全区。「语音服务」显示模拟范围，Chromium 无障碍树中两个录音按钮均引用这段说明。通过 |
| 点电脑查看[菜单](add-computer/computer-390.png) | 只列两台电脑和一个加号 | 三行均为 144 × 44，中心点击命中。加号居中，没有按钮文字和第二个齿轮。通过 |
| 点[加号](add-computer/connections-390.png) → [查找电脑](add-computer/discovery-390.png) | 先进入管理页，主动查找才显示发现结果 | 先看到「查找电脑」「手动添加」和已配置设备。查找后可见书房电脑，逐层关闭后焦点回加号。通过 |
| [设置 → 电脑连接](add-computer/settings-390.png) | 两处设备、计数和当前去向一致 | 都显示两台在线，下一段发往测试电脑。打开、查看及关闭均无开录或写入。通过 |
| 320 × 568 [Chromium](add-computer/chromium-320.png) · [WebKit](add-computer/webkit-320.png) | 加模拟安全区后两台电脑和加号可同时点击 | 上下各留 18、12 px，左右各留 8、4 px。三行完整可见，点击区各高 44 px，末行在麦克风上方。通过 |

Chromium 160 和 WebKit 27.2 在 320 × 568、390 × 844、1152 × 900 通过[模拟听写](add-computer/layout.json)和[两个入口的配对、换机与逐笔读回](add-computer/pairing.json)。从零台、两台分别进入，核对取消、错码、重试与新增。48 笔模拟提交逐笔核对本地及各接收端全文、对照和回执。另见[触屏快速切换与三笔读回](add-computer/quick-computer.json)。本轮只验离线预览。

## 默认云海首页单列菜单

**历史记录 · [四行菜单原图](vertical/computer-390.png)。** 下表记录合并前的两个工具入口。

顶栏电脑图标无下拉箭头。首次从本地点电脑，按配对顺序选第一台在线电脑。之后优先使用上次选择，上次电脑离线时保留原去向。单台在线直接选中，多台同时展开竖排菜单。点选或开录立即收起。点按展开且已选在线电脑时，闲置 5 秒收起，语音区保留电脑名。悬停暂停，移出重新计时。键盘浏览、等待手选和从管理返回不限时。选择只记本页，刷新回到本地。

2026 年 12 月 27 日，Chromium 148.0.7778.96 触屏模拟，只验 390 × 844 默认首页。菜单外观沿用上方原图，两个入口按实际点按和页面读数验收。

| 操作 | 预期 | 实测与结论 |
| --- | --- | --- |
| 点电脑 | 电脑行在前，两个工具各占一行，等宽且不挡录音 | 测试电脑、随行电脑、配对新电脑、连接设置依次向下。四行均为 144 × 44，中心命中，无重叠。仅测试电脑高亮，语音区显示「发往测试电脑」。通过 |
| 点「配对新电脑」 | 直达模拟发现列表，关闭后回原入口 | 「发现的电脑」中可选书房电脑。关闭发现回「查找电脑」，再关闭电脑连接，焦点回「配对新电脑」。通过 |
| 点「连接设置」 | 进入电脑连接，关闭后保留选择 | 「电脑连接」显示原有两台设备。关闭后焦点回「连接设置」，仍显示「发往测试电脑」。通过 |

两次操作均未触发模拟听写或切机，本地文稿、测试电脑和随行电脑收件均为空。当时的 `review-devices.cjs` 只输出 `devices.json`。另见[选机、计时和开录的独立记录](vertical/quick-computer.json)。以上仅验证离线预览。

## 首页快速切换电脑

**历史记录 · 横排标签版。** 这版首次点电脑只展开，等待不会自动收起。下表保留该版原图和结论。

其他预览入口保留供复查历史用例。[从单台开始](../preview.html?paired=1) · [从零台开始](../preview.html?paired=0) · [换边试读长稿](../preview.html?side=left&sample=long&layout=split)

2026 年 12 月 27 日，参考[旧交互预览的设备标签](../../../apps/prototype-preview/voice-input.html)，按 [V07 快速切换](../../voice-input-ui-acceptance.md#首页快速切换电脑关键-ui-条件)复验。Chromium 与 WebKit 在 320 × 568、390 × 844 和 1152 × 900 桌面手机框均通过，共 6 组。窄屏加上下及左右模拟安全区。已打开两种引擎的原图对照。[逐笔收件与热区读数](quick-switch/quick-computer.json) · [页面校验值](quick-switch/preview.sha256)

| 原图与证据 | 预期 | 实测与结论 |
| --- | --- | --- |
| [手机态](quick-switch/chromium-390-local.png) · [单台直达](quick-switch/webkit-390-single.png) | 手机态无常驻箭头或设备标签。单台在线，点一次电脑即可切换 | 顶栏保留统一屏幕图标。只点一次到「测试电脑」，语音区显示目的地，无标签、开录或写入。通过 |
| 横排标签 [Chromium](quick-switch/chromium-320-list.png) · [WebKit](quick-switch/webkit-320-list.png) | 多台从电脑图标展开，明确选中或开录后收起 | 首次无历史时只展开，保留本地。选 B 再回本地，可一次回 B 并看到 B 高亮。两次换成 A 后一次回 A。等 5.1 秒仍可选。窄屏两台及加号、齿轮同排，左右换边各按钮热区不少于 44 × 44。通过 |
| [重名编号](quick-switch/chromium-390-same-name.png) · [另一引擎](quick-switch/webkit-390-same-name.png) | 常规设备不用编号。重名辨识清楚，设备多时单排可滚动 | 两台同名设备显示 1、2，读屏说明含不同地址。长名不超出安全区。六台时键盘可移动到右侧隐藏设备，标签区横向滚动，管理按钮位置不动。通过 |
| 长稿 [Chromium](quick-switch/chromium-320-long-draft.png) · [WebKit](quick-switch/webkit-320-long-draft.png) | 标签出现时文字不透进标签间隙，正文位置与内容保持 | 仅暂时让出标签覆盖的区域。关闭后恢复原文稿。录音入口一直可用。通过 |
| 上次设备离线 [Chromium](quick-switch/chromium-390-offline.png) · [WebKit](quick-switch/webkit-390-offline.png) | 离线有明确状态，保留本地，另一台仍可手选 | 顶栏手机保持高亮，离线标签禁用。零台仍可进入配对。刷新保持初始规则。通过 |
| 列表打开时直接起录 [Chromium](quick-switch/chromium-390-stop-result.png) · [WebKit](quick-switch/webkit-390-stop-result.png) | 点空白零开录，按住或轻点同次起录，投递和反馈各一次 | 6 组共 18 笔模拟提交。松手仅 A 一笔、点停仅 B 一笔，本地点停只写手机。其他设备及本地对照不变。停录直接取图，未手动关窗，无自动结果窗或遮罩。通过 |

该版运行 `node review-quick-computer.cjs <结果目录>`。模拟字幕、模拟收件及实际目标分开签核。本轮没有修改正式手机或电脑运行代码。正式端的冷启记忆、实体读屏、配对、面板实收及光标直写均待验。以下各节保留旧行为及原批次结果。

## 手机仅选择电脑接收端

2026 年 12 月 27 日，按用户复核移除写入位置和模拟电脑文稿。手机保留本地文稿，电脑接收后的处理归电脑端。[新版逐笔模拟收件与对照](receiver-only/devices.json) · [页面文件校验值](receiver-only/preview.sha256)

| 原图 | 预期 | 实测 |
| --- | --- | --- |
| [底部浮层编辑](receiver-only/chromium-390x844-receiver-edit.png) · [设置页签编辑](receiver-only/webkit-320x568-settings-edit.png) | 两处编辑只有地址、名称和预览用的离线开关。设备行不显示写入位置或额外状态段 | 两处地址均完整，设备名与地址同行，表单无位置选择，选中态和读屏保留。通过 |
| [点停结果](receiver-only/webkit-320x568-receiver-result.png) · [换机后松手结果](receiver-only/chromium-390x844-receiver-isolation.png) | 向起录时选中的电脑发送一次，原语音区显示电脑名。无电脑文稿区或自动浮层 | Chromium 与 WebKit 的 320、390、1152 宽专项 6/6，共 48 笔模拟提交。电脑只收到指定段落，本地文稿和其他设备收件保持。通过 |

仅为离线预览验证，无真实采集、识别、配对、收件或光标直写。以下各节保留旧版结果，涉及按写入位置分别保存模拟文稿的描述已退役。

## 连接管理与原交互预览对齐

对照[原交互预览](../../../apps/prototype-preview/voice-input.html)，保留首页无字选机列表。仅调整管理和配对入口。Chromium 148 与 WebKit 26.4 均复跑，已打开下表原图核对。此次[页面清单](connection-parity/preview.sha256)摘要为 **b80ead000fcc**。

| 验收项 | 预期 | 实测与结论 |
| --- | --- | --- |
| [旧版管理](connection-parity/chromium-original-management.png) · [新版管理](connection-parity/chromium-management.png) · [设置页签](connection-parity/webkit-settings.png) | 齿轮开启贴底浮层，设置侧栏共用发现区和设备行 | 两入口均显示发现、手填、已配置数、在线数、下一段去向和设备编辑。刷新原位说明结果。配对、地址编辑和状态跨入口一致。通过 |
| [发现抽屉](connection-parity/chromium-discovery.png) · [原位填码](connection-parity/chromium-pairing.png) | 候选行显示名称、地址和「选择」。一次选择收起发现并把焦点移到配对码框 | 地址带入且可改，名称只读，六位码明文。关闭发现回「查找电脑」，取消表单回发起动作。通过 |
| [配对后](connection-parity/chromium-paired.png) | 错码可重试，成功保持去向和管理界面 | 错码原位，正确码新增一行并聚焦其编辑按钮。重查该候选显示「已配置」。手动添加通过，重复地址被拒绝。两种入口的原稿和当前去向保持。通过 |
| [短屏末项](connection-parity/webkit-320-scroll.png) · [浏览器布局读数](connection-parity/layout.json) | 贴底与安全区正确，短态尾距 12 像素，长态标题固定且只在内容区滚动 | 320 × 390，模拟左右安全区 8／4，底部 12。两浏览器浮层贴底，末行后 24 像素含安全区。内容区高 305 像素且无横向溢出，滚到底关闭按钮位置不变。通过 |

V07 专项 6 组、综合预览 26 组、首用 14 组通过。专项[逐笔读回](connection-parity/devices.json)记录 48 笔模拟写入，只有当时选中的文稿发生变化。范围为离线网页，真实软键盘、读屏、真实配对、面板实收及光标直写均未在本批验收。

## 首页选机压缩前后对照

**历史记录 · 底部工具并排版。** 下文的箭头、并排图标、点击录音区只收起和多尺寸复测均属于旧版。

| 390 × 844 精简前 | 相同位置、相同选中项，精简后 |
| --- | --- |
| [![旧版名称与写入说明重复](before-simplification/chromium-390x844-checked.png)](before-simplification/chromium-390x844-checked.png) | [![电脑与箭头共用按钮，下方每台电脑一行](compact/chromium-390x844-checked.png)](compact/chromium-390x844-checked.png) |

### 首页选机压缩后的网页实测

2026 年 12 月 27 日，按测试机 UTC+8 记录。[页面清单](compact/preview.sha256)的 SHA-256 前 12 位为 `ec5fbfe19b7b`。[脚本清单](compact/checks.sha256)与运行后文件核对一致。Chromium 148.0.7778.96、WebKit 26.4 分别测 320 × 568、390 × 844、1152 × 900。专项 6/6 组通过，已逐张重新打开最终 25 张专项原图及下表 8 张相关回归原图。自动断言和视觉评分分别记录。

| 原图或记录 | 预期 | 实测与结论 |
| --- | --- | --- |
| [本地](compact/chromium-390x844-local.png) · [查看列表](compact/chromium-390x844-local-menu.png) | 图标和小箭头均可点开、收起。查看不切换 | 两处中心坐标均命中同一按钮。手机仍高亮，列表无勾。开合前后去向、正文、球心和工具坐标相同。通过 |
| [选中收起](compact/chromium-390x844-selected.png) · [重开](compact/chromium-390x844-checked.png) · [换机](compact/webkit-390x844-laptop.png) | 不附文字，选中、展开、在线三种状态可区分 | 选后自动收起，焦点回电脑。高亮底片标去向，箭头标开合，绿点标在线。重开仅选中行有勾，重选也能收起。没有标题、右上说明、设备副行或底部文字。通过 |
| [320 改前](before-simplification/chromium-320x568-checked.png) · [改后](compact/chromium-320x568-checked.png) · [安全区换边](compact/chromium-320x568-safe-left.png) | 顶栏、拖柄和菜单可分别点击 | 电脑恒为 54 × 44，两个 SVG 为 21 和 14 像素。安全区上 18、右 4、下 12、左 8，左右换边后拖柄保持居中，距按键至少 6 像素。通过 |
| [半屏长稿](compact/webkit-320x568-long-right.png) · [桌面换边](compact/webkit-1152x900-left-menu.png) · [桌面长稿](compact/webkit-1152x900-long-left.png) | 长稿不透进小窗，开合不滚动，点外部无穿透 | 两边均核对 11 段全文与滚动位置，设备名一行完整。点球心或底部录音位置只收起，无新增字幕。Escape 单独收起，阅读模式保留。通过 |
| [键盘焦点](compact/chromium-390x844-keyboard.png) | 移动焦点不改当前机，长按回车不误选 | 橙框在随行电脑，勾仍在书房电脑，回车后才切换。左键聚焦手机，回车回本地。右键展开，连续按下回车的重复事件不选首项。通过 |
| [加号](compact/chromium-390x844-pair.png) · [错码](compact/chromium-390x844-wrong-code.png) · [新增第三台](compact/webkit-320x568-paired.png) | 取消和错码不改稿，重试成功后仍选原机 | 取消回来源，错误码原位可改，演示码 028461 通过。焦点到书房电脑，勾仍在随行电脑。重查无重复。通过，三机时有下述视觉扣分 |
| [零台列表](compact/chromium-320x568-empty.png) · [零台设置](compact/webkit-320x568-empty-settings.png) · [首台配对后](compact/chromium-390x844-first-pair.png) | 两个入口从零台或已有两台开始都可用 | 每组四种组合，分别检查取消、错码、重试和去重。首台配对后手机仍高亮，须点设备才切换。通过 |
| [小窗齿轮](compact/webkit-320x568-manage.png) · [离线拒录](compact/webkit-390x844-offline.png) · [保留勾选](compact/webkit-390x844-offline-menu.png) · [禁止新选](compact/chromium-320x568-unavailable.png) · [恢复](compact/webkit-390x844-restored.png) | 管理不抢去向，当前机离线拒录，恢复保留原稿 | 齿轮打开逐台设置，编辑另一台未换机。离线有红色斜杠圈，按住和轻点均零新增。回本地点离线行仍为本地。原机直接恢复后勾选、两段正文保留。通过 |
| [按住松手](compact/chromium-390x844-held.png) · [点录停止](compact/chromium-1152x900-written.png) · [相同写入位置](compact/chromium-390x844-same-mode.png) | 录音锁定，只有选中稿新增一段，结果在原位置 | 每组 8 笔，共 48 笔。每次对照页面全文、全部设备及位置的内存文稿和模拟回执。无自动弹层。通过 |
| V01 [首屏](compact/cloud-320-intro.png) · [短提示](compact/cloud-320-reminder.png) | 原说明和短提示不叠字 | 320 宽下两浏览器短提示保持完全可见 3033 和 3002 毫秒。顶栏与声纹可见。通过 |
| V03 [按住中](compact/cloud-320-listening.png) · [松手结果](compact/cloud-320-written.png) · V04 [免按](compact/cloud-320-stop.png) · [停止结果](compact/cloud-320-stopped.png) | 录音禁用顶栏，正常结束只写一次，取消不写 | 正文读回待办一句和普通句一句，两次取消后仍为两段。通过 |
| V08 [滚动](compact/layouts-390-scroll.png) · [纯文本](compact/layouts-390-text.png) | 拖柄和阅读切换不触发开录 | 三档切换、长稿滚动、恢复语音及连续追加 24 段通过。综合回归见[26 组清单](compact/review.txt)、[读数](compact/layout.json)，另有[14 组首用检查](compact/first-use.txt)通过 |

### 几何与正文读回

两台设备时，320 窄屏小窗从约 294 × 229 收至 **132 × 150**，390 和桌面手机框从约 300 × 229 收至 **164 × 154**。旧值按旧原图估读，新值来自浏览器布局读数。三台时分别为 132 × 194 和 164 × 198。每台高 44，底部两个图标各占 61 × 44 或 75 × 44。电脑选中热区原宽 70 或 98，现为 54，选择前后尺寸一致。全屏拖柄高 44，320 宽默认热区宽 82.39，加上述安全区后 70.39，390 及桌面手机框均宽 110。

每组最后读回本地 1 段、测试电脑光标 2 段、随行电脑面板 3 段、书房电脑光标 1 段。另将随行电脑改为光标写入 1 段，切回面板仍有原 3 段。两份未用的面板均为空。见 [每次停录的目标、回执与所有本页文稿](compact/devices.json) 中的 `writes`。

### 独立视觉评审

独立 AI 评审员 Euclid 只读查看两轮原图、源码与测试记录。首轮 21 张图得 96/100。[原离线空心点](compact/earlier-offline.png)太接近金色勾选，改成 12 像素红色斜杠圈，设备名仍对齐。复评逐张查看最终 25 张专项图，得 **98/100**，达到 95 分目标。顶栏 25/25，菜单 25/25，状态辨识 20/20，窄屏适配 18/20，操作与可访问性 10/10。分数为 AI 主观评审，真人盲测和真实读屏播报仍待验。

唯一扣分在 [320 三机展开](compact/webkit-320x568-paired.png)。[中间版](compact/earlier-paired.png)使用 164 像素宽小窗，压到麦克风图形。收窄后外缘仍有局部遮挡，麦克风图形已完整可见。保留单行 44 像素热区和语音球原位，展开时点击球心只会收起列表。

### 复跑与范围（旧版脚本与页面）

在设计目录中使用已安装的 Node 和 Playwright，输出到新的磁盘目录。专项用离线入口和减动设置，触摸视口实点按钮和箭头，按住路径用鼠标按下和松开。综合回归另含触摸、键盘和正常动效。脚本在退出时关闭浏览器。

```sh
export NODE_PATH="$HOME/.nvm/versions/node/v24.14.0/lib/node_modules"
out=$(mktemp -d /tmp/voice-devices.XXXXXXXX)
shasum -a 256 -c devices/compact/preview.sha256
shasum -a 256 -c devices/compact/checks.sha256
node review-devices.cjs "$out/devices"
node review.cjs "$out/layouts"
node review-first-use.cjs "$out/first-use"
```

复验中修正过三项差异。最初四组 V01 在检查顶栏后才读首屏，已错过 1 秒提示，现先测首屏，保留时长和互斥断言。WebKit 窄屏原拖柄中心偏约 0.2 像素，改用自动外边距居中。测试从右侧长稿重载左侧空稿时曾沿用上一页的预期正文，现同步重置测试对照。上述问题均以最终版重跑。两份声音脚本已核对语法及选机、离线选择器，本次未全跑声音专项。

仅测网页的模拟设备、配对和各稿。没有真实麦克风、实际配对、接收器面板实收或系统光标写入。下一步可用触屏和读屏实测无字入口及多台同类电脑的辨认速度。正式端结论见[交付进度](../../voice-input-delivery-verification.zh-CN.md)。

## 云海电脑选择 · V07 简化前复核

**功能复测通过，界面未验收。** 用户看过后要求改成紧凑的单行选择。顶栏电脑图标旁不显示设备名，弹层要更窄，去掉右上角的重复去向和设备行的第二行说明。状态用小圆点或图标，底部优先只用添加和设置图标。

下表为简化前的离线预览。已重新打开各项原图检查。[六组读回](before-simplification/devices.json)来自 Chromium 148 和 WebKit 26.4，分别跑 320 × 568、390 × 844、1152 × 900。仅模拟听写和配对，未连接实际设备。后续共享工作树的改动另验。

| 证据 | 预期 | 实测与结论 |
| --- | --- | --- |
| [最初故障](before-simplification/before-arrow.png) | 点箭头出现列表，保持本地 | 电脑被选中，列表仍隐藏，图标与箭头均缩至 15 px。原版失败 |
| [展开](before-simplification/chromium-390x844-local-menu.png) · [收起](before-simplification/chromium-390x844-selected.png) · [重开](before-simplification/chromium-390x844-checked.png) | 查看不切换，选择后收起，再开有勾选 | 交互通过。选中出现文字，展开后右上重复状态，每项两行。简化未通过 |
| [窄屏](before-simplification/chromium-320x568-checked.png) · [换边与安全区](before-simplification/safe-left-open.png) · [桌面换边](before-simplification/webkit-1152x900-left-menu.png) | 热区独立，正文位置稳定 | 点击通过。选中加宽，窄屏与横条靠得太近，菜单占宽待缩小 |
| [设置](before-simplification/webkit-320x568-manage.png) · [错码](before-simplification/chromium-390x844-wrong-code.png) · [新增第三台](before-simplification/webkit-320x568-paired.png) | 失败可重试，成功不抢去向 | 新增书房电脑，仍选随行电脑，未重复。模拟流程通过 |
| [离线](before-simplification/webkit-390x844-offline.png) · [模拟面板写入](before-simplification/chromium-1152x900-written.png) | 离线拒录，写入只改选中稿 | 读回本地、测试、随行、书房分别 1、2、3、1 段，另测两台电脑改为相同位置。模拟隔离通过 |

独立 AI 评审对这一阶段的截图与代码给出 90/100，低于原目标 95。以后续精简版本的实测原图、行为和复评为准。
