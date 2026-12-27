//go:build !fyne
// +build !fyne

package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"funasr-demo/audio"
	"funasr-demo/config"
	"funasr-demo/service"
	"funasr-demo/text"

	webview "github.com/webview/webview_go"
)

// HotkeyApp 快捷键模式应用
type HotkeyApp struct {
	cfg        *config.Config
	recognizer service.Recognizer
	capturer   *audio.AudioCapturer

	// 弹窗状态
	popupView    webview.WebView
	popupOpen    bool
	disconnected bool // 是否处于断开状态
	popupMu      sync.Mutex

	// 录音状态
	recording   bool
	recordingMu sync.Mutex

	// 识别结果
	finalText   string
	finalTextMu sync.Mutex

	// 音频缓冲
	audioBuffer *bytes.Buffer
	bufferMu    sync.Mutex

	// 使用统计
	stats   UsageStats
	statsMu sync.Mutex

	// 控制通道
	toggleChan     chan bool
	reactivateChan chan bool // 重新激活通道
	quitChan       chan bool
}

// UsageStats 语音识别使用统计
type UsageStats struct {
	TotalChars int    `json:"total_chars"` // 累计识别字数
	TodayChars int    `json:"today_chars"` // 今日识别字数
	TodayDate  string `json:"today_date"`  // 今日日期（YYYY-MM-DD）
}

// runHotkeyMode 运行快捷键模式
func runHotkeyMode() {
	log.Println("=== 快捷键模式启动 ===")

	cfg := config.Load()

	app := &HotkeyApp{
		cfg:            cfg,
		audioBuffer:    &bytes.Buffer{},
		toggleChan:     make(chan bool, 10),
		reactivateChan: make(chan bool, 10),
		quitChan:       make(chan bool),
	}

	// 加载历史使用统计
	app.loadUsageStats()

	if err := app.initRecognizer(); err != nil {
		log.Fatalf("初始化识别器失败: %v", err)
	}

	// 启动 HTTP 服务器
	app.startHTTPServer()

	log.Println("✓ 快捷键服务已就绪")
	log.Println("  - HTTP 服务: http://127.0.0.1:19527")
	log.Println("  - 双击 Command 键触发语音弹窗")
	log.Println("  - 按 Ctrl+C 退出")

	// 监听退出信号
	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)

	// 主循环：在主线程处理 UI
	for {
		select {
		case <-sigChan:
			log.Println("正在退出...")
			app.cleanup()
			return

		case <-app.toggleChan:
			// 在主线程打开弹窗（阻塞直到关闭）
			app.showPopup()
		}
	}
}

// initRecognizer 初始化识别器
func (a *HotkeyApp) initRecognizer() error {
	if a.cfg.ServiceType == "" {
		a.cfg.ServiceType = config.ServiceTypeWebSocket
	}

	log.Printf("使用服务类型: %s", a.cfg.ServiceType)

	switch a.cfg.ServiceType {
	case config.ServiceTypeHTTP:
		log.Printf("HTTP 模式: %s", a.cfg.FunASRServiceURL)
		a.recognizer = service.NewHTTPRecognizer(a.cfg.FunASRServiceURL)
	case config.ServiceTypeWebSocket:
		log.Printf("WebSocket 模式: %s", a.cfg.FunASRWebSocketURL)
		a.recognizer = service.NewWebSocketRecognizer(a.cfg.FunASRWebSocketURL)
	default:
		return fmt.Errorf("未知的服务类型: %s", a.cfg.ServiceType)
	}

	if err := a.recognizer.HealthCheck(); err != nil {
		log.Printf("警告: 服务健康检查失败: %v", err)
	} else {
		log.Println("✓ 识别服务连接正常")
	}

	return nil
}

