// +build !fyne

package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"log"
	"math"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"funasr-demo/audio"
	"funasr-demo/config"
	"funasr-demo/service"
	"funasr-demo/text"
	"funasr-demo/ui"
)

// App 应用程序
type App struct {
	cfg             *config.Config
	window          *ui.WebViewWindow
	capturer        *audio.AudioCapturer
	recognizer      service.Recognizer  // 统一的识别器接口（HTTP 或 WebSocket）
	pythonManager   *service.PythonServiceManager
	textProcessor   *text.Processor
	punctFixer      *text.PunctuationFixer

	// 状态
	recording       bool
	stopping        bool // 正在停止标志，防止重复停止
	currentLang     string
	confirmedText   string
	partialText     string
	mu              sync.Mutex

	// 音频缓冲
	audioBuffer     *bytes.Buffer
	bufferMu        sync.Mutex
	streamCounter   int // 流式识别计数器
	streamCounterMu sync.Mutex
	
	// 部分文本累积
	accumulatedPartial string // 累积的部分文本
	partialTextMu      sync.Mutex
	lastVoiceTime      time.Time // 最后一次检测到语音的时间
	lastVoiceTimeMu    sync.Mutex
	silenceTimer       *time.Timer // 静音超时定时器
	silenceTimerMu     sync.Mutex
	silenceStopTimer   *time.Timer // 长时间静音自动停止定时器
	silenceStopTimerMu sync.Mutex
	
	// WebSocket 专用
	wsReceiverOnce     sync.Once
	wsReceiverStop     chan bool
	wsCloseCancel      chan bool // 用于取消延迟关闭 WebSocket 的通道
	lastFinalResultTime time.Time // 最后一次收到最终结果的时间
	lastFinalResultTimeMu sync.Mutex // 保护 lastFinalResultTime 的互斥锁
}

func main() {
	// 检查是否以快捷键模式运行
	if len(os.Args) > 1 && os.Args[1] == "--hotkey" {
		runHotkeyMode()
		return
	}

	// 加载配置
	cfg := config.Load()
	
	// 显示配置信息
	configFile := config.GetConfigFilePath()
	if configFile != "" {
		log.Printf("✓ 已加载配置文件: %s", configFile)
	} else {
		log.Println("ℹ 使用默认配置（未找到配置文件）")
		log.Println("提示: 可以创建 config.json 文件来自定义配置")
	}

	// 创建应用
	app := &App{
		cfg:            cfg,
		currentLang:    "zh",
		audioBuffer:    &bytes.Buffer{},
		textProcessor:  text.NewProcessor(),
		punctFixer:     text.NewPunctuationFixer(cfg.APIKey, cfg.APIBaseURL),
		wsReceiverStop: make(chan bool, 1), // 初始化 WebSocket 接收停止通道
		wsCloseCancel:  make(chan bool, 1), // 初始化 WebSocket 延迟关闭取消通道
	}

	// 根据服务类型创建识别器
	var recognizer service.Recognizer
	
	// 设置默认服务类型（如果未配置）
	if cfg.ServiceType == "" {
		cfg.ServiceType = config.ServiceTypeHTTP
	}
	
	log.Printf("使用服务类型: %s", cfg.ServiceType)
	
	switch cfg.ServiceType {
	case config.ServiceTypeHTTP:
		// HTTP 模式
		log.Println("=== HTTP 模式 ===")
		
		// 根据配置决定是否启动本地 Python 服务
		if cfg.UseRemoteService {
			log.Printf("使用远程 HTTP 服务: %s", cfg.FunASRServiceURL)
			recognizer = service.NewHTTPRecognizer(cfg.FunASRServiceURL)
		} else {
			// 启动本地 Python 服务
			log.Println("正在启动本地 FunASR Python 服务...")
			app.pythonManager = service.NewPythonServiceManager(cfg.FunASRPort, cfg.ModelDir)
			if err := app.pythonManager.Start(); err != nil {
				log.Printf("警告: 无法启动 FunASR 服务: %v", err)
				log.Println("请确保已安装 Python 和 FunASR 依赖")
				log.Println("依赖清单: services/funasr/requirements.txt（发布包: python-service/requirements.txt）")
			} else {
				log.Println("✓ 本地 Python 服务启动成功")
				// 延迟确保服务启动
				time.Sleep(2 * time.Second)
			}
			// 创建本地 HTTP 识别器
			recognizer = service.NewHTTPRecognizer(cfg.FunASRBaseURL)
		}
		
	case config.ServiceTypeWebSocket:
		// WebSocket 模式
		log.Println("=== WebSocket 模式 ===")
		log.Printf("连接到 WebSocket 服务: %s", cfg.FunASRWebSocketURL)
		recognizer = service.NewWebSocketRecognizer(cfg.FunASRWebSocketURL)
		
		// WebSocket 需要启动流式识别
		lang := cfg.Language
		if lang == "" {
			lang = "zh"
		}
		if err := recognizer.StartStream(lang); err != nil {
			log.Fatalf("启动 WebSocket 流式识别失败: %v", err)
		}
		log.Println("✓ WebSocket 流式识别已启动")
		
	default:
		log.Fatalf("未知的服务类型: %s", cfg.ServiceType)
	}
	
	app.recognizer = recognizer
	
	// 检查服务健康状态
	log.Println("正在检查服务健康状态...")
	if err := app.recognizer.HealthCheck(); err != nil {
		log.Printf("警告: 服务健康检查失败: %v", err)
		if cfg.ServiceType == config.ServiceTypeHTTP {
			log.Printf("请检查:")
			log.Printf("  1. 服务地址是否正确: %s", cfg.FunASRServiceURL)
			log.Printf("  2. 服务是否正常启动")
		} else {
			log.Printf("请检查:")
			log.Printf("  1. WebSocket 地址是否正确: %s", cfg.FunASRWebSocketURL)
			log.Printf("  2. FunASR Runtime SDK 是否正常运行")
		}
	} else {
		log.Println("✓ 服务健康检查通过")
	}

	// 创建 WebView UI
	app.window = ui.NewWebViewWindow()

	// 绑定 JavaScript 函数
	app.window.Bind()

	// 设置回调
	app.setupCallbacks()

	// 设置窗口关闭事件
	app.window.SetOnClosed(func() {
		app.cleanup()
	})

	// 加载 HTML 文件
	htmlPath := filepath.Join(os.Getenv("GAMEJOYPAD_ASSETS"), "index.html")
	app.window.RecognizeOnRelease = app.recognizesOnRelease()
	if err := app.window.LoadHTML(htmlPath); err != nil {
		log.Printf("❌ 加载 HTML 文件失败: %v", err)
		log.Println("\n提示:")
		log.Println("  webview 版本需要 Chrome/Chromium 浏览器")
		log.Println("  如果遇到问题，可以使用 Fyne 版本:")
		log.Println("    go run -tags fyne main_fyne.go")
		log.Fatalf("  或编译: go build -tags fyne -o funasr-demo-fyne")
	}

	// 更新初始状态
	app.window.UpdateStatus("未开始 (当前: 中文)")
	app.window.UpdateLangBtn(app.currentLang)

	// 运行应用
	app.window.Run()
}

