package pairingcode

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sync/atomic"
	"time"

	"github.com/mendsec/cpace"
)

var uuid = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// Pending must be saved securely by the sender before finish. It permits a
// pinned health lookup after an uncertain finish, including after restart.
type Pending struct {
	Sender string `json:"senderId"`
	Target string `json:"targetDeviceId"`
	Token  string `json:"clientToken"`
	Pin    string `json:"pin"`
}

func endpoint(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil ||
		u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Path != "" && u.Path != "/" {
		return nil, errors.New("expected an HTTPS endpoint without a path, query, or fragment")
	}
	u.Path, u.RawPath = "", ""
	return u, nil
}

func clientTLS(host, pin string) *tls.Config {
	return &tls.Config{
		MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13,
		ServerName: host, NextProtos: []string{"http/1.1"}, InsecureSkipVerify: true,
		VerifyConnection: func(state tls.ConnectionState) error {
			if state.Version != tls.VersionTLS13 || len(state.PeerCertificates) == 0 {
				return errors.New("expected a TLS 1.3 server certificate")
			}
			leaf := state.PeerCertificates[0]
			now := time.Now()
			if now.Before(leaf.NotBefore) || now.After(leaf.NotAfter) {
				return errors.New("receiver certificate is outside its validity period")
			}
			if !slices.Contains(leaf.ExtKeyUsage, x509.ExtKeyUsageServerAuth) || leaf.KeyUsage&x509.KeyUsageDigitalSignature == 0 {
				return errors.New("receiver certificate is missing TLS server authentication usage")
			}
			// A first pairing authenticates this certificate through CPace.
			// Health always supplies a pin previously authenticated by CPace.
			if pin != "" && subtle.ConstantTimeCompare([]byte(SPKI(leaf)), []byte(pin)) != 1 {
				return errors.New("TLS SPKI does not match the authenticated pin")
			}
			return nil
		},
	}
}

