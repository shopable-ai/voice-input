import Cocoa
import Foundation

// MARK: - 配置
struct Config {
    static let serverURL = "http://127.0.0.1:19527"
    static let doublePressInterval: TimeInterval = 0.4
    // Command = 55, Control = 59, Option = 58
    static let triggerKeyCode: CGKeyCode = 55
}

// MARK: - 菜单栏图标（代码绘制麦克风图标）
class MenuBarIcon {
    
    /// 创建菜单栏麦克风图标（模板图像，自动适应深色/浅色模式）
    static func createMicIcon(size: NSSize = NSSize(width: 18, height: 18)) -> NSImage {
        let image = NSImage(size: size, flipped: false) { rect in
            // 麦克风图标路径
            let path = NSBezierPath()
            
            let centerX = rect.midX
            let scale = min(rect.width, rect.height) / 18.0
            
            // 麦克风主体（椭圆形）
            let micWidth: CGFloat = 6 * scale
            let micHeight: CGFloat = 9 * scale
            let micY: CGFloat = 4 * scale
            let micRect = NSRect(
                x: centerX - micWidth / 2,
                y: micY,
                width: micWidth,
                height: micHeight
            )
            path.appendOval(in: micRect)
            
            // 麦克风支架（U形）
            let standPath = NSBezierPath()
            let standWidth: CGFloat = 10 * scale
            let standHeight: CGFloat = 6 * scale
            let standY: CGFloat = 2 * scale
            
            standPath.move(to: NSPoint(x: centerX - standWidth / 2, y: standY + standHeight))
            standPath.appendArc(
                withCenter: NSPoint(x: centerX, y: standY + standHeight),
                radius: standWidth / 2,
                startAngle: 180,
                endAngle: 0,
                clockwise: true
            )
            standPath.lineWidth = 1.5 * scale
            
            // 支架底座
            let basePath = NSBezierPath()
            basePath.move(to: NSPoint(x: centerX, y: standY))
            basePath.line(to: NSPoint(x: centerX, y: 1 * scale))
            basePath.move(to: NSPoint(x: centerX - 3 * scale, y: 1 * scale))
            basePath.line(to: NSPoint(x: centerX + 3 * scale, y: 1 * scale))
            basePath.lineWidth = 1.5 * scale
            
            // 绘制
            NSColor.black.setFill()
            path.fill()
            
            NSColor.black.setStroke()
            standPath.stroke()
            basePath.stroke()
            
            return true
        }
        
        image.isTemplate = true  // 模板图像，自动适应系统主题
        return image
    }
    
    /// 创建录音中状态的图标（带红点）
    static func createRecordingIcon(size: NSSize = NSSize(width: 18, height: 18)) -> NSImage {
        let image = NSImage(size: size, flipped: false) { rect in
            // 先绘制麦克风
            let micImage = createMicIcon(size: size)
            micImage.draw(in: rect)
            
            // 添加红色录音指示点
            let dotSize: CGFloat = 5
            let dotRect = NSRect(
                x: rect.maxX - dotSize - 1,
                y: rect.maxY - dotSize - 1,
                width: dotSize,
                height: dotSize
            )
            
            NSColor.systemRed.setFill()
            NSBezierPath(ovalIn: dotRect).fill()
            
            return true
        }
        
        image.isTemplate = false  // 非模板，保留红色
        return image
    }
    
