package receiver

import (
	"encoding/json"
	"io"
	"net/http"
	"time"
)

const focusedCapturePath = "/v1/focused-input/invocations"
const focusedCaptureLifetime = 5 * time.Minute
const maxFocusedCapturesPerPeer = 4

type inputStatus string

const (
	inputUnsupported  inputStatus = "unsupported"
	inputPermission   inputStatus = "permission-required"
	inputUnbound      inputStatus = "unbound"
	inputBinding      inputStatus = "binding"
	inputConfirm      inputStatus = "confirm-target"
	inputReady        inputStatus = "ready"
	inputFocus        inputStatus = "focus-required"
	inputUnavailable  inputStatus = "unavailable"
	inputUnsafeTarget inputStatus = "unsafe-focused-target"
)

type insertResult int

const (
	insertRejected insertResult = iota
	insertUncertain
	insertProved
	insertFocusChanged
	insertPermissionLost
	insertSelectionNotCollapsed
	insertAnchorConflict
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

// A legacy nativeField setter is never a focused write primitive. An editor
// must validate the captured target, uninterrupted generation, full text,
// UTF-16 selection and expiry in the same operation that changes the range.
// Only exact text and caret readback may return insertProved. In particular,
// darwinField (external AX) deliberately does not implement this interface.
type conditionalFocusedField interface {
	nativeField
	applyFocused(kind, payload string, deadline time.Time) (insertResult, int)
}

type nativeBinding struct {
	id, epoch, label string
	deadline         time.Time
	field            nativeField
	confirmed        bool
}

type focusedCapture struct {
	id       string
	deadline time.Time
	field    conditionalFocusedField
	timer    *time.Timer
}

type inputView struct {
	Status    inputStatus `json:"status"`
	Target    string      `json:"target,omitempty"`
	Deadline  *time.Time  `json:"deadline,omitempty"`
	BindingID string      `json:"bindingId,omitempty"`
}

func (s *Server) nativeView() inputView {
	if s.focusedInput {
		return s.focusedView()
	}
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

func (s *Server) enableFocusedInput(capture func() (nativeField, string, inputStatus)) {
	s.focusedInput = true
	s.captureFocused = capture
	s.focusedCaptures = make(map[string]map[string]*focusedCapture)
	s.focusedUndoEdits = make(map[string]focusedUndoEdit)
	s.paused = false
}

func (s *Server) hasFocusedWriter() bool {
	return s.focusedInput && !s.focusedWriteBlocked && s.desktop != nil && s.captureFocused != nil
}

func (s *Server) focusedView() inputView {
	// Accessibility access cannot make a legacy AX setter conditional. Report
	// the missing writer before checking or asking for its permissions.
	if !s.hasFocusedWriter() {
		return inputView{Status: inputUnsafeTarget}
	}
	if !s.desktop.permission() {
		return inputView{Status: inputPermission}
	}
	return inputView{Status: inputReady}
}

func (s *Server) captureCurrentFocus(w http.ResponseWriter, r *http.Request, epoch string) {
	// LAN has already bounded and buffered the body.
	body, err := io.ReadAll(r.Body)
	if r.Header.Get("Content-Encoding") != "" || len(body) != 0 && r.Header.Get("Content-Type") != "application/json" {
		fail(w, http.StatusUnsupportedMediaType, "UNSUPPORTED_MEDIA")
		return
	}
	var fields map[string]json.RawMessage
	if err != nil || len(body) != 0 && (json.Unmarshal(body, &fields) != nil || fields == nil || len(fields) != 0) {
		fail(w, http.StatusBadRequest, "INVALID_REQUEST")
		return
	}
	if reason := s.focusedBlockReason(); reason != "" {
		s.clearFocusedCapture(epoch)
		send(w, http.StatusOK, map[string]any{"applyReady": false, "applyBlockReason": reason})
		return
	}
	candidate, label, status := s.captureFocused()
	field, ok := candidate.(conditionalFocusedField)
	if !ok || status != inputReady {
		if candidate != nil {
			candidate.close()
			if status == inputReady {
				status = inputUnsafeTarget
			}
		}
		send(w, http.StatusOK, map[string]any{"applyReady": false, "applyBlockReason": focusReason(status, "NO_EDITABLE_FOCUS")})
		return
	}
	c := &focusedCapture{id: UUID(), deadline: time.Now().Add(focusedCaptureLifetime), field: field}
	captures := s.focusedCaptures[epoch]
	if captures == nil {
		captures = make(map[string]*focusedCapture)
		s.focusedCaptures[epoch] = captures
	}
	if len(captures) >= maxFocusedCapturesPerPeer {
		var oldest *focusedCapture
		for _, pending := range captures {
			if oldest == nil || pending.deadline.Before(oldest.deadline) {
				oldest = pending
			}
		}
		s.removeFocusedCapture(epoch, oldest.id).field.close()
	}
	captures[c.id] = c
	c.timer = time.AfterFunc(time.Until(c.deadline), func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if expired := s.removeFocusedCapture(epoch, c.id); expired != nil {
			expired.field.close()
		}
	})
	send(w, http.StatusOK, map[string]any{"applyReady": true, "target": map[string]string{
		"id": c.id, "kind": "macos_ax", "label": label, "invocationId": c.id,
	}})
}

func (s *Server) focusedBlockReason() string {
	return focusReason(s.focusedView().Status, "")
}

func (s *Server) clearFocusedCapture(epoch string) {
	for _, c := range s.focusedCaptures[epoch] {
		c.timer.Stop()
		c.field.close()
	}
	delete(s.focusedCaptures, epoch)
}

func (s *Server) removeFocusedCapture(epoch, id string) *focusedCapture {
	captures := s.focusedCaptures[epoch]
	c := captures[id]
	if c == nil {
		return nil
	}
	delete(captures, id)
	if len(captures) == 0 {
		delete(s.focusedCaptures, epoch)
	}
	c.timer.Stop()
	return c
}

func (s *Server) takeFocusedCapture(epoch, id string) (*focusedCapture, string) {
	if reason := s.focusedBlockReason(); reason != "" {
		s.clearFocusedCapture(epoch)
		return nil, reason
	}
	c := s.removeFocusedCapture(epoch, id)
	if c == nil {
		return nil, "FOCUS_CHANGED"
	}
	if !time.Now().Before(c.deadline) {
		c.field.close()
		return nil, "FOCUS_CHANGED"
	}
	return c, ""
}

func focusReason(status inputStatus, fallback string) string {
	switch status {
	case inputPermission:
		return "ACCESSIBILITY_PERMISSION"
	case inputFocus:
		return "FOCUS_CHANGED"
	case inputUnsafeTarget:
		return "UNSAFE_FOCUSED_TARGET"
	default:
		return fallback
	}
}

func (s *Server) fixedNativeBinding(p Peer) *nativeBinding {
	b := s.native
	if s.focusedInput || s.openDesk || p.OpenDeskDocument != "" || b == nil || b.epoch != p.Epoch {
		return nil
	}
	return b
}

func (b *nativeBinding) ready() bool {
	return b != nil && b.confirmed && b.field.status() == inputReady
}

func (s *Server) bindNative(w http.ResponseWriter, r *http.Request) {
	var a struct {
		Epoch string `json:"epoch"`
	}
	if !read(w, r, &a, "epoch") {
		return
	}
	p, ok := s.st.Peers[a.Epoch]
	if s.paused || !ok || p.Revoked || s.openDesk || s.focusedInput || p.OpenDeskDocument != "" || s.bound != "" || s.externalActive("") || s.native != nil {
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
func (s *Server) applyNative(key string, entry Entry, field nativeField, targetID string, deadline time.Time) (Receipt, bool) {
	var result insertResult
	var start int
	var reason string
	if s.focusedInput {
		focused, ok := field.(conditionalFocusedField)
		if !ok || !s.hasFocusedWriter() {
			reason = "UNSAFE_FOCUSED_TARGET"
		} else if status := focused.status(); status != inputReady {
			reason = focusReason(status, "FOCUS_CHANGED")
		} else if !time.Now().Before(deadline) {
			reason = "FOCUS_CHANGED"
		} else {
			result, start = focused.applyFocused(entry.Delivery.Kind, entry.Delivery.Payload, deadline)
			switch result {
			case insertRejected:
				reason = "UNSUPPORTED_TEXT"
				if entry.Delivery.Kind == "newline" {
					reason = "NEWLINE_UNSUPPORTED"
				}
			case insertSelectionNotCollapsed:
				reason = "SELECTION_NOT_COLLAPSED"
			case insertFocusChanged:
				reason = "FOCUS_CHANGED"
			case insertAnchorConflict:
				reason = "ANCHOR_CONFLICT"
			case insertPermissionLost:
				reason = "ACCESSIBILITY_PERMISSION"
			}
		}
	} else {
		result, start = field.insert(entry.Delivery.Payload)
	}
	rc := entry.Receipt
	if result == insertUncertain {
		if !s.focusedInput {
			s.clearNative()
		}
		return rc, true
	}
	rc.Revision++
	if result == insertProved {
		rc.State, rc.Apply = "APPLIED", "PROVED"
		rc.Anchor = &Anchor{Document: targetID, Generation: 1, Revision: entry.Ordinal,
			Start: start, End: start + len(entry.Delivery.Payload), Unit: "utf8_bytes", Hash: rc.Hash, Target: "macos_ax"}
	} else {
		rc.State, rc.Apply, rc.Reason = "NOT_APPLIED", "REJECTED", reason
	}
	entry.Receipt = rc
	n := clone(s.st)
	n.Entries[key] = entry
	return rc, s.commit(n)
}
