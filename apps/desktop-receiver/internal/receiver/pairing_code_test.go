package receiver

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mendsec/cpace"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

const codePhone = "手持 Phone 📱"

func (x *rig) codeState(want string) map[string]any {
	x.t.Helper()
	v := object(x.t, x.adminCall("GET", "/state", nil, 200))
	if v["codeState"] != want {
		x.t.Fatalf("codeState=%v, want %q", v["codeState"], want)
	}
	return v
}

func (x *rig) openCode() string {
	x.t.Helper()
	x.adminCall("POST", "/pairing-code", map[string]any{}, 200)
	v := x.codeState("OPEN")
	code := v["pairingCode"].(string)
	expires, err := time.Parse(time.RFC3339, v["codeExpiresAt"].(string))
	if !pairingcode.ValidCode(code) || err != nil || time.Until(expires) < 118*time.Second || time.Until(expires) > pairingCodeTTL {
		x.t.Fatal("invalid matching code format or lifetime")
	}
	return code
}

func TestCodePairingProductionEntryPoints(t *testing.T) {
	x := newRigMode(t, false)
	x.codeState("")
	for _, route := range []string{"/invite", "/deny", "/approve", "/bind", "/save", "/input-test"} {
		x.adminCall("POST", route, map[string]any{}, 404)
	}
	x.remote("POST", "/v1/pairing/claim", map[string]any{}, 404)
	x.remote("GET", "/v1/pairing/claims/"+UUID(), nil, 404)
	x.remote("POST", "/pairing-code", map[string]any{}, 404)
	if n, _, err := call(x.local.Client(), "POST", x.local.URL+"/pairing-code", "", "", map[string]any{}); err != nil || n != 401 {
		t.Fatalf("anonymous local code request returned %d (%v)", n, err)
	}
	x.openCode()
	if v := object(t, x.remote("GET", "/v1/device/info", nil, 200)); v["pairingOpen"] != true || v["pairingCode"] != nil {
		t.Fatal("LAN discovery leaked matching data or omitted pairing availability")
	}
	x.adminCall("POST", "/cancel-code", map[string]any{}, 200)
}

func TestCodePairingAuthorizationAndDelivery(t *testing.T) {
	// The controlled editor is available in the same isolated fixture used
	// by the browser tests. Pair through PAKE and bind through its real route.
	x := newRig(t)
	code := x.openCode()
	x.token = code
	x.remote("GET", "/v1/health", nil, 401)
	var pending pairingcode.Pending
	active, err := pairingcode.Pair(context.Background(), x.lan.URL, "-", code, x.sender, codePhone, func(p pairingcode.Pending) error {
		pending = p
		if _, err := pairingcode.Recover(context.Background(), x.lan.URL, pending); err == nil {
			return errors.New("pending token was active before finish")
		}
		return nil
	})
	if err != nil || active.State != "ACTIVE" || pending.Pin != pairingcode.SPKI(x.lan.Certificate()) || pending.Target != x.device {
		t.Fatalf("address-only pairing failed or returned incorrect identity: %v", err)
	}
	x.epoch, x.token = active.Epoch, pending.Token
	v := x.codeState("ACTIVE")
	if v["paused"] != true || v["bound"] != "" || v["pairingCode"] != "" || len(v["peers"].([]any)) != 1 || v["invitation"] != nil {
		t.Fatal("pairing changed paused/target state, did not register one peer, or leaked a code")
	}
	_, err = pairingcode.Pair(context.Background(), x.lan.URL, x.device, code, UUID(), codePhone, func(pairingcode.Pending) error {
		t.Error("consumed code reached the pending-token callback")
		return nil
	})
	if err == nil {
		t.Fatal("one-time matching code was reused")
	}
	x.remote("POST", segmentPath, x.delivery(1, "paused"), 503)
	x.adminCall("POST", "/resume", map[string]any{}, 200)
	r := receipt(t, x.remote("POST", segmentPath, x.delivery(1, "unbound"), 202))
	if r.State != "RECEIVED" || r.Apply != "NOT_REQUESTED" || r.Anchor != nil {
		t.Fatal("unbound delivery was not recorded as receipt-only")
	}
	after := object(t, x.adminCall("GET", "/manage/state", nil, 200))
	_, hasDocument := after["document"]
	_, hasLatest := after["latest"]
	if hasDocument || hasLatest {
		t.Fatalf("production management exposed document=%t or latest=%t", hasDocument, hasLatest)
	}
	x.bind()
	parts := []string{"# 中文 title\n\n", "- [ ] English 🏳️‍🌈\n", "> **末尾**\r\n"}
	for i, part := range parts {
		d := x.delivery(uint64(i+2), part)
		first := receipt(t, x.remote("POST", segmentPath, d, 202))
		retry := receipt(t, x.remote("POST", segmentPath, d, 200))
		if first.State != "APPLIED" || first.Apply != "PROVED" || first.ReceiptID != retry.ReceiptID || first.Revision != retry.Revision {
			t.Fatal("delivery was not proved or retry changed its receipt")
		}
	}
	x.adminCall("POST", "/revoke", map[string]any{"epoch": x.epoch}, 200)
	x.remote("POST", segmentPath, x.delivery(5, "revoked"), 403)
	if _, err := pairingcode.Recover(context.Background(), x.lan.URL, pending); err == nil {
		t.Fatal("revoked pending token recovered an epoch")
	}
	x.restart()
	if doc := x.document(); doc.Text != strings.Join(parts, "") {
		t.Fatal("document read-back after reopen differs from the three proved deliveries")
	}
	x.remote("POST", segmentPath, x.delivery(5, "still revoked"), 403)
}

