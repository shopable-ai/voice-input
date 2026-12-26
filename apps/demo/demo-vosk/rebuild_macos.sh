#!/bin/bash

# 重新编译 Vosk Demo（语言切换版本）- macOS 版本
# 使用说明：./rebuild_macos.sh

echo "==================================="
echo "  重新编译 Vosk Demo (macOS)"
echo "==================================="
echo ""

# 进入项目目录
cd "$(dirname "$0")"

# 检查模型
echo "检查模型..."
if [ ! -d "vosk-model-cn-0.22" ] && [ ! -d "vosk-model-small-cn-0.22" ]; then
    echo "警告: 未找到中文模型"
fi

if [ ! -d "vosk-model-en-us-0.22" ] && [ ! -d "vosk-model-small-en-us-0.15" ]; then
    echo "警告: 未找到英文模型"
fi

# 检查 vosk 库
echo ""
echo "检查 Vosk 库..."
if [ -d "vosk-osx-0.3.42" ]; then
    echo "✓ 找到 Vosk 库: vosk-osx-0.3.42"
    VOSK_DIR="$(pwd)/vosk-osx-0.3.42"
    
    # 设置 CGO 环境变量
    export CGO_ENABLED=1
    export CGO_CFLAGS="-I${VOSK_DIR}"
    export CGO_LDFLAGS="-L${VOSK_DIR} -lvosk -Wl,-rpath,${VOSK_DIR}"
    export DYLD_LIBRARY_PATH="${VOSK_DIR}:${DYLD_LIBRARY_PATH}"
    
    echo "✓ CGO 环境已配置"
    echo "  VOSK_DIR: ${VOSK_DIR}"
else
    echo "✗ 未找到 Vosk 库目录: vosk-osx-0.3.42"
    echo ""
    echo "请确保已解压 vosk-osx-0.3.42.zip"
    exit 1
fi

# 清理旧的编译文件
echo ""
echo "清理旧文件..."
rm -f vosk-demo

# 编译
echo ""
echo "正在编译..."
go build -o vosk-demo main.go

if [ $? -eq 0 ]; then
    echo ""
    echo "✓ 编译成功！"
    echo ""
    echo "运行方式："
    echo "  ./vosk-demo vosk-model-cn-0.22"
    echo ""
    echo "新功能："
    echo "  • 语言切换按钮（中文 ↔ English）"
    echo "  • 避免音译问题"
    echo "  • 更高准确度"
    echo ""
    echo "注意："
    echo "  运行时需要保持在当前目录，因为需要访问 vosk-osx-0.3.42 库"
    echo ""
else
    echo ""
    echo "✗ 编译失败！"
    echo ""
    echo "可能的原因："
    echo "  1. 缺少 portaudio 库"
    echo "  2. CGO 环境问题"
    echo ""
    echo "请尝试安装 portaudio："
    echo "  brew install portaudio"
    echo ""
    exit 1
fi





