# 百炼语音消息网关 · 05 和 06

对应[架构复评](../../docs/research/voice-input/voice-input-architecture-evaluation.zh-CN.md)的 05 和 06。两者使用同一个 `qwen-audio-3.1-asr-flash-message` 模型。一次连接只处理一段录音。网关不保存音频和文字，不自动重试或换路。

| 方案 | 启动方式 | 入口 | 中间结果 | 去口癖与润色 | 可交给手机流式客户端 |
| --- | --- | --- | --- | --- | --- |
| 05 | 默认 | `/asr` | 开 | 关 | 是，整段快照 |
| 06 | 独立进程加 `--compare-only` | 仅 `/compare` | 开 | 开 | 否，只返回显式比较结果 |

## 本机离线复现

从仓库根目录执行。Python 3.11 及以上，依赖版本与讯飞网关一致。以下命令在 macOS 磁盘临时目录建独立环境，使用本机已有的 Python 3.13 和 uv 缓存。已有等效隔离环境时直接把 `PY` 指向其中的 Python 即可。

~~~sh
cd services/bailian-asr
work=$(mktemp -d /private/tmp/voice-input-bailian.XXXXXXXX)
TMPDIR="$work" uv --offline --no-config venv --python 3.13 "$work/venv"
PY="$work/venv/bin/python"
TMPDIR="$work" uv --offline --no-config pip install --python "$PY" --link-mode copy -r requirements.txt
"$PY" -B -m unittest -v
"$PY" -B fixture.py --check
"$PY" -B fixture.py --check --compare-only
PYTHON="$PY" node --experimental-strip-types --test test_mobile.mjs
~~~

`fixture.py` 不读取云端配置。同一进程用回环 WebSocket 连接实际网关和模拟百炼服务。`--check` 在临时端口发送 1920 字节和 2 字节的全零测试帧，校验响应、961 个样本和唯一完成消息后退出。模拟文字固定，与音频内容无关。Python 测试另外逐字节比对非零帧和短尾包，并覆盖心跳、多句替换、并发隔离、身份错误、提前结束、取消、超时、上游断开和 06 误接入。最后一条是可选的 Node 集成测试，使用 Node 22.22.3 跑过。它直接导入 [streamingAsr.ts](../../apps/voice-input-mobile/src/streamingAsr.ts)，自行启停夹具，无需浏览器或麦克风。

## EGO 开发入口用 05 夹具

同一终端执行以下命令。按实际页面地址传入 Origin，包括协议、主机和端口，末尾无斜线。可重复传 `--allow-origin`。

~~~sh
"$PY" -B fixture.py --port 18767 --allow-origin http://127.0.0.1:8082 --allow-origin http://localhost:8082
~~~

- 仅在使用合成输入、独立测试接收框和隔离状态的 Web 开发环境中使用。开发页通过 `http://127.0.0.1` 或 `http://localhost` 打开时，可沿用 [本地调试入口](../../apps/voice-input-mobile/src/asr.ts) `ws://127.0.0.1:18767/`。夹具同时提供 `/asr`。若该端口有其他进程，保留原进程，可用 `--port 0` 取得临时端口，供测试转发到 `/asr`。现有调试入口只直接识别 18767 的根路径。
- 核对 `GET /health` 返回 `status=fixture`、`plan=05`。模拟服务收到首个 PCM 帧即回「白练」，约 0.5 秒后改为「百炼」。保持录音直到看到修订。此时目标、对照框均无变化。正常松手或点停止后先有「百炼，嗯，实时测试。」的稳定分句快照，约 0.25 秒后才有同文唯一终稿。预期正式直写入口仅投递一次，核对目标全文、对照框和回执。
- 首次字幕后取消，预期终稿和投递均为零。启动命令追加 `--scenario early`、`failed`、`empty`、`unfinished` 或 `timeout` 可分别模拟提前终态、云端拒绝、空句、未稳定分句或缺终态，均无可写终稿。切换场景前用 Ctrl+C 关闭本次夹具。
- 用 `"$PY" -B fixture.py --compare-only` 单独启动 06，默认 `ws://127.0.0.1:18771/compare`。用下节规定的比较请求或直接跑 `--check --compare-only`。期望比较文字「百炼实时测试。」。不得接入直写，也不把它当成同段独立原稿。

