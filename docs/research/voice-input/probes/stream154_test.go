// Inject with go test -overlay. No microphone, user files or live service.
package service

import (
	"bytes"
	"context"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestPracticeStream154(t *testing.T) {
	const seconds = 154
	const samples = seconds * 16000
	const block = 320 * 2
	// Non-constant samples expose discontinuities at frame boundaries.
	pcm := make([]byte, samples*2)
	for i := 0; i < samples; i++ {
		pcm[2*i], pcm[2*i+1] = byte(i), byte(i>>8)
	}
	start := time.Now()
	r := useTestWebSocket(t, func(c *websocket.Conn) {
		c.SetReadDeadline(start.Add(175 * time.Second))
		var init map[string]any
		if err := c.ReadJSON(&init); err != nil || init["is_speaking"] != true {
			t.Errorf("init %v %v", init, err)
			return
		}
		got, frames, last := 0, 0, 0
		for {
			k, b, err := c.ReadMessage()
			if err != nil {
				t.Error(err)
				return
			}
			if k == websocket.TextMessage && bytes.Contains(b, []byte("false")) {
				break
			}
			if k != websocket.BinaryMessage || len(b) > len(pcm)-got || !bytes.Equal(pcm[got:got+len(b)], b) {
				t.Errorf("audio mismatch at %d", got)
				return
			}
			got += len(b)
			frames++
			last = len(b)
		}
		if got != len(pcm) || frames != 2567 || last != 1280 {
			t.Errorf("unexpected payload %d/%d/%d", got, frames, last)
			return
		}
		t.Logf("loopback bytes=%d frames=%d tail=%d elapsed=%s", got, frames, last, time.Since(start).Round(time.Millisecond))
		if err := c.WriteJSON(StreamResult{Mode: "online", Text: "fixture", IsFinal: true}); err != nil {
			t.Error(err)
		}
	})
	ctx, cancel := context.WithTimeout(context.Background(), 180*time.Second)
	defer cancel()
	audio := make(chan []byte, 128)
	result := runTestStream(r, ctx, audio, func(string) {})
	// 20 ms blocks, paced to wall time. The stub sends no partial captions.
	for i := 0; i < len(pcm); i += block {
		time.Sleep(time.Until(start.Add(time.Duration(i/block+1) * 20 * time.Millisecond)))
		select {
		case audio <- pcm[i : i+block]:
		case out := <-result:
			t.Fatalf("early exit at block %d: %+v", i/block, out)
		default:
			t.Fatalf("queue full at block %d", i/block)
		}
	}
	close(audio)
	out := <-result
	if out.err != nil || out.text != "fixture" {
		t.Fatalf("unexpected result %+v", out)
	}
}
