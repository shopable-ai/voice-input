# Vosk 语音识别 PC Demo

这是一个使用 Go 语言开发的 Vosk 语音识别桌面应用程序，支持实时语音识别并将结果显示在文本框中。

## 功能特性

- ✅ 实时语音识别
- ✅ 开始/停止录音按钮
- ✅ 识别结果实时显示在文本框
- ✅ 清空文本功能
- ✅ 跨平台支持（Windows、macOS、Linux）
- ✅ 支持多种语言模型

## 系统要求

### 基础要求
- Go 1.21 或更高版本
- PortAudio 库
- Vosk 语音识别库

### macOS 安装依赖

```bash
# 安装 Homebrew (如果还没有安装)
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# 安装 PortAudio
brew install portaudio

# 安装 Vosk
brew install vosk
```

### Ubuntu/Debian 安装依赖

```bash
sudo apt-get update
sudo apt-get install -y portaudio19-dev libvosk-dev
```

### Windows 安装依赖

1. 下载并安装 [MSYS2](https://www.msys2.org/)
2. 在 MSYS2 终端中运行：

```bash
pacman -S mingw-w64-x86_64-portaudio
pacman -S mingw-w64-x86_64-gcc
```

## 快速开始

### 1. 下载 Vosk 模型

首先需要下载语音识别模型：

**中文模型**（推荐用于中文识别）：
```bash
cd demo/vosk-demo
wget https://alphacephei.com/vosk/models/vosk-model-cn-0.22.zip
unzip vosk-model-cn-0.22.zip
```

**英文模型**：
```bash
wget https://alphacephei.com/vosk/models/vosk-model-en-us-0.22.zip
unzip vosk-model-en-us-0.22.zip
```

**更多模型**：访问 [Vosk Models](https://alphacephei.com/vosk/models) 下载其他语言模型

### 2. 安装 Go 依赖

```bash
cd demo/vosk-demo
go mod download
go mod tidy
```

### 3. 编译应用

```bash
go build -o vosk-demo
```

### 4. 运行应用

```bash
# macOS/Linux
./vosk-demo ./vosk-model-cn-0.22

# Windows
vosk-demo.exe vosk-model-cn-0.22
```

## 使用说明

1. **启动应用**：运行编译后的可执行文件，并指定模型路径
2. **开始录音**：点击"开始录音"按钮开始语音识别
3. **说话**：对着麦克风说话，识别结果会实时显示在文本框中
4. **停止录音**：点击"停止录音"按钮停止识别
5. **清空文本**：点击"清空文本"按钮清空文本框内容

## 项目结构

```
vosk-demo/
├── main.go           # 主程序文件
├── go.mod           # Go 模块定义
├── README.md        # 说明文档
└── vosk-model-*/    # Vosk 模型目录（需自行下载）
```

## 技术栈

- **GUI 框架**: [Fyne](https://fyne.io/) - 跨平台 Go GUI 工具包
- **音频录制**: [PortAudio Go](https://github.com/gordonklaus/portaudio) - 跨平台音频 I/O 库
- **语音识别**: [Vosk API](https://alphacephei.com/vosk/) - 离线语音识别工具包

## 常见问题

### Q: 运行时提示找不到 PortAudio 库

**A**: 请确保已安装 PortAudio 库：
- macOS: `brew install portaudio`
- Ubuntu: `sudo apt-get install portaudio19-dev`
- Windows: 在 MSYS2 中安装 `mingw-w64-x86_64-portaudio`

### Q: 运行时提示找不到 Vosk 库

**A**: 请确保已安装 Vosk 库：
- macOS: `brew install vosk`
- Ubuntu: `sudo apt-get install libvosk-dev`
- Windows: 需要手动下载并配置 Vosk 库

### Q: 无法识别中文

**A**: 请确保使用中文模型（vosk-model-cn-*）。如果还是无法识别，可以尝试：
1. 检查麦克风是否正常工作
2. 确保模型路径正确
3. 尝试更清晰地说话

### Q: 识别准确率不高

**A**: 可以尝试：
1. 使用更大、更准确的模型（但会占用更多内存）
2. 确保录音环境安静
3. 调整麦克风音量
4. 说话时吐字清晰

### Q: 编译错误

**A**: 常见解决方法：
1. 确保 Go 版本 >= 1.21
2. 运行 `go mod tidy` 更新依赖
3. 确保已安装所有系统依赖库
4. 在 macOS 上，可能需要设置 CGO_ENABLED=1

## 高级配置

### 调整采样率

在 `main.go` 中修改常量：

```go
const (
    sampleRate = 16000  // 可改为 8000, 16000, 44100 等
    channels   = 1      // 单声道
    bufferSize = 4000   // 缓冲区大小
)
```

### 使用小型模型（节省内存）

小型模型识别速度更快，但准确率稍低：

```bash
# 下载小型中文模型
wget https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip
unzip vosk-model-small-cn-0.22.zip
./vosk-demo ./vosk-model-small-cn-0.22
```

## 性能优化

- **内存占用**: 小型模型 ~50MB，标准模型 ~250MB，大型模型 ~1GB+
- **CPU 使用**: 实时识别约占用 5-20% CPU（取决于模型大小）
- **延迟**: 部分识别延迟约 100-300ms，最终识别约 1-2 秒

## 许可证

本项目基于 MIT 许可证开源。

Vosk 语音识别引擎基于 Apache License 2.0。

## 相关链接

- [Vosk 官网](https://alphacephei.com/vosk/)
- [Vosk 模型下载](https://alphacephei.com/vosk/models)
- [Fyne 文档](https://developer.fyne.io/)
- [PortAudio 文档](http://www.portaudio.com/)

## 支持

如果遇到问题，请：
1. 查看上面的常见问题
2. 检查 Vosk 官方文档
3. 提交 Issue 到项目仓库





