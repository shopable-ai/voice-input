# 讯飞语音听写大模型（中英）V2.0 网关

## 这台 Pixel 5 怎么用

从原图标打开测试版，进入「设置 → 语音服务」。覆盖更新后的应用名为「语链内测」。识别位置与文字去向独立。「本地文稿」决定结果保存在手机上。切换识别服务会从下一段生效，保留电脑配对。无需管理网页，也无需每次改包。

1. **本机普通话**。在首页按住中央麦克风，边说边看字幕，松手确认终稿。识别在手机完成，可离线使用。
2. **讯飞听写 V2.0**。让这台 Mac 保持唤醒并联网，手机接入同一可信局域网。当前登录会话若未启动网关，双击 [mac-lan.command](mac-lan.command)。在手机点「选择讯飞 → 应用并切换到讯飞」。已保存讯飞地址时也可直接点「在线服务」。核对当前地址标明讯飞后，由本人开启「授权此识别服务」，再返回首页。录音经这台 Mac 转给讯飞，每段最多 60 秒。网关在线只表示手机读到身份和服务状态。
3. **自己部署的服务器**。在本机模式展开「在线方案与服务地址」，在线模式直接看地址栏。点铅笔「更改地址」，输入支持录中增量回包的完整 WSS 网关地址。可带端口和路径，域名或 IP 要与手机信任的证书匹配。示例格式为 `wss://voice.example.test:19467/team/asr`，示例不能直接使用。核对后点「应用地址」，如仍在本机模式再选「在线服务」，确认处理方后开启授权。旧 HTTPS /recognize 地址保留供核对和替换，正式听写不启用。自建网关按 [P0 实时听写要求](../../docs/voice-input-product-requirements.md#p0-实时听写发布要求)验收。
4. **切换与撤回**。草稿可取消。讯飞预设会保留上次已应用的自定义地址，点铅笔可调回草稿。手动应用另一个自定义地址会替换上次自定义值。更换接收方需重新授权。切本机可保留同址授权，彻底撤回请关闭「授权此识别服务」。已发送的音频无法收回。服务异常时手动切回本机，不自动换路或重送。

专用启动脚本只用于已配置的这台 Mac，运行在当前登录会话，退出登录或重启后需再次启动。停止命令为 `services/xfyun-iat-v2/mac-lan.command --stop`。手机只内置这个专用域名的公钥信任配置。网关使用服务端私有凭据，限制私网监听地址、手机地址及邻居、Host 和 Origin。它依赖可信局域网，地址或设备网络身份变动可能需要更新主机私有配置。请勿暴露到公网。其他兼容服务器使用自身的证书和访问控制。

## 其他主机的回环部署

### 开通与配置

1. 在[讯飞 V2.0 产品页](https://www.xfyun.cn/services/spark_asr_zh_en_v2.0)为正确应用开通指定资源包。在[该服务的控制台](https://console.xfyun.cn/services/iat_zh_cn_mandarin_spark_asr_v2)再次核对应用、剩余量、有效期以及 `AppID`、`APIKey`、`APISecret` 三个字段。Spark-Audio 的 `APIPassword` 属于另一项服务。
2. 通过服务主机的凭据存储向网关进程注入 `XFYUN_IAT_APP_ID`、`XFYUN_IAT_API_KEY` 和 `XFYUN_IAT_API_SECRET`。`.env.example` 只列名称。若使用环境文件，放在仓库外的私有目录并设为 `0600`，由服务账户载入。密钥和签名后的 URL 不放进手机、浏览器地址栏、日志、命令参数或交接。有真实密钥时避免开启 WebSocket 调试日志。
3. 在受信服务主机上运行下方命令。可以沿用已安装 `websockets==17.4` 的 FunASR Python 环境，也可以单独建立 Python 3.11 或更高版本的虚拟环境并安装 `requirements.txt`。

~~~sh
python services/xfyun-iat-v2/gateway.py --port 18769
~~~

4. 网关只监听 `127.0.0.1`。通过现有受限的 TLS 反向代理，将新 WSS 地址的 `/asr` 转到 `127.0.0.1:18769/asr`，保留 WebSocket Upgrade。沿用可信域名、受信证书和局域网或 VPN 访问控制。用独立于原 FunASR 的地址发布，以便分开授权。[nginx 示例](nginx-server.conf.example)中的地址、域名与证书路径均需按服务主机替换，确认允许范围后先用 `nginx -t` 检查。该入口不公开 `/health`。React Web 从可信网页连接时，启动时传 `--allow-origin` 加入实际网页的 Origin，可以重复传参。无 Origin 的原生客户端仍要通过代理或网络访问控制。
5. `GET http://127.0.0.1:18769/health` 的 `configured` 表示网关已启动并加载了配置。通过真实样音和结束回包才能验证密钥与额度。当前没有发布自动发现记录，先手填受信的新 WSS 地址。
6. 启用前向使用者说明语音会经网关转交讯飞云端。用户同意后，在手机选择「应用地址」并开启该地址的「授权此识别服务」。只先录制获准的测试短句。恢复时明确切回原已授权的 FunASR 地址，再主动录一段。网关不会自动换路或重送。

## 协议与行为

- 讯飞接口固定为 [V2.0 官方文档](https://www.xfyun.cn/doc/spark/spark_zh_iat_new.html)中的 `wss://iat.cn-huabei-1.xf-yun.com/v1`。网关逐段签名，按约 40 ms 分包发送 PCM，尽量贴近采集节奏。正常停录后先送完短尾音频，再发一次结束帧。超过 60 秒拒绝提交，以免写入截断的结果。
- 新版客户端声明 `text_mode: "snapshot"` 后，网关发送可覆盖前文的完整临时字幕。追加与替换由网关处理。终稿只能在停录且云端返回终态后发送，带完整的 `through_samples`。旧客户端仍可接收完整终稿，录音中没有讯飞临时字幕。原 FunASR 的按段增量继续有效。
- 网关断流、云端拒绝、错误返回、超时和提前结束都不会产生可写终稿。取消关闭该段连接，已经发送到云端的音频无法撤回。

## 测试

~~~sh
cd services/xfyun-iat-v2
python -B -m unittest -v
~~~

上述测试只连接本机模拟上游。真实云端、Web 夹具及 Android 实物验收见[目标与关键 UI 用例](../../docs/voice-input-asr/XFYUN-IAT-V2-ACCEPTANCE.zh-CN.md)。

## 四段样音与真实调用边界

**2026-12-25 已执行完毕，剩余测试授权为零。** [四次真实回执](../../apps/voice-input-mobile/evidence/xfyun-pixel5-2026-12-25/live.json)已保存。以下真实入口仅作流程记录，不得复跑本批次，也不能用私人录音替换。切勿直接双击 probe-approved.command。日常启动仅用上方 mac-lan.command。

macOS 可在项目根目录运行 `services/xfyun-iat-v2/probe-approved.command --preflight` 做离线检查。该脚本不加参数会启动下方真实入口一，三项本地隐藏输入完成后立即发送四段，失败即停。使用前核对本次调用记录，避免重复运行。

以下命令从仓库根目录执行。先核对[样音清单](../../apps/voice-input-mobile/evidence/xfyun-live-2026-12-24/preflight.json)。探测只接受本批已获准的普通话、英语、中英混说和静音 WAV，先对所有文件比对完整 SHA-256，再从同一份内存解析 PCM。仅同名或格式相同的替代录音会被拒绝。默认及 `--preflight` 均离线，只报样本信息和三项环境变量的格式就绪状态。退出 0 表示样音检查成功，凭据另看 `fields_ready`。

~~~sh
export VOICE_ROUTE_PYTHON="$HOME/Documents/Codex/gamejoypad-asr-streaming/.venv/bin/python"
export SAMPLES="$PWD/apps/voice-input-mobile/evidence/xfyun-live-2026-12-24/samples"
"$VOICE_ROUTE_PYTHON" -B services/xfyun-iat-v2/probe.py "$SAMPLES" --preflight
~~~

本机可复用上面的 Python。其他主机请替换为装有本目录依赖的解释器。外发前先核实当前产品、应用、剩余额度、已获准样音和已用次数，排除暴露过的凭据。以下真实入口二选一，不能叠加使用同一段。若结果中断或不明，先查原调用，禁止自动重试。

**真实入口一**　在服务主机的独立终端运行下一条命令，依次隐藏输入同一应用的 AppID、APIKey、APISecret。拒绝通过管道输入，进程退出后不保留。安全配置已向 Python 服务进程注入三项时可省略 `--prompt`。单独使用 `--prompt` 不会外发。不要使用旧对话暴露的那组值。

~~~sh
"$VOICE_ROUTE_PYTHON" -B services/xfyun-iat-v2/probe.py "$SAMPLES" --live --prompt
~~~

按上面顺序每段一次，首个失败即停。退出 2 表示输入、配置或运行异常，退出 1 表示协议未通过。报告列出首个失败阶段、请求次数、HTTP 状态或云端数字错误码、预览及时间、修订数、尾包、终态、覆盖样本、参考句和实文。逐句核对错漏，协议通过不能证明转写质量。网关不跟随重定向，关闭可能包含签名请求行或音频的传输层调试日志。

## EGO 本机验收

在没有云端凭据的终端复跑。先核空闲端口 19140–19142、19144–19145。两个终端分别从仓库根目录启动正式 Web 入口，首个终端不设置接收方版本，第二个终端只变更公开版本。部署端在同一地址、同一路线更换接收方时必须更新公开版本或改用新地址，应用无法感知未声明的后端变化。

~~~sh
cd apps/voice-input-mobile
EXPO_OFFLINE=1 CI=1 EXPO_PUBLIC_VOICE_ASR_GATEWAYS='{"01":"wss://route-01.example.test/asr","04":"wss://route-04.example.test/asr"}' node scripts/web.cjs 19140 19141
~~~

~~~sh
cd apps/voice-input-mobile
EXPO_OFFLINE=1 CI=1 EXPO_PUBLIC_VOICE_ASR_GATEWAY_REVISION=changed-destination EXPO_PUBLIC_VOICE_ASR_GATEWAYS='{"01":"wss://route-01.example.test/asr","04":"wss://route-04.example.test/asr"}' node scripts/web.cjs 19144 19145
~~~

第三个终端从仓库根目录使用上述 `VOICE_ROUTE_PYTHON` 和绝对路径 `SAMPLES`。按本机 Playwright 安装位置调整 `NODE_PATH`。脚本默认使用 EGO lite 和隔离配置，每次指定未存在的证据子目录。

~~~sh
export NODE_PATH="$HOME/.nvm/versions/node/v24.14.0/lib/node_modules"
OUT="$(mktemp -d /private/tmp/xfyun-live.XXXXXXXX)"
TEST=apps/voice-input-mobile/tests/xfyun-live.acceptance.cjs
VOICE_ROUTE_EVIDENCE="$OUT/pinned" node "$TEST" --rehearse "$SAMPLES"
VOICE_ROUTE_EVIDENCE="$OUT/web" node "$TEST" --fixture
~~~

两条均只连回环。前者在 AudioWorklet 输出边界注入普通话原 PCM，网关逐包验证并连接固定回包的本机上游。后者用浏览器测试音源、正式流式客户端和真实网关，注入握手、修订、拒绝、断线和超时等场景。测试页把预设映射到本机 WS。另页三字段模拟接收器，01 为显式回退夹具。结束时脚本关闭浏览器和本机夹具，再分别用 Ctrl+C 停止两个 Web 服务。详见[原图与逐项结论](../../apps/voice-input-mobile/evidence/xfyun-live-2026-12-24/acceptance.zh-CN.md)。

**真实入口二**　只在普通话样音仍有授权次数时单独执行。关闭本机夹具，保留首个 Web 服务，在独立服务端终端运行下方第一条命令。在 120 秒内从无凭据的浏览器测试终端运行第二条。入口只允许指定 Origin 和一次会话，逐包对照普通话样音，超长或替换数据拒绝转发。中途取消前已传到云端的前缀仍算一次。以服务端实际调用和终态、浏览器样本数、字段与回执共同判定，记录两份证据。生产受信 WSS、Android 和原生写入另验。

~~~sh
"$VOICE_ROUTE_PYTHON" -B services/xfyun-iat-v2/ego_gateway.py "$SAMPLES" --live --prompt
VOICE_ROUTE_EVIDENCE="$OUT/cloud" node "$TEST" --cloud "$SAMPLES"
~~~
