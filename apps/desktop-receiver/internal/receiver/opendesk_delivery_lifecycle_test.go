package receiver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestOpenDeskDeliveryIDAcrossPeersAndRestart(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	original := panelPhone{sender: x.sender, epoch: x.epoch, token: x.token}
	id := UUID()
	d := axDelivery(x, id, 1, "original AX delivery 🎙️")
	session := bindAX(x, axBindBody(x, id, "A", 1))
	x.remote(http.MethodPost, segmentPath, d, http.StatusAccepted)
	job := pullExternalTest(x, session, "A", 1, http.StatusOK)
	checkAXJob(t, job, d)
	externalCall(x, "/external/authorize-append", map[string]any{
		"session": session, "attemptId": job["attemptId"], "deliveryId": d.ID, "epoch": d.Epoch, "beforeText": "A",
	}, http.StatusOK)
	path := segmentPath + "/" + d.ID
	first := receipt(t, original.remote(x, http.MethodGet, path, nil, http.StatusOK))

	x.sender = UUID()
	pairOpenDeskTest(x)
	if x.epoch == original.epoch {
		t.Fatal("second sender did not obtain an independent pairing")
	}
	checkCollision := func(invocation, session string) {
		t.Helper()
		other := axDelivery(x, invocation, 1, "different text from independent pairing")
		other.ID = d.ID
		x.remote(http.MethodGet, path, nil, http.StatusNotFound)
		blocked := x.remote(http.MethodPost, segmentPath, other, http.StatusConflict)
		assertAXLifecycleError(t, blocked, "ID_CONFLICT")
		x.remote(http.MethodGet, path, nil, http.StatusNotFound)
		checkNoAXJob(x, session, "B", 1)
		for _, result := range [][]byte{
			original.remote(x, http.MethodGet, path, nil, http.StatusOK),
			original.remote(x, http.MethodPost, segmentPath, d, http.StatusOK),
		} {
			if got := receipt(t, result); !reflect.DeepEqual(got, first) {
				t.Fatalf("original pairing receipt changed: %+v, want %+v", got, first)
			}
		}
	}
	invocation := UUID()
	checkCollision(invocation, bindAX(x, axBindBody(x, invocation, "B", 1)))
	x.restart()
	x.adminCall(http.MethodPost, "/resume", map[string]any{}, http.StatusOK)
	invocation = UUID()
	session = bindAX(x, axBindBody(x, invocation, "B", 1))
	checkCollision(invocation, session)

	// A rejected alias does not consume the second pairing's sequence or invocation.
	fresh := axDelivery(x, invocation, 1, "fresh ID for B")
	x.remote(http.MethodPost, segmentPath, fresh, http.StatusAccepted)
	checkAXJob(t, pullExternalTest(x, session, "B", 1, http.StatusOK), fresh)
}

func TestOpenDeskPauseDurablyRejectsUnpulledDelivery(t *testing.T) {
	for _, route := range []string{"/pause", "/external/reception"} {
		for _, queryFirst := range []bool{false, true} {
			name := route + "/cancel directly"
			if queryFirst {
				name = route + "/query then cancel"
			}
			t.Run(name, func(t *testing.T) {
				x := newOpenDeskExternalRig(t)
				invocation := UUID()
				session := bindAX(x, axBindBody(x, invocation, "A", 1))
				d := axDelivery(x, invocation, 1, "queued before pause")
				queued := receipt(t, x.remote(http.MethodPost, segmentPath, d, http.StatusAccepted))
				if route == "/pause" {
					x.adminCall(http.MethodPost, route, map[string]any{}, http.StatusOK)
				} else {
					externalCall(x, route, map[string]bool{"paused": true}, http.StatusOK)
				}

				// Inspect the snapshot before any GET or cancel can affect it.
				data, err := os.ReadFile(filepath.Join(x.dir, "state.json"))
				if err != nil {
					t.Fatal(err)
				}
				var saved State
				if err := json.Unmarshal(data, &saved); err != nil {
					t.Fatal(err)
				}
				want := queued
				want.State, want.Apply, want.Revision = "NOT_APPLIED", "REJECTED", queued.Revision+1
				if got := saved.Entries[x.epoch+"/"+d.ID]; got.Receipt != want || got.ExternalIntent != nil {
					t.Errorf("pause did not persist an unpulled rejection: %+v", got)
				}
				path := segmentPath + "/" + d.ID
				cancel := x.undoReq(queued)
				if queryFirst {
					cancel = x.undoReq(receipt(t, x.remote(http.MethodGet, path, nil, http.StatusOK)))
				}
				assertAXLifecycleError(t, x.remote(http.MethodPost, path+"/undo", cancel, http.StatusConflict), "ANCHOR_CONFLICT")
				if got := receipt(t, x.remote(http.MethodGet, path, nil, http.StatusOK)); got != want {
					t.Fatalf("cancel changed paused receipt: %+v, want %+v", got, want)
				}
				pullExternalTest(x, session, "A", 1, http.StatusConflict)
				x.restart()
				x.adminCall(http.MethodPost, "/resume", map[string]any{}, http.StatusOK)
				if got := receipt(t, x.remote(http.MethodPost, segmentPath, d, http.StatusOK)); got != want {
					t.Fatalf("restart changed paused receipt: %+v, want %+v", got, want)
				}
				newSession := bindAX(x, axBindBody(x, UUID(), "B", 1))
				checkNoAXJob(x, newSession, "B", 1)
			})
		}
	}
}

