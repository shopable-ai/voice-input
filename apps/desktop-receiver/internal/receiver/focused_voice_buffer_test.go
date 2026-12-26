//go:build darwin || linux

package receiver

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFocusedVoiceBufferProtocol(t *testing.T) {
	x := newRigMode(t, false)
	var field *fakeNativeField
	startBuffer := func() voiceBufferDescriptor {
		t.Helper()
		x.s.mu.Lock()
		x.s.desktop = fakeNativeDesktop{}
		x.s.enableFocusedInput(func() (nativeField, string, inputStatus) { return field, "Editor", inputReady })
		err := x.s.EnableFocusedVoiceBuffer(UUID())
		x.s.mu.Unlock()
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(x.s.CloseFocusedVoiceBuffer)
		return readVoiceBufferDescriptor(t, x.dir)
	}
	descriptor := startBuffer()
	bufferCall := func(method, operation string, body any, want int) map[string]any {
		t.Helper()
		code, result, err := call(x.local.Client(), method, descriptor.BaseURL+focusedVoiceBufferPath+operation, descriptor.Token, "", body)
		if err != nil || code != want {
			t.Fatalf("buffer %s: status %d want %d: %s (%v)", operation, code, want, result, err)
		}
		return object(t, result)
	}
	state := func(count float64) map[string]any {
		t.Helper()
		status := bufferCall("GET", "status", nil, http.StatusOK)
		if status["count"] != count || status["sessionId"] != descriptor.SessionID || status["enabled"] != true || status["text"] != nil {
			t.Fatalf("unexpected status: %v", status)
		}
		return map[string]any{"sessionId": status["sessionId"], "revision": status["revision"]}
	}

	x.pairForFocusedInput()
	x.adminCall("GET", focusedVoiceBufferPath+"status", nil, http.StatusUnauthorized)
	x.remote("GET", focusedVoiceBufferPath+"status", nil, http.StatusNotFound)
	empty := state(0)
	bufferCall("POST", "copy", empty, http.StatusConflict)

	submit := func(seq uint64, payload, kind string, status inputStatus, insert insertResult) (Delivery, []byte, *fakeNativeField) {
		t.Helper()
		delivery := x.delivery(seq, payload)
		delivery.Kind = kind
		f := &fakeNativeField{state: inputReady, result: insert, contents: "unchanged"}
		x.s.mu.Lock()
		field = f
		x.s.mu.Unlock()
		delivery.InvocationID = x.captureInvocation(nil)
		x.s.mu.Lock()
		f.state = status
		x.s.mu.Unlock()
		return delivery, x.remote("POST", segmentPath, delivery, http.StatusAccepted), f
	}

	_, proof, _ := submit(1, "applied", "segment", inputReady, insertProved)
	_, unknown, _ := submit(2, "uncertain", "segment", inputReady, insertUncertain)
	if receipt(t, proof).State != "APPLIED" || receipt(t, unknown).State != "UNKNOWN" {
		t.Fatal("unexpected apply receipts")
	}
	missing := x.delivery(3, "no capture")
	missing.InvocationID = UUID()
	x.remote("POST", segmentPath, missing, http.StatusAccepted)
	submit(4, "draft", "draft", inputFocus, insertProved)
	submit(5, "\n", "newline", inputFocus, insertProved)
	// An abandoned or canceled invocation has no final delivery.
	x.s.mu.Lock()
	field = &fakeNativeField{state: inputReady}
	x.s.mu.Unlock()
	x.captureInvocation(nil)
	state(0)

	first, refused, original := submit(6, "# 中文 🕊\r\n", "segment", inputFocus, insertProved)
	rc := receipt(t, refused)
	if rc.State != "NOT_APPLIED" || rc.Apply != "REJECTED" || rc.Reason != "FOCUS_CHANGED" || original.calls != 0 || original.contents != "unchanged" {
		t.Fatalf("expected confirmed zero writes: %+v, field %+v", rc, original)
	}
	if replay := x.remote("POST", segmentPath, first, http.StatusOK); !bytes.Equal(replay, refused) {
		t.Fatal("duplicate changed the original receipt")
	}
	state(1)
	second, _, _ := submit(7, "- Markdown ✅\n\n", "segment", inputReady, insertRejected)
	current := state(2)
	for range 2 {
		copy := bufferCall("POST", "copy", current, http.StatusOK)
		if copy["text"] != first.Payload+second.Payload || copy["count"] != float64(2) || copy["revision"] != current["revision"] {
			t.Fatal("copy changed UTF-8, order, count or revision")
		}
	}
	updated := readVoiceBufferDescriptor(t, x.dir)
	if float64(updated.Revision) != current["revision"] {
		t.Fatal("descriptor and buffer revisions diverged")
	}
	bufferCall("POST", "clear", nil, http.StatusOK)
	bufferCall("POST", "copy", current, http.StatusConflict)
	x.remote("POST", segmentPath, first, http.StatusOK)
	state(0)
	submit(8, "after clear", "segment", inputReady, insertFocusChanged)
	preRevoke := state(1)
	x.remote("POST", "/v1/pairing/revoke", map[string]string{"operationId": UUID(), "pairingEpoch": x.epoch}, http.StatusOK)
	state(0)
	bufferCall("POST", "copy", preRevoke, http.StatusConflict)

	x.s.CloseFocusedVoiceBuffer()
	if _, err := os.Stat(filepath.Join(x.dir, focusedVoiceBufferFile)); !os.IsNotExist(err) {
		t.Fatalf("closed buffer left a live descriptor: %v", err)
	}
	x.restart()
	previousSession := descriptor.SessionID
	descriptor = startBuffer()
	if descriptor.SessionID == previousSession {
		t.Fatal("restart reused the old session")
	}
	state(0)
}

