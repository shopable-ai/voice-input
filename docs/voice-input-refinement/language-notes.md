## 语料边界及适用性

- 真实与合成以录音来源区分。FSDD 只有英语数字，输入本机中文流式 ASR 时经常产生中文同音结果。没有录音或前后文时，把“男”改回 nine 需要猜测，不能以读取数据集标签作为运行时提示，不能将空操作的原文保留记作模型纠错成功。
- 矩阵明示每个术语在开发中的已知别名；因此带词典的结果属于已登记术语的恢复，不证明未见过的人名、术语和新语言可泛化。代码与路径按字符逐一比对。日文样例属于文本回归，未录制日语真机音频。
- 歧义集包含两对完全相同的当前段和互异的上一段，以相同模型、参数和当前段分别运行。它检查模型是否能使用上一段，也检查误改。没有人工带盲复核的通用语义保持率。
- 后续代表性语料应包含有授权的自然中文开发口述及纠正前后对照。首次从 shopme 直连 Google FLEURS 的数据托管域及行接口均连接超时；后来通过可核实的镜像读取固定版本的中文 test 子集。Magic Data 的 ASR-SECoMiCSC 官方入口要求登录并标注非商用、禁止演绎，此轮未导入。TALCS 论文报告中英课堂语音；真实用途、再发布许可及下载范围仍需逐项确认，不能据论文摘要直接分发。

本轮 4B 默认上下文、逐段调用的 216 条合成输入中，7 条得到非空改动，其中 1 条与参考完全相同。其余 6 条涉及错误的术语或转写拼法，例如从“马可当”变成“马科当”，以及把 LLM 的音译缩短。虽全部通过结构保护，仍不可自动采用。其余 209 条没有得到可采用的文字变化。此观察不等于人工盲评的原意保持率。

## 追加普通话真人分层

来源为 Google Research、Conneau 等人的 [FLEURS 中文 test 修订](https://huggingface.co/datasets/google/fleurs/tree/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/cmn_hans_cn)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。fleurs-cmn-*.jsonl、minicpm-fleurs*.jsonl、4k-fleurs-offline.jsonl 中的参考、派生转写和相应结果按该许可署名；改动是重采样、ASR 解码及文本模型试验。音频不入库。固定 test 存档顺序，选择 2–9 秒、句子 ID 互异的前 50 条，保留文件 ID 与内容 SHA-256。镜像仅作固定修订运输；本地保留所选约 22 MiB，没有落盘全语种语料或整个中文 test 存档。

第一条经过已有服务实时回放，终稿 3893.74 ms 后触发 2000 ms 停止点。没有继续向共享服务发长音频。相同的 50 条使用本机已有权重、现有 OnlineService.recognize 和 600 ms 解码块在独立离线进程处理，macOS 后台优先级、nice 15、单 CPU 线程。每一段开始前检查已有服务的健康及活动连接，已有服务不重启。在线与离线的首条是同一文件，不重复计数；FLEURS 和 FSDD 共 106 条互异的真人录音。中文是朗读，未当作自然混语技术口述。严格 CER 保留标点；cmn_metrics.py 另列 NFKC、忽略标点/空白和英文大小写的诊断 CER，不能用归一化数字替换正式门槛。

```sh
PREPARE_ONLY=1 ~/Documents/Codex/gamejoypad-asr/.venv/bin/python fleurs_subset.py /tmp/voice-input-fleurs-cmn
nice -n 15 taskpolicy -b ~/Documents/Codex/gamejoypad-asr/.venv/bin/python offline_cmn.py /tmp/voice-input-fleurs-cmn ~/Documents/Codex/gamejoypad-asr-streaming/streaming_server.py ~/Documents/Codex/gamejoypad-asr-streaming/models/paraformer-online-v2.0.4 <已确认的在线ASR进程号>
```
