# GOAL：Voice Input R3.2 — 现有 ASR 复用、手机接入与模型性能选型

> **正式手机目录更新：** 用户选择独立 React Native App [apps/voice-input-mobile/NEXT.md](../../apps/voice-input-mobile/NEXT.md)。本 ASR 专项只拥有现有部署/协议核验、MOBILE-ASR-API 合同及模型性能基准；RN 原生录音、UI、手机 adapter 和业务核心集成归新手机任务，不重复写入旧 apps/mobile。提供实测契约即可，不阻塞已工作的基线。
任务 ID：VOICE-INPUT-R3.2-ASR-BENCHMARK；正式仓库 https://github.com/shopable-ai/voice-input；唯一 main。
## 原始目标
手机语音输入→已确认的全屏方向手势/Markdown/触觉→本地文稿或可靠投递已授权电脑。用户确认本地桌面 ASR 已实现，优先复用其现有工作服务；本轮不重建 ASR、不重写手机 UI/桌面 Receiver、不重复 R3.0 全套竞品安装。主要解决：真实运行的 ASR 到底是什么、如何完成手机同服务对接、是否存在更准确/低内存/高并发的替代模型。性能研究独立于移动接入，不阻塞已可工作的基线。
## 基线与责任
同步最新 main 并保留所有本地/并行修改；已读远端基线 27393e6783f2408710680d1bb97601493b5d5806。读取本目录博客草稿、services/funasr/{README.md,server.py,requirements.txt}、apps/desktop/README.md、service/{recognizer.go,funasr_client.go,websocket_recognizer.go}、实际私有配置（不打印密钥）、apps/mobile/src/services/ 与现有 ASR 状态机/测试、apps/desktop-receiver/NEXT.md。后者继续负责可靠投递，R3.2 只拥有 ASR 接入及性能评估，不重复投递任务。已有 R3.0 竞品报告保留历史索引，用户新目标优先；暂停全套产品替代测试作为主线。
## A：先核实当前运行的 ASR（最高优先）
1. 在实际电脑/服务主机（仓库示例指向 Mac96，但不假设实际仍是它）只读确认 OS/架构/CPU/GPU/统一内存/显存，运行 PID、端口、启动命令、进程环境、运行时版本、模型真实 checkpoint/revision/hash/参数/精度及 VAD/标点/热词、model worker/threads/batch/cache/进程数量、是否本地还是远程服务；记录安全脱敏证据。用实际 desktop config 和运行请求区分 Flask HTTP、独立 FunASR Runtime WS、其他部署；不以 example 或目录猜测。
2. 用已有客户端实际识别固定短音频/长段，确认服务正常、原始返回、请求格式、采样率、PCM/WAV/分片、语言/热词、结束/取消/partial/final/超时、回调修订语义。若 HTTP recognize_stream 只识别每个块，明确标 chunked/batch；若 WS online/2pass 不同，单独记录，不直接复刻旧 client 的终态假设。
3. 实测当前模型负载：冷启动、空闲常驻及峰值内存、CPU/GPU、系统压力、模型磁盘大小、单请求耗时及首字/松手到稳定 final 的 p50/p95/p99、RTF、吞吐、错误率。当前实际部署无法访问则 BLOCKED，给本机 Codex 可执行命令/脚本，不猜测数值、不改生产运行服务。
## B：手机接入已有效的服务（产品主线）
1. 固定已工作的协议和模型别名，提取最小 API 合同。手机不能访问电脑 localhost/SSH forward 本身，验证受信局域网/授权代理、TLS/证书、认证、限流；不开放旧明文无认证服务到公网、不绕过证书检查。
2. 基于正式手机实际代码/已确认 HTML，仅补必要原生录音/网络 adapter；用户本地如有新版可用 App，优先复用，不擅自重建 RN。ASR provider start/stop/cancel、sessionId/attempt/generation、partial/final/error；真实录音停止与 final 结合、原始文本不变、late callback 隔离。接既有 resourceLifecycle、segmentLifecycle；Markdown、本地文稿和 outbox 保持原契约。识别服务与文字接收器独立。
3. 真机验证麦克风、连续100段、长短音频、取消/迟到回包、断网、恢复、中文中英混输及最终文字；先验证 ASR 结果，再按已有协议交付给独立接收器。与并行 A2-DEV-B 明确接口责任，避免再次实现可靠投递核心。
## C：模型与运行时对比（研究支线）
先获取当前日期最新官方模型卡、固定 revision、运行时文档、license（含模型权重）与硬件支持；区分模型、推理框架、协议、量化，不按 GitHub Star 选模型。第一梯队：现有真实基线、Paraformer streaming、SenseVoiceSmall、Fun-ASR-Nano、Qwen3-ASR-0.6B/1.7B、sherpa-onnx bilingual Zipformer、Whisper large-v3-turbo/small（whisper.cpp Apple Silicon/CPU；faster-whisper NVIDIA CUDA/CPU）。可增加确有优势的最新 GLM-ASR/其他候选；先筛掉不支持当前硬件、中文、许可或不符合实时要求者。按单阶段实时、松手后离线、实时预览+高质量 final 三种使用方式分别比较，禁止用 offline batch 成绩冒充真流式。
## D：同条件可复现基准与并发
- 统一去标识语料：至少100段真实工作场景（普通话、中英混输、英文项目/技术术语、中文口误、长句、停顿、噪声、静音），固定黄金文本、音频 hash、切分及采样；公共语料与私有语料分别报告，私有音频不上传/提交。模型纯 ASR 与后处理分开；同一份词典/标点规则单独对照。
- 质量：中文 CER、英文 WER、中英术语召回/错误率、空音频幻觉、漏字/错字、标点及长段稳定性。速度：冷启/暖启、首 partial、release→稳定 final、整体 p50/p95/p99、RTF=处理时间/音频时长、音频秒/墙钟秒、成功率。内存：模型权重磁盘与实际 RSS/USS/PSS（平台可用为准）、macOS footprint/统一内存压力、GPU allocated/reserved/显存、idle/active/peak、每会话边际占用、长时间增长，不能把权重体积当进程 RAM。
- 并发分别测空闲连接与活跃语音流，按真实音频时间节奏 1/2/4/8/16/32 路，资源允许再64+；先隔离测试端口和进程，设置预算、排队和停止条件，不压垮正在使用的服务。另测 offline batch 并标 batch size，batch throughput 不等于实时用户数。每档持续≥5分钟、至少3轮；稳定档做≥30分钟 soak，检测跨会话串扰、丢段、OOM、超时、内存增长、队列和取消。最大稳定并发定义为所有约定门禁均通过的最高已测档；不是最大 socket 数。建议先确认目标 SLO；临时同条件基准 p95 release→final≤1s、实时RTF≤1、成功率≥99.5%、零跨会话污染/丢终稿/崩溃，必须注明为提议值，可据实际基线校准，不静默改门槛。
- 同一硬件、相同精度/线程/beam/VAD、相同服务配置能对齐时对齐；不同硬件单独表。对比共享单模型、每进程模型副本、batching、线程池/ONNX、量化、Metal/CUDA 等实际可用组合；观察 1/2/4/8/16/32 并发下 p95 和 RAM/VRAM，估算单台服务可承载设备数（说明并发活跃比例及余量）。不可实际跑的候选标 NOT_TESTED，不编造排名。
## E：决策与评分
分开评估当前实际部署、候选模型/运行时、手机接入设计、实测工程验收。八维独立百分制等权平均：中文准确率、中英术语、实时延迟、资源效率、稳定并发、长时稳定性、跨端部署与维护、许可/隐私安全；明确每维阈值/证据/扣分、未测项不得填高分。另用 Android/ASR/推理性能/服务并发/测试/安全/产品视角反方审查；95 是目标，未知或门禁失败不授权迁移。输出准确率优先、低内存优先、并发优先、现有硬件综合四种排序，证据不足不排序。建议按实测确定：保留现状；同模型优化运行时；模型替换；双阶段识别（仅有收益时）。新方案必须相对当前基线有可量化收益且不降低可靠性，保留旧 provider 与回滚路径。
## F：交付及本地验收
将脱敏证据/脚本/原始 CSV/JSON/性能图及模型版本写 docs/voice-input-asr/ 下的 benchmark/（可复现脚本可放对应 services 测试目录）；输出 CURRENT-ASR、MODEL-MATRIX、BENCHMARK-RESULTS、ADR、MOBILE-ASR-API、真实本地测试清单；更新博客草稿为有证据的文章。若只有网页环境，先完成官方研究和测试脚本，唯一后续提示词为本地 Codex 实测；不声称本机已跑，不承诺虚假95。主线代码仅必要 ASR adapter 且已核实正式移动入口；不修改其他并行应用、不停止/替换现行服务。提交 main 前检查并行 diff，非强推，核验 SHA 和文件。最终用语义化结论回答：当前运行什么、实际占用多少、稳定支持多少并发、哪个候选更优秀、需要换吗、手机最小接入差量及唯一下一任务。
