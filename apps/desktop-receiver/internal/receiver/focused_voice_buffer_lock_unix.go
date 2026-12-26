//go:build darwin || linux

package receiver

import (
	"os"
	"syscall"
)

func lockVoiceBufferFile(file *os.File) (func(), error) {
	fd := int(file.Fd())
	for {
		err := syscall.Flock(fd, syscall.LOCK_EX)
		if err == syscall.EINTR {
			continue
		}
		return func() { _ = syscall.Flock(fd, syscall.LOCK_UN) }, err
	}
}
