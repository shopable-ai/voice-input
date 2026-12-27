package feedback

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func provedCue(g *Gate, id string) Request {
	g.Proved(id)
	g.Sent(id)
	return Request{Kind: "applied", Mode: "tone", Tone: 1, ReceiptID: id}
}

// Hold the old player inside its OS call until release, even after cancellation.
func holdPlayer(t *testing.T, g *Gate) (context.CancelFunc, func(), <-chan struct{}) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	entered, release, exited := make(chan struct{}), make(chan struct{}), make(chan struct{})
	finish := sync.OnceFunc(func() { close(release) })
	old := provedCue(g, "old")
	run := g.Reserve(ctx, old, "A", opID, func(ctx context.Context, _ Cue) error {
		close(entered)
		<-ctx.Done()
		<-release
		close(exited)
		return ctx.Err()
	})
	done := make(chan Result, 1)
	go func() { done <- run() }()
	t.Cleanup(func() {
		cancel()
		finish()
		select {
		case got := <-done:
			if got != old.Result("cancelled") {
				t.Error(got)
			}
		case <-time.After(time.Second):
			t.Error("player did not exit")
		}
	})
	select {
	case <-entered:
	case <-time.After(time.Second):
		t.Fatal("player did not start")
	}
	return cancel, finish, exited
}

func TestFeedbackHandoffOnlyAfterExit(t *testing.T) {
	var g Gate
	_, release, exited := holdPlayer(t, &g)
	g.Invalidate()
	q := provedCue(&g, "next")
	var calls atomic.Int32
	play := func(ctx context.Context, _ Cue) error {
		select {
		case <-exited:
		default:
			t.Error("overlapping players")
		}
		if deadline, ok := ctx.Deadline(); !ok || time.Until(deadline) > playbackTimeout {
			t.Error("missing playback deadline")
		}
		calls.Add(1)
		return nil
	}
	run := g.Reserve(context.Background(), q, "A", opID, play)
	if got := g.Reserve(context.Background(), q, "A", opID, play)(); got != q.Result("duplicate") {
		t.Fatal(got)
	}
	probe := Request{Kind: "identify", Mode: "name", OperationID: opID}
	if got := g.Reserve(context.Background(), probe, "A", opID, play)(); got != probe.Result("busy") {
		t.Fatal(got)
	}
	release()
	if got := run(); got != q.Result("played") || calls.Load() != 1 {
		t.Fatal(got, calls.Load())
	}
	if got := run(); got != q.Result("duplicate") {
		t.Fatal(got)
	}
	g.Sent(q.ReceiptID)
	if got := g.Reserve(context.Background(), q, "A", opID, play)(); got != q.Result("duplicate") || calls.Load() != 1 {
		t.Fatal(got, calls.Load())
	}
}

func TestFeedbackHandoffStops(t *testing.T) {
	for _, why := range []string{"busy", "request-cancel", "new-capture", "proof-expired", "new-proof"} {
		t.Run(why, func(t *testing.T) {
			var g Gate
			cancelOld, release, _ := holdPlayer(t, &g)
			cancelOld()
			q := provedCue(&g, "next")
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			play := func(context.Context, Cue) error { t.Error("unexpected playback"); return nil }
			if why == "proof-expired" {
				g.until = time.Now().Add(12 * time.Millisecond)
			}
			start := time.Now()
			run := g.Reserve(ctx, q, "A", opID, play)
			want := "cancelled"
			switch why {
			case "busy":
				want = "busy"
			case "request-cancel":
				cancel()
			case "new-capture":
				g.Invalidate()
			case "new-proof":
				g.Proved("newer")
			case "proof-expired":
				want = "stale"
			}
			got := run()
			elapsed := time.Since(start)
			if got != q.Result(want) || elapsed > 500*time.Millisecond {
				t.Fatal(got, elapsed)
			}
			if why == "busy" && elapsed < 60*time.Millisecond {
				t.Fatal("did not allow time for exit", elapsed)
			}
			release()
			if why == "busy" || why == "request-cancel" {
				if got := g.Reserve(context.Background(), q, "A", opID, play)(); got != q.Result("duplicate") {
					t.Fatal(got)
				}
			}
		})
	}
}

func TestFeedbackHandoffNoQueue(t *testing.T) {
	var g Gate
	cancelOld, release, _ := holdPlayer(t, &g)
	ctx := context.Background()
	play := func(context.Context, Cue) error { t.Error("unexpected playback"); return nil }
	busy := func(q Request) {
		t.Helper()
		if got := g.Reserve(ctx, q, "A", opID, play)(); got != q.Result("busy") {
			t.Fatal(got)
		}
	}
	// An uncancelled player keeps exclusive use. Even after cancellation,
	// identity probes and a second handoff must not join the wait.
	live := provedCue(&g, "live")
	busy(live)
	cancelOld()
	if got := g.Reserve(ctx, live, "A", opID, play)(); got != live.Result("duplicate") {
		t.Fatal(got)
	}
	busy(Request{Kind: "identify", Mode: "name", OperationID: opID})
	next := provedCue(&g, "next")
	run := g.Reserve(ctx, next, "A", opID, play)
	g.Invalidate()
	busy(provedCue(&g, "third"))
	release()
	if got := run(); got != next.Result("cancelled") {
		t.Fatal(got)
	}
}
