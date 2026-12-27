# C11.4 定稿修订 · 受控浏览器证据

基线为 `1bc8b58` 加工作区。发送端为本地 Expo Web，使用当前 Chrome 和假麦克风。讯飞网关快照及电脑直写回执由隔离夹具提供。每张原图为 390 × 844。未请求真实讯飞、未使用实体手机或系统光标。

两轮期望一致。结束标记后释放晚于 600 毫秒的非终态修订，释放终态前录音、等待与修订三个检查点均零 POST、零写入、零成功提示。有效终稿为「讯飞实时测试。」。期望原字段由 `前A旧B\n后` 变为 `前A讯飞实时测试。B\n后`，光标为 UTF-16 `9,0`。对照字段全文保持。一笔 POST、一笔应用，重复终帧零新增。首页语音区反馈一次，自动确认、浮窗及遮罩均零。

| 入口 | 原图 | 实测与判定 |
| --- | --- | --- |
| 按住松手 | [录音中](web/xfyun-web-hold-release-preview.png) · [等待定稿](web/xfyun-web-hold-release-awaiting-final.png) · [已写入](web/xfyun-web-hold-release-proved.png) | 修订 729 ms，终稿 908 ms。前置检查点为零。全文、光标、对照、一笔 `APPLIED / PROVED` 和零浮层均符合预期。**受控通过**。[时序与读回](web/xfyun-web-hold-release-proved.json) |
| 轻点录音再点停止 | [录音中](web/xfyun-web-tap-stop-preview.png) · [等待定稿](web/xfyun-web-tap-stop-awaiting-final.png) · [已写入](web/xfyun-web-tap-stop-proved.png) | 修订 715 ms，终稿 918 ms。前置检查点为零。全文、光标、对照、一笔 `APPLIED / PROVED` 和零浮层均符合预期。**受控通过**。[时序与读回](web/xfyun-web-tap-stop-proved.json) |

在 `apps/voice-input-mobile` 启动本地 Expo Web 后，通过 `VOICE_BROWSER_CHANNEL=chrome npm run test:ui:streaming` 可运行本组及既有实时用例。本轮单独筛选 C11.4 的[回归日志](web/matrix-chrome.tap)为 2/2。[原 ID 查询与面板既有回归](web/regression-chrome.tap)另计 19/19，涵盖回执丢失、原 ID 查证与面板单段。随 Playwright 指定的浏览器未安装，实际使用本机 Chrome 执行。真实讯飞、正式面板和安全光标直写仍按[交付记录](../../../../docs/voice-input-delivery-verification.zh-CN.md#12-月-27-日--语音定稿与电脑投递纠错核查)待验。

## 生产 Web 复跑

从 `1bc8b58` 和核查时的工作树导出 Expo Web，入口 JS SHA-256 为 `b1c8ce58c48fdc2d131be8df1c4320c020d7e10ddba9f66687d7d51f4a47fac2`。使用本机 Chrome、假麦克风、讯飞快照夹具和隔离字段。[`npm run test:ui:streaming` 日志](exported-web/streaming.tap) 7/7 通过，含下列两项 C11.4。六张原图均已打开核对。等待期间文稿为空，结果只在首页显示，没有自动浮层或遮罩。

| 入口 | 预期 | 实测与结论 |
| --- | --- | --- |
| 按住松手 | 有效终态前零投递。原字段只写完整终稿一次，对照不变 | 结束帧后约 723 ms 给出修订、902 ms 给出终稿。终态前零 POST、零写入、零成功反馈，随后一笔 POST 和一笔 `APPLIED / PROVED`。字段第一行是「前A讯飞实时测试。B」，第二行「后」保留，光标 `9,0`，对照不变。受控通过。[录音中](exported-web/xfyun-web-hold-release-preview.png) · [等待](exported-web/xfyun-web-hold-release-awaiting-final.png) · [结果](exported-web/xfyun-web-hold-release-proved.png) · [全文与回执](exported-web/xfyun-web-hold-release-proved.json) |
| 轻点录音再点停止 | 录音时可见临时字幕，停录后采用同会话有效终稿。写入、对照及反馈同上 | 约 732 ms 给出修订、934 ms 给出终稿，终态前三个计数均为零，之后目标、光标、对照及单笔回执符合预期。受控通过。[录音中](exported-web/xfyun-web-tap-stop-preview.png) · [等待](exported-web/xfyun-web-tap-stop-awaiting-final.png) · [结果](exported-web/xfyun-web-tap-stop-proved.png) · [全文与回执](exported-web/xfyun-web-tap-stop-proved.json) |

同一工作树手机 `npm run typecheck`、`npm test` 通过，后者有两项可选 Playwright 布局检查跳过。讯飞网关 `python -B -m unittest discover -v` 51/51，电脑 Go 接收器 `go test -count=1 ./...` 通过。本轮仅做 USB 盘点，未安装、未请求真实云端，也未向真实面板或系统光标写入。
