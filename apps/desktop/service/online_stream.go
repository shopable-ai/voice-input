package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
)

const (
	onlineFrameBytes       = 1920 // 60 ms of 16 kHz, 16-bit, mono PCM.
	streamWriteTimeout     = 2 * time.Second
	streamFinalIdleTimeout = 5 * time.Second
	streamFinalMaxWait     = 20 * time.Second
)

var ErrStreamingUnavailable = errors.New("流式识别服务无法连接")
var errStreamFinalTimeout = errors.New("等待流式终稿超时")

func funASROnlineInit() map[string]any {
	return map[string]any{
		"mode": "online", "chunk_size": []int{5, 10, 5}, "chunk_interval": 10,
		"wav_name": "stream", "wav_format": "pcm", "audio_fs": 16000, "is_speaking": true,
	}
}

func (r *WebSocketRecognizer) dial(ctx context.Context) (*websocket.Conn, error) {
	dialer := *websocket.DefaultDialer
	dialer.HandshakeTimeout = streamWriteTimeout
	dialer.Subprotocols = []string{"binary"}
	conn, response, err := dialer.DialContext(ctx, r.url, nil)
	if err != nil {
		if response != nil {
			return nil, fmt.Errorf("%w (%s): %s: %v", ErrStreamingUnavailable, r.url, response.Status, err)
		}
		return nil, fmt.Errorf("%w (%s): %v", ErrStreamingUnavailable, r.url, err)
	}
	return conn, nil
}

type onlineOutcome struct {
	text string
	err  error
}

// StreamOnline uses a fresh connection for one hold. Closing audio sends the
// remaining bytes and then the end signal. Canceling ctx discards the utterance.
func (r *WebSocketRecognizer) StreamOnline(ctx context.Context, audio <-chan []byte, partial func(string)) (string, error) {
	conn, err := r.dial(ctx)
	if err != nil {
		return "", err
	}
	defer conn.Close()
	stopCancel := context.AfterFunc(ctx, func() { conn.Close() })
	defer stopCancel()

	conn.SetWriteDeadline(time.Now().Add(streamWriteTimeout))
	if err := conn.WriteJSON(funASROnlineInit()); err != nil {
		return "", fmt.Errorf("发送流式初始化: %w", err)
	}

	var ending atomic.Bool
	result := make(chan onlineOutcome, 1)
	progress := make(chan struct{}, 1)
	go func() {
		result <- receiveOnline(conn, &ending, func(text string) {
			if ending.Load() {
				select {
				case progress <- struct{}{}:
				default:
				}
			}
			partial(text)
		})
	}()
	writePCM := func(frame []byte) error {
		conn.SetWriteDeadline(time.Now().Add(streamWriteTimeout))
		return conn.WriteMessage(websocket.BinaryMessage, frame)
	}

	var remaining []byte
	for {
		select {
		case <-ctx.Done():
			return "", context.Cause(ctx)
		case outcome := <-result:
			return outcome.text, outcome.err
		case data, ok := <-audio:
			if !ok {
				if len(remaining) != 0 {
					if err := writePCM(remaining); err != nil {
						return "", fmt.Errorf("发送尾部音频: %w", err)
					}
				}
				conn.SetWriteDeadline(time.Now().Add(streamWriteTimeout))
				ending.Store(true)
				if err := conn.WriteJSON(map[string]bool{"is_speaking": false}); err != nil {
					return "", fmt.Errorf("发送流式结束帧: %w", err)
				}
				return waitOnlineFinal(ctx, result, progress, streamFinalIdleTimeout, streamFinalMaxWait)
			}
			remaining = append(remaining, data...)
			for len(remaining) >= onlineFrameBytes {
				if err := writePCM(remaining[:onlineFrameBytes]); err != nil {
					return "", fmt.Errorf("发送流式音频: %w", err)
				}
				remaining = remaining[onlineFrameBytes:]
			}
		}
	}
}

func waitOnlineFinal(ctx context.Context, result <-chan onlineOutcome, progress <-chan struct{}, idleTimeout, maxWait time.Duration) (string, error) {
	idle := time.NewTimer(idleTimeout)
	defer idle.Stop()
	limit := time.NewTimer(maxWait)
	defer limit.Stop()
	for {
		select {
		case <-ctx.Done():
			return "", context.Cause(ctx)
		case outcome := <-result:
			return outcome.text, outcome.err
		case <-progress:
			if !idle.Stop() {
				<-idle.C
			}
			idle.Reset(idleTimeout)
		case <-idle.C:
			return "", errStreamFinalTimeout
		case <-limit.C:
			return "", errStreamFinalTimeout
		}
	}
}

func receiveOnline(conn *websocket.Conn, ending *atomic.Bool, partial func(string)) onlineOutcome {
	conn.SetReadLimit(1 << 20)
	var transcript strings.Builder
	for {
		var response struct {
			StreamResult
			IsEnd bool   `json:"is_end"`
			Error string `json:"error"`
		}
		if err := conn.ReadJSON(&response); err != nil {
			return onlineOutcome{err: fmt.Errorf("读取流式结果: %w", err)}
		}
		if response.Error != "" {
			return onlineOutcome{err: fmt.Errorf("流式服务错误: %s", response.Error)}
		}
		if ending.Load() && response.Mode == "2pass-offline" {
			return onlineOutcome{text: response.Text}
		}
		transcript.WriteString(response.Text)
		if ending.Load() && (response.IsFinal || response.IsEnd) {
			return onlineOutcome{text: transcript.String()}
		}
		if response.Text != "" {
			partial(transcript.String())
		}
	}
}
