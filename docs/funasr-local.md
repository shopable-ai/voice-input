# 单机安装与整段转写

在一台 Apple Silicon Mac 上运行 FunASR HTTP 和 GameJoyPad。识别运行在本机 `127.0.0.1:8765`，无需 Mac96 或 SSH，现有的 `18765` SSH 转发也可继续使用。本指南使用中文 Paraformer 整段识别，松手后出字。以下命令从仓库根目录执行。

## 首次安装依赖和中文模型

本机需要 uv、Go、macOS 编译工具、`pkg-config` 和 PortAudio。使用 Homebrew 时可运行 `brew install uv go pkg-config portaudio`。首次需要联网安装依赖和下载约 848 MB 的模型，并为下载和虚拟环境预留磁盘空间。虚拟环境和模型存放在用户目录。

```sh
asr_home="$HOME/Library/Application Support/GameJoyPad-ASR"
mkdir -p "$asr_home/models/zh-cn"
uv venv --python 3.11 "$asr_home/.venv"
uv pip install --python "$asr_home/.venv/bin/python" \
  -r services/funasr/requirements.txt \
  'funasr==1.4.29' 'torch==2.15.0' 'torchaudio==2.11.1' \
  'modelscope==1.40.3' 'numpy==2.4.6'
```

从 ModelScope 下载与 Mac96 对应的模型文件。下面的校验值已与 Mac96 上运行的权重文件核对。

```sh
(
  set -e
  cd "$asr_home/models/zh-cn"
  repo='https://modelscope.cn/api/v1/models/iic/speech_paraformer-large_asr_nat-zh-cn-16k-common-vocab8404-pytorch/repo'
  for file in am.mvn config.yaml configuration.json model.pt seg_dict tokens.json; do
    if [ ! -s "$file" ]; then
      curl -fL --retry 3 -o "$file.part" "$repo?Revision=v2.0.4&FilePath=$file"
      mv "$file.part" "$file"
    fi
  done
  echo '5bba782a5e9196166233b9ab12ba04cadff9ef9212b4ff6153ed9290ff679025  model.pt' | shasum -a 256 -c -
)
```

如果已有 Mac96 的 `models/zh-cn` 备份，可直接复制上述六个文件到本机的同名目录并核对权重校验值。

## 日常启动和自检

在一个终端启动服务。用 Ctrl+C 停止。

```sh
asr_home="$HOME/Library/Application Support/GameJoyPad-ASR"
OMP_NUM_THREADS=4 OPENBLAS_NUM_THREADS=4 \
  "$asr_home/.venv/bin/python" -u services/funasr/server.py \
  --host 127.0.0.1 --port 8765 --model-dir "$asr_home/models" --langs zh
```

等终端显示中文模型加载成功，在另一个终端检查服务和样音。健康检查应返回 `status=ok` 且 `models` 包含 `zh`，样音结果应为「你好今天我们测试中文语音识别」。如果健康检查失败，先检查服务终端的模型加载日志。若提示端口已占用，可用 `lsof -nP -iTCP:8765 -sTCP:LISTEN` 查看占用进程。

```sh
curl -fsS --max-time 5 http://127.0.0.1:8765/health
curl -fsS --max-time 35 -F lang=zh \
  -F 'audio=@apps/prototype-preview/archive/gamejoypad-preview/sample.wav;type=audio/wav' \
  http://127.0.0.1:8765/recognize
```

## 打开 GameJoyPad

构建 macOS 应用并传入本机服务地址。日志中应显示使用 `http://127.0.0.1:8765` 且服务健康检查通过。随后按住摇杆说中文，松手检查文稿。桌面编辑器和摇杆的 WebView 资源目前仍从 jsDelivr 加载，完全断网时需要提前准备这些资源。

```sh
./apps/desktop/start.sh --build-app
desktop_dir="$PWD/apps/desktop"
open -n --env "CONFIG_FILE=$desktop_dir/config.mac96.json.example" \
  --env 'FUNASR_SERVICE_URL=http://127.0.0.1:8765' \
  --stderr "$desktop_dir/build/gamejoypad-local.log" \
  "$desktop_dir/build/GameJoyPad.app"
tail -n 20 "$desktop_dir/build/gamejoypad-local.log"
```
