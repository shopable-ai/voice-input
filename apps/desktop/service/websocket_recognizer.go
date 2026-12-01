package service

import (
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// WebSocketRecognizer WebSocket 模式的识别器
// 使用 FunASR Runtime SDK 的 WebSocket 接口
type WebSocketRecognizer struct {
	url       string
	conn      *websocket.Conn
	mu        sync.Mutex
	isStarted bool
	lang      string
	
	// 健康检查缓存，避免频繁检查
	lastHealthCheck   time.Time
	lastHealthResult  bool
	healthCheckMu     sync.Mutex
	healthCheckCache  time.Duration // 缓存时间：5秒
}

// NewWebSocketRecognizer 创建 WebSocket 识别器
func NewWebSocketRecognizer(url string) *WebSocketRecognizer {
	return &WebSocketRecognizer{
		url:              url,
		healthCheckCache: 5 * time.Second, // 5秒内不重复检查
	}
}

// StartStream 开始流式识别
func (r *WebSocketRecognizer) StartStream(lang string) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	// 如果连接已存在，尝试复用现有连接
	if r.isStarted && r.conn != nil {
		log.Println("尝试复用现有的 WebSocket 连接")
		r.lang = lang
		
	// 发送初始化消息（FunASR Runtime SDK 协议）
	// 使用 online 模式（纯实时识别，更稳定，2pass 模式存在 segfault 问题）
	initMsg := map[string]interface{}{
		"mode":           "online",     // online 模式：纯实时识别，更稳定
		"chunk_size":     []int{5, 10, 5}, // 分块大小
		"wav_name":       "stream",     // 音频流名称
		"is_speaking":    true,         // 开始说话
		"chunk_interval": 10,           // 分块间隔（毫秒）
		"audio_fs":       16000,        // 采样率
	}
	
	// 尝试发送初始化消息，如果失败则说明连接已断开，需要重新连接
	if err := r.conn.WriteJSON(initMsg); err != nil {
		log.Printf("复用连接失败（连接可能已断开），将重新连接: %v", err)
		r.conn.Close()
		r.conn = nil
		r.isStarted = false
		// 继续执行下面的重新连接逻辑
	} else {
		log.Println("✓ WebSocket 流式识别已重新启动（复用连接）")
		return nil
	}
	}

	// 连接 WebSocket（新建或重新连接）
	log.Printf("正在连接 WebSocket: %s", r.url)
	conn, _, err := websocket.DefaultDialer.Dial(r.url, nil)
	if err != nil {
		return fmt.Errorf("failed to connect to WebSocket: %w", err)
	}
	r.conn = conn
	r.lang = lang

	// 发送初始化消息（FunASR Runtime SDK 协议）
	// 使用 online 模式（纯实时识别，更稳定，2pass 模式存在 segfault 问题）
	initMsg2 := map[string]interface{}{
		"mode":           "online",     // online 模式：纯实时识别，更稳定
		"chunk_size":     []int{5, 10, 5}, // 分块大小
		"wav_name":       "stream",     // 音频流名称
		"is_speaking":    true,         // 开始说话
		"chunk_interval": 10,           // 分块间隔（毫秒）
		"audio_fs":       16000,        // 采样率
	}

	if err := r.conn.WriteJSON(initMsg2); err != nil {
		r.conn.Close()
		r.conn = nil
		return fmt.Errorf("failed to send init message: %w", err)
	}

	r.isStarted = true
	log.Println("WebSocket 流式识别已启动")
	return nil
}

// SendAudio 发送音频数据
func (r *WebSocketRecognizer) SendAudio(audioData []byte) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	if !r.isStarted || r.conn == nil {
		return fmt.Errorf("stream not started")
	}

	// 发送二进制音频数据（PCM 格式）
	if err := r.conn.WriteMessage(websocket.BinaryMessage, audioData); err != nil {
		return fmt.Errorf("failed to send audio: %w", err)
	}

	return nil
}

