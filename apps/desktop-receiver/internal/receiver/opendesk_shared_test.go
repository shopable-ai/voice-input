package receiver

import (
	"context"
	"reflect"
	"testing"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

type panelPhone struct {
	sender, epoch, token string
}

func pairPanelPhone(x *rig, name string) panelPhone {
	x.t.Helper()
	phone := panelPhone{sender: UUID()}
	issued := object(x.t, externalCall(x, "/external/pairing-code", nil, 200))
	active, err := pairingcode.Pair(context.Background(), x.lan.URL, x.device, issued["pairingCode"].(string), phone.sender, name, func(p pairingcode.Pending) error {
		phone.token = p.Token
		return nil
	})
	if err != nil {
		x.t.Fatal(err)
	}
	phone.epoch = active.Epoch
	return phone
}

func (p panelPhone) remote(x *rig, method, path string, body any, want int) []byte {
	x.t.Helper()
	status, reply, err := call(x.lan.Client(), method, x.lan.URL+path, p.token, p.epoch, body)
	if err != nil || status != want {
		x.t.Fatalf("%s %s for epoch %s: %d want %d %s (%v)", method, path, p.epoch, status, want, reply, err)
	}
	return reply
}

func (p panelPhone) delivery(x *rig, seq uint64, payload string) Delivery {
	delivery := x.delivery(seq, payload)
	delivery.Sender, delivery.Epoch = p.sender, p.epoch
	return delivery
}

func panelBindBody(epoch, doc, content string, revision uint64) map[string]any {
	return map[string]any{"epoch": epoch, "documentId": doc, "hash": Hash(content), "length": len(content), "revision": revision, "allowUndo": false}
}

func bindSharedPanel(x *rig, doc, content string, revision uint64) string {
	x.t.Helper()
	bound := object(x.t, externalCall(x, "/external/bind", panelBindBody("", doc, content, revision), 200))
	session, _ := bound["session"].(string)
	if !uuidRE.MatchString(session) {
		x.t.Fatalf("missing shared session: %+v", bound)
	}
	return session
}

func assertPanelHealth(x *rig, phone panelPhone, doc string, ready bool) {
	x.t.Helper()
	health := object(x.t, phone.remote(x, "GET", "/v1/health", nil, 200))
	target, _ := health["target"].(map[string]any)
	if health["applyReady"] != ready || target["id"] != doc || target["kind"] != openDeskTarget {
		x.t.Fatalf("unexpected health for epoch %s: %+v", phone.epoch, health)
	}
}

func pullSharedPanelConcurrently(x *rig, session, content string, revision uint64) map[string]any {
	x.t.Helper()
	body := map[string]any{"session": session, "hash": Hash(content), "length": len(content), "revision": revision}
	type result struct {
		status int
		body   []byte
		err    error
	}
	results := make(chan result, 2)
	for range 2 {
		go func() {
			status, reply, err := call(x.local.Client(), "POST", x.local.URL+"/external/pull", x.adapter, "", body)
			results <- result{status, reply, err}
		}()
	}
	var job map[string]any
	locked := 0
	for range 2 {
		r := <-results
		if r.err != nil {
			x.t.Fatal(r.err)
		}
		switch r.status {
		case 200:
			job = object(x.t, r.body)
		case 423:
			locked++
		default:
			x.t.Fatalf("unexpected concurrent pull status %d: %s", r.status, r.body)
		}
	}
	if locked != 1 || job == nil {
		x.t.Fatalf("want one handout and one locked response, got %+v and %d locks", job, locked)
	}
	return job
}

func TestOpenDeskSharedPanelOrdersAndSettlesByEpoch(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	a := pairPanelPhone(x, "Phone A")
	doc, prefix := UUID(), "已有 🌱\n"
	session := bindSharedPanel(x, doc, prefix, 3)
	b := pairPanelPhone(x, "Phone B")
	for _, phone := range []panelPhone{a, b} {
		assertPanelHealth(x, phone, doc, true)
	}
	first, second, third := a.delivery(x, 11, "# 中文 and English 🎙️\n"), b.delivery(x, 1, "- **同文**\n"), a.delivery(x, 12, "- **同文**\n")
	second.ID = first.ID
	deliveries := []struct {
		phone    panelPhone
		delivery Delivery
	}{{a, first}, {b, second}, {a, third}}
	accepted := make([]Receipt, len(deliveries))
	for i, item := range deliveries {
		accepted[i] = receipt(t, item.phone.remote(x, "POST", segmentPath, item.delivery, 202))
	}
	if got := receipt(t, b.remote(x, "POST", segmentPath, second, 200)); got != accepted[1] || got.ReceiptID == accepted[0].ReceiptID {
		t.Fatalf("retry lost epoch identity: %+v", got)
	}
	content, revision := prefix, uint64(3)
	var firstAck map[string]any
	for i, item := range deliveries {
		d := item.delivery
		var job map[string]any
		if i == 0 {
			job = pullSharedPanelConcurrently(x, session, content, revision)
		} else {
			job = pullExternalTest(x, session, content, revision, 200)
		}
		assertOpenDeskJob(t, job, d, false)
		// A second poll may see the post-append anchor before the handout is acknowledged.
		pullExternalTest(x, session, content+d.Payload, revision+1, 423)
		ack := openDeskAck(d, session, job, content+d.Payload, revision+1)
		if i == 0 {
			ack["epoch"] = b.epoch
			externalCall(x, "/external/ack", ack, 409)
			ack["epoch"] = a.epoch
			firstAck = ack
		} else if i == 1 {
			externalCall(x, "/external/ack", firstAck, 200)
			pullExternalTest(x, session, content, revision, 423)
		}
		proved := receipt(t, externalCall(x, "/external/ack", ack, 200))
		anchor := Anchor{Document: doc, Generation: 1, Revision: revision + 1, Start: len(content), End: len(content) + len(d.Payload), Unit: "utf8_bytes", Hash: d.Hash, Target: openDeskTarget}
		if proved.State != "APPLIED" || proved.Apply != "PROVED" || proved.ReceiptID != accepted[i].ReceiptID || proved.Epoch != item.phone.epoch || proved.Anchor == nil || *proved.Anchor != anchor {
			t.Fatalf("wrong proved receipt: %+v", proved)
		}
		if got := receipt(t, item.phone.remote(x, "GET", segmentPath+"/"+d.ID, nil, 200)); !reflect.DeepEqual(got, proved) {
			t.Fatalf("query changed proved receipt: %+v", got)
		}
		content += d.Payload
		revision++
	}
	if job := pullExternalTest(x, session, content, revision, 200); job["delivery"] != nil {
		t.Fatalf("unexpected replay: %+v", job)
	}
}

func TestOpenDeskSharedPanelRevokesOnlyOneEpochAndSettlesInFlight(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	a, b := pairPanelPhone(x, "Phone A"), pairPanelPhone(x, "Phone B")
	doc, before := UUID(), "prefix\n"
	session := bindSharedPanel(x, doc, before, 1)
	inFlight, revoked, waiting := a.delivery(x, 1, "apply A\n"), a.delivery(x, 2, "reject A\n"), b.delivery(x, 1, "apply B ✅\n")
	a.remote(x, "POST", segmentPath, inFlight, 202)
	aAccepted := receipt(t, a.remote(x, "POST", segmentPath, revoked, 202))
	b.remote(x, "POST", segmentPath, waiting, 202)
	job := pullExternalTest(x, session, before, 1, 200)
	assertOpenDeskJob(t, job, inFlight, false)
	externalCall(x, "/external/revoke", map[string]any{"epoch": a.epoch}, 200)
	a.remote(x, "GET", segmentPath+"/"+inFlight.ID, nil, 403)
	pullExternalTest(x, session, before, 1, 423)
	after := before + inFlight.Payload
	ack := openDeskAck(inFlight, session, job, after, 2)
	proved := receipt(t, externalCall(x, "/external/ack", ack, 200))
	if proved.State != "APPLIED" || proved.Epoch != a.epoch {
		t.Fatalf("revoked epoch could not settle: %+v", proved)
	}
	assertPanelHealth(x, b, doc, true)
	job = pullExternalTest(x, session, after, 2, 200)
	assertOpenDeskJob(t, job, waiting, false)
	externalCall(x, "/external/ack", openDeskAck(waiting, session, job, after+waiting.Payload, 3), 200)
	if idle := pullExternalTest(x, session, after+waiting.Payload, 3, 200); idle["delivery"] != nil {
		t.Fatalf("revoked work was replayed: %+v", idle)
	}
	x.restart()
	x.s.mu.Lock()
	blocked := x.s.st.Entries[a.epoch+"/"+revoked.ID].Receipt
	x.s.mu.Unlock()
	if blocked.State != "NOT_APPLIED" || blocked.Apply != "REJECTED" || blocked.ReceiptID != aAccepted.ReceiptID {
		t.Fatalf("revoked queue was not durably dropped: %+v", blocked)
	}
}

func TestOpenDeskSharedPanelPauseDropsBothQueues(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	a, b := pairPanelPhone(x, "Phone A"), pairPanelPhone(x, "Phone B")
	doc, before := UUID(), "已有 📱\n"
	session := bindSharedPanel(x, doc, before, 1)
	inFlight, aWaiting, bWaiting := b.delivery(x, 1, "started B\n"), a.delivery(x, 1, "queued A\n"), b.delivery(x, 2, "queued B\n")
	b.remote(x, "POST", segmentPath, inFlight, 202)
	a.remote(x, "POST", segmentPath, aWaiting, 202)
	b.remote(x, "POST", segmentPath, bWaiting, 202)
	job := pullExternalTest(x, session, before, 1, 200)
	assertOpenDeskJob(t, job, inFlight, false)
	externalCall(x, "/external/pause", nil, 200)
	pullExternalTest(x, session, before, 1, 409)
	newDelivery := a.delivery(x, 2, "retry after resume")
	a.remote(x, "POST", segmentPath, newDelivery, 503)
	after := before + inFlight.Payload
	ack := openDeskAck(inFlight, session, job, after, 2)
	if got := receipt(t, externalCall(x, "/external/ack", ack, 200)); got.State != "APPLIED" || got.Epoch != b.epoch {
		t.Fatalf("paused lease lost handed-out append: %+v", got)
	}
	x.restart()
	if state := getPanelState(x); state["paused"] != true {
		t.Fatal(state)
	}
	externalCall(x, "/external/resume", nil, 200)
	session = bindSharedPanel(x, doc, after, 2)
	for _, item := range []struct {
		phone    panelPhone
		delivery Delivery
	}{{a, aWaiting}, {b, bWaiting}} {
		found := receipt(t, item.phone.remote(x, "GET", segmentPath+"/"+item.delivery.ID, nil, 200))
		retry := receipt(t, item.phone.remote(x, "POST", segmentPath, item.delivery, 200))
		if found.State != "NOT_APPLIED" || found.Apply != "REJECTED" || retry != found {
			t.Fatalf("paused queue became eligible: %+v / %+v", found, retry)
		}
	}
	if idle := pullExternalTest(x, session, after, 2, 200); idle["delivery"] != nil {
		t.Fatalf("resume replayed a queued write: %+v", idle)
	}
	a.remote(x, "POST", segmentPath, newDelivery, 202)
	assertOpenDeskJob(t, pullExternalTest(x, session, after, 2, 200), newDelivery, false)
}

func TestOpenDeskSharedPanelRecoversOriginalEpochAfterRestart(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	a, b := pairPanelPhone(x, "Phone A"), pairPanelPhone(x, "Phone B")
	doc, before := UUID(), "# 前文 🌱\n"
	session := bindSharedPanel(x, doc, before, 1)
	aDelivery, bDelivery := a.delivery(x, 1, "A applied before reply disappeared\n"), b.delivery(x, 1, "B queued\n")
	bDelivery.ID = aDelivery.ID
	accepted := receipt(t, a.remote(x, "POST", segmentPath, aDelivery, 202))
	b.remote(x, "POST", segmentPath, bDelivery, 202)
	job := pullExternalTest(x, session, before, 1, 200)
	assertOpenDeskJob(t, job, aDelivery, false)
	externalCall(x, "/external/revoke", map[string]any{"epoch": a.epoch}, 200)
	staleAck := openDeskAck(aDelivery, session, job, before+aDelivery.Payload, 2)
	x.restart()
	assertPanelHealth(x, b, doc, false)
	a.remote(x, "GET", segmentPath+"/"+aDelivery.ID, nil, 403)
	if got := receipt(t, b.remote(x, "GET", segmentPath+"/"+bDelivery.ID, nil, 200)); got.State != "RECEIVED" || got.Epoch != b.epoch {
		t.Fatalf("B observed A's receipt: %+v", got)
	}
	externalCall(x, "/external/ack", staleAck, 409)
	externalCall(x, "/external/bind", panelBindBody("", doc, "wrong before hash", 1), 423)
	after := before + aDelivery.Payload
	externalCall(x, "/external/bind", panelBindBody(b.epoch, doc, after, 2), 423)
	session = bindSharedPanel(x, doc, after, 2)
	if state := getPanelState(x); state["availability"] != "UNAVAILABLE" || state["unavailableReason"] != "APPLY_UNKNOWN" {
		t.Fatal(state)
	}
	assertPanelHealth(x, b, doc, false)
	ack := openDeskAck(aDelivery, session, job, after, 2)
	externalCall(x, "/external/ack", ack, 409)
	recovered := pullExternalTest(x, session, after, 2, 200)
	assertOpenDeskJob(t, recovered, aDelivery, true)
	if recovered["attemptId"] != job["attemptId"] {
		t.Fatal("read-only recovery returned a new attempt")
	}
	ack["epoch"] = b.epoch
	externalCall(x, "/external/ack", ack, 409)
	ack["epoch"] = a.epoch
	proved := receipt(t, externalCall(x, "/external/ack", ack, 200))
	if proved.State != "APPLIED" || proved.Apply != "PROVED" || proved.Epoch != a.epoch || proved.ReceiptID != accepted.ReceiptID {
		t.Fatalf("original epoch could not be recovered: %+v", proved)
	}
	if retry := receipt(t, externalCall(x, "/external/ack", ack, 200)); !reflect.DeepEqual(retry, proved) {
		t.Fatalf("lost recovery ACK response was not idempotent: %+v", retry)
	}
	job = pullExternalTest(x, session, after, 2, 200)
	assertOpenDeskJob(t, job, bDelivery, false)
	afterB := after + bDelivery.Payload
	externalCall(x, "/external/ack", openDeskAck(bDelivery, session, job, afterB, 3), 200)
	if idle := pullExternalTest(x, session, afterB, 3, 200); idle["delivery"] != nil {
		t.Fatalf("recovery caused a second append: %+v", idle)
	}
}

func TestOpenDeskSharedPanelRefusesAmbiguousRecovery(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	a, b := pairPanelPhone(x, "Phone A"), pairPanelPhone(x, "Phone B")
	doc := UUID()
	session := bindSharedPanel(x, doc, "", 1)
	for _, phone := range []panelPhone{a, b} {
		d := phone.delivery(x, 1, "ambiguous proof")
		phone.remote(x, "POST", segmentPath, d, 202)
	}
	// Model a conflicting stored ledger. The live lease itself cannot hand out two jobs.
	x.s.mu.Lock()
	next := clone(x.s.st)
	for key, entry := range next.Entries {
		entry.Receipt.State, entry.Receipt.Apply = "UNKNOWN", "UNCERTAIN"
		entry.ExternalIntent = &externalIntent{Session: session, Attempt: UUID(), Kind: "append", Document: doc, BeforeHash: Hash(""), BeforeRevision: 1}
		next.Entries[key] = entry
	}
	saved := x.s.commit(next)
	x.s.mu.Unlock()
	if !saved {
		t.Fatal("could not write recovery fixture")
	}
	x.restart()
	response := object(t, externalCall(x, "/external/bind", panelBindBody("", doc, "", 1), 423))
	if response["error"].(map[string]any)["code"] != "APPLY_UNKNOWN" {
		t.Fatal(response)
	}
}

func TestOpenDeskSharedPanelPreservesExistingDocumentPinsAndModeScope(t *testing.T) {
	x := newRigWithAdapter(t, false, true)
	a, b := pairPanelPhone(x, "Phone A"), pairPanelPhone(x, "Phone B")
	oldDoc, panel := UUID(), UUID()
	legacy := object(t, externalCall(x, "/external/bind", panelBindBody(a.epoch, oldDoc, "", 1), 200))["session"]
	assertPanelHealth(x, a, oldDoc, true)
	b.remote(x, "POST", segmentPath, b.delivery(x, 1, "not bound yet"), 503)
	externalCall(x, "/external/unbind", map[string]any{"session": legacy}, 200)
	missingEpoch := panelBindBody("", panel, "", 1)
	delete(missingEpoch, "epoch")
	externalCall(x, "/external/bind", missingEpoch, 409)
	bindSharedPanel(x, panel, "", 1)
	assertPanelHealth(x, a, oldDoc, false)
	assertPanelHealth(x, b, panel, true)
	a.remote(x, "POST", segmentPath, a.delivery(x, 1, "existing pin remains"), 503)
	b.remote(x, "POST", segmentPath, b.delivery(x, 1, "eligible peer"), 202)
	for _, ax := range []bool{true, false} {
		other := newRigWithAdapterModes(t, false, false, ax)
		pairOpenDeskTest(other)
		body := panelBindBody("", UUID(), "", 1)
		if ax {
			body["targetLabel"] = "TextEdit"
		}
		externalCall(other, "/external/bind", body, 409)
	}
}
