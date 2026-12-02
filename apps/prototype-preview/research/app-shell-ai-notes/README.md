# Voice Input · App Shell & AI Notes R3

Task: VOICE-INPUT-R3-APP-SHELL-AI-NOTES · 2026-12-03 · **设计候选 / UX_GATE_PENDING**。

目标：保持打开 App 立即进入竖屏语音输入、手势/距离档位/盲反馈及原电脑投递合同，在此基础上增量提供左侧导航、本地多文档、独立 SaaS Web 文档工作台。登录不是启动条件；不默认上传文字或音频。本轮不修改正式 App、正式 voice-input.html、PRD 或 NEXT，也不启用真实云服务。

审计基线：Voice Input [08b2158b809fbfe98e60283b0d876f224f05b68e](https://github.com/shopable-ai/voice-input/commit/08b2158b809fbfe98e60283b0d876f224f05b68e)；Todo User [4edb7d0](https://github.com/shopable-ai/todo-user/commit/4edb7d0b59f008684c43f6c6213cf46d8d6e548b)。最新 main 复核：专项目录不存在，无等价文件需要覆盖；R3 interaction lab 与此专项互不替代。

## 入口

- [历史源码审计](LEGACY-TODO-USER-AUDIT.zh-CN.md)
- [App Shell](APP-SHELL-PRD.zh-CN.md)
- [多文档](DOCUMENT-MANAGEMENT-PRD.zh-CN.md)
- [独立 Web](WEB-NOTES-PRD.zh-CN.md)
- [统一数据合同](DOCUMENT-DATA-ARCHITECTURE.zh-CN.md)
- [端到端链路](USER-ACTION-PIPELINE.zh-CN.md)
- [时序图](document-sync-timeline.svg)
- [手机原型](mobile-preview.html)、[Web 原型](web-preview.html)（下载 HTML 用浏览器打开；GitHub blob 页只显示源码。两端联动需同一浏览器同源，本地文件来源的存储规则不保证共享）
- [验收矩阵](ACCEPTANCE-MATRIX.zh-CN.md)、[设计评审](DESIGN-REVIEW.zh-CN.md)
- [下一阶段差量执行](NEXT.md)

原型使用虚构文本和浏览器本地存储，模拟录音/修复/投递/云同步；不使用真实账号、网络或正式数据。并行语音段仅用于演示，队列非生产持久化。不要以演示覆盖原产品。预览通过用户试用、浏览器实际导航与正式回归后再批准合并。

验证：受控 Chromium 内容载入 + 存储适配器 14 组成功（含双端模拟同步），真正 URL/file:// 导航被运行环境策略阻止；正式设备、SQLite migration、系统反馈、真实投递和生产同步未验收。原型代码及截图证据另行交付；此文档提交本身不是 UI 发布门禁。