func (x *rig) testCodeRequest(client *http.Client, path string, body any, status int, code string) []byte {
	x.t.Helper()
	n, data, err := call(client, "POST", x.lan.URL+path, "", "", body)
	if err != nil || n != status {
		x.t.Fatalf("POST %s returned %d, want %d (%v; %s)", path, n, status, err, data)
	}
	if code != "" && object(x.t, data)["error"].(map[string]any)["code"] != code {
		x.t.Fatalf("unexpected %s error: %s", path, data)
	}
	return data
}

func (x *rig) codeInitiator(client *http.Client, code, pinOverride string) (*cpace.Initiator, pairingcode.Start) {
	x.t.Helper()
	response, err := client.Get(x.lan.URL + "/v1/device/info")
	if err != nil {
		x.t.Fatal(err)
	}
	_, _ = io.Copy(io.Discard, response.Body)
	_ = response.Body.Close()
	var nonce [32]byte
	if _, err = rand.Read(nonce[:]); err != nil {
		x.t.Fatal(err)
	}
	ch, err := pairingcode.Channel(response.TLS, nonce[:])
	if err != nil {
		x.t.Fatal(err)
	}
	wire := pairingcode.Start{Version: 1, Target: x.device, Sender: x.sender, Name: codePhone, Nonce: pairingcode.Encode(nonce[:])}
	pin := pairingcode.SPKI(response.TLS.PeerCertificates[0])
	if pinOverride != "" {
		pin = pinOverride
	}
	cfg, err := pairingcode.Config(code, wire, pin, ch, pairingcode.SenderAD)
	if err != nil {
		x.t.Fatal(err)
	}
	ini, msg, err := cpace.NewInitiator(cfg)
	if err != nil {
		x.t.Fatal(err)
	}
	wire.Message = pairingcode.Encode(msg)
	return ini, wire
}

func (x *rig) codeReply(client *http.Client, start pairingcode.Start) (pairingcode.Started, []byte) {
	x.t.Helper()
	var started pairingcode.Started
	if err := json.Unmarshal(x.testCodeRequest(client, pairingcode.StartPath, start, 200, ""), &started); err != nil {
		x.t.Fatal(err)
	}
	proof, ok := pairingcode.Decode(started.Message, pairingcode.ReplySize)
	if !ok {
		x.t.Fatal("malformed PAKE response")
	}
	return started, proof
}

