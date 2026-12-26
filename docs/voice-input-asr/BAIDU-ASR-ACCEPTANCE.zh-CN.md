# 百度实时语音识别的目标与关键 UI 验收

## 产品目标

从「设置 → 语音服务 → 更改地址」接入独立百度网关，保留原服务、发现流程和个人词库。已配对后，用户在电脑聚焦输入框即可说话。录中允许修订字幕，停止后只把有效整段写入起录时捕获的选区一次。日常逐句确认、发送、重新选目标和电脑热键均为零。首页不增加录音历史、历史转写入口或计数。

预设键为 `baidu`，不占用原路线编号。手机只保存受信 WSS 地址和该接收方的授权。网关持有应用凭据。切换服务不自动重发任何一段。

## 关键 UI 验收条件

使用待交付构建、隔离浏览器和合成文稿。原框为「前A旧B」接换行和「后」，UTF-16 选区 [2, 3) 选中「旧」。同页另有可切焦框和独立对照框。每次记录手机状态、文稿、三个字段的全文与选区、捕获及请求次数、原投递和回执的脱敏标识。字段图中的软换行按读回 JSON 判定。

| 编号 | 操作与输入 | 必须满足的条件 |
| --- | --- | --- |
| B01 | 先授权 FunASR，选百度预设，再手填同一 WSS 地址并应用 | 预设只填地址。应用后显示百度语音识别、云端传输提示及 WSS 实时转写。旧授权失效，未授权按住零捕获、零开麦、零连接、零投递。重新授权本身不启动录音 |
| B02 | 聚焦原框，正常点停 | 开麦前捕获原字段与选区。录中「马克档」修订为「马克当」，第二句可改写，首句定稿时不投递。停止后唯一整段覆盖全部样本并替换「旧」，光标落在新增文字后。原稿和目标一致 |
| B03 | 保存个人词库，按住手柄后松手 | 格式语境下仅电脑改用 Markdown，手机保留两句原稿。回执与同一捕获、投递、载荷及写入范围一致，B02、B03 各一次 APPLIED / PROVED。其他字段与提交次数不变 |
| B04 | 更多操作中依次换行、撤销上一句 | 不开麦、不识别。独立插入一个 LF。仅验证并撤销上一笔语音，原回执变为 UNDONE，前一句和独立 LF 仍在 |
| B05 | 按住上滑取消，另测录中切焦、恢复焦点 | 取消无终稿和投递。切焦后原稿可保留，但不改原框、新框及对照框，拒绝回执 NOT_APPLIED / REJECTED，恢复后不重发 |
| B06 | 早关闭、超时、断线、服务错误、缺尾句、尾部覆盖不足 | 每次仅一个识别连接，无终稿、无投递、无改投、无新增正文。首页有失败状态，设置内能查看语音服务问题。Web 不保留失败原音，Android 另验设置中的恢复入口 |
| B07 | 从失败状态切回 FunASR，重新授权后主动录制 | 换址和授权本身零重试。新录音使用独立 ID。用本地 Paraformer 及合成样音 S7 分别核对原稿与词库直写 |
| B08 | 百度真实服务 | 只在同一语音应用有实时识别权限、既有可用额度足够、样音获准发往百度时，探测一次指定合成 WAV。单列鉴权、返回、准确性、时延与覆盖。健康响应不能证明真实识别 |
| B09 | 待交付手机与 Mac 原生接收器 | 从真实配对、原生开麦、聚焦和切焦开始复跑 B01–B07。实查设置安全区、末项收边、左下遮罩、长内容滚动及失败原音恢复。原图、真实读回或同笔回执任缺一项均待验 |

每个场景均需逐张打开原图，核对预期与实测。EGO 的触摸、合成音频、浏览器字段与回执按各自范围判定。发布验收仍以[手机直写门禁](../voice-input-ui-acceptance.md)、[设置浮层门禁](../mobile-settings-overlay-acceptance.zh-CN.md)及[语音路线](speech-routes.zh-CN.md)为准。

## 2026 年 12 月 24 日结果

