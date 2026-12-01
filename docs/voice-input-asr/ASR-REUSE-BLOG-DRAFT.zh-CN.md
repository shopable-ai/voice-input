# 从语音输入竞品研究到 ASR 服务复用：模型、运行时与跨端接入
状态：内部博客草稿，2026-12-02；不可作为已实测模型排行榜发布。用户反馈：本地桌面 ASR 已经实现并工作，下一步优先手机接入相同服务。该反馈尚未由本次本机观测独立核验。远端源码基线 27393e6783f2408710680d1bb97601493b5d5806。
## 1. 值得保留的知识
上一轮 [开源研究](../voice-input-open-source-research.md) 和 [R3.0 固定证据](../voice-input-r3.0/EVIDENCE.zh-CN.md) 保留为带日期的竞品索引与源码参考，不重复复制 Star 数、旧方案主观评分、未实测运行推断。可独立发表的长期主题：开源语音输入技术地图；partial/final 与可靠投递；主流 ASR 同硬件准确率/内存/延迟/并发实测。最后一篇必须待真实测试结果。
## 2. 已有实现与三层边界
- [HTTP 服务](../../services/funasr/server.py) 使用 Python/Flask/FunASR/PyTorch，预加载模型，模型目录包含 Paraformer 路径候选；/health、/recognize、/recognize_stream。实际调用 model.generate；HTTP recognize_stream 不能凭名称视为真正增量状态流。Flask threaded=True 仅说明请求可由线程处理，不能证明线程安全、动态 batching、稳定并发或生产容量。默认监听 0.0.0.0 的旧示例不是安全公网部署方案。
- [桌面 HTTP 客户端](../../apps/desktop/service/funasr_client.go)、[WebSocket 客户端](../../apps/desktop/service/websocket_recognizer.go) 与 [桌面配置说明](../../apps/desktop/README.md) 支持本地/远程 HTTP 或独立 FunASR Runtime WebSocket；现有 Mac96 示例为 HTTP 127.0.0.1:18765 SSH 转发，16kHz 单声道。实际本地 config、运行进程、模型及设备需实测，不以示例断定实际配置。
- 手机应复用实际已工作的识别服务和协议；手机 localhost 不能直接指向电脑的 SSH 转发。通过受信任内网/授权代理及 TLS 接入。保留现有段生命周期、Markdown、本地文稿、可靠投递和独立 Go receiver；后者是文本接收方，不应为了识别被迫加载模型。区分声学推理服务、手机应用/录音与独立文本接收器。
- 模型、推理运行时、API/会话是三层不同选择。同一模型采用不同精度、线程、硬件、batch 或量化，内存/吞吐差异显著。现有 HTTP 与 Runtime 不能未经核验合并理解。
## 3. 可对照的候选（不宣称获胜）
官方资料快照 2026-12-02：[FunASR model zoo](https://github.com/modelscope/FunASR/blob/main/model_zoo/readme.md)、[模型选择](https://github.com/modelscope/FunASR/blob/main/docs/model_selection.md)、[Qwen3-ASR](https://github.com/QwenLM/Qwen3-ASR)、[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)、[whisper.cpp](https://github.com/ggml-org/whisper.cpp)、[faster-whisper](https://github.com/SYSTRAN/faster-whisper)。具体 checkpoint、运行时、license、revision 在实验时固定。
|候选|主要评估场景|资源/兼容性问题|
|---|---|---|
|现有实际模型/运行时（待识别）|基线，先手机复用|未知，必须测|
|Paraformer-zh / streaming|成熟中文、热词、实时路径|220M 各自是独立 checkpoint；离线与流式不等价|
|SenseVoiceSmall|轻量中文及多语最终转写|234M；VAD/分块不自动等于真流式|
|Fun-ASR-Nano / MLT-Nano|中文方言与新一代识别、跨语种|具体 checkpoint/参数/运行时待固定，离线与流式能力分开|
|Qwen3-ASR-0.6B / 1.7B|复杂中文、中英混输、方言、支持官方流式路径|核验 vLLM/CPU/Metal 实际支持，不能把 CUDA 成绩移植到 Mac|
|sherpa-onnx + bilingual Zipformer|低资源、真正在线、多会话、端侧|实际模型、ONNX provider/quantization|
|Whisper large-v3-turbo / small 等 + whisper.cpp 或 faster-whisper|Apple Silicon/CPU 或 NVIDIA GPU 对照|同模型不同 runtime，分块流式与原生流式分开|
候选可扩展到更新的 GLM-ASR 等，但先官方来源核验、中文场景/硬件/许可证筛选，不追模型数量。
## 4. 资源数字如何理解
以十进制 GB 为单位，参数数×每参数字节仅估算 FP16 权重体积，非磁盘、RSS、VRAM 或并发内存：220M约0.44GB，234M约0.47GB，0.6B约1.2GB，1.7B约3.4GB，809M约1.62GB；不含 VAD/标点、运行时、激活、缓存、allocator、量化元数据及模型副本。
公开可复核示例（不同硬件不能横向混用）：faster-whisper README 固定对照为 RTX3070Ti 8GB/CUDA12.4、large-v2、13分钟音频、beam5，FP16单请求63秒/4525MB VRAM，batch8 17秒/6090MB；INT8 59秒/2926MB，batch8 16秒/4500MB。该测试只是批量离线吞吐，不是8个实时用户。whisper.cpp README 报 small 约852MB、large 约3.9GB 内存，仅上游参考，不是本项目实测。实际 Mac 统一内存必须区分应用 footprint、系统压力与 GPU 分配，不能简单重复相加。
## 5. 当前结论及尚未验证
不替换已可工作的 ASR，不新建整个第三方识别框架；优先手机接入，另开隔离基准比较（不阻塞手机对接）。现有部署实际模型、量化、硬件、常驻/峰值内存、稳定最大并发、准确率与服务安全均未在本轮实测，不能给出真实工程分或最佳排名。对照成功后更新博客为带环境、固定版本、样本、测试命令和日志的结果文章。下一轮执行合同见 [NEXT-ASR-BENCHMARK.md](NEXT-ASR-BENCHMARK.md)。
