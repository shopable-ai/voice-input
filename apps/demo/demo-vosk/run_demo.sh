#!/bin/bash

# Vosk Demo 快速运行脚本
# 自动检查依赖并运行应用

set -e

# 切换到脚本所在目录
cd "$(dirname "$0")"

# 设置动态库路径（macOS）
export DYLD_LIBRARY_PATH=$(pwd)/vosk-osx-0.3.42:$DYLD_LIBRARY_PATH

# 颜色输出
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}        🎤 Vosk 语音识别 Demo 启动器${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

# 检查是否已编译
if [ ! -f "vosk-demo" ]; then
    echo -e "${YELLOW}⚠️  未找到编译后的程序${NC}"
    echo -e "${YELLOW}正在编译...${NC}"
    go build -o vosk-demo
    echo -e "${GREEN}✓ 编译完成${NC}"
    echo ""
fi

# 查找模型目录
MODEL_DIR=""
if [ -d "vosk-model-cn-0.22" ]; then
    MODEL_DIR="vosk-model-cn-0.22"
    echo -e "${GREEN}✓ 找到中文标准模型${NC}"
elif [ -d "vosk-model-small-cn-0.22" ]; then
    MODEL_DIR="vosk-model-small-cn-0.22"
    echo -e "${GREEN}✓ 找到中文小型模型${NC}"
elif [ -d "vosk-model-en-us-0.22" ]; then
    MODEL_DIR="vosk-model-en-us-0.22"
    echo -e "${GREEN}✓ 找到英文模型${NC}"
else
    # 搜索所有vosk-model开头的目录
    for dir in vosk-model-*/ ; do
        if [ -d "$dir" ]; then
            MODEL_DIR="${dir%/}"
            echo -e "${GREEN}✓ 找到模型: $MODEL_DIR${NC}"
            break
        fi
    done
fi

# 如果没有找到模型，提示下载
if [ -z "$MODEL_DIR" ]; then
    echo -e "${RED}✗ 未找到 Vosk 模型${NC}"
    echo ""
    echo -e "${YELLOW}请先下载模型:${NC}"
    echo -e "  ${BLUE}./download_model.sh cn${NC}        # 中文模型"
    echo -e "  ${BLUE}./download_model.sh cn-small${NC}  # 中文小型模型（更快）"
    echo -e "  ${BLUE}./download_model.sh en${NC}        # 英文模型"
    echo ""
    read -p "是否现在下载中文标准模型? (Y/n) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Nn]$ ]]; then
        ./download_model.sh cn
        MODEL_DIR="vosk-model-cn-0.22"
    else
        echo -e "${YELLOW}已取消，请稍后手动下载模型${NC}"
        exit 1
    fi
fi

# 运行应用
echo ""
echo -e "${GREEN}🚀 启动应用...${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

./vosk-demo "$MODEL_DIR"