// setupCallbacks 设置回调函数
func (a *App) setupCallbacks() {
	// 开始录音
	a.window.OnStart(func() {
		if err := a.startRecording(); err != nil {
			if a.recognizesOnRelease() {
				a.window.FinishRemoteRecognition("", err.Error())
				return
			}
			a.window.ShowError("错误", err.Error())
		}
	})

	// 停止录音
	a.window.OnStop(func() {
		a.stopRecording()
	})

	// 切换语言
	a.window.OnLangSwitch(func(lang string) {
		a.switchLanguage(lang)
	})

	// 清空文本
	a.window.OnClear(func() {
		a.clearText()
	})

	// 修复标点
	a.window.OnFixPunct(func() {
		a.fixPunctuation()
	})

	// 配置
	a.window.OnConfig(func() {
		a.showConfig()
	})
}

// startRecording 开始录音
func (a *App) startRecording() error {
	a.mu.Lock()
	if a.recording || a.stopping {
		a.mu.Unlock()
		return nil
	}
	a.recording = true
	a.mu.Unlock()

	// 初始化音频采集器
	var err error
	a.capturer, err = audio.NewAudioCapturer(
		a.cfg.AudioSampleRate,
		a.cfg.AudioChannels,
		a.cfg.AudioBufferSize,
	)
	if err != nil {
		a.mu.Lock()
		a.recording = false
		a.mu.Unlock()
		return err
	}

	// 重置缓冲区和流式识别计数器
	a.bufferMu.Lock()
	a.audioBuffer.Reset()
	a.bufferMu.Unlock()
	
	a.streamCounterMu.Lock()
	a.streamCounter = 0
	a.streamCounterMu.Unlock()
	
	// 重置部分文本累积
	a.partialTextMu.Lock()
	a.accumulatedPartial = ""
	a.partialTextMu.Unlock()
	
	// 重置语音活动时间
	a.lastVoiceTimeMu.Lock()
	a.lastVoiceTime = time.Now()
	a.lastVoiceTimeMu.Unlock()
	
	// WebSocket 模式：复用或建立连接，启动接收协程
	if a.cfg.ServiceType == config.ServiceTypeWebSocket {
		// 取消之前的延迟关闭操作（如果存在）
		select {
		case a.wsCloseCancel <- true:
			log.Println("已取消之前的 WebSocket 延迟关闭操作")
		default:
			// 没有正在进行的延迟关闭操作，忽略
		}
		
		// 先停止旧的接收协程（如果存在），避免多个协程同时读取同一个连接
		select {
		case a.wsReceiverStop <- true:
			log.Println("已停止旧的 WebSocket 接收协程")
			// 等待一下，确保旧协程完全退出
			time.Sleep(100 * time.Millisecond)
		default:
			// 没有正在运行的接收协程，忽略
		}
		
		// 启动流式识别（会复用现有连接或建立新连接）
		lang := a.cfg.Language
		if lang == "" {
			lang = "zh"
		}
		if err := a.recognizer.StartStream(lang); err != nil {
			log.Printf("警告: 启动 WebSocket 流式识别失败: %v", err)
		} else {
			log.Println("✓ WebSocket 流式识别已启动")
		}
		
		// 重置 wsReceiverOnce，允许重新启动接收协程
		a.wsReceiverOnce = sync.Once{}
		// 重新创建停止通道和取消通道
		a.wsReceiverStop = make(chan bool, 1)
		a.wsCloseCancel = make(chan bool, 1)
	}
	
	// 远程 HTTP 接口识别完整的一段录音。
	recognizeOnRelease := a.recognizesOnRelease()
	if !recognizeOnRelease {
		a.startSilenceDetection()
		a.startSilenceStopTimer()
	}

	// 启动音频采集
	// 🔧 修复：减少发送间隔，从 2 秒改为 1 秒，避免服务器因超时断开连接
	err = a.capturer.Start(func(audioData []byte) error {
		// 添加到缓冲区
		a.bufferMu.Lock()
		a.audioBuffer.Write(audioData)
		currentBufferSize := a.audioBuffer.Len()
		a.bufferMu.Unlock()
		if recognizeOnRelease {
			return nil
		}

		// 🔧 修复：减少发送间隔，从 2 秒改为 1 秒
		// 这样可以避免服务器因长时间没收到数据而断开连接
		minBufferSize := a.cfg.AudioSampleRate * 2 * 1 // 1秒的音频数据（16kHz, 16bit, 单声道）
		if currentBufferSize >= minBufferSize {
			a.bufferMu.Lock()
			bufferData := a.audioBuffer.Bytes()
			
			// 检查整个缓冲区的音量
			hasVoice := a.hasVoiceActivity(bufferData)
			
			// 更新最后语音活动时间
			if hasVoice {
				a.lastVoiceTimeMu.Lock()
				a.lastVoiceTime = time.Now()
				a.lastVoiceTimeMu.Unlock()
				
				// 重置静音定时器
				a.resetSilenceTimer()
				
				// 重置长时间静音自动停止定时器
				a.resetSilenceStopTimer()
			}
			
			// 🔧 修复：无论是否有语音活动，都发送音频数据
			// 这样可以保持 WebSocket 连接活跃，避免服务器超时断开
			// 服务器端会自己处理静音检测
			chunkSize := minBufferSize
			if len(bufferData) > chunkSize {
				audioToSend := make([]byte, chunkSize)
				copy(audioToSend, bufferData[:chunkSize])
				
				// 保留剩余数据在缓冲区
				remaining := make([]byte, len(bufferData)-chunkSize)
				copy(remaining, bufferData[chunkSize:])
				a.audioBuffer.Reset()
				a.audioBuffer.Write(remaining)
				a.bufferMu.Unlock()

				// 异步处理识别
				go a.processAudioWithPartial(audioToSend)
			} else {
				audioToSend := make([]byte, len(bufferData))
				copy(audioToSend, bufferData)
				a.audioBuffer.Reset()
				a.bufferMu.Unlock()
				
				go a.processAudioWithPartial(audioToSend)
			}
		}

		return nil
	})

	if err != nil {
		a.mu.Lock()
		a.recording = false
		a.mu.Unlock()
		return err
	}

	// 更新 UI
	a.window.EnableStopBtn()
	langName := "中文"
	if a.currentLang == "en" {
		langName = "English"
	}
	a.window.UpdateStatus("正在录音 [" + langName + "]，请说话...")

	log.Println("开始录音")
	return nil
}

