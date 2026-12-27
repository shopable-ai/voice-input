package receiver

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/feedback"
)

// The fixture uses real TLS, bearer/epoch checks, storage and dispatch. It
// never registers the system sound player or a native Accessibility writer.
func (x *rig) recordCues(name string) chan feedback.Cue {
	cues := make(chan feedback.Cue, 32)
	x.s.mu.Lock()
	defer x.s.mu.Unlock()
	x.s.name = name
	x.s.playFeedback = func(_ context.Context, c feedback.Cue) error { cues <- c; return nil }
	return cues
}

func appliedCue(r Receipt) feedback.Request {
	return feedback.Request{Kind: "applied", Mode: "name", DeliveryID: r.ID, ReceiptID: r.ReceiptID, Revision: r.Revision, PayloadHash: r.Hash}
}

func (x *rig) expectFeedback(q feedback.Request, reason string) {
	x.t.Helper()
	b := x.remote("POST", feedback.Path, q, http.StatusOK)
	if result, ok := q.ParseResult(b); !ok || result != q.Result(reason) {
		x.t.Fatalf("feedback = %s, want %s", b, reason)
	}
}

func TestFeedbackIdentityRequiresPairingAndDoesNotWrite(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	pairOpenDeskTest(x)
	cues := x.recordCues("电脑 A")
	before, err := os.ReadFile(x.s.path)
	if err != nil {
		t.Fatal(err)
	}
	q := feedback.Request{Kind: "identify", Mode: "name", OperationID: UUID()}
	for _, tc := range []struct {
		token, epoch string
		status       int
	}{{"", "", 401}, {Secret(32), x.epoch, 401}, {x.token, "", 403}, {x.token, UUID(), 403}} {
		got, _, err := call(x.lan.Client(), "POST", x.lan.URL+feedback.Path, tc.token, tc.epoch, q)
		if err != nil || got != tc.status {
			t.Fatal(got, err)
		}
	}
	x.remote("POST", feedback.Path, map[string]any{"kind": "identify", "mode": "name", "operationId": UUID(), "payload": "正文"}, 400)
	x.expectFeedback(q, "played")
	x.expectFeedback(q, "duplicate")
	if len(cues) != 1 || (<-cues).Speech != "这是电脑 A" {
		t.Fatal("incorrect identity cue")
	}
	q.OperationID, q.Mode, q.Tone = UUID(), "tone", 2
	x.expectFeedback(q, "played")
	if len(cues) != 1 || (<-cues).Sound != "Bottle" {
		t.Fatal("wrong identity tone")
	}
	q.OperationID, q.Mode, q.Tone = UUID(), "silent", 0
	x.expectFeedback(q, "silent")
	after, err := os.ReadFile(x.s.path)
	if err != nil || string(after) != string(before) || len(cues) != 0 {
		t.Fatal("identity wrote to the ledger or played while muted")
	}
	externalCall(x, "/external/pause", nil, 200)
	x.remote("POST", feedback.Path, q, 503)
	externalCall(x, "/external/resume", nil, 200)
	externalCall(x, "/external/revoke", map[string]string{"epoch": x.epoch}, 200)
	x.remote("POST", feedback.Path, q, 403)
}

