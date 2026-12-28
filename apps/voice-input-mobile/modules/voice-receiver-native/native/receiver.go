package main

import (
	"bytes"
	"context"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/feedback"
	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

const segmentRoute = "/v1/voice-input/segments"
const operationRoute = "/v1/voice-input/operations"
const focusedInvocationRoute = "/v1/focused-input/invocations"
const maxPayload = 256 * 1024
const maxBridgeInput = 2*maxPayload + 4096

var (
	uuidPattern       = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")
	pinPattern        = regexp.MustCompile("^[a-f0-9]{64}$")
	reasonPattern     = regexp.MustCompile("^[A-Za-z][A-Za-z0-9_-]{0,63}$")
	dnsLabel          = regexp.MustCompile("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
	interfaceZone     = regexp.MustCompile("^[a-zA-Z0-9_.-]{1,32}$")
	onlyDigitsAndDots = regexp.MustCompile("^[0-9.]+$")
	errIdentity       = errors.New("identity-mismatch")
	errTLS            = errors.New("tls-certificate-invalid")
)

type binding struct {
	pairingcode.Pending
	Epoch string `json:"pairingEpoch"`
}

type dispatchRequest struct {
	Attempt string          `json:"attemptId"`
	Sender  string          `json:"senderId"`
	Target  string          `json:"targetDeviceId"`
	Epoch   string          `json:"pairingEpoch"`
	Pin     string          `json:"expectedPin"`
	Method  string          `json:"method"`
	Route   string          `json:"route"`
	Body    json.RawMessage `json:"body,omitempty"`
}

type bridgeRequest struct {
	Address      string          `json:"address"`
	Code         string          `json:"code"`
	Sender       string          `json:"senderId"`
	Name         string          `json:"name"`
	DeviceID     string          `json:"deviceId,omitempty"`
	ExpectedPin  json.RawMessage `json:"expectedPin,omitempty"`
	Binding      binding         `json:"binding"`
	ExchangeJSON string          `json:"exchangeJSON"`
	OperationID  string          `json:"operationId"`
}

type receiverTarget struct {
	InvocationID string          `json:"invocationId,omitempty"`
	Kind         string          `json:"kind"`
	Label        string          `json:"label"`
	ID           string          `json:"id"`
	Issue        json.RawMessage `json:"issue,omitempty"`
}

type receiverCapabilities struct {
	PanelDraftV1          bool `json:"panelDraftV1,omitempty"`
	FocusedInputCaptureV1 bool `json:"focusedInputCaptureV1,omitempty"`
	FocusedInputNewlineV1 bool `json:"focusedInputNewlineV1,omitempty"`
	FocusedInputUndoV1    bool `json:"focusedInputUndoV1,omitempty"`
	OpenDeskInvocation    bool `json:"openDeskInvocation"`
	DirectFocusedInput    bool `json:"directFocusedInput"`
}

func (c *receiverCapabilities) UnmarshalJSON(data []byte) error {
	// Legacy receivers advertise capabilities as an array. Focus modes
	// are enabled only by boolean flags in the capability object.
	var flags map[string]json.RawMessage
	_ = json.Unmarshal(data, &flags)
	c.PanelDraftV1 = string(flags["panelDraftV1"]) == "true"
	c.OpenDeskInvocation = string(flags["openDeskInvocation"]) == "true"
	c.DirectFocusedInput = string(flags["directFocusedInput"]) == "true"
	c.FocusedInputCaptureV1 = string(flags["focusedInputCaptureV1"]) == "true"
	c.FocusedInputNewlineV1 = c.DirectFocusedInput && string(flags["focusedInputNewlineV1"]) == "true"
	c.FocusedInputUndoV1 = c.DirectFocusedInput && string(flags["focusedInputUndoV1"]) == "true"
	return nil
}

type health struct {
	Version            int                  `json:"version"`
	Device             string               `json:"deviceId"`
	Sender             string               `json:"senderId"`
	Epoch              string               `json:"pairingEpoch"`
	ReceiveReady       bool                 `json:"receiveReady"`
	ApplyReady         bool                 `json:"applyReady"`
	Capabilities       receiverCapabilities `json:"capabilities"`
	Target             *receiverTarget      `json:"target"`
	TargetBindingID    json.RawMessage      `json:"targetBindingId,omitempty"`
	ApplyBlockReason   json.RawMessage      `json:"applyBlockReason,omitempty"`
	ReceiveBlockReason json.RawMessage      `json:"receiveBlockReason,omitempty"`
	Name               string               `json:"name"`
}

func endpoint(raw string) (*url.URL, error) {
	raw = strings.TrimSpace(raw)
	authority := raw
	if strings.Contains(raw, "://") {
		u, err := url.Parse(raw)
		if err != nil || u.Scheme != "https" || u.User != nil || u.Opaque != "" ||
			u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || strings.Contains(raw, "#") ||
			(u.EscapedPath() != "" && u.EscapedPath() != "/") {
			return nil, errors.New("invalid-address")
		}
		authority = u.Host
	}
	host, port, err := net.SplitHostPort(authority)
	n, portErr := strconv.ParseUint(port, 10, 16)
	if err != nil || portErr != nil || n == 0 || strings.HasPrefix(port, "+") {
		return nil, errors.New("invalid-address")
	}
	if ip, ipErr := netip.ParseAddr(host); ipErr == nil {
		if ip.IsUnspecified() || ip.IsMulticast() || (ip.Zone() != "" && !interfaceZone.MatchString(ip.Zone())) {
			return nil, errors.New("invalid-address")
		}
		host = ip.String()
	} else {
		host = strings.ToLower(strings.TrimSuffix(host, "."))
		if host == "" || len(host) > 253 || onlyDigitsAndDots.MatchString(host) {
			return nil, errors.New("invalid-address")
		}
		for _, label := range strings.Split(host, ".") {
			if !dnsLabel.MatchString(label) {
				return nil, errors.New("invalid-address")
			}
		}
	}
	return &url.URL{Scheme: "https", Host: net.JoinHostPort(host, strconv.FormatUint(n, 10))}, nil
}

func run(ctx context.Context, op string, input []byte, save func(string, pairingcode.Pending) bool) map[string]any {
	var in bridgeRequest
	if len(input) > maxBridgeInput || json.Unmarshal(input, &in) != nil {
		return failure("invalid-request")
	}
	u, err := endpoint(in.Address)
	if err != nil {
		return failure("invalid-address")
	}
	if op == "pair-discovered" {
		ip, err := netip.ParseAddr(u.Hostname())
		if err != nil || ip.Is4In6() || !(ip.IsPrivate() || ip.IsLinkLocalUnicast() && (ip.Is4() || ip.Zone() != "")) {
			return failure("invalid-address")
		}
		return pairDiscovered(ctx, u, in, save)
	}
	if op == "pair" {
		if !pairingcode.ValidCode(in.Code) || !uuidPattern.MatchString(in.Sender) {
			return failure("invalid-code")
		}
		saved, vaultFailed := false, false
		active, pairErr := pairingcode.PairWithConfirmation(ctx, u.String(), "-", in.Code, in.Sender, in.Name, func(p pairingcode.Pending) error {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			// The production client calls this only after verifying the receiver's PAKE proof.
			saved = save(u.Host, p)
			vaultFailed = !saved
			if vaultFailed {
				return errors.New("vault-unavailable")
			}
			return nil
		})
		if pairErr == nil {
			return map[string]any{"pairingEpoch": active.Epoch}
		}
		if vaultFailed {
			return failure("vault-unavailable")
		}
		if saved {
			if networkReason(ctx, pairErr) == "timeout" {
				return failure("pairing-pending-timeout")
			}
			return failure("pairing-pending")
		}
		switch message := pairErr.Error(); {
		case strings.Contains(message, "PAKE proof failed"):
			return failure("incorrect-code")
		case strings.HasSuffix(message, "HTTP 410"):
			return failure("code-unavailable")
		case strings.HasSuffix(message, "HTTP 429"):
			return failure("code-locked")
		case strings.Contains(message, "receiver certificate"):
			return failure("tls-certificate-invalid")
		}
		return failure(networkReason(ctx, pairErr))
	}
	b := in.Binding
	if _, ok := pairingcode.Decode(b.Token, 32); !ok || !uuidPattern.MatchString(b.Sender) ||
		!uuidPattern.MatchString(b.Target) || !pinPattern.MatchString(b.Pin) {
		return failure("binding-unavailable")
	}
	switch op {
	case "health":
		if b.Epoch != "" && !uuidPattern.MatchString(b.Epoch) {
			return failure("binding-unavailable")
		}
		return checkHealth(ctx, u, b)
	case "exchange":
		var request dispatchRequest
		if len(in.ExchangeJSON) > maxPayload || json.Unmarshal([]byte(in.ExchangeJSON), &request) != nil || !validDispatch(request, b) {
			return failure("request-mismatch")
		}
		return exchange(ctx, u, b, request)
	case "revoke":
		if !uuidPattern.MatchString(b.Epoch) || !uuidPattern.MatchString(in.OperationID) {
			return failure("request-mismatch")
		}
		return revoke(ctx, u, b, in.OperationID)
	default:
		return failure("invalid-request")
	}
}

func failure(reason string) map[string]any { return map[string]any{"error": reason} }

func networkReason(ctx context.Context, err error) string {
	switch {
	case errors.Is(ctx.Err(), context.Canceled):
		return "cancelled"
	case errors.Is(ctx.Err(), context.DeadlineExceeded), errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, errIdentity):
		return "identity-mismatch"
	case errors.Is(err, errTLS):
		return "tls-certificate-invalid"
	default:
		return "offline"
	}
}

// Requests using a stored binding always require the exact saved SPKI.
func pinnedClient(ctx context.Context, u *url.URL, pin string) (*http.Client, func(), string, error) {
	if pin == "" {
		return nil, nil, "", errIdentity
	}
	client, closeClient, _, err := receiverClient(ctx, u, pin)
	if err != nil {
		return nil, nil, "", err
	}
	return client, closeClient, pin, nil
}

// Only the initial device info lookup may omit the pin. The returned TLS
// state belongs to the single socket used by the HTTP transport.
func receiverClient(ctx context.Context, u *url.URL, pin string) (*http.Client, func(), tls.ConnectionState, error) {
	dialer := &tls.Dialer{NetDialer: &net.Dialer{Timeout: 3 * time.Second}, Config: &tls.Config{
		MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13, ServerName: u.Hostname(),
		NextProtos:         []string{"http/1.1"},
		InsecureSkipVerify: true, // VerifyConnection checks the self-issued leaf and any required pin.
		VerifyConnection: func(state tls.ConnectionState) error {
			if state.Version != tls.VersionTLS13 || len(state.PeerCertificates) == 0 {
				return errTLS
			}
			leaf := state.PeerCertificates[0]
			if pin != "" && subtle.ConstantTimeCompare([]byte(pairingcode.SPKI(leaf)), []byte(pin)) != 1 {
				return errIdentity
			}
			now := time.Now()
			if now.Before(leaf.NotBefore) || now.After(leaf.NotAfter) ||
				!slices.Contains(leaf.ExtKeyUsage, x509.ExtKeyUsageServerAuth) || leaf.KeyUsage&x509.KeyUsageDigitalSignature == 0 {
				return errTLS
			}
			return nil
		},
	}}
	conn, err := dialer.DialContext(ctx, "tcp", u.Host)
	if err != nil {
		return nil, nil, tls.ConnectionState{}, err
	}
	state := conn.(*tls.Conn).ConnectionState()
	var taken atomic.Bool
	transport := &http.Transport{
		DisableCompression: true, MaxResponseHeaderBytes: 32 * 1024,
		DialTLSContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			if taken.Swap(true) {
				return nil, errors.New("TLS connection already used")
			}
			return conn, nil
		},
	}
	client := &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	return client, func() { stop(); _ = conn.Close(); transport.CloseIdleConnections() }, state, nil
}

