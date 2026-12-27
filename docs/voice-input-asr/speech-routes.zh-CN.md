# 语音识别路线与个人词库

2026 年 12 月 24 日，按[架构复评](../research/voice-input/voice-input-architecture-evaluation.zh-CN.md)先接入日常直写和单次调用实验。默认保留原稿，已有服务地址不变。此次只在本机运行。见 [EGO 测试记录、原图及限制](../../apps/voice-input-mobile/evidence/ego-speech-routes-2026-12-24/acceptance.zh-CN.md)。

## 在应用里使用

正式听写须满足 [P0 实时听写发布要求](../voice-input-product-requirements.md#p0-实时听写发布要求)。在线入口使用受信 WSS 网关或 Android 讯飞直连。保留的 HTTPS `/recognize` 地址仅供核对或更换，不能开启授权或录音。正式入口本轮没有新增整段兼容模式。

1. 在「设置 → 语音服务 → 更改地址」填入可信网关，或点预设预填。点「取消」保留原服务和授权。核对地址、收音方及录音的处理位置，点「应用地址」后再开启「授权此识别服务」。04、05、07 和百度网关会把录音转交云端。个人词库只影响识别后的文字处理。
2. 打开「设置 → 文字整理」，把「快速方案」改为「个人错词纠正」，打开「电脑直写时使用个人词库」。
3. 在「个人词库 → 新增词条」填写别名、标准写法和可选的语境。示例用「马克当」对应「Markdown」，语境按行填「格式」「文档」。确认词条，点「保存整理设置」。
4. 配对电脑并把光标放在目标输入框内。按住中央手柄说话，松手结束。电脑直写就绪时，也可轻点语音状态框开始录音，再点「停止」。开录检查期间快抬手柄会取消本次尝试。手机保留识别原稿，电脑只收到一份结果。未配对时需主动选择「本地文稿」才可单独录音。已有的明确本地选择会保留。

在「设置 → 语音服务」关闭授权即可撤回。免长按录音时点左上角齿轮，选择「取消本段并撤回授权」，即可停止后续发送。已送出的音频无法收回。要换回原服务，请重新应用地址、授权，再主动录新段。Android 失败录音从「设置 → 语音服务」处理。应用会阻止向不同收音方或以不同语言重试。缺少收音方证明的旧录音也不能重传。

电脑端结果待查时，从「更多操作 → 查看投递」查询原电脑的原投递。先查清结果，避免重复粘贴。最近一笔语音有明确未写回执时，可从同一入口复制该笔文字。待机时从语音状态框下滑松手换行，上滑松手撤销上一句。回拖归中不会触发录音。

个人词库开关默认关闭。开启并保存会撤回模型自动修复授权，关闭词库不会恢复旧授权。需要模型时先关闭词库直写、保存，再授权模型。词库在起录时读取已保存配置，直写只采用适用于当前语境的已启用个人词条。配置变化、歧义、引用、校验失败或超时均保留原稿。没有有效识别终稿时零投递。直写仍受[原字段、焦点和读回要求](../voice-input-ui-acceptance.md)约束。

## 按路线选择部署

服务主机上的应用信息、密钥文件和离线检查见[语音服务的应用信息与密钥](speech-credentials.zh-CN.md)。下表的网关路线在手机端只配置受信网关及授权。Android 自用账号另有[讯飞直连候选](ANDROID-XFYUN-DIRECT-PRD.zh-CN.md)，可绕开家庭网关，跨网络真机待验。

| 编号 | 实现和用途 | 本轮验证范围 |
| --- | --- | --- |
| [01](../funasr-streaming.md) / [02](../voice-input-product-requirements.md#电脑直写的自动文字修复) | 流式原样与可选的终稿文字修复 | 01 有本机真实模型和仓库样音。真机实麦另验 |
| [04](../../services/xfyun-iat-v2/README.zh-CN.md) / [05](../../services/bailian-asr/README.zh-CN.md) / [07](../../services/doubao-asr/README.zh-CN.md) | 讯飞听写、百炼原样、豆包云端二遍各用独立网关 | 本机网关和模拟上游，真实云端的协议、质量、费用与时延均待验 |
| [baidu](../../services/baidu-asr/README.zh-CN.md) | 百度语音识别。仅在配置独立的受信 WSS 网关后启用，服务端需配置凭据与服务权益 | 本设置专项使用本机适配器、测试证书和模拟上游。[独立云端探测](../../apps/voice-input-mobile/evidence/ego-baidu-asr-2026-12-24/acceptance.zh-CN.md)返回文字，但无法证明录音末尾覆盖，真实直写未放行 |
| [08](../../services/funasr/two-pass.zh-CN.md) / [12](../funasr-local.md) | 08 流式预览后重新识别整段，12 停录后识别。保留为独立实验和旧服务 | 正式听写不选用。客户端拒绝已声明的 08 地址和 HTTPS 整段路由 |
| 18 / 18-C | 01 或云端流式识别后，在应用本地执行个人词库 | 01 用真实 S7 样音复测，18-C 通过 04 的模拟上游验证，无文字模型请求 |
| [06](../../services/bailian-asr/README.zh-CN.md) | 独立的百炼轻润色对照服务 | 无独立原稿证明，排除在直写预设外 |
| [13](../../services/qwen-realtime/README.zh-CN.md) / [14、15](../../services/omni-composition/README.zh-CN.md) | 双结果、单次整段成文和带原稿的成文对照 | 命令行离线检查和模拟测试，无手机成文入口、自动写入或真实云调用 |

03、09、10、11、16、17 和 02 的其他部署变体没有作为新方案在本轮落地。端侧模型、系统听写及设备性能需要另行验证。历史评估中的排序仍是初筛意见。

## 配置可选预设

打包或启动 Expo 前设置 `EXPO_PUBLIC_VOICE_ASR_GATEWAYS`，值是以路线编号为键的 JSON。未设置时保留手填和已有发现流程。该变量会进入客户端，只放公开地址，密钥留在服务端。每个网关使用独立 WSS 地址，代理路径按对应服务说明配置。修改后重启开发服务或重建应用。下面的 `.example.test` 仅供隔离测试，不能直接用于手机。

~~~sh
export EXPO_PUBLIC_VOICE_ASR_GATEWAYS='{"01":"wss://route-01.example.test/asr","04":"wss://route-04.example.test/asr","05":"wss://route-05.example.test/asr","07":"wss://route-07.example.test/asr","baidu":"wss://route-baidu.example.test/asr"}'
~~~

没有部署的项目请从配置中删去。未配置 `baidu` 时不展示「百度语音识别」。预设不会自动选中或授权。网关要有客户端信任的证书，且代理路径应仅指向对应的语音适配器。应用会过滤非 WSS 预设、重复键、冲突地址以及 06、08、13、14、15 对照路线。已声明的冲突和对照地址也不能手填绕过。未登记的 WSS 地址由部署方按 P0 门禁验证上游行为。仅凭握手无法证明服务会在录音中识别或停录时只收尾。

授权绑定已应用地址、声明的服务标识和公开部署版本。切换地址、同址更换标识、手填地址转为预设或反向变化时，旧授权失效。升级时仅有开关、缺少收音方证明的旧配置会保留地址并关闭授权。回滚配置不会恢复已撤销的授权。

**更换上游时优先发布新地址并停止旧入口转发。** 若仍需沿用同一地址和标识，请轮换公开的 `EXPO_PUBLIC_VOICE_ASR_GATEWAY_REVISION` 并重建客户端。这个版本对所有识别网关生效，需要重新授权。仍使用旧版本的客户端无法感知服务器内部的静默切换，部署方须在网关侧阻止旧客户端向新收音方发送。预设可见只表明配置有效。真机证书、云端服务权益、识别质量与时延仍须独立验证。

本次 [EGO 设置、授权、词库与直写专项](../../apps/voice-input-mobile/evidence/settings-ui-2026-12-24/acceptance.zh-CN.md) 含失败复现、最终构建指纹、原图与回执。

## 用 EGO 复测

在第一个终端从仓库根目录进入应用目录，使用项目已安装的依赖。保留上面的预设变量。

~~~sh
cd apps/voice-input-mobile
EXPO_OFFLINE=1 CI=1 node scripts/web.cjs 18942 18943
~~~

第二个终端也从仓库根目录开始。需要可从 Node 解析的 Playwright 和带有三个网关共同依赖的 Python 环境。本轮为 Node 22.22.3、Playwright 1.60.0、Python 3.13.11、websockets 17.4。若 Playwright 安装在全局，可用 `export NODE_PATH="$(npm root -g)"` 指定模块目录。

~~~sh
cd apps/voice-input-mobile
export VOICE_WEB_ORIGIN=http://127.0.0.1:18942
export VOICE_BROWSER_EXECUTABLE='/Applications/ego lite.app/Contents/MacOS/ego lite'
export VOICE_ROUTE_PYTHON="$(command -v python3)"
export VOICE_TEST_PRESETS=1
export VOICE_ROUTE_EVIDENCE="$(mktemp -d)"
npm run test:ui:routes
node --test --test-concurrency=1 tests/web-automatic-deployment.acceptance.cjs tests/web-focused-delivery.acceptance.cjs
~~~

[路线脚本](../../apps/voice-input-mobile/tests/web-speech-routes.acceptance.cjs)启动并清理本机上游、网关与隔离浏览器。若无预设，去掉 `VOICE_TEST_PRESETS` 走手填。默认跑 12 个行为检查。要增加两次 S7 识别，在另一终端按 [01 流式服务说明](../funasr-streaming.md)用现有本地权重启动独立服务。下面的 `FUNASR_PYTHON` 和 `PARAFORMER_DIR` 分别指向装好 FunASR 的 Python 和本地 v2.0.4 权重目录。

~~~sh
OMP_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 \
HF_HUB_OFFLINE=1 MODELSCOPE_OFFLINE=1 TRANSFORMERS_OFFLINE=1 \
"$FUNASR_PYTHON" -B services/funasr/streaming_server.py --port 18948 --model-dir "$PARAFORMER_DIR" --cpu-threads 1
~~~

在第二个终端运行 `VOICE_TEST_FUNASR_PORT=18948 VOICE_ROUTE_EVIDENCE="$(mktemp -d)" npm run test:ui:routes`。脚本核对服务健康信息与 S7 摘要。结束后停止自行启动的流式服务和 Expo。脚本不会启动真实云服务。

## 真机接续

按[原位更新要求](../android-usb-update-acceptance.zh-CN.md)核对设备、用户、包名、签名和版本。用待交付构建复测[设置浮层](../mobile-settings-overlay-acceptance.zh-CN.md)的安全区、底部收边与滚动。随后用真实麦克风和已配对电脑做长短句、点停和松手、切换焦点、独立换行、按原投递撤销、离线和超时。每项都要保存原图、原目标全文、对照字段与同笔回执。真实云识别另需可用网关、服务权益和对应录音的外发授权。
