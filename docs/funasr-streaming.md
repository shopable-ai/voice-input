# GameJoyPad 流式转写

按住摇杆时，原生窗口显示中文实时字幕。松手后，桌面端等待终帧，再按该次手势写入一份 Markdown。向上拖动松手取消当前录音。下一次按住可以在上一份终稿返回前开始，两份终稿按松手顺序写入。

| 路线 | 桌面入口 | 桌面连接 | 服务监听 |
| --- | --- | --- | --- |
| 本机 | [config.json.websocket-local.example](../apps/desktop/config.json.websocket-local.example) | ws://127.0.0.1:18767 | 本机 127.0.0.1:18767 |
| Mac96 | [config.mac96-streaming.json.example](../apps/desktop/config.mac96-streaming.json.example) | ws://127.0.0.1:18768 | Mac96 127.0.0.1:18767，经 SSH 转发 |
| 整段识别 | [Mac96 HTTP Demo](mac96-demo.md) | http://127.0.0.1:18765 | 现有 HTTP 服务，松手后整段提交 |

## 本机安装与启动

在仓库根目录执行。首次安装需要网络，用于下载 Python 依赖、Paraformer 模型和应用的 WebView 资源。安装程序用 uv 创建 Python 3.11 环境并注册用户 LaunchAgent。构建桌面端还需要 Go、macOS 命令行开发工具、pkg-config 和 PortAudio。使用 Homebrew 时可运行 **brew install uv go pkg-config portaudio**。复跑样音测量还需要 FFmpeg。

重新部署时，先安装服务并等待 **/health** 返回 **status=ok**，再构建并按所选路线打开桌面端，最后用仓库样音验证。应用和模型已预置时，可直接检查服务并打开应用。

```bash
UV_BIN="$(command -v uv)" bash services/funasr/install-streaming-launchagent.sh
curl -fsS http://127.0.0.1:18767/health
```

模型位于 **~/Documents/Codex/gamejoypad-asr-streaming/models/paraformer-online-v2.0.4**。下载程序校验模型文件的 SHA-256 并复用已校验的文件。也可以在安装前从已安装的机器复制整套模型目录，再运行安装程序完成校验和注册。服务从本地目录加载权重，预热完成后开始提供健康检查。首次冷启动实测约 100 秒。

构建后可从 Finder 或终端直接打开 GameJoyPad.app，应用默认连接本机流式服务。首次构建会预置固定版本的摇杆和 Markdown 编辑器资源。打包后的应用从包内加载这些资源，本机流式转写只使用回环连接。切换到 Mac96 时，按下节命令显式指定配置。

```bash
./apps/desktop/start.sh --build-app
open "$PWD/apps/desktop/build/GameJoyPad.app"
```

## Mac96 与 SSH 转发

Mac96 的流式服务已安装在 **/Users/shopme/Documents/Codex/gamejoypad-asr-streaming**。它运行独立 LaunchAgent，使用已通过版本校验的 Mac96 Python 环境，并从自己的模型目录读模型。复装已部署的版本，或恢复到另一台同样配置的机器，可从仓库复制以下文件后运行安装程序。

```bash
ssh mac96 'mkdir -p "$HOME/Documents/Codex/gamejoypad-asr-streaming"'
scp services/funasr/{install-streaming-launchagent.sh,streaming_server.py,streaming-model.sh,streaming-requirements.txt} \
  mac96:Documents/Codex/gamejoypad-asr-streaming/
ssh mac96 '
  cd "$HOME/Documents/Codex/gamejoypad-asr-streaming" &&
  bash install-streaming-launchagent.sh "$PWD" "$HOME/Documents/Codex/gamejoypad-asr/.venv/bin/python"
'
ssh mac96 'curl -fsS http://127.0.0.1:18767/health'
ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
  -L 127.0.0.1:18768:127.0.0.1:18767 mac96
```

保持转发终端开着，在另一终端检查转发并启动应用。

```bash
curl -fsS http://127.0.0.1:18768/health
open -n --env "CONFIG_FILE=$PWD/apps/desktop/config.mac96-streaming.json.example" \
  "$PWD/apps/desktop/build/GameJoyPad.app"
```

有名称为 **mac96** 的 SSH 别名和该机器的登录权限即可使用上述命令。如果本机 18768 的健康检查已通过，可以复用现有转发。SSH 转发退出后重新运行转发命令。流式服务和转发都绑定各自机器的回环地址。

如果新服务主机没有现成的 HTTP Python 环境，先在该主机安装 uv 并确保它在 PATH 中。复制同样的四个文件后，在远端部署目录运行 **bash install-streaming-launchagent.sh "$PWD"**。省略第二个参数会创建独立的 Python 3.11 环境。安装和服务管理需要该用户已登录 macOS 图形会话。

## 服务启停与日志

两个主机都使用用户任务 **local.gamejoypad.funasr-streaming**。在服务所在的 Mac 上按需执行以下命令。Mac96 可通过 SSH 执行同样的命令。登录图形会话后 launchd 自动启动该任务。手动停止时，等任务退出、日志出现 **server closed** 后再运行 **bootstrap**。

```bash
domain="gui/$(id -u)"
label=local.gamejoypad.funasr-streaming
launchctl print "$domain/$label"
launchctl kickstart -k "$domain/$label"  # 重启
launchctl bootout "$domain/$label"      # 停止
launchctl bootstrap "$domain" "$HOME/Library/LaunchAgents/$label.plist"  # 停止后启动
curl -fsS http://127.0.0.1:18767/health
```

健康检查返回 **status=ok**、**mode=online**、**model=paraformer-zh-streaming** 和 **model_revision=v2.0.4**。启动阶段可读 **~/Documents/Codex/gamejoypad-asr-streaming/streaming.log**。桌面打开时会尝试 WebSocket 握手。端口填成 HTTP、流式服务停机、SSH 转发断开都会在窗口中提示。恢复连接后重新按住即可重试。