// stopRecording 停止录音
func (a *App) stopRecording() {
	a.mu.Lock()
	// 如果不在录音状态或正在停止，直接返回
	if !a.recording || a.stopping {
		a.mu.Unlock()
		return
	}
	// 设置停止标志，防止重复调用
	a.stopping = true
	a.recording = false
	capturer := a.capturer // 保存引用，避免在清理过程中被修改
	a.mu.Unlock()
	if a.recognizesOnRelease() {
		a.stopRemoteHTTPRecording(capturer)
		return
	}

	// 停止静音检测定时器
	a.silenceTimerMu.Lock()
	if a.silenceTimer != nil {
		a.silenceTimer.Stop()
		a.silenceTimer = nil
	}
	a.silenceTimerMu.Unlock()
	
	// 停止长时间静音自动停止定时器
	a.silenceStopTimerMu.Lock()
	if a.silenceStopTimer != nil {
		a.silenceStopTimer.Stop()
		a.silenceStopTimer = nil
	}
	a.silenceStopTimerMu.Unlock()
	
	// 处理剩余的音频缓冲区
	// 🔧 修复：降低阈值，确保用户说的最后几个字不会丢失
	// 原来的阈值是 1 秒（16000*2=32000 字节），现在降低到 0.1 秒（3200 字节）
	a.bufferMu.Lock()
	bufferLen := a.audioBuffer.Len()
	minBufferForSend := a.cfg.AudioSampleRate * 2 / 10 // 0.1秒的数据（约 3200 字节）
	if bufferLen >= minBufferForSend {
		bufferData := a.audioBuffer.Bytes()
		// 检查是否有语音活动（对于短音频使用更宽松的检测）
		hasVoice := a.hasVoiceActivity(bufferData)
		
		// 即使检测为静音，如果缓冲区有足够的数据（>0.3秒），也发送
		// 因为 VAD 对短音频可能不准确
		shouldSend := hasVoice || bufferLen >= a.cfg.AudioSampleRate*2*3/10 // 0.3秒
		
		if shouldSend {
			audioToSend := make([]byte, len(bufferData))
			copy(audioToSend, bufferData)
			a.audioBuffer.Reset()
			a.bufferMu.Unlock()
			
			// 处理最后的音频数据
			log.Printf("处理最后的音频数据... (大小: %d 字节, 约 %.2f 秒)", len(audioToSend), float64(len(audioToSend))/(float64(a.cfg.AudioSampleRate)*2))
			go a.processAudioWithPartial(audioToSend)
		} else {
			// 静音且数据太少，清空缓冲区
			a.audioBuffer.Reset()
			a.bufferMu.Unlock()
			log.Printf("最后的音频数据是静音且太短，已跳过 (大小: %d 字节)", bufferLen)
		}
	} else if bufferLen > 0 {
		// 缓冲区有数据但太少，记录日志
		a.audioBuffer.Reset()
		a.bufferMu.Unlock()
		log.Printf("缓冲区数据太少，已跳过 (大小: %d 字节, 阈值: %d 字节)", bufferLen, minBufferForSend)
	} else {
		a.bufferMu.Unlock()
	}
	
	// 停止音频采集（使用保存的引用，避免竞态条件）
	if capturer != nil {
		// 先停止，再清理
		if err := capturer.Stop(); err != nil {
			log.Printf("停止音频采集时出错: %v", err)
		}
		if err := capturer.Cleanup(); err != nil {
			log.Printf("清理音频采集器时出错: %v", err)
		}
	}
	
	// 清理 capturer 引用
	a.mu.Lock()
	a.capturer = nil
	a.stopping = false // 重置停止标志
	a.mu.Unlock()
	
	// WebSocket 模式：发送结束信号，等待最终结果，然后关闭连接
	if a.cfg.ServiceType == config.ServiceTypeWebSocket {
		go func() {
			// 等待一小段时间，确保最后的音频数据已发送
			time.Sleep(200 * time.Millisecond)
			
			// 检查是否重新开始录音
			a.mu.Lock()
			isRecording := a.recording
			a.mu.Unlock()
			if isRecording {
				log.Println("用户已重新开始录音，跳过发送结束信号")
				return
			}
			
			// 🔧 关键修复：发送结束信号，告诉服务器音频已结束，请返回最终结果
			if err := a.recognizer.SendEndSignal(); err != nil {
				log.Printf("发送结束信号失败: %v", err)
			}
			
			// 等待服务器返回最终结果（最多等待 3 秒）
			// 接收协程会继续运行，接收最终结果
			select {
			case <-time.After(3 * time.Second):
				log.Println("等待最终结果超时（3秒）")
			case <-a.wsCloseCancel:
				log.Println("WebSocket 延迟关闭已被取消（用户重新开始录音）")
				return
			}
			
			// 检查是否重新开始录音
			a.mu.Lock()
			isRecording = a.recording
			a.mu.Unlock()
			if isRecording {
				log.Println("用户已重新开始录音，跳过关闭 WebSocket")
				return
			}
			
			// 提交累积的部分文本（如果有）
			a.checkAndCommitPartialText()
			
			// 停止 WebSocket 接收协程
			select {
			case a.wsReceiverStop <- true:
				log.Println("已发送停止信号到 WebSocket 接收协程")
			default:
			}
			
			// 等待接收协程退出
			time.Sleep(500 * time.Millisecond)
			
			// 关闭 WebSocket 连接
			if err := a.recognizer.StopStream(); err != nil {
				log.Printf("关闭 WebSocket 连接时出错: %v", err)
			} else {
				log.Println("WebSocket 连接已延迟关闭")
			}
		}()
	} else {
		// HTTP 模式：异步处理剩余的累积部分文本
		go func() {
			time.Sleep(800 * time.Millisecond)
			
			a.mu.Lock()
			isRecording := a.recording
			a.mu.Unlock()
			
			if !isRecording {
				a.checkAndCommitPartialText()
			}
		}()
	}

	// 更新 UI（立即更新，不等待）
	a.window.EnableStartBtn()
	a.window.UpdateStatus("已停止")
	a.window.UpdatePartialText("")

	log.Println("停止录音")
}

