# Voice Input R3.1 · 跨屏输入优先 / 轻量 SaaS
任务：VOICE-INPUT-R3.1-PRODUCT-ARCHITECTURE-UX；2026-12-03；**设计候选，UX_GATE_PENDING，未批准进入业务实现**。

## 产品定位纠偏
手机首先替代电脑键盘：连续按住、口述、方向/距离排版、松开，自动 ASR、受原有门禁保护的 AI 纠错、按序可靠输入电脑。不要求为每次输入创建文档，不要求先登录。未选电脑则持续编辑同一份可恢复当前稿。只有主动保存长期文档才进入独立 SaaS 文档系统。不是三种频繁切换的模式，也不是笔记软件附带语音。保留原语音首页、手势、右侧设备、反馈、原文/段身份/幂等和可靠本地 journal；不改变任何正式业务代码和已有关门禁。

## 当前唯一专项候选
- [手机交互](mobile-preview.html) / [Web 交互](web-preview.html)：下载 HTML 后浏览器打开，GitHub blob 显示源码。虚构录音、处理、回执及文档存储。两页仅同源浏览器存储可共享；file:// 不保证共享；绝非真实网络或生产服务。
- [产品及手机 Shell](APP-SHELL-PRD.zh-CN.md) · [场景与文稿](DOCUMENT-MANAGEMENT-PRD.zh-CN.md) · [SaaS 网页](WEB-NOTES-PRD.zh-CN.md)。
- [官方竞品证据](COMPETITOR-EVIDENCE.zh-CN.md) · [数据边界与方案决策](DOCUMENT-DATA-ARCHITECTURE.zh-CN.md) · [三条执行链](USER-ACTION-PIPELINE.zh-CN.md) · [时序可视化](document-sync-timeline.svg)。
- [验收矩阵](ACCEPTANCE-MATRIX.zh-CN.md) · [分项自评和反方](DESIGN-REVIEW.zh-CN.md) · [设计批准门禁](NEXT.md)。
- [历史源码审计](LEGACY-TODO-USER-AUDIT.zh-CN.md)仍为原始事实来源，不重跑。其关于 R3 的三栏、完整 Local-first、分类、版本及多文档语音建议已由本轮决定替代；源码证据不变。

## 历史留痕
R3 审计基线 main = [6d680887](https://github.com/shopable-ai/voice-input/commit/6d6808871c0bc2ae2980c897a1170732dd202bd7)。旧候选手机/Web、全部旧设计和截图保留于 [R3 锁定目录](https://github.com/shopable-ai/voice-input/tree/6d6808871c0bc2ae2980c897a1170732dd202bd7/apps/prototype-preview/research/app-shell-ai-notes)，旧原型提交 [9d1835bf](https://github.com/shopable-ai/voice-input/commit/9d1835bf16ee867b7247725fff296b789b1764f9)。14组旧测试不算 R3.1 通过证据；旧 tests 文件不覆盖。Todo User 审计提交 4edb7d0b59f008684c43f6c6213cf46d8d6e548b。正式语音入口 apps/prototype-preview/voice-input.html blob 6f83da9df369c9f5ec472717a747871ba35e3f66 不动。

## 本轮证据
[12组受控结果](tests/r31-results.json)，[复跑脚本](tests/test_r31.py)。手机 blob c2f74f46c8b669368782f17d26533d6939e38729，Web blob 4519a8ae2d9275e2286b184cf60633dbcd71c892，与本轮实际受控测试文件匹配。浏览器直接 URL 被环境阻断，采用 set_content 及显式存储适配器；实际截图另随对话交付，可由脚本重建。模拟不是正式手势规范，不覆盖原有生产流程。已修复设备浮层遮挡、文本焦点不更新、跨目标最近输入混淆、受控重新载入脚本重复声明；正式 ASR/AI、真实目标回执、系统声音震动、崩溃恢复、云端权限及跨设备同步未验。

## R3.2 用户认可的架构基线（2026-12-03）
[分阶段产品架构与计算位置决策](PRODUCT-ARCHITECTURE-ROADMAP.zh-CN.md) · [D→C 架构图](product-architecture-roadmap.svg) · [跨屏 MVP / 最终目标时序图](cross-screen-input-phases.svg)。用户明确认可 D→C 分阶段及独立跨屏输入目标，要求前期不必实现复杂调度。电脑端 AI 修复为优先研究备选，不是批准自动修复。现有原型仍 UX_GATE_PENDING；其他文稿、UI 及 SaaS 设计仍待确认。下一轮只做差量研究与需求设计，不覆盖正式业务入口。
