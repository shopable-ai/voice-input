//go:build darwin && cgo

package main

/*
#cgo LDFLAGS: -framework Security -framework CoreFoundation
#include <Security/Security.h>
#include <stdlib.h>
#include <string.h>
static const char *service = "ai.shopable.voice-input.receiver.identity.v1";

static OSStatus readReceiver(const char *account, UInt32 *len, void **data) {
 return SecKeychainFindGenericPassword(NULL, (UInt32)strlen(service), service,
   (UInt32)strlen(account), account, len, data, NULL);
}

static OSStatus addReceiver(const char *account, UInt32 len, const void *data) {
 return SecKeychainAddGenericPassword(NULL, (UInt32)strlen(service), service,
   (UInt32)strlen(account), account, len, data, NULL);
}

static Boolean receiverKeychainLocked(const char *account, Boolean adding) {
 SecKeychainRef keychain = NULL;
 OSStatus result;
 if (adding) {
   result = SecKeychainCopyDefault(&keychain);
 } else {
   SecKeychainItemRef item = NULL;
   result = SecKeychainFindGenericPassword(NULL, (UInt32)strlen(service), service,
     (UInt32)strlen(account), account, NULL, NULL, &item);
   if (result != errSecSuccess || item == NULL) return false;
   result = SecKeychainItemCopyKeychain(item, &keychain);
   CFRelease(item);
 }
 if (result != errSecSuccess || keychain == NULL) return false;
 SecKeychainStatus status = 0;
 result = SecKeychainGetStatus(keychain, &status);
 CFRelease(keychain);
 return result == errSecSuccess && !(status & kSecUnlockStateStatus);
}

static Boolean receiverInteractionAllowed(void) {
 Boolean allowed = false;
 return SecKeychainGetUserInteractionAllowed(&allowed) == errSecSuccess && allowed;
}
*/
import "C"
import (
	"fmt"
	"unsafe"
)

func configureSecureStore(interactive bool) error {
	var allowed C.Boolean
	if interactive {
		allowed = 1
	}
	if s := C.SecKeychainSetUserInteractionAllowed(allowed); s != C.errSecSuccess {
		return fmt.Errorf("RECEIVER_KEYCHAIN_UNAVAILABLE: configure Keychain interaction (%d)", int(s))
	}
	return nil
}

func receiverKeychainError(operation string, s C.OSStatus, account *C.char, adding bool) error {
	code := "RECEIVER_KEYCHAIN_UNAVAILABLE"
	switch s {
	case C.errSecInteractionNotAllowed, C.errSecInteractionRequired, C.errSecAuthFailed:
		code = "RECEIVER_KEYCHAIN_AUTHORIZATION_REQUIRED"
		var useDefault C.Boolean
		if adding {
			useDefault = 1
		}
		if C.receiverKeychainLocked(account, useDefault) != 0 {
			code = "RECEIVER_KEYCHAIN_LOCKED"
		} else if s == C.errSecAuthFailed && C.receiverInteractionAllowed() != 0 {
			code = "RECEIVER_KEYCHAIN_DENIED"
		}
	case C.errSecUserCanceled:
		code = "RECEIVER_KEYCHAIN_CANCELLED"
	}
	return fmt.Errorf("%s: Keychain %s failed (%d)", code, operation, int(s))
}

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
		return nil, false, receiverKeychainError("read", s, a, false)
	}
	defer C.SecKeychainItemFreeContent(nil, p)
	if n == 0 || n > 65536 {
		return nil, false, fmt.Errorf("RECEIVER_IDENTITY_INVALID: invalid Keychain identity length")
	}
	return C.GoBytes(p, C.int(n)), true, nil
}
func secureAdd(account string, b []byte) error {
	a := C.CString(account)
	defer C.free(unsafe.Pointer(a))
	s := C.addReceiver(a, C.UInt32(len(b)), unsafe.Pointer(&b[0]))
	if s != C.errSecSuccess {
		return receiverKeychainError("write", s, a, true)
	}
	return nil
}
