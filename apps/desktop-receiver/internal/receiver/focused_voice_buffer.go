package receiver

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

const (
	focusedVoiceBufferPath = "/focused-voice-buffer/"
	focusedVoiceBufferFile = ".focused-voice-buffer.json"
	maxVoiceBufferBytes    = 1 << 20
	maxVoiceBufferRecords  = 4096
)

type voiceBufferSnapshot struct {
	SessionID string  `json:"sessionId"`
	Revision  uint64  `json:"revision"`
	Count     int     `json:"count"`
	Enabled   bool    `json:"enabled"`
	Warning   *string `json:"warning"`
}

type voiceBufferDescriptor struct {
	BaseURL   string `json:"baseURL"`
	Token     string `json:"token"`
	SessionID string `json:"sessionId"`
	Revision  uint64 `json:"revision"`
}

// All Go access is serialized by Server.mu. The descriptor contains no
// transcript. Its advisory lock orders cache changes with the app's clipboard
// effect in the native authorization fence.
type focusedVoiceBuffer struct {
	file       *os.File
	path       string
	descriptor voiceBufferDescriptor
	epoch      string
	text       strings.Builder
	count      int
	warning    string
	disabled   bool
}

// EnableFocusedVoiceBuffer is only used by the managed OpenDesk launch. Call
// it before starting the listeners while holding the state directory lock.
func (s *Server) EnableFocusedVoiceBuffer(sessionID string) error {
	if !s.focusedInput || s.focusedBuffer != nil || !uuidRE.MatchString(sessionID) {
		return errors.New("voice buffer requires focused input and a valid launch ID")
	}
	dir := filepath.Dir(s.path)
	file, err := os.CreateTemp(dir, ".focused-voice-buffer-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	b := &focusedVoiceBuffer{
		file: file,
		path: filepath.Join(dir, focusedVoiceBufferFile),
		descriptor: voiceBufferDescriptor{
			BaseURL: "http://" + s.adminHost, Token: Secret(32), SessionID: sessionID,
		},
	}
	if err = b.writeDescriptor(); err == nil {
		err = os.Rename(file.Name(), b.path)
	}
	if err != nil {
		file.Close()
		return err
	}
	s.focusedBuffer = b
	return nil
}

func (s *Server) CloseFocusedVoiceBuffer() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closeFocusedVoiceBuffer()
}

func (s *Server) closeFocusedVoiceBuffer() {
	if b := s.focusedBuffer; b != nil {
		// Unpublish under the same lock used by a copy already in progress.
		if unlock, err := lockVoiceBufferFile(b.file); err == nil {
			b.unpublish()
			unlock()
		} else {
			b.unpublish()
		}
		b.file.Close()
		s.focusedBuffer = nil
	}
}

func (b *focusedVoiceBuffer) unpublish() {
	b.disabled = true
	b.text.Reset()
	_ = b.file.Truncate(0)
	_ = os.Remove(b.path)
}

func (b *focusedVoiceBuffer) writeDescriptor() error {
	data, err := json.Marshal(b.descriptor)
	if err != nil {
		return err
	}
	if _, err := b.file.WriteAt(data, 0); err != nil {
		return err
	}
	// The JSON grows as the monotonic revision gains digits. It never shrinks.
	return nil
}

func (b *focusedVoiceBuffer) change(update func()) {
	if b.disabled {
		return
	}
	unlock, err := lockVoiceBufferFile(b.file)
	if err != nil {
		b.unpublish()
		return
	}
	defer unlock()
	update()
	b.descriptor.Revision++
	if err := b.writeDescriptor(); err != nil {
		b.unpublish()
	}
}

func (b *focusedVoiceBuffer) append(d Delivery, rc Receipt) {
	// The caller has consumed a real capture and committed the final receipt.
	// Explicitly allow only outcomes that the native input path can prove
	// happened before any write. Receipt replay never calls append again.
	if b.disabled || d.Kind != "segment" || rc.State != "NOT_APPLIED" || rc.Apply != "REJECTED" || rc.Anchor != nil {
		return
	}
	switch rc.Reason {
	case "FOCUS_CHANGED", "ACCESSIBILITY_PERMISSION", "UNSUPPORTED_TEXT":
	default:
		return
	}
	warning := ""
	switch {
	case b.epoch != "" && b.epoch != d.Epoch:
		warning = "SCOPE_MISMATCH"
	case b.count >= maxVoiceBufferRecords || b.text.Len()+len(d.Payload) > maxVoiceBufferBytes:
		warning = "BUFFER_FULL"
	}
	if warning != "" {
		if b.warning != warning {
			b.change(func() { b.warning = warning })
		}
		return
	}
	b.change(func() {
		b.text.WriteString(d.Payload)
		b.count++
		b.epoch = d.Epoch
	})
}

func (b *focusedVoiceBuffer) clear() {
	if b.count != 0 || b.warning != "" {
		b.change(func() {
			b.epoch, b.warning, b.count = "", "", 0
			b.text.Reset()
		})
	}
}

func (b *focusedVoiceBuffer) snapshot() voiceBufferSnapshot {
	snapshot := voiceBufferSnapshot{
		SessionID: b.descriptor.SessionID, Revision: b.descriptor.Revision, Count: b.count, Enabled: true,
	}
	if b.warning != "" {
		snapshot.Warning = &b.warning
	}
	return snapshot
}

// Private receiver-to-launcher transport. The LAN handler has no such routes,
// and the management capability cannot disclose buffer text.
func (s *Server) serveFocusedVoiceBuffer(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	b := s.focusedBuffer
	if b == nil || b.disabled || s.failed {
		fail(w, http.StatusNotFound, "NOT_FOUND")
		return
	}
	if !equal(bearer(r), b.descriptor.Token) {
		fail(w, http.StatusUnauthorized, "AUTH_REQUIRED")
		return
	}
	switch {
	case r.Method == "GET" && r.URL.Path == focusedVoiceBufferPath+"status":
		send(w, http.StatusOK, b.snapshot())
	case r.Method == "POST" && r.URL.Path == focusedVoiceBufferPath+"clear":
		b.clear()
		if b.disabled {
			fail(w, http.StatusServiceUnavailable, "NOT_READY")
			return
		}
		send(w, http.StatusOK, struct{}{})
	case r.Method == "POST" && r.URL.Path == focusedVoiceBufferPath+"copy":
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		var expected struct {
			SessionID string `json:"sessionId"`
			Revision  uint64 `json:"revision"`
		}
		if !read(w, r, &expected, "sessionId", "revision") {
			return
		}
		if expected.SessionID != b.descriptor.SessionID || expected.Revision != b.descriptor.Revision {
			fail(w, http.StatusConflict, "STALE_BUFFER")
			return
		}
		if b.count == 0 {
			fail(w, http.StatusConflict, "BUFFER_EMPTY")
			return
		}
		send(w, http.StatusOK, struct {
			voiceBufferSnapshot
			Text string `json:"text"`
		}{b.snapshot(), b.text.String()})
	default:
		fail(w, http.StatusNotFound, "NOT_FOUND")
	}
}
