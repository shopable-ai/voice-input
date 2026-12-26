package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/mendsec/cpace"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

const maxWire = 256 << 10

var (
	uuid    = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")
	errPin  = errors.New("identity-mismatch")
	errCert = errors.New("tls-certificate-invalid")
)

type request struct {
	Operation string
	Endpoint  string
	Pin       string
	DeviceID  string
	SenderID  string
	Token     string
	Epoch     string
	Code      string
	Method    string
	Route     string
	Body      json.RawMessage
}

type deviceInfo struct {
	Version         int
	DeviceID        string
	Name            string
	PairingOpen     bool
	AutoPairingOpen bool
}

type result struct {
	RequestID string               `json:"requestId,omitempty"`
	Proof     string               `json:"proof,omitempty"`
	Error     string               `json:"error,omitempty"`
	Pin       string               `json:"pin,omitempty"`
	Info      *deviceInfo          `json:"info,omitempty"`
	Pending   *pairingcode.Pending `json:"pending,omitempty"`
	Epoch     string               `json:"epoch,omitempty"`
	Status    int                  `json:"status,omitempty"`
	Body      json.RawMessage      `json:"body,omitempty"`
}

func failure(code string) result { return result{Error: code} }

func networkError(ctx context.Context, err error) result {
	switch {
	case errors.Is(err, errPin):
		return failure(errPin.Error())
	case errors.Is(err, errCert):
		return failure(errCert.Error())
	case ctx.Err() != nil:
		return failure("timeout")
	default:
		return failure("offline")
	}
}

// The caller resolves LAN hosts once. TLS dials only the resulting literal, with
// no proxy, redirects, DNS lookup, keepalive across operations, or retry dial.
func openReceiver(ctx context.Context, endpoint, pin string) (*http.Client, tls.ConnectionState, func(), error) {
	dialer := tls.Dialer{NetDialer: &net.Dialer{Timeout: 3 * time.Second}, Config: &tls.Config{
		MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13,
		NextProtos: []string{"http/1.1"}, InsecureSkipVerify: true,
		VerifyConnection: func(state tls.ConnectionState) error {
			if len(state.PeerCertificates) == 0 {
				return errCert
			}
			leaf := state.PeerCertificates[0]
			if pin != "" && subtle.ConstantTimeCompare([]byte(pin), []byte(pairingcode.SPKI(leaf))) != 1 {
				return errPin
			}
			now := time.Now()
			if now.Before(leaf.NotBefore) || now.After(leaf.NotAfter) ||
				!slices.Contains(leaf.ExtKeyUsage, x509.ExtKeyUsageServerAuth) || leaf.KeyUsage&x509.KeyUsageDigitalSignature == 0 {
				return errCert
			}
			return nil
		},
	}}
	conn, err := dialer.DialContext(ctx, "tcp", endpoint)
	if err != nil {
		return nil, tls.ConnectionState{}, nil, err
	}
	var used atomic.Bool
	transport := &http.Transport{
		DisableCompression: true, MaxResponseHeaderBytes: 32 << 10,
		DialTLSContext: func(context.Context, string, string) (net.Conn, error) {
			if used.Swap(true) {
				return nil, errors.New("receiver TLS connection was lost")
			}
			return conn, nil
		},
	}
	client := &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	return client, conn.(*tls.Conn).ConnectionState(), func() { _ = conn.Close(); transport.CloseIdleConnections() }, nil
}