func roundTrip(ctx context.Context, client *http.Client, method, address, token, epoch string, body []byte, closeAfter bool, limit int64) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, address, bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	req.Close = closeAfter
	// Disable the transport's ability to reconstruct a request body.
	req.GetBody = nil
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if epoch != "" {
		req.Header.Set("X-Voice-Pairing-Epoch", epoch)
	}
	response, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != 200 && response.StatusCode != 202 {
		undo := strings.HasSuffix(req.URL.Path, "/undo") || strings.HasPrefix(req.URL.Path, operationRoute+"/")
		panelConflict := req.Method == http.MethodPost && req.URL.Path == segmentRoute && response.StatusCode == http.StatusConflict
		if !panelConflict && (!undo || (response.StatusCode != 404 && response.StatusCode != 409 && response.StatusCode != 423)) {
			return response.StatusCode, nil, nil
		}
		limit = 4096
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return 0, nil, errors.New("response unavailable")
	}
	return response.StatusCode, data, nil
}

func checkHealth(ctx context.Context, u *url.URL, b binding) map[string]any {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	client, closeClient, _, err := pinnedClient(ctx, u, b.Pin)
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	defer closeClient()
	status, data, err := roundTrip(ctx, client, "GET", u.String()+"/v1/health", b.Token, "", nil, false, 4096)
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	if status == 401 || status == 403 {
		if b.Epoch == "" {
			return failure("activation-unconfirmed")
		}
		return failure("authorization-revoked")
	}
	var h health
	if status != 200 {
		return failure("receiver-unavailable")
	}
	if json.Unmarshal(data, &h) != nil || h.Version != 1 || h.Device != b.Target || h.Sender != b.Sender ||
		!uuidPattern.MatchString(h.Epoch) || (b.Epoch != "" && h.Epoch != b.Epoch) {
		return failure("identity-mismatch")
	}
	var targetBindingID string
	if json.Unmarshal(h.TargetBindingID, &targetBindingID) != nil || !uuidPattern.MatchString(targetBindingID) {
		h.TargetBindingID = nil
	}
	h.Name = ""
	nameCtx, endName := context.WithTimeout(ctx, 600*time.Millisecond)
	defer endName()
	status, data, err = roundTrip(nameCtx, client, "GET", u.String()+"/v1/device/info", "", "", nil, true, 4096)
	var info health
	if err == nil && status == 200 && json.Unmarshal(data, &info) == nil && info.Version == 1 && info.Device == b.Target {
		h.Name = info.Name
	}
	return map[string]any{"health": h}
}

