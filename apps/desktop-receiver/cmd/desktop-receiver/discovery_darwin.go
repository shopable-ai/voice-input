//go:build darwin && cgo

package main

/*
#include <arpa/inet.h>
#include <dns_sd.h>
#include <errno.h>
#include <poll.h>
#include <stdlib.h>

typedef struct {
	DNSServiceRef connection;
	DNSServiceErrorType error;
	int addressReady;
	int serviceReady;
} ReceiverBonjour;

static void DNSSD_API receiverAddressReply(DNSServiceRef ref, DNSRecordRef record,
	DNSServiceFlags flags, DNSServiceErrorType error, void *context) {
	ReceiverBonjour *pub = context;
	if (error) pub->error = error;
	else pub->addressReady = 1;
}

static void DNSSD_API receiverServiceReply(DNSServiceRef ref, DNSServiceFlags flags,
	DNSServiceErrorType error, const char *name, const char *type, const char *domain,
	void *context) {
	ReceiverBonjour *pub = context;
	if (error) pub->error = error;
	else pub->serviceReady = 1;
}

static DNSServiceErrorType receiverRegisterAddress(ReceiverBonjour *pub, uint32_t index,
	const char *host, uint16_t size, const void *address) {
	DNSRecordRef record;
	uint16_t type = size == 4 ? kDNSServiceType_A : kDNSServiceType_AAAA;
	return DNSServiceRegisterRecord(pub->connection, &record, kDNSServiceFlagsUnique,
		index, host, type, kDNSServiceClass_IN, size, address, 120, receiverAddressReply, pub);
}

static DNSServiceErrorType receiverRegisterService(ReceiverBonjour *pub, uint32_t index,
	const char *name, const char *host, uint16_t port) {
	DNSServiceRef service = pub->connection;
	const char txt[] = "\x07major=1";
	return DNSServiceRegister(&service, kDNSServiceFlagsShareConnection | kDNSServiceFlagsNoAutoRename,
		index, name, "_voice-input._tcp", "local.", host, htons(port), sizeof(txt) - 1,
		txt, receiverServiceReply, pub);
}

static DNSServiceErrorType receiverProcessBonjour(ReceiverBonjour *pub) {
	struct pollfd descriptor = { .fd = DNSServiceRefSockFD(pub->connection), .events = POLLIN };
	if (descriptor.fd < 0) return kDNSServiceErr_ServiceNotRunning;
	int ready = poll(&descriptor, 1, 500);
	if (ready < 0 && errno != EINTR) return kDNSServiceErr_Unknown;
	if (ready <= 0) return kDNSServiceErr_NoError;
	if (!(descriptor.revents & POLLIN)) return kDNSServiceErr_ServiceNotRunning;
	return DNSServiceProcessResult(pub->connection);
}
*/
import "C"

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net"
	"strings"
	"syscall"
	"time"
	"unicode"
	"unicode/utf8"
	"unsafe"
)

func bindReceiverInterface(config *net.ListenConfig, index int, network string) {
	level, option := syscall.IPPROTO_IPV6, syscall.IPV6_BOUND_IF
	if network == "tcp4" {
		level, option = syscall.IPPROTO_IP, syscall.IP_BOUND_IF
	}
	config.Control = func(_, _ string, conn syscall.RawConn) error {
		var socketErr error
		if err := conn.Control(func(fd uintptr) {
			socketErr = syscall.SetsockoptInt(int(fd), level, option, index)
		}); err != nil {
			return err
		}
		return socketErr
	}
}

func bonjourInstanceName(name, id string) string {
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, name))
	if name == "" {
		name = "Voice Input Receiver"
	}
	suffix := " [" + id + "]"
	for len(name)+len(suffix) > 63 {
		_, size := utf8.DecodeLastRuneInString(name)
		name = name[:len(name)-size]
	}
	return strings.TrimSpace(name) + suffix
}

