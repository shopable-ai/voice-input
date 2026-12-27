package receiver

import (
	"net/http"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/feedback"
)

// EnableSystemFeedback is only called by the non-development executable,
// before listeners start. Opening a ledger never opens an audio device.
func (s *Server) EnableSystemFeedback() { s.playFeedback = feedback.SystemPlayer }

func (s *Server) handleFeedback(w http.ResponseWriter, r *http.Request, body []byte) {
	s.mu.Lock()
	run := s.reserveFeedback(w, r, body)
	s.mu.Unlock()
	if run != nil {
		send(w, http.StatusOK, run())
	}
}

func (s *Server) reserveFeedback(w http.ResponseWriter, r *http.Request, body []byte) func() feedback.Result {
	if len(r.Header.Values("Authorization")) > 1 || len(r.Header.Values("X-Voice-Pairing-Epoch")) > 1 {
		fail(w, http.StatusUnauthorized, "AUTH_REQUIRED")
		return nil
	}
	p, ok := s.peer(w, r, false)
	if !ok {
		return nil
	}
	if s.failed || s.paused {
		fail(w, http.StatusServiceUnavailable, "NOT_READY")
		return nil
	}
	if r.Header.Get("Content-Type") != "application/json" || r.Header.Get("Content-Encoding") != "" {
		fail(w, http.StatusUnsupportedMediaType, "UNSUPPORTED_MEDIA")
		return nil
	}
	q, ok := feedback.Parse(body)
	if !ok {
		fail(w, http.StatusBadRequest, "INVALID_REQUEST")
		return nil
	}
	if q.Kind == "applied" && !s.feedbackProved(p, q) {
		return func() feedback.Result { return q.Result("unproved") }
	}
	return s.feedback.Reserve(r.Context(), q, s.name, s.st.Device, s.playFeedback)
}

// Check the receiver's recorded readback, never an anchor or a success flag
// asserted by the phone. No part of this path can write to the target.
func (s *Server) feedbackProved(p Peer, q feedback.Request) bool {
	e, ok := s.st.Entries[p.Epoch+"/"+q.DeliveryID]
	d, r := e.Delivery, e.Receipt
	a := r.Anchor
	if !ok || e.Ordinal != s.st.Ordinal || d.Sequence != p.Max || d.Epoch != p.Epoch || d.Sender != p.Sender || d.Target != s.st.Device ||
		(d.Kind != "segment" && d.Kind != "draft") || d.ID != q.DeliveryID || d.Hash != q.PayloadHash || d.Hash != Hash(d.Payload) {
		return false
	}
	if r.State != "APPLIED" || r.Apply != "PROVED" || r.ReceiptID != q.ReceiptID || r.Revision != q.Revision ||
		r.ID != d.ID || r.Hash != d.Hash || r.Epoch != d.Epoch || r.Sender != d.Sender || r.Target != d.Target ||
		r.Segment != d.Segment || r.Sequence != d.Sequence || r.InvocationID != d.InvocationID {
		return false
	}
	if a == nil || !uuidRE.MatchString(a.Document) || a.Generation == 0 || a.Revision == 0 || a.Unit != "utf8_bytes" ||
		a.Start < 0 || a.End <= a.Start || a.End-a.Start != len(d.Payload) || a.Hash != d.Hash {
		return false
	}
	if d.InvocationID != "" && (a.Target != "macos_ax" || a.Document != d.InvocationID) {
		return false
	}
	if i := e.ExternalIntent; i != nil {
		if i.Kind != "append" || i.Result != "APPLIED" || i.Document != a.Document || i.BeforeLength != a.Start ||
			i.AfterLength != a.End || i.AfterRevision != a.Revision || !externalHashRE.MatchString(i.AfterHash) {
			return false
		}
		if e.isOpenDeskExternal() {
			return a.Target == openDeskExternalTarget && i.ExpectedAfterHash == i.AfterHash
		}
		return a.Target == openDeskTarget && e.OpenDeskDocument == a.Document && p.OpenDeskDocument == a.Document
	}
	if e.isNativeDelivery() {
		return a.Target == "macos_ax"
	}
	doc := s.st.Doc
	return a.Target == "controlled-editor" && doc.ID == a.Document && doc.Generation == a.Generation && doc.Revision == a.Revision &&
		a.End <= len(doc.Text) && doc.Text[a.Start:a.End] == d.Payload
}
