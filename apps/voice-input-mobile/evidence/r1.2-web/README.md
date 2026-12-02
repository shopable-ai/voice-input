# R1.2 正式 App 与 HTML 原型的 Ego 浏览器验收

正式应用的三语截图与本轮浏览器回归见[三语 Web 验收](localization/README.zh-CN.md)。

2026-12-02，macOS，ego-browser CLI 2.2.1。正式侧为 `apps/voice-input-mobile`，经 Expo Metro 挂载同一 React Native App。原型侧为 `apps/prototype-preview/voice-input.html`。两页在同一个 Ego 工作区分别测量，三列图片按照原始 CSS 像素拼接。左列是原型，中列是正式 App 修复前，右列是修复后。

| 视口 | 原型 / 正式 App 修复后文稿高 | 分隔线顶边 | 原型 / 正式 App 修复后语音区高 | 正式 App 修复前语音区起点 | 图片 |
| --- | ---: | ---: | ---: | ---: | --- |
| 320×568 | 202 / 202 px | y254 | 302 / 302 px | y465 | [对照](compare-320x568.png) |
| 360×640 | 230 / 230 px | y282 | 346 / 346 px | y298 | [对照](compare-360x640.png) |
| 390×844 | 312 / 312 px | y364 | 468 / 468 px | y409 | [对照](compare-390x844.png) |
| 844×390 | 130 / 130 px | y182 | 196 / 196 px | y409 | [对照](compare-844x390.png) |

修复前的 Expo Web 已渲染正式界面，SQLite 缺少 WASM 资源配置且同步初始化失败，导致文稿工具禁用。横屏分隔线和语音区全部在视口下方。修复后四个尺寸的顶部工具栏为 52 px，分隔线为 12 px，抓手为 38×4 px，中央向文稿侧延伸 32 px，总命中高度 44 px。编辑或录音时分隔线锁定。字幕框为 42 px，与原型顶边和两侧间距一致。横屏语音区占 50.3%，全屏覆盖至少 86.7%。精确坐标见 [geometry.json](geometry.json)。

正式 App 用真实本地空稿和设备入口，所以没有原型的示例文稿、模拟电脑列表和模拟标记。上滑只取消当前段，原型显示的撤销还需要可靠的静音证明和版本锚点。390×844 的正式摇杆高 370 px，原型 SVG 容器高 388 px。844×390 的正式摇杆标签横向展开至 200 px，字体最小 11 px。反馈区在摇杆下方，长按期间保留两行字幕并显示候选、档位和松手结果。

## 验收结果

- 分屏和全屏分别跑完十二种结束动作，共 96 次，每次只向受控输入记录一个结束事件。另验证 32 个边缘起点，包括字幕框内外。八组场景通过 28/23、75/67、100/92 px 阈值、扇区滞回、回原点、锚点固定、手柄圆心限幅和松手归中。
- 分隔线从文稿侧 32 px 扩展区起拖，拖动时无语音开始事件。保存后刷新，文稿和分隔线位置均由 Web 的 Expo SQLite 恢复。文稿编辑保存、复制原始 Markdown、清空取消和二次确认通过。复制检查读取受控剪贴板调用参数。
- 设置可打开、可保存关闭、可用 Esc 关闭，内含十二个格式选项。验证了点选 H2 后通过键盘开始和结束。双指干扰、窗口失焦、离页与录音时 Esc 会取消当前指针，迟到松手没有第二次结束事件。四种尺寸均无应用错误提示、JS 红屏或页面纵向溢出，受控交互未触发未捕获错误。
- 受控字幕图片都标有「UI 测试 · 受控输入」。[390×844 竖屏](app-controlled-390x844.png)、[844×390 横屏](app-controlled-844x390.png)、[390×844 全屏](app-full-controlled-390x844.png)、[390×844 设置](app-settings-390x844.png)。识别文字由测试输入，十二种动作验证到 UI/controller 边界，实际震感与盲操作留给真机。本轮未验收提示音。

## 复跑

在仓库根目录启动两个进程。

```sh
npm --prefix apps/voice-input-mobile ci
npm --prefix apps/voice-input-mobile run web -- 8096 8097
```

```sh
python3 -m http.server 8094 --bind 127.0.0.1 --directory apps/prototype-preview
```

复跑会在 8096 上使用空的本地验收文稿，测试末尾会清空测试文字并恢复默认分隔线比例。新建验收工作区用 `spaceId = null`，复用时改成已有编号。输出见 [check-output.txt](check-output.txt)。

```sh
set -o pipefail
{
  printf 'const repoRoot = %s; const spaceId = null;\n' "$(node -p 'JSON.stringify(process.cwd())')"
  cat apps/voice-input-mobile/evidence/r1.2-web/check.ego.mjs
} | ego-browser nodejs
```

Web 启动脚本仅绑定回环地址，负责给 Expo 页面和 Worker 提供 SQLite Web 同步 API 所需的隔离响应头。Web 导出部署需要等价的响应头。Expo SDK 依赖检查、TypeScript、`npm test`、`npm run verify:legacy`、Web 和 Android 端 Metro 导出通过。截图边角的 Expo Fast Refresh 指示仅出现在开发环境，不拦截手势。Metro 仍会报告现有的 `@noble/hashes` 导出回退与 SQLite 同步操作性能警告。

## 真机联合验收接线

`VoiceView.text` 向 UI 发布当前段字幕，只有录音阶段首次进入才触发开始震动。松手后确认口径由 controller 决定，确认表单显示完整终稿。设置截图包含并行功能线工作树中的流式配置。浏览器验收走受控 `VoiceView` 输入。重新打包后用同一 UI 核实真机流式部分结果和终稿、麦克风中断、有声和无声握持操作、文稿工具与提交确认。后续见手机 [NEXT.md](../../NEXT.md)。
