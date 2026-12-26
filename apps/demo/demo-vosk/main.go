package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/app"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/widget"
	"github.com/gordonklaus/portaudio"
	vosk "github.com/alphacep/vosk-api/go"
)

const (
	sampleRate = 16000
	channels   = 1
	bufferSize = 4000
)

// VoskResult 用于解析 Vosk 返回的 JSON 结果
type VoskResult struct {
	Text    string `json:"text"`           // 最终识别结果
	Partial string `json:"partial"`        // 部分识别结果（实时）
	Result []struct {
		Word  string  `json:"word"`
		Start float64 `json:"start"`
		End   float64 `json:"end"`
		Conf  float64 `json:"conf"`
	} `json:"result,omitempty"`
}

type VoskApp struct {
	window         fyne.Window
	textArea       *widget.Entry     // 已确认的文本
	partialLabel   *widget.Label     // 识别中提示标签
	partialText    *widget.Label     // 识别中的文本（改用Label，支持粗体）
	startBtn       *widget.Button
	stopBtn        *widget.Button
	statusLabel    *widget.Label
	fixPunctuationBtn *widget.Button // 修复标点符号按钮
	langSwitchBtn  *widget.Button    // 语言切换按钮

	// 单模型模式（向后兼容）
	model      *vosk.VoskModel
	recognizer *vosk.VoskRecognizer
	
	// 多语言模式（支持中英文切换）
	cnModel      *vosk.VoskModel
	cnRecognizer *vosk.VoskRecognizer
	enModel      *vosk.VoskModel
	enRecognizer *vosk.VoskRecognizer
	hasMultiLang bool   // 是否加载了多个模型
	currentLang  string // 当前使用的语言：cn, en
	
	stream     *portaudio.Stream
	recording  bool
	mu         sync.Mutex
	
	// 用于实时显示
	confirmedText string // 已确认的文本
	partialStr    string // 临时识别的文本字符串
	
	// 去重机制：缓存最近添加的文本和时间
	recentTexts []recentText // 最近识别的文本记录
	recentMu    sync.Mutex   // 保护 recentTexts
	
	// AI API 配置
	apiKey      string // API Key（从环境变量或配置读取）
	apiBaseURL  string // API Base URL（支持 OpenAI 兼容 API）
	autoFix     bool   // 是否自动修复标点符号
	
	// UI 更新 channel（用于从 goroutine 更新 UI）
	uiUpdateChan chan func()
}

// recentText 记录最近识别的文本（用于去重）
type recentText struct {
	text      string
	timestamp int64 // Unix 时间戳（秒）
}

func NewVoskApp() *VoskApp {
	// 从环境变量读取 API 配置
	apiKey := os.Getenv("OPENAI_API_KEY")
	if apiKey == "" {
		apiKey = os.Getenv("AI_API_KEY")
	}
	
	apiBaseURL := os.Getenv("AI_API_BASE_URL")
	if apiBaseURL == "" {
		apiBaseURL = "https://api.openai.com/v1" // 默认 OpenAI API
	}
	
	autoFix := os.Getenv("AUTO_FIX_PUNCTUATION") == "true"
	
	app := &VoskApp{
		recording:    false,
		apiKey:       apiKey,
		apiBaseURL:   apiBaseURL,
		autoFix:      autoFix,
		uiUpdateChan: make(chan func(), 10), // 缓冲 channel，避免阻塞
	}
	
	// 启动 UI 更新处理 goroutine
	go app.uiUpdateHandler()
	
	return app
}

// uiUpdateHandler 处理来自 goroutine 的 UI 更新请求
func (va *VoskApp) uiUpdateHandler() {
	for update := range va.uiUpdateChan {
		// 在主线程中执行更新（Fyne 的某些操作需要在主线程）
		// 使用 fyne.CurrentApp() 确保在主线程
		if fyne.CurrentApp() != nil {
			update()
		}
	}
}

func (va *VoskApp) loadModel(modelPath string) error {
	// 初始化Vosk模型
	model, err := vosk.NewModel(modelPath)
	if err != nil {
		return fmt.Errorf("加载模型失败: %v\n请确保模型路径正确且模型文件完整", err)
	}
	va.model = model

	// 创建识别器
	recognizer, err := vosk.NewRecognizer(model, float64(sampleRate))
	if err != nil {
		return fmt.Errorf("创建识别器失败: %v", err)
	}
	
	// 设置识别器返回部分结果
	recognizer.SetWords(1)
	va.recognizer = recognizer

	return nil
}