func TestFeedbackPanelNeedsOriginalReadbackAndPhoneQuery(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	pairOpenDeskTest(x)
	cues := x.recordCues("电脑 B")
	doc := UUID()
	panel := filepath.Join(t.TempDir(), "panel.txt")
	const before = "前缀🌿"
	if err := os.WriteFile(panel, []byte(before), 0600); err != nil {
		t.Fatal(err)
	}
	session := bindOpenDeskTest(x, doc, before, 1, 200)
	d := x.delivery(1, "不应读出的正文")
	accepted := receipt(t, x.remote("POST", segmentPath, d, 202))
	if accepted.State != "RECEIVED" {
		t.Fatal(accepted)
	}
	x.expectFeedback(appliedCue(accepted), "unproved")
	job := pullExternalTest(x, session, before, 1, 200)
	assertOpenDeskJob(t, job, d, false)
	submitted := job["delivery"].(map[string]any)["payload"].(string)
	if err := os.WriteFile(panel, []byte(before+submitted), 0600); err != nil {
		t.Fatal(err)
	}
	readback, err := os.ReadFile(panel)
	if err != nil || string(readback) != before+d.Payload {
		t.Fatal("readback mismatch", err)
	}
	ack := openDeskAck(d, session, job, string(readback), 2)
	ack["rangeHash"] = Hash("wrong range")
	externalCall(x, "/external/ack", ack, 409)
	ack["rangeHash"] = Hash(string(readback[len(before):]))
	proof := receipt(t, externalCall(x, "/external/ack", ack, 200))
	if proof.State != "APPLIED" || proof.Apply != "PROVED" || proof.ReceiptID != accepted.ReceiptID || proof.Anchor.Document != doc {
		t.Fatal(proof)
	}
	q := appliedCue(proof)
	x.expectFeedback(q, "unproved") // Only the local adapter knows the proof so far.
	path := segmentPath + "/" + d.ID
	got := receipt(t, x.remote("GET", path, nil, 200))
	if got.ID != d.ID || got.ReceiptID != q.ReceiptID || got.Anchor.Hash != q.PayloadHash {
		t.Fatal(got)
	}
	for _, change := range []func(*feedback.Request){func(b *feedback.Request) { b.DeliveryID = UUID() }, func(b *feedback.Request) { b.ReceiptID = UUID() }, func(b *feedback.Request) { b.Revision++ }, func(b *feedback.Request) { b.PayloadHash = Hash("wrong") }} {
		wrong := q
		change(&wrong)
		x.expectFeedback(wrong, "unproved")
	}
	if len(cues) != 0 {
		t.Fatal("premature playback")
	}
	x.expectFeedback(q, "played")
	// Replays of all three legs must leave the proof consumed.
	externalCall(x, "/external/ack", ack, 200)
	x.remote("POST", segmentPath, d, 200)
	x.remote("GET", path, nil, 200)
	q.Mode, q.Tone = "tone", 2
	x.expectFeedback(q, "duplicate")
	after, err := os.ReadFile(panel)
	if err != nil || string(after) != before+d.Payload || len(cues) != 1 || (<-cues).Speech != "电脑 B，已写入" {
		t.Fatal("wrong target or repeated output")
	}
	x.restart()
	cues = x.recordCues("电脑 B")
	x.remote("GET", path, nil, 200)
	x.expectFeedback(q, "stale")
	if len(cues) != 0 {
		t.Fatal("replayed a historical proof")
	}
}

func TestFeedbackFocusedRoutingSilenceAndUnknown(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	cues := x.recordCues("电脑 C")
	field := &testFocusedText{body: "AB", start: 1, end: 1}
	active := field
	x.enableFocusedFixture(&active)
	_, proof := x.sendFocusedEdit(1, "segment", "字")
	q := appliedCue(proof)
	q.Mode, q.Tone = "tone", 3
	if field.body != "A字B" || field.writes != 1 || len(cues) != 0 {
		t.Fatal("wrong edit or premature sound")
	}
	x.expectFeedback(q, "played")
	if len(cues) != 1 || (<-cues).Sound != "Ping" {
		t.Fatal("incorrect success tone")
	}
	_, silent := x.sendFocusedEdit(2, "draft", "稿")
	q = appliedCue(silent)
	q.Mode = "silent"
	x.expectFeedback(q, "silent")
	x.expectFeedback(appliedCue(silent), "duplicate")
	_, old := x.sendFocusedEdit(3, "segment", "旧")
	field.writeUncertain = true
	_, unknown := x.sendFocusedEdit(4, "segment", "待查")
	if unknown.State != "UNKNOWN" || unknown.Apply != "UNCERTAIN" {
		t.Fatal(unknown)
	}
	x.expectFeedback(appliedCue(old), "unproved")
	x.expectFeedback(appliedCue(unknown), "unproved")
	field.writeUncertain = false
	next := x.delivery(5, "焦点已变")
	next.InvocationID = x.captureInvocation(nil)
	active = &testFocusedText{body: "对照"}
	failed := receipt(t, x.remote("POST", segmentPath, next, 202))
	if failed.State != "NOT_APPLIED" || failed.Apply != "REJECTED" {
		t.Fatal(failed)
	}
	x.expectFeedback(appliedCue(failed), "unproved")
	if len(cues) != 0 || field.body != "A字稿旧待查B" || field.writes != 4 || active.body != "对照" || active.writes != 0 {
		t.Fatal("failure, stale receipt or unknown result caused side effects")
	}
}

