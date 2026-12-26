package receiver

import (
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"
)

const axTestLabel = "TextEdit · 无标题（验收）"

func newOpenDeskExternalRig(t *testing.T) *rig {
	t.Helper()
	x := newRigWithAdapterModes(t, false, false, true)
	pairOpenDeskTest(x)
	return x
}

func axBindBody(x *rig, id, content string, revision uint64) map[string]any {
	return map[string]any{
		"epoch": x.epoch, "documentId": id, "targetLabel": axTestLabel,
		"hash": Hash(content), "length": len(content), "revision": revision,
	}
}

func bindAX(x *rig, body map[string]any) string {
	x.t.Helper()
	got := object(x.t, externalCall(x, "/external/bind", body, 200))
	session, _ := got["session"].(string)
	if !uuidRE.MatchString(session) {
		x.t.Fatalf("missing AX lease: %+v", got)
	}
	return session
}

func axDelivery(x *rig, id string, seq uint64, payload string) Delivery {
	d := x.delivery(seq, payload)
	d.InvocationID = id
	return d
}

func checkAXHealth(x *rig, id, label string, ready bool) {
	x.t.Helper()
	health := object(x.t, x.remote("GET", "/v1/health", nil, 200))
	caps, _ := health["capabilities"].(map[string]any)
	if caps["openDeskInvocation"] != true || caps["macos_ax"] != true || caps["receive"] != true || health["applyReady"] != ready || health["targetBindingId"] != nil {
		x.t.Fatalf("unexpected AX status: %+v", health)
	}
	target, scoped := health["target"]
	if id == "" && !scoped {
		return
	}
	if id == "" || !reflect.DeepEqual(target, map[string]any{"id": id, "label": label, "kind": "macos_ax"}) {
		x.t.Fatalf("unexpected AX target: %+v", health)
	}
}

func checkNoAXJob(x *rig, session, before string, revision uint64) {
	x.t.Helper()
	if got := pullExternalTest(x, session, before, revision, 200); got["delivery"] != nil {
		x.t.Fatalf("unexpected AX job: %+v", got)
	}
}

func axAck(d Delivery, session string, job map[string]any, after string, revision uint64) map[string]any {
	ack := openDeskAck(d, session, job, after, revision)
	ack["rangeHash"] = Hash(after[len(after)-len(d.Payload):])
	return ack
}

func authorizeAXAppend(x *rig, d Delivery, session string, job map[string]any, before string, status int) {
	x.t.Helper()
	externalCall(x, "/external/authorize-append", map[string]any{
		"session": session, "epoch": d.Epoch, "deliveryId": d.ID, "attemptId": job["attemptId"], "beforeText": before,
	}, status)
}

func pullAXResume(x *rig, session, token, content string, revision uint64, want int) {
	x.t.Helper()
	got := object(x.t, externalCall(x, "/external/pull", map[string]any{
		"session": session, "resumeToken": token, "hash": Hash(content), "length": len(content), "revision": revision,
	}, want))
	if want == 200 && got["delivery"] != nil {
		x.t.Fatalf("resuming focus replayed a delivery: %+v", got)
	}
}

func checkAXJob(t *testing.T, job map[string]any, d Delivery) {
	t.Helper()
	assertOpenDeskJob(t, job, d, false)
	if got := job["delivery"].(map[string]any)["invocationId"]; got != d.InvocationID {
		t.Fatalf("job invocation = %v, want %s", got, d.InvocationID)
	}
}

func TestFixedDeliveryCannotReserveAnOpenDeskInvocation(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	id, original := UUID(), "original"
	session := bindAX(x, axBindBody(x, id, original, 1))
	checkAXHealth(x, id, axTestLabel, true)
	d := x.delivery(1, "queued for a fixed target")
	d.Binding = targetBindingID(id) // Even an identical ID belongs to a different target mode.
	r := receipt(t, x.remote("POST", segmentPath, d, http.StatusAccepted))
	if r.State != "NOT_APPLIED" || r.Apply != "REJECTED" || r.ErrorCode != "TARGET_BINDING_CHANGED" || r.Anchor != nil || r.CopyOnly {
		t.Fatalf("fixed delivery could fall back to OpenDesk: %+v", r)
	}
	checkNoAXJob(x, session, original, 1)
	checkAXHealth(x, id, axTestLabel, true)

	invoked := axDelivery(x, id, 2, "for the invocation")
	if r := receipt(t, x.remote("POST", segmentPath, invoked, http.StatusAccepted)); r.State != "RECEIVED" || r.CopyOnly {
		t.Fatalf("binding rejection interfered with OpenDesk delivery: %+v", r)
	}
	checkAXJob(t, pullExternalTest(x, session, original, 1, 200), invoked)
}