[逐项实测、66 张原图和脱敏回执](../../apps/voice-input-mobile/evidence/ego-baidu-asr-2026-12-24/acceptance.zh-CN.md) · [网关配置与正式 WSS 接入](../../services/baidu-asr/README.zh-CN.md) · [登录语音技术控制台](https://console.bce.baidu.com/ai-engine/speech/overview/index)

- B01–B07 的 EGO 行为检查 18 项通过，百度上游由回环模拟，FunASR 两项用本机权重。B05 上滑时手柄遮挡上方部分提示，视觉问题待处理。浏览器接收器已预置配对，未验证首次六位码配对。协议测试 20 项通过。
- B08 仅调用一次获准的 S7。已有应用鉴权、实际识别和分句返回成功。原文 Markdown 识别为「马克当」。百度末句时间戳早于非零音频结束，保守规则阻止输出整段。真实百度自动直写未通过。本次授权已耗用，无自动重试。
- B09 待真机。尚未在正式设备上部署独立受信 WSS 地址，也未用 Android 原生录音测试设置布局、失败恢复或 Mac 原生辅助功能写入。

## 离线网关测试和 EGO 复跑

命令从仓库根目录开始。需已安装项目依赖、Node、Playwright、uv 和 EGO。若当前 Node 无法解析 Playwright，在本机使用已安装模块的上级目录设置 NODE_PATH。全程使用临时磁盘目录。先核对独立端口，冲突时更换下面各处对应端口。测试脚本给模拟端及网关分配空闲回环端口，不依赖百度凭据。

~~~sh
WORK=$(mktemp -d)
export TMPDIR="$WORK"
uv venv --python 3.13 "$WORK/venv"
export VOICE_ROUTE_PYTHON="$WORK/venv/bin/python"
uv pip install --python "$VOICE_ROUTE_PYTHON" -r services/baidu-asr/requirements.txt
(cd services/baidu-asr && "$VOICE_ROUTE_PYTHON" -B -m unittest -v)
"$VOICE_ROUTE_PYTHON" -B services/baidu-asr/probe.py
lsof -nP -iTCP:19150-19152 -sTCP:LISTEN
~~~

本次启用了可选的本机真实 Paraformer。复用[已有离线权重和 Python 环境](../funasr-streaming.md)，检查服务就绪后运行 EGO。没有这些权重可省略本段和最后的 FunASR 进程清理，脚本会用模拟 FunASR 重录一次，合计 17 项。

~~~sh
F="$HOME/Documents/Codex/gamejoypad-asr-streaming"
export VOICE_TEST_FUNASR_PORT=19152
OMP_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 \
HF_HUB_OFFLINE=1 MODELSCOPE_OFFLINE=1 TRANSFORMERS_OFFLINE=1 \
"$F/.venv/bin/python" -B services/funasr/streaming_server.py --port 19152 \
  --model-dir "$F/models/paraformer-online-v2.0.4" --cpu-threads 1 >"$WORK/funasr.log" 2>&1 &
FUN_PID=$!
~~~

启动正式 Web 包。下面的 .example.test 地址只在隔离上下文中映射到回环，未关闭 TLS 验证。可以省略 VOICE_TEST_PRESETS 来仅核对手填流程。测试会清理 Playwright 会话及 Python 模拟网关。以下命令用子 shell 退出时清理两个本机服务。

~~~sh
(
  cd apps/voice-input-mobile || exit 1
  export VOICE_WEB_ORIGIN=http://127.0.0.1:19150
  export VOICE_BROWSER_EXECUTABLE='/Applications/ego lite.app/Contents/MacOS/ego lite'
  export VOICE_ROUTE_EVIDENCE="$WORK/results"
  EXPO_PUBLIC_VOICE_ASR_GATEWAYS='{"baidu":"wss://baidu.example.test/asr"}' \
    EXPO_NO_DOTENV=1 EXPO_OFFLINE=1 CI=1 node scripts/web.cjs 19150 19151 >"$WORK/web.log" 2>&1 &
  WEB_PID=$!
  cleanup_baidu_test() {
    kill "$WEB_PID" 2>/dev/null
    if [ -n "$FUN_PID" ]; then kill "$FUN_PID" 2>/dev/null; fi
    wait "$WEB_PID" 2>/dev/null || true
  }
  trap cleanup_baidu_test EXIT
  for attempt in $(seq 1 120); do
    if curl -fsS "$VOICE_WEB_ORIGIN" >/dev/null 2>&1 &&
      { [ -z "$VOICE_TEST_FUNASR_PORT" ] || curl -fsS "http://127.0.0.1:$VOICE_TEST_FUNASR_PORT/health" >/dev/null 2>&1; }; then break; fi
    sleep 1
  done
  VOICE_TEST_PRESETS=1 node --test tests/web-baidu.acceptance.cjs
)
~~~

使用新的空证据目录。按 [Web 用例](../../apps/voice-input-mobile/tests/web-baidu.acceptance.cjs)生成的 results.json 检查每项 images、order、live、recording、before、after、receipt 与截图。测试中的百度端只模拟云响应。真实云探测的边界与命令见[网关说明](../../services/baidu-asr/README.zh-CN.md)。
