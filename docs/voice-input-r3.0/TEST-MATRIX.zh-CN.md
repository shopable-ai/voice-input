# R3.0 真实运行矩阵
状态：NOT_RUN = 未运行；BLOCKED = 缺环境/权限；PASS/FAIL 只能来自具体可复现证据。当前第三方全部 NOT_RUN，整体本机执行 BLOCKED。实际本机探针：CodexPro open_current_workspace UNAVAILABLE Connection failed；Mac96 Desktop tm_status UNAVAILABLE SSE 429。
## 安装顺序与边界
P0 先分别独立试用 Voltip v0.3.2、VibeCast v0.4.0、VoiceSync v0.3.1（明确指定的低热度专项）；并行产品基线仅用官方豆包/Typeless/Nextype（v1.0.2，平台实际可得为准）。若 Windows 可用再 PhoneMic v0.6.2、QAA 0.0.4。无需同时安装所有软件：逐一隔离，测试后关闭并撤销权限，避免端口/剪贴板/输入法冲突。未安装的平台记录 BLOCKED，禁止交叉编译冒充运行。
- Voltip: https://github.com/sunerpy/voltip/releases/tag/v0.3.2
- VibeCast: https://github.com/Pls-1q43/VibeCast/releases/tag/v0.4.0
- VoiceSync: https://github.com/sedationh/VoiceSync/releases/tag/v0.3.1
- Nextype: https://github.com/bi-boo/luobi-nextype/releases/tag/v1.0.2
先确定实际电脑 OS/arch、Android 版本、签名/包哈希；优先官方 release，失败才用上游固定 commit build 指南（Swift macOS + web；Gradle Android；Rust/Tauri/RN；Python按各自锁文件）。记录原始错误，不修改安全设置规避失败，不用用户真实正文、不向第三方自动提交消息或命令。VoiceSync 明文无认证、VibeCast 抽查无 TLS 的测试仅隔离网络/临时 token/合成数据，生产安全门禁直接不通过；不能安全隔离则 BLOCKED。
## 验收用例（对每个实际候选分别记录）
|ID|测试|通过条件|当前|
|---|---|---|---|
|I01|安装/启动/退出、冷暖启动、卸载|实际手机和目标 OS，记录版本/commit/hash、签名、权限及资源；无需其他旧应用|BLOCKED|
|I02|真实手机录音或手机IME→电脑光标|分别记录音频在哪识别、是否需要手动点击、真实目标文本完全一致；手机识别 final 路径必测|BLOCKED|
|I03|全屏方向/近远档、Markdown、盲操作|按已确认 PRD 每种格式/震动/取消，10次各方向，手不看屏能可靠操作；缺失列G|BLOCKED|
|I04|100段连续真实语音、中英混输|每段有唯一标识/外部读回；重复同文两段合法，快速切段/迟到partial/final/空终态/权限拒绝不串段；不自动发聊天|BLOCKED|
|I05|格式与纠错|Markdown列表/标题/代码/emoji/CRLF/中英术语/路径原样；纠错保留原文，不改变语义或格式|BLOCKED|
|I06|本地文稿、编辑、导出、撤销|无电脑时正常使用，编辑冲突拒绝，已验证上段精确撤销；不能用盲Cmd+Z|BLOCKED|
|I07|发现/历史设备/多电脑|首次配对、IP变动、缓存重定位、两个电脑A/B切换；禁止静默改目标|BLOCKED|
|I08|鉴权/加密/撤权|错误pin/token、未授权手机、回放、撤销权限、MITM错误证书/身份均拒绝，日志无秘密；仅授权LAN|BLOCKED|
|I09|重连/重复/丢ACK/乱序|同ID重复不二次插入；相同正文不同ID允许；故障恢复原目标、未知不盲重试|BLOCKED|
|I10|焦点/版本/剪贴板竞态|切窗口/标签、手改、锁屏、权限撤回，错误目标0；保存/恢复多格式剪贴板不覆盖用户新复制|BLOCKED|
|I11|崩溃/持久性|在接收前/持久后/应用后ACK前受控kill，检查接收与实际插入区别、原文可找回、无静默重放|BLOCKED|
|I12|真实性与性能|编辑器读回/截图证据（仅合成文本）；100段端到端 p50/p95/p99、RSS/CPU/启动、错误率；与本项目受控基线同硬件对照|BLOCKED|
|I13|开放接口|不替换手机UI，通过官方文档/协议或识别服务做最小独立 spike；无私有逆向；返回 normalized final/receipt 并故障测试|BLOCKED|
|I14|依赖/许可/更新|实际构建记录、SBOM/许可证/权限、升级/回滚；本地测试无需授权不明服务|BLOCKED|
建议性能目标（待实测/产品确认，不是已有保证）：LAN final→实际输入 p95≤300ms（不含 ASR/AI），无误投/重复/静默重试/丢稿/自动提交；ASR释放→final 单独统计，不为延迟破坏终态；同一设备同一语料对比。盲操作/格式硬需求若实际缺失，完整替代不通过；可接受降级必须由用户确认，不能因平均分高绕过。
## 证据记录格式
每个 Ixx 写候选/版本/tag SHA/设备型号和OS/构建工具/测试命令/预期/实际/耗时/样本量/日志文件与SHA256/PASS|FAIL|BLOCKED/失败复现/下一步；视频或截图仅用合成文字，日志脱敏。原始证据落 docs/voice-input-r3.0/evidence/，不提交 APK、凭据、音频原件、个人文稿或巨大模型。原项目旧 PASS 只引用固定证据，相关改动后才回归。
## 替代决策
先完整产品独立使用，硬需求及安全全部通过则停止自研；若任一硬需求不满足，记录最小缺口，不因此引入完整 fork。再做 BiBi Android RecognitionService/AIDL 最小接口 spike（既有固定证据 e8ba6247aed66ce91fcda9bf6c8ff8129232c023），验证 final/partial/cancel/permission/pro限制/100段；可另测现有 FunASR，禁止两套并行生产方案。无真实设备则维持 BLOCKED。
