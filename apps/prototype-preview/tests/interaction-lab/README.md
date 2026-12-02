# Voice Input · Interaction Lab R3

**状态：R3 Chromium 21/21 通过；真人 UX 与独立评分门禁仍待验收。** 被测提交 `625d0afb6eacd298bd506429eec890faa7373e49`。详见 [本轮实际验收与可下载成品](R3-BROWSER-ACCEPTANCE.zh-CN.md)。 本轮基线 `53f5c66129edc8bc25044eed30349a0e334aa6aa`，正式 HTML blob `6f83da9df369c9f5ec472717a747871ba35e3f66`。独立实验；不改正式产品、原生 ASR、模型、电脑接收器或生产授权。

## 如何直接体验

下载完整 [voice-input-interaction-lab.html](voice-input-interaction-lab.html)，保存为 HTML 后用浏览器打开。它是自包含成品，而非 GitHub 源码页。默认本地原样输入。要观察完整修复链，选择「已配置的模拟电脑」「模拟 AI 自动纠错（实验授权）」「延迟与乱序」，在手机中实际按住手柄、松开，连续三次。第二段先就绪，第三段可以继续录音，但同一目标依次模拟应用。无需逐段审阅；异常才通过原有语音段界面处置。首次发现是在空实验中打开原模拟扫描/添加页面，不等于第一段录音，不代表真实授权。

## 实现与边界

遵循 [执行契约与时序图](../../research/multi-segment-refinement/USER-ACTION-PIPELINE.zh-CN.md)。下一段条件在真实 pointerdown 时绑定到 captureId，在原 commit 时使用原 setNext 夹具。原 r23 队列、目标冻结、原文、修复保护、Markdown、模拟回执和 BF 事件均复用；队列通知处仅增观察钩子，实时图取实际状态时间而非设计秒数。保护反例只注入错误候选，仍由原保护门禁裁决。旧夹具折叠在高级回归、三种设备策略保留为实验。隔离内存、CSP 零网络；允许原确认弹窗但禁止 same-origin。默认原样，不自动开启真实 AI 或投递。

## 运行与验证

```sh
python apps/prototype-preview/tests/interaction-lab/build_interaction_lab.py apps/prototype-preview/voice-input.html /tmp/voice-input-interaction-lab.html
cmp /tmp/voice-input-interaction-lab.html apps/prototype-preview/tests/interaction-lab/voice-input-interaction-lab.html
node apps/prototype-preview/tests/interaction-lab/test_interaction_lab_core.js
python apps/prototype-preview/tests/interaction-lab/test_interaction_lab_r3.py apps/prototype-preview/tests/interaction-lab/voice-input-interaction-lab.html /tmp/voice-input-lab-evidence
```

专用 Actions 工作流已真实执行并成功生成 8 张 Chromium 截图、结果 JSON 与完整 HTML artifact；Python 重建 cmp、Node 12/12、R3 Chromium 21/21 通过。实际结果与截图下载见 [验收记录](R3-BROWSER-ACCEPTANCE.zh-CN.md) 和 `r3-implementation-results.json`。MP-01/02 实际三段手柄及乱序；MP-03 冻结目标和首次模拟发现；MP-04 取消/迟到/错误；MP-05 原文、词库、模拟候选、保护；MP-06 重试和未知；MP-07 BF 模拟；MP-08 file://、截图；MP-09 三策略与隔离；MP-10 真模型和真机不属于本 Lab。真人评分与原生验收独立。唯一差量入口 [NEXT.md](NEXT.md)。

## 历史 R2 / R2.5 说明（原记录保留，不作为 R3 通过证据）

# Voice Input · Interaction Lab R2

**状态：R2 实现候选；浏览器全量复验未完成，不能判定 95 分通过。** 本目录是独立测试工具，唯一正式产品入口仍为 `apps/prototype-preview/voice-input.html`。所有识别、模型调用、投递为模拟。本轮不修改正式产品、RN、ASR、桌面接收器。基线 10ddf81bfa5a1327edcc03fa6d4d99764cf374db。


## R3 · 用户动作优先（已确认方向，待实现与浏览器验收）

用户复审否决 R2 默认分类，指出首次一段与连续三段本质为同一操作，修复/乱序是软件自动行为；源码链接也不能作为运行预览交付。后续以 [可视化执行契约](../../research/multi-segment-refinement/USER-ACTION-PIPELINE.zh-CN.md) 为设计参考。R2 的十二夹具及测试证据完整保留，下面的 R2 信息架构是历史候选而非批准方向。R3 仅将测试条件接到实际手机手柄动作，并观察从原始转写到最终模拟投递的结果；默认不要求用户管理后台任务。提供可真正打开的完整 HTML 与截图，未通过不得声称95分。正式产品/原生/服务不在本轮 Lab 修改范围。

## 运行

`voice-input-interaction-lab.html` 为完整自包含成品。下载后用浏览器打开。R2.5 生成器直接使用正式 voice-input.html 及其状态机（旧 R2.4 构建器仍是固定历史基线，不对新 main 强行重放）；`lab-shell.template.html` 仅为生成模板，不能单独打开作为产品预览。

```sh
python apps/prototype-preview/tests/interaction-lab/build_interaction_lab.py apps/prototype-preview/voice-input.html /tmp/voice-input-interaction-lab.html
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

## R2.5 盲操作反馈补充（不替代 R3）

在现有独立测试台内增补失败、未知、取消、等待及连续段反馈夹具；显示事件类别、段 ID、阶段、证据等级、声音/震动调度状态。iframe 的存储为隔离内存，仅模拟保存和回执，不能接触正式文稿或真实电脑。R2.5 Chromium 专项验证通过（包含独立生成 HTML 的加载及日志），全量 R3 用户体验及物理反馈不因此通过。见 [实施证据](../../BLIND-FEEDBACK-ACCEPTANCE.zh-CN.md)。
