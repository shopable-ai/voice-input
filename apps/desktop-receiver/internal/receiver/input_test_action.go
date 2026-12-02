package receiver

import "net/http"

const inputTestText = "\n\n## 输入测试\n- 中文 / English 🎙️\n"

type inputTestReceipt struct {
	ID     string `json:"id"`
	Epoch  string `json:"epoch"`
	Anchor Anchor `json:"anchor"`
}

func appendControlled(doc *Document, text string) *Anchor {
	start := len(doc.Text)
	doc.Text += text
	doc.Revision++
	return &Anchor{Document: doc.ID, Generation: doc.Generation, Revision: doc.Revision, Start: start, End: len(doc.Text), Unit: "utf8_bytes", Hash: Hash(text), Target: "controlled-editor"}
}

// The local test writes to the same controlled target as a phone delivery without
// impersonating a sender or consuming its sequence numbers. The caller holds mu.
func (s *Server) runInputTest(w http.ResponseWriter, r *http.Request) {
	var a struct {
		ID       string `json:"id"`
		Epoch    string `json:"epoch"`
		Revision uint64 `json:"revision"`
	}
	if !read(w, r, &a, "id", "epoch", "revision") {
		return
	}
	if !uuidRE.MatchString(a.ID) {
		fail(w, 400, "INVALID_REQUEST")
		return
	}
	peer, ok := s.st.Peers[a.Epoch]
	if s.paused || !ok || peer.Revoked || s.bound != a.Epoch || s.externalActive("") {
		fail(w, 409, "TARGET_NOT_BOUND")
		return
	}
	if last := s.st.LastInputTest; last != nil && last.ID == a.ID {
		if last.Epoch != a.Epoch || last.Anchor.Revision != a.Revision+1 {
			fail(w, 409, "ID_CONFLICT")
			return
		}
		send(w, 200, last)
		return
	}
	if s.st.Doc.Revision != a.Revision {
		fail(w, 409, "ANCHOR_CONFLICT")
		return
	}
	if len(s.st.Doc.Text)+len(inputTestText) > maxDocument {
		fail(w, 507, "STORE_FULL")
		return
	}
	n := clone(s.st)
	n.LastInputTest = &inputTestReceipt{ID: a.ID, Epoch: a.Epoch, Anchor: *appendControlled(&n.Doc, inputTestText)}
	if !s.commit(n) {
		fail(w, 503, "NOT_READY")
		return
	}
	send(w, 200, n.LastInputTest)
}
