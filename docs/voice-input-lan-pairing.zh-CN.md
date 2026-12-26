# 局域网发现与首次配对

Android 默认流程是「电脑连接 → 查找电脑 → 选择 Mac → 输入 Mac 管理页上的六位码」。查找不到时，在 Mac 管理页展开「手动连接地址」，把显示的 IP 和端口填入手机的「手动添加」，再输入六位码。Mac 要监听手机可达的局域网接口。只监听 `127.0.0.1` 时手机无法直连。 [接收器启动与管理](../apps/desktop-receiver/README.md#macos-后台接收与首次设置)

正式 Web 开发入口保留同源接收器桥接。EGO 在 Mac 上打开回环地址。手机浏览器先打开该 Mac 上的可信 HTTPS 开发页，再使用同样的查找和配对界面。手机浏览器需要先拿到开发页地址，适合作为开发和验收入口。 [Web 开发入口](../apps/voice-input-mobile/README.md#web-computer-connection)

## 查找如何取得地址和端口

Mac 接收器先监听选定的局域网 IP。启动时填 `:0`，系统分配实际端口。接收器用 macOS DNS-SD 在该接口发布 `_voice-input._tcp.local.`。可把公告看成一张目录卡。PTR 指出服务实例，SRV 给出目标主机名和实际端口，TXT 带协议版本和设备 ID 等提示，A 或 AAAA 把目标主机名对应到监听 IP。接收器注册专用主机名和地址记录，以免把端口配到 Mac 上未监听的另一个接口。 [Mac 源码](../apps/desktop-receiver/cmd/desktop-receiver/discovery_darwin.go) · [DNS-SD RFC 6763](https://www.rfc-editor.org/rfc/rfc6763) · [mDNS RFC 6762](https://www.rfc-editor.org/rfc/rfc6762)

### 手机原生 App

~~~mermaid
flowchart LR
    A[Android 点查找电脑] --> B[系统 NsdManager 浏览并解析局域网公告]
    M[Mac 公布接收服务与实际端口] --> B
    B --> C[列出 Mac，选择后预填 IP 和端口]
    C --> D[手机直连接收器 HTTPS]
    D --> E[六位码认证接收器并保存配对]
~~~

当前 Android 模块用 `NsdManager.discoverServices` 和 `resolveService`，查找时尝试取得临时 Wi-Fi 组播锁，并限制扫描时间。Android 13 读取单个解析地址。API 34 起从 `hostAddresses` 取可用地址并优先 IPv4。手机 App 的接收器桥接从 Android API 31 起启用。后续提高 target SDK 时，按 Android 的局域网权限要求在目标系统重验。 [Android 源码](../apps/voice-input-mobile/modules/voice-receiver-native/android/src/main/java/expo/modules/voicereceiver/ReceiverDiscovery.kt) · [NsdManager API](https://developer.android.com/reference/android/net/nsd/NsdManager) · [Android 局域网权限](https://developer.android.com/privacy-and-security/local-network-permission)

iOS 原生目前有局域网用途声明，接收器模块仅注册 Android，iOS 原生查找和手填配对均待实现。接入时需在 `NSBonjourServices` 声明 `_voice-input._tcp`，取得局域网访问授权，用 `NWBrowser` 浏览 Bonjour，并实现同一套六位码协议和安全存储。手填地址后的局域网 TCP 连接也受该授权约束。 [模块平台声明](../apps/voice-input-mobile/modules/voice-receiver-native/expo-module.config.json) · [Apple TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) · [Apple NWBrowser](https://developer.apple.com/documentation/network/nwbrowser)

### EGO 桌面浏览器

~~~mermaid
flowchart LR
    A[EGO 打开 Mac 回环开发页] --> B[请求同源发现 API]
    B --> C[开发服务器在 Mac 上运行 dns-sd]
    C --> D[页面收到 Mac 所在网络的 IP 和端口]
    D --> E[同源配对 API]
    E --> F[Mac 上的 Go 桥接连到接收器并完成六位码配对]
~~~

### 手机浏览器

~~~mermaid
flowchart LR
    A[手机打开可达的 Mac 可信 HTTPS 开发页] --> B[请求同源发现 API]
    B --> C[开发服务器在 Mac 上运行 dns-sd]
    C --> D[页面收到 Mac 所在网络的 IP 和端口]
    D --> E[同源配对 API]
    E --> F[Mac 上的 Go 桥接连到接收器并完成六位码配对]
~~~

两个网页都通过相对路径 `/voice-input/receiver-discovery.json` 请求发现。开发服务器在自己的网络接口浏览、解析实例并返回数字 IP 和端口，页面显示的是服务器所在网络的发现结果。手机要先能访问开发服务器，开发服务器还要能访问接收器。接收器授权凭据保存在桥接进程。浏览器原会话刷新时可恢复，重启桥接进程后需重新配对。 [发现 API](../apps/voice-input-mobile/scripts/receiver-discovery-web.cjs) · [局域网页面与同源校验](../apps/voice-input-mobile/scripts/web-lan.cjs) · [接收器桥接](../apps/voice-input-mobile/scripts/receiver-web-bridge.cjs)

静态导出没有同源发现与配对 API，普通网页也没有浏览手机系统 Bonjour 的 Web API。公网服务器只能发现自己所在网络能看见的服务。从另一个源访问已知私有 IP 还取决于服务器跨源策略和浏览器的本地网络访问限制。Chrome 从 142 开始为相关请求引入本地网络访问权限，请求权限需要安全上下文。当前桥接要求同源，浏览器获准访问局域网也不会改变桥接校验。Mac 的 HTTP 回环可被浏览器视为可信上下文。手机开发页使用受信 HTTPS，证书须覆盖实际访问的 IP 或主机名。浏览器验证开发页的证书，桥接再核验接收器自己的 TLS 身份。 [Fetch](https://fetch.spec.whatwg.org/#concept-request-mode) · [安全上下文](https://w3c.github.io/webappsec-secure-contexts/) · [Chrome 本地网络访问](https://developer.chrome.com/blog/local-network-access)

## 设备身份与六位码

1. 查找取得候选的地址、端口和显示名。可用公告中的设备 ID 归组候选。是否在线及能否继承原配对由后续的认证检查决定。
2. 首次连接取得接收器的设备 ID 和 TLS 公钥指纹。Android 提交六位码时走原生桥接。当前 Web 首次提交时由同源桥接先检查身份，编辑既有电脑时先显式检查新地址。
3. 用户从眼前 Mac 的管理页读取六位码。CPace 将 TLS 公钥指纹纳入配对证明，通过后才保存授权。重连及改址需用原身份和原授权通过认证健康检查。六位码两分钟内有效，只能成功使用一次。 [配对协议](../apps/desktop-receiver/internal/pairingcode/client.go) · [界面配对](../apps/voice-input-mobile/src/useReceiverConnection.ts)

## 方案比较

| 方式 | 同一家庭 Wi-Fi | 组播不可用但 TCP 可达 | 访客 Wi-Fi 隔离且 TCP 不通 | 动态端口或换 IP | 操作、维护与身份 |
| --- | --- | --- | --- | --- | --- |
| Bonjour 自动发现 | 查找后选中，无须抄地址 | 无公告可用时转手填 | 即使列出公告也无法配对 | 重新发布后可发现新端点，原配对按认证结果复用 | 维护系统发现、地址解析和权限分支。公告提供候选，仍须输码 |
| 手填 IP 和端口 | 抄管理页地址再输码 | 直接用已知地址 | TCP 不通时失败 | 从管理页获取最新端点 | 输入成本较高，页面与表单已实现。身份靠六位码或既有配对 |
| 二维码带连接信息 | 扫码省去抄写 | 已知端点可达时可用 | TCP 不通时失败 | 要刷新二维码，旧截图可能过时 | 需维护生成、扫码、权限和手填回退。候选可带版本、地址和端口，仍做六位码认证。待评估 |
| 按固定端口逐个试 IP | 要知道子网边界且接收器使用约定端口 | 目标可达且端口相符时可能找到 | TCP 不通时失败 | 与动态端口冲突，换网段要重定范围 | 用户少抄写，维护成本高，受多接口、地址范围、防火墙和浏览器约束。探测成功只证明端点应答 |

按 [Mac 发现与配对门禁](voice-input-ui-acceptance.md#mac-发现与配对验收) 记录每端首次配对、错码、冷启或刷新、手填、换地址、去重及离线。各端实测、复跑端点和待验项见 [三端验收记录](../apps/voice-input-mobile/evidence/lan-pairing-2026-12-04/acceptance.zh-CN.md)。
