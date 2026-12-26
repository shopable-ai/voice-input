# Mac 96 隔离 LAN 文本修复网关

本轮隔离 Android 验收入口为 https://192.168.28.244:19443/v1/chat/completions。设置选本地电脑、Bearer、模型 qwen2.5:1.5b、协议 chat-completions-json-edits-v1。只在 Mac 96 的 192.168.28.244 上绑定，接收本轮 192.168.28.0/24 的请求。手机直接连接 Mac 96；SSH 仅用于部署和读取控制数据。网关通过 127.0.0.1:11436/api/generate 调用隔离 Ollama。现有共享 Ollama 使用另一进程、另一模型目录和另一端口。

## Android 验收交接

- 公共 CA 在 Mac24Dev 为 /tmp/voice-input-r22-lan-handoff/mac96-r22-lan-ca.pem。只在本轮隔离 APK 对 192.168.28.244 信任此 CA，并保留标准证书链和主机名验证。证书 SAN 只有 IP:192.168.28.244。Android 连接时使用该 IP 地址。证书到期为 2026-12-10 00:56:18（中国标准时间）。
- CA SHA-256 为 A4:71:9E:EC:95:AA:12:19:83:28:09:75:D1:CA:F2:49:F4:7C:B8:A8:E4:E5:91:FD:C4:D7:12:DD:9F:DB:6B:D1。主端点叶证书 SHA-256 为 BC:4E:54:15:A6:32:8D:BD:D7:CD:0F:DF:58:D7:52:06:03:68:88:8B:DD:D7:14:94:99:EF:71:91:70:A0:69:6C。
- 验收人员在 Mac24Dev 的「钥匙串访问」打开登录钥匙串，查项目 com.shopable.voice-input.r22.lan-mac96、账户 voice-input-r22-android，手工录入隔离 App。确认 UI 隐藏输入后再取截图和日志。网关持有的是随机 256 位凭据的 SHA-256，环境变量、命令行参数、证据和服务日志均无凭据明文。
- 同一 IP 的 19444 端口使用独立自签证书，IP SAN 相同。使用上面的 CA 访问时应在 TLS 阶段被拒绝。主端口使用无效 Bearer 返回 401，使用未绑定的模型 ID 返回 400，两者均无推理调用。

## 计数与故障

从有 Mac 96 SSH 权限的电脑运行。控制套接字位于 Mac 96 的 0700 用户目录下并使用 0600 权限。每次 App 用例在前后分别取统计，核对同一个网关 run、requests 差值和 recent 中的 seq；正常授权再核对 modelDispatched 和 modelCompleted。requests 仅计符合 LAN 来源、目标 Host、方法和路由的 HTTPS POST。accepted 还要求凭据和输入合法。modelCompleted 计 Ollama 正常结束且外层元数据校验通过，随后还可按模型决定区分 modelEdits、modelKept 或 modelRejected。replied 记录网关应答尝试，手机收到并校验的次数以手机结果为准。计数与近期 128 条事件在内存中，无正文、提示、凭据、请求地址或 App 标识；重启建立新 run。

Web 聚焦语音的自动修复请求在没有安全候选或候选有歧义时直接返回空编辑。对应 recent 事件记录 `inferenceSkipped: true`，Ollama 调用计数不增加。有安全候选时由 Ollama 决定是否采用。设置中的手动试运行仍实际调用 Ollama，可独立检查服务可用性。

~~~sh
ssh -T mac96 'cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" && curl -fsS --unix-socket control.sock http://localhost/stats'
ssh -T mac96 'cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" && curl -fsS --unix-socket control.sock -X POST http://localhost/arm/late'
ssh -T mac96 'cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" && curl -fsS --unix-socket control.sock -X POST http://localhost/disarm'
~~~

| 故障名 | App 可观察行为 |
| --- | --- |
| busy | 503，Retry-After 为 0，零推理 |
| rate-limited | 429，Retry-After 为 0，零推理 |
| bad-json | 200，响应声明 JSON，正文故意无法解析，零推理 |
| bad-schema | 200，响应为 JSON、choices 为空，零推理 |
| timeout | 保持请求无应答 32 秒；客户端关连接后释放占用，零推理 |
| late | 进行真实推理，合法结果额外延迟 12 秒；若 App 取消并断开连接，网关统计本轮模型耗时及断连，并停止发送 |

