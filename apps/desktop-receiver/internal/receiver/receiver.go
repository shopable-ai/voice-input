package receiver

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	_ "embed"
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

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

const maxBody = 256 << 10
const maxPayload = 64 << 10
const maxDocument = 4 << 20
const maxRecords = 10000
const maxStoredPayload = 64 << 20
const maxSnapshotBytes = 128 << 20

var uuidRE = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
var scopes = []string{"receive", "query", "cancel", "self_revoke"}
var errSnapshotCapacity = errors.New("state exceeds snapshot capacity")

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

	Binding targetBindingID `json:"targetBindingId,omitempty"`
}

// An omitted binding keeps the original v1 wire format. A supplied binding
// must be a valid ID and cannot fall back to an unbound delivery.
type targetBindingID string

func (id *targetBindingID) UnmarshalJSON(data []byte) error {
	var value string
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	if !uuidRE.MatchString(value) {
		return errors.New("invalid target binding ID")
	}
	*id = targetBindingID(value)
	return nil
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
	ErrorCode string  `json:"errorCode,omitempty"`
	CopyOnly  bool    `json:"copyOnly,omitempty"`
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
	Ordinal         uint64          `json:"ordinal"`
	Delivery        Delivery        `json:"delivery"`
	Receipt         Receipt         `json:"receipt"`
	ExternalSession string          `json:"externalSession,omitempty"`
	ExternalIntent  *externalIntent `json:"externalIntent,omitempty"`
}

func (e Entry) clientReceipt() Receipt {
	r := e.Receipt
	// A receiver-only entry is never scheduled for external application.
	// Derive this from the ledger so older saved entries can also be queried.
	r.CopyOnly = r.State == "RECEIVED" && r.Apply == "NOT_REQUESTED" &&
		e.Delivery.Binding == "" && e.ExternalSession == "" && e.ExternalIntent == nil
	return r
}

type Document struct {
	ID         string `json:"id"`
	Generation uint64 `json:"generation"`
	Revision   uint64 `json:"revision"`
	Text       string `json:"text"`
}
type State struct {
	Ordinal       uint64               `json:"ordinal"`
	Device        string               `json:"device"`
	Peers         map[string]Peer      `json:"peers"`
	Entries       map[string]Entry     `json:"entries"`
	Ops           map[string]Operation `json:"operations"`
	Doc           Document             `json:"document"`
	LastInputTest *inputTestReceipt    `json:"lastInputTest,omitempty"`
	Commands      *CommandConfig      `json:"commands,omitempty"`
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
	desktop        nativeDesktop
	native         *nativeBinding
	nativeTimer    *time.Timer
	captureFailed  bool
	external       *externalLease
	externalToken  string // initialized before listeners start; never persisted
	peerRates      map[string]peerRate
	boundUntil     time.Time
	mu             sync.Mutex
	path           string
	st             State
	failed         bool
	paused         bool
	bound          string
	invite         *Invitation
	legacyPairing  bool
	pairingCode    *pairingIssue
	codeStarts     []time.Time
	pairingOutcome string
	lastContact    map[string]time.Time
	name           string
	pin            string
	endpoint       string
	adminToken     string
	adminHost      string
	window         time.Time
	attempts       int
	sources        map[string]int
	slots          chan struct{}
}

