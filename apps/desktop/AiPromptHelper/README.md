# 系统快捷键助手

监听系统级快捷键（双击 Command/Ctrl），触发语音输入弹窗。

## 架构

```
┌─────────────────────┐     HTTP POST        ┌──────────────────────┐
│  快捷键助手          │  ───────────────────► │  Go 主程序           │
│  (菜单栏应用)        │  localhost:19527/     │  (funasr-demo)       │
│                     │  toggle-voice-popup   │                      │
└─────────────────────┘                       └──────────────────────┘
         │                                              │
         │ 监听系统快捷键                                │ 显示语音弹窗
         │ (双击 Command)                               │ (voice-popup.html)
         ▼                                              ▼
    ┌─────────┐                                  ┌─────────────┐
    │ 系统API │                                  │  WebView    │
    └─────────┘                                  └─────────────┘
```

## 使用方法

### 1. 启动 Go 主程序（快捷键模式）

```bash
cd demo-funasr
go build -o funasr-demo
./funasr-demo --hotkey
```

### 2. 启动快捷键助手

#### macOS

```bash
cd AiPromptHelper/macos
./build.sh
# 然后打开生成的 AiPromptHelper.app
```

首次运行需要授予「辅助功能」权限：
- 系统设置 → 隐私与安全性 → 辅助功能 → 添加 AiPromptHelper

#### Windows（待实现）

```bash
cd AiPromptHelper/windows
# TODO
```

### 3. 使用

- **双击 ⌘ Command 键**（macOS）或 **双击 Ctrl 键**（Windows）触发语音输入
- 再次双击关闭语音输入

## 目录结构

```
AiPromptHelper/
├── README.md           # 本文档
├── macos/              # macOS 快捷键助手
│   ├── build.sh        # 编译脚本
│   └── AiPromptHelper/
│       ├── main.swift  # Swift 源码
│       └── Info.plist  # 应用配置
└── windows/            # Windows 快捷键助手（待实现）
    └── README.md
```

## HTTP API

快捷键助手通过 HTTP 与主程序通信：

| 端点 | 方法 | 说明 |
|------|------|------|
| `/toggle-voice-popup` | POST | 切换语音弹窗显示/隐藏 |
| `/health` | GET | 健康检查 |
| `/status` | GET | 获取当前状态 |

## 自定义快捷键

### macOS

编辑 `macos/AiPromptHelper/main.swift` 中的 `Config`：

```swift
struct Config {
    // Command = 55, Control = 59, Option = 58
    static let triggerKeyCode: CGKeyCode = 55  // 改为其他键码
    static let doublePressInterval: TimeInterval = 0.4  // 双击间隔
}
```

### Windows

编辑 `windows/AiPromptHelper/config.json`（待实现）

## 故障排除

### macOS

1. **"未连接到主程序"**
   - 确保已运行 `./funasr-demo --hotkey`
   - 检查端口 19527 是否被占用

2. **快捷键不响应**
   - 检查是否已授予辅助功能权限
   - 重启快捷键助手应用

3. **权限问题**
   - 系统设置 → 隐私与安全性 → 辅助功能
   - 移除并重新添加应用


