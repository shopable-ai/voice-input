package receiver

import (
    "net/http"
    "testing"
)

func bindExternalTest(x *rig, text string) string {
    v:=object(x.t,x.adminCall("POST","/external/bind",map[string]any{"epoch":x.epoch,"documentId":UUID(),"hash":Hash(text),"length":len(text),"revision":1},200))
    return v["session"].(string)
}
func pullExternalTest(x *rig, session,text string,rev uint64,want int) map[string]any {
    return object(x.t,x.adminCall("POST","/external/pull",map[string]any{"session":session,"hash":Hash(text),"length":len(text),"revision":rev},want))
}
func TestExternalAppendIntentAndReceipt(t *testing.T) {
    x:=newRig(t); x.pair()
    old:=x.delivery(1,"before consent")
    x.remote("POST",segmentPath,old,202)
    session:=bindExternalTest(x,"prefix")
    if pullExternalTest(x,session,"prefix",1,200)["delivery"] != nil {t.Fatal("old delivery replay")}
    d:=x.delivery(2,"# 中文 🕊\n")
    r:=receipt(t,x.remote("POST",segmentPath,d,202))
    if r.State!="RECEIVED" {t.Fatal(r)}
    n,b,e:=call(http.DefaultClient,"POST",x.local.URL+"/external/pull","wrong","",map[string]any{})
    if e!=nil||n!=401 {t.Fatalf("unauthorized %d %s %v",n,b,e)}
    got:=pullExternalTest(x,session,"prefix",1,200)["delivery"].(map[string]any)
    if got["deliveryId"]!=d.ID||got["payload"]!=d.Payload {t.Fatal(got)}
    r=receipt(t,x.remote("GET",segmentPath+"/"+d.ID,nil,200))
    if r.State!="UNKNOWN" {t.Fatal(r)}
    pullExternalTest(x,session,"prefix",1,423)
    if r:=receipt(t,x.remote("POST",segmentPath,d,200));r.State!="UNKNOWN"{t.Fatal(r)}
    a:=map[string]any{"session":session,"deliveryId":d.ID,"epoch":x.epoch,"state":"APPLIED","hash":Hash("prefix"+d.Payload),"length":len("prefix"+d.Payload),"revision":2}
    r=receipt(t,x.adminCall("POST","/external/ack",a,200))
    if r.State!="APPLIED"||r.Anchor==nil||r.Anchor.Target!="vscode"||r.Anchor.End!=len("prefix"+d.Payload)||r.Anchor.Hash!=d.Hash {t.Fatal(r)}
    if x.document().Text!="" {t.Fatal("external leaked to controlled document")}
    if got:=pullExternalTest(x,session,"prefix"+d.Payload,2,200);got["delivery"]!=nil {t.Fatal(got)}
    x.remote("POST",segmentPath+"/"+d.ID+"/undo",x.undoReq(r),409)
}
func TestExternalCrashNeverReplayAndCancelBeforePull(t *testing.T) {
    x:=newRig(t); x.pair()
    session:=bindExternalTest(x,"")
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
    x.adminCall("POST","/external/bind",map[string]any{"epoch":x.epoch,"documentId":UUID(),"hash":Hash(""),"length":0,"revision":1},423)
    x.remote("POST",segmentPath+"/"+d.ID+"/undo",x.undoReq(r),409)
}
