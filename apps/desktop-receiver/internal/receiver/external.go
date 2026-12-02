package receiver

import (
    "errors"
    "net/http"
    "regexp"
    "time"
)

var externalHashRE = regexp.MustCompile("^[0-9a-f]{64}$")

// Must be called before serving. A separate capability cannot approve peers,
// change the controlled document, or access the general management API.
func (s *Server) EnableExternalCandidate(token string) error {
    if !secretOK(token,32) || equal(token,s.adminToken) { return errors.New("invalid adapter capability") }
    s.externalToken=token
    return nil
}

// Process-local consent. Restart and reconnect never grant a new lease.
type externalLease struct {
    ID, Epoch, Document, Hash, Pending, UndoKey string
    Revision uint64
    Length int
    Until time.Time
    AllowUndo bool
}

// Persist before handing text to the adapter. A crash leaves UNKNOWN.
// Attempt separates append and inverse receipts; never reuse a side-effect ID.
type externalIntent struct {
    Session string `json:"session"`
    Attempt string `json:"attempt"`
    Kind string `json:"kind"`
    Document string `json:"document"`
    BeforeHash string `json:"beforeHash"`
    BeforeRevision uint64 `json:"beforeRevision"`
    BeforeLength int `json:"beforeLength"`
    Operation string `json:"operation,omitempty"`
    ExpectedAfterHash string `json:"expectedAfterHash,omitempty"`
    ExpectedAfterLength int `json:"expectedAfterLength,omitempty"`
    Result string `json:"result,omitempty"`
    AfterHash string `json:"afterHash,omitempty"`
    AfterRevision uint64 `json:"afterRevision,omitempty"`
    AfterLength int `json:"afterLength,omitempty"`
}
func (s *Server) externalActive(epoch string) bool {
    x := s.external
    if x == nil || s.paused || s.failed || !time.Now().Before(x.Until) { return false }
    p, ok := s.st.Peers[x.Epoch]
    return ok && !p.Revoked && (epoch == "" || x.Epoch == epoch)
}
func (s *Server) externalReady(epoch string) bool {
    return s.externalActive(epoch) && s.external.Pending == "" && s.external.UndoKey == ""
}

