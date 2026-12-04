package receiver

import (
	"bytes"
	"encoding/json"
	"testing"
)

type fakeNativeField struct {
	state    inputStatus
	result   insertResult
	contents string
	calls    int
	closed   bool
}

func (f *fakeNativeField) status() inputStatus { return f.state }
func (f *fakeNativeField) close()              { f.closed = true }
func (f *fakeNativeField) insert(payload string) (insertResult, int) {
	f.calls++
	start := len(f.contents)
	if f.result != insertRejected {
		f.contents += payload
	}
	return f.result, start
}

type fakeNativeDesktop struct{}

func (fakeNativeDesktop) permission() bool               { return true }
func (fakeNativeDesktop) openSettings() error            { return nil }
func (fakeNativeDesktop) capture() (nativeField, string) { return nil, "" }

func TestNativeFocusRetryAndDurableUncertainty(t *testing.T) {
	x := newRig(t)
	x.pair()
	field := &fakeNativeField{state: inputFocus, result: insertProved, contents: "原文 🎙 "}
	binding := &nativeBinding{id: UUID(), epoch: x.epoch, field: field}
	x.s.mu.Lock()
	x.s.desktop, x.s.native = fakeNativeDesktop{}, binding
	initial := field.contents
	x.s.mu.Unlock()

	first := x.delivery(1, "好 🎉\n")
	x.remote("POST", segmentPath, first, 503) // A captured but unconfirmed target.
	x.adminCall("POST", "/confirm-native", map[string]any{"bindingId": UUID()}, 409)
	x.adminCall("POST", "/confirm-native", map[string]any{"bindingId": binding.id}, 200)
	x.remote("POST", segmentPath, first, 503) // Another field is focused.
	x.remote("GET", segmentPath+"/"+first.ID, nil, 404)
	x.s.mu.Lock()
	field.state = inputReady
	x.s.mu.Unlock()

	proof := x.remote("POST", segmentPath, first, 202)
	applied := receipt(t, proof)
	if applied.State != "APPLIED" || applied.Anchor == nil || applied.Anchor.Document != binding.id ||
		applied.Anchor.Start != len(initial) || applied.Anchor.End != len(initial)+len(first.Payload) {
		t.Fatalf("incorrect native UTF-8 anchor: %+v", applied)
	}
	if retry := x.remote("POST", segmentPath, first, 200); !bytes.Equal(retry, proof) {
		t.Fatal("duplicate native delivery changed its receipt")
	}

	x.s.mu.Lock()
	field.result = insertRejected
	x.s.mu.Unlock()
	reject := x.delivery(2, "rejected before mutation")
	if r := receipt(t, x.remote("POST", segmentPath, reject, 202)); r.State != "NOT_APPLIED" || r.Anchor != nil {
		t.Fatalf("pre-mutation rejection had unexpected receipt: %+v", r)
	}

	x.s.mu.Lock()
	field.result = insertUncertain
	x.s.mu.Unlock()
	last := x.delivery(3, "readback lost")
	uncertain := x.remote("POST", segmentPath, last, 202)
	if r := receipt(t, uncertain); r.State != "UNKNOWN" || r.Apply != "UNCERTAIN" || r.Anchor != nil {
		t.Fatalf("unproved write was reported as confirmed: %+v", r)
	}
	x.s.mu.Lock()
	closed, contents, calls := field.closed, field.contents, field.calls
	x.s.mu.Unlock()
	if !closed || contents != initial+first.Payload+last.Payload || calls != 3 {
		t.Fatal("the adapter did not run once per accepted delivery or release the uncertain binding")
	}

	x.restart()
	if got := x.remote("GET", segmentPath+"/"+last.ID, nil, 200); !bytes.Equal(got, uncertain) {
		t.Fatal("uncertain receipt did not survive restart")
	}
	if got := x.remote("POST", segmentPath, last, 200); !bytes.Equal(got, uncertain) {
		t.Fatal("retry after restart changed the uncertain receipt")
	}
}