func roundTrip(ctx context.Context, client *http.Client, endpoint, method, route, token, epoch string, body []byte) result {
	r, err := http.NewRequestWithContext(ctx, method, "https://"+strings.ReplaceAll(endpoint, "%", "%25")+route, bytes.NewReader(body))
	if err != nil {
		return failure("invalid-request")
	}
	r.GetBody = nil
	r.Header.Set("Accept", "application/json")
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	if epoch != "" {
		r.Header.Set("X-Voice-Pairing-Epoch", epoch)
	}
	response, err := client.Do(r)
	if err != nil {
		return networkError(ctx, err)
	}
	defer response.Body.Close()
	status := response.StatusCode
	if status >= 300 && status < 400 {
		return failure("receiver-redirect")
	}
	limit := maxWire
	if status != 200 && status != 202 {
		undo := strings.HasSuffix(route, "/undo") || strings.HasPrefix(route, "/v1/voice-input/operations/")
		if !undo || (status != 404 && status != 409 && status != 423) {
			return result{Status: status}
		}
		limit = 4096
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, int64(limit+1)))
	if err != nil {
		return networkError(ctx, err)
	}
	if status >= 400 && (len(data) > limit || !json.Valid(data)) {
		return result{Status: status}
	}
	if len(data) > limit || len(bytes.TrimSpace(data)) == 0 || bytes.TrimSpace(data)[0] != '{' || !json.Valid(data) {
		return failure("invalid-response")
	}
	return result{Status: status, Body: data}
}

func pair(ctx context.Context, client *http.Client, state *tls.ConnectionState, req request) result {
	if !pairingcode.ValidCode(req.Code) || !uuid.MatchString(req.SenderID) || !uuid.MatchString(req.DeviceID) {
		return failure("invalid-request")
	}
	var nonce, token [32]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return failure("bridge-unavailable")
	}
	start := pairingcode.Start{Version: 1, Sender: req.SenderID, Target: req.DeviceID, Name: "Huajiuxu Web", Nonce: pairingcode.Encode(nonce[:])}
	channel, err := pairingcode.Channel(state, nonce[:])
	if err != nil {
		return failure("tls-certificate-invalid")
	}
	config, err := pairingcode.Config(req.Code, start, req.Pin, channel, pairingcode.SenderAD)
	if err != nil {
		return failure("invalid-request")
	}
	defer clear(config.PRS)
	initiator, first, err := cpace.NewInitiator(config)
	if err != nil {
		return failure("bridge-unavailable")
	}
	start.Message = pairingcode.Encode(first)
	data, _ := json.Marshal(start)
	reply := roundTrip(ctx, client, req.Endpoint, "POST", pairingcode.StartPath, "", "", data)
	if reply.Error != "" {
		return reply
	}
	switch reply.Status {
	case 410:
		return failure("code-unavailable")
	case 429:
		return failure("code-locked")
	case 200:
	default:
		return failure("pairing-rejected")
	}
	var started pairingcode.Started
	if len(reply.Body) > 4096 || json.Unmarshal(reply.Body, &started) != nil || started.Version != 1 || !uuid.MatchString(started.Attempt) {
		return failure("invalid-response")
	}
	proof, ok := pairingcode.Decode(started.Message, pairingcode.ReplySize)
	if !ok {
		return failure("invalid-response")
	}
	confirm, key, err := initiator.Finish(proof)
	if err != nil || string(key.PeerAD) != pairingcode.ReceiverAD {
		return failure("incorrect-code")
	}
	if _, err := rand.Read(token[:]); err != nil {
		return failure("bridge-unavailable")
	}
	pending := pairingcode.Pending{Sender: req.SenderID, Target: req.DeviceID, Pin: req.Pin, Token: pairingcode.Encode(token[:])}
	clear(token[:])
	// Stage the credential through the private process pipe before finish. A lost
	// finish response can be resolved using authenticated health on the same pin.
	if err := json.NewEncoder(os.Stdout).Encode(result{Pending: &pending}); err != nil {
		return failure("bridge-unavailable")
	}
	data, _ = json.Marshal(pairingcode.Finish{Version: 1, Attempt: started.Attempt, Message: pairingcode.Encode(confirm), Token: pending.Token})
	reply = roundTrip(ctx, client, req.Endpoint, "POST", pairingcode.FinishPath, "", "", data)
	var active pairingcode.Credentials
	if reply.Status != 200 || len(reply.Body) > 4096 || json.Unmarshal(reply.Body, &active) != nil ||
		active.Version != 1 || active.State != "ACTIVE" || active.Sender != req.SenderID || active.Target != req.DeviceID || !uuid.MatchString(active.Epoch) {
		return failure("pairing-pending")
	}
	return result{Epoch: active.Epoch}
}

