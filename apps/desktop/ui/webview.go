// +build cgo

package ui

import (
	"encoding/json"
	"fmt"
	"log"
	"path/filepath"
	"runtime"
	"sync"

	"github.com/webview/webview_go"
)

// WebViewWindow webview 窗口
type WebViewWindow struct {
	view webview.WebView
	mu   sync.Mutex
	closed bool
	RecognizeOnRelease bool
	streamingStartupError string
	onStreamStart func(int)
	onStreamStop func(int, bool)
	// 回调函数
	onStart      func()
	onStop       func()
	onLangSwitch func(lang string)
	onClear      func()
	onFixPunct   func()
	onConfig     func()
	onClosed     func()
}

// NewWebViewWindow 创建 webview 窗口
func NewWebViewWindow() *WebViewWindow {
	return &WebViewWindow{}
}

// Bind 绑定 JavaScript 函数到 Go
func (w *WebViewWindow) Bind() {
	// 绑定在 LoadHTML 之后进行
}

// LoadHTML 加载 HTML 文件
func (w *WebViewWindow) LoadHTML(htmlPath string) error {
	absPath, err := filepath.Abs(htmlPath)
	if err != nil {
		return fmt.Errorf("获取 HTML 路径失败: %v", err)
	}

	// 使用 file:// 协议加载本地文件
	url := fmt.Sprintf("file://%s", absPath)

	// 创建 webview（使用系统原生 webview，不需要外部浏览器）
	debug := false
	if runtime.GOOS == "darwin" || runtime.GOOS == "windows" {
		debug = true // macOS 和 Windows 默认启用调试
	}

	view := webview.New(debug)
	view.SetTitle("提示词文档")
	view.SetSize(1220, 700, webview.HintNone)
	if w.RecognizeOnRelease {
		view.Init("window.gameJoyPadRecognizesOnRelease = true;")
	}
	if w.onStreamStart != nil {
		startupError, _ := json.Marshal(w.streamingStartupError)
		view.Init(fmt.Sprintf("window.gameJoyPadStreaming = {startupError: %s};", startupError))
		view.Bind("goStartStreaming", w.onStreamStart)
		view.Bind("goStopStreaming", w.onStreamStop)
	}

	w.view = view

	// 绑定 JavaScript 函数
	view.Bind("goStartRecording", func() {
		if w.onStart != nil {
			w.onStart()
		}
	})

	view.Bind("goStopRecording", func() {
		if w.onStop != nil {
			w.onStop()
		}
	})

	view.Bind("goSwitchLanguage", func(lang string) {
		if w.onLangSwitch != nil {
			w.onLangSwitch(lang)
		}
	})

	view.Bind("goClearText", func() {
		if w.onClear != nil {
			w.onClear()
		}
	})

	view.Bind("goFixPunctuation", func() {
		if w.onFixPunct != nil {
			w.onFixPunct()
		}
	})

	view.Bind("goShowConfig", func() {
		if w.onConfig != nil {
			w.onConfig()
		}
	})

	view.Bind("goSaveConfigCallback", func(apiKey, apiBaseURL string, autoFix bool) {
		log.Printf("收到配置保存请求: %s, %s, %v", apiKey, apiBaseURL, autoFix)
	})

	view.Navigate(url)
	return nil
}

// OnStart 设置开始录音回调
func (w *WebViewWindow) OnStart(callback func()) {
	w.onStart = callback
}

// OnStop 设置停止录音回调
func (w *WebViewWindow) OnStop(callback func()) {
	w.onStop = callback
}

// OnLangSwitch 设置切换语言回调
func (w *WebViewWindow) OnLangSwitch(callback func(lang string)) {
	w.onLangSwitch = callback
}

// OnClear 设置清空文本回调
func (w *WebViewWindow) OnClear(callback func()) {
	w.onClear = callback
}

// OnFixPunct 设置修复标点回调
func (w *WebViewWindow) OnFixPunct(callback func()) {
	w.onFixPunct = callback
}

// OnConfig 设置配置回调
func (w *WebViewWindow) OnConfig(callback func()) {
	w.onConfig = callback
}

// SetOnClosed 设置窗口关闭回调
func (w *WebViewWindow) SetOnClosed(callback func()) {
	w.onClosed = callback
}

// UpdateStatus 更新状态
func (w *WebViewWindow) UpdateStatus(status string) {
	if w.view == nil {
		return
	}
	js := fmt.Sprintf(`updateStatus('%s', '');`, escapeJS(status))
	w.view.Eval(js)
}

func (w *WebViewWindow) FinishRemoteRecognition(text, failure string) {
	w.dispatchRecordingUpdate("finishRemoteRecognition", text, failure)
}

func (w *WebViewWindow) BindStreaming(start func(int), stop func(int, bool), startupError string) {
	w.onStreamStart = start
	w.onStreamStop = stop
	w.streamingStartupError = startupError
}

func (w *WebViewWindow) UpdateStreamingPartial(id int, text string) {
	w.dispatchRecordingUpdate("updateStreamingPartial", id, text)
}

func (w *WebViewWindow) FinishStreaming(id int, text, failure string) {
	w.dispatchRecordingUpdate("finishStreaming", id, text, failure)
}

func (w *WebViewWindow) dispatchRecordingUpdate(callback string, values ...any) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.view == nil || w.closed {
		return
	}
	args, err := json.Marshal(values)
	if err != nil {
		return
	}
	w.view.Dispatch(func() {
		w.mu.Lock()
		defer w.mu.Unlock()
		if !w.closed {
			w.view.Eval(fmt.Sprintf("%s(...%s);", callback, args))
		}
	})
}

