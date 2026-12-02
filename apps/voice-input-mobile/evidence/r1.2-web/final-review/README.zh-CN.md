# R1.2 正式 Web 截图审视与局部验收

2026 年 12 月 2 日。正式入口是 8096 的 Expo Web，原型是 8128 的仓库 HTML，本机中文流式识别为 18767 上的 FunASR paraformer-zh-streaming v2.0.4。Codex 内置浏览器本轮不可操作。Ego 沿用原验收空间的正式页与原型。涉及录音、编辑、复制、清空及数据库的测试均使用同源的独立 Chromium 上下文，保留 Ego 文稿和其他端口数据。

8096 加载 index.ts.bundle，复测时 SHA-256 为 b884d7e1f20b7242bf4d5a0d07b47471e2c13829a2a9f5de0de94bb8bd9db73b。8128 返回的 HTML 和仓库原型 SHA-256 均为 897ddf2e830be93e91a20488674056bdc58cc3e9858211fc65cfa270cb236b74。对照 [PRD §§4.1、4.2、11.1–11.3](../../../../prototype-preview/PRD.md)、上轮[联合验收](../ordinary-page/JOINT.zh-CN.md)和[设置与 ASR](../settings-gate/README.zh-CN.md)。

## 同尺寸截图与实点

| CSS 视口 | 正式普通入口 | HTML 原型 | 正式文稿 / 语音区高度 |
| --- | --- | --- | --- |
| 320×568 | [PNG](app-320x568.png) | [PNG](prototype-320x568.png) | 202 / 302 px |
| 360×640 | [PNG](app-360x640.png) | [PNG](prototype-360x640.png) | 230 / 346 px |
| 390×844 | [PNG](app-390x844.png) | [PNG](prototype-390x844.png) | 312 / 468 px |
| 844×390 | [PNG](app-844x390.png) | [PNG](prototype-844x390.png) | 130 / 196 px |

逐张查看。四个尺寸首行高 52 px，中文标题和图标完整。按钮依次是编辑、复制、全屏、更多、电脑，均为 44×44 CSS px，四角内侧均可命中。分隔线为 12 px 外观和 44 px 中央命中，默认文稿与语音约 40:60，页面无横纵溢出。正式页电脑入口显示本地文稿可用，自动发现、安全配对及发送待接入。原型设备是预设样例。[Ego 实测布局](ego-layout.json)。

字幕框移到中央分隔触区下方。从字幕中央、边缘和手柄起手均可练习，活动 H2 标记在手柄经过时可辨。四个尺寸的分屏与全屏完成 96 次无录音练习，涵盖 12 个动作、八方向、近远档、回拖滞回、固定锚点及归中。鼠标及触摸实拖分隔线、编辑时锁定、比例刷新读回、退出全屏恢复分屏均通过。Markdown 编辑、原文剪贴板、清空取消及二次确认、同源占用后原库重试均通过。[普通入口记录](ORDINARY.txt)。

## 设置与故障恢复

| 画面 | 390×844 | 844×390 |
| --- | --- | --- |
| 设置与保存 | [PNG](390x844-settings-top.png) | [PNG](844x390-settings-top.png) |
| 滚动至格式区 | [PNG](390x844-settings-scrolled.png) | [PNG](844x390-settings-scrolled.png) |
| 麦克风缺失与重试 | [PNG](390x844-no-device.png) | [PNG](844x390-no-device.png) |
| 受控断流，可重录 | [PNG](390x844-disconnect.png) | [PNG](844x390-disconnect.png) |
| 受控长字幕两行 | [PNG](390x844-two-lines-controlled.png) | [PNG](844x390-two-lines-controlled.png) |
| 重录后的受控长终稿 | | [PNG](844x390-recovered-controlled.png) |

两个设置入口均可达。从更多进入设置，焦点到「关闭并保存」，Tab 进入麦克风权限和地址，Esc 返回触发处。非法地址按保存会显示反馈并聚焦输入，随后 Esc 可退出这次错误编辑。横屏可滚动至最后一组格式，顶部保存按钮保持可命中。三个反馈开关都有可读名称。

隔离上下文模拟设备缺失，设备恢复时「重试」实际取得文件麦克风流。未配置及缺失时的练习无 ASR 连接。保存并刷新核对授权地址、中文识别、简体中文界面、远档双短震。断流后按住重录，四个尺寸均测得受控长字幕两行，每行 18 CSS px，字幕框与方向图分离。松手后终稿保留全文，等待期间实拖分隔线位置不动，放弃后正文保持原样。[设置执行记录](SETTINGS.txt)。

最终设置回归在四个指定尺寸及额外桌面 1280×800 全部通过。覆盖拒绝麦克风后恢复、无效地址、改址撤销旧授权、刷新后配置、真实样音、断流及再次按住。390×844 另跑受控超时、迟到终帧及重复确认。npm run typecheck、npm test、npm run verify:legacy 均通过。[设置及 ASR 矩阵](GATE.txt)。

## 真服务与连续录音

输入为既有中文 WAV，经浏览器文件麦克风、正式 AudioWorklet、16 kHz PCM 与本机 WebSocket 送入实际 FunASR。连续专测在 WAV 末尾补 3 秒静音，减少文件结束后循环对同文比对的影响。两行版式另用受控长句测量。

