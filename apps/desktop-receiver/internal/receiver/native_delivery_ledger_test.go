package receiver

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

type ledgerField struct {
	fakeNativeField
	afterInsert func()
}

func (f *ledgerField) insert(payload string) (insertResult, int) {
	result, start := f.fakeNativeField.insert(payload)
	f.afterInsert()
	return result, start
}

func (x *rig) captureLedgerField(field nativeField) string {
	x.t.Helper()
	x.s.mu.Lock()
	x.s.desktop = fakeNativeDesktop{}
	x.s.enableFocusedInput(func() (nativeField, string, inputStatus) { return field, "Editor", inputReady })
	x.s.mu.Unlock()
	return x.captureInvocation(nil)
}

func (x *rig) bindLedgerField(field nativeField) {
	x.s.mu.Lock()
	defer x.s.mu.Unlock()
	x.s.paused = false
	x.s.desktop = fakeNativeDesktop{}
	x.s.native = &nativeBinding{id: UUID(), epoch: x.epoch, field: field, confirmed: true}
}

func readLedgerJSON(t *testing.T, path string, value any) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, value); err != nil {
		t.Fatal(err)
	}
}

func readNativeClaim(t *testing.T, x *rig, d Delivery) Receipt {
	t.Helper()
	var state State
	readLedgerJSON(t, filepath.Join(x.dir, "state.json"), &state)
	e := state.Entries[d.Epoch+"/"+d.ID]
	if e.Delivery != d || e.Receipt.ReceiptID == "" || e.Receipt.State != "UNKNOWN" ||
		e.Receipt.Apply != "UNCERTAIN" || e.Receipt.Revision != 1 || e.Receipt.Anchor != nil ||
		state.Peers[d.Epoch].Max != d.Sequence || e.Ordinal == 0 {
		t.Fatalf("missing durable write claim for %s: %+v", d.ID, e.Receipt)
	}
	return e.Receipt
}

func TestNativeDeliveryConcurrentClaimAndSettlement(t *testing.T) {
	for _, tc := range []struct {
		name       string
		focused    bool
		failSettle bool
	}{
		{name: "focused", focused: true},
		{name: "focused with failed settlement", focused: true, failSettle: true},
		{name: "fixed binding"},
		{name: "fixed binding with failed settlement", failSettle: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			x := newRigMode(t, false)
			x.pairForFocusedInput()
			d := x.delivery(1, "甲 🎙️")
			setter, release := make(chan struct{}), make(chan struct{})
			field := &ledgerField{
				fakeNativeField: fakeNativeField{state: inputReady, result: insertProved, contents: "原文"},
				afterInsert: func() {
					close(setter)
					<-release
					if tc.failSettle {
						x.s.path = filepath.Join(x.dir, "missing-directory", "state.json")
					}
				},
			}
			if tc.focused {
				d.InvocationID = x.captureLedgerField(field)
			} else {
				x.bindLedgerField(field)
			}
			type response struct {
				status int
				body   []byte
				err    error
			}
			request := func(out chan<- response, method, path string, body any) {
				status, reply, err := call(x.lan.Client(), method, x.lan.URL+path, x.token, x.epoch, body)
				out <- response{status, reply, err}
			}
			path := segmentPath + "/" + d.ID
			const posts = 6
			responses := make(chan response, posts+1)
			waitForRequests := func(count int) {
				t.Helper()
				deadline := time.Now().Add(5 * time.Second)
				for len(x.s.slots) < count {
					if time.Now().After(deadline) {
						t.Fatal("concurrent requests did not reach the receiver")
					}
					time.Sleep(time.Millisecond)
				}
			}
			defer func() {
				select {
				case <-release:
				default:
					close(release)
				}
			}()
			func() {
				// Queue all POSTs before any request can create the entry.
				x.s.mu.Lock()
				defer x.s.mu.Unlock()
				for i := 0; i < posts; i++ {
					go request(responses, http.MethodPost, segmentPath, d)
				}
				waitForRequests(posts)
			}()
			select {
			case <-setter:
			case resp := <-responses:
				t.Fatalf("claim returned before setter: %d %s %v", resp.status, resp.body, resp.err)
			case <-time.After(5 * time.Second):
				t.Fatal("claim did not reach setter")
			}
			claim := readNativeClaim(t, x, d)
			go request(responses, http.MethodGet, path, nil)
			waitForRequests(posts + 1)
			close(release)

			var accepted []byte
			var copies [][]byte
			for i := 0; i < posts+1; i++ {
				resp := <-responses
				if resp.err != nil {
					t.Fatal(resp.err)
				}
				switch resp.status {
				case http.StatusAccepted:
					accepted = resp.body
				case http.StatusOK:
					copies = append(copies, resp.body)
				default:
					t.Fatalf("concurrent POST or GET: %d %s", resp.status, resp.body)
				}
			}
			if accepted == nil || len(copies) != posts {
				t.Fatalf("expected one claimant and %d lookups, got %d lookups", posts, len(copies))
			}
			for _, copy := range copies {
				if !bytes.Equal(copy, accepted) {
					t.Fatalf("concurrent lookup returned a different receipt: %s", copy)
				}
			}
			got := receipt(t, accepted)
			if got.ReceiptID != claim.ReceiptID || got.ID != claim.ID {
				t.Fatalf("settlement changed the claim identity: %+v", got)
			}
			if tc.failSettle {
				if got != claim {
					t.Fatalf("failed settlement returned %+v, want %+v", got, claim)
				}
				x.remote(http.MethodPost, segmentPath, x.delivery(2, "held"), http.StatusServiceUnavailable)
				if status, _, err := call(x.lan.Client(), http.MethodGet, x.lan.URL+segmentPath+"/"+d.ID, "", x.epoch, nil); err != nil || status != http.StatusUnauthorized {
					t.Fatalf("failed ledger exposed a receipt without authorization: %d, %v", status, err)
				}
			} else if got.State != "APPLIED" || got.Apply != "PROVED" || got.Revision != claim.Revision+1 || got.Anchor == nil {
				t.Fatalf("setter proof did not settle the original claim: %+v", got)
			}
			for _, restart := range []bool{false, true} {
				if restart {
					x.restart()
				}
				if query := x.remote(http.MethodGet, path, nil, http.StatusOK); !bytes.Equal(query, accepted) {
					t.Fatalf("query changed the original receipt: %s", query)
				}
				if replay := x.remote(http.MethodPost, segmentPath, d, http.StatusOK); !bytes.Equal(replay, accepted) {
					t.Fatalf("replay changed the original receipt: %s", replay)
				}
			}
			if field.calls != 1 || field.contents != "原文"+d.Payload {
				t.Fatalf("expected one setter call, got %d and %q", field.calls, field.contents)
			}
			if !tc.focused {
				// With a different peer and no active AX binding, only the old
				// fixed-mode receipt identifies this ID as already claimed.
				x.sender = UUID()
				x.pairForFocusedInput()
				x.adminCall(http.MethodPost, "/resume", map[string]any{}, http.StatusOK)
				alias := x.delivery(1, "跨配对重放")
				alias.ID = d.ID
				x.remote(http.MethodGet, path, nil, http.StatusNotFound)
				x.remote(http.MethodPost, segmentPath, alias, http.StatusConflict)
			}
		})
	}
}

