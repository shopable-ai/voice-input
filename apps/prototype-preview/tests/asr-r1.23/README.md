# R1.23 参考模型与原始测试证据
2026-12-01；任务 VOICE-INPUT-R1.23-ASR-DELIVERY-AUDIT。

## 原始证据
- reference_model_test.py：上轮交付包原始独立 Python 模型，非生产代码。
- MODEL-TEST-RESULT.txt：原始运行日志（26/26，0.003s）。
- Python 3.10+，无依赖。复跑：python3 apps/prototype-preview/tests/asr-r1.23/reference_model_test.py
- 补存时在 Python 3.13.5 重新运行：26/26，0.002s，OK。
- 原始包 SHA-256：脚本 c54842ad462253f0b189af4615c17cd6cb279fe467d27f2cabd635feaf23eaea；日志 f4f444246be523e62cab7b34c05e3ee1b7381dcdd79c4ec522ca600ba11e82ca。
- 预期 Git blob：脚本 8a1f284567619dde8b8845b372214eb5e13254cd；日志 cc57a0ba8ce24a0f69ecfe82b9c50542d48d65bd。
- 其余正式文档以本仓库 PRD.md、TEST.md 及 ASR-*.zh-CN.md 为唯一真相；无需将离线 ZIP 中的差异版本、README、旧包校验表再次复制到仓库。

## 补充反方探针（实际执行）
运行 python3 apps/prototype-preview/tests/asr-r1.23/probe_model_limits.py。2026-12-01 Python 3.13.5 输出：
```
PROBE-01 later queued segment can dispatch first: True
PROBE-02 UNKNOWN permits retry without effect-status proof: True
PROBE-03 suffix-only undo permits edited document: True
```
True 表示发现参考模型的安全缺口，而不是通过生产验收：
- P01 同目标按序形成队列不等于按序实际派发，request(b) 能越过 a。生产需每目标单一派发权、CAS 与序列门禁。
- P02 旧模型把内存接收账本的同 ID 重试简化为 UNKNOWN 可重新 request。生产必须区分只查询/同 ID 协议重传（接收端保证不再次应用）与重新执行 OS 注入；效果未明不可再次执行。
- P03 后缀相同不能证明文档版本/位置/归属；必须有文档 revision、事务日志和条件逆操作，冲突默认拒绝。
- 原 26 项并不覆盖真实 rpl/rg、generation、音频、权限、持久化、真实计时器、崩溃或电脑 OS 输入。T04 仅重复 final；T07 仅 revision；T19 为内存账本；T22 仅后缀冲突；T25 为内存离线保留。不得从模型移植任何未满足正式合同的逻辑。
- 三个缺口纳入下一轮生产负向回归；保持原始模型不变以保留审计历史。R1.24 不以修饰参考模型或提高模拟通过率替代真实实现。
