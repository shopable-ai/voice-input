package receiver

import (
	"bytes"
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