// loadMultiLangModels 加载中英文模型（手动切换模式）
func (va *VoskApp) loadMultiLangModels(baseDir string) error {
	// 获取当前工作目录（模型通常在这里）
	workDir, err := os.Getwd()
	if err != nil {
		workDir = baseDir
	}
	
	// 尝试多个可能的目录
	searchDirs := []string{
		workDir,                    // 当前工作目录
		baseDir,                    // 传入的目录
		filepath.Dir(os.Args[0]),   // 程序所在目录
	}
	
	// 查找中文模型
	cnModelPath := ""
	for _, dir := range searchDirs {
		path1 := filepath.Join(dir, "vosk-model-cn-0.22")
		if _, err := os.Stat(path1); err == nil {
			cnModelPath = path1
			log.Printf("找到中文模型: %s", cnModelPath)
			break
		}
		path2 := filepath.Join(dir, "vosk-model-small-cn-0.22")
		if _, err := os.Stat(path2); err == nil {
			cnModelPath = path2
			log.Printf("找到中文模型: %s", cnModelPath)
			break
		}
	}
	
	// 查找英文模型
	enModelPath := ""
	for _, dir := range searchDirs {
		path1 := filepath.Join(dir, "vosk-model-en-us-0.22")
		if _, err := os.Stat(path1); err == nil {
			enModelPath = path1
			log.Printf("找到英文模型: %s", enModelPath)
			break
		}
		path2 := filepath.Join(dir, "vosk-model-small-en-us-0.15")
		if _, err := os.Stat(path2); err == nil {
			enModelPath = path2
			log.Printf("找到英文模型: %s", enModelPath)
			break
		}
	}
	
	if cnModelPath == "" && enModelPath == "" {
		return fmt.Errorf("未找到中英文模型，请至少下载一个模型")
	}
	
	if cnModelPath == "" {
		log.Printf("警告: 未找到中文模型，将只使用英文模型")
	}
	if enModelPath == "" {
		log.Printf("警告: 未找到英文模型，将只使用中文模型")
	}
	
	// 加载中文模型
	if cnModelPath != "" {
		log.Printf("正在加载中文模型: %s", cnModelPath)
		cnModel, err := vosk.NewModel(cnModelPath)
		if err != nil {
			return fmt.Errorf("加载中文模型失败: %v", err)
		}
		va.cnModel = cnModel
		
		cnRecognizer, err := vosk.NewRecognizer(cnModel, float64(sampleRate))
		if err != nil {
			cnModel.Free()
			return fmt.Errorf("创建中文识别器失败: %v", err)
		}
		cnRecognizer.SetWords(1)
		va.cnRecognizer = cnRecognizer
		log.Printf("✓ 中文模型加载成功")
	}
	
	// 加载英文模型
	if enModelPath != "" {
		log.Printf("正在加载英文模型: %s", enModelPath)
		enModel, err := vosk.NewModel(enModelPath)
		if err != nil {
			if va.cnModel != nil {
				va.cnModel.Free()
				va.cnRecognizer.Free()
			}
			return fmt.Errorf("加载英文模型失败: %v", err)
		}
		va.enModel = enModel
		
		enRecognizer, err := vosk.NewRecognizer(enModel, float64(sampleRate))
		if err != nil {
			enModel.Free()
			if va.cnModel != nil {
				va.cnModel.Free()
				va.cnRecognizer.Free()
			}
			return fmt.Errorf("创建英文识别器失败: %v", err)
		}
		enRecognizer.SetWords(1)
		va.enRecognizer = enRecognizer
		log.Printf("✓ 英文模型加载成功")
	}
	
	// 设置语言模式
	if va.cnRecognizer != nil && va.enRecognizer != nil {
		va.hasMultiLang = true
		va.currentLang = "cn" // 默认使用中文
		log.Printf("✓ 已加载中英文模型，支持语言切换（默认：中文）")
	} else if va.cnRecognizer != nil {
		va.hasMultiLang = false
		va.currentLang = "cn"
		log.Printf("⚠ 仅加载了中文模型")
	} else if va.enRecognizer != nil {
		va.hasMultiLang = false
		va.currentLang = "en"
		log.Printf("⚠ 仅加载了英文模型")
	}
	
	return nil
}

// extractEnglishWords 提取文本中的英文单词
func extractEnglishWords(text string) []string {
	words := []string{}
	currentWord := ""
	
	for _, r := range text {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			currentWord += string(r)
		} else {
			if len(currentWord) > 0 {
				words = append(words, currentWord)
				currentWord = ""
			}
		}
	}
	if len(currentWord) > 0 {
		words = append(words, currentWord)
	}
	
	return words
}

// calculateChineseRatio 计算文本中中文字符的比例
func calculateChineseRatio(text string) float64 {
	if text == "" {
		return 0
	}
	runes := []rune(text)
	if len(runes) == 0 {
		return 0
	}
	
	chineseCount := 0
	for _, r := range runes {
		if isChinese(r) {
			chineseCount++
		}
	}
	
	return float64(chineseCount) / float64(len(runes))
}

