[预览图目录](../preview-image/index.html) · [云海动画](cloudsea/index.html)

[打开交互预览目录](index.html) · [预览图](../preview-image/README.md) · [文档导航](../../docs/README.md)

# 语链 · 手机交互预览

预览可直接打开。部分历史截图和逐项验收链接指向本地归档。

[语链显示名称复验与六张原图](tests/evidence/brand-yulian-2026-12-26/README.md) · [交互体验实验室](tests/interaction-lab/voice-input-interaction-lab.html) · [桌面接收模拟](desktop-receiver-preview.html) · [动效实验室](voice-input-motion-lab.html)

**[手机视觉方案与原图](../../docs/voice-input-visual-design/README.md)** · [12 月 2 日的 5 张玫瑰整图、极光晶耀及同期原稿](../../docs/voice-input-visual-design/2026-12-02/README.md)

**[语链官网交互预览](website/index.html)** · [官网 PRD、入口和验收条件](../../docs/voice-input-website-prd.zh-CN.md) · [第四轮验收和原图](tests/evidence/website-2026-12-26-r4/README.md) · [竞品与设计依据](../../docs/research/voice-input/WEBSITE-AND-GROWTH.zh-CN.md)。单个 HTML 可离线打开。首屏循环播放口述任务、八向手势、多台电脑规划与灵感速记，支持暂停，手选后继续轮换。[和 AI 做产品](website/index.html?scene=product)与[陪孩子编游戏](website/index.html?scene=family)各有两轮口述对照。见[市场机会与付费验证](../../docs/research/voice-input/OPPORTUNITY-RADAR.zh-CN.md)和[轮播复验](tests/evidence/website-2026-12-26-market/README.md)。点击 [手势排版](website/index.html?scene=format)、[多台电脑](website/index.html?scene=devices) 或 [灵感速记](website/index.html?scene=idea) 可从不同主张和第一幕开始。原手机原型仍从 [voice-input.html](voice-input.html) 进入。

**历史验收** · [第三轮](tests/evidence/website-2026-12-26-r3/README.md) · [第二轮](tests/evidence/website-2026-12-26-r2/README.md) · [首版](tests/evidence/website-2026-12-26/README.md)

## 文字整理 · Android 版布局

[交互预览](voice-input.html) 的「设置 → 文字整理」默认采用 2026 年 12 月 5 日 USB 真机版的页面顺序。 [版本记录与真机原图](versions/text-refinement-android-2026-12-05/README.md)

