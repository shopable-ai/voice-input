#!/bin/bash

# Vosk Demo 英文模型启动脚本
cd "$(dirname "$0")"

# 设置动态库路径
export DYLD_LIBRARY_PATH=$(pwd)/vosk-osx-0.3.42:$DYLD_LIBRARY_PATH

# 优先使用标准模型（高质量），如果不存在则使用小型模型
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