// startHTTPServer 启动 HTTP 服务器
func (a *HotkeyApp) startHTTPServer() {
	mux := http.NewServeMux()

	mux.HandleFunc("/toggle-voice-popup", a.handleToggle)
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})
	mux.HandleFunc("/status", func(w http.ResponseWriter, r *http.Request) {
		a.popupMu.Lock()
		isOpen := a.popupOpen
		a.popupMu.Unlock()

		a.recordingMu.Lock()
		isRecording := a.recording
		a.recordingMu.Unlock()

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"popup_open": isOpen,
			"recording":  isRecording,
		})
	})

	server := &http.Server{
		Addr:    "127.0.0.1:19527",
		Handler: mux,
	}

	go func() {
		log.Printf("✓ HTTP 服务器已启动: http://127.0.0.1:19527")
		if err := server.ListenAndServe(); err != http.ErrServerClosed {
			log.Printf("HTTP 服务器错误: %v", err)
		}
	}()

	// 等待一小段时间确保服务器启动
	time.Sleep(100 * time.Millisecond)
}

// handleToggle 处理切换请求
func (a *HotkeyApp) handleToggle(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")

	a.popupMu.Lock()
	isOpen := a.popupOpen
	isDisconnected := a.disconnected
	a.popupMu.Unlock()

	log.Printf("[handleToggle] 收到请求, 弹窗状态: %v, 断开状态: %v", isOpen, isDisconnected)

	if isOpen {
		if isDisconnected {
			// 弹窗打开但连接断开，触发重新激活
			log.Println("[handleToggle] 连接断开，正在重新激活...")
			select {
			case a.reactivateChan <- true:
				json.NewEncoder(w).Encode(map[string]interface{}{
					"success": true,
					"action":  "reactivated",
				})
			default:
				json.NewEncoder(w).Encode(map[string]interface{}{
					"success": false,
					"error":   "busy",
				})
			}
		} else {
			// 弹窗已打开且连接正常，关闭它
			log.Println("[handleToggle] 正在关闭弹窗...")
			a.closePopup()
			json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"action":  "closed",
			})
		}
	} else {
		// 发送打开信号到主线程
		select {
		case a.toggleChan <- true:
			json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"action":  "opened",
			})
		default:
			json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"error":   "busy",
			})
		}
	}
}

// showPopup 显示弹窗（必须在主线程调用）
func (a *HotkeyApp) showPopup() {
	a.popupMu.Lock()
	if a.popupOpen {
		a.popupMu.Unlock()
		return
	}
	a.popupMu.Unlock()

	// 在真正弹出窗口前，再次检查识别服务是否可用
	if err := a.recognizer.HealthCheck(); err != nil {
		// 这里不弹出窗口，只给出系统级无阻塞通知，避免打断当前操作
		log.Printf("识别服务不可用，取消弹窗: %v", err)
		// 面向最终用户的提示：只说明“未连接到主程序”，不暴露具体启动命令
		showMacOSNotification("ai提示词助手", "未连接到主程序（语音识别服务）")
		return
	}

	// 记录当前前台应用（仅在准备真正弹出时记录）
	savePreviousApp()

	htmlPath := filepath.Join(".", "voice-popup.html")
	absPath, err := filepath.Abs(htmlPath)
	if err != nil {
		log.Printf("获取路径失败: %v", err)
		return
	}

	url := fmt.Sprintf("file://%s", absPath)
	log.Printf("加载弹窗: %s", url)

	// 创建 webview（主线程）
	view := webview.New(false)
	if view == nil {
		log.Println("创建 webview 失败")
		return
	}

	a.popupMu.Lock()
	a.popupView = view
	a.popupOpen = true
	a.popupMu.Unlock()

	view.SetTitle("ai提示词助手") // 内部标题用于定位窗口

	// 使用最终尺寸
	view.SetSize(300, 80, webview.HintFixed)

	view.Bind("goClosePopup", func() {
		view.Terminate()
	})

	// 绑定一个函数让 JS 可以调用来显示内容
	view.Bind("goShowContent", func() {
		// 这个函数被调用时说明窗口移动完成，可以显示内容了
	})

	// 绑定重新激活函数，让前端点击时可以触发
	view.Bind("goReactivate", func() {
		select {
		case a.reactivateChan <- true:
			log.Println("[goReactivate] 触发重新激活")
		default:
		}
	})

	view.Navigate(url)

	// 使用 AppleScript 将窗口移动到右上角，完成后再让内容淡入
	go func() {
		// 等待窗口创建完成
		time.Sleep(80 * time.Millisecond)
		moveWindowToTopRight()
		// 移动完成后，通知前端显示内容
		time.Sleep(50 * time.Millisecond)
		a.popupMu.Lock()
		v := a.popupView
		a.popupMu.Unlock()
		if v != nil {
			v.Eval(`if(typeof showContent==='function')showContent();`)
			// 页面显示后，再更新统计信息
			time.Sleep(100 * time.Millisecond)
			a.statsMu.Lock()
			currentStats := a.stats
			a.statsMu.Unlock()
			a.updateUsageStatsUI(currentStats.TodayChars, currentStats.TotalChars)
		}
	}()

	log.Println("✓ 语音弹窗已打开")

	// 启动录音（后台线程）
	go a.startRecording()

	// 启动重新激活监听（后台线程）
	go a.listenReactivate()

	// 运行 webview 事件循环（阻塞）
	view.Run()

	// 弹窗关闭
	a.stopRecording()

	a.popupMu.Lock()
	a.popupView = nil
	a.popupOpen = false
	a.disconnected = false
	a.popupMu.Unlock()

	view.Destroy()
	log.Println("✓ 语音弹窗已关闭")
}