## WebSocket 协议

服务使用 FunASR Python **AutoModel** 和官方中文 **Paraformer v2.0.4** 在线模型，沿用 FunASR Runtime 的在线消息格式。依赖版本见 [streaming-requirements.txt](../services/funasr/streaming-requirements.txt)。自带的 [streaming_server.py](../services/funasr/streaming_server.py) 在每条连接分配模型缓存，支持短尾帧，并保证松手后有一条终帧。Python 模型推理由单 worker 执行。

- 建立一次录音独有的连接，发文本帧 **{"mode":"online","is_speaking":true,"wav_name":"stream","wav_format":"pcm","audio_fs":16000,"chunk_size":[5,10,5],"chunk_interval":10}**。
- 按采集顺序发二进制的 16 kHz 单声道有符号小端 PCM。标准包 60 ms，1,920 字节。松手时先发送尚未发出的 PCM，最后一包可以短于 60 ms。然后发送文本帧 **{"is_speaking":false}**。
- 返回 JSON 的 **text** 是按序排列的增量，包括终帧可能携带的尾字。**is_final:true** 表示整次录音已经结束，静音时 **text** 允许为空。只有成功读取终帧，桌面端才提交累积的结果。取消会关闭对应连接。
- 手机客户端暂存停录前收到的终帧。提前到达的终帧可通过可选的整数 **through_samples** 声明已识别的 PCM 样本总数。手机正常停录、发送剩余 PCM 和停止标记后，只有声明与整段样本数一致才采用提前到达的终帧。缺少范围或录音继续产生样本时，手机仍等待覆盖整段的停录后终帧。
- 松手后，桌面端在连续 5 秒没有新转写时提示超时。模型仍在返回字幕时继续等待，距离松手最多等待 20 秒。

## 可复现的样音测量

在仓库根目录执行。等健康检查成功后，每条路线运行一轮预热和五轮测量。测试通过桌面正式 Go 客户端，把仓库中文 WAV 按实时速度送到所选端点。

```bash
sample="$PWD/apps/prototype-preview/archive/gamejoypad-preview/sample.wav"
pcm_dir=$(mktemp -d)
ffmpeg -v error -i "$sample" -f s16le -ac 1 -ar 16000 "$pcm_dir/sample.pcm"
for port in 18767 18768; do
  (cd apps/desktop &&
    GAMEJOYPAD_TEST_PCM="$pcm_dir/sample.pcm" GAMEJOYPAD_TEST_STREAM_URL="ws://127.0.0.1:$port" \
      go test -count=1 -run '^TestRealOnlineStream$' -v ./service)
done
```

2026 年 12 月 1 日测得以下时延，单位为毫秒。首字从开始送入真实速度音频到客户端收到非空字幕计算。终稿从音频流关闭到客户端收到并拼合终帧计算。每轮都在发出结束帧前收到非空结果，终稿完整包含「你好今天我们测试中文语音识别」。

| 轮次 | 本机首字 | 本机终稿 | Mac96 首字 | Mac96 终稿 |
| --- | ---: | ---: | ---: | ---: |
| 预热 | 1340 | 905 | 1410 | 1110 |
| 1 | 1161 | 736 | 1220 | 1504 |
| 2 | 1179 | 801 | 1297 | 1143 |
| 3 | 1275 | 1625 | 1239 | 1053 |
| 4 | 1509 | 976 | 1291 | 1109 |
| 5 | 1141 | 796 | 1312 | 999 |

两条路线的五轮首字和终稿均在 2 秒内。Mac96 的现有 HTTP 路线另外用同一 WAV 回归，返回相同的完整文字。

原生 WebView 验收用 WAV 替换麦克风输入，触发正式摇杆处理函数，并读取编辑器实际写入内容。两条路线均通过按住显示字幕、按住时保持原稿、松手一次写入、向左生成二级标题、向上取消、静音不新增内容、松手 30 ms 后再次按住、重复录同一句仍按两条独立录音写入。本机另通过了连接离线、录音中断线、恢复后重新录音，断线时没有提交半段文稿。Go 测试逐字节校验尾部 PCM 先于结束帧发送，也校验 HTTP 端口无法通过 WebSocket 健康检查。

快速连录的原生 WebView 测试中，本机首条字幕在 1.88 秒显示，首次松手到写入经历 4.48 秒。该轮上一段在单一推理 worker 中仍有音频待处理，且下一段已经开始。Mac96 相同操作分别为 1.55 秒和 1.09 秒。常规五轮数据见上表。

本机验收原始日志保存在 **~/Documents/Codex/gamejoypad-asr-streaming/verification/2026-12-01/**，含两条路线的客户端测量和 WebView 记录。

2026 年 12 月 2 日，关闭 Mac96 流式 SSH 转发、阻止 WebView 外部网络请求，使用包内资源和本机真实模型重复了原生样音验收。快速连录的首条字幕为 1.60 秒，首次松手到写入为 2.20 秒。该次日志见 **~/Documents/Codex/gamejoypad-asr-streaming/verification/2026-12-02/webview-local-offline.log**。另已验证本机 LaunchAgent 停止后重新加载，Mac96 LaunchAgent 重启后恢复健康。

## 真人麦克风验收

用打包的 GameJoyPad.app 启动并允许麦克风权限。连续两次按住摇杆，各说一句不同的中文。在第一句时观察实时字幕和松手写入，松手后立即开始第二句。分别向左、向上拖动松手，确认写入标题和取消语音。再录一段静音，确认文稿没有新增内容。现场真人麦克风、系统权限提示和硬件音频时延待验收。
