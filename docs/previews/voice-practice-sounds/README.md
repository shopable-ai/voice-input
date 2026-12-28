# 语链 · 语练（发音练习）

[打开交互页](../../../apps/prototype-preview/voice-practice-sounds/index.html) · [需求与技术路径](../../voice-input-pronunciation-prd.zh-CN.md) · [网页实测及原图](evidence/README.md) · [竞品研究](../../research/voice-input/iflytek-pronunciation/README.md)

保留当前目录结构，在浏览器中打开 index.html。无需登录、联网、配对或授权给第三方。浏览器如限制本地文件开麦，可在此目录运行 `python3 -m http.server 8765 --bind 127.0.0.1`，再访问本机 8765 端口。听题和查看示范无需麦克风。

1. 先点「三」「山」旁的喇叭，点「播放题音」，听完再选。没听清可重播，目录勾号表示答过，答错也能继续。
2. 进「开口练习」。选跟读听「山上有三棵树」，或选造句。允许录音才会收音。录完第一遍点回放，再录一遍比较。同组两种练法的声音和自评分开保存到本页。换组回来还能听。切到后台取消正在录的这一遍。
3. 选一项自评，打开「陪练卡」，在家长与老师之间切换。同一设备一起看当前组摘要，关闭能回到原页面。浏览器没有家长账号、远程权限或发作业功能。
4. 切英语，试试 ship 和 sheep。可删一遍、清空全部或刷新退出。没有持久存储、语音识别、自动纠音或发到电脑的操作。

## 示范音来源

自拟文本见 [practice.js](../../../apps/prototype-preview/voice-practice-sounds/practice.js)。audio 目录中每组 0、1 是两个选项，2 是例句。中文每个选项用「请读 × 这个字」，英语选项单读。示范和题目共用录音，适用于操作验证，无法验证跨说话人的学习效果。

本地用 sherpa-onnx 2.0.4 和 [MeloTTS](https://github.com/myshell-ai/MeloTTS) 的 vits-melo-tts-zh_en、[VITS](https://github.com/jaywalnut310/vits) 的 vits-ljs 合成。模型取自 [sherpa-onnx 语音合成模型](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models)。中文题音、英文题音、例句语速参数依次为 0.70、0.89、0.93。单声道音频调整峰值后以 FFmpeg 输出 24 kHz、16 位 PCM WAV。页面只包含合成语音，运行无需模型或新增依赖。正式教学前需另核音源使用范围，并由教师复听。
