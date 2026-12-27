//go:build !fyne

package main

import (
	"context"
	"errors"
	"log"
	"sync"
	"time"

	"funasr-demo/audio"
	"funasr-demo/config"
	"funasr-demo/service"
	"funasr-demo/ui"
)

const streamConnectionMessage = "无法连接流式识别服务。请检查 WebSocket 地址、服务或 SSH 转发后重试。"

// The WebView invokes microphone start and stop on its UI thread. Released
// sessions can continue to finish on their own connection in the background.
type desktopStreaming struct {
	cfg        *config.Config
	recognizer *service.WebSocketRecognizer
	window     *ui.WebViewWindow
	ctx        context.Context
	cancel     context.CancelFunc
	active     *streamingHold
}

type streamingHold struct {
	id       int
	capturer *audio.AudioCapturer
	cancel   context.CancelCauseFunc
	audio    chan []byte
	mu       sync.Mutex
	released bool
}

func newDesktopStreaming(cfg *config.Config, recognizer *service.WebSocketRecognizer) *desktopStreaming {
	ctx, cancel := context.WithCancel(context.Background())
	return &desktopStreaming{cfg: cfg, recognizer: recognizer, ctx: ctx, cancel: cancel}
}

func (s *desktopStreaming) bind(window *ui.WebViewWindow, startupError string) {
	s.window = window
	window.BindStreaming(s.start, s.stop, startupError)
}

func (s *desktopStreaming) start(id int) {
	started := time.Now()
	if s.active != nil {
		s.stop(s.active.id, true)
	}
	if s.cfg.AudioSampleRate != 16000 || s.cfg.AudioChannels != 1 {
		s.window.FinishStreaming(id, "", "流式识别需要 16 kHz 单声道音频。请检查桌面录音配置。")
		return
	}

	capturer, err := audio.NewAudioCapturer(s.cfg.AudioSampleRate, s.cfg.AudioChannels, s.cfg.AudioBufferSize, s.cfg.AudioInputDevice)
	if err != nil {
		s.microphoneError(id, err)
		return
	}
	ctx, cancel := context.WithCancelCause(s.ctx)
	hold := &streamingHold{id: id, capturer: capturer, cancel: cancel, audio: make(chan []byte, 128)}
	if err := capturer.Start(func(pcm []byte) error {
		return hold.capture(ctx, pcm)
	}); err != nil {
		cancel(nil)
		if cleanupErr := capturer.Cleanup(); cleanupErr != nil {
			log.Printf("清理音频采集器时出错: %v", cleanupErr)
		}
		s.microphoneError(id, err)
		return
	}
	s.active = hold

	go func() {
		defer cancel(nil)
		first := true
		transcript, err := s.recognizer.StreamOnline(ctx, hold.audio, func(partial string) {
			if first {
				first = false
				log.Printf("流式录音 %d 收到首字，按住后 %s", id, time.Since(started).Round(time.Millisecond))
			}
			s.window.UpdateStreamingPartial(id, partial)
		})
		if errors.Is(context.Cause(ctx), context.Canceled) {
			return
		}
		if err != nil {
			log.Printf("流式录音 %d 失败: %v", id, err)
			message := "流式识别连接中断或未返回终稿。请重新按住录音。"
			if errors.Is(err, service.ErrStreamingUnavailable) {
				message = streamConnectionMessage
			}
			s.window.FinishStreaming(id, "", message)
			return
		}
		s.window.FinishStreaming(id, transcript, "")
	}()
}

func (s *desktopStreaming) microphoneError(id int, err error) {
	log.Printf("无法开始流式录音 %d: %v", id, err)
	s.window.FinishStreaming(id, "", audio.StartErrorMessage(err))
}

func (h *streamingHold) capture(ctx context.Context, pcm []byte) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.released || ctx.Err() != nil {
		return nil
	}
	select {
	case h.audio <- pcm:
		return nil
	default:
		err := errors.New("发送流式音频阻塞，录音缓冲区已满")
		h.cancel(err)
		return err
	}
}

func (s *desktopStreaming) stop(id int, canceled bool) {
	hold := s.active
	if hold == nil || hold.id != id {
		return
	}
	s.active = nil
	if canceled {
		hold.cancel(nil)
	}
	if err := hold.capturer.Cleanup(); err != nil {
		log.Printf("停止流式录音 %d 时出错: %v", id, err)
		hold.cancel(err)
	}
	hold.mu.Lock()
	hold.released = true
	close(hold.audio)
	hold.mu.Unlock()
}

func (s *desktopStreaming) close() {
	s.cancel()
	if s.active != nil {
		s.stop(s.active.id, true)
	}
}