// closePopup 关闭弹窗
func (a *HotkeyApp) closePopup() {
	a.popupMu.Lock()
	view := a.popupView
	a.popupMu.Unlock()

	if view != nil {
		view.Terminate()
	}
}

// listenReactivate 监听重新激活信号
func (a *HotkeyApp) listenReactivate() {
	for {
		a.popupMu.Lock()
		isOpen := a.popupOpen
		a.popupMu.Unlock()

		if !isOpen {
			return
		}

		select {
		case <-a.reactivateChan:
			a.popupMu.Lock()
			isDisconnected := a.disconnected
			a.popupMu.Unlock()

			if isDisconnected {
				log.Println("[listenReactivate] 开始重新激活...")
				a.reactivate()
			}
		case <-time.After(100 * time.Millisecond):
			// 超时继续循环
		}
	}
}

// reactivate 重新激活连接
func (a *HotkeyApp) reactivate() {
	log.Println("🔄 [重新激活] 开始重新激活连接...")

	// 先停止当前录音
	a.stopRecording()

	// 检查识别服务是否可用
	a.updatePopupText("正在检查服务状态...")
	if err := a.recognizer.HealthCheck(); err != nil {
		log.Printf("❌ [重新激活] 识别服务不可用: %v", err)
		a.setServerError(true, fmt.Sprintf("识别服务不可用: %v", err))
		a.updatePopupText("服务不可用，请检查 FunASR 是否正常运行")
		// 保持断开状态
		return
	}

	log.Println("✓ [重新激活] 服务可用，开始重新连接...")

	// 重置断开状态
	a.popupMu.Lock()
	a.disconnected = false
	a.popupMu.Unlock()

	// 通知前端恢复正常状态
	a.setDisconnected(false, "")
	a.setServerError(false, "")
	a.updatePopupText("正在重新连接...")

	// 重新启动录音
	go a.startRecording()

	log.Println("✓ [重新激活] 重新激活完成")
}

