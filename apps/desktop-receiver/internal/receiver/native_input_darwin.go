//go:build darwin && cgo

package receiver

/*
#cgo LDFLAGS: -framework ApplicationServices -framework AppKit -framework Carbon -framework CoreGraphics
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

func (s *Server) EnableFocusedInput() {
	s.EnableNativeInput()
	// AX setters have no compare-and-set operation. Even the selected-text
	// setter can apply after a concurrent edit invalidates the recording target.
	// Keep the protocol and receipt lookup online while rejecting new writes.
	s.enableFocusedInput(nil)
	s.focusedWriteBlocked = true
}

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
	return statusFromDarwin(C.nativeStatus(f.ref))
}

func statusFromDarwin(status C.int) inputStatus {
	switch status {
	case C.NATIVE_READY:
		return inputReady
	case C.NATIVE_FOCUS:
		return inputFocus
	case C.NATIVE_PERMISSION:
		return inputPermission
	case C.NATIVE_UNSAFE_FOCUSED_TARGET:
		return inputUnsafeTarget
	default:
		return inputUnavailable
	}
}

func (f *darwinField) insert(text string) (insertResult, int) {
	payload := C.CString(text)
	defer C.free(unsafe.Pointer(payload))
	var start C.long
	result := C.nativeInsert(f.ref, payload, C.size_t(len(text)), &start)
	return insertResultFromDarwin(result), int(start)
}

func (f *darwinField) insertLineFeed() (insertResult, int) {
	var start C.long
	result := C.nativeInsertLineFeed(f.ref, &start)
	return insertResultFromDarwin(result), int(start)
}

func (f *darwinField) rebaseUndoAfterNewline(newline focusedEditField) {
	if other, ok := newline.(*darwinField); ok {
		C.nativeRebaseUndoAfterNewline(f.ref, other.ref)
	}
}

func (f *darwinField) undo() insertResult { return insertResultFromDarwin(C.nativeUndo(f.ref)) }

func insertResultFromDarwin(result C.int) insertResult {
	switch result {
	case C.NATIVE_PROVED:
		return insertProved
	case C.NATIVE_REJECTED:
		return insertRejected
	case C.NATIVE_REJECTED_FOCUS:
		return insertFocusChanged
	case C.NATIVE_REJECTED_PERMISSION:
		return insertPermissionLost
	case C.NATIVE_REJECTED_SELECTION:
		return insertSelectionNotCollapsed
	case C.NATIVE_REJECTED_ANCHOR:
		return insertAnchorConflict
	default:
		return insertUncertain
	}
}

func (f *darwinField) close() { C.nativeRelease(f.ref) }
