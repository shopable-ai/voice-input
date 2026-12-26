//go:build darwin && cgo

package receiver

import (
	"bytes"
	"net/http"
	"testing"
)

func TestDarwinAXCannotSupplyFocusedWriter(t *testing.T) {
	// Exercise actual production registration without querying TCC, the
	// frontmost application or any user's fields.
	var s Server
	s.EnableFocusedInput()
	if !s.focusedInput || !s.focusedWriteBlocked || s.captureFocused != nil || s.hasFocusedWriter() {
		t.Fatal("macOS registered a focused writer without a conditional editor")
	}
	var ax nativeField = (*darwinField)(nil)
	if _, ok := ax.(conditionalFocusedField); ok {
		t.Fatal("legacy AX setter became eligible for focused segment or LF writes")
	}
	if _, ok := ax.(conditionalUndoField); ok {
		t.Fatal("legacy AX inverse became eligible for focused undo")
	}
}

type darwinPermissionProbe struct {
	nativeDesktop
	checks int
}

func (p *darwinPermissionProbe) permission() bool {
	p.checks++
	return false
}

func TestDarwinFocusedReceiverRejectsNewWritesAndPreservesOriginalReceipt(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	// Seed a historical proof through the protocol fixture. After restart, use
	// the production macOS registration and isolated persisted receiver state.
	field := &testFocusedText{body: "AB", start: 1, end: 1}
	active := field
	x.enableFocusedFixture(&active)
	first, proof := x.sendFocusedEdit(1, "segment", "甲🐚")
	if proof.State != "APPLIED" || proof.Apply != "PROVED" || field.body != "A甲🐚B" || field.writes != 1 {
		t.Fatalf("invalid historical fixture: %+v, text %q, writes %d", proof, field.body, field.writes)
	}
	path := segmentPath + "/" + first.ID
	original := x.remote(http.MethodGet, path, nil, http.StatusOK)
	x.restart()
	x.s.mu.Lock()
	x.s.EnableFocusedInput()
	probe := &darwinPermissionProbe{nativeDesktop: x.s.desktop}
	x.s.desktop = probe
	x.s.mu.Unlock()

	health := object(t, x.remote(http.MethodGet, "/v1/health", nil, http.StatusOK))
	caps := health["capabilities"].(map[string]any)
	if health["receiveReady"] != true || health["applyReady"] != false || health["applyBlockReason"] != string(inputUnsafeTarget) ||
		caps["directFocusedInput"] != true || caps["focusedInputCaptureV1"] != false ||
		caps["focusedInputNewlineV1"] != false || caps["focusedInputUndoV1"] != false {
		t.Fatalf("incorrect focused health: %v", health)
	}
	local := object(t, x.adminCall(http.MethodGet, "/manage/state", nil, http.StatusOK))
	if local["focusedInput"] != true || local["input"].(map[string]any)["status"] != string(inputUnsafeTarget) {
		t.Fatalf("incorrect local status: %v", local)
	}
	capture := object(t, x.remote(http.MethodPost, focusedCapturePath, nil, http.StatusOK))
	if capture["applyReady"] != false || capture["applyBlockReason"] != "UNSAFE_FOCUSED_TARGET" || capture["target"] != nil {
		t.Fatalf("unsafe capture response: %v", capture)
	}
	for i, tc := range []struct{ kind, payload string }{{"segment", "禁止写入"}, {"newline", "\n"}} {
		d := x.delivery(uint64(i+2), tc.payload)
		d.Kind, d.InvocationID = tc.kind, UUID()
		response := x.remote(http.MethodPost, segmentPath, d, http.StatusAccepted)
		r := receipt(t, response)
		if r.State != "NOT_APPLIED" || r.Apply != "REJECTED" || r.Reason != "UNSAFE_FOCUSED_TARGET" || r.Anchor != nil ||
			!bytes.Equal(response, x.remote(http.MethodPost, segmentPath, d, http.StatusOK)) {
			t.Fatalf("incorrect %s refusal or duplicate receipt: %+v", tc.kind, r)
		}
	}
	undo := object(t, x.remote(http.MethodPost, path+"/undo", undoRequest(proof), http.StatusConflict))
	if undo["error"].(map[string]any)["code"] != "UNSAFE_FOCUSED_TARGET" {
		t.Fatalf("incorrect undo refusal: %v", undo)
	}
	if !bytes.Equal(original, x.remote(http.MethodGet, path, nil, http.StatusOK)) ||
		!bytes.Equal(original, x.remote(http.MethodPost, segmentPath, first, http.StatusOK)) {
		t.Fatal("prior proof changed or replayed after the upgrade")
	}
	x.s.mu.Lock()
	checks := probe.checks
	x.s.mu.Unlock()
	if checks != 0 {
		t.Fatalf("checked AX permission %d times despite unavailable writer", checks)
	}
}
