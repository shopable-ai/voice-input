# R1.2 Web 第一验收关卡

2026 年 12 月 2 日，在 macOS 的隔离 Chromium 配置中测试正式 Expo Web。自动化用 `http://localhost:8108/` 并为每个场景及尺寸创建独立浏览器上下文。Ego 手测用 `http://127.0.0.1:8096/`。两者是独立来源。截图里只有测试脚本写入的固定文稿和既有中文测试录音的转写。

三个尺寸的真实服务和受控故障共六组通过。代码以 `a4a3bc0` 为基线，运行版包含本次设置、取消与透明工具栏图标修复，以及并行工具栏和手势练习改动。Chrome 158.0.8127.91，FunASR `paraformer-zh-streaming` v2.0.4。麦克风轨道和 AudioContext 均为 48 kHz，发送 PCM 为 16 kHz。[运行输出](RUN.txt)。

| 尺寸 | 首条临时字幕 | 松手至终帧 | 送出的采样数 |
| --- | ---: | ---: | ---: |
| 1280×800 | 1531 ms | 1456 ms | 66901 |
| 390×844 | 1383 ms | 4868 ms | 68608 |
| 844×390 | 1195 ms | 3148 ms | 68778 |

## 条件与判断依据

| 用例 | 通过条件和检查方式 |
| --- | --- |
| 待机与默认去向 | 页面显示「本地文稿」，上下两区在视口内，工具栏图标加载且有可见像素。空配置及改址后未重新授权时，按住只进入手势练习，未调用浏览器麦克风、未建立 ASR 连接。浏览器监测未观察到其他 HTTP 来源或 ASR 以外的连接。 |
| 设置与地址 | 从「更多操作」打开设置，使用「关闭并保存」。无效的 `http://127.0.0.1:18767` 保持设置打开并显示错误。把已授权的语法有效测试地址改为本机 ASR 后，授权开关立即关闭。保存并刷新仍关闭。重新打开授权后才进入识别流程。 |
| 麦克风 | 通过浏览器权限覆盖设为拒绝，应用给出网站权限的恢复提示，无 ASR 连接。改为允许后再次点「授权」，提示消失，状态变为「已授权」，下一次录音成功。测试驱动真实浏览器的权限状态，系统弹窗和物理麦克风由 Ego 真人补测。 |
| 录音与手势 | 桌面用鼠标，竖屏和横屏用触摸事件。按住期间检查下方确有非空临时字幕，上方预填文稿不变。向左滑 60 CSS px 到「H2 · 近档 · 松手识别」。向上滑 65 CSS px 到「取消 · 近档 · 松手取消」。松手后摇杆归中。 |
| 终稿与本地存储 | 终稿弹窗下，上方仍只有预填文稿。关闭弹窗后，通过「复制全文」比对了原 Markdown。390×844 另在待确认期间刷新，从 Expo SQLite 恢复待确认段与原 Markdown。点「采用原文并写入」后，逐字比对源码为原文加唯一一条 H2，确认按钮消失。刷新后编辑器读出的 Unicode 字符串一致。 |
| 取消、断连、恢复 | 真实流路径向上松手取消。控制协议路径分别测试断连、等待终稿时取消、重录恢复、放弃待确认段。390×844 另等待约 8 秒超时并尝试补发迟到终帧。各故障分支的已存 Markdown 一致。放弃待确认段后，下方显示结果提示，原临时字幕清空。实际发到已关闭连接的迟到帧可能被浏览器拦下。适配器单测另直接调用已取消会话的旧回调。 |
| 设置持久化 | 三个尺寸都保存并刷新，核对 ASR 地址、授权开关、识别语言、英语界面选中状态和已写入 Markdown。识别语言选择 English 时，中文流式路由显示改回中文的提示，并且不发起新连接。 |

## 截图

