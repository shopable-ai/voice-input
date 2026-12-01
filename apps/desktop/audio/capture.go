package audio

import (
	"encoding/binary"
	"errors"
	"log"
	"sync"
	"time"

	"github.com/gordonklaus/portaudio"
)

// AudioCapturer 音频采集器
type AudioCapturer struct {
	stream       *portaudio.Stream
	sampleRate   int
	channels     int
	framesPerBuffer int
	callback     func([]byte) error
	stopChan     chan struct{}
	mu           sync.Mutex
	isRecording  bool
	isStopping   bool // 正在停止标志，防止重复停止
	wg           sync.WaitGroup // 等待 goroutine 完成
}

// NewAudioCapturer 创建音频采集器
func NewAudioCapturer(sampleRate, channels, framesPerBuffer int) (*AudioCapturer, error) {
	// 初始化 PortAudio
	if err := portaudio.Initialize(); err != nil {
		return nil, err
	}

	return &AudioCapturer{
		sampleRate:      sampleRate,
		channels:        channels,
		framesPerBuffer: framesPerBuffer,
		stopChan:        make(chan struct{}),
	}, nil
}

// Start 开始采集音频
func (a *AudioCapturer) Start(callback func([]byte) error) error {
	a.mu.Lock()
	if a.isRecording {
		a.mu.Unlock()
		return errors.New("已经在录音中")
	}
	a.isRecording = true
	a.callback = callback
	a.mu.Unlock()

	// 获取默认输入设备
	device, err := portaudio.DefaultInputDevice()
	if err != nil {
		a.mu.Lock()
		a.isRecording = false
		a.mu.Unlock()
		return err
	}

	// 配置音频流参数
	inputParams := portaudio.StreamParameters{
		Input: portaudio.StreamDeviceParameters{
			Device:   device,
			Channels: a.channels,
			Latency:  device.DefaultLowInputLatency,
		},
		SampleRate:      float64(a.sampleRate),
		FramesPerBuffer: a.framesPerBuffer,
	}

	// 创建音频缓冲区
	buffer := make([]int16, a.framesPerBuffer*a.channels)

	// 打开音频流
	stream, err := portaudio.OpenStream(inputParams, buffer)
	if err != nil {
		a.mu.Lock()
		a.isRecording = false
		a.mu.Unlock()
		return err
	}

	a.stream = stream

	// 启动音频流
	if err := stream.Start(); err != nil {
		a.mu.Lock()
		a.isRecording = false
		a.mu.Unlock()
		return err
	}

	// 在后台处理音频
	a.wg.Add(1)
	go a.processAudio(buffer)

	return nil
}

// processAudio 处理音频数据
func (a *AudioCapturer) processAudio(buffer []int16) {
	defer a.wg.Done()
	
	for {
		// 检查停止信号（在 CGO 调用之前）
		select {
		case <-a.stopChan:
			return
		default:
		}
		
		// 检查是否正在停止
		a.mu.Lock()
		if a.isStopping || !a.isRecording || a.stream == nil {
			a.mu.Unlock()
			return
		}
		stream := a.stream // 保存引用
		a.mu.Unlock()
		
		// 读取音频数据（这是一个 CGO 调用，需要小心处理）
		// 使用 recover 来捕获可能的 panic（虽然不应该发生，但作为最后的安全网）
		func() {
			defer func() {
				if r := recover(); r != nil {
					log.Printf("processAudio: 捕获到 panic: %v", r)
				}
			}()
			
			if err := stream.Read(); err != nil {
				// 如果流已停止或关闭，退出循环
				select {
				case <-a.stopChan:
					return
				default:
				}
				
				a.mu.Lock()
				if a.isStopping || !a.isRecording || a.stream == nil {
					a.mu.Unlock()
					return
				}
				a.mu.Unlock()
				return // 不再 continue，直接返回
			}
		}()
		
		// 再次检查停止信号（在 CGO 调用之后）
		select {
		case <-a.stopChan:
			return
		default:
		}
		
		// 再次检查状态
		a.mu.Lock()
		if a.isStopping || !a.isRecording {
			a.mu.Unlock()
			return
		}
		a.mu.Unlock()

		// 转换为字节数组
		audioData := int16ToBytes(buffer)

		// 回调处理
		if a.callback != nil {
			if err := a.callback(audioData); err != nil {
				// 错误处理
				continue
			}
		}
	}
}

