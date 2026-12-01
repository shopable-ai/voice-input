// +build standalone

package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/gordonklaus/portaudio"
	"github.com/gorilla/websocket"
)

const (
	sampleRate = 16000
	channels   = 1
	bufferSize = 4000
)

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

// ASRMode 识别模式
type ASRMode string

const (
	ModeLocal  ASRMode = "local"  // 本地 FunASR 服务
	ModeCloud  ASRMode = "cloud"  // 云端 API
	ModeSimple ASRMode = "simple" // 简化模式（仅支持基本功能，无需外部服务）
)

// ASRService 语音识别服务接口
type ASRService interface {
	Recognize(audioData []byte, lang string) (text string, isFinal bool, err error)
	Init() error
	Close() error
}

// SimpleASRService 简化的识别服务（用于演示，实际不进行真实识别）
type SimpleASRService struct {
	enabled bool
}

func (s *SimpleASRService) Init() error {
	log.Println("使用简化模式：仅用于演示 UI，不进行真实语音识别")
	log.Println("如需真实识别，请配置 FunASR 服务或云端 API")
	s.enabled = true
	return nil
}

func (s *SimpleASRService) Recognize(audioData []byte, lang string) (text string, isFinal bool, err error) {
	// 简化模式：不进行真实识别，仅返回示例文本
	// 实际应用中应该删除此实现，使用真实的 ASR 服务
	return "", false, nil
}

func (s *SimpleASRService) Close() error {
	return nil
}

// LocalASRService 本地 FunASR 服务
type LocalASRService struct {
	apiURL string
}

func (s *LocalASRService) Init() error {
	// 检测 FunASR 服务是否可用
	resp, err := http.Get(fmt.Sprintf("%s/health", s.apiURL))
	if err != nil {
		return fmt.Errorf("无法连接到 FunASR 服务: %v", err)
	}
	defer resp.Body.Close()
	
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("FunASR 服务状态异常: %d", resp.StatusCode)
	}
	
	log.Printf("✓ 已连接到 FunASR 服务: %s", s.apiURL)
	return nil
}

func (s *LocalASRService) Recognize(audioData []byte, lang string) (text string, isFinal bool, err error) {
	// 调用本地 FunASR API
	// 注意：这里需要根据实际的 FunASR API 进行调整
	url := fmt.Sprintf("%s/recognize", s.apiURL)
	
	req, err := http.NewRequest("POST", url, bytes.NewBuffer(audioData))
	if err != nil {
		return "", false, err
	}
	
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("X-Language", lang)
	
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", false, err
	}
	defer resp.Body.Close()
	
	var result struct {
		Text    string `json:"text"`
		IsFinal bool   `json:"is_final"`
	}
	
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return "", false, err
	}
	
	return result.Text, result.IsFinal, nil
}

func (s *LocalASRService) Close() error {
	return nil
}

// CloudASRService 云端 ASR 服务（支持阿里云、腾讯云等）
type CloudASRService struct {
	apiKey    string
	apiURL    string
	provider  string // aliyun, tencent, etc.
}

func (s *CloudASRService) Init() error {
	if s.apiKey == "" {
		return fmt.Errorf("未配置云端 API Key")
	}
	log.Printf("✓ 使用云端 ASR 服务: %s", s.provider)
	return nil
}

func (s *CloudASRService) Recognize(audioData []byte, lang string) (text string, isFinal bool, err error) {
	// 调用云端 API
	// 这里需要根据具体的云服务提供商实现
	return "", false, fmt.Errorf("云端服务暂未实现")
}

func (s *CloudASRService) Close() error {
	return nil
}

var (
	asrService ASRService
	aiConfig   AIAPIConfig
	configMu   sync.RWMutex
)

type AIAPIConfig struct {
	APIKey  string `json:"api_key"`
	BaseURL string `json:"base_url"`
	AutoFix bool   `json:"auto_fix"`
}

func init() {
	// 初始化配置
	aiConfig = AIAPIConfig{
		APIKey:  os.Getenv("OPENAI_API_KEY"),
		BaseURL: os.Getenv("AI_API_BASE_URL"),
		AutoFix: os.Getenv("AUTO_FIX_PUNCTUATION") == "true",
	}
	
	if aiConfig.BaseURL == "" {
		aiConfig.BaseURL = "https://api.openai.com/v1"
	}
	
	// 初始化 ASR 服务
	initASRService()
}

