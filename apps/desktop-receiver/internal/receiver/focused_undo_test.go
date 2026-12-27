package receiver

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

type testFocusedText struct {
	body           string
	start, end     int
	singleLine     bool
	writeUncertain bool
	writeDeferred  bool
	undoUncertain  bool
	writes         int
}

type testFocusedEdit struct {
	active     **testFocusedText
	field      *testFocusedText
	before     string
	applied    string
	inverse    string
	start, end int
	closed     bool
}

func (f *testFocusedEdit) status() inputStatus {
	if *f.active != f.field || f.field.body != f.before || f.field.start != f.start || f.field.end != f.end {
		return inputFocus
	}
	return inputReady
}

func (f *testFocusedEdit) close() { f.closed = true }

func (f *testFocusedEdit) insert(payload string) (insertResult, int) {
	if f.field.writeDeferred {
		return insertUncertain, f.start
	}
	f.applied = f.before[:f.start] + payload + f.before[f.end:]
	f.inverse = f.before[f.start:f.end]
	f.end = f.start + len(payload)
	f.field.body, f.field.start, f.field.end = f.applied, f.end, f.end
	f.field.writes++
	if f.field.writeUncertain {
		return insertUncertain, f.start
	}
	return insertProved, f.start
}

func (f *testFocusedEdit) insertLineFeed() (insertResult, int) {
	if f.field.singleLine {
		return insertRejected, 0
	}
	if f.start != f.end {
		return insertSelectionNotCollapsed, 0
	}
	return f.insert("\n")
}

func (f *testFocusedEdit) rebaseUndoAfterNewline(field focusedEditField) {
	n := field.(*testFocusedEdit)
	if f.field != n.field || f.applied != n.before {
		return
	}
	if n.start <= f.start {
		f.start++
		f.end++
	} else if n.start < f.end {
		f.end++
		f.inverse += "\n"
	}
	f.applied = n.applied
}

func (f *testFocusedEdit) undo() insertResult {
	if *f.active != f.field {
		return insertFocusChanged
	}
	if f.field.body != f.applied {
		return insertAnchorConflict
	}
	f.field.body = f.applied[:f.start] + f.inverse + f.applied[f.end:]
	f.field.writes++
	if f.field.undoUncertain {
		return insertUncertain
	}
	return insertProved
}

func (x *rig) enableFocusedFixture(active **testFocusedText) {
	x.s.mu.Lock()
	defer x.s.mu.Unlock()
	x.s.desktop = fakeNativeDesktop{}
	x.s.enableFocusedInput(func() (nativeField, string, inputStatus) {
		f := *active
		if f == nil {
			return nil, "", inputUnavailable
		}
		return &testFocusedEdit{active: active, field: f, before: f.body, start: f.start, end: f.end}, "Editor", inputReady
	})
}

func (x *rig) sendFocusedEdit(sequence uint64, kind, payload string) (Delivery, Receipt) {
	x.t.Helper()
	d := x.delivery(sequence, payload)
	d.Kind, d.InvocationID = kind, x.captureInvocation(nil)
	return d, receipt(x.t, x.remote("POST", segmentPath, d, http.StatusAccepted))
}

func undoRequest(r Receipt) Undo {
	return Undo{Version: 1, Operation: UUID(), Delivery: r.ID, Target: r.Target, Epoch: r.Epoch,
		Revision: r.Revision, Hash: r.Hash, Anchor: r.Anchor}
}

