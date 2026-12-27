package main

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/receiver"
)

// The Android vault chooses the lane. Recheck every operation against that
// lane before a socket is opened, including requests without a delivery body.
func TestDispatchBoundToDeviceAndEpoch(t *testing.T) {
	sender := receiver.UUID()
	fresh := func() binding {
		return binding{Pending: pairingcode.Pending{Sender: sender, Target: receiver.UUID(),
			Pin: receiver.Hash(receiver.UUID()), Token: receiver.Secret(32)}, Epoch: receiver.UUID()}
	}
	a, b := fresh(), fresh()
	newA := a
	newA.Epoch, newA.Token = receiver.UUID(), receiver.Secret(32)
	delivery, operation := receiver.UUID(), receiver.UUID()
	segment := func(lane binding) json.RawMessage {
		data, err := json.Marshal(map[string]string{"senderId": sender, "targetDeviceId": lane.Target,
			"pairingEpoch": lane.Epoch, "deliveryId": delivery, "operationId": operation})
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	for _, row := range []struct {
		method, route string
		body          json.RawMessage
	}{
		{http.MethodPost, segmentRoute, segment(a)},
		{http.MethodGet, segmentRoute + "/" + delivery, nil},
		{http.MethodPost, segmentRoute + "/" + delivery + "/undo", segment(a)},
		{http.MethodGet, operationRoute + "/" + operation, nil},
		{http.MethodPost, focusedInvocationRoute, json.RawMessage("{}")},
	} {
		t.Run(row.method+row.route, func(t *testing.T) {
			r := dispatchRequest{Attempt: receiver.UUID(), Sender: sender, Target: a.Target,
				Epoch: a.Epoch, Pin: a.Pin, Method: row.method, Route: row.route, Body: row.body}
			if !validDispatch(r, a) || validDispatch(r, b) || validDispatch(r, newA) {
				t.Fatal("the original request must match only its own active pairing")
			}
			for _, field := range []func(*dispatchRequest){
				func(q *dispatchRequest) { q.Sender = receiver.UUID() },
				func(q *dispatchRequest) { q.Target = b.Target },
				func(q *dispatchRequest) { q.Epoch = newA.Epoch },
				func(q *dispatchRequest) { q.Pin = b.Pin },
				func(q *dispatchRequest) { q.Body = segment(b) },
				func(q *dispatchRequest) { q.Body = segment(newA) },
			} {
				mixed := r
				field(&mixed)
				if validDispatch(mixed, a) {
					t.Fatal("accepted an operation with mixed pairing identities")
				}
			}
		})
	}
}