「语音服务」的模型 ID 和识别语言用于转写。「去配置文字整理模型」直达独立文本模型配置，可查看 Mac96 千问预设，或填写自定义 HTTPS 接口和模型 ID，并选择无认证或 Bearer。预览支持示例令牌和本地试运行。 [文本模型配置门禁](../../docs/mobile-settings-overlay-acceptance.zh-CN.md#文本模型配置专项) · [本轮实测和复评](tests/evidence/text-model-settings-2026-12-05/acceptance.zh-CN.md)

## R2.3 用户体验验收否决（2026-12-02）

**状态：历史实验版本 / UX_REJECTED / 不得作为正式手机 UI 的新增迁移依据。**

- 历史原型：[R2.3 不可变源码快照](https://github.com/shopable-ai/voice-input/blob/5453f2cfb2ce869fd5582c27715d4ecb4614a6b7/apps/prototype-preview/voice-input.html)，Git blob `da120f16abcf0831097d8b401c80eda37b7348fc`。保留已有 Git 历史和状态机回归，不复制完整 HTML、不创建第二入口或新分支。
- 用户实际反馈：打开页面不知道如何使用；设置页面超出可见屏幕，找不到关闭入口、无法退出；整个交互预览难以理解。按 P0 可用性阻断处理。此前 94.8 分角色化自评不再作为可用性验收依据。
- [第四轮 Chromium CI](https://github.com/shopable-ai/voice-input/actions/runs/46807239767) 已通过，但原回归主要验证程序状态、指定路径和部分尺寸，不证明用户能自然发现入口、使用真实宿主视口或退出所有设置。用户反馈优先于自评，尚未在用户的具体环境独立复现。
- R2.4 只重做交互体验：先复现/解决可见视口与退出，再解决首用、正常手势录入、模拟演示与真实产品界面的区分、设置分层及单段审阅简化。保留已验证的状态机逻辑；不扩张需求，不修改正式 RN/ASR/模型/接收器。必须覆盖所有弹层、嵌入视口、短屏、缩放、键盘、滚动、真实指针点击关闭及无提示首次使用路径。原型默认入口 `voice-input.html` 只在新方案真实验收通过后更新；目前文件保留供 R2.4 修复，不代表批准使用。正式应用原有基础验收任务独立推进，不等待 R2.4。

---

# R1.15.1 交付说明

- PRD.md：现行完整需求合同，包含本轮新增的 F17、6.2.2、A18。
- voice-input.html：实时转写位于摇杆上方，铺满可用宽度并保留左右边距。方向匹配到的格式、档位和松手动作显示在独立的底部浮条中。
- TEST.md：记录转写与手势提示分离的增量验收和历史测试证据。
- NEXT.md：后续开发任务，包含真实缓存与优先发现的实施和验收。
- [tests/](tests/) 存放 Chromium 回归脚本。打开预览只需 `voice-input.html`。

## 历史原型归档

[GameJoyPad](archive/gamejoypad-preview/) 是未采用的手机网页交互原型，仅供参考。保留两版 HTML、示例音频和旧版转写联调服务。

- [初版转写预览](archive/gamejoypad-preview/index.html) 可直接用浏览器打开并试用示例模式。真实转写的启动步骤见 [Mac96 联调记录](../../docs/mac96-demo.md#3-启动归档网页联调版并转写示例音频)。
- [v2 文稿预览](archive/gamejoypad-preview/v2/index.html) 使用示例文字展示近远档手势、格式点选和 Markdown 编辑。设备尺寸、浏览器实测和截图见 [v2 验收记录](archive/gamejoypad-preview/v2/VERIFICATION.md)。

## 浏览器回归

这些脚本覆盖 R1.15.1 的交互基线。在已安装 Python Playwright 的环境中，从仓库根目录运行。

```bash
python3 -m playwright install chromium --only-shell
(
  set -e
  for script in apps/prototype-preview/tests/test*.py; do
    python3 "$script"
  done
)
```

## 本轮核对

| 需求 | PRD 位置 |
|---|---|
| 默认垂直、设备标签浅背景/选中/收起、全宽转写动态层级 | 3 F10、5、A08 |
| 任意触点、双环/十二种手势、固定背景移动手柄、声音和触觉 | 4、5、A07/A11 |
| 电脑默认全屏自动发送，本地分屏/全屏 | 2、5、6.1、A01 |
| 本地上下分隔拖动、记忆比例、编辑时复制、顶部图标 | 5、A16 |
| 默认云端识别、自定义地址与设置关闭 | 5.1、A15 |
| 错词库、非母语纠错、分阶段处理与单次 AI 请求 | 7、A12/A13 |
| 电脑管理菜单、紧凑表单、扫描抽屉、只读 IP | 6.1、6.2.1、A14 |
| 已配置电脑的连接状态图标、文字和编辑 | 6.2.1、A17 |
| 历史扫描缓存、优先探测及安全自动重连 | 新增 F17、6.2.2、A18 |
| 上方实时转写与底部手势提示分离 | 交互预览、TEST.md 增量验收 |

本包为原型和需求合同，不是可生产部署的手机 App。新增机制尚未实现，真实 ASR、AI、局域网、配对与接收仍待验证。

## 桌面接收端独立专项（R2.1）
新应用位于 [apps/desktop-receiver](../desktop-receiver/README.md)，[唯一执行入口](../desktop-receiver/NEXT.md)。历史功能、API 与测试研究保留在本目录，不再将 Receiver 放进既有 GameJoyPad Desktop。手机 NEXT.md 与 R1.24 主线继续独立推进。
