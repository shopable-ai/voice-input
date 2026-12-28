package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/receiver"
)

func TestAndroidBridgeAgainstProductionReceiver(t *testing.T) {
	t.Run("legacy", func(t *testing.T) { testProductionReceiver(t, false) })
	t.Run("OpenDesk invocations", func(t *testing.T) { testProductionReceiver(t, true) })
}

func TestAndroidWaitForComputer(t *testing.T) {
	if testing.Short() {
		t.Skip("real-time confirmation window")
	}
	testProductionReceiver(t, false, 6500*time.Millisecond)
	testProductionReceiver(t, false, 9800*time.Millisecond)
	testProductionReceiver(t, false, 12500*time.Millisecond)
}

func testProductionReceiver(t *testing.T, openDesk bool, approvalDelay ...time.Duration) {
	t.Helper()
	certSource := httptest.NewTLSServer(nil)
	certificate := certSource.TLS.Certificates[0]
	pin := pairingcode.SPKI(certSource.Certificate())
	certSource.Close()
	admin := httptest.NewUnstartedServer(nil)
	device, sender, adminToken := receiver.UUID(), receiver.UUID(), receiver.Secret(32)
	production, err := receiver.Open(t.TempDir(), device, "Receiver smoke", pin, "", adminToken, admin.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	adapterToken := receiver.Secret(32)
	if openDesk {
		if err := production.EnableOpenDeskExternal(adapterToken); err != nil {
			t.Fatal(err)
		}
	}
	admin.Config.Handler = production.Local()
	admin.Start()
	defer admin.Close()

	var mu sync.Mutex
	var pairConnections []string
	var postCount int
	lan := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		if r.URL.Path == "/v1/device/info" || r.URL.Path == pairingcode.StartPath || r.URL.Path == pairingcode.FinishPath {
			pairConnections = append(pairConnections, r.RemoteAddr)
		}
		if r.Method == http.MethodPost && r.URL.Path == segmentRoute {
			postCount++
		}
		mu.Unlock()
		if len(approvalDelay) > 0 && r.URL.Path == pairingcode.FinishPath {
			select {
			case <-time.After(approvalDelay[0]):
				if approvalDelay[0] > 10*time.Second {
					return
				}
			case <-r.Context().Done():
				return
			}
		}
		production.LAN().ServeHTTP(w, r)
	}))
	lan.TLS = &tls.Config{MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13, Certificates: []tls.Certificate{certificate}}
	lan.StartTLS()
	defer lan.Close()

	local := func(method, path, token string, body map[string]any) map[string]any {
		t.Helper()
		var raw []byte
		if body != nil {
			var err error
			raw, err = json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
		}
		req, err := http.NewRequest(method, admin.URL+path, bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		response, err := admin.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if response.StatusCode != 200 {
			t.Fatalf("admin %s returned %d", path, response.StatusCode)
		}
		data := make(map[string]any)
		if json.NewDecoder(response.Body).Decode(&data) != nil {
			t.Fatal("invalid admin JSON")
		}
		return data
	}
	manage := func(method, path string) map[string]any {
		t.Helper()
		if method == http.MethodGet {
			return local(method, path, adminToken, nil)
		}
		return local(method, path, adminToken, map[string]any{})
	}
	external := func(path string, body map[string]any) map[string]any {
		t.Helper()
		return local(http.MethodPost, "/external/"+path, adapterToken, body)
	}
	input := bridgeRequest{Address: lan.URL, Sender: sender, Name: "Android smoke"}
	invoke := func(op string, save func(string, pairingcode.Pending) bool) map[string]any {
		t.Helper()
		data, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		return run(context.Background(), op, data, save)
	}
	manage(http.MethodPost, "/pairing-code")
	input.Code = manage(http.MethodGet, "/manage/state")["pairingCode"].(string)
	var pending pairingcode.Pending
	saved := invoke("pair", func(_ string, p pairingcode.Pending) bool { pending = p; return false })
	if saved["error"] != "vault-unavailable" || pending.Pin != pin {
		t.Fatal("failed vault save did not stop pairing after validating the receiver")
	}
	mu.Lock()
	noFinish := len(pairConnections) == 2 && pairConnections[0] == pairConnections[1]
	pairConnections = nil
	mu.Unlock()
	if !noFinish {
		t.Fatal("a vault failure sent finish or moved between TLS connections")
	}

	manage(http.MethodPost, "/pairing-code")
	input.Code = manage(http.MethodGet, "/manage/state")["pairingCode"].(string)
	paired := invoke("pair", func(_ string, p pairingcode.Pending) bool { pending = p; return true })
	mu.Lock()
	sameConnection := len(pairConnections) == 3 && pairConnections[0] == pairConnections[1] && pairConnections[1] == pairConnections[2]
	mu.Unlock()
	if len(approvalDelay) > 0 && approvalDelay[0] > 10*time.Second {
		if paired["error"] != "pairing-pending-timeout" || paired["pairingEpoch"] != nil || !sameConnection {
			t.Fatal("late finish was not left unconfirmed")
		}
		t.Log("late finish: no active pairing, only pending recovery")
		return
	}
	epoch, ok := paired["pairingEpoch"].(string)
	if !ok || !uuidPattern.MatchString(epoch) || !sameConnection {
		t.Fatal("production PAKE did not finish on its original TLS connection")
	}
	input.Binding = binding{Pending: pending}
	h, ok := invoke("health", nil)["health"].(health)
	if !ok || h.Epoch != epoch || h.Name != "Receiver smoke" || h.Device != device {
		t.Fatal("pinned activation recovery did not identify the peer")
	}
	if h.Capabilities.OpenDeskInvocation != openDesk || h.Target != nil {
		t.Fatalf("unexpected capabilities or target before opening a document: %+v", h)
	}
	if len(approvalDelay) > 0 {
		t.Logf("simulated decision at %s: active on original session, verified health", approvalDelay[0])
		return
	}
	input.Binding.Epoch = epoch
	manage(http.MethodPost, "/resume")
	payload := "# 中文验收\r\n- Emoji 🐋"
	delivery := receiver.Delivery{Version: 1, ID: receiver.UUID(), Segment: receiver.UUID(), Sender: sender,
		Target: device, Epoch: epoch, Sequence: 1, Kind: "segment", Format: 1, Payload: payload, Hash: receiver.Hash(payload)}
	const before = "A 初值\n"
	bind := func(id, name, content string) string {
		t.Helper()
		reply := external("bind", map[string]any{"epoch": epoch, "documentId": id, "targetLabel": name,
			"hash": receiver.Hash(content), "length": len(content), "revision": 1})
		session, _ := reply["session"].(string)
		if !uuidPattern.MatchString(session) {
			t.Fatal("missing external session")
		}
		return session
	}
	var sessionA string
	if openDesk {
		delivery.InvocationID = receiver.UUID()
		const label = "TextEdit · 合成 A"
		sessionA = bind(delivery.InvocationID, label, before)
		h, ok = invoke("health", nil)["health"].(health)
		if !ok || !h.Capabilities.OpenDeskInvocation || !h.ApplyReady || h.Target == nil ||
			h.Target.ID != delivery.InvocationID || h.Target.Kind != "macos_ax" || h.Target.Label != label {
			t.Fatalf("invocation target did not survive bridge health: %+v", h)
		}
		suspended := external("suspend", map[string]any{"session": sessionA, "reason": "TARGET_NOT_FOUND"})
		h, ok = invoke("health", nil)["health"].(health)
		if !ok || h.ApplyReady || h.Target == nil || h.Target.ID != delivery.InvocationID ||
			string(h.ApplyBlockReason) != "\"TARGET_NOT_FOUND\"" {
			t.Fatalf("suspended invocation did not retain its target and issue: %+v", h)
		}
		external("pull", map[string]any{"session": sessionA, "resumeToken": suspended["resumeToken"],
			"hash": receiver.Hash(before), "length": len(before), "revision": 1})
	}
	body, err := json.Marshal(delivery)
	if err != nil {
		t.Fatal(err)
	}
	request := dispatchRequest{Attempt: receiver.UUID(), Sender: sender, Target: device, Epoch: epoch, Pin: pin,
		Method: http.MethodPost, Route: segmentRoute, Body: body}
	exchangeOnce := func() map[string]any {
		data, err := json.Marshal(request)
		if err != nil {
			t.Fatal(err)
		}
		input.ExchangeJSON = string(data)
		return invoke("exchange", nil)
	}
	result := exchangeOnce()
	receipt, ok := result["receipt"].(map[string]any)
	if !ok || result["status"] != 202 || result["attemptId"] != request.Attempt || result["verifiedPin"] != pin || receipt["payloadHash"] != delivery.Hash {
		t.Fatal("pinned native POST did not authenticate the epoch or preserve the body")
	}
	var proved map[string]any
	var sessionB string
	const beforeB = "B 初值\n"
	if openDesk {
		if receipt["invocationId"] != delivery.InvocationID || receipt["state"] != "RECEIVED" {
			t.Fatalf("native bridge changed the initial invocation receipt: %+v", receipt)
		}
		job := external("pull", map[string]any{"session": sessionA, "hash": receiver.Hash(before), "length": len(before), "revision": 1})
		queued, _ := job["delivery"].(map[string]any)
		if queued["invocationId"] != delivery.InvocationID || queued["payload"] != payload {
			t.Fatalf("native bridge changed the queued invocation or payload: %+v", queued)
		}
		external("authorize-append", map[string]any{"session": sessionA, "attemptId": job["attemptId"],
			"epoch": epoch, "deliveryId": delivery.ID, "beforeText": before})
		// Submit the proof for a synthetic append.
		after := before + payload
		proved = external("ack", map[string]any{"session": sessionA, "attemptId": job["attemptId"], "deliveryId": delivery.ID,
			"epoch": epoch, "state": "APPLIED", "hash": receiver.Hash(after), "length": len(after), "revision": 2, "rangeHash": delivery.Hash})
		if proved["state"] != "APPLIED" || proved["applyStatus"] != "PROVED" || proved["receiptId"] != receipt["receiptId"] {
			t.Fatalf("receiver did not prove the original receipt: %+v", proved)
		}
		idB := receiver.UUID()
		sessionB = bind(idB, "TextEdit · 合成 B", beforeB)
		h, ok = invoke("health", nil)["health"].(health)
		if !ok || h.Target == nil || h.Target.ID != idB {
			t.Fatalf("bridge did not refresh to B: %+v", h)
		}
	}
	request.Attempt = receiver.UUID()
	request.Method = http.MethodGet
	request.Route += "/" + delivery.ID
	request.Body = nil
	result = exchangeOnce()
	queried, ok := result["receipt"].(map[string]any)
	if !ok || result["status"] != 200 || queried["receiptId"] != receipt["receiptId"] {
		t.Fatal("pinned native query did not return the matching receipt")
	}
	operationID := receiver.UUID()
	request.Attempt = receiver.UUID()
	request.Route = operationRoute + "/" + operationID
	if missing := exchangeOnce(); missing["status"] != 404 || missing["reason"] != "NOT_FOUND" || missing["verifiedPin"] != pin {
		t.Fatalf("operation query did not preserve the authenticated miss: %+v", missing)
	}
	undoBody, err := json.Marshal(receiver.Undo{Version: 1, Operation: operationID, Delivery: delivery.ID,
		Target: device, Epoch: epoch, Revision: 0, Hash: delivery.Hash})
	if err != nil {
		t.Fatal(err)
	}
	request.Attempt = receiver.UUID()
	request.Method = http.MethodPost
	request.Route = segmentRoute + "/" + receiver.UUID() + "/undo"
	request.Body = undoBody
	if wrong := exchangeOnce(); wrong["error"] != "request-mismatch" {
		t.Fatalf("undo target path did not match the body: %+v", wrong)
	}
	request.Attempt = receiver.UUID()
	request.Route = segmentRoute + "/" + delivery.ID + "/undo"
	if conflict := exchangeOnce(); conflict["status"] != 409 || conflict["reason"] != "ANCHOR_CONFLICT" || conflict["verifiedPin"] != pin {
		t.Fatalf("undo did not preserve the authenticated conflict: %+v", conflict)
	}
	wantPosts := 1
	if openDesk {
		if !reflect.DeepEqual(queried, proved) {
			t.Fatalf("query did not preserve A's proof fields: %+v", queried)
		}
		request.Attempt = receiver.UUID()
		request.Method = http.MethodPost
		request.Route = segmentRoute
		request.Body = body
		result = exchangeOnce()
		if result["status"] != 200 || !reflect.DeepEqual(result["receipt"], proved) {
			t.Fatalf("explicit retry after B opened changed A's receipt: %+v", result)
		}
		if job := external("pull", map[string]any{"session": sessionB, "hash": receiver.Hash(beforeB), "length": len(beforeB), "revision": 1}); job["delivery"] != nil {
			t.Fatalf("retry queued A for the new target: %+v", job)
		}
		wantPosts++
	}
	request.Pin = receiver.Hash("mismatched leaf")
	input.Binding.Pin = request.Pin
	if exchangeOnce()["error"] != "identity-mismatch" {
		t.Fatal("native exchange accepted an unexpected TLS leaf")
	}
	mu.Lock()
	posts := postCount
	mu.Unlock()
	if posts != wantPosts {
		t.Fatalf("native POST count = %d, want %d explicit sends", posts, wantPosts)
	}
	input.Binding.Pin = pin
	input.OperationID = receiver.UUID()
	if invoke("revoke", nil)["remoteRevoked"] != true || invoke("health", nil)["error"] != "authorization-revoked" {
		t.Fatal("revocation did not block the authenticated binding")
	}
}

