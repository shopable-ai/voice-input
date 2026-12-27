package feedback

import (
	"context"
	"sync"
	"sync/atomic"
	"time"
)

// An old query must never re-arm a successful write. Only the receiver's
// durable transition to PROVED opens this short, process-local window.
const proofLifetime = 4 * time.Second
const playbackTimeout = 3 * time.Second
const handoffLimit = 75 * time.Millisecond

type playback struct {
	ctx    context.Context
	cancel context.CancelFunc
	exited chan struct{}
}

type Gate struct {
	mu            sync.Mutex
	proof         string
	until         time.Time
	sent, claimed bool
	probes        map[string]time.Time
	active        *playback
	cancelHandoff context.CancelFunc
}

// Invalidate is called before another capture, write, pause or revocation.
func (g *Gate) Invalidate() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.proof = ""
	if g.active != nil {
		g.active.cancel()
	}
	if g.cancelHandoff != nil {
		g.cancelHandoff()
	}
}

func (g *Gate) Proved(receiptID string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.proof == receiptID {
		return
	}
	if g.cancelHandoff != nil {
		g.cancelHandoff()
	}
	g.proof, g.until = receiptID, time.Now().Add(proofLifetime)
	g.sent, g.claimed = false, false
}

// A local adapter's acknowledgement alone does not authorize feedback. The
// matching proof must have been returned over the phone's authenticated lane.
func (g *Gate) Sent(receiptID string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.proof == receiptID {
		g.sent = true
	}
}

// Reserve runs under the receiver's authorization/ledger lock, after the
// caller has checked any applied request against the current durable receipt.
// The returned function runs outside that lock. Never queue or retry sound.
func (g *Gate) Reserve(ctx context.Context, r Request, name, device string, play Player) func() Result {
	g.mu.Lock()
	defer g.mu.Unlock()
	skip := func(reason string) func() Result { return func() Result { return r.Result(reason) } }
	now := time.Now()
	switch r.Kind {
	case "applied":
		if r.ReceiptID != g.proof || !now.Before(g.until) {
			return skip("stale")
		}
		if !g.sent {
			return skip("unproved")
		}
		if g.claimed {
			return skip("duplicate")
		}
		// Consume before starting output. A lost reply, mute or player failure
		// is final for this receipt, including after process restart.
		g.claimed = true
	case "identify":
		if g.probes == nil {
			g.probes = make(map[string]time.Time)
		}
		if _, ok := g.probes[r.OperationID]; ok {
			return skip("duplicate")
		}
		for id, expiry := range g.probes {
			if !now.Before(expiry) {
				delete(g.probes, id)
			}
		}
		if len(g.probes) >= 256 {
			return skip("busy")
		}
		g.probes[r.OperationID] = now.Add(time.Minute)
	default:
		return skip("unproved")
	}
	if r.Mode == "silent" {
		return skip("silent")
	}
	if play == nil {
		return skip("unavailable")
	}
	// Only a proved write may take over from an explicitly cancelled player.
	// A live player, a timeout or another handoff is an immediate refusal.
	old := g.active
	if g.cancelHandoff != nil || old != nil && (r.Kind != "applied" || old.ctx.Err() != context.Canceled) {
		return skip("busy")
	}
	cue, ok := makeCue(r, name, device)
	if !ok {
		return skip("unavailable")
	}
	ctx, cancel := context.WithTimeout(ctx, playbackTimeout)
	p := &playback{ctx: ctx, cancel: cancel, exited: make(chan struct{})}
	until := g.until
	if old == nil {
		g.active = p
	} else {
		g.cancelHandoff = cancel
	}
	var started atomic.Bool
	return func() Result {
		if started.Swap(true) {
			return r.Result("duplicate")
		}
		defer cancel()
		if old != nil {
			if reason := g.handoff(old, p, now.Add(handoffLimit), until); reason != "" {
				return r.Result(reason)
			}
		}
		defer func() {
			g.mu.Lock()
			g.active = nil
			close(p.exited)
			g.mu.Unlock()
		}()
		if ctx.Err() != nil {
			return r.Result("cancelled")
		}
		if r.Kind == "applied" && !time.Now().Before(until) {
			return r.Result("stale")
		}
		err := play(ctx, cue)
		if ctx.Err() != nil {
			return r.Result("cancelled")
		}
		if err != nil {
			return r.Result("unavailable")
		}
		return r.Result("played")
	}
}

// Wait in the original request, outside both locks. Invalidate and Proved
// cancel the waiter, even if the old player exits at the same instant.
func (g *Gate) handoff(old, next *playback, deadline, until time.Time) string {
	limit := deadline
	if until.Before(limit) {
		limit = until
	}
	timer := time.NewTimer(time.Until(limit))
	defer timer.Stop()
	select {
	case <-old.exited:
	case <-next.ctx.Done():
	case <-timer.C:
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	g.cancelHandoff = nil
	now := time.Now()
	switch {
	case next.ctx.Err() != nil:
		return "cancelled"
	case !now.Before(until):
		return "stale"
	case g.active != nil || !now.Before(deadline):
		return "busy"
	}
	g.active = next
	return ""
}
