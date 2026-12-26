package receiver

import (
    "net/http"
    "testing"
)

func externalCall(x *rig,path string,body any,want int) []byte {
    x.t.Helper()
    n,b,e:=call(http.DefaultClient,"POST",x.local.URL+path,x.adapter,"",body)
    if e!=nil||n!=want {x.t.Fatalf("external %s: %d want %d %s %v",path,n,want,b,e)}
    return b
}
func bindExternalTest(x *rig, text string, allowUndo bool) string {
    v:=object(x.t,externalCall(x,"/external/bind",map[string]any{"epoch":x.epoch,"documentId":UUID(),"hash":Hash(text),"length":len(text),"revision":1,"allowUndo":allowUndo},200))
    return v["session"].(string)
}
func pullExternalTest(x *rig, session,text string,rev uint64,want int) map[string]any {
    return object(x.t,externalCall(x,"/external/pull",map[string]any{"session":session,"hash":Hash(text),"length":len(text),"revision":rev},want))
}
func TestExternalAppendIntentAndReceipt(t *testing.T) {
    x:=newRig(t); x.pair()
    old:=x.delivery(1,"before consent")
    x.remote("POST",segmentPath,old,202)
    session:=bindExternalTest(x,"prefix",false)
    if pullExternalTest(x,session,"prefix",1,200)["delivery"] != nil {t.Fatal("old delivery replay")}
    d:=x.delivery(2,"# 中文 🕊\n")
    r:=receipt(t,x.remote("POST",segmentPath,d,202))
    if r.State!="RECEIVED" || r.CopyOnly {t.Fatal(r)}
    n,b,e:=call(http.DefaultClient,"POST",x.local.URL+"/external/pull","wrong","",map[string]any{})
    if e!=nil||n!=401 {t.Fatalf("unauthorized %d %s %v",n,b,e)}
    job:=pullExternalTest(x,session,"prefix",1,200)
    got:=job["delivery"].(map[string]any)
    if got["deliveryId"]!=d.ID||got["payload"]!=d.Payload {t.Fatal(got)}
    r=receipt(t,x.remote("GET",segmentPath+"/"+d.ID,nil,200))
    if r.State!="UNKNOWN" {t.Fatal(r)}
    pullExternalTest(x,session,"prefix",1,423)
    if r:=receipt(t,x.remote("POST",segmentPath,d,200));r.State!="UNKNOWN"{t.Fatal(r)}
    a:=map[string]any{"session":session,"attemptId":job["attemptId"],"deliveryId":d.ID,"epoch":x.epoch,"state":"APPLIED","hash":Hash("prefix"+d.Payload),"length":len("prefix"+d.Payload),"revision":2}
    r=receipt(t,externalCall(x,"/external/ack",a,200))
    if dup:=receipt(t,externalCall(x,"/external/ack",a,200));dup.Revision!=r.Revision||dup.State!=r.State {t.Fatal("ack not idempotent")}
    if r.State!="APPLIED"||r.Anchor==nil||r.Anchor.Target!="vscode"||r.Anchor.End!=len("prefix"+d.Payload)||r.Anchor.Hash!=d.Hash {t.Fatal(r)}
    if x.document().Text!="" {t.Fatal("external leaked to controlled document")}
    if got:=pullExternalTest(x,session,"prefix"+d.Payload,2,200);got["delivery"]!=nil {t.Fatal(got)}
    x.remote("POST",segmentPath+"/"+d.ID+"/undo",x.undoReq(r),409)
}
func TestExternalCrashNeverReplayAndCancelBeforePull(t *testing.T) {
    x:=newRig(t); x.pair()
    session:=bindExternalTest(x,"",false)
    d:=x.delivery(1,"cancel")
    r:=receipt(t,x.remote("POST",segmentPath,d,202))
    x.remote("POST",segmentPath+"/"+d.ID+"/undo",x.undoReq(r),200)
    if pullExternalTest(x,session,"",1,200)["delivery"]!=nil {t.Fatal("cancel replay")}
    d=x.delivery(2,"uncertain")
    x.remote("POST",segmentPath,d,202)
    pullExternalTest(x,session,"",1,200)
    x.restart();x.adminCall("POST","/resume",map[string]any{},200)
    r=receipt(t,x.remote("GET",segmentPath+"/"+d.ID,nil,200))
    if r.State!="UNKNOWN" {t.Fatal(r)}
    externalCall(x,"/external/bind",map[string]any{"epoch":x.epoch,"documentId":UUID(),"hash":Hash(""),"length":0,"revision":1},423)
    x.remote("POST",segmentPath+"/"+d.ID+"/undo",x.undoReq(r),409)
}

func TestExternalConditionalUndo(t *testing.T) {
    x:=newRig(t);x.pair()
    // Adapter capability must not manage devices; admin must not forge editor proof.
    n,_,err:=call(http.DefaultClient,"POST",x.local.URL+"/invite",x.adapter,"",map[string]any{})
    if err!=nil||n!=401 {t.Fatal("adapter can manage devices",n,err)}
    n,_,err=call(http.DefaultClient,"GET",x.local.URL+"/external/state",x.admin,"",nil)
    if err!=nil||n!=401 {t.Fatal("admin capability used as adapter",n,err)}
    session:=bindExternalTest(x,"prefix",true)
    d:=x.delivery(1,"语音 🕊\n")
    x.remote("POST",segmentPath,d,202)
    job:=pullExternalTest(x,session,"prefix",1,200)
    a:=map[string]any{"session":session,"attemptId":job["attemptId"],"deliveryId":d.ID,"epoch":x.epoch,"state":"APPLIED","hash":Hash("prefix"+d.Payload),"length":len("prefix"+d.Payload),"revision":2}
    r:=receipt(t,externalCall(x,"/external/ack",a,200))
    u:=x.undoReq(r)
    rr:=receipt(t,x.remote("POST",segmentPath+"/"+d.ID+"/undo",u,202))
    if rr.State!="UNKNOWN" {t.Fatal(rr)}
    j:=pullExternalTest(x,session,"prefix"+d.Payload,2,200)
    if j["operation"]!="undo"||j["expectedAfterHash"]!=Hash("prefix")||j["attemptId"]==job["attemptId"] {t.Fatal(j)}
    // A replayed append acknowledgement cannot acknowledge an inverse.
    externalCall(x,"/external/ack",a,409)
    inverse:=map[string]any{"session":session,"attemptId":j["attemptId"],"deliveryId":d.ID,"epoch":x.epoch,"state":"APPLIED","hash":Hash("wrong"),"length":len("prefix"),"revision":3}
    externalCall(x,"/external/ack",inverse,409)
    inverse["hash"]=Hash("prefix")
    rr=receipt(t,externalCall(x,"/external/ack",inverse,200))
    if rr.State!="UNDONE" {t.Fatal(rr)}
    if got:=receipt(t,x.remote("GET","/v1/voice-input/operations/"+u.Operation,nil,200));got.State!="UNDONE" {t.Fatal(got)}
    if got:=receipt(t,x.remote("POST",segmentPath+"/"+d.ID+"/undo",u,200));got.State!="UNDONE" {t.Fatal(got)}
    if pullExternalTest(x,session,"prefix",3,200)["delivery"]!=nil {t.Fatal("inverse replay")}
}