故障由同一主地址和模型触发。一次只允许开启一个模式，60 秒内由下一条凭据和模型请求均有效的请求消费。验收时暂停其他使用本入口的操作，以便归因。19444 专用于证书负例，其处理器无模型调用能力。复现地址不可达可在隔离 APK 登记同一 IP 未监听的 TCP 端口，或临时停止本轮独立网关；Wi-Fi 断开和恢复从手机操作。

## 源码和复跑

Mac 96 使用本机 Node、Ollama 和 OpenSSL。部署在 ~/Library/Application Support/VoiceInput-LAN-Refinement。以下在仓库根目录执行。使用 SSH 现有主机密钥验证。导出的只有 CA 公共证书。bootstrap 使用两个本轮专用 GUI LaunchAgent，退出后可按下文显式启动。

~~~sh
umask 077
handoff=/tmp/voice-input-r22-lan-handoff
mkdir -p "$handoff"
ssh -T -o BatchMode=yes mac96 'umask 077; mkdir -p "$HOME/Library/Application Support/VoiceInput-LAN-Refinement"'
tar -cf - -C services/voice-input-text-gateway gateway.cjs prepare-mac96.sh | ssh -T -o BatchMode=yes mac96 'umask 077; cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" && tar -xf -'
ssh -T -o BatchMode=yes mac96 'umask 077; cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" && cat > engine.js' < apps/voice-input-mobile/src/refinement/engine.js
ssh -T -o BatchMode=yes mac96 'cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" && bash ./prepare-mac96.sh prepare "$(command -v node)"'
ssh -T -o BatchMode=yes mac96 'cat "$HOME/Library/Application Support/VoiceInput-LAN-Refinement/ca.pem"' > "$handoff/mac96-r22-lan-ca.pem"
credential_source="$PWD/services/voice-input-text-gateway/credential.cjs"
(cd "$handoff" && node "$credential_source" provision)
ssh -T -o BatchMode=yes mac96 'set -e; umask 077; cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement"; test ! -e bearer.sha256; cat > bearer.sha256; bash ./prepare-mac96.sh start "$(command -v node)"' < "$handoff/bearer.sha256"
rm "$handoff/bearer.sha256"
~~~

隔离模型数据从现有权重复制到独立目录，逐个文件验证 SHA-256，固定模型清单的 SHA-256 为 65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b。模型进程禁用 Ollama 云功能，最多加载一个模型，维持 2 分钟热机。网关只调用固定的回环 API，不接受请求指定上游，也不转发 Bearer。网关复用 App 引擎取得带 UTF-16 偏移并避开保护字段的候选，用和网页验收相同的结构化模型选择方式，请模型从候选中选一条或选 0 保留原文。模型只收到待审文本及候选；证据统计实际工作完成数，App 继续校验整包和段身份。试用词表包含带上下文的 Kubernetes 和 Markdown 拼写候选。主机限制单条输入为 2,000 个 UTF-16 单元、至多四个候选及两笔并发请求。上线须沿用原发布门禁和质量验收。

~~~sh
node services/voice-input-text-gateway/audit.cjs "$handoff/mac96-r22-lan-ca.pem" benchmark
node services/voice-input-text-gateway/audit.cjs "$handoff/mac96-r22-lan-ca.pem" faults
~~~

benchmark 在开始前确认 Mac 96 的隔离 Ollama /api/ps 的 models 为空，便可记录实际冷调用；此前有调用时等权重自然卸载。两个 audit 直接走同网段电脑到 Mac 96 的 HTTPS，测试实际 App JS 协议和引擎，凭据由 Node 子进程在内存中读入。faults 须独占本入口。运行结果按客户端和服务端分别记录。

## 关闭本轮部署

~~~sh
ssh -T mac96 'launchctl bootout "gui/$(id -u)/local.voiceinput.r22-lan-text-gateway"'
ssh -T mac96 'launchctl bootout "gui/$(id -u)/local.voiceinput.r22-lan-isolated-ollama"'
~~~

需要继续本轮时再次运行 prepare 和 start。证书到期后先关闭本轮网关，从隔离部署目录移除本轮 ca.pem、server.pem、server.key、untrusted.pem 和 untrusted.key，再运行 prepare 和 start。给隔离 APK 换信任配置后重新登记该部署。验收结束后撤除手机测试登记，由操作人在本机登录钥匙串删除测试项。
