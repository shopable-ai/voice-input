# Voice Input R3.0 — 替代验证与最小自研决策
任务 VOICE-INPUT-R3.0-OPEN-SOURCE-REUSE；2026-12-02。状态：源码抽查完成一部分，真实安装/跨端验收 BLOCKED；替代决策 PROVISIONAL，禁止生产迁移。
原始目标：手机语音识别、全屏方向手势/Markdown/盲操作震动、本地文稿、多电脑切换、安全可靠投递到指定电脑编辑位置、可组合纠错。已有产品完全满足则直接使用；不为复用重写已有效的模块。
阅读基线 5b1abf03f76c8c7e2adb205ce4c7df144cbf746f；写入父提交 103b323d77e0bcfe832685cc674d162c4bfc9541。后者新增既有研究 [热度及技术定位](../voice-input-open-source-research.md)，并行更新 outbox receipt query/refresh 及测试；已对比两提交差量，保留原文件，不重复泛化搜索。此前研究的 BiBi Android ASR provider spike 保留为完整替代失败后的分支，不启动第二个并行开发任务。
- [EVIDENCE](EVIDENCE.zh-CN.md)：固定源码、release、限制；与既有热度研究互补。
- [COVERAGE](COVERAGE.zh-CN.md)：当前资产、竞品差距与安全门禁。
- [LICENSE](LICENSE-AUDIT.zh-CN.md)：许可证及依赖预审（不是合规通过）。
- [TEST](TEST-MATRIX.zh-CN.md)：本机实测矩阵、证据格式、停止条件。
- [REUSE](REUSE-ARCHITECTURE.zh-CN.md)：复用/冻结/淘汰条件与最小集成设计。
- [ADR](ADR-0001-REUSE.zh-CN.md)：五方案等权评分、反方审查、条件决策。
- [NEXT](NEXT-LOCAL-CODEX.md)：唯一 R3.0 后续执行合同；不取代既有 R1/R2 的历史合同，不重复实施其内容。
本轮不修改任何生产代码、原型、协议或其他应用；不导入第三方源码，不删除旧目录。当前唯一优先任务是本地直接替代与接口可行性验证，结果决定是否允许开始最小集成。

## R3.1 后续优先级更新（2026-12-02）
用户反馈实际手机已接近完成、桌面ASR已工作。R3.0替代优先顺序保留历史，不自动派发旧NEXT-LOCAL-CODEX；先核真实手机版与可复用资产，沿[正式独立RN手机合同](../../apps/voice-input-mobile/NEXT.md)推进本地闭环，再接真实电脑；ASR部署/协议与基准由[独立合同](../voice-input-asr/NEXT-ASR-BENCHMARK.md)负责，桌面缺口由接收器任务负责。保留固定证据/许可/测试矩阵。见[R3.1状态](../research/voice-input/RESEARCH-STATE.md)。不改生产代码/PRD。
