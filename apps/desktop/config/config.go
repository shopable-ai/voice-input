package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"

	"github.com/joho/godotenv"
)

// ServiceType 服务类型
type ServiceType string

const (
	ServiceTypeHTTP      ServiceType = "http"
	ServiceTypeWebSocket ServiceType = "websocket"
)

type Config struct {
	// FunASR 服务配置
	FunASRPort       int    `json:"funasr_port,omitempty"`
	FunASRBaseURL    string `json:"-"` // 计算字段，不序列化
	FunASRServiceURL string `json:"funasr_service_url,omitempty"` // 远程服务地址（HTTP）
	UseRemoteService bool   `json:"use_remote_service,omitempty"` // 是否使用远程服务
	ModelDir         string `json:"model_dir,omitempty"`

	// 新增：服务类型和 WebSocket 配置
	ServiceType         ServiceType `json:"service_type,omitempty"`          // "http" 或 "websocket"
	FunASRWebSocketURL  string      `json:"funasr_websocket_url,omitempty"`  // WebSocket 服务地址
	Language            string      `json:"language,omitempty"`              // 默认语言

	// API 配置
	APIKey             string `json:"api_key,omitempty"`
	APIBaseURL         string `json:"api_base_url,omitempty"`
	AutoFixPunctuation bool   `json:"auto_fix_punctuation,omitempty"`

	// 音频配置
	AudioInputDevice string `json:"audio_input_device,omitempty"`
	AudioSampleRate  int    `json:"audio_sample_rate,omitempty"`
	AudioChannels    int    `json:"audio_channels,omitempty"`
	AudioBufferSize  int    `json:"audio_buffer_size,omitempty"`
}

// 默认配置文件路径
const (
	DefaultConfigFile = "config.json"
	EnvConfigFile     = "config.env"
)

// Load 加载配置，环境变量覆盖 JSON 配置，未指定的字段使用默认值。
func Load() *Config {
	cfg := loadDefaults()

	// 1. 先尝试从 JSON 文件加载
	configFile := GetConfigFilePath()
	if configFile != "" {
		if jsonCfg := loadFromJSON(configFile); jsonCfg != nil {
			// 合并 JSON 配置（JSON 配置优先级更高）
			mergeConfig(cfg, jsonCfg)
		}
	}

	// 2. 加载 .env 文件（如果存在）
	_ = godotenv.Load()

	// 3. 从环境变量加载（环境变量覆盖 JSON 配置）
	loadFromEnv(cfg)

	// 计算最终的服务地址
	calculateServiceURL(cfg)

	return cfg
}

// loadDefaults 加载默认配置
func loadDefaults() *Config {
	return &Config{
		FunASRPort:         8765,
		ModelDir:           "./models",
		FunASRServiceURL:   "",
		UseRemoteService:   false,
		// 新增默认值
		ServiceType:        ServiceTypeHTTP, // 默认使用 HTTP 模式
		FunASRWebSocketURL: "ws://localhost:10095",
		Language:           "zh", // 默认中文
		// API 配置
		APIKey:             "",
		APIBaseURL:         "https://api.openai.com/v1",
		AutoFixPunctuation: false,
		AudioSampleRate:    16000,
		AudioChannels:      1,
		AudioBufferSize:    1024,
	}
}

// userConfigFilePath 查找用户配置，不包含应用包内的默认配置。
func userConfigFilePath(executable string) string {
	// 优先使用环境变量指定的配置文件
	if cfgFile := os.Getenv("CONFIG_FILE"); cfgFile != "" {
		return cfgFile
	}

	// 尝试多个可能的配置文件位置
	possiblePaths := []string{DefaultConfigFile}
	if executable != "" {
		possiblePaths = append(possiblePaths, filepath.Join(filepath.Dir(executable), DefaultConfigFile))
	}

	// 查找第一个存在的配置文件
	for _, path := range possiblePaths {
		if _, err := os.Stat(path); err == nil {
			return path
		}
	}

	return ""
}

func configFilePath(executable string) string {
	if path := userConfigFilePath(executable); path != "" {
		return path
	}

	executableDir := filepath.Dir(executable)
	contentsDir := filepath.Dir(executableDir)
	if filepath.Base(executableDir) != "MacOS" || filepath.Base(contentsDir) != "Contents" {
		return ""
	}
	path := filepath.Join(contentsDir, "Resources", "default-config.json")
	if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() {
		return path
	}
	return ""
}

// loadFromJSON 从 JSON 文件加载配置
func loadFromJSON(filePath string) *Config {
	data, err := os.ReadFile(filePath)
	if err != nil {
		// 文件不存在是正常的，不输出错误
		return nil
	}

	var cfg Config
	if err := json.Unmarshal(data, &cfg); err != nil {
		// JSON 解析失败，输出警告但不影响程序运行
		return nil
	}

	return &cfg
}

// mergeConfig 合并配置（dst 会被 src 覆盖）
func mergeConfig(dst, src *Config) {
	if src.FunASRPort != 0 {
		dst.FunASRPort = src.FunASRPort
	}
	if src.ModelDir != "" {
		dst.ModelDir = src.ModelDir
	}
	if src.FunASRServiceURL != "" {
		dst.FunASRServiceURL = src.FunASRServiceURL
	}
	if src.UseRemoteService {
		dst.UseRemoteService = true
	}
	// 新增：服务类型和 WebSocket 配置
	if src.ServiceType != "" {
		dst.ServiceType = src.ServiceType
	}
	if src.FunASRWebSocketURL != "" {
		dst.FunASRWebSocketURL = src.FunASRWebSocketURL
	}
	if src.Language != "" {
		dst.Language = src.Language
	}
	if src.APIKey != "" {
		dst.APIKey = src.APIKey
	}
	if src.APIBaseURL != "" {
		dst.APIBaseURL = src.APIBaseURL
	}
	if src.AutoFixPunctuation {
		dst.AutoFixPunctuation = true
	}
	if src.AudioInputDevice != "" {
		dst.AudioInputDevice = src.AudioInputDevice
	}
	if src.AudioSampleRate != 0 {
		dst.AudioSampleRate = src.AudioSampleRate
	}
	if src.AudioChannels != 0 {
		dst.AudioChannels = src.AudioChannels
	}
	if src.AudioBufferSize != 0 {
		dst.AudioBufferSize = src.AudioBufferSize
	}
}