func initASRService() {
	mode := os.Getenv("ASR_MODE")
	
	switch ASRMode(mode) {
	case ModeLocal:
		apiURL := os.Getenv("FUNASR_API_URL")
		if apiURL == "" {
			apiURL = "http://localhost:10095"
		}
		service := &LocalASRService{apiURL: apiURL}
		if err := service.Init(); err != nil {
			log.Printf("警告: 本地服务初始化失败: %v", err)
			log.Println("切换到简化模式")
			asrService = &SimpleASRService{}
			asrService.Init()
		} else {
			asrService = service
		}
		
	case ModeCloud:
		service := &CloudASRService{
			apiKey:   os.Getenv("CLOUD_ASR_API_KEY"),
			apiURL:   os.Getenv("CLOUD_ASR_API_URL"),
			provider: os.Getenv("CLOUD_ASR_PROVIDER"),
		}
		if err := service.Init(); err != nil {
			log.Printf("警告: 云端服务初始化失败: %v", err)
			log.Println("切换到简化模式")
			asrService = &SimpleASRService{}
			asrService.Init()
		} else {
			asrService = service
		}
		
	default:
		// 默认使用简化模式
		log.Println("使用简化模式（仅 UI 演示）")
		asrService = &SimpleASRService{}
		asrService.Init()
	}
}

// WebSocket 客户端
type WSClient struct {
	conn        *websocket.Conn
	stream      *portaudio.Stream
	recording   bool
	currentLang string
	mu          sync.Mutex
	
	recentTexts []recentText
	recentMu    sync.Mutex
}

type recentText struct {
	text      string
	timestamp int64
}

func handleWebSocket(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("WebSocket 升级失败: %v", err)
		return
	}
	defer conn.Close()
	
	client := &WSClient{
		conn:        conn,
		currentLang: "cn",
		recording:   false,
	}
	
	log.Println("WebSocket 客户端已连接")
	
	for {
		messageType, message, err := conn.ReadMessage()
		if err != nil {
			log.Printf("读取消息错误: %v", err)
			break
		}
		
		if messageType == websocket.TextMessage {
			var cmd map[string]interface{}
			if err := json.Unmarshal(message, &cmd); err != nil {
				log.Printf("解析命令错误: %v", err)
				continue
			}
			
			client.handleCommand(cmd)
		}
	}
	
	if client.recording {
		client.stopRecording()
	}
}

func (c *WSClient) handleCommand(cmd map[string]interface{}) {
	action, ok := cmd["action"].(string)
	if !ok {
		c.sendError("无效的命令格式")
		return
	}
	
	switch action {
	case "start_recording":
		lang, _ := cmd["language"].(string)
		if lang == "" {
			lang = "cn"
		}
		c.currentLang = lang
		
		if err := c.startRecording(); err != nil {
			c.sendError(fmt.Sprintf("开始录音失败: %v", err))
		} else {
			c.sendStatus("recording", "正在录音...")
		}
		
	case "stop_recording":
		c.stopRecording()
		c.sendStatus("stopped", "已停止录音")
		
	case "switch_language":
		lang, _ := cmd["language"].(string)
		if lang != "" {
			c.currentLang = lang
			c.sendStatus("language_switched", fmt.Sprintf("已切换到: %s", lang))
		}
		
	case "fix_punctuation":
		text, _ := cmd["text"].(string)
		go c.fixPunctuation(text)
		
	case "update_config":
		configData, _ := cmd["config"].(map[string]interface{})
		c.updateConfig(configData)
	}
}

func (c *WSClient) startRecording() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	
	if c.recording {
		return fmt.Errorf("已经在录音中")
	}
	
	if err := portaudio.Initialize(); err != nil {
		return fmt.Errorf("初始化音频失败: %v", err)
	}
	
	buffer := make([]int16, bufferSize)
	
	stream, err := portaudio.OpenDefaultStream(channels, 0, sampleRate, len(buffer), buffer)
	if err != nil {
		portaudio.Terminate()
		return fmt.Errorf("打开音频流失败: %v", err)
	}
	
	if err := stream.Start(); err != nil {
		stream.Close()
		portaudio.Terminate()
		return fmt.Errorf("开始录音失败: %v", err)
	}
	
	c.stream = stream
	c.recording = true
	
	go c.processAudio(buffer)
	
	return nil
}

