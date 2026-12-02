# Voice Input · Interaction Lab R2

**状态：R2 实现候选；浏览器全量复验未完成，不能判定 95 分通过。** 本目录是独立测试工具，唯一正式产品入口仍为 `apps/prototype-preview/voice-input.html`。所有识别、模型调用、投递为模拟。本轮不修改正式产品、RN、ASR、桌面接收器。基线 10ddf81bfa5a1327edcc03fa6d4d99764cf374db。

## 运行

`voice-input-interaction-lab.html` 为完整自包含成品。下载后用浏览器打开。生成器使用原 R2.4 候选及原状态机；`lab-shell.template.html` 仅为生成模板，不能单独打开作为产品预览。

```sh
python apps/prototype-preview/research/multi-segment-refinement/r24/build_r24.py apps/prototype-preview/voice-input.html /tmp/voice-input-r24-clean.html
python apps/prototype-preview/tests/interaction-lab/build_interaction_lab.py /tmp/voice-input-r24-clean.html /tmp/voice-input-interaction-lab.html
cmp /tmp/voice-input-interaction-lab.html apps/prototype-preview/tests/interaction-lab/voice-input-interaction-lab.html
python apps/prototype-preview/tests/interaction-lab/test_interaction_lab.py /tmp/voice-input-interaction-lab.html /tmp/voice-input-lab-evidence
```

Playwright/Chromium；CHROMIUM 指定浏览器路径。用实际浏览器文件打开及嵌入宿主另行验证。旧 R1 的 15/15 是历史证据，不是 R2 结果。此次生成成品由现有自包含快照精确解码、替换原注入桥接并重新编码；Python 重建一致性仍需 cmp 实测。

## 信息架构决策（设计审查，不是假称用户实测）

A 按功能：便于工程定位，首次体验需要理解 ASR/AI/投递分类。B 按真实场景：从正常使用到复杂情况，最符合先理解后比较；作为主结构。C 按设计问题：便于专题决策，但初次使用抽象；用于独立设备策略比较、场景正确/错误标准。B 主导航 + C 场景内观察标准，不增加仪表盘。R1 点击即触发 → R2 先选择、读操作/观察点/正确结果，再显式运行；每次运行独立重置 iframe，避免上次阻塞。R2 默认使用 A 设备基线避免把未批准 C 作为产品结论；比较区仍保留三种策略。

## 场景与价值

| 场景 | 产品需求/目的 | 操作和观察 | 正确 / 缺陷 | 归属 |
|---|---|---|---|---|
| 第一次输入 | 本地存稿 | 运行/按手柄，看文稿 | 非空单段 / 丢段、错发 | 产品路径，外部构造 |
| 正常连续三段 | 不逐段管理 | 运行，看文稿 | 顺序完整 / 弹窗、丢段 | 独立正常基线 |
| 上一段修复时继续录音 | 后台处理不阻塞 | 运行后按手柄，观察段数 | 可续录 / 手柄锁死 | 产品真实手势 + 延迟夹具 |
| 后段提前完成 | 保持口述顺序 | 观察等待前段及最终文稿 | 按序提交 / 越序 | 异步夹具 |
| 六段综合 | 压力及人工控制 | 打开六段逐项审阅 | 各段保留 / 未确认提交 | 原综合回归 |
| 术语与混说 | 可解释纠错 | 查看原文、差异、采用 | 有依据可核对 / 原文丢失 | 审阅产品路径，样例模拟 |
| 自动采用与恢复 | 低干扰、可逆 | 恢复原文 | 仅目标段恢复 / 错改 | 产品交互，模拟授权 |
| 同音歧义 | 保护原义 | 开启自动采用夹具，看待审阅 | 不猜词 / 直接提交 | 风险反例 |
| AI 修复失败 | 降级保留 | 采用原文或重试 | 原文可用 / 丢文字 | 故障夹具 |
| 发送电脑 | 目标投递 | 看顶部目标和模拟回执 | 一条原目标回执 / 错投 | 模拟回执，不是真送达 |
| 识别失败 | 不写空文稿 | 看失败详情 | 无空文稿 / 伪成功 | 故障夹具 |
| 投递失败 | 原目标可靠重试 | 点击重试原目标 | 单一回执 / 重复或改投 | 故障夹具 |

辅助控制：四种视口用于响应式检查，真实固定宽度，窄容器在预览区横向滚动；重新开始仅重建隔离 iframe；选择模拟电脑和查看语音段均复用原产品功能。所有运行状态取自原队列，不是按预期文字造结果。解释在场景内，实际结果另区，详细差异按需展开。保留原七场景。

## 设备策略（只在实验副本）

A：现有固定层级；B：录音期间逐项淡出，松手恢复录音前折叠状态；C：逐项淡出，结束后保持隐藏，手动展开后下一次录音再次隐藏。原始桥接基于 opacity、inert 和原节点，不改变产品布局；顶部目标应一直保留，取消、识别失败及修复阶段沿用策略，原目标冻结。C 是低干扰假设，不是最终推荐。以相同目标、视口及两次真实手柄操作，记录前/中/后矩形、重复显示次数、折叠恢复、异常及主观反馈；三种策略的最终评分待真实比较。禁止直接迁移至正式产品。

## 独立逻辑证据

本轮实际执行原始产品队列、文本修复及测试台场景调度器的 JavaScript 隔离检查，12/12 通过（含原六段综合夹具）。真实函数复用；虚拟时钟、文稿写入、回执及固定 URL 适配为测试替身，不代表浏览器操作。可用 `node apps/prototype-preview/tests/interaction-lab/test_interaction_lab_core.js` 在本地复现（本地 Node 命令本轮未执行）。

## 证据和未完成门禁

- R1 历史记录见 `interaction-lab-results.json` 的历史字段；R2 当前状态见其中 R2 字段。
- R2 增补正常序列、乱序独立、续录、歧义、AI 失败、选择无副作用、窄容器测试；保留原三策略、视口、七场景和隔离用例；扩充两段连续真实手柄、节点身份、目标名称、pointercancel 和 B 原折叠状态恢复，以及识别失败后取消再输入。未实际执行完整 HTML 的 Chromium 回归，不能报告通过数。
- 本轮 GitHub API 可读取并写入；运行环境无法从 GitHub raw/clone 获取完整 HTML，CodexPro 连接失败。没有真实新截图、没有真人体验评分。不得伪造 95 分或将历史证据冒充当前。
- 待验证：真实浏览器和嵌入宿主，三策略连续两段/取消/失败/折叠/目标稳定矩阵；AI 修复实际结果、恢复、视口、键盘焦点及产品边界；人工场景理解和视觉评价。十个独立百分制维度及平均值在证据齐备后评分，低于 95 不通过。UX_GATE_PENDING 维持。
