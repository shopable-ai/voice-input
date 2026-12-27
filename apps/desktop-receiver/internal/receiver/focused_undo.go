package receiver

import "net/http"

type focusedEditField interface {
	nativeField
	rebaseUndoAfterNewline(focusedEditField)
}

// A legacy AX inverse may change selection before it even attempts to edit.
// Never retain it as a focused undo proof.
type conditionalUndoField interface {
	conditionalFocusedField
	focusedEditField
	// Verify the live field, selection and exact applied range at execution.
	// Never select the old range as a separate preparatory edit.
	undoFocused() insertResult
}

// Keep one live AX proof per pairing. The on-disk receipt survives restart,
// but a receiver process cannot reestablish the original element's identity.
type focusedUndoEdit struct {
	key   string
	field conditionalUndoField
}

func (s *Server) clearFocusedUndo(epoch string) {
	if edit, ok := s.focusedUndoEdits[epoch]; ok {
		delete(s.focusedUndoEdits, epoch)
		edit.field.close()
	}
}

func (s *Server) recordFocusedEdit(key string, d Delivery, rc Receipt, field nativeField) bool {
	// Any pending write, including a draft, can still change the field.
	// Drop the live proof so undo checks the pairing's durable receipts.
	if rc.State == "UNKNOWN" {
		s.clearFocusedUndo(d.Epoch)
		return false
	}
	if rc.State != "APPLIED" {
		return false
	}
	focused, ok := field.(conditionalUndoField)
	switch d.Kind {
	case "segment":
		s.clearFocusedUndo(d.Epoch)
		if ok {
			s.focusedUndoEdits[d.Epoch] = focusedUndoEdit{key, focused}
			return true
		}
	case "newline":
		if previous, exists := s.focusedUndoEdits[d.Epoch]; exists && ok {
			previous.field.rebaseUndoAfterNewline(focused)
		}
	}
	return false
}

func (s *Server) undoFocused(w http.ResponseWriter, key, opKey string, entry Entry, u Undo) {
	rc := entry.Receipt
	if rc.Hash != u.Hash || entry.Delivery.Kind != "segment" {
		fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
		return
	}
	if rc.State == "UNKNOWN" {
		fail(w, http.StatusLocked, "APPLY_UNKNOWN")
		return
	}
	if rc.State != "APPLIED" || rc.Apply != "PROVED" || rc.Revision != u.Revision ||
		rc.Anchor == nil || rc.Anchor.Target != "macos_ax" || u.Anchor == nil || *rc.Anchor != *u.Anchor {
		fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
		return
	}
	if reason := s.focusedBlockReason(); reason != "" {
		fail(w, http.StatusConflict, reason)
		return
	}

	edit, ok := s.focusedUndoEdits[rc.Epoch]
	if !ok || edit.key != key {
		// A newer pending write might already have changed the document.
		var latest Entry
		for _, e := range s.st.Entries {
			if e.Delivery.Epoch != rc.Epoch || e.Delivery.InvocationID == "" ||
				e.ExternalSession != "" || e.OpenDeskDocument != "" || e.Ordinal <= latest.Ordinal {
				continue
			}
			if e.Receipt.State == "UNKNOWN" || (e.Delivery.Kind == "segment" &&
				(e.Receipt.State == "APPLIED" || e.Receipt.State == "UNDONE")) {
				latest = e
			}
		}
		switch {
		case latest.Ordinal > entry.Ordinal && latest.Receipt.State == "UNKNOWN":
			fail(w, http.StatusLocked, "APPLY_UNKNOWN")
		case latest.Ordinal > entry.Ordinal:
			fail(w, http.StatusConflict, "UNDO_NOT_LATEST")
		default:
			fail(w, http.StatusConflict, "UNDO_PROOF_UNAVAILABLE")
		}
		return
	}

	// Reserve the exact operation before touching AX. A crash after this commit
	// leaves a queryable uncertainty and must never replay the inverse.
	pending := entry
	operation := rc
	operation.State, operation.Apply, operation.Reason = "UNKNOWN", "UNCERTAIN", "UNDO_UNKNOWN"
	operation.Revision++
	pending.Receipt = operation
	n := clone(s.st)
	n.Entries[key] = pending
	n.Ops[opKey] = Operation{u, operation}
	if !s.commit(n) {
		fail(w, http.StatusServiceUnavailable, "NOT_READY")
		return
	}

	result := edit.field.undoFocused()
	if result == insertUncertain {
		s.clearFocusedUndo(rc.Epoch)
		send(w, http.StatusAccepted, operation)
		return
	}
	operation.Revision++
	if result == insertProved {
		operation.State, operation.Apply, operation.Reason = "UNDONE", "UNDONE", ""
		entry.Receipt = operation
		s.clearFocusedUndo(rc.Epoch)
	} else {
		operation.State, operation.Apply, operation.Anchor = "NOT_APPLIED", "REJECTED", nil
		switch result {
		case insertFocusChanged:
			operation.Reason = "FOCUS_CHANGED"
		case insertPermissionLost:
			operation.Reason = "ACCESSIBILITY_PERMISSION"
		default:
			operation.Reason = "ANCHOR_CONFLICT"
		}
	}
	n = clone(s.st)
	n.Entries[key] = entry
	n.Ops[opKey] = Operation{u, operation}
	if !s.commit(n) {
		fail(w, http.StatusServiceUnavailable, "NOT_READY")
		return
	}
	send(w, http.StatusOK, operation)
}