func (a *App) recognizesOnRelease() bool {
	return a.cfg.ServiceType == config.ServiceTypeHTTP && a.cfg.UseRemoteService
}

func (a *App) stopRemoteHTTPRecording(capturer *audio.AudioCapturer) {
	if capturer != nil {
		if err := capturer.Stop(); err != nil {
			log.Printf("停止音频采集时出错: %v", err)
		}
		if err := capturer.Cleanup(); err != nil {
			log.Printf("清理音频采集器时出错: %v", err)
		}
	}
	a.bufferMu.Lock()
	pcm := append([]byte(nil), a.audioBuffer.Bytes()...)
	a.audioBuffer.Reset()
	a.bufferMu.Unlock()
	a.mu.Lock()
	a.capturer = nil
	lang := a.currentLang
	a.mu.Unlock()

	go func() {
		var recognized, failure string
		shortestClip := a.cfg.AudioSampleRate * a.cfg.AudioChannels * 2 / 10
		if len(pcm) >= shortestClip && a.hasVoiceActivity(pcm) {
			started := time.Now()
			result, err := a.recognizer.Recognize(a.convertToWAV(pcm), lang)
			if err != nil {
				log.Printf("远程语音识别失败: %v", err)
				failure = "无法完成语音识别，请检查识别服务连接后重试。"
			} else {
				recognized = text.TrimText(text.RemoveExtraSpaces(result.Text))
				log.Printf("远程语音识别完成，耗时 %s，返回 %d 字节", time.Since(started).Round(time.Millisecond), len(recognized))
			}
		}
		a.mu.Lock()
		a.stopping = false
		a.mu.Unlock()
		a.window.FinishRemoteRecognition(recognized, failure)
	}()
}

// hasVoiceActivity 检测音频是否有语音活动（VAD - Voice Activity Detection）
// 通过计算RMS（均方根）值来判断音量
func (a *App) hasVoiceActivity(audioData []byte) bool {
	if len(audioData) < 2 {
		return false
	}

	// 将字节转换为 int16 样本
	samples := make([]int16, len(audioData)/2)
	for i := 0; i < len(samples); i++ {
		samples[i] = int16(binary.LittleEndian.Uint16(audioData[i*2 : i*2+2]))
	}

	// 计算RMS（均方根）值
	var sumSquares int64
	for _, sample := range samples {
		value := int64(sample)
		sumSquares += value * value
	}
	
	if len(samples) == 0 {
		return false
	}
	
	// 计算 RMS（均方根）：sqrt(sum(samples^2) / n)
	meanSquare := float64(sumSquares) / float64(len(samples))
	rms := math.Sqrt(meanSquare) // 计算平方根得到真正的 RMS
	
	// 归一化 RMS 值到 0-1 范围（int16 最大值是 32767）
	// RMS 的最大可能值是 32767，所以归一化是 rms / 32767
	rmsNormalized := rms / 32767.0
	
	// 音量阈值：归一化的 RMS 值必须大于 0.003（约 0.3% 的最大音量）
	// 降低阈值以避免过滤掉轻声说话、句子开头或结尾的部分
	// 0.003 对应大约 98 的原始 RMS 值，可以保留更多语音内容
	// 如果阈值太低，可能会识别噪音，但可以通过后续的结果质量检查来过滤
	volumeThreshold := 0.003
	
	hasVoice := rmsNormalized > volumeThreshold
	
	return hasVoice
}

// accumulatePartialText 累积部分文本（智能合并，避免重复）
func (a *App) accumulatePartialText(newPartial string) string {
	// 如果累积文本为空，直接返回新文本（新句子开始）
	if a.accumulatedPartial == "" {
		return newPartial
	}
	
	// 如果新文本包含旧文本，直接使用新文本（新文本更完整）
	if strings.Contains(newPartial, a.accumulatedPartial) {
		return newPartial
	}
	
	// 如果旧文本包含新文本，保持旧文本（旧文本更完整）
	if strings.Contains(a.accumulatedPartial, newPartial) {
		return a.accumulatedPartial
	}
	
	// 尝试找到重叠部分，合并文本
	// 从新文本的开头查找，看是否与旧文本的结尾有重叠
	oldLen := len(a.accumulatedPartial)
	newLen := len(newPartial)
	
	// 查找重叠部分（最多检查旧文本长度的一半）
	maxOverlap := oldLen
	if maxOverlap > newLen {
		maxOverlap = newLen
	}
	if maxOverlap > 20 { // 最多检查20个字符的重叠
		maxOverlap = 20
	}
	
	// 从最大重叠开始，逐步减少，找到匹配的位置
	for overlap := maxOverlap; overlap > 0; overlap-- {
		if oldLen >= overlap && newLen >= overlap {
			oldEnd := a.accumulatedPartial[oldLen-overlap:]
			newStart := newPartial[:overlap]
			
			if oldEnd == newStart {
				// 找到重叠，合并
				return a.accumulatedPartial + newPartial[overlap:]
			}
		}
	}
	
	// 没有重叠，直接追加（用空格分隔）
	return a.accumulatedPartial + " " + newPartial
}

// startSilenceDetection 启动静音检测
func (a *App) startSilenceDetection() {
	a.silenceTimerMu.Lock()
	defer a.silenceTimerMu.Unlock()
	
	// 停止旧的定时器
	if a.silenceTimer != nil {
		a.silenceTimer.Stop()
	}
	
	// 创建新的定时器，1.5秒后检查静音
	a.silenceTimer = time.AfterFunc(1500*time.Millisecond, func() {
		a.checkAndCommitPartialText()
	})
}

// resetSilenceTimer 重置静音定时器
func (a *App) resetSilenceTimer() {
	a.silenceTimerMu.Lock()
	defer a.silenceTimerMu.Unlock()
	
	if a.silenceTimer != nil {
		a.silenceTimer.Stop()
	}
	
	// 重新启动定时器（1.5秒后提交文本）
	a.silenceTimer = time.AfterFunc(1500*time.Millisecond, func() {
		a.checkAndCommitPartialText()
	})
}

