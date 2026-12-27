package receiver

import (
	"net/http"
	"sort"
	"time"
)

type openDeskPanelWrite struct {
	DeliveryID string    `json:"deliveryId"`
	Epoch      string    `json:"pairingEpoch"`
	WrittenAt  time.Time `json:"writtenAt"`
	Anchor     Anchor    `json:"anchor"`
}

func (s *Server) isOpenDeskPanel() bool { return s.openDesk && !s.openDeskAX }

func (s *Server) openDeskPanelLocal(w http.ResponseWriter, r *http.Request) bool {
	if r.Method == http.MethodGet {
		switch r.URL.Path {
		case "/external/state":
			send(w, http.StatusOK, s.openDeskPanelState())
			return true
		case "/external/peers":
			send(w, http.StatusOK, map[string]any{"peers": s.openDeskPanelPeers()})
			return true
		}
	}
	if r.Method != http.MethodPost {
		return false
	}
	switch r.URL.Path {
	case "/external/pairing-code", "/external/cancel-code", "/external/pause", "/external/resume", "/external/revoke":
		if s.failed {
			fail(w, http.StatusServiceUnavailable, "NOT_READY")
			return true
		}
	default:
		return false
	}
	switch r.URL.Path {
	case "/external/pairing-code", "/external/cancel-code":
		if r.ContentLength != 0 && !read(w, r, &struct{}{}) {
			return true
		}
		if !s.changeCode(w, r.URL.Path == "/external/pairing-code") {
			return true
		}
	case "/external/pause", "/external/resume":
		if r.ContentLength != 0 && !read(w, r, &struct{}{}) {
			return true
		}
		if !s.setPanelPaused(r.URL.Path == "/external/pause") {
			fail(w, http.StatusServiceUnavailable, "NOT_READY")
			return true
		}
	case "/external/revoke":
		var a struct {
			Epoch string `json:"epoch"`
		}
		if !read(w, r, &a, "epoch") {
			return true
		}
		if !uuidRE.MatchString(a.Epoch) {
			fail(w, http.StatusBadRequest, "INVALID_REQUEST")
			return true
		}
		if !s.revoke(a.Epoch) {
			if s.failed {
				fail(w, http.StatusServiceUnavailable, "NOT_READY")
			} else {
				fail(w, http.StatusConflict, "ID_CONFLICT")
			}
			return true
		}
	}
	send(w, http.StatusOK, s.openDeskPanelState())
	return true
}

func (s *Server) openDeskPanelPeers() []map[string]any {
	peers := []map[string]any{}
	for _, p := range s.st.Peers {
		if p.Revoked {
			continue
		}
		peer := map[string]any{"senderId": p.Sender, "name": p.Name, "epoch": p.Epoch, "documentId": p.OpenDeskDocument}
		if seen, ok := s.lastContact[p.Epoch]; ok {
			peer["lastContact"] = seen.UTC()
		}
		peers = append(peers, peer)
	}
	sort.Slice(peers, func(i, j int) bool { return peers[i]["epoch"].(string) < peers[j]["epoch"].(string) })
	return peers
}

func (s *Server) openDeskPanelState() map[string]any {
	peers := s.openDeskPanelPeers()
	availability, reason, applyReady := s.openDeskPanelAvailability(len(peers))
	v := map[string]any{
		"deviceId": s.st.Device, "name": s.name, "endpoint": s.endpoint, "paused": s.paused, "peers": peers,
		"availability": availability, "unavailableReason": reason, "applyReady": applyReady,
		"receiveReady": availability == "READY" || availability == "WAITING_FOR_PAIRING",
		"lastWrite":    s.st.OpenDeskPanelLastWrite,
		"pairedName":   "",
	}
	s.codeView(v)
	if p := s.currentCode(); p != nil && p.state == "ACTIVE" {
		if peer, ok := s.st.Peers[p.pairedEpoch]; ok && !peer.Revoked {
			v["pairedName"] = peer.Name
		}
	}
	return v
}

func (s *Server) openDeskPanelAvailability(peerCount int) (state, reason string, applyReady bool) {
	active := s.externalActive("")
	switch {
	case s.failed:
		return "UNAVAILABLE", "STORAGE_UNAVAILABLE", false
	case s.paused:
		return "PAUSED", "", false
	case active && s.external.RecoverKey != "":
		return "UNAVAILABLE", "APPLY_UNKNOWN", false
	case peerCount == 0:
		return "WAITING_FOR_PAIRING", "", false
	case !active:
		return "UNAVAILABLE", "TARGET_NOT_READY", false
	}
	x := s.external
	for _, p := range s.st.Peers {
		if x.matchesPanelPeer(p) {
			if x.Length >= maxDocument || x.Revision >= 9007199254740990 {
				return "UNAVAILABLE", "TARGET_FULL", false
			}
			return "READY", "", s.openDeskDeliveryReady(p, 1)
		}
	}
	return "UNAVAILABLE", "TARGET_NOT_READY", false
}

func (s *Server) setPanelPaused(paused bool) bool {
	if s.st.OpenDeskPanelPaused != paused {
		n := clone(s.st)
		n.OpenDeskPanelPaused = paused
		if paused {
			rejectUnstartedPanelEntries(&n, "")
		}
		if !s.commit(n) {
			return false
		}
	}
	s.paused = paused
	if paused {
		s.feedback.Invalidate()
	}
	// An idle session can be rebound after resume. Keep a handed-out attempt
	// available for its original adapter to settle during the remaining lease.
	if paused && s.external != nil && s.external.PendingKey == "" {
		s.external = nil
	}
	return true
}

func rejectUnstartedPanelEntries(n *State, epoch string) {
	for k, e := range n.Entries {
		if (epoch == "" || e.Delivery.Epoch == epoch) && e.OpenDeskDocument != "" &&
			!e.isOpenDeskExternal() && e.Receipt.State == "RECEIVED" {
			e.Receipt.State = "NOT_APPLIED"
			e.Receipt.Apply = "REJECTED"
			e.Receipt.Revision++
			n.Entries[k] = e
		}
	}
}
