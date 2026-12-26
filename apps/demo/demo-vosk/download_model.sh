#!/bin/bash

# Vosk 模型下载脚本
# 用法: ./download_model.sh [语言代码]
# 支持的语言: cn (中文), en (英文), ja (日语), es (西班牙语) 等

set -e

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# 默认下载中文模型
LANG="${1:-cn}"

# 模型URL映射
declare -A MODELS
MODELS[cn]="https://alphacephei.com/vosk/models/vosk-model-cn-0.22.zip"
MODELS[cn-small]="https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip"
MODELS[en]="https://alphacephei.com/vosk/models/vosk-model-en-us-0.22.zip"
MODELS[en-small]="https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip"
MODELS[ja]="https://alphacephei.com/vosk/models/vosk-model-ja-0.22.zip"
MODELS[es]="https://alphacephei.com/vosk/models/vosk-model-es-0.42.zip"
MODELS[de]="https://alphacephei.com/vosk/models/vosk-model-de-0.21.zip"
MODELS[fr]="https://alphacephei.com/vosk/models/vosk-model-fr-0.22.zip"

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  Vosk 模型下载工具${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""

# 检查语言是否支持
if [ -z "${MODELS[$LANG]}" ]; then
    echo -e "${RED}错误: 不支持的语言代码 '$LANG'${NC}"
    echo ""
    echo "支持的语言代码:"
    echo "  cn        - 中文 (标准模型, ~250MB)"
    echo "  cn-small  - 中文 (小型模型, ~50MB)"
    echo "  en        - 英文 (标准模型)"
    echo "  en-small  - 英文 (小型模型)"
    echo "  ja        - 日语"
    echo "  es        - 西班牙语"
    echo "  de        - 德语"
    echo "  fr        - 法语"
    echo ""
    echo "用法: $0 [语言代码]"
    echo "示例: $0 cn"
    exit 1
fi

MODEL_URL="${MODELS[$LANG]}"
MODEL_FILE=$(basename "$MODEL_URL")
MODEL_DIR="${MODEL_FILE%.zip}"

echo -e "${YELLOW}准备下载模型: $LANG${NC}"
echo -e "URL: $MODEL_URL"
echo -e "文件: $MODEL_FILE"
echo ""

# 检查模型是否已存在
if [ -d "$MODEL_DIR" ]; then
    echo -e "${YELLOW}警告: 模型目录已存在: $MODEL_DIR${NC}"
    read -p "是否要重新下载? (y/N) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo -e "${GREEN}使用现有模型${NC}"
        exit 0
    fi
    rm -rf "$MODEL_DIR"
fi

# 检查 zip 文件是否已存在
if [ -f "$MODEL_FILE" ]; then
    echo -e "${YELLOW}发现已下载的压缩文件${NC}"
    read -p "是否跳过下载直接解压? (Y/n) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Nn]$ ]]; then
        echo -e "${GREEN}跳过下载，直接解压...${NC}"
    else
        rm -f "$MODEL_FILE"
        echo -e "${YELLOW}下载模型 (这可能需要几分钟)...${NC}"
        if command -v wget &> /dev/null; then
            wget --progress=bar:force "$MODEL_URL"
        elif command -v curl &> /dev/null; then
            curl -L -o "$MODEL_FILE" --progress-bar "$MODEL_URL"
        else
            echo -e "${RED}错误: 请安装 wget 或 curl${NC}"
            exit 1
        fi
    fi
else
    echo -e "${YELLOW}下载模型 (这可能需要几分钟)...${NC}"
    if command -v wget &> /dev/null; then
        wget --progress=bar:force "$MODEL_URL"
    elif command -v curl &> /dev/null; then
        curl -L -o "$MODEL_FILE" --progress-bar "$MODEL_URL"
    else
        echo -e "${RED}错误: 请安装 wget 或 curl${NC}"
        exit 1
    fi
fi

# 解压模型
echo ""
echo -e "${YELLOW}解压模型...${NC}"
unzip -q "$MODEL_FILE"

# 删除压缩文件
read -p "是否删除压缩文件以节省空间? (Y/n) " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Nn]$ ]]; then
    rm -f "$MODEL_FILE"
    echo -e "${GREEN}已删除压缩文件${NC}"
fi

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  ✓ 模型下载完成！${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo -e "模型位置: ${GREEN}$MODEL_DIR${NC}"
echo ""
echo -e "运行应用:"
echo -e "  ${YELLOW}./vosk-demo $MODEL_DIR${NC}"
echo ""
echo -e "或者先编译:"
echo -e "  ${YELLOW}go build -o vosk-demo${NC}"
echo -e "  ${YELLOW}./vosk-demo $MODEL_DIR${NC}"
echo ""





