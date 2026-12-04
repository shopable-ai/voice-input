# R3.2.1 · 逐段直投 + 快捷指令（纠偏后六张业务图）

旧 R3.2 整稿累计、手机独立任务模式时序已废止；[R3.2 旧版完整历史快照](https://github.com/shopable-ai/voice-input/tree/de96d0ef1a32d2e3ac2cd1bd8b53c929509e418e/apps/desktop-receiver/research/voice-command-ai-bridge/)。本图为既有业务合同与新增候选差量，非已运行。

![核心业务架构](core-product-architecture.zh-CN.svg)

## 1. 核心流程
```mermaid
flowchart TD
 A[原手机按住说话 拖动 松手] --> B[原本段确认与 ASR final]
 B --> C{受控快捷指令候选?}
 C -->|普通段| D[原修复 Markdown 与最终快照]
 D --> E{原起录目标}
 E -->|本地| F[本地文稿]
 E -->|电脑| G[原 v1 outbox 每段发送]
 G --> H[接收器 原绑定与焦点校验]
 H --> I[Codex 或其他编辑器 原逐段插入]
 C -->|保留语法| J[明确意图及本机授权]
 J --> K[固定快捷动作]
 K --> L[验证结果及输入目标就绪]
 I --> M[原文字回执]
 L --> M
 M --> N[手机声震反馈]
```

## 2. 原普通逐段时序（不变）
```mermaid
sequenceDiagram
 participant U as 用户
 participant P as 手机
 participant R as 接收器
 participant C as Codex
 U->>P: 选择已配对电脑
 loop 每个有效语音段（十段即十次）
 U->>P: 按住说话 拖动 松手
 P->>P: 原 final 修复 格式化 逐段持久快照
 P->>R: 自动发送本段 原v1和段ID
 R->>R: 原目标/绑定/焦点校验
 R->>C: 插入本段文字
 C-->>R: 读回或未知
 R-->>P: 本段原回执
 P-->>U: 对应结果反馈
 end
 Note over C: 提示词已在 Codex 输入框 不是手机任务草稿
 U->>C: 使用 Codex 自身提交操作
```

## 3. 历史功能映射
```mermaid
flowchart LR
 A[旧 config 4搜索 3应用 3目录] --> B[现有 Go PlanAction 三类规划]
 B --> C[补规则授权 launcher 可信回执]
 D[旧 TextHelper 文本输入] --> E[现有 v1 native_input 不变]
 E --> F[Codex 普通文本框兼容性待验]
 G[固定新对话快捷动作] --> H[复用已授权 OpenDesk 或本机UI能力 待验证]
 H --> F
```

## 4. 特殊语音分流（同一录音入口）
```mermaid
flowchart TD
 A[确认单段原始 ASR final] --> B{已启用保留指令语法候选?}
 B -->|否| C[原文字流程 不执行动作]
 B -->|是| D[精确匹配规则及参数]
 D --> E{唯一有效且有明确意图?}
 E -->|候选未确认| F[独立确认 或 按原文输入]
 F -->|原文| C
 F -->|确认| G[独立 action intent]
 E -->|已明确授权的低风险直达规则 候选| G
 E -->|歧义或未授权| H[保留原文 不执行]
 G --> I[桌面二次校验及幂等]
 I --> J[单次固定动作]
```

## 5. Codex 新对话及连续录入（替换旧任务创建时序）
```mermaid
sequenceDiagram
 participant U as 用户
 participant P as 手机
 participant R as 接收器
 participant C as Codex
 U->>P: 说保留指令 打开 Codex 松手
 P->>R: 经明确意图及授权的固定动作
 R->>C: 打开或激活
 C-->>R: 实际应用/窗口证据
 R-->>P: 已打开或失败/未知
 U->>P: 说保留指令 Codex 新对话 松手
 P->>R: 确认后的单次动作ID
 R->>R: 排空前序文本 验证原绑定与非空草稿保护
 R->>C: 已验证的新对话操作
 C-->>R: 新输入界面证据
 R->>R: 按原授权验证绑定 否则要求重绑
 R-->>P: 新对话界面及输入就绪或未就绪
 loop 每段普通录音
 U->>P: 说话 松手
 P->>R: 原有逐段文字投递
 R->>C: 向已验证文本框插入本段
 R-->>P: 原文字回执
 end
 U->>C: 使用原有提交
 Note over C: 新对话界面不等于持久任务已创建
```

## 6. 状态及防误投
```mermaid
flowchart TD
 A[同目标按序接收动作或文字] --> B{授权 目标 版本有效?}
 B -->|否| C[拒绝 保留原文]
 B -->|是| D[原有或扩展的持久幂等账本]
 D --> E[执行固定动作或原插入]
 E --> F{有可信后置证据?}
 F -->|已插入| G[本段文字已输入]
 F -->|已打开但未就绪| H[应用已打开 需要验证或重绑]
 F -->|已验证新输入框| I[快捷动作完成 允许后续正常段]
 F -->|明确未执行| C
 F -->|未知| J[UNKNOWN 锁定原操作 后续段原pending]
 J --> K[查询或人工核对 禁止重发改投]
```
