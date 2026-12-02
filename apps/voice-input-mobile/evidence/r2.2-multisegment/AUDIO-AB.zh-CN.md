# R2.2 网页按住录音对照

## 固定音频

默认样音为 Git 对象 `df8d3d0:apps/gamejoypad-preview/sample.wav`。工作区归档 `apps/prototype-preview/archive/gamejoypad-preview/sample.wav` 与它逐字节一致，SHA-256 为 `4fa75add61563c4b52b74a51f352cb066dc12c5e5a07c447cda3ae2f89ed1ad7`。音频为 16 kHz、16 位单声道 PCM，3.385 秒，预期 ASR 原文为「你好今天我们测试中文语音识别」。上一轮 Web 和 Pixel 5 已用这段非敏感样音验收。仓库未找到其他已标明可用于本轮的固定语音素材。[归档样音](../../../prototype-preview/archive/gamejoypad-preview/sample.wav) · [先前 Web](../r1.2-web/final-review/README.zh-CN.md) · [先前 Pixel 5](../direct-voice/ACCEPTANCE.zh-CN.md)

## 浏览器与复跑

Playwright 1.60.0 已实际启动 Chrome 158.0.8127.91 和自带 Chromium 148.0.7778.96。需要可解析的 Playwright、Node、Chrome、Git、FFmpeg 与 FFprobe。在仓库根目录运行。已有正式 Expo 网页时可以直接复用。实测网关 `8104` 的 `VOICE_INPUT_OLLAMA_URL` 是 `http://127.0.0.1:11436`，这是连到隔离 Mac96 Ollama 的本机 SSH 端口。复跑时用已在本机配置的授权转发地址。

~~~sh
EXPO_PUBLIC_VOICE_REFINEMENT_TRIAL=1 \
VOICE_INPUT_OLLAMA_URL=http://127.0.0.1:11436 \
npm --prefix apps/voice-input-mobile run web -- 8104 8105
~~~

另开终端执行。默认每组 3 段，`VOICE_SEGMENTS=10` 可复跑 10 次同音频。`VOICE_POINTER=mouse` 可用鼠标复测，默认通过 Chromium CDP 发送触控按下、移动和松开。`VOICE_AUDIO_MODE=disabled` 只跑关闭组，`enabled` 只跑开启组，`compare` 依次跑两组。`baseline` 跳过试用菜单，用于没有试用入口的旧版。试用授权会立即触发模型预热，先与冷启动取证协调。

~~~sh
export NODE_PATH="$(npm root -g)"
export VOICE_WEB_ORIGIN='http://127.0.0.1:8104/?refinement-fixture=1'
export VOICE_ASR_URL='ws://127.0.0.1:18767/'
export VOICE_MODEL_URL='/__voice_refinement/choose'
VOICE_AUDIO_MODE=disabled \
  node apps/voice-input-mobile/evidence/r2.2-multisegment/check-real-audio.cjs
~~~

冷启动和页面预热取证完成后，将 `VOICE_AUDIO_MODE` 改为 `compare`。JSON 默认写到 stdout，可用 `VOICE_EVIDENCE_JSON` 另存到尚不存在的路径。更换样音时，使用明确获授权的 `VOICE_FIXTURE_WAV`，并用 `VOICE_EXPECTED_ASR` 固定预期终稿。脚本临时补 3 秒静音、记录两份文件的哈希，然后由 Chromium 的文件麦克风把音频送入实际 `getUserMedia`、AudioWorklet 和 ASR WebSocket。脚本未启用受控录音、也未拦截网络。`?refinement-fixture=1` 只用于读取实际页面事件和 SQLite 对账。

关闭组打开「更多操作 → 语音段」后保持文字未授权，直接写原稿。开启组在同一入口明确授权，录完所有段再从顶部 `trial-status` 进入审阅，经 `trial-segment-序号` 逐个确认原文并使用 `trial-choice-raw`。每组使用独立浏览器上下文。每次按住验证非零 PCM、松手前与实际 ASR 一致的字幕、唯一的流式段 ID 和终帧。开启组验证下一次按住时仍有旧段排队，选择之前文稿为空。复制 Markdown 与刷新后的复制结果逐字相等。启用审计查询时还会核对待审阅原文、已采用结果、序号和每段 Markdown。JSON 保留开始至首块 PCM、开始至页面字幕、松手至 ASR 终稿、上一段终稿至下次按下的耗时，以及可选的模型请求计数和页面事件。

这段样音适用于字幕、继续录音、原文采纳和 Markdown 的对照。模型候选质量、两条实际建议采用、覆盖专业术语等的十段矩阵、故障矩阵及至少 30 个热段时延需要独立验收。队列中存在待审阅段只能证明该段仍未决定采用文本。推理与录音真实重叠需核对模型请求及审阅时点。

## 网页实测

`8104` 的扩大复跑每组 10 段。20/20 在松手前显示字幕并返回完全匹配的终稿。关闭组 0 次预热和文字请求。开启组 1 次预热、10 次真实模型判断且各段恰好一次，全部返回保留原文。采用前 SQLite 保留全部 10 段原文，Markdown 为空。全部采用后与关闭组 Markdown 逐字一致，两组刷新后分别读回原稿，开启组逐行对账 10/10。[10＋10 段 JSON](audio-compare-8104-ten.json)