func TestOpenDeskExternalInvocationAThenB(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	a, b := UUID(), UUID()
	beforeA, beforeB := "原文 🍀\n", "B 原文\n"
	dA := axDelivery(x, a, 1, "# 中文 and Emoji 🎙️\n\n- **Markdown**\n")
	dB := axDelivery(x, b, 2, "For B only ✅")
	checkAXHealth(x, "", "", false)
	x.remote("POST", segmentPath, dA, 503)
	sessionA := bindAX(x, axBindBody(x, a, beforeA, 3))
	checkAXHealth(x, a, axTestLabel, true)
	x.remote("POST", segmentPath, dB, 409)
	checkNoAXJob(x, sessionA, beforeA, 3)

	// Simulate losing both the initial send response and the ACK response.
	x.remote("POST", segmentPath, dA, 202)
	first := receipt(t, x.remote("GET", segmentPath+"/"+dA.ID, nil, 200))
	if got := receipt(t, x.remote("POST", segmentPath, dA, 200)); got != first || first.InvocationID != a || first.State != "RECEIVED" || first.CopyOnly {
		t.Fatalf("retry changed the accepted receipt: %+v / %+v", got, first)
	}
	secondForA := axDelivery(x, a, 2, "a second utterance")
	x.remote("POST", segmentPath, secondForA, 503)
	jobA := pullExternalTest(x, sessionA, beforeA, 3, 200)
	checkAXJob(t, jobA, dA)
	pullExternalTest(x, sessionA, beforeA, 3, 423)
	afterA := beforeA + dA.Payload
	ackA := axAck(dA, sessionA, jobA, afterA, 4)
	externalCall(x, "/external/ack", ackA, 409)
	authorizeAXAppend(x, dA, sessionA, jobA, strings.Repeat("x", len(beforeA)), 409)
	authorizeAXAppend(x, dA, sessionA, jobA, beforeA, 200)
	authorizeAXAppend(x, dA, sessionA, jobA, beforeA, 409)
	wrongPrefix := axAck(dA, sessionA, jobA, strings.Repeat("x", len(beforeA))+dA.Payload, 4)
	externalCall(x, "/external/ack", wrongPrefix, 409)
	delete(ackA, "rangeHash")
	externalCall(x, "/external/ack", ackA, 409)
	ackA["rangeHash"] = Hash(strings.Repeat("x", len(dA.Payload)))
	externalCall(x, "/external/ack", ackA, 409)
	ackA["rangeHash"] = Hash(afterA[len(beforeA):])
	provedA := receipt(t, externalCall(x, "/external/ack", ackA, 200))
	anchorA := Anchor{Document: a, Generation: 1, Revision: 4, Start: len(beforeA), End: len(afterA), Unit: "utf8_bytes", Hash: dA.Hash, Target: "macos_ax"}
	if provedA.State != "APPLIED" || provedA.Apply != "PROVED" || provedA.ReceiptID != first.ReceiptID || provedA.InvocationID != a || provedA.Anchor == nil || *provedA.Anchor != anchorA {
		t.Fatalf("unexpected A receipt: %+v", provedA)
	}
	x.remote("POST", segmentPath+"/"+dA.ID+"/undo", x.undoReq(provedA), 409)
	checkNoAXJob(x, sessionA, afterA, 4)
	checkAXHealth(x, a, axTestLabel, false)

	bindB := axBindBody(x, b, beforeB, 1)
	bindB["targetLabel"] = "TextEdit · B"
	sessionB := bindAX(x, bindB)
	checkAXHealth(x, b, "TextEdit · B", true)
	externalCall(x, "/external/bind", axBindBody(x, a, beforeA, 3), 409)
	externalCall(x, "/external/unbind", map[string]any{"session": sessionA}, 200)
	pullExternalTest(x, sessionA, afterA, 4, 409)
	x.remote("POST", segmentPath, secondForA, 409)
	alias := dA
	alias.InvocationID = b
	x.remote("POST", segmentPath, alias, 409)
	if got := receipt(t, x.remote("POST", segmentPath, dA, 200)); !reflect.DeepEqual(got, provedA) {
		t.Fatalf("opening B changed A's receipt: %+v", got)
	}
	if got := receipt(t, externalCall(x, "/external/ack", ackA, 200)); !reflect.DeepEqual(got, provedA) {
		t.Fatalf("retrying A proof changed its receipt: %+v", got)
	}
	ackA["session"] = sessionB
	externalCall(x, "/external/ack", ackA, 409)
	checkNoAXJob(x, sessionB, beforeB, 1)
	x.remote("POST", segmentPath, dB, 202)
	jobB := pullExternalTest(x, sessionB, beforeB, 1, 200)
	checkAXJob(t, jobB, dB)
	authorizeAXAppend(x, dB, sessionB, jobB, beforeB, 200)
	provedB := receipt(t, externalCall(x, "/external/ack", axAck(dB, sessionB, jobB, beforeB+dB.Payload, 2), 200))
	if provedB.State != "APPLIED" || provedB.InvocationID != b || provedB.Anchor == nil || provedB.Anchor.Document != b || provedB.ReceiptID == provedA.ReceiptID {
		t.Fatalf("unexpected B receipt: %+v", provedB)
	}
	x.s.mu.Lock()
	p := x.s.st.Peers[x.epoch]
	x.s.mu.Unlock()
	if p.OpenDeskDocument != "" || p.OpenDeskTargetLabel != "" {
		t.Fatal("AX openings mutated the durable peer target")
	}
}