func (va *VoskApp) startRecording() error {
	va.mu.Lock()
	defer va.mu.Unlock()

	if va.recording {
		return fmt.Errorf("已经在录音中")
	}

	// 初始化PortAudio
	err := portaudio.Initialize()
	if err != nil {
		return fmt.Errorf("初始化音频失败: %v\n请确保麦克风已连接并授予权限", err)
	}

	// 创建音频缓冲区
	buffer := make([]int16, bufferSize)

	// 打开音频流
	stream, err := portaudio.OpenDefaultStream(channels, 0, sampleRate, len(buffer), buffer)
	if err != nil {
		portaudio.Terminate()
		return fmt.Errorf("打开音频流失败: %v\n请检查麦克风设置", err)
	}

	va.stream = stream

	// 开始录音
	err = stream.Start()
	if err != nil {
		stream.Close()
		portaudio.Terminate()
		return fmt.Errorf("开始录音失败: %v", err)
	}

	va.recording = true
	va.updateUI(true)

	// 在后台goroutine中处理音频
	go va.processAudio(buffer)

	return nil
}

func (va *VoskApp) processAudio(buffer []int16) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("音频处理出错: %v", r)
		}

		// 录音循环结束后统一清理音频资源和获取最终结果
		log.Printf("音频处理循环已退出，开始清理资源")

		// 停止并关闭音频流、终止 PortAudio（全部在同一 goroutine 中完成）
		va.mu.Lock()
		stream := va.stream
		va.stream = nil
		va.recording = false
		va.mu.Unlock()

		if stream != nil {
			log.Printf("停止音频流（defer）...")
			_ = stream.Stop()
			log.Printf("关闭音频流（defer）...")
			_ = stream.Close()
		}

		log.Printf("终止 PortAudio（defer）...")
		portaudio.Terminate()

		// 获取最终识别结果
		var currentRecognizer *vosk.VoskRecognizer
		if va.currentLang == "cn" && va.cnRecognizer != nil {
			currentRecognizer = va.cnRecognizer
		} else if va.currentLang == "en" && va.enRecognizer != nil {
			currentRecognizer = va.enRecognizer
		} else if va.recognizer != nil {
			currentRecognizer = va.recognizer
		}

		if currentRecognizer != nil {
			finalJSON := currentRecognizer.FinalResult()
			if len(finalJSON) > 0 {
				va.parseAndUpdateText(string(finalJSON), true)
			}
		}

		// 清空临时文本，只保留确认文本，并更新 UI
		va.partialStr = ""
		if va.textArea != nil {
			va.textArea.SetText(va.confirmedText)
		}
		if va.partialText != nil {
			va.partialText.SetText("")
		}

		va.updateUI(false)
		log.Printf("录音已完全停止（defer）")
	}()

	for {
		// 在读取前检查recording状态和stream是否有效
		va.mu.Lock()
		if !va.recording || va.stream == nil {
			va.mu.Unlock()
			break
		}
		stream := va.stream
		va.mu.Unlock()

		err := stream.Read()
		if err != nil {
			log.Printf("读取音频错误: %v", err)
			// 如果已不再录音，则退出循环，交给 defer 做清理
			va.mu.Lock()
			stillRecording := va.recording
			va.mu.Unlock()
			if !stillRecording {
				break
			}
			continue
		}

		// 将int16转换为字节
		audioData := make([]byte, len(buffer)*2)
		for i, sample := range buffer {
			audioData[i*2] = byte(sample)
			audioData[i*2+1] = byte(sample >> 8)
		}

		// 根据当前语言选择对应的识别器
		var currentRecognizer *vosk.VoskRecognizer
		if va.currentLang == "cn" && va.cnRecognizer != nil {
			currentRecognizer = va.cnRecognizer
		} else if va.currentLang == "en" && va.enRecognizer != nil {
			currentRecognizer = va.enRecognizer
		} else if va.recognizer != nil {
			// 单模型模式
			currentRecognizer = va.recognizer
		}

		if currentRecognizer != nil {
			state := currentRecognizer.AcceptWaveform(audioData)

			var resultJSON []byte
			if state > 0 {
				// 获取最终识别结果
				resultJSON = currentRecognizer.Result()
			} else {
				// 获取部分识别结果
				resultJSON = currentRecognizer.PartialResult()
			}

			// 解析并更新文本
			if len(resultJSON) > 0 {
				va.parseAndUpdateText(string(resultJSON), state > 0)
			}
		}
	}
}

