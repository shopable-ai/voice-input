//go:build !darwin && !linux

package main

import (
	"errors"
	"os"
)

func lockState(string) (*os.File, error) {
	return nil, errors.New("platform instance lock not implemented")
}
