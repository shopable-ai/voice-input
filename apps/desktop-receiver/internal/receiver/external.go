package receiver

import (
    "net/http"
    "regexp"
    "time"
)

var externalHashRE = regexp.MustCompile("^[0-9a-f]{64}$")

// Process-local consent. Restart and reconnect never grant a new lease.
type externalLease struct {
    ID, Epoch, Document, Hash, Pending string
    Revision uint64
    Length int
    Until time.Time
}

// Persist before handing text to the adapter. A crash leaves UNKNOWN.
type externalIntent struct {
    Session string `json:"session"`
    Document string `json:"document"`
    BeforeHash string `json:"beforeHash"`
    BeforeRevision uint64 `json:"beforeRevision"`
    BeforeLength int `json:"beforeLength"`
}
func (s *Server) externalActive(epoch string) bool {
    x := s.external
    if x == nil || s.paused || s.failed || !time.Now().Before(x.Until) { return false }
    p, ok := s.st.Peers[x.Epoch]
    return ok && !p.Revoked && (epoch == "" || x.Epoch == epoch)
}
func (s *Server) externalReady(epoch string) bool {
    return s.externalActive(epoch) && s.external.Pending == ""
}

// Only under Local's exact-host admin authentication and Server.mu.
func (s *Server) externalLocal(w http.ResponseWriter, r *http.Request) {
    if r.Method != "POST" { fail(w,404,"NOT_FOUND"); return }
    switch r.URL.Path {
    case "/external/bind":
        var a struct {
            Epoch string `json:"epoch"`
            Document string `json:"documentId"`
            Hash string `json:"hash"`
            Length int `json:"length"`
            Revision uint64 `json:"revision"`
        }
        if !read(w,r,&a,"epoch","documentId","hash","length","revision") { return }
        p, ok := s.st.Peers[a.Epoch]
        if s.paused || !ok || p.Revoked || s.bound != "" || s.externalActive("") ||
            !uuidRE.MatchString(a.Document) || !externalHashRE.MatchString(a.Hash) ||
            a.Revision == 0 || a.Revision >= 9007199254740991 || a.Length < 0 || a.Length > maxDocument {
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        // Global conservative block until explicit UNKNOWN reconciliation is implemented.
        for _, e := range s.st.Entries {
            if e.ExternalIntent != nil && e.Receipt.State == "UNKNOWN" {
                fail(w,423,"APPLY_UNKNOWN"); return
            }
        }
        x := &externalLease{ID:UUID(),Epoch:a.Epoch,Document:a.Document,Hash:a.Hash,Length:a.Length,Revision:a.Revision,Until:time.Now().Add(5*time.Second)}
        s.external = x
        send(w,200,map[string]string{"session":x.ID})
    case "/external/unbind":
        var a struct { Session string `json:"session"` }
        if !read(w,r,&a,"session") { return }
        if s.external != nil && s.external.ID == a.Session { s.external = nil }
        send(w,200,map[string]bool{"ok":true})
    case "/external/pull":
        var a struct {
            Session string `json:"session"`
            Hash string `json:"hash"`
            Length int `json:"length"`
            Revision uint64 `json:"revision"`
        }
        if !read(w,r,&a,"session","hash","length","revision") { return }
        x := s.external
        if !s.externalActive("") || x.ID != a.Session || x.Hash != a.Hash || x.Length != a.Length || x.Revision != a.Revision {
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        if x.Pending != "" { fail(w,423,"APPLY_UNKNOWN"); return }
        x.Until = time.Now().Add(5*time.Second)
        var key string
        var chosen Entry
        for k,e := range s.st.Entries {
            if e.ExternalSession == x.ID && e.Delivery.Epoch == x.Epoch && e.Receipt.State == "RECEIVED" &&
                (key == "" || e.Ordinal < chosen.Ordinal) { key,chosen = k,e }
        }
        if key == "" { send(w,200,map[string]any{"delivery":nil}); return }
        if len(chosen.Delivery.Payload)+x.Length > maxDocument || x.Revision >= 9007199254740990 {
            s.external = nil
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        chosen.ExternalIntent = &externalIntent{Session:x.ID,Document:x.Document,BeforeHash:x.Hash,BeforeRevision:x.Revision,BeforeLength:x.Length}
        chosen.Receipt.State = "UNKNOWN"
        chosen.Receipt.Apply = "UNCERTAIN"
        chosen.Receipt.Revision++
        n := clone(s.st); n.Entries[key] = chosen
        if !s.commit(n) { fail(w,503,"NOT_READY"); return }
        x.Pending = chosen.Delivery.ID
        send(w,200,map[string]any{"delivery":chosen.Delivery})
    case "/external/ack":
        var a struct {
            Session string `json:"session"`
            ID string `json:"deliveryId"`
            Epoch string `json:"epoch"`
            State string `json:"state"`
            Hash string `json:"hash"`
            Length int `json:"length"`
            Revision uint64 `json:"revision"`
        }
        if !read(w,r,&a,"session","deliveryId","epoch","state","hash","length","revision") { return }
        key := a.Epoch+"/"+a.ID
        e,ok := s.st.Entries[key]
        i := e.ExternalIntent
        if !ok || i == nil || i.Session != a.Session || e.Receipt.State != "UNKNOWN" {
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        switch a.State {
        case "APPLIED":
            if !externalHashRE.MatchString(a.Hash) || a.Revision != i.BeforeRevision+1 ||
                a.Length != i.BeforeLength+len(e.Delivery.Payload) || a.Length > maxDocument {
                fail(w,409,"ANCHOR_CONFLICT"); return
            }
            e.Receipt.State = "APPLIED"; e.Receipt.Apply = "PROVED"
            e.Receipt.Anchor = &Anchor{Document:i.Document,Generation:1,Revision:a.Revision,Start:i.BeforeLength,End:a.Length,Unit:"utf8_bytes",Hash:e.Delivery.Hash,Target:"vscode"}
        case "NOT_APPLIED":
            if a.Hash != "" || a.Length != 0 || a.Revision != 0 { fail(w,400,"INVALID_REQUEST"); return }
            e.Receipt.State = "NOT_APPLIED"; e.Receipt.Apply = "REJECTED"
        case "UNKNOWN":
            if s.external != nil && s.external.ID == a.Session { s.external = nil }
            send(w,200,e.Receipt); return
        default:
            fail(w,400,"INVALID_REQUEST"); return
        }
        e.Receipt.Revision++
        n := clone(s.st); n.Entries[key] = e
        if !s.commit(n) { fail(w,503,"NOT_READY"); return }
        if x:=s.external; x!=nil && x.ID == a.Session && x.Pending == a.ID {
            if a.State == "APPLIED" { x.Hash=a.Hash; x.Length=a.Length; x.Revision=a.Revision; x.Pending=""; x.Until=time.Now().Add(5*time.Second) } else { s.external=nil }
        }
        send(w,200,e.Receipt)
    default:
        fail(w,404,"NOT_FOUND")
    }
}