    /// 创建未连接状态的红色麦克风图标
    static func createDisconnectedIcon(size: NSSize = NSSize(width: 18, height: 18)) -> NSImage {
        let image = NSImage(size: size, flipped: false) { rect in
            // 麦克风图标路径
            let path = NSBezierPath()
            
            let centerX = rect.midX
            let scale = min(rect.width, rect.height) / 18.0
            
            // 麦克风主体（椭圆形）
            let micWidth: CGFloat = 6 * scale
            let micHeight: CGFloat = 9 * scale
            let micY: CGFloat = 4 * scale
            let micRect = NSRect(
                x: centerX - micWidth / 2,
                y: micY,
                width: micWidth,
                height: micHeight
            )
            path.appendOval(in: micRect)
            
            // 麦克风支架（U形）
            let standPath = NSBezierPath()
            let standWidth: CGFloat = 10 * scale
            let standHeight: CGFloat = 6 * scale
            let standY: CGFloat = 2 * scale
            
            standPath.move(to: NSPoint(x: centerX - standWidth / 2, y: standY + standHeight))
            standPath.appendArc(
                withCenter: NSPoint(x: centerX, y: standY + standHeight),
                radius: standWidth / 2,
                startAngle: 180,
                endAngle: 0,
                clockwise: true
            )
            standPath.lineWidth = 1.5 * scale
            
            // 支架底座
            let basePath = NSBezierPath()
            basePath.move(to: NSPoint(x: centerX, y: standY))
            basePath.line(to: NSPoint(x: centerX, y: 1 * scale))
            basePath.move(to: NSPoint(x: centerX - 3 * scale, y: 1 * scale))
            basePath.line(to: NSPoint(x: centerX + 3 * scale, y: 1 * scale))
            basePath.lineWidth = 1.5 * scale
            
            // 使用红色绘制（未连接状态）
            NSColor.systemRed.setFill()
            path.fill()
            
            NSColor.systemRed.setStroke()
            standPath.stroke()
            basePath.stroke()
            
            return true
        }
        
        image.isTemplate = false  // 非模板，保留红色
        return image
    }
}

// MARK: - 快捷键监听器
class HotkeyListener {
    private var lastKeyPressTime: Date?
    private var eventTap: CFMachPort?
    private var runLoopSource: CFRunLoopSource?
    private var isCommandDown = false
    
    static let shared = HotkeyListener()
    
    var onDoubleTap: (() -> Void)?
    
    private init() {}
    
    func start() -> Bool {
        // 监听 flagsChanged 事件（修饰键状态变化）
        let eventMask = (1 << CGEventType.flagsChanged.rawValue)
        
        print("🔍 [启动] 开始创建事件监听...")
        print("🔍 [启动] 事件类型: flagsChanged (修饰键状态变化)")
        print("🔍 [启动] 事件掩码: \(eventMask)")
        
        // 直接创建事件监听 tap
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .defaultTap,
            eventsOfInterest: CGEventMask(eventMask),
            callback: { (proxy, type, event, refcon) -> Unmanaged<CGEvent>? in
                // 确保在主线程处理事件
                if type == .flagsChanged {
                    HotkeyListener.shared.handleEvent(event: event)
                }
                return Unmanaged.passRetained(event)
            },
            userInfo: nil
        ) else {
            print("❌ [权限检查] CGEvent.tapCreate 返回 nil")
            print("   可能的原因：")
            print("   1. 辅助功能权限未授予")
            print("   2. 其他应用已占用事件监听")
            print("   3. 系统安全设置阻止")
            print("   请确保在「系统设置 → 隐私与安全性 → 辅助功能」中已添加并启用此应用")
            return false
        }
        
        eventTap = tap
        print("✓ [启动] CGEvent.tapCreate 成功")
        
