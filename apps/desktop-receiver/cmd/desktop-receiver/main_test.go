package main

import (
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"net"
	"os"
	"testing"
)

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
