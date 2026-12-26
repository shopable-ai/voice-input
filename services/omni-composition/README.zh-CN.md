# 14、15 显式整理成文

对应[架构复评的 14、15](../../docs/research/voice-input/voice-input-architecture-evaluation.zh-CN.md#1317-一次音频生成文本组合成文和跨厂商对照)。只处理已正常停录且获准用于本次试验的一段 WAV。Python 3 标准库即可运行。工具只在标准输出给出一份 JSON，不启动服务、不保存文件、不更新文稿，也没有电脑投递、剪贴板或手机入口。

| 方案 | 输入 | 获准请求成功后的结果 |
| --- | --- | --- |
| 14 | 一段 WAV | `draft` 是 Omni 整理稿，没有独立原稿 |
| 15 | 同一段 WAV 和本地 ASR 记录 | `original` 完整保留独立终稿，另列 `draft` 和 `changed_fields` 供人工核对 |

## 先离线检查

以下命令从仓库根目录运行。省略 `--allow-upload` 时只读输入，不读取云凭据、不联网。校验成功返回 `status=validated_offline`、路线、采样数和 `direct_write=false`，不打印正文。

~~~sh
python3 -B services/omni-composition/compose.py /path/to/approved.wav
python3 -B services/omni-composition/compose.py /path/to/approved.wav --asr-final /path/to/stopped.json
~~~

输入采用 RIFF WAV、单声道、16 kHz、小端 PCM16，最长 65 秒，文件最多 2,145,536 字节。拒绝空文件、全零 PCM、截断、半个样本和重复数据块。这里只能排除数字静音，无法判断噪声中是否有有效口述。

## 15 的同段证据

沿用[手机流式客户端](../../apps/voice-input-mobile/src/streamingAsr.ts)和[网关](../xfyun-iat-v2/gateway.py)的整段快照。把本次开录的 `wav_name`、原始流式 PCM 的 SHA-256 小写十六进制摘要，以及按实际先后记录的控制帧与回包放进本地 JSON。摘要覆盖顺序拼接的全部 PCM，含短尾，不含 WAV 头。必须从独立记录取得这些信息，摘要只检查两份音频是否一致，无法证明记录的来源或授权。不得把生成稿补作原稿。

以下示例对应单测里 961 个样本的字节夹具。记录可省略预览，至少保留发出的正常停录帧和其后唯一的最终快照。预览整段替换，不拼接。终帧须位于末尾，段 ID 一致，`through_samples` 严格等于 WAV 样本数。取消、错误、缺失终帧、摘要不符等情况都会在云请求前退出，不会降级到 14。只有原稿字符串或只有 `framesSent` 的记录无法证明这些条件。

~~~json
{
  "wav_name": "local-utterance",
  "pcm_sha256": "08bef05d4233d297a4c4b1084ffeaa29f7b46e7a756eb032599a840385746bb0",
  "protect": ["测试甲"],
  "events": [
    {"mode":"online","wav_name":"local-utterance","text_mode":"snapshot","text":"旧字幕","is_final":false},
    {"is_speaking":false},
    {"mode":"online","wav_name":"local-utterance","text_mode":"snapshot","text":"测试甲说“不能交付”。保留 v2 和 12 元。","is_final":true,"through_samples":961}
  ]
}
~~~

ASR 记录限 1,000,000 字节，每个快照最多 100,000 个 UTF-16 码元。本地按顺序比较数字、常见否定词、引文、英文术语与代码片段。可选 `protect` 最多列 64 个原稿中存在的人名或其他字面量，按出现次数比较。差异只作提示，空数组也需核对姓名、金额、改口、引文、否定、尾字、语义和是否出现答话或补写。原稿和整理稿都可能有错。

## 仅在单段授权后试用云端

**以下每条命令会向指定地域提交整段音频，可能产生费用。只执行获准的那一条。** 预览阶段的授权不自动延伸到 Omni。若预览已使用另一云服务，需另行核对二次外发与两阶段费用。由受信环境向本次进程注入对应地域的 `DASHSCOPE_WORKSPACE_ID` 和 `DASHSCOPE_API_KEY`。不要在命令行、记录文件或仓库写密钥。地域只接受北京 `cn-beijing` 和新加坡 `ap-southeast-1`。

授权范围也要覆盖模型的推理地域。模型页将新加坡接入点列为国际、全球部署。仅凭接入点无法保证推理只在新加坡进行，试用前需核对业务空间的实际部署范围。

~~~sh
# 14
python3 -B services/omni-composition/compose.py /path/to/approved.wav --allow-upload cn-beijing
# 15
python3 -B services/omni-composition/compose.py /path/to/approved.wav --asr-final /path/to/stopped.json --allow-upload cn-beijing
~~~

按[模型页](https://help.aliyun.com/zh/model-studio/qwen3-8-omni-flash)、[Omni 接入指南](https://help.aliyun.com/zh/model-studio/qwen-omni)和[Chat Completions 接口](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)向该业务空间发送一次 HTTPS POST。固定使用 `qwen3.8-omni-flash`、`modalities=["text"]`、`reasoning_effort="none"` 和 `stream=false`。内容只有固定整理指令及由完整 PCM 重建的最小 WAV Data URI。文件名、额外 RIFF 块、ASR 原稿、预览、段 ID、摘要和保护词均留在本机。不重试、不跟随跳转、不切地域。网络操作超时设为 30 秒。

只有单个完整的 `stop` 文字结果才返回 `status=review_only`，始终 `direct_write=false`。请保护终端输出，成功时会包含正文。`request_ms` 仅计本工具构造请求至校验响应的耗时，`usage` 仅列上游返回的已知 Token 计数。缺项不代表零，实际费用需核对账单。失败退出码 1，参数错误 2，Ctrl-C 取消 130。取消和失败无草稿输出，原文件保持不变。发出的音频无法撤回，失败也可能计费。

## 离线模拟

~~~sh
python3 -B -m unittest discover -s services/omni-composition -v
~~~

测试在本目录下创建并清理磁盘临时文件，替换整个 HTTPS 连接及凭据来源。覆盖两条路线、短尾逐字节一致性、去元数据、授权拒绝、跨段、预览替换、终帧顺序和覆盖、请求取消、异常回包与零重试。真实云端的可用性、质量、延迟及计费仍待单独验证。
