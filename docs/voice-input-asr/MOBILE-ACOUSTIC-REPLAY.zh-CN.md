# Voice Input Mobile 真机声学回放经验

通过 Mac 扬声器播放固定音频，让 Pixel 5 的实体麦克风重新采样。在手机应用内用正常的按住、滑动、松手流程录音，走既有 FunASR 协议，再查同一包名的 Expo SQLite。可重复验证采集、字幕、终稿、手势格式与落库恢复，减少现场配合。样本来源分别记为仓库样音、TTS 或经授权的真人录音。现场口述、自然停顿、噪声和实体震感单独记录。

## 准备

1. 在干净的 Git 快照上解析应用与共享核心源 SHA。安装独立包名的验收版，记录 APK SHA-256、包名、手机系统、构建参数、是否内嵌 JS。录音权限及 ASR 服务授权通过应用操作。
2. 查既有流式服务的健康信息。Pixel 5 的 USB 调试包可启用 `EXPO_PUBLIC_VOICE_INPUT_USB_ASR=1`，用 `adb reverse tcp:18767 tcp:18767` 映射，设置 `ws://127.0.0.1:18767/`。部署环境使用实际授权的 WSS 路径另行取证。已有端口映射时先读回并沿用。
3. 检查 Mac 的实际输出是扬声器，手机麦克风靠近扬声器。先播放短句，确认真实转写和音量。Mac 可用 `say -v Tingting -r 155 -o short.aiff '你好语音测试'` 生成中文，用 Samantha 生成英文词。用 FFmpeg 把片段转换至同一采样率后拼接成混语样本。保存原句、声源、音频 SHA-256 及长度。
4. 既有样音见 `apps/gamejoypad-preview/sample.wav`。使用非敏感、自有或有重放授权的音频。发布前检查截图和日志，裁掉通知栏，脱敏地址和会话标识。

## 复跑

- 走手指实操或 `adb shell input motionevent DOWN/MOVE/UP x y`。通过 `uiautomator dump` 取得语音区或手柄坐标，按设备密度从逻辑点换算屏幕像素。用 H2/H1、H3/H4 验证近远档。录音开始后用 `afplay` 播放文件，播完留出短尾音窗口再松手。记录这个窗口，长停顿另测。
- 每段分别记录样本首尾词、录音中字幕、松手至终稿、终稿原文、采用结果、Markdown 意图及段顺序。采用时走该版正式交互。用同一短句重放两次，验证两个采集段各写一次。混语及术语按目标词比对，保留识别错误。
- 执行取消、断连、恢复后的下一段和录音中强停。用独立环回中继或仅在测试包中选用未监听的端口模拟故障。定位终稿超时时，对齐录音结束、客户端 stop marker、服务端最后一次模型推理和终帧。保留首个失败，复测另记。
- 从独立调试包用 `adb exec-out run-as <测试包名> tar -C files/SQLite -cf - .` 拉取实际数据库和 WAL/SHM。分别在强停后、冷启后做快照，跑 `PRAGMA integrity_check`。按段序连接 `vi_operation`、`vi_voice_snapshot` 和 `vi_segment_refinement`，核对原文、采用文本、插入片段和正文。取消、失败与中断应无最终插入。用 SQLite 核对与 UI 截图互相印证。

## 已遇到的测试环境问题

- Android 内嵌开发包可能弹出 DevTools LogBox。记录调试构建干扰，并用发布构建复核正式界面。出现浮层时先确认点击命中。
- 安卓输入法可能把 ADB 注入的端点键事件变成拼音或中文标点。核对输入框完整原值。可先在独立测试包的空数据库预设未授权的测试地址，再在应用内授权和保存。地址键入单独实测。
- 进程崩溃、正式可信 WSS、自然口述准确率和电脑 `APPLIED` 各自取证。回放结论限于实际执行的声音、型号、部署协议和构建。

历史依据见 [Pixel 5 第一轮声学回放](../../apps/voice-input-mobile/evidence/r1.2-local/ACCEPTANCE.zh-CN.md#pixel-5-续测2026-12-02)。复跑状态从 [NEXT.md](../../apps/voice-input-mobile/NEXT.md) 接续。