func TestFocusedDeliveryFailedClaimDoesNotCallSetter(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	prior := x.delivery(1, "已有回执")
	prior.InvocationID = x.captureLedgerField(&fakeNativeField{state: inputReady, result: insertProved})
	proved := x.remote(http.MethodPost, segmentPath, prior, http.StatusAccepted)
	field := &fakeNativeField{state: inputReady, result: insertProved, contents: "原文"}
	d := x.delivery(2, "必须保留")
	d.InvocationID = x.captureLedgerField(field)
	x.s.mu.Lock()
	x.s.path = filepath.Join(x.dir, "missing-directory", "state.json")
	x.s.mu.Unlock()
	x.remote(http.MethodPost, segmentPath, d, http.StatusServiceUnavailable)
	if field.calls != 0 || field.contents != "原文" {
		t.Fatal("failed claim reached the setter")
	}
	path := segmentPath + "/" + d.ID
	x.remote(http.MethodGet, path, nil, http.StatusServiceUnavailable)
	x.remote(http.MethodGet, segmentPath+"/"+prior.ID, nil, http.StatusServiceUnavailable)
	x.restart()
	x.remote(http.MethodGet, path, nil, http.StatusNotFound)
	if query := x.remote(http.MethodGet, segmentPath+"/"+prior.ID, nil, http.StatusOK); !bytes.Equal(query, proved) {
		t.Fatalf("failed claim changed the earlier receipt: %s", query)
	}
}

