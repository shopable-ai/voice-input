#!/bin/bash

# FunASR Demo 发布构建脚本
# 用于编译和打包跨平台发布版本

set -e
cd -- "$(dirname -- "$0")"
export GOWORK=off

VERSION="${1:-v1.0.0}"
BUILD_DIR="dist"
PROJECT_NAME="funasr-demo"

echo "=========================================="
echo "FunASR Demo 发布构建脚本"
echo "版本: ${VERSION}"
echo "=========================================="

# 清理旧的构建目录
echo "清理旧的构建文件..."
rm -rf ${BUILD_DIR}
mkdir -p ${BUILD_DIR}

# 创建各平台目录
mkdir -p ${BUILD_DIR}/windows-amd64
mkdir -p ${BUILD_DIR}/macos-amd64
mkdir -p ${BUILD_DIR}/macos-arm64
mkdir -p ${BUILD_DIR}/linux-amd64

# 构建标志
LDFLAGS="-s -w -X main.version=${VERSION}"

echo ""
echo "开始编译各平台版本..."
echo ""

# Windows 64位
echo "📦 构建 Windows 64位..."
GOOS=windows GOARCH=amd64 go build -ldflags="${LDFLAGS}" -o ${BUILD_DIR}/windows-amd64/${PROJECT_NAME}.exe .
if [ $? -eq 0 ]; then
    echo "✅ Windows 64位构建成功"
else
    echo "❌ Windows 64位构建失败"
    exit 1
fi

# macOS Intel
echo "📦 构建 macOS Intel..."
GOOS=darwin GOARCH=amd64 go build -ldflags="${LDFLAGS}" -o ${BUILD_DIR}/macos-amd64/${PROJECT_NAME} .
if [ $? -eq 0 ]; then
    echo "✅ macOS Intel 构建成功"
else
    echo "❌ macOS Intel 构建失败"
    exit 1
fi

# macOS Apple Silicon
echo "📦 构建 macOS Apple Silicon..."
GOOS=darwin GOARCH=arm64 go build -ldflags="${LDFLAGS}" -o ${BUILD_DIR}/macos-arm64/${PROJECT_NAME} .
if [ $? -eq 0 ]; then
    echo "✅ macOS Apple Silicon 构建成功"
else
    echo "❌ macOS Apple Silicon 构建失败"
    exit 1
fi

# Linux 64位
echo "📦 构建 Linux 64位..."
GOOS=linux GOARCH=amd64 go build -ldflags="${LDFLAGS}" -o ${BUILD_DIR}/linux-amd64/${PROJECT_NAME} .
if [ $? -eq 0 ]; then
    echo "✅ Linux 64位构建成功"
else
    echo "❌ Linux 64位构建失败"
    exit 1
fi

echo ""
echo "复制资源文件..."

# 复制 Python 服务
for platform in windows-amd64 macos-amd64 macos-arm64 linux-amd64; do
    echo "  复制到 ${platform}..."
    mkdir -p "${BUILD_DIR}/${platform}/python-service"
    cp ../../services/funasr/{server.py,requirements.txt} "${BUILD_DIR}/${platform}/python-service/"
    cp index.html voice-popup.html webview-shortcuts.js config.json*.example "${BUILD_DIR}/${platform}/"
    
    # 复制 README
    cp README.md ${BUILD_DIR}/${platform}/README.md
    
    # 创建 .env.example
    cat > ${BUILD_DIR}/${platform}/.env.example << 'EOF'
# FunASR 服务配置
FUNASR_SERVICE_PORT=8765
FUNASR_MODEL_DIR=./models

# API 配置（用于标点符号修复，可选）
AI_API_KEY=
AI_API_BASE_URL=https://api.openai.com/v1
AUTO_FIX_PUNCTUATION=false

# 音频配置
AUDIO_SAMPLE_RATE=16000
AUDIO_CHANNELS=1
AUDIO_BUFFER_SIZE=1024
EOF

    # 创建启动脚本
    if [[ "$platform" == *"windows"* ]]; then
        cat > ${BUILD_DIR}/${platform}/start.bat << 'EOF'
@echo off
cd /d "%~dp0"
echo 启动 FunASR Demo...
echo.
echo 注意：首次运行需要：
echo 1. 安装 Python 3.8+ 和依赖
echo 2. 下载模型文件到 models 目录
echo.
pause
funasr-demo.exe
EOF
    else
        cat > ${BUILD_DIR}/${platform}/start.sh << 'EOF'
