package main

import (
	"encoding/json"
	"os"
	"path/filepath"
)

const openDeskAdapterFile = "opendesk-adapter.json"

type openDeskAdapterConfig struct {
	BaseURL string `json:"baseURL"`
	Token   string `json:"token"`
}

// The process holds the state directory lock. Every launch replaces the
// private file atomically with the current listener address and capability.
func publishOpenDeskAdapter(dir, baseURL, token string) error {
	f, err := os.CreateTemp(dir, ".opendesk-adapter-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err = f.Chmod(0600); err == nil {
		err = json.NewEncoder(f).Encode(openDeskAdapterConfig{BaseURL: baseURL, Token: token})
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(dir, openDeskAdapterFile))
}