func (c *WSClient) processAudio(buffer []int16) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("音频处理出错: %v", r)
		}
		
		c.mu.Lock()
		stream := c.stream
		c.stream = nil
		c.recording = false
		c.mu.Unlock()
		
		if stream != nil {
			stream.Stop()
			stream.Close()
		}
		
		portaudio.Terminate()
		log.Println("音频处理已停止")
	}()
	
	// 用于累积音频数据
	var audioBuffer []byte
	lastSendTime := time.Now()
	
	for {
		c.mu.Lock()
		if !c.recording || c.stream == nil {
			c.mu.Unlock()
			break
		}
		stream := c.stream
		c.mu.Unlock()
		
		if err := stream.Read(); err != nil {
			log.Printf("读取音频错误: %v", err)
			continue
		}
		
		// 将 int16 转换为字节
		audioData := make([]byte, len(buffer)*2)
		for i, sample := range buffer {
			audioData[i*2] = byte(sample)
			audioData[i*2+1] = byte(sample >> 8)
		}
		
		// 累积音频数据
		audioBuffer = append(audioBuffer, audioData...)
		
		// 每隔一定时间或累积足够数据后发送识别请求
		if time.Since(lastSendTime) > 500*time.Millisecond || len(audioBuffer) > 32000 {
			go c.recognizeAudio(audioBuffer, false)
			audioBuffer = nil
			lastSendTime = time.Now()
		}
	}
	
	// 处理剩余的音频数据
	if len(audioBuffer) > 0 {
		c.recognizeAudio(audioBuffer, true)
	}
}

func (c *WSClient) recognizeAudio(audioData []byte, isFinal bool) {
	text, final, err := asrService.Recognize(audioData, c.currentLang)
	if err != nil {
		log.Printf("识别错误: %v", err)
		return
	}
	
	if text != "" {
		if final || isFinal {
			c.sendFinalResult(text)
		} else {
			c.sendPartialResult(text)
		}
	}
}

func (c *WSClient) stopRecording() {
	c.mu.Lock()
	defer c.mu.Unlock()
	
	if !c.recording {
		return
	}
	
	c.recording = false
}

// 其他辅助函数保持不变...
func (c *WSClient) fixPunctuation(text string) {
	if text == "" {
		c.sendError("没有文本需要修复")
		return
	}
	
	configMu.RLock()
	apiKey := aiConfig.APIKey
	baseURL := aiConfig.BaseURL
	configMu.RUnlock()
	
	if apiKey == "" {
		c.sendError("未配置 API Key")
		return
	}
	
	c.sendStatus("fixing", "正在修复标点符号...")
	
	fixed, err := fixPunctuationWithAI(text, apiKey, baseURL)
	if err != nil {
		c.sendError(fmt.Sprintf("修复失败: %v", err))
		return
	}
	
	c.sendMessage(map[string]interface{}{
		"type": "punctuation_fixed",
		"text": fixed,
	})
}

func fixPunctuationWithAI(text, apiKey, baseURL string) (string, error) {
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
		"max_tokens":  2000,
	}
	
	jsonData, err := json.Marshal(requestBody)
	if err != nil {
		return text, err
	}
	
	url := fmt.Sprintf("%s/chat/completions", baseURL)
	req, err := http.NewRequest("POST", url, bytes.NewBuffer(jsonData))
	if err != nil {
		return text, err
	}
	
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", fmt.Sprintf("Bearer %s", apiKey))
	
	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return text, err
	}
	defer resp.Body.Close()
	
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return text, fmt.Errorf("API 返回错误 (状态码 %d): %s", resp.StatusCode, string(body))
	}
	
	var response struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return text, err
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

func (c *WSClient) updateConfig(configData map[string]interface{}) {
	configMu.Lock()
	defer configMu.Unlock()
	
	if apiKey, ok := configData["api_key"].(string); ok {
		aiConfig.APIKey = apiKey
	}
	if baseURL, ok := configData["base_url"].(string); ok {
		aiConfig.BaseURL = baseURL
	}
	if autoFix, ok := configData["auto_fix"].(bool); ok {
		aiConfig.AutoFix = autoFix
	}
	
	c.sendStatus("config_updated", "配置已更新")
}

func (c *WSClient) sendMessage(data map[string]interface{}) {
	if c.conn == nil {
		return
	}
	
	jsonData, err := json.Marshal(data)
	if err != nil {
		log.Printf("序列化消息错误: %v", err)
		return
	}
	
	if err := c.conn.WriteMessage(websocket.TextMessage, jsonData); err != nil {
		log.Printf("发送消息错误: %v", err)
	}
}

func (c *WSClient) sendStatus(status, message string) {
	c.sendMessage(map[string]interface{}{
		"type":    "status",
		"status":  status,
		"message": message,
	})
}