func (x *rig) codeFinish(client *http.Client, code string) pairingcode.Finish {
	x.t.Helper()
	ini, start := x.codeInitiator(client, code, "")
	started, proof := x.codeReply(client, start)
	msg, result, err := ini.Finish(proof)
	if err != nil || string(result.PeerAD) != pairingcode.ReceiverAD {
		x.t.Fatalf("receiver did not mutually authenticate: %v", err)
	}
	return pairingcode.Finish{Version: 1, Attempt: started.Attempt, Message: pairingcode.Encode(msg), Token: Secret(32)}
}

func (x *rig) codeClient() *http.Client {
	x.t.Helper()
	transport := x.lan.Client().Transport.(*http.Transport).Clone()
	transport.MaxConnsPerHost = 1
	x.t.Cleanup(transport.CloseIdleConnections)
	return &http.Client{Transport: transport, Timeout: 3 * time.Second}
}

func TestCodePairingWrongProofAndIdentity(t *testing.T) {
	x := newRigMode(t, false)
	client := x.codeClient()
	code := x.openCode()
	wrongDigit := '0' + (code[0]-'0'+1)%10
	_, err := pairingcode.Pair(context.Background(), x.lan.URL, x.device, string(wrongDigit)+code[1:], x.sender, codePhone, func(pairingcode.Pending) error {
		t.Error("wrong code reached pending-token storage")
		return nil
	})
	if err == nil || !strings.Contains(err.Error(), "PAKE proof failed") {
		t.Fatalf("wrong code did not fail at receiver proof: %v", err)
	}
	_, wrongTarget := x.codeInitiator(client, code, "")
	wrongTarget.Target = UUID()
	x.testCodeRequest(client, pairingcode.StartPath, wrongTarget, 403, "PAIRING_IDENTITY_MISMATCH")
	ini, wrongSender := x.codeInitiator(client, code, "")
	wrongSender.Sender = UUID()
	_, proof := x.codeReply(client, wrongSender)
	if _, _, err = ini.Finish(proof); !errors.Is(err, cpace.ErrAuthFailed) {
		t.Fatalf("changed sender UUID authenticated: %v", err)
	}
	ini, wrongPin := x.codeInitiator(client, code, strings.Repeat("00", 32))
	_, proof = x.codeReply(client, wrongPin)
	if _, _, err = ini.Finish(proof); !errors.Is(err, cpace.ErrAuthFailed) {
		t.Fatalf("wrong TLS SPKI authenticated: %v", err)
	}
	finish := x.codeFinish(client, code)
	finish.Message = pairingcode.Encode(make([]byte, pairingcode.FinishSize))
	x.testCodeRequest(client, pairingcode.FinishPath, finish, 403, "PAIRING_PROOF_FAILED")
	x.testCodeRequest(client, pairingcode.FinishPath, finish, 410, "PAIRING_ATTEMPT_UNAVAILABLE")
	_, extra := x.codeInitiator(client, code, "")
	x.testCodeRequest(client, pairingcode.StartPath, extra, 429, "RATE_LIMIT")
	if v := x.codeState("OPEN"); len(v["peers"].([]any)) != 0 || v["codeRateLimited"] != true {
		t.Fatal("failed proofs authorized a peer or omitted source limit feedback")
	}
	x.adminCall("POST", "/cancel-code", map[string]any{}, 200)
}