func TestFeedbackNewCaptureStopsPlaybackWithoutBlockingLedger(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	active := &testFocusedText{}
	x.enableFocusedFixture(&active)
	started := make(chan struct{})
	x.s.mu.Lock()
	x.s.playFeedback = func(ctx context.Context, _ feedback.Cue) error { close(started); <-ctx.Done(); return ctx.Err() }
	x.s.mu.Unlock()
	_, proof := x.sendFocusedEdit(1, "segment", "文本")
	q := appliedCue(proof)
	done := make(chan feedback.Result, 1)
	go func() {
		_, body, _ := call(x.lan.Client(), "POST", x.lan.URL+feedback.Path, x.token, x.epoch, q)
		var result feedback.Result
		_ = json.Unmarshal(body, &result)
		done <- result
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("player not started")
	}
	x.expectFeedback(q, "duplicate")
	before := time.Now()
	_ = x.captureInvocation(nil)
	if got := <-done; got != q.Result("cancelled") || time.Since(before) > 2*time.Second {
		t.Fatal("new capture blocked on playback", got)
	}
	x.expectFeedback(q, "stale")
}

func TestFeedbackThreeReceiversOnlyOriginalPairPlays(t *testing.T) {
	sender := UUID()
	var machines [3]*rig
	var fields [3]*testFocusedText
	var heard [3]chan feedback.Cue
	names := [3]string{"电脑 A", "电脑 B", "电脑 C"}
	sounds := [3]string{"Tink", "Glass", "Ping"}
	for i := range machines {
		x := newRigMode(t, false)
		machines[i] = x
		x.sender = sender
		x.pairForFocusedInput()
		fields[i] = &testFocusedText{}
		x.enableFocusedFixture(&fields[i])
		heard[i] = x.recordCues(names[i])
	}
	var want [3]string
	var writes [3]int
	for turn, index := range []int{0, 2, 1, 0} {
		payload := []string{"甲", "乙", "丙", "丁"}[turn]
		want[index] += payload
		writes[index]++
		d, r := machines[index].sendFocusedEdit(uint64(writes[index]), "segment", payload)
		if r.ID != d.ID || r.State != "APPLIED" || r.Apply != "PROVED" || r.Target != machines[index].device || r.Anchor == nil || r.Anchor.Document != d.InvocationID {
			t.Fatal("wrong proof", turn)
		}
		q := appliedCue(r)
		q.Mode, q.Tone = "tone", index+1
		for i, x := range machines {
			if i != index {
				x.expectFeedback(q, "unproved")
				continue
			}
			x.expectFeedback(q, "played")
			x.expectFeedback(q, "duplicate")
		}
		for i, field := range fields {
			if field.body != want[i] || field.writes != writes[i] {
				t.Fatal("unexpected change", turn, names[i])
			}
			if i == index && (len(heard[i]) != 1 || (<-heard[i]).Sound != sounds[i]) {
				t.Fatal("missing or wrong sound", turn, names[i])
			}
			if len(heard[i]) != 0 {
				t.Fatal("duplicate or misdirected sound", turn, names[i])
			}
		}
	}
}