func TestFocusedDeliveryReplayAfterSwitchToLegacyBinding(t *testing.T) {
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	original := &testFocusedText{body: "AB", start: 1, end: 1}
	active := original
	x.enableFocusedFixture(&active)
	d, proof := x.sendFocusedEdit(1, "newline", "\n")
	if proof.State != "APPLIED" || proof.Apply != "PROVED" || original.body != "A\nB" || original.start != 2 || original.writes != 1 {
		t.Fatalf("focused LF was not proved: %+v, field %+v", proof, original)
	}
	x.restart()
	control := &fakeNativeField{state: inputReady, result: insertProved, contents: "对照"}
	x.bindLedgerField(control)
	if replay := receipt(t, x.remote(http.MethodPost, segmentPath, d, http.StatusOK)); replay.ReceiptID != proof.ReceiptID || replay.State != proof.State {
		t.Fatalf("fixed mode changed the focused LF receipt: %+v", replay)
	}
	freshLF := d
	freshLF.ID, freshLF.Sequence = UUID(), 2
	x.remote(http.MethodPost, segmentPath, freshLF, http.StatusBadRequest)
	x.sender = UUID()
	x.pairForFocusedInput()
	x.remote(http.MethodGet, segmentPath+"/"+d.ID, nil, http.StatusNotFound)
	fresh := x.delivery(1, "允许的新投递")
	alias := fresh
	alias.ID = d.ID
	x.remote(http.MethodPost, segmentPath, alias, http.StatusConflict)
	if control.calls != 0 || control.contents != "对照" || original.writes != 1 {
		t.Fatal("replay or conflicting pairing modified a field")
	}
	x.bindLedgerField(control)
	if next := receipt(t, x.remote(http.MethodPost, segmentPath, fresh, http.StatusAccepted)); next.Apply != "PROVED" || control.calls != 1 {
		t.Fatalf("ID collision consumed the second pairing's next sequence: %+v", next)
	}
}

func TestFocusedDeliveryCrashAfterSetter(t *testing.T) {
	const childEnv = "VOICE_INPUT_TEST_CRASH_LEDGER_DIR"
	type request struct {
		Delivery Delivery
		Token    string
	}
	if dir := os.Getenv(childEnv); dir != "" {
		var pending request
		readLedgerJSON(t, filepath.Join(dir, "request.json"), &pending)
		d := pending.Delivery
		x := &rig{t: t, dir: dir, device: d.Target, sender: d.Sender, epoch: d.Epoch, token: pending.Token, adapter: Secret(32)}
		x.start()
		field := &ledgerField{fakeNativeField: fakeNativeField{state: inputReady, result: insertProved, contents: "原文"}}
		field.afterInsert = func() {
			// This file represents a field in another process, which survives the receiver's death.
			if err := os.WriteFile(filepath.Join(dir, "target.txt"), []byte(field.contents), 0600); err != nil {
				panic(err)
			}
			self, err := os.FindProcess(os.Getpid())
			if err != nil {
				panic(err)
			}
			if err := self.Kill(); err != nil {
				panic(err)
			}
			select {}
		}
		d.InvocationID = x.captureLedgerField(field)
		x.remote(http.MethodPost, segmentPath, d, http.StatusAccepted)
		t.Fatal("setter returned instead of killing the receiver")
	}
	x := newRigMode(t, false)
	x.pairForFocusedInput()
	d := x.delivery(1, "甲🎙️")
	data, err := json.Marshal(request{Delivery: d, Token: x.token})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(x.dir, "request.json"), data, 0600); err != nil {
		t.Fatal(err)
	}
	x.lan.Close()
	x.local.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	child := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestFocusedDeliveryCrashAfterSetter$")
	child.Env = append(os.Environ(), childEnv+"="+x.dir)
	if output, err := child.CombinedOutput(); ctx.Err() != nil || err == nil || child.ProcessState == nil ||
		(runtime.GOOS != "windows" && child.ProcessState.ExitCode() != -1) {
		t.Fatalf("expected killed receiver helper: %v, %s", err, output)
	}
	checkTarget := func() {
		t.Helper()
		if value, err := os.ReadFile(filepath.Join(x.dir, "target.txt")); err != nil || string(value) != "原文"+d.Payload {
			t.Fatalf("target after setter: %q (%v)", value, err)
		}
	}
	checkTarget()
	var state State
	readLedgerJSON(t, filepath.Join(x.dir, "state.json"), &state)
	d.InvocationID = state.Entries[d.Epoch+"/"+d.ID].Delivery.InvocationID
	if d.InvocationID == "" {
		t.Fatal("crash lost the original invocation ID")
	}
	claim := readNativeClaim(t, x, d)
	x.restart()
	control := &fakeNativeField{state: inputReady, result: insertProved, contents: "对照"}
	capture := x.captureLedgerField(control)
	path := segmentPath + "/" + d.ID
	for _, result := range [][]byte{
		x.remote(http.MethodGet, path, nil, http.StatusOK),
		x.remote(http.MethodPost, segmentPath, d, http.StatusOK),
	} {
		if got := receipt(t, result); got != claim {
			t.Fatalf("recovery returned %+v, want original claim %+v", got, claim)
		}
	}
	alias := d
	alias.InvocationID = capture
	x.remote(http.MethodPost, segmentPath, alias, http.StatusConflict)
	if control.calls != 0 || control.contents != "对照" {
		t.Fatal("recovery wrote to the new focus")
	}
	checkTarget()
}
