package receiver

import (
    "errors"
    "net/http"
    "regexp"
    "strings"
    "time"
)

var externalHashRE = regexp.MustCompile("^[0-9a-f]{64}$")

const externalLeaseDuration = 5 * time.Second
const maxOpenDeskAppendDocument = 128 << 10

// Must be called before serving. A separate capability cannot approve peers,
// change the controlled document, or access the general management API.
func (s *Server) EnableExternalCandidate(token string) error {
    if s.externalToken != "" { return errors.New("external adapter already enabled") }
    if !secretOK(token,32) || equal(token,s.adminToken) { return errors.New("invalid adapter capability") }
    s.externalToken=token
    return nil
}

// Process-local consent. Restart and reconnect never grant a new lease.
type externalLease struct {
    ID, Epoch, Document, Hash, PendingKey, UndoKey string
    TargetLabel string
    RecoverKey string
    AcceptedDelivery string
    Suspended bool
    SuspensionReason string
    ResumeToken string
    Revision uint64
    Length int
    Until time.Time
    AllowUndo bool
}

// Persist before handing text to the adapter. A crash leaves UNKNOWN.
// Attempt separates append and inverse receipts; never reuse a side-effect ID.
type externalIntent struct {
    Session string `json:"session"`
    AckSession string `json:"ackSession,omitempty"`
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
    if s.paused || s.failed || !x.alive() { return false }
    if s.isOpenDeskPanel() && x.Epoch == "" {
        return epoch == "" || x.matchesPanelPeer(s.st.Peers[epoch])
    }
    p, ok := s.st.Peers[x.Epoch]
    return ok && !p.Revoked && (epoch == "" || x.Epoch == epoch)
}
func (x *externalLease) alive() bool {
    return x != nil && time.Now().Before(x.Until)
}
func (s *Server) externalReady(epoch string) bool {
    return s.externalActive(epoch) && s.external.PendingKey == "" && s.external.UndoKey == "" && s.external.RecoverKey == ""
}

