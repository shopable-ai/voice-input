// +build fyne

package main

import (
	"bytes"
	"encoding/binary"
	"log"
	"math"
	"os"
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
	window          *ui.MainWindow
	capturer        *audio.AudioCapturer
	funasrClient    *service.FunASRClient
	pythonManager   *service.PythonServiceManager
	textProcessor   *text.Processor
	punctFixer      *text.PunctuationFixer

	// 状态
	recording       bool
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
}

func main() {
	if handled, err := audio.ListInputsIfRequested(os.Args[1:], os.Stdout); handled {
		if err != nil {
			log.Fatal(err)
		}
		return
	}

	// 设置中文字体（修复乱码问题）
	// 使用 Arial Unicode MS 支持中文显示
	fontPath := "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"
	if _, err := os.Stat(fontPath); err == nil {
		os.Setenv("FYNE_FONT", fontPath)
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
		cfg:           cfg,
		currentLang:   "zh",
		audioBuffer:   &bytes.Buffer{},
		textProcessor: text.NewProcessor(),
		punctFixer:    text.NewPunctuationFixer(cfg.APIKey, cfg.APIBaseURL),
	}

	// 根据配置决定是否启动本地 Python 服务
	if cfg.UseRemoteService {
		log.Printf("使用远程 FunASR 服务: %s", cfg.FunASRBaseURL)
		log.Println("跳过本地 Python 服务启动")
	} else {
		// 启动本地 Python 服务
		log.Println("正在启动本地 FunASR 服务...")
		app.pythonManager = service.NewPythonServiceManager(cfg.FunASRPort, cfg.ModelDir)
		if err := app.pythonManager.Start(); err != nil {
			log.Printf("警告: 无法启动 FunASR 服务: %v", err)
			log.Println("请确保已安装 Python 和 FunASR 依赖")
			log.Println("依赖清单: services/funasr/requirements.txt（发布包: python-service/requirements.txt）")
			log.Println()
			log.Println("提示: 如果已部署远程服务，可以设置环境变量:")
			log.Println("  FUNASR_SERVICE_URL=http://服务器IP:端口")
			log.Println("  FUNASR_USE_REMOTE=true")
		} else {
			// 延迟确保服务启动
			time.Sleep(2 * time.Second)
		}
	}

	// 创建 FunASR 客户端
	app.funasrClient = service.NewFunASRClient(cfg.FunASRBaseURL)

	// 检查服务健康状态
	log.Printf("正在连接到 FunASR 服务: %s", cfg.FunASRBaseURL)
	if err := app.funasrClient.HealthCheck(); err != nil {
		log.Printf("警告: FunASR 服务健康检查失败: %v", err)
		log.Printf("请检查:")
		log.Printf("  1. 服务地址是否正确: %s", cfg.FunASRBaseURL)
		if cfg.UseRemoteService {
			log.Printf("  2. 远程服务器是否已启动并允许访问")
			log.Printf("  3. 防火墙是否允许端口访问")
		} else {
			log.Printf("  2. 本地 Python 服务是否正常启动")
		}
	} else {
		log.Println("✓ FunASR 服务连接成功")
	}

	// 创建 UI
	app.window = ui.NewMainWindow()

	// 设置回调
	app.setupCallbacks()

	// 设置窗口关闭事件
	app.window.SetOnClosed(func() {
		app.cleanup()
	})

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
			a.window.ShowError("错误", err.Error())
		}
	})

	// 停止录音
	a.window.OnStop(func() {
		a.stopRecording()
	})

	// 切换语言
	a.window.OnLangSwitch(func() {
		a.switchLanguage()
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
	if a.recording {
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
		a.cfg.AudioInputDevice,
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
	
	// 启动静音检测定时器
	a.startSilenceDetection()

	// 启动音频采集
	// 使用普通识别接口，每2秒发送一次识别请求
	err = a.capturer.Start(func(audioData []byte) error {
		// 添加到缓冲区（不在这里过滤，让更多音频进入缓冲区）
		a.bufferMu.Lock()
		a.audioBuffer.Write(audioData)
		currentBufferSize := a.audioBuffer.Len()
		a.bufferMu.Unlock()

		// 当缓冲区达到2秒的音频数据时，发送识别请求
		// 使用普通识别接口，更稳定可靠
		minBufferSize := a.cfg.AudioSampleRate * 2 * 2 // 2秒的音频数据（16kHz, 16bit, 单声道）
		if currentBufferSize >= minBufferSize {
			a.bufferMu.Lock()
			bufferData := a.audioBuffer.Bytes()
			
			// 检查整个缓冲区的音量（使用更宽松的阈值）
			hasVoice := a.hasVoiceActivity(bufferData)
			
			// 更新最后语音活动时间
			if hasVoice {
				a.lastVoiceTimeMu.Lock()
				a.lastVoiceTime = time.Now()
				a.lastVoiceTimeMu.Unlock()
				
				// 重置静音定时器
				a.resetSilenceTimer()
				
				// 取2秒的数据进行识别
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

					// 异步处理识别（使用普通识别接口）
					go a.processAudioWithPartial(audioToSend)
				} else {
					// 如果缓冲区数据不够2秒，但已经有一些数据，也发送
					audioToSend := make([]byte, len(bufferData))
					copy(audioToSend, bufferData)
					a.audioBuffer.Reset()
					a.bufferMu.Unlock()
					
					go a.processAudioWithPartial(audioToSend)
				}
			} else {
				// 静音，但不清空缓冲区，继续累积（可能是句子间的短暂停顿）
				// 如果缓冲区太大（超过5秒），才清空
				if currentBufferSize > a.cfg.AudioSampleRate*2*5 {
					a.audioBuffer.Reset()
				}
				a.bufferMu.Unlock()
			}
		}

		return nil
	})

	if err != nil {
		a.capturer.Cleanup()
		a.mu.Lock()
		a.capturer = nil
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
	if !a.recording {
		a.mu.Unlock()
		return
	}
	a.recording = false
	a.mu.Unlock()

	// 停止静音检测定时器
	a.silenceTimerMu.Lock()
	if a.silenceTimer != nil {
		a.silenceTimer.Stop()
		a.silenceTimer = nil
	}
	a.silenceTimerMu.Unlock()
	
	// 处理剩余的音频缓冲区（如果有足够的数据且不是静音）
	a.bufferMu.Lock()
	if a.audioBuffer.Len() >= a.cfg.AudioSampleRate*2 { // 至少1秒的数据才处理
		bufferData := a.audioBuffer.Bytes()
		// 检查是否有语音活动
		if a.hasVoiceActivity(bufferData) {
			audioToSend := make([]byte, len(bufferData))
			copy(audioToSend, bufferData)
			a.audioBuffer.Reset()
			a.bufferMu.Unlock()
			
			// 处理最后的音频数据（使用普通识别）
			log.Println("处理最后的音频数据...")
			go a.processAudioWithPartial(audioToSend)
		} else {
			// 静音，清空缓冲区
			a.audioBuffer.Reset()
			a.bufferMu.Unlock()
			log.Println("最后的音频数据是静音，已跳过")
		}
	} else {
		a.bufferMu.Unlock()
	}
	
	// 停止音频采集
	if a.capturer != nil {
		a.capturer.Stop()
		a.capturer.Cleanup()
		a.capturer = nil
	}
	
	// 异步处理剩余的累积部分文本（避免阻塞UI）
	go func() {
		// 等待最后的识别结果
		time.Sleep(800 * time.Millisecond)
		
		// 检查是否还在录音状态（可能用户又重新开始了）
		a.mu.Lock()
		isRecording := a.recording
		a.mu.Unlock()
		
		if !isRecording {
			// 提交累积的部分文本
			a.checkAndCommitPartialText()
		}
	}()

	// 更新 UI（立即更新，不等待）
	a.window.EnableStartBtn()
	a.window.UpdateStatus("已停止")
	a.window.UpdatePartialText("")

	log.Println("停止录音")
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
	// 只在调试时输出日志，避免日志过多
	// if !hasVoice {
	// 	log.Printf("检测到静音，跳过识别。RMS: %.2f (归一化: %.4f, 阈值: %.4f)", rms, rmsNormalized, volumeThreshold)
	// }
	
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
	
	// 重新启动定时器
	a.silenceTimer = time.AfterFunc(1500*time.Millisecond, func() {
		a.checkAndCommitPartialText()
	})
}

// checkAndCommitPartialText 检查并提交累积的部分文本
func (a *App) checkAndCommitPartialText() {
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
					
					log.Printf("静音超时，提交累积文本: %s", processedText)
				}
			}
		}
	}
}

