# Mac96 Demo 启动与验收

Mac96 运行中文 FunASR HTTP 服务，监听远端 `127.0.0.1:18765`。本机通过 SSH 把同一个端口转发给 GameJoyPad 原生桌面端和网页联调版。以下命令在本机仓库根目录执行。`mac96` 是本机 SSH 配置里的别名，换成另一台客户端后需要先配置对应的别名和 SSH 登录。只有一台 Mac 时，使用 [单机安装与整段转写](funasr-local.md)。按住摇杆时需要实时字幕，请按 [流式转写手册](funasr-streaming.md) 启动。

## 1. 检查 Mac96 和本机转发

```sh
ssh mac96 'curl -fsS --max-time 5 http://127.0.0.1:18765/health'
curl -fsS --max-time 5 http://127.0.0.1:18765/health
```

两条命令应返回 `status` 为 `ok`，`models` 包含 `zh`。若远端正常而本机检查失败，请在单独的终端建立转发并保持终端运行。已经有健康的转发时直接复用。

```sh
ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
  -L 127.0.0.1:18765:127.0.0.1:18765 mac96
```

若远端检查失败，先用第一条命令看 launchd 任务。如果任务已注册且已停止，执行第二条命令。若任务尚未注册但 plist 仍在，执行第三条命令。模型加载后再检查 `/health`。

```sh
ssh mac96 'launchctl print "gui/$(id -u)/local.gamejoypad.funasr"'
ssh mac96 'launchctl kickstart "gui/$(id -u)/local.gamejoypad.funasr"'
ssh mac96 'launchctl bootstrap "gui/$(id -u)" "$HOME/Documents/Codex/gamejoypad-asr/local.gamejoypad.funasr.plist"'
ssh mac96 'tail -n 35 "$HOME/Documents/Codex/gamejoypad-asr/service.log"'
```

### Mac96 部署记录与重建

Mac96 的部署目录为 `~/Documents/Codex/gamejoypad-asr`。`server.py` 与仓库的 [HTTP 服务源码](../services/funasr/server.py) 一致。实际环境使用 Python 3.11.15、FunASR 1.4.29、Torch 2.15.0、Torchaudio 2.11.1 和约 848 MB 的中文 Paraformer 模型。虚拟环境在 `.venv`，模型文件在 `models/zh-cn`。`local.gamejoypad.funasr.plist` 放在部署目录，由当前用户的 GUI launchd 域加载，`RunAtLoad` 已启用，标准输出和错误都写入 `service.log`。重新登录后，先检查任务是否仍注册，必要时执行上面的 `bootstrap`。

从零重建时，在目标 Mac 登录桌面并打开本仓库。在 [单机安装说明](funasr-local.md#首次安装依赖和中文模型) 中将 `asr_home` 设成 `$HOME/Documents/Codex/gamejoypad-asr` 来准备同一套 Python 环境与模型。用下面的命令在该目录生成服务入口和等效的用户级 plist。适用于新部署，现有健康服务可直接复用。

```sh
asr_home="$HOME/Documents/Codex/gamejoypad-asr"
cp services/funasr/server.py "$asr_home/server.py"
"$asr_home/.venv/bin/python" - "$asr_home" <<'PY'
import plistlib
import sys
from pathlib import Path

root = Path(sys.argv[1])
label = "local.gamejoypad.funasr"
log = str(root / "service.log")
job = {
    "Label": label,
    "ProgramArguments": [
        str(root / ".venv/bin/python"), "-u", "server.py",
        "--host", "127.0.0.1", "--port", "18765",
        "--model-dir", str(root / "models"), "--langs", "zh",
    ],
    "WorkingDirectory": str(root),
    "RunAtLoad": True,
    "EnvironmentVariables": {
        "PATH": "/opt/homebrew/bin:/usr/bin:/bin",
        "OMP_NUM_THREADS": "4",
        "OPENBLAS_NUM_THREADS": "4",
    },
    "StandardOutPath": log,
    "StandardErrorPath": log,
}
with (root / f"{label}.plist").open("wb") as output:
    plistlib.dump(job, output)
PY
plutil -lint "$asr_home/local.gamejoypad.funasr.plist"
launchctl bootstrap "gui/$(id -u)" "$asr_home/local.gamejoypad.funasr.plist"
```

## 2. 启动 GameJoyPad 原生桌面端

本机需要 Go、Xcode 命令行工具、`pkg-config` 和 PortAudio。使用 Homebrew 时可运行 `brew install go pkg-config portaudio`。编辑器和摇杆从应用包内加载资源。

构建带麦克风用途说明的 macOS 应用，再通过 LaunchServices 打开「提示词文档」窗口。

```sh
./apps/desktop/start.sh --build-app
desktop_dir="$PWD/apps/desktop"
open -n --env "CONFIG_FILE=$desktop_dir/config.mac96.json.example" \
  --stderr "$desktop_dir/build/gamejoypad.log" \
  "$desktop_dir/build/GameJoyPad.app"
tail -n 20 "$desktop_dir/build/gamejoypad.log"
```

日志应显示使用远程 HTTP 服务 `http://127.0.0.1:18765` 和「服务健康检查通过」。退出时关闭「提示词文档」窗口。更多配置见 [桌面端 README](../apps/desktop/README.md)。

这套 Mac96 配置使用远程 HTTP 整段转写。按住时收集音频，松手后一次提交并写入文稿。Mac96 的实时字幕使用 [流式 WebSocket 配置](../apps/desktop/config.mac96-streaming.json.example) 和独立转发端口，启动命令见 [Mac96 流式转写](funasr-streaming.md#mac96-与-ssh-转发)。

### 原生录音现场验收

1. 在文稿里先输入一行文字。首次按住摇杆出现 macOS 权限提示时，允许 GameJoyPad 使用麦克风，然后重新按住。麦克风权限可在「系统设置 → 隐私与安全性 → 麦克风」查看，输入设备可在「系统设置 → 声音 → 输入」确认。
2. 按住摇杆中央，说一句中文，再原地松手。按住时显示「正在聆听」，松手后显示「正在识别」，然后在原文后新增一段转写。
3. 再按住同一个摇杆，说一句不同的中文，松手后确认第二段追加到末尾，原文和第一段都保留。

2026 年 12 月 1 日在原生 WebView 中用仓库样音替代麦克风输入，已验证按住等待、松手提交、真实 Mac96 转写、两次连续追加，以及模拟录音失败和空录音后重试。现场授权和真人麦克风采集按上述步骤验收。

## 3. 启动归档网页联调版并转写示例音频

本机需要 Node.js 和 PATH 上的 FFmpeg。另开一个终端运行以下命令。

```sh
node apps/prototype-preview/archive/gamejoypad-preview/server.mjs
```

浏览器打开 `http://127.0.0.1:18766/`，看到「Mac96 已连接」后点击「转写示例音频」。文稿应出现「你好今天我们测试中文语音识别」。也可以在终端用下面的命令验证从本机网页服务到 Mac96 的完整链路。

```sh
curl -fsS --max-time 5 http://127.0.0.1:18766/api/health
curl -fsS --max-time 35 -H 'Content-Type: audio/wav' \
  --data-binary @apps/prototype-preview/archive/gamejoypad-preview/sample.wav \
  http://127.0.0.1:18766/api/recognize
```

归档的 v2 网页原型在 `http://127.0.0.1:18766/v2/`，使用固定示例文字。`http://127.0.0.1:8088/` 是 [AI 麦克风恢复版](../apps/aiphone/README.md) 的默认预览地址，手机听写由手机系统输入法负责。
