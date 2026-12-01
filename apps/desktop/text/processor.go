package text

import (
	"strings"
	"sync"
	"time"
	"unicode"
)

// Processor 文本处理器
type Processor struct {
	recentTexts []RecentText
	recentMu    sync.Mutex
}

// RecentText 最近的文本记录
type RecentText struct {
	Text      string
	Timestamp time.Time
}

// NewProcessor 创建文本处理器
func NewProcessor() *Processor {
	return &Processor{
		recentTexts: make([]RecentText, 0),
	}
}

// RemoveExtraSpaces 智能移除多余空格
// 规则：两边都是中文字符时移除空格，否则保留
func RemoveExtraSpaces(text string) string {
	runes := []rune(text)
	result := make([]rune, 0, len(runes))

	for i := 0; i < len(runes); i++ {
		if runes[i] == ' ' {
			// 检查前后字符
			hasPrev := i > 0
			hasNext := i < len(runes)-1

			if hasPrev && hasNext {
				prev := runes[i-1]
				next := runes[i+1]

				// 两边都是汉字，去除空格
				if IsChinese(prev) && IsChinese(next) {
					continue
				}
			}
		}
		result = append(result, runes[i])
	}

	return string(result)
}

// IsChinese 判断是否为中文字符
func IsChinese(r rune) bool {
	return unicode.Is(unicode.Han, r)
}

// IsDuplicate 检查是否为重复文本
func (p *Processor) IsDuplicate(text string) bool {
	p.recentMu.Lock()
	defer p.recentMu.Unlock()

	// 清理过期记录（增加到5秒，更严格去重）
	p.cleanExpired()

	// 规范化文本用于比较
	normalized := normalizeText(text)
	
	// 如果文本太短，不进行去重检查（可能是语气词）
	if len([]rune(normalized)) < 3 {
		return false
	}

	// 检查是否与最近的文本相同或相似
	for _, recent := range p.recentTexts {
		recentNormalized := normalizeText(recent.Text)

		// 完全相同
		if normalized == recentNormalized {
			return true
		}

		// 相似度检查：如果相似度超过80%，认为是重复
		similarity := calculateSimilarity(normalized, recentNormalized)
		if similarity > 0.8 {
			return true
		}

		// 包含关系（防止重复），但要求长度差异不超过50%
		lenDiff := float64(abs(len(normalized)-len(recentNormalized))) / float64(max(len(normalized), len(recentNormalized)))
		if lenDiff < 0.5 {
			if strings.Contains(normalized, recentNormalized) || strings.Contains(recentNormalized, normalized) {
				return true
			}
		}
	}

	return false
}

// calculateSimilarity 计算两个字符串的相似度（简单的字符重叠率）
func calculateSimilarity(s1, s2 string) float64 {
	if len(s1) == 0 && len(s2) == 0 {
		return 1.0
	}
	if len(s1) == 0 || len(s2) == 0 {
		return 0.0
	}
	
	// 计算共同字符数
	common := 0
	s1Runes := []rune(s1)
	s2Runes := []rune(s2)
	
	// 简单的字符匹配
	for _, r1 := range s1Runes {
		for _, r2 := range s2Runes {
			if r1 == r2 {
				common++
				break
			}
		}
	}
	
	maxLen := max(len(s1Runes), len(s2Runes))
	return float64(common) / float64(maxLen)
}

func abs(x int) int {
	if x < 0 {
		return -x
	}
	return x
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// AddRecentText 添加最近文本记录
func (p *Processor) AddRecentText(text string) {
	p.recentMu.Lock()
	defer p.recentMu.Unlock()

	// 添加新记录
	p.recentTexts = append(p.recentTexts, RecentText{
		Text:      text,
		Timestamp: time.Now(),
	})

	// 限制记录数量
	if len(p.recentTexts) > 10 {
		p.recentTexts = p.recentTexts[1:]
	}
}

// cleanExpired 清理过期记录
func (p *Processor) cleanExpired() {
	now := time.Now()
	windowDuration := 5 * time.Second // 增加到5秒，更严格去重

	newTexts := make([]RecentText, 0)
	for _, text := range p.recentTexts {
		if now.Sub(text.Timestamp) < windowDuration {
			newTexts = append(newTexts, text)
		}
	}

	p.recentTexts = newTexts
}

// normalizeText 规范化文本用于比较
func normalizeText(text string) string {
	// 转小写
	text = strings.ToLower(text)
	// 去除空格
	text = strings.ReplaceAll(text, " ", "")
	// 去除换行
	text = strings.ReplaceAll(text, "\n", "")
	return text
}

// TrimText 清理文本
func TrimText(text string) string {
	return strings.TrimSpace(text)
}

// IsValidResult 检查识别结果是否有效
// 过滤掉太短、太奇怪或明显错误的结果
func IsValidResult(text string) bool {
	// 去除空格后检查长度
	textNoSpace := strings.ReplaceAll(text, " ", "")
	
	// 太短的结果可能是噪音（少于2个字符）
	if len([]rune(textNoSpace)) < 2 {
		return false
	}
	
	// 太长但只有重复字符的可能是噪音
	if len([]rune(textNoSpace)) > 50 {
		// 检查是否大部分是重复字符
		runes := []rune(textNoSpace)
		charCount := make(map[rune]int)
		for _, r := range runes {
			charCount[r]++
		}
		// 如果某个字符占比超过70%，可能是噪音
		for _, count := range charCount {
			if float64(count)/float64(len(runes)) > 0.7 {
				return false
			}
		}
	}
	
	// 过滤掉明显是噪音的模式
	noisePatterns := []string{
		"嗯嗯嗯", "啊啊啊", "呃呃呃", "哦哦哦",
		"嗯嗯", "啊啊", "呃呃", "哦哦",
		"。。。", "---", "===",
	}
	normalized := strings.ToLower(textNoSpace)
	for _, pattern := range noisePatterns {
		if strings.Contains(normalized, pattern) {
			return false
		}
	}
	
	// 如果全是标点符号，无效
	hasContent := false
	for _, r := range []rune(text) {
		if !unicode.IsPunct(r) && !unicode.IsSpace(r) {
			hasContent = true
			break
		}
	}
	if !hasContent {
		return false
	}
	
	return true
}