func (va *VoskApp) parseAndUpdateText(resultJSON string, isFinal bool) {
	var result VoskResult
	err := json.Unmarshal([]byte(resultJSON), &result)
	if err != nil {
		log.Printf("解析结果出错: %v, JSON: %s", err, resultJSON)
		return
	}

	if isFinal && result.Text != "" {
		// 最终结果，移除中文空格后添加到确认文本
		cleanedText := removeChineseSpaces(result.Text)
		
		// 检查是否是重复内容（使用时间窗口去重）
		if va.isDuplicate(cleanedText) {
			log.Printf("跳过重复内容（时间窗口去重）: '%s'", cleanedText)
			return
		}
		
		// 记录这次识别结果
		va.addRecentText(cleanedText)
		
		if va.confirmedText != "" && !endsWithNewline(va.confirmedText) {
			va.confirmedText += "\n"
		}
		va.confirmedText += cleanedText
		
		// 如果启用自动修复，异步修复标点符号
		if va.autoFix && va.apiKey != "" {
			go va.fixPunctuationAsync(va.confirmedText)
		}
		
		// 更新确认文本框
		va.textArea.SetText(va.confirmedText)
		va.textArea.CursorRow = len(va.textArea.Text)
		
		// 清空识别中文本（粗体Label）
		va.partialStr = ""
		va.partialText.SetText("")
		
		// 更新状态
		if va.autoFix && va.apiKey != "" {
			va.statusLabel.SetText("状态: 正在录音，自动修复标点符号中...")
		} else {
			va.statusLabel.SetText("状态: 正在录音，请继续说话...")
		}
		
	} else if !isFinal && result.Partial != "" {
		// 部分结果，移除中文空格后实时显示
		va.partialStr = removeChineseSpaces(result.Partial)
		
		// 更新识别中文本（粗体Label）
		va.partialText.SetText(va.partialStr)
		
		// 更新状态栏
		langText := ""
		if va.currentLang == "cn" {
			langText = "中文"
		} else if va.currentLang == "en" {
			langText = "English"
		}
		va.statusLabel.SetText(fmt.Sprintf("识别中 [%s]... (实时: %d 字)", langText, len([]rune(va.partialStr))))
	}
}

// isDuplicate 检查文本是否与最近识别的内容重复（时间窗口：3秒）
func (va *VoskApp) isDuplicate(text string) bool {
	va.recentMu.Lock()
	defer va.recentMu.Unlock()
	
	now := time.Now().Unix()
	windowSize := int64(3) // 3秒时间窗口
	
	// 清理过期的记录（超过3秒）
	validRecords := []recentText{}
	for _, record := range va.recentTexts {
		if now-record.timestamp <= windowSize {
			validRecords = append(validRecords, record)
		}
	}
	va.recentTexts = validRecords
	
	// 检查是否与最近的记录相似（简单文本比较）
	textLower := strings.ToLower(strings.TrimSpace(text))
	for _, record := range va.recentTexts {
		recordLower := strings.ToLower(strings.TrimSpace(record.text))
		// 如果文本完全相同或者非常相似
		if textLower == recordLower {
			log.Printf("检测到重复 - 原文: '%s', 新文本: '%s'", record.text, text)
			return true
		}
		// 简单的包含检查
		if len(textLower) > 5 && len(recordLower) > 5 {
			if strings.Contains(textLower, recordLower) || strings.Contains(recordLower, textLower) {
				log.Printf("检测到相似重复 - 原文: '%s', 新文本: '%s'", record.text, text)
				return true
			}
		}
	}
	
	return false
}

// addRecentText 添加最近识别的文本记录
func (va *VoskApp) addRecentText(text string) {
	va.recentMu.Lock()
	defer va.recentMu.Unlock()
	
	va.recentTexts = append(va.recentTexts, recentText{
		text:      text,
		timestamp: time.Now().Unix(),
	})
	
	// 限制记录数量（最多保留10条）
	if len(va.recentTexts) > 10 {
		va.recentTexts = va.recentTexts[len(va.recentTexts)-10:]
	}
}

func endsWithNewline(s string) bool {
	return len(s) > 0 && s[len(s)-1] == '\n'
}

// removeChineseSpaces 智能移除中文文本中不必要的空格
// 保留英文单词、数字之间的空格，移除汉字之间的空格
func removeChineseSpaces(text string) string {
	if text == "" {
		return text
	}
	
	runes := []rune(text)
	var result []rune
	
	for i := 0; i < len(runes); i++ {
		char := runes[i]
		
		// 如果是空格，判断是否需要保留
		if char == ' ' {
			// 检查空格前后的字符
			if i > 0 && i < len(runes)-1 {
				prevChar := runes[i-1]
				nextChar := runes[i+1]
				
				// 如果空格两边都是汉字，则移除空格
				if isChinese(prevChar) && isChinese(nextChar) {
					continue // 跳过这个空格
				}
				
				// 如果空格两边都是英文字母或数字，保留空格
				if (isAlphanumeric(prevChar) && isAlphanumeric(nextChar)) {
					result = append(result, char)
					continue
				}
				
				// 如果一边是汉字，一边是英文/数字，保留空格
				if (isChinese(prevChar) && isAlphanumeric(nextChar)) ||
				   (isAlphanumeric(prevChar) && isChinese(nextChar)) {
					result = append(result, char)
					continue
				}
			}
			
			// 其他情况保留空格
			result = append(result, char)
		} else {
			// 非空格字符直接添加
			result = append(result, char)
		}
	}
	
	return string(result)
}

// isChinese 判断字符是否为中文汉字
func isChinese(r rune) bool {
	// CJK统一汉字范围
	return (r >= 0x4E00 && r <= 0x9FFF) ||   // 基本汉字
	       (r >= 0x3400 && r <= 0x4DBF) ||   // 扩展A
	       (r >= 0x20000 && r <= 0x2A6DF) || // 扩展B
	       (r >= 0xF900 && r <= 0xFAFF)      // 兼容汉字
}

// isAlphanumeric 判断字符是否为英文字母或数字
func isAlphanumeric(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r)
}

