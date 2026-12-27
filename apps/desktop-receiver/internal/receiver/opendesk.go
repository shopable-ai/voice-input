package receiver

import (
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	openDeskTarget         = "opendesk-panel"
	openDeskLabel          = "OpenDesk · 面板文稿"
	openDeskExternalTarget = "macos_ax"
)

var openDeskInvocationRE = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

// EnableOpenDesk selects the restricted local adapter before the servers start.
func (s *Server) EnableOpenDesk(token string) error {
	if err := s.EnableExternalCandidate(token); err != nil {
		return err
	}
	s.openDesk = true
	s.paused = s.st.OpenDeskPanelPaused
	return nil
}

// EnableOpenDeskExternal selects the local adapter for per-open AX invocations.
func (s *Server) EnableOpenDeskExternal(token string) error {
	if err := s.EnableExternalCandidate(token); err != nil {
		return err
	}
	s.openDesk = true
	s.openDeskAX = true
	s.openDeskOpened = make(map[string]struct{})
	s.openDeskAttempts = make(map[string]struct{})
	return nil
}

func validOpenDeskTargetLabel(label string) bool {
	return label != "" && utf8.RuneCountInString(label) <= 256 && strings.IndexFunc(label, unicode.IsControl) == -1
}

func (e Entry) isOpenDeskExternal() bool {
	return e.ExternalSession != "" && (e.Delivery.InvocationID != "" || e.OpenDeskDocument != "")
}

func (s *Server) sendDeliveryReceipt(w http.ResponseWriter, key string, e Entry) {
	if s.failed && !e.isNativeDelivery() {
		fail(w, http.StatusServiceUnavailable, "NOT_READY")
		return
	}
	if e.Receipt.State == "RECEIVED" && e.isOpenDeskExternal() &&
		(!s.externalActive(e.Delivery.Epoch) || s.external.ID != e.ExternalSession || s.external.Suspended) {
		if !s.rejectUnpulledOpenDesk(key, e) {
			fail(w, http.StatusServiceUnavailable, "NOT_READY")
			return
		}
		e = s.st.Entries[key]
	}
	send(w, http.StatusOK, e.clientReceipt())
	if e.Receipt.State == "APPLIED" && e.Receipt.Apply == "PROVED" {
		s.feedback.Sent(e.Receipt.ReceiptID)
	}
}

// No pull committed an intent. This job can never be handed out again.
func (s *Server) rejectUnpulledOpenDesk(key string, e Entry) bool {
	e.rejectUnpulledOpenDesk()
	n := clone(s.st)
	n.Entries[key] = e
	return s.commit(n)
}

func (e *Entry) rejectUnpulledOpenDesk() {
	e.Receipt.State = "NOT_APPLIED"
	e.Receipt.Apply = "REJECTED"
	e.Receipt.Revision++
}

// Called under s.mu before reception pauses, including for superseded AX leases.
func (s *Server) rejectUnpulledOpenDeskAX() bool {
	var next *State
	for key, e := range s.st.Entries {
		if !e.isOpenDeskExternal() || e.Receipt.State != "RECEIVED" || e.ExternalIntent != nil {
			continue
		}
		if next == nil {
			n := clone(s.st)
			next = &n
		}
		e.rejectUnpulledOpenDesk()
		next.Entries[key] = e
	}
	return next == nil || s.commit(*next)
}

func (s *Server) openDeskInvocationReady(epoch string, payloadLength int) bool {
	return s.externalReady(epoch) && !s.external.Suspended && s.external.AcceptedDelivery == "" &&
		payloadLength <= maxDocument-s.external.Length && s.external.Revision < 9007199254740990
}

func (s *Server) openDeskInvocationUsed(id string) bool {
	if _, opened := s.openDeskOpened[id]; opened {
		return true
	}
	for _, e := range s.st.Entries {
		if e.isOpenDeskExternal() && (e.Delivery.InvocationID == id || e.OpenDeskDocument == id) {
			return true
		}
	}
	return false
}

func (s *Server) suspendOpenDeskInvocation(w http.ResponseWriter, session, reason string) {
	switch reason {
	case "", "TARGET_NOT_FOUND", "CARET_AT_END_REQUIRED", "STATE_UNKNOWN", "ELEMENT_DISABLED", "ACTION_NOT_SUPPORTED":
	default:
		fail(w, http.StatusBadRequest, "INVALID_REQUEST")
		return
	}
	x := s.external
	if !s.externalActive("") || x.ID != session {
		fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
		return
	}
	key := x.Epoch + "/" + x.AcceptedDelivery
	if e, ok := s.st.Entries[key]; ok && e.Receipt.State == "RECEIVED" {
		if !s.rejectUnpulledOpenDesk(key, e) {
			fail(w, http.StatusServiceUnavailable, "NOT_READY")
			return
		}
	}
	x.Suspended = true
	x.SuspensionReason = reason
	x.ResumeToken = UUID()
	x.Until = time.Now().Add(externalLeaseDuration)
	send(w, http.StatusOK, map[string]any{"ok": true, "resumeToken": x.ResumeToken})
}

