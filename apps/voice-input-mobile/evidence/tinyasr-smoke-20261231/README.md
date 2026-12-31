# TinyASR 简体中文离线可行性初测（2026-12-31）

结论：推荐先做独立 Android ARM64 流式 PoC，保留语恋现有 ASR。本次仅为 ShopMe M2 Max 的一条合成语音、官方 WebAssembly 本地文件转录；没有真人语音、原生 Android、流式首字或耗电实证，不可直接宣称集成完成。

- 官方 [TinyASR](https://github.com/dkaraush/tinyasr)、[模型卡](https://huggingface.co/TelegramMessenger/TinyASR)、[网页演示](https://dkaraush.github.io/tinyasr/web/)；简中 INT4 gzip 37,248,441B，SHA-256 `5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea`。代码/权重 Apache-2.0，VAD MIT，正式发布仍核第三方许可并保留归属文件。
- 官方 M5 Pro 155×/Fold7 48×是完整上下文二次解码，非首字延迟。模型文件大小非完整SDK/App体积，实际设备RAM未测。
- 本地证据：`speech.wav` 16k 单声道 6.38025s；`smoke-result.json` 含原文、完整转录、时间戳、网络限制、哈希、复现说明；`smoke.mjs` 为原始复现实验脚本，原执行于 ShopMe `/tmp/tinyasr-smoke.GmAm/` 并依赖该处官方下载模型与网页镜像。本目录不复制模型和浏览器运行环境，脚本不能未经检查直接当作自包含运行包；依照记录重建经验证的本地镜像。
- 实际输出语义完整，数字自动规范化，37.6×批量实时倍率，推理约0.17s，冷加载与文件转录约1.177s。无麦克风、无远端音频上传。

下一阶段：保持原采集、手势、传输及回退接口不变，先独立 Android ARM64 JNI/C API 评估许可与ABI，在 Pixel 5 明确设备空闲/授权后测中文真实首字、修正延迟、CER、合成及真人独立样本、连续10min峰值PSS/耗电/热状态、后台恢复、飞行模式；只有可量化体验达到既有语恋服务门槛，才做可选本地模式并防双写。GLM-ASR 可独立作为局域网二次转录参考，不混同轻量手机模型。


## 第二阶段：真实分块流式合成音频（19:17）

官方 WASM worker start→每40ms送16k PCM→stop，加载模型后关闭本地HTTP服务并设离线，全程0网络。两条样本6.380/9.572s，160/240块全回执；首partial369.44/348.77ms，stop→final170.05/230.93ms。普通话完整，中英Python误识别person，临时输出有修订；只在final写一次，不能把临时输出累加。未测真人/手机/内存。ShopMe已安装Rust ARM64 Android target，但NDK尚未找到，未原生编译。流式JSON、脚本与混合样本已保存同目录，源实验路径和官方本地镜像依赖见记录。GPL-3.0第三方JNI仅作设计参考，不直接复制。


## 第三阶段：ShopMe原生及ARM64静态构建（19:23）

官方 GitHub commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`，25份源码/许可证/头文件精确Git blob核对。Mac 原生C ABI构建10.98s，通过实际40ms流式；普通话340/82ms、中英345/111ms（首partial/释放后final）；beam1 Python误为person。Beam4同一合成中英样本359/160ms，终稿React、Python、API正确，临时字幕仍有错误，额外词表未证明增益。峰值RSS最高247MiB，仅Mac进程实证。Android Rust ARM64交叉静态库10.75s，424个ELF64 AArch64对象，6个关键C ABI符号核验；`libtinyasr.a` 28,132,658B SHA256 `8ab9260fb884cd10e4dd8614ba08a7687728eae20587ab2e9195ab2d6ffdb503`，保留本地原件及私有备份，未复制库/模型到空间有限的000。本文同目录已保全原生JSON、C测试harness、汇总脚本及仅源码ZIP（25项），构建/验收原始信息见JSON。NDK/JNI、可运行APK及Pixel5真人/耗电未验；未改实际App。
