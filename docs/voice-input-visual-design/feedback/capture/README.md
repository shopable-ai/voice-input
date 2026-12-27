# 听写时，提示音会不会变成正文？

2026 年 12 月 27 日（测试机 UTC+8） · [打开预览](../../preview.html) · [正式录音验收 G08](../../../voice-input-ui-acceptance.md#入口与预期通道) · [本轮源码摘要](source.sha256)

**有这个风险。** 人声很弱时，两段猫叫叠加实验分别把「今天」变成了「每天」、把「公园」变成了「动物园」。把反馈的信号幅度降到原来的 1/4 后，同一组样本恢复了原句。听写时自动降低约 12 dB 是本轮设计初值。它只改变应用内手势音，无法保证每台设备都不会串音。

## 哪些声音能进录音

1. 语链的 [Web](../../../../apps/voice-input-mobile/src/browserCapture.ts) 和 [Android 原生](../../../../apps/voice-input-mobile/modules/voice-recording-native/android/src/main/java/expo/modules/voicerecording/VoiceRecordingNativeModule.kt) 请求麦克风。手机投递时，文字接收器不需要打开电脑麦克风。独立的 [GameJoyPad](../../../../apps/desktop/README.md#选择录音输入) 可以指定一个录音输入。若系统把虚拟混音当成输入，应用仍可能收到系统播放的声音。
2. 扬声器播放音乐、视频或提示语，声音可以通过空气到达实体麦克风。此前 [Pixel 5 外放实验](../../../../apps/voice-input-mobile/evidence/gesture-audibility-2026-12-03/home-live-follow-up/README.md)在原音里测到 440 Hz 和 660 Hz 提示音，两轮识别都正确。[回声消除实验](../../../../apps/voice-input-mobile/evidence/gesture-audibility-2026-12-03/native-failure-and-cues/README.md)也曾测到串音。
3. 人声检测能挡住一部分纯音效。用户和外放声音同时出现时，检测到人声只能说明有人声活动。不能仅凭一条混合音轨认定哪几个字来自本人。保留原句，不按「嗯」或电脑名删词。

## 92 组本机离线对照

[逐条识别、阈值与输入摘要](recognition.tsv) · [模型摘要](model.sha256) · [素材摘要和预览检查](checks.json)

合成干声为「今天下午三点，我们一起去公园散步。」。三档干声单独解码均为「今天下午3点，我们一起去公园散步。」。每档分别与 11 个样本叠加，保持起点不变，比较反馈原档与 1/4 档。表中为与同档干声全文不一致的组数。

| 人声线性幅度 | 反馈原档 | 反馈 1/4 | 观察 |
| --- | --- | --- | --- |
| 1 | 0/11 | 0/11 | 未见错字 |
| 1/4 | 0/11 | 0/11 | 未见错字 |
| 1/16 | 2/11 | 0/11 | 原档下，calls 把「今天」改成「每天」，song-1 把「公园」改成「动物园」 |

另测纯静音 1 组、纯音效 22 组。跳过人声检测直接解码时，纯猫叫 10/10、手势短音 2/8、钢琴 0/4 出现汉字。两个音量的单声猫叫都被解为「嗯。」。静音也产生了带背景音乐标签的「我。」。这 23 组的检测峰值最高 0.548，均低于 [Android 本机普通话的人声阈值 0.70](../../../../apps/voice-input-mobile/modules/voice-offline-native/android/src/main/java/expo/modules/voiceoffline/MandarinModel.kt)。这些是模型原始输出，未经过应用的分段、持续能量和文字校验，不能当作实际落稿次数。

**方法与范围。** 用 macOS 的 `say -v Tingting -o clean.aiff '今天下午三点，我们一起去公园散步。'` 离线合成普通话，时长约 3.697 秒。[四个手势短音](../../../../apps/voice-input-mobile/assets/sounds/)、[早期琴音](../gesture.wav)、[普通入口琴音](../entry/gesture.wav)和[五个猫叫样本](../cat-voice/)取声道平均后用多相滤波重采样至 16 kHz。短于 1 秒的音效从第 9600 个采样点开始叠加，其余从开头叠加。混合长度以干声为准，单独输入保留音效全长。各路先乘自己的增益，再相加转 PCM16，无削波或归一化。声学特征用 Kaldi 80 维 Hamming、7 帧拼接、步长 6，按模型参数归一化。用项目缓存的 SenseVoice INT8 中文、数字格式化、贪心 CTC 解码。Silero 每条重置状态，512 采样点一窗，末窗补零。

这是一句合成语音的数字混音压力测试。单次素材、固定时序、同一模型，不能估算日常错误率。尤其是长猫叫曲目，正式录音期间不会由语链播放。原档与 1/4 的结果只说明当前样本上的差异。

## 当时怎么定位和处理

最初的 46 组包含原幅度干声、静音、22 组纯音效和 22 组混音。原幅度干声的混音没有改字。随后保持每个样本和叠加时点不变，把干声分别降到 1/4、1/16，各增加一条干声对照和 22 组混音。最后用同档干声全文比较改词，定位到 1/16 档的两处语义变化。这样可以复查最初为什么没有复现误识别，以及为什么要保留低人声音量组。

| 风险环节 | 处理与复验依据 |
| --- | --- |
| 音效单独进入识别器 | 先用纯静音和纯音效对照识别器原始输出，再对照 Silero 峰值及达到 0.70 的窗数。保留模型原文。避免用「嗯」等字面黑名单，以免丢掉真实口述。 |
| 人声和应用音效同时入麦 | 预览的模拟听写降低播放幅度至 0.25，主动试听保持原档。Android 候选仅在已确认录音且系统媒体输出唯一指向受支持的有线或 USB 路线时，以 0.25 播放持录手势音。外放、蓝牙、未知或切路失效时保持声音拦截，已启用且可用的触觉继续反馈。 |
| 起录和结束的提示残音 | Web 优先请求回声消除和降噪。起录提示结束且经过尾音等待后才接入 PCM，停录及本地完成提示等实际释放麦克风后再播。开下一段前清理在途反馈，电脑播报残音仍按 G08、SF04 实测。 |
| 选到了带系统声的虚拟输入 | Web 显示浏览器实际回报的上次输入及回声消除状态，无法确认时如实显示。独立电脑录音按名称选唯一输入，缺失或重名时报错，避免静默改用系统默认。空气串音仍需实体测试。 |

### 测试执行中遇到的问题

| 症状 | 当时的处理和结果 |
| --- | --- |
| Kotlin 首跑报找不到 `drainPcmBuffer` | 核对 `PcmDrain.kt` 存在后，以 `--no-daemon --no-watch-fs -Pkotlin.incremental=false -Pkotlin.compiler.execution.strategy=in-process --info` 重跑同一策略任务。日志确认编译包含该文件，JVM 策略通过。首跑缺符号的根因未独立验证。 |
| 桌面 Go 测试在 `GOPROXY=off` 下缺依赖 | 保留 `GOFLAGS=-mod=readonly`，用项目常规 Go 环境补齐依赖后重跑 `go test -count=1 ./...`，通过。 |
| 导出证据时 Python 换行被 shell 引号展开，随后汇总代码误认为每份预览 JSON 都含 `trace.micRequests` | 使用 `chr(10)` 写 TSV 换行。把预览通过记录和音轨明细分开汇总，以成功的浏览器断言核对零开麦，缺字段的产物保留原样。重新导出 92 条识别记录及 24 组预览记录。 |

### 下次复验从哪里开始

1. **对版本。** 从仓库根目录分别用 `shasum -a 256 -c` 核对 [模型](model.sha256) 与 [源码](source.sha256)。历史整理时 3 个模型文件与 29 个源码条目中的 25 个相符。`preview.html`、`preview.js`、`preview.css` 和 `review-feedback.cjs` 已与旧批次不同。旧实验磁盘临时目录已清理，历史记录保留逐例输入摘要。已从旧会话恢复混音和识别步骤，见下方[同输入复验](#12-月-27-日同输入复验)。新预览结果要另记构建和批次。
2. **先跑 G08 本地稿。** 同一构建、输入和系统音量下，分开记录安静基线、纯提示音或背景声、弱声叠加。包含自然停顿、首尾字、数字、专名和否定。同步保留实录原音、输出侧可听证据、原始终稿和前后全文。无有效说话的样本应零落稿，混合组逐字对照关反馈基线。不同输入路由、音量和识别引擎的结果分开报告。
3. **逐路线签核。** Android 外放、有线、USB、蓝牙及未知路线分开验，并检查持录拔插、连续开录以及电脑报名字的残音。Web 用实体麦克风对照假设备的已知时序。旧 [Pixel 5 两笔错字](../../../voice-input-delivery-verification.zh-CN.md#12-月-27-日--pixel-5-实体麦克风到-mac96-原窗六笔)可作排查线索，声音来源未证实。仅本地稿正确后，再用隔离电脑和对照字段验证投递。已配对、面板实收和系统光标直写分别记结论。

## 预览和录音逐项核对

| 项目与预期 | 实测和证据 | 结论 |
| --- | --- | --- |
| V10 试听保持原档，听写首拍降到 1/4，取消不还原响度 | [Chromium 148](chromium-levels.json) 和 [WebKit 26.4](webkit-levels.json) 在增益节点之后测得同拍钢琴峰值 0.236944 → 0.059236，猫叫 0.129378 → 0.032345。单拍试听中长按会终止原声，换档仍为 0.25，取消不增稿。[桌面入口原图](chromium-desktop-start.png) | 数字输出通过，未测实体声压 |
| V10 两个入口说明清晰，试听可用 | [390 × 844 钢琴](chromium-normal-preferences.png)、[320 × 568 猫叫](webkit-meow-preferences.png)均能看清当前音色、按钮和轻声说明。两浏览器共 24 组通过，麦克风请求为零 | 预览通过 |
| Web 检查后显示实际返回值，无名称或状态时不猜测，歧义音轨全部释放 | [已确认](input-echo.png)、[未确认](input-unknown.png)分别注入 USB Mic 和空标签。两次检查后再注入双轨，四条轨道全部结束，零识别采样连接。[检查记录](input-check.json)中输入约束和状态取自注入前的 Chromium 假设备 | Web 390 × 844 通过 |
| Web 仅单输入，提示音与识别采样错开 | [假麦克风与模拟终稿](web-fake-mic-playback.json)一条音轨、零视频轨、零屏幕采集。优先请求消除本机播放的回声，浏览器回报 `echoCancellation=all` 和降噪开启。开录声结束后约 104 ms 接入采样，采集 1.84 秒，停录和本地完成声均在音轨释放后 | 音频用例 16 项通过，实体麦克风 1 项未执行 |
| Android 有线或 USB 耳机持录降音，其他路线不放行。释放异常不播音 | [播放器测试](../../../../apps/voice-input-mobile/tests/blind-feedback.test.cjs) 55 项通过，含四种手势在持录、试听、练习、再持录间切换。原生 Kotlin 编译及 [JVM 策略测试](../../../../apps/voice-input-mobile/tests/AndroidFeedbackAudioPolicyTest.java)通过 | 代码与替身通过，真机待验 |
| 独立电脑录音只用指定输入 | [模拟输入测试](../../../../apps/desktop/audio/input_test.go)覆盖唯一名称、默认、缺失、同名和仅输出。指定不成功时没有调用默认设备。Go 1.24 在 apps/desktop 下运行 `go test -count=1 ./...` 通过 | 未枚举或录制实体设备 |

**复核方式。** 在预览目录运行 `node review-feedback.cjs <新目录>`。手机目录运行 `npm run typecheck`、`npm test`，启动本地 Web 后运行 `node --test tests/web-feedback-audibility.acceptance.cjs`。浏览器测试需可加载 Playwright，使用 Chromium 假麦克风。原生测试按 [Gradle 脚本](../../../../apps/voice-input-mobile/tests/android-feedback-policy.gradle)首行执行。未更新用户安装或电脑服务。下一步按 G08 用实体耳机、外放与拔插对照，补查弱声、首尾字、连续开录和电脑报名字时的原音及实听。

## 12 月 27 日同输入复验

**同一数字输入的识别表逐行吻合。** 复算 [92 条旧记录](recognition.tsv) 后，用旧会话保留的混音、Kaldi 特征、SenseVoice 解码和 Silero 推断步骤重新执行。重新合成的 [Tingting 干声](clean.aiff)与旧 AIFF 摘要相同，11 个音效及 3 个模型摘要全匹配。92 条 PCM16LE 摘要和 [新识别表](replay-2026-12-27/recognition.tsv)也全部吻合。机器可读的[复验记录](replay-2026-12-27/replay.json)保留各文件摘要、环境版本、两次汇总和逐行差异。此轮复验前的源码检查为 25/29，差异仍是原跨会话记录中的四个预览文件。后续 Web 实麦测试工具有单独摘要。

复算与复跑从仓库根目录执行。无参数只读表格与摘要，使用 Python 标准库。指定新输出目录后，用缓存模型实际解码，无自动安装、下载、开麦或外放。`--clean` 可使用保留的 AIFF，省略时用 macOS 的 Tingting 重新生成。历史结果不会被覆盖。任一 PCM 摘要变化时，报告归类为新输入批次并列出不同案例。

```sh
capture=docs/voice-input-visual-design/feedback/capture
python3 "$capture/replay.py"
shasum -a 256 -c "$capture/model.sha256"
shasum -a 256 -c "$capture/source.sha256"

# 各变量指向本地已有的 Python 环境，输出目录预先不存在。
"$DECODER_PYTHON" "$capture/replay.py" --feature-python "$FEATURE_PYTHON" \
  --clean "$capture/clean.aiff" --output /tmp/voice-f44-replay-new
cmp "$capture/recognition.tsv" /tmp/voice-f44-replay-new/recognition.tsv
```

实跑环境为 macOS 26.5.1。解码用 Python 3.11.14、NumPy 2.4.6、SciPy 1.17.1、SoundFile 0.13.1 和 ONNX Runtime 1.24.3 CPU。特征用系统 Python 3.9.6、Torch 与 Torchaudio 2.8.0。两个环境可以用同一个解释器，只要它已有对应依赖。复验单声道 16 kHz PCM16 WAV 可用同一命令，把 `--clean ... --output ...` 换成 `--decode-wav <文件>`。WAV 强制解码只用来排查原音，应用自己的静音、能量和分段门控要另外核对。

## 12 月 27 日 G08、G09 和 SF04 实录与排障

### Web 实麦与同机外放

**静音两轮零落稿。纯背景声有一轮写入「。」，同机外放的合成语音两轮均出现错稿。** 两个只有合成语音、没有叠加猫叫的组也失败，无法把差异归因于猫叫。诊断在改动浏览器音频约束后，外放回采与数字直解一致。这说明同机回放在这些实际音频处理条件下会被以不同方式收录，仍不能据此辨认说话人、推定外部音乐的影响或关闭正式端的回声消除。

12 月 27 日 11:58 起，UTC+8。待验为工作树的 [Expo Web 本地构建](web-2026-12-27/web-bundle.txt)，Chrome **159.0.8154.113**，390 × 844，macOS 26.5.1。独立浏览器上下文只选本地文稿。实际输入为内置 MacBook Air 麦克风，每段一条音轨。系统默认输出为内置扬声器，输出音量 44，输入音量 61，未静音，测试前后读数一致。默认采集回报回声消除 `all` 和降噪开。[系统设备](web-2026-12-27/macos-routes.txt) · [系统音量](web-2026-12-27/controls/macos-volume.txt) · [构建文件摘要](web-2026-12-27/controls/source.sha256)。

合成口述 [源音](web-2026-12-27/controls/speech.aiff) 为「请把第七项改成二十三，林晓没有去海棠公园。」。用 `afplay` 经同机扬声器播放，弱声组每次播放幅度设为 0.25，系统音量不变。背景用仓库 [calls.wav](../cat-voice/calls.wav)，混合组并行启动两路播放器。各段都在 PCM 已接入后开始播放，播放退出且麦克风释放前保留尾音时间。这是同机系统播放测试，没有真人口述或独立外放。工作线程只读旁路保存实录 PCM，提交时另对比应用上传的 PCM 摘要。一切音频在本机，ASR 地址由测试拦截，使用本地同款权重实际解码。有上传时测试服务按 Speech 标签且有 0.70 窗才返回文字。Android 的完整门控另验。

| 用例与预期 | 观测、原音与界面 | 结论 |
| --- | --- | --- |
| G08 安静负例，关应用提示，零落稿 | 首轮强制解码「。」，VAD 0.059021，达到阈值的窗 0，零识别请求。首页提示未识别到内容，文稿为空。[原音](web-2026-12-27/controls/silence.wav) · [原图](web-2026-12-27/controls/silence.png) | 两轮均零落稿，复跑有一笔识别请求 |
| G08 纯背景声，开应用提示，零落稿 | 首轮强制解码「。」，VAD 0.357612，达到阈值的窗 0，零识别请求，文稿为空。复跑达到阈值 2 窗，测试 ASR 返回「。」并实际落稿。[首轮原音](web-2026-12-27/controls/background-only.wav) · [首轮原图](web-2026-12-27/controls/background-only.png) · [复跑原音](web-2026-12-27/controls-recheck/background-only.wav) · [复跑原图](web-2026-12-27/controls-recheck/background-only.png) | 1/2 误写，失败。适用此 Web 构建、音频路线和受控 ASR |
| G08 关闭应用提示的全幅合成语音，逐字读回 | 实际识别、落稿均为「嗯。」，VAD 0.994771。[原音](web-2026-12-27/controls/clean.wav) · [原图](web-2026-12-27/controls/clean.png) | 失败，同机系统语音已写入错稿 |
| G08 关闭应用提示的弱声基线，逐字读回 | 实际识别、落稿均为「嗯。」，VAD 0.994159。[原音](web-2026-12-27/controls/weak-clean.wav) · [原图](web-2026-12-27/controls/weak-clean.png) | 失败 |
| G08 弱声叠加纯背景并开启应用提示，逐字读回 | 免长按点「停止」，实际识别、落稿均为「I表明状态。」，VAD 0.997771。[原音](web-2026-12-27/controls/weak-mixed.wav) · [原图](web-2026-12-27/controls/weak-mixed.png) | 失败，尚无准确弱声基线可用于归因 |
| G09 正常松手、点「停止」，只处理本段一次并可读回 | 首轮三笔有终稿各上传一次，负例零上传，文稿刷新读回为「嗯。 嗯。 I表明状态。」。复跑每段各上传一次，三笔落稿，刷新读回为「。 嗯。 嗯。」。两轮十张结果原图已打开对照，结果对话框为零、无可见遮罩，零电脑投递请求。[首轮逐笔时序与读回](web-2026-12-27/controls/g08-controls.json) · [复跑逐笔时序与读回](web-2026-12-27/controls-recheck/g08-controls.json) | 单笔处理和隔离通过，内容准确性及纯背景零落稿失败。取消、迟到终稿和实麦连续开录未签核 |
| G08 Web 起录声与采样错开，结束提示在麦克风释放后 | [真实麦克风、替身终稿](web-2026-12-27/web-physical-mic.json)一条输入、零屏幕采集，起录声结束后 100.79 ms 接入 PCM。[真实识别](web-2026-12-27/controls/g08-controls.json)中两个开提示用例分别等待 101.01 ms 和 101.15 ms，停录和结果提示都在输入轨释放后。浏览器播放事件已核对 | 时序通过。仍缺独立输出侧实听和真人口述，不签核整条声学路线 |

**复跑与诊断。** [干声直接解码](web-2026-12-27/controls/speech-direct-decode.json)为「请把第七项改成23，林晓没有去海棠公园。」。输入用 SoundFile 取声道平均和 SciPy 多相滤波转为 16 kHz PCM16，再走同一解码器。测试上下文关闭回声消除、降噪和自动增益时，[实麦原音](web-2026-12-27/dsp-control/clean-dsp-off.wav)及[原图](web-2026-12-27/dsp-control/clean-dsp-off.png)得到同文。该轮严格比较仍以「第7项」为参考，因「七」与「7」格式不同记为失败，保留 [TAP](web-2026-12-27/dsp-control/controls.tap)。随后诊断只改变回声消除请求，仍请求降噪，沿用直接解码全文作字面基线。[实麦原音](web-2026-12-27/echo-control/clean-echo-off.wav)、[原图](web-2026-12-27/echo-control/clean-echo-off.png)、[配置和读回](web-2026-12-27/echo-control/g08-controls.json)均吻合，[测试通过](web-2026-12-27/echo-control/controls.tap)。该诊断回报自动增益也为关，随后正式约束复跑回报为开，不单独归因给某一算法。正式约束复跑的全幅、弱声基线仍为「嗯。」，弱声混合本次无终稿，背景单独写入了标点。所有差异保留在[复跑断言](web-2026-12-27/controls-recheck/controls.tap)和原音中。正式产品约束未改动。

**执行排障。** [首次实麦脚本](web-2026-12-27/controls-first/g08-controls.json)等待所有组上传，静音及纯背景在客户端判静后没有上传，导致两个等待超时。首轮还把绑定状态检查计入投递，并有一次离线解码子进程超时。重跑增加了工作线程只读 PCM 旁路，把被拦截的绑定状态检查单列，解码超时从 7 秒延至 15 秒。最终声学用例的非零退出来自三条实际错稿，见[断言](web-2026-12-27/controls/controls.tap)。

### 其余路线和连续录音

| 范围与目标 | 本轮结果 | 未验或下一步 |
| --- | --- | --- |
| Android 外放、受支持耳机与切路 | USB 盘点时 Pixel 5 为 Android 13，活动隔离用户 21，内测 0.1.20（20）r2，APK 摘要前缀 `7d2ae0911d83`，嵌入 JS `276c7e2aca7f`。[同一签名构建](../../../../apps/voice-input-mobile/evidence/reconnect-2026-12-27/build2/signed.json)。同机只有内置输入输出可见，Pixel 5 与 Mac96 为另一轮验收保留。未更新安装、打开其麦克风或使用文稿。[当前 Kotlin 编译与 JVM 策略](android-2026-12-27/policy.log)通过，首跑缺 `ANDROID_HOME` 的[日志](android-2026-12-27/policy-missing-sdk.log)保留 | 实机外放、有线、USB、蓝牙及未知路线、拔插切路、重复开录均待验。先确认实装包含当前策略，再用隔离本地稿固定实际输入输出。已放行路线持录幅度 0.25，主动试听原档，其他路线拦截声音，触觉按偏好生效 |
| 独立 GameJoyPad 指定输入 | Go 1.24.0 项目测试与[新构建](desktop-2026-12-27/build.sha256)通过。实机 `--list-audio-inputs` 枚举内置麦克风和 `OrayVirtualAudioDevice`。[命令、回显与测试](desktop-2026-12-27/check.txt)。唯一、缺失、重名与仅输出的判定走单元测试。[独立探针](desktop-2026-12-27/capture.go)调用正式采集模块并指定内置麦克风，取得 [5.76 秒同机外放回采](desktop-2026-12-27/built-in.wav)。[解码](desktop-2026-12-27/decode.json)保留参考句全部文字，逗号转成了顿号 | 实体指定输入可用，文字吻合，标点有差异。未启动主界面、加载用户配置、打开虚拟输入或改系统默认。虚拟混音、耳机、纯背景和弱声叠加对照待验 |
| G09、SF04 安全窗口与旧音 | [桌面配对回执与手机声音队列替身](web-2026-12-27/feedback-and-overlap.tap) 82 通过，覆盖旧回执遇到新采集、刷新原笔、已发播放请求终止、换路拦截和 0.25。Web [假麦克风音频回归](web-2026-12-27/fake/test.tap) 16 通过，两项实麦独立执行 | 旧电脑播报真实可听、外部回采和下一段原音待验。需要同一时间轴确认旧声没有混入新段 |
| G09、SF04 正式配对与系统光标 | Mac96 正在用于另一轮且现行服务属于面板，未有隔离正式光标目标。本轮零外发、零面板或直写新增签核 | 先用真人口述和独立外放验证本地稿，再在可用的隔离正式目标跑松手、点「停止」和空内容。保存原目标全文、独立对照字段、同笔可信回执及零自动浮窗、遮罩证据。旧 Pixel 5 两次错字仍未确认声源 |

### 复验入口

在 `apps/voice-input-mobile` 启动独立 Web。Playwright 应能由 Node 解析，默认使用已安装的 Chrome。实麦用例会在当前系统播放音量下打开本机麦克风并播放合成句，需选可控环境。运行时只授权浏览器临时上下文，使用新输出目录。下列路径按仓库布局计算。

```sh
EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 CI=1 npm run web -- 18692 18693
```

在另一个终端的同目录运行。`DECODER_PYTHON` 和 `FEATURE_PYTHON` 指向上述两个已装依赖的解释器。

```sh
capture=../../docs/voice-input-visual-design/feedback/capture
export VOICE_WEB_ORIGIN=http://127.0.0.1:18692
export VOICE_GESTURE_EVIDENCE="$(mktemp -d /tmp/voice-g08.XXXXXX)"
export VOICE_G08_SPEECH_AIFF="$capture/web-2026-12-27/controls/speech.aiff"
export VOICE_G08_REFERENCE='请把第七项改成23，林晓没有去海棠公园。'
export VOICE_G08_DECODER_PYTHON="$DECODER_PYTHON" VOICE_G08_FEATURE_PYTHON="$FEATURE_PYTHON"
node --test --test-name-pattern='^physical G08 Web controls' tests/web-feedback-audibility.acceptance.cjs
```

保存输出另换新目录后，可用 `VOICE_G08_DSP_CONTROL=echo-off` 跑单条回声消除诊断，`all-off` 跑关闭三项处理的对照。去掉实体刺激与诊断变量后，运行同文件的全部测试可复核假麦克风。Android 不开麦的策略检查在 `apps/voice-input-mobile/android` 下运行，`ANDROID_HOME` 设本机 SDK，`JAVA_HOME` 设本机 JDK 17。

```sh
./gradlew --offline --no-daemon --no-watch-fs --max-workers=2 \
  -Pkotlin.incremental=false -Pkotlin.compiler.execution.strategy=in-process \
  -I ../tests/android-feedback-policy.gradle :voice-recording-native:testFeedbackAudioPolicy
```

独立电脑在 `apps/desktop` 运行以下命令。探针会用明确指定的输入设备录音，并通过当前系统输出播放测试音。使用系统枚举中的实际输入名和新输出文件。尚无隔离虚拟混音输入时，仅使用已知的实体麦克风。

```sh
capture=../../docs/voice-input-visual-design/feedback/capture
export GOFLAGS=-mod=readonly
go test -count=1 ./...
go run "$capture/desktop-2026-12-27/capture.go" \
  -input 'MacBook Air麦克风' \
  -stimulus "$capture/web-2026-12-27/controls/speech.aiff" \
  -wav /tmp/voice-g08-desktop-new.wav
"$DECODER_PYTHON" "$capture/replay.py" --feature-python "$FEATURE_PYTHON" \
  --decode-wav /tmp/voice-g08-desktop-new.wav
```

## 12 月 27 日 · 纯标点落稿回归

**修复了纯标点终稿误写。声学串音仍待验。** 本批使用工作树 `1bc8b58` 和 [Expo Web 构建](g08-g09-2026-12-27/web-bundle.txt)，Chrome 159，390 × 844。只用留存 WAV、数字合成正例、假麦克风、隔离 WSS 与浏览器接收器夹具。本批未开实体麦克风、未改系统音量、未访问真实识别和接收服务。

| 旧记录 | 原音与请求复算 | 实际结果 |
| --- | --- | --- |
| 纯背景首轮 | [留存 WAV](web-2026-12-27/controls/background-only.wav) 的 PCM 摘要 `da73fd9152c4`。重解「。」，峰值 0.357612，≥0.70 窗为零 | 浏览器未提交请求，上传及服务回包均不存在。JSON 中空字符串是汇总默认值。文稿保持空白 |
| 复跑静音 | 发送了 1 笔，峰值 0.661568，≥0.70 窗为零 | 夹具有实际空响应。文稿保持空白 |
| 纯背景复跑 | [原采集](web-2026-12-27/controls-recheck/background-only.wav)与[实际上传](web-2026-12-27/controls-recheck/background-only-uploaded.wav)的 PCM 摘要均为 `bcf713ab70c5`。两条重解都为「。」，峰值 0.873066，≥0.70 窗 2 个 | 夹具按 Speech 标签及至少一窗过阈值返回单个「。」。写进空稿，后两段追加「嗯。 嗯。」，刷新后全文仍为「。 嗯。 嗯。」。未投递。旧结论保留 |
| 同机口述偏差 | 单独全幅及弱声的合成口述仍按原失败保存。[回声处理诊断留存实麦原音](web-2026-12-27/echo-control/clean-echo-off.wav)重解为「请把第七项改成23，林晓没有去海棠公园。」 | 不能从纯标点复现解释「嗯。」或弱声漏字。回声消除、自动增益和降噪均未因本修复调整 |

**原因与修正。** 旧物理轮使用 HTTPS 整段夹具。当前正式入口拒绝该类地址，受控实时测试仍能用同一个「。」完整终稿复现错写。流式协议先核会话与采样覆盖，再把完整文字交给控制器。修前把非空视为可落稿。Android 本机普通话已有文字校验，Android 在线控制器的实时与显式重试仍有同一缺口。现在完整终稿至少含一个 Unicode 字母或数字，空白和纯标点／符号按未识别处理。终稿会话、原音留存与授权、手动编辑、独立换行均保持原规则。含字的「嗯。」照常提交，合法末帧标点增量也仍可补到上一帧已有文字。仅凭此检查无法判定说话人，也挡不住带字的背景误转写。当前物理 WSS 探针分别断言原始识别和正文处置，原始错识仍计失败。

| 用例 | 预期与实测 | 结论与证据 |
| --- | --- | --- |
| Android 和 Web 共用终稿边界 | 修前四项负例失败。修后纯标点、空白加符号、单 Emoji 都不改原稿或发电脑。旧终稿与重复包不影响下段。短词、全角数字、补充平面汉字及末帧补标点仍保留。Android 源码夹具中的显式重试同样拒收纯标点，保留原音 | [修前 TAP](g08-g09-2026-12-27/before-controller.tap) · [修后 TAP，216 项通过](g08-g09-2026-12-27/after-controller.tap) · [完整 npm test](g08-g09-2026-12-27/npm-test.log) |
| G09 Web 本地，已有文稿 | 存入「第七项是23，林晓没有去。」后再点停止，WSS 给「。」。提示未识别到内容，成功反馈、电脑请求及结果浮层为零。刷新前后完整文字相同 | [失败原图](g08-g09-2026-12-27/web/g09-local-punctuation.png) · [刷新后原图](g08-g09-2026-12-27/web/g09-local-reload.png) · [读回](g08-g09-2026-12-27/web/g09-local-reload.json) |
| G08、G09 Web 接收器夹具，松手后立即接录 | 松手收到两份「。」完整终稿后显示重说。原字段「前A旧B」加换行「后」，对照字段「对照字段 🟣」加换行，均不变。随后从语音区按 Enter 启动，点「停止」，两份「嗯。」只触发一笔写入，原字段变为「前A嗯。B」加换行「后」。对照不变，同笔夹具回执为 APPLIED / PROVED。无自动浮窗或遮罩 | [纯标点原图](g08-g09-2026-12-27/web/g08-focused-punctuation.png) · [续录原图](g08-g09-2026-12-27/web/g09-focused-short-next.png) · [全文与回执](g08-g09-2026-12-27/web/g09-focused-short-next.json) |
| P8、P10 快抬、正常松手、点停止和取消 | 正常两种录音分别观察两次临时字幕。录音期间接收器与文稿不变。各自在原 WSS 会话终止，每个成功段仅一次写入。取消零写入，快抬不进入免长按。旧 HTTPS 含已有授权的升级情形仍在开麦前被拦截 | [按住字幕](g08-g09-2026-12-27/web/web-stream-partial.png) · [免长按字幕](g08-g09-2026-12-27/web/web-stream-tap-partial.png) · [8 项 TAP](g08-g09-2026-12-27/web/test-final.tap)。属于受控增量协议回归，真实服务 P0 待验 |
| 短声和弱声数字正例 | 新合成「嗯。」转 16 kHz PCM16，两端加 250 ms 静音。原幅和 1/4 幅度的峰值为 17647 和 4412。同一 SenseVoice 实际解码均为「嗯。」 | [原幅](g08-g09-2026-12-27/short.wav) · [1/4 幅度](g08-g09-2026-12-27/short-weak.wav) · [解码原幅](g08-g09-2026-12-27/short-decode.json) · [解码弱声](g08-g09-2026-12-27/short-weak-decode.json)。数字输入，未验真人短句 |
| SF04 旧声与续录 | 播放替身已起声后开下一段，分别等待结束和 450 ms 到限暂停。迟到原回执在下一段录音中不播、不盖字幕，释放后只播一次且零投递震动。两段准确保存。Web 假麦提示时序同构建 16 项通过 | [SF04 用例](../../../../apps/voice-input-mobile/tests/sf04-capture-feedback.test.cjs) · [Web 音频 TAP](g08-g09-2026-12-27/web-audio/test.tap)。输出实听及新段原音待验 |
| Android 实装与桌面输入 | USB 只读盘点为 Pixel 5 Android 13、用户 0 在用。实装内测 0.1.20（20）APK 摘要前缀 7d2ae0911d83，标准 0.1.0（1）为 f28c86ca9909。未覆盖或使用用户文稿。GameJoyPad 新构建 2e5ccb68b1d0 在 macOS 26.5.1，默认和内置麦克风一致，按名唯一选择通过，虚拟输入只枚举及解析，缺失和两个仅输出设备拒绝。重名用单测验证且未读取默认 | [USB 盘点](g08-g09-2026-12-27/android-inventory.txt) · [桌面输入用例](../../../../apps/desktop/audio/input_test.go)。实体耳机、虚拟混音内容、拔插及真实输出待验 |

**执行排障。** 首次浏览器启动时 Metro 已在运行，新增模块没有进入文件索引，页面 bundle 返回 500。仅重启本轮起的 Metro 后得到上述 200 构建。随后一轮误点失败提示作为续录起点，[7/8 的记录](g08-g09-2026-12-27/web/test.tap)保留。当前用同页语音区 Enter 起录再点停止，独立触屏点录和点停止用例仍照跑。修前对照在磁盘临时副本只恢复两处非空判定，未动共享源码。

**复验。** 从仓库根用已安装的解码解释器和 `/usr/bin/python3` 执行。旧的 92 组数字实验无需重跑。对比两个复跑 WAV 解码的 PCM SHA-256 与原 JSON，首轮只核实采 PCM。用一个独立的 Web 服务跑下列定向用例，结束关闭浏览器与服务。

```sh
capture=docs/voice-input-visual-design/feedback/capture
for wav in web-2026-12-27/controls/background-only.wav \
    web-2026-12-27/controls-recheck/background-only.wav \
    web-2026-12-27/controls-recheck/background-only-uploaded.wav \
    web-2026-12-27/echo-control/clean-echo-off.wav \
    g08-g09-2026-12-27/short.wav g08-g09-2026-12-27/short-weak.wav; do
  "$DECODER_PYTHON" "$capture/replay.py" --feature-python "$FEATURE_PYTHON" --decode-wav "$capture/$wav"
done

cd apps/voice-input-mobile
npm run typecheck
npm test
EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 CI=1 npm run web -- 18774 18775
```

另一个终端从手机项目目录执行。用已安装的 Playwright，输出指向新目录。

```sh
export VOICE_WEB_ORIGIN=http://127.0.0.1:18774 VOICE_BROWSER_CHANNEL=chrome
export VOICE_FOCUSED_EVIDENCE="$(mktemp -d /tmp/voice-g08-ui.XXXXXX)"
node --test --test-name-pattern='^(G08 and G09|G09 local|normal touch release|tap Stop automatically|touch cancellation|short pointer input|legacy HTTPS blocks)' tests/web-focused-delivery.acceptance.cjs
node --test tests/web-feedback-audibility.acceptance.cjs
```

仍需以待交付构建在安静受控环境取得真人正例、独立背景负例和混合组实录。先关应用反馈核对「嗯」、人名、数字及否定，再保持路线和音量开启允许的反馈。各段同时保留输入原音、输出实听或外部回采、临时字幕与终态、文稿读回。Android 已在用的原安装及 Mac96 原面板均保持原状。可登录隔离设备或正式目标后，补旧电脑播报、原窗与对照字段实写、真实回执及待查时序。P1–P10、XF01–XF06、AR01–AR06 的旧记录沿用。

## G08 真机续验 · 区分语音干扰和其他输入写入

**旧异常能定位到哪里。** [Pixel 5 六笔对账](../../../voice-input-delivery-verification.zh-CN.md#12-月-27-日--pixel-5-实体麦克风到-mac96-原窗六笔)的第 2、6 笔，手机终稿已经偏离样音；后续复验第一笔也在手机上出现偏差，手机终稿加换行与该笔 Mac96 回执摘要相同。另一次仅选本地文稿时复现「码头」变成「马后」。这两条证据可以把旧偏差定位到手机落稿或投递之前。电脑输入法直接向接收窗插字无法解释手机先有错稿。有可能是测试者同时在附近对另一款语音输入法说话，声音进入 Pixel 的麦克风。现有失败笔没有应用实际封口的原音，无法区分环境人声、扬声器回采、录音边界或 ASR 对同一段音频的误解码。单独录得的 AudioRecord 回采样本不能替代失败笔原音。

### 第一轮只写隔离本地文稿

使用同一待交付 Android 安装、同一本机普通话模型和同一输入路线。开始先核对实际输入、输出、系统音量及去向。保持原日用文稿和配对不动，不调用云服务。受控录音时暂停其他语音听写和会播人声的应用，测试操作指令用文字传递。允许的提示开关只在测试资料中改动。每组分别取按住松手与免长按点「停止」，对照开口至停录前字幕和整段最终写入。

| 对照 | 操作 | 判读 |
| --- | --- | --- |
| 安静和真人基线 | 关闭应用提示。先静音，再由同一人分别口述「嗯。」和「林晓没有去海棠公园，编号二十三。」。包含正常声、弱声和自然停顿 | 静音零落稿。有效口述逐字正确，各落一次，保留数字显示格式。任一停录方式基线失败，先对同段音频定位 |
| 应用提示和非语音背景 | 原路线、原音量，单独开语链提示，单独从独立设备播非语音背景，再分别与弱声基线叠加 | 纯提示或非语音背景零落稿。混合组与正确基线一致。应用原始终稿和实际写入分别记结果，避免把拦住纯标点算作 ASR 正确 |
| 模拟在其他地方使用语音输入 | 保持手机只写本地稿，第二人在另一台设备旁用一条可区分的测试语句，例如「橙色邮局六十四」。分轮在手机停麦时、录音中独说、与测试者同说。应用提示保持关 | 手机停麦时原稿不变。录音中的原音若含第二句，证明该布置存在声学串音。另记字幕和是否落稿。现阶段没有经过验证的说话人隔离，背景人声进入原音后可能被识别成正文。该组单列风险，不用于替代安静正例或声学隔离签核 |

每段用同一编号串起开麦、播放或开口、字幕、释放、ASR 原始终稿、正文前后与刷新读回，留实际输入输出和原图。取得授权的测试段可在本机保留应用实际封口 WAV 和 PCM 摘要，并另记识别读取的时间范围。只复算这份 PCM，按需对照已覆盖的录音窗口和封口尾段。原音可辨识外部口令时查输入路线、声源与距离。原音完整清晰而同字节解码偏差时查模型和分段。离线整段解码仅用于诊断，正式停录仍在原识别会话收尾。若出现未经约定的旁人声或私有内容，取消该段，停止本批留存和投递。

### 本地通过后再核电脑写入

先做独立目标对照。手机不录音，只在隔离电脑测试框使用电脑输入法口述这条第二语句，记录目标变化并核对语链接收回执零新增。再停用测试框的电脑听写，用语链录一条不同的短句，查手机终稿、目标前后全文、对照字段和同笔回执。电脑字段变化若既不在手机终稿也不在该笔回执对应内容内，单列电脑侧输入或其他写入。按 G08、SF04 补各有线／USB 耳机、拔插、接录和旧电脑播报。仅签核实际验证的路线和目标，不补发旧错稿。
