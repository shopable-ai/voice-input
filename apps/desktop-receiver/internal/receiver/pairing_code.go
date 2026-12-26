package receiver

import (
	"crypto/rand"
	"fmt"
	"math/big"
	"net/http"
	"net/netip"
	"strings"
	"time"
	"unicode"

	"github.com/mendsec/cpace"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

const (
	pairingCodeTTL    = 120 * time.Second
	pairingAttemptTTL = 20 * time.Second
	startsPerCode     = 8
	startsPerIP       = 4
	startsGlobal      = 16 // across code replacements, per rolling pairingCodeTTL
)

type codeAttempt struct {
	peer    Peer
	nonce   []byte
	channel []byte
	pake    *cpace.Responder
	expires time.Time
	timer   *time.Timer
}

type pairingIssue struct {
	value       string
	state       string
	expires     time.Time
	timer       *time.Timer
	starts      int
	sources     map[netip.Addr]int
	attempts    map[string]codeAttempt
	pairedEpoch string
}

func (p *pairingIssue) close(state string) {
	p.timer.Stop()
	for _, attempt := range p.attempts {
		attempt.timer.Stop()
	}
	p.value = ""
	p.state = state
	p.attempts = nil
	p.sources = nil
}

func (s *Server) currentCode() *pairingIssue {
	if p := s.pairingCode; p != nil && p.state == "OPEN" && !time.Now().Before(p.expires) {
		p.close("EXPIRED")
	}
	return s.pairingCode
}

type pairingCodeView struct {
	CodeState     string `json:"codeState"`
	PairingCode   string `json:"pairingCode"`
	CodeExpiresAt string `json:"codeExpiresAt"`
}

func (p *pairingIssue) view() pairingCodeView {
	if p == nil {
		return pairingCodeView{}
	}
	return pairingCodeView{CodeState: p.state, PairingCode: p.value, CodeExpiresAt: p.expires.UTC().Format(time.RFC3339)}
}

func (s *Server) codeView(v map[string]any) {
	p := s.currentCode()
	view := p.view()
	v["pairingCode"], v["codeExpiresAt"], v["codeState"] = view.PairingCode, view.CodeExpiresAt, view.CodeState
	v["codeAttemptsRemaining"], v["codeRateLimited"] = 0, false
	if p != nil {
		v["codeRateLimited"] = p.state == "LOCKED"
		if p.state == "OPEN" {
			s.pruneCodeStarts()
			left := min(startsPerCode-p.starts, startsGlobal-len(s.codeStarts))
			v["codeAttemptsRemaining"], v["codeRateLimited"] = left, left == 0
			for _, count := range p.sources {
				if count >= startsPerIP {
					v["codeRateLimited"] = true
					break
				}
			}
		}
	}
}

func (s *Server) manageCode(w http.ResponseWriter, r *http.Request) {
	if !read(w, r, &struct{}{}) || !s.changeCode(w, r.URL.Path == "/pairing-code") {
		return
	}
	send(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) changeCode(w http.ResponseWriter, generate bool) bool {
	previous := s.currentCode()
	if generate {
		var value string
		for {
			n, err := rand.Int(rand.Reader, big.NewInt(1000000))
			if err != nil {
				fail(w, 503, "NOT_READY")
				return false
			}
			value = fmt.Sprintf("%06d", n.Int64())
			if previous == nil || value != previous.value {
				break
			}
		}
		if previous != nil {
			previous.close("CANCELLED")
		}
		p := &pairingIssue{
			value: value, state: "OPEN", expires: time.Now().Add(pairingCodeTTL),
			sources: make(map[netip.Addr]int), attempts: make(map[string]codeAttempt),
		}
		s.pairingCode = p
		p.timer = time.AfterFunc(time.Until(p.expires), func() {
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.pairingCode == p && p.state == "OPEN" {
				p.close("EXPIRED")
			}
		})
	} else if previous != nil && (previous.state == "OPEN" || previous.state == "LOCKED") {
		previous.close("CANCELLED")
	}
	return true
}

func (s *Server) pruneCodeStarts() {
	now := time.Now()
	for len(s.codeStarts) > 0 && now.Sub(s.codeStarts[0]) >= pairingCodeTTL {
		s.codeStarts = s.codeStarts[1:]
	}
}

func (s *Server) countCodeStart(p *pairingIssue, ip netip.Addr) bool {
	s.pruneCodeStarts()
	if !ip.IsValid() || p.starts >= startsPerCode || p.sources[ip] >= startsPerIP || len(s.codeStarts) >= startsGlobal {
		return false
	}
	p.starts++
	p.sources[ip]++
	s.codeStarts = append(s.codeStarts, time.Now())
	return true
}

func (s *Server) usableCode(w http.ResponseWriter) *pairingIssue {
	p := s.currentCode()
	if p != nil && p.state == "OPEN" {
		return p
	}
	if p != nil && p.state == "LOCKED" {
		fail(w, http.StatusTooManyRequests, "PAIRING_CODE_LOCKED")
	} else {
		fail(w, http.StatusGone, "PAIRING_CODE_UNAVAILABLE")
	}
	return nil
}

func (p *pairingIssue) lockIfExhausted() {
	if p.state == "OPEN" && p.starts == startsPerCode && len(p.attempts) == 0 {
		p.close("LOCKED")
	}
}

// EnableLegacyPairingFixture is a startup option for the isolated loopback fixture.
func (s *Server) EnableLegacyPairingFixture() { s.legacyPairing = true }

func (s *Server) startCodePairing(w http.ResponseWriter, r *http.Request) {
	p := s.usableCode(w)
	if p == nil {
		return
	}
	var start pairingcode.Start
	if !read(w, r, &start, "version", "senderId", "targetDeviceId", "senderName", "nonce", "message") {
		return
	}
	if start.Version != 1 {
		fail(w, http.StatusUpgradeRequired, "VERSION_UNSUPPORTED")
		return
	}
	nonce, nonceOK := pairingcode.Decode(start.Nonce, 32)
	msg, msgOK := pairingcode.Decode(start.Message, pairingcode.StartSize)
	if !nonceOK || !msgOK || !uuidRE.MatchString(start.Sender) || start.Name == "" || len(start.Name) > 128 || strings.IndexFunc(start.Name, unicode.IsControl) >= 0 {
		fail(w, http.StatusBadRequest, "INVALID_REQUEST")
		return
	}
	if start.Target != s.st.Device {
		fail(w, http.StatusForbidden, "PAIRING_IDENTITY_MISMATCH")
		return
	}
	ch, err := pairingcode.Channel(r.TLS, nonce)
	if err != nil {
		fail(w, http.StatusForbidden, "PAIRING_CHANNEL_MISMATCH")
		return
	}
	cfg, err := pairingcode.Config(p.value, start, s.pin, ch, pairingcode.ReceiverAD)
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "NOT_READY")
		return
	}
	defer clear(cfg.PRS)
	remote, _ := netip.ParseAddrPort(r.RemoteAddr)
	if !s.countCodeStart(p, remote.Addr().Unmap().WithZone("")) {
		fail(w, http.StatusTooManyRequests, "RATE_LIMIT")
		return
	}
	defer p.lockIfExhausted()
	responder, reply, err := cpace.NewResponder(cfg, msg)
	if err != nil {
		fail(w, http.StatusForbidden, "PAIRING_PROOF_FAILED")
		return
	}
	id := UUID()
	attempt := codeAttempt{peer: Peer{Sender: start.Sender, Name: start.Name}, nonce: nonce, channel: ch, pake: responder, expires: time.Now().Add(pairingAttemptTTL)}
	attempt.timer = time.AfterFunc(time.Until(attempt.expires), func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(p.attempts, id)
		p.lockIfExhausted()
	})
	p.attempts[id] = attempt
	send(w, http.StatusOK, pairingcode.Started{Version: 1, Attempt: id, Message: pairingcode.Encode(reply)})
}

