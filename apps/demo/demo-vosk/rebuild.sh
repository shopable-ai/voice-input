#!/bin/bash

# 重新编译 Vosk Demo（语言切换版本）
# 使用说明：./rebuild.sh

echo "==================================="
echo "  重新编译 Vosk Demo"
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

# 设置 CGO 环境变量（如果需要）
export CGO_ENABLED=1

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
else
    echo ""
    echo "✗ 编译失败！"
    echo ""
    echo "可能的原因："
    echo "  1. 缺少 vosk 库依赖"
    echo "  2. 缺少 portaudio 库"
    echo "  3. CGO 环境问题"
    echo ""
    echo "请检查依赖是否安装："
    echo "  brew install portaudio"
    echo ""
    exit 1
fi





