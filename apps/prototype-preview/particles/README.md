# 八款网页交互复测

本候选修复了三款语音网页的全屏圆外起手、字心命中和文本框换行。网页为 QA6 模拟控制器，不能据此判断 QA10 的原生手势、真实语音、电脑投递或真机音效。

- [云海、玫瑰、极光](../cloudsea/preview.html)使用仓库已有的背景和图层。可直接使用 `?theme=rose&feedback=off` 或 `?theme=aurora&feedback=off`。旧预览路径使用相对链接，检出需启用符号链接。
- [风扇](../fan-breeze-v1/preview.html)及[木鱼正面、俯视、许愿光体和雕塑](../quiet-counter-skin/interactive/index.html)需要本机媒体。缺少素材时请勿验收画面或音效。
- 五个共享脚本只读宿主已接受的起点和选中的档位。在偏好设置中调整粒子，或用 `particles=off`、`particles=low`、`particles=medium`。减少动态优先。回中、松开、取消或切换主题后应清空交互粒子。

## 本地材料和检查

在独立检出的仓库根运行。首条命令无需素材。后两条命令需由有权访问文件的人员私下提供[资源清单](media.json)中的七个同名原件，平铺存放在仓库外目录。前景图 front.webp 和敲击音 v1-wood.mp3 与木鱼手机 A 的 R2 一致。另有三幅图、猫叫音和风扇视频。装配时仅在本地生成含采样的 wood.js，不可上传原件、生成脚本内容或含原图的录屏。

```sh
node --test apps/prototype-preview/particles/check-source.cjs
node apps/prototype-preview/particles/prepare.cjs "$MEDIA_DIR"
git status --short
```

提供全部材料后，先核对七项 SHA-256，再检查十个输出路径均在 Git 忽略范围内。重复运行会保留相同文件，遇到不同内容时中止。本机首次创建十个输出，第二次创建零个。源文件与相对路径检查五项通过。新旧入口在三款语音主题下的取消、三级标题、半屏文稿、轻点和长稿状态一致。这些检查不覆盖所有起手位置。

## 三款语音网页的定向复测

在可加载 Playwright 和 Chromium 的环境中，从仓库根运行 `node apps/prototype-preview/tests/cloudsea-gestures.cjs`。可用环境变量 `CHROMIUM` 指定现有浏览器可执行文件。脚本用离线、静音的无头 Chromium 触摸本地页面，只操作模拟文稿和页内模拟剪贴板。覆盖 390 × 844 和 375 × 812 的全屏与半屏，检查圆外按住、字心命中、回拖、取消、换行和编辑。见[候选记录](../../../docs/voice-input-delivery-verification.zh-CN.md)。

## 历史差异

三款主版在 390 × 844 全屏圆外两点按下、触摸短按均未按预期进入听写。静心四款通过该抽查，另有布局 24 组 264 次标签检查通过。历史三种屏宽的 438 条记录包括 12 次圆外失败、33 次字心错档和 3 次额外换行。本轮只复测上述两种尺寸。其他屏宽仍待验证。

[上游集成记录](../../../docs/qa/integration-20261229/README.md)的木鱼首击和长按套件复跑仍有失败。Chromium 在首击测试等待波峰超时，页面恢复后再次触发时计次和声源启动各一次，探针未记录到预期波峰。两次长按测试中 WebKit 恢复用例通过。旧记录单独保留。
