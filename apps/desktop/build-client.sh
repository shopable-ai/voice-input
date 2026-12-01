#!/bin/bash

# 客户端编译脚本
# 用于编译轻量级客户端程序，用于连接远程服务器

set -e
cd -- "$(dirname -- "$0")"
export GOWORK=off

VERSION="${1:-v1.0.0}"
BUILD_DIR="dist-client"
PROJECT_NAME="funasr-demo"

echo "=========================================="
echo "FunASR 客户端编译脚本"
echo "版本: ${VERSION}"
echo "=========================================="
echo ""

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
LDFLAGS="-s -w"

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

# 为每个平台复制资源文件
for platform in windows-amd64 macos-amd64 macos-arm64 linux-amd64; do
    echo "  复制到 ${platform}..."
    
    # 复制 HTML 界面
    cp index.html voice-popup.html webview-shortcuts.js "${BUILD_DIR}/${platform}/"
    
    # 复制配置文件示例
    cp config.json.example ${BUILD_DIR}/${platform}/config.json.example
    cp config.json.remote.example ${BUILD_DIR}/${platform}/config.json.remote.example
    
    cp config.json.websocket-remote.example "${BUILD_DIR}/${platform}/"

    # 创建快速配置指南
    cat > ${BUILD_DIR}/${platform}/配置说明.txt << 'EOF'
# FunASR 客户端配置说明

## 快速开始

### 1. 创建配置文件

复制配置文件示例：
- config.json.example（本地服务模式）
- config.json.remote.example（远程服务模式）

### 2. 编辑配置文件

编辑 config.json，设置服务器地址：

{
  "funasr_service_url": "http://服务器IP:8765",
  "use_remote_service": true
}

### 3. 启动程序

Windows: 双击 funasr-demo.exe
macOS/Linux: ./funasr-demo

## 详细文档

查看 README.md 获取更多信息。
EOF

    # 创建 README
    cat > ${BUILD_DIR}/${platform}/README.md << 'EOF'
# FunASR 客户端

这是 FunASR 语音识别的轻量级客户端程序，可以连接到远程服务器进行语音识别。

## 系统要求

- Windows 10+, macOS 10.14+, 或 Linux (Ubuntu 18.04+)
- 不需要安装 Python 或模型文件（服务器端提供）

## 快速开始

### 1. 配置服务器地址

创建 `config.json` 文件：

```json
{
  "funasr_service_url": "http://服务器IP:8765",
  "use_remote_service": true
}
```

替换 `服务器IP` 为实际的服务器地址。

### 2. 启动程序

**Windows**:
```bash
funasr-demo.exe
```

**macOS/Linux**:
```bash
chmod +x funasr-demo
./funasr-demo
```

## 配置说明

### 使用远程服务（推荐）

```json
{
  "funasr_service_url": "http://asr.example.com:8765",
  "use_remote_service": true
}
```

### 使用本地服务

```json
{
  "funasr_port": 8765,
  "use_remote_service": false,
  "model_dir": "./models"
}
```

注意：本地服务模式需要安装 Python 和模型文件。

## 配置文件位置

程序会按以下顺序查找配置文件：

1. 环境变量 `CONFIG_FILE` 指定的路径
2. 当前目录的 `config.json`
3. 可执行文件目录的 `config.json`

## 常见问题

### Q: 无法连接到服务器？

1. 检查服务器是否正在运行
2. 检查配置文件中的服务器地址是否正确
3. 检查网络连接和防火墙设置

### Q: 需要安装 Python 吗？

不需要！客户端只需要可执行文件即可。Python 和模型只需在服务器端安装。

### Q: 如何切换服务器？

只需修改 `config.json` 中的 `funasr_service_url` 并重启程序。

## 更多信息

- WebSocket: `config.json.websocket-remote.example`
EOF

    # 创建启动脚本
    if [[ "$platform" == *"windows"* ]]; then
        cat > ${BUILD_DIR}/${platform}/启动.bat << 'EOF'
@echo off
cd /d "%~dp0"
chcp 65001 >nul
echo ==========================================
echo FunASR 客户端
echo ==========================================
echo.
echo 首次使用请：
echo 1. 创建 config.json 配置文件
echo 2. 设置服务器地址
echo.
echo 配置文件示例：config.json.remote.example
echo.
pause
funasr-demo.exe
EOF
    else
        cat > ${BUILD_DIR}/${platform}/启动.sh << 'EOF'
#!/bin/bash
cd -- "$(dirname -- "$0")"
echo "=========================================="
echo "FunASR 客户端"
echo "=========================================="
echo ""
echo "首次使用请："
echo "1. 创建 config.json 配置文件"
echo "2. 设置服务器地址"
echo ""
echo "配置文件示例：config.json.remote.example"
echo ""
read -p "按回车键继续..."
exec ./funasr-demo "$@"
EOF
        chmod +x ${BUILD_DIR}/${platform}/启动.sh
    fi
done

echo ""
echo "创建压缩包..."

cd ${BUILD_DIR}

# Windows
echo "  压缩 Windows 版本..."
zip -r ${PROJECT_NAME}-client-${VERSION}-windows-amd64.zip windows-amd64/ > /dev/null 2>&1 || zip -r ${PROJECT_NAME}-client-${VERSION}-windows-amd64.zip windows-amd64/

# macOS Intel
echo "  压缩 macOS Intel 版本..."
tar -czf ${PROJECT_NAME}-client-${VERSION}-macos-amd64.tar.gz macos-amd64/ > /dev/null 2>&1

# macOS Apple Silicon
echo "  压缩 macOS Apple Silicon 版本..."
tar -czf ${PROJECT_NAME}-client-${VERSION}-macos-arm64.tar.gz macos-arm64/ > /dev/null 2>&1

# Linux
echo "  压缩 Linux 版本..."
tar -czf ${PROJECT_NAME}-client-${VERSION}-linux-amd64.tar.gz linux-amd64/ > /dev/null 2>&1

cd ..

echo ""
echo "=========================================="
echo "✅ 客户端编译完成！"
echo "=========================================="
echo ""
echo "输出目录: ${BUILD_DIR}/"
echo ""
echo "生成的文件:"
echo "  - ${PROJECT_NAME}-client-${VERSION}-windows-amd64.zip"
echo "  - ${PROJECT_NAME}-client-${VERSION}-macos-amd64.tar.gz"
echo "  - ${PROJECT_NAME}-client-${VERSION}-macos-arm64.tar.gz"
echo "  - ${PROJECT_NAME}-client-${VERSION}-linux-amd64.tar.gz"
echo ""
echo "每个压缩包包含:"
echo "  - 可执行文件（约 20-30MB）"
echo "  - 配置文件示例"
echo "  - 使用说明"
echo "  - HTML 界面文件"
echo ""
echo "📝 注意：客户端只需可执行文件和配置文件，无需 Python 和模型！"
echo ""





