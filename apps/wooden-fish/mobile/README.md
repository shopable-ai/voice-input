# 木鱼 · 手机版

在本机浏览器中打开 [木鱼](index.html)，可离线使用。浏览器允许本地文件执行脚本时，单独携带这一个文件即可。原有 R2 选景页和分页面沿用原入口。

## 使用

轻触画面敲一下。按住约 0.62 秒敲第二下，接着默认每 1.2 秒敲一下。松开、拖动超过 14 个 CSS 像素、移出、取消、失焦、进入设置或隐藏页面都会停止后续敲击。按下已完成的首击保留。左下小铜磬和右下寺钟在原处松手时单响，只有木鱼计次。键盘可用 Tab、回车、空格和 Esc。

点右上角齿轮，底部面板提供背景、长按节奏、铜磬音色、试听、音量、静音与计次。默认静坐、舒缓、温润、65% 音量，第一次敲木鱼后显示次数。关闭显示或静音仍能计数。试听和换肤都不增加次数。换肤或同一标签刷新保留本轮次数。浏览器限制本地存储或移动文件可能导致偏好重置。

静坐、流光、窗下保留原无标识版本。雕塑许愿和光体许愿采用既有获准的私有原图。GPT、Claude、Gemini 仅为画中图文，无相关服务接入或品牌合作。设置中五款共用一类卡片。没有听写、话筒、网络服务或账号。

## 离线构建

在 apps/wooden-fish 中执行。第一参数为 R2 图声根目录，第二参数为本机许愿资源包。省略第二参数可生成仅含基础皮肤的版本。构建会替换 mobile/index.html，原 R2 入口保持不动。

```sh
node mobile/build.cjs . ../../../incense-wish-studio/ai-wish-pack
node --test theme-packs/ai-wish/catalog.test.cjs
node mobile/tests/mobile.cjs chromium
node mobile/tests/mobile.cjs webkit
node mobile/tests/scenes.cjs
node mobile/tests/first.cjs
node mobile/tests/hold.cjs mobile/index.html > mobile/proof/hold.json
node mobile/tests/expiry-review.cjs mobile/index.html > mobile/proof/expiry.json
```

本地需 Node.js 和已安装的 Playwright、Chromium 与 WebKit。测试使用隔离无头浏览器，观测网页主增益后的信号，并将最终输出接零增益。完整测试需要两张私有原图。仅源码检出时，按 [manifest.json](manifest.json) 提供 R2 的 src/ 和 audio/ 原件，不能用任意同名素材替代。共享环境光只从 ../ambient/ambient.js 引入。主题适配器来自本地候选 5d81654，移动端名称和顺序取自 manifest。主题包声明中的长名称不在设置显示。可选图须同时通过 SHA-256、解码和尺寸检查，否则界面保留三张基础卡片。

Git 只收源码、配置、测试和文本验收记录。本地构建页、原图、音效、实测截图与波形均留在私有目录。页面内嵌素材，不可将整页或带标识的画面公开发布。详见 [本次验收](验收.md)。
