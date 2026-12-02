# R1.2 正式 Web 联合验收

2026 年 12 月 2 日。正式入口为 127.0.0.1:8096，HTML 原型为 127.0.0.1:8128/voice-input.html。正式页由 Expo 加载 `index.ts.bundle`，包含新版顶栏、分隔线与普通语音区，测试时未注入 UI 语音入口。Ego 使用同样的普通页面。8130 是先前调试地址，浏览器文稿按来源隔离。

## Ego 同尺寸对照

| 视口 | 正式入口 | 原型 |
| --- | --- | --- |
| 320×568 | [正式页](ego-app-320x568.png) | [原型](ego-prototype-320x568.png) |
| 360×640 | [正式页](ego-app-360x640.png) | [原型](ego-prototype-360x640.png) |
| 390×844 | [正式页](ego-app-390x844.png) | [原型](ego-prototype-390x844.png) |
| 844×390 | [正式页](ego-app-844x390.png) | [原型](ego-prototype-844x390.png) |

四种尺寸顶部均高 52 px，无页面纵向溢出。首行按编辑、复制、全屏、更多、电脑排列，五个图标均加载，按钮为 44×44 px，按钮四角内侧均可命中。键盘 Enter 打开更多，焦点从「清空文稿」经 Tab 到「设置」。Esc 和菜单外点击均关闭并恢复「更多操作」焦点。分隔线外观 12 px，中央命中高 44 px。[Ego 测量](toolbar.json)。

最终 8096 Metro bundle 来自工作树（基线 20079c9），SHA-256 为 37b98a851ed313f5ab2e9416d2c772f9a8fa6ff32bfafb66a3e40a9141c46eca。已在返回的 bundle 中核对顶栏、分隔线、无设备提示和快速重复确认修复。任一同源文稿均由浏览器自己的 SQLite 保持。

## 普通入口与本地语音

| 检查 | 证据与边界 |
| --- | --- |
| Codex 内置浏览器 | 在正式页点开编辑、更多、设置、全屏和电脑连接。分隔线实拖 50 px，比例从 40% 变为 46%，刷新恢复后已还原到 40%。编辑时分隔线锁定，退出全屏后恢复分屏。清空确认已打开并取消。电脑页报告本地文稿与配对、投递待接入。 |
| 隔离 Chromium 的文稿与手势 | 普通入口用临时文稿核对原始 Markdown 复制、保存刷新、清空取消与二次清空。关闭持有 SQLite 文件句柄的标签后，在同源的占用页点「重试」读回原文稿。四种尺寸用鼠标和触控实拖分隔线。分屏和全屏共 96 次手势练习，检查摇杆、字幕附近及边缘起手、锚点、限幅、滞回和归中。浏览器权限拒绝、触控取消或未配置练习均没有 ASR 连线或终稿。[自动化记录](check-output.txt)。 |
| 真实本机 FunASR 与故障验证 | 已录中文样音通过正式 App 的采集、流式识别、字幕、显式确认和 SQLite 刷新。地址校验、改址撤回授权、断流、晚回包和待确认段放弃的受控记录见[设置与 ASR 验收](../settings-gate/README.zh-CN.md)。 |
| 无设备、离焦及确认去重 | 隔离 Chromium 模拟麦克风缺失，即使权限已获准，仍显示缺失状态并提供「重试」，0 次 ASR 连接。真实服务样音在按住时切走标签会关闭连接、归中并解锁，正文刷新后一致。受控相同文本的两段各快速确认两次，修复后均显示保存成功。实际 Web SQLite 完整性检查通过，有两条已提交记录、两条原文快照和零条待确认记录。[事务核对](confirmation.json)。 |
| 人工和原生 | 等待用户在正式页授权并真人口述。手机实际震感、盲操作、真机流式识别和原生 SQLite 强停恢复均待验。 |

最后一轮样音回归中，1280×800、390×844 和 844×390 均完成按住实时字幕、确认和刷新。首条字幕 1,204–1,493 ms，松手至终帧 1,360–2,386 ms。此前曾有一次横屏样音的第二次录音报麦克风启动失败。其后的单尺寸与完整回归均通过，原因待定位。

网页震动以浏览器调用为证据。[已有 Ego 调用检查](../check.ego.mjs)记录了录音开始、近档、远档和回拖的调用值。实体震感留给手机复测。

## 手测

1. 打开 8096 正式页。往上、下拖中央短横条，刷新确认比例恢复。打开编辑时试拖，保存退出后再拖。测试复制或清空时使用可丢弃文稿，清空先取消一次再单独确认。
2. 在更多里打开设置。自行点击「授权」并在浏览器允许麦克风，填写 `ws://127.0.0.1:18767`，开启「授权此识别服务」，识别语言选择中文并保存。数据库若显示占用，回到占用文稿的正式标签，或关闭那个标签后在当前页点「重试」。
3. 按住摇杆说一段短中文，观察按住期间的两行字幕区域，松手检查完整终稿。确认前核对原文稿，点一次「采用原文并写入」后刷新。接着连续录两段，再用相同句子录两段，每次独立确认。
4. 再录一段向上滑到取消后松手，另录一段保持按住并切到其他标签。回到正式页确认已写内容保持，摇杆归中，分隔线又能拖动。

## 复跑

在仓库根目录启动正式工程。8128 提供仓库 HTML 原型。

~~~sh
npm --prefix apps/voice-input-mobile run web -- 8096 8110
python3 -m http.server 8128 --bind 127.0.0.1 --directory apps/prototype-preview
~~~

使用 Ego 的同一任务空间，先分别打开并接管两个 URL。把以下 `1` 换成实际空间编号。

~~~sh
ego-browser nodejs -e "$(printf 'const repoRoot = %s; const spaceId = 1;\n' "$(node -p 'JSON.stringify(process.cwd())')"; cat apps/voice-input-mobile/evidence/r1.2-web/ordinary-page/check-toolbar.ego.mjs)"
~~~

普通入口矩阵使用全新的 Playwright 上下文。将输出指向临时目录可保留当前证据。

~~~sh
VOICE_PROTOTYPE_URL=http://127.0.0.1:8128/voice-input.html \
  VOICE_EVIDENCE_DIR="$(mktemp -d)" \
  node apps/voice-input-mobile/evidence/r1.2-web/ordinary-page/check.cjs
npm --prefix apps/voice-input-mobile run typecheck
npm --prefix apps/voice-input-mobile test
npm --prefix apps/voice-input-mobile run verify:legacy
~~~

真实服务与受控断流、超时、同文快速重复确认的命令见[设置与 ASR 验收](../settings-gate/README.zh-CN.md#复跑)。将 VOICE_WEB_ORIGIN 设置为 http://127.0.0.1:8096 即可使用当前正式入口。