func TestOpenDeskExternalChecksIdentityAndScope(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	id, before := UUID(), "draft\n"
	d := axDelivery(x, id, 1, "verified")
	args := axBindBody(x, id, before, 1)
	for _, invalid := range []any{nil, " \t", "TextEdit\nsecond line", strings.Repeat("界", 257)} {
		args["targetLabel"] = invalid
		externalCall(x, "/external/bind", args, 400)
	}
	args["targetLabel"], args["allowUndo"] = axTestLabel, true
	externalCall(x, "/external/bind", args, 409)
	args["allowUndo"], args["documentId"] = false, "12345678-aaaa-1aaa-aaaa-123456789abc"
	externalCall(x, "/external/bind", args, 400)
	session := bindAX(x, axBindBody(x, id, before, 1))
	for _, mismatch := range []struct {
		token, epoch string
		status       int
	}{
		{Secret(32), x.epoch, 401}, {x.token, UUID(), 403}, {x.adapter, x.epoch, 401},
	} {
		if status, _, err := call(x.lan.Client(), "POST", x.lan.URL+segmentPath, mismatch.token, mismatch.epoch, d); status != mismatch.status || err != nil {
			t.Fatalf("invalid identity: status %d, want %d, error %v", status, mismatch.status, err)
		}
	}
	wrongSender, wrongTarget, missing := d, d, d
	wrongSender.Sender, wrongTarget.Target, missing.InvocationID = UUID(), UUID(), ""
	x.remote("POST", segmentPath, wrongSender, 403)
	x.remote("POST", segmentPath, wrongTarget, 403)
	x.remote("POST", segmentPath, missing, 400)
	if status, _, err := call(x.local.Client(), "POST", x.local.URL+"/external/suspend", x.admin, "", map[string]any{"session": session}); status != 401 || err != nil {
		t.Fatalf("management capability used AX route: %d %v", status, err)
	}
	checkNoAXJob(x, session, before, 1)
	x.remote("POST", segmentPath, d, 202)

	owner := *x
	x.sender = UUID()
	pairOpenDeskTest(x)
	checkAXHealth(x, "", "", false)
	x.remote("POST", segmentPath, axDelivery(x, id, 1, "other peer"), 503)
	x.remote("GET", segmentPath+"/"+d.ID, nil, 404)
	checkAXJob(t, pullExternalTest(&owner, session, before, 1, 200), d)
}