// fixPunctuationAsync 异步修复标点符号（不阻塞 UI）
func (va *VoskApp) fixPunctuationAsync(text string) {
	if text == "" || va.apiKey == "" {
		return
	}
	
	// 如果文本太短，可能不需要修复
	if len([]rune(text)) < 10 {
		return
	}
	
	fixed, err := va.fixPunctuationWithAI(text)
	if err != nil {
		log.Printf("修复标点符号失败: %v", err)
		return
	}
	
	// 通过 channel 在主线程更新 UI
	originalText := text
	select {
	case va.uiUpdateChan <- func() {
		va.mu.Lock()
		defer va.mu.Unlock()
		
		// 只更新如果文本没有变化（避免覆盖用户编辑）
		if va.confirmedText == originalText {
			va.confirmedText = fixed
			va.textArea.SetText(fixed)
			va.statusLabel.SetText("状态: 标点符号已自动修复 ✓")
		}
	}:
	default:
		// channel 已满，跳过更新（避免阻塞）
		log.Printf("UI 更新 channel 已满，跳过更新")
	}
}

// fixPunctuationWithAI 使用 AI API 修复标点符号
func (va *VoskApp) fixPunctuationWithAI(text string) (string, error) {
	if va.apiKey == "" {
		return text, fmt.Errorf("未配置 API Key，请设置 OPENAI_API_KEY 环境变量")
	}
	
	// 构建请求
	requestBody := map[string]interface{}{
		"model": "gpt-3.5-turbo",
		"messages": []map[string]string{
			{
				"role":    "system",
				"content": "你是一个专业的文本编辑助手。请为以下中文语音识别文本添加合适的标点符号（句号、逗号、问号、感叹号等），并修正明显的识别错误。只返回修复后的文本，不要添加任何解释。",
			},
			{
				"role":    "user",
				"content": text,
			},
		},
		"temperature": 0.3,
		"max_tokens": 2000,
	}
	
	jsonData, err := json.Marshal(requestBody)
	if err != nil {
		return text, fmt.Errorf("构建请求失败: %v", err)
	}
	
	// 发送 HTTP 请求
	url := fmt.Sprintf("%s/chat/completions", va.apiBaseURL)
	req, err := http.NewRequest("POST", url, bytes.NewBuffer(jsonData))
	if err != nil {
		return text, fmt.Errorf("创建请求失败: %v", err)
	}
	
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", fmt.Sprintf("Bearer %s", va.apiKey))
	
	client := &http.Client{}
	resp, err := client.Do(req)
	if err != nil {
		return text, fmt.Errorf("请求失败: %v", err)
	}
	defer resp.Body.Close()
	
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return text, fmt.Errorf("API 返回错误 (状态码 %d): %s", resp.StatusCode, string(body))
	}
	
	// 解析响应
	var response struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return text, fmt.Errorf("解析响应失败: %v", err)
	}
	
	if len(response.Choices) == 0 {
		return text, fmt.Errorf("API 返回空结果")
	}
	
	fixedText := strings.TrimSpace(response.Choices[0].Message.Content)
	if fixedText == "" {
		return text, fmt.Errorf("修复后的文本为空")
	}
	
	return fixedText, nil
}

// fixPunctuation 手动修复标点符号（同步，带 UI 反馈）
func (va *VoskApp) fixPunctuation() {
	text := va.textArea.Text
	if text == "" {
		va.statusLabel.SetText("状态: 没有文本需要修复")
		return
	}
	
	if va.apiKey == "" {
		va.statusLabel.SetText("状态: 错误 - 未配置 API Key")
		// 显示配置提示
		va.showAPIKeyDialog()
		return
	}
	
	va.fixPunctuationBtn.Disable()
	va.statusLabel.SetText("状态: 正在修复标点符号，请稍候...")
	
	// 在后台修复
	go func() {
		fixed, err := va.fixPunctuationWithAI(text)
		
		// 通过 channel 在主线程更新 UI
		select {
		case va.uiUpdateChan <- func() {
			va.fixPunctuationBtn.Enable()
			
			if err != nil {
				va.statusLabel.SetText(fmt.Sprintf("状态: 修复失败 - %v", err))
				va.showErrorDialog("修复失败", err.Error())
			} else {
				va.confirmedText = fixed
				va.textArea.SetText(fixed)
				va.statusLabel.SetText("状态: 标点符号修复完成 ✓")
			}
		}:
		default:
			log.Printf("UI 更新 channel 已满，跳过更新")
		}
	}()
}

