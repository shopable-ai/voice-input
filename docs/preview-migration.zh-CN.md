# 交互预览与设计图迁移记录

[预览首页](../apps/prototype-preview/index.html) · [设计图目录](../apps/preview-image/index.html) · [规格与验收](README.md)

## 第二批共用入口

| 内容 | 新入口 | 原位置与依赖 |
| --- | --- | --- |
| 指向选机 | [听错了怎么办](../apps/prototype-preview/pointing-setup/hearing.html) · [录音中改方向](../apps/prototype-preview/pointing-setup/in-recording.html) | 原来的 docs/previews/pointing-setup/ 保留入口。录音中改方向会带上参数及锚点跳转到新版。 |
| 口语练习 | [短练习](../apps/prototype-preview/voice-practice/index.html) · [长练习](../apps/prototype-preview/voice-practice-long/index.html) · [听力](../apps/prototype-preview/voice-practice-listen/index.html) · [跟读](../apps/prototype-preview/voice-practice-listen/study.html) · [发音](../apps/prototype-preview/voice-practice-sounds/index.html) | 原路径保留链接。沿用原有 FLAC、WAV 和手机端图标。 |
| 云海动画 | [现版](../apps/prototype-preview/cloudsea/index.html) · [初版](../apps/prototype-preview/cloudsea/v1/index.html) · [锁屏演示](../apps/prototype-preview/cloudsea/lockscreen.html) | 三段 M4A 仍由原目录提供，动画通过相对链接取用。 |
| 图稿与图层 | [图稿目录](../apps/preview-image/index.html) · [版本说明](voice-input-visual-design/2026-12-02/README.md) | 24 个原路径对应 22 个迁入文件及 2 张已有同哈希图片。保留旧路径和原始校验清单。 |

首批整理提交为 `9dbe523d`。上述 10 个页面、配套脚本样式和 24 个图片路径均来自该提交。保留 27 个音频路径的引用，未另存音频。原稿仅调整路径，历史验收、录屏和规范仍随文档保存。完整检出时需保留相对符号链接。请从仓库内打开页面，单独复制 HTML 可能缺图或缺声。

### 核对与恢复

在仓库根目录执行下面的命令，检查原始 14 份图稿的 SHA-256。

```sh
(cd docs/voice-input-visual-design/2026-12-02 && shasum -a 256 -c SHA256SUMS)
```

本批候选分支的离屏 Chrome 已打开上述 10 页及预览首页、三版对照和设计图目录。回看旧版时，在独立工作树检出 `9dbe523d`。需要撤销入库的迁移时，在独立分支对本次迁移提交执行 `git revert`，先检查后续编辑和冲突，保留所有本地资料。
