package service

// Recognizer 统一的语音识别接口
// 支持 HTTP 和 WebSocket 两种模式
type Recognizer interface {
	// Recognize 识别音频（HTTP 模式使用）
	// audioData: WAV 格式的音频数据
	// lang: 语言代码（"zh" 或 "en"）
	Recognize(audioData []byte, lang string) (*RecognitionResult, error)

	// StartStream 开始流式识别（WebSocket 模式使用）
	// lang: 语言代码
	StartStream(lang string) error

	// SendAudio 发送音频数据（WebSocket 模式使用）
	// audioData: PCM 格式的音频数据
	SendAudio(audioData []byte) error

	// ReceiveResult 接收识别结果（WebSocket 模式使用）
	// 返回流式识别结果，包括部分结果和最终结果
	ReceiveResult() (*StreamResult, error)

	// SendEndSignal 发送音频结束信号（WebSocket 模式使用）
	// 告诉服务器音频已结束，请返回最终结果
	SendEndSignal() error

	// StopStream 停止流式识别并关闭连接（WebSocket 模式使用）
	StopStream() error

	// Close 关闭连接
	Close() error

	// HealthCheck 健康检查
	HealthCheck() error
}

// StreamResult 流式识别结果
type StreamResult struct {
	Mode    string `json:"mode"`     // "2pass-online" 或 "2pass-offline"
	Text    string `json:"text"`     // 识别文本
	IsFinal bool   `json:"is_final"` // 是否是最终结果
	Timestamp int64  `json:"timestamp,omitempty"` // 时间戳（可选）
}

