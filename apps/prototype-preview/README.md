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
| 识别服务、本地/公司服务器与设置关闭 | 5.1、A15 |
| 错词库、非母语纠错、分阶段处理与单次 AI 请求 | 7、A12/A13 |
| 电脑管理菜单、紧凑表单、扫描抽屉、只读 IP | 6.1、6.2.1、A14 |
| 单行电脑列表、移除重复模拟在线文字 | 6.2.1、A17 |
| 历史扫描缓存、优先探测及安全自动重连 | 新增 F17、6.2.2、A18 |
| 上方实时转写与底部手势提示分离 | 交互预览、TEST.md 增量验收 |

本包为原型和需求合同，不是可生产部署的手机 App。新增机制尚未实现，真实 ASR、AI、局域网、配对与接收仍待验证。

## 桌面接收端独立专项（R2.1）
新应用位于 [apps/desktop-receiver](../desktop-receiver/README.md)，[唯一执行入口](../desktop-receiver/NEXT.md)。历史功能、API 与测试研究保留在本目录，不再将 Receiver 放进既有 GameJoyPad Desktop。手机 NEXT.md 与 R1.24 主线继续独立推进。
