// Isolated logic checks: real product queue and text repair + existing lab dispatcher.
// Host document, time, delivery and rendering are simulated; NOT browser acceptance.
const fs=require('node:fs'),path=require('node:path');
function coreTests(s,b,URLImpl){
 const cut=(t,a,z)=>{const i=t.indexOf(a),j=t.indexOf(z,i+1);if(i<0||j<0)throw Error(a);return t.slice(i,j)};
 const pure=cut(s,"function parseRules(","function readProcessing(")+
  cut(s,"function validEndpointHost(","function parseAsrEndpoint(")+s.match(/^const presetStages=.*$/m)[0]+"\n"+
  cut(s,"function makeSegmentQueue(","function installR23(");
 const {processText,makeSegmentQueue,protectedEqual,aiServiceIssue}=new Function("URL",pure+"\nreturn {processText,makeSegmentQueue,protectedEqual,aiServiceIssue};")(URLImpl);
 const scen=cut(b,"function runScenario(id)","function snapshot()");
 const originalSix=cut(s,"function scenario(){","reviewEntry.onclick=");
 const examples=new Function(s.match(/const examples=\[[^\n]+\];/)[0]+"\nreturn examples;")();
 const fixtureRules="库伯内提斯 => Kubernetes\nKubernetis => Kubernetes\n马克当 => Markdown",results=[];
 const assert=(v,m)=>{if(!v)throw Error(m)};
 function run(name,fn){try{fn();results.push({name,result:"PASS"})}catch(e){results.push({name,result:"FAIL",detail:String(e)})}}
 function harness(){
  let n=0,clock=0,events=[],written=[],sent=[],processing;
  const raw=()=>({profile:"raw",stages:{rules:false,ai:false,clean:false},autoApply:false,cloudConsent:false,requireAsrConfirm:false,fail:false,rules:fixtureRules,context:"软件开发、React Native、容器部署，中英混说"});
  const ai=auto=>({...raw(),profile:"clean",stages:{rules:true,ai:true,clean:true},autoApply:auto,cloudConsent:true,aiService:{mode:"custom",url:"https://model.example.test/v1/chat/completions",model:"demo-only",auth:"none"}});
  processing=raw();let q;
  const schedule=(fn,delay)=>events.push({fn,at:clock+delay});
  const host={id:()=>String(++n),changed:()=>{},process:processText,format:(f,t)=>t,protectedEqual,onChoice:()=>{},hasOlderPending:()=>false,autoAllowed:row=>row.plan.autoApply&&row.plan.cloudConsent&&processing.autoApply&&processing.cloudConsent&&!aiServiceIssue(processing.aiService)&&JSON.stringify(row.plan.aiService)===JSON.stringify(processing.aiService),device:()=>({online:true}),deliveryProblem:()=>null,targetChange:()=>null,receipt:()=>false,canWrite:()=>true,write:row=>{written.push(row.finalText);return {start:written.length-1,suffix:row.finalText}},restore:(row,rows,t)=>{written[row.anchor.start]=t;return t},send:row=>schedule(()=>{if(row.fixture.deliveryFail)q.ack(row.id,false);else{sent.push({id:row.id,dest:row.dest.name});q.ack(row.id,true)}},250),scheduleRepair:row=>{const rev=row.revision,finish=()=>q.finishRepair(row.id,rev,processText(row.rawText,{...row.plan,fail:!!(row.fixture.fail||row.plan.fail)}));if(row.plan.stages.ai||row.plan.stages.clean)schedule(finish,row.fixture.repair??1100);else finish()}};
  q=makeSegmentQueue(host);
  const submit=(f,t,d,plan,fx={})=>{processing=plan;const row=q.create(t,f,d<0?{id:"local",name:"本地文稿"}:{id:"macA",name:"Mac A"},plan,fx);const finish=()=>{if(q.finishAsr(row.id,t,fx.asrFail))host.scheduleRepair(row)};if(fx.asr)schedule(finish,fx.asr);else finish();return row};
  const six=new Function("capture","submit","target","examples","back",originalSix+"\nreturn scenario;")(()=>ai(false),submit,-1,examples,()=>{});
  const r23={submit,open:()=>{},scenario:six};
  const invoke=new Function("r23","raw","ai","targetLocal","targetRemote","closePanels","utterance","active",scen+"\nreturn runScenario;")(r23,raw,ai,()=>{},()=>0,()=>{},"嗯，我想，呃，先先把 React Native 的语音识别接上。",false);
  function tick(to){while(true){events.sort((a,b)=>a.at-b.at);if(!events.length||events[0].at>to)break;let e=events.shift();clock=e.at;e.fn()}clock=to}
  return {q,written,sent,invoke,tick,submit,raw,ai};
 }
 run("one",()=>{const h=harness();h.invoke("one");assert(h.q.rows[0].state==="local"&&h.written.length===1,"local")});
 run("normal",()=>{const h=harness();h.invoke("normal");h.tick(1200);assert(h.written.join("|")==="先连接手机。|然后打开语音输入。|最后检查文稿。","order")});
 run("async",()=>{const h=harness();h.invoke("async");h.tick(500);assert(h.q.rows[0].state==="asr"&&h.q.rows[1].state==="ready"&&!h.written.length,"blocked");h.tick(4000);assert(h.written[0].startsWith("第一段")&&h.written[1].startsWith("第二段"),"order")});
 run("live queue only; no gesture",()=>{const h=harness();h.invoke("live");h.tick(600);assert(h.q.rows[0].state==="repair","repair");h.submit("plain","第二段",-1,h.ai(true));assert(h.q.rows.length===2,"second row");h.tick(8000);assert(h.written.length===2,"both written")});
 run("six original combined fixture",()=>{const h=harness();h.invoke("six");h.tick(4000);assert(h.q.rows.length===6&&h.q.rows.every(x=>x.state==="review")&&!h.written.length,"all six pending review");assert(h.q.rows[2].result.status==="fallback","third fails");h.q.choose(h.q.rows[1].id,"raw");assert(!h.written.length,"second cannot bypass first");h.q.choose(h.q.rows[0].id,"raw");assert(h.written.length===2,"ordered adoption")});
 run("review",()=>{const h=harness();h.invoke("review");h.tick(700);const row=h.q.rows[0];assert(row.state==="review"&&row.suggestionText.includes("Kubernetes")&&row.suggestionText.includes("Markdown")&&row.suggestionText.includes("ConfigMap"),row.suggestionText);assert(row.rawText.includes("Kubernetis")&&!h.written.length,"raw");h.q.choose(row.id,"ai");assert(h.written.length===1,"adopt")});
 run("auto",()=>{const h=harness();h.invoke("auto");h.tick(700);const row=h.q.rows[0];assert(row.state==="local"&&!h.written[0].includes("先先"),"adopt");assert(h.q.restore(row.id)&&h.written[0]===row.rawText,"restore")});
 run("uncertain",()=>{const h=harness();h.invoke("uncertain");h.tick(700);assert(h.q.rows[0].state==="review"&&!h.written.length&&h.q.rows[0].result.uncertainSpans.length,"uncertain")});
 run("repairFail",()=>{const h=harness();h.invoke("repairFail");h.tick(800);const row=h.q.rows[0];assert(row.state==="review"&&row.result.status==="fallback","fallback");h.q.choose(row.id,"raw");assert(h.written[0]===row.rawText,"raw")});
 run("send",()=>{const h=harness();h.invoke("send");h.tick(1000);assert(h.sent.length===1&&h.sent[0].dest==="Mac A"&&h.q.rows[0].state==="sent","send")});
 run("asrFail",()=>{const h=harness();h.invoke("asrFail");h.tick(1000);assert(h.q.rows[0].state==="asrFailed"&&!h.written.length,"asr")});
 run("deliveryFail",()=>{const h=harness();h.invoke("deliveryFail");h.tick(1000);const row=h.q.rows[0];assert(row.state==="deliveryFailed"&&!h.sent.length,"fail");h.q.retryDelivery(row.id);h.tick(2000);assert(h.sent.length===1&&h.sent[0].dest==="Mac A","retry")});
 return results;
}
const product=fs.readFileSync(path.resolve(__dirname,'../../voice-input.html'),'utf8');
const bridge=fs.readFileSync(path.resolve(__dirname,'build_interaction_lab.py'),'utf8');
const results=coreTests(product,bridge,URL);
console.log(JSON.stringify(results,null,2));process.exitCode=results.some(x=>x.result!=='PASS')?1:0;
