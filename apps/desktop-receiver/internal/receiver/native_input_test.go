package receiver

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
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
	if f.result == insertProved || f.result == insertUncertain {
		f.contents += payload
	}
	return f.result, start
}

type fakeNativeDesktop struct{}

func (fakeNativeDesktop) permission() bool               { return true }
func (fakeNativeDesktop) openSettings() error            { return nil }
func (fakeNativeDesktop) capture() (nativeField, string) { return nil, "" }

func (x *rig) pairForFocusedInput() {
	x.t.Helper()
	active, err := pairingcode.Pair(context.Background(), x.lan.URL, x.device, x.openCode(), x.sender, codePhone, func(p pairingcode.Pending) error {
		x.token = p.Token
		return nil
	})
	if err != nil || active.State != "ACTIVE" {
		x.t.Fatalf("six-digit code pairing failed: %v", err)
	}
	x.epoch = active.Epoch
}

func (x *rig) captureInvocation(body any) string {
	x.t.Helper()
	v := object(x.t, x.remote("POST", focusedCapturePath, body, http.StatusOK))
	target, ok := v["target"].(map[string]any)
	id, _ := target["id"].(string)
	if v["applyReady"] != true || !ok || target["label"] != "Editor" || target["kind"] != "macos_ax" ||
		target["invocationId"] != id || !openDeskInvocationRE.MatchString(id) {
		x.t.Fatalf("wrong capture response: %v", v)
	}
	return id
}

func TestFocusedInputSafetyBlockKeepsReceiptsQueryable(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	field := &fakeNativeField{state: inputReady, result: insertProved}
	first := x.delivery(1, "首笔")
	first.InvocationID = x.captureLedgerField(field)
	original := object(t, x.remote("POST", segmentPath, first, http.StatusAccepted))
	if original["state"] != "APPLIED" {
		t.Fatalf("expected an earlier applied delivery: %v", original)
	}
	second := x.delivery(2, "不应写入")
	second.InvocationID = x.captureInvocation(nil)
	x.s.mu.Lock()
	x.s.focusedWriteBlocked = true
	x.s.mu.Unlock()
	health := object(t, x.remote("GET", "/v1/health", nil, http.StatusOK))
	if health["receiveReady"] != true || health["applyReady"] != false || health["applyBlockReason"] != "unsafe-focused-target" {
		t.Fatalf("incorrect write readiness: %v", health)
	}
	capture := object(t, x.remote("POST", focusedCapturePath, nil, http.StatusOK))
	if capture["applyReady"] != false || capture["applyBlockReason"] != "UNSAFE_FOCUSED_TARGET" {
		t.Fatalf("incorrect capture block: %v", capture)
	}
	blocked := object(t, x.remote("POST", segmentPath, second, http.StatusAccepted))
	if blocked["state"] != "NOT_APPLIED" || blocked["reason"] != "UNSAFE_FOCUSED_TARGET" || field.contents != "首笔" {
		t.Fatalf("blocked delivery changed the field or reported an invalid result: %v", blocked)
	}
	queried := object(t, x.remote("GET", segmentPath+"/"+first.ID, nil, http.StatusOK))
	replayed := object(t, x.remote("POST", segmentPath, first, http.StatusOK))
	if queried["receiptId"] != original["receiptId"] || replayed["receiptId"] != original["receiptId"] {
		t.Fatalf("original receipt changed: %v / %v", queried, replayed)
	}
}

