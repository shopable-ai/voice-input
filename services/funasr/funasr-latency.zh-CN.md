# 01 流式识别与 18 个人词库的 S7 回归

用于定位松手或点停后 8 秒内没有唯一整段结果的情况。只在本机使用已安装的 [01 流式服务](streaming_server.py)、本地 Paraformer v2.0.4 权重和 [S7 合成普通话](../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/samples/S7.wav)。[实测记录和原图](../../apps/voice-input-mobile/evidence/funasr-latency-2026-12-24/acceptance.zh-CN.md)保留了超时和成功两类样本。

## 离线准备

从仓库根目录执行。Python 环境需已安装 [流式依赖](streaming-requirements.txt)。先检查服务、Web、Metro 用到的回环端口，若有占用则改用空闲端口。以下命令不会安装权重或操作常驻服务。

~~~sh
base="$HOME/Documents/Codex/gamejoypad-asr-streaming"
py="$base/.venv/bin/python"
model="$base/models/paraformer-online-v2.0.4"
export TMPDIR="$(mktemp -d /private/tmp/funasr-latency.XXXXXXXX)"
run="$(mktemp -d "$HOME/Documents/Codex/funasr-latency.XXXXXXXX")"
lsof -nP -iTCP:19180-19189 -sTCP:LISTEN
awk 'length($1)==64 {print $1"  "$2}' services/funasr/streaming-model.sh | (cd "$model" && shasum -a 256 -c)
"$py" -B services/funasr/funasr-latency-test.py -v
~~~

六项权重文件校验应全部显示 OK。最后一行运行五项真实 WebSocket 和受控模型测试，无需加载权重。其中一项将推理停在首块，让后续音频和停止帧留在接收缓冲区，确认服务看见连接关闭后不会继续提交旧块，再从新连接验证短尾和独立缓存。

## 按相同节奏测量

~~~sh
"$py" -B services/funasr/funasr-latency.py --model-dir "$model" --port 19180 \
  --threads 3 1 --rounds 3 --output "$run/pcm"
~~~

[脚本](funasr-latency.py)每种线程数独立起一个服务进程，串行执行，使用原有的单个推理 worker。各进程固定 OMP_NUM_THREADS、VECLIB_MAXIMUM_THREADS、OPENBLAS_NUM_THREADS、MKL_NUM_THREADS 为 1，HF_HUB_OFFLINE、MODELSCOPE_OFFLINE、TRANSFORMERS_OFFLINE 为 1。通过服务的 cpu_threads 参数控制 FunASR ncpu，用推理线程中的 torch.get_num_threads() 核对。PyTorch 算子内部并行度和服务同时处理的连接数是不同指标。

首段是静音预热后的首次有声输入。每轮在 60 ms 边界发送一包 PCM16，末包按实际长度发送，发送期间并行收增量。三次原样音之后，额外一次在末尾补零至 171348 字节，单列长度对照。直连要求 8 秒内只有一个终帧，按顺序拼合为「请把马克当文档放到首页」。超时仍判失败并关闭连接。等服务退出这次处理再开始下一段，避免把上一段的积压算入下次结果。若某次未通过，整条命令返回非零，仍保留数据。重跑须换新输出目录。

## 正式 Web 入口

独立终端从仓库根目录执行，结束时用 Ctrl+C 关闭本轮 Web 和 Metro。

~~~sh
cd apps/voice-input-mobile
TMPDIR="$(mktemp -d /private/tmp/funasr-latency-web.XXXXXXXX)" \
  EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 CI=1 node scripts/web.cjs 19186 19187
~~~

在第一个终端继续。使用已安装的 Playwright，若全局模块目录不同则按实际路径设置 NODE_PATH。本次 Node 22 和 Playwright 不在同一安装目录。

~~~sh
export NODE_PATH="$HOME/.nvm/versions/node/v24.14.0/lib/node_modules"
export VOICE_BROWSER_EXECUTABLE='/Applications/ego lite.app/Contents/MacOS/ego lite'
export VOICE_WEB_ORIGIN=http://127.0.0.1:19186
node -p 'require("playwright/package.json").version'
VOICE_LATENCY_SMOKE=1 "$py" -B services/funasr/funasr-latency.py --model-dir "$model" \
  --threads 3 --ego --output "$run/three"
"$py" -B services/funasr/funasr-latency.py --model-dir "$model" \
  --threads 1 --ego --output "$run/full"
(cd apps/voice-input-mobile && node --experimental-strip-types tests/streaming-asr.test.cjs && \
  node tests/pcm-worklet.test.cjs && node tests/direct-voice.test.cjs)
~~~

[浏览器脚本](../../apps/voice-input-mobile/tests/funasr-latency.acceptance.cjs)在隔离 EGO 进程中通过设置填写地址并授权，将专用测试地址映射到本机回环。输入经 Web Audio、正式录音和流式处理，配对状态和电脑接收器由浏览器夹具提供。首段沿用旧脚本等待样音结束且出现首字幕再截图停录。其余正常段在录中截图，样音结束后不等字幕。精简模式覆盖原样点停的两种时机和词库松手。完整模式增加超时、恢复、受控修订和取消、断流、丢终帧、两种词库停录、独立换行、撤销和焦点变化。受控故障在浏览器传输边界注入。出现真实超时始终判失败。

## 读数与配置边界

- 每个目录的 results.json 含服务源码摘要、输入摘要、进程启动和就绪时间，startup.json 含版本、环境与预热块。服务的逐段 service.jsonl 与直连 cases 或 Web 的 ego.json 按 id 对齐。时间戳为同机 Unix 毫秒，单块用单调钟另计耗时。load 为系统 1、5、15 分钟平均负载。
- 将 stopConsumed 减去客户端 stop 可得停止标记在业务协程被读到之前的等待，内含前序推理。chunks 中 start 减 queued 是执行器等待，elapsedMs 是该块推理墙钟时间，processCpuMs 是进程 CPU 时间。maxLoopLagMs 记录每 50 ms 检查一次的事件循环最大迟滞。sends 只记成功发送。没有读停或没有发终态时保留缺项。
- Web 的 release 为测试请求点击或发出触摸结束的时刻，stop 是发送停止帧，stopToFinalMs 计到浏览器看到终帧。应用自身的 releaseToFinalMs 见 appTiming。observedMs 计到接收器完成字段读回并交出回执，须同时查看回执状态。feedbackAt 是测试见到界面反馈的时间。withheld 表示该帧被测试拦下，不能当成应用已收到。
- 在本机高负载下可先用上述单线程配置做隔离复测。它仍可能超时。没有更改启动代理、常驻服务、默认线程数或应用时限。服务确认连接失效后放弃余下缓冲区，已开始的计算仍可能占用 worker，连接尚可用时也仍可能落后实时速度。
