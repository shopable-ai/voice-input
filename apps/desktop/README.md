# GameJoyPad Desktop

The Go WebView app contains the desktop joystick, Markdown editor, voice popup, and speech recognition clients. The macOS shortcut helper source is in [AiPromptHelper](AiPromptHelper/).

## Build and run

From the repository root on macOS or Linux, use the same foreground entry point for building and running. The build uses Go with CGO and PortAudio and needs the platform WebView development libraries.

```sh
./apps/desktop/start.sh --build-only
./apps/desktop/start.sh
./apps/desktop/start.sh --hotkey
```

The launcher builds `apps/desktop/build/funasr-demo` and runs it from `apps/desktop`, where the HTML assets live. Quit the window or stop the foreground process to exit. Use `--hotkey` with a configured, reachable recognizer. On Windows, run `build-windows.bat` from `apps/desktop`, then run `funasr-demo.exe` from that directory.

Build the Go package with `go build .` or run it with `go run .` from this directory. `go build main.go` omits `hotkey.go`, which defines `runHotkeyMode`. The legacy Fyne and standalone entry point files remain available in the source tree.

## Recognition configuration

Put a private `config.json` in `apps/desktop` or pass `CONFIG_FILE` to the launcher. The included examples cover local Python HTTP, remote HTTP, and FunASR Runtime WebSocket. Use the same protocol and local forwarded port as your existing SSH tunnel.

| Mode | Example file | Endpoint setup |
| --- | --- | --- |
| Local HTTP | `config.json.http.example` | The app starts the Python backend in [services/funasr](../../services/funasr/). Set `model_dir` or `FUNASR_MODEL_DIR` to your provisioned models. |
| Remote HTTP | `config.json.remote.example` | Set `funasr_service_url` to the remote endpoint or SSH forward and keep `use_remote_service` enabled. |
| WebSocket | `config.json.websocket.example` or `config.json.websocket-remote.example` | Set `funasr_websocket_url` to the existing FunASR Runtime endpoint or SSH forward. |

For example, if the existing HTTP tunnel already listens on local port 8765, launch with the following command. Use the actual local port for your tunnel.

```sh
FUNASR_SERVICE_URL=http://127.0.0.1:8765 FUNASR_USE_REMOTE=true ./apps/desktop/start.sh
```

The command assumes the default HTTP service type. With WebSocket, select the WebSocket JSON example and use `CONFIG_FILE` to pass your edited copy. The launcher leaves the SSH tunnel and remote service lifecycle under your control.

## Release scripts

`build-client.sh` builds client archives. `build-release.sh` and `build-release.bat` also stage the Python backend as `python-service/` next to the executable, the layout supported by existing release bundles. Cross-platform builds require CGO toolchains and native libraries for each target.
