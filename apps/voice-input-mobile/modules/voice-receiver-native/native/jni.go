//go:build android && cgo

package main

/*
#include <stdlib.h>
int saveReceiverPending(void *callback, void *bytes, int size);
*/
import "C"

import (
	"context"
	"encoding/json"
	"runtime"
	"sync"
	"time"
	"unsafe"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

type operation struct {
	ctx    context.Context
	cancel context.CancelFunc
}

var operations sync.Map

//export ReceiverBegin
func ReceiverBegin(rawKey *C.char) C.int {
	key := C.GoString(rawKey)
	ctx, cancel := context.WithCancel(context.Background())
	if _, loaded := operations.LoadOrStore(key, operation{ctx, cancel}); loaded {
		cancel()
		return 0
	}
	return 1
}

//export ReceiverCancel
func ReceiverCancel(rawKey *C.char) C.int {
	if value, ok := operations.Load(C.GoString(rawKey)); ok {
		value.(operation).cancel()
		return 1
	}
	return 0
}

//export ReceiverEnd
func ReceiverEnd(rawKey *C.char) {
	if value, ok := operations.LoadAndDelete(C.GoString(rawKey)); ok {
		value.(operation).cancel()
	}
}

//export ReceiverRun
func ReceiverRun(rawKey, rawOp *C.char, ptr unsafe.Pointer, size C.int, callback unsafe.Pointer, written *C.int) unsafe.Pointer {
	// JNI's JNIEnv is valid only on the Java caller's OS thread.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	response := failure("cancelled")
	if value, ok := operations.Load(C.GoString(rawKey)); ok {
		parent := value.(operation).ctx
		if parent.Err() == nil {
			op := C.GoString(rawOp)
			pairing := op == "pair" || op == "pair-discovered"
			timeout := 6 * time.Second
			if pairing {
				timeout = 15 * time.Second
			}
			ctx, cancel := context.WithTimeout(parent, timeout)
			defer cancel()
			input := C.GoBytes(ptr, size)
			defer clear(input)
			response = run(ctx, op, input, func(address string, pending pairingcode.Pending) bool {
				if callback == nil {
					return false
				}
				data, err := json.Marshal(struct {
					Address string `json:"address"`
					pairingcode.Pending
				}{address, pending})
				if err != nil {
					return false
				}
				defer clear(data)
				return C.saveReceiverPending(callback, unsafe.Pointer(unsafe.SliceData(data)), C.int(len(data))) == 1
			})
			// Preserve a pairing result even if cancellation raced with finish.
			if parent.Err() != nil && !pairing {
				response = failure("cancelled")
			}
		}
	}
	data, _ := json.Marshal(response)
	*written = C.int(len(data))
	return C.CBytes(data)
}
