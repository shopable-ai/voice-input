package service

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func useTestWebSocket(t *testing.T, handler func(*websocket.Conn)) *WebSocketRecognizer {
	t.Helper()
	upgrader := websocket.Upgrader{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			t.Error(err)
			return
		}
		defer conn.Close()
		conn.SetReadDeadline(time.Now().Add(4 * time.Second))
		handler(conn)
	}))
	t.Cleanup(server.Close)
	return NewWebSocketRecognizer("ws" + strings.TrimPrefix(server.URL, "http"))
}

func TestOnlineStreamFinalFollowsPCM(t *testing.T) {
	full := bytes.Repeat([]byte{0x12, 0x34}, onlineFrameBytes/2)
	tail := []byte{0x56, 0x78}
	r := useTestWebSocket(t, func(conn *websocket.Conn) {
		init := make(map[string]any)
		if err := conn.ReadJSON(&init); err != nil || init["mode"] != "online" || init["is_speaking"] != true {
			t.Errorf("unexpected start: %v %v", init, err)
			return
		}
		kind, payload, err := conn.ReadMessage()
		if err != nil || kind != websocket.BinaryMessage || !bytes.Equal(payload, full) {
			t.Errorf("unexpected first audio frame: %d %x %v", kind, payload, err)
			return
		}
		conn.WriteJSON(StreamResult{Mode: "online", Text: "你好"})
		kind, payload, err = conn.ReadMessage()
		if err != nil || kind != websocket.BinaryMessage || !bytes.Equal(payload, tail) {
			t.Errorf("unexpected last audio frame: %d %x %v", kind, payload, err)
			return
		}
		end := map[string]bool{}
		if err := conn.ReadJSON(&end); err != nil || end["is_speaking"] || len(end) != 1 {
			t.Errorf("unexpected end: %v %v", end, err)
			return
		}
		conn.WriteJSON(StreamResult{Mode: "online", Text: "你好"})
		conn.WriteJSON(StreamResult{Mode: "online", Text: "结尾", IsFinal: true})
	})
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	audio := make(chan []byte, 3)
	audio <- full[:640]
	audio <- full[640:]
	audio <- tail
	partials := make(chan string, 4)
	result := runTestStream(r, ctx, audio, func(text string) { partials <- text })
	select {
	case got := <-partials:
		if got != "你好" {
			t.Fatalf("first partial: %q", got)
		}
	case <-ctx.Done():
		t.Fatal("no partial before release")
	}
	close(audio)
	got := <-result
	if got.text != "你好你好结尾" || got.err != nil {
		t.Fatalf("final: %+v", got)
	}
}

func TestOnlineStreamIsolatesHoldsAndRecoversAfterDisconnect(t *testing.T) {
	var connections atomic.Int32
	unblockFirst := make(chan struct{})
	defer close(unblockFirst)
	firstReleased := make(chan struct{})
	r := useTestWebSocket(t, func(conn *websocket.Conn) {
		n := connections.Add(1)
		for {
			_, payload, err := conn.ReadMessage()
			if err != nil {
				return
			}
			if !bytes.Contains(payload, []byte("false")) {
				continue
			}
			switch n {
			case 1:
				close(firstReleased)
				<-unblockFirst
			case 2:
				conn.WriteJSON(StreamResult{Mode: "online", IsFinal: true})
			case 4:
				conn.WriteJSON(StreamResult{Mode: "online", Text: "恢复", IsFinal: true})
			}
			return
		}
	})
	empty := make(chan []byte)
	close(empty)
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	firstCtx, cancelFirst := context.WithCancel(ctx)
	defer cancelFirst()
	first := runTestStream(r, firstCtx, empty, func(string) {})
	select {
	case <-firstReleased:
	case <-ctx.Done():
		t.Fatal("first connection didn't receive release")
	}
	if got := <-runTestStream(r, ctx, empty, func(string) {}); got.err != nil || got.text != "" {
		t.Fatalf("silence on independent connection: %+v", got)
	}
	cancelFirst()
	if got := <-first; got.err == nil || got.text != "" {
		t.Fatalf("canceled connection returned a transcript: %+v", got)
	}
	if got := <-runTestStream(r, ctx, empty, func(string) {}); got.err == nil {
		t.Fatalf("closed connection reported success: %+v", got)
	}
	if got := <-runTestStream(r, ctx, empty, func(string) {}); got.err != nil || got.text != "恢复" {
		t.Fatalf("reconnected stream: %+v", got)
	}
}

func TestWebSocketHealthRejectsHTTPPort(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()
	r := NewWebSocketRecognizer("ws" + strings.TrimPrefix(server.URL, "http"))
	if err := r.HealthCheck(); !errors.Is(err, ErrStreamingUnavailable) {
		t.Fatalf("health check on an HTTP-only port: %v", err)
	}
}

func TestWaitOnlineFinalWhileModelIsStillDecoding(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	const idle = 250 * time.Millisecond
	result := make(chan onlineOutcome, 1)
	progress := make(chan struct{}, 1)
	go func() {
		ticker := time.NewTicker(40 * time.Millisecond)
		defer ticker.Stop()
		for i := 0; i < 10; i++ {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				select {
				case progress <- struct{}{}:
				default:
				}
			}
		}
		result <- onlineOutcome{text: "你好"}
	}()
	if text, err := waitOnlineFinal(ctx, result, progress, idle, 2*time.Second); text != "你好" || err != nil {
		t.Fatalf("final with progress: %q, %v", text, err)
	}
	if _, err := waitOnlineFinal(ctx, nil, nil, 15*time.Millisecond, 2*time.Second); !errors.Is(err, errStreamFinalTimeout) {
		t.Fatalf("idle without progress: %v", err)
	}
	if _, err := waitOnlineFinal(ctx, nil, nil, 2*time.Second, 15*time.Millisecond); !errors.Is(err, errStreamFinalTimeout) {
		t.Fatalf("absolute timeout: %v", err)
	}
}

func runTestStream(r *WebSocketRecognizer, ctx context.Context, audio <-chan []byte, partial func(string)) <-chan onlineOutcome {
	result := make(chan onlineOutcome, 1)
	go func() {
		value, err := r.StreamOnline(ctx, audio, partial)
		result <- onlineOutcome{text: value, err: err}
	}()
	return result
}
