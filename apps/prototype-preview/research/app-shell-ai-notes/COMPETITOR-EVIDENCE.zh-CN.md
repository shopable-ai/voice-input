# 竞品证据与决策 · 2026-12-03
官方页面核对；未安装产品或用真实账号操作。以下是可观察行为，不推断内部数据实现，不以宣传语替代工程验证。

| 产品/官方链接 | 证据 | 决策/限制 |
|---|---|---|
| Wispr Flow [导航 2026-11-26](https://docs.wisprflow.ai/articles/5096240724-navigating-the-wispr-flow-app-desktop-ios-and-android)、[首次输入](https://docs.wisprflow.ai/articles/6409258247-starting-your-first-dictation)、[粘贴失败](https://docs.wisprflow.ai/articles/7971211038-fix-text-not-pasting-after-dictation) | 其他 App 内快捷/键盘/bubble 直接输入；Hub 历史独立，失败可复制/重试；剪贴板备份 | 独立输入记录与失败恢复，设置非主路径；不照搬同端粘贴、历史留存默认 |
| Flow [隐私](https://wisprflow.ai/privacy)、[本地/云/分享控制 2026-11-21](https://docs.wisprflow.ai/articles/9609615338-private-cloud-sync-and-data-sharing-preferences-in-wispr-flow)、[入门](https://docs.wisprflow.ai/articles/2772472373-what-is-flow) | 本地历史可关闭/24h删除；训练与云存储区分，云处理并不等于历史保存；入门需账号 | Voice Input 本地模式不强制账号是自主取舍；模型授权、云文档授权、历史留存分别控制 |
| Superwhisper [版本记录](https://superwhisper.com/changelog) | 2026-11-30 v3.5.1 改善实时后粘贴，v3.5.0 历史含处理状态；2026-01 v2.9.0 离线 Parakeet、云模型、自动粘贴配置 | 模型管道后台化、尽量保存失败文本；不照搬会议、复杂模式 |
| Remote Mouse [产品](https://www.remotemouse.net/)、[FAQ](https://www.remotemouse.net/faq)、[配对](https://www.remotemouse.net/downloads/) | 手机无线输入电脑，语音输入；Android IME buffer 按 Enter 提交；手机与电脑 helper 配对 | 设备身份与输入独立，LAN 权限；不照搬鼠标/电源等面板，不假定该产品有 AI 纠错或回执 |
| Google Keep [创建编辑](https://support.google.com/keep/answer/2888246?co=GENIE.Platform%3DDesktop&hl=en)、[归档恢复](https://support.google.com/keep/answer/6262765?hl=en)、[双栏](https://support.google.com/keep/answer/2888240?co=GENIE_PLATFORM%3DAndroid) | 简单新增/完成、归档、置顶、大屏双栏 | 快速文档列表，低频管理不进语音首页 |
| Simplenote [主页](https://simplenote.com/)、[官方帮助](https://simplenote.com/help/) | 多端自动更新，无日常同步按钮、搜索、Markdown、导出、Web 反映已同步到服务端的内容；离线有平台条件 | 轻量 SaaS 参考；不必复制全部离线和版本历史；网页是否可离线不能推断服务端技术 |
| Notion [离线帮助](https://www.notion.com/help/use-pages-offline) | 下载特定页面后移动/桌面离线、后台更新、某些冲突存在风险；Web 不提供该离线能力 | 离线按需而非默认构建完整本地副本；不照搬块数据库、团队空间 |
| Todo User [历史审计](LEGACY-TODO-USER-AUDIT.zh-CN.md) | 源码固定提交；document.vue 列表编辑、document-api 增改查、document-ai.vue 切换前保存保护 | 复用行为，不复用旧依赖、分类体系、服务端未知合同 |

回答：语音不必依赖正式文档；历史与长期文稿分离。失败恢复需要必要持久化，而不是一切同步。服务端仅存明确创建的正式文档；同步正常时无需手动管理。登录仅拦截需要账号的服务；不是所有竞品均免登录。左抽屉少入口、Web 双栏可收起。没有观察到足以证明任一竞品内部采用某一数据架构的证据。
