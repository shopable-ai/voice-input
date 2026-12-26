# 百度实时语音识别大模型网关

此网关供独立试用。保留原服务和默认地址。见[目标、UI 条件及复跑步骤](../../docs/voice-input-asr/BAIDU-ASR-ACCEPTANCE.zh-CN.md)和[本轮证据](../../apps/voice-input-mobile/evidence/ego-baidu-asr-2026-12-24/acceptance.zh-CN.md)。百度 S7 实测已取得分句结果，因尾部非零采样缺少覆盖证明而拒绝输出整段，真实直写仍待验。

## 选产品和应用

1. 进入[百度智能云语音技术控制台](https://console.bce.baidu.com/ai-engine/speech/overview/index)，在「资源列表」核对「实时语音识别大模型」的剩余时长、生效和失效时间。单独的「一句话识别大模型」次数不适用。可从[权限及额度诊断](https://console.bce.baidu.com/tools/#/aiInterfacePermissions)核对已有应用的能力。
2. 在「应用管理 → 管理 → 应用详情」选同一个有权限的语音应用。本实现使用其 API Key 和 Secret Key，由网关以 HTTPS POST 向百度换取 Access Token，缓存在进程内。不要填云账号的 IAM Access Key、AppID、控制台登录凭证或其他平台的 API Key。无需开通新产品、创建应用或重置密钥。
3. [官方流式文档](https://cloud.baidu.com/doc/SPEECH/s/rmwdj6ina)列有 Access Token 和 Bearer API Key 两种握手方式。此处仅实现前者。凭证仅随加密上游连接使用，关闭代理和重定向，保留系统 TLS 校验。不要记录握手 URL、报文、凭证、原音和上游错误详情。不要把配置发到聊天、命令行参数或客户端构建变量。

## 安装与配置

在仓库根目录操作。使用磁盘临时目录，Python 3.11 或以上。下例沿用项目的 websockets 版本。已有虚拟环境时可直接将 PY 指向其 Python。

~~~sh
WORK=$(mktemp -d)
uv venv --python 3.13 "$WORK/venv"
PY="$WORK/venv/bin/python"
uv pip install --python "$PY" -r services/baidu-asr/requirements.txt
"$PY" -B services/baidu-asr/credentials.py
~~~

首次配置才运行以下命令。它要求交互终端，无回显录入，已有文件保留不变。

~~~sh
"$PY" -B services/baidu-asr/credentials.py --configure
~~~

位置为 `~/.config/voice-input-baidu/credentials.json`，目录 0700，文件 0600。也可由受保护的服务管理器同时注入 `BAIDU_ASR_API_KEY` 和 `BAIDU_ASR_SECRET_KEY`，见[空字段示例](.env.example)。出现任一环境变量时只使用这对环境变量，防止混用两个应用。不会自动加载项目中的 dotenv 文件。仅在网关的环境设置，浏览器、测试脚本和 Expo 不需要任何密钥。

~~~sh
# 仅换取令牌，不发送音频。只在本地配置就绪后执行。
"$PY" -B services/baidu-asr/auth.py
# 启动独立网关。按真实前端的 origin 配置，可重复传入。
"$PY" -B services/baidu-asr/gateway.py --port 19153 --allow-origin http://127.0.0.1:19150
~~~

网关仅监听回环，支持 `--port 0` 自动分配。GET /health 只返回已配置状态和模型。/asr 仅接受指定网页来源，原生客户端可以没有 Origin。Origin 不承担访问认证。按[反向代理示例](nginx-server.conf.example)只向可信设备或私网开放独立 WSS 地址，替换示例域名、证书、端口及访问白名单。证书须由客户端信任。不要将裸回环端口暴露到公网。

## 网页联调

从「设置 → 语音服务 → 更改地址」手填实际部署的 WSS 地址。可在启动正式网页前把公开地址合并进已有的 EXPO_PUBLIC_VOICE_ASR_GATEWAYS，保留其余项。单独演示的设置如下，示例域名需替换。

~~~sh
cd apps/voice-input-mobile
EXPO_PUBLIC_VOICE_ASR_GATEWAYS='{"baidu":"wss://baidu-asr.internal.example/asr"}' EXPO_OFFLINE=1 CI=1 node scripts/web.cjs 19150 19151
~~~

应用地址前检查处理方，应用后检查「百度语音识别」及云端提示，再单独授权。未设置预设时按手填地址核对服务归属。上游会收到音频。只使用获准的测试内容。首次使用先配对电脑，或明确选择本地文稿。切换服务后需再次授权并主动重录。

## 协议和边界

- 每次录音独占一个 WebSocket。客户端以 online / snapshot 开始，每帧最多 1,920 字节，共不超过 65 秒。网关将 16 kHz 单声道 PCM16 小端音频按 160 ms 重组并限速。末包可短至一个样本，不补齐。收到停止标记后清空缓冲，再发送 FINISH。取消会尝试发 CANCEL 并关闭，已发送的音频无法收回。
- START 仅指定 qianfan-asr-v1、pcm 和 16000。MID_TEXT 更新当前句，FIN_TEXT 按句号序号合并，录中只回可修订的全文快照。同序号同内容重放忽略，冲突、跳号、空结果、错误或未定稿临时句都阻止投递。单段只回一条整段终稿。下游断开不重试。
- 百度按句返回毫秒时间戳，不提供逐样本确认。网关需要发送字节与接收字节相等、已发 FINISH、上游正常关闭 1000、分句完整且末句结束毫秒覆盖最后一个非零 PCM 样本。只有全零尾部可超出该时间戳。通过后 through_samples 等于原录音采样数。此保守规则会拒绝一部分可读结果，包括本轮真实 S7。用户有声环境中的字尾、噪声与模型断句都可能造成拒绝。无法证明尾部时不把字幕提升为终稿。
- 后续云测需重新核对已有额度与样音授权。本轮一次授权已用完。脚本仅允许仓库合成 S7，固定校验 SHA-256、格式及长度。无参数离线自检。经新的授权后才可加 `--send-s7-to-baidu-once --quota-confirmed`。每次调用只发一次，遇错不自动重试。脚本本身不查询账单，不代替额度核对。输出只保留合成样音的文字、时间、字节数、状态及准确性指标。

~~~sh
"$PY" -B services/baidu-asr/probe.py
~~~