// startRecording 开始录音
func (a *HotkeyApp) startRecording() {
	a.recordingMu.Lock()
	if a.recording {
		a.recordingMu.Unlock()
		return
	}
	a.recording = true
	a.recordingMu.Unlock()

	// 清空之前的识别结果
	a.finalTextMu.Lock()
	a.finalText = ""
	a.finalTextMu.Unlock()

	a.bufferMu.Lock()
	a.audioBuffer.Reset()
	a.bufferMu.Unlock()

	// 先确定输入设备，选择失败时不启动识别流。
	capturer, err := audio.NewAudioCapturer(
		a.cfg.AudioSampleRate,
		a.cfg.AudioChannels,
		a.cfg.AudioBufferSize,
		a.cfg.AudioInputDevice,
	)
	if err != nil {
		log.Printf("初始化音频采集失败: %v", err)
		a.updatePopupText(audio.StartErrorMessage(err))
		a.recordingMu.Lock()
		a.recording = false
		a.recordingMu.Unlock()
		return
	}

	// WebSocket 模式
	if a.cfg.ServiceType == config.ServiceTypeWebSocket {
		if err := a.recognizer.StartStream("zh"); err != nil {
			log.Printf("启动流式识别失败: %v", err)
			// 识别服务不可用时，提示红色错误状态
			a.setServerError(true, "识别服务不可用")
		} else {
			// 启动成功，清除错误状态
			a.setServerError(false, "")
			go a.receiveResults()
		}
	}

	// 连接过程中弹窗可能已关闭，确认仍需录音再打开输入流。
	a.recordingMu.Lock()
	if !a.recording {
		a.recordingMu.Unlock()
		capturer.Cleanup()
		return
	}
	err = capturer.Start(func(audioData []byte) error {
		// 实时检测音量，转换为 0-100 级别传给前端
		volume := calculateVolume(audioData)
		// 将原始音量映射到 0-100 范围（假设最大音量约 5000）
		level := volume * 100 / 5000
		if level > 100 {
			level = 100
		}
		a.updateVoiceLevel(level)

		a.bufferMu.Lock()
		a.audioBuffer.Write(audioData)
		bufferLen := a.audioBuffer.Len()
		a.bufferMu.Unlock()

		minSize := a.cfg.AudioSampleRate * 2
		if bufferLen >= minSize {
			a.bufferMu.Lock()
			data := make([]byte, minSize)
			copy(data, a.audioBuffer.Bytes()[:minSize])
			remaining := a.audioBuffer.Bytes()[minSize:]
			a.audioBuffer.Reset()
			a.audioBuffer.Write(remaining)
			a.bufferMu.Unlock()

			go a.processAudio(data)
		}
		return nil
	})

	if err != nil {
		a.recording = false
		a.recordingMu.Unlock()
		capturer.Cleanup()
		if a.cfg.ServiceType == config.ServiceTypeWebSocket {
			a.recognizer.StopStream()
		}
		log.Printf("启动音频采集失败: %v", err)
		a.updatePopupText(audio.StartErrorMessage(err))
		return
	}
	a.capturer = capturer
	a.recordingMu.Unlock()

	log.Println("✓ 开始录音")
	a.updatePopupStatus("正在聆听...")
}

// stopRecording 停止录音
func (a *HotkeyApp) stopRecording() {
	a.recordingMu.Lock()
	if !a.recording {
		a.recordingMu.Unlock()
		return
	}
	a.recording = false
	capturer := a.capturer
	a.capturer = nil
	a.recordingMu.Unlock()

	if capturer != nil {
		capturer.Cleanup()
	}

	if a.cfg.ServiceType == config.ServiceTypeWebSocket {
		a.recognizer.SendEndSignal()
		time.Sleep(300 * time.Millisecond)
		a.recognizer.StopStream()
	}

	log.Println("✓ 停止录音")
}

// processAudio 处理音频
func (a *HotkeyApp) processAudio(data []byte) {
	a.recordingMu.Lock()
	isRecording := a.recording
	a.recordingMu.Unlock()

	if !isRecording {
		return
	}

	switch a.cfg.ServiceType {
	case config.ServiceTypeWebSocket:
		if err := a.recognizer.SendAudio(data); err != nil {
			log.Printf("发送音频失败: %v", err)
		}
	case config.ServiceTypeHTTP:
		wavData := a.hotkeyConvertToWAV(data)
		result, err := a.recognizer.Recognize(wavData, "zh")
		if err != nil {
			return
		}
		if result.Text != "" {
			a.updatePopupText(result.Text)
		}
	}
}

