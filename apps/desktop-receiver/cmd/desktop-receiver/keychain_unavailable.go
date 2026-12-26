//go:build !darwin || !cgo

package main

import "errors"

var errSecureStoreUnavailable = errors.New("RECEIVER_KEYCHAIN_UNAVAILABLE: OS secure identity store unavailable; only explicit -dev-loopback is supported")

func configureSecureStore(bool) error { return errSecureStoreUnavailable }

func secureRead(string) ([]byte, bool, error) {
	return nil, false, errSecureStoreUnavailable
}
func secureAdd(string, []byte) error { return errSecureStoreUnavailable }