func TestOpenDeskExternalSuspensionKeepsTargetAndNeverReplays(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	id, before := UUID(), "draft\n"
	d := axDelivery(x, id, 1, "requires the original focus")
	bind := axBindBody(x, id, before, 1)
	bind["ready"] = false
	result := object(t, externalCall(x, "/external/bind", bind, 200))
	session, token := result["session"].(string), result["resumeToken"].(string)
	checkAXHealth(x, id, axTestLabel, false)
	x.remote("POST", segmentPath, d, 503)
	x.remote("GET", segmentPath+"/"+d.ID, nil, 404)
	pullExternalTest(x, session, before, 1, 409)
	pullAXResume(x, session, token, before, 1, 200)
	checkAXHealth(x, id, axTestLabel, true)
	queued := receipt(t, x.remote("POST", segmentPath, d, 202)) // explicit retry with original ID
	externalCall(x, "/external/suspend", map[string]any{"session": UUID()}, 409)
	externalCall(x, "/external/suspend", map[string]any{"session": session, "reason": "unexpected"}, 400)
	suspended := object(t, externalCall(x, "/external/suspend", map[string]any{"session": session, "reason": "CARET_AT_END_REQUIRED"}, 200))
	checkAXHealth(x, id, axTestLabel, false)
	if got := object(t, x.remote("GET", "/v1/health", nil, 200))["applyBlockReason"]; got != "CARET_AT_END_REQUIRED" {
		t.Fatalf("suspension reason = %v", got)
	}
	// Delayed tokenless pulls and pulls using the earlier token must leave the lease suspended.
	pullExternalTest(x, session, "old anchor", 1, 409)
	pullAXResume(x, session, token, before, 1, 409)
	checkAXHealth(x, id, axTestLabel, false)
	pullAXResume(x, session, suspended["resumeToken"].(string), before, 1, 200)
	if got := object(t, x.remote("GET", "/v1/health", nil, 200))["applyBlockReason"]; got != nil {
		t.Fatalf("resumption retained the suspension reason: %v", got)
	}
	checkAXHealth(x, id, axTestLabel, false)
	got := receipt(t, x.remote("POST", segmentPath, d, 200))
	if got.State != "NOT_APPLIED" || got.Apply != "REJECTED" || got.InvocationID != id || got.ReceiptID != queued.ReceiptID || got.Revision != queued.Revision+1 || got.Anchor != nil {
		t.Fatalf("lost focus left a queued delivery: %+v", got)
	}
	x.remote("POST", segmentPath, axDelivery(x, id, 2, "new ID replay"), 503)
}

