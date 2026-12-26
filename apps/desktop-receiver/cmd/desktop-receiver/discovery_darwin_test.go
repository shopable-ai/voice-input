//go:build darwin && cgo

package main

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestBonjourInstanceName(t *testing.T) {
	for _, custom := range []string{"书房的电脑", "Voice Input Receiver"} {
		if got := bonjourInstanceName(custom, "1234567890abcdef"); got != custom+" [1234567890abcdef]" {
			t.Fatalf("explicit display name changed: %q", got)
		}
	}
	name := " 	" + strings.Repeat("电脑 Voice 🧪", 10) + "\x00"
	first := bonjourInstanceName(name, "1234567890abcdef")
	second := bonjourInstanceName(name, "fedcba0987654321")
	if len(first) > 63 || !utf8.ValidString(first) || strings.ContainsAny(first, "	\x00") {
		t.Fatalf("invalid DNS-SD instance label %q", first)
	}
	if !strings.HasPrefix(first, "电脑 Voice 🧪") || !strings.HasSuffix(first, " [1234567890abcdef]") || first == second {
		t.Fatalf("instance labels lost the display name or uniqueness: %q, %q", first, second)
	}
	if got := bonjourInstanceName("\x00 	", "1234567890abcdef"); got != "Huajiuxu Receiver [1234567890abcdef]" {
		t.Fatalf("blank display name fallback: %q", got)
	}
}
