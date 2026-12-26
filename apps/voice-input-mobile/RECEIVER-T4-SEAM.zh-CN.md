# T4 手机接收器接线：独立派发边界

2026-12-02，Mac24Dev。**Node + 磁盘 SQLite 的派发边界通过；正式手机 T4 未通过。** 本轮不修改正式 App、电脑设置页面、原生工程、旧接收器、ASR 或模型服务。

## 以实际桌面实现为准

核对工作区 HEAD 与本地 origin/main `d3e7953298223b17014fc1cd422e823a80f1b4d2`。以下本机实际内容 SHA-256：

- `apps/desktop-receiver/internal/pairingcode/client.go`: `882ae77342047dbf50eb5d8ccee05561b78dd4c099b9f1ab8ad2814865279955`
- `apps/desktop-receiver/internal/pairingcode/protocol.go`: `a0ef421ac70cafebaaf85dfa27bd811124db752f5824ebf96d90e3e780c6386a`
- 比较旧候选 `apps/prototype-preview/DESKTOP-RECEIVER-API.zh-CN.md`: `d833b8dbad5aa2a2455a11f851a750aa0d40e7ba004b97a6c064f6deb6d708b5`。

现行生产路径使用同一条 TLS 1.3 连接完成设备信息（如需要）、CPace start/finish，绑定 UUID、实际叶证书 SPKI、发送者名称，并以 32 字节随机 nonce 作为 TLS Exporter context。双向确认后才能保存待激活凭据及将随机 token 送入 finish；保存失败零送 token。丢 finish 回包用同 pin、原 pending token 做健康查询，不重复建立或信任新端点。旧候选的 QR/claim 不能当生产实现；源码中旧 claim 路由有 `legacyPairing` 夹具开关。mDNS 只提候选，不证明身份。

现有文本模型 Android/iOS 原生模块做平台 TLS 信任和独立的 `/chat/completions` 合同。Android Keystore + noBackup 原子文件，以及 iOS device-only Keychain 的**方法**可以作为独立 Receiver vault 范本；绝不复用其密钥 alias/钥匙串条目、授权、一个服务单槽或文本 API，不将 Receiver token 返回 JS。现有 OpenCode、浏览器 fetch 与 JS 拼 pin 都不是可用原生信任层。

Android [公开 Exporter](https://developer.android.com/reference/android/net/ssl/SSLSockets#exportKeyingMaterial(javax.net.ssl.SSLSocket,%20java.lang.String,%20byte%5B%5D,%20int)) 要 API 31 和受支持平台 socket；现有 min SDK 24，并不意味着全部设备具备 Receiver 能力。iOS SDK 已核对 [带 context 的 Security Exporter](https://developer.apple.com/documentation/security/sec_protocol_metadata_create_secret_with_context(_:_:_:_:_:_:)) 与 [Network TLS Metadata](https://developer.apple.com/documentation/network/nwprotocoltls/metadata)；这不是现行 URLSession 文本传输的现成能力，更不是移动端已互通。先验证生产 CPace 库的可复用 native binding、同连接证据、nonce 的精确原始字节和匹配的 TLS1.3 exporter，再做原生模块。禁止自写 PAKE、反射 TLS 私有 API、任意信任、防护降级、旧 claim 静默回退；可用性不满足就保持该平台 Receiver 功能关闭。

## 可实测的派发边界

新增 `packages/voice-input-core/receiverDispatch.js` 包装既有 ReceiverOutbox。仅调一个注入的已配对 native 位点 `exchangeOnce(request, signal)`，发送入口不接 hostname、token 或随意路径。同一记录只按明确 send/query/retry 策略触发；查询是无请求体的 GET。native 必须按已冻结的 sender/target/epoch 查安全凭据和当前端点，以同一已验证 TLS 连接完成一次交换并在结果提供实际验证的 pin 与 attempt ID；禁止重定向/重放/0-RTT，取消后必须收束该次交换。没有 native 安全层时不得启用该桥，不得从任意返回体取“pin”再自称验证。成功回执仍经既有 outbox 验身份、原序号、hash、修订号和实际应用证明；HTTP 200/202 本身不证明外部输入。

在仓库根目录运行：

~~~sh
node --test apps/voice-input-mobile/tests/receiver-dispatch.test.cjs
~~~

4 组磁盘 SQLite 测试通过：精确原始 UTF-8/CRLF/多语载荷进入一次 POST、GET 查询不带正文；掉回包、错 pin、错 attempt、错 epoch、404、无锚伪 APPLIED 均不会推进 lane；Abort 后迟到成功回执不入账，不自动重试；仅明确重试原 ID 不改变 wire。native 注入是测试替身，未连接真实 Receiver，未用 Pixel 或 8118。

## 恢复点与验收（不以本页通过代替）

1. 先隔离 Android API 31+ 原生安全模块：以冻结的生产版 Receiver 和真机测试同一 TLS 连接、证书 SPKI/有效期/用法、正确码与错码、记录持久化失败时零 token、丢 finish 仅查、密钥变化拒绝，iOS 同等复跑。单独 vault 和撤销/重绑按精确 epoch。首次信任须靠生产 CPace 和相同连接绑定，不接受 LAN 自报 pin。不要用旧文本模型凭据或为此扩大设备信任。
2. Android 已配对时，临时字幕和终稿预览留在内存。用户按发送后，outbox 事务保存原 ID、精确 Markdown、目标设备、发送方、配对 epoch、pin 和序号。崩溃恢复从 outbox 读原记录。配对凭据由独立原生 vault 管理。已有本地文稿、旧待确认段与设置保留原入口。
3. 隔离正式 APK 只使用已授权的 Mac 96 上的 OpenDesk Voice Input Receiver，按[固定接收框验收](../../docs/voice-input-ui-acceptance.md#固定接收框历史验收)核对小应用及其实际编辑目标、APPLIED/PROVED、发送中断网、丢回执、冷启原 ID 查询和协议允许的显式重试。同一投递 ID 在实际文稿最多应用一次，且没有改投。记录 APK、源码和脱敏应用证明。

OpenDesk 的 Voice Input Receiver 当前通过其 App Mode 注册本机 loopback Webhook，凭据和收据限当前进程，已有定向 TextEdit 的读回检查。同仓库的原生 LAN 入口为候选，当前 App Mode 入口尚未注册。接入需在正式入口完成设备批准、同连接 CPace/TLS 和设备绑定，再把已认证的原投递交给小应用；接收账本须跨进程恢复，相同 ID 的未决结果按原目标核查。独立 Go → VS Code 证据仅用于回归这些已测边界。

## 数据与后续产品边界

手机 SQLite 继续承担设置、旧文稿及旧段、可靠 outbox 和收据。已有终态投递仍可读回。配对凭据由 Android 安全存储管理，桌面接收端账本负责应用幂等。单机和 LAN 路径不依赖文档服务，离线可查看与编辑已有内容。当前语音引擎仍依赖已授权 ASR 的可达性。

暂把「SARS」理解为 SaaS 式服务端文档。仅当业务明确需要保存或跨设备读取时，再考虑由授权工作区管理文档。最小模型可包含文档 ID、所有者或工作区 ID、正文、修订号、更新时间。按文档及所属工作区分别校验读写权限，用户显式保存时按期望修订号提交。局域网投递回执由接收器负责，服务端文档从这条链路独立立项。
