// Lab R3: fixtures configure the next actual gesture, not the queue itself.
let condition='normal', conditionIndex=0, captureIndex=0, prepared=null, captureId=null;
const epoch=performance.now(), elapsed=()=>Math.round(performance.now()-epoch);
const traces=new Map(), fixtureByCapture=new Map();
const utterances=['嗯，我想，呃，先先把马克当文档写好。','呃，再再检查语音输入。','最后确认电脑收到文字。'];
const aiConditions=new Set(['aiFail','uncertain','protected']), remoteConditions=new Set(['deliveryFail','unknown','offline']);
const validConditions=['normal','stagger','late','asrFail','timeout','empty','aiFail','uncertain','protected','localFail','deliveryFail','unknown','offline'];
function pipeline(){return (processing.stages.ai||processing.stages.clean)?processing.cloudConsent&&processing.autoApply?'auto':'review':'raw'}
function sampleFor(c){return c==='empty'?'':c==='uncertain'?'识别出来的是三峡，但我不确定这里指的是哪个专业术语。':c==='protected'?'不要改 API v2 的 timeout=30s，路径 /apps/voice-input-mobile/src/App.tsx。':utterances[captureIndex%utterances.length]}
function validFor(c){return !(aiConditions.has(c)&&pipeline()==='raw'||remoteConditions.has(c)&&target<0||c==='localFail'&&target>=0)}
function fixtureFor(c){
 const f={asr:180,repair:650,send:450};
 if(c==='stagger'){const i=conditionIndex%3;Object.assign(f,pipeline()==='raw'?{asr:[3800,180,700][i]}:{asr:[250,120,350][i],repair:[3800,250,900][i]});}
 if(c==='late')f.asr=3200;
 if(c==='asrFail')Object.assign(f,{asr:1250,asrFail:true});
 if(c==='timeout')Object.assign(f,{asr:850,asrTimeout:true});
 if(c==='empty')f.asr=250;
 if(c==='aiFail')f.fail=true;
 if(c==='protected')f.labProtected=true;
 if(c==='localFail')f.localFail=true;
 if(c==='deliveryFail')f.deliveryFail=true;
 if(c==='unknown')f.deliveryUnknown=true;
 if(c==='offline')f.labOffline=true;
 return f;
}
function recordState(row){
 let t=traces.get(row.id);
 if(!t){t={id:row.id,source:'fixture',start:null,end:null,dest:row.dest.name,destId:row.dest.id,events:[]};traces.set(row.id,t);}
 t.seq=row.seq;t.format=row.format;t.state=row.state;
 if(t.events.at(-1)?.state!==row.state)t.events.push({state:row.state,at:elapsed()});
}
// Existing queue notification boundary: observes every actual state transition,
// including synchronous ready -> local, without replacing the queue or feedback.
globalThis.__VOICE_LAB_CHANGE__=rows=>rows.forEach(recordState);
function captureSync(){
 if(active){
  const id=active.plan.captureId;
  if(!traces.has(id)){
   const p=prepared??{condition:'normal',fixture:fixtureFor('normal')};
   traces.set(id,{id,source:'gesture',start:elapsed(),end:null,dest:active.dest.name,destId:active.dest.id,condition:p.condition,events:[],state:'recording',sample:active.text});
   fixtureByCapture.set(id,p.fixture);captureIndex++;conditionIndex++;
  }
  captureId=id;
 }else if(captureId){
  const t=traces.get(captureId);if(t&&t.end===null){t.end=elapsed();t.state='released';}
  captureId=null;
 }
}
toucharea.addEventListener('pointerdown',e=>{
 if(active||splitDrag||editing||document.hidden||e.button!==0||!e.isPrimary)return;
 const c=validFor(condition)?condition:'normal';
 prepared={condition:c,fixture:fixtureFor(c)};sample=sampleFor(c);nextSilent=c==='empty';
},true);
const realCommit=commit;
commit=function(f,t,destination,plan,dest){
 const id=plan?.captureId, fx=fixtureByCapture.get(id);
 if(!fx)return realCommit(f,t,destination,plan,dest);
 if(fx.labOffline&&f!=='cancel'){const d=devices.find(d=>d.id===dest?.id);if(d){d.online=false;renderTabs();updateSend();}}
 r23.setNext(fx);
 try{return realCommit(f,t,destination,plan,dest);}
 finally{r23.setNext({});fixtureByCapture.delete(id);}
};
// The protected-value fixture injects an invalid model candidate; the existing
// validator must reject it. No protected state, result or receipt is fabricated.
const realFinishRepair=r23.queue.finishRepair;
r23.queue.finishRepair=function(id,rev,result){
 const s=r23.queue.find(id);
 if(s?.fixture.labProtected&&s.rawText&&result?.suggestion!=null)result={...result,suggestion:s.rawText.replace('30s','60s'),status:'simulated-applied',suggestedChanges:[{from:'30s',to:'60s',reason:'实验注入：非法修改受保护数值',source:'测试反例'}]};
 return realFinishRepair(id,rev,result);
};
function normalizeCondition(){if(!validFor(condition)){condition='normal';conditionIndex=0;}}
function labEnvironment(v){
 closePanels();
 if(v==='local')chooseTarget(-1);
 else if(v==='paired')targetRemote();
 else if(v==='first'){
  if(traces.size||r23.queue.rows.length)throw Error('首次配置请先重新开始，避免删除历史实验目标');
  chooseTarget(-1);devices=[];save();renderTabs();updateSend();openDevices();
 }else throw Error('未知实验环境');
 normalizeCondition();
}
function labSnapshot(){
 captureSync();r23.queue.rows.forEach(recordState);
 const events=feedbackEvents.map(e=>({kind:e.kind,segmentId:e.segmentId,targetId:e.targetId,stage:e.stage,evidenceLevel:e.evidenceLevel,soundStatus:e.soundStatus,hapticStatus:e.hapticStatus,eventId:e.eventId,timestamp:e.timestamp}));
 for(const t of traces.values())if(t.end!==null&&!t.events.length){
  const e=events.find(e=>e.segmentId===t.id&&['captureCancelled','captureInterrupted'].includes(e.stage));
  if(e){t.state='cancelled';t.events.push({state:'cancelled',at:Math.max(t.end,Math.round(e.timestamp-epoch))});fixtureByCapture.delete(t.id);}
 }
 return {clock:elapsed(),condition,pipeline:pipeline(),nextSample:sampleFor(validFor(condition)?condition:'normal'),targetId:target<0?'local':devices[target]?.id,deviceCount:devices.length,traces:[...traces.values()],feedback:events,
 rows:r23.queue.rows.map(s=>({id:s.id,seq:s.seq,state:s.state,dest:s.dest.name,destId:s.dest.id,format:s.format,raw:s.rawText,local:s.localText,suggestion:s.suggestionText,final:s.finalText,markdown:s.renderedText,error:s.error??null,logicalCalls:s.result?.logicalModelCalls??0,actualCalls:s.result?.actualModelCalls??0,attempt:s.deliveryAttempt??s.localAttempt??0,safe:s.suggestionText!==null?r23.queue.safe(s):null,restored:!!s.restoration})),
 applied:deliveries.filter(d=>d.status==='sent').map(d=>({id:d.id,destId:d.deviceId,dest:d.name,markdown:d.text,evidence:'SIMULATED'})),local:md};
}
const legacySnapshot=snapshot;
snapshot=function(){const lab=labSnapshot(),s=legacySnapshot();s.lab=lab;s.rows=s.rows.map((r,i)=>({...r,...lab.rows[i]}));return s;};
addEventListener('message',e=>{
 if(e.source!==parent||e.data?.protocol!==protocol)return;
 const {type,value}=e.data;
 if(!['lab-pipeline','lab-condition','lab-environment','lab-detail'].includes(type))return;
 try{
  lastError='';if(active)throw Error('请先松开手柄');
  if(type==='lab-pipeline'){
   if(!['raw','auto','review'].includes(value))throw Error('未知处理方式');
   processing=value==='raw'?raw():ai(value==='auto');save();normalizeCondition();
  }else if(type==='lab-condition'){
   if(!validConditions.includes(value)||!validFor(value))throw Error('请先准备此条件所需的模拟目标或 AI 授权');
   condition=value;conditionIndex=0;
  }else if(type==='lab-environment')labEnvironment(value);
  else if(r23.queue.find(value))r23.open(value);
 }catch(err){lastError=String(err.message||err);}
 report();
});