// startSilenceStopTimer 启动长时间静音自动停止定时器
func (a *App) startSilenceStopTimer() {
	a.silenceStopTimerMu.Lock()
	defer a.silenceStopTimerMu.Unlock()
	
	// 停止旧的定时器
	if a.silenceStopTimer != nil {
		a.silenceStopTimer.Stop()
	}
	
	// 创建新的定时器，60秒后自动停止录音
	a.silenceStopTimer = time.AfterFunc(60*time.Second, func() {
		// 检查是否还在录音状态
		a.mu.Lock()
		isRecording := a.recording
		a.mu.Unlock()
		
		if isRecording {
			// 检查距离最后一次语音活动的时间
			a.lastVoiceTimeMu.Lock()
			timeSinceLastVoice := time.Since(a.lastVoiceTime)
			a.lastVoiceTimeMu.Unlock()
			
			// 如果超过60秒没有语音，自动停止录音
			if timeSinceLastVoice >= 60*time.Second {
				log.Println("长时间静音（60秒），自动停止录音")
				a.stopRecording()
			}
		}
	})
}

// resetSilenceStopTimer 重置长时间静音自动停止定时器
func (a *App) resetSilenceStopTimer() {
	a.silenceStopTimerMu.Lock()
	defer a.silenceStopTimerMu.Unlock()
	
	if a.silenceStopTimer != nil {
		a.silenceStopTimer.Stop()
	}
	
	// 重新启动定时器（60秒后检查是否需要停止）
	a.silenceStopTimer = time.AfterFunc(60*time.Second, func() {
		// 检查是否还在录音状态
		a.mu.Lock()
		isRecording := a.recording
		a.mu.Unlock()
		
		if isRecording {
			// 检查距离最后一次语音活动的时间
			a.lastVoiceTimeMu.Lock()
			timeSinceLastVoice := time.Since(a.lastVoiceTime)
			a.lastVoiceTimeMu.Unlock()
			
			// 如果超过60秒没有语音，自动停止录音
			if timeSinceLastVoice >= 60*time.Second {
				log.Println("长时间静音（60秒），自动停止录音")
				a.stopRecording()
			} else {
				// 如果还有语音活动，继续重置定时器
				a.resetSilenceStopTimer()
			}
		}
	})
}

// checkAndCommitPartialText 检查并提交累积的部分文本
// 注意：WebSocket 模式下，服务器会返回最终结果，但用户在最终结果后继续说话的部分结果需要客户端提交
func (a *App) checkAndCommitPartialText() {
	// WebSocket 模式下的特殊处理
	if a.cfg.ServiceType == config.ServiceTypeWebSocket {
		// 检查是否停止录音
		a.mu.Lock()
		isRecording := a.recording
		a.mu.Unlock()
		
		// 只在停止录音后处理
		if !isRecording {
			// 🔧 修复：检查是否最近收到过最终结果
			// 如果在最近 2 秒内收到过最终结果，说明服务器已经返回了完整识别结果
			// 此时不应该再提交部分文本，避免重复
			a.lastFinalResultTimeMu.Lock()
			lastFinalTime := a.lastFinalResultTime
			a.lastFinalResultTimeMu.Unlock()
			
			if !lastFinalTime.IsZero() {
				timeSinceFinal := time.Since(lastFinalTime)
				if timeSinceFinal < 2*time.Second {
					// 最近 2 秒内收到过最终结果，跳过部分文本提交
					log.Printf("WebSocket 模式：跳过部分文本提交（最终结果后 %.0fms）", timeSinceFinal.Seconds()*1000)
					// 清空累积的部分文本
					a.partialTextMu.Lock()
					a.accumulatedPartial = ""
					a.partialTextMu.Unlock()
					return
				}
			}
			
			a.partialTextMu.Lock()
			accumulated := a.accumulatedPartial
			a.partialTextMu.Unlock()
			
			if accumulated != "" {
				processedText := text.RemoveExtraSpaces(accumulated)
				processedText = text.TrimText(processedText)
				
				if processedText != "" && text.IsValidResult(processedText) {
					// 检查是否重复
					if !a.textProcessor.IsDuplicate(processedText) {
						a.textProcessor.AddRecentText(processedText)
						
						// 提交累积的部分文本（最终结果后用户继续说话的内容）
						a.window.QueueUpdate(func() {
							a.window.AppendConfirmedText(processedText)
							a.window.UpdatePartialText("") // 清空部分文本
						})
						
						// 清空累积的部分文本
						a.partialTextMu.Lock()
						a.accumulatedPartial = ""
						a.partialTextMu.Unlock()
						
						log.Printf("WebSocket 模式：提交最终结果后的累积部分文本: %s", processedText)
					}
				}
			}
		}
		// WebSocket 模式下，录音期间的部分文本由 receiveWebSocketResults 协程处理
		return
	}
	
	// HTTP 模式：原有逻辑
	// 检查是否还在录音状态
	a.mu.Lock()
	isRecording := a.recording
	a.mu.Unlock()
	
	// 如果已经停止录音，直接提交所有累积文本（不检查时间）
	if !isRecording {
		a.partialTextMu.Lock()
		accumulated := a.accumulatedPartial
		a.partialTextMu.Unlock()
		
		if accumulated != "" {
			processedText := text.RemoveExtraSpaces(accumulated)
			processedText = text.TrimText(processedText)
			
			if processedText != "" && text.IsValidResult(processedText) {
				// 检查是否重复
				if !a.textProcessor.IsDuplicate(processedText) {
					// 添加到最近文本
					a.textProcessor.AddRecentText(processedText)
					
					// 更新已确认文本
					a.window.QueueUpdate(func() {
						a.window.AppendConfirmedText(processedText)
						a.window.UpdatePartialText("") // 清空部分文本
						
						// 如果启用自动修复且文本足够长
						if a.cfg.AutoFixPunctuation && len(processedText) >= 10 {
							go a.autoFixPunctuation()
						}
					})
					
					// 清空累积的部分文本
					a.partialTextMu.Lock()
					a.accumulatedPartial = ""
					a.partialTextMu.Unlock()
					
					// 重置语音活动时间，以便新的语音能正确计时
					a.lastVoiceTimeMu.Lock()
					a.lastVoiceTime = time.Now()
					a.lastVoiceTimeMu.Unlock()
					
					// 重置静音定时器，以便新的语音能正确触发
					a.resetSilenceTimer()
					
					// 重置长时间静音自动停止定时器
					a.resetSilenceStopTimer()
					
					log.Printf("停止录音，提交累积文本: %s", processedText)
					return
				}
			}
		}
		return
	}
	
	// 如果还在录音，检查静音超时
	a.lastVoiceTimeMu.Lock()
	timeSinceLastVoice := time.Since(a.lastVoiceTime)
	a.lastVoiceTimeMu.Unlock()
	
	// 如果距离最后一次语音活动超过1.5秒，提交累积的部分文本
	if timeSinceLastVoice >= 1500*time.Millisecond {
		a.partialTextMu.Lock()
		accumulated := a.accumulatedPartial
		a.partialTextMu.Unlock()
		
		if accumulated != "" {
			processedText := text.RemoveExtraSpaces(accumulated)
			processedText = text.TrimText(processedText)
			
			if processedText != "" && text.IsValidResult(processedText) {
				// 检查是否重复
				if !a.textProcessor.IsDuplicate(processedText) {
					// 添加到最近文本
					a.textProcessor.AddRecentText(processedText)
					
					// 更新已确认文本
					a.window.QueueUpdate(func() {
						a.window.AppendConfirmedText(processedText)
						a.window.UpdatePartialText("") // 清空部分文本
						
						// 如果启用自动修复且文本足够长
						if a.cfg.AutoFixPunctuation && len(processedText) >= 10 {
							go a.autoFixPunctuation()
						}
					})
					
					// 清空累积的部分文本
					a.partialTextMu.Lock()
					a.accumulatedPartial = ""
					a.partialTextMu.Unlock()
					
					// 重置语音活动时间，以便新的语音能正确计时
					a.lastVoiceTimeMu.Lock()
					a.lastVoiceTime = time.Now()
					a.lastVoiceTimeMu.Unlock()
					
					// 重置静音定时器，以便新的语音能正确触发
					a.resetSilenceTimer()
					
					// 重置长时间静音自动停止定时器
					a.resetSilenceStopTimer()
					
					log.Printf("静音超时，提交累积文本: %s", processedText)
				}
			}
		}
	}
}

