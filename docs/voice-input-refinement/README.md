# shopme 本地修复试验

基础提交为 10ddf81bfa5a1327edcc03fa6d4d99764cf374db。干净克隆位于 /Users/shopme/Documents/workspace/voice-input。macOS 26.5.1 (25F80)，Apple M2 Max，38 个 GPU 核心，统一内存 96 GiB，执行前数据卷可用 32 GiB。

## 服务与授权

现有 Ollama 0.32.14 的 11434 监听包括非回环地址。本试验只访问 127.0.0.1。正式手机部署仍需独立受控的鉴权端点。已有 qwen2.5:1.5b 为 GGUF Q4_K_M，磁盘约 986 MB，Ollama 报告加载 2,109,430,824 字节。另有 nomic-embed-text 及第三方 qwen3.8-27b-uc，不纳入纠错候选。游戏手柄项目的 streaming_server.py 正在 127.0.0.1:18767 运行，/health 返回 online、paraformer-zh-streaming v2.0.4。该服务使用 CPU。定位所用命令包括 sysctl、system_profiler SPDisplaysDataType、sw_vers、df、lsof、ollama list 和 Ollama 的 /api/ps。

## 复跑

从本目录运行以下命令。工具启动一个仅绑定回环的短期 HTTPS 网关，生成临时身份凭据和证书，客户端验证证书并使用正式引擎、授权绑定和响应解析。原始 Ollama 服务以本机回环作为上游。网关在进程结束后关闭。文件只保存合成或明确许可的试验数据。smoke 是三条开发样例。dictionary 是同一套 216 条合成样例的现有词典引擎评测。matrix、context 使用相同输入，分别不提供或提供上下文。--structured 仅在上游约束输出语法，同时保留正式客户端校验。不要将本临时网关部署至局域网。

```sh
node probe.cjs qwen2.5:1.5b
node probe.cjs qwen2.5:1.5b smoke --structured
node probe.cjs qwen2.5:1.5b dictionary
python3 measure.py 1.5b.jsonl 1.5b-structured.jsonl dictionary.jsonl
```

216 条由 11 个术语 × 16 个模板及 8 个路径 × 5 个模板组成，用于回归，不能视为 216 条独立自然语音。WER 对英语单词按连续 ASCII 字母数字分词，对中日文按非空白字符分词，保留标点。CER 按 Unicode 码点计算。术语指标为参考句中的术语是否以标准拼写出现在输出。采纳路径只计算可提供的建议，其余回落词典文本。人工原意评价单独待验。P95 使用最近秩，含协议处理时间；每秒输出 token 为端到端摊销，不代表纯解码速度。

## 真人数据与署名

