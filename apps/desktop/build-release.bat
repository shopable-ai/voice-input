@echo off
REM FunASR Demo 发布构建脚本 (Windows)
REM 用于编译和打包跨平台发布版本

setlocal enabledelayedexpansion
cd /d "%~dp0"
set GOWORK=off

set VERSION=%1
if "%VERSION%"=="" set VERSION=v1.0.0

set BUILD_DIR=dist
set PROJECT_NAME=funasr-demo

echo ==========================================
echo FunASR Demo 发布构建脚本
echo 版本: %VERSION%
echo ==========================================
echo.

REM 清理旧的构建目录
echo 清理旧的构建文件...
if exist %BUILD_DIR% rmdir /s /q %BUILD_DIR%
mkdir %BUILD_DIR%

REM 创建各平台目录
mkdir %BUILD_DIR%\windows-amd64
mkdir %BUILD_DIR%\macos-amd64
mkdir %BUILD_DIR%\macos-arm64
mkdir %BUILD_DIR%\linux-amd64

REM 构建标志
set LDFLAGS=-s -w

echo.
echo 开始编译各平台版本...
echo.

REM Windows 64位
echo 📦 构建 Windows 64位...
set GOOS=windows
set GOARCH=amd64
go build -ldflags="%LDFLAGS%" -o %BUILD_DIR%\windows-amd64\%PROJECT_NAME%.exe .
if %ERRORLEVEL% EQU 0 (
    echo ✅ Windows 64位构建成功
) else (
    echo ❌ Windows 64位构建失败
    exit /b 1
)

REM macOS Intel
echo 📦 构建 macOS Intel...
set GOOS=darwin
set GOARCH=amd64
go build -ldflags="%LDFLAGS%" -o %BUILD_DIR%\macos-amd64\%PROJECT_NAME% .
if %ERRORLEVEL% EQU 0 (
    echo ✅ macOS Intel 构建成功
) else (
    echo ❌ macOS Intel 构建失败
    exit /b 1
)

REM macOS Apple Silicon
echo 📦 构建 macOS Apple Silicon...
set GOOS=darwin
set GOARCH=arm64
go build -ldflags="%LDFLAGS%" -o %BUILD_DIR%\macos-arm64\%PROJECT_NAME% .
if %ERRORLEVEL% EQU 0 (
    echo ✅ macOS Apple Silicon 构建成功
) else (
    echo ❌ macOS Apple Silicon 构建失败
    exit /b 1
)

REM Linux 64位
echo 📦 构建 Linux 64位...
set GOOS=linux
set GOARCH=amd64
go build -ldflags="%LDFLAGS%" -o %BUILD_DIR%\linux-amd64\%PROJECT_NAME% .
if %ERRORLEVEL% EQU 0 (
    echo ✅ Linux 64位构建成功
) else (
    echo ❌ Linux 64位构建失败
    exit /b 1
)

echo.
echo 复制资源文件...

REM 复制 Python 服务
for %%p in (windows-amd64 macos-amd64 macos-arm64 linux-amd64) do (
    echo   复制到 %%p...
    mkdir "%BUILD_DIR%\%%p\python-service"
    for %%f in (server.py requirements.txt) do (
        copy /Y "..\..\services\funasr\%%f" "%BUILD_DIR%\%%p\python-service\" || exit /b 1
    )
    for %%f in (index.html voice-popup.html webview-shortcuts.js config.json*.example) do (
        copy /Y "%%f" "%BUILD_DIR%\%%p\" || exit /b 1
    )
    copy /Y README.md %BUILD_DIR%\%%p\README.md
    
    REM 创建 .env.example
    (
        echo # FunASR 服务配置
        echo FUNASR_SERVICE_PORT=8765
        echo FUNASR_MODEL_DIR=./models
        echo.
        echo # API 配置（用于标点符号修复，可选）
        echo AI_API_KEY=
        echo AI_API_BASE_URL=https://api.openai.com/v1
        echo AUTO_FIX_PUNCTUATION=false
        echo.
        echo # 音频配置
        echo AUDIO_SAMPLE_RATE=16000
        echo AUDIO_CHANNELS=1
        echo AUDIO_BUFFER_SIZE=1024
    ) > %BUILD_DIR%\%%p\.env.example
    
    REM 创建启动脚本
    if "%%p"=="windows-amd64" (
        (
            echo @echo off
            echo cd /d "%%~dp0"
            echo echo 启动 FunASR Demo...
            echo echo.
            echo echo 注意：首次运行需要：
            echo echo 1. 安装 Python 3.8+ 和依赖
            echo echo 2. 下载模型文件到 models 目录
            echo echo.
            echo pause
            echo %PROJECT_NAME%.exe
        ) > %BUILD_DIR%\%%p\start.bat
    )
)

echo.
echo ==========================================
echo ✅ 构建完成！
echo ==========================================
echo.
echo 输出目录: %BUILD_DIR%\
echo.
echo 生成的文件:
echo   - %PROJECT_NAME%-%VERSION%-windows-amd64.zip (需要手动压缩)
echo   - %PROJECT_NAME%-%VERSION%-macos-amd64.tar.gz (需要手动压缩)
echo   - %PROJECT_NAME%-%VERSION%-macos-arm64.tar.gz (需要手动压缩)
echo   - %PROJECT_NAME%-%VERSION%-linux-amd64.tar.gz (需要手动压缩)
echo.
echo ⚠️  注意：模型文件需要用户单独下载（文件较大）
echo.
echo 提示：Windows 上可以使用 7-Zip 或 WinRAR 压缩文件
echo.

endlocal




