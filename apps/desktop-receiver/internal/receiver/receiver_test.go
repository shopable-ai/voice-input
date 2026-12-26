package receiver

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

type rig struct {
	t                                                        *testing.T
	s                                                        *Server
	dir, device, admin, adapter, token, sender, epoch, claim string
	lan, local                                               *httptest.Server
	legacy                                                   bool
	openDesk                                                 bool
	openDeskAX                                               bool
}

func newRig(t *testing.T) *rig {
	t.Helper()
	return newRigMode(t, true)
}

func newRigMode(t *testing.T, legacy bool) *rig {
	t.Helper()
	return newRigWithAdapter(t, legacy, false)
}
func newRigWithAdapter(t *testing.T, legacy, openDesk bool) *rig {
	t.Helper()
	return newRigWithAdapterModes(t, legacy, openDesk, false)
}
func newRigWithAdapterModes(t *testing.T, legacy, openDesk, openDeskAX bool) *rig {
	t.Helper()
	x := &rig{t: t, dir: t.TempDir(), device: UUID(), admin: Secret(32), adapter: Secret(32), token: Secret(32), sender: UUID(), legacy: legacy, openDesk: openDesk, openDeskAX: openDeskAX}
	if e := os.Chmod(x.dir, 0700); e != nil {
		t.Fatal(e)
	}
	x.start()
	t.Cleanup(func() { x.lan.Close(); x.local.Close() })
	return x
}
func (x *rig) start() {
	x.t.Helper()
	var e error
	x.s, e = Open(x.dir, x.device, "test receiver", "test-pin", "https://test", x.admin, "")
	if e != nil {
		x.t.Fatal(e)
	}
	if x.legacy {
		x.s.EnableLegacyPairingFixture()
	}
	if x.openDeskAX {
		e = x.s.EnableOpenDeskExternal(x.adapter)
	} else if x.openDesk {
		e = x.s.EnableOpenDesk(x.adapter)
	} else {
		e = x.s.EnableExternalCandidate(x.adapter)
	}
	if e != nil {
		x.t.Fatal(e)
	}
	x.lan = httptest.NewUnstartedServer(x.s.LAN())
	x.lan.TLS = &tls.Config{MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13}
	x.lan.StartTLS()
	x.s.pin = pairingcode.SPKI(x.lan.Certificate())
	x.local = httptest.NewServer(x.s.Local())
	x.s.adminHost = strings.TrimPrefix(x.local.URL, "http://")
}
func (x *rig) restart() { x.lan.Close(); x.local.Close(); x.start() }
func call(client *http.Client, method, url, token, epoch string, body any) (int, []byte, error) {
	var b []byte
	if body != nil {
		if raw, ok := body.([]byte); ok {
			b = raw
		} else {
			b, _ = json.Marshal(body)
		}
	}
	r, e := http.NewRequest(method, url, bytes.NewReader(b))
	if e != nil {
		return 0, nil, e
	}
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	if epoch != "" {
		r.Header.Set("X-Voice-Pairing-Epoch", epoch)
	}
	res, e := client.Do(r)
	if e != nil {
		return 0, nil, e
	}
	defer res.Body.Close()
	b, e = io.ReadAll(res.Body)
	return res.StatusCode, b, e
}
func (x *rig) remote(method, path string, body any, want int) []byte {
	x.t.Helper()
	n, b, e := call(x.lan.Client(), method, x.lan.URL+path, x.token, x.epoch, body)
	if e != nil || n != want {
		x.t.Fatalf("%s %s: status %d want %d: %s (%v)", method, path, n, want, b, e)
	}
	return b
}
func (x *rig) adminCall(method, path string, body any, want int) []byte {
	x.t.Helper()
	n, b, e := call(x.local.Client(), method, x.local.URL+path, x.admin, "", body)
	if e != nil || n != want {
		x.t.Fatalf("admin %s: %d want %d %s %v", path, n, want, b, e)
	}
	return b
}
func object(t *testing.T, b []byte) map[string]any {
	t.Helper()
	var m map[string]any
	if e := json.Unmarshal(b, &m); e != nil {
		t.Fatal(e)
	}
	return m
}
func (x *rig) pair() {
	x.t.Helper()
	x.adminCall("POST", "/invite", map[string]any{}, 200)
	i := object(x.t, x.adminCall("GET", "/state", nil, 200))["invitation"].(map[string]any)
	c := Claim{1, i["inviteId"].(string), i["inviteSecret"].(string), x.sender, "phone", x.device, x.token}
	p := object(x.t, x.remote("POST", "/v1/pairing/claim", c, 202))
	x.claim = p["claimId"].(string)
	if p["state"] != "PENDING_LOCAL_APPROVAL" {
		x.t.Fatal(p)
	}
	if object(x.t, x.remote("POST", "/v1/pairing/claim", c, 202))["claimId"] != x.claim {
		x.t.Fatal("claim not idempotent")
	}
	x.remote("GET", "/v1/health", nil, 401)
	x.adminCall("POST", "/approve", map[string]any{"claimId": x.claim}, 200)
	p = object(x.t, x.remote("GET", "/v1/pairing/claims/"+x.claim, nil, 200))
	x.epoch = p["pairingEpoch"].(string)
	x.adminCall("POST", "/resume", map[string]any{}, 200)
}
func (x *rig) bind() {
	x.t.Helper()
	doc := object(x.t, x.adminCall("GET", "/state", nil, 200))["document"].(map[string]any)
	x.adminCall("POST", "/bind", map[string]any{"epoch": x.epoch, "revision": doc["revision"]}, 200)
}
func (x *rig) delivery(seq uint64, txt string) Delivery {
	return Delivery{
		Version: 1, ID: UUID(), Segment: UUID(), Sender: x.sender, Target: x.device, Epoch: x.epoch,
		Sequence: seq, Kind: "segment", Format: 1, Payload: txt, Hash: Hash(txt),
	}
}

