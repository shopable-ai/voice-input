// Package feedback defines the authenticated, non-delivery operation shared by
// the receiver and the Android transport. No caller-supplied text is playable.
package feedback

import (
	"bytes"
	"encoding/json"
	"io"
	"regexp"
)

const Path = "/v1/voice-input/feedback"

var idPattern = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")
var hashPattern = regexp.MustCompile("^[a-f0-9]{64}$")

type Request struct {
	Kind        string `json:"kind"`
	Mode        string `json:"mode"`
	Tone        int    `json:"tone,omitempty"`
	OperationID string `json:"operationId,omitempty"`
	DeliveryID  string `json:"deliveryId,omitempty"`
	ReceiptID   string `json:"receiptId,omitempty"`
	Revision    uint64 `json:"revision,omitempty"`
	PayloadHash string `json:"payloadHash,omitempty"`
}

// Both sides reject ambiguous JSON, extra fields (especially payload, name and
// URLs), and an identity check carrying even an empty delivery reference.
func Parse(data []byte) (Request, bool) {
	var r Request
	if len(data) > 1024 || json.Unmarshal(data, &r) != nil {
		return Request{}, false
	}
	switch r.Mode {
	case "silent", "name":
		if r.Tone != 0 {
			return Request{}, false
		}
	case "tone":
		if r.Tone < 0 || r.Tone > 3 {
			return Request{}, false
		}
	default:
		return Request{}, false
	}
	switch r.Kind {
	case "identify":
		if !idPattern.MatchString(r.OperationID) || r.DeliveryID != "" || r.ReceiptID != "" || r.Revision != 0 || r.PayloadHash != "" {
			return Request{}, false
		}
	case "applied":
		if r.OperationID != "" || !idPattern.MatchString(r.DeliveryID) || !idPattern.MatchString(r.ReceiptID) || r.Revision == 0 || r.Revision > 1<<53-1 || !hashPattern.MatchString(r.PayloadHash) {
			return Request{}, false
		}
	default:
		return Request{}, false
	}
	return r, sameFields(data, r)
}

// The protocol is a flat object of scalars. Compare the exact set of field
// names with the typed value, rejecting duplicate, null and mis-cased keys.
func sameFields(data []byte, value any) bool {
	encoded, _ := json.Marshal(value)
	var fields map[string]json.RawMessage
	if json.Unmarshal(encoded, &fields) != nil {
		return false
	}
	d := json.NewDecoder(bytes.NewReader(data))
	if start, err := d.Token(); err != nil || start != json.Delim('{') {
		return false
	}
	for d.More() {
		key, err := d.Token()
		field, ok := key.(string)
		var raw json.RawMessage
		if err != nil || !ok || fields[field] == nil || d.Decode(&raw) != nil || bytes.Equal(raw, []byte("null")) {
			return false
		}
		delete(fields, field)
	}
	end, err := d.Token()
	return err == nil && end == json.Delim('}') && len(fields) == 0 && d.Decode(&value) == io.EOF
}

type Result struct {
	Kind   string `json:"kind"`
	ID     string `json:"id"`
	Played bool   `json:"played"`
	Reason string `json:"reason"`
}

func (r Request) Result(reason string) Result {
	id := r.ReceiptID
	if r.Kind == "identify" {
		id = r.OperationID
	}
	return Result{Kind: r.Kind, ID: id, Played: reason == "played", Reason: reason}
}

func (r Request) ParseResult(data []byte) (Result, bool) {
	var result Result
	if len(data) > 512 || json.Unmarshal(data, &result) != nil || result != r.Result(result.Reason) || !sameFields(data, result) {
		return Result{}, false
	}
	switch result.Reason {
	case "played":
		return result, r.Mode != "silent"
	case "silent", "unavailable", "unproved", "stale", "duplicate", "busy", "cancelled":
		return result, true
	default:
		return Result{}, false
	}
}
