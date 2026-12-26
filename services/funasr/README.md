# FunASR Python HTTP service

The [Mac96 Demo runbook](../../docs/mac96-demo.md) describes the existing Mac96 deployment, including its launchd job and SSH port forward. The [single-Mac setup](../../docs/funasr-local.md) includes dependency installation, the exact Chinese model, and an audio smoke test.

`server.py` provides `/health`, `/recognize`, and `/recognize_stream`. `requirements.txt` declares the Python dependencies and `test_service.py` is the existing health probe. Run commands from this directory with the dependencies already available and the models provisioned separately.

```sh
python3 server.py --host 127.0.0.1 --port 8765 --model-dir /path/to/models --langs zh en
```

From another terminal, check the running instance with `python3 test_service.py http://127.0.0.1:8765`.

For managed local HTTP, configure the desktop app with a model directory and select its local HTTP mode. It resolves this source directory in the checkout and `python-service/` beside the executable in a full release bundle.

The desktop WebSocket client connects to a separate FunASR Runtime service. The HTTP server described here handles file uploads.

For Huajiuxu route 08, see [内网 FunASR 二遍识别与本机测试夹具](two-pass.zh-CN.md). It runs on a separate loopback port and leaves the existing HTTP and online services unchanged.
