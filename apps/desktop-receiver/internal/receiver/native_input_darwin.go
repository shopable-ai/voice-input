//go:build darwin && cgo

package receiver

/*
#cgo LDFLAGS: -framework ApplicationServices -framework AppKit -framework CoreGraphics
#include <ApplicationServices/ApplicationServices.h>
#include <stdlib.h>
#include "native_ax_darwin.h"
*/
import "C"

import (
	"os/exec"
	"unsafe"
)

type darwinDesktop struct{}
type darwinField struct{ ref *C.NativeField }

// EnableNativeInput is called before the listeners start.
func (s *Server) EnableNativeInput() { s.desktop = darwinDesktop{} }

func (darwinDesktop) permission() bool { return C.AXIsProcessTrusted() != 0 }

func (darwinDesktop) openSettings() error {
	return exec.Command("/usr/bin/open", "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility").Run()
}

func (darwinDesktop) capture() (nativeField, string) {
	var label [256]C.char
	ref := C.nativeCapture(&label[0], C.size_t(len(label)))
	if ref == nil {
		return nil, ""
	}
	name := C.GoString(&label[0])
	if name == "" {
		name = "macOS 文本框"
	}
	return &darwinField{ref}, name
}

func (f *darwinField) status() inputStatus {
	switch C.nativeStatus(f.ref) {
	case C.NATIVE_READY:
		return inputReady
	case C.NATIVE_FOCUS:
		return inputFocus
	case C.NATIVE_PERMISSION:
		return inputPermission
	default:
		return inputUnavailable
	}
}

func (f *darwinField) insert(text string) (insertResult, int) {
	payload := C.CString(text)
	defer C.free(unsafe.Pointer(payload))
	var start C.long
	switch C.nativeInsert(f.ref, payload, C.size_t(len(text)), &start) {
	case C.NATIVE_PROVED:
		return insertProved, int(start)
	case C.NATIVE_REJECTED:
		return insertRejected, 0
	default:
		return insertUncertain, 0
	}
}

func (f *darwinField) close() { C.nativeRelease(f.ref) }