// Only under Local's exact-host adapter capability authentication and Server.mu.
func (s *Server) externalLocal(w http.ResponseWriter, r *http.Request) {
    if r.Method == "GET" && r.URL.Path == "/external/state" {
        peers:=[]map[string]string{}
        for _, p := range s.st.Peers {
            if p.Revoked {
                continue
            }
            peer := map[string]string{"senderId": p.Sender, "name": p.Name, "epoch": p.Epoch}
            if s.openDesk {
                peer["documentId"] = ""
                if !s.openDeskAX {
                    peer["documentId"] = p.OpenDeskDocument
                }
            }
            peers = append(peers, peer)
        }
        send(w,200,map[string]any{"paused":s.paused,"deviceId":s.st.Device,"peers":peers}); return
    }
    if r.Method != "POST" { fail(w,404,"NOT_FOUND"); return }
    switch r.URL.Path {
    case "/external/reception":
        if !s.openDeskAX { fail(w,404,"NOT_FOUND"); return }
        var a struct { Paused *bool `json:"paused"` }
        if !read(w,r,&a,"paused") { return }
        if a.Paused == nil { fail(w,400,"INVALID_REQUEST"); return }
        if *a.Paused && !s.rejectUnpulledOpenDeskAX() {
            fail(w, http.StatusServiceUnavailable, "NOT_READY")
            return
        }
        s.paused = *a.Paused
        if s.paused {
            s.feedback.Invalidate()
            s.external = nil
        }
        send(w,200,map[string]bool{"paused":s.paused})
    case "/external/bind":
        var a struct {
            Epoch *string `json:"epoch"`
            Document string `json:"documentId"`
            Hash string `json:"hash"`
            Length int `json:"length"`
            Revision uint64 `json:"revision"`
            AllowUndo bool `json:"allowUndo"`
            TargetLabel string `json:"targetLabel"`
            Ready *bool `json:"ready"`
        }
        keys := []string{"epoch", "documentId", "hash", "length", "revision", "allowUndo"}
        if s.openDeskAX {
            keys = append(keys, "targetLabel", "ready")
        }
        if !read(w, r, &a, keys...) { return }
        label := strings.TrimSpace(a.TargetLabel)
        if s.openDeskAX && (!validOpenDeskTargetLabel(label) || !openDeskInvocationRE.MatchString(a.Document)) {
            fail(w, http.StatusBadRequest, "INVALID_REQUEST")
            return
        }
        if a.Epoch == nil {
            fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
            return
        }
        epoch := *a.Epoch
        p, ok := s.st.Peers[epoch]
        shared := s.isOpenDeskPanel() && epoch == ""
        current := s.external
        leaseOccupied := s.externalActive("") || (s.isOpenDeskPanel() && current.alive() && current.PendingKey != "")
        if s.paused || (!shared && (!ok || p.Revoked)) || s.bound != "" || s.native != nil || (!s.openDeskAX && leaseOccupied) ||
            !uuidRE.MatchString(a.Document) || !externalHashRE.MatchString(a.Hash) ||
            a.Revision == 0 || a.Revision >= 9007199254740991 || a.Length < 0 || a.Length > maxDocument {
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        x := &externalLease{ID:UUID(),Epoch:epoch,Document:a.Document,Hash:a.Hash,Length:a.Length,Revision:a.Revision,Until:time.Now().Add(externalLeaseDuration),AllowUndo:a.AllowUndo,TargetLabel:label}
        if s.openDeskAX {
            if x.AllowUndo || s.openDeskInvocationUsed(x.Document) {
                fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
                return
            }
            x.Suspended = a.Ready != nil && !*a.Ready
            if x.Suspended {
                x.ResumeToken = UUID()
            }
            s.openDeskOpened[x.Document] = struct{}{}
        } else if s.openDesk {
            if !s.authorizeOpenDeskPanelLease(w, x, p) { return }
        } else {
            if p.OpenDeskDocument != "" { fail(w,409,"ANCHOR_CONFLICT"); return }
            // VS Code leaves uncertain effects blocked pending explicit reconciliation.
            for _, e := range s.st.Entries {
                if e.ExternalIntent != nil && e.OpenDeskDocument == "" && !e.isOpenDeskExternal() && e.Receipt.State == "UNKNOWN" {
                    fail(w,423,"APPLY_UNKNOWN"); return
                }
            }
        }
        s.external = x
        result := map[string]string{"session": x.ID}
        if x.ResumeToken != "" {
            result["resumeToken"] = x.ResumeToken
        }
        send(w, 200, result)
    case "/external/unbind":
        var a struct { Session string `json:"session"` }
        if !read(w,r,&a,"session") { return }
        if s.external != nil && s.external.ID == a.Session { s.external = nil }
        send(w,200,map[string]bool{"ok":true})
    case "/external/suspend":
        if !s.openDeskAX { fail(w,404,"NOT_FOUND"); return }
        var a struct {
            Session string `json:"session"`
            Reason string `json:"reason"`
        }
        if !read(w,r,&a,"session","reason") { return }
        s.suspendOpenDeskInvocation(w, a.Session, a.Reason)
    case "/external/pull":
        var a struct {
            Session string `json:"session"`
            Hash string `json:"hash"`
            Length int `json:"length"`
            Revision uint64 `json:"revision"`
            ResumeToken string `json:"resumeToken"`
        }
        keys := []string{"session","hash","length","revision"}
        if s.openDeskAX { keys = append(keys, "resumeToken") }
        if !read(w,r,&a,keys...) { return }
        x := s.external
        if !s.externalActive("") || x.ID != a.Session {
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        if s.openDeskAX && (x.Suspended || a.ResumeToken != "") && (a.ResumeToken == "" || a.ResumeToken != x.ResumeToken) {
            fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
            return
        }
        pending := x.PendingKey != "" && x.RecoverKey == ""
        if s.openDesk && pending { fail(w,423,"APPLY_UNKNOWN"); return }
        if x.Hash != a.Hash || x.Length != a.Length || x.Revision != a.Revision {
            if s.openDesk {
                s.external = nil
            }
            fail(w, 409, "ANCHOR_CONFLICT")
            return
        }
        if pending { fail(w,423,"APPLY_UNKNOWN"); return }
        x.Until = time.Now().Add(externalLeaseDuration)
        x.Suspended = false
        x.SuspensionReason = ""
        if x.RecoverKey != "" {
            s.pullOpenDeskRecovery(w, x)
            return
        }
        if x.UndoKey != "" {
            e,ok:=s.st.Entries[x.UndoKey]; i:=e.ExternalIntent
            if !ok || i==nil || i.Session!=x.ID || i.Kind!="undo" || e.Receipt.State!="UNKNOWN" {
                s.external=nil; fail(w,423,"APPLY_UNKNOWN"); return
            }
            x.PendingKey=x.UndoKey
            send(w,200,map[string]any{"delivery":e.Delivery,"operation":"undo","attemptId":i.Attempt,"expectedAfterHash":i.ExpectedAfterHash})
            return
        }
        var key string
        var chosen Entry
        if s.openDeskAX {
            k := x.Epoch + "/" + x.AcceptedDelivery
            if e, ok := s.st.Entries[k]; ok && e.Receipt.State == "RECEIVED" &&
                e.ExternalSession == x.ID && e.Delivery.InvocationID == x.Document {
                key, chosen = k, e
            }
        } else {
            for k,e := range s.st.Entries {
                matches := e.ExternalSession == x.ID && e.Delivery.Epoch == x.Epoch
                if s.isOpenDeskPanel() {
                    matches = e.OpenDeskDocument == x.Document && !e.isOpenDeskExternal() &&
                        x.matchesPanelPeer(s.st.Peers[e.Delivery.Epoch])
                }
                if matches && e.Receipt.State == "RECEIVED" &&
                    (key == "" || e.Ordinal < chosen.Ordinal) { key,chosen = k,e }
            }
        }
        if key == "" { send(w,200,map[string]any{"delivery":nil}); return }
        if len(chosen.Delivery.Payload)+x.Length > maxDocument || x.Revision >= 9007199254740990 {
            s.external = nil; fail(w,409,"ANCHOR_CONFLICT"); return
        }
        chosen.ExternalIntent = &externalIntent{Session:x.ID,Attempt:UUID(),Kind:"append",Document:x.Document,BeforeHash:x.Hash,BeforeRevision:x.Revision,BeforeLength:x.Length}
        chosen.Receipt.State = "UNKNOWN"; chosen.Receipt.Apply = "UNCERTAIN"; chosen.Receipt.Revision++
        n := clone(s.st); n.Entries[key] = chosen
        if !s.commit(n) { fail(w,503,"NOT_READY"); return }
        x.PendingKey = key
        if s.openDeskAX {
            s.openDeskAttempts[chosen.ExternalIntent.Attempt] = struct{}{}
        }
        send(w,200,map[string]any{"delivery":chosen.Delivery,"operation":"append","attemptId":chosen.ExternalIntent.Attempt})
    case "/external/authorize-append":
        if !s.openDeskAX {
            fail(w, http.StatusNotFound, "NOT_FOUND")
            return
        }
        s.authorizeOpenDeskAppend(w, r)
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
            RangeHash string `json:"rangeHash"`
        }
        keys := []string{"session","attemptId","deliveryId","epoch","state","hash","length","revision"}
        if s.openDesk { keys = append(keys, "rangeHash") }
        if !read(w,r,&a,keys...) { return }
        key := a.Epoch+"/"+a.ID
        e,ok := s.st.Entries[key]
        i := e.ExternalIntent
        if !ok || i == nil || i.Attempt != a.Attempt || !uuidRE.MatchString(a.Attempt) ||
            (i.Kind!="append" && i.Kind!="undo") {
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        isOpenDesk := e.OpenDeskDocument != "" || e.isOpenDeskExternal()
        if isOpenDesk != s.openDesk || e.isOpenDeskExternal() != s.openDeskAX {
            fail(w, 409, "ANCHOR_CONFLICT")
            return
        }
        if isOpenDesk {
            if !s.openDeskAckAllowed(e, key, a.Session) {
                fail(w, 409, "ANCHOR_CONFLICT")
                return
            }
        } else if i.Session != a.Session {
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        if s.isOpenDeskPanel() && a.RangeHash != "" && (a.State != "APPLIED" || a.RangeHash != e.Delivery.Hash) {
            fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
            return
        }
        if s.openDeskAX && e.Delivery.InvocationID != "" {
            if a.State == "APPLIED" && (a.RangeHash != e.Delivery.Hash || (i.Result == "" && a.Hash != i.ExpectedAfterHash)) {
                fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
                return
            }
            if a.State != "APPLIED" && a.RangeHash != "" {
                fail(w, http.StatusBadRequest, "INVALID_REQUEST")
                return
            }
        }
        if i.Result!="" {
            if i.Result==a.State && i.AfterHash==a.Hash && i.AfterLength==a.Length && i.AfterRevision==a.Revision { send(w,200,e.Receipt); return }
            fail(w,409,"ANCHOR_CONFLICT"); return
        }
        if e.Receipt.State!="UNKNOWN" { fail(w,409,"ANCHOR_CONFLICT"); return }
        recovering := s.isOpenDeskPanel() && s.external.RecoverKey == key
        switch a.State {
        case "APPLIED":
            if !externalHashRE.MatchString(a.Hash) || a.Revision != i.BeforeRevision+1 || a.Length < 0 || a.Length > maxDocument {
                fail(w,409,"ANCHOR_CONFLICT"); return
            }
            if i.Kind=="append" {
                if a.Length != i.BeforeLength+len(e.Delivery.Payload) { fail(w,409,"ANCHOR_CONFLICT"); return }
                target := "vscode"
                if s.openDeskAX {
                    target = openDeskExternalTarget
                } else if isOpenDesk {
                    target = openDeskTarget
                }
                if recovering && s.external.Revision != i.BeforeRevision &&
                    (a.Revision != s.external.Revision || a.Hash != s.external.Hash) {
                    fail(w,409,"ANCHOR_CONFLICT"); return
                }
                e.Receipt.State="APPLIED"; e.Receipt.Apply="PROVED"
                e.Receipt.Anchor=&Anchor{Document:i.Document,Generation:1,Revision:a.Revision,Start:i.BeforeLength,End:a.Length,Unit:"utf8_bytes",Hash:e.Delivery.Hash,Target:target}
            } else {
                if a.Length!=i.ExpectedAfterLength || a.Hash!=i.ExpectedAfterHash { fail(w,409,"ANCHOR_CONFLICT"); return }
                e.Receipt.State="UNDONE"; e.Receipt.Apply="UNDONE"
            }
        case "NOT_APPLIED":
            if a.Hash != "" || a.Length != 0 || a.Revision != 0 { fail(w,400,"INVALID_REQUEST"); return }
            if recovering { fail(w,409,"ANCHOR_CONFLICT"); return }
            if i.Kind=="undo" {
                // Inverse was not proved. Do not overwrite the original application history
                // with a claim of successful cancellation or replay it automatically.
                if s.external!=nil && s.external.ID==a.Session {s.external=nil}
                send(w,200,e.Receipt); return
            }
            e.Receipt.State="NOT_APPLIED"; e.Receipt.Apply="REJECTED"
        case "UNKNOWN":
            if a.Hash != "" || a.Length != 0 || a.Revision != 0 { fail(w,400,"INVALID_REQUEST"); return }
            if !s.openDeskAX {
                if s.external != nil && s.external.ID == a.Session { s.external = nil }
                send(w,200,e.Receipt); return
            }
        default:
            fail(w,400,"INVALID_REQUEST"); return
        }
        proof:=*i
        if a.Session != i.Session {
            proof.AckSession = a.Session
        }
        proof.Result=a.State; proof.AfterHash=a.Hash; proof.AfterLength=a.Length; proof.AfterRevision=a.Revision
        e.ExternalIntent=&proof
        e.Receipt.Revision++
        n := clone(s.st); n.Entries[key] = e
        if s.isOpenDeskPanel() && e.Receipt.State == "APPLIED" {
            n.OpenDeskPanelLastWrite = &openDeskPanelWrite{
                DeliveryID: e.Delivery.ID,
                Epoch: e.Delivery.Epoch,
                WrittenAt: time.Now().UTC(),
                Anchor: *e.Receipt.Anchor,
            }
        }
        if i.Kind=="undo" {
            opKey:=e.Delivery.Epoch+"/"+i.Operation
            op,found:=n.Ops[opKey]
            if !found || op.Request.Delivery!=e.Delivery.ID { fail(w,409,"ANCHOR_CONFLICT"); return }
            op.Receipt=e.Receipt; n.Ops[opKey]=op
        }
        if !s.commit(n) { fail(w,503,"NOT_READY"); return }
        // Older panel adapters only return the full-document digest. Without
        // a range readback it proves the payload only for an empty document.
        verifiedRange := a.RangeHash == e.Delivery.Hash || (i.BeforeLength == 0 && a.Hash == e.Delivery.Hash)
        if isOpenDesk && verifiedRange && !s.paused && !recovering && e.Ordinal == n.Ordinal && e.Receipt.State == "APPLIED" && e.Receipt.Apply == "PROVED" {
            s.feedback.Proved(e.Receipt.ReceiptID)
        }
        if s.openDeskAX {
            delete(s.openDeskAttempts, a.Attempt)
        }
        if x:=s.external; x!=nil && x.ID == a.Session && x.PendingKey == key && (!s.openDeskAX || s.externalActive(e.Delivery.Epoch)) {
            if a.State == "APPLIED" && (!s.isOpenDeskPanel() || s.externalActive("")) {
                x.Hash, x.Length, x.Revision = a.Hash, a.Length, a.Revision
                x.PendingKey, x.UndoKey, x.RecoverKey = "", "", ""
                x.Until = time.Now().Add(externalLeaseDuration)
            } else {
                s.external = nil
            }
        }
        send(w,200,e.Receipt)
    default:
        fail(w,404,"NOT_FOUND")
    }
}

// Authorize exactly one native append. Persist the full expected digest so an
// identical suffix cannot prove a write that also changed the original prefix.
func (s *Server) authorizeOpenDeskAppend(w http.ResponseWriter, r *http.Request) {
    var a struct {
        Session string  `json:"session"`
        Attempt string  `json:"attemptId"`
        ID string       `json:"deliveryId"`
        Epoch string    `json:"epoch"`
        Before *string  `json:"beforeText"`
    }
    if !read(w, r, &a, "session", "attemptId", "deliveryId", "epoch", "beforeText") {
        return
    }
    key := a.Epoch + "/" + a.ID
    e := s.st.Entries[key]
    x, i := s.external, e.ExternalIntent
    if !s.externalActive(a.Epoch) || x.Suspended || x.ID != a.Session || x.PendingKey != key ||
        e.Receipt.State != "UNKNOWN" || e.Delivery.InvocationID != x.Document || i == nil || i.Document != x.Document ||
        i.Kind != "append" || i.Session != a.Session || i.Attempt != a.Attempt || i.Result != "" || i.ExpectedAfterHash != "" ||
        a.Before == nil || len(*a.Before) != i.BeforeLength || len(*a.Before)+len(e.Delivery.Payload) > maxOpenDeskAppendDocument ||
        Hash(*a.Before) != i.BeforeHash {
        fail(w, http.StatusConflict, "ANCHOR_CONFLICT")
        return
    }
    intent := *i
    intent.ExpectedAfterHash = Hash(*a.Before + e.Delivery.Payload)
    e.ExternalIntent = &intent
    next := clone(s.st)
    next.Entries[key] = e
    if !s.commit(next) {
        fail(w, http.StatusServiceUnavailable, "NOT_READY")
        return
    }
    send(w, http.StatusOK, map[string]bool{"authorized": true})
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
