# Pixel 5 局域网录音和发送复测

2026 年 12 月 25 日，在 Android 13 的实体 Pixel 5 和同一 Wi-Fi 的实体 Mac 联调。最终手机构建为「语后本机」0.1.15（15），沿用已装 QA 包名、Launcher 组件和签名。正式标准包未更新。[实装 APK 与内嵌 JS 核验](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/apk-verification.json)

**发送当前文稿只点一次。**「更多操作 → 发送到电脑」和固定面板的「电脑连接 → 发送当前文稿」均直接投递完整文稿。发送前不再开核对浮层。选择已配对面板作为录音去向时，正常松手自动发送本段。收不到明确回执时，可从「更多操作 → 查看投递」查询原笔。

## 面板全文对账

原配对电脑在两个入口报告在线、可写面板。本轮在同一 Wi-Fi 的实体 Mac 上启动隔离的 OpenDesk 局域网接收实现，使用文件面板和独立对照。Pixel 5 的测试文稿及配对在独立临时 Android 用户内。未向原配对电脑发送测试文字，原图形面板实收仍待验。

| 版本及动作 | 预期 | 实测与判定 |
| --- | --- | --- |
| 0.1.11，更多操作后核对全文 | 一次发送并区分全文和单段 | [复现原图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v11-draft-review.png)显示「请核对本段后发送」。确认后完整文稿实际到达，类型为 segment。交互和类型失败。 |
| 0.1.14，更多操作 → 发送到电脑 | 一次点击，一笔全文，无核对窗口 | [连续录像](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v14-one-click.mp4)。点击前两笔，点击后三笔。新增 draft，全文与同笔应用证明一致，对照未变。通过。 |
| 0.1.15，电脑连接 → 发送当前文稿 | 一次点击，完整 Markdown 只写一次 | 第四笔为 draft，手机编辑器原文与电脑新增字段逐字一致。投递 7467acbc-04b5-4426-bc71-6bc9c704a43d 回执 APPLIED / PROVED，字节范围 [312, 511)。[手机结果原图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-one-click.png)显示「已写入面板文稿」。通过。 |
| 0.1.15，全屏手柄按住后正常松手 | 正常结束自动发一份该段文字 | 实体麦克风收扬声器样音，本机识别为「请把会议纪要保存到测试面板，明天下午3点之前完成。」。只追加一笔 segment，带一个尾 LF。投递 79926424-c1e7-4922-8dd7-2b9ff687f541 回执 APPLIED / PROVED，范围 [511, 585)。[连续录像](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-auto.mp4)及[结果原图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-auto-result.png)。通过。 |
| 0.1.15，上滑取消 | 取消后不新增写入 | [手机原图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-cancel.png)。面板及账本均维持五笔。通过。 |

[逐笔原文、目标前后全文、对照及同一笔回执](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/panel-ledger.json) · [面板全文](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/panel-final.md) · [对照文件](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/panel-control.md)。逐笔核对实写次数、UTF-8 范围、长度和摘要。文件均为隔离测试资料。

## 分项结果

| 用例 | 实测与剩余条件 |
| --- | --- |
| P1 原位更新 | 同签名 USB 原位更新，实装 APK 摘要与候选一致，原首装时间和系统麦克风授权保留。工作结束已切回用户 0，系统锁屏，文稿、服务地址、偏好及原配对的升级后界面读回待解锁。标准包、无网冷启、读屏和异常安装矩阵待验。 |
| P2 配对 | 0.1.11 发现隔离接收器，单次点选预填，错码拒绝且面板仍空，带前导零的正确六码建立一笔配对。0.1.15 冷启沿用隔离配对。隔离监听关闭后[显示离线](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-offline-redacted.png)。测试接收进程在该轮到达 30 分钟上限，复网未签核，期间无补写。手填新配对、换地址及完整去重待验。 |
| P3 面板 | 隔离 LAN 的单击全文及松手自动单段通过。原配对图形面板待验。 |
| P4 光标直写 | macOS 通用辅助功能无法用一次编辑器操作校验起录字段、全文、UTF-16 选区及捕获连续性。继续封闭新直写、独立 LF 和撤销。接收器明确报告安全阻塞。[桌面回归和候选复核](../apps/desktop-receiver/tests/p4-focused-input-review.zh-CN.md)。正式编辑器正例待验。 |
| P5 防误写 | 手机实测上滑取消无投递。桌面协议回归保持原 ID 和稳定拒绝。真机切焦、改文、断线和迟到回执矩阵未跑全。 |
| P6 拖动 | 0.1.15 电脑全屏手柄可录、松手写一次，上滑取消不投递。0.1.14 本地横拖标题档落稿一次，识别有明显错字。最终版八方向、近远档、回中和读屏待验。 |
| P7 声音 | 系统维持振动模式和原音量，应用提示响铃后可试听。可听反馈待验。 |
| P8 识别服务 | 使用本机普通话完成实麦样音。未向讯飞发送音频，也未调用外部文字模型。外部服务实麦闭环待验。 |
| P9 侧栏和浮层 | 0.1.11 四行页签、短设备卡宽 421 px 且选择电脑仍分屏。0.1.14 新样本裁去第四页签。0.1.15 四页签完整同一行，点按区各 189 × 121 px，约 69 × 44 dp。安全区外框 y=136–2208，页内滚动时标题和页签固定。电脑页内部滑动 44 px，末项下沿距白面底 33 px（12 dp）。短设备卡约 170 px。选电脑后语音区高 1137 → 1929 px，0.1.14 已实触切回本地恢复分屏。电脑连接底部浮层独立运行了单击全文。大字、长名、软键盘、横屏和读屏待验。 |
| P10 识别质量 | 一段普通话样音通过实际面板读回，另一段长样音在本地成稿，准确性失败。真人短句、专名、混语、静音及恢复矩阵待验。 |
| AR01–AR06 文字整理 | 单元回归通过。缺实际处理方授权和可安全直写的目标，同段录音、实际改字、原输入框读回闭环待验。 |

[页签原图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-tabs.png) · [电脑页末项脱敏图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-gear-end-redacted.png) · [独立连接浮层脱敏图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-more-computers-redacted.png) · [全屏原图](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/v15-full.png) · [几何数据](../apps/voice-input-mobile/evidence/lan-readiness-2026-12-25/pixel/geometry.json)。截图维持 1080 × 2340，连接图只遮盖网络地址。

移动端类型、单元及发现回归通过。最终投递和浮层重点单测 16 条通过，依赖独立安装项 1 条跳过。Chrome 单击发送、原 ID 和设置布局重点用例 10 条通过。只签核已运行的场景。
