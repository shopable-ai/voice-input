@echo off
REM FunASR Demo Windows 编译脚本
REM 在 Windows 上直接运行此脚本进行编译

setlocal enabledelayedexpansion
cd /d "%~dp0"
set GOWORK=off

echo ==========================================
echo FunASR Demo Windows 编译脚本
echo ==========================================
echo.

REM 检查 Go 是否安装
go version >nul 2>&1
if errorlevel 1 (
    echo ❌ 错误: 未找到 Go，请先安装 Go 1.21+
    echo.
    echo 下载地址: https://golang.org/dl/
    pause
    exit /b 1
)

echo ✅ Go 已安装
go version
echo.

REM 检查 CGO 支持
echo 检查 CGO 配置...
if "%CGO_ENABLED%"=="" (
    echo 设置 CGO_ENABLED=1
    set CGO_ENABLED=1
)

REM 检查 GCC
gcc --version >nul 2>&1
if errorlevel 1 (
    echo.
    echo ⚠️  警告: 未找到 GCC 编译器
    echo.
    echo 请安装以下之一:
    echo   1. TDM-GCC: https://jmeubank.github.io/tdm-gcc/
    echo   2. MinGW-w64: https://www.mingw-w64.org/downloads/
    echo.
    echo 安装后将 GCC 添加到 PATH 环境变量，然后重新运行此脚本
    echo.
    pause
    exit /b 1
)

echo ✅ GCC 已安装
gcc --version | findstr /C:"gcc"
echo.

REM 设置构建标志
set LDFLAGS=-s -w

echo ==========================================
echo 开始编译...
echo ==========================================
echo.

REM 下载依赖
echo 下载 Go 依赖...
go mod download
if errorlevel 1 (
    echo ❌ 依赖下载失败
    pause
    exit /b 1
)
echo ✅ 依赖下载完成
echo.

REM 编译主程序
echo 编译 funasr-demo.exe...
go build -ldflags="%LDFLAGS%" -o funasr-demo.exe .

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ==========================================
    echo ✅ 编译成功！
    echo ==========================================
    echo.
    echo 输出文件: funasr-demo.exe
    for %%A in (funasr-demo.exe) do echo 文件大小: %%~zA 字节
    echo.
    echo 下一步:
    echo   1. 创建 config.json 配置文件
    echo   2. 运行 funasr-demo.exe
    echo.
) else (
    echo.
    echo ==========================================
    echo ❌ 编译失败
    echo ==========================================
    echo.
    echo 请检查:
    echo   1. Go 版本是否为 1.21+
    echo   2. 是否安装了 CGO 编译器 (TDM-GCC 或 MinGW-w64)
    echo   3. 环境变量 CGO_ENABLED=1
    echo   4. GCC 是否在 PATH 中
    echo.
    pause
    exit /b 1
)

pause