func validDispatch(r dispatchRequest, b binding) bool {
	if !uuidPattern.MatchString(r.Attempt) || !uuidPattern.MatchString(b.Epoch) || r.Epoch != b.Epoch ||
		r.Sender != b.Sender || r.Target != b.Target || r.Pin != b.Pin {
		return false
	}
	if r.Method == "GET" {
		if len(r.Body) != 0 {
			return false
		}
		for _, prefix := range []string{segmentRoute + "/", operationRoute + "/"} {
			if id, ok := strings.CutPrefix(r.Route, prefix); ok && uuidPattern.MatchString(id) {
				return true
			}
		}
		return false
	}
	if r.Method != "POST" {
		return false
	}
	if r.Route == feedback.Path {
		_, ok := feedback.Parse(r.Body)
		return ok
	}
	if r.Route == focusedInvocationRoute {
		var body map[string]json.RawMessage
		return json.Unmarshal(r.Body, &body) == nil && body != nil && len(body) == 0
	}
	if strings.HasPrefix(r.Route, segmentRoute+"/") && strings.HasSuffix(r.Route, "/undo") {
		var undo struct {
			Delivery  string `json:"deliveryId"`
			Operation string `json:"operationId"`
			Target    string `json:"targetDeviceId"`
			Epoch     string `json:"pairingEpoch"`
		}
		return json.Unmarshal(r.Body, &undo) == nil && uuidPattern.MatchString(undo.Delivery) && uuidPattern.MatchString(undo.Operation) &&
			r.Route == segmentRoute+"/"+undo.Delivery+"/undo" && undo.Target == b.Target && undo.Epoch == b.Epoch
	}
	if r.Route != segmentRoute {
		return false
	}
	var within struct {
		Delivery string `json:"deliveryId"`
		Sender   string `json:"senderId"`
		Target   string `json:"targetDeviceId"`
		Epoch    string `json:"pairingEpoch"`
	}
	return json.Unmarshal(r.Body, &within) == nil && uuidPattern.MatchString(within.Delivery) &&
		within.Sender == b.Sender && within.Target == b.Target && within.Epoch == b.Epoch
}