// loadFromEnv 从环境变量加载配置（环境变量优先级最高）
func loadFromEnv(cfg *Config) {
	if port := getEnvInt("FUNASR_SERVICE_PORT", 0); port != 0 {
		cfg.FunASRPort = port
	}
	if modelDir := getEnv("FUNASR_MODEL_DIR", ""); modelDir != "" {
		cfg.ModelDir = modelDir
	}
	if serviceURL := getEnv("FUNASR_SERVICE_URL", ""); serviceURL != "" {
		cfg.FunASRServiceURL = serviceURL
	}
	if useRemote := getEnvBool("FUNASR_USE_REMOTE", false); useRemote {
		cfg.UseRemoteService = true
	}
	if apiKey := getEnv("AI_API_KEY", getEnv("OPENAI_API_KEY", "")); apiKey != "" {
		cfg.APIKey = apiKey
	}
	if apiBaseURL := getEnv("AI_API_BASE_URL", ""); apiBaseURL != "" {
		cfg.APIBaseURL = apiBaseURL
	}
	if autoFix := getEnvBool("AUTO_FIX_PUNCTUATION", false); autoFix {
		cfg.AutoFixPunctuation = true
	}
	if sampleRate := getEnvInt("AUDIO_SAMPLE_RATE", 0); sampleRate != 0 {
		cfg.AudioSampleRate = sampleRate
	}
	if channels := getEnvInt("AUDIO_CHANNELS", 0); channels != 0 {
		cfg.AudioChannels = channels
	}
	if bufferSize := getEnvInt("AUDIO_BUFFER_SIZE", 0); bufferSize != 0 {
		cfg.AudioBufferSize = bufferSize
	}
}

// calculateServiceURL 计算最终的服务地址
func calculateServiceURL(cfg *Config) {
	if cfg.FunASRServiceURL != "" {
		// 优先使用配置的远程服务地址
		cfg.FunASRBaseURL = cfg.FunASRServiceURL
		cfg.UseRemoteService = true
	} else if cfg.UseRemoteService {
		// 如果设置了使用远程服务但没有指定 URL，使用默认格式
		cfg.FunASRBaseURL = "http://localhost:" + strconv.Itoa(cfg.FunASRPort)
	} else {
		// 本地服务
		cfg.FunASRBaseURL = "http://localhost:" + strconv.Itoa(cfg.FunASRPort)
	}
}

func getEnv(key, defaultValue string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return defaultValue
}

func getEnvInt(key string, defaultValue int) int {
	if value := os.Getenv(key); value != "" {
		if intValue, err := strconv.Atoi(value); err == nil {
			return intValue
		}
	}
	return defaultValue
}

func getEnvBool(key string, defaultValue bool) bool {
	if value := os.Getenv(key); value != "" {
		if boolValue, err := strconv.ParseBool(value); err == nil {
			return boolValue
		}
	}
	return defaultValue
}

// Save 保存配置到 JSON 文件
func (c *Config) Save(filePath string) error {
	if filePath == "" {
		executable, _ := os.Executable()
		filePath = userConfigFilePath(executable)
		if filePath == "" {
			filePath = DefaultConfigFile
		}
	}

	// 创建可序列化的配置结构（排除计算字段）
	saveCfg := struct {
		FunASRPort         int    `json:"funasr_port,omitempty"`
		FunASRServiceURL   string `json:"funasr_service_url,omitempty"`
		UseRemoteService   bool   `json:"use_remote_service,omitempty"`
		ModelDir           string `json:"model_dir,omitempty"`
		APIKey             string `json:"api_key,omitempty"`
		APIBaseURL         string `json:"api_base_url,omitempty"`
		AutoFixPunctuation bool   `json:"auto_fix_punctuation,omitempty"`
		AudioInputDevice   string `json:"audio_input_device,omitempty"`
		AudioSampleRate    int    `json:"audio_sample_rate,omitempty"`
		AudioChannels      int    `json:"audio_channels,omitempty"`
		AudioBufferSize    int    `json:"audio_buffer_size,omitempty"`
	}{
		FunASRPort:         c.FunASRPort,
		FunASRServiceURL:   c.FunASRServiceURL,
		UseRemoteService:   c.UseRemoteService,
		ModelDir:           c.ModelDir,
		APIKey:             c.APIKey,
		APIBaseURL:         c.APIBaseURL,
		AutoFixPunctuation: c.AutoFixPunctuation,
		AudioInputDevice:   c.AudioInputDevice,
		AudioSampleRate:    c.AudioSampleRate,
		AudioChannels:      c.AudioChannels,
		AudioBufferSize:    c.AudioBufferSize,
	}

	data, err := json.MarshalIndent(saveCfg, "", "  ")
	if err != nil {
		return err
	}

	return os.WriteFile(filePath, data, 0644)
}

// Reload 重新加载配置
func (c *Config) Reload() *Config {
	return Load()
}

// GetConfigFilePath 获取当前使用的配置文件路径
func GetConfigFilePath() string {
	executable, _ := os.Executable()
	return configFilePath(executable)
}





