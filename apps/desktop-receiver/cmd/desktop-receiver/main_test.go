package main

import (
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

func TestManagementStatusChecksLiveFocusedReceiver(t *testing.T) {
	for _, tc := range []struct {
		name, body, want, detailed string
	}{
		{"ready", `{"focusedInput":true,"input":{"status":"ready"}}`, "ready", "ready"},
		{"needs permission", `{"focusedInput":true,"input":{"status":"permission-required"}}`, "accessibility_required", "accessibility_required"},
		{"blocked writes with live management", `{"focusedInput":true,"input":{"status":"unsafe-focused-target"}}`, "ready", "unsafe_focused_target"},
		{"legacy instance", `{"input":{"status":"ready"}}`, "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			const token = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/manage/state" || r.Header.Get("Authorization") != "Bearer "+token {
					http.Error(w, "unavailable", http.StatusUnauthorized)
					return
				}
				_, _ = io.WriteString(w, tc.body)
			}))
			defer server.Close()
			dir := t.TempDir()
			if err := publishManagement(dir, server.URL+"/#"+token); err != nil {
				t.Fatal(err)
			}
			got, err := managementStatus(dir, false)
			if got != tc.want || (err != nil) != (tc.want == "") {
				t.Fatalf("managementStatus = %q, %v; want %q", got, err, tc.want)
			}
			want := tc.detailed
			if got, err := managementStatus(dir, true); got != want || (err != nil) != (want == "") {
				t.Fatalf("managementStatus with input safety = %q, %v; want %q", got, err, want)
			}
		})
	}
}

func TestRememberedLANPort(t *testing.T) {
	dir := t.TempDir()
	ip := net.ParseIP("192.168.1.42")
	if got, err := rememberedLANAddress(dir, ip); err != nil || got != "192.168.1.42:0" {
		t.Fatalf("initial allocation = %q, %v", got, err)
	}
	if err := publishPrivateStateFile(dir, lanPortFile, "63425"); err != nil {
		t.Fatal(err)
	}
	if got, err := rememberedLANAddress(dir, ip); err != nil || got != "192.168.1.42:63425" {
		t.Fatalf("reused address = %q, %v", got, err)
	}
	if err := publishPrivateStateFile(dir, lanPortFile, "8088"); err != nil {
		t.Fatal(err)
	}
	if _, err := rememberedLANAddress(dir, ip); err == nil {
		t.Fatal("accepted a reserved LAN port")
	}
}

func TestAddressPolicy(t *testing.T) {
	for _, s := range []string{"0.0.0.0:1234", "8.8.8.8:443", "127.0.0.1:8088", "127.0.0.1:19527", "127.0.0.1:8765", "192.168.1.1:1234"} {
		if _, e := listenAddress(s, true); e == nil {
			t.Fatal("unsafe dev bind accepted", s)
		}
	}
	if _, e := listenAddress("127.0.0.1:0", true); e != nil {
		t.Fatal(e)
	}
	if _, e := listenAddress("192.168.1.1:0", false); e != nil {
		t.Fatal(e)
	}
}
func TestStableSPKIPin(t *testing.T) {
	i, e := newIdentity()
	if e != nil {
		t.Fatal(e)
	}
	c, p, e := certificate(i, net.ParseIP("127.0.0.1"))
	if e != nil {
		t.Fatal(e)
	}
	leaf, e := x509.ParseCertificate(c.Certificate[0])
	if e != nil {
		t.Fatal(e)
	}
	h := sha256.Sum256(leaf.RawSubjectPublicKeyInfo)
	if p != hex.EncodeToString(h[:]) {
		t.Fatal("SPKI mismatch")
	}
	_, p2, e := certificate(i, net.ParseIP("192.168.1.42"))
	if e != nil || p != p2 {
		t.Fatal("address change altered key pin", e)
	}
}
func TestIndependentInstanceLock(t *testing.T) {
	d := t.TempDir()
	if e := os.Chmod(d, 0700); e != nil {
		t.Fatal(e)
	}
	f, e := lockState(d)
	if e != nil {
		t.Fatal(e)
	}
	if g, e := lockState(d); e == nil {
		g.Close()
		t.Fatal("duplicate process accepted")
	}
	f.Close()
	f, e = lockState(d)
	if e != nil {
		t.Fatal(e)
	}
	f.Close()
}
