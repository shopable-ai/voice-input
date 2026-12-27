package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/receiver"
)

const defaultReceiverName = receiver.DefaultReceiverName

type identity struct {
	Device string
	Key    []byte
}

func newIdentity() (identity, error) {
	k, e := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if e != nil {
		return identity{}, e
	}
	b, e := x509.MarshalPKCS8PrivateKey(k)
	return identity{receiver.UUID(), b}, e
}
func loadIdentity(dir string, dev bool) (identity, error) {
	if dev {
		return newIdentity()
	}
	account := receiver.Hash(dir)
	b, found, e := secureRead(account)
	if e != nil {
		return identity{}, e
	}
	if found {
		var i identity
		if e = json.Unmarshal(b, &i); e != nil || i.Device == "" || len(i.Key) == 0 {
			return identity{}, errors.New("RECEIVER_IDENTITY_INVALID: invalid secure identity")
		}
		return i, nil
	}
	if _, e = os.Lstat(filepath.Join(dir, "state.json")); !os.IsNotExist(e) {
		return identity{}, errors.New("RECEIVER_IDENTITY_MISSING: secure identity missing for existing state; refuse automatic reset")
	}
	i, e := newIdentity()
	if e != nil {
		return i, e
	}
	b, e = json.Marshal(i)
	if e != nil {
		return i, e
	}
	if e = secureAdd(account, b); e != nil {
		return identity{}, e
	}
	return i, nil
}
func certificate(i identity, ip net.IP) (tls.Certificate, string, error) {
	k, e := x509.ParsePKCS8PrivateKey(i.Key)
	if e != nil {
		return tls.Certificate{}, "", fmt.Errorf("RECEIVER_IDENTITY_INVALID: %w", e)
	}
	key, ok := k.(*ecdsa.PrivateKey)
	if !ok {
		return tls.Certificate{}, "", errors.New("RECEIVER_IDENTITY_INVALID: invalid key type")
	}
	serial, e := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if e != nil {
		return tls.Certificate{}, "", e
	}
	now := time.Now()
	t := &x509.Certificate{SerialNumber: serial, Subject: pkix.Name{CommonName: "Voice Input Receiver"}, NotBefore: now.Add(-5 * time.Minute), NotAfter: now.AddDate(1, 0, 0), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, IPAddresses: []net.IP{ip}, BasicConstraintsValid: true}
	der, e := x509.CreateCertificate(rand.Reader, t, t, &key.PublicKey, key)
	if e != nil {
		return tls.Certificate{}, "", e
	}
	pub, e := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if e != nil {
		return tls.Certificate{}, "", e
	}
	h := sha256.Sum256(pub)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}, hex.EncodeToString(h[:]), nil
}
func listenAddress(addr string, dev bool) (net.IP, error) {
	h, p, e := net.SplitHostPort(addr)
	if e != nil {
		return nil, e
	}
	ip := net.ParseIP(h)
	port, e := strconv.Atoi(p)
	if e != nil || port < 0 || port > 65535 || port == 19527 || port == 8765 || port == 8088 {
		return nil, errors.New("invalid or reserved port")
	}
	if ip == nil || !ip.IsLoopback() && !ip.IsPrivate() {
		return nil, errors.New("explicit loopback or private LAN IP required (no wildcard/public bind)")
	}
	if dev && !ip.IsLoopback() {
		return nil, errors.New("development identity is loopback-only")
	}
	return ip, nil
}
func run() error {
	listen := flag.String("listen", "127.0.0.1:0", "explicit LAN IP:port or loopback")
	dir := flag.String("state-dir", "", "private state directory")
	name := flag.String("name", defaultReceiverName, "device display name")
	muteFeedback := flag.Bool("mute-feedback", false, "disable phone-requested receiver sounds and identity announcements")
	dev := flag.Bool("dev-loopback", false, "ephemeral test identity, loopback only; no real LAN use")
	openUI := flag.Bool("open-management", false, "open management for a running receiver with this state directory")
	statusUI := flag.Bool("management-status", false, "report the live focused receiver's management readiness")
	reportSafety := flag.Bool("report-input-safety", false, "distinguish blocked focused writes in -management-status")
	keychainInteraction := flag.Bool("keychain-user-interaction", false, "allow macOS to request Keychain authorization during this launch")
	noBonjour := flag.Bool("no-bonjour", false, "disable LAN discovery; keep manual pairing available")
	rememberPort := flag.Bool("remember-lan-port", false, "persist the automatically allocated LAN port in this receiver state directory")
	vscodeCandidate := flag.Bool("enable-vscode-candidate", false, "enable explicitly authorized experimental VS Code adapter")
	openDesk := flag.Bool("enable-opendesk", false, "enable explicitly authorized OpenDesk panel adapter")
	openDeskExternal := flag.Bool("enable-opendesk-external", false, "enable explicitly authorized OpenDesk macOS Accessibility target adapter")
	legacyNativeBinding := flag.Bool("legacy-native-binding", false, "use the fixed macOS Accessibility binding instead of direct input to the focused field")
	voiceBuffer := flag.String("opendesk-voice-buffer", "", "launch ID for the private OpenDesk focused voice buffer")
	flag.Parse()
	openDeskAdapter := *openDesk || *openDeskExternal
	if (*openDesk && *openDeskExternal) || (openDeskAdapter && *vscodeCandidate) {
		return errors.New("-enable-opendesk, -enable-opendesk-external and -enable-vscode-candidate are mutually exclusive")
	}
	if *reportSafety && !*statusUI {
		return errors.New("-report-input-safety requires -management-status")
	}
	if *openUI && *statusUI {
		return errors.New("-open-management and -management-status are mutually exclusive")
	}
	if *openUI || *statusUI {
		if *dev {
			return errors.New("use the management link printed by the development receiver")
		}
		state, err := stateDirectory(*dir)
		if err != nil {
			return err
		}
		if *openUI {
			return openManagement(state)
		}
		status, err := managementStatus(state, *reportSafety)
		if err == nil {
			fmt.Println(status)
		}
		return err
	}
	ip, e := listenAddress(*listen, *dev)
	if e != nil {
		return e
	}
	if *rememberPort {
		_, port, _ := net.SplitHostPort(*listen)
		if ip.IsLoopback() || port != "0" {
			return errors.New("-remember-lan-port requires a private LAN address with port 0")
		}
	}
	if len(*name) == 0 || len(*name) > 128 {
		return errors.New("invalid device name")
	}
	lanInterface, e := receiverInterface(ip)
	if e != nil {
		return e
	}
	if *dev {
		if *dir != "" {
			return errors.New("development mode uses an isolated temporary state directory")
		}
		*dir, e = os.MkdirTemp("", "voice-input-receiver-dev-")
		if e != nil {
			return e
		}
		defer os.RemoveAll(*dir)
	}
	*dir, e = stateDirectory(*dir)
	if e != nil {
		return e
	}
	if lanInterface.Index != 0 && !*noBonjour {
		defaultState, err := stateDirectory("")
		if err != nil {
			return err
		}
		// All discoverable instances use the same lock, even with custom state directories.
		discoveryLock, err := lockState(filepath.Join(defaultState, "lan-discovery"))
		if err != nil {
			return fmt.Errorf("cannot reserve LAN discovery (use -no-bonjour for a manual-only instance): %w", err)
		}
		defer discoveryLock.Close()
	}
	lock, e := lockState(*dir)
	if e != nil {
		return e
	}
	defer lock.Close()
	if !*dev {
		if e = configureSecureStore(*keychainInteraction); e != nil {
			return e
		}
	}
	i, e := loadIdentity(*dir, *dev)
	if e != nil {
		return e
	}
	cert, pin, e := certificate(i, ip)
	if e != nil {
		return e
	}
	bindAddress := *listen
	allocatePort := false
	if *rememberPort {
		bindAddress, e = rememberedLANAddress(*dir, ip)
		if e != nil {
			return e
		}
		_, port, _ := net.SplitHostPort(bindAddress)
		allocatePort = port == "0"
	}
	lan, e := openReceiverListener(bindAddress, ip, lanInterface)
	if e != nil {
		if *rememberPort && !allocatePort && errors.Is(e, syscall.EADDRINUSE) {
			return fmt.Errorf("RECEIVER_LAN_PORT_IN_USE: %w", e)
		}
		return e
	}
	defer lan.Close()
	lanAddr := lan.Addr().(*net.TCPAddr)
	if allocatePort {
		if e = publishPrivateStateFile(*dir, lanPortFile, strconv.Itoa(lanAddr.Port)); e != nil {
			return fmt.Errorf("could not save receiver LAN port: %w", e)
		}
	}
	local, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return e
	}
	defer local.Close()
	token := receiver.Secret(32)
	endpoint := "https://" + lanAddr.String()
	adminHost := local.Addr().String()
	s, e := receiver.Open(*dir, i.Device, *name, pin, endpoint, token, adminHost)
	if e != nil {
		return e
	}
	if *dev {
		s.EnableLegacyPairingFixture()
	} else if !*muteFeedback {
		s.EnableSystemFeedback()
	}
	if !openDeskAdapter {
		if *dev || *legacyNativeBinding || *vscodeCandidate {
			s.EnableNativeInput()
		} else {
			s.EnableFocusedInput()
		}
	}
	if *voiceBuffer != "" && !*dev && !*legacyNativeBinding && !*vscodeCandidate && !openDeskAdapter {
		if err := s.EnableFocusedVoiceBuffer(*voiceBuffer); err != nil {
			log.Print("Focused voice buffer is unavailable")
		} else {
			defer s.CloseFocusedVoiceBuffer()
		}
	}
	adapterToken := ""
	if *vscodeCandidate {
		adapterToken = receiver.Secret(32)
		if e = s.EnableExternalCandidate(adapterToken); e != nil {
			return e
		}
	}
	openDeskToken := ""
	if openDeskAdapter {
		openDeskToken = receiver.Secret(32)
		if *openDeskExternal {
			e = s.EnableOpenDeskExternal(openDeskToken)
		} else {
			e = s.EnableOpenDesk(openDeskToken)
		}
		if e != nil {
			return e
		}
	}
	newHTTP := func(h http.Handler) *http.Server {
		return &http.Server{Handler: h, ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 20 * time.Second, MaxHeaderBytes: 16 << 10, ErrorLog: log.New(discard{}, "", 0)}
	}
	ls := newHTTP(s.LAN())
	ls.TLSConfig = &tls.Config{MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13, Certificates: []tls.Certificate{cert}}
	as := newHTTP(s.Local())
	adminURL := "http://" + adminHost + "/#" + token
	if !*dev || openDeskAdapter {
		if e := publishManagement(*dir, adminURL); e != nil {
			return e
		}
		defer os.Remove(filepath.Join(*dir, managementFile))
	}
	if openDeskAdapter {
		if e = publishOpenDeskAdapter(*dir, "http://"+adminHost, openDeskToken); e != nil {
			return e
		}
		defer os.Remove(filepath.Join(*dir, openDeskAdapterFile))
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	errs := make(chan error, 2)
	go func() { errs <- ls.ServeTLS(lan, "", "") }()
	go func() { errs <- as.Serve(local) }()
	fmt.Println("Receiver endpoint:", endpoint)
	if *dev {
		if openDeskAdapter {
			fmt.Println("OpenDesk adapter file:", filepath.Join(*dir, openDeskAdapterFile))
		} else {
			fmt.Println("Local management (private; do not share):", adminURL)
		}
		fmt.Println("DEVELOPMENT: loopback only, temporary state")
	} else {
		fmt.Println("Local management: run with -open-management (include -state-dir if set)")
	}
	if adapterToken != "" {
		fmt.Println("VS Code adapter (private; do not share): http://" + adminHost + "/#" + adapterToken)
	}
	discoveryDone := make(chan struct{})
	if lanInterface.Index != 0 && !*noBonjour {
		go func() {
			defer close(discoveryDone)
			serveBonjour(ctx, lanInterface, lanAddr, *name, i.Device)
		}()
	} else {
		close(discoveryDone)
	}
	select {
	case <-ctx.Done():
	case e = <-errs:
	}
	stop()
	select {
	case <-discoveryDone:
	case <-time.After(time.Second):
		log.Print("Bonjour: withdrawal did not finish before listener shutdown")
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	_ = ls.Shutdown(shutdown)
	_ = as.Shutdown(shutdown)
	if e != nil && !errors.Is(e, http.ErrServerClosed) {
		return e
	}
	return nil
}

type discard struct{}

func (discard) Write(b []byte) (int, error) { return len(b), nil }
func main() {
	if e := run(); e != nil {
		fmt.Fprintln(os.Stderr, "Receiver startup/runtime failed:", e)
		os.Exit(1)
	}
}