func TestFixedTargetBindingProofReachesNativeHealthJSON(t *testing.T) {
	device, sender, epoch, target := receiver.UUID(), receiver.UUID(), receiver.UUID(), receiver.UUID()
	var targetBinding atomic.Value
	targetBinding.Store(json.RawMessage("null"))
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/health" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version": 1, "deviceId": device, "senderId": sender, "pairingEpoch": epoch,
			"receiveReady": true, "applyReady": true,
			"target":          map[string]string{"id": target, "kind": "macos_ax", "label": "Editor"},
			"targetBindingId": targetBinding.Load(),
		})
	}))
	defer server.Close()
	input := bridgeRequest{Address: server.URL, Binding: binding{Pending: pairingcode.Pending{
		Sender: sender, Target: device, Token: receiver.Secret(32), Pin: pairingcode.SPKI(server.Certificate()),
	}, Epoch: epoch}}
	data, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ payload, want string }{
		{strconv.Quote(target), target}, {`"invalid"`, ""}, {`{}`, ""}, {`null`, ""},
	} {
		targetBinding.Store(json.RawMessage(tc.payload))
		result := run(context.Background(), "health", data, nil)
		body, err := json.Marshal(result["health"])
		if err != nil {
			t.Fatal(err)
		}
		var got struct {
			ApplyReady      bool   `json:"applyReady"`
			TargetBindingID string `json:"targetBindingId"`
		}
		if err := json.Unmarshal(body, &got); err != nil || !got.ApplyReady || got.TargetBindingID != tc.want {
			t.Fatalf("target binding payload %s: got %s, error %v", tc.payload, body, err)
		}
	}
}