// UpdatePartialText 更新实时文本
func (w *WebViewWindow) UpdatePartialText(text string) {
	if w.view == nil {
		return
	}
	js := fmt.Sprintf(`updatePartialText('%s');`, escapeJS(text))
	w.view.Eval(js)
}

// UpdateConfirmedText 更新已确认文本
func (w *WebViewWindow) UpdateConfirmedText(text string) {
	if w.view == nil {
		return
	}
	js := fmt.Sprintf(`updateConfirmedText('%s');`, escapeJS(text))
	w.view.Eval(js)
}

// AppendConfirmedText 追加已确认文本
func (w *WebViewWindow) AppendConfirmedText(text string) {
	if w.view == nil {
		return
	}
	js := fmt.Sprintf(`appendConfirmedText('%s');`, escapeJS(text))
	w.view.Eval(js)
}

// GetConfirmedText 获取已确认文本
func (w *WebViewWindow) GetConfirmedText() string {
	if w.view == nil {
		return ""
	}
	w.view.Eval(`getConfirmedText();`)
	// webview_go 的 Eval 可能不返回值，需要通过其他方式获取
	// 这里暂时返回空字符串，实际使用时可以通过 JavaScript 回调获取
	return ""
}

// EnableStartBtn 启用开始按钮
func (w *WebViewWindow) EnableStartBtn() {
	if w.view == nil {
		return
	}
	w.view.Eval(`enableStartBtn();`)
}

// EnableStopBtn 启用停止按钮
func (w *WebViewWindow) EnableStopBtn() {
	if w.view == nil {
		return
	}
	w.view.Eval(`enableStopBtn();`)
}

// UpdateLangBtn 更新语言按钮文本
func (w *WebViewWindow) UpdateLangBtn(lang string) {
	if w.view == nil {
		return
	}
	langName := "中文"
	if lang == "en" {
		langName = "English"
	}
	js := fmt.Sprintf(`updateLangBtn('%s', '%s');`, lang, langName)
	w.view.Eval(js)
}

// ShowError 显示错误对话框
func (w *WebViewWindow) ShowError(title, message string) {
	if w.view == nil {
		log.Printf("错误 [%s]: %s", title, message)
		return
	}
	js := fmt.Sprintf(`showError('%s', '%s');`, escapeJS(title), escapeJS(message))
	w.view.Eval(js)
}

// ShowInfo 显示信息对话框
func (w *WebViewWindow) ShowInfo(title, message string) {
	if w.view == nil {
		log.Printf("信息 [%s]: %s", title, message)
		return
	}
	js := fmt.Sprintf(`showInfo('%s', '%s');`, escapeJS(title), escapeJS(message))
	w.view.Eval(js)
}

// ShowConfigDialog 显示配置对话框
func (w *WebViewWindow) ShowConfigDialog(apiKey, apiBaseURL string, autoFix bool, onSave func(string, string, bool)) {
	if w.view == nil {
		return
	}
	// 将配置传递给 JavaScript
	config := map[string]interface{}{
		"apiKey":    apiKey,
		"apiBaseURL": apiBaseURL,
		"autoFix":   autoFix,
	}
	configJSON, _ := json.Marshal(config)
	js := fmt.Sprintf(`showConfigDialog(%s);`, string(configJSON))
	w.view.Eval(js)

	// 保存回调（通过 JavaScript 回调）
	saveCallback := func(apiKeyStr, apiBaseURLStr string, autoFixBool bool) {
		if onSave != nil {
			onSave(apiKeyStr, apiBaseURLStr, autoFixBool)
		}
	}
	
	// 重新绑定保存回调（每次显示配置对话框时）
	w.view.Bind("goSaveConfigCallback", saveCallback)
}

// QueueUpdate 队列更新 UI（线程安全）
func (w *WebViewWindow) QueueUpdate(fn func()) {
	// webview 需要在主线程执行
	fn()
}

// Run 运行应用
func (w *WebViewWindow) Run() {
	if w.view == nil {
		log.Println("错误: webview 未初始化")
		return
	}
	
	// 运行 webview（阻塞直到窗口关闭）
	w.view.Run()
	w.mu.Lock()
	w.closed = true
	w.mu.Unlock()
	
	if w.onClosed != nil {
		w.onClosed()
	}
	
	// 清理
	w.view.Destroy()
}

// LogMessage 记录日志消息
func (w *WebViewWindow) LogMessage(format string, args ...interface{}) {
	log.Printf(format, args...)
}

// escapeJS 转义 JavaScript 字符串
func escapeJS(s string) string {
	// 简单的转义，转义单引号和反斜杠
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
		case '\t':
			result += "\\t"
		default:
			result += string(r)
		}
	}
	return result
}

// unescapeJS 反转义 JavaScript 字符串
func unescapeJS(s string) string {
	result := ""
	i := 0
	for i < len(s) {
		if s[i] == '\\' && i+1 < len(s) {
			switch s[i+1] {
			case '\\':
				result += "\\"
				i += 2
			case '\'':
				result += "'"
				i += 2
			case 'n':
				result += "\n"
				i += 2
			case 'r':
				result += "\r"
				i += 2
			case 't':
				result += "\t"
				i += 2
			default:
				result += string(s[i])
				i++
			}
		} else {
			result += string(s[i])
			i++
		}
	}
	return result
}
