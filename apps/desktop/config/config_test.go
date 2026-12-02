package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPackagedConfigPrecedence(t *testing.T) {
	t.Setenv("CONFIG_FILE", "")
	root := t.TempDir()
	contents := filepath.Join(root, "GameJoyPad.app", "Contents")
	executable := filepath.Join(contents, "MacOS", "GameJoyPad")
	packaged := filepath.Join(contents, "Resources", "default-config.json")
	writeConfig := func(path, data string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	writeConfig(packaged, `{"service_type":"websocket","funasr_websocket_url":"ws://127.0.0.1:18767"}`)

	if got := configFilePath(executable); got != packaged {
		t.Fatalf("packaged launch chose %q, want %q", got, packaged)
	}
	if got := userConfigFilePath(executable); got != "" {
		t.Fatalf("packaged default must be read-only, found user config %q", got)
	}
	if got := configFilePath(filepath.Join(root, "funasr-demo")); got != "" {
		t.Fatalf("foreground launch unexpectedly chose %q", got)
	}

	private := filepath.Join(filepath.Dir(executable), DefaultConfigFile)
	writeConfig(private, `{"service_type":"http"}`)
	if got := configFilePath(executable); got != private {
		t.Fatalf("packaged launch chose %q, want private config %q", got, private)
	}

	explicit := filepath.Join(root, "mac96.json")
	writeConfig(explicit, `{"service_type":"websocket","funasr_websocket_url":"ws://127.0.0.1:18768"}`)
	t.Setenv("CONFIG_FILE", explicit)
	if got := configFilePath(executable); got != explicit {
		t.Fatalf("packaged launch chose %q, want explicit config %q", got, explicit)
	}
}