func TestPanelDraftHealthAndSegment(t *testing.T) {
	device, sender, epoch, panel, delivery := receiver.UUID(), receiver.UUID(), receiver.UUID(), receiver.UUID(), receiver.UUID()
	token := receiver.Secret(32)
	body, err := json.Marshal(map[string]any{"version": 1, "deliveryId": delivery, "senderId": sender, "targetDeviceId": device, "pairingEpoch": epoch, "bindingId": panel, "payload": "Panel draft test"})
	if err != nil {
		t.Fatal(err)
	}
	var ready atomic.Bool
	var conflict atomic.Value
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+token {
			w.WriteHeader(401)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v1/health":
			response := map[string]any{"version": 1, "deviceId": device, "senderId": sender, "pairingEpoch": epoch, "capabilities": map[string]bool{"panelDraftV1": true}, "receiveReady": ready.Load(), "applyReady": ready.Load()}
			if ready.Load() {
				response["target"] = map[string]string{"id": panel, "kind": "opendesk-panel", "label": "Draft and Buffer"}
			} else {
				response["receiveBlockReason"] = "panel-draft-unbound"
			}
			_ = json.NewEncoder(w).Encode(response)
		case segmentRoute:
			got, err := io.ReadAll(r.Body)
			if err != nil || r.Method != http.MethodPost || r.Header.Get("X-Voice-Pairing-Epoch") != epoch || !bytes.Equal(got, body) {
				t.Error("native bridge did not forward the authenticated segment unchanged")
				w.WriteHeader(400)
				return
			}
			if diagnostic, ok := conflict.Load().(string); ok {
				w.WriteHeader(http.StatusConflict)
				_, _ = io.WriteString(w, diagnostic)
				return
			}
			w.WriteHeader(202)
			_ = json.NewEncoder(w).Encode(map[string]string{"bindingId": panel, "state": "RECEIVED"})
		default:
			w.WriteHeader(404)
		}
	}))
	server.TLS = &tls.Config{MinVersion: tls.VersionTLS13}
	server.StartTLS()
	defer server.Close()
	pin := pairingcode.SPKI(server.Certificate())
	input := bridgeRequest{Address: server.URL, Binding: binding{Pending: pairingcode.Pending{Sender: sender, Target: device, Token: token, Pin: pin}, Epoch: epoch}}
	invoke := func(op string) map[string]any {
		t.Helper()
		data, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		return run(context.Background(), op, data, nil)
	}
	h, ok := invoke("health")["health"].(health)
	if !ok || !h.Capabilities.PanelDraftV1 || h.ReceiveReady || h.ApplyReady || h.Target != nil || string(h.ReceiveBlockReason) != "\"panel-draft-unbound\"" {
		t.Fatalf("unbound panel health = %+v", h)
	}
	ready.Store(true)
	h, ok = invoke("health")["health"].(health)
	if !ok || !h.Capabilities.PanelDraftV1 || !h.ReceiveReady || !h.ApplyReady || h.Target == nil || h.Target.Kind != "opendesk-panel" || h.Target.ID != panel || len(h.ReceiveBlockReason) != 0 {
		t.Fatalf("ready panel health = %+v", h)
	}
	request, err := json.Marshal(dispatchRequest{Attempt: receiver.UUID(), Sender: sender, Target: device, Epoch: epoch, Pin: pin, Method: http.MethodPost, Route: segmentRoute, Body: body})
	if err != nil {
		t.Fatal(err)
	}
	input.ExchangeJSON = string(request)
	got := invoke("exchange")
	receipt, ok := got["receipt"].(map[string]any)
	if got["status"] != 202 || !ok || receipt["bindingId"] != panel {
		t.Fatalf("panel segment exchange = %+v", got)
	}
	for _, tc := range []struct {
		envelope string
		reason   any
	}{
		{`{"error":{"code":"TARGET_BINDING_CHANGED"}}`, "TARGET_BINDING_CHANGED"},
		{`{"version":1,"error":{"code":"TARGET_BINDING_CHANGED"}}`, "TARGET_BINDING_CHANGED"},
		{`{"version":2,"error":{"code":"TARGET_BINDING_CHANGED"}}`, nil},
		{`{"error":{"code":"UNRELATED"}}`, nil},
		{`{"version":1,"state":"APPLIED","applyStatus":"PROVED"}`, nil},
		{"invalid", nil},
	} {
		conflict.Store(tc.envelope)
		result := invoke("exchange")
		if result["status"] != 409 || result["reason"] != tc.reason || result["verifiedPin"] != pin || result["attemptId"] != got["attemptId"] {
			t.Fatalf("unexpected panel conflict: %+v", result)
		}
		if receipt, _ := result["receipt"].(map[string]any); receipt != nil {
			t.Fatal("a conflict must never act as an application receipt")
		}
	}
	conflict.Store(string(bytes.Repeat([]byte(" "), 4097)))
	if result := invoke("exchange"); result["status"] != nil || result["verifiedPin"] != nil {
		t.Fatalf("oversized conflict returned as a valid response: %+v", result)
	}
}
