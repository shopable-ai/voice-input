# Voice Input R1.15.1 需求补全与 R1.15 原型测试记录

## 实时转写与手势提示分离

- 上方区域预览最多两行实时模拟转写，短横屏使用一行。底部浮条显示当前手势方向、格式、近远档和松手动作。方向变化只更新浮条，松手或取消后收起手势提示。
- 转写框在分屏、全屏和横屏都铺满可用宽度。四种测试视口中左右各留 12 px，设备栏与转写框无交叠。短横屏分屏下，浮条移到右下方，为摇杆留出纵向空间。
- 八组 Chromium 回归通过。Chromium 与 WebKit 补验了 320×568、360×640、390×844、844×390 下的上下位置、长转写截断和取消路径，以及窄屏 200% 文字下的离线松手提示与键盘全文核对。
- 667×375 和 844×390 本地分屏的摇杆标签在两种浏览器、100% 与 200% 文字大小下均达到至少 11 CSS px 的实际渲染字号。
- 独立 AI 交互复评为 99／100。两种短横屏尺寸在 200% 文字下均完整显示松手动作。屏幕阅读器实际发声仍待验证。

## 底部语音状态栏历史验收

- 覆盖本地文稿分屏、在线电脑与离线电脑。按住时可查看所选格式、松手动作和单行模拟转写，松手后在同一位置查看结果。操作提示与文稿和投递内容各自独立。
- 在 Chromium 与 WebKit 中以 320×568、360×640、390×844 与 844×390 验证状态栏位置、手势区尺寸和长转写省略。在 320×568 下以 200% 文字大小验证离线松手提示换行，状态栏与摇杆保持原位。
- 长转写可通过「点选格式」打开全文确认，键盘可滚动全文。退出确认后焦点返回入口。主回归脚本也覆盖远档选择、取消清理及长文稿滚动位置。
- 八组 Chromium 回归通过。独立 AI 页脚交互复评为 97／100。中间字号下，切换录音状态时栏高最大增加约 9 px，摇杆和操作提示仍保持可见。
- 历史验收结果见下文。麦克风、电脑投递和系统屏幕阅读器的实际发声仍待真机验证。

## 手机手势反馈与点选增量验收

2026-12-01。将 R1.15.1 ZIP 中的原始 HTML 与本轮 HTML 从本地文件加载。Chrome 158.0.8127.37 通过 CDP 注入浏览器触点。WebKit 26.4 使用鼠标拖动、触摸点选和键盘补验。按同一组场景核对实际候选、精确 Markdown、模拟目标及投递记录、持久化变更次数。

Chrome 同口径手势量表为 69.10 → 99.79／100，评分用例 286/428 → 427/428。两版在设置内的 24 种对照操作均通过。WebKit 补验 234/336 → 335/336。两种浏览器均只有 844×390 本地分屏触区高度这一基线差距。量表按下表各组通过率乘权重求和。

| Chrome 检查 | 权重 | 基线 → 本轮 |
| --- | ---: | ---: |
| 12 种动作与提交次数 | 20 | 96/96 → 96/96 |
| 可触区域、偏心与贴边 | 15 | 71/72 → 71/72 |
| 阈值、回拖与滞回 | 15 | 56/56 → 56/56 |
| 中断、迟到松手与双指 | 20 | 56/72 → 72/72 |
| 当前阶段、底盘、播报与轨迹 | 15 | 7/28 → 28/28 |
| 主界面点选及键盘 | 15 | 0/104 → 104/104 |

| CSS 视口 | 两版手势区高度，本地分屏／模拟电脑全屏 | 横向位移对照 |
| --- | ---: | --- |
| 320×568 | 295／516 px | 两侧偏心的 80 px 外拖选中相应远档，贴边向外 15 px 仍落在普通文字死区 |
| 360×640 | 338／588 px | 同上 |
| 390×844 | 461／792 px | 同上 |
| 844×390 | 188／338 px | 同上 |

