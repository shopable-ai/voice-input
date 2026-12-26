package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"
)

// GPTCorrector GPT文本纠错器
type GPTCorrector struct {
	apiKey  string
	apiURL  string
	enabled bool
	client  *http.Client
}

// OpenAIRequest OpenAI API 请求结构
type OpenAIRequest struct {
	Model    string    `json:"model"`
	Messages []Message `json:"messages"`
	Temperature float64 `json:"temperature,omitempty"`
	MaxTokens   int     `json:"max_tokens,omitempty"`
}

// Message 消息结构
type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// OpenAIResponse OpenAI API 响应结构
type OpenAIResponse struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

// NewGPTCorrector 创建GPT纠错器
func NewGPTCorrector() *GPTCorrector {
	apiKey := os.Getenv("OPENAI_API_KEY")
	enabled := apiKey != ""
	
	return &GPTCorrector{
		apiKey:  apiKey,
		apiURL:  "https://api.openai.com/v1/chat/completions",
		enabled: enabled,
		client: &http.Client{
			Timeout: 30 * time.Second,
		},
	}
}

// CorrectText 使用GPT纠正文本
// 返回纠正后的文本和错误信息
func (gc *GPTCorrector) CorrectText(text string) (string, error) {
	if !gc.enabled {
		return text, fmt.Errorf("GPT纠错未启用，请设置 OPENAI_API_KEY 环境变量")
	}

	if text == "" {
		return text, nil
	}

	// 构建提示词
	prompt := fmt.Sprintf(`请纠正以下中文语音识别结果中的错误。这是一个语音识别后的文本，可能包含同音字错误、标点符号错误或语法问题。

要求：
1. 只纠正明显的错误，保持原意不变
2. 纠正同音字错误（如"你号"改为"你好"）
3. 规范标点符号使用
4. 修正明显的语法错误
5. 如果文本本身正确，请原样返回
6. 不要添加或删除内容，只纠正错误

原始文本：
%s

纠正后的文本：`, text)

	// 构建请求
	reqBody := OpenAIRequest{
		Model: "gpt-4o-mini", // 使用更经济的模型，也可以改为 gpt-4o 获得更好效果
		Messages: []Message{
			{
				Role:    "system",
				Content: "你是一个专业的中文文本纠错助手，擅长纠正语音识别产生的错误。",
			},
			{
				Role:    "user",
				Content: prompt,
			},
		},
		Temperature: 0.2, // 低温度确保输出稳定
		MaxTokens:   1000,
	}

	jsonData, err := json.Marshal(reqBody)
	if err != nil {
		return text, fmt.Errorf("构建请求失败: %v", err)
	}

	// 发送请求
	req, err := http.NewRequest("POST", gc.apiURL, bytes.NewBuffer(jsonData))
	if err != nil {
		return text, fmt.Errorf("创建请求失败: %v", err)
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+gc.apiKey)

	resp, err := gc.client.Do(req)
	if err != nil {
		return text, fmt.Errorf("请求失败: %v", err)
	}
	defer resp.Body.Close()

	// 读取响应
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return text, fmt.Errorf("读取响应失败: %v", err)
	}

	// 解析响应
	var openAIResp OpenAIResponse
	if err := json.Unmarshal(body, &openAIResp); err != nil {
		return text, fmt.Errorf("解析响应失败: %v", err)
	}

	// 检查错误
	if openAIResp.Error != nil {
		return text, fmt.Errorf("API错误: %s", openAIResp.Error.Message)
	}

	// 提取纠正后的文本
	if len(openAIResp.Choices) > 0 && openAIResp.Choices[0].Message.Content != "" {
		corrected := openAIResp.Choices[0].Message.Content
		// 移除可能的引号包装
		if len(corrected) >= 2 && corrected[0] == '"' && corrected[len(corrected)-1] == '"' {
			corrected = corrected[1 : len(corrected)-1]
		}
		return corrected, nil
	}

	return text, fmt.Errorf("未获得有效响应")
}

// IsEnabled 检查是否启用
func (gc *GPTCorrector) IsEnabled() bool {
	return gc.enabled
}