// showAPIKeyDialog 显示 API Key 配置对话框
func (va *VoskApp) showAPIKeyDialog() {
	apiKeyEntry := widget.NewPasswordEntry()
	apiKeyEntry.SetPlaceHolder("输入 OpenAI API Key 或其他兼容 API Key")
	
	apiBaseEntry := widget.NewEntry()
	apiBaseEntry.SetText(va.apiBaseURL)
	apiBaseEntry.SetPlaceHolder("API Base URL (例如: https://api.openai.com/v1)")
	
	autoFixCheck := widget.NewCheck("自动修复标点符号", func(checked bool) {
		va.autoFix = checked
	})
	autoFixCheck.SetChecked(va.autoFix)
	
	form := container.NewVBox(
		widget.NewLabel("配置 AI API 以启用标点符号修复功能"),
		widget.NewForm(
			widget.NewFormItem("API Key", apiKeyEntry),
			widget.NewFormItem("API Base URL", apiBaseEntry),
		),
		autoFixCheck,
		widget.NewLabel("提示：\n• 设置 OPENAI_API_KEY 环境变量可自动加载\n• 支持 OpenAI 兼容的 API（如本地模型）\n• 自动修复会在识别完成后自动添加标点"),
	)
	
	var dialog *widget.PopUp
	dialog = widget.NewModalPopUp(
		container.NewVBox(
			form,
			container.NewHBox(
				widget.NewButton("保存", func() {
					va.apiKey = apiKeyEntry.Text
					va.apiBaseURL = apiBaseEntry.Text
					if va.apiKey != "" {
						va.statusLabel.SetText("状态: API 配置已保存")
					}
					if dialog != nil {
						dialog.Hide()
					}
				}),
				widget.NewButton("取消", func() {
					if dialog != nil {
						dialog.Hide()
					}
				}),
			),
		),
		va.window.Canvas(),
	)
	dialog.Resize(fyne.NewSize(500, 300))
	dialog.Show()
}

// showErrorDialog 显示错误对话框
func (va *VoskApp) showErrorDialog(title, message string) {
	myApp := fyne.CurrentApp()
	errorWindow := myApp.NewWindow(title)
	errorWindow.SetContent(container.NewVBox(
		widget.NewLabel(message),
		widget.NewButton("确定", func() {
			errorWindow.Close()
		}),
	))
	errorWindow.Resize(fyne.NewSize(400, 200))
	errorWindow.Show()
}

func (va *VoskApp) stopRecording() {
	va.mu.Lock()
	defer va.mu.Unlock()

	if !va.recording {
		return
	}

	log.Printf("开始停止录音（标记状态，不立即关闭流）...")

	// 只标记为不再录音，实际的流关闭和资源清理由 processAudio 的 defer 完成
	va.recording = false

	// UI 提示，实际停止会在后台完成
	va.statusLabel.SetText("状态: 正在停止录音，请稍候...")
}

func (va *VoskApp) updateUI(recording bool) {
	if recording {
		va.startBtn.Disable()
		va.stopBtn.Enable()
		va.langSwitchBtn.Disable() // 录音时禁用切换
		langText := ""
		if va.currentLang == "cn" {
			langText = "中文"
		} else if va.currentLang == "en" {
			langText = "English"
		}
		va.statusLabel.SetText(fmt.Sprintf("状态: 正在录音 [%s]，请说话...", langText))
	} else {
		va.startBtn.Enable()
		va.stopBtn.Disable()
		if va.hasMultiLang {
			va.langSwitchBtn.Enable() // 非录音时启用切换
		}
		va.statusLabel.SetText("状态: 已停止")
	}
}

// switchLanguage 切换识别语言
func (va *VoskApp) switchLanguage() {
	if va.recording {
		va.statusLabel.SetText("状态: 请先停止录音再切换语言")
		return
	}
	
	if !va.hasMultiLang {
		return
	}
	
	// 切换语言
	if va.currentLang == "cn" {
		va.currentLang = "en"
		va.langSwitchBtn.SetText("切换语言 (当前: English)")
		va.statusLabel.SetText("状态: 已切换到 English")
		log.Printf("切换到英文识别模式")
	} else {
		va.currentLang = "cn"
		va.langSwitchBtn.SetText("切换语言 (当前: 中文)")
		va.statusLabel.SetText("状态: 已切换到中文")
		log.Printf("切换到中文识别模式")
	}
}

