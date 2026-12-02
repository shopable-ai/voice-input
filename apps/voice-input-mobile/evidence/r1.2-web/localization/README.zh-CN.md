# Voice Input Mobile 三语 Web 验收

2026 年 12 月 2 日，macOS。正式 Expo Web 版本为 0.1.0，工作区以 `050b62796f4359c49e36941902b69f8d71b58cfe` 为基线，包含该版本之后的未提交实现和本轮修复。[Web 源码校验值](SOURCE-SHA256.txt)

EGO CLI 0.6.4.23 使用 Chromium 158.0.8127.89，运行仓库原有隔离响应头的 Expo Metro。为避开共享工作区的热更新，最后一轮从本地工作区复制正式应用和共享核心，功能回归、截图和评分使用这份固定的本地源码。EGO 普通界面使用 `127.0.0.1:8142`，录音使用 `localhost:8142`，两者加载同一 Expo 版本并各有独立 OPFS 库。EGO 受控录音通过仓库原有 `__voiceInputUiTest` 边界注入两行字幕并记录开始、选中 H2 和终止事件。Chrome 158.0.8127.91 的 Playwright 回归使用独立上下文、固定 WAV 和拦截的 ASR 服务。历史 EGO 脚本使用旧界面文案和终稿确认路径，本轮沿用其任务空间、设备尺寸和受控输入，并补了三语入口。

快照之后，工作区继续并行修改候选审阅的「清空文稿」和「恢复到原文」可用条件。这些改动保留在共享工作区，未纳入这批截图评分。

## 主界面和设置

| CSS 视口 | 简体中文 | English | 日本語 |
| --- | --- | --- | --- |
| 320×568 | [主界面](screenshots/zh-Hans-320x568-main.png) · [设置](screenshots/zh-Hans-320x568-settings.png) | [主界面](screenshots/en-320x568-main.png) · [设置](screenshots/en-320x568-settings.png) | [主界面](screenshots/ja-320x568-main.png) · [设置](screenshots/ja-320x568-settings.png) |
| 360×640 | [主界面](screenshots/zh-Hans-360x640-main.png) · [设置](screenshots/zh-Hans-360x640-settings.png) | [主界面](screenshots/en-360x640-main.png) · [设置](screenshots/en-360x640-settings.png) | [主界面](screenshots/ja-360x640-main.png) · [设置](screenshots/ja-360x640-settings.png) |
| 390×844 | [主界面](screenshots/zh-Hans-390x844-main.png) · [设置](screenshots/zh-Hans-390x844-settings.png) | [主界面](screenshots/en-390x844-main.png) · [设置](screenshots/en-390x844-settings.png) | [主界面](screenshots/ja-390x844-main.png) · [设置](screenshots/ja-390x844-settings.png) |
| 844×390 | [主界面](screenshots/zh-Hans-844x390-main.png) · [设置](screenshots/zh-Hans-844x390-settings.png) | [主界面](screenshots/en-844x390-main.png) · [设置](screenshots/en-844x390-settings.png) | [主界面](screenshots/ja-844x390-main.png) · [设置](screenshots/ja-844x390-settings.png) |

## 关键状态

| 状态 | 简体中文 | English | 日本語 |
| --- | --- | --- | --- |
| 390×844 语言偏好 | [PNG](screenshots/zh-Hans-390x844-preferences.png) | [PNG](screenshots/en-390x844-preferences.png) | [PNG](screenshots/ja-390x844-preferences.png) |
| 390×844 受控录音、两行原文、停止焦点 | [PNG](screenshots/zh-Hans-390x844-recording.png) | [PNG](screenshots/en-390x844-recording.png) | [PNG](screenshots/ja-390x844-recording.png) |
| 844×390 地址校验错误及字段焦点 | [PNG](screenshots/zh-Hans-844x390-address-error.png) | [PNG](screenshots/en-844x390-address-error.png) | [PNG](screenshots/ja-844x390-address-error.png) |
| 390×844 200% 文字 | [主界面](screenshots/zh-Hans-390x844-main-200.png) · [设置](screenshots/zh-Hans-390x844-settings-200.png) | [主界面](screenshots/en-390x844-main-200.png) · [设置](screenshots/en-390x844-settings-200.png) | [主界面](screenshots/ja-390x844-main-200.png) · [设置](screenshots/ja-390x844-settings-200.png) |

文字缩放保持 CSS 视口和控件尺寸，按页面原有字体和行高统一放大 2 倍。设置的大字号图定位到语言分组，录音图显示标明受控输入的状态。地址错误图由正式表单输入触发。

