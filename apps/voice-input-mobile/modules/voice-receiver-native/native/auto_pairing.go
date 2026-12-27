package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

// Only an explicit selection with a discovery UUID reaches this operation.
func pairDiscovered(ctx context.Context, u *url.URL, in bridgeRequest, save func(string, pairingcode.Pending) bool) map[string]any {
	if !uuidPattern.MatchString(in.Sender) || !uuidPattern.MatchString(in.DeviceID) || strings.TrimSpace(in.Name) == "" || len(in.Name) > 128 {
		return failure("invalid-request")
	}
	var pin string
	// Only omission means first use. An empty or null saved pin must fail closed.
	if in.ExpectedPin != nil && (json.Unmarshal(in.ExpectedPin, &pin) != nil || !pinPattern.MatchString(pin)) {
		return failure("identity-mismatch")
	}
	client, closeClient, state, err := receiverClient(ctx, u, pin)
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	status, data, err := roundTrip(ctx, client, http.MethodGet, u.String()+"/v1/device/info", "", "", nil, true, 4096)
	closeClient()
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	var info struct {
		Version         int    `json:"version"`
		DeviceID        string `json:"deviceId"`
		AutoPairingOpen bool   `json:"autoPairingOpen"`
	}
	if status != http.StatusOK || json.Unmarshal(data, &info) != nil || info.Version != 1 {
		return failure("invalid-receiver")
	}
	if info.DeviceID != in.DeviceID {
		return failure("identity-mismatch")
	}
	if !info.AutoPairingOpen {
		return map[string]any{"manual": true}
	}
	if save == nil {
		return failure("vault-unavailable")
	}

	var token, nonce [32]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return failure("bridge-unavailable")
	}
	if _, err := rand.Read(token[:]); err != nil {
		return failure("bridge-unavailable")
	}
	pending := pairingcode.Pending{Sender: in.Sender, Target: in.DeviceID, Pin: pairingcode.SPKI(state.PeerCertificates[0]), Token: pairingcode.Encode(token[:])}
	clear(token[:])
	// OpenDesk hashes the base64url bearer text. The bearer itself stays in the vault.
	digest := sha256.Sum256([]byte(pending.Token))
	start, _ := json.Marshal(map[string]any{
		"version": 1, "senderId": pending.Sender, "targetDeviceId": pending.Target, "name": in.Name,
		"nonce": pairingcode.Encode(nonce[:]), "tokenDigest": hex.EncodeToString(digest[:]),
	})
	client, closeClient, state, err = receiverClient(ctx, u, pending.Pin)
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	status, data, err = roundTrip(ctx, client, http.MethodPost, u.String()+"/v1/pairing/auto/start", "", "", start, true, 4096)
	closeClient()
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	if status == http.StatusNotFound || status == http.StatusMethodNotAllowed {
		return failure("auto-pairing-closed")
	}
	if reason := autoPairingRejection(status); reason != "" {
		return failure(reason)
	}
	var started struct {
		Version   int    `json:"version"`
		RequestID string `json:"requestId"`
	}
	if status != http.StatusOK || json.Unmarshal(data, &started) != nil || started.Version != 1 || !uuidPattern.MatchString(started.RequestID) {
		return failure("invalid-response")
	}
	// The proof is bound to the start socket, even when the peer closes it.
	proof, err := state.ExportKeyingMaterial("EXPORTER-OpenDesk-Auto-Pairing-v1", nonce[:], 32)
	if err != nil {
		return failure("invalid-response")
	}
	defer clear(proof)
	finish, _ := json.Marshal(map[string]any{"version": 1, "requestId": started.RequestID, "proof": pairingcode.Encode(proof)})
	defer clear(finish)
	return finishAutoPairing(ctx, u, pending, finish, save)
}

func finishAutoPairing(ctx context.Context, u *url.URL, pending pairingcode.Pending, finish []byte, save func(string, pairingcode.Pending) bool) map[string]any {
	client, closeClient, _, err := pinnedClient(ctx, u, pending.Pin)
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	defer closeClient()
	if err := ctx.Err(); err != nil {
		return failure(networkReason(ctx, err))
	}
	if !save(u.Host, pending) {
		return failure("vault-unavailable")
	}
	if err := ctx.Err(); err != nil {
		return failure(networkReason(ctx, err))
	}
	// From here only a definitive rejection can discard pending. Never repeat
	// finish on a lost or untrustworthy receipt. Kotlin checks pinned health.
	status, data, err := roundTrip(ctx, client, http.MethodPost, u.String()+"/v1/pairing/auto/finish", "", "", finish, true, 4096)
	if reason := autoPairingRejection(status); reason != "" {
		return failure(reason)
	}
	var active pairingcode.Credentials
	if err != nil || ctx.Err() != nil || status != http.StatusOK || json.Unmarshal(data, &active) != nil ||
		active.Version != 1 || active.State != "ACTIVE" || active.Sender != pending.Sender || active.Target != pending.Target ||
		!uuidPattern.MatchString(active.Epoch) || len(active.Scopes) != 4 || !slices.Contains(active.Scopes, "receive") ||
		!slices.Contains(active.Scopes, "query") || !slices.Contains(active.Scopes, "cancel") || !slices.Contains(active.Scopes, "self_revoke") {
		return failure("pairing-pending")
	}
	return map[string]any{"pairingEpoch": active.Epoch}
}

func autoPairingRejection(status int) string {
	switch status {
	case http.StatusForbidden:
		return "auto-pairing-rejected"
	case http.StatusConflict:
		return "auto-pairing-busy"
	case http.StatusGone:
		return "auto-pairing-closed"
	case http.StatusTooManyRequests:
		return "auto-pairing-rate-limited"
	default:
		return ""
	}
}