func serveBonjour(ctx context.Context, iface net.Interface, addr *net.TCPAddr, name string) {
	if iface.Flags&net.FlagMulticast == 0 {
		log.Printf("Bonjour: %s does not support multicast; use manual pairing", iface.Name)
		return
	}
	var lastError string
	for ctx.Err() == nil {
		err := publishBonjour(ctx, iface, addr, name)
		if ctx.Err() != nil {
			return
		}
		if err.Error() != lastError {
			lastError = err.Error()
			log.Printf("Bonjour unavailable: %v; use manual pairing", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

func checkBonjourInterface(iface net.Interface, ip net.IP) error {
	current, err := net.InterfaceByIndex(iface.Index)
	if err != nil || current.Name != iface.Name || current.Flags&net.FlagMulticast == 0 {
		return fmt.Errorf("selected interface %s is unavailable", iface.Name)
	}
	assigned, err := interfaceHasAddress(*current, ip)
	if err != nil {
		return err
	}
	if !assigned {
		return fmt.Errorf("listen IP %s is no longer active on %s", ip, iface.Name)
	}
	return nil
}

func publishBonjour(ctx context.Context, iface net.Interface, addr *net.TCPAddr, name string) error {
	if err := checkBonjourInterface(iface, addr.IP); err != nil {
		return err
	}
	var nonce [8]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return err
	}
	id := hex.EncodeToString(nonce[:])
	instance := bonjourInstanceName(name, id)
	cName := C.CString(instance)
	defer C.free(unsafe.Pointer(cName))
	// The system hostname may resolve to addresses where this listener does not accept connections.
	cHost := C.CString("voice-input-" + id + ".local.")
	defer C.free(unsafe.Pointer(cHost))
	pub := (*C.ReceiverBonjour)(C.calloc(1, C.sizeof_ReceiverBonjour))
	if pub == nil {
		return errors.New("cannot allocate Bonjour registration")
	}
	defer C.free(unsafe.Pointer(pub))
	if code := C.DNSServiceCreateConnection(&pub.connection); code != 0 {
		return fmt.Errorf("connect to DNS-SD daemon (%d)", code)
	}
	// The parent owns both the address record and the service and withdraws them together.
	defer C.DNSServiceRefDeallocate(pub.connection)
	index := C.uint32_t(iface.Index)
	ip := addr.IP.To4()
	if ip == nil {
		ip = addr.IP.To16()
	}
	if code := C.receiverRegisterAddress(pub, index, cHost, C.uint16_t(len(ip)), unsafe.Pointer(&ip[0])); code != 0 {
		return fmt.Errorf("register DNS-SD address (%d)", code)
	}

	deadline := time.Now().Add(10 * time.Second)
	nextInterfaceCheck := time.Now().Add(2 * time.Second)
	serviceRequested, announced := false, false
	for ctx.Err() == nil {
		if code := C.receiverProcessBonjour(pub); code != 0 {
			return fmt.Errorf("process DNS-SD events (%d)", code)
		}
		if pub.error != 0 {
			return fmt.Errorf("DNS-SD registration failed (%d)", pub.error)
		}
		if ctx.Err() != nil {
			break
		}
		now := time.Now()
		if now.After(nextInterfaceCheck) {
			if err := checkBonjourInterface(iface, addr.IP); err != nil {
				return err
			}
			nextInterfaceCheck = now.Add(2 * time.Second)
		}
		if pub.addressReady != 0 && !serviceRequested {
			if code := C.receiverRegisterService(pub, index, cName, cHost, C.uint16_t(addr.Port)); code != 0 {
				return fmt.Errorf("register DNS-SD service (%d)", code)
			}
			serviceRequested = true
		}
		if !announced && pub.serviceReady != 0 {
			log.Printf("Bonjour: advertising %q on %s", instance, iface.Name)
			announced = true
		}
		if !announced && now.After(deadline) {
			return errors.New("DNS-SD registration timed out")
		}
	}
	return ctx.Err()
}
