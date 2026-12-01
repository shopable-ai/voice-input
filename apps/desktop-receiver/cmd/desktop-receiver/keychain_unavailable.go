//go:build !darwin || !cgo

package main

import "errors"

func secureRead(string) ([]byte, bool, error) {
	return nil, false, errors.New("OS secure identity store unavailable; only explicit -dev-loopback is supported")
}
func secureAdd(string, []byte) error { return errors.New("OS secure identity store unavailable") }