func TestOpenDeskExternalLeaseLossAndReattach(t *testing.T) {
	for _, loss := range []string{"unbind", "pause", "expiry", "anchor drift", "restart", "supersede"} {
		t.Run(loss, func(t *testing.T) {
			x := newOpenDeskExternalRig(t)
			a, b := UUID(), UUID()
			old := axDelivery(x, a, 1, "must stay unwritten")
			oldSession := bindAX(x, axBindBody(x, a, "A", 1))
			first := receipt(t, x.remote("POST", segmentPath, old, 202))
			var newSession string
			switch loss {
			case "unbind":
				externalCall(x, "/external/unbind", map[string]any{"session": oldSession}, 200)
			case "pause":
				x.adminCall("POST", "/pause", map[string]any{}, 200)
				checkAXHealth(x, "", "", false)
				x.adminCall("POST", "/resume", map[string]any{}, 200)
			case "expiry":
				x.s.mu.Lock()
				x.s.external.Until = time.Now().Add(-time.Second)
				x.s.mu.Unlock()
			case "anchor drift":
				pullExternalTest(x, oldSession, "changed draft", 2, 409)
			case "restart":
				x.restart()
				x.adminCall("POST", "/resume", map[string]any{}, 200)
			case "supersede":
				newSession = bindAX(x, axBindBody(x, b, "B", 1))
			}
			pullExternalTest(x, oldSession, "A", 1, 409)
			externalCall(x, "/external/suspend", map[string]any{"session": oldSession}, 409)
			externalCall(x, "/external/bind", axBindBody(x, a, "A", 1), 409)
			if newSession == "" {
				checkAXHealth(x, "", "", false)
				newSession = bindAX(x, axBindBody(x, b, "B", 1))
			}
			externalCall(x, "/external/unbind", map[string]any{"session": oldSession}, 200)
			checkNoAXJob(x, newSession, "B", 1)
			checked := receipt(t, x.remote("GET", segmentPath+"/"+old.ID, nil, 200))
			if checked.State != "NOT_APPLIED" || checked.Apply != "REJECTED" || checked.InvocationID != a || checked.ReceiptID != first.ReceiptID || checked.Revision != first.Revision+1 || checked.Anchor != nil {
				t.Fatalf("unclaimed receipt did not reconcile: %+v", checked)
			}
			if got := receipt(t, x.remote("POST", segmentPath, old, 200)); got != checked {
				t.Fatalf("retry changed the old receipt: %+v", got)
			}
			next := axDelivery(x, b, 2, "new explicit send")
			x.remote("POST", segmentPath, next, 202)
			checkAXJob(t, pullExternalTest(x, newSession, "B", 1, 200), next)
		})
	}
}

func TestOpenDeskExternalOnlyOriginalAttemptCanAcknowledge(t *testing.T) {
	for _, outcome := range []string{"APPLIED", "NOT_APPLIED", "UNKNOWN", "restart before ACK", "supersede before ACK", "expiry before ACK", "unbind before ACK"} {
		t.Run(outcome, func(t *testing.T) {
			x := newOpenDeskExternalRig(t)
			a, b := UUID(), UUID()
			d := axDelivery(x, a, 1, "draft payload")
			session := bindAX(x, axBindBody(x, a, "A", 1))
			x.remote("POST", segmentPath, d, 202)
			job := pullExternalTest(x, session, "A", 1, 200)
			checkAXJob(t, job, d)
			authorizeAXAppend(x, d, session, job, "A", 200)
			externalCall(x, "/external/suspend", map[string]any{"session": session}, 200)
			ack := axAck(d, session, job, "A"+d.Payload, 2)
			bad := axAck(d, session, job, "A"+d.Payload, 2)
			bad["attemptId"] = UUID()
			externalCall(x, "/external/ack", bad, 409)
			var newSession string
			switch outcome {
			case "restart before ACK":
				x.restart()
				x.adminCall("POST", "/resume", map[string]any{}, 200)
				newSession = bindAX(x, axBindBody(x, b, "B", 1))
				externalCall(x, "/external/ack", ack, 409)
				if got := receipt(t, x.remote("POST", segmentPath, d, 200)); got.State != "UNKNOWN" || got.Anchor != nil {
					t.Fatalf("unfinished attempt did not remain uncertain: %+v", got)
				}
			case "supersede before ACK", "expiry before ACK", "unbind before ACK":
				switch outcome {
				case "supersede before ACK":
					newSession = bindAX(x, axBindBody(x, b, "B", 1))
				case "expiry before ACK":
					x.s.mu.Lock()
					x.s.external.Until = time.Now().Add(-time.Second)
					x.s.mu.Unlock()
				case "unbind before ACK":
					externalCall(x, "/external/unbind", map[string]any{"session": session}, 200)
				}
				saved := receipt(t, externalCall(x, "/external/ack", ack, 200))
				if saved.State != "APPLIED" || saved.InvocationID != a || saved.Anchor == nil || saved.Anchor.Document != a {
					t.Fatalf("late proof did not settle the original delivery: %+v", saved)
				}
				if newSession == "" {
					checkAXHealth(x, "", "", false)
					newSession = bindAX(x, axBindBody(x, b, "B", 1))
				}
				checkAXHealth(x, b, axTestLabel, true)
			default:
				if outcome != "APPLIED" {
					ack["state"], ack["hash"], ack["length"], ack["revision"] = outcome, "", 0, 0
					delete(ack, "rangeHash")
				}
				saved := receipt(t, externalCall(x, "/external/ack", ack, 200))
				x.restart()
				if got := receipt(t, externalCall(x, "/external/ack", ack, 200)); got.State != outcome || !reflect.DeepEqual(got, saved) {
					t.Fatalf("same-session ACK retry changed the committed result: %+v / %+v", got, saved)
				}
				x.adminCall("POST", "/resume", map[string]any{}, 200)
				newSession = bindAX(x, axBindBody(x, b, "B", 1))
			}
			ack["session"] = newSession
			externalCall(x, "/external/ack", ack, 409)
			checkNoAXJob(x, newSession, "B", 1)
		})
	}
}

