# Voice Input Mobile R1.2 设置窗口验收

2026 年 12 月 2 日。正式 Expo Web 入口为 http://127.0.0.1:8096。测试分别使用同源的独立 Chromium 上下文，文稿、OPFS 数据库和浏览器麦克风权限都在测试上下文中操作。

## 设计取舍

| 打开设置要做的事 | 界面安排 | 实际操作路径 |
| --- | --- | --- |
| 首次准备语音 | 麦克风、当前识别服务和阻塞原因优先。首次直接显示地址输入；已有有效地址时通过「更改地址」进入。 | 用户点「授权」请求麦克风；填入地址后点「应用地址」，再单独开启当前服务授权。更换到不同地址时一并撤销旧授权。 |
| 排除故障 | 权限拒绝、设备缺失、识别失败和流式语言冲突显示在相关控件旁。 | 浏览器站点权限恢复后点「重试」，缺设备时连接后重试。原生权限拒绝另有「打开系统设置」。地址错误留在输入旁，支持关闭后接着编辑。 |
| 偶尔调整偏好 | 界面语言、识别语言、方向文字、震动和远档震动收在「偏好设置」内。纠错试运行保留独立折叠入口。 | 点选即写入 SQLite。失败时显示项内提示并使用读回的值，读取也失败时保留最后一次确认的快照。关闭图标只关闭面板。 |
| 用键盘或读屏选格式 | 「更多操作」内提供「下一段格式」和「点击录音」。空闲与识别完成后的字幕使用整行。 | Tab 和方向键可选择格式，关闭面板时焦点回到「更多操作」。预选只用于下一段，拖动手势可覆盖。点击录音后，麦克风启动时可取消，录音时可停止。 |

未应用的地址保留在当前页面的编辑状态，重新打开时可继续输入。已生效的地址和授权即使在编辑时也单独显示。关闭面板或校验失败均不会更改识别路由。浏览器刷新会读回已保存设置，并结束本次临时编辑。

设置面板即时显示，标题和 44×44 CSS px 的「×」在正文滚动区外。修复完成后，若语音区的「设置」入口随故障消失，关闭时焦点回到「更多操作」。

## 四种视口与状态截图

下表截图和执行记录来自设置窗口初验。字幕区精简后的竖屏截图由当前录音脚本写入 `VOICE_EVIDENCE_DIR`。

| CSS 视口 | 首次设置 | 地址错误 | 麦克风故障与恢复 |
| --- | --- | --- | --- |
| 320×568 | [PNG](320x568-setup.png) | | |
| 360×640 | [PNG](360x640-setup.png) | | |
| 390×844 | [PNG](390x844-setup.png) | [非法地址](390x844-address-error.png) | [拒绝](390x844-microphone-denied.png) · [已恢复](390x844-recovered.png) |
| 844×390 | [PNG](844x390-setup.png) | [非法地址](844x390-address-error.png) | [无设备](844x390-microphone-missing.png) · [已恢复](844x390-recovered.png) |

[横屏偏好写入失败](844x390-preference-write-error.png)显示项内反馈，方向文字开关保持已保存的开启值。四种尺寸均通过两个设置入口、Tab/Shift+Tab、Esc、关闭后焦点返回、滚动时关闭按钮位置与命中、拒绝及无设备恢复、改址撤销授权、偏好刷新读回。320×568 和 844×390 模拟减少动态效果，另两个尺寸使用默认偏好，四个尺寸均未发现面板过渡。测试通过独立上下文内的 SQLite Worker 消息模拟单次写入失败，覆盖偏好回滚和改址失败保留旧授权。[设置执行记录](SETTINGS.txt)

## 语音写入与门禁

字幕区精简复测通过 320×568、360×640 和 390×844。空闲和终稿字幕使用整行，预选 H2 后上一段字幕照常显示。键盘可打开菜单、选择格式、取消麦克风启动和停止录音，触控可开始和停止。复测也覆盖停止后等待终稿时的取消入口、上滑取消、格式只消费一次，以及旧待确认段恢复后只写入一次。

隔离上下文的两段录音在实时字幕期间未写入，点「停止」或松手后仍等待终稿。键盘选择的 H2 仅用于首段，下一段以普通文字保存。录音验证期间有一个未应用地址，实际识别流继续使用已授权地址。另用测试库中的旧版待确认段验证，打开恢复面板时正文不变，点击「采用原文并写入」才追加一次，刷新后保持结果。

844×390 另用仓库中文 WAV 样音、Chrome 文件麦克风、正式 PCM 链路和 18767 上的本机 FunASR 实测松手后 H2 写入。SQLite 核对一条提交记录和一条原始快照，刷新后 Markdown 一致。真实配对、桌面投递和正式 AI 沿用现有门禁，测试范围内没有这些调用。[录音执行记录](VOICE.txt)

## 复跑

从仓库根目录运行。已有 8096 服务时直接复用。在依赖已安装的正式工程中执行三项回归。浏览器脚本需要可解析的 Playwright 和 Google Chrome。可将 Playwright 所在的 node_modules 目录设为 NODE_PATH。

~~~sh
npm --prefix apps/voice-input-mobile run web -- 8096 8110
~~~

~~~sh
npm --prefix apps/voice-input-mobile run typecheck
npm --prefix apps/voice-input-mobile test
npm --prefix apps/voice-input-mobile run verify:legacy

export VOICE_WEB_ORIGIN=http://127.0.0.1:8096
export VOICE_EVIDENCE_DIR="$(mktemp -d)"
export VOICE_FIXTURE_WAV="$PWD/apps/prototype-preview/archive/gamejoypad-preview/sample.wav"
node apps/voice-input-mobile/evidence/r1.2-web/settings-window/check.cjs
node apps/voice-input-mobile/evidence/r1.2-web/settings-window/check-voice.cjs
~~~

真实 ASR 附加检查复用已运行的本机 FunASR。把样音尾部补 3 秒静音，以免文件麦克风循环到下一遍语音。

~~~sh
curl -fsS http://127.0.0.1:18767/health
python3 - "$VOICE_FIXTURE_WAV" "$VOICE_EVIDENCE_DIR/sample-padded.wav" <<'PY'
import sys, wave
with wave.open(sys.argv[1], 'rb') as src, wave.open(sys.argv[2], 'wb') as dst:
    dst.setparams(src.getparams())
    dst.writeframes(src.readframes(src.getnframes()))
    dst.writeframes(bytes(src.getframerate() * src.getnchannels() * src.getsampwidth() * 3))
PY
VOICE_REAL_ASR=1 VOICE_FIXTURE_WAV="$VOICE_EVIDENCE_DIR/sample-padded.wav"   node apps/voice-input-mobile/evidence/r1.2-web/settings-window/check-voice.cjs
~~~

## 仍待人工验证

- 在实际使用的浏览器中操作站点权限并真人口述。用 VoiceOver、TalkBack 或桌面读屏检查弹层进入与返回、错误播报和格式选择。
- Android 和 iOS 真机检查权限恢复入口、横屏安全区与软键盘、实体震动和原生 SQLite 重启读回。
- 真实部署的 ASR TLS、真实配对和桌面投递，以及正式 AI 的独立验收。
