package service

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"time"
)

// FunASRClient FunASR HTTP 客户端
// 实现 Recognizer 接口
type FunASRClient struct {
	baseURL      string
	client       *http.Client
	streamClient *http.Client // 流式识别使用更短的超时时间
}

// HTTPRecognizer HTTP 模式的识别器（别名，保持向后兼容）
type HTTPRecognizer = FunASRClient

// RecognitionResult 识别结果
type RecognitionResult struct {
	Text    string `json:"text"`
	Partial string `json:"partial"`
	IsFinal bool   `json:"is_final"`
	Lang    string `json:"lang"`
}

// NewFunASRClient 创建 FunASR 客户端
func NewFunASRClient(baseURL string) *FunASRClient {
	return &FunASRClient{
		baseURL: baseURL,
		client: &http.Client{
			Timeout: 60 * time.Second, // 增加超时时间，因为模型处理可能需要更长时间
		},
		streamClient: &http.Client{
			Timeout: 15 * time.Second, // 流式识别使用更短的超时时间，避免长时间等待
		},
	}
}

// HealthCheck 健康检查
func (c *FunASRClient) HealthCheck() error {
	resp, err := c.client.Get(c.baseURL + "/health")
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("服务健康检查失败: %d", resp.StatusCode)
	}

	return nil
}

// RecognizeFile 识别音频文件
func (c *FunASRClient) RecognizeFile(filePath string, lang string) (*RecognitionResult, error) {
	// TODO: 实现文件识别
	return nil, fmt.Errorf("暂未实现")
}

// RecognizeStream 流式识别
func (c *FunASRClient) RecognizeStream(audioData []byte, lang string, isFirst, isLast bool) (*RecognitionResult, error) {
	// 创建 multipart 请求
	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)

	// 添加音频数据
	part, err := writer.CreateFormFile("audio", "audio.wav")
	if err != nil {
		return nil, err
	}

	if _, err := part.Write(audioData); err != nil {
		return nil, err
	}

	// 添加参数
	_ = writer.WriteField("lang", lang)
	_ = writer.WriteField("is_first", fmt.Sprintf("%t", isFirst))
	_ = writer.WriteField("is_last", fmt.Sprintf("%t", isLast))

	if err := writer.Close(); err != nil {
		return nil, err
	}

	// 发送请求
	req, err := http.NewRequest("POST", c.baseURL+"/recognize_stream", body)
	if err != nil {
		return nil, err
	}

	req.Header.Set("Content-Type", writer.FormDataContentType())

	// 使用流式识别的客户端（更短的超时时间）
	resp, err := c.streamClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	// 解析响应
	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode != http.StatusOK {
		// 尝试解析 JSON 错误信息
		var errorResp struct {
			Error string `json:"error"`
		}
		if err := json.Unmarshal(respBody, &errorResp); err == nil && errorResp.Error != "" {
			// JSON 解析会自动处理 Unicode 转义序列，直接返回中文
			return nil, fmt.Errorf("%s", errorResp.Error)
		}
		// 如果 JSON 解析失败，尝试直接解析字符串（可能包含 Unicode 转义）
		errorMsg := string(respBody)
		// Go 的 json.Unmarshal 会自动处理 Unicode，但如果直接是字符串，需要手动处理
		return nil, fmt.Errorf("识别失败: %d, %s", resp.StatusCode, errorMsg)
	}

	var result RecognitionResult
	if err := json.Unmarshal(respBody, &result); err != nil {
		return nil, err
	}

	return &result, nil
}

// Recognize 简单识别接口
func (c *FunASRClient) Recognize(audioData []byte, lang string) (*RecognitionResult, error) {
	// 创建 multipart 请求
	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)

	// 添加音频数据
	part, err := writer.CreateFormFile("audio", "audio.wav")
	if err != nil {
		return nil, err
	}

	if _, err := part.Write(audioData); err != nil {
		return nil, err
	}

	// 添加参数
	_ = writer.WriteField("lang", lang)

	if err := writer.Close(); err != nil {
		return nil, err
	}

	// 发送请求
	req, err := http.NewRequest("POST", c.baseURL+"/recognize", body)
	if err != nil {
		return nil, err
	}

	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("Connection", "keep-alive")

	resp, err := c.client.Do(req)
	if err != nil {
		// 对于网络错误，提供更友好的错误信息
		if err.Error() == "EOF" || err.Error() == "connection reset by peer" {
			return nil, fmt.Errorf("连接中断，请重试")
		}
		return nil, fmt.Errorf("请求失败: %v", err)
	}
	defer resp.Body.Close()

	// 解析响应
	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode != http.StatusOK {
		// 尝试解析 JSON 错误信息
		var errorResp struct {
			Error string `json:"error"`
		}
		if err := json.Unmarshal(respBody, &errorResp); err == nil && errorResp.Error != "" {
			// JSON 解析会自动处理 Unicode 转义序列，直接返回中文
			return nil, fmt.Errorf("%s", errorResp.Error)
		}
		// 如果 JSON 解析失败，尝试直接解析字符串（可能包含 Unicode 转义）
		errorMsg := string(respBody)
		// Go 的 json.Unmarshal 会自动处理 Unicode，但如果直接是字符串，需要手动处理
		return nil, fmt.Errorf("识别失败: %d, %s", resp.StatusCode, errorMsg)
	}

	var result RecognitionResult
	if err := json.Unmarshal(respBody, &result); err != nil {
		return nil, err
	}

	return &result, nil
}

// ============ 实现 Recognizer 接口的其他方法 ============

// StartStream HTTP 模式不支持流式识别
func (c *FunASRClient) StartStream(lang string) error {
	return fmt.Errorf("HTTP mode does not support streaming, use WebSocket instead")
}

// SendAudio HTTP 模式不支持流式识别
func (c *FunASRClient) SendAudio(audioData []byte) error {
	return fmt.Errorf("HTTP mode does not support streaming, use WebSocket instead")
}

// ReceiveResult HTTP 模式不支持流式识别
func (c *FunASRClient) ReceiveResult() (*StreamResult, error) {
	return nil, fmt.Errorf("HTTP mode does not support streaming, use WebSocket instead")
}

// SendEndSignal HTTP 模式不需要发送结束信号
func (c *FunASRClient) SendEndSignal() error {
	return nil
}

// StopStream HTTP 模式不需要停止流
func (c *FunASRClient) StopStream() error {
	return nil
}

// Close HTTP 模式不需要关闭连接
func (c *FunASRClient) Close() error {
	return nil
}

// NewHTTPRecognizer 创建 HTTP 识别器（别名，便于使用）
func NewHTTPRecognizer(baseURL string) Recognizer {
	return NewFunASRClient(baseURL)
}
