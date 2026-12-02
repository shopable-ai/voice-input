# 多段语音候选修复 · Mac24Dev Android 门禁续测

日期：2026-12-02。这里只记录 Android 安全与部署续测，不替代同目录 8118 网页和 Mac96 Qwen 对照。测试不读取旧应用文稿、不清除旧包、未占用 8118/8119、未调用原模型或 ASR。并行工作区保留。

## 设备、构建与边界

- 核实主机 mac24dev，USB Pixel 5 / Android 13（API 33）在线。旧隔离包 `com.shopable.voiceinput.mobile.acceptance` 已安装，设备 APK SHA-256 `b5227edf969f98cfb4e15287a9f692e6be23b0b5a3cee539d328101812fe86b1`；未替换它。
- 构建输入为本机 main 的 `050b62796f4359c49e36941902b69f8d71b58cfe` 加现场未提交源码。读取时本地跟踪 `origin/main` 为 `21e5c5bf27fc848af6f1a9f75d66337b524bad66`；未拉取、未合并或改动其他文件。隔离快照的 `App.tsx` / `voiceRuntime.ts` SHA-256 分别为 `2135c6a6f663cc676ed402efebdd29871d0bea47965e8a0503dc83eba89255d6` / `b0eb8aff596e3943ae976029392835f0f799b1238b6ccaf668f3975b09868c05`。
- 本轮仅为平台门禁，用独立包 ID `com.shopable.voiceinput.mobile.r22gates`；只在构建副本内嵌 JS、增加只对 localhost 生效的临时测试 CA。保持系统信任及主机名校验，不改 Pixel 信任库，不将测试证书、凭据或 APK 提交。Mac 回环和 USB reverse 使用专用端口 29443。Mac 主机预检以正确 CA/主机名实际完成 TLS（GET 到仅支持 POST 的路径返回 404），直接使用 127.0.0.1 被证书主机名校验拒绝。它是合成受控服务器，不是 Qwen 部署。
- 同一快照的 Node 真实文件 SQLite 多段持久化测试 4 组通过。此处不替代 Expo SQLite 真机数据对账。

## 门禁判定

| 事项 | 当前约束 |
| --- | --- |
| Android 备份 | 系统已启用，默认 transport 为 Google，另有 Android LocalTransport。保留设备的默认备份配置，不执行可能上传的备份。仅针对新包尝试 USB 本地全量备份，必须以普通文件阳性对照、实际加密登记文件与 no_backup 阴性对照检测。若没有有效备份流，不把源码或文件位置当作备份通过；USB 单包结果也不外推为云备份、D2D 或发布包通过。 |
| 原生在途切后台 | 用独立包并明确授权合成文本给受控 HTTPS 服务；待服务实际接收延时请求再切到后台。要求客户端断开、返回前台后迟到不出建议、不再发请求、不改文稿。不得把“预览已完成后切后台”当作此用例。 |
| 真实 HTTPS 服务 | 8118 的 Expo 网关把请求送 Mac96 回环 Ollama；没有证据证明手机有已独立核验的可达 HTTPS 服务。需核验确切端点、设备信任和主机名、鉴权、确切 Qwen 模型 ID、协议、数据留存及日志政策，且获得独立文字授权。仅受控 TLS 通过也不等于真实服务通过。 |
| 正式原生多段入口 | 当前 `src/voiceRuntime.ts` 的 `isCandidateTrialAvailable` 恒假，`App.tsx` 当前只安装相对路径的 Web 候选客户端，设置页原生单次试运行不接录音队列。保持模型 Qwen、生产自动修复/采用/投递关闭；不能靠打开开关或指向 Web 代理完成原生接线。 |
| 真机十段 | 上述门禁、正式原生接线、独立验收 APK、用户或授权现场人员真人口述齐备后，再验连续 10 段、至少一段 ≥15 秒、手选两条真实建议、接录、故障回落、强停与原生 SQLite 原文/采用项、Markdown、顺序及时延。本轮不以合成文本/固定样音替代真人口述。 |
| T4 正式手机投递 | `App.tsx` 只用 `<ComputerSettings t={t}/>`；电脑查找、配对码、保存并选用禁用，地址仅格式检查，未见正式录音 outbox 接线。独立 Receiver 测试客户端不能当成 Pixel 5 正式配对和投递。 |

参考：[Android Auto Backup 范围](https://developer.android.com/identity/data/autobackup) · [Android 12+ ADB 备份限制](https://developer.android.com/about/versions/12/behavior-changes-12#adb-backup)。

## 新隔离 APK 回执

离线 Gradle `assembleDebug` 成功，arm64-v8a、0.1.0 (1)、target SDK 36。Mac 构建与 Pixel 安装包 SHA-256 相同：`ad5435d430a5abc92835093d8b6fbc07554afd4f955a95036c74a73cac6851a2`。独立包首次冷起 1287 ms（启动回执），正式 RN 页面出现，沙盒新建 Expo SQLite/WAL/SHM。APK Manifest 实核为 debuggable、allowBackup 且含仅测试用的网络安全配置。旧包、系统默认 Google Backup transport、ASR 与 8118 未改。

## 正式设置页：设备信任的受控 HTTPS 与请求在途切后台

用单独的本地准备包通过现有原生 Vault 保存合成凭据和无敏感字段的测试配置（该准备包 SHA-256 `3ee5aee31464322e3a8be1726febf8529b6e0a6c202fc0d47b26f407c99fe93e`，仅本地测试入口改动）。真实 Vault 生成 `no_backup/voice-text-v1.enc`（0600、563 字节）。随后在同一独立包上回装并实测正式 JS 入口 APK `ad5435d4…`；未用准备包的入口测试界面行为。

在真机「语音纠错与处理」分开授权合成示例文本。点击确认前服务端 POST 为 0。明确授权后，专用 TLS fixture 有且仅收到一个 `fixture-late` 请求；检测到入站后通过 HOME 切后台，服务侧在收包 105 ms 后观测到客户端断开，未送出预设 12 秒的响应。等待 13 秒后回前台，设置页未显示处理中、取消按钮、建议或调用次数，没有第二个请求。此项通过受控原生 TLS 正向和在途取消/迟到 UI 回归，不是实际模型、正式生产证书或原生多段队列证据。

## Pixel 5 单包 USB 本地备份

系统确认后生成单包 Android Backup v5 存档（SHA-256 `b0127d5047e1048670d3d89f189ab42a8680c1435c48873b51ba2720c0a83e43`，4202 字节）。解包严格限定 11 个本试验包条目；普通文件阳性对照确实存在，实际 `voice-text-v1.enc` 与另一个 `no_backup` 阴性对照都不在存档，合成 token 明文未出现。实际加密文件在备份前存在并有权限/大小回执，故这一结论不是空包推断。只走 USB，不把它当作 Google Auto Backup、D2D 或发布版全量备份。

恢复前仅在独立包沙盒移开试验用阳性文件、阴性文件和合成加密登记。恢复同一个经解析白名单确认的 USB 单包存档后，普通文件恢复且内容与阳性对照一致；加密登记及 no_backup 阴性对照没有恢复。恢复后的独立 Expo SQLite 非空文稿与语音操作计数均为 0。系统默认 Google transport 保持原样；USB 专用映射已撤销，没有修改 8118/8119 或模型、ASR。
