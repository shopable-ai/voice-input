# 路线 13 · Qwen-Audio Realtime 双结果对照

仅用于[路线 13](../../docs/research/voice-input/voice-input-architecture-evaluation.zh-CN.md#13–17-一次音频生成文本组合成文和跨厂商对照)的命令行实验。每个获准 WAV 独占一个新会话，一次提交后分别取输入 ASR 原稿与生成正文。程序只向标准输出打印 JSON 行，无监听端口、生产设置、手机入口或电脑写入逻辑。

## 本地检查

在仓库根目录使用 Python 3.11 及以上。单测使用内存事件、临时构造的 PCM 字节和 WAV，不建连。默认命令只检查显式列出的文件，不读密钥。

```sh
python3 -B -m unittest discover -s services/qwen-realtime -v
samples=/path/to/approved-synthetic-wav
python3 -B services/qwen-realtime/probe.py "$samples"/{mandarin,english,mixed,silence}.wav
```

示例使用 zsh 或 bash 的花括号展开，与讯飞探针使用相同文件名，也可明确列出其他 WAV。文件名去掉扩展名后须互异，只用于本地标识。整批先检查 16 kHz、单声道、PCM16、非空、最长 65 秒及样本数，任一不符则整批不发。建议沿用讯飞每段 10 秒以内的同一批样音，至少一段带短尾包。

## 仅供明确获准后联网

以下命令会发送列出的全部音频并可能产生费用。使用已有的 `websockets==17.4` 环境，按实际授权只选 `beijing` 或 `singapore`。两个开关必须同时给出。程序在交互终端隐藏输入本次地域的 DashScope API Key，不加载环境文件或保存密钥。固定官方地址，禁用代理、重定向与自动重试。

```sh
python3 -B services/qwen-realtime/probe.py --send-approved --region beijing \
  "$samples"/{mandarin,english,mixed,silence}.wav
```

- 固定 `qwen-audio-3.1-realtime-flash`，显式请求 `input_audio_transcription: {}`、手动轮次、纯文本、关闭搜索。先核对会话回执，再每 40 ms 发送 1280 字节 PCM，末包按原长发送。收齐提交回执后仅发一次纯文本 `response.create`。不会将文件名、原稿或历史另发给模型。
- 按 `input_audio_buffer.committed.item_id` 校验独立转写的 `item_id` 和助手消息的 `previous_item_id`。助手消息 ID 必须对应同一响应的唯一输出。两个结果可先后任意到达。仅接受 `completed` 的 ASR 及成功的 `response.done`，已收到的各层完成文本必须一致。
- 每个成功样本一行。用 `case` 对齐样本，分别读 `asr.text` 和 `generated_text`。前者保留独立转写，后者仍须人工检查答话、改写事实、姓名与数字。可选的 `asr_model` 和 `usage` 来自服务回执，用量缺失时不能推算实际账单。输出含样本文字，按获准范围处理。
- `previews` 用转写事件的 `text + stash` 生成可修订的整段快照并去重。与 `asr` 终稿均使用手机的 `online/snapshot` 结构，两个终态都通过后一次返回。终稿 `through_samples` 是本地核对的已发送样本数，云端提交回执没有逐样本覆盖证明。另记 `input_samples` 和 `tail_bytes`。
- `first_preview_ms` 从回放开始计时，无字幕为 null。`preview_before_stop` 单独记录提交前是否有字幕。`stop_to_asr_ms` 和 `stop_to_response_ms` 从发起提交计时，均为命令行观察值。真实手动模式能否提供录中字幕、独立转写和关联字段仍待实测。
- 断线、超时、回执缺失或不匹配、空文本以及全零静音产生文本均不给出双结果，只记录 `error` 并继续下一样本。静音是负对照，可能使整批返回 1，须单独看原因。Ctrl+C 终止本批，当前未完成项不输出。已发送的音频无法撤回。退出码 0 表示本地预检通过或全批取得双结果，1 表示有样本无有效双结果，2 表示参数或准备失败，130 表示用户中断。

协议依据见百炼[连接说明](https://help.aliyun.com/zh/model-studio/qwen-audio-realtime-websocket-api)、[客户端事件](https://help.aliyun.com/zh/model-studio/fun-audiochat-client-events)和[服务端事件](https://help.aliyun.com/zh/model-studio/qwen-audio-realtime-server-events)。
