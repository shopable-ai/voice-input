package receiver

import (
	"testing"
	"time"
)

type focusedDeadlineProbe struct {
	fakeNativeField
	deadline time.Time
}

func (f *focusedDeadlineProbe) applyFocused(_, text string, deadline time.Time) (insertResult, int) {
	f.deadline = deadline
	return f.insert(text)
}

func TestFocusedDispatchDeadlineAfterClaim(t *testing.T) {
	for _, tc := range []struct{ kind, payload string }{{"segment", "甲🐚"}, {"newline", "\n"}} {
		for _, offset := range []time.Duration{-time.Minute, time.Minute} {
			t.Run(tc.kind+"/"+offset.String(), func(t *testing.T) {
				s, err := Open(t.TempDir(), UUID(), "test", "", "", "", "")
				if err != nil {
					t.Fatal(err)
				}
				field := &focusedDeadlineProbe{fakeNativeField: fakeNativeField{state: inputReady, result: insertProved}}
				s.desktop = fakeNativeDesktop{}
				s.enableFocusedInput(func() (nativeField, string, inputStatus) { return field, "Editor", inputReady })
				// Simulate a capture that was valid when taken but may have expired during the durable claim.
				deadline := time.Now().Add(offset)
				d := Delivery{ID: UUID(), Epoch: UUID(), InvocationID: UUID(), Kind: tc.kind, Payload: tc.payload, Hash: Hash(tc.payload)}
				key := d.Epoch + "/" + d.ID
				claim := Receipt{ID: d.ID, Hash: d.Hash, ReceiptID: UUID(), State: "UNKNOWN", Apply: "UNCERTAIN", Revision: 1}
				entry := Entry{Delivery: d, Receipt: claim, Ordinal: 1}
				s.st.Entries[key] = entry
				if !s.commit(s.st) {
					t.Fatal("could not persist claim")
				}
				rc, ok := s.applyNative(key, entry, field, d.InvocationID, deadline)
				if !ok || rc.ReceiptID != claim.ReceiptID || rc.Revision != 2 || s.st.Entries[key].Receipt != rc {
					t.Fatalf("claim was not settled in place: %+v", rc)
				}
				if offset < 0 {
					if field.calls != 0 || rc.State != "NOT_APPLIED" || rc.Apply != "REJECTED" || rc.Reason != "FOCUS_CHANGED" || rc.Anchor != nil {
						t.Fatalf("expired capture: calls=%d receipt=%+v", field.calls, rc)
					}
				} else if field.calls != 1 || field.deadline != deadline || field.contents != tc.payload || rc.State != "APPLIED" || rc.Apply != "PROVED" {
					t.Fatalf("live capture lost its original deadline or payload: field=%+v receipt=%+v", field, rc)
				}
			})
		}
	}
}