func TestNativeDeliveryCannotMoveToReplacementBinding(t *testing.T) {
	x := newRig(t)
	x.pair()
	setTarget := func() (*nativeBinding, *fakeNativeField) {
		field := &fakeNativeField{state: inputReady, result: insertProved}
		binding := &nativeBinding{id: UUID(), epoch: x.epoch, field: field, confirmed: true}
		x.s.mu.Lock()
		x.s.clearNative()
		x.s.desktop, x.s.native = fakeNativeDesktop{}, binding
		x.s.mu.Unlock()
		return binding, field
	}
	healthBinding := func() string {
		var health struct {
			ID string `json:"targetBindingId"`
		}
		if err := json.Unmarshal(x.remote("GET", "/v1/health", nil, 200), &health); err != nil {
			t.Fatal(err)
		}
		return health.ID
	}
	first, firstField := setTarget()
	if got := healthBinding(); got != first.id {
		t.Fatalf("health binding = %q, want %q", got, first.id)
	}
	applied := x.delivery(1, "already inserted")
	applied.Binding = targetBindingID(first.id)
	proof := x.remote("POST", segmentPath, applied, 202)
	delayed := x.delivery(2, "still on the original phone")
	delayed.Binding = applied.Binding
	badWire, err := json.Marshal(delayed)
	if err != nil {
		t.Fatal(err)
	}
	x.remote("POST", segmentPath, bytes.Replace(badWire, []byte(first.id), nil, 1), 400)

	second, secondField := setTarget()
	if got := healthBinding(); got != second.id {
		t.Fatalf("replacement health binding = %q, want %q", got, second.id)
	}
	rejection := x.remote("POST", segmentPath, delayed, 202)
	if r := receipt(t, rejection); r.State != "NOT_APPLIED" || r.Apply != "REJECTED" || r.ErrorCode != "TARGET_BINDING_CHANGED" || r.Anchor != nil {
		t.Fatalf("wrong receipt for replaced binding: %+v", r)
	}
	if got := x.remote("POST", segmentPath, applied, 200); !bytes.Equal(got, proof) {
		t.Fatal("the original receipt changed after rebind")
	}
	x.s.mu.Lock()
	firstCalls, secondCalls := firstField.calls, secondField.calls
	x.s.mu.Unlock()
	if firstCalls != 1 || secondCalls != 0 {
		t.Fatalf("insert counts after rebind: original=%d replacement=%d", firstCalls, secondCalls)
	}
	fresh := x.delivery(3, "recorded after the new binding")
	fresh.Binding = targetBindingID(second.id)
	if r := receipt(t, x.remote("POST", segmentPath, fresh, 202)); r.State != "APPLIED" || r.Anchor == nil || r.Anchor.Document != second.id {
		t.Fatalf("a fresh recording could not use the replacement: %+v", r)
	}

	x.restart()
	if got := healthBinding(); got != "" {
		t.Fatalf("health exposed a vanished binding: %q", got)
	}
	if got := x.remote("GET", segmentPath+"/"+delayed.ID, nil, 200); !bytes.Equal(got, rejection) {
		t.Fatal("the no-write receipt did not survive restart")
	}
	if got := x.remote("POST", segmentPath, delayed, 200); !bytes.Equal(got, rejection) {
		t.Fatal("retry changed the no-write receipt")
	}
	if got := x.remote("POST", segmentPath, applied, 200); !bytes.Equal(got, proof) {
		t.Fatal("the original receipt changed after restart")
	}
	x.adminCall("POST", "/resume", map[string]any{}, 200)
	x.bind()
	before := x.document().Text
	lostBinding := x.delivery(4, "not for the controlled document")
	lostBinding.Binding = fresh.Binding
	if r := receipt(t, x.remote("POST", segmentPath, lostBinding, 202)); r.ErrorCode != "TARGET_BINDING_CHANGED" || x.document().Text != before {
		t.Fatalf("a vanished native binding fell back to another target: %+v", r)
	}
}
