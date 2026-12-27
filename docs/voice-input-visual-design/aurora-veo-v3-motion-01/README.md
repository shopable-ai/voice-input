# 云舒 · 星轨极光 V3｜Veo 单次运动试片审查

**极光和光丝的动态值得保留。完整待机界面未通过。** 从第一帧起，顶部工具栏已消失，底部按钮只剩上缘。约 0.25 秒，湖面冒出跳动的白色音量柱，容易让人以为正在录音。

[播放静音 MP4](./云舒-星轨极光-V3-Veo-单次试片-静音.mp4)　·　[等高对照图](./云舒-Veo-原图与跨时刻对照.jpg)　·　[V3 参考原图](../aurora-star-trails-v3/云舒-星轨极光-全屏待机-V3.png)　·　[测量数据](./checks.json)　·　[提交原文](./Veo-首帧提示词.txt)

## 看哪里

| 时间或区域 | 实际观察 | 判断 |
| --- | --- | --- |
| 首帧 | 将 853 × 1844 的 V3 按视频宽度缩至 720 × 1556，与首帧匹配后上下各少约 138 px，垂直内容损失约 17.7% | 画幅不合格。无法评价已裁掉的控件是否稳定 |
| 0 至 3 秒 | 右侧极光连续向左卷曲，光带的下缘和竖向光柱都在变化。上部取样区的绿色重心从横坐标 617 移到 480 px，山脊基本不动 | 有明确形变，固定镜头下可以看清运动 |
| 约 0.25 秒起 | 湖面新增白色音量柱，随时间起伏，有时越过湖岸。右侧倒影局部变化较弱，难以确认与光幕同步 | 待机语义错误，倒影联动未通过 |
| 约 4 至 6 秒 | 中央青紫光丝反复舒展、收束，局部轮廓接近圆角方形。强绿光穿过麦克风，图标与周边平均灰度差由首帧约 219 降到最低约 131 | 光丝有可辨形变。主控的背景亮度需限制，两次规律呼吸未证实 |
| 全程文字与麦克风 | 逐帧对齐首帧，中文两行和白色麦克风的最佳整数位移均为 (0, 0) px。抽帧未见明显改字 | 位置稳定。结果不代表字形逐像素一致 |
| 八方向刻度 | 间距和亮度随光丝变化。尾帧左侧刻度约向左 6 px，左上约向左 5 px、向上 4 px。部分刻度被极光淹没 | 未锁定，无法据此验证真实拖拽边界 |
| 左上星轨 | 尾帧中心亮星约右移 4 px、下移 1 px，周围多条弧线也整体向右小幅漂移。肉眼难以识别围绕天极的转动 | 独立慢转没有得到验证 |

独立复核也观察到顶底裁切、湖面音量柱和强光穿过主控。以上为设计审查意见，不代表用户评分。全程未开麦，没有测试识别、触控或半屏状态。

## 来源与验证

- 2026-12-27，Google Flow 的 Veo 3.1 Lite 图生视频。只上传已授权的 V3 待机图，9∶16 竖屏，720p，8 秒，单次生成一条。页面预计 10 点，生成前 240 点，完成后 230 点。未另行付费、升级或重试。
- 下载原尺寸文件。原封装含 AAC 音轨，交付时移除全部音轨，H.264 视频流直接复制。原文件与静音版的视频流 SHA-256 均为 `f3a74dce7e592de2641c09d5d2f0f027e0bbd4b7078f032fe3a77b5967734dd9`。
- 交付文件仅有一条 H.264 视频流，720 × 1280，24 帧/秒，8.000 秒。解码全部 192 帧无报错，本地 Chromium 实际静音播放至结束，播放器报告 192 帧、丢帧 0。另查每 1/3 秒取样、原尺寸关键帧和播放时截图。
- 位置以视频首帧为基准，白色文字及麦克风用三通道均不低于 185 的掩膜进行归一化相关匹配，搜索范围为正负 8 px。刻度采用灰度匹配，受叠光影响较大，仅列出清晰样本。星轨另取 6 段弧线与中心亮星作局部比较。
- 湖面横带内达到白色阈值的列数由首帧的 2 列增至第 8 帧的 160 列，首次达到 50 列为第 6 帧（帧号从 0 起）。灰度差和绿色重心是描述画面变化的近似量，不能证明光照物理同步或可访问性达标。

## 下一步建议

后续如继续制作，优先把极光、湖面和星轨做成无文字、无控件的独立背景，按原屏比例留足上下边界。文字、八方向刻度和麦克风固定在上层，光丝单独限制在主控周围，同时压低主控后方的极光亮度。此次未追加生成，也未修改应用。

## 本次实际提交的提示词

```text
Create one SILENT, locked-off 8-second portrait cinemagraph using the supplied first frame. Continuous, distinctly visible, graceful physical motion from the first second through the last. Preserve the complete screen from the top controls to the bottom waveform; fill only extra width with matching sky and lake. The entire UI is a rigid, pixel-stable overlay. Keep the exact two lines of Chinese text, all typography, top icons and handle, eight direction ticks, white microphone glyph, bottom button and mountain shoreline perfectly still and sharp throughout. No UI changes, no camera motion, no zoom, no pan, no cuts, no new objects or text.
Animate the natural light itself. The emerald aurora on the right undulates in broad traveling folds; its lower edge bends, rises and unfurls in a visible wave sweeping leftward over the mountain ridge. Long vertical green and violet rays follow this changing contour. The reflection stretches, bends and ripples gently in the lake in synchrony. Sparse curved star trails slowly travel several degrees around their own upper-left celestial pole. Around the centered fixed mic, the existing translucent cyan-violet silk filaments continuously stream over and under each other, flex and breathe through two clear soft cycles inside the existing control footprint. The ribbons change shape smoothly, not just brightness. Never rotate the whole control. Calm, cinematic northern night. No flicker, no stationary slideshow, no distortion of lettering. Completely silent, no soundtrack, no music, no speech, no sound effects.
```