func autoPairStart(ctx context.Context, client *http.Client, state tls.ConnectionState, req request) result {
	if !uuid.MatchString(req.SenderID) || !uuid.MatchString(req.DeviceID) {
		return failure("invalid-request")
	}
	if _, ok := pairingcode.Decode(req.Token, 32); !ok {
		return failure("invalid-request")
	}
	var nonce [32]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return failure("bridge-unavailable")
	}
	tokenDigest := sha256.Sum256([]byte(req.Token))
	data, _ := json.Marshal(map[string]any{
		"version": 1, "senderId": req.SenderID, "targetDeviceId": req.DeviceID,
		"name": "Huajiuxu Web", "nonce": pairingcode.Encode(nonce[:]), "tokenDigest": hex.EncodeToString(tokenDigest[:]),
	})
	reply := roundTrip(ctx, client, req.Endpoint, "POST", "/v1/pairing/auto/start", "", "", data)
	if reply.Status != 200 || reply.Error != "" {
		return result{Status: reply.Status, Error: reply.Error}
	}
	var started struct {
		Version   int    `json:"version"`
		RequestID string `json:"requestId"`
	}
	if len(reply.Body) > 4096 || json.Unmarshal(reply.Body, &started) != nil || started.Version != 1 || !uuid.MatchString(started.RequestID) {
		return failure("invalid-response")
	}
	// The pinned client uses the same TLS connection for the start request.
	proof, err := state.ExportKeyingMaterial("EXPORTER-OpenDesk-Auto-Pairing-v1", nonce[:], 32)
	if err != nil {
		return failure("invalid-response")
	}
	defer clear(proof)
	return result{Status: 200, RequestID: started.RequestID, Proof: pairingcode.Encode(proof)}
}

func allowedEndpoint(endpoint, fixture string) bool {
	addr, err := netip.ParseAddrPort(endpoint)
	if err != nil || addr.Port() == 0 {
		return false
	}
	if addr.Addr().Unmap().IsLoopback() {
		return endpoint == fixture && addr.Addr() == netip.MustParseAddr("127.0.0.1")
	}
	ip := addr.Addr()
	if ip.Is4In6() {
		return false
	}
	return ip.IsPrivate() || (ip.Is6() && ip.IsLinkLocalUnicast() && ip.Zone() != "")
}

func run(ctx context.Context, req request, fixture string) result {
	if !allowedEndpoint(req.Endpoint, fixture) || (req.Pin == "" && req.Operation != "inspect") {
		return failure("invalid-address")
	}
	client, state, closeClient, err := openReceiver(ctx, req.Endpoint, req.Pin)
	if err != nil {
		return networkError(ctx, err)
	}
	defer closeClient()
	if req.Operation == "pair" {
		return pair(ctx, client, &state, req)
	}
	if req.Operation == "auto-start" {
		return autoPairStart(ctx, client, state, req)
	}
	if req.Operation == "inspect" {
		reply := roundTrip(ctx, client, req.Endpoint, "GET", "/v1/device/info", "", "", nil)
		if reply.Error != "" {
			return reply
		}
		var info deviceInfo
		if reply.Status != 200 || len(reply.Body) > 4096 || json.Unmarshal(reply.Body, &info) != nil || info.Version != 1 || !uuid.MatchString(info.DeviceID) {
			return failure("invalid-receiver")
		}
		return result{Pin: pairingcode.SPKI(state.PeerCertificates[0]), Info: &info}
	}
	if req.Operation != "exchange" {
		return failure("invalid-request")
	}
	return roundTrip(ctx, client, req.Endpoint, req.Method, req.Route, req.Token, req.Epoch, req.Body)
}

func main() {
	var req request
	var fixture string
	if len(os.Args) == 2 {
		fixture = os.Args[1]
	}
	data, err := io.ReadAll(io.LimitReader(os.Stdin, maxWire+4097))
	out := failure("invalid-request")
	if err == nil && len(data) <= maxWire+4096 && json.Unmarshal(data, &req) == nil {
		ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
		out = run(ctx, req, fixture)
		cancel()
	}
	_ = json.NewEncoder(os.Stdout).Encode(out)
}
