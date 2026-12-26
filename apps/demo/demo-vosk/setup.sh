#!/bin/bash

# Vosk Demo 一键安装脚本
# 自动检测系统并安装所需依赖

set -e

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}  Vosk 语音识别 Demo 安装工具${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# 检测操作系统
OS="unknown"
if [[ "$OSTYPE" == "linux-gnu"* ]]; then
    OS="linux"
    echo -e "${GREEN}检测到系统: Linux${NC}"
elif [[ "$OSTYPE" == "darwin"* ]]; then
    OS="macos"
    echo -e "${GREEN}检测到系统: macOS${NC}"
elif [[ "$OSTYPE" == "msys" ]] || [[ "$OSTYPE" == "cygwin" ]]; then
    OS="windows"
    echo -e "${GREEN}检测到系统: Windows${NC}"
else
    echo -e "${RED}无法识别的操作系统: $OSTYPE${NC}"
    exit 1
fi

echo ""

# 检查 Go 是否已安装
echo -e "${YELLOW}[1/5] 检查 Go 环境...${NC}"
if command -v go &> /dev/null; then
    GO_VERSION=$(go version | awk '{print $3}')
    echo -e "${GREEN}✓ Go 已安装: $GO_VERSION${NC}"
else
    echo -e "${RED}✗ Go 未安装${NC}"
    echo -e "${YELLOW}请访问 https://golang.org/dl/ 下载并安装 Go 1.21+${NC}"
    exit 1
fi

# 安装系统依赖
echo ""
echo -e "${YELLOW}[2/5] 安装系统依赖...${NC}"

if [ "$OS" == "macos" ]; then
    # macOS
    if ! command -v brew &> /dev/null; then
        echo -e "${RED}✗ Homebrew 未安装${NC}"
        echo -e "${YELLOW}正在安装 Homebrew...${NC}"
        /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    fi
    
    echo -e "${YELLOW}安装 PortAudio...${NC}"
    brew install portaudio || echo -e "${YELLOW}PortAudio 可能已安装${NC}"
    
    echo -e "${YELLOW}安装 Vosk...${NC}"
    brew install vosk || echo -e "${YELLOW}Vosk 可能已安装${NC}"
    
    echo -e "${GREEN}✓ macOS 依赖安装完成${NC}"

elif [ "$OS" == "linux" ]; then
    # Linux
    if command -v apt-get &> /dev/null; then
        # Debian/Ubuntu
        echo -e "${YELLOW}使用 apt-get 安装依赖...${NC}"
        sudo apt-get update
        sudo apt-get install -y portaudio19-dev build-essential
        echo -e "${GREEN}✓ Linux 依赖安装完成${NC}"
    elif command -v yum &> /dev/null; then
        # RedHat/CentOS
        echo -e "${YELLOW}使用 yum 安装依赖...${NC}"
        sudo yum install -y portaudio-devel gcc gcc-c++ make
        echo -e "${GREEN}✓ Linux 依赖安装完成${NC}"
    else
        echo -e "${RED}无法识别的包管理器${NC}"
        echo -e "${YELLOW}请手动安装: portaudio-dev, build-essential${NC}"
    fi

elif [ "$OS" == "windows" ]; then
    # Windows
    echo -e "${YELLOW}Windows 系统请确保已安装:${NC}"
    echo -e "  1. MSYS2 (https://www.msys2.org/)"
    echo -e "  2. 在 MSYS2 中运行:"
    echo -e "     ${BLUE}pacman -S mingw-w64-x86_64-portaudio${NC}"
    echo -e "     ${BLUE}pacman -S mingw-w64-x86_64-gcc${NC}"
    read -p "按回车键继续..."
fi

# 下载 Go 依赖
echo ""
echo -e "${YELLOW}[3/5] 下载 Go 依赖...${NC}"
go mod download
go mod tidy
echo -e "${GREEN}✓ Go 依赖下载完成${NC}"

# 编译应用
echo ""
echo -e "${YELLOW}[4/5] 编译应用...${NC}"
go build -o vosk-demo
echo -e "${GREEN}✓ 编译完成${NC}"

# 下载模型
echo ""
echo -e "${YELLOW}[5/5] 下载语音识别模型...${NC}"
echo -e "请选择要下载的模型:"
echo -e "  1. 中文标准模型 (~250MB, 推荐)"
echo -e "  2. 中文小型模型 (~50MB, 快速但准确率稍低)"
echo -e "  3. 英文标准模型 (~1GB)"
echo -e "  4. 英文小型模型 (~40MB)"
echo -e "  5. 跳过下载，稍后手动下载"
echo ""
read -p "请输入选项 (1-5): " MODEL_CHOICE

case $MODEL_CHOICE in
    1)
        bash download_model.sh cn
        MODEL_DIR="vosk-model-cn-0.22"
        ;;
    2)
        bash download_model.sh cn-small
        MODEL_DIR="vosk-model-small-cn-0.22"
        ;;
    3)
        bash download_model.sh en
        MODEL_DIR="vosk-model-en-us-0.22"
        ;;
    4)
        bash download_model.sh en-small
        MODEL_DIR="vosk-model-small-en-us-0.15"
        ;;
    5)
        echo -e "${YELLOW}跳过模型下载${NC}"
        echo -e "稍后可运行: ${BLUE}./download_model.sh cn${NC}"
        MODEL_DIR=""
        ;;
    *)
        echo -e "${YELLOW}无效选项，跳过模型下载${NC}"
        MODEL_DIR=""
        ;;
esac

# 完成
echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  ✓ 安装完成！${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo -e "编译后的程序: ${GREEN}./vosk-demo${NC}"

if [ -n "$MODEL_DIR" ] && [ -d "$MODEL_DIR" ]; then
    echo -e "模型位置: ${GREEN}$MODEL_DIR${NC}"
    echo ""
    echo -e "运行应用:"
    echo -e "  ${BLUE}./vosk-demo $MODEL_DIR${NC}"
else
    echo ""
    echo -e "下一步:"
    echo -e "  1. 下载模型: ${BLUE}./download_model.sh cn${NC}"
    echo -e "  2. 运行应用: ${BLUE}./vosk-demo vosk-model-cn-0.22${NC}"
fi

echo ""
echo -e "查看帮助:"
echo -e "  ${BLUE}./vosk-demo${NC}"
echo ""
echo -e "更多信息请查看: ${BLUE}README.md${NC}"
echo ""





