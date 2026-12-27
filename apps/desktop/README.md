# GameJoyPad Desktop

The Go WebView app contains the desktop joystick, Markdown editor, voice popup, and speech recognition clients. The macOS shortcut helper source is in [AiPromptHelper](AiPromptHelper/).

For captions while holding the joystick, follow the [streaming transcription runbook](../../docs/funasr-streaming.md) to start the local service or connect through Mac96. The [Mac96 HTTP runbook](../../docs/mac96-demo.md) covers transcription on release.

## Build and run

From the repository root on macOS or Linux, use the same foreground entry point for building and running. The build uses Go with CGO and PortAudio and needs the platform WebView development libraries.

```sh
./apps/desktop/start.sh --build-only
./apps/desktop/start.sh
./apps/desktop/start.sh --hotkey
```

The launcher builds `apps/desktop/build/funasr-demo` and runs it from `apps/desktop`, where the HTML assets live. Quit the window or stop the foreground process to exit. Use `--hotkey` with a configured, reachable recognizer. On Windows, run `build-windows.bat` from `apps/desktop`, then run `funasr-demo.exe` from that directory.

For macOS microphone acceptance, run `./apps/desktop/start.sh --build-app`. It creates `apps/desktop/build/GameJoyPad.app` with its WebView assets and microphone usage description. Open the app directly to connect to the local streaming service at `ws://127.0.0.1:18767`. Use `open -n --env "CONFIG_FILE=/absolute/path/to/config.json"` with the app path to start a new instance with an explicit configuration.

Build the Go package with `go build .` or run it with `go run .` from this directory. `go build main.go` omits `hotkey.go`, which defines `runHotkeyMode`. The legacy Fyne and standalone entry point files remain available in the source tree.

## 换行手势验收

目标是文稿已有内容时，下拖松手后能直接在新行续写。测试从摇杆中心拖动，在松手后检查光标，再输入第二段文字并核对 Markdown。

| 测试条件 | 通过标准 |
| --- | --- |
| 编辑器已有文字，行尾近拖 50 px | 光标进入下一行，续写与原文分为两段 |
| 行尾远拖 95 px，或连续两次近拖 | 续写前保留一行空白 |
| 光标位于原文中间 | 在光标处断开，光标两侧的原文都保留 |
| 编辑器没有活动光标 | 在文末换行并恢复编辑焦点 |
| 纯前端从中心下拖 8 px | 文稿和续写位置保持正常 |
| HTTP 和流式 WebView 回调返回空转写 | 近、远档仍能换行，下次普通转写保留双换行间距 |

从仓库根目录运行。回归使用可由 Node.js 加载的 Playwright 与预先准备的网页资源，测试期间无需麦克风或转写服务。默认使用 Chromium，可设置 `GAMEJOYPAD_TEST_BROWSER=webkit` 切换到 WebKit。

```sh
bash apps/desktop/provision-web-assets.sh
node apps/desktop/tests/newline-gesture.cjs
```

## Recognition configuration

For foreground launches, put a private `config.json` in `apps/desktop` or pass `CONFIG_FILE` to the launcher. Foreground launches without a configuration use local HTTP. The included examples cover local Python HTTP, remote HTTP, and FunASR Runtime WebSocket. Use the same protocol and local forwarded port as your existing SSH tunnel.

| Mode | Example file | Endpoint setup |
| --- | --- | --- |
| Local HTTP | `config.json.http.example` | The app starts the Python backend in [services/funasr](../../services/funasr/). Set `model_dir` or `FUNASR_MODEL_DIR` to your provisioned models. |
| Remote HTTP | `config.json.remote.example` | Set `funasr_service_url` to the remote endpoint or SSH forward and keep `use_remote_service` enabled. |
| Local streaming | `config.json.websocket-local.example` | Packaged macOS default. Start the local WebSocket service on port 18767. |
| Mac96 streaming | `config.mac96-streaming.json.example` | Forward the Mac96 streaming service to local port 18768. |
| WebSocket | `config.json.websocket.example` or `config.json.websocket-remote.example` | Set `funasr_websocket_url` to the existing FunASR Runtime endpoint or SSH forward. |

For example, if the existing HTTP tunnel already listens on local port 8765, launch with the following command. Use the actual local port for your tunnel.

```sh
FUNASR_SERVICE_URL=http://127.0.0.1:8765 FUNASR_USE_REMOTE=true ./apps/desktop/start.sh
```

The command assumes the default HTTP service type. With WebSocket, select the WebSocket JSON example and use `CONFIG_FILE` to pass your edited copy. The launcher leaves the SSH tunnel and remote service lifecycle under your control.

## 选择录音输入

默认使用系统默认输入。如需指定设备，在仓库根目录运行以下命令。第二条命令只在本机列出可选的 PortAudio 输入名称，输出 JSON 数组后退出，不开录、不启动或请求识别服务。

```sh
./apps/desktop/start.sh --build-only
./apps/desktop/build/funasr-demo -list-audio-inputs
```

在现用的 `apps/desktop/config.json` 或 `CONFIG_FILE` 指向的 JSON 文件中加入 `"audio_input_device": "示例输入"`，保留原识别服务配置。把示例值换成列表中的完整字符串，重启 GameJoyPad。WebSocket 流式、HTTP 整段和快捷键录音使用同一设置。

名称区分大小写并保留空格。列表只包含有输入通道且名称唯一的设备。指定的输入缺失、只有输出通道或与其他输入重名时，录音会报错并停止，不会切换到默认设备。删除该字段或设置为空字符串可恢复系统默认。此设置只选择本应用的输入，不修改系统设置，也不判断声音来自谁或哪种物理来源。

## Release scripts

`build-client.sh` builds client archives. `build-release.sh` and `build-release.bat` also stage the Python backend as `python-service/` next to the executable, the layout supported by existing release bundles. Cross-platform builds require CGO toolchains and native libraries for each target.