func (c *WSClient) sendError(message string) {
	c.sendMessage(map[string]interface{}{
		"type":    "error",
		"message": message,
	})
}

func (c *WSClient) sendPartialResult(text string) {
	cleanedText := removeChineseSpaces(text)
	
	c.sendMessage(map[string]interface{}{
		"type": "partial_result",
		"text": cleanedText,
	})
}

func (c *WSClient) sendFinalResult(text string) {
	cleanedText := removeChineseSpaces(text)
	
	if c.isDuplicate(cleanedText) {
		log.Printf("跳过重复内容: '%s'", cleanedText)
		return
	}
	
	c.addRecentText(cleanedText)
	
	c.sendMessage(map[string]interface{}{
		"type": "final_result",
		"text": cleanedText,
	})
	
	configMu.RLock()
	autoFix := aiConfig.AutoFix
	apiKey := aiConfig.APIKey
	configMu.RUnlock()
	
	if autoFix && apiKey != "" && len([]rune(cleanedText)) >= 10 {
		go c.fixPunctuation(cleanedText)
	}
}

func (c *WSClient) isDuplicate(text string) bool {
	c.recentMu.Lock()
	defer c.recentMu.Unlock()
	
	now := time.Now().Unix()
	windowSize := int64(3)
	
	validRecords := []recentText{}
	for _, record := range c.recentTexts {
		if now-record.timestamp <= windowSize {
			validRecords = append(validRecords, record)
		}
	}
	c.recentTexts = validRecords
	
	textLower := strings.ToLower(strings.TrimSpace(text))
	for _, record := range c.recentTexts {
		recordLower := strings.ToLower(strings.TrimSpace(record.text))
		if textLower == recordLower {
			return true
		}
		if len(textLower) > 5 && len(recordLower) > 5 {
			if strings.Contains(textLower, recordLower) || strings.Contains(recordLower, textLower) {
				return true
			}
		}
	}
	
	return false
}

func (c *WSClient) addRecentText(text string) {
	c.recentMu.Lock()
	defer c.recentMu.Unlock()
	
	c.recentTexts = append(c.recentTexts, recentText{
		text:      text,
		timestamp: time.Now().Unix(),
	})
	
	if len(c.recentTexts) > 10 {
		c.recentTexts = c.recentTexts[len(c.recentTexts)-10:]
	}
}

func removeChineseSpaces(text string) string {
	if text == "" {
		return text
	}
	
	runes := []rune(text)
	var result []rune
	
	for i := 0; i < len(runes); i++ {
		char := runes[i]
		
		if char == ' ' {
			if i > 0 && i < len(runes)-1 {
				prevChar := runes[i-1]
				nextChar := runes[i+1]
				
				if isChinese(prevChar) && isChinese(nextChar) {
					continue
				}
				
				if isAlphanumeric(prevChar) && isAlphanumeric(nextChar) {
					result = append(result, char)
					continue
				}
				
				if (isChinese(prevChar) && isAlphanumeric(nextChar)) ||
					(isAlphanumeric(prevChar) && isChinese(nextChar)) {
					result = append(result, char)
					continue
				}
			}
			
			result = append(result, char)
		} else {
			result = append(result, char)
		}
	}
	
	return string(result)
}

func isChinese(r rune) bool {
	return (r >= 0x4E00 && r <= 0x9FFF) ||
		(r >= 0x3400 && r <= 0x4DBF) ||
		(r >= 0x20000 && r <= 0x2A6DF) ||
		(r >= 0xF900 && r <= 0xFAFF)
}

func isAlphanumeric(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r)
}

func serveHome(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	http.ServeFile(w, r, "index.html")
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	
	http.HandleFunc("/", serveHome)
	http.HandleFunc("/ws", handleWebSocket)
	
	addr := fmt.Sprintf(":%s", port)
	log.Println("======================================")
	log.Println("  FunASR 语音识别服务")
	log.Println("======================================")
	log.Printf("服务地址: http://localhost%s", addr)
	log.Printf("ASR 模式: %s", os.Getenv("ASR_MODE"))
	log.Println("======================================")
	log.Println("")
	log.Println("提示: 无需 Docker!")
	log.Println("• 简化模式: 直接运行，仅演示 UI")
	log.Println("• 本地模式: 可选安装 FunASR 服务")
	log.Println("• 云端模式: 使用云端 API")
	log.Println("")
	log.Println("按 Ctrl+C 停止服务")
	log.Println("======================================")
	
	if err := http.ListenAndServe(addr, nil); err != nil {
		log.Fatal("启动服务器失败:", err)
	}
}


