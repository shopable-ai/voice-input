# R3.2 核心架构总览与六张业务图（候选设计，不代表已运行）

## 0. 核心产品方向总览

![核心业务架构](core-product-architecture.zh-CN.svg)

此 SVG 保留对话中用户认可的三分支架构示意，供产品需求、研发与后续方案审查统一引用。下方六张业务图展开实际流程及异常边界。

## 1. 核心业务流程
```mermaid
flowchart TD
 A[手机选择本地或电脑] --> B{用户明确选择指令或任务?}
 B -->|否| C[原有录音 手势 Markdown 修复]
 C --> D[原有本地文稿或文字 v1 投递]
 B -->|快捷指令| E[选择预设或一次性说指令]
 E --> F[确认固定规则与授权]
 F --> G[本机搜索 打开应用或目录]
 B -->|AI草稿| H[固定电脑 项目 会话]
 H --> I[多段录音 修复 按序合成]
 I --> J[明确提交一次]
 J --> K[已有 Codex 执行及审批]
 D --> L[真实状态回执]
 G --> L
 K --> L
 L --> M[手机声震及状态]
```

## 2. 用户操作时序
```mermaid
sequenceDiagram
 participant U as 用户
 participant P as 手机
 participant R as 接收器
 participant A as 目标应用
 U->>P: 普通按住说话拖动松手
 P->>P: 既有识别及最终段
 P->>R: 文字 v1 原 operationId
 R->>A: 仅文字插入
 A-->>R: 读回或未知
 R-->>P: 原文字 receipt
 U->>P: 更多→快捷指令→明确规则
 P->>R: 独立动作意图及授权代
 R->>R: 校验与持久记账
 R->>A: 固定动作
 R-->>P: 证据级结果
 P-->>U: 成功/失败/未知
```

## 3. 历史映射
```mermaid
flowchart LR
 A[旧 config 4 搜索] --> D[Go PlanAction search 已有]
 B[旧 config 3 应用] --> E[Go 固定应用 已有规划]
 C[旧 config 3 目录] --> F[Go 固定目录 已有规划]
 D --> G[本机规则授权与 launcher 待新增]
 E --> G
 F --> G
 H[旧 TextHelper] --> I[现有 v1 native_input 已有]
 J[OpenDesk AX 草稿] --> K[Codex 草稿 复用待验]
 K --> L[任务提交与继续 待证]
```

## 4. 指令分流
```mermaid
flowchart TD
 A[ASR final] --> B{是否显式控制录入?}
 B -->|否| C[普通正文绝不解析]
 B -->|AI草稿| D[只追加草稿正文]
 B -->|固定规则已选| E[校验参数与目标]
 B -->|一次性说指令| F[原始 final 严格字面匹配]
 F --> G{唯一且明确?}
 G -->|否| H[保留原文 不执行]
 G -->|是| I[读出或显示规则和目标]
 I --> J{明确确认?}
 J -->|否| H
 J -->|是| E
 E --> K{授权与版本有效?}
 K -->|否| H
 K -->|是| L[独立动作 operationId]
```

## 5. Codex 任务创建时序
```mermaid
sequenceDiagram
 participant U as 用户
 participant P as 手机草稿
 participant R as 接收器
 participant C as Codex适配
 participant X as 日常桌面Codex
 U->>P: 选择已授权电脑和项目 新建或继续
 loop 多段口述
 U->>P: 按住说话松手
 P->>P: 按序保存 final 修复及原文
 end
 U->>P: 明确提交（不是正文）
 P->>P: 冻结 draft revision/hash
 P->>R: 唯一提交 ID
 R->>R: 身份/权限/版本/目标持久预记账
 R->>C: 单次提交冻结提示词
 alt 已验证协议
 C->>X: thread/start 或 resume + turn/start
 X-->>C: thread/turn 真实证据
 else 仅草稿能力
 C->>X: 经验证 composer 写入一次
 X-->>C: 精确读回草稿
 end
 C-->>R: 已提交/仅草稿/拒绝/未知
 R-->>P: 持久回执
 P-->>U: 分级反馈
 Note over X: 实际执行和敏感操作审批归 Codex
```

## 6. 结果处理
```mermaid
flowchart TD
 A[持久接受原 operationId] --> B{副作用是否开始?}
 B -->|明确未开始| C[失败 保留原稿]
 B -->|可能已开始| D{有可信后置证据?}
 D -->|真实草稿| E[草稿已插入 未提交]
 D -->|真实任务/动作| F[已提交或已打开 不是任务完成]
 D -->|缺失或断线| G[UNKNOWN 冻结原 ID]
 G --> H[仅查询或人工核对]
 H --> D
 C --> I[明确重新选择后才可新尝试]
 E --> J[用户在 Codex 确认提交]
 F --> K[可选查询执行中/完成/失败]
```
