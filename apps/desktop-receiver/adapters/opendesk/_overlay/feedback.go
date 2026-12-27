package voiceinputingress

import (
	"context"
	"time"

	"opendesk/internal/voiceinputingress/feedback"
)

// This owner is reached only through ingress's TLS/bearer/epoch checks.
// Recheck revocation and the panel's durable proof before releasing the lock.
func (h *PairingHost) receiverFeedback(ctx context.Context, peer Peer, body []byte) (int, []byte) {
	q, ok := feedback.Parse(body)
	if !ok {
		return pairError(400, "INVALID_REQUEST")
	}
	h.mu.Lock()
	if ctx.Err() != nil || !h.checkListener() || h.paused {
		h.mu.Unlock()
		return pairError(503, "NOT_READY")
	}
	if !h.currentPeer(peer.Epoch) || peer.TargetDeviceID != h.state.DeviceID {
		h.mu.Unlock()
		return pairError(403, "EPOCH_REVOKED")
	}
	h.lastContact[peer.Epoch] = time.Now()
	if q.Kind == "applied" && !h.feedbackProved(ctx, peer, q) {
		h.mu.Unlock()
		return pairReply(200, q.Result("unproved"))
	}
	run := h.feedback.Reserve(ctx, q, h.name, h.state.DeviceID, h.play)
	h.mu.Unlock()
	return pairReply(200, run())
}

func (h *PairingHost) feedbackProved(ctx context.Context, peer Peer, q feedback.Request) bool {
	d := &h.draft
	if d.db == nil || d.binding == "" || d.job != nil {
		return false
	}
	r, err := h.draftReceipt(ctx, peer.Epoch, q.DeliveryID)
	a := r.Anchor
	return err == nil && r.State == "APPLIED" && r.ApplyStatus == "PROVED" &&
		r.Sender == peer.SenderID && r.Receiver == peer.TargetDeviceID && r.Epoch == peer.Epoch &&
		r.Binding == d.binding && r.ID == q.DeliveryID && r.ReceiptID == q.ReceiptID &&
		r.Revision == int(q.Revision) && r.Hash == q.PayloadHash && a != nil && a.Document == d.binding &&
		a.Generation == 1 && a.Revision == d.revision && a.Kind == draftKind &&
		a.Unit == "utf8_bytes" && a.Start >= 0 && a.End > a.Start && a.Hash == r.Hash
}
