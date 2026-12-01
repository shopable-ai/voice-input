# 语后输入法

语后输入法是项目的中文工作名。产品采用两阶段语音输入。先生成原始转写，再按用户选择输出原文，或依次进行纠错、断句、口语清理、翻译和 AI 提示词整理。首发面向用语音向 AI 工具交代编程需求的场景。

仓库与原型的命名见 [产品命名记录](docs/product-naming.md)。

## 手机端交互预览

- [手机语音输入交互原型 R1.15.1](apps/prototype-preview/voice-input.html) 可用浏览器直接打开。预览包含按住拖动、Markdown 本地文稿、电脑投递和设置等交互，语音和投递使用模拟数据。[需求、测试记录和后续任务](apps/prototype-preview/README.md) 随预览保存。
- [新版 GameJoyPad 手机文稿原型](apps/gamejoypad-preview/v2/index.html) 可用浏览器直接打开。桌面上可切换带边框的手机尺寸，窄屏浏览器会铺满页面。按住麦克风拖动，松手将示例文字写入 Markdown。左、右、下拖过虚线可进入远档，也可点选格式后点击「插入示例」。文稿支持编辑、排版预览和复制。示例模式无需麦克风和转写服务。
- [旧版 GameJoyPad HTML 预览](apps/gamejoypad-preview/index.html) 保留原交互和转写联调入口。直接打开时使用示例模式。本机已经运行转写联调服务时，可打开 `http://127.0.0.1:18766/`。页面显示「Mac96 已连接」时，支持麦克风录音或「转写示例音频」。同一服务的 `/v2/` 路径提供新版页面。

新版的设备尺寸、实际浏览器结果和截图见 [验收记录](apps/gamejoypad-preview/v2/VERIFICATION.md)。

## 目录

| 目录 | 用途 |
| --- | --- |
| [apps/prototype-preview](apps/prototype-preview) | 手机语音输入交互预览、需求、测试记录和浏览器回归 |
| [apps/gamejoypad-preview](apps/gamejoypad-preview) | GameJoyPad 静态 HTML 原型和可选转写联调服务 |
| [apps/mobile](apps/mobile) | 从既有代码提取的 React Native 起点，等待按预览确定的交互接入原生录音和识别接口 |
| [apps/desktop](apps/desktop) | 既有独立 GameJoyPad Desktop（桌面录音/ASR/快捷键/编辑器），支持 Mac96 转发 |
| [apps/desktop-receiver](apps/desktop-receiver) | 新独立 Voice Input 桌面接收器，目录/架构合同已建立，生产代码待实施；[执行入口](apps/desktop-receiver/NEXT.md) |
| [apps/aiphone](apps/aiphone) | 恢复版 AI 麦克风，提供手机浏览器控制页、网页预览和桌面文字投递 |
| [apps/aiphone-legacy](apps/aiphone-legacy) | 旧版 AI 麦克风 Windows 客户端的恢复源码、语音指令配置和接口说明 |
| [services/funasr](services/funasr) | FunASR HTTP 后端源码。当前运行实例在 Mac96，模型和运行环境留在服务主机 |

SSH 转发建立后，可在本仓库根目录运行桌面端。

```bash
CONFIG_FILE=apps/desktop/config.mac96.json.example ./apps/desktop/start.sh
```

下一阶段在 iOS 和 Android 真机验收麦克风权限、录音中断、按住拖动、整段转写和网络断开后的恢复。网页真机录音需要手机能访问的受信任 HTTPS 地址。
