package receiver

import (
	"net/http"
	"time"
)

type inputStatus string

const (
	inputUnsupported inputStatus = "unsupported"
	inputPermission  inputStatus = "permission-required"
	inputUnbound     inputStatus = "unbound"
	inputBinding     inputStatus = "binding"
	inputConfirm     inputStatus = "confirm-target"
	inputReady       inputStatus = "ready"
	inputFocus       inputStatus = "focus-required"
	inputUnavailable inputStatus = "unavailable"
)

type insertResult int

const (
	insertRejected insertResult = iota
	insertUncertain
	insertProved
)

type nativeDesktop interface {
	permission() bool
	openSettings() error
	capture() (nativeField, string)
}

type nativeField interface {
	status() inputStatus
	insert(string) (insertResult, int)
	close()
}

type nativeBinding struct {
	id, epoch, label string
	deadline         time.Time
	field            nativeField
	confirmed        bool
}

type inputView struct {
	Status    inputStatus `json:"status"`
	Target    string      `json:"target,omitempty"`
	Deadline  *time.Time  `json:"deadline,omitempty"`
	BindingID string      `json:"bindingId,omitempty"`
}

func (s *Server) nativeView() inputView {
	switch {
	case s.desktop == nil:
		return inputView{Status: inputUnsupported}
	case !s.desktop.permission():
		return inputView{Status: inputPermission}
	case s.native == nil:
		if s.captureFailed {
			return inputView{Status: inputUnavailable}
		}
		return inputView{Status: inputUnbound}
	case s.native.field == nil:
		return inputView{Status: inputBinding, Deadline: &s.native.deadline}
	case !s.native.confirmed:
		return inputView{Status: inputConfirm, Target: s.native.label, BindingID: s.native.id}
	default:
		return inputView{Status: s.native.field.status(), Target: s.native.label}
	}
}

func (s *Server) nativeReady(epoch string) bool {
	b := s.native
	return b != nil && b.epoch == epoch && b.confirmed && b.field.status() == inputReady
}

func (s *Server) bindNative(w http.ResponseWriter, r *http.Request) {
	var a struct {
		Epoch string `json:"epoch"`
	}
	if !read(w, r, &a, "epoch") {
		return
	}
	p, ok := s.st.Peers[a.Epoch]
	if s.paused || !ok || p.Revoked || s.bound != "" || s.externalActive("") || s.native != nil {
		fail(w, 409, "ANCHOR_CONFLICT")
		return
	}
	if s.desktop == nil || !s.desktop.permission() {
		fail(w, 409, "TARGET_NOT_BOUND")
		return
	}
	s.captureFailed = false
	b := &nativeBinding{id: UUID(), epoch: a.Epoch, deadline: time.Now().Add(5 * time.Second)}
	s.native = b
	s.nativeTimer = time.AfterFunc(time.Until(b.deadline), func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.native != b {
			return
		}
		s.nativeTimer = nil
		b.field, b.label = s.desktop.capture()
		if b.field == nil {
			s.native = nil
			s.captureFailed = true
		}
	})
	send(w, 200, map[string]bool{"ok": true})
}

func (s *Server) confirmNative(w http.ResponseWriter, r *http.Request) {
	var a struct {
		BindingID string `json:"bindingId"`
	}
	if !read(w, r, &a, "bindingId") {
		return
	}
	b := s.native
	if b == nil || b.field == nil || b.id != a.BindingID || !s.desktop.permission() {
		fail(w, 409, "ANCHOR_CONFLICT")
		return
	}
	b.confirmed = true
	send(w, 200, map[string]bool{"ok": true})
}

func (s *Server) clearNative() {
	if s.nativeTimer != nil {
		s.nativeTimer.Stop()
		s.nativeTimer = nil
	}
	if s.native != nil && s.native.field != nil {
		s.native.field.close()
	}
	s.native = nil
	s.captureFailed = false
}

// Keep a durable uncertainty record until native readback proves the outcome.
// A restart or an identical POST can only return the recorded receipt.
func (s *Server) applyNative(key string, entry Entry) (Receipt, bool) {
	b := s.native
	result, start := b.field.insert(entry.Delivery.Payload)
	rc := entry.Receipt
	if result == insertUncertain {
		s.clearNative()
		return rc, true
	}
	rc.Revision++
	if result == insertProved {
		rc.State, rc.Apply = "APPLIED", "PROVED"
		rc.Anchor = &Anchor{Document: b.id, Generation: 1, Revision: entry.Ordinal,
			Start: start, End: start + len(entry.Delivery.Payload), Unit: "utf8_bytes", Hash: rc.Hash, Target: "macos_ax"}
	} else {
		rc.State, rc.Apply = "NOT_APPLIED", "REJECTED"
	}
	entry.Receipt = rc
	n := clone(s.st)
	n.Entries[key] = entry
	return rc, s.commit(n)
}