// Open loads a private, exclusively locked state directory. The caller holds the process lock.
func Open(dir, device, name, pin, endpoint, adminToken, adminHost string) (*Server, error) {
	s := &Server{path: filepath.Join(dir, "state.json"), name: name, pin: pin, endpoint: endpoint, adminToken: adminToken, adminHost: adminHost, paused: true, slots: make(chan struct{}, 32), peerRates: map[string]peerRate{}, lastContact: map[string]time.Time{}}
	info, e := os.Lstat(s.path)
	if e == nil {
		if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > maxSnapshotBytes {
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

func (s *Server) commit(n State) bool {
	err := s.saveSnapshot(n, maxSnapshotBytes)
	if err == errSnapshotCapacity {
		// Existing callers can be recording a native effect that already happened.
		s.failed = true
		s.bound = ""
	}
	return err == nil
}

// An oversized snapshot is rejected before disk I/O. Freeze writes on other failures.
func (s *Server) saveSnapshot(n State, maxBytes int) error {
	if s.failed {
		return errors.New("state is unavailable")
	}
	e := func() error {
		b, e := json.Marshal(n)
		if e != nil {
			return e
		}
		if len(b) > maxBytes {
			return errSnapshotCapacity
		}
		f, e := os.CreateTemp(filepath.Dir(s.path), ".state-")
		if e != nil {
			return e
		}
		defer os.Remove(f.Name())
		defer f.Close()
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
	if e == errSnapshotCapacity {
		return e
	}
	if e != nil {
		s.failed = true
		s.bound = ""
		return e
	}
	s.st = n
	return nil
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
			s.lastContact[p.Epoch] = now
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

func (s *Server) capabilities() []string {
	caps := []string{"receive"}
	if s.legacyPairing {
		caps = append(caps, "copy", "controlled_editor")
	}
	if s.desktop != nil {
		caps = append(caps, "macos_ax")
	}
	return caps
}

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
			p := s.currentCode()
			send(w, 200, map[string]any{"version": 1, "deviceId": s.st.Device, "name": s.name, "capabilities": s.capabilities(), "pairingOpen": p != nil && p.state == "OPEN" || s.legacyPairing && s.inviteValid()})
		case r.Method == "POST" && path == pairingcode.StartPath:
			s.startCodePairing(w, r)
		case r.Method == "POST" && path == pairingcode.FinishPath:
			s.finishCodePairing(w, r)
		case s.legacyPairing && r.Method == "POST" && path == "/v1/pairing/claim":
			s.claim(w, r)
		case s.legacyPairing && r.Method == "GET" && strings.HasPrefix(path, "/v1/pairing/claims/"):
			s.claimStatus(w, r, strings.TrimPrefix(path, "/v1/pairing/claims/"))
		case r.Method == "GET" && path == "/v1/health":
			p, ok := s.peer(w, r, true)
			if ok {
				nativeReady := !s.paused && s.nativeReady(p.Epoch)
				health := map[string]any{"version": 1, "deviceId": s.st.Device, "senderId": p.Sender, "pairingEpoch": p.Epoch, "receiveReady": !s.paused, "applyReady": !s.paused && (s.bound == p.Epoch || s.externalReady(p.Epoch) || nativeReady), "capabilities": s.capabilities()}
				if nativeReady {
					health["targetBindingId"] = s.native.id
				}
				send(w, 200, health)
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
					send(w, 200, x.clientReceipt())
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
			s.lastContact[p.Epoch] = time.Now()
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
	s.clearPeerTarget(epoch)
	return true
}

func (s *Server) clearPeerTarget(epoch string) {
	if s.native != nil && s.native.epoch == epoch {
		s.clearNative()
	}
	if s.bound == epoch {
		s.bound = ""
	}
	if s.external != nil && s.external.Epoch == epoch {
		s.external = nil
	}
	delete(s.lastContact, epoch)
}
func (s *Server) receive(w http.ResponseWriter, r *http.Request, p Peer) {
	var d Delivery
	if !read(w, r, &d, "version", "deliveryId", "segmentId", "senderId", "targetDeviceId", "pairingEpoch", "sequence", "kind", "formatVersion", "payload", "payloadHash", "targetBindingId") {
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
		send(w, 200, old.clientReceipt())
		return
	}
	native := s.native != nil && s.native.epoch == p.Epoch
	bindingChanged := d.Binding != "" && (!native || !s.native.confirmed || targetBindingID(s.native.id) != d.Binding)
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
	if !bindingChanged && native && !s.nativeReady(p.Epoch) {
		// Focus or permission can be restored. Keep the ID and sequence reusable.
		fail(w, 503, "NOT_READY")
		return
	}
	rc := Receipt{Version: 1, ID: d.ID, Segment: d.Segment, Sender: d.Sender, Target: d.Target, Epoch: d.Epoch, Sequence: d.Sequence, Hash: d.Hash, ReceiptID: UUID(), State: "RECEIVED", Revision: 1, Apply: "NOT_REQUESTED"}
	if bindingChanged {
		rc.State, rc.Apply, rc.ErrorCode = "NOT_APPLIED", "REJECTED", "TARGET_BINDING_CHANGED"
	} else if native {
		rc.State, rc.Apply = "UNKNOWN", "UNCERTAIN"
	}
	n := clone(s.st)
	p.Max = d.Sequence
	n.Peers[p.Epoch] = p
	n.Ordinal++
	entry := Entry{Ordinal: n.Ordinal, Delivery: d, Receipt: rc}
	if !bindingChanged && s.externalActive(p.Epoch) {
		entry.ExternalSession = s.external.ID
	}
	n.Entries[k] = entry
	if !s.commit(n) {
		fail(w, 503, "NOT_READY")
		return
	}
	if bindingChanged {
		send(w, 202, rc)
		return
	}
	if native {
		if _, ok := s.applyNative(k, entry); !ok {
			fail(w, 503, "NOT_READY")
			return
		}
	} else if entry.ExternalSession == "" && s.bound == p.Epoch && len(s.st.Doc.Text)+len(d.Payload) <= maxDocument {
		n = clone(s.st)
		rc.State = "APPLIED"
		rc.Apply = "PROVED"
		rc.Revision++
		rc.Anchor = appendControlled(&n.Doc, d.Payload)
		n.Entries[k] = Entry{Ordinal: n.Entries[k].Ordinal, Delivery: d, Receipt: rc}
		if !s.commit(n) {
			fail(w, 503, "NOT_READY")
			return
		}
	}
	send(w, 202, s.st.Entries[k].clientReceipt())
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
		if r.Method == "GET" && (r.URL.Path == "/" || r.URL.Path == "/manage") {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			page := manageHTML
			if s.legacyPairing && r.URL.Path == "/" {
				page = editorHTML
			}
			_, _ = io.WriteString(w, page)
			return
		}
		token := s.adminToken
		if strings.HasPrefix(r.URL.Path, "/external/") {
			token = s.externalToken
		}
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
			s.externalLocal(w, r)
			return
		}
		if r.URL.Path == "/manage/commands" {
			s.manageCommands(w, r)
			return
		}
		if r.Method == "GET" && (r.URL.Path == "/state" || r.URL.Path == "/manage/state") {
			devView := s.legacyPairing && r.URL.Path == "/state"
			if devView && s.bound != "" {
				s.boundUntil = time.Now().Add(5 * time.Second)
			}
			peers := []map[string]any{}
			for _, p := range s.st.Peers {
				if !p.Revoked {
					peer := map[string]any{"senderId": p.Sender, "name": p.Name, "epoch": p.Epoch}
					if seen, ok := s.lastContact[p.Epoch]; ok {
						peer["lastContact"] = seen
					}
					peers = append(peers, peer)
				}
			}
			sort.Slice(peers, func(i, j int) bool { return peers[i]["epoch"].(string) < peers[j]["epoch"].(string) })
			bound := s.bound
			if s.native != nil {
				bound = s.native.epoch
			}
			v := map[string]any{"paused": s.paused, "bound": bound, "input": s.nativeView(), "peers": peers, "deviceId": s.st.Device, "endpoint": s.endpoint, "name": s.name, "vscodeEnabled": s.externalToken != ""}
			s.codeView(v)
			if s.externalActive("") {
				v["externalTarget"] = "VS Code (explicit document binding)"
				v["externalEpoch"] = s.external.Epoch
			}
			if devView {
				v["document"] = s.st.Doc
				var latest Entry
				for _, entry := range s.st.Entries {
					if entry.Ordinal > latest.Ordinal {
						latest = entry
					}
				}
				if latest.Ordinal != 0 {
					v["latest"] = map[string]any{"payload": latest.Delivery.Payload, "state": latest.Receipt.State, "applyStatus": latest.Receipt.Apply, "deliveryId": latest.Delivery.ID}
				}
				v["pairingState"] = s.pairingOutcome
			}
			if devView && s.inviteValid() {
				i := s.invite
				v["pairingState"] = "INVITED"
				v["invitationExpiresAt"] = i.Until
				v["invitation"] = map[string]any{"version": 1, "endpoint": s.endpoint, "targetDeviceId": s.st.Device, "pin": s.pin, "inviteId": i.ID, "inviteSecret": i.Secret}
				if i.ClaimID != "" {
					v["pairingState"] = "PENDING_LOCAL_APPROVAL"
					v["pending"] = map[string]any{"claimId": i.ClaimID, "senderId": i.Sender, "name": i.Name}
				}
			} else if devView && s.invite != nil {
				s.invite = nil
				s.pairingOutcome = "EXPIRED"
				v["pairingState"] = s.pairingOutcome
			}
			send(w, 200, v)
			return
		}
		if r.Method != "POST" {
			fail(w, 404, "NOT_FOUND")
			return
		}
		switch r.URL.Path {
		case "/pairing-code", "/cancel-code":
			s.manageCode(w, r)
			return
		case "/bind-native":
			s.bindNative(w, r)
			return
		case "/confirm-native":
			s.confirmNative(w, r)
			return
		case "/input-permission":
			if !read(w, r, &struct{}{}) {
				return
			}
			if s.desktop == nil || s.desktop.openSettings() != nil {
				fail(w, 503, "NOT_READY")
				return
			}
			send(w, 200, map[string]bool{"ok": true})
			return
		case "/invite", "/deny", "/approve", "/bind", "/save", "/input-test":
			if !s.legacyPairing {
				fail(w, 404, "NOT_FOUND")
				return
			}
		}
		if r.URL.Path == "/input-test" {
			s.runInputTest(w, r)
			return
		}
		var a struct {
			Epoch    string `json:"epoch"`
			Claim    string `json:"claimId"`
			Text     string `json:"text"`
			Revision uint64 `json:"revision"`
			Invite   string `json:"inviteId"`
		}
		if !read(w, r, &a, "epoch", "claimId", "text", "revision", "inviteId") {
			return
		}
		switch r.URL.Path {
		case "/invite":
			s.invite = &Invitation{ID: UUID(), Secret: Secret(16), Until: time.Now().Add(120 * time.Second)}
			s.pairingOutcome = ""
		case "/deny":
			if a.Invite != "" && (!s.inviteValid() || a.Invite != s.invite.ID) {
				fail(w, 410, "INVITE_EXPIRED")
				return
			}
			s.invite = nil
			s.pairingOutcome = "DENIED"
		case "/approve":
			if !s.inviteValid() {
				fail(w, 410, "INVITE_EXPIRED")
				return
			}
			if s.invite.ClaimID == "" || s.invite.ClaimID != a.Claim || len(s.st.Peers) >= 128 {
				fail(w, 409, "ID_CONFLICT")
				return
			}
			i := s.invite
			ep := UUID()
			if !s.installPeer(Peer{Sender: i.Sender, Name: i.Name, Epoch: ep, TokenHash: i.TokenHash, Claim: i.ClaimID}) {
				fail(w, 503, "NOT_READY")
				return
			}
			s.invite = nil
			s.pairingOutcome = "ACTIVE"
		case "/resume":
			s.paused = false
		case "/pause":
			s.paused = true
			s.bound = ""
			s.external = nil
			s.clearNative()
		case "/bind":
			p, ok := s.st.Peers[a.Epoch]
			if s.paused || !ok || p.Revoked || a.Revision != s.st.Doc.Revision || s.externalActive("") || s.native != nil {
				fail(w, 409, "ANCHOR_CONFLICT")
				return
			}
			s.bound = a.Epoch
			s.boundUntil = time.Now().Add(5 * time.Second)
		case "/unbind":
			s.bound = ""
			s.external = nil
			s.clearNative()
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

//go:embed editor.html
var editorHTML string

//go:embed manage.html
var manageHTML string