// ReceiveResult 接收识别结果
func (r *WebSocketRecognizer) ReceiveResult() (*StreamResult, error) {
	r.mu.Lock()
	conn := r.conn
	isStarted := r.isStarted
	r.mu.Unlock()

	if conn == nil || !isStarted {
		return nil, fmt.Errorf("connection not established")
	}

	// 使用匿名函数和 recover 捕获可能的 panic
	var message []byte
	var err error
	func() {
		defer func() {
			if p := recover(); p != nil {
				log.Printf("WebSocket 读取时发生 panic: %v", p)
				err = fmt.Errorf("websocket read panic: %v", p)
			}
		}()
		
		// 设置读取超时（60秒，匹配服务器超时设置）
		conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		_, message, err = conn.ReadMessage()
	}()

	if err != nil {
		// 再次检查连接状态
		r.mu.Lock()
		connStillValid := r.conn != nil && r.isStarted
		r.mu.Unlock()
		
		if !connStillValid {
			return nil, fmt.Errorf("connection closed")
		}
		
		// 如果是 panic 错误，直接返回
		if strings.Contains(err.Error(), "panic") {
			return nil, err
		}
		
		if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
			return nil, fmt.Errorf("websocket closed unexpectedly: %w", err)
		}
		// 超时或其他错误
		return nil, err
	}

	// 解析 JSON 结果
	var rawResult map[string]interface{}
	if err := json.Unmarshal(message, &rawResult); err != nil {
		return nil, fmt.Errorf("failed to parse result: %w", err)
	}

	// 构造 StreamResult
	result := &StreamResult{
		Timestamp: time.Now().Unix(),
	}

	// 提取 mode 字段
	if mode, ok := rawResult["mode"].(string); ok {
		result.Mode = mode
		// 判断是否是最终结果
		// online 模式下，每个结果都是实时的，没有最终结果的概念
		// 但可以通过 is_final 字段或其他方式判断
		result.IsFinal = (mode == "2pass-offline")
	}
	
	// 检查 is_final 字段（某些模式下会有这个字段）
	if isFinal, ok := rawResult["is_final"].(bool); ok && isFinal {
		result.IsFinal = true
	}

	// 提取 text 字段
	if text, ok := rawResult["text"].(string); ok {
		result.Text = text
	}

	return result, nil
}

// SendEndSignal 发送结束信号，告诉服务器音频已结束，请返回最终结果
// 注意：这个方法不会关闭连接，需要等待服务器返回最终结果后再调用 StopStream
func (r *WebSocketRecognizer) SendEndSignal() error {
	r.mu.Lock()
	defer r.mu.Unlock()

	if !r.isStarted || r.conn == nil {
		return nil
	}

	// 发送结束消息，告诉服务器音频已结束
	endMsg := map[string]interface{}{
		"is_speaking": false,
	}
	if err := r.conn.WriteJSON(endMsg); err != nil {
		log.Printf("发送结束信号失败: %v", err)
		return err
	}

	log.Println("已发送音频结束信号 (is_speaking: false)")
	return nil
}

// StopStream 停止流式识别并关闭连接
func (r *WebSocketRecognizer) StopStream() error {
	r.mu.Lock()
	defer r.mu.Unlock()

	if !r.isStarted || r.conn == nil {
		return nil
	}

	// 关闭连接
	r.conn.Close()
	r.conn = nil
	r.isStarted = false

	log.Println("WebSocket 流式识别已停止")
	return nil
}

// Close 关闭连接
func (r *WebSocketRecognizer) Close() error {
	return r.StopStream()
}

// HealthCheck 健康检查
// 使用轻量级的 TCP 端口检查，而不是建立完整的 WebSocket 连接
// 添加缓存机制，避免频繁检查导致服务器压力过大
func (r *WebSocketRecognizer) HealthCheck() error {
	r.healthCheckMu.Lock()
	defer r.healthCheckMu.Unlock()
	
	// 检查缓存：如果最近检查过且结果正常，直接返回
	now := time.Now()
	if r.lastHealthResult && now.Sub(r.lastHealthCheck) < r.healthCheckCache {
		// 缓存有效，直接返回成功
		return nil
	}
	
	// 需要执行健康检查
	parsedURL, err := url.Parse(r.url)
	if err != nil {
		return fmt.Errorf("解析 URL 失败: %w", err)
	}

	// 获取主机和端口（parsedURL.Host 已经包含 host:port）
	address := parsedURL.Host
	if address == "" {
		return fmt.Errorf("URL 中没有有效的主机地址")
	}
	
	// 如果没有端口，根据协议设置默认端口
	if !strings.Contains(address, ":") {
		if parsedURL.Scheme == "wss" || parsedURL.Scheme == "https" {
			address = net.JoinHostPort(address, "443")
		} else {
			address = net.JoinHostPort(address, "80")
		}
	}

	// 使用 TCP 连接测试（轻量级，只检查端口是否在监听）
	conn, err := net.DialTimeout("tcp", address, 2*time.Second)
	if err != nil {
		// 检查失败，更新缓存
		r.lastHealthCheck = now
		r.lastHealthResult = false
		return fmt.Errorf("无法连接到服务器 %s: %w", address, err)
	}
	conn.Close()

	// 检查成功，更新缓存
	r.lastHealthCheck = now
	r.lastHealthResult = true
	return nil
}

// Recognize HTTP 模式的方法，WebSocket 模式不支持
func (r *WebSocketRecognizer) Recognize(audioData []byte, lang string) (*RecognitionResult, error) {
	return nil, fmt.Errorf("WebSocket mode does not support batch recognition, use streaming instead")
}

