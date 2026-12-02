package main

import (
	"net"
	"testing"
)

func TestReceiverListenerLoopbackStaysOnChosenAddress(t *testing.T) {
	const address = "127.0.0.1:0"
	ip, err := listenAddress(address, true)
	if err != nil {
		t.Fatal(err)
	}
	iface, err := receiverInterface(ip)
	if err != nil {
		t.Fatal(err)
	}
	listener, err := openReceiverListener(address, ip, iface)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	if iface.Index != 0 {
		t.Fatalf("loopback acquired a discovery interface: %v", iface)
	}
	addr := listener.Addr().(*net.TCPAddr)
	if !addr.IP.Equal(net.IPv4(127, 0, 0, 1)) || addr.Port == 0 {
		t.Fatalf("listener did not keep the requested address and allocate a port: %v", addr)
	}
}
