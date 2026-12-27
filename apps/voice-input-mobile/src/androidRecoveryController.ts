import {captureSettings} from './offlinePolicy';
import {isXfyunFailure,xfyunFailureMessages,type PreparedAsrSocket} from './xfyunSocket';
import {asrRecipient, gatewayFor, xfyunDirectRevision} from './asrRoute';
import {resolveAsrRoute} from './asr';
import {AUDIO_TTL, type RecordingRow} from './androidRecordingStore';
import type {RecoveryReason, RecoveryRecording} from './androidRecoveryTypes';
import type {PcmRecording} from './androidPcm';
import {hash, formatFocusedFinal, reservation, uuid, type Format} from './core';
import type {CaptureGate, VoiceFinal, VoiceView} from './controller';
import {feedbackEvent, type FeedbackEvidence, type FeedbackHooks, type FeedbackKind} from './feedbackEvents';
import type {Settings, Store} from './storage';
import {streamVoiceAsr as streamAsr} from './onlineAsr';
import {hasDictationText} from './dictationText';
import type {androidPcm} from './androidPcm';

const FINAL_WAIT = 8000;
const RECORD_MAX = 60000;
const PCM_BYTES_PER_SECOND = 16000 * 2;
const RECORD_MAX_BYTES = PCM_BYTES_PER_SECOND * RECORD_MAX / 1000;
const MAX_RECORDINGS = 24;
const MAX_PENDING_BYTES = 32 * 1024 * 1024;
const MAX_PCM = PCM_BYTES_PER_SECOND * 65;
const MIN_PCM = 640;
type Recorder = NonNullable<typeof androidPcm>;
type Reader = ReturnType<Recorder['read']>;
type StreamRoute = {endpoint:string;binding:string};
type Attempt = {
 id:string; token:string; route:StreamRoute; reader:Reader|null; stream:ReturnType<typeof streamAsr>|null;
 connectedSocket?:PreparedAsrSocket;
 onFinal?:VoiceFinal;
 reason:RecoveryReason|null; timer:ReturnType<typeof setTimeout>|null;
};
type Capture = Attempt & {
 start:Promise<void>; stop:Promise<void>|null; limit:ReturnType<typeof setTimeout>|null;
 format:RecoveryRecording['format']; startedAt:number|null; stopping:boolean;
 gate?:CaptureGate; receiverBlock?:string;
};

function routeFor(saved:Settings):StreamRoute|null {
 if(saved.offlineMandarin)return null;
 const settings=captureSettings(saved,false);
 if(!settings.authorized||settings.lang!=='zh')return null;
 try {
  const route=resolveAsrRoute(settings.endpoint);
  // A saved gateway grant cannot authorize a direct replay, even for the same internal endpoint.
  if(xfyunDirectRevision(route.endpoint)&&saved.xfyunDirect?.authorized!==true)return null;
  return route.kind==='stream'?{endpoint:route.endpoint,binding:hash(JSON.stringify([asrRecipient(route.endpoint),settings.lang]))}:null;
 }catch{return null}
}

function failure(error:unknown):RecoveryReason {
 const message=error instanceof Error?error.message:'';
 if(isXfyunFailure(message))return message;
 if(message==='stream-overloaded')return 'overloaded';
 if(message==='final-deadline')return 'timeout';
 if(['stream-transport-failed','stream-closed-before-final','stream-connect-timeout','stream-init-failed'].includes(message))return 'disconnected';
 return 'recognition';
}

function valid(audio:PcmRecording|null):audio is PcmRecording {
 return !!audio&&audio.bytes>=MIN_PCM&&audio.bytes<=MAX_PCM&&audio.bytes%2===0&&/^[a-f0-9]{64}$/.test(audio.hash);
}

function captureReason(error:unknown):RecoveryReason {
 const message=error instanceof Error?error.message:'';
 if(/(?:ENOSPC|storage|space|low-disk)/i.test(message))return 'low-storage';
 if(/permission|record.audio|SecurityException/i.test(message))return 'microphone';
 return 'interrupted';
}

type Mode = 'save'|'interrupt'|'discard';

