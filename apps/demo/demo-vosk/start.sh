#!/bin/bash

# Vosk Demo 启动脚本
# 用法: ./start.sh [cn|en]
# 不带参数默认启动中文模型

cd "$(dirname "$0")"

# 设置动态库路径
export DYLD_LIBRARY_PATH=$(pwd)/vosk-osx-0.3.42:$DYLD_LIBRARY_PATH

# 获取语言参数，默认为中文
LANG="${1:-cn}"

if [ "$LANG" = "en" ]; then
    # 英文模型
    if [ -d "vosk-model-en-us-0.22" ]; then
        echo "🎤 使用标准英文模型（高质量）"
        ./vosk-demo vosk-model-en-us-0.22
    elif [ -d "vosk-model-small-en-us-0.15" ]; then
        echo "🎤 使用小型英文模型"
        ./vosk-demo vosk-model-small-en-us-0.15
    else
        echo "❌ 未找到英文模型，请先运行:"
        echo "   ./download_model.sh en        # 标准模型"
        echo "   或"
        echo "   ./download_model.sh en-small  # 小型模型"
        exit 1
    fi
else
    # 中文模型（默认）
    if [ -d "vosk-model-cn-0.22" ]; then
        echo "🎤 使用标准中文模型（高质量）"
        ./vosk-demo vosk-model-cn-0.22
    elif [ -d "vosk-model-small-cn-0.22" ]; then
        echo "🎤 使用小型中文模型"
        ./vosk-demo vosk-model-small-cn-0.22
    else
        echo "❌ 未找到中文模型，请先运行 ./download_model.sh cn"
        exit 1
    fi
fi

