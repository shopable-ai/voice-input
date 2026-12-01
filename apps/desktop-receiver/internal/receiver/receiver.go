package receiver

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const maxBody = 256 << 10
const maxPayload = 64 << 10
const maxDocument = 4 << 20
const maxRecords = 10000
const maxStoredPayload = 64 << 20

var uuidRE = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
var scopes = []string{"receive", "query", "cancel", "self_revoke"}
var caps = []string{"receive", "copy", "controlled_editor"}

func UUID() string {
	var b [16]byte
	if _, e := rand.Read(b[:]); e != nil {
		panic(e)
	}
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	s := hex.EncodeToString(b[:])
	return s[:8] + "-" + s[8:12] + "-" + s[12:16] + "-" + s[16:20] + "-" + s[20:]
}
func Secret(n int) string {
	b := make([]byte, n)
	if _, e := rand.Read(b); e != nil {
		panic(e)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}
func Hash(s string) string   { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
func equal(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
func secretOK(s string, n int) bool {
	b, e := base64.RawURLEncoding.DecodeString(s)
	return e == nil && len(b) == n && base64.RawURLEncoding.EncodeToString(b) == s
}

type Delivery struct {
	Version  int    `json:"version"`
	ID       string `json:"deliveryId"`
	Segment  string `json:"segmentId"`
	Sender   string `json:"senderId"`
	Target   string `json:"targetDeviceId"`
	Epoch    string `json:"pairingEpoch"`
	Sequence uint64 `json:"sequence"`
	Kind     string `json:"kind"`
	Format   int    `json:"formatVersion"`
	Payload  string `json:"payload"`
	Hash     string `json:"payloadHash"`
}
type Anchor struct {
	Document   string `json:"documentId"`
	Generation uint64 `json:"documentGeneration"`
	Revision   uint64 `json:"revision"`
	Start      int    `json:"rangeStart"`
	End        int    `json:"rangeEnd"`
	Unit       string `json:"rangeUnit"`
	Hash       string `json:"rangeHash"`
	Target     string `json:"targetRef"`
}
type Receipt struct {
	Version   int     `json:"version"`
	ID        string  `json:"deliveryId"`
	Segment   string  `json:"segmentId"`
	Sender    string  `json:"senderId"`
	Target    string  `json:"targetDeviceId"`
	Epoch     string  `json:"pairingEpoch"`
	Sequence  uint64  `json:"sequence"`
	Hash      string  `json:"payloadHash"`
	ReceiptID string  `json:"receiptId"`
	State     string  `json:"state"`
	Revision  uint64  `json:"revision"`
	Apply     string  `json:"applyStatus"`
	Anchor    *Anchor `json:"appliedAnchor,omitempty"`
}
type Undo struct {
	Version   int     `json:"version"`
	Operation string  `json:"operationId"`
	Delivery  string  `json:"deliveryId"`
	Target    string  `json:"targetDeviceId"`
	Epoch     string  `json:"pairingEpoch"`
	Revision  uint64  `json:"expectedReceiptRevision"`
	Hash      string  `json:"payloadHash"`
	Anchor    *Anchor `json:"appliedAnchor,omitempty"`
}
type Operation struct {
	Request Undo    `json:"request"`
	Receipt Receipt `json:"receipt"`
}
type Peer struct {
	Sender    string `json:"senderId"`
	Name      string `json:"name"`
	Epoch     string `json:"pairingEpoch"`
	TokenHash string `json:"tokenHash"`
	Claim     string `json:"claimId"`
	Revoked   bool   `json:"revoked"`
	Max       uint64 `json:"maxSequence"`
}
type Entry struct {
	Ordinal  uint64   `json:"ordinal"`
	Delivery Delivery `json:"delivery"`
	Receipt  Receipt  `json:"receipt"`
	ExternalSession string `json:"externalSession,omitempty"`
	ExternalIntent *externalIntent `json:"externalIntent,omitempty"`
}
type Document struct {
	ID         string `json:"id"`
	Generation uint64 `json:"generation"`
	Revision   uint64 `json:"revision"`
	Text       string `json:"text"`
}
type State struct {
	Ordinal uint64               `json:"ordinal"`
	Device  string               `json:"device"`
	Peers   map[string]Peer      `json:"peers"`
	Entries map[string]Entry     `json:"entries"`
	Ops     map[string]Operation `json:"operations"`
	Doc     Document             `json:"document"`
}
type Claim struct {
	Version int    `json:"version"`
	Invite  string `json:"inviteId"`
	Secret  string `json:"inviteSecret"`
	Sender  string `json:"senderId"`
	Name    string `json:"senderName"`
	Target  string `json:"targetDeviceId"`
	Token   string `json:"clientToken"`
}
type Invitation struct {
	ID        string
	Secret    string
	Until     time.Time
	ClaimID   string
	Sender    string
	Name      string
	TokenHash string
}
type peerRate struct {
	since time.Time
	count int
}
type Server struct {
	external *externalLease
	externalToken string // initialized before listeners start; never persisted
	peerRates  map[string]peerRate
	boundUntil time.Time
	mu         sync.Mutex
	path       string
	st         State
	failed     bool
	paused     bool
	bound      string
	invite     *Invitation
	name       string
	pin        string
	endpoint   string
	adminToken string
	adminHost  string
	window     time.Time
	attempts   int
	sources    map[string]int
	slots      chan struct{}
}

// Open loads a private, exclusively locked state directory. The caller holds the process lock.
func Open(dir, device, name, pin, endpoint, adminToken, adminHost string) (*Server, error) {
	s := &Server{path: filepath.Join(dir, "state.json"), name: name, pin: pin, endpoint: endpoint, adminToken: adminToken, adminHost: adminHost, paused: true, slots: make(chan struct{}, 32), peerRates: map[string]peerRate{}}
	info, e := os.Lstat(s.path)
	if e == nil {
		if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 128<<20 {
			return nil, errors.New("unsafe state file")
		}
		b, e := os.ReadFile(s.path)
		if e != nil {
			return nil, e
		}
		if e = json.Unmarshal(b, &s.st); e != nil {
			return nil, e
		}
		if s.st.Device != device || s.st.Peers == nil || s.st.Entries == nil || s.st.Ops == nil || !uuidRE.MatchString(s.st.Doc.ID) {
			return nil, errors.New("state identity/schema mismatch")
		}
		return s, nil
	}
	if !os.IsNotExist(e) {
		return nil, e
	}
	s.st = State{Device: device, Peers: map[string]Peer{}, Entries: map[string]Entry{}, Ops: map[string]Operation{}, Doc: Document{ID: UUID(), Generation: 1, Revision: 1}}
	if !s.commit(s.st) {
		return nil, errors.New("initialize state failed")
	}
	return s, nil
}
func clone(st State) State {
	n := st
	n.Peers = make(map[string]Peer, len(st.Peers))
	for k, v := range st.Peers {
		n.Peers[k] = v
	}
	n.Entries = make(map[string]Entry, len(st.Entries))
	for k, v := range st.Entries {
		n.Entries[k] = v
	}
	n.Ops = make(map[string]Operation, len(st.Ops))
	for k, v := range st.Ops {
		n.Ops[k] = v
	}
	return n
}

// Never acknowledge an uncertain disk commit. Freeze writes and restart/reconcile instead.
func (s *Server) commit(n State) bool {
	if s.failed {
		return false
	}
	e := func() error {
		f, e := os.CreateTemp(filepath.Dir(s.path), ".state-")
		if e != nil {
			return e
		}
		defer os.Remove(f.Name())
		defer f.Close()
		b, e := json.Marshal(n)
		if e != nil {
			return e
		}
		if len(b) > 128<<20 {
			return errors.New("state exceeds snapshot capacity")
		}
		if _, e = f.Write(b); e != nil {
			return e
		}
		if e = f.Sync(); e != nil {
			return e
		}
		if e = f.Close(); e != nil {
			return e
		}
		if e = os.Rename(f.Name(), s.path); e != nil {
			return e
		}
		d, e := os.Open(filepath.Dir(s.path))
		if e != nil {
			return e
		}
		defer d.Close()
		return d.Sync()
	}()
	if e != nil {
		s.failed = true
		s.bound = ""
		return false
	}
	s.st = n
	return true
}
func send(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, code string) {
	send(w, status, map[string]any{"version": 1, "error": map[string]any{"code": code, "retryable": status == 429 || status == 503 || status == 507, "requestId": UUID(), "message": code}})
}
func read(w http.ResponseWriter, r *http.Request, out any, keys ...string) bool {
	if r.Header.Get("Content-Type") != "application/json" || r.Header.Get("Content-Encoding") != "" {
		fail(w, 415, "UNSUPPORTED_MEDIA")
		return false
	}
	limit := int64(maxBody)
	if r.URL.Path == "/save" {
		limit = 24 << 20
	}
	b, e := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if e != nil {
		fail(w, 413, "PAYLOAD_TOO_LARGE")
		return false
	}
	if !utf8.Valid(b) || !validStrings(b) || !uniqueJSON(b) {
		fail(w, 400, "INVALID_REQUEST")
		return false
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(b, &fields) != nil || fields == nil {
		fail(w, 400, "INVALID_REQUEST")
		return false
	}
	allowed := map[string]bool{}
	for _, k := range keys {
		allowed[k] = true
	}
	if r.URL.Path == "/save" {
		if _, ok := fields["text"]; !ok {
			fail(w, 400, "INVALID_REQUEST")
			return false
		}
	}
	for k, v := range fields {
		if !allowed[k] || string(v) == "null" {
			fail(w, 400, "INVALID_REQUEST")
			return false
		}
	}
	if raw, ok := fields["appliedAnchor"]; ok {
		var anchor map[string]json.RawMessage
		if json.Unmarshal(raw, &anchor) != nil || len(anchor) != 8 {
			fail(w, 400, "INVALID_REQUEST")
			return false
		}
		for _, key := range []string{"documentId", "documentGeneration", "revision", "rangeStart", "rangeEnd", "rangeUnit", "rangeHash", "targetRef"} {
			if v, ok := anchor[key]; !ok || string(v) == "null" {
				fail(w, 400, "INVALID_REQUEST")
				return false
			}
		}
	}
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if d.Decode(out) != nil {
		fail(w, 400, "INVALID_REQUEST")
		return false
	}
	return true
}

// encoding/json accepts invalid UTF-16 escapes; reject unpaired surrogates before decoding.
func validStrings(b []byte) bool {
	in := false
	for i := 0; i < len(b); i++ {
		switch b[i] {
		case '"':
			in = !in
		case '\\':
			if !in {
				continue
			}
			i++
			if i >= len(b) {
				return false
			}
			if b[i] != 'u' {
				continue
			}
			if i+4 >= len(b) {
				return false
			}
			v, e := strconv.ParseUint(string(b[i+1:i+5]), 16, 16)
			if e != nil {
				return false
			}
			i += 4
			if v >= 0xdc00 && v <= 0xdfff {
				return false
			}
			if v >= 0xd800 && v <= 0xdbff {
				if i+6 >= len(b) || b[i+1] != '\\' || b[i+2] != 'u' {
					return false
				}
				lo, e := strconv.ParseUint(string(b[i+3:i+7]), 16, 16)
				if e != nil || lo < 0xdc00 || lo > 0xdfff {
					return false
				}
				i += 6
			}
		}
	}
	return !in
}
func uniqueJSON(b []byte) bool {
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	var parse func(int) bool
	parse = func(depth int) bool {
		if depth > 16 {
			return false
		}
		t, e := d.Token()
		if e != nil {
			return false
		}
		switch t {
		case json.Delim('{'):
			seen := map[string]bool{}
			for d.More() {
				k, e := d.Token()
				key, ok := k.(string)
				if e != nil || !ok || seen[key] {
					return false
				}
				seen[key] = true
				if !parse(depth + 1) {
					return false
				}
			}
			t, e = d.Token()
			return e == nil && t == json.Delim('}')
		case json.Delim('['):
			for d.More() {
				if !parse(depth + 1) {
					return false
				}
			}
			t, e = d.Token()
			return e == nil && t == json.Delim(']')
		default:
			return true
		}
	}
	if !parse(0) {
		return false
	}
	_, e := d.Token()
	return e == io.EOF
}
func bearer(r *http.Request) string {
	a := r.Header.Get("Authorization")
	if !strings.HasPrefix(a, "Bearer ") {
		return ""
	}
	return strings.TrimPrefix(a, "Bearer ")
}
func (s *Server) peer(w http.ResponseWriter, r *http.Request, recoverEpoch bool) (Peer, bool) {
	t := bearer(r)
	if !secretOK(t, 32) {
		fail(w, 401, "AUTH_REQUIRED")
		return Peer{}, false
	}
	h := Hash(t)
	for _, p := range s.st.Peers {
		if equal(p.TokenHash, h) {
			if p.Revoked {
				fail(w, 403, "EPOCH_REVOKED")
				return Peer{}, false
			}
			ep := r.Header.Get("X-Voice-Pairing-Epoch")
			if ep != p.Epoch && !(recoverEpoch && ep == "") {
				fail(w, 403, "EPOCH_REVOKED")
				return Peer{}, false
			}
			now := time.Now()
			rate := s.peerRates[p.Epoch]
			if now.Sub(rate.since) >= time.Second {
				rate = peerRate{since: now}
			}
			if rate.count >= 20 {
				w.Header().Set("Retry-After", "1")
				fail(w, 429, "RATE_LIMIT")
				return Peer{}, false
			}
			rate.count++
			s.peerRates[p.Epoch] = rate
			return p, true
		}
	}
	fail(w, 401, "INVALID_TOKEN")
	return Peer{}, false
}
func (s *Server) rate(r *http.Request) bool {
	now := time.Now()
	if now.Sub(s.window) >= time.Minute {
		s.window = now
		s.attempts = 0
		s.sources = map[string]int{}
	}
	ip, _, _ := net.SplitHostPort(r.RemoteAddr)
	if s.attempts >= 20 || s.sources[ip] >= 5 {
		return false
	}
	s.attempts++
	s.sources[ip]++
	return true
}
func (s *Server) inviteValid() bool { return s.invite != nil && time.Now().Before(s.invite.Until) }
func (s *Server) LAN() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case s.slots <- struct{}{}:
			defer func() { <-s.slots }()
		default:
			fail(w, 429, "RATE_LIMIT")
			return
		}
		if r.TLS == nil || r.TLS.Version != 0x0304 || r.Header.Get("Origin") != "" || r.URL.RawQuery != "" {
			fail(w, 403, "SCOPE_DENIED")
			return
		}
		if r.Method == "POST" {
			limit := int64(maxBody)
			if r.URL.Path == "/save" && r.TLS == nil {
				limit = 24 << 20
			}
			b, e := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
			if e != nil {
				fail(w, 413, "PAYLOAD_TOO_LARGE")
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(b))
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.bound != "" && time.Now().After(s.boundUntil) {
			s.bound = ""
		}
		if s.failed {
			fail(w, 503, "NOT_READY")
			return
		}
		path := r.URL.Path
		switch {
		case r.Method == "GET" && path == "/v1/device/info":
			send(w, 200, map[string]any{"version": 1, "deviceId": s.st.Device, "name": s.name, "capabilities": caps, "pairingOpen": s.inviteValid()})
		case r.Method == "POST" && path == "/v1/pairing/claim":
			s.claim(w, r)
		case r.Method == "GET" && strings.HasPrefix(path, "/v1/pairing/claims/"):
			s.claimStatus(w, r, strings.TrimPrefix(path, "/v1/pairing/claims/"))
		case r.Method == "GET" && path == "/v1/health":
			p, ok := s.peer(w, r, true)
			if ok {
				send(w, 200, map[string]any{"version": 1, "deviceId": s.st.Device, "senderId": p.Sender, "pairingEpoch": p.Epoch, "receiveReady": !s.paused, "applyReady": !s.paused && (s.bound == p.Epoch || s.externalReady(p.Epoch)), "capabilities": caps})
			}
		case r.Method == "POST" && path == "/v1/voice-input/segments":
			p, ok := s.peer(w, r, false)
			if ok {
				s.receive(w, r, p)
			}
		case strings.HasPrefix(path, "/v1/voice-input/segments/"):
			p, ok := s.peer(w, r, false)
			if !ok {
				return
			}
			id := strings.TrimPrefix(path, "/v1/voice-input/segments/")
			if r.Method == "POST" && strings.HasSuffix(id, "/undo") {
				s.undo(w, r, p, strings.TrimSuffix(id, "/undo"))
				return
			}
			if r.Method == "GET" {
				if x, ok := s.st.Entries[p.Epoch+"/"+id]; ok {
					send(w, 200, x.Receipt)
					return
				}
			}
			fail(w, 404, "NOT_FOUND")
		case r.Method == "GET" && strings.HasPrefix(path, "/v1/voice-input/operations/"):
			p, ok := s.peer(w, r, false)
			if ok {
				if o, ok := s.st.Ops[p.Epoch+"/"+strings.TrimPrefix(path, "/v1/voice-input/operations/")]; ok {
					send(w, 200, o.Receipt)
				} else {
					fail(w, 404, "NOT_FOUND")
				}
			}
		case r.Method == "POST" && path == "/v1/pairing/revoke":
			p, ok := s.peer(w, r, false)
			if !ok {
				return
			}
			var x struct {
				Operation string `json:"operationId"`
				Epoch     string `json:"pairingEpoch"`
			}
			if !read(w, r, &x, "operationId", "pairingEpoch") {
				return
			}
			if !uuidRE.MatchString(x.Operation) || x.Epoch != p.Epoch {
				fail(w, 400, "INVALID_REQUEST")
				return
			}
			if !s.revoke(p.Epoch) {
				fail(w, 503, "NOT_READY")
				return
			}
			send(w, 200, map[string]any{"state": "REVOKED", "pairingEpoch": p.Epoch})
		default:
			fail(w, 404, "NOT_FOUND")
		}
	})
}
func (s *Server) claim(w http.ResponseWriter, r *http.Request) {
	if !s.rate(r) {
		w.Header().Set("Retry-After", "60")
		fail(w, 429, "RATE_LIMIT")
		return
	}
	var c Claim
	if !read(w, r, &c, "version", "inviteId", "inviteSecret", "senderId", "senderName", "targetDeviceId", "clientToken") {
		return
	}
	if c.Version != 1 {
		fail(w, 426, "VERSION_UNSUPPORTED")
		return
	}
	if !uuidRE.MatchString(c.Sender) || c.Target != s.st.Device || c.Name == "" || len(c.Name) > 128 || !secretOK(c.Token, 32) {
		fail(w, 400, "INVALID_REQUEST")
		return
	}
	if !s.inviteValid() || c.Invite != s.invite.ID || !equal(c.Secret, s.invite.Secret) {
		fail(w, 410, "INVITE_EXPIRED")
		return
	}
	i := s.invite
	h := Hash(c.Token)
	if i.ClaimID != "" {
		if i.Sender != c.Sender || !equal(i.TokenHash, h) || i.Name != c.Name {
			fail(w, 409, "ID_CONFLICT")
			return
		}
	} else {
		for _, p := range s.st.Peers {
			if equal(p.TokenHash, h) {
				fail(w, 409, "ID_CONFLICT")
				return
			}
		}
		i.ClaimID = UUID()
		i.Sender = c.Sender
		i.Name = c.Name
		i.TokenHash = h
	}
	send(w, 202, map[string]any{"claimId": i.ClaimID, "state": "PENDING_LOCAL_APPROVAL", "expiresInSeconds": int(time.Until(i.Until).Seconds())})
}
func (s *Server) claimStatus(w http.ResponseWriter, r *http.Request, id string) {
	t := bearer(r)
	if !secretOK(t, 32) {
		fail(w, 401, "AUTH_REQUIRED")
		return
	}
	h := Hash(t)
	for _, p := range s.st.Peers {
		if p.Claim == id && equal(p.TokenHash, h) {
			if p.Revoked {
				fail(w, 403, "EPOCH_REVOKED")
				return
			}
			send(w, 200, map[string]any{"state": "ACTIVE", "pairingEpoch": p.Epoch, "senderId": p.Sender, "targetDeviceId": s.st.Device, "scopes": scopes})
			return
		}
	}
	if s.inviteValid() && s.invite.ClaimID == id && equal(s.invite.TokenHash, h) {
		send(w, 200, map[string]any{"state": "PENDING_LOCAL_APPROVAL"})
		return
	}
	fail(w, 404, "NOT_FOUND")
}
func (s *Server) revoke(epoch string) bool {
	p, ok := s.st.Peers[epoch]
	if !ok {
		return false
	}
	n := clone(s.st)
	p.Revoked = true
	n.Peers[epoch] = p
	if !s.commit(n) {
		return false
	}
	if s.bound == epoch {
		s.bound = ""
	}
	return true
}
func (s *Server) receive(w http.ResponseWriter, r *http.Request, p Peer) {
	var d Delivery
	if !read(w, r, &d, "version", "deliveryId", "segmentId", "senderId", "targetDeviceId", "pairingEpoch", "sequence", "kind", "formatVersion", "payload", "payloadHash") {
		return
	}
	if d.Version != 1 || d.Format != 1 {
		fail(w, 426, "VERSION_UNSUPPORTED")
		return
	}
	if d.Sender != p.Sender || d.Target != s.st.Device || d.Epoch != p.Epoch {
		fail(w, 403, "TARGET_MISMATCH")
		return
	}
	if !uuidRE.MatchString(d.ID) || !uuidRE.MatchString(d.Segment) || d.Sequence == 0 || d.Sequence > 9007199254740991 || (d.Kind != "segment" && d.Kind != "draft") || d.Payload == "" || strings.ContainsRune(d.Payload, 0) {
		fail(w, 400, "INVALID_REQUEST")
		return
	}
	if len(d.Payload) > maxPayload {
		fail(w, 413, "PAYLOAD_TOO_LARGE")
		return
	}
	if d.Hash != Hash(d.Payload) {
		fail(w, 400, "HASH_MISMATCH")
		return
	}
	k := p.Epoch + "/" + d.ID
	if old, ok := s.st.Entries[k]; ok {
		if old.Delivery != d {
			fail(w, 409, "ID_CONFLICT")
			return
		}
		send(w, 200, old.Receipt)
		return
	}
	if s.paused {
		fail(w, 503, "NOT_READY")
		return
	}
	if d.Sequence <= p.Max {
		for _, entry := range s.st.Entries {
			if entry.Delivery.Epoch == p.Epoch && entry.Delivery.Sequence == d.Sequence {
				fail(w, 409, "SEQUENCE_CONFLICT")
				return
			}
		}
		fail(w, 409, "STALE_SEQUENCE")
		return
	}
	total := len(d.Payload)
	for _, e := range s.st.Entries {
		total += len(e.Delivery.Payload)
	}
	if len(s.st.Entries) >= maxRecords || total > maxStoredPayload {
		fail(w, 507, "STORE_FULL")
		return
	}
	rc := Receipt{Version: 1, ID: d.ID, Segment: d.Segment, Sender: d.Sender, Target: d.Target, Epoch: d.Epoch, Sequence: d.Sequence, Hash: d.Hash, ReceiptID: UUID(), State: "RECEIVED", Revision: 1, Apply: "NOT_REQUESTED"}
	n := clone(s.st)
	p.Max = d.Sequence
	n.Peers[p.Epoch] = p
	n.Ordinal++
	entry := Entry{Ordinal: n.Ordinal, Delivery: d, Receipt: rc}
	if s.externalActive(p.Epoch) { entry.ExternalSession = s.external.ID }
	n.Entries[k] = entry
	if !s.commit(n) {
		fail(w, 503, "NOT_READY")
		return
	}
	if entry.ExternalSession == "" && s.bound == p.Epoch && len(s.st.Doc.Text)+len(d.Payload) <= maxDocument {
		n = clone(s.st)
		start := len(n.Doc.Text)
		n.Doc.Text += d.Payload
		n.Doc.Revision++
		rc.State = "APPLIED"
		rc.Apply = "PROVED"
		rc.Revision++
		rc.Anchor = &Anchor{Document: n.Doc.ID, Generation: n.Doc.Generation, Revision: n.Doc.Revision, Start: start, End: len(n.Doc.Text), Unit: "utf8_bytes", Hash: d.Hash, Target: "controlled-editor"}
		n.Entries[k] = Entry{Ordinal: n.Entries[k].Ordinal, Delivery: d, Receipt: rc}
		if !s.commit(n) {
			fail(w, 503, "NOT_READY")
			return
		}
	}
	send(w, 202, rc)
}
func (s *Server) undo(w http.ResponseWriter, r *http.Request, p Peer, id string) {
	var u Undo
	if !read(w, r, &u, "version", "operationId", "deliveryId", "targetDeviceId", "pairingEpoch", "expectedReceiptRevision", "payloadHash", "appliedAnchor") {
		return
	}
	if u.Version != 1 {
		fail(w, 426, "VERSION_UNSUPPORTED")
		return
	}
	if !uuidRE.MatchString(u.Operation) || u.Delivery != id || u.Target != s.st.Device || u.Epoch != p.Epoch {
		fail(w, 400, "INVALID_REQUEST")
		return
	}
	opKey := p.Epoch + "/" + u.Operation
	if o, ok := s.st.Ops[opKey]; ok {
		a, _ := json.Marshal(o.Request)
		b, _ := json.Marshal(u)
		if !bytes.Equal(a, b) {
			fail(w, 409, "ID_CONFLICT")
			return
		}
		send(w, 200, o.Receipt)
		return
	}
	if len(s.st.Ops) >= maxRecords {
		fail(w, 507, "STORE_FULL")
		return
	}
	key := p.Epoch + "/" + id
	x, ok := s.st.Entries[key]
	if !ok {
		fail(w, 404, "NOT_FOUND")
		return
	}
	rc := x.Receipt
	if rc.Revision != u.Revision || rc.Hash != u.Hash {
		fail(w, 409, "ANCHOR_CONFLICT")
		return
	}
	n := clone(s.st)
	switch rc.State {
	case "RECEIVED":
		rc.State = "CANCELLED"
		rc.Apply = "CANCELLED"
	case "APPLIED":
		if rc.Anchor != nil && rc.Anchor.Target == "vscode" {
			s.externalUndo(w, p, key, opKey, x, u)
			return
		}
		a := rc.Anchor
		if s.paused || s.bound != p.Epoch || a == nil || u.Anchor == nil || *a != *u.Anchor || a.Document != n.Doc.ID || a.Generation != n.Doc.Generation || a.Revision != n.Doc.Revision || a.Start < 0 || a.End != len(n.Doc.Text) || a.Start > a.End || Hash(n.Doc.Text[a.Start:a.End]) != a.Hash {
			fail(w, 409, "ANCHOR_CONFLICT")
			return
		}
		n.Doc.Text = n.Doc.Text[:a.Start]
		n.Doc.Revision++
		rc.State = "UNDONE"
		rc.Apply = "UNDONE"
	default:
		fail(w, 409, "ANCHOR_CONFLICT")
		return
	}
	rc.Revision++
	x.Receipt = rc
	n.Entries[key] = x
	n.Ops[opKey] = Operation{u, rc}
	if !s.commit(n) {
		fail(w, 503, "NOT_READY")
		return
	}
	send(w, 200, rc)
}

// Local UI has an independent loopback listener, exact Host and a per-process capability.
func (s *Server) Local() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != s.adminHost || r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+s.adminHost {
			fail(w, 403, "SCOPE_DENIED")
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Method == "GET" && r.URL.Path == "/" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = io.WriteString(w, editorHTML)
			return
		}
		token := s.adminToken
		if strings.HasPrefix(r.URL.Path, "/external/") { token = s.externalToken }
		if !equal(bearer(r), token) || token == "" {
			fail(w, 401, "AUTH_REQUIRED")
			return
		}
		if r.Method == "POST" {
			limit := int64(maxBody)
			if r.URL.Path == "/save" && r.TLS == nil {
				limit = 24 << 20
			}
			b, e := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
			if e != nil {
				fail(w, 413, "PAYLOAD_TOO_LARGE")
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(b))
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.bound != "" && time.Now().After(s.boundUntil) {
			s.bound = ""
		}
		if s.failed {
			fail(w, 503, "NOT_READY")
			return
		}
		if strings.HasPrefix(r.URL.Path, "/external/") {
			s.externalLocal(w,r)
			return
		}
		if r.Method == "GET" && r.URL.Path == "/state" {
			if s.bound != "" {
				s.boundUntil = time.Now().Add(5 * time.Second)
			}
			peers := []map[string]any{}
			for _, p := range s.st.Peers {
				if !p.Revoked {
					peers = append(peers, map[string]any{"senderId": p.Sender, "name": p.Name, "epoch": p.Epoch})
				}
			}
			v := map[string]any{"paused": s.paused, "bound": s.bound, "document": s.st.Doc, "peers": peers, "deviceId": s.st.Device, "endpoint": s.endpoint}
			if s.externalActive("") { v["externalTarget"] = "VS Code (explicit document binding)"; v["externalEpoch"] = s.external.Epoch }
			recent := make([]Entry, 0, len(s.st.Entries))
			for _, entry := range s.st.Entries {
				recent = append(recent, entry)
			}
			sort.Slice(recent, func(i, j int) bool { return recent[i].Ordinal > recent[j].Ordinal })
			if len(recent) > 0 {
				v["latest"] = map[string]any{"payload": recent[0].Delivery.Payload, "state": recent[0].Receipt.State, "applyStatus": recent[0].Receipt.Apply, "deliveryId": recent[0].Delivery.ID}
			}
			if s.inviteValid() {
				i := s.invite
				v["invitation"] = map[string]any{"version": 1, "endpoint": s.endpoint, "targetDeviceId": s.st.Device, "pin": s.pin, "inviteId": i.ID, "inviteSecret": i.Secret}
				if i.ClaimID != "" {
					v["pending"] = map[string]any{"claimId": i.ClaimID, "senderId": i.Sender, "name": i.Name}
				}
			}
			send(w, 200, v)
			return
		}
		if r.Method != "POST" {
			fail(w, 404, "NOT_FOUND")
			return
		}
		var a struct {
			Epoch    string `json:"epoch"`
			Claim    string `json:"claimId"`
			Text     string `json:"text"`
			Revision uint64 `json:"revision"`
		}
		if !read(w, r, &a, "epoch", "claimId", "text", "revision") {
			return
		}
		switch r.URL.Path {
		case "/invite":
			s.invite = &Invitation{ID: UUID(), Secret: Secret(16), Until: time.Now().Add(120 * time.Second)}
		case "/deny":
			s.invite = nil
		case "/approve":
			if !s.inviteValid() || s.invite.ClaimID == "" || s.invite.ClaimID != a.Claim || len(s.st.Peers) >= 128 {
				fail(w, 409, "ID_CONFLICT")
				return
			}
			i := s.invite
			n := clone(s.st)
			ep := UUID()
			for k, p := range n.Peers {
				if p.Sender == i.Sender && !p.Revoked {
					p.Revoked = true
					n.Peers[k] = p
					if s.bound == k {
						s.bound = ""
					}
				}
			}
			n.Peers[ep] = Peer{Sender: i.Sender, Name: i.Name, Epoch: ep, TokenHash: i.TokenHash, Claim: i.ClaimID}
			if !s.commit(n) {
				fail(w, 503, "NOT_READY")
				return
			}
			s.invite = nil
		case "/resume":
			s.paused = false
		case "/pause":
			s.paused = true
			s.bound = ""
			s.external = nil
		case "/bind":
			p, ok := s.st.Peers[a.Epoch]
			if s.paused || !ok || p.Revoked || a.Revision != s.st.Doc.Revision || s.externalActive("") {
				fail(w, 409, "ANCHOR_CONFLICT")
				return
			}
			s.bound = a.Epoch
			s.boundUntil = time.Now().Add(5 * time.Second)
		case "/unbind":
			s.bound = ""
			s.external = nil
		case "/revoke":
			if !s.revoke(a.Epoch) {
				fail(w, 409, "ID_CONFLICT")
				return
			}
		case "/save":
			if s.bound != "" || s.st.Doc.Revision != a.Revision || len(a.Text) > maxDocument || strings.ContainsRune(a.Text, 0) {
				fail(w, 409, "ANCHOR_CONFLICT")
				return
			}
			n := clone(s.st)
			n.Doc.Text = a.Text
			n.Doc.Revision++
			if !s.commit(n) {
				fail(w, 503, "NOT_READY")
				return
			}
		default:
			fail(w, 404, "NOT_FOUND")
			return
		}
		send(w, 200, map[string]bool{"ok": true})
	})
}