func TestFocusedInputDefaultProtocol(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	x.remote("POST", focusedCapturePath, map[string]any{}, http.StatusNotFound)
	var active *fakeNativeField
	var captures int
	enable := func() {
		x.s.mu.Lock()
		defer x.s.mu.Unlock()
		x.s.desktop = fakeNativeDesktop{}
		x.s.enableFocusedInput(func() (nativeField, string, inputStatus) {
			captures++
			if active == nil {
				return nil, "", inputUnavailable
			}
			return active, "Editor", inputReady
		})
	}
	activate := func(field *fakeNativeField) {
		x.s.mu.Lock()
		defer x.s.mu.Unlock()
		active = field
	}
	enable()
	x.s.mu.Lock()
	p := x.s.st.Peers[x.epoch]
	p.OpenDeskDocument = UUID()
	x.s.st.Peers[x.epoch] = p
	x.s.mu.Unlock()

	var h struct {
		ApplyReady      bool
		Capabilities    map[string]bool
		Target          json.RawMessage
		TargetBindingID json.RawMessage
	}
	if err := json.Unmarshal(x.remote("GET", "/v1/health", nil, 200), &h); err != nil {
		t.Fatal(err)
	}
	if !h.ApplyReady || h.Target != nil || h.TargetBindingID != nil || !h.Capabilities["directFocusedInput"] || !h.Capabilities["focusedInputCaptureV1"] || h.Capabilities["openDeskInvocation"] || captures != 0 {
		t.Fatalf("health advertised the wrong protocol or acquired a target: %+v, captures = %d", h, captures)
	}
	if code, _, err := call(x.lan.Client(), "POST", x.lan.URL+focusedCapturePath, "", x.epoch, nil); err != nil || code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated capture returned %d: %v", code, err)
	}
	x.remote("POST", focusedCapturePath, map[string]any{"app": "Editor"}, http.StatusBadRequest)
	if v := object(t, x.remote("POST", focusedCapturePath, map[string]any{}, http.StatusOK)); v["applyReady"] != false || v["target"] != nil || v["applyBlockReason"] != "NO_EDITABLE_FOCUS" {
		t.Fatalf("no-focus capture response: %v", v)
	}

	reject := x.delivery(1, "held on phone")
	x.remote("POST", segmentPath, reject, 400)
	reject.InvocationID = UUID() // A legacy shortcut or an unknown invocation cannot acquire fresh focus.
	rejected := x.remote("POST", segmentPath, reject, 202)
	if rc := receipt(t, rejected); rc.State != "NOT_APPLIED" || rc.Apply != "REJECTED" || rc.Reason != "FOCUS_CHANGED" || rc.InvocationID != reject.InvocationID || rc.Anchor != nil {
		t.Fatalf("uncaptured attempt was not rejected durably: %+v", rc)
	}

	first := &fakeNativeField{state: inputReady, result: insertProved, contents: "A-prefix"}
	activate(first)
	deliveryA := x.delivery(2, "甲 A 🎙️")
	deliveryA.InvocationID = x.captureInvocation(map[string]any{})
	proof := x.remote("POST", segmentPath, deliveryA, 202)
	if rc := receipt(t, proof); rc.State != "APPLIED" || rc.Apply != "PROVED" || rc.InvocationID != deliveryA.InvocationID ||
		rc.Anchor == nil || rc.Anchor.Document != rc.InvocationID || rc.Anchor.Target != "macos_ax" ||
		rc.Anchor.Start != len("A-prefix") || rc.Anchor.End != len("A-prefix")+len(deliveryA.Payload) || !first.closed || first.calls != 1 {
		t.Fatalf("first delivery was not proved exactly once: %+v", rc)
	}

	second := &fakeNativeField{state: inputReady, result: insertProved, contents: "B-prefix"}
	activate(second)
	x.restart()
	enable()
	deliveryB := x.delivery(3, "乙 B 🌊\n第二行")
	deliveryB.InvocationID = x.captureInvocation(nil)
	if got := x.remote("GET", segmentPath+"/"+deliveryA.ID, nil, 200); !bytes.Equal(got, proof) {
		t.Fatal("query after restart lost the original proof")
	}
	if got := x.remote("POST", segmentPath, deliveryA, 200); !bytes.Equal(got, proof) || second.calls != 0 {
		t.Fatal("retry of A must return the original proof while B is focused")
	}
	if got := x.remote("POST", segmentPath, reject, 200); !bytes.Equal(got, rejected) || second.calls != 0 {
		t.Fatal("retry of a rejected delivery wrote into the current focus")
	}
	if rc := receipt(t, x.remote("POST", segmentPath, deliveryB, 202)); rc.State != "APPLIED" || second.calls != 1 {
		t.Fatalf("new target could not receive on the same pairing: %+v", rc)
	}
	alias := x.delivery(4, "spent invocation")
	alias.InvocationID = deliveryB.InvocationID
	if rc := receipt(t, x.remote("POST", segmentPath, alias, 202)); rc.Reason != "FOCUS_CHANGED" || second.calls != 1 {
		t.Fatalf("consumed invocation acquired another target: %+v", rc)
	}

	stale := &fakeNativeField{state: inputReady, result: insertProved}
	activate(stale)
	changed := x.delivery(5, "changed before write")
	changed.InvocationID = x.captureInvocation(map[string]any{})
	x.s.mu.Lock()
	stale.state = inputFocus
	x.s.mu.Unlock()
	if rc := receipt(t, x.remote("POST", segmentPath, changed, 202)); rc.State != "NOT_APPLIED" || rc.Reason != "FOCUS_CHANGED" || stale.calls != 0 || !stale.closed {
		t.Fatalf("changed focus reached the setter: %+v", rc)
	}
	// Simulate a state file last written by a paused direct-input receiver.
	state, err := os.ReadFile(x.s.path)
	if err != nil {
		t.Fatal(err)
	}
	var legacy map[string]json.RawMessage
	if err := json.Unmarshal(state, &legacy); err != nil {
		t.Fatal(err)
	}
	legacy["focusedPaused"] = json.RawMessage("true")
	state, err = json.Marshal(legacy)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(x.s.path, state, 0600); err != nil {
		t.Fatal(err)
	}
	x.restart()
	enable()
	if h := object(t, x.remote("GET", "/v1/health", nil, 200)); h["receiveReady"] != true || h["applyReady"] != true || h["applyBlockReason"] != nil {
		t.Fatalf("legacy pause blocked the authenticated pairing after restart: %+v", h)
	}
	if got := x.remote("GET", segmentPath+"/"+deliveryA.ID, nil, 200); !bytes.Equal(got, proof) {
		t.Fatal("upgrading the paused receiver changed an existing receipt")
	}
	upgraded := &fakeNativeField{state: inputReady, result: insertProved, contents: "AB"}
	activate(upgraded)
	delivery := x.delivery(6, " replay-free upgrade")
	delivery.InvocationID = x.captureInvocation(nil)
	if rc := receipt(t, x.remote("POST", segmentPath, delivery, 202)); rc.State != "APPLIED" || rc.Apply != "PROVED" || upgraded.calls != 1 {
		t.Fatalf("could not write after upgrading a paused direct-input receiver: %+v", rc)
	}

	field := &fakeNativeField{state: inputReady, result: insertProved}
	activate(field)
	invocation := x.captureInvocation(nil)
	bound := x.delivery(7, "queued for a fixed binding before upgrade")
	bound.Binding = targetBindingID(UUID())
	mixed := bound
	mixed.InvocationID = invocation
	x.remote("POST", segmentPath, mixed, http.StatusBadRequest)
	noWrite := x.remote("POST", segmentPath, bound, http.StatusAccepted)
	if rc := receipt(t, noWrite); rc.State != "NOT_APPLIED" || rc.Apply != "REJECTED" || rc.ErrorCode != "TARGET_BINDING_CHANGED" || rc.CopyOnly || rc.Anchor != nil || field.calls != 0 {
		t.Fatalf("fixed delivery reached direct capture: %+v", rc)
	}
	if got := x.remote("GET", segmentPath+"/"+bound.ID, nil, http.StatusOK); !bytes.Equal(got, noWrite) {
		t.Fatal("query lost the binding rejection")
	}
	direct := x.delivery(8, "for the captured field")
	direct.InvocationID = invocation
	if rc := receipt(t, x.remote("POST", segmentPath, direct, http.StatusAccepted)); rc.State != "APPLIED" || field.calls != 1 || field.contents != direct.Payload {
		t.Fatalf("the rejected fixed delivery interfered with direct capture: %+v", rc)
	}
}