func receipt(t *testing.T, b []byte) Receipt {
	t.Helper()
	var r Receipt
	if e := json.Unmarshal(b, &r); e != nil {
		t.Fatal(e)
	}
	return r
}
func (x *rig) document() Document {
	x.t.Helper()
	x.s.mu.Lock()
	defer x.s.mu.Unlock()
	return x.s.st.Doc
}
func (x *rig) undoReq(r Receipt) Undo {
	return Undo{1, UUID(), r.ID, x.device, x.epoch, r.Revision, r.Hash, r.Anchor}
}

func TestTLSProtocolControlledEditor(t *testing.T) {
	x := newRig(t)
	x.pair()
	x.bind()
	parts := []string{"# 标题\n\n", "- [ ] 中英 English 🕊\r\n", "> **甲乙甲**\n"}
	var rr []Receipt
	var ds []Delivery
	for j, p := range parts {
		d := x.delivery(uint64(j+1), p)
		ds = append(ds, d)
		r := receipt(t, x.remote("POST", segmentPath, d, 202))
		if r.State != "APPLIED" || r.Apply != "PROVED" || r.Anchor == nil || r.Anchor.Hash != Hash(p) {
			t.Fatal(r)
		}
		rr = append(rr, r)
	}
	if x.document().Text != strings.Join(parts, "") {
		t.Fatal("document byte mismatch")
	}
	dup := receipt(t, x.remote("POST", segmentPath, ds[1], 200))
	if dup.ReceiptID != rr[1].ReceiptID || dup.Revision != rr[1].Revision {
		t.Fatal("duplicate changed receipt")
	}
	d := ds[1]
	d.Payload = "changed"
	d.Hash = Hash(d.Payload)
	x.remote("POST", segmentPath, d, 409)
	x.remote("POST", segmentPath, x.delivery(2, "same sequence"), 409)
	u := x.undoReq(rr[0])
	x.remote("POST", segmentPath+"/"+rr[0].ID+"/undo", u, 409)
	u = x.undoReq(rr[2])
	r := receipt(t, x.remote("POST", segmentPath+"/"+rr[2].ID+"/undo", u, 200))
	if r.State != "UNDONE" || x.document().Text != parts[0]+parts[1] {
		t.Fatal("undo incorrect")
	}
	x.remote("POST", segmentPath+"/"+rr[2].ID+"/undo", u, 200)
	x.remote("GET", "/v1/voice-input/operations/"+u.Operation, nil, 200)
	if x.document().Text != parts[0]+parts[1] {
		t.Fatal("undo replay modified text")
	}
	x.restart()
	r = receipt(t, x.remote("POST", segmentPath, ds[1], 200))
	if r.ReceiptID != rr[1].ReceiptID || x.document().Text != parts[0]+parts[1] {
		t.Fatal("restart changed receipt/document")
	}
	health := object(t, x.remote("GET", "/v1/health", nil, 200))
	if health["applyReady"] != false || health["receiveReady"] != false {
		t.Fatal("restart retained consent")
	}
	x.remote("GET", "/v1/pairing/claims/"+x.claim, nil, 200)
}
func TestStrictWireAndAuthorization(t *testing.T) {
	x := newRig(t)
	x.pair()
	d := x.delivery(1, "正文")
	b, _ := json.Marshal(d)
	bad := [][]byte{append(append([]byte{}, b[:len(b)-1]...), []byte(`,"payload":"正文"}`)...), bytes.Replace(b, []byte(`"payload":"正文"`), []byte(`"payload":"\ud800"`), 1), bytes.Replace(b, []byte(`"payload":"正文"`), []byte(`"payload":"\udc00"`), 1), bytes.Replace(b, []byte(`"payload":"正文"`), []byte(`"Payload":"正文"`), 1), append(append([]byte{}, b...), []byte(` {}`)...), append(append([]byte{}, b[:len(b)-1]...), []byte(`,"execute":"evil"}`)...), bytes.Replace(b, []byte(`正文`), []byte{0xff}, 1)}
	for _, raw := range bad {
		x.remote("POST", segmentPath, raw, 400)
	}
	d.Payload = "\x00"
	d.Hash = Hash(d.Payload)
	x.remote("POST", segmentPath, d, 400)
	d.Payload = ""
	d.Hash = Hash(d.Payload)
	x.remote("POST", segmentPath, d, 400)
	d.Payload = strings.Repeat("a", maxPayload+1)
	d.Hash = Hash(d.Payload)
	x.remote("POST", segmentPath, d, 413)
	d.Payload = "valid"
	d.Hash = "wrong"
	x.remote("POST", segmentPath, d, 400)
	d.Hash = Hash(d.Payload)
	d.Target = UUID()
	x.remote("POST", segmentPath, d, 403)
	d.Target = x.device
	d.Version = 2
	x.remote("POST", segmentPath, d, 426)
	if len(x.s.st.Entries) != 0 {
		t.Fatal("invalid request persisted")
	}
	n, _, e := call(x.lan.Client(), "POST", x.lan.URL+segmentPath, Secret(32), x.epoch, x.delivery(1, "wrong token"))
	if e != nil || n != 401 {
		t.Fatal(n, e)
	}
	n, _, e = call(x.lan.Client(), "GET", x.lan.URL+"/v1/health", x.token, UUID(), nil)
	if e != nil || n != 403 {
		t.Fatal(n, e)
	}
	n, _, e = call(x.local.Client(), "GET", x.local.URL+"/state", "", "", nil)
	if e != nil || n != 401 {
		t.Fatal(n, e)
	}
	req, _ := http.NewRequest("GET", x.lan.URL+"/v1/device/info", nil)
	req.Header.Set("Origin", "https://evil.example")
	resp, e := x.lan.Client().Do(req)
	if e != nil {
		t.Fatal(e)
	}
	resp.Body.Close()
	if resp.StatusCode != 403 {
		t.Fatal(resp.StatusCode)
	}
	x.remote("GET", "/text/input", nil, 404)
	x.remote("POST", "/v1/execute", map[string]any{}, 404)
}
func TestConcurrentDuplicateAndSameText(t *testing.T) {
	x := newRig(t)
	x.pair()
	x.bind()
	d := x.delivery(1, "甲乙甲\n")
	var wg sync.WaitGroup
	statuses := make(chan int, 10)
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			n, _, e := call(x.lan.Client(), "POST", x.lan.URL+segmentPath, x.token, x.epoch, d)
			if e != nil {
				statuses <- 0
				return
			}
			statuses <- n
		}()
	}
	wg.Wait()
	close(statuses)
	news := 0
	for n := range statuses {
		if n == 202 {
			news++
		} else if n != 200 {
			t.Fatal(n)
		}
	}
	if news != 1 || x.document().Text != d.Payload {
		t.Fatal(news, x.document().Text)
	}
	x.remote("POST", segmentPath, x.delivery(3, d.Payload), 202)
	if x.document().Text != d.Payload+d.Payload {
		t.Fatal("same text was deduped")
	}
	x.remote("POST", segmentPath, x.delivery(2, "late"), 409)
}
func TestHeldCancelRevocationAndEditConflict(t *testing.T) {
	x := newRig(t)
	x.pair()
	d := x.delivery(1, "held")
	r := receipt(t, x.remote("POST", segmentPath, d, 202))
	if r.State != "RECEIVED" || !r.CopyOnly || x.document().Text != "" {
		t.Fatal(r)
	}
	if copyReceipt := receipt(t, x.remote("GET", segmentPath+"/"+d.ID, nil, 200)); copyReceipt != r {
		t.Fatal(copyReceipt)
	}
	if duplicate := receipt(t, x.remote("POST", segmentPath, d, 200)); duplicate != r {
		t.Fatal(duplicate)
	}
	u := x.undoReq(r)
	r = receipt(t, x.remote("POST", segmentPath+"/"+d.ID+"/undo", u, 200))
	if r.State != "CANCELLED" || r.CopyOnly {
		t.Fatal(r)
	}
	x.bind()
	d = x.delivery(2, "inserted")
	r = receipt(t, x.remote("POST", segmentPath, d, 202))
	x.adminCall("POST", "/unbind", map[string]any{}, 200)
	doc := x.document()
	x.adminCall("POST", "/save", map[string]any{"text": "user changed", "revision": doc.Revision}, 200)
	x.bind()
	x.remote("POST", segmentPath+"/"+d.ID+"/undo", x.undoReq(r), 409)
	if x.document().Text != "user changed" {
		t.Fatal("user edit lost")
	}
	x.s.mu.Lock()
	x.s.boundUntil = time.Now().Add(-time.Second)
	x.s.mu.Unlock()
	r = receipt(t, x.remote("POST", segmentPath, x.delivery(3, "lease expired"), 202))
	if r.State != "RECEIVED" || x.document().Text != "user changed" {
		t.Fatal("expired lease applied")
	}
	x.adminCall("POST", "/revoke", map[string]any{"epoch": x.epoch}, 200)
	x.remote("POST", segmentPath, x.delivery(4, "revoked"), 403)
	x.restart()
	x.remote("GET", "/v1/health", nil, 403)
}
func TestStoreFailureDoesNotAck(t *testing.T) {
	x := newRig(t)
	x.pair()
	x.bind()
	d := x.delivery(1, "must not disappear")
	x.s.mu.Lock()
	path := x.s.path
	x.s.path = filepath.Join(x.dir, "nonexistent", "state.json")
	x.s.mu.Unlock()
	x.remote("POST", segmentPath, d, 503)
	x.s.mu.Lock()
	if len(x.s.st.Entries) != 0 || x.s.st.Doc.Text != "" || !x.s.failed {
		t.Fatal("failed commit mutated state")
	}
	x.s.path = path
	x.s.mu.Unlock()
	x.restart()
	x.remote("GET", segmentPath+"/"+d.ID, nil, 404)
	x.adminCall("POST", "/resume", map[string]any{}, 200)
	x.bind()
	x.remote("POST", segmentPath, d, 202)
	if x.document().Text != d.Payload {
		t.Fatal("retry after store recovery lost text")
	}
}
func TestInviteExpiryAndUntrustedTLS(t *testing.T) {
	x := newRig(t)
	x.adminCall("POST", "/invite", map[string]any{}, 200)
	i := object(t, x.adminCall("GET", "/state", nil, 200))["invitation"].(map[string]any)
	x.s.mu.Lock()
	x.s.invite.Until = time.Now().Add(-time.Second)
	x.s.mu.Unlock()
	c := Claim{1, i["inviteId"].(string), i["inviteSecret"].(string), x.sender, "phone", x.device, x.token}
	x.remote("POST", "/v1/pairing/claim", c, 410)
	state := object(t, x.adminCall("GET", "/state", nil, 200))
	if state["pairingState"] != "EXPIRED" || state["invitation"] != nil || state["pending"] != nil {
		t.Fatal("expired invitation still exposed by local management")
	}
	x.adminCall("POST", "/approve", map[string]any{"claimId": UUID()}, 410)
	if _, e := http.Get(x.lan.URL + "/v1/device/info"); e == nil {
		t.Fatal("unknown certificate trusted")
	}
	client := &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{MaxVersion: tls.VersionTLS12}}}
	if _, e := client.Get(x.lan.URL + "/v1/device/info"); e == nil {
		t.Fatal("TLS 1.2 accepted")
	}
}