func (va *VoskApp) setupUI() {
	// 设置中文字体 - 必须在app.New()之前设置
	// 使用项目目录下的思源黑体
	fontPath := filepath.Join(filepath.Dir(os.Args[0]), "SourceHanSansSC-Regular.otf")
	if _, err := os.Stat(fontPath); err == nil {
		os.Setenv("FYNE_FONT", fontPath)
	} else {
		// 备用方案：使用Arial Unicode
		os.Setenv("FYNE_FONT", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf")
	}
	
	myApp := app.New()
	va.window = myApp.NewWindow("Vosk 语音识别 Demo")
	va.window.Resize(fyne.NewSize(800, 600))

	// 标题
	title := widget.NewLabelWithStyle(
		"Vosk 语音识别",
		fyne.TextAlignCenter,
		fyne.TextStyle{Bold: true},
	)

	// 状态标签
	statusText := "状态: 未开始"
	if va.hasMultiLang {
		statusText = "状态: 未开始 (当前: 中文)"
	}
	va.statusLabel = widget.NewLabel(statusText)

	// 识别中文本显示（实时显示，使用粗体Label）
	va.partialLabel = widget.NewLabelWithStyle(
		"🎤 识别中（实时）：",
		fyne.TextAlignLeading,
		fyne.TextStyle{Bold: true},
	)
	
	// 使用Label显示识别中的文本，支持粗体样式
	va.partialText = widget.NewLabelWithStyle(
		"",
		fyne.TextAlignLeading,
		fyne.TextStyle{Bold: true}, // 粗体显示，更醒目
	)
	va.partialText.Wrapping = fyne.TextWrapWord
	va.partialText.TextStyle = fyne.TextStyle{Bold: true} // 确保粗体

	// 已确认文本框
	confirmedLabel := widget.NewLabelWithStyle(
		"✅ 已确认文本：",
		fyne.TextAlignLeading,
		fyne.TextStyle{Bold: true},
	)
	va.textArea = widget.NewMultiLineEntry()
	va.textArea.SetPlaceHolder("说完一句话停顿后，确认的文字会显示在这里...\n\n使用提示:\n1. 点击'开始录音'按钮\n2. 对着麦克风清晰地说话\n3. 上方会实时显示识别内容\n4. 停顿后内容会自动确认到这里\n5. 点击'停止录音'结束识别")
	va.textArea.Wrapping = fyne.TextWrapWord

	// 开始按钮
	va.startBtn = widget.NewButton("开始录音", func() {
		err := va.startRecording()
		if err != nil {
			va.statusLabel.SetText(fmt.Sprintf("错误: %v", err))
			
			// 显示错误对话框
			dialog := widget.NewLabel(err.Error())
			errorWindow := myApp.NewWindow("错误")
			errorWindow.SetContent(container.NewVBox(
				dialog,
				widget.NewButton("确定", func() {
					errorWindow.Close()
				}),
			))
			errorWindow.Resize(fyne.NewSize(400, 200))
			errorWindow.Show()
		}
	})

	// 停止按钮
	va.stopBtn = widget.NewButton("停止录音", func() {
		va.stopRecording()
	})
	va.stopBtn.Disable()

	// 语言切换按钮
	va.langSwitchBtn = widget.NewButton("切换语言 (当前: 中文)", func() {
		va.switchLanguage()
	})
	// 如果只有一个模型，禁用语言切换按钮
	if !va.hasMultiLang {
		va.langSwitchBtn.Disable()
	}

	// 清空按钮
	clearBtn := widget.NewButton("清空文本", func() {
		va.textArea.SetText("")
		va.partialText.SetText("")
		va.confirmedText = ""
		va.partialStr = ""
		va.statusLabel.SetText("状态: 已清空")
	})

	// 修复标点符号按钮
	va.fixPunctuationBtn = widget.NewButton("修复标点", func() {
		va.fixPunctuation()
	})

	// 配置按钮
	configBtn := widget.NewButton("配置 API", func() {
		va.showAPIKeyDialog()
	})

	// 帮助按钮
	helpBtn := widget.NewButton("帮助", func() {
		helpText := `使用说明：

1. 确保麦克风已连接并授予应用权限
2. 点击"开始录音"开始语音识别
3. 清晰地对着麦克风说话
4. 🎤 识别中区域：实时显示你正在说的内容
5. ✅ 已确认区域：停顿后自动确认的文本
6. 点击"停止录音"结束识别

语言切换功能：
• 点击"切换语言"按钮在中文和英文之间切换
• 当前使用的语言会显示在按钮上
• 必须在停止录音状态下才能切换语言
• 录音时只使用当前选择的语言模型
• 说中文请切换到"中文"模式
• 说英文请切换到"English"模式

优点：
• 避免了音译问题（如：Chrome 不会被识别成"库奥默"）
• 识别准确度更高
• 简单明确，不会重复显示

使用建议：
• 说中文时：切换到中文模式
• 说英文时：切换到英文模式
• 中英混合句子：建议分开说
  例如："我要打开"（中文模式） → 切换 → "Chrome"（英文模式）

标点符号修复功能：
• 点击"修复标点"按钮可手动修复标点符号
• 点击"配置 API"设置 AI API（OpenAI 或其他兼容 API）
• 设置环境变量 OPENAI_API_KEY 可自动加载配置
• 启用"自动修复"后，识别完成会自动添加标点
• 支持 OpenAI API 和兼容的本地模型 API

双文本框说明：
• 上方"识别中"区域实时显示识别内容
• 说话时可以立即看到识别结果
• 停顿后内容自动移到"已确认"区域
• 方便及时发现并纠正识别错误

提示：
• 在安静环境中识别率更高
• 距离麦克风20-30cm为佳
• 说话要清晰，不要太快
• 标准模型比小型模型准确率高
• 发现识别错误可以立即重说
• 使用 AI 修复可以改善文本可读性
• 切换语言后再开始录音

常见问题：
• 如果无法识别，检查麦克风权限
• 如果识别不准，尝试使用标准模型
• 识别中文需要切换到中文模式
• 识别英文需要切换到英文模式
• 标点修复需要配置有效的 API Key
• 如果按钮显示灰色，说明只加载了一个模型`

		helpWindow := myApp.NewWindow("帮助")
		helpWindow.SetContent(container.NewVBox(
			widget.NewLabel(helpText),
			widget.NewButton("关闭", func() {
				helpWindow.Close()
			}),
		))
		helpWindow.Resize(fyne.NewSize(600, 550))
		helpWindow.Show()
	})

	// 按钮容器
	buttonBox := container.NewHBox(
		va.startBtn,
		va.stopBtn,
		va.langSwitchBtn,
		clearBtn,
		va.fixPunctuationBtn,
		configBtn,
		helpBtn,
	)

	// 识别中区域（粗体显示，更醒目）
	partialBox := container.NewBorder(
		va.partialLabel,
		nil,
		nil,
		nil,
		container.NewScroll(va.partialText),
	)
	
	// 确认文本区域
	confirmedBox := container.NewBorder(
		confirmedLabel,
		nil,
		nil,
		nil,
		container.NewScroll(va.textArea),
	)
	
	// 主容器 - 上下分割
	content := container.NewBorder(
		container.NewVBox(title, va.statusLabel, buttonBox, partialBox),
		nil,
		nil,
		nil,
		confirmedBox,
	)

	va.window.SetContent(content)

	// 窗口关闭时清理资源
	va.window.SetOnClosed(func() {
		va.cleanup()
	})
}

func (va *VoskApp) cleanup() {
	if va.recording {
		va.stopRecording()
	}
	if va.hasMultiLang || va.cnModel != nil || va.enModel != nil {
		// 清理多语言模型
		if va.cnRecognizer != nil {
			va.cnRecognizer.Free()
		}
		if va.cnModel != nil {
			va.cnModel.Free()
		}
		if va.enRecognizer != nil {
			va.enRecognizer.Free()
		}
		if va.enModel != nil {
			va.enModel.Free()
		}
	} else {
		// 清理单模型
		if va.recognizer != nil {
			va.recognizer.Free()
		}
		if va.model != nil {
			va.model.Free()
		}
	}
	// 关闭 UI 更新 channel
	if va.uiUpdateChan != nil {
		close(va.uiUpdateChan)
	}
}

func (va *VoskApp) Run(modelPath string) error {
	// 尝试自动检测并加载多语言模型
	baseDir := filepath.Dir(modelPath)
	err := va.loadMultiLangModels(baseDir)
	if err != nil {
		// 如果多语言加载失败，回退到单模型模式
		log.Printf("多语言模式加载失败，使用单模型模式: %v", err)
		err = va.loadModel(modelPath)
		if err != nil {
			return err
		}
	} else {
		// 检查是否真的加载了两个模型
		if va.cnRecognizer != nil && va.enRecognizer != nil {
			log.Println("✓ 已加载中英文模型，可通过按钮切换语言")
		} else if va.cnRecognizer != nil {
			log.Println("⚠ 仅加载了中文模型")
		} else if va.enRecognizer != nil {
			log.Println("⚠ 仅加载了英文模型")
		}
	}

	// 设置UI
	va.setupUI()

	// 显示窗口
	va.window.ShowAndRun()

	return nil
}

func main() {
	// 检查命令行参数
	if len(os.Args) < 2 {
		fmt.Println("========================================")
		fmt.Println("  Vosk Speech Recognition Demo - Go")
		fmt.Println("========================================")
		fmt.Println()
		fmt.Println("Usage: vosk-demo <model-path>")
		fmt.Println("Example: vosk-demo ./vosk-model-cn-0.22")
		fmt.Println()
		fmt.Println("Download Vosk Models:")
		fmt.Println("  Chinese: https://alphacephei.com/vosk/models/vosk-model-cn-0.22.zip")
		fmt.Println("  English: https://alphacephei.com/vosk/models/vosk-model-en-us-0.22.zip")
		fmt.Println()
		fmt.Println("Or use download script:")
		fmt.Println("  ./download_model.sh cn        # Chinese standard model (~250MB)")
		fmt.Println("  ./download_model.sh cn-small  # Chinese small model (~50MB)")
		fmt.Println("  ./download_model.sh en        # English model")
		fmt.Println()
		fmt.Println("More info: README.md")
		fmt.Println()
		os.Exit(1)
	}

	modelPath := os.Args[1]

	// 检查模型路径是否存在
	if _, err := os.Stat(modelPath); os.IsNotExist(err) {
		log.Fatalf("Error: Model path not found: %s\n\nPlease download model first:\n  ./download_model.sh cn\n", modelPath)
	}

	// 解析绝对路径
	absModelPath, err := filepath.Abs(modelPath)
	if err != nil {
		log.Fatalf("Error: Failed to resolve model path: %v", err)
	}

	fmt.Println("Starting Vosk Speech Recognition Demo...")
	fmt.Printf("Model path: %s\n", absModelPath)
	fmt.Println("Loading model, please wait...")
	fmt.Println()

	// 创建并运行应用
	app := NewVoskApp()
	if err := app.Run(absModelPath); err != nil {
		log.Fatalf("Error: Application failed: %v", err)
	}
}