func TestOpenDeskExternalPauseBeforeAppendAuthorization(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	invocation, before := UUID(), "A 起始\n"
	session := bindAX(x, axBindBody(x, invocation, before, 1))
	d := axDelivery(x, invocation, 1, "应保留在发送端")
	x.remote("POST", segmentPath, d, 202)
	job := pullExternalTest(x, session, before, 1, 200)
	externalCall(x, "/external/reception", map[string]any{"paused": true}, 200)
	authorizeAXAppend(x, d, session, job, before, 409)
	ack := axAck(d, session, job, before+d.Payload, 2)
	externalCall(x, "/external/ack", ack, 409)
	ack["state"], ack["hash"], ack["length"], ack["revision"], ack["rangeHash"] = "NOT_APPLIED", "", 0, 0, ""
	final := receipt(t, externalCall(x, "/external/ack", ack, 200))
	externalCall(x, "/external/reception", map[string]any{"paused": false}, 200)
	authorizeAXAppend(x, d, session, job, before, 409)
	if final.State != "NOT_APPLIED" || final.Anchor != nil || receipt(t, x.remote("POST", segmentPath, d, 200)) != final {
		t.Fatalf("paused append did not settle once: %+v", final)
	}
}

func TestOpenDeskExternalCancelAndRevoke(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	a, b := UUID(), UUID()
	session := bindAX(x, axBindBody(x, a, "A", 1))
	d := axDelivery(x, a, 1, "cancel before pull")
	queued := receipt(t, x.remote("POST", segmentPath, d, 202))
	undo := x.undoReq(queued)
	cancelled := receipt(t, x.remote("POST", segmentPath+"/"+d.ID+"/undo", undo, 200))
	if got := receipt(t, x.remote("POST", segmentPath, d, 200)); got.State != "CANCELLED" || got != cancelled || got.InvocationID != a {
		t.Fatalf("cancelled job was reaccepted: %+v", got)
	}
	checkNoAXJob(x, session, "A", 1)
	x.remote("POST", segmentPath, axDelivery(x, a, 2, "cancelled invocation"), 503)

	session = bindAX(x, axBindBody(x, b, "B", 1))
	next := axDelivery(x, b, 2, "revoked before pull")
	x.remote("POST", segmentPath, next, 202)
	x.remote("POST", "/v1/pairing/revoke", map[string]string{"operationId": UUID(), "pairingEpoch": x.epoch}, 200)
	x.remote("GET", "/v1/health", nil, 403)
	x.remote("GET", segmentPath+"/"+next.ID, nil, 403)
	x.remote("POST", segmentPath, next, 403)
	pullExternalTest(x, session, "B", 1, 409)
	externalCall(x, "/external/bind", axBindBody(x, UUID(), "B", 1), 409)

	pairOpenDeskTest(x)
	fresh := UUID()
	session = bindAX(x, axBindBody(x, fresh, "fresh", 1))
	retargeted := axDelivery(x, fresh, 1, next.Payload)
	retargeted.ID = next.ID
	x.remote("POST", segmentPath, retargeted, 409)
	checkNoAXJob(x, session, "fresh", 1)
}

