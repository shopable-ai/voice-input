# GOAL：Voice Input R3.1 — 本地真实替代与接口验收（唯一接续工作包）

> **优先级更新：** 用户明确选择新独立 React Native 手机应用 [apps/voice-input-mobile/NEXT.md](../../apps/voice-input-mobile/NEXT.md)。本替代验证为可选研究/复用证据，不再作为手机工程初始化的阻塞门禁；不得与新手机开发任务重复搭建 UI、ASR adapter 或投递核心。保留历史研究，不假称候选已实测通过。
任务 VOICE-INPUT-R3.1-LOCAL-REUSE-GATE；正式仓库 https://github.com/shopable-ai/voice-input；唯一 main。
## 原始目标
手机语音识别→全屏方向/近远档手势控制Markdown→本地文稿或自动输入已授权电脑目标；支持盲操作震动、多电脑、可靠投递和可组合纠错；最大限度减少自研与维护。完整产品满足需求立即优先使用。保留已确认UI及已有安全/事务核心，绝不因开源热度或 README 重写。
## 输入与状态
同步最新 main，先保护本地未提交及并行变更（不 reset --hard、不强推、不覆盖）；读取本目录 README/EVIDENCE/COVERAGE/LICENSE/TEST/REUSE/ADR 和 ../voice-input-open-source-research.md。已有 R1.24 / R2.1 证据、核心、VSCode真实测试脚本保留，不重复历史审计或实现。R3.0 第三方均未运行：CodexPro UNAVAILABLE、Mac96 429；源码有明确语义差距，但未证实完整替代失败。当前目标只做替代门禁，不开产品开发分支。
## 执行树（顺序，禁止无证据跨阶段）
1. 真实环境与隔离
   - 列真实 macOS 版本/arch、Android 手机版本与 adb/安装权限、可用 Windows（缺则 BLOCKED）；独立 scratch 目录、真实合成文本，退出撤销权限。不得关闭安全机制，勿默认执行未知脚本。
   - 按 TEST-MATRIX I01–I14，核对 release tag→commit/官方包SHA256/签名/依赖。先 Voltip v0.3.2、VibeCast v0.4.0、VoiceSync v0.3.1 专项（低热度、明文风险仅隔离合成样本），然后 Nextype/豆包/Typeless 官方版本；Windows可用再 PhoneMic/QAA。不要求同时安装，记录失败与具体可复跑命令。
2. 直接替代试用（先不写产品代码）
   - 对每个候选记录实际端到端：手机识别 vs 手机传音频电脑识别、final自动投递、真实目标、全屏手势/Markdown/文稿/触觉、连续100段、真实两电脑切换、错误证书/未授权/断网/重试/崩溃/焦点/剪贴板。禁止把自动粘贴或 HTTP200、剪贴板、测试fixture当目标读回。无相关环境标 BLOCKED。
   - 真实测试与缺口记录填 I01–14；完整候选全部硬需求与成本达标即停止，不再做 fork 或新增应用。用户可明确接受降低非安全需求后另审。
3. 仅在完整替代失败后：最小接口 spike
   - 先既有研究 BiBi Keyboard 固定 e8ba6247aed66ce91fcda9bf6c8ff8129232c023；官方Android RecognitionService（显式选择组件）或合规AIDL；验证权限/Pro、partial/final/cancel、session/late callback、真实100段、中英、断连。并与已有 FunASR 对照，选择一条路径。不得逆向商业接口/提取凭据。
   - 如果真机 ASR adapter 有可行性，只在 scratch 最小示例接现有 segmentLifecycle/Outbox 接口；不修改正式 UI/协议、不重写 Go receiver。桌面替代需证明 durable ACK/target proof 与错误恢复，不满足则保留现有 receiver，使用现有 VSCode adapter 作为对照；若实际需要 native helper 只测试独立小模块。
   - 按 LICENSE 对确选模块出 SBOM/依赖版本/实际构建/许可审查、12月维护成本和回滚方案。无授权不复制AGPL/GPL代码；不得为复用引入多余框架。
4. 修复、验收与证据提交
   - 仅修复试验脚本或本机环境配置的可证问题，不 fork/修改上游正式仓库、不为通过测试削弱安全或伪造证据。已确认生产差量交下一阶段单一任务，不能与本次重复。
   - 在 docs/voice-input-r3.0/evidence/ 写每项真实版本/命令/样本/结果/日志 hash；更新 TEST、COVERAGE、ADR（保留初始证据）；无设备/签名/授权/接口则 BLOCKED。综合评分七维100分等权平均，八视角反方门禁；设计≥95是目标，不造分；实际未验不得宣称通过。输出唯一建议路径、应停用/应复用/真正自研的差量及证据链接。
   - 仅必要文档/独立试验入口提交 main，检查并行差异，非强推，核对最终 commit 与回读文件。不要删除历史代码，不提交音频、凭据、安装包、用户文稿。
## 完成定义
至少三个优先候选分别尝试真实安装并给可复现结果；所有适用硬门禁有 PASS/FAIL/BLOCKED 及真实证据；完整替代通过则给使用说明并停止研发；否则仅选择一个可证明的最小接口集成方向，或明确尚不能决策。缺设备不宣称完成；下一阶段只允许执行本轮确定的最小差量。