// receiveResults 接收 WebSocket 结果
func (a *HotkeyApp) receiveResults() {
	errorCount := 0
	for {
		a.recordingMu.Lock()
		isRecording := a.recording
		a.recordingMu.Unlock()

		if !isRecording {
			return
		}

		result, err := a.recognizer.ReceiveResult()
		if err != nil {
			// 检查是否是超时错误（超时是正常的，继续等待即可）
			isTimeout := strings.Contains(err.Error(), "timeout") ||
				strings.Contains(err.Error(), "deadline exceeded")

			if isTimeout {
				// 超时是正常现象（60秒没有消息），继续等待，不要判断为断开
				// 用户可能在思考或者环境较安静，不应该立即断开
				log.Printf("🔍 [接收] 读取超时（这是正常的），继续等待...")
				time.Sleep(100 * time.Millisecond)
				continue
			}

			// 检查是否是明确的连接关闭错误
			isCloseError := strings.Contains(err.Error(), "closed") ||
				strings.Contains(err.Error(), "connection not established") ||
				strings.Contains(err.Error(), "websocket closed")

			if isCloseError {
				// 明确的连接关闭错误，立即判断为断开
				log.Printf("⚠ [接收] WebSocket 连接已关闭: %v", err)
				a.popupMu.Lock()
				a.disconnected = true
				a.popupMu.Unlock()
				a.setDisconnected(true, "连接已断开")
				log.Println("点击窗口或按快捷键重新激活")
				return
			}

			// 其他错误：可能是网络波动，增加错误计数
			errorCount++
			log.Printf("⚠ [接收] 收到错误 (%d/20): %v", errorCount, err)
			// 连续出错超过 20 次（约 2 秒），才认为连接已断开
			if errorCount > 20 {
				// 在判断断开前，最后检查一次服务是否可用
				if err := a.recognizer.HealthCheck(); err != nil {
					log.Printf("⚠ [接收] 服务健康检查失败，确认连接已断开: %v", err)
					a.popupMu.Lock()
					a.disconnected = true
					a.popupMu.Unlock()
					a.setDisconnected(true, "连接已断开")
					log.Println("点击窗口或按快捷键重新激活")
					return
				}
				// 服务可用但持续出错，可能是临时网络问题，重置计数继续尝试
				log.Println("🔍 [接收] 服务可用但持续出错，可能是临时网络问题，继续尝试...")
				errorCount = 0
			}
			time.Sleep(100 * time.Millisecond)
			continue
		}

		// 收到正常结果，重置错误计数
		errorCount = 0

		if result != nil && result.Text != "" {
			processedText := text.RemoveExtraSpaces(result.Text)
			processedText = text.TrimText(processedText)
			if processedText != "" {
				a.updatePopupText(processedText)

				// 如果是最终结果，立即输入到当前前台应用，并更新统计
				if result.IsFinal {
					log.Printf("✓ 最终识别结果: %s", processedText)

					// 统计本次识别的字数（按 Unicode 字符数计算）
					charCount := len([]rune(processedText))
					if charCount > 0 {
						a.updateUsageStats(charCount)
					}

					// 粘贴到当前前台应用（用户可能已切换到其他应用）
					go pasteTextToCurrentApp(processedText)
					// 清空弹窗显示，准备下一句
					time.Sleep(200 * time.Millisecond)
					a.updatePopupText("")
					a.updatePopupStatus("继续说话...")
					// 清空文字后，重新显示统计信息
					a.statsMu.Lock()
					currentStats := a.stats
					a.statsMu.Unlock()
					a.updateUsageStatsUI(currentStats.TodayChars, currentStats.TotalChars)
				}
			}
		}
	}
}

// updatePopupText 更新弹窗文本
func (a *HotkeyApp) updatePopupText(txt string) {
	a.popupMu.Lock()
	view := a.popupView
	isOpen := a.popupOpen
	a.popupMu.Unlock()

	if view != nil && isOpen {
		js := fmt.Sprintf(`if(typeof updateRealtimeText==='function')updateRealtimeText('%s');`, hotkeyEscapeJS(txt))
		view.Eval(js)
	}
}

