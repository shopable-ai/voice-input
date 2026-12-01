// +build cgo

package ui

import (
	"fmt"
	"log"
	"path/filepath"
	"sync"

	"github.com/webview/webview_go"
)

// VoicePopupWindow 语音弹窗窗口
type VoicePopupWindow struct {
	view     webview.WebView
	mu       sync.Mutex
	isOpen   bool
	htmlPath string

	// 状态回调
	onOpen  func()
	onClose func()
}

// NewVoicePopupWindow 创建语音弹窗窗口管理器
func NewVoicePopupWindow(htmlPath string) *VoicePopupWindow {
	return &VoicePopupWindow{
		htmlPath: htmlPath,
	}
}

// SetOnOpen 设置打开回调
func (v *VoicePopupWindow) SetOnOpen(callback func()) {
	v.onOpen = callback
}

// SetOnClose 设置关闭回调
func (v *VoicePopupWindow) SetOnClose(callback func()) {
	v.onClose = callback
}

// Toggle 切换弹窗显示/隐藏
func (v *VoicePopupWindow) Toggle() {
	v.mu.Lock()
	defer v.mu.Unlock()

	if v.isOpen {
		v.close()
	} else {
		v.open()
	}
}

// Open 打开弹窗
func (v *VoicePopupWindow) Open() {
	v.mu.Lock()
	defer v.mu.Unlock()

	if !v.isOpen {
		v.open()
	}
}

// Close 关闭弹窗
func (v *VoicePopupWindow) Close() {
	v.mu.Lock()
	defer v.mu.Unlock()

	if v.isOpen {
		v.close()
	}
}

// IsOpen 检查弹窗是否打开
func (v *VoicePopupWindow) IsOpen() bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.isOpen
}

// open 内部打开方法（需要在锁内调用）
func (v *VoicePopupWindow) open() {
	absPath, err := filepath.Abs(v.htmlPath)
	if err != nil {
		log.Printf("获取 voice-popup.html 路径失败: %v", err)
		return
	}

	url := fmt.Sprintf("file://%s", absPath)

	// 创建弹窗 webview
	// 注意：webview 需要在主线程创建和运行
	// 这里我们使用一个 goroutine 来运行弹窗的事件循环
	go func() {
		view := webview.New(false)
		if view == nil {
			log.Println("创建 voice-popup webview 失败")
			return
		}

		v.mu.Lock()
		v.view = view
		v.isOpen = true
		v.mu.Unlock()

		// 设置窗口属性
		view.SetTitle("语音输入")
		view.SetSize(300, 200, webview.HintFixed) // 固定大小

		// 导航到 HTML
		view.Navigate(url)

		// 绑定关闭函数
		view.Bind("goClosePopup", func() {
			view.Terminate()
		})

		log.Println("✓ 语音弹窗已打开")

		if v.onOpen != nil {
			v.onOpen()
		}

		// 运行事件循环（阻塞直到窗口关闭）
		view.Run()

		// 窗口关闭后清理
		v.mu.Lock()
		v.view = nil
		v.isOpen = false
		v.mu.Unlock()

		view.Destroy()

		log.Println("✓ 语音弹窗已关闭")

		if v.onClose != nil {
			v.onClose()
		}
	}()
}

// close 内部关闭方法（需要在锁内调用）
func (v *VoicePopupWindow) close() {
	if v.view != nil {
		v.view.Terminate()
	}
}

// UpdateRealtimeText 更新实时识别文本
func (v *VoicePopupWindow) UpdateRealtimeText(text string) {
	v.mu.Lock()
	defer v.mu.Unlock()

	if v.view != nil && v.isOpen {
		js := fmt.Sprintf(`updateRealtimeText('%s');`, escapeJS(text))
		v.view.Eval(js)
	}
}

// UpdateStatus 更新状态文本
func (v *VoicePopupWindow) UpdateStatus(status string) {
	v.mu.Lock()
	defer v.mu.Unlock()

	if v.view != nil && v.isOpen {
		js := fmt.Sprintf(`updateStatus('%s');`, escapeJS(status))
		v.view.Eval(js)
	}
}

// SetPopupState 设置弹窗状态 ("active", "idle", "error")
func (v *VoicePopupWindow) SetPopupState(state string) {
	v.mu.Lock()
	defer v.mu.Unlock()

	if v.view != nil && v.isOpen {
		js := fmt.Sprintf(`setPopupState('%s');`, escapeJS(state))
		v.view.Eval(js)
	}
}