func TestFocusedVoiceBufferLimitsAndScope(t *testing.T) {
	file, err := os.CreateTemp(t.TempDir(), "descriptor")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	b := focusedVoiceBuffer{file: file, path: file.Name()}
	rc := Receipt{State: "NOT_APPLIED", Apply: "REJECTED", Reason: "FOCUS_CHANGED"}
	for i := 0; i < maxVoiceBufferRecords; i++ {
		b.append(Delivery{Kind: "segment", Epoch: "first", Payload: "x"}, rc)
	}
	b.append(Delivery{Kind: "segment", Epoch: "first", Payload: "skipped"}, rc)
	if b.count != maxVoiceBufferRecords || b.warning != "BUFFER_FULL" {
		t.Fatal("record limit did not preserve the accepted buffer")
	}
	b.clear()
	part := strings.Repeat("多", maxPayload/3)
	for b.text.Len()+len(part) <= maxVoiceBufferBytes {
		b.append(Delivery{Kind: "segment", Epoch: "first", Payload: part}, rc)
	}
	want := b.text.String()
	b.append(Delivery{Kind: "segment", Epoch: "first", Payload: part}, rc)
	if b.warning != "BUFFER_FULL" || b.text.String() != want {
		t.Fatal("byte limit did not preserve the accepted buffer")
	}
	b.append(Delivery{Kind: "segment", Epoch: "second", Payload: "different pairing"}, rc)
	if b.warning != "SCOPE_MISMATCH" || b.text.String() != want {
		t.Fatal("different pairings mixed")
	}
}

func readVoiceBufferDescriptor(t *testing.T, dir string) voiceBufferDescriptor {
	t.Helper()
	path := filepath.Join(dir, focusedVoiceBufferFile)
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("expected private descriptor: %v, %v", info, err)
	}
	data, err := os.ReadFile(path)
	var descriptor voiceBufferDescriptor
	if err != nil || json.Unmarshal(data, &descriptor) != nil {
		t.Fatal("could not read descriptor", err)
	}
	return descriptor
}