这些测试覆盖协议和客户端适配层。按[产品验收约定](../../docs/voice-input-ui-acceptance.md#产品目标)执行的正式 EGO 页面、截图、电脑读回和真机验证仍待集成验收。

## 下游约定

05 的首条文本消息与手机一致。`chunk_size` 和 `chunk_interval` 可省略。

~~~json
{"mode":"online","is_speaking":true,"wav_name":"attempt-1","wav_format":"pcm","audio_fs":16000,"chunk_size":[5,10,5],"chunk_interval":10,"text_mode":"snapshot"}
~~~

随后按采集节奏发送单声道 PCM16 小端二进制帧。单帧 2–1920 字节且必须为偶数，总量至多 65 秒。正常停止先发完短尾帧，再发一次 `{"is_speaking":false}`。取消直接关闭连接。终稿前 `is_final` 一律为 `false`，每次覆盖整段，示例终稿如下。

~~~json
{"mode":"online","wav_name":"attempt-1","text_mode":"snapshot","text":"百炼，嗯，实时测试。","is_final":true,"through_samples":961}
~~~

06 的首条消息须将 `mode` 改为 `compare-06`。两侧均拒绝其他模式或额外润色参数。06 拒绝 `/asr`、`/` 及普通 `online` 握手，不发送 `text` 或 `is_final`。比较客户端按 `event=preview` 覆盖临时文字，按 `event=complete` 读取最终对照。

~~~json
{"mode":"compare-06","wav_name":"attempt-1","direct_write":false,"event":"complete","comparison_text":"百炼实时测试。","through_samples":961}
~~~

## 上游及授权边界

- 每段新建 UUID。收到有效首帧后才连接上游。`run-task` 明确设 `intermediate_result_enabled=true`，`disfluency_removal_enabled` 由进程固定为 05 的 `false` 或 06 的 `true`。其余识别选项沿用服务默认值。等同一任务的 `task-started` 后发二进制 PCM。按 `sentence_id` 覆盖并排序，跳过心跳，分句结束只稳定该句。
- 只有正常停止、完整转发尾帧、已发 `finish-task`、同一任务返回 `task-finished` 且各句连续、稳定、非空，才能完成。`through_samples` 为实际转发字节数除以二，仍需手机核对本段身份和采集总量。它不证明模型识别了每个尾字。上游起始等待 5 秒，结束等待 8 秒，单个客户端音频间隔上限 8 秒。协议错误、断流或超时关闭连接，不回退到临时文字。已发给云端的音频无法撤回。
- `gateway.py` 是真实云服务入口，会外发音频并可能计费。仅在另行取得授权后，在隔离服务主机注入 `BAILIAN_WORKSPACE_ID` 和对应地域的 `DASHSCOPE_API_KEY`。显式传 `--region cn-beijing` 或 `--region ap-southeast-1`，05 默认监听 `127.0.0.1:18770/asr`，06 须另起 `--compare-only` 进程且不发布给手机。`/health` 的 `configured` 仅表示加载了配置。网关只监听回环，浏览器要求准确 Origin，原生无 Origin 也可连接。外部访问另需受信 WSS 和访问控制。勿将密钥放入客户端、命令行、地址或调试日志。

官方资料见[WebSocket 接入](https://help.aliyun.com/zh/model-studio/qwen-asr-message-websocket-api)、[客户端事件](https://help.aliyun.com/zh/model-studio/qwen-asr-message-client-events)和[服务端事件](https://help.aliyun.com/zh/model-studio/qwen-asr-message-server-events)。
