//go:build go1.25

package feedback

import (
	"context"
	"testing"
	"testing/synctest"
	"time"
)

// Keep millisecond boundary assertions independent of host scheduling. The
// portable tests also exercise the same gate on the module's older toolchain.
func TestFeedbackHandoffClock(t *testing.T) {
	for _, tc := range []struct {
		name string
		ms   int
		want string
	}{
		{"exit", 74, "played"},
		{"blocked", 75, "busy"},
		{"request-cancel", 10, "cancelled"},
		{"new-capture", 10, "cancelled"},
		{"new-proof", 10, "cancelled"},
		{"expired", 10, "stale"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var g Gate
				_, release, _ := holdPlayer(t, &g)
				defer release()
				g.Invalidate()
				q := provedCue(&g, "next")
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				start := time.Now()
				delay := time.Duration(tc.ms) * time.Millisecond
				if tc.name == "expired" {
					g.until = start.Add(delay)
				}
				calls := 0
				run := g.Reserve(ctx, q, "A", opID, func(ctx context.Context, _ Cue) error {
					calls++
					if d, ok := ctx.Deadline(); !ok || d.Sub(start) != 3*time.Second {
						t.Error("handoff extended the playback deadline")
					}
					return nil
				})
				done := make(chan Result, 1)
				go func() { done <- run() }()
				synctest.Wait()
				if len(done) != 0 || calls != 0 {
					t.Fatal("did not wait for exit")
				}
				time.Sleep(delay)
				switch tc.name {
				case "exit":
					release()
				case "request-cancel":
					cancel()
				case "new-capture":
					g.Invalidate()
				case "new-proof":
					g.Proved("newer")
				}
				synctest.Wait()
				if len(done) != 1 {
					t.Fatal("handoff did not stop on time")
				}
				got := <-done
				if got != q.Result(tc.want) || calls > 1 || (calls == 1) != got.Played || time.Since(start) != delay {
					t.Fatal(got, calls, time.Since(start))
				}
			})
		})
	}
}
