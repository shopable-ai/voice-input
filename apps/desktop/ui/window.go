package ui

import (
	"fmt"
	"log"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/app"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/dialog"
	"fyne.io/fyne/v2/widget"
)

// MainWindow 主窗口
type MainWindow struct {
	app    fyne.App
	window fyne.Window

	// UI 组件
	partialText   *widget.Label
	confirmedText *widget.Entry
	startBtn      *widget.Button
	stopBtn       *widget.Button
	langBtn       *widget.Button
	clearBtn      *widget.Button
	fixBtn        *widget.Button
	configBtn     *widget.Button
	statusLabel   *widget.Label

	// 回调函数
	onStart      func()
	onStop       func()
	onLangSwitch func()
	onClear      func()
	onFixPunct   func()
	onConfig     func()
}

// NewMainWindow 创建主窗口
func NewMainWindow() *MainWindow {
	a := app.New()
	w := a.NewWindow("提示词文档")

	mw := &MainWindow{
		app:    a,
		window: w,
	}

	mw.buildUI()
	return mw
}

// buildUI 构建 UI
func (m *MainWindow) buildUI() {
	// 标题
	title := widget.NewLabel("FunASR 离线语音识别")
	title.TextStyle = fyne.TextStyle{Bold: true}
	title.Alignment = fyne.TextAlignCenter

	// 状态标签
	m.statusLabel = widget.NewLabel("状态: 未开始")

	// 实时识别区域
	partialLabel := widget.NewLabel("🎤 识别中（实时）：")
	m.partialText = widget.NewLabel("")
	m.partialText.TextStyle = fyne.TextStyle{Bold: true}
	m.partialText.Wrapping = fyne.TextWrapWord
	partialScroll := container.NewVScroll(m.partialText)
	partialScroll.SetMinSize(fyne.NewSize(750, 100))

	// 已确认文本区域
	confirmedLabel := widget.NewLabel("✅ 已确认文本：")
	m.confirmedText = widget.NewMultiLineEntry()
	m.confirmedText.Wrapping = fyne.TextWrapWord
	m.confirmedText.SetMinRowsVisible(10)

	// 控制按钮
	m.startBtn = widget.NewButton("🎤 开始录音", func() {
		if m.onStart != nil {
			m.onStart()
		}
	})

	m.stopBtn = widget.NewButton("⏹ 停止录音", func() {
		if m.onStop != nil {
			m.onStop()
		}
	})
	m.stopBtn.Disable()

	m.langBtn = widget.NewButton("切换语言 (当前: 中文)", func() {
		if m.onLangSwitch != nil {
			m.onLangSwitch()
		}
	})

	m.clearBtn = widget.NewButton("🗑 清空文本", func() {
		if m.onClear != nil {
			m.onClear()
		}
	})

	m.fixBtn = widget.NewButton("✨ 修复标点", func() {
		if m.onFixPunct != nil {
			m.onFixPunct()
		}
	})

	m.configBtn = widget.NewButton("⚙️ 配置", func() {
		if m.onConfig != nil {
			m.onConfig()
		}
	})

	helpBtn := widget.NewButton("❓ 帮助", func() {
		m.showHelp()
	})

	// 按钮容器
	btnContainer := container.NewHBox(
		m.startBtn,
		m.stopBtn,
		m.langBtn,
		m.clearBtn,
		m.fixBtn,
		m.configBtn,
		helpBtn,
	)

	// 主布局
	content := container.NewVBox(
		title,
		m.statusLabel,
		btnContainer,
		partialLabel,
		partialScroll,
		confirmedLabel,
		m.confirmedText,
	)

	m.window.SetContent(content)
	m.window.Resize(fyne.NewSize(800, 600))
}

// OnStart 设置开始录音回调
func (m *MainWindow) OnStart(callback func()) {
	m.onStart = callback
}

// OnStop 设置停止录音回调
func (m *MainWindow) OnStop(callback func()) {
	m.onStop = callback
}

// OnLangSwitch 设置切换语言回调
func (m *MainWindow) OnLangSwitch(callback func()) {
	m.onLangSwitch = callback
}

// OnClear 设置清空文本回调
func (m *MainWindow) OnClear(callback func()) {
	m.onClear = callback
}

// OnFixPunct 设置修复标点回调
func (m *MainWindow) OnFixPunct(callback func()) {
	m.onFixPunct = callback
}

// OnConfig 设置配置回调
func (m *MainWindow) OnConfig(callback func()) {
	m.onConfig = callback
}

// UpdateStatus 更新状态
func (m *MainWindow) UpdateStatus(status string) {
	m.statusLabel.SetText("状态: " + status)
	m.statusLabel.Refresh()
}