func TestFocusedLineFeedProtocol(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	field := &testFocusedText{body: "AB", start: 1, end: 1}
	active := field
	unsupported := x.delivery(1, "\n")
	unsupported.Kind = "newline"
	x.remote("POST", segmentPath, unsupported, http.StatusBadRequest)
	x.enableFocusedFixture(&active)
	h := object(t, x.remote("GET", "/v1/health", nil, http.StatusOK))
	caps := h["capabilities"].(map[string]any)
	if caps["focusedInputNewlineV1"] != true || caps["focusedInputUndoV1"] != true {
		t.Fatalf("missing focused edit capabilities: %v", caps)
	}
	inv := x.captureInvocation(nil)
	d := x.delivery(1, "\n\n")
	d.Kind, d.InvocationID = "newline", inv
	x.remote("POST", segmentPath, d, http.StatusBadRequest)
	d.Payload, d.Hash = "\n", Hash("\n")
	proof := x.remote("POST", segmentPath, d, http.StatusAccepted)
	if r := receipt(t, proof); r.State != "APPLIED" || r.Apply != "PROVED" || r.Anchor == nil ||
		r.Anchor.Start != 1 || r.Anchor.End != 2 || r.Anchor.Hash != Hash("\n") ||
		field.body != "A\nB" || field.start != 2 || field.writes != 1 {
		t.Fatalf("incorrect standalone LF: receipt=%+v body=%q caret=%d writes=%d", r, field.body, field.start, field.writes)
	}
	if got := x.remote("POST", segmentPath, d, http.StatusOK); !bytes.Equal(got, proof) || field.writes != 1 {
		t.Fatal("replaying newline changed the receipt or wrote again")
	}
	x.s.mu.Lock()
	active = &testFocusedText{body: "AB", start: 2, end: 2}
	x.s.mu.Unlock()
	if _, r := x.sendFocusedEdit(2, "newline", "\n"); r.State != "APPLIED" || active.body != "AB\n" {
		t.Fatalf("line feed at end failed: %+v %q", r, active.body)
	}
	for _, tc := range []struct {
		name, reason string
		field        testFocusedText
	}{
		{"single line", "NEWLINE_UNSUPPORTED", testFocusedText{body: "AB", start: 1, end: 1, singleLine: true}},
		{"selected text", "SELECTION_NOT_COLLAPSED", testFocusedText{body: "AB", start: 0, end: 1}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			x.s.mu.Lock()
			active = &tc.field
			sequence := x.s.st.Peers[x.epoch].Max + 1
			x.s.mu.Unlock()
			_, r := x.sendFocusedEdit(sequence, "newline", "\n")
			if r.State != "NOT_APPLIED" || r.Apply != "REJECTED" || r.Reason != tc.reason || active.writes != 0 || active.body != "AB" {
				t.Fatalf("unsafe LF rejection: %+v field=%+v", r, active)
			}
		})
	}
}

func TestFocusedUndoUsesLatestVoiceProof(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	const selected, phrase = "[原文]", "中 🎙️\n"
	main := &testFocusedText{body: "A" + selected + "B\n", start: 1, end: 1}
	control := &testFocusedText{body: "control"}
	active := main
	x.enableFocusedFixture(&active)
	first, proofA := x.sendFocusedEdit(1, "segment", phrase)
	x.s.mu.Lock()
	main.end = main.start + len(selected)
	x.s.mu.Unlock()
	second, proofB := x.sendFocusedEdit(2, "segment", phrase)
	if proofA.State != "APPLIED" || proofB.State != "APPLIED" || proofB.Anchor.Start != 1+len(phrase) ||
		main.body != "A"+phrase+phrase+"B\n" {
		t.Fatalf("same text with different IDs was not written twice: %+v %+v %q", proofA, proofB, main.body)
	}
	if code := object(t, x.remote("POST", segmentPath+"/"+first.ID+"/undo", undoRequest(proofA), 409))["error"].(map[string]any)["code"]; code != "UNDO_NOT_LATEST" {
		t.Fatalf("older identical delivery got error %v", code)
	}
	newline, lf := x.sendFocusedEdit(3, "newline", "\n")
	x.remote("POST", segmentPath+"/"+newline.ID+"/undo", undoRequest(lf), 409)
	x.s.mu.Lock()
	active = control
	x.s.mu.Unlock()
	draft, draftProof := x.sendFocusedEdit(4, "draft", "draft ")
	x.remote("POST", segmentPath+"/"+draft.ID+"/undo", undoRequest(draftProof), 409)
	path := segmentPath + "/" + second.ID + "/undo"
	wrongFocus := undoRequest(proofB)
	if r := receipt(t, x.remote("POST", path, wrongFocus, 200)); r.State != "NOT_APPLIED" || r.Reason != "FOCUS_CHANGED" || control.body != "draft control" || main.writes != 3 {
		t.Fatalf("wrong field changed text or lost the reason: %+v, %q, %q", r, main.body, control.body)
	}
	x.s.mu.Lock()
	active = main
	unchanged := main.body
	main.body += "manual edit"
	x.s.mu.Unlock()
	if r := receipt(t, x.remote("POST", path, undoRequest(proofB), 200)); r.State != "NOT_APPLIED" || r.Reason != "ANCHOR_CONFLICT" || main.body != unchanged+"manual edit" || main.writes != 3 {
		t.Fatalf("manually modified body changed or lost the reason: %+v, %q", r, main.body)
	}
	if r := receipt(t, x.remote("GET", segmentPath+"/"+second.ID, nil, 200)); !reflect.DeepEqual(r, proofB) {
		t.Fatalf("definite refusal changed original delivery proof: %+v", r)
	}
	x.s.mu.Lock()
	main.body = unchanged
	x.s.mu.Unlock()
	request := undoRequest(proofB)
	response := x.remote("POST", path, request, http.StatusOK)
	if r := receipt(t, response); r.State != "UNDONE" || r.Apply != "UNDONE" || r.ID != second.ID || r.ReceiptID != proofB.ReceiptID ||
		r.Anchor == nil || *r.Anchor != *proofB.Anchor || main.body != "A"+phrase+selected+"\nB\n" || control.body != "draft control" || main.writes != 4 {
		t.Fatalf("wrong proved inverse: %+v, main=%q, control=%q, writes=%d", r, main.body, control.body, main.writes)
	}
	x.restart()
	x.enableFocusedFixture(&active)
	if got := x.remote("GET", "/v1/voice-input/operations/"+request.Operation, nil, 200); !bytes.Equal(got, response) {
		t.Fatal("query after reconnect lost the sole inverse result")
	}
	if got := x.remote("POST", path, request, 200); !bytes.Equal(got, response) || main.writes != 4 {
		t.Fatal("operation replay after reconnect changed the response or ran the inverse twice")
	}
}