func TestFocusedCaptureLifecycle(t *testing.T) {
	x := newRig(t)
	x.pair()
	var active *fakeNativeField
	enable := func() {
		x.s.mu.Lock()
		defer x.s.mu.Unlock()
		x.s.desktop = fakeNativeDesktop{}
		x.s.enableFocusedInput(func() (nativeField, string, inputStatus) { return active, "Editor", inputReady })
	}
	enable()
	newCapture := func(result insertResult) (*fakeNativeField, string) {
		field := &fakeNativeField{state: inputReady, result: result, contents: "original"}
		x.s.mu.Lock()
		active = field
		x.s.mu.Unlock()
		return field, x.captureInvocation(map[string]any{})
	}
	checkRejected := func(sequence uint64, id, reason string) {
		t.Helper()
		d := x.delivery(sequence, "never written")
		d.InvocationID = id
		if r := receipt(t, x.remote("POST", segmentPath, d, 202)); r.State != "NOT_APPLIED" || r.Reason != reason || r.Anchor != nil {
			t.Fatalf("capture was not safely rejected: %+v", r)
		}
	}
	previous, previousID := newCapture(insertProved)
	uncertain, currentID := newCapture(insertUncertain)
	first := x.delivery(1, "first resolved segment")
	first.InvocationID = previousID
	if r := receipt(t, x.remote("POST", segmentPath, first, 202)); r.State != "APPLIED" || r.Apply != "PROVED" || previous.calls != 1 || uncertain.calls != 0 {
		t.Fatalf("a newer capture invalidated or replaced the original invocation: %+v", r)
	}
	// The completed write response is deliberately discarded. Query and duplicate
	// POST after reconnect must both return the original uncertainty.
	d := x.delivery(2, "possibly applied")
	d.InvocationID = currentID
	result := x.remote("POST", segmentPath, d, 202)
	if r := receipt(t, result); r.State != "UNKNOWN" || r.Apply != "UNCERTAIN" || r.Anchor != nil || !uncertain.closed || uncertain.calls != 1 {
		t.Fatalf("uncertain readback was reported as proof or retried: %+v", r)
	}
	x.restart()
	enable()
	if got := x.remote("GET", segmentPath+"/"+d.ID, nil, 200); !bytes.Equal(result, got) {
		t.Fatal("query after reconnect lost the original uncertainty")
	}
	if got := x.remote("POST", segmentPath, d, 200); !bytes.Equal(result, got) || uncertain.calls != 1 {
		t.Fatal("replay after reconnect changed the receipt or invoked the setter")
	}

	expired, expiredID := newCapture(insertProved)
	x.s.mu.Lock()
	x.s.focusedCaptures[x.epoch][expiredID].deadline = time.Now().Add(-time.Second)
	x.s.mu.Unlock()
	checkRejected(3, expiredID, "FOCUS_CHANGED")
	if !expired.closed || expired.calls != 0 {
		t.Fatal("expired capture reached the native setter")
	}

	activeField, activeID := newCapture(insertProved)
	x.adminCall("POST", "/pause", map[string]any{}, 404)
	x.adminCall("POST", "/resume", map[string]any{}, 404)
	afterAdmin := x.delivery(4, "appended once")
	afterAdmin.InvocationID = activeID
	if r := receipt(t, x.remote("POST", segmentPath, afterAdmin, 202)); r.State != "APPLIED" || r.Apply != "PROVED" || activeField.calls != 1 {
		t.Fatalf("obsolete pause routes affected an active capture: %+v", r)
	}

	changed, changedID := newCapture(insertFocusChanged)
	checkRejected(5, changedID, "FOCUS_CHANGED")
	if !changed.closed || changed.calls != 1 || changed.contents != "original" {
		t.Fatal("final native focus guard failed to preserve the original")
	}
}

