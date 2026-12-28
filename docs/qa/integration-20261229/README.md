# 语链源码集成回归

此分支供独立检出和复测，未通过发布验收。未变更日用主分支、手机安装、签名、配对或真实投递。保留了各来源原有的历史记录。

| 范围 | 来源与复核 |
| --- | --- |
| 云海 QA10 | [构建与测试范围](../cloudsea-0.1.20-10/README.md)。移动端树与标签 v0.1.20-cloudsea.10 相同，包含配套 Go 客户端。整棵 apps 树还包含下面的网页和木鱼。 |
| 目录二期 | [迁移路径](../../preview-migration.zh-CN.md)，基于 c0ca879。13 个公开入口离线加载无错误，14 个原稿摘要按原清单核对。检出应保留相对符号链接。 |
| AI 许愿和木鱼手机 A | [主题目录](../../../apps/wooden-fish/theme-packs/ai-wish/README.md)基于 5d81654。手机 A 仅带应用源码、测试、媒体清单和文档增量。见[构建与验收方法](../../../apps/wooden-fish/mobile/README.md)。 |

## 复测方法

使用 Node.js 22.13 或更高版本和项目锁定的依赖。浮层测试需要可由 Node 加载的 Playwright 和 Chromium。在移动端目录执行下列命令。

```sh
cd apps/voice-input-mobile
npm run typecheck
npm test
node --test --test-concurrency=2 tests/{focused-voice-overlap,cloudsea-contract,cloudsea-labels,overlay-layout,gesture,blind-feedback,gesture-haptics,sf04-capture-feedback,receiver-connection-feedback,receiver-discovery-web}.test.cjs
```

本次移动端类型检查与 npm test 通过。上述专项在本机通过 172 项，包含重叠用例，不合并计分。QA10 的组件几何复核仍有 5/22 个字心落在远档。全屏和半屏的二级标题判为一级，三级判为四级，全屏单换行判为双换行。该模型以语音区中心为起点，向下远档阈值取 100，未触摸实体手机。实麦、原光标读回和实际音频路由仍须单独验证。

从仓库根运行 `node --test apps/wooden-fish/theme-packs/ai-wish/catalog.test.cjs`，源码检出可以完成四项目录测试。木鱼网页的四张基础图、六份音效和两张可选许愿图见 [manifest.json](../../../apps/wooden-fish/mobile/manifest.json)。由有权访问原件的人员通过非公开渠道分别提供 R2 与许愿目录，存放在仓库之外。构建脚本校验摘要。禁止提交生成页、音频、原图和测试截图。

本机构建的五款单页与历史验收 SHA-256 一致。四组移动布局及场景检查通过。首轮首击测试出现 1500 毫秒内未捕获波峰的超时，长按套件也有失败。后续复测需分开记录，历史成绩只对应当时的运行。网页使用隔离浏览器和音频信号探针，无法据此判断扬声器延迟。