| 毫秒，P50 / P95（就近秩） | 关闭组 | 开启组 |
| --- | --- | --- |
| 按下至首块 PCM | 190 / 225 | 190 / 218 |
| 按下至可见实时字幕 | 1435 / 1684 | 1387 / 1810 |
| 松手至 ASR 终稿 | 1193 / 2397 | 1153 / 4012 |
| 上段 ASR 终稿至下一次按下（每组 9 次） | 72 / 176 | 75 / 79 |
| ASR 终稿确认至页面可审阅 | — | 317.830 / 596.590 |
| Mac96 模型推理总计 | — | 212.076 / 483.358 |

开启组的 9 次接录均在上一段模型 HTTP 响应抵达前启动采集，领先 41–344 毫秒。6 次还已经发出下一段的首块 PCM，领先 19–294 毫秒。9 次上一段审阅渲染都发生于下一段按住期间。使用未经干预的正常响应。

2026-12-02 的 `8104` 网页使用本机 Paraformer v2.0.4（`ws://127.0.0.1:18767/`）和隔离的 Mac96 Qwen 2.5 1.5B 网关。Chrome 158 以触控方式每组连录 3 段，6/6 有松手前字幕和匹配终稿。关闭组 0 次文本请求。开启组预热请求成功，随后 3 段各完成一次 HTTP 200 模型判断，均明确保留原文。三个原文在选择前可审阅，文稿为空，逐段选择原文后与关闭组的 Markdown 完全一致。重载和 SQLite 核对确认各写一次且顺序、原文、采用文本及每次追加一致。[正常 A/B 原始数据](audio-compare-8104.json)

| 毫秒 | 关闭组 | 开启组 |
| --- | --- | --- |
| 按下至首块 PCM | 196、178、177 | 195、190、240 |
| 按下至可见实时字幕 | 2146、1312、1348 | 1486、1329、1486 |
| 松手至 ASR 终稿 | 4473、1049、1751 | 1227、2110、966 |
| 上段 ASR 终稿至下一次按下 | 75、60 | 69、67 |
| ASR 终稿确认至页面可审阅 | — | 311.345、314.280、431.770 |
| Mac96 模型推理总计 | — | 236.617、219.992、353.646 |

开启组的下一次录音比上一段 HTTP 模型响应分别早约 79 和 50 毫秒开始。第一处重叠中，第二段首块 PCM 也比第一段模型响应早 33 毫秒。两处均来自正常流量，未延迟回包。

早期关闭组在 `19226` 通过 3/3。`8102` 首次录音的第一条部分结果晚于松手，ASR 终稿 7025 毫秒才到。该入口第二次运行的第二段有实时字幕，但终稿等到应用超时。两次故障的模型请求均为 0，记录保留供对账。[19226 通过记录](audio-disabled-19226.json) · [8102 迟到字幕](audio-disabled-8102-attempt1.json) · [8102 终稿超时](audio-disabled-8102-attempt2.json)

## Mac96 流式服务

已验证 Mac96 回环的 `127.0.0.1:18767/health` 和 SSH 转发返回 `status=ok`、`mode=online`、`paraformer-zh-streaming` v2.0.4。整段识别 `127.0.0.1:18765/health` 也可达。项目文档中的 Mac96 转发地址是 `ws://127.0.0.1:18768/`。正式 Expo Web 开发入口的明文 WS 特例只接受 `ws://127.0.0.1:18767/`。本机该端口已有健康的 FunASR 流式服务。A/B 走本机 FunASR，模型经独立网关去 Mac96。已有可信 Mac96 WSS 时可通过 `VOICE_ASR_URL` 复测。

独立协议实测使用现有 Go `TestRealOnlineStream`，将历史 WAV 转为 16 kHz 单声道 s16le，经临时 SSH 映射去 Mac96。6/6 均在松手前出现部分字幕且终稿完全匹配。首字幕为 1.423–1.757 秒，松手至终稿为 1.593–3.409 秒。5 个热段中有 3 个终稿超过该 Go 测试的 2 秒目标，测试以失败退出。该结果来自桌面端协议客户端。[Mac96 流式复跑命令](../../../../docs/funasr-streaming.md#mac96-与-ssh-转发) · [App 地址校验](../../src/asrRoute.ts)

## Pixel 5 门禁与只读核查

2026-12-02，ADB 看到 USB Pixel 5，Android 13，已安装原应用和隔离验收包 `com.shopable.voiceinput.mobile.acceptance` 0.1.0 (1)。验收包最后安装时间为本地 14:05:35。只读查询未列出活动的 ADB reverse 映射。按本轮约定，网页全项通过后再用本轮 APK 做真机验收，记录 APK 校验值和对应源码。仓库要求可信 HTTPS 文本端点、独立明确授权和原生平台安全证据。现有 Android R2.2-C 只证明受控 HTTPS，iOS 真机 Keychain／TLS／生命周期及 Android 备份／在途后台仍列为缺证。正式自动采用与投递门禁仍关闭。本检查仅查询设备和已安装包，没有运行 Pixel 验收。[NEXT](../../NEXT.md) · [R2.2-C 设备证据](../r2.2-c-local/ACCEPTANCE.zh-CN.md)
