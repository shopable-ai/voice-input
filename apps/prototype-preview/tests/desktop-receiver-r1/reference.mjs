// Pure reference fixture; not production or old receiver.
// Adapted caller-side branches of document-ai.vue L791–878 at 4edb7d0b59f008684c43f6c6213cf46d8d6e548b.
// No DB/HTTP/OS/crypto/real concurrency or clock.
function legacyRecord(req,st){
 let {text,origin,action,doEnter,preEnter,doDelete,prefix,postfix,wrapper,reSend}=req;
 if(doDelete&&text){st.draft="";return {request:null,local:st.md};}
 if((!text||!text.length)&&!preEnter&&!doEnter&&!doDelete&&!prefix&&!postfix)return {request:null,local:st.md};
 action=action||"append";origin=origin||"";
 const params={text,origin,action,preEnter,doEnter,doDelete,wrapper,prefix,postfix,reSend};
 if(!reSend){prefix=prefix||"";postfix=postfix||"";let resultText=text;
 if(text===""&&(prefix==="- "||/# /.test(prefix)))doEnter=0;
 if(preEnter)prefix=[0,1,2,3,4,5].filter((a,i)=>i<preEnter).map(()=>"\n").join("")+prefix;
 if(doEnter)postfix=[0,1,2,3,4,5].filter((a,i)=>i<doEnter).map(()=>"\n").join("")+postfix;
 if(wrapper&&text)resultText=`${wrapper}${text}${wrapper}`.replace(/(，|。|？|！)\*\*$/,"**$1");
 if(action==="append"){if(st.lastText===origin)resultText=resultText.replace(st.lastText,"");st.md+=`${prefix}${resultText}${postfix}`;}
 if(action==="replace")st.md=st.md.replace(st.lastText,`${prefix}${resultText}${postfix}`);
 if(doDelete&&st.md){const str=st.md.substr(0,st.md.length-1);const ix=["，","。","？","！",",",".","?","\n","\r"].map(i=>str.lastIndexOf(i)).sort((a,b)=>b-a)[0];st.md=ix<0?"":st.md.substring(0,ix+1);}
 }
 st.lastText=text;return {request:params,local:st.md};
}
function reference(){
 const lines=[];const test=(id,fn)=>{try{if(!fn())throw Error("assertion false");lines.push(id+" PASS");}catch(e){lines.push(id+" FAIL "+e.message);}};
 const l=(q,md="",lastText=undefined)=>legacyRecord(q,{md,lastText,draft:"待编辑"});
 test("H01 heading",()=>l({text:"标题",preEnter:1,prefix:"## ",doEnter:1}).local==="\n## 标题\n");
 test("H02 wrapper punctuation",()=>l({text:"重点。",wrapper:"**"}).local==="**重点**。");
 test("H03 append origin first occurrence",()=>l({text:"甲乙甲",origin:"甲"},"甲","甲").local==="甲乙甲");
 test("H04 replace first match not suffix",()=>l({text:"丙",action:"replace"},"甲甲","甲").local==="丙甲");
 test("H05 draft delete no request",()=>l({text:"草稿",doDelete:1},"旧。").request===null);
 test("H06 blank delete has request",()=>l({text:"",doDelete:1},"甲。乙。").request.doDelete===1);
 test("H07 resend no local append",()=>l({text:"整稿",reSend:1},"整稿").local==="整稿");
 test("H08 empty list no trailing newline",()=>l({text:"",prefix:"- ",doEnter:1}).local==="- ");
 test("H09 postfix after newline",()=>l({text:"a",postfix:"END",doEnter:1}).local==="a\nEND");
 test("H10 blank with no formatting no request",()=>l({text:""}).request===null);
 const rows=new Map(),lanes=new Map(),ops=new Map(),revoked=new Set();let effect=0;
 const recv=q=>{if(revoked.has(q.epoch)||q.target!=="pc")return "AUTH";const old=rows.get(q.id);if(old)return old.sig===JSON.stringify(q)?old.state:"CONFLICT";const key=q.sender+":"+q.epoch;if(q.seq<=(lanes.get(key)||0))return "STALE";rows.set(q.id,{sig:JSON.stringify(q),state:"RECEIVED",rev:1});lanes.set(key,q.seq);return "RECEIVED";};
 const start=id=>{const r=rows.get(id);if(!r||r.state!=="RECEIVED"||[...rows.values()].some(x=>x.state==="UNKNOWN"||x.state==="APPLYING"))return false;r.state="APPLYING";r.rev++;return true;};
 const finish=(id,proved)=>{let r=rows.get(id);if(r.state!=="APPLYING")return false;effect++;r.state=proved?"APPLIED":"UNKNOWN";r.rev++;return true;};
 const undo=(id,op,rev)=>{const sig=JSON.stringify([id,rev]);if(ops.has(op))return ops.get(op).sig===sig?ops.get(op).res:"CONFLICT";const r=rows.get(id);const res=r&&r.rev===rev&&r.state==="RECEIVED"?"CANCELLED":"REJECT";if(res==="CANCELLED"){r.state=res;r.rev++;}ops.set(op,{sig,res});return res;};
 const a={id:"a",sender:"phone",epoch:"e1",target:"pc",seq:1,hash:"h1"},b={...a,id:"b",seq:3};
 test("R01 reference accept",()=>recv(a)==="RECEIVED");
 test("R02 identical id",()=>recv(a)==="RECEIVED"&&rows.size===1);
 test("R03 conflict",()=>recv({...a,hash:"h2"})==="CONFLICT");
 test("R04 gap and independent identical text",()=>recv(b)==="RECEIVED"&&rows.size===2);
 test("R05 stale lower sequence",()=>recv({...a,id:"c",seq:2})==="STALE");
 test("R06 wrong target",()=>recv({...a,id:"d",target:"other"})==="AUTH");
 test("R07 intent then uncertain",()=>start("a")&&finish("a",false)&&effect===1);
 test("R08 retry unknown does not reapply",()=>recv(a)==="UNKNOWN"&&!start("a")&&effect===1);
 test("R09 unknown blocks apply",()=>!start("b")&&rows.get("b").state==="RECEIVED");
 test("R10 cancel before apply",()=>undo("b","op1",1)==="CANCELLED"&&undo("b","op1",1)==="CANCELLED");
 test("R11 unknown undo rejected",()=>undo("a","op2",3)==="REJECT");
 test("R12 operation conflict",()=>undo("a","op1",1)==="CONFLICT");
 test("R13 revoked epoch",()=>{revoked.add("e1");return recv({...a,id:"e",seq:4})==="AUTH";});
 return lines;
}
const result=reference();for(const line of result)console.log(line);
if(result.some(line=>line.includes("FAIL")))process.exitCode=1;
