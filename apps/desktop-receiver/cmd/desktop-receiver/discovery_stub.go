//go:build !darwin || !cgo

package main

import (
	"context"
	"log"
	"net"
)

func bindReceiverInterface(_ *net.ListenConfig, _ int, _ string) {}

func serveBonjour(_ context.Context, _ net.Interface, _ *net.TCPAddr, _, _ string) {
	log.Print("Bonjour is unavailable on this build; use manual pairing")
}
