# G08、G09、SF04 与设置 · Web 受控复跑

2026 年 12 月 27 日。Expo Web 工作树磁盘快照，Chrome 159.0.8154.113。两次运行的[源码清单摘要](logs/source-manifest-sha256)一致。采集使用浏览器假麦或测试 PCM，ASR 和接收器均为替身，网络限制在隔离回环服务。无实体开麦、云服务、真实电脑接收或日用文稿。以下原图为受控页面，不能签核 Android 设置尺寸或实体收音。

| 用例 | 预期 | 实测与结论 |
| --- | --- | --- |
| G08、G09 无有效终稿及接录 | 单独「。」不写目标，随后「嗯。」写一次且保留对照。本地文稿刷新不变 | [未识别原图](focused/g08-focused-punctuation.png)和[计数](focused/g08-focused-punctuation.json)确认零写入、零投递。下一段[已写原图](focused/g09-focused-short-next.png)及[前后对照和替身回执](focused/g09-focused-short-next.json)确认原字段为「前A嗯。B」加 LF 和「后」，独立对照不变，只有一次文本请求。另核对[本地刷新原图](focused/g09-local-reload.png)与[全文](focused/g09-local-reload.json)。受控通过。 |
| P8、P10、G09 两种停录及取消 | 停前字幕更新，两种停录均只收尾原会话，取消零投递，成功无需关闭浮层 | [按住原图](focused/xfyun-web-hold-release-preview.png)、[点停前原图](focused/xfyun-web-tap-stop-preview.png)均可读「讯飞」，点停按钮未遮字。[点停结果原图](focused/xfyun-web-tap-stop-proved.png)无自动浮层或遮罩。[按住](focused/xfyun-web-hold-release-proved.json)与[点停](focused/xfyun-web-tap-stop-proved.json)终态清单结合[用例日志](logs/focused.log)确认停前两次字幕、一次正常收尾及有效终稿只写一次。含取消、早到和迟到终稿，共 9 项通过。 |
| G08、SF04 音轨及反馈 | 主动检查后释放音轨，歧义拒录，未知如实显示。起录声尾后接 PCM，实际释放后播放停录及结果音 | [已知](feedback/input-echo.png)和[未知](feedback/input-unknown.png)两张原图与[音轨记录](feedback/input-check.json)一致。假 PCM 落在起录声结束约 101 ms 后，停录及结果音在音轨结束后。[数字时序](feedback/web-fake-mic-playback.json) · [受阻试听原图](feedback/preview-blocked.png)及[计数](feedback/preview-blocked.json)。四组声振偏好包含 11 项试听。[复跑](logs/feedback-rerun.log) 11 项通过。 |
| P9、E01、VS01 语音设置 | 草稿与已应用地址可辨，重开读回授权，撤权不串到其他地址或旧会话 | [重开原图](settings/04-reopened.png)显示当前 WSS 地址和开麦权限、服务许可各自状态。覆盖预设、不同处理方、录音中撤权、故障齿轮、返回及重开。撤权后无新增 PCM 或替身投递。[撤权原图](settings/live-off.png) · [重载后故障入口原图](settings/live-cold.png) · [36 个检查点](settings/results.json)。受控 1 项通过。 |

反馈首轮 3 过、8 失败。隔离代理误拦 Expo 在本机的三个开发套接字，触发控制台错误断言。只放行这三个回环路径后，源文件摘要未变，保持外连拦截，复跑 11 项全部通过。[首轮失败日志](logs/feedback.log) · [复跑日志](logs/feedback-rerun.log) · [首次清理](logs/cleanup.txt) · [复跑清理](logs/cleanup-rerun.txt)。浏览器及自启服务均已关闭。

从手机目录、指向隔离 Expo Web 实例运行以下选例。浏览器夹具准备及真实实麦入口分见[原验收记录](../../../../docs/voice-input-visual-design/feedback/capture/README.md)。

```sh
node --test --test-reporter=spec --test-name-pattern='^(normal touch release|touch cancellation|C11[.]4 XFYUN|G08 and G09|G09 local|an early streaming final|tap Stop automatically|short pointer input)' tests/web-focused-delivery.acceptance.cjs
node --test --test-reporter=spec --test-name-pattern='^(missing and unauthorized|an unreachable saved stream|feedback previews respect|SF04 |Web microphone check|rejected Web start playback|Chromium fake microphone)' tests/web-feedback-audibility.acceptance.cjs
node --test --test-reporter=spec tests/web-voice-settings-authorization.acceptance.cjs
```