// Stop 停止采集音频
func (a *AudioCapturer) Stop() error {
	a.mu.Lock()
	
	// 如果不在录音状态或正在停止，直接返回
	if !a.isRecording || a.isStopping {
		a.mu.Unlock()
		return nil
	}

	// 标记为停止（防止在等待期间重新启动和重复调用）
	a.isRecording = false
	a.isStopping = true
	
	// 发送停止信号给 goroutine（让它在下次检查时退出）
	select {
	case <-a.stopChan:
		// 已经关闭了，重新创建
		a.stopChan = make(chan struct{})
		close(a.stopChan)
	default:
		close(a.stopChan)
	}
	
	stream := a.stream
	a.mu.Unlock()

	// 等待 goroutine 完成（最多等待 1000ms）
	// 先不停止流，给 goroutine 机会检查停止信号并退出
	done := make(chan struct{})
	go func() {
		a.wg.Wait()
		close(done)
	}()
	
	goroutineExited := false
	select {
	case <-done:
		// goroutine 已安全退出
		goroutineExited = true
	case <-time.After(1000 * time.Millisecond):
		// 超时，goroutine 可能卡在 Read() 调用中
		log.Println("警告: 等待音频处理 goroutine 超时，尝试停止流...")
	}

	// 停止流（这会让正在执行的 stream.Read() 返回错误）
	if stream != nil && !goroutineExited {
		// 如果 goroutine 超时，尝试停止流来中断 Read() 调用
		func() {
			defer func() {
				if r := recover(); r != nil {
					log.Printf("Stop: 停止流时捕获到 panic: %v", r)
				}
			}()
			
			if err := stream.Stop(); err != nil {
				// 忽略错误
			}
		}()
		
		// 再等待一次，给 goroutine 机会因为流停止而退出
		select {
		case <-done:
			goroutineExited = true
		case <-time.After(500 * time.Millisecond):
			log.Println("警告: 停止流后 goroutine 仍未退出，放弃等待")
		}
	} else if stream != nil {
		// goroutine 已经退出，可以安全停止流
		func() {
			defer func() {
				if r := recover(); r != nil {
					log.Printf("Stop: 停止流时捕获到 panic: %v", r)
				}
			}()
			
			if err := stream.Stop(); err != nil {
				// 忽略错误
			}
		}()
	}

	// 关闭音频流（只有在 goroutine 退出后才关闭）
	a.mu.Lock()
	if stream != nil {
		if goroutineExited {
			// goroutine 已退出，可以安全关闭
			func() {
				defer func() {
					if r := recover(); r != nil {
						log.Printf("Stop: 关闭流时捕获到 panic: %v", r)
					}
				}()
				
				if err := stream.Close(); err != nil {
					// 忽略错误
				}
			}()
			
			if a.stream == stream {
				a.stream = nil
			}
		} else {
			// goroutine 未退出，不关闭流（避免 SIGSEGV）
			// 标记为 nil，让 goroutine 自然结束
			log.Println("警告: goroutine 未退出，不关闭流以避免崩溃（可能会泄漏资源）")
			if a.stream == stream {
				a.stream = nil
			}
		}
	}
	
	// 重新创建 stopChan 供下次使用
	a.stopChan = make(chan struct{})
	a.isStopping = false // 重置停止标志
	a.mu.Unlock()

	return nil
}

// Cleanup 清理资源
func (a *AudioCapturer) Cleanup() error {
	if err := a.Stop(); err != nil {
		return err
	}
	return portaudio.Terminate()
}

// int16ToBytes 将 int16 数组转换为字节数组
func int16ToBytes(data []int16) []byte {
	buf := make([]byte, len(data)*2)
	for i, v := range data {
		binary.LittleEndian.PutUint16(buf[i*2:], uint16(v))
	}
	return buf
}