// updatePopupStatus 更新弹窗状态
func (a *HotkeyApp) updatePopupStatus(status string) {
	a.popupMu.Lock()
	view := a.popupView
	isOpen := a.popupOpen
	a.popupMu.Unlock()

	if view != nil && isOpen {
		js := fmt.Sprintf(`if(typeof updateStatus==='function')updateStatus('%s');`, hotkeyEscapeJS(status))
		view.Eval(js)
	}
}

// updateUsageStats 在内存和磁盘中更新统计，并同步到前端
func (a *HotkeyApp) updateUsageStats(deltaChars int) {
	a.statsMu.Lock()
	defer a.statsMu.Unlock()

	today := time.Now().Format("2006-01-02")

	// 如果跨天了，重置今日计数
	if a.stats.TodayDate != today {
		a.stats.TodayDate = today
		a.stats.TodayChars = 0
	}

	a.stats.TodayChars += deltaChars
	if a.stats.TodayChars < 0 {
		a.stats.TodayChars = 0
	}

	a.stats.TotalChars += deltaChars
	if a.stats.TotalChars < 0 {
		a.stats.TotalChars = 0
	}

	// 持久化到本地文件
	if err := saveUsageStatsToFile(a.stats); err != nil {
		log.Printf("保存使用统计失败: %v", err)
	}

	// 同步到前端弹窗
	a.updateUsageStatsUI(a.stats.TodayChars, a.stats.TotalChars)
}

// updateUsageStatsUI 将统计数据显示到前端
func (a *HotkeyApp) updateUsageStatsUI(today, total int) {
	a.popupMu.Lock()
	view := a.popupView
	isOpen := a.popupOpen
	a.popupMu.Unlock()

	if view != nil && isOpen {
		js := fmt.Sprintf(`if(typeof updateUsageStats==='function')updateUsageStats(%d,%d);`, today, total)
		view.Eval(js)
	}
}

// updateVoiceLevel 更新语音音量级别（0-100），实时反映声音大小
func (a *HotkeyApp) updateVoiceLevel(level int) {
	a.popupMu.Lock()
	view := a.popupView
	isOpen := a.popupOpen
	a.popupMu.Unlock()

	if view != nil && isOpen {
		js := fmt.Sprintf(`if(typeof setVoiceLevel==='function')setVoiceLevel(%d);`, level)
		view.Eval(js)
	}
}

// setServerError 设置服务异常状态（例如服务未启动），在界面上以红色高亮提示
func (a *HotkeyApp) setServerError(hasError bool, message string) {
	a.popupMu.Lock()
	view := a.popupView
	isOpen := a.popupOpen
	a.popupMu.Unlock()

	if view != nil && isOpen {
		js := fmt.Sprintf(`if(typeof setServerError==='function')setServerError(%v,'%s');`, hasError, hotkeyEscapeJS(message))
		view.Eval(js)
	}
}

// setDisconnected 设置连接断开状态，在界面上显示灰色提示
func (a *HotkeyApp) setDisconnected(disconnected bool, message string) {
	a.popupMu.Lock()
	view := a.popupView
	isOpen := a.popupOpen
	a.popupMu.Unlock()

	if view != nil && isOpen {
		js := fmt.Sprintf(`if(typeof setDisconnected==='function')setDisconnected(%v,'%s');`, disconnected, hotkeyEscapeJS(message))
		view.Eval(js)
	}
}

// calculateVolume 计算音频数据的音量（16位 PCM）
func calculateVolume(audioData []byte) int {
	if len(audioData) < 2 {
		return 0
	}

	var sum int64
	sampleCount := len(audioData) / 2

	for i := 0; i < len(audioData)-1; i += 2 {
		// 16位小端序 PCM
		sample := int16(audioData[i]) | int16(audioData[i+1])<<8
		if sample < 0 {
			sample = -sample
		}
		sum += int64(sample)
	}

	if sampleCount == 0 {
		return 0
	}

	return int(sum / int64(sampleCount))
}