// UpdatePartialText 更新实时文本
func (m *MainWindow) UpdatePartialText(text string) {
	m.partialText.SetText(text)
	m.partialText.Refresh()
}

// UpdateConfirmedText 更新已确认文本
func (m *MainWindow) UpdateConfirmedText(text string) {
	m.confirmedText.SetText(text)
	m.confirmedText.Refresh()
}

// AppendConfirmedText 追加已确认文本
func (m *MainWindow) AppendConfirmedText(text string) {
	current := m.confirmedText.Text
	if current != "" && current[len(current)-1] != '\n' {
		current += "\n"
	}
	m.confirmedText.SetText(current + text)
	m.confirmedText.Refresh()
}

// GetConfirmedText 获取已确认文本
func (m *MainWindow) GetConfirmedText() string {
	return m.confirmedText.Text
}

// EnableStartBtn 启用开始按钮
func (m *MainWindow) EnableStartBtn() {
	m.startBtn.Enable()
	m.stopBtn.Disable()
	m.langBtn.Enable()
}

// EnableStopBtn 启用停止按钮
func (m *MainWindow) EnableStopBtn() {
	m.startBtn.Disable()
	m.stopBtn.Enable()
	m.langBtn.Disable()
}

// UpdateLangBtn 更新语言按钮文本
func (m *MainWindow) UpdateLangBtn(lang string) {
	langName := "中文"
	if lang == "en" {
		langName = "English"
	}
	m.langBtn.SetText(fmt.Sprintf("切换语言 (当前: %s)", langName))
	m.langBtn.Refresh()
}

// ShowError 显示错误对话框
func (m *MainWindow) ShowError(title, message string) {
	dialog.ShowError(fmt.Errorf("%s", message), m.window)
}

// ShowInfo 显示信息对话框
func (m *MainWindow) ShowInfo(title, message string) {
	dialog.ShowInformation(title, message, m.window)
}

// showHelp 显示帮助
func (m *MainWindow) showHelp() {
	helpText := `提示词文档使用说明

基本功能：
1. 点击"开始录音"开始实时语音识别
2. 说话时会在"识别中"区域实时显示识别结果
3. 停顿后识别结果会自动添加到"已确认文本"区域
4. 点击"停止录音"停止识别

语言切换：
- 支持中文和英文识别
- 需要在停止录音状态下切换语言
- 确保已下载对应的语言模型

文本处理：
- 自动智能处理中文空格
- 去除重复识别的文本
- 可手动编辑已确认文本

标点修复：
- 配置 API Key 后可使用 AI 自动修复标点
- 点击"修复标点"手动触发
- 支持自动修复模式（在配置中启用）

配置：
- 点击"配置"按钮设置 API Key
- 可配置 API Base URL 支持本地模型
- 可启用/禁用自动修复功能

注意事项：
- 首次使用需要下载语言模型
- 确保麦克风权限已授权
- 建议在安静环境下使用以获得更好效果
`
	dialog.ShowInformation("帮助", helpText, m.window)
}

// Run 运行应用
func (m *MainWindow) Run() {
	m.window.ShowAndRun()
}

// SetOnClosed 设置窗口关闭回调
func (m *MainWindow) SetOnClosed(callback func()) {
	m.window.SetOnClosed(callback)
}

// ShowConfigDialog 显示配置对话框
func (m *MainWindow) ShowConfigDialog(apiKey, apiBaseURL string, autoFix bool, onSave func(string, string, bool)) {
	apiKeyEntry := widget.NewPasswordEntry()
	apiKeyEntry.SetText(apiKey)
	apiKeyEntry.SetPlaceHolder("输入 API Key")

	apiBaseEntry := widget.NewEntry()
	apiBaseEntry.SetText(apiBaseURL)
	apiBaseEntry.SetPlaceHolder("API Base URL")

	autoFixCheck := widget.NewCheck("自动修复标点", nil)
	autoFixCheck.SetChecked(autoFix)

	form := &widget.Form{
		Items: []*widget.FormItem{
			{Text: "API Key", Widget: apiKeyEntry},
			{Text: "API Base URL", Widget: apiBaseEntry},
			{Text: "自动修复", Widget: autoFixCheck},
		},
	}

	dialog.ShowForm("API 配置", "保存", "取消", form.Items, func(ok bool) {
		if ok && onSave != nil {
			onSave(apiKeyEntry.Text, apiBaseEntry.Text, autoFixCheck.Checked)
		}
	}, m.window)
}

// QueueUpdate 队列更新 UI（线程安全）
func (m *MainWindow) QueueUpdate(fn func()) {
	// Fyne 会自动处理 UI 线程更新
	fn()
}

// LogMessage 记录日志消息
func (m *MainWindow) LogMessage(format string, args ...interface{}) {
	log.Printf(format, args...)
}





