# Voice Input · Interaction Lab

独立可视化研发测试台，**不是正式 App 的功能或第二个产品原型**。恢复 94bb245 版本曾混入产品界面的七种体验场景，将控制放在手机外部。使用实际 R2.4 产品预览的构建结果，不复制实现或状态机。唯一正式产品入口仍为 `apps/prototype-preview/voice-input.html`。

## 构建与打开

在仓库根目录执行：

```sh
python apps/prototype-preview/research/multi-segment-refinement/r24/build_r24.py apps/prototype-preview/voice-input.html /tmp/voice-input-r24-clean.html
python apps/prototype-preview/tests/interaction-lab/build_interaction_lab.py /tmp/voice-input-r24-clean.html /tmp/voice-input-interaction-lab.html
```

用本地浏览器打开生成的 `/tmp/voice-input-interaction-lab.html`。单一 HTML 自包含，无需网络。仓库同时保留已验收的独立生成成品 [voice-input-interaction-lab.html](voice-input-interaction-lab.html)，可直接下载并在本地浏览器打开；它仅是测试台快照，不是第二个正式产品入口。更新候选后使用生成器重新生成并验收，不手工修改生成文件。每次独立场景前可点击“重新开始”，不会修改正常文稿或配置。预览使用 opaque-origin sandbox iframe；外部桥接仅在生成的测试台副本注入，产品源码没有增加场景控制，CSP 禁止外连。模拟 AI 授权仅对隔离测试环境有效。

## 操作

1. 左侧真实候选手机界面直接按住/拖动/松开手柄。
2. 右侧选择模拟电脑，选择三种设备列表策略，实际操作手柄对比。
3. 右侧七种场景：普通输入一段、连续六段（乱序/失败/审阅）、AI 手动确认、AI 自动采用并恢复原文、发送至电脑、识别失败、投递失败。
4. 当前模拟状态显示目标、录音、列表可见性、段状态和模拟回执。查看语音段可打开原产品审阅界面。

## 设备隐藏策略（实验，不是已批准产品合同）

- 当前 R2.4-A 固定层级：原几何位置及记录锁定不变。
- 录音淡出，松手恢复：保留录音前的列表折叠状态。
- 推荐候选：录音淡出，松手后保持隐藏；当前目标继续显示在原顶部状态，原顶部设备按钮可主动展开。避免连续输入时反复闪现。取消录音也暂时保持隐藏；这是待确认的实验默认。设备切换始终是明确操作，不改变在途段冻结的目标。
- 仅 opacity 动画（140ms，逐项间隔 18ms，最多 54ms），不改变 display、几何坐标、节点身份或列表滚动；隐藏列表不接受指针/焦点；尊重减少动态效果的系统偏好。以上为测试台注入实现，不写入正式 HTML。真实用户验证后再决定是否迁移。

## 验收

```sh
python apps/prototype-preview/tests/interaction-lab/test_interaction_lab.py /tmp/voice-input-interaction-lab.html /tmp/voice-input-lab-evidence
```

需要 Python Playwright/Chromium，可用 CHROMIUM 指定 Chromium 路径。15/15 通过：隔离边界、三种策略、额外三种尺寸（320×480、360×640、430×932；默认390×844）、七种场景、零 pageerror。实测设备按钮矩形录音前/中/后完全相同，推荐方案保持隐藏并可手动恢复，自动采用后可恢复原文。测试源产品 SHA256 33531dc53645b5b5471d5008faed1c687217d50580c481682041e2de1fb2aabf；生成测试台 SHA256 692189e02e9dbe59c7cb710b1f0eaed43c0c3b3964c57d5ea619b0e60e2f9c95。证据见 [interaction-lab-results.json](interaction-lab-results.json)。浏览器环境限制 file:// 和 localhost 导航，实测使用 Chromium set_content 加载完整 HTML；真实用户宿主、原生触控、真实识别/AI/投递及产品评分未验收。旧 UX_GATE_PENDING 不变。

下次只依据用户的实际操作反馈选择隐藏策略，并按既有设备专项矩阵及产品验收门禁复测，不重新设计菜单、不新增产品测试按钮、不把独立测试台当成正式 App。