| 画面 | 390×844 | 844×390 |
| --- | --- | --- |
| 真实服务临时字幕 | | [PNG](844x390-real-live.png) |
| 完整终稿待确认 | [PNG](390x844-real-confirm.png) | [PNG](844x390-real-confirm.png) |
| 切页中断后回原页 | [PNG](390x844-focus-recovered.png) | [PNG](844x390-focus-recovered.png) |

844×390 分别用触控和鼠标，390×844 用触控。每组在同一页开启 7 次语音会话，上滑取消 3 次、明确确认 3 次、实际切到另一标签中断 1 次。录音期间不接受分隔线调整。终稿确认前逐次复制核对原 Markdown，确认后新增一条 H2，三个完全相同的段分别保存。切页的实时采集连接关闭，没有发送正常终止标记，回来分隔线解锁且文稿可继续操作。刷新读回后一致。每组 Expo SQLite 的 OPFS 文件在退出页面后读出，完整性检查为 ok，3 条已提交记录、3 条同文原始快照、0 条待确认记录。上轮的横屏第二次录音启动错误未复现。[真实服务及 SQLite 记录](REAL.txt)。

## 当前限制与待人工

- 早期复跑出现过终帧超时，应用给出「识别超时，请重说」。其中一次跟踪到截图等待把计划的约 4.2 秒持有延长到约 9.4 秒。复跑脚本将松手计时与截图并行。终帧超时时已经有采集、ASR 连接和字幕，与上轮第二次录音的麦克风启动提示属于不同阶段。生产终帧超时门槛保持 8 秒，服务侧延迟原因未确认。
- 正式 8096 由用户现场处理浏览器麦克风授权与中文口述。实体震感、盲操作、原生流式录音及 SQLite 强停恢复待真机。桌面投递、真实配对、正式 AI 修复与静音撤销仍处于门禁内。PRD 辅助覆盖还需实际屏幕阅读器点按和声音反馈验收。

## 手测清单

1. 在 Ego 正式页进入设置，自行点「授权」并放行麦克风。填入 ws://127.0.0.1:18767 并授权该服务，选择中文。关闭保存并刷新核对。
2. 按住语音区说一段中文，观察实时字幕。松手核对完整终稿及原文稿，点一次「采用原文并写入」，刷新核对新增段。
3. 立即再说相同内容并确认。另起一段，上滑取消。再录一段时切到原型页，回来检查文稿、归中及分隔线拖动。
4. 用可清理的文稿复核编辑、原文复制及清空确认。手机补测实体震感和原生强停恢复。

## 复跑命令

在仓库根目录运行，已启动的本机服务可复用。新的临时目录可保留这里的截图。需要现有 FunASR、Google Chrome、可解析的 Playwright 以及带 node:sqlite 的 Node。

~~~sh
npm --prefix apps/voice-input-mobile run web -- 8096 8110
python3 -m http.server 8128 --bind 127.0.0.1 --directory apps/prototype-preview
curl -fsS http://127.0.0.1:18767/health
~~~

~~~sh
npm --prefix apps/voice-input-mobile run typecheck
npm --prefix apps/voice-input-mobile test
npm --prefix apps/voice-input-mobile run verify:legacy

export VOICE_WEB_ORIGIN=http://127.0.0.1:8096
export VOICE_PROTOTYPE_URL=http://127.0.0.1:8128/voice-input.html
export VOICE_EVIDENCE_DIR="$(mktemp -d)"
# 如 Playwright 不在项目内，把它所在的 node_modules 目录设为 NODE_PATH。
export VOICE_CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
git show df8d3d0:apps/gamejoypad-preview/sample.wav > "$VOICE_EVIDENCE_DIR/sample.wav"
export VOICE_FIXTURE_WAV="$VOICE_EVIDENCE_DIR/sample-padded.wav"
python3 - "$VOICE_EVIDENCE_DIR/sample.wav" "$VOICE_FIXTURE_WAV" <<'PY'
import sys, wave
with wave.open(sys.argv[1], 'rb') as src, wave.open(sys.argv[2], 'wb') as dst:
    dst.setparams(src.getparams())
    dst.writeframes(src.readframes(src.getnframes()))
    dst.writeframes(bytes(src.getframerate() * src.getnchannels() * src.getsampwidth() * 3))
PY
node apps/voice-input-mobile/evidence/r1.2-web/ordinary-page/check.cjs
VOICE_REVIEW_ONLY=settings node apps/voice-input-mobile/evidence/r1.2-web/final-review/check.cjs
VOICE_REVIEW_ONLY=real node apps/voice-input-mobile/evidence/r1.2-web/final-review/check.cjs
VOICE_FIXTURE_WAV="$VOICE_EVIDENCE_DIR/sample.wav" node apps/voice-input-mobile/evidence/r1.2-web/settings-gate/check.cjs
~~~

重新接管 Ego 任务空间内的两个标签后，将下列 spaceId 改为实际编号。可以传入 outputDir 以保留现有证据。

~~~sh
ego-browser nodejs -e "$(printf '(async () => { const repoRoot = %s; const spaceId = 1;\n' "$(node -p 'JSON.stringify(process.cwd())')"; cat apps/voice-input-mobile/evidence/r1.2-web/final-review/check.ego.mjs; printf '\n})()\n')"
~~~