func TestFocusedCapturePairingIsolation(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	originalSender, originalEpoch, originalToken := x.sender, x.epoch, x.token
	x.sender = UUID()
	x.pairForFocusedInput()
	otherSender, otherEpoch, otherToken := x.sender, x.epoch, x.token

	field := &fakeNativeField{state: inputReady, result: insertProved}
	x.s.mu.Lock()
	x.s.desktop = fakeNativeDesktop{}
	x.s.enableFocusedInput(func() (nativeField, string, inputStatus) { return field, "Editor", inputReady })
	x.s.mu.Unlock()
	x.sender, x.epoch, x.token = originalSender, originalEpoch, originalToken
	id := x.captureInvocation(nil)
	x.sender, x.epoch, x.token = otherSender, otherEpoch, otherToken
	foreign := x.delivery(1, "foreign capture")
	foreign.InvocationID = id
	if r := receipt(t, x.remote("POST", segmentPath, foreign, 202)); r.Reason != "FOCUS_CHANGED" || field.closed || field.calls != 0 {
		t.Fatalf("another pairing could consume the capture: %+v", r)
	}
	x.sender, x.epoch, x.token = originalSender, originalEpoch, originalToken
	x.adminCall("POST", "/revoke", map[string]any{"epoch": originalEpoch}, 200)
	x.remote("POST", focusedCapturePath, nil, http.StatusForbidden)
	if !field.closed || field.calls != 0 {
		t.Fatal("revocation did not release the capture without writing")
	}
}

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
	unfocusedHealth := object(t, x.remote("GET", "/v1/health", nil, http.StatusOK))
	if target, _ := unfocusedHealth["target"].(map[string]any); target["id"] != binding.id ||
		unfocusedHealth["applyReady"] != false || unfocusedHealth["targetBindingId"] != nil {
		t.Fatalf("unfocused fixed target advertised a ready binding: %+v", unfocusedHealth)
	}
	x.remote("POST", segmentPath, first, 503) // Another field is focused.
	x.remote("GET", segmentPath+"/"+first.ID, nil, 404)
	x.s.mu.Lock()
	field.state = inputReady
	x.s.mu.Unlock()

	readyHealth := object(t, x.remote("GET", "/v1/health", nil, http.StatusOK))
	if target, _ := readyHealth["target"].(map[string]any); target["id"] != binding.id || target["kind"] != "macos_ax" ||
		readyHealth["applyReady"] != true || readyHealth["targetBindingId"] != binding.id {
		t.Fatalf("fixed health omitted its ready binding: %+v", readyHealth)
	}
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
