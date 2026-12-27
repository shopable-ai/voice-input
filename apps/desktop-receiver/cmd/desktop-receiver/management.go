package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"time"
)

const managementFile = ".management-url"
const lanPortFile = ".lan-port"

func stateDirectory(dir string) (string, error) {
	if dir == "" {
		config, err := os.UserConfigDir()
		if err != nil {
			return "", err
		}
		dir = filepath.Join(config, "VoiceInputReceiver")
	}
	return filepath.Abs(dir)
}

// The process already holds the state directory lock. Rename keeps concurrent
// openers from reading an incomplete capability.
func publishManagement(dir, address string) error {
	return publishPrivateStateFile(dir, managementFile, address)
}

func publishPrivateStateFile(dir, name, content string) error {
	file, err := os.CreateTemp(dir, name+"-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.WriteString(content)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(file.Name(), filepath.Join(dir, name))
}

func rememberedLANAddress(dir string, ip net.IP) (string, error) {
	path := filepath.Join(dir, lanPortFile)
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return net.JoinHostPort(ip.String(), "0"), nil
	}
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 5 {
		return "", errors.New("invalid saved receiver LAN port")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	port, err := strconv.Atoi(string(data))
	address := net.JoinHostPort(ip.String(), strconv.Itoa(port))
	if err != nil || port <= 0 || len(data) > 5 {
		return "", errors.New("invalid saved receiver LAN port")
	}
	if _, err := listenAddress(address, false); err != nil {
		return "", errors.New("invalid saved receiver LAN port")
	}
	return address, nil
}

func openManagement(dir string) error {
	address, err := managementAddress(dir)
	if err != nil {
		return err
	}
	if runtime.GOOS != "darwin" {
		return errors.New("opening management from the CLI is available on macOS")
	}
	if err := exec.Command("/usr/bin/open", address).Run(); err != nil {
		return errors.New("could not open the local management page")
	}
	return nil
}

func managementAddress(dir string) (string, error) {
	address, response, err := managementResponse(dir)
	if err != nil {
		return "", err
	}
	response.Body.Close()
	return address, nil
}

func managementStatus(dir string, reportSafety bool) (string, error) {
	_, response, err := managementResponse(dir)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	var state struct {
		FocusedInput bool
		Input        struct{ Status string }
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&state); err != nil || !state.FocusedInput {
		return "", errors.New("live focused management status is unavailable")
	}
	switch state.Input.Status {
	case "unsafe-focused-target":
		if reportSafety {
			return "unsafe_focused_target", nil
		}
		// Older shells understand only management readiness. Keep the pairing UI reachable.
		fallthrough
	case "ready":
		return "ready", nil
	case "permission-required":
		return "accessibility_required", nil
	default:
		return "", errors.New("focused input is unavailable")
	}
}

func managementResponse(dir string) (string, *http.Response, error) {
	path := filepath.Join(dir, managementFile)
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 256 {
		return "", nil, errors.New("cannot find management for a running receiver in this state directory")
	}
	file, err := os.Open(path)
	if err != nil {
		return "", nil, err
	}
	defer file.Close()
	b, err := io.ReadAll(io.LimitReader(file, 257))
	if err != nil {
		return "", nil, err
	}
	invalid := errors.New("invalid local management address")
	address, err := url.Parse(string(b))
	if err != nil || address.Scheme != "http" || address.Hostname() != "127.0.0.1" ||
		address.User != nil || address.Path != "/" || address.RawQuery != "" || address.ForceQuery {
		return "", nil, invalid
	}
	port, err := strconv.Atoi(address.Port())
	token, tokenErr := base64.RawURLEncoding.DecodeString(address.Fragment)
	if err != nil || port < 1 || port > 65535 || tokenErr != nil || len(token) != 32 || len(b) > 256 {
		return "", nil, invalid
	}

	// A stopped or crashed process may leave a file. Validate the capability
	// against the loopback service before opening the browser.
	client := &http.Client{
		Timeout:       3 * time.Second,
		Transport:     &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	request, err := http.NewRequest(http.MethodGet, "http://"+address.Host+"/manage/state", nil)
	if err != nil {
		return "", nil, invalid
	}
	request.Header.Set("Authorization", "Bearer "+address.Fragment)
	response, err := client.Do(request)
	if err != nil {
		return "", nil, errors.New("local management is unreachable, check that the receiver is running")
	}
	if response.StatusCode != http.StatusOK {
		response.Body.Close()
		return "", nil, errors.New("management capability has expired, check the receiver's state directory")
	}
	return address.String(), response, nil
}