export class AndroidRecoveryController {
 private capture:Capture|null=null;
 private latestCaptureId:string|null=null;
 private attempts=new Map<string,Attempt>();
 // A ready final can outlive its stream while an earlier journal entry is pending.
 private directFinals=new Map<string,{token:string;onFinal:VoiceFinal;readyAt:number}>();
 private removals=new Map<string,Promise<void>>();
 private restoringCaptures=new Set<string>();
 private unsavedCancels=new Set<string>();
 private replayTasks=new Set<Promise<void>>();
 private stopped=false;
 private readiness:'restoring'|'ready'|'failed'='restoring';
 private initial:Promise<void>;
 private expiry:ReturnType<typeof setTimeout>|null=null;

 constructor(private store:Store,private pcm:Recorder,private update:(view:VoiceView)=>void,
  private changed:()=>void,private feedback?:FeedbackHooks) {
  this.initial=this.restore().then(()=>{this.readiness='ready';this.refresh()}).catch(()=>{
   this.readiness='failed';this.emit('failed','无法读取待处理录音，请重启应用');
  });
 }

 get busy(){return this.capture!==null}
 private get db(){return this.store.androidRecordings}
 private rows(){return this.db.rows(this.store.document())}
 private emit(phase:VoiceView['phase'],message:string,text='') {if(!this.stopped)this.update({phase,message,text})}
 private rejectStart(message:string){this.emit('failed',message);return false}

 private cue(kind:FeedbackKind,id:string,stage:string,evidence:FeedbackEvidence='OBSERVED') {
  if(!this.stopped)try{
   this.feedback?.emit({...feedbackEvent(kind,id,stage,evidence),expiresOnCapture:kind==='failed'});
  }catch{}
 }

 private reportFailure(id:string,reason:RecoveryReason,hasAudio:boolean) {
  if(id!==this.latestCaptureId||this.capture&&this.capture.id!==id)return;
  this.cue('failed',id,reason);
  this.emit('failed',isXfyunFailure(reason)?xfyunFailureMessages[reason]:
   reason==='microphone'&&!hasAudio?'请先在设置中授权麦克风':
   reason==='low-storage'&&!hasAudio?'存储空间不足，无法保存录音':
   reason==='no-speech'?'未识别到内容，可重说':
   hasAudio?'识别失败 · 可在语音服务设置中重试':'录音失败，请重说');
 }

 recovery():RecoveryRecording[] {
  const settings=this.store.settings(),route=routeFor(settings);
  return this.rows().filter(row=>{
   if(row.state==='discarded'||row.state==='recording')return false;
   const status=this.store.journal.operation(row.operation_id)?.status;
   return status==='PENDING'||(status==='SKIPPED'&&(row.state==='missing'||row.state==='failed'));
  }).map(row=>{
   const retryBlockedBy=row.state==='failed'&&route?.binding!==row.route_binding
    ?this.routeReason(settings,row.route_binding):null;
   const recordedRouteIssue=row.reason==='authorization'||row.reason==='route-changed';
   return {
    id:row.operation_id,seq:row.seq,state:row.state as RecoveryRecording['state'],format:row.format_intent,
    reason:row.state==='failed'&&recordedRouteIssue?retryBlockedBy??'recognition':row.reason,
    retryBlockedBy,bytes:row.bytes,audio:row.bytes?(row.audio_complete?'saved':'partial'):'missing',expiresAt:row.expires_at,
    computerIntent:row.computer_intent===1,
   };
  });
 }

