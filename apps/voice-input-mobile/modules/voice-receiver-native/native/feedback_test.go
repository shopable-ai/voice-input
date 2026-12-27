package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/feedback"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/receiver"
)

func TestFeedbackBridgePinnedOnceAndNoReceipt(t *testing.T) {
	token, epoch := receiver.Secret(32), receiver.UUID()
	q := feedback.Request{Kind: "applied", Mode: "tone", Tone: 2, DeliveryID: receiver.UUID(), ReceiptID: receiver.UUID(), Revision: 3, PayloadHash: receiver.Hash("private-test-draft")}
	probe := feedback.Request{Kind: "identify", Mode: "name", OperationID: receiver.UUID()}
	var calls atomic.Int32
	started, stopped := make(chan struct{}), make(chan struct{})
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		req, ok := feedback.Parse(body)
		if !ok || r.Method != "POST" || r.URL.Path != feedback.Path || r.Header.Get("Authorization") != "Bearer "+token ||
			r.Header.Get("X-Voice-Pairing-Epoch") != epoch || (req != q && req != probe) || bytes.Contains(body, []byte("private-test-draft")) {
			t.Error("unexpected feedback envelope")
			w.WriteHeader(400)
			return
		}
		switch calls.Add(1) {
		case 1, 2:
			_ = json.NewEncoder(w).Encode(req.Result("played"))
		case 3:
			w.WriteHeader(404) // An older receiver.
		case 4:
			_ = json.NewEncoder(w).Encode(probe.Result("played"))
		case 5:
			_ = json.NewEncoder(w).Encode(map[string]any{"state": "APPLIED", "applyStatus": "PROVED"})
		case 6:
			close(started)
			select {
			case <-r.Context().Done():
				close(stopped)
			case <-time.After(3 * time.Second):
				t.Error("playback cancellation not propagated")
			}
		default:
			t.Error("feedback retried")
		}
	}))
	server.TLS = &tls.Config{MinVersion: tls.VersionTLS13}
	server.StartTLS()
	defer server.Close()
	pin := pairingcode.SPKI(server.Certificate())
	b := binding{Pending: pairingcode.Pending{Sender: receiver.UUID(), Target: receiver.UUID(), Token: token, Pin: pin}, Epoch: epoch}
	post := func(ctx context.Context, body any) map[string]any {
		raw, _ := json.Marshal(body)
		request := dispatchRequest{Attempt: receiver.UUID(), Sender: b.Sender, Target: b.Target, Epoch: epoch, Pin: pin, Method: "POST", Route: feedback.Path, Body: raw}
		encoded, _ := json.Marshal(request)
		input, _ := json.Marshal(bridgeRequest{Address: server.URL, Binding: b, ExchangeJSON: string(encoded)})
		result := run(ctx, "exchange", input, nil)
		if result["receipt"] != nil || result["invocation"] != nil || (result["error"] == nil && (result["verifiedPin"] != pin || result["attemptId"] != request.Attempt)) {
			t.Error("unbound feedback result")
		}
		return result
	}
	ctx := context.Background()
	if got := post(ctx, map[string]any{"kind": "identify", "mode": "name", "operationId": probe.OperationID, "payload": "private-test-draft"}); got["error"] != "request-mismatch" || calls.Load() != 0 {
		t.Fatal(got)
	}
	for _, request := range []feedback.Request{probe, q} {
		if got := post(ctx, request); got["status"] != 200 || got["feedback"] != request.Result("played") {
			t.Fatal(got)
		}
	}
	if got := post(ctx, q); got["status"] != 404 || got["feedback"] != q.Result("unavailable") {
		t.Fatal(got)
	}
	for range 2 {
		if got := post(ctx, q); got["error"] != "invalid-feedback-response" {
			t.Fatal(got)
		}
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	done := make(chan map[string]any, 1)
	go func() { done <- post(ctx, q) }()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("no request")
	}
	cancel()
	if got := <-done; got["error"] != "cancelled" {
		t.Fatal(got)
	}
	select {
	case <-stopped:
	case <-time.After(2 * time.Second):
		t.Fatal("receiver was not cancelled")
	}
	if calls.Load() != 6 {
		t.Fatal(calls.Load())
	}
}

func TestFeedbackRejectsDifferentLaneAndUntrustedBodies(t *testing.T) {
	b := binding{Pending: pairingcode.Pending{Sender: receiver.UUID(), Target: receiver.UUID(), Pin: receiver.Hash("pin")}, Epoch: receiver.UUID()}
	raw, _ := json.Marshal(feedback.Request{Kind: "identify", Mode: "name", OperationID: receiver.UUID()})
	valid := dispatchRequest{Attempt: receiver.UUID(), Sender: b.Sender, Target: b.Target, Epoch: b.Epoch, Pin: b.Pin, Method: "POST", Route: feedback.Path, Body: raw}
	if !validDispatch(valid, b) {
		t.Fatal("valid feedback request rejected")
	}
	for _, change := range []func(*dispatchRequest){
		func(r *dispatchRequest) { r.Sender = receiver.UUID() }, func(r *dispatchRequest) { r.Target = receiver.UUID() },
		func(r *dispatchRequest) { r.Epoch = receiver.UUID() }, func(r *dispatchRequest) { r.Pin = receiver.Hash("other") },
		func(r *dispatchRequest) { r.Route += "/" }, func(r *dispatchRequest) { r.Method = "GET" },
		func(r *dispatchRequest) { r.Body = []byte("{}") }, func(r *dispatchRequest) { r.Attempt = "" },
	} {
		r := valid
		change(&r)
		if validDispatch(r, b) {
			t.Fatal("accepted untrusted envelope")
		}
	}
}