func (s *Server) finishCodePairing(w http.ResponseWriter, r *http.Request) {
	p := s.usableCode(w)
	if p == nil {
		return
	}
	var finish pairingcode.Finish
	if !read(w, r, &finish, "version", "attemptId", "message", "clientToken") {
		return
	}
	if finish.Version != 1 {
		fail(w, http.StatusUpgradeRequired, "VERSION_UNSUPPORTED")
		return
	}
	proof, proofOK := pairingcode.Decode(finish.Message, pairingcode.FinishSize)
	_, tokenOK := pairingcode.Decode(finish.Token, 32)
	if !proofOK || !tokenOK || !uuidRE.MatchString(finish.Attempt) {
		fail(w, http.StatusBadRequest, "INVALID_REQUEST")
		return
	}
	attempt, found := p.attempts[finish.Attempt]
	if !found {
		fail(w, http.StatusGone, "PAIRING_ATTEMPT_UNAVAILABLE")
		return
	}
	if !time.Now().Before(attempt.expires) {
		attempt.timer.Stop()
		delete(p.attempts, finish.Attempt)
		p.lockIfExhausted()
		fail(w, http.StatusGone, "PAIRING_ATTEMPT_UNAVAILABLE")
		return
	}
	ch, err := pairingcode.Channel(r.TLS, attempt.nonce)
	if err != nil || !equal(string(ch), string(attempt.channel)) {
		fail(w, http.StatusForbidden, "PAIRING_CHANNEL_MISMATCH")
		return
	}
	attempt.timer.Stop()
	delete(p.attempts, finish.Attempt)
	defer p.lockIfExhausted()
	result, err := attempt.pake.Finish(proof)
	if err != nil || string(result.PeerAD) != pairingcode.SenderAD {
		fail(w, http.StatusForbidden, "PAIRING_PROOF_FAILED")
		return
	}
	peer := attempt.peer
	peer.Epoch, peer.TokenHash = UUID(), Hash(finish.Token)
	for _, existing := range s.st.Peers {
		if equal(existing.TokenHash, peer.TokenHash) {
			fail(w, http.StatusConflict, "ID_CONFLICT")
			return
		}
	}
	if len(s.st.Peers) >= 128 {
		fail(w, http.StatusConflict, "ID_CONFLICT")
		return
	}
	if !s.installPeer(peer) {
		fail(w, http.StatusServiceUnavailable, "NOT_READY")
		return
	}
	p.close("ACTIVE")
	p.pairedEpoch = peer.Epoch
	s.lastContact[peer.Epoch] = time.Now()
	send(w, http.StatusOK, pairingcode.Credentials{Version: 1, State: "ACTIVE", Sender: peer.Sender, Target: s.st.Device, Epoch: peer.Epoch, Scopes: scopes})
}

func (s *Server) installPeer(peer Peer) bool {
	next := clone(s.st)
	panel := s.isOpenDeskPanel()
	if x := s.external; panel && x.alive() && x.Epoch == "" {
		peer.OpenDeskDocument = x.Document
	}
	var replaced []string
	for epoch, previous := range next.Peers {
		if previous.Sender == peer.Sender && !previous.Revoked {
			previous.Revoked = true
			next.Peers[epoch] = previous
			if panel {
				rejectUnstartedPanelEntries(&next, epoch)
			}
			replaced = append(replaced, epoch)
		}
	}
	next.Peers[peer.Epoch] = peer
	if !s.commit(next) {
		return false
	}
	for _, epoch := range replaced {
		s.clearPeerTarget(epoch)
	}
	return true
}
