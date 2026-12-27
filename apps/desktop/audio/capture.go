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
	device       *portaudio.DeviceInfo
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
func NewAudioCapturer(sampleRate, channels, framesPerBuffer int, inputDevice string) (*AudioCapturer, error) {
	// 初始化 PortAudio
	if err := portaudio.Initialize(); err != nil {
		return nil, safePortAudioError(err)
	}
	device, err := resolveInput(inputDevice, portaudio.DefaultInputDevice, portaudio.Devices)
	if err != nil {
		portaudio.Terminate()
		return nil, err
	}

	return &AudioCapturer{
		device:          device,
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

	// 配置音频流参数
	inputParams := portaudio.StreamParameters{
		Input: portaudio.StreamDeviceParameters{
			Device:   a.device,
			Channels: a.channels,
			Latency:  a.device.DefaultLowInputLatency,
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
		return safePortAudioError(err)
	}

	// 启动音频流
	if err := stream.Start(); err != nil {
		if closeErr := stream.Close(); closeErr != nil {
			log.Printf("关闭音频流时出错: %v", safePortAudioError(closeErr))
		}
		a.mu.Lock()
		a.isRecording = false
		a.mu.Unlock()
		return safePortAudioError(err)
	}
	a.stream = stream

	// 在后台处理音频
	a.wg.Add(1)
	go a.processAudio(stream, a.stopChan, buffer)

	return nil
}

// processAudio 处理音频数据
func (a *AudioCapturer) processAudio(stream *portaudio.Stream, stop <-chan struct{}, buffer []int16) {
	defer a.wg.Done()
	defer func() {
		if recovered := recover(); recovered != nil {
			log.Printf("processAudio: 捕获到 panic: %v", recovered)
		}
	}()
	for {
		select {
		case <-stop:
			return
		default:
		}
		if err := stream.Read(); err != nil {
			if errors.Is(err, portaudio.InputOverflowed) {
				continue
			}
			return
		}
		// Deliver the successful read already in flight when Stop is called.
		// Stop waits for this callback before the caller can send its end frame.
		if a.callback != nil {
			_ = a.callback(int16ToBytes(buffer))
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
	return safePortAudioError(portaudio.Terminate())
}

// int16ToBytes 将 int16 数组转换为字节数组
func int16ToBytes(data []int16) []byte {
	buf := make([]byte, len(data)*2)
	for i, v := range data {
		binary.LittleEndian.PutUint16(buf[i*2:], uint16(v))
	}
	return buf
}