func TestOpenDeskExternalLegacyReceiptsAndPeerMetadata(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	old, before := UUID(), "legacy draft\n"
	oldSession := bindAX(x, axBindBody(x, old, before, 1))
	d := axDelivery(x, old, 1, "legacy payload")
	x.remote("POST", segmentPath, d, 202)
	job := pullExternalTest(x, oldSession, before, 1, 200)
	authorizeAXAppend(x, d, oldSession, job, before, 200)
	proved := receipt(t, externalCall(x, "/external/ack", axAck(d, oldSession, job, before+d.Payload, 2), 200))

	// Reproduce the pre-invocation snapshot format, including the pinned peer and queued work.
	x.s.mu.Lock()
	n := clone(x.s.st)
	p := n.Peers[x.epoch]
	p.OpenDeskDocument, p.OpenDeskTargetLabel, p.Max = old, axTestLabel, 2
	n.Peers[x.epoch] = p
	key := x.epoch + "/" + d.ID
	e := n.Entries[key]
	d.InvocationID, proved.InvocationID = "", ""
	e.Delivery, e.Receipt, e.OpenDeskDocument = d, proved, old
	n.Entries[key] = e
	queued := x.delivery(2, "queued in the legacy lease")
	n.Entries[x.epoch+"/"+queued.ID] = Entry{Delivery: queued, ExternalSession: oldSession, OpenDeskDocument: old,
		Receipt: Receipt{ID: queued.ID, ReceiptID: UUID(), Epoch: x.epoch, State: "RECEIVED", Revision: 1}}
	committed := x.s.commit(n)
	x.s.mu.Unlock()
	if !committed {
		t.Fatal("failed to write legacy snapshot")
	}
	x.restart()
	x.adminCall("POST", "/resume", map[string]any{}, 200)
	checkAXHealth(x, "", "", false)
	for _, got := range []Receipt{
		receipt(t, x.remote("GET", segmentPath+"/"+d.ID, nil, 200)),
		receipt(t, x.remote("POST", segmentPath, d, 200)),
	} {
		if !reflect.DeepEqual(got, proved) {
			t.Fatalf("legacy proved receipt changed: %+v", got)
		}
	}
	if got := receipt(t, x.remote("GET", segmentPath+"/"+queued.ID, nil, 200)); got.State != "NOT_APPLIED" || got.InvocationID != "" {
		t.Fatalf("legacy job was reactivated: %+v", got)
	}
	id := UUID()
	session := bindAX(x, axBindBody(x, id, "new", 1))
	checkAXHealth(x, id, axTestLabel, true)
	checkNoAXJob(x, session, "new", 1)
	fresh := axDelivery(x, id, 3, "new invocation payload")
	x.remote("POST", segmentPath, fresh, 202)
	checkAXJob(t, pullExternalTest(x, session, "new", 1, 200), fresh)
}

func TestOpenDeskExternalConcurrentSendDeduplicates(t *testing.T) {
	x := newOpenDeskExternalRig(t)
	id := UUID()
	session := bindAX(x, axBindBody(x, id, "", 1))
	d := axDelivery(x, id, 1, "once only")
	type response struct {
		status int
		body   []byte
		err    error
	}
	responses := make(chan response, 2)
	for range 2 {
		go func() {
			status, body, err := call(x.lan.Client(), "POST", x.lan.URL+segmentPath, x.token, x.epoch, d)
			responses <- response{status, body, err}
		}()
	}
	counts := map[int]int{}
	var first Receipt
	for range 2 {
		result := <-responses
		if result.err != nil || (result.status != http.StatusOK && result.status != http.StatusAccepted) {
			t.Fatalf("concurrent POST: %d %s (%v)", result.status, result.body, result.err)
		}
		counts[result.status]++
		got := receipt(t, result.body)
		if first.ReceiptID != "" && got != first {
			t.Fatalf("concurrent POST created two receipts: %+v / %+v", got, first)
		}
		first = got
	}
	if counts[http.StatusAccepted] != 1 || counts[http.StatusOK] != 1 {
		t.Fatalf("concurrent POST statuses: %+v", counts)
	}
	checkAXJob(t, pullExternalTest(x, session, "", 1, 200), d)
	pullExternalTest(x, session, "", 1, 423)
}
