package text

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// PunctuationFixer AI 标点修复器
type PunctuationFixer struct {
	apiKey     string
	apiBaseURL string
	client     *http.Client
}

// OpenAIRequest OpenAI API 请求
type OpenAIRequest struct {
	Model       string    `json:"model"`
	Messages    []Message `json:"messages"`
	Temperature float64   `json:"temperature"`
	MaxTokens   int       `json:"max_tokens"`
}

// Message 消息
type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// OpenAIResponse OpenAI API 响应
type OpenAIResponse struct {
	Choices []Choice `json:"choices"`
}

// Choice 选择
type Choice struct {
	Message Message `json:"message"`
}

// NewPunctuationFixer 创建标点修复器
func NewPunctuationFixer(apiKey, apiBaseURL string) *PunctuationFixer {
	return &PunctuationFixer{
		apiKey:     apiKey,
		apiBaseURL: apiBaseURL,
		client:     &http.Client{Timeout: 30 * time.Second},
	}
}

// Fix 修复标点
func (f *PunctuationFixer) Fix(text string) (string, error) {
	if f.apiKey == "" {
		return "", fmt.Errorf("API Key 未配置")
	}

	if text == "" {
		return "", fmt.Errorf("文本为空")
	}

	// 构建请求
	req := OpenAIRequest{
		Model: "gpt-3.5-turbo",
		Messages: []Message{
			{
				Role:    "system",
				Content: "你是一个专业的文本编辑助手。请为以下中文语音识别文本添加合适的标点符号（句号、逗号、问号、感叹号等），并修正明显的识别错误。只返回修复后的文本，不要添加任何解释。",
			},
			{
				Role:    "user",
				Content: text,
			},
		},
		Temperature: 0.3,
		MaxTokens:   2000,
	}

	// 调用 API
	result, err := f.callAPI(req)
	if err != nil {
		return "", err
	}

	return result, nil
}

// callAPI 调用 API
func (f *PunctuationFixer) callAPI(req OpenAIRequest) (string, error) {
	// 序列化请求
	reqBody, err := json.Marshal(req)
	if err != nil {
		return "", err
	}

	// 创建 HTTP 请求
	url := f.apiBaseURL + "/chat/completions"
	httpReq, err := http.NewRequest("POST", url, bytes.NewBuffer(reqBody))
	if err != nil {
		return "", err
	}

	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+f.apiKey)

	// 发送请求
	resp, err := f.client.Do(httpReq)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	// 读取响应
	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("API 错误: %d, %s", resp.StatusCode, string(respBody))
	}

	// 解析响应
	var apiResp OpenAIResponse
	if err := json.Unmarshal(respBody, &apiResp); err != nil {
		return "", err
	}

	if len(apiResp.Choices) == 0 {
		return "", fmt.Errorf("API 返回空结果")
	}

	return apiResp.Choices[0].Message.Content, nil
}

// SetAPIKey 设置 API Key
func (f *PunctuationFixer) SetAPIKey(apiKey string) {
	f.apiKey = apiKey
}

// SetAPIBaseURL 设置 API Base URL
func (f *PunctuationFixer) SetAPIBaseURL(apiBaseURL string) {
	f.apiBaseURL = apiBaseURL
}