        // 创建并添加 run loop source
        guard let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0) else {
            print("❌ [权限检查] 无法创建 run loop source")
            return false
        }
        
        runLoopSource = source
        CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
        print("✓ [启动] Run loop source 已添加")
        
        // 启用事件 tap
        CGEvent.tapEnable(tap: tap, enable: true)
        print("✓ [启动] 事件 tap 已启用")
        
        // 验证 tap 是否真的启用
        // 注意：CGEvent.tapIsEnabled 在某些 macOS 版本可能不可用，所以用其他方式验证
        print("✓ [权限检查] 事件监听已成功创建并启用")
        print("🔍 [启动] 请尝试按下 Command 键，应该能看到事件日志")
        return true
    }
    
    func stop() {
        if let tap = eventTap {
            CGEvent.tapEnable(tap: tap, enable: false)
        }
        if let source = runLoopSource {
            CFRunLoopRemoveSource(CFRunLoopGetCurrent(), source, .commonModes)
        }
        eventTap = nil
        runLoopSource = nil
    }
    
    private func handleEvent(event: CGEvent) {
        let flags = event.flags
        let commandPressed = flags.contains(.maskCommand)
        let shiftPressed = flags.contains(.maskShift)
        let controlPressed = flags.contains(.maskControl)
        let optionPressed = flags.contains(.maskAlternate)
        let onlyCommand = !shiftPressed && !controlPressed && !optionPressed
        
        // 调试：记录所有修饰键事件（包括非 Command 键）
        print("🔍 [事件] 收到事件 - Command=\(commandPressed) Shift=\(shiftPressed) Control=\(controlPressed) Option=\(optionPressed) OnlyCommand=\(onlyCommand) isCommandDown=\(isCommandDown)")
        
        // 检测 Command 键按下
        if commandPressed && onlyCommand && !isCommandDown {
            isCommandDown = true
            
            let now = Date()
            if let lastTime = lastKeyPressTime {
                let interval = now.timeIntervalSince(lastTime)
                print("🔍 [事件] 距离上次按下: \(String(format: "%.3f", interval))秒 (阈值: \(Config.doublePressInterval)秒)")
                if interval < Config.doublePressInterval {
                    // 双击检测成功
                    print("⌨️ [快捷键] ✅✅✅ 检测到双击 Command (间隔: \(String(format: "%.3f", interval))秒)")
                    DispatchQueue.main.async {
                        print("⌨️ [快捷键] 调用 onDoubleTap 回调")
                        self.onDoubleTap?()
                    }
                    lastKeyPressTime = nil
                } else {
                    lastKeyPressTime = now
                    print("⌨️ [快捷键] ⚠️ 检测到第一次 Command 按下 (间隔太长: \(String(format: "%.3f", interval))秒，需要 < \(Config.doublePressInterval)秒)")
                }
            } else {
                lastKeyPressTime = now
                print("⌨️ [快捷键] 📍 检测到第一次 Command 按下")
            }
        }
        
        // 检测 Command 键释放
        if !commandPressed && isCommandDown {
            isCommandDown = false
            print("🔍 [事件] Command 键已释放")
        }
    }
}

// MARK: - 应用代理
class AppDelegate: NSObject, NSApplicationDelegate {
    var statusItem: NSStatusItem?
    var isConnected = false
    var isRecording = false
    
    private var statusMenuItem: NSMenuItem?
    private var connectionCheckTimer: Timer?
    