func TestFocusedUndoUncertaintyAndRestart(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	active := &testFocusedText{body: "AB", start: 1, end: 1}
	x.enableFocusedFixture(&active)
	delivery, original := x.sendFocusedEdit(1, "segment", "语音")
	path := segmentPath + "/" + delivery.ID + "/undo"
	x.restart()
	x.enableFocusedFixture(&active)
	if code := object(t, x.remote("POST", path, undoRequest(original), 409))["error"].(map[string]any)["code"]; code != "UNDO_PROOF_UNAVAILABLE" || active.writes != 1 {
		t.Fatalf("cold receiver could not distinguish expired live proof: %v", code)
	}
	delivery, original = x.sendFocusedEdit(2, "segment", "🎙️")
	path = segmentPath + "/" + delivery.ID + "/undo"
	x.s.mu.Lock()
	active.undoUncertain = true
	x.s.mu.Unlock()
	request := undoRequest(original)
	response := x.remote("POST", path, request, 202)
	if r := receipt(t, response); r.State != "UNKNOWN" || r.Apply != "UNCERTAIN" || r.Reason != "UNDO_UNKNOWN" || active.writes != 3 || active.body != "A语音B" {
		t.Fatalf("unproved inverse falsely confirmed: %+v, %q", r, active.body)
	}
	x.restart()
	x.enableFocusedFixture(&active)
	if got := x.remote("GET", segmentPath+"/"+delivery.ID, nil, 200); !bytes.Equal(got, response) {
		t.Fatal("the delivery query lost uncertainty")
	}
	if got := x.remote("GET", "/v1/voice-input/operations/"+request.Operation, nil, 200); !bytes.Equal(got, response) {
		t.Fatal("the operation query lost uncertainty")
	}
	if got := x.remote("POST", path, request, 200); !bytes.Equal(got, response) || active.writes != 3 {
		t.Fatal("replaying an uncertain inverse applied it again")
	}
	if code := object(t, x.remote("POST", path, undoRequest(original), 423))["error"].(map[string]any)["code"]; code != "APPLY_UNKNOWN" || active.writes != 3 {
		t.Fatalf("a new operation bypassed the uncertain inverse: %v", code)
	}
}

func TestFocusedWriteLostReplyAndNewerUncertainty(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	active := &testFocusedText{body: "AB", start: 1, end: 1}
	x.enableFocusedFixture(&active)
	d := x.delivery(1, "甲 🎉")
	d.InvocationID = x.captureInvocation(nil)
	encoded, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest("POST", segmentPath, bytes.NewReader(encoded))
	request.TLS = &tls.ConnectionState{Version: tls.VersionTLS13}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+x.token)
	request.Header.Set("X-Voice-Pairing-Epoch", x.epoch)
	// The original response is lost entirely after the AX call and commit.
	x.s.LAN().ServeHTTP(httptest.NewRecorder(), request)
	query := x.remote("GET", segmentPath+"/"+d.ID, nil, 200)
	proved := receipt(t, query)
	if proved.ID != d.ID || proved.InvocationID != d.InvocationID || proved.State != "APPLIED" || proved.Apply != "PROVED" ||
		active.body != "A甲 🎉B" || active.writes != 1 {
		t.Fatalf("query did not recover the exact lost proof: %+v, %q, %d", proved, active.body, active.writes)
	}
	if got := x.remote("POST", segmentPath, d, 200); !bytes.Equal(got, query) || active.writes != 1 {
		t.Fatal("replaying a proved write touched the field")
	}
	x.s.mu.Lock()
	active.writeUncertain = true
	x.s.mu.Unlock()
	newer, unknown := x.sendFocusedEdit(2, "segment", "乙")
	if unknown.State != "UNKNOWN" || unknown.Anchor != nil || active.body != "A甲 🎉乙B" || active.writes != 2 {
		t.Fatalf("unproved later delivery was not recorded: %+v, %q, %d", unknown, active.body, active.writes)
	}
	for _, candidate := range []Receipt{proved, unknown} {
		// A request for an unknown write has no anchor. A forged anchor cannot make it undoable.
		u := undoRequest(candidate)
		u.Anchor = proved.Anchor
		if code := object(t, x.remote("POST", segmentPath+"/"+candidate.ID+"/undo", u, 423))["error"].(map[string]any)["code"]; code != "APPLY_UNKNOWN" || active.writes != 2 {
			t.Fatalf("undo guessed after uncertain write %s: %v", newer.ID, code)
		}
	}
}