// processAudioStream 处理流式音频数据（实时显示）
func (a *App) processAudioStream(audioData []byte, isFirst, isLast bool) {
	// 检查是否还在录音状态
	a.mu.Lock()
	isRecording := a.recording
	a.mu.Unlock()
	
	if !isRecording && !isLast {
		// 如果已经停止录音且不是最后一段，直接返回
		return
	}
	
	// 转换为 WAV 格式
	wavData := a.convertToWAV(audioData)

	// 检查音频数据大小（至少要有 WAV 头 + 一些音频数据）
	if len(wavData) < 1000 {
		return
	}

	// 发送流式识别请求
	result, err := a.funasrClient.RecognizeStream(wavData, a.currentLang, isFirst, isLast)
	if err != nil {
		// 检查是否是超时错误
		if strings.Contains(err.Error(), "timeout") || strings.Contains(err.Error(), "deadline exceeded") {
			log.Printf("流式识别超时，回退到普通识别: %v", err)
		} else {
			log.Printf("流式识别错误，回退到普通识别: %v", err)
		}
		
		// 如果流式识别失败，立即回退到普通识别（但只在还在录音时）
		if isRecording || isLast {
			// 使用普通识别接口，更稳定可靠
			go a.processAudio(audioData)
		}
		return
	}
	
	// 再次检查是否还在录音状态（识别可能花费了一些时间）
	a.mu.Lock()
	isRecording = a.recording
	a.mu.Unlock()
	
	if !isRecording && !isLast {
		// 如果已经停止录音且不是最后一段，直接返回
		return
	}

	// 实时显示部分结果（累积显示）
	if result.Partial != "" {
		processedPartial := text.RemoveExtraSpaces(result.Partial)
		processedPartial = text.TrimText(processedPartial)
		
		if processedPartial != "" {
			// 累积部分文本（智能合并，避免重复）
			a.partialTextMu.Lock()
			accumulated := a.accumulatePartialText(processedPartial)
			a.accumulatedPartial = accumulated
			a.partialTextMu.Unlock()
			
			// 更新语音活动时间（收到部分结果说明有语音活动）
			a.lastVoiceTimeMu.Lock()
			a.lastVoiceTime = time.Now()
			a.lastVoiceTimeMu.Unlock()
			
			// 重置静音定时器（有新的语音活动，重新计时）
			a.resetSilenceTimer()
			
			// 更新UI显示累积的部分文本
			a.window.QueueUpdate(func() {
				a.window.UpdatePartialText(accumulated)
			})
		}
	}

	// 如果是最终结果，更新已确认文本
	if result.IsFinal && result.Text != "" {
		processedText := text.RemoveExtraSpaces(result.Text)
		processedText = text.TrimText(processedText)

		if processedText != "" {
			// 结果质量检查
			if text.IsValidResult(processedText) {
				// 检查是否重复
				if !a.textProcessor.IsDuplicate(processedText) {
					// 添加到最近文本
					a.textProcessor.AddRecentText(processedText)

					// 更新已确认文本
					a.window.QueueUpdate(func() {
						a.window.AppendConfirmedText(processedText)
						a.window.UpdatePartialText("") // 清空部分文本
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
					
					// 如果启用自动修复且文本足够长
					if a.cfg.AutoFixPunctuation && len(processedText) >= 10 {
						go a.autoFixPunctuation()
					}

					log.Printf("识别结果: %s", processedText)
				}
			}
		}
	} else if isLast {
		// 如果是最后一段但不是最终结果，也尝试提交累积的部分文本
		// 这可以确保停止录音时能提交所有内容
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
					
					log.Printf("最后一段，提交累积文本: %s", processedText)
				}
			}
		}
	}
}