 begin(settings:Settings,onFinal?:VoiceFinal,gate?:CaptureGate,connectedSocket?:PreparedAsrSocket):boolean {
  if(this.stopped||this.capture)return false;
  if(this.readiness==='restoring')return this.rejectStart('正在检查待处理录音，请稍后重试');
  if(this.readiness==='failed')return this.rejectStart('无法读取待处理录音，请重启应用');
  if(!settings.endpoint.trim())return this.rejectStart('识别服务尚未配置');
  if(!settings.authorized)return this.rejectStart('识别服务未授权');
  if(settings.lang!=='zh')return this.rejectStart('当前流式服务使用中文识别，请在设置中选择中文');
  const route=routeFor(settings);
  if(!route)return this.rejectStart('请在语音服务中配置并授权 WSS 实时识别服务');
  try {
   const saved=this.store.settings();
   if(routeFor(saved)?.binding!==route.binding)return this.rejectStart(this.routeReason(saved,route.binding)==='authorization'
    ?'识别服务未授权':'识别服务地址或语言已更改');
   this.reconcile();
   if(this.store.blockingPending().length)return this.rejectStart('请先处理上次未确认的语音段');
   const retained=this.rows().filter(row=>!['missing','discarded'].includes(row.state));
   if(retained.length>=MAX_RECORDINGS||retained.reduce((total,row)=>total+row.bytes,0)+MAX_PCM>MAX_PENDING_BYTES) {
    this.emit('failed',retained.some(row=>row.state==='failed')
     ?'录音暂时已满，请先处理失败的录音':'录音暂时已满，请稍后再录');return false;
   }
   const id=uuid(),token=uuid();
   this.db.reserve(this.store.document(),id,route.binding,token,!!onFinal);
   const capture:Capture={id,token,route,reader:null,stream:null,timer:null,reason:null,start:Promise.resolve(),
    stop:null,limit:null,format:'plain',startedAt:null,stopping:false,gate,connectedSocket,onFinal};
   this.capture=capture;
   this.latestCaptureId=id;
   if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id,attempt:token,event:'capture-requested'}));
   this.emit('starting','启动麦克风…');
   capture.start=this.start(capture).catch(error=>{
    capture.reason=captureReason(error);
    if(!capture.stopping)void this.end(capture,'interrupt');
   });
   return true;
  }catch{this.emit('failed','无法创建可靠语音段，请检查本地存储');return false}
 }

 private async start(capture:Capture) {
  function checkReceiver(){
   capture.receiverBlock=capture.gate?.check();
   if(capture.receiverBlock)throw Error('receiver-capture-blocked');
  }
  await this.feedback?.holdCapture();
  if(capture.stopping)return;
  checkReceiver();
  if(!await this.pcm.checkSpace())throw Error('low-storage');
  if(capture.stopping)return;
  checkReceiver();
  await this.pcm.start(capture.id,()=>capture.stream?.pump(),cause=>{
   if(this.capture!==capture||capture.stopping)return;
   capture.reason=captureReason(Error(cause));
   void this.end(capture,'interrupt');
  });
  capture.startedAt=performance.now();
  if(capture.stopping)return;
  capture.limit=setTimeout(()=>{
   // A time limit isn't a release. Keep the audio for explicit recovery only.
   void this.end(capture,'interrupt');
  },RECORD_MAX);
  checkReceiver();
  this.cue('start',capture.id,'captureStarted','CAPTURE_CONFIRMED');
  const settings=this.store.settings();
  if(!capture.reason&&routeFor(settings)?.binding===capture.route.binding) {
   const stopOnConnectionFailure=()=>{
    if(this.capture===capture&&!capture.stopping)void this.end(capture,'save');
   };
   try {
    capture.reader=this.pcm.openLive(capture.id);
    let partialAccepted=false;
    this.connect(capture,snapshot=>{
     if(this.capture!==capture||capture.stopping||this.stopped)return;
     this.emit('recording','录音中',snapshot.text);
     if(__DEV__&&!partialAccepted){
      partialAccepted=true;
      console.info('[voice-recovery]',JSON.stringify({id:capture.id,attempt:capture.token,event:'partial-ui-accepted',revision:snapshot.revision}));
     }
    },stopOnConnectionFailure);
   }catch(error){
    capture.reason=failure(error);
    this.stopStream(capture);
    stopOnConnectionFailure();
    return;
   }
  }else capture.reason??=this.routeReason(settings,capture.route.binding);
  this.emit('recording','录音中');
 }

 private connect(attempt:Attempt,preview:(snapshot:{text:string;revision:number})=>void,onConnectionFailure?:()=>void) {
  let sawPartial=false;
  let connected=false;
  if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id:attempt.id,attempt:attempt.token,event:'attempt-started'}));
  attempt.stream=streamAsr(attempt.route.endpoint,attempt.token,(size,flush)=>attempt.reader?.frame(size,flush)??null,
   snapshot=>{
    if(__DEV__&&!sawPartial){
     sawPartial=true;
     console.info('[voice-recovery]',JSON.stringify({id:attempt.id,attempt:attempt.token,event:'first-partial'}));
    }
    preview(snapshot);
   },error=>{
    attempt.reason??=failure(error);
    if(!connected)onConnectionFailure?.();
    else if(this.capture===attempt&&!this.capture.stopping){
     // The live attempt is over. Keep recording locally until release so a retry has the full utterance.
     this.emit('recording',xfyunDirectRevision(attempt.route.endpoint)?'讯飞识别中断，仍在本机录音':'流式识别中断，仍在本机录音');
    }
   },true,__DEV__?samples=>{
    console.info('[voice-recovery]',JSON.stringify({id:attempt.id,attempt:attempt.token,event:'stop-sent',samples}));
   }:undefined,()=>{
    connected=true;
    if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id:attempt.id,attempt:attempt.token,event:'socket-open'}));
   },attempt.connectedSocket,gatewayFor(attempt.route.endpoint)?.id==='04');
  attempt.connectedSocket=undefined;
 }

 setFormat(format:Format){if(this.capture&&!this.capture.stopping&&format!=='cancel')this.capture.format=format}

 finish(format:Format) {
  const capture=this.capture;
  if(!capture)return Promise.resolve();
  if(!capture.stopping&&format!=='cancel')capture.format=format;
  return this.end(capture,format==='cancel'?'discard':'save');
 }

 cancel(){const capture=this.capture;return capture?this.end(capture,'discard'):Promise.resolve()}
 cancelWaiting(){
  const id=this.latestCaptureId;
  if(!id||this.capture)return;
  const state=this.db.row(id)?.state;
  if(state!=='recognizing'&&state!=='ready')return;
  this.discardRecording(id);
  this.cue('cancelled',id,'cancelled');
  this.emit('cancelled','已取消本段');
 }
 suspendCapture(){
  const capture=this.capture;
  if(capture)capture.reason??='interrupted';
  let interrupted=false;
  for(const row of this.rows()){
   const id=row.operation_id;
   if(capture?.id===id||(row.state!=='recognizing'&&row.state!=='ready')||this.store.journal.operation(id)?.status!=='PENDING')continue;
   if(this.stopped&&row.state==='ready'&&row.computer_intent!==1)continue;
   this.db.fail(id,this.stopped?'restarted':'interrupted');
   const attempt=this.attempts.get(id);
   if(attempt){this.attempts.delete(id);this.stopStream(attempt);}
   this.directFinals.delete(id);interrupted=true;
   if(!this.stopped)this.reportFailure(id,'interrupted',row.bytes>0);
  }
  if(interrupted&&!this.stopped){this.reconcile();this.refresh();}
  return capture?this.end(capture,'interrupt'):Promise.resolve();
 }

 private end(capture:Capture,mode:Mode) {
  if(capture.stop)return capture.stop;
  // A Stop can reach JS before the timer callback even after the capture limit.
  if(mode==='save'&&capture.startedAt!==null&&performance.now()-capture.startedAt>=RECORD_MAX)mode='interrupt';
  capture.stopping=true;
  if(capture.limit!==null)clearTimeout(capture.limit);
  if(mode==='discard')this.stopStream(capture);
  this.emit('finalizing',mode==='discard'?'取消中…':'正在保存录音…');
  try{this.db.freezeFormat(capture.id,capture.format)}catch{capture.reason??='low-storage'}
  capture.stop=this.seal(capture,mode);
  return capture.stop;
 }

 private async seal(capture:Capture,mode:Mode) {
  const deadline=performance.now()+FINAL_WAIT;
  let audio:PcmRecording|null=null;
  try {
   await capture.start;
   if(capture.startedAt!==null){
    try{audio=await this.pcm.stop(capture.id)}catch(error){capture.reason=captureReason(error)}
    if(!audio&&mode!=='discard')audio=await this.pcm.inspect(capture.id);
   }
   // Sealed PCM includes the native buffer drain and covers time outside the JS clock check.
   if(mode==='save'&&audio&&audio.bytes>RECORD_MAX_BYTES)mode='interrupt';
   if(capture.receiverBlock){
    this.db.discard(capture.id);
    this.emit('idle','');
    if(!this.stopped)capture.gate?.blocked(capture.receiverBlock);
   }else if(mode==='discard'){
    this.db.discard(capture.id);
    this.cue('cancelled',capture.id,'cancelled');
    this.emit('cancelled','已取消本段');
   }else if(!valid(audio)){
    const reason=capture.reason??(mode==='interrupt'?'interrupted':'no-audio');
    this.db.missing(capture.id,reason);
    this.reportFailure(capture.id,reason,false);
   }else{
    if(mode==='interrupt'||!audio.complete)capture.reason??=captureReason(Error(audio.cause??'interrupted'));
    const settings=this.store.settings();
    if(routeFor(settings)?.binding!==capture.route.binding)capture.reason??=this.routeReason(settings,capture.route.binding);
    if(!capture.stream)capture.reason??='interrupted';
    if(mode==='interrupt'||!audio.complete)audio={...audio,complete:false};
    this.db.seal(capture.id,audio,capture.format,capture.reason?'failed':'recognizing',capture.reason);
    if(capture.reason){
     this.reportFailure(capture.id,capture.reason,true);
     if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id:capture.id,attempt:capture.token,event:'attempt-failed',reason:capture.reason}));
    }else{
     this.cue('stop',capture.id,'captureStopped','CAPTURE_CONFIRMED');
     this.attempts.set(capture.id,capture);
     this.emit('idle','正在识别，可继续录音');
     this.track(this.finalize(capture,audio,deadline));
    }
   }
  }catch{
   if(mode==='discard'){
    this.unsavedCancels.add(capture.id);
    this.clean(capture.id,false);
   }
   this.cue('failed',capture.id,'captureSaveFailed');
   this.emit('failed','无法确认录音是否已保存在本机');
  }finally{
   if(!this.attempts.has(capture.id)){
    this.directFinals.delete(capture.id);
    this.stopStream(capture);
   }
   this.feedback?.releaseCapture();
   this.capture=null;
   if(!this.stopped){this.reconcile();this.refresh()}
  }
 }

 retryRecording(id:string,_settings:Settings) {
  const startedAt=performance.now();
  if(this.stopped||this.readiness!=='ready'||this.attempts.has(id))return;
  const row=this.db.row(id);
  if(!row||row.state!=='failed')return;
  const settings=this.store.settings(),route=routeFor(settings);
  if(!route||route.binding!==row.route_binding){
   this.db.fail(id,this.routeReason(settings,row.route_binding));this.refresh();return;
  }
  this.reconcile();
  const token=uuid(),operationId=uuid();
  if(!this.db.retry(row,operationId,token,this.store.document())){this.refresh();return}
  const attempt:Attempt={id:operationId,token,route,reader:null,stream:null,timer:null,reason:null};
  this.attempts.set(operationId,attempt);
  this.refresh();
  // The direct vendor session consumes saved PCM at speech speed.
  const replayMs=xfyunDirectRevision(route.endpoint)?5000+Math.min(RECORD_MAX,row.bytes/32):0;
  this.track(this.replay(attempt,row,startedAt+FINAL_WAIT+replayMs));
 }

 private track(promise:Promise<void>) {
  this.replayTasks.add(promise);
  void promise.catch(()=>{}).finally(()=>this.replayTasks.delete(promise));
 }

 // Inspecting a retry and waiting for its final share one monotonic deadline.
 private async beforeDeadline<T>(attempt:Attempt,deadline:number,work:()=>Promise<T>) {
  const remaining=deadline-performance.now();
  if(remaining<=0)throw Error('final-deadline');
  const timeout=new Promise<never>((_,reject)=>{
   attempt.timer=setTimeout(()=>reject(Error('final-deadline')),Math.ceil(remaining));
  });
  try{
   const value=await Promise.race([work(),timeout]);
   if(performance.now()>=deadline)throw Error('final-deadline');
   return value;
  }finally{
   if(attempt.timer!==null){clearTimeout(attempt.timer);attempt.timer=null}
  }
 }

 private async replay(attempt:Attempt,row:RecordingRow,deadline:number) {
  try {
   const audio=await this.beforeDeadline(attempt,deadline,()=>this.pcm.inspect(row.audio_id));
   if(!this.checkAttempt(attempt))return;
   if(!valid(audio)||audio.bytes!==row.bytes||audio.hash!==row.audio_hash){
    this.db.missing(attempt.id,'no-audio');return;
   }
   attempt.reader=this.pcm.read(audio);
   this.connect(attempt,()=>{});
   await this.finalize(attempt,audio,deadline);
  }catch(error){if(this.checkAttempt(attempt))this.db.fail(attempt.id,failure(error),attempt.token)}
  finally{this.finishAttempt(attempt)}
 }

 private checkAttempt(attempt:Attempt) {
  const op=this.store.journal.operation(attempt.id);
  if(this.stopped||this.attempts.get(attempt.id)!==attempt||op?.status!=='PENDING'||
   this.db.row(attempt.id)?.attempt_id!==attempt.token)return false;
  const settings=this.store.settings();
  if(routeFor(settings)?.binding===attempt.route.binding)return true;
  // Settings can change before authorizationChanged runs. Settle the row before dropping the attempt.
  this.db.fail(attempt.id,this.routeReason(settings,attempt.route.binding),attempt.token);
  return false;
 }

 private async finalize(attempt:Attempt, audio:PcmRecording,deadline:number) {
  try {
   const stream=attempt.stream;
   if(!stream||!this.checkAttempt(attempt))return;
   const final=await this.beforeDeadline(attempt,deadline,()=>{
    stream.end(audio.bytes);
    return stream.result;
   });
   const readyAt=performance.now();
   if(!this.checkAttempt(attempt))return;
   if(readyAt>=deadline)throw Error('final-deadline');
   if(final.framesSent*2!==audio.bytes)throw Error('final-capture-mismatch');
   if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id:attempt.id,attempt:attempt.token,event:'final-accepted',samples:final.framesSent}));
   if(!hasDictationText(final.text)){
    this.db.fail(attempt.id,'no-speech',attempt.token);
    this.reportFailure(attempt.id,'no-speech',true);
    if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id:attempt.id,attempt:attempt.token,event:'attempt-failed',reason:'no-speech'}));
   }else if(this.db.ready(attempt.id,attempt.token,final.text,final.revision)&&attempt.onFinal){
    this.directFinals.set(attempt.id,{token:attempt.token,onFinal:attempt.onFinal,readyAt});
   }
  }catch(error){
   if(this.checkAttempt(attempt)){
    const reason=attempt.reason??failure(error);
    this.db.fail(attempt.id,reason,attempt.token);
    this.reportFailure(attempt.id,reason,true);
    if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id:attempt.id,attempt:attempt.token,event:'attempt-failed',reason}));
   }
  }finally{this.finishAttempt(attempt)}
 }

 private stopStream(attempt:Attempt) {
  if(attempt.timer!==null){clearTimeout(attempt.timer);attempt.timer=null}
  try{attempt.connectedSocket?.close()}catch{}
  attempt.connectedSocket=undefined;
  attempt.stream?.cancel();attempt.stream=null;
  try{attempt.reader?.close()}catch{}
  attempt.reader=null;
 }

 private finishAttempt(attempt:Attempt) {
  if(this.attempts.get(attempt.id)!==attempt)return;
  this.attempts.delete(attempt.id);
  this.stopStream(attempt);
  if(this.db.row(attempt.id)?.state!=='ready')this.directFinals.delete(attempt.id);
  if(this.stopped)return;
  this.reconcile();this.refresh();
 }

 authorizationChanged(settings:Settings) {
  if(this.stopped)return;
  const route=routeFor(settings);
  const capture=this.capture;
  if(capture&&route?.binding!==capture.route.binding){
   capture.reason=this.routeReason(settings,capture.route.binding);this.stopStream(capture);
  }
  for(const attempt of this.attempts.values())if(route?.binding!==attempt.route.binding){
   this.db.fail(attempt.id,this.routeReason(settings,attempt.route.binding),attempt.token);
   this.directFinals.delete(attempt.id);
   this.attempts.delete(attempt.id);this.stopStream(attempt);
  }
  if(this.readiness==='ready')this.reconcile();
  this.refresh();
 }

 private routeReason(saved:Settings,binding:string):'authorization'|'route-changed' {
  const settings=captureSettings(saved,false);
  if(!settings.endpoint)return 'authorization';
  try {
   const route=resolveAsrRoute(settings.endpoint);
   if(hash(JSON.stringify([asrRecipient(route.endpoint),settings.lang]))!==binding)return 'route-changed';
  }catch{}
  return 'authorization';
 }

 discardRecording(id:string) {
  if(this.stopped||this.capture?.id===id)return;
  const row=this.db.row(id);
  if(!row||this.store.journal.operation(id)?.status==='COMMITTED')return;
  this.db.discard(id);
  this.directFinals.delete(id);
  const attempt=this.attempts.get(id);
  if(attempt){this.attempts.delete(id);this.stopStream(attempt)}
  this.reconcile();this.refresh();
 }

 wake(){if(this.readiness==='ready'&&!this.stopped){this.reconcile();this.refresh()}}

 private clean(id:string,forget:boolean,audioId=id) {
  if(this.removals.has(id))return;
  const removal=this.pcm.remove(audioId).then(()=>{if(forget&&!this.stopped)this.db.forget(id)}).catch(()=>{});
  this.removals.set(id,removal);
  void removal.finally(()=>this.removals.delete(id));
 }

 private reconcile() {
  const now=Date.now();
  for(const row of this.rows()){
   const id=row.operation_id;
   if(this.capture?.id===id)continue;
   const op=this.store.journal.operation(id);
   if(op?.status==='COMMITTED'){
    this.directFinals.delete(id);
    if(this.db.verifiedCommit(op))this.clean(id,true,row.audio_id);
    continue;
   }
   if(row.state==='discarded'||row.state==='missing'){
    this.directFinals.delete(id);
    this.clean(id,row.state==='discarded'&&op?.status!=='PENDING',row.audio_id);continue;
   }
   if(row.expires_at<=now){
    this.directFinals.delete(id);
    this.db.missing(id,'expired');
    const attempt=this.attempts.get(id);
    if(attempt){this.attempts.delete(id);this.stopStream(attempt)}
    this.clean(id,false,row.audio_id);
   }else if(row.state==='recording'&&!this.restoringCaptures.has(id)){
    this.restoringCaptures.add(id);
    this.track(this.restoreUnsealed(row,now));
   }
  }
  for(const attempt of this.attempts.values())if(this.store.journal.operation(attempt.id)?.status!=='PENDING'){
   this.directFinals.delete(attempt.id);
   this.attempts.delete(attempt.id);this.stopStream(attempt);
  }
  this.flush();
  for(const row of this.db.cleared(this.store.document())){
   this.directFinals.delete(row.operation_id);
   this.clean(row.operation_id,true,row.audio_id);
  }
 }

 private flush() {
  for(;;){
   const document=this.store.document(),op=this.store.pending()[0];
   if(!op)return;
   const row=this.db.row(op.id);
   if(!row)return;
   if(row.state==='discarded'||row.state==='missing'||row.state==='failed'){
    this.store.journal.skip(reservation(op));
    if(row.state==='discarded')this.clean(op.id,true,row.audio_id);
    continue;
   }
   if(row.state!=='ready')return;
   const pending=this.directFinals.get(op.id);
   const directFinal=pending?.token===row.attempt_id?pending:undefined;
   this.directFinals.delete(op.id);
   // A cold start cannot recover the original live delivery callback. Retain audio for an explicit recovery.
   if(row.computer_intent===1&&!directFinal&&row.audio_id===op.id){
    this.db.fail(op.id,'restarted');continue;
   }
   if(!this.db.canAdvanceRevision(row,document)){
    this.db.fail(op.id,'document-changed');this.reportFailure(op.id,'document-changed',true);continue;
   }
   const candidate=this.db.candidate(row,op);
   try {
    this.store.journal.append(candidate);
    if(!this.db.verifiedCommit(op,candidate))throw Error('local-commit-unconfirmed');
   }catch{this.db.fail(op.id,'write-failed');this.reportFailure(op.id,'write-failed',true);continue}
   if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id:op.id,event:'commit-readback'}));
   if(!directFinal)this.cue('local',op.id,'localCommitted','LOCAL_COMMITTED');
   // Only the current take owns the caption. A replay or a cold-start commit
   // may save text, but must not put an old recording back on the home screen.
   if(!this.capture&&this.attempts.size===0)this.emit('committed',directFinal?'正在向电脑发送…':'已保存到本地文稿',
    op.id===this.latestCaptureId?candidate.text:'');
   directFinal?.onFinal({id:op.id,payload:formatFocusedFinal(candidate.formatIntent,candidate.text),rawText:candidate.text,identity:{
    attemptId:directFinal.token,documentId:op.doc_id,documentGeneration:op.generation,
    documentVersion:row.document_revision,sequence:op.seq,formatIntent:candidate.formatIntent,
   }},directFinal.readyAt);
   if(__DEV__)console.info('[voice-recovery]',JSON.stringify({id:op.id,event:'completion-requested'}));
   this.clean(op.id,true,row.audio_id);
  }
 }

 private async restoreUnsealed(row:RecordingRow,now:number) {
  const id=row.operation_id;
  try{
   const cancelled=this.unsavedCancels.has(id);
   const audio=await (cancelled?null:this.pcm.inspect(row.audio_id));
   if(this.stopped||this.db.row(id)?.state!=='recording'||this.store.journal.operation(id)?.status!=='PENDING')return;
   if(cancelled){this.db.discard(id);this.unsavedCancels.delete(id)}
   else this.persistUnsealed(row,audio,now);
   this.reconcile();this.refresh();
  }finally{this.restoringCaptures.delete(id)}
 }

 private persistUnsealed(row:RecordingRow,audio:PcmRecording|null,now:number) {
  const id=row.operation_id;
  if(valid(audio))this.db.seal(id,audio,row.format_intent,'failed',audio.complete?'restarted':'interrupted',Math.min(now,row.expires_at-AUDIO_TTL));
  else this.db.missing(id,'interrupted');
 }

 private async restore() {
  const document=this.store.document(),rows=this.db.rows(document),now=Date.now();
  const retained=new Set(rows.filter(row=>row.state!=='missing'&&row.state!=='discarded').map(row=>row.audio_id));
  for(const id of await this.pcm.ids()){
   if(!retained.has(id))this.clean(id,false);
  }
  for(const row of rows){
   const id=row.operation_id,op=this.store.journal.operation(id);
   if(row.state==='discarded'||row.state==='missing')continue;
   if(op?.status!=='PENDING'&&!(op?.status==='SKIPPED'&&row.state==='failed'))continue;
   if(row.expires_at<=now){this.db.missing(id,'expired');continue}
   const audio=await this.pcm.inspect(row.audio_id);
   if(row.state==='recording'){this.persistUnsealed(row,audio,now);continue}
   if(!valid(audio)||row.bytes&&(row.bytes!==audio.bytes||row.audio_hash!==audio.hash)){
    this.db.missing(id,'no-audio');continue;
   }
   if(row.state==='recognizing')this.db.fail(id,'restarted',row.attempt_id??undefined);
  }
  if(!this.stopped)this.reconcile();
 }

 private refresh() {
  if(this.stopped)return;
  if(this.expiry!==null){clearTimeout(this.expiry);this.expiry=null}
  const next=this.rows().filter(row=>['recording','recognizing','failed','ready'].includes(row.state)).reduce((next,row)=>Math.min(next,row.expires_at),Infinity);
  if(Number.isFinite(next)&&next>Date.now())this.expiry=setTimeout(()=>this.wake(),Math.max(1,next-Date.now()));
  this.changed();
 }

 async dispose() {
  this.stopped=true;
  this.directFinals.clear();
  if(this.expiry!==null)clearTimeout(this.expiry);
  await this.suspendCapture();
  for(const attempt of this.attempts.values())this.stopStream(attempt);
  this.attempts.clear();
  await this.initial;
  await Promise.allSettled([...this.replayTasks,...this.removals.values()]);
 }
}
