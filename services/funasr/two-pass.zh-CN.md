# 08 内网 FunASR 二遍识别

作为独立实验保留。正式听写按 [P0 要求](../../docs/voice-input-product-requirements.md#p0-实时听写发布要求)停录只收尾已有识别。应用的正式预设与手填校验拒绝已通过部署配置声明的 08 目标。

[方案 08](../../docs/research/voice-input/voice-input-architecture-evaluation.zh-CN.md) 使用独立进程。每次按住对应一条连接。在线 Paraformer 提供录中字幕，停录后离线 Paraformer 对本段全部 PCM 重新识别一次。服务只向该连接回复，没有电脑写入、音频落盘、重发或自动切换服务的逻辑。01 的 `streaming_server.py`、默认端口 `18767` 和启动任务保持原状。

## EGO 联调夹具

从仓库根目录启动。示例复用已有 Python 3.11 环境。夹具只依赖 `websockets==17.4`，不加载 FunASR 和权重。将 `--allow-origin` 换成 EGO 测试页的实际 Origin，包含协议、主机和端口，不带路径或末尾斜杠。可重复指定。

~~~sh
py="$HOME/Documents/Codex/gamejoypad-asr-streaming/.venv/bin/python"
"$py" -B services/funasr/two_pass_server.py --fixture revise \
  --port 18808 --allow-origin http://127.0.0.1:8081
~~~

另开终端检查夹具。Node 22.22 可直接运行下列脚本。它仅连接指定的本机端口，先确认健康检查标明夹具，再使用项目的 [streamingAsr.ts](../../apps/voice-input-mobile/src/streamingAsr.ts) 做一次取消和一次停录。脚本使用合成字节，不访问浏览器或麦克风。

~~~sh
curl --noproxy '*' -fsS http://127.0.0.1:18808/health
node services/funasr/two_pass_smoke.mjs 18808
~~~

- 服务地址为 `ws://127.0.0.1:18808/asr`。浏览器联调需通过主线程的测试路由或受信 WSS 代理转到该地址。现有手机明文回环白名单只覆盖原服务，`--allow-origin` 只控制本服务的握手。不要替换 01 的端口或保存夹具为日常服务。
- `/health` 应返回 `status=ok`、`mode=2pass`、`fixture=true` 和 `scenario=revise`。运行真实模型时为 `fixture=false`。按 Ctrl+C 停止，换场景时替换 `--fixture` 的值再启动。
- EGO 用隔离测试文稿和非静音合成输入，持续按住至少两块 600 ms，再松手或点停止。前两块都应含非零 PCM。快速整段送完随即停止时，服务允许跳过未完成的临时字幕。脚本会等每次字幕后再发下一块，最后单独补 1 个样本，共 19,201 个样本。

| `--fixture` | 停录前 | 停录后预期 |
| --- | --- | --- |
| `revise` | 今天测试语候 → 今天测试语后输入法 | 只收到一次「今天测试语后输入法二遍识别。」。脚本核对修订号 3 和 19,201 个样本 |
| `silence` | 同上 | 空终稿，清除草稿，零写入 |
| `short` | 同上 | 模拟二遍少覆盖一个样本，1011 关闭，零终稿 |
| `fail` | 同上 | 模拟二遍抛错，1011 关闭，零终稿 |

字幕出现时取消应直接关闭连接，后续新录音重建缓存。夹具只检验传输和状态切换。正式入口 UI、目标全文、对照字段和回执由主线程按[验收门禁](../../docs/voice-input-ui-acceptance.md)另测。

## 真实模型

使用已配置 [streaming-requirements.txt](streaming-requirements.txt) 的独立 Python 3.11 环境和两份已获准的本地 v2.0.4 模型目录。在线版和整段版的文件与 SHA-256 分别见 [streaming-model.sh](streaming-model.sh) 和[单机安装说明](../../docs/funasr-local.md)。每份需要 `am.mvn`、`config.yaml`、`configuration.json`、`model.pt`、`seg_dict`、`tokens.json`。启动检查两份权重的摘要及对应模型角色，预热后才监听。目录缺失、权重混用或加载失败会阻止启动。进程不下载模型，夹具必须显式选择。

~~~sh
root="$HOME/Documents/Codex/gamejoypad-asr-streaming"
"$root/.venv/bin/python" -B services/funasr/two_pass_server.py \
  --online-dir "$root/models/paraformer-online-v2.0.4" \
  --offline-dir "$HOME/Library/Application Support/GameJoyPad-ASR/models/zh-cn" \
  --cpu-threads 4 --port 18808
~~~

只监听 `127.0.0.1`。原生客户端可无 Origin。浏览器按前述方式指定 Origin。内网部署需通过独立、已授权并限制访问的 WSS 地址转发 `/asr`，不得公开本机健康检查。健康检查仅说明服务就绪。真实模型的尾字准确率、静音误识、长段内存和停录时延需在有完整模型及许可样音的主机另测。

## 协议与边界

本服务直接调用两个本地 AutoModel，按 [FunASR 二遍协议](https://github.com/modelscope/FunASR/blob/main/runtime/docs/websocket_protocol.md) 区分在线预览和离线修正。保留项目的 `online` 快照协议供独立联调。

1. 在 `/asr` 上发送 `{"mode":"online","is_speaking":true,"wav_name":"attempt","wav_format":"pcm","audio_fs":16000,"chunk_size":[5,10,5],"chunk_interval":10,"text_mode":"snapshot"}`。`wav_name` 每段原样回传。旧客户端未指定 `text_mode` 时只回整段终稿。
2. 顺序发送 16 kHz 单声道 PCM16 小端二进制帧，每帧 2 至 1,920 字节，长度为偶数。每 9,600 个样本可产生整段预览，`is_final=false`，直接覆盖之前的字幕。真实在线模型按增量累积，离线结果可修正任意前文。
3. 发送最后不足 60 ms 的尾包，再发 `{"is_speaking":false}`。客户端在发送前核对采集字节数。可选的停止字段 `through_samples` 必须是与接收量相等的整数。服务不做 VAD 切分，整段 PCM 原样转 float32，二遍只接收这一份数组。仅接受一个成功结果，核对数组样本数与累计接收字节数的一半相等后回复 `is_final=true`、`text_mode=snapshot`、`through_samples` 及整段 `text`。手机再核对停录状态和发送样本数。计数证明输入覆盖范围，尾字识别质量另验。
4. 取消直接关闭连接。停录前断开、二遍期间断开、空录音、异常、超限、二遍等待期间收到多余数据或超时，都不提交预览。协议错误关闭码为 1008，识别失败为 1011，超出并发为 1013。空文本保持为空。若全零 PCM 却识别出文字，按识别失败处理。

每条连接上限 65 秒 PCM、2,048 帧、每消息 8,192 字节、每个快照 100,000 个 UTF-16 码元。起始消息限 5 秒，录中空闲限 8 秒，单次预览和停录后等待各限 7 秒，整条连接限 80 秒。最多两条录音并行，单个推理线程串行使用模型。取消和超时会丢弃未返回的结果。已启动的原生计算仍占用线程直到返回，若计算卡住，后续请求也会超时，需检查并重启这个独立进程。

## 离线测试

在上面的 Python 环境中运行。单元测试另用到 NumPy。测试在临时端口启动本机服务，校验短尾字节顺序、模型隔离、停录与取消竞态、故障、并发和资源上限。无需模型、手机、浏览器或外部服务。

~~~sh
py="$HOME/Documents/Codex/gamejoypad-asr-streaming/.venv/bin/python"
TMPDIR=/private/tmp "$py" -B -m unittest discover -s services/funasr -p 'test_two_pass_server.py' -v
~~~
