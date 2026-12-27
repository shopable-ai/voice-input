package main

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/receiver"
)

func TestPairDiscoveredTLS13(t *testing.T) {
	sender, device, requestID, epoch := receiver.UUID(), receiver.UUID(), receiver.UUID(), receiver.UUID()
	const name = "Test phone"
	const finish = "info start save finish"
	ok := map[string]any{"pairingEpoch": epoch}
	manual := map[string]any{"manual": true}
	problem := func(code string) map[string]any { return map[string]any{"error": code} }
	pending := problem("pairing-pending")
	for _, tc := range []struct {
		name   string
		status int
		steps  string
		want   map[string]any
	}{
		{"open", 200, finish, ok},
		{"matching pin", 200, finish, ok},
		{"closed", 0, "info", manual},
		{"legacy", 0, "info", manual},
		{"wrong device", 0, "info", problem("identity-mismatch")},
		{"wrong pin", 0, "", problem("identity-mismatch")},
		{"bad request ID", 0, "info start", problem("invalid-response")},
		{"save failed", 0, "info start save", problem("vault-unavailable")},
		{"rejected", 403, finish, problem("auto-pairing-rejected")},
		{"busy", 409, finish, problem("auto-pairing-busy")},
		{"expired", 410, finish, problem("auto-pairing-closed")},
		{"rate limited", 429, finish, problem("auto-pairing-rate-limited")},
		{"bad scopes", 200, finish, pending},
		{"bad sender", 200, finish, pending},
		{"bad target", 200, finish, pending},
		{"bad epoch", 200, finish, pending},
		{"accepted", 202, finish, pending},
		{"unavailable", 503, finish, pending},
		{"lost reply", 200, finish, pending},
		{"cancel after finish", 200, finish, pending},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			var mu sync.Mutex
			var steps, digest, proof string
			var saved pairingcode.Pending
			server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				mu.Lock()
				defer mu.Unlock()
				if r.URL.Path != "/v1/health" && r.Header.Get("Authorization") != "" {
					t.Error("unexpected authorization outside health")
				}
				w.Header().Set("Content-Type", "application/json")
				reply := json.NewEncoder(w)
				var body map[string]any
				if r.Method == "POST" {
					data, err := io.ReadAll(r.Body)
					if err != nil || json.Unmarshal(data, &body) != nil {
						t.Error("invalid pairing request body")
						return
					}
				}
				switch r.Method + " " + r.RequestURI {
				case "GET /v1/device/info":
					steps += "info"
					info := map[string]any{"version": 1, "deviceId": device, "name": "Mac96", "pairingOpen": true}
					if tc.name != "legacy" {
						info["autoPairingOpen"] = tc.name != "closed"
					}
					if tc.name == "wrong device" {
						info["deviceId"] = receiver.UUID()
					}
					_ = reply.Encode(info)
				case "POST /v1/pairing/auto/start":
					steps += " start"
					encoded, _ := body["nonce"].(string)
					nonce, valid := pairingcode.Decode(encoded, 32)
					digest, _ = body["tokenDigest"].(string)
					if len(body) != 6 || body["version"] != float64(1) || body["name"] != name ||
						body["senderId"] != sender || body["targetDeviceId"] != device || !valid || !pinPattern.MatchString(digest) {
						t.Error("invalid auto/start fields")
						return
					}
					key, err := r.TLS.ExportKeyingMaterial("EXPORTER-OpenDesk-Auto-Pairing-v1", nonce, 32)
					if err != nil {
						t.Error(err)
						return
					}
					proof = pairingcode.Encode(key)
					id := requestID
					if tc.name == "bad request ID" {
						id = "invalid"
					}
					_ = reply.Encode(map[string]any{"version": 1, "requestId": id})
				case "POST /v1/pairing/auto/finish":
					steps += " finish"
					if tc.status == 0 || saved.Token == "" || len(body) != 3 || body["version"] != float64(1) ||
						body["requestId"] != requestID || body["proof"] != proof {
						t.Error("finish must follow save and prove the start TLS session")
						return
					}
					if tc.status != 200 {
						w.WriteHeader(tc.status)
						if tc.status == 202 {
							_ = reply.Encode(map[string]string{"state": "PENDING"})
						}
						return
					}
					active := map[string]any{"version": 1, "state": "ACTIVE", "senderId": sender, "targetDeviceId": device,
						"pairingEpoch": epoch, "scopes": []string{"receive", "query", "cancel", "self_revoke"}}
					switch tc.name {
					case "bad scopes":
						active["scopes"] = []string{"receive"}
					case "bad sender":
						active["senderId"] = receiver.UUID()
					case "bad target":
						active["targetDeviceId"] = receiver.UUID()
					case "bad epoch":
						active["pairingEpoch"] = "invalid"
					case "lost reply":
						panic(http.ErrAbortHandler)
					case "cancel after finish":
						cancel() // The server has read the entire finish request.
						select {
						case <-r.Context().Done():
						case <-time.After(3 * time.Second):
							t.Error("finish connection stayed open after cancellation")
						}
						return
					}
					_ = reply.Encode(active)
				case "GET /v1/health":
					if tc.name != "lost reply" || steps != finish || r.Header.Get("Authorization") != "Bearer "+saved.Token {
						t.Error("health did not use the saved bearer after lost finish")
						w.WriteHeader(401)
						return
					}
					steps += " health "
					_ = reply.Encode(map[string]any{"version": 1, "deviceId": device, "senderId": sender, "pairingEpoch": epoch})
				default:
					t.Error("unexpected receiver request")
					w.WriteHeader(404)
				}
			}))
			server.TLS = &tls.Config{MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13}
			server.StartTLS()
			defer server.Close()
			u, err := endpoint(server.URL)
			if err != nil {
				t.Fatal(err)
			}
			pin := pairingcode.SPKI(server.Certificate())
			in := bridgeRequest{Address: u.Host, Sender: sender, Name: name, DeviceID: device}
			switch tc.name {
			case "matching pin":
				in.ExpectedPin, _ = json.Marshal(pin)
			case "wrong pin":
				in.ExpectedPin, _ = json.Marshal(strings.Repeat("0", 64))
			}
			got := pairDiscovered(ctx, u, in, func(host string, p pairingcode.Pending) bool {
				mu.Lock()
				defer mu.Unlock()
				steps += " save"
				sum := sha256.Sum256([]byte(p.Token))
				if _, valid := pairingcode.Decode(p.Token, 32); !valid || digest != hex.EncodeToString(sum[:]) ||
					host != u.Host || p.Pin != pin || p.Sender != sender || p.Target != device {
					t.Error("pending binding does not match start and peer certificate")
				}
				if tc.name == "save failed" {
					return false
				}
				saved = p
				return true
			})
			if !reflect.DeepEqual(got, tc.want) {
				t.Errorf("want only %v, got %d fields (error %v)", tc.want, len(got), got["error"])
			}
			mu.Lock()
			actual, p := steps, saved
			mu.Unlock()
			if actual != tc.steps && !(tc.name == "wrong pin" && actual == "info") {
				t.Fatalf("steps %q, want %q", actual, tc.steps)
			}
			if tc.name == "lost reply" {
				data, err := json.Marshal(bridgeRequest{Address: u.Host, Binding: binding{Pending: p}})
				if err != nil {
					t.Fatal(err)
				}
				h, ok := run(ctx, "health", data, nil)["health"].(health)
				if !ok || h.Epoch != epoch || h.Device != device || h.Sender != sender {
					t.Error("saved binding failed to recover the committed epoch")
				}
			}
		})
	}
}
