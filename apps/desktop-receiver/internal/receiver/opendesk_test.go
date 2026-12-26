package receiver

import (
	"context"
	"testing"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

func pairOpenDeskTest(x *rig) {
	x.t.Helper()
	var pending pairingcode.Pending
	active, err := pairingcode.Pair(context.Background(), x.lan.URL, x.device, x.openCode(), x.sender, codePhone, func(p pairingcode.Pending) error {
		pending = p
		return nil
	})
	if err != nil {
		x.t.Fatal(err)
	}
	x.epoch, x.token = active.Epoch, pending.Token
	x.adminCall("POST", "/resume", map[string]any{}, 200)
}

func bindOpenDeskTest(x *rig, document, content string, rev uint64, want int) string {
	x.t.Helper()
	result := object(x.t, externalCall(x, "/external/bind", map[string]any{
		"epoch": x.epoch, "documentId": document, "hash": Hash(content), "length": len(content), "revision": rev, "allowUndo": false,
	}, want))
	session, _ := result["session"].(string)
	if want == 200 && !uuidRE.MatchString(session) {
		x.t.Fatal("missing lease session")
	}
	return session
}

func openDeskAck(d Delivery, session string, job map[string]any, after string, rev uint64) map[string]any {
	return map[string]any{
		"session": session, "attemptId": job["attemptId"], "deliveryId": d.ID, "epoch": d.Epoch,
		"state": "APPLIED", "hash": Hash(after), "length": len(after), "revision": rev,
	}
}

func assertOpenDeskJob(t *testing.T, job map[string]any, d Delivery, recovering bool) {
	t.Helper()
	got, _ := job["delivery"].(map[string]any)
	attempt, _ := job["attemptId"].(string)
	if got["deliveryId"] != d.ID || got["pairingEpoch"] != d.Epoch || got["payload"] != d.Payload || got["payloadHash"] != d.Hash ||
		!uuidRE.MatchString(attempt) || job["operation"] != "append" {
		t.Fatalf("unexpected job: %+v", job)
	}
	if flag, hasFlag := job["recoverOnly"]; hasFlag != recovering || recovering && flag != true {
		t.Fatalf("unexpected recovery flag: %+v", job)
	}
}

func TestOpenDeskPairingPinsNewAndAcceptedDeliveries(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	pairOpenDeskTest(x)
	n, body, err := call(x.local.Client(), "GET", x.local.URL+"/external/state", x.adapter, "", nil)
	if err != nil || n != 200 {
		t.Fatalf("adapter state: %d %v", n, err)
	}
	peers := object(t, body)["peers"].([]any)
	if len(peers) != 1 {
		t.Fatalf("unexpected peer count: %d", len(peers))
	}
	peer := peers[0].(map[string]any)
	if peer["senderId"] != x.sender || peer["name"] != codePhone || peer["epoch"] != x.epoch {
		t.Fatal("adapter peer differs from authenticated pairing")
	}
	if n, _, err = call(x.local.Client(), "POST", x.local.URL+"/pause", x.adapter, "", map[string]any{}); err != nil || n != 401 {
		t.Fatalf("adapter reached management: %d %v", n, err)
	}
	if n, _, err = call(x.local.Client(), "GET", x.local.URL+"/external/state", x.admin, "", nil); err != nil || n != 401 {
		t.Fatalf("management token reached adapter routes: %d %v", n, err)
	}
	if n, _, err = call(x.lan.Client(), "GET", x.lan.URL+"/external/state", x.adapter, "", nil); err != nil || n != 404 {
		t.Fatalf("adapter reached LAN: %d %v", n, err)
	}

	doc, other := UUID(), UUID()
	prefix := "已有 🕊\n"
	d := x.delivery(1, "# 标题\n\n- **bold**\r\n")
	response := object(t, x.remote("POST", segmentPath, d, 503))
	if response["error"].(map[string]any)["code"] != "NOT_READY" {
		t.Fatal(response)
	}
	externalCall(x, "/external/bind", map[string]any{
		"epoch": x.epoch, "documentId": doc, "hash": Hash(prefix), "length": len(prefix), "revision": 8, "allowUndo": true,
	}, 409)
	session := bindOpenDeskTest(x, doc, prefix, 8, 200)
	health := object(t, x.remote("GET", "/v1/health", nil, 200))
	target := health["target"].(map[string]any)
	if health["applyReady"] != true || health["targetBindingId"] != nil || target["kind"] != "opendesk-panel" || target["label"] != "OpenDesk · 面板文稿" || target["id"] != doc {
		t.Fatal(health)
	}
	first := receipt(t, x.remote("POST", segmentPath, d, 202))
	externalCall(x, "/external/unbind", map[string]any{"session": session}, 200)
	newID := x.delivery(2, d.Payload)
	x.remote("POST", segmentPath, newID, 503)
	bindOpenDeskTest(x, other, prefix, 8, 409)
	if got := receipt(t, x.remote("POST", segmentPath, d, 200)); got != first || got.State != "RECEIVED" || got.CopyOnly {
		t.Fatalf("unbind changed receipt: %+v", got)
	}

	oldToken := x.adapter
	x.adapter = Secret(32)
	x.restart()
	if n, _, err = call(x.local.Client(), "GET", x.local.URL+"/external/state", oldToken, "", nil); err != nil || n != 401 {
		t.Fatalf("old adapter token survived restart: %d %v", n, err)
	}
	if got := receipt(t, x.remote("GET", segmentPath+"/"+d.ID, nil, 200)); got != first {
		t.Fatalf("restart changed pending receipt: %+v", got)
	}
	x.adminCall("POST", "/resume", map[string]any{}, 200)
	bindOpenDeskTest(x, other, prefix, 8, 409)
	session = bindOpenDeskTest(x, doc, prefix, 8, 200)
	job := pullExternalTest(x, session, prefix, 8, 200)
	assertOpenDeskJob(t, job, d, false)
	after := prefix + d.Payload
	ack := openDeskAck(d, session, job, after, 9)
	ack["length"] = len([]rune(after))
	externalCall(x, "/external/ack", ack, 409)
	ack["length"], ack["revision"] = len(after), 10
	externalCall(x, "/external/ack", ack, 409)
	ack["revision"] = 9
	proved := receipt(t, externalCall(x, "/external/ack", ack, 200))
	wantAnchor := Anchor{Document: doc, Generation: 1, Revision: 9, Start: len(prefix), End: len(after), Unit: "utf8_bytes", Hash: d.Hash, Target: openDeskTarget}
	if proved.State != "APPLIED" || proved.Apply != "PROVED" || proved.ReceiptID != first.ReceiptID || proved.Anchor == nil || *proved.Anchor != wantAnchor {
		t.Fatalf("wrong OpenDesk proof: %+v", proved)
	}
	x.remote("POST", segmentPath+"/"+d.ID+"/undo", x.undoReq(proved), 409)
	x.remote("POST", segmentPath, newID, 202)
	job = pullExternalTest(x, session, after, 9, 200)
	assertOpenDeskJob(t, job, newID, false)
	externalCall(x, "/external/ack", openDeskAck(newID, session, job, after+newID.Payload, 10), 200)
	if got := pullExternalTest(x, session, after+newID.Payload, 10, 200); got["delivery"] != nil {
		t.Fatalf("applied append was replayed: %+v", got)
	}
	oldEpoch := x.epoch
	x.adminCall("POST", "/revoke", map[string]any{"epoch": oldEpoch}, 200)
	x.remote("POST", segmentPath, x.delivery(3, "revoked"), 403)
	pairOpenDeskTest(x)
	if x.epoch == oldEpoch {
		t.Fatal("re-pair reused the old epoch")
	}
	session = bindOpenDeskTest(x, other, "", 1, 200)
	if got := pullExternalTest(x, session, "", 1, 200); got["delivery"] != nil {
		t.Fatalf("deliveries crossed pairing epochs: %+v", got)
	}
}

func TestOpenDeskReconcilesOnlyOriginalAttempt(t *testing.T) {
	for _, scenario := range []struct {
		name      string
		bindAfter bool
		proved    bool
	}{
		{name: "before without proof"},
		{name: "before with proof", proved: true},
		{name: "after with proof", bindAfter: true, proved: true},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			x := newRigWithAdapter(t, false, true)
			pairOpenDeskTest(x)
			doc, before := UUID(), "# 前言 📱\n"
			d := x.delivery(1, "正文\n第二行\n")
			after := before + d.Payload
			originalSession := bindOpenDeskTest(x, doc, before, 3, 200)
			first := receipt(t, x.remote("POST", segmentPath, d, 202))
			originalJob := pullExternalTest(x, originalSession, before, 3, 200)
			assertOpenDeskJob(t, originalJob, d, false)
			x.restart()
			x.adminCall("POST", "/resume", map[string]any{}, 200)
			if got := receipt(t, x.remote("POST", segmentPath, d, 200)); got.State != "UNKNOWN" || got.ReceiptID != first.ReceiptID {
				t.Fatalf("unexpected receipt after losing the append response: %+v", got)
			}
			bindOpenDeskTest(x, UUID(), after, 4, 409)
			bindOpenDeskTest(x, doc, "wrong before state", 3, 423)
			anchor, rev := before, uint64(3)
			if scenario.bindAfter {
				anchor, rev = after, 4
			}
			session := bindOpenDeskTest(x, doc, anchor, rev, 200)
			newID := x.delivery(2, "later delivery")
			x.remote("POST", segmentPath, newID, 503)
			externalCall(x, "/external/ack", openDeskAck(d, originalSession, originalJob, after, 4), 409)
			externalCall(x, "/external/ack", openDeskAck(d, session, originalJob, after, 4), 409)
			job := pullExternalTest(x, session, anchor, rev, 200)
			assertOpenDeskJob(t, job, d, true)
			if job["attemptId"] != originalJob["attemptId"] {
				t.Fatal("recovery changed original attempt ID")
			}
			assertOpenDeskJob(t, pullExternalTest(x, session, anchor, rev, 200), d, true)
			ack := openDeskAck(d, session, job, after, 4)
			if !scenario.proved {
				ack["state"], ack["hash"], ack["length"], ack["revision"] = "NOT_APPLIED", "", 0, 0
				externalCall(x, "/external/ack", ack, 409)
				ack["state"] = "UNKNOWN"
				got := receipt(t, externalCall(x, "/external/ack", ack, 200))
				if got.State != "UNKNOWN" || got.Apply != "UNCERTAIN" || got.Anchor != nil {
					t.Fatalf("unproved recovery changed receipt: %+v", got)
				}
				x.remote("POST", segmentPath, newID, 503)
				return
			}
			if scenario.bindAfter {
				ack["hash"] = Hash("wrong after state")
				externalCall(x, "/external/ack", ack, 409)
				ack["hash"] = Hash(after)
			}
			proved := receipt(t, externalCall(x, "/external/ack", ack, 200))
			x.restart()
			for _, reader := range []func() []byte{
				func() []byte { return x.remote("GET", segmentPath+"/"+d.ID, nil, 200) },
				func() []byte { return x.remote("POST", segmentPath, d, 200) },
				func() []byte { return externalCall(x, "/external/ack", ack, 200) },
			} {
				got := receipt(t, reader())
				if got.State != "APPLIED" || got.Apply != "PROVED" || got.ReceiptID != first.ReceiptID || got.Revision != proved.Revision ||
					got.Anchor == nil || got.Anchor.Document != doc || got.Anchor.End != len(after) {
					t.Fatalf("proof did not survive restart: %+v", got)
				}
			}
			x.adminCall("POST", "/resume", map[string]any{}, 200)
			session = bindOpenDeskTest(x, doc, after, 4, 200)
			if got := pullExternalTest(x, session, after, 4, 200); got["delivery"] != nil {
				t.Fatalf("reconciled attempt was offered again: %+v", got)
			}
			x.remote("POST", segmentPath, newID, 202)
		})
	}
}