- 全部 12 种动作、28／75／100 px 进入阈值、23／67／92 px 回退阈值、扇区滞回及回实际起点通过。固定锚点保留，短横屏本地分屏的方向字形在两个引擎中由约 6–7 px 提高到至少 11 CSS px。188 px 的横屏本地触区占视口 48.2%，沿用基线，未达到 50% 检查线。
- 工具栏初始化后再计算分屏首帧高度。两个引擎在 390×844 各重载 15 次，均无原先可见的首帧触区位移。
- 基线 390×844 的「录音中」为 1×1 CSS px。当前版按下显示录音、格式和松手动作，随后可见近远档及结果。候选不变时 live region 无额外更新，详细距离、边界和轨迹仍需调试模式。
- 主界面「点选格式」覆盖 12 种结束动作。确认前零写入、零模拟投递，取消为零次，有效确认为一次。浏览器无障碍树有命名的对话框、近远档选项、选中态和当前候选，键盘可选项及确认，退出后焦点回到入口。
- 基线在合成页面隐藏或 pagehide 之后的松手仍可写稿或模拟投递。当前版触摸取消、实际失捕获、失焦、合成隐藏与 pagehide、Esc、多指干扰和迟到松手均符合会话归属，已中断的段为零次变更。正常松手以及浏览器随后释放捕获为一次。调试记录覆盖近远档、回退和取消的反馈变化。
- 基线文件沿用 R1.15.1 ZIP。R1.4 的 96.75/100 为静态设计自评，GameJoyPad 的 60/100 和 v2 的 91/100 为另一原型的历史 AI 评审。本轮结果只对应两版 HTML 的同口径浏览器场景。
- iOS／Android 真机、系统中断与横握盲操作、VoiceOver／TalkBack 实际发声、真实震动、录音及电脑接收待验。

## R1.15.1 文档核查

本次补充 PRD F17、6.2.2 和 A18，并对齐 R1-B 实施范围、NEXT.md 和 6.2 的网络摘要/发现顺序。交互 HTML、八组原有测试脚本与日志保持字节一致；本轮未重新执行浏览器回归，也未测试真实历史扫描缓存、优先发现、网络切换或自动重连。以下为 R1.15 及之前留存的历史测试证据，不代表新增功能已实现。

## R1.15 单行电脑列表增量验收

仅修改已配置电脑列表渲染及对应 CSS、编辑图标；没有改变设备连接、投递及扫描逻辑。Chromium 实测三台电脑列表 230px → 136px（减少 41.0%）。各行高 45px，编辑触控目标 44×44px；长名称和地址省略，编辑表单仍保留原始值。保留原型整体模拟标识，删除每行重复的模拟在线/离线文字。

```text
Configured list height: 230px -> 136px; reduction 41.0%
320x568: single-line and 44px edit target PASS
360x640: single-line and 44px edit target PASS
390x844: single-line and 44px edit target PASS
844x390: single-line and 44px edit target PASS
Long fields, edit full values, current target, scan preserved PASS
```

R1.14 七组回归脚本均已在 R1.15 重新运行通过（test.py、test_devices.py、test_extra.py、test_lan_compact.py、test_pipeline.py、test_service.py、test_splitter.py），新增单行列表测试也通过。真实手机触控与网络连接尚未验收。


## R1.14 增量验收

以 R1.13 为基线，仅新增本地文稿分屏可拖动分隔条。重新运行下列全部六组原有测试（仅调整默认比例断言，扣除分隔条高度），全部通过。新增 `test_splitter.py` 使用 Chromium Playwright 鼠标、CDP 触摸、键盘和模拟 localStorage 持久化；未验证原生 App 真机及实际系统存储。

```text
Mouse resize, default ratio, no recording/delivery, local/full/remote and reload persistence PASS
Real Chromium touch event drag and release PASS
Editing retention, cancel rollback, keyboard/reset and recording lock PASS
320x568: min/max clamp and no pane overflow PASS
360x640: min/max clamp and no pane overflow PASS
390x844: min/max clamp and no pane overflow PASS
844x390: min/max clamp and no pane overflow PASS
ALL SPLITTER TESTS PASS; JS errors: []
```

四尺寸均无文稿/手势区重叠及横向溢出。24px 分隔条与最小高度为原型设计值；小屏极限档摇杆文字与实际手势舒适度仍需真机评估。

## R1.13 基线及重新运行的原有测试

2026-12-01。基线 R1.12；仅精简局域网发现区，不修改首页、语音手势、设备列表、配对表单、发现抽屉及其他业务行为。

## 测试环境与限制

Chromium + Playwright，实际加载完整 HTML（set_content），通过点击、键盘、指针和 DOM 断言测试。网络、配对、语音识别、AI、投递和触觉仍是模拟或未接入。四种尺寸 320×568、360×640、390×844、844×390。原有回归中只调整了被主动取消的独立刷新按钮和旧 IP/前缀 DOM 断言。

## 局域网发现区域几何

390×844 下旧版独立发现卡片高度 178px，新版 76px（仅比较发现区本身，不含独立说明行）。四尺寸同为两行，两个操作按钮均不低于 44 CSS px。模拟 IP 在打开电脑连接及发起扫描时刷新；实际 IP 及前缀获取须待原生能力接入。