// processAudioWithPartial 处理音频数据
func (a *App) processAudioWithPartial(audioData []byte) {
	// 检查是否还在录音状态
	a.mu.Lock()
	isRecording := a.recording
	a.mu.Unlock()
	
	if !isRecording {
		return
	}
	
	// 根据服务类型选择处理方式
	switch a.cfg.ServiceType {
	case config.ServiceTypeWebSocket:
		a.processAudioWebSocket(audioData)
	default:
		a.processAudioHTTP(audioData)
	}
}

// processAudioHTTP HTTP 模式处理音频
func (a *App) processAudioHTTP(audioData []byte) {
	// 转换为 WAV 格式
	wavData := a.convertToWAV(audioData)

	// 检查音频数据大小（至少要有 WAV 头 + 一些音频数据）
	if len(wavData) < 1000 {
		return
	}

	// 发送识别请求（使用普通识别接口，更稳定）
	result, err := a.recognizer.Recognize(wavData, a.currentLang)
	if err != nil {
		log.Printf("识别错误: %v", err)
		return
	}

	if result.Text == "" {
		return
	}

	// 处理文本
	processedText := text.RemoveExtraSpaces(result.Text)
	processedText = text.TrimText(processedText)

	if processedText == "" {
		return
	}

	// 结果质量检查
	if !text.IsValidResult(processedText) {
		return
	}

	// 检查是否还在录音状态（识别可能花费了一些时间）
	a.mu.Lock()
	isRecording := a.recording
	a.mu.Unlock()
	
	if !isRecording {
		// 如果已经停止录音，直接提交
		if !a.textProcessor.IsDuplicate(processedText) {
			a.textProcessor.AddRecentText(processedText)
			a.window.QueueUpdate(func() {
				a.window.AppendConfirmedText(processedText)
			})
			log.Printf("识别结果: %s", processedText)
			
			// 清空累积的部分文本，避免 checkAndCommitPartialText 重复提交
			a.partialTextMu.Lock()
			a.accumulatedPartial = ""
			a.partialTextMu.Unlock()
		}
		return
	}

	// 累积部分文本（作为实时显示）
	a.partialTextMu.Lock()
	accumulated := a.accumulatePartialText(processedText)
	a.accumulatedPartial = accumulated
	a.partialTextMu.Unlock()
	
	// 更新语音活动时间（收到识别结果说明有语音活动）
	a.lastVoiceTimeMu.Lock()
	a.lastVoiceTime = time.Now()
	a.lastVoiceTimeMu.Unlock()
	
	// 重置静音定时器（有新的语音活动，重新计时）
	a.resetSilenceTimer()
	
	// 重置长时间静音自动停止定时器
	a.resetSilenceStopTimer()
}

// processAudioWebSocket WebSocket 模式处理音频
func (a *App) processAudioWebSocket(audioData []byte) {
	// WebSocket 模式直接发送 PCM 数据（不需要 WAV 头）
	if len(audioData) < 100 {
		return
	}

	// 🔍 调试：记录发送音频的时间
	sendTime := time.Now()
	audioDuration := float64(len(audioData)) / (float64(a.cfg.AudioSampleRate) * 2) // 秒
	log.Printf("[调试-发送] 时间=%s 音频大小=%d字节 时长=%.2f秒", sendTime.Format("15:04:05.000"), len(audioData), audioDuration)

	// 发送音频数据到 WebSocket
	if err := a.recognizer.SendAudio(audioData); err != nil {
		log.Printf("WebSocket 发送音频失败: %v，尝试重新连接...", err)
		
		// 🔧 修复：发送失败时尝试重新连接
		// 检查是否还在录音状态
		a.mu.Lock()
		isRecording := a.recording
		a.mu.Unlock()
		
		if isRecording {
			// 尝试重新启动流式识别（会自动重新连接）
			lang := a.cfg.Language
			if lang == "" {
				lang = "zh"
			}
			if err := a.recognizer.StartStream(lang); err != nil {
				log.Printf("WebSocket 重新连接失败: %v", err)
				return
			}
			log.Println("✓ WebSocket 已重新连接")
			
			// 重新发送音频数据
			if err := a.recognizer.SendAudio(audioData); err != nil {
				log.Printf("重新发送音频失败: %v", err)
				return
			}
			
			// 重置接收协程
			a.wsReceiverOnce = sync.Once{}
			a.wsReceiverStop = make(chan bool, 1)
		}
		return
	}

	// 启动结果接收协程（只启动一次）
	a.startWebSocketReceiver()
}

// startWebSocketReceiver 启动 WebSocket 结果接收协程
func (a *App) startWebSocketReceiver() {
	a.wsReceiverOnce.Do(func() {
		go a.receiveWebSocketResults()
	})
}