    func applicationDidFinishLaunching(_ notification: Notification) {
        setupStatusItem()
        startConnectionCheck()
        
        // 延迟启动快捷键监听，确保应用完全初始化
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
            self?.setupHotkeyListener()
        }
    }
    
    func applicationWillTerminate(_ notification: Notification) {
        HotkeyListener.shared.stop()
        connectionCheckTimer?.invalidate()
    }
    
    // MARK: - 设置菜单栏
    private func setupStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        
        if let button = statusItem?.button {
            button.image = MenuBarIcon.createMicIcon()
            button.toolTip = "AI 提示词系统助手"
        }
        
        let menu = NSMenu()
        
        // 标题
        let titleItem = NSMenuItem(title: "🎤 AI 提示词系统助手", action: nil, keyEquivalent: "")
        titleItem.isEnabled = false
        menu.addItem(titleItem)
        
        menu.addItem(NSMenuItem.separator())
        
        // 快捷键说明
        let hotkeyItem = NSMenuItem(title: "双击 ⌘ Command 触发", action: nil, keyEquivalent: "")
        hotkeyItem.isEnabled = false
        menu.addItem(hotkeyItem)
        
        menu.addItem(NSMenuItem.separator())
        
        // 连接状态
        statusMenuItem = NSMenuItem(title: "状态: 检查中...", action: nil, keyEquivalent: "")
        statusMenuItem?.isEnabled = false
        menu.addItem(statusMenuItem!)
        
        menu.addItem(NSMenuItem.separator())
        
        // 手动触发
        let triggerItem = NSMenuItem(title: "触发语音输入", action: #selector(manualTrigger), keyEquivalent: "v")
        triggerItem.keyEquivalentModifierMask = [.command, .shift]
        menu.addItem(triggerItem)
        
        menu.addItem(NSMenuItem.separator())
        
        // 关于
        menu.addItem(NSMenuItem(title: "关于", action: #selector(showAbout), keyEquivalent: ""))
        
        // 退出
        menu.addItem(NSMenuItem(title: "退出", action: #selector(quit), keyEquivalent: "q"))
        
        statusItem?.menu = menu
    }
    
    // MARK: - 设置快捷键监听
    private func setupHotkeyListener() {
        HotkeyListener.shared.onDoubleTap = { [weak self] in
            self?.triggerVoicePopup()
        }
        
        // 延迟一点启动，确保应用完全初始化
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            if HotkeyListener.shared.start() {
                print("✓ [启动] 快捷键监听已成功启动")
                // 更新菜单状态
                self?.statusMenuItem?.title = "✅ 已连接到主程序（快捷键已启用）"
            } else {
                print("❌ [启动] 无法启动快捷键监听 - 请检查辅助功能权限")
                self?.statusMenuItem?.title = "⚠️ 快捷键未启用 - 需要辅助功能权限"
                self?.showAccessibilityAlert()
            }
        }
    }
    
    // MARK: - 连接检查
    private func startConnectionCheck() {
        checkConnection()
        connectionCheckTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
            self?.checkConnection()
        }
    }
    
    private func checkConnection() {
        guard let url = URL(string: "\(Config.serverURL)/health") else { return }
        
        // 创建不使用代理的 URLSession 配置，确保本地连接正常工作
        let config = URLSessionConfiguration.default
        config.connectionProxyDictionary = [:]  // 禁用代理
        config.urlCache = nil  // 禁用缓存
        let session = URLSession(configuration: config)
        
        var request = URLRequest(url: url)
        request.timeoutInterval = 2
        request.cachePolicy = .reloadIgnoringLocalCacheData  // 忽略缓存
        
        session.dataTask(with: request) { [weak self] _, response, error in
            DispatchQueue.main.async {
                if let error = error {
                    print("🔍 [连接检查] 错误: \(error.localizedDescription)")
                    self?.updateConnectionStatus(connected: false)
                } else if let http = response as? HTTPURLResponse {
                    print("🔍 [连接检查] HTTP 状态码: \(http.statusCode)")
                    if http.statusCode == 200 {
                        self?.updateConnectionStatus(connected: true)
                    } else {
                        self?.updateConnectionStatus(connected: false)
                    }
                } else {
                    print("🔍 [连接检查] 无效的响应")
                    self?.updateConnectionStatus(connected: false)
                }
            }
        }.resume()
    }
    
    private func updateConnectionStatus(connected: Bool) {
        isConnected = connected
        
        if connected {
            statusMenuItem?.title = "✅ 已连接到主程序"
            // 连接正常时使用普通图标（模板图像，自动适应系统主题）
            statusItem?.button?.image = MenuBarIcon.createMicIcon()
        } else {
            statusMenuItem?.title = "⚠️ 未连接 - 请运行主程序"
            // 未连接时显示红色图标，方便区分状态
            if let button = statusItem?.button {
                button.image = MenuBarIcon.createDisconnectedIcon()
            }
        }
    }
    
    // MARK: - 触发语音弹窗
    func triggerVoicePopup() {
        print("🔔 [快捷键] 收到双击 Command 触发")
        
        guard isConnected else {
            print("⚠️ [快捷键] 未连接到主程序")
            showNotConnectedAlert()
            return
        }
        
        guard let url = URL(string: "\(Config.serverURL)/toggle-voice-popup") else {
            print("❌ [快捷键] URL 构造失败")
            return
        }
        
        // 创建不使用代理的 URLSession 配置
        let config = URLSessionConfiguration.default
        config.connectionProxyDictionary = [:]  // 禁用代理
        config.urlCache = nil
        let session = URLSession(configuration: config)
        
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 2
        request.cachePolicy = .reloadIgnoringLocalCacheData
        
        print("📤 [快捷键] 发送请求到: \(url)")
        session.dataTask(with: request) { [weak self] data, response, error in
            DispatchQueue.main.async {
                if let error = error {
                    print("❌ [快捷键] 请求失败: \(error.localizedDescription)")
                    return
                }
                
                if let http = response as? HTTPURLResponse {
                    print("📥 [快捷键] 收到响应: HTTP \(http.statusCode)")
                    if http.statusCode == 200 {
                        print("✓ [快捷键] 语音弹窗已触发")
                        
                        // 解析响应，更新图标状态
                        if let data = data,
                           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                           let action = json["action"] as? String {
                            self?.isRecording = (action == "opened")
                            self?.updateRecordingIcon()
                            print("📊 [快捷键] 弹窗状态: \(action)")
                        }
                    } else {
                        print("⚠️ [快捷键] 服务器返回错误状态码: \(http.statusCode)")
                    }
                }
            }
        }.resume()
    }
    
    private func updateRecordingIcon() {
        if let button = statusItem?.button {
            if isRecording {
                button.image = MenuBarIcon.createRecordingIcon()
            } else {
                button.image = MenuBarIcon.createMicIcon()
            }
        }
    }
    
    // MARK: - 菜单操作
    @objc func manualTrigger() {
        triggerVoicePopup()
    }
    
    @objc func showAbout() {
        let alert = NSAlert()
        alert.messageText = "AI 提示词系统助手"
        alert.informativeText = """
        版本 1.0.0
        
        使用方法：
        1. 确保主程序 (funasr-demo --hotkey) 正在运行
        2. 双击 ⌘ Command 键触发语音输入
        3. 再次双击关闭语音输入
        
        快捷键：⇧⌘V 手动触发
        """
        alert.alertStyle = .informational
        alert.addButton(withTitle: "确定")
        alert.runModal()
    }
    
    @objc func quit() {
        NSApp.terminate(nil)
    }
    
    // MARK: - 提示框
    private func showAccessibilityAlert() {
        let alert = NSAlert()
        alert.messageText = "需要辅助功能权限"
        alert.informativeText = """
        AI 提示词系统助手需要辅助功能权限来监听键盘快捷键。
        
        请在「系统设置 → 隐私与安全性 → 辅助功能」中添加此应用。
        """
        alert.alertStyle = .warning
        alert.addButton(withTitle: "打开系统设置")
        alert.addButton(withTitle: "稍后")
        
        if alert.runModal() == .alertFirstButtonReturn {
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") {
                NSWorkspace.shared.open(url)
            }
        }
    }
    
    private func showNotConnectedAlert() {
        // 不再使用阻塞式弹窗，而是使用系统通知，避免打断用户当前操作。
        if #available(macOS 10.14, *) {
            let notification = NSUserNotification()
            notification.title = "未连接到主程序"
            notification.informativeText = "未连接到语音识别主程序，请稍后重试。"
            notification.soundName = nil
            NSUserNotificationCenter.default.deliver(notification)
        } else {
            // 兼容旧系统，仍然避免长时间阻塞，使用简短非致命弹窗。
            let alert = NSAlert()
            alert.messageText = "未连接到主程序"
            alert.informativeText = "未连接到语音识别主程序，请稍后重试。"
            alert.alertStyle = .warning
            alert.addButton(withTitle: "确定")
            alert.runModal()
        }
    }
}

// MARK: - 主入口
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