func directClient(transport *http.Transport) *http.Client {
	return &http.Client{Transport: transport, Timeout: 6 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

// Pair opens exactly one TLS connection and authenticates its actual leaf SPKI
// before calling save. If target is "-", the same connection supplies an
// untrusted candidate UUID to be authenticated by CPace. A save error aborts
// without sending the client token.
func Pair(ctx context.Context, rawEndpoint, target, code, sender, name string, save func(Pending) error) (Credentials, error) {
	return pair(ctx, rawEndpoint, target, code, sender, name, save, 6*time.Second)
}

// PairWithConfirmation allows a bounded computer-owner decision on the final
// request only. The caller's cancellation and overall deadline remain in force.
func PairWithConfirmation(ctx context.Context, rawEndpoint, target, code, sender, name string, save func(Pending) error) (Credentials, error) {
	return pair(ctx, rawEndpoint, target, code, sender, name, save, 12*time.Second)
}

func pair(ctx context.Context, rawEndpoint, target, code, sender, name string, save func(Pending) error, finishTimeout time.Duration) (Credentials, error) {
	var active Credentials
	u, err := endpoint(rawEndpoint)
	if err != nil {
		return active, err
	}
	if (target != "-" && !uuid.MatchString(target)) || !uuid.MatchString(sender) || !ValidCode(code) || name == "" || len(name) > 128 || save == nil {
		return active, errors.New("invalid matching code or device details")
	}
	port := u.Port()
	if port == "" {
		port = "443"
	}
	dialer := tls.Dialer{NetDialer: &net.Dialer{Timeout: 5 * time.Second}, Config: clientTLS(u.Hostname(), "")}
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(u.Hostname(), port))
	if err != nil {
		return active, err
	}
	defer conn.Close()
	state := conn.(*tls.Conn).ConnectionState()
	pin := SPKI(state.PeerCertificates[0])
	var taken atomic.Bool
	transport := &http.Transport{DialTLSContext: func(context.Context, string, string) (net.Conn, error) {
		if taken.Swap(true) {
			return nil, errors.New("pairing TLS connection was lost")
		}
		return conn, nil
	}}
	defer transport.CloseIdleConnections()
	client := directClient(transport)
	if target == "-" {
		var info struct {
			Version int    `json:"version"`
			Device  string `json:"deviceId"`
		}
		if err = request(ctx, client, u.String()+"/v1/device/info", nil, "", &info); err != nil {
			return active, err
		}
		if info.Version != 1 || !uuid.MatchString(info.Device) {
			return active, errors.New("invalid receiver candidate UUID")
		}
		target = info.Device
	}
	var nonce [32]byte
	if _, err = rand.Read(nonce[:]); err != nil {
		return active, err
	}
	channel, err := Channel(&state, nonce[:])
	if err != nil {
		return active, err
	}
	start := Start{Version: 1, Sender: sender, Target: target, Name: name, Nonce: Encode(nonce[:])}
	config, err := Config(code, start, pin, channel, SenderAD)
	if err != nil {
		return active, err
	}
	defer clear(config.PRS)
	initiator, first, err := cpace.NewInitiator(config)
	if err != nil {
		return active, err
	}
	start.Message = Encode(first)
	var started Started
	if err = request(ctx, client, u.String()+StartPath, start, "", &started); err != nil {
		return active, err
	}
	proof, ok := Decode(started.Message, ReplySize)
	if !ok || started.Version != 1 || !uuid.MatchString(started.Attempt) {
		return active, errors.New("invalid receiver pairing response")
	}
	confirm, result, err := initiator.Finish(proof)
	if err != nil || string(result.PeerAD) != ReceiverAD {
		return active, errors.New("receiver PAKE proof failed")
	}
	var token [32]byte
	if _, err = rand.Read(token[:]); err != nil {
		return active, err
	}
	pending := Pending{Sender: sender, Target: target, Token: Encode(token[:]), Pin: pin}
	clear(token[:])
	if err = save(pending); err != nil {
		return active, fmt.Errorf("save pending pairing: %w", err)
	}
	finish := Finish{Version: 1, Attempt: started.Attempt, Message: Encode(confirm), Token: pending.Token}
	finishClient := directClient(transport)
	finishClient.Timeout = finishTimeout
	if err = request(ctx, finishClient, u.String()+FinishPath, finish, "", &active); err != nil {
		return Credentials{}, err
	}
	if active.State != "ACTIVE" || !validEpoch(active, pending) {
		return Credentials{}, errors.New("invalid active pairing response")
	}
	return active, nil
}

// Recover checks the pending authorization without changing the receiver state.
// The pinned TLS handshake completes before the saved bearer is sent.
func Recover(ctx context.Context, rawEndpoint string, pending Pending) (Credentials, error) {
	var active Credentials
	u, err := endpoint(rawEndpoint)
	if err != nil {
		return active, err
	}
	pin, err := hex.DecodeString(pending.Pin)
	if _, ok := Decode(pending.Token, 32); !ok || err != nil || len(pin) != 32 ||
		!uuid.MatchString(pending.Sender) || !uuid.MatchString(pending.Target) {
		return active, errors.New("invalid pending pairing identity")
	}
	transport := &http.Transport{TLSClientConfig: clientTLS(u.Hostname(), pending.Pin), TLSHandshakeTimeout: 5 * time.Second}
	defer transport.CloseIdleConnections()
	var health struct {
		Version int    `json:"version"`
		Sender  string `json:"senderId"`
		Device  string `json:"deviceId"`
		Epoch   string `json:"pairingEpoch"`
	}
	if err = request(ctx, directClient(transport), u.String()+"/v1/health", nil, pending.Token, &health); err != nil {
		return Credentials{}, err
	}
	active = Credentials{Version: health.Version, State: "ACTIVE", Sender: health.Sender, Target: health.Device, Epoch: health.Epoch}
	if !validEpoch(active, pending) {
		return Credentials{}, errors.New("pinned health returned a different pairing identity")
	}
	return active, nil
}

func validEpoch(active Credentials, p Pending) bool {
	return active.Version == 1 && active.Sender == p.Sender && active.Target == p.Target && uuid.MatchString(active.Epoch)
}

func request(ctx context.Context, client *http.Client, endpoint string, payload any, token string, reply any) error {
	method := http.MethodGet
	var body io.Reader
	if payload != nil {
		data, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		body = bytes.NewReader(data)
		method = http.MethodPost
	}
	r, err := http.NewRequestWithContext(ctx, method, endpoint, body)
	if err != nil {
		return err
	}
	if payload != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := client.Do(r)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, 4097))
	if err != nil {
		return err
	}
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("%s %s returned HTTP %d", method, r.URL.Path, response.StatusCode)
	}
	if len(data) > 4096 {
		return errors.New("receiver pairing response too large")
	}
	return json.Unmarshal(data, reply)
}
