# Vosk Demo Makefile

.PHONY: all build run clean install help download-model

# 默认目标
all: build

# 编译应用
build:
	@echo "🔨 编译 Vosk Demo..."
	@go build -o vosk-demo main.go
	@echo "✅ 编译完成: ./vosk-demo"

# 编译并运行
run: build
	@echo "🚀 运行应用..."
	@./run_demo.sh

# 清理编译文件
clean:
	@echo "🧹 清理编译文件..."
	@rm -f vosk-demo
	@echo "✅ 清理完成"

# 深度清理（包括模型）
clean-all: clean
	@echo "🧹 清理所有文件（包括模型）..."
	@rm -rf vosk-model-*
	@rm -f *.zip
	@echo "✅ 深度清理完成"

# 安装依赖
install:
	@echo "📦 安装依赖..."
	@./setup.sh

# 下载中文模型
download-model:
	@echo "📥 下载中文模型..."
	@./download_model.sh cn

# 下载小型中文模型
download-model-small:
	@echo "📥 下载小型中文模型..."
	@./download_model.sh cn-small

# 下载英文模型
download-model-en:
	@echo "📥 下载英文模型..."
	@./download_model.sh en

# 测试编译
test-build:
	@echo "🧪 测试编译..."
	@go build -o /dev/null main.go
	@echo "✅ 编译测试通过"

# 格式化代码
fmt:
	@echo "💅 格式化代码..."
	@go fmt main.go
	@echo "✅ 格式化完成"

# 代码检查
lint:
	@echo "🔍 检查代码..."
	@go vet main.go
	@echo "✅ 检查完成"

# 更新依赖
deps:
	@echo "📦 更新依赖..."
	@go mod download
	@go mod tidy
	@echo "✅ 依赖更新完成"

# 显示帮助
help:
	@echo "Vosk Demo - 可用命令:"
	@echo ""
	@echo "  make build              - 编译应用"
	@echo "  make run                - 编译并运行应用"
	@echo "  make clean              - 清理编译文件"
	@echo "  make clean-all          - 深度清理（包括模型）"
	@echo "  make install            - 安装系统依赖"
	@echo "  make download-model     - 下载中文标准模型"
	@echo "  make download-model-small - 下载中文小型模型"
	@echo "  make download-model-en  - 下载英文模型"
	@echo "  make test-build         - 测试编译"
	@echo "  make fmt                - 格式化代码"
	@echo "  make lint               - 代码检查"
	@echo "  make deps               - 更新依赖"
	@echo "  make help               - 显示此帮助"
	@echo ""
	@echo "快速开始:"
	@echo "  1. make install         # 安装依赖"
	@echo "  2. make download-model  # 下载模型"
	@echo "  3. make run             # 运行应用"
	@echo ""