// Only under Local's exact-host adapter capability authentication and Server.mu.
func (s *Server) externalLocal(w http.ResponseWriter, r *http.Request) {
    if r.Method == "GET" && r.URL.Path == "/external/state" {
        peers:=[]map[string]string{}
        for _, p:=range s.st.Peers { if !p.Revoked { peers=append(peers,map[string]string{"senderId":p.Sender,"name":p.Name,"epoch":p.Epoch}) } }
        send(w,200,map[string]any{"paused":s.paused,"deviceId":s.st.Device,"peers":peers}); return
    }
    if r.Method != "POST" { fail(w,404,"NOT_FOUND"); return }
    switch r.URL.Path {
    case "/external/bind":
        var a struct {
            Epoch string `json:"epoch"`
            Document string `json:"documentId"`
            Hash string `json:"hash"`
            Length int `json:"length"`
            Revision uint64 `json:"revision"`
            AllowUndo bool `json:"allowUndo"`
        }
        if !read(w,r,&a,"epoch","documentId","hash","length","revision","allowUndo") { return }
        p, ok := s.st.Peers[a.Epoch]
        if s.paused || !ok || p.Revoked || s.bound != "" || s.native != nil || s.externalActive("") ||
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
        x := &externalLease{ID:UUID(),Epoch:a.Epoch,Document:a.Document,Hash:a.Hash,Length:a.Length,Revision:a.Revision,Until:time.Now().Add(5*time.Second),AllowUndo:a.AllowUndo}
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
        if x.UndoKey != "" {
            e,ok:=s.st.Entries[x.UndoKey]; i:=e.ExternalIntent
            if !ok || i==nil || i.Session!=x.ID || i.Kind!="undo" || e.Receipt.State!="UNKNOWN" {
                s.external=nil; fail(w,423,"APPLY_UNKNOWN"); return
            }
            x.Pending=e.Delivery.ID
            send(w,200,map[string]any{"delivery":e.Delivery,"operation":"undo","attemptId":i.Attempt,"expectedAfterHash":i.ExpectedAfterHash})
            return
        }
        var key string
        var chosen Entry
        for k,e := range s.st.Entries {
            if e.ExternalSession == x.ID && e.Delivery.Epoch == x.Epoch && e.Receipt.State == "RECEIVED" &&
                (key == "" || e.Ordinal < chosen.Ordinal) { key,chosen = k,e }
        }
        if key == "" { send(w,200,map[string]any{"delivery":nil}); return }
        if len(chosen.Delivery.Payload)+x.Length > maxDocument || x.Revision >= 9007199254740990 {
            s.external = nil; fail(w,409,"ANCHOR_CONFLICT"); return
        }
        chosen.ExternalIntent = &externalIntent{Session:x.ID,Attempt:UUID(),Kind:"append",Document:x.Document,BeforeHash:x.Hash,BeforeRevision:x.Revision,BeforeLength:x.Length}
        chosen.Receipt.State = "UNKNOWN"; chosen.Receipt.Apply = "UNCERTAIN"; chosen.Receipt.Revision++
        n := clone(s.st); n.Entries[key] = chosen
        if !s.commit(n) { fail(w,503,"NOT_READY"); return }
        x.Pending = chosen.Delivery.ID
        send(w,200,map[string]any{"delivery":chosen.Delivery,"operation":"append","attemptId":chosen.ExternalIntent.Attempt})
    case "/external/ack":
        var a struct {
            Session string `json:"session"`
            Attempt string `json:"attemptId"`
            ID string `json:"deliveryId"`
            Epoch string `json:"epoch"`
            State string `json:"state"`
            Hash string `json:"hash"`
            Length int `json:"length"`
            Revision uint64 `json:"revision"`
        }
        if !read(w,r,&a,"session","attemptId","deliveryId","epoch","state","hash","length","revision") { return }
        key := a.Epoch+"/"+a.ID
        e,ok := s.st.Entries[key]
        i := e.ExternalIntent
        if !ok || i == nil || i.Session != a.Session || i.Attempt != a.Attempt || !uuidRE.MatchString(a.Attempt) ||
            (i.Kind!="append" && i.Kind!="undo") {
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        if i.Result!="" {
            if i.Result==a.State && i.AfterHash==a.Hash && i.AfterLength==a.Length && i.AfterRevision==a.Revision { send(w,200,e.Receipt); return }
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        if e.Receipt.State!="UNKNOWN" { fail(w,409,"ANCHOR_CONFLICT"); return }
        switch a.State {
        case "APPLIED":
            if !externalHashRE.MatchString(a.Hash) || a.Revision != i.BeforeRevision+1 || a.Length < 0 || a.Length > maxDocument {
                fail(w,409,"ANCHOR_CONFLICT"); return
            }
            if i.Kind=="append" {
                if a.Length != i.BeforeLength+len(e.Delivery.Payload) { fail(w,409,"ANCHOR_CONFLICT"); return }
                e.Receipt.State="APPLIED"; e.Receipt.Apply="PROVED"
                e.Receipt.Anchor=&Anchor{Document:i.Document,Generation:1,Revision:a.Revision,Start:i.BeforeLength,End:a.Length,Unit:"utf8_bytes",Hash:e.Delivery.Hash,Target:"vscode"}
            } else {
                if a.Length!=i.ExpectedAfterLength || a.Hash!=i.ExpectedAfterHash { fail(w,409,"ANCHOR_CONFLICT"); return }
                e.Receipt.State="UNDONE"; e.Receipt.Apply="UNDONE"
            }
        case "NOT_APPLIED":
            if a.Hash != "" || a.Length != 0 || a.Revision != 0 { fail(w,400,"INVALID_REQUEST"); return }
            if i.Kind=="undo" {
                // Inverse was not proved. Do not overwrite the original application history
                // with a claim of successful cancellation or replay it automatically.
                if s.external!=nil && s.external.ID==a.Session {s.external=nil}
                send(w,200,e.Receipt); return
            }
            e.Receipt.State="NOT_APPLIED"; e.Receipt.Apply="REJECTED"
        case "UNKNOWN":
            if a.Hash != "" || a.Length != 0 || a.Revision != 0 { fail(w,400,"INVALID_REQUEST"); return }
            if s.external != nil && s.external.ID == a.Session { s.external = nil }
            send(w,200,e.Receipt); return
        default:
            fail(w,400,"INVALID_REQUEST"); return
        }
        proof:=*i
        proof.Result=a.State; proof.AfterHash=a.Hash; proof.AfterLength=a.Length; proof.AfterRevision=a.Revision
        e.ExternalIntent=&proof
        e.Receipt.Revision++
        n := clone(s.st); n.Entries[key] = e
        if i.Kind=="undo" {
            opKey:=e.Delivery.Epoch+"/"+i.Operation
            op,found:=n.Ops[opKey]
            if !found || op.Request.Delivery!=e.Delivery.ID { fail(w,409,"ANCHOR_CONFLICT"); return }
            op.Receipt=e.Receipt; n.Ops[opKey]=op
        }
        if !s.commit(n) { fail(w,503,"NOT_READY"); return }
        if x:=s.external; x!=nil && x.ID == a.Session && x.Pending == a.ID {
            if a.State=="APPLIED" { x.Hash=a.Hash; x.Length=a.Length; x.Revision=a.Revision; x.Pending=""; x.UndoKey=""; x.Until=time.Now().Add(5*time.Second) } else { s.external=nil }
        }
        send(w,200,e.Receipt)
    default:
        fail(w,404,"NOT_FOUND")
    }
}

// Called only after the LAN undo route checks peer, identity, idempotency and
// expected receipt revision. This is a bounded inverse of one proved append.
func (s *Server) externalUndo(w http.ResponseWriter,p Peer,key,opKey string,e Entry,u Undo) {
    x:=s.external; a:=e.Receipt.Anchor; i:=e.ExternalIntent
    if !s.externalReady(p.Epoch) || !x.AllowUndo || i==nil || i.Kind!="append" || i.Result!="APPLIED" ||
        i.Session!=x.ID || a==nil || u.Anchor==nil || *a!=*u.Anchor ||
        a.Document!=x.Document || a.Generation!=1 || a.Revision!=x.Revision || a.End!=x.Length ||
        a.Start!=i.BeforeLength || a.End-a.Start!=len(e.Delivery.Payload) || a.Hash!=e.Delivery.Hash ||
        i.AfterHash!=x.Hash || i.AfterLength!=x.Length || i.AfterRevision!=x.Revision ||
        x.Revision>=9007199254740990 {
        fail(w,409,"ANCHOR_CONFLICT"); return
    }
    // A later accepted delivery must not be silently overtaken by an undo.
    for _, later:=range s.st.Entries {
        if later.ExternalSession==x.ID && later.Ordinal>e.Ordinal && later.Receipt.State=="RECEIVED" { fail(w,409,"ANCHOR_CONFLICT"); return }
    }
    e.ExternalIntent=&externalIntent{Session:x.ID,Attempt:UUID(),Kind:"undo",Document:x.Document,BeforeHash:x.Hash,BeforeRevision:x.Revision,BeforeLength:x.Length,Operation:u.Operation,ExpectedAfterHash:i.BeforeHash,ExpectedAfterLength:i.BeforeLength}
    e.Receipt.State="UNKNOWN"; e.Receipt.Apply="UNCERTAIN"; e.Receipt.Revision++
    n:=clone(s.st); n.Entries[key]=e; n.Ops[opKey]=Operation{u,e.Receipt}
    if !s.commit(n) { fail(w,503,"NOT_READY"); return }
    x.UndoKey=key
    send(w,202,e.Receipt)
}
