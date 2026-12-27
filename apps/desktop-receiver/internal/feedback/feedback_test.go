package feedback

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

const opID = "58b04b9f-cc29-4ae8-b0cc-f481b65345f4"

func TestFeedbackStrictWire(t *testing.T) {
	q := Request{Kind: "identify", Mode: "tone", OperationID: opID, Tone: 1}
	good, _ := json.Marshal(q)
	if parsed, ok := Parse(good); !ok || parsed != q {
		t.Fatalf("request: %s", good)
	}
	for _, bad := range []string{`"payload":"text"`, `"name":"text"`, `"speech":"text"`, `"tone":2`, `"deliveryId":""`, `"receiptId":null`, `"Mode":"tone"`, `"state":"APPLIED"`} {
		if _, ok := Parse([]byte(string(good[:len(good)-1]) + "," + bad + "}")); ok {
			t.Fatalf("accepted %s", bad)
		}
	}
	for _, bad := range []Request{{Kind: "identify", Mode: "name", Tone: 1, OperationID: opID}, {Kind: "identify", Mode: "tone", Tone: 4, OperationID: opID}, {Kind: "applied", Mode: "tone", OperationID: opID}, {Kind: "identify", Mode: "tone"}, {Kind: "play", Mode: "tone", OperationID: opID}} {
		encoded, _ := json.Marshal(bad)
		if _, ok := Parse(encoded); ok {
			t.Fatalf("accepted %s", encoded)
		}
	}
	result, _ := json.Marshal(q.Result("played"))
	if actual, ok := q.ParseResult(result); !ok || !actual.Played {
		t.Fatal("lost identity feedback result")
	}
	for _, bad := range []string{strings.Replace(string(result), "true", "false", 1), strings.Replace(string(result), opID, "other", 1), strings.Replace(string(result), "identify", "applied", 1), strings.ReplaceAll(string(result), "played", "text")} {
		if _, ok := q.ParseResult([]byte(bad)); ok {
			t.Fatalf("accepted %s", bad)
		}
	}
}

func TestFeedbackOutputNeverAcceptsText(t *testing.T) {
	seen := map[string]bool{}
	for _, kind := range []string{"applied", "identify"} {
		for tone := 1; tone <= 3; tone++ {
			cue, ok := makeCue(Request{Kind: kind, Mode: "tone", Tone: tone}, "computer", opID)
			if !ok || cue.Speech != "" || cue.Sound == "" || seen[cue.Sound] {
				t.Fatal("mixed identity and success tones", cue)
			}
			seen[cue.Sound] = true
			cmd := playbackCommand(context.Background(), cue)
			if !slices.Equal(cmd.Args, []string{"/usr/bin/afplay", "-t", "0.35", "/System/Library/Sounds/" + cue.Sound + ".aiff"}) || cmd.Stdin != nil {
				t.Fatal("unexpected playback command", cmd.Args)
			}
		}
		q := Request{Kind: kind, Mode: "name"}
		cue, ok := makeCue(q, "电脑 A", opID)
		want := map[string]string{"identify": "这是电脑 A", "applied": "电脑 A，已写入"}[kind]
		if !ok || cue.Sound != "" || cue.Speech != want {
			t.Fatal(cue)
		}
		cmd := playbackCommand(context.Background(), cue)
		stdin, err := io.ReadAll(cmd.Stdin)
		if err != nil || string(stdin) != want || !slices.Equal(cmd.Args, []string{"/usr/bin/say", "-v", "Tingting", "-r", "220"}) {
			t.Fatal("unexpected speech command", cmd.Args, err)
		}
		unsafe, ok := makeCue(q, "[[sync 123]]电脑 A\n", opID)
		if !ok || strings.ContainsAny(unsafe.Speech, "[]\n") {
			t.Fatal(unsafe)
		}
	}
}

func TestFeedbackExpiredOrFailedNeverReplays(t *testing.T) {
	q := Request{Kind: "applied", Mode: "tone", ReceiptID: opID}
	var g Gate
	g.Proved(opID)
	g.Sent(opID)
	g.until = time.Now().Add(-time.Millisecond)
	g.Sent(opID)
	calls := 0
	player := func(context.Context, Cue) error { calls++; return errors.New("device offline") }
	try := func(reason string) {
		t.Helper()
		if got := g.Reserve(context.Background(), q, "A", opID, player)(); got != q.Result(reason) {
			t.Fatal(got, reason)
		}
	}
	try("stale")
	g.Invalidate()
	g.Proved(opID)
	try("unproved")
	g.Sent(opID)
	try("unavailable")
	g.Proved(opID)
	g.Sent(opID)
	try("duplicate")
	if calls != 1 {
		t.Fatal(calls)
	}
}

func TestFeedbackConcurrentClaimAndCancellation(t *testing.T) {
	var g Gate
	q := Request{Kind: "applied", Mode: "name", ReceiptID: opID}
	g.Proved(opID)
	g.Sent(opID)
	var calls, duplicates atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			got := g.Reserve(context.Background(), q, "A", opID, func(context.Context, Cue) error { calls.Add(1); return nil })()
			if got.Reason == "duplicate" {
				duplicates.Add(1)
			}
		}()
	}
	wg.Wait()
	if calls.Load() != 1 || duplicates.Load() != 11 {
		t.Fatalf("calls=%d duplicates=%d", calls.Load(), duplicates.Load())
	}
	pending := g.Reserve(context.Background(), Request{Kind: "identify", Mode: "name", OperationID: opID}, "A", opID, func(context.Context, Cue) error { t.Fatal("stale playback"); return nil })
	g.Invalidate()
	if result := pending(); result.Reason != "cancelled" || result.Played {
		t.Fatal(result)
	}
}
