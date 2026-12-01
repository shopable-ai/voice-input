#!/bin/bash

# 语音快捷键助手 - macOS 编译脚本

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$SCRIPT_DIR/AiPromptHelper"
BUILD_DIR="$SCRIPT_DIR/build"
APP_NAME="AiPromptHelper"
APP_BUNDLE="$BUILD_DIR/$APP_NAME.app"

echo "=== 编译语音快捷键助手 ==="
echo ""

# 检查 Xcode 命令行工具
if ! command -v swiftc &> /dev/null; then
    echo "❌ 错误: 未找到 swiftc"
    echo "请安装 Xcode 命令行工具: xcode-select --install"
    exit 1
fi

# 创建构建目录
mkdir -p "$BUILD_DIR"
mkdir -p "$APP_BUNDLE/Contents/MacOS"
mkdir -p "$APP_BUNDLE/Contents/Resources"

echo "📦 编译 Swift 代码..."

# 编译 Swift 代码
swiftc \
    -o "$APP_BUNDLE/Contents/MacOS/$APP_NAME" \
    -O \
    -whole-module-optimization \
    -target arm64-apple-macos11.0 \
    -sdk $(xcrun --show-sdk-path) \
    -framework Cocoa \
    -framework Foundation \
    "$PROJECT_DIR/main.swift"

# 复制 Info.plist
cp "$PROJECT_DIR/Info.plist" "$APP_BUNDLE/Contents/"

# 创建 PkgInfo
echo -n "APPL????" > "$APP_BUNDLE/Contents/PkgInfo"

echo ""
echo "✅ 编译完成!"
echo ""
echo "应用位置: $APP_BUNDLE"
echo ""
echo "使用方法:"
echo "  1. 运行主程序: cd ../.. && ./funasr-demo --hotkey"
echo "  2. 双击打开: $APP_BUNDLE"
echo "  3. 首次运行需要授予辅助功能权限"
echo ""

# 询问是否立即打开
read -p "是否立即打开应用? (y/n) " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    open "$APP_BUNDLE"
fi