func TestOpenDeskCancelWhilePulledReturnsLocked(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	invocation := UUID()
	session := bindAX(x, axBindBody(x, invocation, "A", 1))
	d := axDelivery(x, invocation, 1, "waiting for original proof")
	queued := receipt(t, x.remote(http.MethodPost, segmentPath, d, http.StatusAccepted))
	checkAXJob(t, pullExternalTest(x, session, "A", 1, http.StatusOK), d)
	path := segmentPath + "/" + d.ID
	inProgress := receipt(t, x.remote(http.MethodGet, path, nil, http.StatusOK))
	for _, prior := range []Receipt{queued, inProgress} {
		blocked := x.remote(http.MethodPost, path+"/undo", x.undoReq(prior), http.StatusLocked)
		assertAXLifecycleError(t, blocked, "APPLY_UNKNOWN")
	}
	if got := receipt(t, x.remote(http.MethodGet, path, nil, http.StatusOK)); got != inProgress || got.State != "UNKNOWN" {
		t.Fatalf("locked cancellation altered the original receipt: %+v", got)
	}
	pullExternalTest(x, session, "A", 1, http.StatusLocked)
}

func TestOpenDeskAuthorizeAppendBodyLimit(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	const path = "/external/authorize-append"
	const ordinaryPath = "/external/bind"
	encoded, err := json.Marshal(map[string]string{"beforeText": strings.Repeat(string(rune(1)), 128<<10)})
	if err != nil {
		t.Fatal(err)
	}
	escaped := string(encoded)
	atLimit := escaped + strings.Repeat(" ", 1<<20-len(escaped))
	oversize := atLimit + " "
	localRequest := func(route, token, body string) int {
		r := httptest.NewRequest(http.MethodPost, x.local.URL+route, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		x.s.Local().ServeHTTP(w, r)
		return w.Code
	}
	if got := localRequest(path, x.admin, oversize); got != http.StatusUnauthorized {
		t.Fatalf("authorization checked after body size: HTTP %d", got)
	}
	// A valid body reaches the attempt check, which rejects the missing attempt.
	if got := localRequest(path, x.adapter, escaped); got != http.StatusConflict {
		t.Fatalf("local handler did not reach the attempt check for the escaped prefix: HTTP %d", got)
	}
	if got := localRequest(path, x.adapter, atLimit); got != http.StatusConflict {
		t.Fatalf("local handler did not reach the attempt check at 1 MiB: HTTP %d", got)
	}
	if got := localRequest(path, x.adapter, oversize); got != http.StatusRequestEntityTooLarge {
		t.Fatalf("local handler accepted over 1 MiB: HTTP %d", got)
	}
	if got := localRequest(ordinaryPath, x.adapter, escaped); got != http.StatusRequestEntityTooLarge {
		t.Fatalf("local handler expanded a different route limit: HTTP %d", got)
	}
	for _, tc := range []struct {
		route, body string
		wantOK      bool
	}{
		{path, escaped, true},
		{path, atLimit, true},
		{path, oversize, false},
		{ordinaryPath, escaped, false},
	} {
		r := httptest.NewRequest(http.MethodPost, tc.route, strings.NewReader(tc.body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		var payload struct {
			BeforeText string `json:"beforeText"`
		}
		if ok := read(w, r, &payload, "beforeText"); ok != tc.wantOK || !ok && w.Code != http.StatusRequestEntityTooLarge || ok && len(payload.BeforeText) != 128<<10 {
			t.Errorf("read %s (%d bytes): accepted=%t, status=%d, prefix bytes=%d", tc.route, len(tc.body), ok, w.Code, len(payload.BeforeText))
		}
	}
}

func assertAXLifecycleError(t *testing.T, body []byte, want string) {
	t.Helper()
	problem, _ := object(t, body)["error"].(map[string]any)
	if problem["code"] != want {
		t.Fatalf("error = %s, want %s", body, want)
	}
}
