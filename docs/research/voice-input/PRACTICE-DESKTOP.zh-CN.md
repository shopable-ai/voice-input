# 旧电脑端能不能直接拿来录一场？

2026 年 12 月 26 日 · 源码基线 d7d350d，旧端目录核对时无本地差异。结论用于 [F7 练习设计](../../voice-input-practice-prd.zh-CN.md)。[现成产品与 Web](PRACTICE-RECORDERS.zh-CN.md)和[手机工程](PRACTICE-MOBILE.zh-CN.md)另列。

**有一条流式客户端路径能传完 154 秒。没有找到可以直接交付的整场录音机。** 如果今天要录一遍再听，优先用手边能本地录存、导出、回听的工具。旧端可复用的是设备采样和协议经验。它主要服务于按住出字，缺少独立的原音文件、缺口地图、回听与证据绑定。简单把屏幕上的 60 改大，解决不了这四项。

## 实际构建与调用

[入口说明](../../../apps/desktop/README.md) · [start.sh](../../../apps/desktop/start.sh#L34) · [Windows 构建](../../../apps/desktop/build-windows.bat#L76) · [配置优先级](../../../apps/desktop/config/config.go#L48)。两个脚本按 Go 包构建。macOS / arm64，Go 1.24.0 在 apps/desktop 用 `go list -mod=readonly -f '{{.GoFiles}} {{.IgnoredGoFiles}}' .` 得到前组 hotkey.go、main.go、streaming.go，后组 main_fyne.go、main_standalone.go。只检查文件选择，未构建或启动 GUI。无配置普通前台默认 HTTP，macOS 应用包拷入[本机 WS 配置](../../../apps/desktop/config.json.websocket-local.example)，显式配置与环境可覆盖。这些是脚本默认值，不能识别某台电脑已安装的版本。

[主函数与绑定](../../../apps/desktop/main.go#L84) → [WebView 注入](../../../apps/desktop/ui/webview.go#L64) → [摇杆按下](../../../apps/desktop/index.html#L2288)与[松开](../../../apps/desktop/index.html#L2373)。WS 标志优先进入 goStartStreaming / goStopStreaming，普通 WebView 才走 goStartRecording / goStopRecording。直接在浏览器打开这份旧 HTML 缺原生绑定，不能据 UI 状态宣称已采音。Expo Web 为另一程序。

| 入口 | 采集何时结束 | 缓冲、超时与能否回听 |
| --- | --- | --- |
| 普通本地 HTTP | [startRecording](../../../apps/desktop/main.go#L277) 先初始化 lastVoiceTime。仅 [HTTP 且 UseRemoteService](../../../apps/desktop/main.go#L481) 返回 recognizesOnRelease=true。本地为 false，启动短静音检查与 [startSilenceStopTimer / resetSilenceStopTimer](../../../apps/desktop/main.go#L646)。60 秒后仍录且距上次活动至少 60 秒才停。音量判活动、[有效识别结果](../../../apps/desktop/main.go#L901)及[提交部分文字](../../../apps/desktop/main.go#L770)都可能更新时间。约 1.5 秒的检查用于提交文字 | 16 kHz 单声道时约每秒从内存取走一块，转 WAV 异步识别。边讲边有活动可能跨分钟，计时不能当纯声学静默。松开时先置 recording=false，再考虑余块，[异步入口](../../../apps/desktop/main.go#L826)又会查 recording，存在尾音未识别风险。未见保留整场或回听 |
| 远程 HTTP | 上述判断为 true，跳过静音检测，按住时只往内存写，到松开才[停流、复制并清空缓冲](../../../apps/desktop/main.go#L485)。需满足最短片段及音量判断 | 整段 PCM、WAV 和请求体会叠加占用。[Recognize](../../../apps/desktop/service/funasr_client.go#L136) 用 60 秒 HTTP 客户端超时，独立 RecognizeStream 的 15 秒未走到。服务可接收多长未知。RecognizeFile 尚未实现。[仓内 HTTP 服务](../../../services/funasr/server.py#L154)有临时 WAV 与清理逻辑，既非用户档案，也不能保证远端不留副本 |
| WebView WS · 包装版 Mac 默认配置 | [desktopStreaming.start / stop](../../../apps/desktop/streaming.go#L50) 每次按下建一条流，松手清理后关通道，失焦、触摸取消或上划会取消。不进上面两只定时器。16 kHz 单声道，持续握住仍有操作负担 | [capture](../../../apps/desktop/streaming.go#L110) 通道 128 块，按配置 320 帧/块仅约 2.56 秒排队余量，满则取消。[StreamOnline](../../../apps/desktop/service/online_stream.go#L52) 60 **毫秒**一帧，握手及单次写 2 秒，尾帧后等终稿空闲 5 秒、总计最多 20 秒。未见全程一分钟截断。返回文本未带可用词级坐标。无整场落盘或回听 |
| --hotkey 模式 | [HotkeyApp](../../../apps/desktop/hotkey.go#L428) 另起采集、约 1 秒分块，停止时 WS 发结束信号，等 300 毫秒再停流。该路径没有上述活动定时器 | 用 [ReceiveResult](../../../apps/desktop/service/websocket_recognizer.go#L108) 收 WS 时，每次读前设 60 秒期限。它也不属于 StreamOnline。未见把不足一块的余音另行封存或面向用户的回听 |
| 独立桌面接收器 | [独立应用说明](../../../apps/desktop-receiver/README.md#2-证据与现状)与[实收页](../../voice-input-delivery-verification.zh-CN.md)。手机端定稿，电脑收文字，旧应用、PortAudio 与语音服务均非必要 | 配对只证实建立关系。面板实收核对指定文稿，聚焦直写另核对原字段。任何一项都不能证明电脑正在采音、收音轨、同步材料或可回放。F7 不借用接收凭据 |

[PortAudio 采集循环](../../../apps/desktop/audio/capture.go#L96)读默认输入，成功后交出小端 int16。输入溢出可跳过，其他读错可退出，回调错误没有在此向上返回。Stop 有等待上限。即使连续看见字幕，也无法据此排除漏采。所查[本机流式服务](../../../services/funasr/streaming_server.py#L60)按 10 帧聚合，短尾可能补零，模型缓存随连接，单消息大小与整场总长分开。补零不能算原音。没有用本机或远端模型确认跨窗准确率、静音策略或部署支持。

## 154 秒独立回环

[探针](probes/stream154_test.go) · [原始回执](probes/stream154.txt)。从仓库根目录复跑需已有 Go 及 go.sum 对应的 gorilla/websocket v1.5.3 缓存。依赖首次准备可按仓库锁定版本单取此模块。本次在磁盘临时目录隔离缓存，未改依赖文件。下列步骤只在临时映射里加测试，运行测试时禁用模块下载，全程约 155 秒。

```sh
(
  set -eu
  probe="$PWD/docs/research/voice-input/probes"
  cd apps/desktop
  work=$(mktemp -d)
  trap 'rm -f "$work/overlay.json" && rmdir "$work"' EXIT
  printf '{"Replace":{"%s/service/stream154_test.go":"%s/stream154_test.go"}}\n' "$PWD" "$probe" > "$work/overlay.json"
  GOPROXY=off go test -mod=readonly -overlay "$work/overlay.json" -timeout 200s ./service -run 'TestOnlineStream|TestWaitOnlineFinal|TestPracticeStream154' -count=1 -v
)
```

- 预期按真实时间每 20 ms 送 320 个合成样本，共 7,700 块。仅走生产 StreamOnline 函数及回环 WebSocket，桩端在结束信号前不回字幕。测试桩的读期限放至 175 秒，客户端生产期限未改。逐帧比较字节、总长和短尾，终稿仅为固定 fixture。
- 实测 2m34.001s，2,567 帧，末帧 1,280 B，共 4,928,000 B，与输入逐字节一致。新增探针及既有顺序、重连隔离、等待终稿三项均通过。这里的合成序列与页面合成台词同长，内容不同。没有启动 GUI、PortAudio、真实模型或跨网服务，无法据此宣称已能在某设备上录、转、存、听完整一场。
- 若未来自建桌面录音，采集成功后先顺序写本次私有文件并记录断点，识别仅消费可读区间。溢出和设备切换标不连续，停录排空、核对尾词再封存。先在断网、缺模型、掉盘、切换演示文稿、休眠和进程终止后核实最后可听位置。只有外部文件路线反复损失关键过渡或增加不必要的交接，才优先开发此入口。