#!/bin/bash
cd -- "$(dirname -- "$0")"
echo "启动 FunASR Demo..."
echo ""
echo "注意：首次运行需要："
echo "1. 安装 Python 3.8+ 和依赖"
echo "2. 下载模型文件到 models 目录"
echo ""
exec ./funasr-demo "$@"
EOF
        chmod +x ${BUILD_DIR}/${platform}/start.sh
    fi
done

echo ""
echo "创建安装说明..."

# 创建安装说明文件
cat > ${BUILD_DIR}/INSTALL.md << 'EOF'
# FunASR Demo 安装说明

## 系统要求

- **操作系统**: Windows 10+, macOS 10.14+, 或 Linux (Ubuntu 18.04+)
- **Python**: 3.8 或更高版本
- **PortAudio**: 音频库（用于录音）

## 安装步骤

### 1. 安装 Python 依赖

```bash
cd python-service
pip install -r requirements.txt
```

### 2. 下载模型文件

创建 `models` 目录并下载模型：

**中文模型**（必需）:
- 从 ModelScope 下载: https://modelscope.cn/models/damo/speech_paraformer-large_asr_nat-zh-cn-16k-common-vocab8404-pytorch
- 解压到 `models/zh-cn/` 目录

**英文模型**（可选）:
- 从 ModelScope 下载: https://modelscope.cn/models/damo/speech_paraformer-large_asr_nat-en-16k-common-vocab10020-pytorch
- 解压到 `models/en-us/` 目录

### 3. 配置环境变量（可选）

复制 `.env.example` 为 `.env` 并编辑：

```bash
cp .env.example .env
```

### 4. 运行程序

**Windows**:
```bash
start.bat
# 或直接双击 funasr-demo.exe
```

**macOS/Linux**:
```bash
./start.sh
# 或直接运行
./funasr-demo
```

## 常见问题

### Q: 提示"无法找到 Python"
- 确保已安装 Python 3.8+，并且 `python3` 或 `python` 命令在 PATH 中

### Q: 提示"Python 脚本不存在"
- 确保 `python-service/server.py` 文件存在

### Q: 模型加载失败
- 检查模型文件是否完整下载
- 确认模型目录路径正确（`models/zh-cn/...` 或 `models/en-us/...`）

### Q: 无法录音
- 检查麦克风权限
- 确保已安装 PortAudio 库

## 技术支持

如有问题，请查看 README.md 或提交 Issue。
EOF

echo ""
echo "创建压缩包..."

cd ${BUILD_DIR}

# Windows
echo "  压缩 Windows 版本..."
zip -r ${PROJECT_NAME}-${VERSION}-windows-amd64.zip windows-amd64/ > /dev/null 2>&1

# macOS Intel
echo "  压缩 macOS Intel 版本..."
tar -czf ${PROJECT_NAME}-${VERSION}-macos-amd64.tar.gz macos-amd64/ > /dev/null 2>&1

# macOS Apple Silicon
echo "  压缩 macOS Apple Silicon 版本..."
tar -czf ${PROJECT_NAME}-${VERSION}-macos-arm64.tar.gz macos-arm64/ > /dev/null 2>&1

# Linux
echo "  压缩 Linux 版本..."
tar -czf ${PROJECT_NAME}-${VERSION}-linux-amd64.tar.gz linux-amd64/ > /dev/null 2>&1

cd ..

echo ""
echo "=========================================="
echo "✅ 构建完成！"
echo "=========================================="
echo ""
echo "输出目录: ${BUILD_DIR}/"
echo ""
echo "生成的文件:"
echo "  - ${PROJECT_NAME}-${VERSION}-windows-amd64.zip"
echo "  - ${PROJECT_NAME}-${VERSION}-macos-amd64.tar.gz"
echo "  - ${PROJECT_NAME}-${VERSION}-macos-arm64.tar.gz"
echo "  - ${PROJECT_NAME}-${VERSION}-linux-amd64.tar.gz"
echo ""
echo "每个压缩包包含:"
echo "  - 可执行文件"
echo "  - Python 服务代码"
echo "  - 启动脚本"
echo "  - 配置文件示例"
echo "  - README 文档"
echo ""
echo "⚠️  注意：模型文件需要用户单独下载（文件较大）"
echo ""