const editorHTML = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice Input Receiver</title><style>body{font:15px system-ui;max-width:840px;margin:32px auto;padding:0 16px;color:#202124}button,select{padding:8px;margin:4px}textarea{width:100%;height:45vh;box-sizing:border-box;font:16px monospace;padding:12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f4f4;padding:12px}small{color:#555}</style><h2>Voice Input Receiver</h2><p id="status">等待本地授权</p><button onclick="act('/resume')">启用接收</button><button onclick="act('/pause')">暂停</button><button onclick="act('/invite')">配对邀请</button><pre id="invite" hidden></pre><p id="pending"></p><button id="approve" hidden>批准此手机</button><button onclick="act('/deny')">废弃邀请</button><p><select id="peers"></select><button onclick="bindPeer()">绑定至本文稿末尾</button><button onclick="act('/unbind')">解除绑定</button><button onclick="revokePeer()">撤销授权</button></p><small>本文稿绑定只追加到本应用。外部 VS Code 需在编辑器中明确绑定；未知效果不会自动重放。解除本文稿绑定后可编辑并保存。</small><textarea id="doc" readonly></textarea><button id="save" onclick="saveDoc()">保存本地编辑</button><button onclick="copyDoc()">复制文稿</button><details><summary>最近接收内容</summary><p id="latestState"></p><pre id="latest"></pre><button onclick="copyLatest()">复制最近接收</button></details><p id="error" role="status"></p><script>const token=location.hash.slice(1);history.replaceState(null,'',location.pathname);let state=null,dirty=false,busy=false,refreshing=false,requestGeneration=0;const $=id=>document.getElementById(id);async function req(path,data){const r=await fetch(path,{method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),cache:'no-store'});const j=await r.json();if(!r.ok)throw Error(j.error.code);return j}async function refresh(){if(busy||refreshing)return;refreshing=true;const g=requestGeneration;try{const v=await req('/state');if(g!==requestGeneration)return;const previous=$('peers').value;const p=$('peers');p.replaceChildren(...v.peers.map(x=>{const o=document.createElement('option');o.value=x.epoch;o.textContent=x.name+' · '+x.senderId.slice(0,8);return o}));if(v.peers.some(x=>x.epoch===previous))p.value=previous;$('status').textContent=(v.paused?'接收暂停':'接收启用')+' · '+(v.externalTarget?v.externalTarget:(v.bound?'已绑定文稿':'未绑定'))+' · '+v.endpoint;$('invite').hidden=!v.invitation;$('invite').textContent=v.invitation?JSON.stringify(v.invitation):'';$('pending').textContent=v.pending?'待批准：'+v.pending.name+' '+v.pending.senderId:'';$('approve').hidden=!v.pending;$('approve').onclick=()=>act('/approve',{claimId:v.pending.claimId});$('latest').textContent=v.latest?v.latest.payload:'';$('latestState').textContent=v.latest?v.latest.state+' / '+v.latest.applyStatus:'';if(!dirty){if(!state||state.document.revision!==v.document.revision)$('doc').value=v.document.text;state=v}else if(state&&v.document.revision!==state.document.revision){$('error').textContent='文稿版本变化；保留本地未保存内容，请先复制后重新加载。'}$('doc').readOnly=!!v.bound;$('save').disabled=!!v.bound}catch(e){$('error').textContent=e.message}finally{refreshing=false}}async function act(path,data={}){if(busy)return;if(path==='/bind'&&dirty){$('error').textContent='请先保存本地编辑';return}busy=true;requestGeneration++;$('doc').disabled=true;try{await req(path,data);$('error').textContent='';if(path==='/save')dirty=false}catch(e){$('error').textContent=e.message}finally{busy=false;$('doc').disabled=false;await refresh()}}function bindPeer(){if(state&&$('peers').value)act('/bind',{epoch:$('peers').value,revision:state.document.revision})}function revokePeer(){if($('peers').value&&confirm('撤销此手机授权？'))act('/revoke',{epoch:$('peers').value})}function saveDoc(){if(state)act('/save',{text:$('doc').value,revision:state.document.revision})}async function copyLatest(){try{await navigator.clipboard.writeText($('latest').textContent);$('error').textContent='已复制最近接收'}catch(e){$('error').textContent='复制未成功'}}async function copyDoc(){try{await navigator.clipboard.writeText($('doc').value);$('error').textContent='已复制'}catch(e){$('error').textContent='复制未成功，请手动选择文字'}}$('doc').addEventListener('input',()=>dirty=true);refresh();setInterval(refresh,750);</script></html>`