## 本轮实际测试输出

### test.py

```text
remote automatic sends segment only PASS
target switch, format, cancel PASS
local split/full and no send PASS
offline retention, no retarget and draft editor save PASS
retry same ID same target PASS
explicit full draft send PASS
mode/overlay geometry 390 844 PASS
mode/overlay geometry 360 640 PASS
mode/overlay geometry 320 568 PASS
mode/overlay geometry 844 390 PASS
collapse/fixed vertical layout PASS
zero paired devices, local full gesture PASS
physical joystick moves with real pointer, cancels safely PASS
12 gesture directions, hysteresis, manual format PASS
LAN discovery and explicit selection PASS
ALL PASS; JS errors: []
```

### test_extra.py

```text
All 12 actual pointer release actions, visible static guide, and cancel preservation PASS
Three-entry menu and Escape dismissal PASS
Icon editor save toggle PASS
18-device long-name list, scroll, target selection, fold PASS
```

### test_pipeline.py

```text
Personal dictionary runs before formatting and remote auto-delivery; raw preserved PASS
One mock AI stage, default no auto-adoption, explicit opt-in before delivery PASS
Mock AI failure falls back to deterministic local result; one delivery PASS
Protected content, invalid/duplicate rule rejection, cancellation no processing delivery PASS
Local processing and unsaved editor copy payload (clipboard stub) PASS
Successful delivery logs developer-only, not main menu PASS
ALL PIPELINE TESTS PASS; JS errors: []
```

### test_service.py

```text
Root and subpage Save, X, Escape dismiss all settings PASS
Local endpoint validation, save and cancel, target unchanged PASS
Company TLS, authentication, consent, separate profile and reload persistence PASS
No network requests to configured endpoint or delivery; clear active service PASS
Two-ring layout, labels, 4 sizes, settings close, no JS errors PASS
```

### test_devices.py

```text
Menu direct entry, list + discovery coexist, scan from list, explicit draft selection, inline cancel PASS
Manual entry, prefix order, duplicate guard, readonly IP, draft retention, X/Esc/backdrop/manual close PASS
Edit/save in place, plus shortcut, developer controls excluded from ordinary UI PASS
Responsive unified management and discovery 320x568 PASS
Responsive unified management and discovery 360x640 PASS
Responsive unified management and discovery 390x844 PASS
Responsive unified management and discovery 844x390 PASS
ALL DEVICE TESTS PASS; JS errors: []
```

### test_lan_compact.py

```text
Compact LAN 320x568: 76px, two visual rows, no overflow PASS
Compact LAN 360x640: 76px, two visual rows, no overflow PASS
Compact LAN 390x844: 76px, two visual rows, no overflow PASS
Compact LAN 844x390: 76px, two visual rows, no overflow PASS
Simulated network refreshed on open/scan, internal prefix retained, existing devices unchanged PASS
```

## 验收结论与未完成

六组浏览器测试通过。仅显示一行 IP 摘要，网段值在内部保留；常态状态使用无障碍通知而非独立视觉行。扫描抽屉、已有列表、手动新增及编辑草稿不丢失。真实网络发现、配对和原生设备体验未验证，独立专家评审未完成，未写入正式仓库。


## R1.23 ASR投递专项（设计，2026-12-01）
新增 [T01–T36](ASR-DELIVERY-TEST-MATRIX.zh-CN.md)、[错题库](ASR-REGRESSION-CASES.zh-CN.md)。独立确定性模型实际26/26通过，脚本和原始日志随对话包交付；未运行现行HTML、生产App、真实ASR、电脑实际输入及持久化崩溃。不得以模拟代替真机或宣布生产通过。


### R1.23 证据补存与复验
[仓库内原始模型及测试日志](tests/asr-r1.23/README.md)；复跑 Python 3.13.5，26/26。补充三项反方探针均复现模型缺口（派发顺序、UNKNOWN 重执行边界、撤销版本锚点）。生产门禁仍未通过；详细见错题库与验收矩阵。无需依赖聊天压缩包。

### R1.23 增量真实源码受控故障复现
固定 TS 源码经 Git blob 校验；Node 22.16.0 / TS 5.8.3，fake Socket/timer/recorder；S01–S12 12/12 REPRODUCED，证明基线缺陷，不是修复通过。[脚本和原始日志](tests/asr-r1.23/README.md)，新增生产验收 T37–T56（全未执行），T01–T36 生产验收仍未完成。无原生/真实 ASR/电脑/UI/持久化崩溃验收，本轮无生产代码/UI 修改。
