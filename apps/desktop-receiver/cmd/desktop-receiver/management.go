package main

import (
	"encoding/base64"
	"errors"
	"io"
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
	file, err := os.CreateTemp(dir, ".management-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.WriteString(address)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(file.Name(), filepath.Join(dir, managementFile))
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
	path := filepath.Join(dir, managementFile)
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 256 {
		return "", errors.New("cannot find management for a running receiver in this state directory")
	}
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	b, err := io.ReadAll(io.LimitReader(file, 257))
	if err != nil {
		return "", err
	}
	invalid := errors.New("invalid local management address")
	address, err := url.Parse(string(b))
	if err != nil || address.Scheme != "http" || address.Hostname() != "127.0.0.1" ||
		address.User != nil || address.Path != "/" || address.RawQuery != "" || address.ForceQuery {
		return "", invalid
	}
	port, err := strconv.Atoi(address.Port())
	token, tokenErr := base64.RawURLEncoding.DecodeString(address.Fragment)
	if err != nil || port < 1 || port > 65535 || tokenErr != nil || len(token) != 32 || len(b) > 256 {
		return "", invalid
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
		return "", invalid
	}
	request.Header.Set("Authorization", "Bearer "+address.Fragment)
	response, err := client.Do(request)
	if err != nil {
		return "", errors.New("local management is unreachable, check that the receiver is running")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", errors.New("management capability has expired, check the receiver's state directory")
	}
	return address.String(), nil
}