// showMacOSNotification 使用系统通知提示用户（无打断效果）
// 仅在服务未启动、无法连接等情况下使用，避免频繁弹窗打扰。
func showMacOSNotification(title, message string) {
	// 仅在 macOS 下有效，其他平台直接忽略错误即可
	script := fmt.Sprintf(`display notification "%s" with title "%s"`, hotkeyEscapeJS(message), hotkeyEscapeJS(title))
	cmd := exec.Command("osascript", "-e", script)
	if err := cmd.Run(); err != nil {
		log.Printf("发送系统通知失败: %v", err)
	}
}

// loadUsageStats 从本地文件加载使用统计
func (a *HotkeyApp) loadUsageStats() {
	stats, err := loadUsageStatsFromFile()
	if err != nil {
		// 首次运行或读取失败时，不视为致命错误
		log.Printf("加载使用统计失败，将从零开始: %v", err)
		return
	}

	a.statsMu.Lock()
	a.stats = stats
	a.statsMu.Unlock()
}

// getUsageStatsFilePath 获取统计文件路径
func getUsageStatsFilePath() string {
	wd, err := os.Getwd()
	if err != nil {
		return "hotkey_usage_stats.json"
	}
	return filepath.Join(wd, "hotkey_usage_stats.json")
}

// loadUsageStatsFromFile 读取本地统计文件
func loadUsageStatsFromFile() (UsageStats, error) {
	path := getUsageStatsFilePath()
	data, err := os.ReadFile(path)
	if err != nil {
		return UsageStats{}, err
	}

	var stats UsageStats
	if err := json.Unmarshal(data, &stats); err != nil {
		return UsageStats{}, err
	}

	return stats, nil
}

// saveUsageStatsToFile 将统计写入本地文件
func saveUsageStatsToFile(stats UsageStats) error {
	path := getUsageStatsFilePath()
	data, err := json.MarshalIndent(stats, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0644)
}

// hotkeyConvertToWAV 转换为 WAV
func (a *HotkeyApp) hotkeyConvertToWAV(pcmData []byte) []byte {
	buf := &bytes.Buffer{}
	buf.WriteString("RIFF")
	binary.Write(buf, binary.LittleEndian, uint32(36+len(pcmData)))
	buf.WriteString("WAVE")
	buf.WriteString("fmt ")
	binary.Write(buf, binary.LittleEndian, uint32(16))
	binary.Write(buf, binary.LittleEndian, uint16(1))
	binary.Write(buf, binary.LittleEndian, uint16(a.cfg.AudioChannels))
	binary.Write(buf, binary.LittleEndian, uint32(a.cfg.AudioSampleRate))
	binary.Write(buf, binary.LittleEndian, uint32(a.cfg.AudioSampleRate*a.cfg.AudioChannels*2))
	binary.Write(buf, binary.LittleEndian, uint16(a.cfg.AudioChannels*2))
	binary.Write(buf, binary.LittleEndian, uint16(16))
	buf.WriteString("data")
	binary.Write(buf, binary.LittleEndian, uint32(len(pcmData)))
	buf.Write(pcmData)
	return buf.Bytes()
}

// cleanup 清理资源
func (a *HotkeyApp) cleanup() {
	a.closePopup()
	a.stopRecording()
	if a.recognizer != nil {
		a.recognizer.Close()
	}
}

// hotkeyEscapeJS 转义 JS 字符串
func hotkeyEscapeJS(s string) string {
	result := ""
	for _, r := range s {
		switch r {
		case '\'':
			result += "\\'"
		case '\\':
			result += "\\\\"
		case '\n':
			result += "\\n"
		case '\r':
			result += "\\r"
		default:
			result += string(r)
		}
	}
	return result
}

// 记录打开弹窗前的应用
var previousAppName string
var previousAppMu sync.Mutex

// savePreviousApp 保存当前前台应用名称
func savePreviousApp() {
	script := `tell application "System Events" to get name of first application process whose frontmost is true`
	cmd := exec.Command("osascript", "-e", script)
	output, err := cmd.Output()
	if err == nil {
		previousAppMu.Lock()
		previousAppName = strings.TrimSpace(string(output))
		previousAppMu.Unlock()
		log.Printf("记录前台应用: %s", previousAppName)
	}
}

