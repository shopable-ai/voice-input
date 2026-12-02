# Voice Input Mobile R2.2-C 本地验收

2026-12-02（中国标准时间）。任务 VOICE-INPUT-MOBILE-R2.2-C-LOCAL-ACCEPTANCE。继续入口为 [NEXT.md](../../NEXT.md)。

**R2.2 未通过整体验收。** Pixel 5 已运行包含原生安全模块的 Android 验收包，并通过实际 HTTPS 调用受控服务器。iOS 当前仅有 CI 编译证据。真实 AI 文本模型调用次数为 **0**，R1.2 续测已有一段 Pixel 5 录音、真实 ASR、确认写稿和重启恢复，连续可用性仍待验。

## T1 构建及设备

- CI [46801538049](https://github.com/shopable-ai/voice-input/actions/runs/46801538049) 对应 `d2837c8ea775ab41de72001d4646c67a69922456`。GitHub Jobs API 回读 Logic、Android 实际 APK、iOS 模拟器编译均为 success。查询的更新移动 CI [46804082193](https://github.com/shopable-ai/voice-input/actions/runs/46804082193) 对应 `3857524e2769f3bdc1a70cb903885fd408be0982`，三项同样成功。修复源码 `20079c9779b9d7c652fcb5001019bb590e02426e` 的 [CI 46809622982](https://github.com/shopable-ai/voice-input/actions/runs/46809622982) 已回读终态，Logic、Android APK 和 iOS 模拟器编译全部成功。
- 本机 Node 24.14.0、npm 11.9.0、SQLite 3.51.2、ADB 36.0.2、Xcode 26.6、Homebrew JDK 17，Android SDK 37.0。初次本地环境仅余约 195 MiB。独立 RAM 卷构建。离线缺 Kotlin 依赖后联网补齐，同一 Gradle 工程编译通过。npm ci、npm test、npm run verify:legacy、npm run typecheck 已运行。npm ci 报告 3 项中危依赖告警。
- USB Pixel 5，Android 13，API 33，arm64-v8a。验收包 ID 为 `com.shopable.voiceinput.mobile.acceptance`。旧 APK 与本机可用调试密钥签名不同，原应用包继续安装在设备上。原文稿及其应用数据未清除。独立 debug 包内嵌正式 JS，同一源码实际编译的 dex 含 VoiceTextNativeModule，生成的 Expo 模块列表也包含其类。首次仅依赖 Metro 的包遇到脚本加载错误，改为内嵌后冷启动及 Fabric 可见。
- 基线应用源码 `1c142ffcfff45993be9795a58f1f845ad4876137`，APK SHA-256 `9f843737efb4b71da1a085c9e06ffe138f1504c0fd018da6711cbd831be4780a`，`am start -W` 为 Status ok、COLD、1148 ms，应用日志出现 `Running "main"`、`fabric:true`。下列截图仅裁去系统状态和导航区域。
- Xcode 列出的已配对 iPhone 11 不可用。按本轮现场设备范围使用实际 USB Pixel 5，iOS 模拟器未运行。GitHub 的 iOS 构建结论仅覆盖其对应提交的编译。

[真机文稿与语音区](android-home.png) · [换回正式 JS 并冷启后在设置恢复已登记的测试服务](android-native-registration-restart.png)

## T2/T3 环境与边界

复用 `scripts/native-text-fixture.cjs`。三个只监听 Mac 回环接口的服务经 USB ADB reverse 访问，分别承担主服务、独立重定向目标和不受信任证书测试。验收 APK 的 debug 清单只对 localhost 和 127.0.0.1 加入该轮测试 CA，同时保留系统 CA 和主机名验证。证书 SAN 只有 localhost，因此同一证书也可独立测主机名拒绝。另一个证书未经该 CA 签名。验收包、测试 CA 及私钥仅在临时构建环境生成，正式 Android 清单与设备信任库没有修改。服务端只保存累计计数。整个流程仅使用合成凭据及非敏感文字。

原生矩阵使用相同应用源码的独立调试入口，置入验收包后，在真机进程内调用原有 Expo bridge、nativeAdapter、textModel 和 engine。正常设置页另由内嵌正式 JS 的应用包操作。Node HTTPS、Node SQLite 和合成桥合同来自本机回归，分开计数。

## Android 实测矩阵

本轮修复源码 `20079c9779b9d7c652fcb5001019bb590e02426e`。原生矩阵包 SHA-256 `e526d7a3bab6d9275aad29011e024e4e090914ce04ccde06c3dbdca82ea2de18`，冷启动 1199 ms，实际 Fabric 进程通过矩阵。正式 JS 验收包 SHA-256 `e3389d28c36b7bf667487909f230dfa5fd3987134709d858cb44e8e642213d8c`，冷启动 1171 ms，Fabric 实际运行。

| 用例 | Android 真机观察 |
| --- | --- |
| 保存、读取、轮换、删除和过期授权 | 读取到与保存值相同的合成凭据，返回的描述符不含凭据。登记 ID、登记版本和凭据版本均轮换，旧描述符读失败，旧授权在重新登记或删除后无建议。删除后 load 为空，旧描述符仍读失败。单独冷启正式设置页可恢复原生登记。 |
| Keystore / noBackup | 实际加密记录位于 `no_backup/voice-text-v1.enc`，观察到权限 0600，样本 530 字节。同一应用沙盒 `files`（含 SQLite/WAL）、`shared_prefs` 和 `no_backup` 共扫描 137216 字节，合成凭据明文匹配 0。系统备份与迁移流程未实测。 |
| 单次授权、原文及手动选择 | 合成建议通过结构校验，`Kubernetis` 可手动预览为 `Kubernetes`。原文及本地结果一致，保护数字、`API` 和否定词保持。同一授权重用得不到建议。一次有效请求，真机引擎耗时 119 ms。 |
| 301、302、307、308 | 主服务每种 1，独立 HTTPS 重定向目标累计 0，四种均返回 `redirect-rejected`。 |
| 401、403、错误凭据、明确无认证本地服务 | 显式 401、403 各 1，错误凭据另计 1，均为 `auth-rejected`。明确的本地无认证服务成功 1 次。 |
| 408、503，均带 Retry-After: 0 | 每种各 1 个 HTTP 请求，均报告 `http-failed`。503 修复前也只收到 1 次，拦截器阻断了后续交换，诊断为 `network-failed`。 |
| 不可信 CA、主机名错误 | 两者均为 `network-tls`。不受信证书的服务器请求 0。错误主机名与信任成功测试使用同一证书和同一服务器，主端最终计数等于计划发送数，未出现额外 HTTP 请求。 |
| 请求/响应边界、JSON、UTF-8 | 原生拒绝 262145 字节请求，`request-limit`，零 HTTP 请求。140 KiB 响应得到 `response-limit`。错误 JSON 与非法 UTF-8 各 1，均为 `response-json`，无建议。 |
| 保护段 | 修改 `v2` 的建议被拒，保留原文。Node 受控 HTTPS 另验证注入的否定词和代码更改被拒。原生受控用例固定模式并覆盖非敏感数字篡改。 |
| 超时、取消、迟到回包 | 1 秒截止在 1012 ms 得到引擎 `timeout`，底层取消。派发前取消为零请求。另一次发起后取消，晚到窗口 12.5 秒后仍保持取消，二者的 `fixture-late` 各 1 个 HTTP 请求。 |

主服务原生矩阵计数 **17**，其中 `fixture-ok` 2（正确凭据和错误凭据各 1），`fixture-none` 1，四种重定向、四种 4xx/5xx、`invalid`、`utf8`、`large`、`protected` 各 1，`late` 2。重定向目标与不可信证书服务各为 **0**。精简日志保留状态、计数和耗时。 [Android 矩阵日志](android-native-matrix.txt)

## 正式设置页与副作用

- 冷启恢复 `fixture-ok` 登记。保存配置草稿、填入合成文字、打开独立授权弹窗并取消后，主服务计数仍为 17。再次明确授权后，计数增至 18，仅新增一个 `fixture-ok` 请求。设置上显示尝试 1 次，耗时 220 ms。
- 显示原文、本地结果、合成建议及差异。手动选择本地结果，再选择 AI 建议，最终文字和 Markdown 预览按选择变化。移到系统桌面再回应用，试运行预览已清除。退出设置时本地文稿仍为空，且未连接接收器。对隔离验收沙盒的 SQLite 快照查询得到配置草稿已保存、非空文稿 0、语音操作 0。正在传输时切到后台的组合场景仍待证据。
- 正式 JS 验收进程可读日志 1933 字节、应用测试沙盒持久文件 145408 字节，分别扫描两种合成凭据，均为 0 匹配。截图采于凭据输入框未激活时，无凭据显示。此检查覆盖本轮调试构建和所观察窗口。取证后清理独立验收包的合成数据并移除本轮 USB 端口映射，原应用仍在设备上。

[恢复登记](android-final-registration.png) · [独立授权](android-consent.png) · [差异及手动预览](android-suggestion-preview.png)

## 缺陷及修复

- Android 503 为 `Retry-After: 0` 时，OkHttp 的后续交换被原有防复发检查阻止，但上层收到了网络错误。原生拦截器在 503 上去掉上层未使用的重试头，保持单请求和准确 HTTP 状态分类。真机复测 `http-failed`，服务计数仍为 1。
- Android 收到非法 UTF-8 时已有严格解码拒绝，原先记作通用网络失败。现在归为 `response-json`，与 iOS 现有响应解码分类一致。真机复测拒绝且无建议。
- 一次真实等待到期时，引擎已报告 `timeout`，底层主动结束请求则返回 `cancelled`，设置页原先优先显示底层代码。已让设置页优先显示引擎的截止结果。真机矩阵核对了引擎截止与底层取消各自的状态。

## T4/T5 业务门禁

- 未取得授权部署的 HTTPS 地址、真实模型 ID、认证、JSON 协议和数据处理与保留政策。iOS 平台安全门禁也未闭合。未登记任何正式模型，未使用真实凭据。受控服务回固定结构化建议。
- 已读 [R1.2 真机验收](../r1.2-local/ACCEPTANCE.zh-CN.md) 及[流式识别记录](../r1.2-local/ASR-WEB.zh-CN.md)。Web 使用仓库样音跑过真实中文 FunASR、显式确认写稿和刷新恢复。Pixel 5 的基础记录覆盖安装、UI、原生 SQLite 文件创建。同日 Pixel 5 续测已具备上述四环的一段闭环证据。十段真人口述、连续输入、正式 ASR TLS 和超时复现仍待验。电脑投递未通过。自动修复、自动采用和自动投递门禁保持关闭。

## 九视角反方评分

两次独立只读审查给出产品、语言学、多语言、LLM 架构和 React Native、UI/UX、性能、安全、测试各自的起始证据分。下表据此计入本轮 Pixel 5 新增实证。每维满分 100，实测缺项不给分，硬门禁单独决定是否通过。

| 视角 | 运行分 | 给分和限制 |
| --- | ---: | --- |
| 产品 | 30 | 正式界面真机启动、受控试运行可达。手机麦克风确认写稿、真实模型及授权电脑链路缺证。 |
| 语言学 | 20 | 混合样句的受控专业词修正保留原文和否定，拒绝数字篡改。缺真实口述和实际模型语义判断。 |
| 多语言 | 15 | 126 标签回归与受控混合文本通过。缺简中、英文、日文真机流程和真实多语口述数据。 |
| LLM 架构 | 45 | Android 原生 TLS、单次授权、严格结构、建议隔离和手动预览有受控证据。缺 iOS 运行及真实服务。 |
| React Native | 35 | 同源新包装进原生模块并运行 Fabric，设置页冷启从原生恢复登记。缺 iOS 和完整平台生命周期。 |
| UI/UX | 30 | Pixel 主界面和纠错设置实操，早期 R1.2 部分交互与 Web 尺寸证据。缺全套真机读屏、震感及语言界面实测。 |
| 性能 | 10 | 合成矩阵正向链路 119 ms，设备冷启与截止时间已测。缺连续操作、真模型和真麦克风时延。 |
| 安全 | 45 | Android 实验覆盖凭据、TLS、重放、尺寸和取消。缺 iOS、真实备份或迁移和完整发布配置验收。 |
| 测试 | 45 | Node SQLite、HTTPS 与 Android 原生矩阵实测，有计数与设备日志。双平台与真实模型缺口仍大。 |
| **算术平均** | **30.56** | **整体验收未通过。** |

## 下一步

补齐原生安全门禁，优先在可用 iOS 真机复用同一受控矩阵与 Keychain 卸载重装检查，并完成 Android 剩余缺证场景。平台硬门禁通过后，才用用户已核验的部署在手机上进行一次独立授权试运行。R1.2 真机证据沿用其并行验收入口。