// receiveWebSocketResults 持续接收 WebSocket 识别结果
func (a *App) receiveWebSocketResults() {
	log.Println("WebSocket 结果接收协程已启动")
	
	// 累积的部分结果文本（用于显示整段话）
	var accumulatedOnlineText string
	
	for {
		// 检查是否需要停止
		select {
		case <-a.wsReceiverStop:
			log.Println("WebSocket 结果接收协程已停止")
			return
		default:
		}
		
		// 检查是否还在录音
		a.mu.Lock()
		isRecording := a.recording
		a.mu.Unlock()
		
		// 接收识别结果（在停止录音后也会继续接收，等待最终结果）
		// 使用 defer recover 捕获可能的 panic
		var result *service.StreamResult
		var err error
		func() {
			defer func() {
				if r := recover(); r != nil {
					log.Printf("接收 WebSocket 结果时发生 panic: %v", r)
					err = fmt.Errorf("websocket read panic: %v", r)
				}
			}()
			result, err = a.recognizer.ReceiveResult()
		}()
		
		if err != nil {
			// 检查是否是连接关闭错误
			errStr := err.Error()
			if strings.Contains(errStr, "closed") || 
			   strings.Contains(errStr, "EOF") ||
			   strings.Contains(errStr, "failed websocket connection") ||
			   strings.Contains(errStr, "connection not established") ||
			   strings.Contains(errStr, "websocket read panic") {
				log.Printf("WebSocket 连接已关闭或失败，接收协程退出: %v", err)
				return
			}
			// 超时或其他错误，继续尝试
			continue
		}
		
		if result == nil || result.Text == "" {
			continue
		}
		
		// 🔍 调试：记录收到结果的时间
		recvTime := time.Now()
		
		// 处理文本
		processedText := text.RemoveExtraSpaces(result.Text)
		processedText = text.TrimText(processedText)
		
		if processedText == "" {
			continue
		}
		
		// 结果质量检查
		if !text.IsValidResult(processedText) {
			continue
		}
		
		if result.IsFinal {
			// 最终结果（2pass-offline）：包含完整的、经过优化的识别结果
			// 记录最终结果时间，用于延迟处理部分结果
			a.lastFinalResultTimeMu.Lock()
			a.lastFinalResultTime = time.Now()
			a.lastFinalResultTimeMu.Unlock()
			
			// 先清空部分结果显示
			a.window.QueueUpdate(func() {
				a.window.UpdatePartialText("") // 清空部分文本
			})
			
			// 检查是否重复（与之前的确认文本比较）
			if !a.textProcessor.IsDuplicate(processedText) {
				a.textProcessor.AddRecentText(processedText)
				// 🔍 调试：记录发送到 UI 的时间
				uiTime := time.Now()
				a.window.QueueUpdate(func() {
					a.window.AppendConfirmedText(processedText)
				})
				log.Printf("[调试-最终] 时间=%s 文本=%s", recvTime.Format("15:04:05.000"), processedText)
				log.Printf("[调试-UI更新] 时间=%s 延迟=%.0fms", uiTime.Format("15:04:05.000"), uiTime.Sub(recvTime).Seconds()*1000)
			} else {
				log.Printf("WebSocket 最终结果（跳过重复）: %s", processedText)
			}
			
			// 清空累积的部分文本
			a.partialTextMu.Lock()
			a.accumulatedPartial = ""
			a.partialTextMu.Unlock()
			accumulatedOnlineText = ""
			
			// 如果已经停止录音，收到最终结果后可以退出
			if !isRecording {
				log.Println("已收到最终结果，接收协程退出")
				return
			}
			
		} else {
			// 部分结果（2pass-online）：实时识别结果
			// 检查是否在最终结果后的延迟期内
			a.lastFinalResultTimeMu.Lock()
			lastFinalTime := a.lastFinalResultTime
			a.lastFinalResultTimeMu.Unlock()
			
			isAfterFinal := false
			if !lastFinalTime.IsZero() {
				timeSinceFinal := time.Since(lastFinalTime)
				if timeSinceFinal < 500*time.Millisecond {
					// 在最终结果后的 500ms 内，这是新的内容
					// 不再忽略，而是开始新的累积（作为最终结果的后续内容）
					log.Printf("WebSocket 部分结果（最终结果后 %.0fms，开始新累积）: %s", timeSinceFinal.Seconds()*1000, processedText)
					isAfterFinal = true
					// 重置累积文本，开始新的累积
					accumulatedOnlineText = processedText
				}
			}
			
			if !isAfterFinal {
				// 部分结果（2pass-online）：实时识别结果
				// FunASR 的 2pass-online 返回的是增量文本，需要累积
				// 判断是否是新的一段（如果新文本不是累积文本的延续，则替换）
				if strings.HasPrefix(processedText, accumulatedOnlineText) {
					// 新文本是累积文本的延续，直接使用新文本
					accumulatedOnlineText = processedText
				} else if len(processedText) > len(accumulatedOnlineText) && 
				          strings.Contains(processedText, accumulatedOnlineText) {
					// 新文本包含累积文本，使用新文本
					accumulatedOnlineText = processedText
				} else if accumulatedOnlineText == "" {
					// 累积文本为空，使用新文本
					accumulatedOnlineText = processedText
				} else {
					// 新文本可能是增量，追加到累积文本
					// 检查是否有重叠部分
					overlap := findOverlap(accumulatedOnlineText, processedText)
					if overlap > 0 {
						// 有重叠，只追加非重叠部分
						accumulatedOnlineText = accumulatedOnlineText + processedText[overlap:]
					} else {
						// 无重叠，直接追加
						accumulatedOnlineText = accumulatedOnlineText + processedText
					}
				}
			}
			
			a.partialTextMu.Lock()
			a.accumulatedPartial = accumulatedOnlineText
			a.partialTextMu.Unlock()
			
			// 🔍 调试：记录发送到 UI 的时间
			uiTime := time.Now()
			a.window.QueueUpdate(func() {
				a.window.UpdatePartialText(accumulatedOnlineText)
			})
			log.Printf("[调试-部分] 时间=%s 文本=%s", recvTime.Format("15:04:05.000"), processedText)
			log.Printf("[调试-UI更新] 时间=%s 延迟=%.0fms 累积=%s", uiTime.Format("15:04:05.000"), uiTime.Sub(recvTime).Seconds()*1000, accumulatedOnlineText)
		}
		
		// 更新语音活动时间
		a.lastVoiceTimeMu.Lock()
		a.lastVoiceTime = time.Now()
		a.lastVoiceTimeMu.Unlock()
		
		// 重置静音定时器
		a.resetSilenceTimer()
		a.resetSilenceStopTimer()
		
		// 如果已经停止录音，检查是否应该退出
		// 在停止录音后，最多等待 3 秒接收最终结果
		if !isRecording {
			// 检查是否重新开始录音
			a.mu.Lock()
			isRecordingNow := a.recording
			a.mu.Unlock()
			
			if isRecordingNow {
				// 用户重新开始录音，继续正常处理
				continue
			}
			
			// 检查等待时间（从第一次检测到停止录音开始）
			// 这里我们使用一个简单的超时机制：如果连续多次超时（比如5次），就退出
			// 实际上，ReceiveResult 已经有超时机制，如果长时间没有结果，会继续循环
			// 我们可以在停止录音后设置一个最大等待时间
			// 但为了简单，我们让它在收到最终结果或连接关闭时退出
			// 延迟关闭逻辑会在 4 秒后关闭连接，那时会触发连接关闭错误并退出
		}
	}
}

