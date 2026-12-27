package voiceinputingress

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"opendesk/internal/voiceinputingress/feedback"
)

// A real TLS listener, production draft queue and SQLite receipt journal. Only
// the local App Shell control and audio device are replaced by test fixtures.
func TestFeedbackPanelIngress(t *testing.T) {
	fixture := newAutoTestFixture(t)
	host, client := fixture.host, fixture.client()
	dir := t.TempDir()
	db, err := openDraftDB(filepath.Join(dir, "proofs.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	heard := make(chan feedback.Cue, 16)
	host.mu.Lock()
	host.draft.db = db
	host.name = "电脑 B"
	host.play = func(_ context.Context, c feedback.Cue) error { heard <- c; return nil }
	host.mu.Unlock()
	control := func(action, argument string) map[string]any {
		t.Helper()
		result, err := host.ControlDraft(t.Context(), action, argument)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	control("bind", "")
	host.mu.Lock()
	binding := host.draft.binding
	host.mu.Unlock()
	id := func() string {
		v, err := newUUID()
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	send := func(method, path, epoch string, body any, want int) []byte {
		raw, _ := json.Marshal(body)
		if body == nil {
			raw = nil
		}
		req, err := http.NewRequestWithContext(t.Context(), method, "https://"+fixture.listener.Address+path, bytes.NewReader(raw))
		if err != nil {
			t.Error(err)
			return nil
		}
		req.Header.Set("Authorization", "Bearer "+testToken)
		req.Header.Set("X-Voice-Pairing-Epoch", epoch)
		req.Header.Set("Content-Type", "application/json")
		res, err := client.Do(req)
		if err != nil {
			t.Error(err)
			return nil
		}
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		if err != nil || res.StatusCode != want {
			t.Errorf("unexpected %s response %d, want %d: %s", path, res.StatusCode, want, data)
		}
		return data
	}
	expect := func(q feedback.Request, reason string) {
		t.Helper()
		raw := send("POST", feedback.Path, testID, q, 200)
		got, ok := q.ParseResult(raw)
		if !ok || got != q.Result(reason) {
			t.Fatalf("feedback %s, want %s", raw, reason)
		}
	}
	probe := feedback.Request{Kind: "identify", Mode: "name", OperationID: id()}
	send("POST", feedback.Path, id(), probe, 403)
	expect(probe, "played")
	expect(probe, "duplicate")
	var count int
	if err := db.QueryRow("SELECT count(*) FROM draft_receipts").Scan(&count); err != nil || count != 0 || len(heard) != 1 || (<-heard).Speech != "这是电脑 B" {
		t.Fatal("identity check mutated the ledger or reported success", err)
	}
	const segments = "/v1/voice-input/segments"
	panel := filepath.Join(dir, "panel.txt")
	controlPath := filepath.Join(dir, "control.txt")
	for _, path := range []string{panel, controlPath} {
		if err := os.WriteFile(path, []byte("初值"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	read := func(path string) string {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	const text = "甲🐬不应朗读"
	submit := func(seq int64, state string) feedback.Request {
		req := draftRequest{Version: 1, ID: id(), Segment: id(), Sender: testID, Receiver: testID, Epoch: testID, Sequence: seq, Kind: "segment", Format: 1, Payload: text, Hash: hashToken(text), Binding: binding}
		reply := make(chan []byte, 1)
		go func() { reply <- send("POST", segments, testID, req, 200) }()
		var job map[string]any
		for deadline := time.Now().Add(2 * time.Second); time.Now().Before(deadline); time.Sleep(time.Millisecond) {
			if job = control("take", ""); job != nil {
				break
			}
		}
		if job == nil || job["text"] != text || control("allowed", job["id"].(string))["allowed"] != true {
			t.Fatal("no authorized job")
		}
		before := read(panel)
		if state == "APPLIED" {
			if err := os.WriteFile(panel, []byte(before+job["text"].(string)), 0600); err != nil || read(panel) != before+req.Payload {
				t.Fatal("no readback", err)
			}
		}
		result, _ := json.Marshal(map[string]any{"id": job["id"], "state": state, "start": len(before)})
		if control("complete", string(result))["saved"] != true {
			t.Fatal("receipt save failed")
		}
		var receipt draftReceipt
		if err := json.Unmarshal(<-reply, &receipt); err != nil || receipt.State != state || receipt.ID != req.ID || receipt.ReceiptID != job["id"] || receipt.Hash != req.Hash || receipt.Payload != "" {
			t.Fatal("incorrect receipt", err)
		}
		if state == "APPLIED" && (receipt.ApplyStatus != "PROVED" || receipt.Anchor == nil || receipt.Anchor.Document != binding || receipt.Anchor.Start != len(before) || receipt.Anchor.End != len(read(panel))) {
			t.Fatal("anchor mismatch")
		}
		return feedback.Request{Kind: "applied", Mode: "name", DeliveryID: req.ID, ReceiptID: receipt.ReceiptID, Revision: uint64(receipt.Revision), PayloadHash: req.Hash}
	}
	q := submit(1, "APPLIED")
	wrong := q
	wrong.PayloadHash = hashToken("wrong")
	expect(wrong, "unproved")
	if len(heard) != 0 {
		t.Fatal("write or mismatched receipt played automatically")
	}
	send("GET", segments+"/"+q.DeliveryID, testID, nil, 200)
	expect(q, "played")
	send("GET", segments+"/"+q.DeliveryID, testID, nil, 200)
	expect(q, "duplicate")
	if len(heard) != 1 || (<-heard).Speech != "电脑 B，已写入" {
		t.Fatal("wrong success cue")
	}
	expect(submit(2, "UNKNOWN"), "unproved")
	expect(submit(3, "NOT_APPLIED"), "unproved")
	expect(q, "stale")
	muted := submit(4, "APPLIED")
	muted.Mode = "silent"
	expect(muted, "silent")
	if read(panel) != "初值"+text+text || read(controlPath) != "初值" || len(heard) != 0 {
		t.Fatal("panel, control or sound counts changed")
	}
	control("unbind", "")
	expect(muted, "unproved")
}
