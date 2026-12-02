# 端到端操作链路与失败处置

手机按下 → 冻结目标/文档/配置 → ASR → 受门禁保护的 AI 修复 → 手势 Markdown 格式 → 按序本地提交或既有电脑投递 → 可选同步 → Web 读取/编辑 → 手机获取新版本。
 
| 环节 | 输入 → 输出/状态 | 失败及验收 |
|---|---|---|
| 启动 | db + lastActiveDocId → VOICE_READY | 迁移失败保留旧库、无登录阻塞；检查原 draft/待确认 |
| 起录 | pointer/lease + active id + target + generation → immutable reservation | 权限/资源失败反馈；禁导航捕获；操作 ID 唯一 |
| ASR | 冻结音频段 → raw / timeout | 失败不提交；迟到/取消忽略；原机制反馈 |
| AI 修复 | raw+版本+profile+格式 → candidate / fallback / review | 保留原文；未经批准不得自动采用；模型慢不得改变已冻结目标 |
| 排版 | 最终采用文本 + 松手 format → immutable Markdown | 顺序按 doc+generation+seq；取消不写，失败留待重试 |
| Local commit | reservation + CAS → 本地 revision + snapshot + 可选 outbox | 事务失败不显示成功；重复同 ID 不追加；切文档回写原 ID |
| Delivery 分支 | 冻结 target/auth + payload → 独立 receipt | UNKNOWN 查询凭据、不盲重发；不触发云同步；继承盲反馈 |
| 云 push | opt-in + 已提交本地 op → ACK/冲突/离线 | 断网保留 outbox，退避；丢 ACK 同 ID |
| Web pull | cursor → 已确认远端版本 | 有本地未决时冲突，不覆盖；cursor 原子提交 |
| Web 编辑 | base + Markdown → 本地版本/候选 | 保存失败停留；AI 采用必须匹配版本 |
| Web push / phone pull | CAS+receipt → 手机读取新版本 | 并发则保留两版；手机待处理段不串写；删除冲突不复活 |

示例 A：录音在 A，松手后修复中；在 B 编辑，不改变 A 冻结身份；A 回包只写 A（有待决 A 编辑时锁或进入冲突，不改写 B）。示例 B：手机离线修改 A@serverVersion1；Web 更新为2；手机恢复联网以1提交返回 CONFLICT；保留本地副本并接受远端2或手工合并重新提交；任何一步不发送电脑。示例 C：同一电脑目标前一段 UNKNOWN，后一段等待该目标顺序；另一个目标独立；云同步不解除 UNKNOWN。

[可视化时序](document-sync-timeline.svg)

