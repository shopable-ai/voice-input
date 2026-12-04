# Pixel 5「配置电脑」状态与恢复检查

## Mac96 配对端口

- 用户看到的 `192.168.28.244:50189` 属于 Mac96，监听者是 OpenDesk「语音输入接收器」App 0.12.1 和 Runtime 2.14.1。检查时该端口无监听，TCP 被拒绝。并行 App 0.12.2 验收实例当时在 `192.168.28.244:56973` 监听。对新端口实测 TLS 1.3，历史 SPKI 钉扎和接收器 UUID 均匹配，公开的 `/v1/device/info` 返回 HTTP 200、协议 1、空能力数组。只在 TLS 钉扎匹配后请求了公开端点。
- 旧端口保存的 HTTP 200 与原授权世代是 mac24dev 网页客户端的历史读回。当前 OpenDesk 验收构建对应的配对入口在认证成功后固定返回 `receiveReady:false`、`applyReady:false` 和空能力数组，文字投递路由返回 `NOT_READY`。窗口的局域网扫描开关控制配对发现。小应用的本机接收开关控制另一个回环入口。刷新或打开开关均不会给该局域网身份增加文字投递能力。曾用过的网页授权、当前 TLS 身份和 Pixel 原生授权是三种独立证据。
- 并行手机 APK 的旧分支把通过认证但 `receiveReady:false` 的非直写服务显示为「此电脑的旧版接收器尚未启用」。手动刷新只检查是否收到状态对象，因此不可用时也可能显示「已刷新连接状态」。实际恢复需要在电脑上运行支持文字投递的接收器，再查找并核对其身份。若接收器身份改变，必须显式配对。若只是同身份换端口，原 pin、接收器 UUID、发送端 UUID 和配对世代均需通过认证。

## Pixel 当前所选电脑

- mac24dev 的 USB Pixel 5 为 Android 13。正式包 `com.shopable.voiceinput.mobile` 0.1.0（1）的设备 APK SHA-256 与前次记录一致，以 `f28c86ca9909` 开头。实际前台为既有验收 APK `com.shopable.voiceinput.mobile.autorefineqa2026120404ba88f6` 0.1.0（1），SHA-256 以 `f64c58747973` 开头，与前次实际录音的候选相同。该候选的可复现 Git 构建来源未核实，正式 main 手机设置仍未接入原生配对。
- 前台 APK 实窗显示当前选择「Mac4g · 语音直写」，已配置列表为在线，地址 `192.168.28.140:64061`。点一次原有刷新控件后，列表仍显示同一台 Mac 和同一地址。目标端该地址由原接收器监听，二进制 SHA-256 与前次实机报告一致，以 `99645eff9456` 开头。Mac4g Codex 为 26.727.51351（6119）。Mac96 本机安装的 Codex 为 26.1123.101703（33106）。窗口裁图仅保留电脑行。没有读取或导出配对凭据。 [Pixel 5 实窗裁图](LOCAL-COMPUTER-STATUS-2026-12-05.png)
- 手机仍显示「电脑结果待查，已保留原投递」。本轮重新只读核对手机 SQLite，共 6 条 ACKED、1 条 BLOCKED。第 7 条仍是 UNKNOWN / UNCERTAIN，原转写快照存在，原投递及回执的正文哈希相同。保留未知结果和原始配对，没有重发或对该 Codex 字段追加新片段。当前 Mac4g 在线只证明连接状态。真实插入仍需同次 APPLIED / PROVED 与目标独立读回。 [前次实机证据](LOCAL-PIXEL-CODEX-PILOT-2026-12-05.zh-CN.md)

## 状态修复候选

- 只在独立快照中修手机状态。复用原生安全库、HTTPS 钉扎、身份校验、发现和配对。保留已配对身份；新增选择只在实际可用时允许。旧协议明确宣告 `receive` 且关闭时提示恢复，直写缺少采集能力时提示升级，未经授权或撤权时提示重新配对，离线时提示启动并检查网络，未宣告文字投递能力的服务提示打开支持文字投递的接收器。手动刷新在原地址失效时重新发现，刷新结果显示电脑可用或仍不可用。使用同一绑定读回决定是否可选用。
- 隔离补丁相对于并行手机候选（本地 HEAD `08b2158` 和已有未提交原生接入）生成，SHA-256 为 `d539141bc8ff4d30ec8c576243b9dfc80e7b3f06ae10047d9a1afd1045cdb3cc`。本机保存于 `.runtime/tests/voice-input-r33/computer-status.ahJR8B/mobile-computer-status.patch`，逐文件 dry-run 成功。正式手机产品仍须先合并基础发现 / TLS / 配对，再应用状态差量。没有将未通过门禁的整套并行直写提前并入正式 main。
- 候选 `npm test`、`npm run typecheck`、Go Android bridge 的 `go test -race ./...` 通过。受控状态、真实接收器 TLS/CPace、同身份重新发现与回执逻辑共 16 项通过，原 OpenDesk adapter 专项跳过。正式基线旧 outbox 9 项通过。两份 NEXT 未改动。
- mac24dev 用 JDK 17 执行 `./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --offline` 成功，编译了原生 Go/Kotlin 桥，APK 含 arm64 接收器库和内嵌 JS。候选包名为 `com.shopable.voiceinput.mobile`，0.1.0（1），SHA-256 `529e510585202e3976baf6763ae2512b83612eaa72a27e8a02940d64a417f49b`。构建使用并行候选的本机测试签名。为保留正式安装和现有配对，没有覆盖安装，候选界面和手动刷新提示待真机验收。

## 尚待实机验收

从真实手机经原手势录音和松手，使用单一已授权的正式文字接收器。检查松手前零写入、松手后恰好一次、已有正文与光标及换行行为。需要解决前一个 UNKNOWN 与接收器的 Codex 写入保护，再验证本次独立读回。十段连续投递（至少两段超过 15 秒）、历史三类动作、真正的 Codex 新对话、非空草稿保护与完整故障恢复矩阵都未放行。
