package service

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"
)

// TestRealOnlineStream plays a repository sample through the desktop client's
// actual wire protocol at real-time speed. The first session warms the route.
func TestRealOnlineStream(t *testing.T) {
	endpoint := os.Getenv("GAMEJOYPAD_TEST_STREAM_URL")
	if endpoint == "" {
		t.Skip("set GAMEJOYPAD_TEST_STREAM_URL and GAMEJOYPAD_TEST_PCM")
	}
	pcm, err := os.ReadFile(os.Getenv("GAMEJOYPAD_TEST_PCM"))
	if err != nil || len(pcm) == 0 || len(pcm)%2 != 0 {
		t.Fatalf("expected nonempty raw 16 kHz mono PCM: %v", err)
	}
	r := NewWebSocketRecognizer(endpoint)
	if err := r.HealthCheck(); err != nil {
		t.Fatal(err)
	}
	for run := 0; run <= 5; run++ {
		first, final, early, transcript := playTestPCM(t, r, pcm)
		t.Logf("run=%d first=%s final=%s partial_before_release=%t text=%q", run, first.Round(time.Millisecond), final.Round(time.Millisecond), early, transcript)
		if !early || !strings.Contains(transcript, "中文语音识别") {
			t.Errorf("run %d: missing live partial or final sample ending", run)
		}
		if run > 0 && (first > 2*time.Second || final > 2*time.Second) {
			t.Errorf("run %d: exceeded 2 second target", run)
		}
	}
}

func playTestPCM(t *testing.T, r *WebSocketRecognizer, pcm []byte) (first, final time.Duration, early bool, transcript string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	frames := make(chan []byte, 1)
	firstPartial := make(chan time.Time, 1)
	started := time.Now()
	result := runTestStream(r, ctx, frames, func(text string) {
		if strings.TrimSpace(text) != "" {
			select {
			case firstPartial <- time.Now():
			default:
			}
		}
	})
	for offset := 0; offset < len(pcm); {
		end := min(len(pcm), offset+onlineFrameBytes)
		time.Sleep(time.Until(started.Add(time.Duration(end) * time.Second / 32000)))
		select {
		case frames <- pcm[offset:end]:
		case failure := <-result:
			t.Fatalf("stream ended before release: %+v", failure)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
		offset = end
	}
	released := time.Now()
	close(frames)
	outcome := <-result
	final = time.Since(released)
	if outcome.err != nil {
		t.Fatal(outcome.err)
	}
	select {
	case at := <-firstPartial:
		first, early = at.Sub(started), at.Before(released)
	default:
	}
	return first, final, early, outcome.text
}