func TestFocusedUndoWaitsWhenLaterNewlineMayStillApply(t *testing.T) {
	testFocusedUndoWaitsForPendingWrite(t, "newline", "\n")
}

func TestFocusedUndoWaitsWhenLaterDraftMayStillApply(t *testing.T) {
	testFocusedUndoWaitsForPendingWrite(t, "draft", "全文")
}

func TestFocusedUndoWaitsWhenLaterSegmentMayStillApply(t *testing.T) {
	testFocusedUndoWaitsForPendingWrite(t, "segment", "乙")
}

func testFocusedUndoWaitsForPendingWrite(t *testing.T, kind, payload string) {
	t.Helper()
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	active := &testFocusedText{body: "AB", start: 1, end: 1}
	x.enableFocusedFixture(&active)
	d, proof := x.sendFocusedEdit(1, "segment", "甲")
	if proof.State != "APPLIED" || proof.Apply != "PROVED" || active.body != "A甲B" || active.writes != 1 {
		t.Fatalf("expected original proof, got %+v, field=%+v", proof, active)
	}
	x.s.mu.Lock()
	active.writeDeferred = true
	x.s.mu.Unlock()
	_, pending := x.sendFocusedEdit(2, kind, payload)
	if pending.State != "UNKNOWN" || pending.Apply != "UNCERTAIN" || active.body != "A甲B" || active.writes != 1 {
		t.Fatalf("expected a deferred %s: %+v, field=%+v", kind, pending, active)
	}
	path := segmentPath + "/" + d.ID + "/undo"
	request := undoRequest(proof)
	denial := object(t, x.remote("POST", path, request, http.StatusLocked))
	if denial["error"].(map[string]any)["code"] != "APPLY_UNKNOWN" || active.writes != 1 || active.body != "A甲B" {
		t.Fatalf("undo must wait for the uncertain %s: %v, %q, %d", kind, denial, active.body, active.writes)
	}
	x.remote("GET", "/v1/voice-input/operations/"+request.Operation, nil, http.StatusNotFound)
	for _, want := range []Receipt{proof, pending} {
		got := receipt(t, x.remote("GET", segmentPath+"/"+want.ID, nil, http.StatusOK))
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("blocked undo changed receipt: got %+v, want %+v", got, want)
		}
	}
}

func TestFocusedUndoIgnoresOtherPairingsPendingDraft(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	other := *x
	other.sender = UUID()
	other.pairForFocusedInput()
	main := &testFocusedText{body: "AB", start: 1, end: 1}
	control := &testFocusedText{body: "control", writeDeferred: true}
	active := main
	x.enableFocusedFixture(&active)
	d, proof := x.sendFocusedEdit(1, "segment", "甲")
	x.s.mu.Lock()
	active = control
	x.s.mu.Unlock()
	_, pending := other.sendFocusedEdit(1, "draft", "全文")
	if pending.State != "UNKNOWN" || pending.Epoch == proof.Epoch || main.body != "A甲B" {
		t.Fatalf("expected an independent pending draft: %+v, main=%q", pending, main.body)
	}
	x.s.mu.Lock()
	active = main
	x.s.mu.Unlock()
	path := segmentPath + "/" + d.ID + "/undo"
	r := receipt(t, x.remote("POST", path, undoRequest(proof), http.StatusOK))
	if r.State != "UNDONE" || r.Apply != "UNDONE" || main.body != "AB" || main.writes != 2 || control.body != "control" || control.writes != 0 {
		t.Fatalf("another pairing affected undo: %+v, main=%+v, control=%+v", r, main, control)
	}
}
