# R1.23 错题库与反方审计
以下为静态推导/参考模型，不是假称线上事故。新增实际失败先写回归再修复。
R01 Java直接对象→旧JSON.parse；适配器fixture覆盖驼峰/下划线/空终态/错误（历史25a6b724）。
R02 A release→600ms发送→A final；不可二次提交。
R03 A release→B start/release→A迟到；禁止共享缓存、按段身份及目标序。
R04 旧文稿含同句→rpl；只修本段草稿，禁止全文replace。
R05 空识别+上滑+权限/10118/异常；不是可信静音，不删上一段。
R06 A等待期间切设备；不可改变冻结目标；身份失效不改投。
R07 电脑已输入但ACK丢失；不换ID、不盲重试；OS非事务窗口UNKNOWN。
R08 AI超时回退后成功回包；不再发；保护词损坏/空输出/配置过期走失败策略。
R09 用户手改后撤销；条件逆操作缺证即拒绝，禁止盲退格。
R10 stop ack不是final；异步start/stop交接、空终态与乱序必测。
R11 pointercancel/切后台不是用户静音确认，不撤销。
R12 HTML模拟成功不是实际输入；生产证据来自真机、服务、受控应用。
反方：稳定不等于final；内容去重吞合法重复；inbox 不保证OS exactly-once；日志可能泄露；同目标顺序和跨目标独立并存；review恢复须新操作。P0任一失败否决发布，即使设计评分≥95。
维护字段 caseId/来源/基线/时序/期望/testId/实际证据/修复提交/回归状态。禁止改测试期望掩盖失败。


## 新增实际参考模型反例（P0 生产门禁）
- P01：A/B 已排队，先请求 B；参考模型允许越序。生产必须按目标顺序派发并验证 CAS（T31）。
- P02：A 请求在途→UNKNOWN→直接再次 request；参考模型允许。真实接收端须区分查询、同 ID 无副作用协议重传与重新执行 OS 注入；无明确未应用证据不得重新执行（T19/T30）。
- P03：已提交 A，手改为 manualA，后缀仍匹配→上滑撤销；参考模型删除 A。生产须验证文档 revision/归属/范围并拒绝冲突（T22）。
[原始模型与反例脚本、实际日志](tests/asr-r1.23/README.md)。以上为模型缺口，不是生产故障或已修复项。

## S01–S12：实际手机服务源码基线缺陷（替身实验）
来源固定 main 1baf7485650852591eee1f5cef9e2082063334a9；实际脚本及日志见 [证据](tests/asr-r1.23/README.md)。这些不是生产事故记录，未修复；以 T37–T48 为对应正向验收。S01 空终态过滤；S02 并发双 Socket；S03 旧回包；S04 close 后重连；S05 旧 close 覆盖新状态；S06 心跳泄漏；S07 断开时无发送结果；S08 release 早于 start；S09 dispose 早于 start；S10 双 start；S11 无 PCM；S12 stop 失败仍活动。各项均 REPRODUCED。优先修资源 lease/连接 generation，不能只修改 HomeScreen final 等待。
新增设计反例 T49–T56：早 final 截断、同 revision 冲突、截止竞态、文档代失效、授权 epoch、旧段恢复、幂等账本过期、静音缺证及撤销候选过期。尚未运行，禁止声称已修复。任何未知录音资源未释放/越权采集亦是发布否决项。


## R1.24 差量回归
新增 `../mobile/tests/asr-r1.24/resource-regression.cjs`、`../mobile/tests/asr-r1.24/RESULT.txt`。反例：原生 start 拒绝后共享 owner 隔离；未知响应形状非终态；旧实例 dispose 不得释放其他实例；已 open 后旧 deadline 不关闭当前连接；旧 generation 帧/end 拒绝。初次 T42 替身 timer 回收断言失败，修正后全套重跑。S01–S10/S12 资源组件路径受控验证（真实 wrapper/provider/native 尚待验）；S11 真实 PCM 仍缺。见 [R1.24 状态](R1.24-EXECUTION-STATE.zh-CN.md)。原探针不变。


## R1.24 独立段和持久事务增量
真实 SQLite journal 12/12、归一化段+SQLite 13/13；旧 revision 的有声证据取消 pending undo、新 revision 覆盖回退拒绝、已持久化 review 的原 ID 不可 append/undo、清空旧代草稿及 tombstone、事务 fault rollback、文件 reopen。P03 本地数据库核心证据通过；P01/P02 远端仍未通过。真实 rpl/rg、PCM、native DB adapter 和实际静音待验。详见 [R1.24 证据](R1.24-EXECUTION-STATE.zh-CN.md)，不改原历史脚本。
