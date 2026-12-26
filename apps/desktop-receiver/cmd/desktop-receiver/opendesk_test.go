package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/receiver"
)

func TestPublishOpenDeskAdapterRefreshesPrivateConfig(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "opendesk-adapter.json")
	first := openDeskAdapterConfig{BaseURL: "http://127.0.0.1:43210", Token: receiver.Secret(32)}
	second := openDeskAdapterConfig{BaseURL: "http://127.0.0.1:43211", Token: receiver.Secret(32)}
	for _, want := range []openDeskAdapterConfig{first, second} {
		if err := publishOpenDeskAdapter(dir, want.BaseURL, want.Token); err != nil {
			t.Fatal(err)
		}
		info, err := os.Lstat(path)
		if err != nil {
			t.Fatal(err)
		}
		if !info.Mode().IsRegular() || info.Mode().Perm() != 0600 {
			t.Fatalf("incorrect config permissions: %v", info.Mode())
		}
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var got map[string]string
		if err := json.Unmarshal(data, &got); err != nil || len(got) != 2 || got["baseURL"] != want.BaseURL || got["token"] != want.Token {
			t.Fatal("unexpected adapter config")
		}
	}
}
