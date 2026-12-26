# Vosk 离线识别原型参考

旧 GameJoyPad 的 Vosk 原型在桌面进程内解码音频。PortAudio 采集后，用户手动选择中英文模型，应用显示部分识别结果，停止录音时取出最后一段结果。录音过程中锁定语言选择。

现有 [GameJoyPad Desktop](../../apps/desktop/README.md) 使用 FunASR。桌面端保留按住说话、临时与最终结果、停止后提交和文本后处理。现有本机识别入口见 [流式转写](../funasr-streaming.md) 和 [整段转写](../funasr-local.md)。

## 可复用的历史回归线索

| 场景 | 旧原型观察与可核对的行为 |
| --- | --- |
| 同时运行中文和英文识别器 | 旧记录中，同一句话可能重复出现，`Chrome` 曾被写成「库奥默」，`test` 曾被写成「太死的」。后续改为手动切换语言，每次只运行选中的识别器。可用这两个词构造新的中英混合输入回归样本。 |
| 整理中文转写里的空格 | `今天 天气` 变为 `今天天气`，`hello world`、`123 456` 和 `今天 hello 世界` 保留原有空格。 |
| 停止录音 | 旧进程在最后一次取结果后完成提交。实现见 [main.go](../../archive/quick-docs/demo-vosk/main.go)，回归时可检查句尾既未丢失，也未重复写入。 |

以上为历史观察和用例设计线索。当前 FunASR 的输出需用实际样音重新验证。

## 恢复旧原型的参考

旧源码现位于 [Quick Docs 归档](../../archive/quick-docs/README.md)。原仓库 `main` 的迁移基线为 `3e914f9e23c6675f6645e94e9069ef4b62489ec9`。构建说明见 [Vosk 原型 README](../../archive/quick-docs/demo-vosk/README.md)，历史行为见 [版本记录](../../archive/quick-docs/demo-vosk/VERSION_CHANGELOG.md) 和 [中文识别优化说明](../../archive/quick-docs/demo-vosk/中文识别优化说明.md)。

- 原型锁定了 Vosk Go 模块 `v0.3.42`，构建另外需要 PortAudio 与同版本 macOS Vosk 库。迁移后的本地工作副本 `.runtime/legacy-quick-docs/demo-vosk/` 保留 `vosk-osx-0.3.42.zip` 和 `vosk-model-small-cn-0.22.zip`。
- 标准中文和英文模型的目录名分别是 `vosk-model-cn-0.22` 和 `vosk-model-en-us-0.22`。旧工作副本中的这两套解包目录均缺了解码图。模型版本和下载入口见 [download_model.sh](../../archive/quick-docs/demo-vosk/download_model.sh)。
