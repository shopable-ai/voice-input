# 07 豆包流式 ASR 2.0 二遍网关

按[架构评估 07](../../docs/research/voice-input/voice-input-architecture-evaluation.zh-CN.md)实现。每个手机 WebSocket 对应一次录音、一个上游任务。普通启动测试走本机模拟上游，网关和二进制编解码与云入口共用。夹具返回固定台词，只能验证协议、字幕修订和结束条件。

## 本机启动与 EGO 转接

从仓库根目录运行。以下命令使用已缓存的 Python 3.13 和 `websockets==17.4`，只在磁盘临时目录安装。缓存缺失时命令会失败。已有同版依赖的 Python 3.11+ 可直接执行最后两条 Python 命令。

~~~sh
work=$(mktemp -d /private/tmp/voice-07.XXXXXXXX)
export TMPDIR="$work"
uv --offline --no-config venv --python 3.13 "$work/venv"
py="$work/venv/bin/python"
uv --offline --no-config pip install --link-mode=copy --python "$py" -r services/doubao-asr/requirements.txt
(cd services/doubao-asr && "$py" -B -m unittest -v)
"$py" -B services/doubao-asr/fixture.py --port 18777 --allow-origin http://127.0.0.1:18672
~~~

看到 `Doubao 07 offline fixture ws://127.0.0.1:18777/asr` 即可连接。进程同时在随机回环端口启动模拟上游，未读取云端密钥，无代理、外部地址参数或云端回退。用 Ctrl+C 停止两个监听。可重复传 `--allow-origin` 加入实际测试网页的精确 Origin。浏览器默认不放行，原生客户端允许无 Origin。

在另一终端从仓库根目录复跑手机流式代码。该脚本使用 Node 22.22.3 直接加载 [streamingAsr.ts](../../apps/voice-input-mobile/src/streamingAsr.ts)，仅向回环地址送合成的全零 PCM。它先确认 `/health` 的 `status` 为 `fixture`，再跑一笔字幕后取消和一笔正常停录。后者发送 10 个 1920 字节帧和 14 字节短尾，预期 `stopped` 和 `framesSent` 均为 9607，终稿修订号为 3。

~~~sh
node --experimental-strip-types services/doubao-asr/smoke.mjs 18777
~~~

EGO 正式入口验收由主线程执行。仅在隔离测试上下文中，把该笔 ASR 的 WebSocket 构造目标转到 `ws://127.0.0.1:18777/asr`。现有 [asrRoute.ts](../../apps/voice-input-mobile/src/asrRoute.ts) 的明文调试地址只允许 `ws://127.0.0.1:18767/`。保留原服务、应用设置和授权，勿把夹具当作真实识别地址保存。用合成 PCM 持续输入至少 0.6 秒，观察两次字幕后再停止。夹具不分析音频，静音也可触发固定台词。

| 场景 | 预期 |
| --- | --- |
| 默认 `--scenario normal` | 首包显示「豆包留式」，第二包累计 400 ms 音频后整段改为「豆包流式。」。即使此时分句确定也不能写入。正常停止后仅一次「豆包流式。二遍识别完成。」 |
| 录音中取消，或停止后等待时取消 | 客户端关闭本段连接，上游关闭，零投递 |
| `--scenario empty` | 上游返回空终稿，丢弃先前字幕，零投递 |
| `--scenario early` | 首个非尾音频包触发提前终态，网关拒绝。录音过短时直接断开，零终稿 |
| `--scenario short` | 最后包的时长少 20 ms，零终稿 |
| `--scenario error` 或 `--scenario timeout` | 上游错误帧或尾包后无回包，零终稿。网关尾包等待上限 7 秒 |

## 接口和结束条件

- 仅监听 `127.0.0.1`。`GET /health` 返回启动模式和开关。`WS /asr` 首条为 `{"mode":"online","wav_name":"attempt-07","is_speaking":true,"wav_format":"pcm","audio_fs":16000,"chunk_size":[5,10,5],"chunk_interval":10,"text_mode":"snapshot"}`。接着每帧 2 至 1920 个偶数字节的单声道 PCM16LE，最多 65 秒。正常停录先发剩余 PCM，再发一次 `{"is_speaking":false}`。取消直接断开。
- 首个有效 PCM 到达才会建立上游连接。零音频正常停止时本地返回空文本和零样本。收到上游配置应答才发音频，每 200 ms 发送 6400 字节，保留最多一包作为最后包。使用 gzip、无客户端序号，首包 `11 10 11 00`，音频 `11 20 01 00`，最后音频 `11 22 01 00`。不补零、不重复尾包。`enable_nonstream=true`，`result_type=full`，`show_utterances=true`。`enable_ddc` 默认关闭，`--enable-ddc` 单独开启。模拟上游不模拟整理效果。
- 手机接收 `mode`、原 `wav_name`、`text_mode:"snapshot"`、完整 `text` 和 `is_final`。相同字幕去重。未协商快照的旧客户端只收到一次完整终稿。`definite` 仅表示分句状态。仅在停录、全部 PCM 已发送、上游返回最后结果并通过检查后发送 `is_final:true` 和 `through_samples`。上游明确返回空文本时保留空结果，缺失终稿文本、错误、断流或超时均不采用字幕兜底。
- `through_samples` 来自实际送入上游的 PCM 字节数除以 2，必须与下游输入匹配。上游若给出 `audio_info.duration`，仅允许对应样本时长的向下或向上取整毫秒。未返回时长时只能证明网关已送完且收到协议终态。这个字段无法证明模型听清了最后一个字。
- 服务端支持无序号和带序号的 JSON 原包或 gzip 包，接受 `result` 对象或单元素数组。按官方标志位表，`0x92` 是无序号终态，`0x93` 要求负序号，带序号的绝对值须递增。官方流程示意里也出现过 `0x93` 搭配正序号的写法。本实现保守拒绝符号矛盾、回退序号和带未确定分句的终态。实际部署的回包形态、时长取整及尾延迟仍须用获准样本验证。

## 云端入口和范围

协议依据为火山引擎的[流式语音识别 API](https://docs.volcengine.com/docs/doubao-voice/large-model-streaming-automatic-speech-recognition-api-1?lang=zh)和[接入必读](https://docs.volcengine.com/docs/doubao-voice/access-must-read-1-1?lang=zh)。使用优化双向地址 `wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async`、小时资源 `volc.seedasr.sauc.duration`、新控制台 `X-Api-Key`、固定的 `X-Api-Sequence: -1` 及每段独立的 `X-Api-Request-Id` 和 `X-Api-Connect-Id`。不会把手机的 `wav_name` 作为上游身份。

`gateway.py` 缺少显式 `--cloud` 会退出。仅限确认开通资源、获准外发语音且有访问控制的服务主机，通过进程环境注入 `DOUBAO_ASR_API_KEY` 后运行 `python -B services/doubao-asr/gateway.py --cloud --port 18787`。此模式会发送音频并可能计费。无凭据文件读取、重定向、自动重试或跨服务回退。取消无法撤回已送出的音频。`status=configured` 仅表示配置已载入。部署需独立受限 WSS 代理和客户端授权，Origin 白名单不能代替访问控制。离线测试未调用云服务，未验收凭据、额度、实际识别效果、EGO UI、真机或电脑写入。
