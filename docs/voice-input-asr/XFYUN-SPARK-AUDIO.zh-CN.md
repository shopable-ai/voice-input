# Spark-Audio-1.0 录后转写对照

2026 年 12 月 24 日更新。[本地 CLI](../../services/xfyun-spark-audio/spark_audio.py) 每次只处理一段已停录的 WAV，输出供人工核对的生成稿。没有手机入口、监听端口、剪贴板、电脑投递或文稿保存逻辑。生产默认值和 04 网关保持原样。参见[本轮 EGO 原图、读回及本地测试](../../apps/voice-input-mobile/evidence/ego-xfyun-spark-audio-2026-12-24/acceptance.zh-CN.md)。

## 先判断能提供什么

旧对话「对比讯飞语音 SDK 额度」的脱敏结论将 Spark-Audio 归为提交音频后出字。重新核对了讯飞 [Spark-Audio-1.0 API](https://www.xfyun.cn/doc/spark/spark_audio.html) 第 1、3–8 节和[语音听写大模型（中英）V2.0](https://www.xfyun.cn/doc/spark/spark_zh_iat_new.html)。两个产品各有接口与鉴权要求。

| 问题 | 可核对的结论 |
| --- | --- |
| 能否录中显示可修订字幕 | Spark 支持 WebSocket 分片上传。服务端等待 `input_audio_buffer.commit` 才开始推理，没有自动断句。`response.text.delta` 是提交后生成的增量。不能把地址里的 realtime 或增量文本用作录中听写证据。 |
| 有没有独立原稿 | 模型接收音频与指令，支持转写、翻译及音频理解。事件表只列一条生成文本通道，无独立输入 ASR 原稿事件。即使提示词要求逐字转写，仍标记 `original=null`、`generated_text`，不覆盖手机原稿。 |
| 有没有整段终态 | `response.text.done` 给出本轮完整文本，`response.done` 给出本轮状态、输出项和用量。没有逐样本覆盖回执。只能确认这一轮文本完成，无法保证每个字都被识别。 |
| 能否语音合成或自动直写 | 该版本只输出文本。按[路线说明](speech-routes.zh-CN.md)对照 13–15 的独立使用方式，生成稿始终 `direct_write=false`。04 的实时听写和焦点投递继续单独验收。 |

## 读取本机配置

在项目根目录运行以下命令。第一行检查[服务专用私有文件](speech-credentials.zh-CN.md)，第二行把裸令牌交给原生 CLI 做离线检查。换终端后可直接复用。原生 CLI 单独启动时只读环境变量，项目中的 `.env` 不会自动加载。

~~~sh
python3 -B services/speech-config/speech_config.py status xfyun-spark-audio
python3 -B services/speech-config/speech_config.py run xfyun-spark-audio --check-config
~~~

控制台的 Spark-Audio 产品页提供 APIPassword。将该产品的完整值单独保存为 `XFYUN_SPARK_AUDIO_BEARER`。官方鉴权示例称此处的令牌为 APIKEY，程序会添加 Bearer 前缀。`configured_offline` 只证明已读到格式合格的值，不能证明云服务接受该凭据、模型可用或额度足够。

## 2026 年 12 月 24 日首次测试记录

只对 Chrome 已有的 `console.xfyun.cn/services/spark-audio` 页做可见字段白名单核对，没有保存控制台原图、整页文本、凭据或账户标识。服务名为 **Spark-Audio-1.0**，实时用量区当时显示今日使用 **0**、tokens 余量 **5,000,000**、并发上限 **1**、有效期至 **2027-12-23**。计量包含音频输入、文本输入与生成文本。不能把这些数字换算成听写次数，也未核实可付费或超额扣费行为。

服务菜单顶部可见名称与旧记录中的听写应用同名。补查时 Chrome 一度中断，恢复后已核对页面公开端点与下文的官方地址完全一致。未校验相同应用 ID，未切换应用。现有证据不足以确认两个页面共用应用、密钥或套餐。

该页可见 APIPassword 字段和系统默认行。官方文档开头泛列 AppID、APIKey、APISecret，鉴权章节单独要求用 Bearer 请求头，称其为 APIKEY。**控制台字段与有效 Bearer 的对应关系仍待实际验证。** 04 使用签名鉴权，不能直接套用其配置或试拼凭据。

首次测试只核对当时进程的专用环境绑定，结果为 `credential_unavailable`。该结果不代表后续的本机文件状态。实际云识别、耗时、扣量、逐字准确率和模型回执兼容性全部待验。

## 离线复跑

从仓库根目录运行，推荐 Python 3.11 及以上。默认只读 WAV，不读取凭据或联网。S7 是已有的本地测试输入，只用于离线预检。`--check-config` 只查专用变量的存在和格式，缺失时退出 1，不测试云端连通性。

~~~sh
python3 -B services/xfyun-spark-audio/spark_audio.py apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/samples/S7.wav
python3 -B services/xfyun-spark-audio/spark_audio.py --check-config
python3 -B services/xfyun-spark-audio/test_spark_audio.py --fixture
python3 -B -m unittest discover -s services/xfyun-spark-audio -v
~~~

21 项标准库测试直接替换传输层。额外两项在 `127.0.0.1:19172` 绑定本机模拟服务，验证 WebSocket 握手、分片、单次提交与拒绝重定向。缺少 websockets 时这两项跳过。已缓存 uv、Python 3.13 和 websockets 17.4 时可按本轮命令离线运行完整测试。

~~~sh
uv run --offline --python 3.13 --with websockets==17.4 python -B -m unittest discover -s services/xfyun-spark-audio -v
~~~

[浏览器脚本](../../services/xfyun-spark-audio/ego.cjs) 需要可解析 Playwright 的 Node、已安装依赖的正式应用及 EGO lite。脚本检查 19170 和 19171 空闲，自行启动与停止 Expo Web 和隔离浏览器。参数是尚不存在的证据目录。使用全局安装时，NODE_PATH 要指向实际装有 Playwright 的模块目录。

~~~sh
export VOICE_ROUTE_PYTHON="$(command -v python3)"
export VOICE_BROWSER_EXECUTABLE='/Applications/ego lite.app/Contents/MacOS/ego lite'
node services/xfyun-spark-audio/ego.cjs "$(mktemp -d)/spark-check"
~~~

## 只在获准后做一次云端对照

1. 复核该产品仍有足够既有余量、并发空闲，确认仅在已有权益内使用。由受信服务端为单次进程注入 [XFYUN_SPARK_AUDIO_BEARER](../../services/xfyun-spark-audio/.env.example)。只接受该服务已获准的裸凭据，程序添加请求头。不写进参数、配置示例、浏览器或日志，不自动读取环境文件。
2. 选一段明确获准发往此产品的无个人内容合成 WAV。旧四段样音、S7 和其他服务的授权都不自动沿用。输入为单声道、16 kHz、PCM16 RIFF WAV。为缩小试用范围，本工具限一段 10 秒以内、文件最多 385,536 字节。空文件、全零 PCM、长度不符、重复数据块或半个样本都拒绝。全零检查不能排除噪声或近静音。
3. 使用含 websockets 17.4 的 Python 3.11+ 环境，先预检。下面第二行会外发音频并可能产生费用。`SPARK_REMAINING_TOKENS` 是刚核实的正整数余额，供本地拦截未知或零额度，不能向云端预留额度或限制计费。实际用量以该服务的回执和账单为准。

~~~sh
python3 -B services/xfyun-spark-audio/spark_audio.py "$APPROVED_WAV"
python3 -B services/xfyun-spark-audio/spark_audio.py "$APPROVED_WAV" --allow-upload --remaining-tokens "$SPARK_REMAINING_TOKENS"
~~~

固定官方端点 `wss://tokens.xf-yun.com/omni/v1/realtime`，每段新建会话，核对 `session.created` 的模型为 `spark-audio` 和格式为 `raw`。只发 PCM 和首帧固定转写指令，去掉文件头与元数据。每片 32,000 字节，片间等待约 40 毫秒，末片按实际长度发出，随后仅提交一次。禁用代理、重定向和自动重试。建连超时 5 秒，整个对照任务设 30 秒超时。

只有非空完整文本、已收到的增量与完整文本一致、各事件响应及消息 ID 一致、单个输出项和本轮状态均为 completed 时才返回 `review_only`。这是本地保守校验，文档各节示例使用不同 ID，实际同一轮的关联仍需核实。人工核对改口、否定、数字、尾字和是否擅自回答。`samples` 为本机 PCM 样本数，`commit_to_done_ms` 从提交起算，`usage` 只列已知的计数项，缺失时返回 null。

成功输出含获准样本文字，请保护终端。失败不输出部分稿、上游消息、请求头或文件名。`auth_or_rate_limit` 同时可能是鉴权或流控失败，不能据此判定余额为零。拒绝或失败退出 1，用户中断退出 130。已发送的数据无法撤回，失败仍可能计量。