// findOverlap 查找两个字符串的重叠长度（s1的后缀与s2的前缀）
func findOverlap(s1, s2 string) int {
	maxOverlap := len(s1)
	if len(s2) < maxOverlap {
		maxOverlap = len(s2)
	}
	
	for i := maxOverlap; i > 0; i-- {
		if strings.HasSuffix(s1, s2[:i]) {
			return i
		}
	}
	return 0
}

// convertToWAV 转换为 WAV 格式
func (a *App) convertToWAV(pcmData []byte) []byte {
	buf := &bytes.Buffer{}

	// WAV 文件头
	// RIFF 头
	buf.WriteString("RIFF")
	binary.Write(buf, binary.LittleEndian, uint32(36+len(pcmData)))
	buf.WriteString("WAVE")

	// fmt 子块
	buf.WriteString("fmt ")
	binary.Write(buf, binary.LittleEndian, uint32(16))           // 子块大小
	binary.Write(buf, binary.LittleEndian, uint16(1))            // 音频格式 (PCM)
	binary.Write(buf, binary.LittleEndian, uint16(a.cfg.AudioChannels))
	binary.Write(buf, binary.LittleEndian, uint32(a.cfg.AudioSampleRate))
	binary.Write(buf, binary.LittleEndian, uint32(a.cfg.AudioSampleRate*a.cfg.AudioChannels*2)) // 字节率
	binary.Write(buf, binary.LittleEndian, uint16(a.cfg.AudioChannels*2))                       // 块对齐
	binary.Write(buf, binary.LittleEndian, uint16(16))                                          // 位深度

	// data 子块
	buf.WriteString("data")
	binary.Write(buf, binary.LittleEndian, uint32(len(pcmData)))
	buf.Write(pcmData)

	return buf.Bytes()
}

// switchLanguage 切换语言
func (a *App) switchLanguage(lang string) {
	a.mu.Lock()
	defer a.mu.Unlock()

	if a.recording {
		a.window.ShowInfo("提示", "请先停止录音再切换语言")
		return
	}

	// 切换语言（lang 参数：zh 或 en）
	if lang == "zh" || lang == "en" {
		a.currentLang = lang
	} else {
		// 如果参数无效，切换当前语言
		if a.currentLang == "zh" {
			a.currentLang = "en"
		} else {
			a.currentLang = "zh"
		}
	}

	// 更新 UI
	a.window.UpdateLangBtn(a.currentLang)
	langName := "中文"
	if a.currentLang == "en" {
		langName = "English"
	}
	a.window.UpdateStatus("未开始 (当前: " + langName + ")")

	log.Printf("切换语言: %s", a.currentLang)
}

// clearText 清空文本
func (a *App) clearText() {
	a.window.UpdatePartialText("")
	a.window.UpdateConfirmedText("")
	log.Println("清空文本")
}

// fixPunctuation 修复标点
func (a *App) fixPunctuation() {
	text := a.window.GetConfirmedText()
	if text == "" {
		a.window.ShowInfo("提示", "没有文本需要修复")
		return
	}

	if a.cfg.APIKey == "" {
		a.window.ShowInfo("提示", "请先配置 API Key")
		return
	}

	a.window.UpdateStatus("正在修复标点...")

	go func() {
		fixed, err := a.punctFixer.Fix(text)
		if err != nil {
			a.window.QueueUpdate(func() {
				a.window.ShowError("错误", "修复失败: "+err.Error())
				a.window.UpdateStatus("修复失败")
			})
			return
		}

		a.window.QueueUpdate(func() {
			a.window.UpdateConfirmedText(fixed)
			a.window.UpdateStatus("修复完成")
		})

		log.Println("标点修复完成")
	}()
}

// autoFixPunctuation 自动修复标点
func (a *App) autoFixPunctuation() {
	if a.cfg.APIKey == "" {
		return
	}

	text := a.window.GetConfirmedText()
	if text == "" || len(text) < 10 {
		return
	}

	fixed, err := a.punctFixer.Fix(text)
	if err != nil {
		log.Printf("自动修复失败: %v", err)
		return
	}

	// 只在文本未变化时更新（避免覆盖用户编辑）
	a.window.QueueUpdate(func() {
		currentText := a.window.GetConfirmedText()
		if currentText == text {
			a.window.UpdateConfirmedText(fixed)
		}
	})
}

// showConfig 显示配置
func (a *App) showConfig() {
	a.window.ShowConfigDialog(
		a.cfg.APIKey,
		a.cfg.APIBaseURL,
		a.cfg.AutoFixPunctuation,
		func(apiKey, apiBaseURL string, autoFix bool) {
			// 保存配置
			a.cfg.APIKey = apiKey
			a.cfg.APIBaseURL = apiBaseURL
			a.cfg.AutoFixPunctuation = autoFix

			// 更新标点修复器
			a.punctFixer.SetAPIKey(apiKey)
			a.punctFixer.SetAPIBaseURL(apiBaseURL)

			// 保存到环境变量（仅当前会话）
			os.Setenv("AI_API_KEY", apiKey)
			os.Setenv("AI_API_BASE_URL", apiBaseURL)

			a.window.ShowInfo("提示", "配置已保存")
			log.Println("配置已更新")
		},
	)
}

// cleanup 清理资源
func (a *App) cleanup() {
	log.Println("清理资源...")

	// 停止录音
	if a.recording {
		a.stopRecording()
	}

	// 关闭识别器连接
	if a.recognizer != nil {
		a.recognizer.Close()
	}

	// 停止 Python 服务
	if a.pythonManager != nil {
		a.pythonManager.Stop()
	}

	log.Println("资源清理完成")
}
