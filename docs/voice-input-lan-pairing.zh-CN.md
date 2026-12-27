# 局域网发现与首次配对

Android 首次配对从「电脑连接 → 查找电脑 → 选择 Mac」开始。在可信局域网内预先打开 Mac96「连接手机 → 自动配对扫描」，两分钟内点选即可申请免输码配对。默认关闭，未开启或已过期时输入 Mac 上显示的六位码。查找不到时，在 Mac 管理页展开「手动连接地址」，把显示的 IP 和端口填入手机的「手动添加」，再输入六位码。已有有效原配对的电脑换址时，先查找或点原行重连，具体见[已有配对的电脑换址](#已有配对的电脑换址)。Mac 要监听手机可达的局域网接口。只监听 `127.0.0.1` 时手机无法直连。 [接收器启动与管理](../apps/desktop-receiver/README.md#macos-后台接收与首次设置)

正式 Web 开发入口保留同源接收器桥接。EGO 在 Mac 上打开回环地址。手机浏览器先打开该 Mac 上的可信 HTTPS 开发页，再使用同样的查找和配对界面。手机浏览器需要先拿到开发页地址，适合作为开发和验收入口。 [Web 开发入口](../apps/voice-input-mobile/README.md#web-computer-connection)

## 查找如何取得地址和端口

**OpenDesk 原生接收沿用 TCP 48448。** 此建议限已核对的 OpenDesk 原生监听模式。打开限时扫描只改变免码授权窗口。日常手机端按公告选择，不需要设置或猜端口。固定端口不能证明电脑身份，也不能解决网络隔离。

| 路径 | 端口从哪里来 | 预期行为 |
| --- | --- | --- |
| OpenDesk 原生 HTTPS | `internal/voiceinputingress/ingress.go` 的 `Start` 传入 `receiverPairingPort = "48448"`，DNS-SD 取实际监听地址。见[源码指纹](../apps/voice-input-mobile/evidence/p2-endpoints-2026-12-26/desktop/sources.txt)和[隔离验证](../apps/voice-input-mobile/evidence/p2-endpoints-2026-12-26/README.md) | 在选定局域网接口启动。连接窗、复制值与 SRV 均指向同一地址。端口占用时无可用码、无地址、无替代端口，不向占位进程发起配对。释放后重试原端口。换 IP 后验证原授权再更新地址 |
| [独立 Go 接收器](../apps/desktop-receiver/cmd/desktop-receiver/main.go) | `-listen` 可指定 IP 与端口。填 `:0` 由系统分配，默认回环仅本机可达。私有局域网 IP 配合端口 0 时可用 `-remember-lan-port` 在接收器状态目录记住首次分配值 | 选择手机可达的接口，按[实际监听值公告](../apps/desktop-receiver/cmd/desktop-receiver/discovery_darwin.go)。管理端口、开发服务器与回环测试可独立分配 |
| Android NSD、Web 代查、旧端与手填 | Bonjour 解析或用户填写的完整端点 | 不把其他有效端口重写为 48448。无免码能力、关闭、到期和手填首次配对时走六位码。编辑已配对行先验证原授权。两个不同接收器可在同一 IP 上分别使用 48448 和 48449，后者不作为前者的自动备用地址 |

Bonjour 使用 mDNS 和 DNS-SD 发现 `_voice-input._tcp.local.`。PTR 指出实例，SRV 给出目标主机和端口，TXT 提供协议版本和设备 ID，A 或 AAAA 解析监听 IP。接收端发布与所选接口匹配的专用主机记录。发现期间不逐个 IP 试连 48448，也不改动语音服务的发现或端口。 [DNS-SD RFC 6763](https://www.rfc-editor.org/rfc/rfc6763) · [mDNS RFC 6762](https://www.rfc-editor.org/rfc/rfc6762)

首次配对在选中后才从该 HTTPS 端点读取 `/v1/device/info`。Web 在复用旧授权前核对所选 ID，客户端再比对返回的完整地址和 ID。Android 用所选地址和 ID 执行原生配对。限时开放时在同一端点完成 `/v1/pairing/auto/start`、`/v1/pairing/auto/finish` 和认证的 `/v1/health`。桥内沿用固定的 TLS 公钥与申请 ID。状态读取、重新查找和原授权健康检查均不新增配对。

### 手机原生 App

~~~mermaid
flowchart LR
    A[Android 点查找电脑] --> B[系统 NsdManager 浏览并解析局域网公告]
    M[Mac 公布接收服务与实际端口] --> B
    B --> C[列出 Mac，选择后预填 IP 和端口]
    C --> D[手机直连接收器 HTTPS]
    D --> E{设备身份匹配且限时扫描开放}
    E -->|是| F[申请并完成配对，查证原授权]
    E -->|未开放| G[输入当前六位码]
    E -->|身份不符| H[停止并提示重新查找]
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
    E --> F[点选后由 Mac 上的桥接检查身份，开放时免码，否则输入六位码]
~~~

### 手机浏览器

~~~mermaid
flowchart LR
    A[手机打开可达的 Mac 可信 HTTPS 开发页] --> B[请求同源发现 API]
    B --> C[开发服务器在 Mac 上运行 dns-sd]
    C --> D[页面收到 Mac 所在网络的 IP 和端口]
    D --> E[同源配对 API]
    E --> F[点选后由 Mac 上的桥接检查身份，开放时免码，否则输入六位码]
~~~

两个网页都通过相对路径 `/voice-input/receiver-discovery.json` 请求发现。开发服务器在自己的网络接口浏览、解析实例并返回数字 IP 和端口，页面显示的是服务器所在网络的发现结果。手机要先能访问开发服务器，开发服务器还要能访问接收器。接收器授权凭据保存在桥接进程。浏览器原会话刷新时可恢复，重启桥接进程后需重新配对。 [发现 API](../apps/voice-input-mobile/scripts/receiver-discovery-web.cjs) · [局域网页面与同源校验](../apps/voice-input-mobile/scripts/web-lan.cjs) · [接收器桥接](../apps/voice-input-mobile/scripts/receiver-web-bridge.cjs)

静态导出没有同源发现与配对 API，普通网页也没有浏览手机系统 Bonjour 的 Web API。公网服务器只能发现自己所在网络能看见的服务。从另一个源访问已知私有 IP 还取决于服务器跨源策略和浏览器的本地网络访问限制。Chrome 从 142 开始为相关请求引入本地网络访问权限，请求权限需要安全上下文。当前桥接要求同源，浏览器获准访问局域网也不会改变桥接校验。Mac 的 HTTP 回环可被浏览器视为可信上下文。手机开发页使用受信 HTTPS，证书须覆盖实际访问的 IP 或主机名。浏览器验证开发页的证书，桥接再核验接收器自己的 TLS 身份。 [Fetch](https://fetch.spec.whatwg.org/#concept-request-mode) · [安全上下文](https://w3c.github.io/webappsec-secure-contexts/) · [Chrome 本地网络访问](https://developer.chrome.com/blog/local-network-access)

## Mac96 限时自动配对

[双端验收](voice-input-ui-acceptance.md#mac96-自动配对扫描)按发送端分开记录。Mac 上的开关管理首次免输码时段，手机的「查找电脑」负责发现。首次配对只在用户点选一行后，Android 原生桥接或 Web 同源桥接才向所选地址读取设备信息。旧公告无设备 ID、旧端未开放和手填都保留首次六位码入口。下方六位码步骤描述手动路径。

- 首次免码要求用户信任所选局域网端点。对照 Mac 的名称和完整地址。设备 ID 与设备信息不一致时中止。已有授权优先核验原公钥和授权，未知设备不能沿用原配对。
- 与 OpenDesk v1 互通。核对设备信息后固定 TLS 公钥，通过 `/v1/pairing/auto/start` 和 `/v1/pairing/auto/finish` 完成一次申请。电脑以实际截止时间和当前监听裁决，成功换码且不延长窗口。Android 先加密暂存待确认记录，明确拒绝只移除本次暂存，完成响应不明时用原凭据查证。
- 先按完整地址（含端口）归组。同端点新旧公告优先取有效 ID。同端点出现两个不同 ID 时整组隐藏并提示，后到的旧公告、重复项或已配对行都不能消除冲突。重新查找后按新结果重新判断。其他地址仍可选。同 ID 的可选地址在候选中合为一行，已配对的原设备按认证结果迁移。手机两个管理入口及发现列表在展示时按 IP 保留已有或首个合格项，端口不同也不追加。端点认证仍可使用原身份的全部合格地址。显式不兼容的协议主版本不参与选择。见[候选处理](../apps/voice-input-mobile/src/receiverDiscovery.ts)。
- 选中地址、身份或已保存公钥不符时中止，不替换原记录，不自动改选其他行。申请冲突或限流时提示取消，稍后重查。明确关闭和到期时保留地址并聚焦空码框。
- Web 向电脑提交完成请求后，后续同一申请的查询只带原凭据检查连接。即使完成回执和连续两次健康检查都丢失，也不再向电脑提交完成请求。Android 在取消与原生保存同时发生时重读设备列表，未确认的配对仍须查证。首次免码配对保留明确选择的本地文稿。Android 支持多台，Web 开发桥每个会话只保留一台。
- [Android 实现](../apps/voice-input-mobile/modules/voice-receiver-native/native/auto_pairing.go) · [Web 桥接](../apps/voice-input-mobile/scripts/receiver-web-bridge.cjs) · [首轮证据](../apps/voice-input-mobile/evidence/mac96-auto-pairing-2026-12-26/README.md) · [关窗、到期与恢复复验](../apps/voice-input-mobile/evidence/mac96-auto-pairing-2026-12-26/recheck/README.md)。仓内独立 Go 接收器、OpenDesk 小应用、iOS 原生及 Windows 的能力分别验收。

## 已有配对的电脑换址

已有有效配对时，换 IP、换监听端口或接收器重启后，从任一电脑连接入口点「查找电脑」即可尝试恢复，点原设备行重连也可找到新的候选端点。无发现公告但已知新地址时，用原行的铅笔编辑完整端点。恢复不依赖自动配对开关，不输入六位码，也不新增授权。恢复地址与选择去向是独立操作，列表更新不触发投递。

公告仅提供候选。先排除同端点身份冲突，再用原配对核验新端点的接收器身份、固定 TLS 公钥、发送端和授权世代。名称、IP、端口或广播中的设备 ID 单独匹配均不足以继承信任。多个无冲突端点可供验证，只有认证成功后才持久化使用中的地址。迟到的旧检查不得覆盖新结果或恢复已撤销的信任。原地址被别的电脑使用时，不将该地址作为可信回退。没有可验证的新端点时保留原记录与明确的故障原因。凭据失效或主动撤销后，如需重建信任，用户须核对电脑并显式配对。

两处电脑连接每台已配对电脑各保留一行，重复发现只用于更新同一行。Android 原生冷启读回已保存的原配对与端点；Web 开发页在同一桥接会话内复验刷新和换址，重启桥接进程后须重新配对。见[沿用原配对换址与首笔](voice-input-ui-acceptance.md#沿用原配对换址与首笔)和[双入口设备行和计数](mobile-settings-overlay-acceptance.zh-CN.md#双入口设备行和计数)。

## 设备身份与六位码

1. 查找取得候选的地址、端口和显示名。可用公告中的设备 ID 归组候选。是否在线及能否继承原配对由后续的认证检查决定。
2. 首次连接取得接收器的设备 ID 和 TLS 公钥指纹。Android 提交六位码时走原生桥接。当前 Web 首次提交时由同源桥接先检查身份，编辑既有电脑时先显式检查新地址。
3. 用户从眼前 Mac 的管理页读取六位码。CPace 将 TLS 公钥指纹纳入配对证明，通过后才保存授权。重连及改址需用原身份和原授权通过认证健康检查。仓内独立接收器的六位码两分钟内有效，只能成功使用一次。Mac96 OpenDesk 的两分钟是自动配对窗口，手动码有效性以接收器当前状态为准。 [配对协议](../apps/desktop-receiver/internal/pairingcode/client.go) · [界面配对](../apps/voice-input-mobile/src/useReceiverConnection.ts)

## 方案比较

| 方式 | 同一家庭 Wi-Fi | 组播不可用但 TCP 可达 | 访客 Wi-Fi 隔离且 TCP 不通 | 动态端口或换 IP | 操作、维护与身份 |
| --- | --- | --- | --- | --- | --- |
| Bonjour 自动发现 | 查找后选中，无须抄地址 | 无公告可用时转手填 | 即使列出公告也无法配对 | 重新发布后可发现新端点，原配对按认证结果复用 | 公告提供候选。首次配对按所选电脑的实际开放状态走限时免码或六位码 |
| 手填 IP 和端口 | 抄管理页地址再输码 | 直接用已知地址 | TCP 不通时失败 | 从管理页获取最新端点 | 输入成本较高，页面与表单已实现。身份靠六位码或既有配对 |
| 二维码带连接信息 | 扫码省去抄写 | 已知端点可达时可用 | TCP 不通时失败 | 要刷新二维码，旧截图可能过时 | 需维护生成、扫码、权限和手填回退。候选可带版本、地址和端口，仍做六位码认证。待评估 |
| 按固定端口逐个试 IP | 要知道子网边界且接收器使用约定端口 | 目标可达且端口相符时可能找到 | TCP 不通时失败 | 与动态端口冲突，换网段要重定范围 | 用户少抄写，维护成本高，受多接口、地址范围、防火墙和浏览器约束。探测成功只证明端点应答 |

按 [Mac 发现与配对门禁](voice-input-ui-acceptance.md#mac-发现与配对验收) 记录每端首次配对、错码、冷启或刷新、手填、换地址、去重及离线。各端实测、复跑端点和待验项见 [三端验收记录](../apps/voice-input-mobile/evidence/lan-pairing-2026-12-04/acceptance.zh-CN.md)。