独立复评查看了冻结版全部 39 张原图，得分 **99/100**，通过 **95/100** 门槛。唯一扣分为部分设置面板上缘露出被截断的底层文字或图标。[独立评审及扣分坐标](REVIEW.zh-CN.md)

## 功能检查

| 验收 | 覆盖内容 |
| --- | --- |
| EGO | 12 组语言和尺寸。校验页面语言、即时切换及焦点跟随、刷新恢复、主界面无页面溢出、五个顶栏按钮至少 44×44 CSS px、关闭入口在面板滚动时固定，横屏校验错误后焦点回地址字段。三语分别用 H2 启动受控录音，用 Enter 停止。200% 下逐项测量 11 个定位标签的文字，检查裁切、碰撞和越界。[几何记录](screenshots/geometry.json) · [运行记录](EGO.txt) |
| 多语言 Playwright | 12 组语言及视口，3 组 200% 文字，法语回退、Tab／Shift+Tab／方向键／Space／Esc、偏好写入失败和恢复、页面及识别语言独立。混合中英日、Markdown 和换行的原文、剪贴板及重载后逐字符一致。6 次夹具 HTTPS 请求的 WAV 和 `lang` 保持正确，服务地址和授权保持。三语麦克风拒绝、无设备及重试入口。[执行记录](UI.txt) |
| 录音 Playwright | 录音启动与停止、按住松手、等待取消、H2 一次消费、实时字幕和终稿、直接写稿一次、旧段采用原文及旧段放弃。三语 WSS 断连后，SQLite 记录失败段跳过，下一次成功写入一次。[执行记录](VOICE.txt) |
| 设置 Playwright | 四种尺寸验证麦克风拒绝／无设备后的恢复、焦点回入口、关闭按钮尺寸、偏好回滚和重载、换址撤销旧服务授权。[执行记录](SETTINGS.txt) |
| 正式工程 | `npm test`、`npm run typecheck`。[逻辑与类型记录](ENGINEERING.txt) |

844×390 还使用本机 FunASR 和仓库 WAV 样音验证了松手后 H2 写入及刷新持久化。首次附加实测只收到「你」，等待「你好」超时。随后带尾部三秒静音的独立复测通过。[本机 FunASR 复测](FUNASR-LOCAL.txt)

200% 缩放时，摇杆标签现在按实际文字高度增加横向空间，上方斜向标签让出取消标签。设备栏也为实时宽度预留文稿空间。日文短标题使用「下書き」，保存范围继续显示「ローカルに保存」。字幕区保留语音设置齿轮和停止操作的空间。整段识别等待终稿时，尚无字幕的状态直接省略该文本节点，浏览器回归检查了渲染日志。放弃旧待确认段后，回执可见，文稿及识别设置入口继续可用。

## 复跑

在本应用目录启动 `npm run web -- 8142 8143`。EGO 使用专用任务空间和未配置的回环测试端口。下列 `outputDir` 可改成 `null` 只跑功能检查。

```sh
ego-browser nodejs <<EOF_EGO
const { readFile } = await import('node:fs/promises');
const task = await taskSpace('Voice Input Mobile three language acceptance');
const run = Object.getPrototypeOf(async function () {}).constructor;
const script = await readFile('$PWD/evidence/r1.2-web/localization/check.ego.mjs', 'utf8');
await new run('taskSpace', 'spaceId', 'origin', 'outputDir', script)(
  taskSpace, task.spaceId, 'http://127.0.0.1:8142/', '$PWD/evidence/r1.2-web/localization/screenshots',
);
EOF_EGO
```

Chrome 回归需要可解析的 Playwright，已有独立安装时可用 `NODE_PATH`。`VOICE_EVIDENCE_DIR` 指向空的临时输出目录。

```sh
export VOICE_WEB_ORIGIN=http://127.0.0.1:8142
export VOICE_BROWSER_CHANNEL=chrome
export VOICE_FIXTURE_WAV="$PWD/../prototype-preview/archive/gamejoypad-preview/sample.wav"
export VOICE_EVIDENCE_DIR="$(mktemp -d)"
npm run test:ui:i18n
npm test
npm run typecheck
node evidence/r1.2-web/settings-window/check.cjs
node evidence/r1.2-web/settings-window/check-voice.cjs
```

## 真机待验证

既有 Pixel 5 隔离包已通过三语切换、重启和本地保留。本轮修复版仍需复跑 Android，并补 iOS 完整构建与真机安装。两端待测横屏安全区及实体软键盘、系统大字号、权限弹窗及系统设置恢复、Android TalkBack、iOS VoiceOver 和物理震动。Web 桌面读屏实际语音播报及真人口述也单列待验证。