func TestLocalInputTestAuthorization(t *testing.T) {
	x := newRig(t)
	x.pair()
	revision := x.document().Revision
	a := map[string]any{"id": UUID(), "epoch": x.epoch, "revision": revision}
	x.adminCall("POST", "/input-test", a, 409)
	x.bind()
	x.remote("POST", "/input-test", a, 404)
	code, _, err := call(x.local.Client(), "POST", x.local.URL+"/input-test", x.adapter, "", a)
	if err != nil || code != 401 || x.document().Text != "" {
		t.Fatal("test route accepted a non-admin capability or changed the target")
	}
	first := x.adminCall("POST", "/input-test", a, 200)
	if retry := x.adminCall("POST", "/input-test", a, 200); !bytes.Equal(first, retry) {
		t.Fatal("same test request did not return the original receipt")
	}
	x.adminCall("POST", "/input-test", map[string]any{"id": UUID(), "epoch": x.epoch, "revision": revision}, 409)
	x.adminCall("POST", "/revoke", map[string]any{"epoch": x.epoch}, 200)
	x.adminCall("POST", "/input-test", a, 409)
	x.restart()
	if doc := x.document(); doc.Text != inputTestText || doc.Revision != revision+1 {
		t.Fatal("test text was not persisted exactly once")
	}
}

func TestLiteralDraftAndMarkdown(t *testing.T) {
	x := newRig(t)
	x.pair()
	x.bind()
	text := "# H1\n\n## H2\n### H3\n#### H4\n- list\n- [ ] todo\n> quote\n**bold**\n<script>not execution</script>\n打开应用 /bin/sh\n"
	d := x.delivery(1, text)
	d.Kind = "draft"
	r := receipt(t, x.remote("POST", segmentPath, d, 202))
	if r.State != "APPLIED" || x.document().Text != text {
		t.Fatal("draft changed")
	}
	r2 := receipt(t, x.remote("POST", segmentPath, x.delivery(2, "\n"), 202))
	if r2.State != "APPLIED" || x.document().Text != text+"\n" {
		t.Fatal("structure-only segment lost")
	}
	x.adminCall("POST", "/pause", map[string]any{}, 200)
	x.remote("POST", segmentPath, x.delivery(3, "paused"), 503)
}
