# Voice Input · Desktop Receiver — 独立桌面接收应用
独立 Go 接收器。当前用法见 [macOS 后台接收与首次设置](#macos-后台接收与首次设置)，执行入口见 [NEXT.md](NEXT.md)。以下 R2.1-A1/A2 是历史记录。

## 1. 原始目标与用户确认
手机独立完成语音识别、手势 Markdown 与纠错，将最终文本可靠投递到已授权电脑；该电脑由独立接收应用完成设备发现、配对、可信接收与经本地授权的连续文字输入。保持旧产品的快速输入价值，不以收件箱/手工复制代替最终目标。用户明确现有桌面应用与新 Receiver 是独立应用，要求新目录；同仓库保留、目录命名 desktop-receiver、Go 为首选工程语言是本轮设计决定，不是新建仓库/指定 UI 框架的授权。

## 2. 证据与现状
- [旧桌面 README](../desktop/README.md) 标题 GameJoyPad Desktop；功能为桌面摇杆、Markdown 编辑器、语音弹窗、识别客户端。
- [旧 main.go](../desktop/main.go) L66–155 初始化语音识别器，某些配置启动 Python；WebSocket 初始化可失败退出。
- [旧 go.mod](../desktop/go.mod) module funasr-demo，含 PortAudio、Fyne、WebView；[hotkey.go](../desktop/hotkey.go) L72–100 依赖识别器，127.0.0.1:19527 用于本机快捷键。旧菜单栏 helper 和粘贴函数仅可作为平台参考，未证明符合远程输入安全与效果验证。
- [历史功能恢复基线](../prototype-preview/LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md) LF01–LF18、LB01–LB10；20条隔离观察已归档，不是旧程序真实 Windows 运行或新生产验收。
- 之前 R2 提交 7c4aae2db89ad7006c7c9d1a55ee80882d33990d 的文件已回读；新路径在其树中尚不存在。前序文档提交创建新目录；R2.1-A1 仅在新目录实现，不修改或重构旧应用。

## 3. 仓库及应用所有权
```text
voice-input/
  apps/
    mobile/                 # 手机端（现有）
    desktop/                # GameJoyPad Desktop（现有，独立应用）
    desktop-receiver/       # Voice Input 独立接收应用（新）
    prototype-preview/      # 手机原型、历史/共用研究合同（现有）
      archive/gamejoypad-preview/  # GameJoyPad 历史原型，仅供参考
  services/funasr/          # ASR 服务（现有）
```
独立 Receiver 拥有入口、Go module、依赖锁、构建/测试、发布包、应用标识、单实例锁、配置、凭据、存储、日志和生命周期；退出/升级/暂停互不影响旧桌面应用。两个程序应可独立安装、启动、卸载和同时运行。旧程序关闭、ASR 不可达、无 Python/麦克风/PortAudio 均不影响 Receiver 的接收闭环。Receiver 不 import funasr-demo，不 require/replace ../desktop，不调用旧进程/API 来实现自身必要能力；不扫描或共享旧配置、token、SQLite、bundle ID、IPC、日志目录，不复用 19527 或 8765。LAN listener 独立于本机管理 UI 和旧服务，实际端口需配置/发现与冲突检测；历史 8088 不作为无认证入口。无需第二仓库，避免拆仓协调；不预设宿主框架插件化或共用安装程序，若未来需要另行评审。

## 4. 独立应用工程边界（原设计，实际文件见本目录）
```text
apps/desktop-receiver/
  README.md                 # 本文件，正式边界
  NEXT.md                   # 唯一执行入口
  go.mod / go.sum           # 独立模块（首选 github.com/shopable-ai/voice-input/apps/desktop-receiver）
  cmd/desktop-receiver/     # 唯一产品入口
    main.go
  internal/
    receiver/              # 生命周期、监听、身份配对、投递账本与应用协调
    platform/              # 目标编辑器/OS 能力适配，按 build tags 隔离
    ui/                    # 最小菜单栏/管理界面，技术选型待验证
  tests/                   # 本应用集成/真实设备测试及证据
  scripts/                 # 本应用独立构建/发布（按实际平台添加）
```
目录按需要增长，不预建大量空 package。先用 Go 标准库与最少可验证依赖实现可独立测试的核心，SQLite/安全存储/菜单栏/原生平台依赖以真实技术尖峰确定。UI 框架不先强制 WebView/Fyne/Wails；验证打包、资源、权限后选。需要 CLI/headless 测试模式时用同一入口，不先建立多个后台服务。仅在至少两个真实消费者需要同一中性能力且接口/测试稳定后评审共享库；默认不为“代码复用”耦合两个程序。共用的是手机—电脑协议字段、fixture、产品需求和验收规则；不是旧代码所有权或进程。

## 5. 责任边界
手机：ASR/Markdown/纠错、最终快照、选择已授权电脑、outbox、原目标重试。Receiver：发现/配对/授权撤销、独立 HTTPS、严格 JSON/hash/sequence、durable inbox、RECEIVED/实际 APPLIED/UNKNOWN、受控插入与条件撤销。旧桌面端：维持自行录音/识别与快捷键职责。快捷搜索/打开应用和目录保留历史需求，但独立动作意图/本地白名单/确认；默认禁用，普通正文不触发，不暴露任意命令。共享 API：[协议](../prototype-preview/DESKTOP-RECEIVER-API.zh-CN.md)、[上游状态机](../prototype-preview/ASR-STATE-MACHINE.zh-CN.md)。不复制一份矛盾协议。
生产管理页用于查看接收状态、启用或暂停、配对和撤销设备授权、授予系统权限、确认外部输入目标。受控编辑器和接收预览留在开发模式。配对与投递使用独立接收器的 v1 协议。

## 6. 方案比较与反方审查
角色化架构设计评分（非独立专家认证，非生产验收）：独立性30、产品匹配25、复用/依赖15、安全可靠20、维护验证10。
| 方案 | 独立 | 产品 | 复用 | 安全可靠 | 维护 | 总分 |
|---|---:|---:|---:|---:|---:|---:|
| A 在旧 apps/desktop/main.go 中混合功能 | 8 | 17 | 12 | 12 | 5 | 54 |
| B 旧目录内新增 receiver-only 分支/命令 | 18 | 22 | 12 | 16 | 7 | 75 |
| C 同仓库独立应用、独立 module/运行/发布 | 29 | 25 | 14 | 19 | 9 | 96 |
| D 单独新仓库、独立开发发布 | 30 | 23 | 9 | 18 | 7 | 87 |
选择 C；满足明确的应用所有权，不强行跨仓、不阻塞旧 ASR 主线。扣4分：实际 OS 安装标识/生命周期与并行运行未验1，最小依赖及可复用代码边界需构建尖峰1，跨平台安全输入/权限未验1，发布/卸载/端到端证据未验1。96 为设计评估，不能代替工程/实机得分；不得为了达到95硬凑生产分。
反方：同目录分支虽能隔离运行却共享依赖/构建/发布，不满足应用独立；新仓库虽隔离但增加协议协调/版本漂移；复制旧实现导致旧缺陷复活；过早共享框架或拆微服务造成耦合/复杂；只做手工复制无法恢复原产品；通用盲粘贴/删除破坏安全。任一越权、误投、误删、重复副作用、伪 APPLIED、数据丢失、静默补发、破坏旧项目或接收需启动 ASR，否决发布。

## 7. 本应用新增隔离验收
| ID | 门禁 |
|---|---|
| ISO01 | 独立模块从新目录 build/test 成功；依赖图无 funasr-demo、PortAudio/旧 ASR/Python 等必要依赖 |
| ISO02 | 旧 desktop 未启动、ASR 失联，独立应用仍真实配对/接收/插入 |
| ISO03 | 两应用同时运行，listener、应用标识、IPC/锁、配置、凭据、数据互不冲突 |
| ISO04 | 独立关闭/重启/升级/卸载，旧应用继续工作，配对/投递状态按策略保留，权限不可串用 |
| ISO05 | 旧 apps/desktop 文件无改动、原有构建入口未受影响；协议/手机改动仅必要且显式追踪 |
| ISO06 | 日常 Receiver idle 不启动 ASR/麦克风/模型、无旧进程；实测资源/延迟，不能凭设计声称更快 |
| ISO07 | 独立产物与启动命令、README、版本、平台签名/权限/故障日志，目标平台按真实测试声明 |
| ISO08 | 应用中自动插入、上下文锁、条件撤销/失败降级、局域网安全与用户隐私均满足 LF/LB/DR |
R2.1-A1 已完成独立 Linux 构建层及部分真实接收事务，ISO 其余实际状态和 LF/LB/DR 证据见 [tests/README.md](tests/README.md)。阶段一尚未通过。先读 NEXT.md 继续，不重复逆向研究。

## 8. R2.1-A1 实际运行与验证

```sh
cd apps/desktop-receiver
go test -race -count=1 ./...
go vet ./...
go build -trimpath -o desktop-receiver ./cmd/desktop-receiver
./desktop-receiver -dev-loopback
```

测试模式仅 127.0.0.1/loopback，临时身份/状态，退出清理；禁止用于真实手机 LAN。打开终端仅本机显示的管理 URL（含短期能力，勿分享或保存到日志）。界面有接收启停、完整邀请、批准、授权设备、显式文稿绑定、最近接收和复制候选；浏览器 UI 仍待真实运行验收。终端 Ctrl+C 退出。Go 标准库，无第三方 module 依赖，因此无 go.sum。测试脚本可选 Python 依赖，不是产品运行依赖。

macOS 生产候选需先在本机验证 `CGO_ENABLED=1 go build -o desktop-receiver ./cmd/desktop-receiver`（需 Xcode Command Line Tools 及 Keychain 权限）；明确选定局域网 IP 后再用 `./desktop-receiver -listen <实际私有LAN地址>:<独立端口>`，默认 loopback 动态端口。当前未验证 native Keychain，不将交叉编译当作 macOS 成功。无 OS secure store 时生产启动拒绝；不使用明文密钥回退。未绑定外部应用且不执行普通正文里的命令，避免不确定输入。

实际追踪、验证命令、限制及性能基线：[tests/README.md](tests/README.md)。并行新增的 apps/aiphone 与 apps/aiphone-legacy 保留在其自身目录，其 Python/HTTP 兼容方案不是本应用的生产通信依赖，不作为安全 v1 门禁的通过证据。旧 GameJoyPad Desktop、手机与 ASR 主线不改。


## R2.1-A2 当前真实外部编辑器候选（覆盖上述历史阶段的对应状态）

已验证代码 SHA 5dbb4aaff87f732cdd23b37e0fef6e457566c656；CI https://github.com/shopable-ai/voice-input/actions/runs/46688974115 两 job completed/success。
独立 Go 接收器与真实 VS Code 1.96.4 扩展宿主已在 Linux 使用 pinned TLS 测试发送器完成实际三段文字/Markdown 编辑、同文异 ID、全文、重复请求、精确条件末段撤销及手改保护。不是手机 ASR、Mac native 或人工交互绑定验收。

候选启动（dev 仅 loopback，不用于真实手机 LAN）：
~~~sh
cd apps/desktop-receiver
go test -race -count=1 ./...
go vet ./...
go build -trimpath -o desktop-receiver ./cmd/desktop-receiver
./desktop-receiver -dev-loopback -enable-vscode-candidate
# 另一终端，同目录，需安装 VS Code CLI
code --extensionDevelopmentPath="$(pwd)/adapters/vscode"
~~~
生产 Mac 须先验证 CGO_ENABLED=1、Keychain 和显式私有 LAN bind。外部候选默认关闭；启用后终端显示独立 adapter URL，与一般管理 URL 分离，禁止泄露。管理端先启用/批准手机或测试发送器。VS Code 打开本地 LF 文件，光标 EOF，命令 Voice Input: Bind Current Editor，输入 adapter URL、选已授权手机并确认；Voice Input: Unbind Editor 或状态栏解除绑定，Ctrl+C 退出。上述人工交互尚未验收。
目前 CR/CRLF 外部拒绝并保留原文；不支持任意光标、ChatGPT、通用 AX、显式已应用修订或 UNKNOWN 完整恢复界面；手机仍缺原生工程和 TLS/secure store/SQLite/ASR 接入、发现及历史设备。以 NEXT.md 为唯一接续入口。

## macOS 后台接收与首次设置

在 `apps/desktop-receiver` 中构建并启动。把示例 IP 换成 Mac 当前的私有局域网地址，`:0` 让系统分配端口。省略 `-listen` 时只监听本机。启动时无需打开窗口，管理页按需打开。

```sh
CGO_ENABLED=1 go build -trimpath -o ./desktop-receiver ./cmd/desktop-receiver
nohup ./desktop-receiver -listen 192.168.1.20:0 -name '我的 Mac' > "$HOME/Library/Logs/VoiceInputReceiver.log" 2>&1 &
receiver_pid=$!
# 启动日志出现 Receiver endpoint 后，按需打开管理页。
./desktop-receiver -open-management
```

如果启动时传了 `-state-dir`，打开管理页时传同一个目录。`kill "$receiver_pid"` 停止该后台进程。管理页只在本机回环地址上提供，通过每次启动生成的本机凭据访问。生产日志只给出打开管理页的命令。

1. **配对。** 让发送端和 Mac 连接同一个局域网。点击「显示匹配码」，用支持 v1 协议的发送端连接。匹配码为 6 位，有效期 2 分钟，只能成功使用一次。发送端可通过 Bonjour 查找 `_voice-input._tcp.local.`，或在桌面「手动连接地址」查看 HTTPS 端点。正式手机 App 的「电脑连接」还未接通发送，当前可用[测试发送端](tests/README.md)验证。关闭广播可加 `-no-bonjour`，Mac IP 变化时以原状态目录和新的 `-listen` 地址启动。
2. **绑定。** 在 macOS「系统设置 → 隐私与安全性 → 辅助功能」中允许接收器。管理页启用接收后选择已配对设备，点击「绑定外部文本框」。在 5 秒内切到目标窗口，把光标放进要写入的文本框。回管理页核对应用和窗口并点击「确认绑定」，然后切回目标文本框。
3. **发送。** 管理页可以关闭。发送时让已绑定的文本框保持焦点，选区保持折叠为光标。切到其他窗口、文本框或选中文字时，先把光标放回原目标，再用同一投递重试。关闭并重开目标窗口、暂停、解绑、撤销该设备或重启接收器后，需要重新绑定。重启后保留已配对设备授权。

目标文本框须支持辅助功能（AX）的选区写入和文本读回，密码框无法绑定。读回确认才返回 `APPLIED`。目标已绑定但失焦或缺权限时，对该设备返回可重试的 `503 NOT_READY`。未绑定时仍按 v1 返回收件回执 `RECEIVED`，之后的绑定不会补写它。写入结果不确定时返回 `UNKNOWN` 并解除绑定，先核对原文本框再决定后续操作。macOS 通用文本框暂时只支持插入。可选 VS Code adapter 继续使用自己的文稿租约和条件撤销。

`-dev-loopback` 的根页面保留隔离文稿和「输入测试」，同模式可通过 `/manage` 测正式管理页。Python 只用于验收驱动。复跑命令和实测范围见[验收](tests/README.md)。