来源为 Jakobovski 与贡献者的 [Free Spoken Digit Dataset](https://github.com/Jakobovski/free-spoken-digit-dataset/tree/26eb9aaf76e81b692f806f9140c2d2777410d7a1)，[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。fsdd-*.jsonl 中的派生转写按同一许可发布。保留上游音频文件 ID 和 SHA-256，未提交音频。选择六位贡献者、十个英语数字、官方 test split 的编号 0。replay.py 先用 FFmpeg 将 8 kHz WAV 重采样为 16 kHz 单声道 PCM，再以实时速度发送到现有 ASR。final_ms 从发送结束标记计到终稿。真人数字仅覆盖数字识别，与技术口述、多语上下文分别报告。

```sh
git clone https://github.com/Jakobovski/free-spoken-digit-dataset.git /tmp/voice-input-fsdd
git -C /tmp/voice-input-fsdd checkout 26eb9aaf76e81b692f806f9140c2d2777410d7a1
~/Documents/Codex/gamejoypad-asr/.venv/bin/python replay.py /tmp/voice-input-fsdd
```

## 候选模型

[Qwen3.5 4B](https://huggingface.co/Qwen/Qwen3.5-4B) 与 [Ollama 标签](https://ollama.com/library/qwen3.5:4b) 提供 Apache-2.0 权重及现有框架支持。4B 优先用于判断 1.5B 的结构失败是否受模型能力限制。9B 是后续容量对照。[Gemma 4 E4B](https://huggingface.co/google/gemma-4-E4B-it) 的 E 是有效参数口径，加载成本须按实际量化测量；[Gemma 4 12B](https://huggingface.co/google/gemma-4-12B-it) 亦为 Apache-2.0。此页不以其他模型的通用排行榜作验收依据。

## 当前证据和门禁

- 现有 1.5B 的三个标准 json_object 请求均返回 200，内容均为 JSON，正式引擎均拒绝响应结构。加入 grammar 后同三例的身份、schema 和数组格式有效，但三次编辑均包含错位或原样替换，正式引擎仍拒绝。
- 216 条合成基线中，现有词典路径正确保留原始字段 216/216，正确输入误改 0/76，术语命中 107/176，CER 从 22.33% 到 9.89%。重复模板、与测试共同编制的词典限制了外推。
- 真人数字第一轮 19 条，出现终稿 3.02 秒后触发本机负荷停止点。只读确认 ASR 仍健康，随后改为每段前等 2 秒，续测 37 条后再次在 2.05 秒触发同一停止点。合计 56 个互异音频文件，56 条非空识别，25 条与参考逐字一致。未叠加 ASR 并发压测。未完成 ASR 共存验收，即使空闲 /health 返回正常。
- 基础引擎、语音段以及 HTTPS 受控模型共三个 Node 测试文件均通过。手机、SQLite 与电脑投递的实际状态仍以既有 NEXT 为准。模型辅助内容始终只进入本地审查结果。

本机的计算机名为 shadow的MacBook Pro，账户为 shopme，机型 Mac14,6，CPU 12 核。可见 Homebrew llama-server 和用户目录下的 Ollama.app。常见目录及 PATH 未发现 LM Studio/lms。Hugging Face 缓存中另有 MLX Qwen2.5 0.5B 4-bit（约 276 MiB）；Qwen3.6 35B 目录约 4 KiB，未发现权重。未安装额外框架。ASR 进程回放前约 106 MiB RSS，回放后快照约 995 MiB；macOS RSS 和 Ollama 的分配报告使用不同口径。

## 量化与位置信息对照

本地标签 qwen3.5:4b 实际为 4.2B、GGUF Q4_K_M，3,324,173,934 字节，digest d8b0f5e9760cd1682034f292d7ef72ec46f432149be0df7574bf2d6e92e38c04。下载后约 29 GiB 可用。默认运行配置分配 262144 上下文，在短句任务中实测 Ollama 报告约 12.9 GB GPU 分配。Modelfile 复用所有已有权重层，只设置 4096 的试验上下文，没有第二次下载。短句结果不可外推至完整协议允许的 12000 字符；生产使用前需上界检查及拒绝超窗输入，禁止静默截断。

输出 grammar 约束 schema、身份和字段类型。--guided 加入零改动示例；--indexed 加入 UTF-16 位置表；--anchored 对已登记术语别名及三个严格定义的句首重复提供实际输入中的位置候选，模型仍须选择是否修改及输出目标，正式引擎继续校验。未使用参考答案构造目标文字。三条 4B 烟测里，前两种方式均因 offset 或编辑类型错误被拒两条。锚点方案三条均合法，修复了 Markdown 术语和“我我”，保留了否定、版本和路径；Markdown 修复没有参考两侧的空格，逐字仅 2/3。详见 [语料分层](language-notes.md)。

## 工程验收步骤

```sh
ollama pull qwen3.5:4b
ollama create voice-input-eval-qwen35:4b-4k -f Modelfile
node probe.cjs qwen3.5:4b context --anchored
node probe.cjs qwen3.5:4b speech --anchored
node probe.cjs voice-input-eval-qwen35:4b-4k cascade --anchored
node probe.cjs voice-input-eval-qwen35:4b-4k paired-single --anchored
node probe.cjs voice-input-eval-qwen35:4b-4k paired-context --anchored
python3 concurrency_bench.py voice-input-eval-qwen35:4b-4k
```

每个命令向 stdout 写 JSONL。要复算保留、保护及上下文收益，使用本目录的 measure.py、audit.cjs 和 quality.py。真人音频及其对应的 4b-speech.jsonl 派生结果同样遵循 FSDD 的 CC BY-SA 4.0。服务端采样按 2 秒间隔记录 llama-server RSS 与 Ollama 的 GPU 分配；采样最大值是观测下界。并发脚本也包含新建测试客户端的 TLS 初始化成本。

部署形态、手机存储与运行内存、个人按需使用和企业私有部署见[部署手册](DEPLOYMENT-PLAYBOOK.zh-CN.md)。本目录中的模型和加载配置限于 shopme 独立试验。

- [候选小模型的同题结果](SMALL-MODELS.zh-CN.md)收录 MiniCPM5-2B、Qwen3.5-2B 与 4B 参照，以及按需策略的收益和假阴性。
- [技术决策与阻塞](DECISION.zh-CN.md)列出矩阵、真人音频、共存、保护与尚未达到的门槛。
- [十维工程评分](REVIEW.zh-CN.md)区分设计、实现和真实验收。
- [独立留出复验](holdout-results.zh-CN.md)保存冻结策略、四路对照、真实回包、失败项和复跑脚本。
- [缩写冲突](acronym-decision.zh-CN.md)复现正式保护对 48 项精确编辑的拒绝，附人工预览授权待决定设计及回归。
- [ASR 非录音窗口验证](idle-window.md)包含配对回放、时间戳及负载中止条件。
- [许可自然中英技术口述](natural-speech.zh-CN.md)包含 ASCEND 小样本、实际 ASR、四路径结果和数据来源。