// restoreFocusToPreviousApp 恢复焦点到之前的应用
func restoreFocusToPreviousApp() {
	previousAppMu.Lock()
	appName := previousAppName
	previousAppMu.Unlock()

	if appName == "" {
		return
	}

	escapedApp := strings.ReplaceAll(appName, "\"", "\\\"")
	script := fmt.Sprintf(`tell application "%s" to activate`, escapedApp)
	exec.Command("osascript", "-e", script).Run()
}

// pasteTextToCurrentApp 粘贴文本到当前前台应用（而不是之前记录的应用）
// 这样用户在语音输入过程中切换应用，文本会粘贴到新的应用
func pasteTextToCurrentApp(inputText string) {
	// 转义文本中的特殊字符
	escapedText := strings.ReplaceAll(inputText, "\\", "\\\\")
	escapedText = strings.ReplaceAll(escapedText, "\"", "\\\"")
	escapedText = strings.ReplaceAll(escapedText, "\n", "\\n")

	// 获取当前前台应用（排除我们自己的弹窗）
	currentApp := getCurrentFrontApp()

	// 如果当前前台是我们的弹窗进程，则使用记录的应用
	if currentApp == "funasr-demo" || currentApp == "VoiceInput" {
		previousAppMu.Lock()
		currentApp = previousAppName
		previousAppMu.Unlock()
	}

	var script string
	if currentApp != "" {
		// 粘贴到当前前台应用
		escapedApp := strings.ReplaceAll(currentApp, "\"", "\\\"")
		script = fmt.Sprintf(`
set the clipboard to "%s"
tell application "%s" to activate
delay 0.05
tell application "System Events"
	keystroke "v" using command down
end tell
`, escapedText, escapedApp)
		log.Printf("粘贴到当前应用: %s", currentApp)
	} else {
		// 没有明确的目标应用，直接粘贴
		script = fmt.Sprintf(`
set the clipboard to "%s"
tell application "System Events"
	keystroke "v" using command down
end tell
`, escapedText)
	}

	cmd := exec.Command("osascript", "-e", script)
	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("粘贴失败: %v, 输出: %s", err, string(output))
		return
	}

	log.Println("✓ 文本已粘贴")
}

// getCurrentFrontApp 获取当前前台应用名称
func getCurrentFrontApp() string {
	script := `tell application "System Events" to get name of first application process whose frontmost is true`
	cmd := exec.Command("osascript", "-e", script)
	output, err := cmd.Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(output))
}

// moveWindowToTopRight 使用 AppleScript 将窗口移动到屏幕右上角
func moveWindowToTopRight() {
	// 获取屏幕尺寸，只移动标题为 "ai提示词助手" 的窗口到右上角，并设置最终大小
	script := `
tell application "Finder"
	set screenBounds to bounds of window of desktop
	set screenWidth to item 3 of screenBounds
end tell

-- 窗口尺寸 300x80，右上角间隔100像素
set winWidth to 300
set winHeight to 80
set winX to screenWidth - winWidth - 100
set winY to 100

-- 只移动标题为 VoiceInput 的窗口
tell application "System Events"
	set allProcesses to every process whose visible is true
	repeat with proc in allProcesses
		try
			set allWindows to every window of proc
			repeat with win in allWindows
				if name of win is "ai提示词助手" then
					set position of win to {winX, winY}
					set size of win to {winWidth, winHeight}
					return
				end if
			end repeat
		end try
	end repeat
end tell
`
	cmd := exec.Command("osascript", "-e", script)
	cmd.Run()
}

// restoreFocusAndKeepPopupVisible 恢复焦点到之前的应用，同时保持弹窗可见
func restoreFocusAndKeepPopupVisible() {
	previousAppMu.Lock()
	appName := previousAppName
	previousAppMu.Unlock()

	if appName == "" {
		return
	}

	escapedApp := strings.ReplaceAll(appName, "\"", "\\\"")
	// 激活之前的应用，弹窗会变成背景窗口但仍然可见
	script := fmt.Sprintf(`tell application "%s" to activate`, escapedApp)
	exec.Command("osascript", "-e", script).Run()
}