func TestCodePairingTLSChannelAndLifecycle(t *testing.T) {
	x := newRigMode(t, false)
	a, b := x.codeClient(), x.codeClient()
	code := x.openCode()
	finish := x.codeFinish(a, code)
	x.testCodeRequest(b, pairingcode.FinishPath, finish, 403, "PAIRING_CHANNEL_MISMATCH")
	next := x.openCode()
	if next == code {
		t.Fatal("replacement retained an open matching code")
	}
	x.testCodeRequest(a, pairingcode.FinishPath, finish, 410, "PAIRING_ATTEMPT_UNAVAILABLE")
	finish = x.codeFinish(a, next)
	x.s.mu.Lock()
	short := x.s.pairingCode.attempts[finish.Attempt]
	short.expires = time.Now().Add(-time.Second)
	x.s.pairingCode.attempts[finish.Attempt] = short
	x.s.mu.Unlock()
	x.testCodeRequest(a, pairingcode.FinishPath, finish, 410, "PAIRING_ATTEMPT_UNAVAILABLE")
	finish = x.codeFinish(a, next)
	x.s.mu.Lock()
	x.s.pairingCode.expires = time.Now().Add(-time.Second)
	x.s.mu.Unlock()
	x.testCodeRequest(a, pairingcode.FinishPath, finish, 410, "PAIRING_CODE_UNAVAILABLE")
	if v := x.codeState("EXPIRED"); v["pairingCode"] != "" {
		t.Fatal("expired code is still displayed")
	}
	finish = x.codeFinish(a, x.openCode())
	x.adminCall("POST", "/cancel-code", map[string]any{}, 200)
	x.codeState("CANCELLED")
	x.testCodeRequest(a, pairingcode.FinishPath, finish, 410, "PAIRING_CODE_UNAVAILABLE")
}

func TestCodePairingConcurrentFinishOnlyOnePeer(t *testing.T) {
	x := newRigMode(t, false)
	code := x.openCode()
	clients := []*http.Client{x.codeClient(), x.codeClient()}
	finishes := []pairingcode.Finish{x.codeFinish(clients[0], code), x.codeFinish(clients[1], code)}
	results := make(chan int, 2)
	for i, client := range clients {
		go func() {
			status, _, err := call(client, "POST", x.lan.URL+pairingcode.FinishPath, "", "", finishes[i])
			if err != nil {
				t.Error(err)
			}
			results <- status
		}()
	}
	a, b := <-results, <-results
	if min(a, b) != 200 || max(a, b) != 410 || len(x.codeState("ACTIVE")["peers"].([]any)) != 1 {
		t.Fatalf("concurrent finishes returned %d and %d, want one committed epoch", a, b)
	}
}

func TestCodePairingLimitsSurviveRotation(t *testing.T) {
	x := newRigMode(t, false)
	client := x.codeClient()
	for spent := 0; spent < startsGlobal; spent += startsPerCode {
		code := x.openCode()
		for i := 0; i < startsPerCode; i++ {
			if i == startsPerIP {
				// Loopback has one test source. Clear its bucket here to model
				// the remaining requests coming from a different LAN IP.
				x.s.mu.Lock()
				x.s.pairingCode.sources = make(map[netip.Addr]int)
				x.s.mu.Unlock()
			}
			finish := x.codeFinish(client, code)
			finish.Message = pairingcode.Encode(make([]byte, pairingcode.FinishSize))
			x.testCodeRequest(client, pairingcode.FinishPath, finish, 403, "PAIRING_PROOF_FAILED")
		}
		if v := x.codeState("LOCKED"); v["pairingCode"] != "" || v["codeRateLimited"] != true || v["codeAttemptsRemaining"] != float64(0) {
			t.Fatal("exhausted code still showed a secret or lacked lock feedback")
		}
	}
	code := x.openCode()
	_, next := x.codeInitiator(client, code, "")
	x.testCodeRequest(client, pairingcode.StartPath, next, 429, "RATE_LIMIT")
	if v := x.codeState("OPEN"); v["codeRateLimited"] != true || v["codeAttemptsRemaining"] != float64(0) {
		t.Fatal("replacement hid the cross-code throttle")
	}
	x.adminCall("POST", "/cancel-code", map[string]any{}, 200)
}

