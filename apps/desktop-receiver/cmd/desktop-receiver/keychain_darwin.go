//go:build darwin && cgo

package main

/*
#cgo LDFLAGS: -framework Security -framework CoreFoundation
#include <Security/Security.h>
#include <stdlib.h>
#include <string.h>
static OSStatus readReceiver(const char *account, UInt32 *len, void **data) {
 const char *service = "ai.shopable.voice-input.receiver.identity.v1";
 return SecKeychainFindGenericPassword(NULL, (UInt32)strlen(service), service, (UInt32)strlen(account), account, len, data, NULL);
}
static OSStatus addReceiver(const char *account, UInt32 len, const void *data) {
 const char *service = "ai.shopable.voice-input.receiver.identity.v1";
 return SecKeychainAddGenericPassword(NULL, (UInt32)strlen(service), service, (UInt32)strlen(account), account, len, data, NULL);
}
*/
import "C"
import (
	"fmt"
	"unsafe"
)

func secureRead(account string) ([]byte, bool, error) {
	a := C.CString(account)
	defer C.free(unsafe.Pointer(a))
	var n C.UInt32
	var p unsafe.Pointer
	s := C.readReceiver(a, &n, &p)
	if s == C.errSecItemNotFound {
		return nil, false, nil
	}
	if s != C.errSecSuccess {
		return nil, false, fmt.Errorf("Keychain read failed (%d)", int(s))
	}
	defer C.SecKeychainItemFreeContent(nil, p)
	if n == 0 || n > 65536 {
		return nil, false, fmt.Errorf("invalid Keychain identity length")
	}
	return C.GoBytes(p, C.int(n)), true, nil
}
func secureAdd(account string, b []byte) error {
	a := C.CString(account)
	defer C.free(unsafe.Pointer(a))
	s := C.addReceiver(a, C.UInt32(len(b)), unsafe.Pointer(&b[0]))
	if s != C.errSecSuccess {
		return fmt.Errorf("Keychain write failed (%d)", int(s))
	}
	return nil
}