func (s *Server) openDeskDeliveryReady(p Peer, payloadLength int) bool {
	return s.isOpenDeskPanel() && s.externalReady(p.Epoch) && s.external.matchesPanelPeer(p) &&
		payloadLength <= maxDocument-s.external.Length && s.external.Revision < 9007199254740990
}

func (x *externalLease) includesEpoch(epoch string) bool {
	return x.Epoch == "" || x.Epoch == epoch
}

func (x *externalLease) matchesPanelPeer(p Peer) bool {
	return p.Epoch != "" && !p.Revoked && x.includesEpoch(p.Epoch) &&
		p.OpenDeskDocument == x.Document && p.OpenDeskTargetLabel == ""
}

// The OpenDesk panel uses a durable document pin and supports read-only recovery.
func (s *Server) authorizeOpenDeskPanelLease(w http.ResponseWriter, x *externalLease, p Peer) bool {
	if x.AllowUndo || (x.Epoch != "" && (p.OpenDeskTargetLabel != "" ||
		p.OpenDeskDocument != "" && p.OpenDeskDocument != x.Document)) {
		fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
		return false
	}
	for key, e := range s.st.Entries {
		if e.OpenDeskDocument != x.Document || e.isOpenDeskExternal() || e.Receipt.State != "UNKNOWN" {
			continue
		}
		if !x.includesEpoch(e.Delivery.Epoch) || x.RecoverKey != "" || !matchesOpenDeskRecoveryAnchor(x, e) {
			fail(w, http.StatusLocked, "APPLY_UNKNOWN")
			return false
		}
		x.RecoverKey = key
	}
	// Existing pins are kept. A shared lease pins eligible new peers in one commit.
	var next *State
	for epoch, p := range s.st.Peers {
		if !x.includesEpoch(epoch) || p.Revoked || p.OpenDeskDocument != "" || p.OpenDeskTargetLabel != "" {
			continue
		}
		if next == nil {
			n := clone(s.st)
			next = &n
		}
		p.OpenDeskDocument = x.Document
		next.Peers[epoch] = p
	}
	if next != nil && !s.commit(*next) {
		fail(w, http.StatusServiceUnavailable, "NOT_READY")
		return false
	}
	return true
}

func matchesOpenDeskRecoveryAnchor(x *externalLease, e Entry) bool {
	i := e.ExternalIntent
	if i == nil || i.Kind != "append" || i.Result != "" || i.Document != x.Document {
		return false
	}
	if x.Revision == i.BeforeRevision {
		return x.Length == i.BeforeLength && x.Hash == i.BeforeHash
	}
	// The adapter proves the post-append bytes in its target. The ledger
	// stores the original hash, length, and revision, plus the payload.
	return x.Revision == i.BeforeRevision+1 && x.Length == i.BeforeLength+len(e.Delivery.Payload)
}

func (s *Server) pullOpenDeskRecovery(w http.ResponseWriter, x *externalLease) {
	e := s.st.Entries[x.RecoverKey]
	if e.OpenDeskDocument != x.Document || e.Receipt.State != "UNKNOWN" || !matchesOpenDeskRecoveryAnchor(x, e) {
		s.external = nil
		fail(w, http.StatusLocked, "APPLY_UNKNOWN")
		return
	}
	x.PendingKey = x.RecoverKey
	send(w, http.StatusOK, map[string]any{
		"delivery": e.Delivery, "attemptId": e.ExternalIntent.Attempt,
		"operation": "append", "recoverOnly": true,
	})
}

func (s *Server) openDeskAckAllowed(e Entry, key, session string) bool {
	i := e.ExternalIntent
	x := s.external
	if e.isOpenDeskExternal() {
		if i.Result != "" {
			return session == i.Session || (e.Delivery.InvocationID == "" && session == i.AckSession && i.AckSession != "")
		}
		// A late proof can settle a dispatched attempt without reopening its lease.
		// After a restart, the process no longer knows which attempts it dispatched.
		_, dispatched := s.openDeskAttempts[i.Attempt]
		return dispatched && session == i.Session && session == e.ExternalSession && i.Document == e.Delivery.InvocationID
	}
	// Pausing or revoking a peer stops new work without invalidating its dispatched proof.
	sameTarget := x.alive() && x.includesEpoch(e.Delivery.Epoch) && x.ID == session &&
		x.Document == e.OpenDeskDocument && i.Document == x.Document
	if i.Result != "" {
		// A lost response can be recovered from an identical acknowledgement.
		return sameTarget || session == i.Session || i.AckSession != "" && session == i.AckSession
	}
	return sameTarget && x.PendingKey == key
}
