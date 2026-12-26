# Vosk Demo 快速开始 🚀

> 3分钟快速运行语音识别应用

## 🎯 一键安装（推荐）

```bash
cd demo/vosk-demo
chmod +x setup.sh
./setup.sh
```

脚本会自动完成：
- ✅ 检查 Go 环境
- ✅ 安装系统依赖（PortAudio、Vosk）
- ✅ 下载 Go 依赖
- ✅ 编译应用
- ✅ 下载语音模型（可选）

## 🔧 手动安装

### 1. 安装依赖

**macOS:**
```bash
brew install portaudio vosk
```

**Ubuntu/Debian:**
```bash
sudo apt-get install portaudio19-dev libvosk-dev
```

**Windows (MSYS2):**
```bash
pacman -S mingw-w64-x86_64-portaudio mingw-w64-x86_64-gcc
```

### 2. 编译应用

```bash
go mod download
go build -o vosk-demo
```

### 3. 下载模型

```bash
chmod +x download_model.sh
./download_model.sh cn    # 中文模型
# 或
./download_model.sh en    # 英文模型
```

### 4. 运行

```bash
./vosk-demo vosk-model-cn-0.22
```

## 📱 使用说明

1. **点击"开始录音"** - 开始语音识别
2. **对着麦克风说话** - 识别结果实时显示
3. **点击"停止录音"** - 停止识别
4. **点击"清空文本"** - 清空显示内容

## 🎓 模型选择

| 模型 | 大小 | 准确率 | 速度 | 用途 |
|------|------|--------|------|------|
| **cn** | ~250MB | ⭐⭐⭐⭐⭐ | 快 | 中文（推荐） |
| **cn-small** | ~50MB | ⭐⭐⭐ | 很快 | 中文（快速）|
| **en** | ~1GB | ⭐⭐⭐⭐⭐ | 中 | 英文（推荐） |
| **en-small** | ~40MB | ⭐⭐⭐ | 很快 | 英文（快速）|

## ⚡ 快速命令

```bash
# 下载中文模型并运行
./download_model.sh cn && ./vosk-demo vosk-model-cn-0.22

# 下载小型模型（快速测试）
./download_model.sh cn-small && ./vosk-demo vosk-model-small-cn-0.22

# 查看帮助
./vosk-demo
```

## 🐛 故障排除

### 问题1: 找不到 PortAudio

```bash
# macOS
brew install portaudio

# Ubuntu
sudo apt-get install portaudio19-dev
```

### 问题2: 编译错误 "CGO not enabled"

```bash
export CGO_ENABLED=1
go build -o vosk-demo
```

### 问题3: 麦克风无权限（macOS）

1. 系统偏好设置 → 安全性与隐私 → 隐私 → 麦克风
2. 允许终端或应用访问麦克风

### 问题4: 识别不到中文

确保使用中文模型：
```bash
./vosk-demo vosk-model-cn-0.22  # ✓ 正确
./vosk-demo vosk-model-en-us-0.22  # ✗ 错误（英文模型）
```

## 💡 小贴士

1. **安静环境** - 在安静环境中识别率更高
2. **清晰发音** - 吐字清晰能提高准确率
3. **合适距离** - 距离麦克风 20-30cm 为佳
4. **调整音量** - 在系统设置中调整麦克风音量
5. **使用标准模型** - 标准模型比小型模型准确率高

## 📚 更多信息

详细文档请查看 [README.md](README.md)

## 🆘 需要帮助？

- [Vosk 官方文档](https://alphacephei.com/vosk/)
- [Vosk GitHub](https://github.com/alphacep/vosk-api)
- [问题反馈](https://github.com/alphacep/vosk-api/issues)





