# 语链（Yulian）

**给电脑发文字，对手机说就行。** 语链采用两阶段语音输入。先生成原始转写，再按用户选择输出原文，或依次进行纠错、断句、口语清理、翻译和 AI 提示词整理。首发面向用语音向 AI 工具交代编程需求的场景。

仓库与原型的命名见 [产品命名记录](docs/product-naming.md)。

**[语练 · 师生手机作业 PRD](docs/voice-input-practice-homework-prd.zh-CN.md)**　规划中的教学场景。老师用手机布置，学生在教室当面领题或回家补领，自己选一遍交，次日按反馈重讲。见[语言练习方向](docs/voice-input-language-practice-roadmap.zh-CN.md)和[师生手机验收用例](docs/voice-input-practice-prd.zh-CN.md#师生手机专项验收)。

**[语练 · 中英发音练习预览](docs/previews/voice-practice-sounds/index.html)**　独立网页，可先听「三 / 山」或 ship / sheep，再跟读、造句和回听，录音仅本页可用。见[练习方案与技术选择](docs/voice-input-pronunciation-prd.zh-CN.md)和[讯飞竞品档案](docs/research/voice-input/iflytek-pronunciation/README.md)。「语练」是学生发音练习入口的名称，尚未接入正式 App。

**[查看交付进度、实收证据和下一步](docs/voice-input-delivery-verification.zh-CN.md)** · [手机端产品需求与功能树](docs/voice-input-product-requirements.md#3-需求与功能树) · [验收索引与版本记录](docs/voice-input-product-requirements.md#8-验收索引与版本记录)

## 在 Android 手机上试说一句

标准包在简中系统显示「语链」，默认显示 Yulian。Pixel 5 原测试包在覆盖更新后显示「语链内测」，更新前仍可从原图标进入。选「本地文稿」和「设置 → 语音服务 → 本机普通话」，允许麦克风。首次出现「仅在本机使用」时点它。离线识别无需地址、端口或密钥。

看到「按住说普通话，松手后离线识别」后，按住中央麦克风说「不要删除三份旧合同」，原地松开。核对正文只增加一份正确文字，重新打开后仍在。短句、姓名和标点仍有实测错误。要投递本段，在右上设备栏选择电脑并确认左上显示「面板文稿」。原 Mac 仅报告面板可写，本轮未向它发稿。详见[手机手测指南与实测结果](docs/voice-input-manual-test.zh-CN.md)。

## 运行桌面转写 Demo

- 按住说话时实时出字幕，按 [GameJoyPad 流式转写手册](docs/funasr-streaming.md) 启动本机服务或连接 Mac96。打包后的 macOS 应用默认连接本机流式服务。
- 松手后整段转写，按 [Mac96 HTTP 部署与验收](docs/mac96-demo.md) 或 [单机整段转写](docs/funasr-local.md) 启动。

## 手机端网页与 Android App

- [语音服务的密钥、应用信息和本机离线检查](docs/voice-input-asr/speech-credentials.zh-CN.md) · 在仓库根目录运行 `python3 -B services/speech-config/speech_config.py status`，只显示配置状态。
- [选择语音识别网关、开启个人词库及复测](docs/voice-input-asr/speech-routes.zh-CN.md) · [EGO 验收记录与原图](apps/voice-input-mobile/evidence/ego-speech-routes-2026-12-24/acceptance.zh-CN.md)
- [单文件 HTML 交互原型](apps/prototype-preview/voice-input.html) 可直接在浏览器打开。用模拟语音和投递验证布局及手势。[需求与原型记录](apps/prototype-preview/README.md)
- [正式手机 App](apps/voice-input-mobile) 的 Expo Web 与 Android 均以同一份 React Native 源码为入口。布局、文案和网页交互可用 `npm run web` 运行验证。内置 JS 的 USB APK 需重新构建并覆盖安装才取得源码改动。连接 Metro 的原生开发包支持 Fast Refresh。[Web 启动](apps/voice-input-mobile/README.md#web-computer-connection) · [USB 覆盖验收](docs/android-usb-update-acceptance.zh-CN.md)
- GameJoyPad 网页原型已归档，仅供参考。两版入口和验收记录见 [预览归档](apps/prototype-preview/README.md#历史原型归档)。

## 目录

| 目录 | 用途 |
| --- | --- |
| [apps/prototype-preview](apps/prototype-preview) | 手机语音输入交互预览、需求、测试记录和历史原型归档 |
| [apps/voice-input-mobile](apps/voice-input-mobile) | 正式手机 App 的 React Native 源码、Expo Web 入口和原生构建 |
| [apps/desktop](apps/desktop) | 既有独立 GameJoyPad Desktop（桌面录音/ASR/快捷键/编辑器），支持 Mac96 转发 |
| [apps/desktop-receiver](apps/desktop-receiver) | 独立电脑接收器，支持配对、持久收件和经本机授权的 macOS 输入。[产品需求与验收](apps/desktop-receiver/PRD.zh-CN.md) · [执行入口](apps/desktop-receiver/NEXT.md) |
| [apps/aiphone](apps/aiphone) | 恢复版 AI 麦克风，提供手机浏览器控制页、网页预览和桌面文字投递 |
| [apps/aiphone-legacy](apps/aiphone-legacy) | 旧版 AI 麦克风 Windows 客户端的恢复源码、语音指令配置和接口说明 |
| [services/funasr](services/funasr) | FunASR HTTP 后端源码。Mac96 联调实例的模型和运行环境留在服务主机 |

下一阶段在 iOS 和 Android 真机验收麦克风权限、录音中断、按住拖动、整段转写和网络断开后的恢复。网页真机录音需要手机能访问的受信任 HTTPS 地址。

## 历史原型

[Quick Docs 归档](archive/quick-docs/README.md) 收录早期 GameJoyPad 的 Vosk 桌面原型、三份原始网页及完整旧工作副本的位置。