func TestCodePairingLostFinishRecoveredWithPin(t *testing.T) {
	x := newRigMode(t, false)
	code := x.openCode()
	var lost atomic.Int32
	var saved atomic.Bool
	lan := x.s.LAN()
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != pairingcode.FinishPath {
			lan.ServeHTTP(w, r)
			return
		}
		if !saved.Load() {
			t.Error("finish arrived before the secure-save callback")
		}
		recorder := httptest.NewRecorder()
		lan.ServeHTTP(recorder, r)
		if recorder.Code != 200 {
			t.Errorf("finish was not committed: %d", recorder.Code)
		}
		conn, _, err := http.NewResponseController(w).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		lost.Add(1)
		_ = conn.Close()
	}))
	srv.TLS = &tls.Config{MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13, Certificates: x.lan.TLS.Certificates}
	srv.StartTLS()
	defer srv.Close()
	var pending pairingcode.Pending
	_, err := pairingcode.Pair(context.Background(), srv.URL, x.device, code, x.sender, codePhone, func(p pairingcode.Pending) error {
		pending = p
		saved.Store(true)
		return nil
	})
	if err == nil || lost.Load() != 1 {
		t.Fatal("finish response was not dropped exactly once")
	}
	peers := x.codeState("ACTIVE")["peers"].([]any)
	if len(peers) != 1 {
		t.Fatal("lost response did not leave one committed peer")
	}
	epoch := peers[0].(map[string]any)["epoch"]
	x.restart()
	active, err := pairingcode.Recover(context.Background(), x.lan.URL, pending)
	if err != nil || active.Epoch != epoch || active.Sender != x.sender || active.Target != x.device {
		t.Fatalf("pinned health did not recover original epoch from disk: %v", err)
	}
	badPin := pending
	badPin.Pin = strings.Repeat("00", 32)
	if _, err := pairingcode.Recover(context.Background(), x.lan.URL, badPin); err == nil || !strings.Contains(err.Error(), "SPKI") {
		t.Fatalf("health accepted a mismatched pin: %v", err)
	}
	if v := x.codeState(""); len(v["peers"].([]any)) != 1 || v["paused"] != true || v["bound"] != "" {
		t.Fatal("recovery issued new authorization or changed target state")
	}
}

func TestCodePairingRejectsInvalidCertificateEvenWithValidPin(t *testing.T) {
	x := newRigMode(t, false)
	code := x.openCode()
	var pending pairingcode.Pending
	_, err := pairingcode.Pair(context.Background(), x.lan.URL, x.device, code, x.sender, codePhone, func(p pairingcode.Pending) error {
		pending = p
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	key := x.lan.TLS.Certificates[0].PrivateKey.(crypto.Signer)
	now := time.Now()
	for i, tc := range []struct {
		name, want string
		from, to   time.Time
		purpose    x509.ExtKeyUsage
	}{
		{"expired", "validity period", now.Add(-time.Hour), now.Add(-time.Minute), x509.ExtKeyUsageServerAuth},
		{"not yet valid", "validity period", now.Add(time.Minute), now.Add(time.Hour), x509.ExtKeyUsageServerAuth},
		{"client cert", "authentication usage", now.Add(-time.Hour), now.Add(time.Hour), x509.ExtKeyUsageClientAuth},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tmpl := &x509.Certificate{SerialNumber: big.NewInt(int64(i + 1)), NotBefore: tc.from, NotAfter: tc.to, KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{tc.purpose}}
			der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, key.Public(), key)
			if err != nil {
				t.Fatal(err)
			}
			leaf, err := x509.ParseCertificate(der)
			if err != nil || pairingcode.SPKI(leaf) != pending.Pin {
				t.Fatal("fixture certificate did not preserve authenticated pin")
			}
			var requests atomic.Int32
			srv := httptest.NewUnstartedServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { requests.Add(1) }))
			srv.TLS = &tls.Config{MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13, Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}}
			srv.StartTLS()
			defer srv.Close()
			_, err = pairingcode.Pair(context.Background(), srv.URL, "-", code, x.sender, codePhone, func(pairingcode.Pending) error {
				t.Error("invalid TLS reached pending-token storage")
				return nil
			})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("initial TLS allowed certificate: %v", err)
			}
			_, err = pairingcode.Recover(context.Background(), srv.URL, pending)
			if err == nil || !strings.Contains(err.Error(), tc.want) || requests.Load() != 0 {
				t.Fatalf("pinned recovery sent or accepted a credential over invalid TLS: %v", err)
			}
		})
	}
}