// processAudioWithPartial 处理音频数据（使用普通识别，但累积显示为部分文本）
func (a *App) processAudioWithPartial(audioData []byte) {
	// 检查是否还在录音状态
	a.mu.Lock()
	isRecording := a.recording
	a.mu.Unlock()
	
	if !isRecording {
		return
	}
	
	// 转换为 WAV 格式
	wavData := a.convertToWAV(audioData)

	// 检查音频数据大小（至少要有 WAV 头 + 一些音频数据）
	if len(wavData) < 1000 {
		return
	}

	// 发送识别请求（使用普通识别接口，更稳定）
	result, err := a.funasrClient.Recognize(wavData, a.currentLang)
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
	isRecording = a.recording
	a.mu.Unlock()
	
	if !isRecording {
		// 如果已经停止录音，直接提交
		if !a.textProcessor.IsDuplicate(processedText) {
			a.textProcessor.AddRecentText(processedText)
			a.window.QueueUpdate(func() {
				a.window.AppendConfirmedText(processedText)
			})
			log.Printf("识别结果: %s", processedText)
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
	
	// 更新UI显示累积的部分文本
	a.window.QueueUpdate(func() {
		a.window.UpdatePartialText(accumulated)
	})
	
	log.Printf("部分识别结果: %s (累积: %s)", processedText, accumulated)
}

// processAudio 处理音频数据（非流式，用于回退或最终处理）
func (a *App) processAudio(audioData []byte) {
	// 转换为 WAV 格式
	wavData := a.convertToWAV(audioData)

	// 检查音频数据大小（至少要有 WAV 头 + 一些音频数据）
	if len(wavData) < 1000 {
		log.Printf("音频数据太小，跳过识别: %d 字节", len(wavData))
		return
	}

	// 发送识别请求
	result, err := a.funasrClient.Recognize(wavData, a.currentLang)
	if err != nil {
		log.Printf("识别错误: %v", err)
		// 在 UI 中显示错误提示
		a.window.QueueUpdate(func() {
			errorMsg := err.Error()
			// 过滤掉一些技术性错误信息，显示更友好的提示
			if strings.Contains(errorMsg, "Broken pipe") || strings.Contains(errorMsg, "connection") {
				errorMsg = "连接中断，请重试"
			}
			if len(errorMsg) > 50 {
				errorMsg = errorMsg[:50] + "..."
			}
			a.window.UpdateStatus("识别错误: " + errorMsg)
		})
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

	// 结果质量检查：过滤掉太短、太奇怪或明显错误的结果
	if !text.IsValidResult(processedText) {
		log.Printf("跳过无效结果: %s", processedText)
		return
	}

	// 检查是否重复
	if a.textProcessor.IsDuplicate(processedText) {
		log.Printf("跳过重复文本: %s", processedText)
		return
	}

	// 添加到最近文本
	a.textProcessor.AddRecentText(processedText)

	// 更新已确认文本
	a.window.QueueUpdate(func() {
		a.window.AppendConfirmedText(processedText)
		
		// 如果启用自动修复且文本足够长
		if a.cfg.AutoFixPunctuation && len(processedText) >= 10 {
			go a.autoFixPunctuation()
		}
	})

	log.Printf("识别结果: %s", processedText)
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
func (a *App) switchLanguage() {
	a.mu.Lock()
	defer a.mu.Unlock()

	if a.recording {
		a.window.ShowInfo("提示", "请先停止录音再切换语言")
		return
	}

	// 切换语言
	if a.currentLang == "zh" {
		a.currentLang = "en"
	} else {
		a.currentLang = "zh"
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

	// 停止 Python 服务
	if a.pythonManager != nil {
		a.pythonManager.Stop()
	}

	log.Println("资源清理完成")
}
