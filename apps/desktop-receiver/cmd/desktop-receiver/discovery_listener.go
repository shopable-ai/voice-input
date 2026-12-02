package main

import (
	"context"
	"fmt"
	"net"
)

func openReceiverListener(address string, ip net.IP, iface net.Interface) (net.Listener, error) {
	network := "tcp6"
	if ip.To4() != nil {
		network = "tcp4"
	}

	var config net.ListenConfig
	if iface.Index != 0 {
		bindReceiverInterface(&config, iface.Index, network)
	}

	listener, err := config.Listen(context.Background(), network, address)
	if err != nil {
		return nil, err
	}
	if _, err := listenAddress(listener.Addr().String(), false); err != nil {
		listener.Close()
		return nil, fmt.Errorf("assigned receiver endpoint: %w", err)
	}
	return listener, nil
}

func receiverInterface(ip net.IP) (net.Interface, error) {
	if ip.IsLoopback() {
		return net.Interface{}, nil
	}
	interfaces, err := net.Interfaces()
	if err != nil {
		return net.Interface{}, err
	}
	var selected net.Interface
	for _, iface := range interfaces {
		matches, err := interfaceHasAddress(iface, ip)
		if err != nil {
			return net.Interface{}, err
		}
		if !matches {
			continue
		}
		if selected.Index != 0 {
			return net.Interface{}, fmt.Errorf("listen IP %s belongs to multiple active interfaces", ip)
		}
		selected = iface
	}
	if selected.Index == 0 {
		return net.Interface{}, fmt.Errorf("listen IP %s is not assigned to an active LAN interface", ip)
	}
	return selected, nil
}

func interfaceHasAddress(iface net.Interface, ip net.IP) (bool, error) {
	if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
		return false, nil
	}
	addrs, err := iface.Addrs()
	if err != nil {
		return false, err
	}
	for _, addr := range addrs {
		if local, ok := addr.(*net.IPNet); ok && local.IP.Equal(ip) {
			return true, nil
		}
	}
	return false, nil
}