| 画面 | 桌面 1280×800 | 竖屏 390×844 | 横屏 844×390 |
| --- | --- | --- | --- |
| 待机 | [PNG](1280x800-idle.png) | [PNG](390x844-idle.png) | [PNG](844x390-idle.png) |
| 设置已授权 | [PNG](1280x800-settings.png) | [PNG](390x844-settings.png) | [PNG](844x390-settings.png) |
| 地址错误 | [PNG](1280x800-address-error.png) | [PNG](390x844-address-error.png) | [PNG](844x390-address-error.png) |
| 麦克风拒绝 | [PNG](1280x800-mic-denied.png) | [PNG](390x844-mic-denied.png) | [PNG](844x390-mic-denied.png) |
| 真实 FunASR 临时字幕 | [PNG](1280x800-real-live.png) | [PNG](390x844-real-live.png) | [PNG](844x390-real-live.png) |
| 真实 FunASR 松手待确认 | [PNG](1280x800-real-confirm.png) | [PNG](390x844-real-confirm.png) | [PNG](844x390-real-confirm.png) |
| 上方已写入 H2 | [PNG](1280x800-real-committed.png) | [PNG](390x844-real-committed.png) | [PNG](844x390-real-committed.png) |
| Markdown 源文 | [PNG](1280x800-real-markdown-source.png) | [PNG](390x844-real-markdown-source.png) | [PNG](844x390-real-markdown-source.png) |
| 上滑取消 | [PNG](1280x800-real-cancel-gesture.png) | [PNG](390x844-real-cancel-gesture.png) | [PNG](844x390-real-cancel-gesture.png) |
| 受控断连 | [PNG](1280x800-controlled-disconnect.png) | [PNG](390x844-controlled-disconnect.png) | [PNG](844x390-controlled-disconnect.png) |
| 受控重录恢复 | [PNG](1280x800-controlled-recovered.png) | [PNG](390x844-controlled-recovered.png) | [PNG](844x390-controlled-recovered.png) |
| 放弃受控终稿 | [PNG](1280x800-controlled-discarded.png) | [PNG](390x844-controlled-discarded.png) | [PNG](844x390-controlled-discarded.png) |
| 刷新后英语设置 | [PNG](1280x800-reloaded-english.png) | [PNG](390x844-reloaded-english.png) | [PNG](844x390-reloaded-english.png) |

横屏设置页可在弹层里向下滚动至语言选项，顶部保存按钮保留。四个尺寸的原型布局、96 次受控结束、32 个边缘起点、12 种手势、分隔线和本地文稿工具沿用此前的 [Ego 证据](../README.md)。实际 Web SQLite 的 11 种写入格式加同文重复、清空与刷新的既有记录见 [流式验收](../../r1.2-local/ASR-WEB.zh-CN.md)。

## 复跑

从仓库根目录运行。需要既有本机流式 FunASR 18767、Chrome 和可解析的 Playwright 模块。Playwright 在安装位置与仓库分开时，用 `NODE_PATH` 指向其 `node_modules`。可设置 `VOICE_EVIDENCE_DIR` 输出到临时目录，默认写在本页所在目录。先另开一个终端启动验收用的 Web 服务。

```sh
npm --prefix apps/voice-input-mobile run web -- 8108 8109
```

```sh
fixture_dir=$(mktemp -d)
git show df8d3d0:apps/gamejoypad-preview/sample.wav > "$fixture_dir/sample.wav"
VOICE_WEB_ORIGIN=http://localhost:8108 VOICE_FIXTURE_WAV="$fixture_dir/sample.wav" \
  node apps/voice-input-mobile/evidence/r1.2-web/settings-gate/check.cjs
```

真实服务用例经 Chrome 文件麦克风、App 音频采集与格式转换、本机 WS 和真实 FunASR。录音夹具会循环，结果保留其重复开头。一次等待更长临时字幕的尝试触发了识别超时。最终复跑从浏览器进入录音状态起按约 4.2 秒的固定样音窗口释放。受控故障用例在浏览器中替换 WS 对端。测试脚本同时捕获异常和网络目标。该自动化的人工缺口为 Ego 真人口述、Android 真机流式语音及本地存储、正式 WSS/HTTPS 部署。
