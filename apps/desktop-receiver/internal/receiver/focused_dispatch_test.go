package receiver

import (
	"bytes"
	"net/http"
	"testing"
	"time"
)

// Adapt only the existing ledger and protocol fixtures. These test doubles
// do not demonstrate editor-side atomicity or enable a production writer.
func (f *fakeNativeField) applyFocused(kind, text string, deadline time.Time) (insertResult, int) {
	if kind == "newline" || !time.Now().Before(deadline) {
		return insertRejected, 0
	}
	return f.insert(text)
}

func (f *ledgerField) applyFocused(kind, text string, deadline time.Time) (insertResult, int) {
	if kind == "newline" || !time.Now().Before(deadline) {
		return insertRejected, 0
	}
	return f.insert(text)
}

func (f *testFocusedEdit) applyFocused(kind, text string, deadline time.Time) (insertResult, int) {
	if !time.Now().Before(deadline) || f.status() != inputReady {
		return insertFocusChanged, 0
	}
	if kind == "newline" {
		return f.insertLineFeed()
	}
	return f.insert(text)
}

func (f *testFocusedEdit) undoFocused() insertResult { return f.undo() }

// Expose just the legacy setter, even though the underlying test field has
// additional methods. Neither a ready status nor a label authorizes capture.
type legacyOnlyField struct{ nativeField }

func TestFocusedRejectsUnconditionalOrInvalidCapture(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	for _, tc := range []struct {
		status inputStatus
		reason string
	}{
		{inputReady, "UNSAFE_FOCUSED_TARGET"},
		{inputPermission, "ACCESSIBILITY_PERMISSION"},
		{inputFocus, "FOCUS_CHANGED"},
	} {
		field := &fakeNativeField{state: inputReady, contents: "甲乙"}
		var candidate nativeField = field
		if tc.status == inputReady {
			candidate = legacyOnlyField{field}
		}
		x.s.mu.Lock()
		x.s.desktop = fakeNativeDesktop{}
		x.s.enableFocusedInput(func() (nativeField, string, inputStatus) { return candidate, "Editor", tc.status })
		x.s.mu.Unlock()
		v := object(t, x.remote("POST", focusedCapturePath, nil, http.StatusOK))
		if v["applyReady"] != false || v["target"] != nil || v["applyBlockReason"] != tc.reason || !field.closed || field.calls != 0 {
			t.Fatalf("capture %s escaped rejection or leaked its handle: %v", tc.status, v)
		}
	}
}

func TestFocusedMissingWriterBlocksPendingAndUndo(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	// This protocol fixture uses UTF-8 byte offsets, unlike AX selections.
	field := &testFocusedText{body: "甲乙", start: len("甲"), end: len("甲")}
	active := field
	x.enableFocusedFixture(&active)
	first, proof := x.sendFocusedEdit(1, "segment", "🐚")
	ids := []string{x.captureInvocation(nil), x.captureInvocation(nil)}
	x.s.mu.Lock()
	x.s.captureFocused = nil // Writer lost even though the policy flag is clear.
	x.s.mu.Unlock()
	h := object(t, x.remote("GET", "/v1/health", nil, http.StatusOK))
	caps := h["capabilities"].(map[string]any)
	if h["receiveReady"] != true || h["applyReady"] != false || h["applyBlockReason"] != "unsafe-focused-target" ||
		caps["directFocusedInput"] != true || caps["focusedInputCaptureV1"] != false ||
		caps["focusedInputNewlineV1"] != false || caps["focusedInputUndoV1"] != false {
		t.Fatalf("wrong unavailable writer health: %v", h)
	}
	for i, kind := range []string{"segment", "newline"} {
		d := x.delivery(uint64(i+2), []string{"禁止写入", "\n"}[i])
		d.InvocationID, d.Kind = ids[i], kind
		got := x.remote("POST", segmentPath, d, http.StatusAccepted)
		r := receipt(t, got)
		if r.State != "NOT_APPLIED" || r.Apply != "REJECTED" || r.Reason != "UNSAFE_FOCUSED_TARGET" || r.Anchor != nil ||
			!bytes.Equal(got, x.remote("POST", segmentPath, d, http.StatusOK)) {
			t.Fatalf("unsafe %s result or replay: %+v", kind, r)
		}
	}
	path := segmentPath + "/" + first.ID
	refusal := object(t, x.remote("POST", path+"/undo", undoRequest(proof), http.StatusConflict))
	if refusal["error"].(map[string]any)["code"] != "UNSAFE_FOCUSED_TARGET" || field.writes != 1 || field.body != "甲🐚乙" {
		t.Fatalf("unsafe inverse or unexpected edit: %v %+v", refusal, field)
	}
	if r := receipt(t, x.remote("GET", path, nil, http.StatusOK)); r.ReceiptID != proof.ReceiptID || r.State != "APPLIED" {
		t.Fatal("lost original receipt after writer loss")
	}
	v := object(t, x.remote("POST", focusedCapturePath, nil, http.StatusOK))
	if v["applyReady"] != false || v["target"] != nil || v["applyBlockReason"] != "UNSAFE_FOCUSED_TARGET" {
		t.Fatalf("missing writer accepted capture: %v", v)
	}
}
