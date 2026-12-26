//go:build !darwin && !linux

package receiver

import (
	"errors"
	"os"
)

func lockVoiceBufferFile(*os.File) (func(), error) {
	return nil, errors.New("voice buffer lock is unsupported")
}