func TestOpenDeskLeaseLossAndModeChangeKeepDocumentPin(t *testing.T) {
	x := newRigWithAdapter(t, true, true)
	pairOpenDeskTest(x)
	doc := UUID()
	session := bindOpenDeskTest(x, doc, "", 1, 200)
	pullExternalTest(x, session, "target edited", 2, 409)
	d := x.delivery(1, "first append")
	x.remote("POST", segmentPath, d, 503)
	session = bindOpenDeskTest(x, doc, "target edited", 2, 200)
	x.remote("POST", segmentPath, d, 202)
	x.s.mu.Lock()
	x.s.external.Until = time.Now().Add(-time.Second)
	x.s.mu.Unlock()
	pullExternalTest(x, session, "target edited", 2, 409)
	next := x.delivery(2, "next append")
	x.remote("POST", segmentPath, next, 503)
	x.openDesk = false
	x.restart()
	x.adminCall("POST", "/resume", map[string]any{}, 200)
	bindOpenDeskTest(x, UUID(), "", 1, 409)
	x.adminCall("POST", "/bind", map[string]any{"epoch": x.epoch, "revision": 1}, 409)
	x.remote("POST", segmentPath, next, 503)
	if got := receipt(t, x.remote("POST", segmentPath, d, 200)); got.State != "RECEIVED" {
		t.Fatalf("existing delivery was redirected: %+v", got)
	}
}