func exchange(ctx context.Context, u *url.URL, b binding, r dispatchRequest) map[string]any {
	if r.Route == feedback.Path {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, 4*time.Second)
		defer cancel()
	}
	client, closeClient, pin, err := pinnedClient(ctx, u, b.Pin)
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	defer closeClient()
	status, data, err := roundTrip(ctx, client, r.Method, u.String()+r.Route, b.Token, b.Epoch, r.Body, true, maxPayload)
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	if r.Route == feedback.Path {
		// This response cannot enter the delivery receipt or outbox path.
		q, _ := feedback.Parse(r.Body)
		result := q.Result("unavailable")
		if status == http.StatusOK {
			var ok bool
			if result, ok = q.ParseResult(data); !ok {
				return failure("invalid-feedback-response")
			}
		}
		return map[string]any{"attemptId": r.Attempt, "verifiedPin": pin, "status": status, "feedback": result}
	}
	if r.Route == focusedInvocationRoute {
		var invocation struct {
			ApplyReady       *bool           `json:"applyReady"`
			ApplyBlockReason string          `json:"applyBlockReason,omitempty"`
			Target           *receiverTarget `json:"target,omitempty"`
		}
		if status == 200 && (json.Unmarshal(data, &invocation) != nil || invocation.ApplyReady == nil) {
			return failure("invalid-invocation-response")
		}
		return map[string]any{"attemptId": r.Attempt, "verifiedPin": pin, "status": status, "invocation": invocation}
	}
	if status >= 400 && len(data) > 0 {
		var details struct {
			Version int `json:"version"`
			Error   struct {
				Code string `json:"code"`
			} `json:"error"`
		}
		// The panel host returns an unversioned error envelope. Only expose its
		// specific stale-target diagnostic. This is never an application receipt.
		valid := json.Unmarshal(data, &details) == nil
		if status == http.StatusConflict && r.Method == http.MethodPost && r.Route == segmentRoute {
			if !valid || details.Error.Code != "TARGET_BINDING_CHANGED" || (details.Version != 0 && details.Version != 1) {
				valid = false
			}
		} else {
			valid = valid && details.Version == 1
		}
		if valid && reasonPattern.MatchString(details.Error.Code) {
			return map[string]any{"attemptId": r.Attempt, "verifiedPin": pin, "status": status, "reason": details.Error.Code}
		}
	}
	var receipt map[string]any
	if (status == 200 || status == 202) && (json.Unmarshal(data, &receipt) != nil || receipt == nil) {
		return failure("invalid-receipt")
	}
	return map[string]any{"attemptId": r.Attempt, "verifiedPin": pin, "status": status, "receipt": receipt}
}

func revoke(ctx context.Context, u *url.URL, b binding, operation string) map[string]any {
	client, closeClient, _, err := pinnedClient(ctx, u, b.Pin)
	if err != nil {
		return failure(networkReason(ctx, err))
	}
	defer closeClient()
	body, _ := json.Marshal(map[string]string{"operationId": operation, "pairingEpoch": b.Epoch})
	status, data, err := roundTrip(ctx, client, "POST", u.String()+"/v1/pairing/revoke", b.Token, b.Epoch, body, true, 4096)
	var ack struct {
		State string `json:"state"`
		Epoch string `json:"pairingEpoch"`
	}
	return map[string]any{"remoteRevoked": err == nil && status == 200 && json.Unmarshal(data, &ack) == nil && ack.State == "REVOKED" && ack.Epoch == b.Epoch}
}

func main() {}
