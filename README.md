# 语后输入法

语后输入法是项目的中文工作名。产品采用两阶段语音输入。先生成原始转写，再按用户选择输出原文，或依次进行纠错、断句、口语清理、翻译和 AI 提示词整理。首发面向用语音向 AI 工具交代编程需求的场景。

仓库与原型的命名见 [产品命名记录](docs/product-naming.md)。

## 运行桌面转写 Demo

- 按住说话时实时出字幕，按 [GameJoyPad 流式转写手册](docs/funasr-streaming.md) 启动本机服务或连接 Mac96。打包后的 macOS 应用默认连接本机流式服务。
- 松手后整段转写，按 [Mac96 HTTP 部署与验收](docs/mac96-demo.md) 或 [单机整段转写](docs/funasr-local.md) 启动。

## 手机端交互预览

- [手机语音输入交互原型 R1.15.1](apps/prototype-preview/voice-input.html) 可用浏览器直接打开。预览包含按住拖动、Markdown 本地文稿、电脑投递和设置等交互，语音和投递使用模拟数据。[需求、测试记录和后续任务](apps/prototype-preview/README.md) 随预览保存。
- GameJoyPad 网页原型已归档，仅供参考。两版入口和验收记录见 [预览归档](apps/prototype-preview/README.md#历史原型归档)。

## 目录

| 目录 | 用途 |
| --- | --- |
| [apps/prototype-preview](apps/prototype-preview) | 手机语音输入交互预览、需求、测试记录和历史原型归档 |
| [apps/mobile](apps/mobile) | 从既有代码提取的 React Native 起点，等待按预览确定的交互接入原生录音和识别接口 |
| [apps/desktop](apps/desktop) | 既有独立 GameJoyPad Desktop（桌面录音/ASR/快捷键/编辑器），支持 Mac96 转发 |
| [apps/desktop-receiver](apps/desktop-receiver) | 新独立 Voice Input 桌面接收器，目录/架构合同已建立，生产代码待实施；[执行入口](apps/desktop-receiver/NEXT.md) |
| [apps/aiphone](apps/aiphone) | 恢复版 AI 麦克风，提供手机浏览器控制页、网页预览和桌面文字投递 |
| [apps/aiphone-legacy](apps/aiphone-legacy) | 旧版 AI 麦克风 Windows 客户端的恢复源码、语音指令配置和接口说明 |
| [services/funasr](services/funasr) | FunASR HTTP 后端源码。Mac96 联调实例的模型和运行环境留在服务主机 |

下一阶段在 iOS 和 Android 真机验收麦克风权限、录音中断、按住拖动、整段转写和网络断开后的恢复。网页真机录音需要手机能访问的受信任 HTTPS 地址。
