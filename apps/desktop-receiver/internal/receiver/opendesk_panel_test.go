package receiver

import (
	"context"
	"net/http"
	"reflect"
	"regexp"
	"testing"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

func getPanelState(x *rig) map[string]any {
	x.t.Helper()
	status, body, err := call(x.local.Client(), "GET", x.local.URL+"/external/state", x.adapter, "", nil)
	if err != nil || status != http.StatusOK {
		x.t.Fatalf("panel state: %d %v %s", status, err, body)
	}
	return object(x.t, body)
}

func TestOpenDeskPanelAdminContract(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	state := getPanelState(x)
	if state["name"] != "test receiver" || state["endpoint"] != "https://test" || state["paused"] != false ||
		state["availability"] != "WAITING_FOR_PAIRING" || state["codeState"] != "" || state["pairingCode"] != "" ||
		state["codeExpiresAt"] != "" || state["pairedName"] != "" || state["lastWrite"] != nil ||
		!reflect.DeepEqual(state["peers"], []any{}) {
		t.Fatalf("unexpected initial state: %+v", state)
	}
	post := func(path string, body any) map[string]any {
		t.Helper()
		got := object(t, externalCall(x, "/external/"+path, body, http.StatusOK))
		if state := getPanelState(x); !reflect.DeepEqual(got, state) {
			t.Fatalf("%s response differs from GET state: %+v / %+v", path, got, state)
		}
		return got
	}
	first := post("pairing-code", nil)
	second := post("pairing-code", map[string]any{})
	code, _ := second["pairingCode"].(string)
	if valid, _ := regexp.MatchString("^[0-9]{6}$", code); !valid || first["pairingCode"] == code || second["codeState"] != "OPEN" {
		t.Fatalf("unexpected replacement code state: %+v", second)
	}
	if expires, err := time.Parse(time.RFC3339, second["codeExpiresAt"].(string)); err != nil || !expires.After(time.Now()) {
		t.Fatalf("unexpected code expiration: %v %v", expires, err)
	}
	if cancelled := post("cancel-code", nil); cancelled["pairingCode"] != "" || cancelled["codeState"] != "CANCELLED" {
		t.Fatal(cancelled)
	}
	post("pairing-code", nil)
	x.s.mu.Lock()
	x.s.pairingCode.expires = time.Now().Add(-time.Second)
	x.s.mu.Unlock()
	if expired := getPanelState(x); expired["pairingCode"] != "" || expired["codeState"] != "EXPIRED" {
		t.Fatal(expired)
	}
	post("pause", nil)
	for _, name := range []string{"Phone A", "Phone B"} {
		code := post("pairing-code", nil)["pairingCode"].(string)
		active, err := pairingcode.Pair(context.Background(), x.lan.URL, x.device, code, UUID(), name, func(p pairingcode.Pending) error {
			x.token = p.Token
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
		x.epoch = active.Epoch
		if paired := getPanelState(x); paired["paused"] != true || paired["codeState"] != "ACTIVE" ||
			paired["pairingCode"] != "" || paired["pairedName"] != name {
			t.Fatal(paired)
		}
	}
	if state = getPanelState(x); len(state["peers"].([]any)) != 2 {
		t.Fatal(state)
	}
	externalCall(x, "/external/revoke", map[string]any{"epoch": "bad"}, http.StatusBadRequest)
	state = post("revoke", map[string]any{"epoch": x.epoch})
	if peers := state["peers"].([]any); len(peers) != 1 || peers[0].(map[string]any)["name"] != "Phone A" || state["pairedName"] != "" {
		t.Fatal(state)
	}
	x.remote("GET", "/v1/health", nil, http.StatusForbidden)
}

func TestOpenDeskPanelAdminScope(t *testing.T) {
	panel := newRigWithAdapter(t, false, true)
	status, _, err := call(panel.local.Client(), "GET", panel.local.URL+"/external/state", panel.admin, "", nil)
	if err != nil || status != http.StatusUnauthorized {
		t.Fatalf("admin bearer reached panel state: %d %v", status, err)
	}
	status, _, err = call(panel.local.Client(), "GET", panel.local.URL+"/manage/state", panel.adapter, "", nil)
	if err != nil || status != http.StatusUnauthorized {
		t.Fatalf("panel bearer reached generic admin: %d %v", status, err)
	}
	status, _, err = call(panel.lan.Client(), "GET", panel.lan.URL+"/external/state", panel.adapter, "", nil)
	if err != nil || status != http.StatusNotFound {
		t.Fatalf("LAN exposed panel state: %d %v", status, err)
	}
	for _, ax := range []bool{false, true} {
		other := newRigWithAdapterModes(t, false, false, ax)
		for _, path := range []string{"pairing-code", "cancel-code", "pause", "resume", "revoke"} {
			externalCall(other, "/external/"+path, nil, http.StatusNotFound)
		}
	}
}

func TestOpenDeskPanelPauseSettlesBegunProofWithoutReplayingQueue(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	pairOpenDeskTest(x)
	doc, before := UUID(), "已有 🌱\n"
	session := bindOpenDeskTest(x, doc, before, 1, http.StatusOK)
	started, queued := x.delivery(1, "# 开始 ✅\n"), x.delivery(2, "尚未交给适配器")
	x.remote("POST", segmentPath, started, http.StatusAccepted)
	accepted := receipt(t, x.remote("POST", segmentPath, queued, http.StatusAccepted))
	job := pullExternalTest(x, session, before, 1, http.StatusOK)
	assertOpenDeskJob(t, job, started, false)
	if state := object(t, externalCall(x, "/external/pause", nil, http.StatusOK)); state["paused"] != true ||
		state["availability"] != "PAUSED" || state["lastWrite"] != nil {
		t.Fatal(state)
	}
	pullExternalTest(x, session, before, 1, http.StatusConflict)
	newDelivery := x.delivery(3, "暂停期间拒绝")
	x.remote("POST", segmentPath, newDelivery, http.StatusServiceUnavailable)
	after, ackedAfter := before+started.Payload, time.Now()
	ack := openDeskAck(started, session, job, after, 2)
	proved := receipt(t, externalCall(x, "/external/ack", ack, http.StatusOK))
	if proved.State != "APPLIED" || proved.Apply != "PROVED" || proved.Anchor == nil ||
		proved.Anchor.Start != len(before) || proved.Anchor.End != len(after) {
		t.Fatalf("unexpected proved receipt: %+v", proved)
	}
	last := getPanelState(x)["lastWrite"].(map[string]any)
	writtenAt, err := time.Parse(time.RFC3339Nano, last["writtenAt"].(string))
	if err != nil || writtenAt.Before(ackedAfter) || writtenAt.After(time.Now()) ||
		last["deliveryId"] != started.ID || last["pairingEpoch"] != started.Epoch {
		t.Fatalf("unexpected last write: %+v (%v)", last, err)
	}
	externalCall(x, "/external/ack", ack, http.StatusOK)
	if duplicate := getPanelState(x)["lastWrite"]; !reflect.DeepEqual(duplicate, last) {
		t.Fatalf("duplicate acknowledgement changed last write: %+v", duplicate)
	}
	x.restart()
	if state := getPanelState(x); state["paused"] != true || !reflect.DeepEqual(state["lastWrite"], last) {
		t.Fatalf("pause or last write lost on restart: %+v", state)
	}
	blocked := receipt(t, x.remote("GET", segmentPath+"/"+queued.ID, nil, http.StatusOK))
	if blocked.State != "NOT_APPLIED" || blocked.Apply != "REJECTED" || blocked.ReceiptID != accepted.ReceiptID || blocked.Revision != accepted.Revision+1 {
		t.Fatalf("queued receipt was not durably rejected: %+v", blocked)
	}
	externalCall(x, "/external/resume", nil, http.StatusOK)
	session = bindOpenDeskTest(x, doc, after, 2, http.StatusOK)
	if retried := receipt(t, x.remote("POST", segmentPath, queued, http.StatusOK)); retried != blocked {
		t.Fatalf("retry changed the terminal receipt: %+v", retried)
	}
	if idle := pullExternalTest(x, session, after, 2, http.StatusOK); idle["delivery"] != nil {
		t.Fatalf("unexpected replay after resume: %+v", idle)
	}
	x.remote("POST", segmentPath, newDelivery, http.StatusAccepted)
	assertOpenDeskJob(t, pullExternalTest(x, session, after, 2, http.StatusOK), newDelivery, false)
	x.restart()
	if state := getPanelState(x); state["paused"] != false {
		t.Fatalf("resume lost on restart: %+v", state)
	}
}
