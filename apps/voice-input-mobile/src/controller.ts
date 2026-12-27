import {xfyunFailureMessage,type PreparedAsrSocket} from './xfyunSocket';
import { FORMATS, CaptureLease, SegmentLifecycle, hash, uuid, reservation, renderAppend, formatFocusedFinal, type FinalCandidate, type Identity, type Format, type Lease, type Segment, type OpRow } from './core';
import { Platform } from 'react-native';
import { resolveAsrRoute } from './asr';
import { BATCH_ASR_UNSUPPORTED, gatewayFor, LIVE_ASR_REQUIRED, type AsrRoute } from './asrRoute';
import { streamVoiceAsr as streamAsr } from './onlineAsr';
import { hasDictationText } from './dictationText';
import type { Store, Settings } from './storage';
import type { VoiceCapture } from './capture';
import {feedbackEvent,type FeedbackHooks,type FeedbackKind,type FeedbackEvidence} from './feedbackEvents';
import { makeContext,prepareReview,type Plan,type SegmentContext } from './refinement/segmentStore';
import type {CandidateTiming,CandidateTrial} from './refinement/candidateTrial';
import type {FocusedVoiceFinal} from './refinement/automaticRefinement';
export type VoicePhase='idle'|'starting'|'recording'|'finalizing'|'preview'|'saved'|'committed'|'cancelled'|'failed';
export type VoiceView={phase:VoicePhase;text:string;message:string};
export const NO_MICROPHONE='未检测到麦克风。连接设备后在设置中重试。';
export type VoicePreview=(segment:{id:string;payload:string})=>void;
export type VoiceFinal=(segment:FocusedVoiceFinal,readyAt?:number)=>void;
export type CaptureGate={check:()=>string|undefined;blocked:(reason:string)=>void};
type LocalCapture={row:OpRow;identity:Identity;plan:Plan;documentVersion:number;trial:CandidateTrial|null;preview?:never};
type PreviewCapture={identity:Identity;preview:VoicePreview;invocation:boolean};
type Context=(LocalCapture|PreviewCapture)&{
 seg:Segment;config:Settings;route:Extract<AsrRoute,{kind:'stream'}>|{kind:'offline'};cancelled:boolean;
 start:Promise<void>;finish:Promise<void>|null;abort:AbortController;
 releasedAt:number|null;recordTimer:ReturnType<typeof setTimeout>|null;
 stream:ReturnType<typeof streamAsr>|null;startedAt:number|null;firstPreviewAt:number|null;
 failure:string|null;interrupted:boolean;
 onFinal?:VoiceFinal;
 connectedSocket?:PreparedAsrSocket;
 gate?:CaptureGate;receiverBlock?:string;
 format:Exclude<Format,'cancel'>;
};
const FINAL_WAIT=8000;
const RECORD_MAX=60000;
const TRIAL_WAIT=5000;
export type TrialMeasurement={id:string;sequence:number;confirmedAt:number;readyAt:number;outcome:string;error:string|null;calls:number;timing:CandidateTiming|null};
export class LocalVoiceController {
 private active:Context|null=null;
 private lease:Lease;
 private disposed=false;
 private session=uuid();
 private count=0;
 private trial:CandidateTrial|null=null;
 private repairs=new Map<string,AbortController>();
 constructor(private store:Store,private driver:VoiceCapture,private update:(v:VoiceView)=>void,private changed:()=>void,private measure?:(value:TrialMeasurement)=>void,private feedback?:FeedbackHooks){
  this.lease=new CaptureLease(driver,{owner:null});
 }
 private emit(phase:VoicePhase,message:string,text=''){
  if(this.disposed)return;
  const id=this.active?.identity.segmentId??null;
  if(phase==='failed')this.signal('failed',id,[NO_MICROPHONE,'请先在设置中授权麦克风','无法启动麦克风，请检查权限后重说'].includes(message)?'captureFailed':['识别超时，请重说','录音超时，未保存本段'].includes(message)?'timeout':message==='未识别到内容，可重说'?'asrEmpty':['无法创建可靠语音段，请检查本地存储','本段未能写入文稿'].includes(message)?'localSaveFailed':'failed');
  else if(phase==='committed'&&!this.active?.onFinal)this.signal('local',id,'localCommitted','LOCAL_COMMITTED');
  else if(phase==='saved'||phase==='preview')this.signal('pending',id,phase==='preview'?'receiverPreview':'rawSaved');
  else if(phase==='cancelled')this.signal('cancelled',id,'cancelled');
  this.update({phase,message,text});
 }
 private signal(kind:FeedbackKind,id:string|null,stage:string,evidence:FeedbackEvidence='OBSERVED'){
  if(!this.disposed)try{
   this.feedback?.emit({...feedbackEvent(kind,id,stage,evidence),expiresOnCapture:kind==='failed'});
  }catch{/* Feedback cannot change business results. */}
 }
 private event(c:Context,type:string,fields:Record<string,unknown>={}){
  return c.seg.dispatch({type,identity:c.identity,now:performance.now(),...fields});
 }
 get busy(){return !!this.active}
 setTrial(trial:CandidateTrial|null){
  this.trial=trial;
  if(!trial)for(const repair of this.repairs.values())repair.abort();
 }
 isRefining(id:string){return this.repairs.has(id)}
 cancelRefinement(id:string){this.repairs.get(id)?.abort()}

 private identify(documentId:string,documentGeneration:number,sequence:number,configVersion:string):Identity{
  const generation=++this.count;
  const frozen={sessionId:this.session,segmentId:uuid(),attemptId:uuid(),generation,connectionGeneration:generation,captureLeaseId:this.lease.sequence+1,documentId,documentGeneration,sequence,configVersion};
  return {...frozen,identityHash:hash(JSON.stringify(frozen))};
 }

 private reserve(settings:Settings,trial:CandidateTrial|null):LocalCapture{
  const d=this.store.document();
  const plan=this.store.captureRefinement(settings,Boolean(trial));
  const configVersion=(settings.offlineMandarin?'offline-sensevoice-20240717:':'stream-pcm-refinement-v1:')+plan.binding;
  const identity=this.identify(d.id,d.generation,d.next_seq,configVersion);
  const row=this.store.journal.reserve(d.id,identity.segmentId,identity.identityHash);
  if(row.seq!==identity.sequence||row.generation!==identity.documentGeneration)throw Error('reservation-race');
  return {row,identity,plan,documentVersion:d.revision,trial};
 }

 submitTrialFixture(text:string,format:Exclude<Format,'cancel'>){
  if(!this.measure||!this.trial||this.active||this.disposed||!text.trim()||text.length>12000||this.store.blockingPending().length)return;
  const confirmedAt=performance.now();
  const item=this.reserve(this.store.settings(),this.trial);
  this.saveTrial(item,{...reservation(item.row),text,formatIntent:format,finalRevision:1},confirmedAt);
  this.changed();
 }

 private saveTrial(item:LocalCapture,candidate:FinalCandidate,confirmedAt:number){
  const context=makeContext(item.identity,item.documentVersion,candidate.formatIntent,item.plan);
  const snapshot=this.store.saveTrialFinal(candidate,context);
  const id=item.row.id,api=this.trial===item.trial?item.trial:null,abort=new AbortController();
  this.repairs.set(id,abort);
  void (async()=>{
   let timing:CandidateTiming|null=null;
   let outcome='raw-only',error:string|null=null,calls=0;
   try{
    const remainingMs=()=>TRIAL_WAIT-(performance.now()-confirmedAt);
    const decide=api?async (input:Parameters<CandidateTrial['choose']>[0],signal:AbortSignal)=>{
     const {choice,...rest}=await api.choose(input,signal);
     timing=rest;
     return choice;
    }:undefined;
    let prepared=await prepareReview(context,candidate.text,item.plan,renderAppend,{decide,remainingMs,signal:abort.signal}).catch(cause=>{
     if(!abort.signal.aborted)throw cause;
     return null;
    });
    if(this.disposed)return;
    if(abort.signal.aborted||remainingMs()<=0&&(prepared?.review.status==='suggestion-ready'||prepared?.review.status==='model-kept')){
     error=abort.signal.aborted?'cancelled':'timeout';
     calls=prepared?.review.modelCalls??0;
     prepared=await prepareReview(context,candidate.text,item.plan,renderAppend);
    }
    if(this.disposed)return;
    if(prepared){
     this.store.refinement.attachReview(id,snapshot.rawHash,prepared);
     outcome=prepared.review.status;
     error??=prepared.review.error;
     calls=Math.max(calls,prepared.review.modelCalls);
    }
   }catch{outcome='raw-only';error='review-unavailable'}
   finally{
    this.repairs.delete(id);
    if(!this.disposed){
     try{if(this.store.journal.operation(id)?.status==='PENDING'&&!abort.signal.aborted)this.signal(error?'failed':'pending',id,error?'refinementFailed':'refinementReview')}catch{}
     this.measure?.({id,sequence:item.row.seq,confirmedAt,readyAt:performance.now(),outcome,error,calls,timing});
     this.changed();
    }
   }
  })();
 }

 private discard(c:Context){
  if(c.preview)return;
  if(c.trial)this.store.discardCapture(c.row.id);
  else this.store.discardHead(c.row.id);
 }
 begin(settings:Settings,preview?:VoicePreview,invocation=false,onFinal?:VoiceFinal,gate?:CaptureGate,connectedSocket?:PreparedAsrSocket):boolean{
  if(this.disposed||this.active)return false;
  if(this.lease.state.resourceState==='QUARANTINED'){this.emit('failed','录音资源未确认释放，请重启应用');return false}
  const offline=settings.offlineMandarin===true;
  if(offline&&(settings.endpoint||settings.authorized||settings.lang!=='zh'||connectedSocket||
    (!gate&&(preview||invocation||onFinal||!(settings.localInputUnpaired||settings.localInputPairingEpoch)))||
    (gate&&!preview&&!onFinal)))return false;
  let route:AsrRoute|{kind:'offline'};
  try{route=offline?{kind:'offline'}:resolveAsrRoute(settings.endpoint)}catch{this.emit('failed',LIVE_ASR_REQUIRED);return false}
  if(route.kind==='http'){this.emit('failed',BATCH_ASR_UNSUPPORTED);return false}
  if(!offline&&!settings.authorized){this.emit('failed','请先在设置中配置并授权实际识别服务');return false}
  if(route.kind==='stream'&&settings.lang!=='zh'){this.emit('failed','当前流式服务使用中文识别，请在设置中选择中文');return false}
  try{
   if((this.trial?this.store.blockingPending():this.store.pending()).length){this.emit('failed','请先处理上次未确认的语音段');return false}
   const trial=onFinal||offline?null:this.trial;
   const item=preview&&(invocation||!trial)
    ?{identity:this.identify('receiver-preview',1,1,offline?'receiver-offline-v1':'receiver-stream-v1'),preview,invocation}
    :this.reserve(settings,trial);
   const c:Context={...item,seg:new SegmentLifecycle(item.identity,{hardWaitMs:FINAL_WAIT,structuredFormats:FORMATS,allowVerifiedSilenceUndo:false}),config:{...settings},route,cancelled:false,start:Promise.resolve(),finish:null,abort:new AbortController(),releasedAt:null,recordTimer:null,stream:null,startedAt:null,firstPreviewAt:null,failure:null,interrupted:false,format:'plain',onFinal,gate};
   c.connectedSocket=connectedSocket;
   this.active=c;
   this.emit('starting','启动麦克风…');
   c.start=this.startCapture(c);
   void c.start.catch(error=>{
    if(this.active===c&&!c.finish){
     if(c.startedAt===null&&error instanceof Error&&error.name==='NotFoundError')c.failure=NO_MICROPHONE;
     c.failure??=c.startedAt===null?'无法启动麦克风，请检查权限后重说':'流式识别连接已中断，请重说';
     void this.finishCapture('cancel');
    }
   });
   return true;
  }catch{this.emit('failed','无法创建可靠语音段，请检查本地存储');this.changed();return false}
 }

 private async startCapture(c:Context){
  const receiverBlocked=()=>{
   c.receiverBlock=c.gate?.check();
   if(!c.receiverBlock)return false;
   void this.finishCapture('cancel');
   return true;
  };
  if(this.feedback)await this.feedback.holdCapture();
  if(c.cancelled||this.active!==c)return;
  if(receiverBlocked())return;
  const permitted=await this.driver.prepare(c.abort.signal);
  if(c.cancelled||this.active!==c)return;
  if(receiverBlocked())return;
  if(!permitted){
   c.failure='请先在设置中授权麦克风';
   throw Error('microphone-permission-required');
  }
  this.driver.configure(c.route.kind==='stream'?()=>c.stream?.pump():null,()=>{
   if(this.active===c&&!c.cancelled)void this.cancel();
  },c.route.kind==='offline'?text=>{
   if(this.active!==c||c.startedAt===null||c.cancelled||c.releasedAt!==null)return;
   c.firstPreviewAt??=performance.now();
   this.emit('recording','录音中',text);
  }:undefined);
  await this.lease.start();
  if(c.cancelled||this.active!==c)return;
  if(receiverBlocked())return;
  c.startedAt=performance.now();
  this.event(c,'captureStarted');
  this.signal('start',c.identity.segmentId,'captureStarted','CAPTURE_CONFIRMED');
  if(c.route.kind==='stream'){
   c.stream=streamAsr(c.route.endpoint,c.identity.attemptId,(size,flush)=>this.driver.readPcmFrame(size,flush),snapshot=>{
    if(this.active!==c||c.cancelled||c.releasedAt!==null||this.driver.isQuiet?.())return;
    const first=c.firstPreviewAt===null;
    c.firstPreviewAt??=performance.now();
    this.emit('recording','录音中',snapshot.text);
    if(__DEV__&&first)console.info('[voice-asr]',JSON.stringify({id:c.identity.segmentId,attempt:c.identity.attemptId,event:'partial-ui-accepted',revision:snapshot.revision}));
   },error=>{
    if(this.active!==c||c.cancelled||c.releasedAt!==null||c.finish)return;
    c.failure=xfyunFailureMessage(error)??'流式识别连接已中断，请重说';
    void this.finishCapture('cancel');
   },Platform.OS==='android',__DEV__?samples=>{
    console.info('[voice-asr]',JSON.stringify({id:c.identity.segmentId,attempt:c.identity.attemptId,event:'stop-sent',samples}));
   }:undefined,undefined,c.connectedSocket,gatewayFor(c.route.endpoint)?.id==='04');
   c.connectedSocket=undefined;
  }
  c.recordTimer=setTimeout(()=>{
   if(this.active!==c)return;
   c.failure='录音超时，未保存本段';
   void this.finishCapture('cancel');
  },RECORD_MAX);
  this.emit('recording','录音中');
 }

 setFormat(format:Format){
  const c=this.active;
  if(c&&!c.cancelled&&c.releasedAt===null&&format!=='cancel')c.format=format;
 }

 finish(format:Format){
  return this.finishCapture(format);
 }

 private finishCapture(format:Format,interrupted=false):Promise<void>{
  const c=this.active;if(!c)return Promise.resolve();
  if(c.cancelled)return c.finish??Promise.resolve();
  // A delayed JS timer must not let an over-limit release become a send.
  if(format!=='cancel'&&c.startedAt!==null&&c.releasedAt===null&&performance.now()-c.startedAt>=RECORD_MAX){
   c.failure='录音超时，未保存本段';format='cancel';
  }
  if(format==='cancel'||c.startedAt===null){
   c.cancelled=true;c.interrupted=interrupted;c.abort.abort();c.stream?.cancel();this.event(c,'cancel');
   this.emit('finalizing','取消中…');
  }else if(c.releasedAt===null){
   c.releasedAt=performance.now();c.format=format;
   this.emit('finalizing','正在识别本段…');
  }
  if(c.finish)return c.finish;
  if(c.recordTimer!==null)clearTimeout(c.recordTimer);
  c.finish=this.complete(c);
  return c.finish;
 }

 private reportCancellation(c:Context){
  if(c.receiverBlock){this.emit('idle','');c.gate?.blocked(c.receiverBlock);}
  else if(c.failure)this.emit('failed',c.failure);
  else if(c.interrupted){this.signal('failed',c.identity.segmentId,'captureInterrupted');if(!this.disposed)this.update({phase:'cancelled',message:'录音已中断',text:''})}
  else this.emit('cancelled','已取消本段');
 }

 private async complete(c:Context){
  let timer:ReturnType<typeof setTimeout>|null=null;
  let onAbort:(()=>void)|undefined;
  let candidate:FinalCandidate|null=null;
  let commitContext:SegmentContext|null=null;
  try{
   // stop() requests early-stop synchronously, even during native acquisition.
   const [,uri]=await Promise.all([c.start,this.lease.stop()]);
   if(this.active!==c)throw Error('capture-owner-changed');
   if(c.cancelled||c.releasedAt===null)throw Error('cancelled');
   const stoppedAt=performance.now();
   if(this.lease.state.resourceState==='RELEASED'){this.signal('stop',c.identity.segmentId,'captureStopped','CAPTURE_CONFIRMED');this.feedback?.releaseCapture();}
   const deadline=stoppedAt+FINAL_WAIT;
   this.event(c,'release',{intent:c.format,now:stoppedAt});
   const bytes=this.driver.finalizedBytes;
   const stream=c.stream;
   const localFinalize=this.driver.recognizeBatch?.bind(this.driver);
   if(c.route.kind==='stream'&&!stream)throw Error('live-asr-not-started');
   if(c.route.kind==='offline'&&(!this.driver.batchFrames||!localFinalize))throw Error('offline-model-unavailable');
   const frames=stream?(bytes%2===0&&bytes<=16000*2*65?bytes/2:0):await this.driver.batchFrames!(uri);
   if(c.cancelled)throw Error('cancelled');
   if(c.route.kind==='offline'&&frames>16000*RECORD_MAX/1000){
    this.discard(c);this.emit('failed','录音超时，未保存本段');return;
   }
   if(frames<320||this.driver.isQuiet?.()){
    this.discard(c);this.emit('failed','未识别到内容，可重说');return;
   }
   const remaining=deadline-performance.now();
   if(remaining<=0)throw Error('final-deadline');
   this.event(c,'captureStopped',{complete:true,lastFrame:frames,frameCount:frames,speechEvidence:'unknown'});
   const timeout=new Promise<never>((_,reject)=>{
    timer=setTimeout(()=>{reject(Error('final-deadline'));c.abort.abort();c.stream?.cancel()},remaining);
   });
   const cancelled=new Promise<never>((_,reject)=>{
    onAbort=()=>reject(Error('cancelled'));
    if(c.abort.signal.aborted)onAbort();
    else c.abort.signal.addEventListener('abort',onAbort,{once:true});
   });
   stream?.end(bytes);
   const recognition=stream?stream.result:localFinalize!(c.config,uri,c.abort.signal).then(text=>({text,revision:1,framesSent:frames}));
   const final=await Promise.race([recognition,timeout,cancelled]);
   if(c.cancelled||this.active!==c)throw Error('cancelled');
   const receivedAt=performance.now();
   if(receivedAt>=deadline)throw Error('final-deadline');
   if(final.framesSent!==frames)throw Error('final-capture-mismatch');
   if(timer!==null){clearTimeout(timer);timer=null}
   const raw=final.text;
   const speechEvidence=hasDictationText(raw);
   // The server processes the ordered stream before returning its terminal
   // marker. The preceding partials have no corresponding coverage proof.
   this.event(c,'snapshot',{now:receivedAt,revision:final.revision,throughFrame:frames,text:raw,kind:'utteranceFinal',fullSnapshot:true,speechEvidence});
   if(__DEV__&&c.stream&&c.startedAt!==null){
    console.info('[voice-asr]',JSON.stringify({firstPreviewMs:c.firstPreviewAt===null?null:Math.round(c.firstPreviewAt-c.startedAt),releaseToFinalMs:Math.round(receivedAt-c.releasedAt),frames,revision:final.revision}));
   }
   if(!speechEvidence){
    this.discard(c);this.emit('failed','未识别到内容，可重说');return;
   }
   if(c.seg.state!=='READY')throw Error('final-not-ready');
   candidate=c.seg.candidate();
   if(!candidate)throw Error('missing-final-candidate');
   if(c.preview){
    const formatted=renderAppend('',candidate.formatIntent,candidate.text);
    // A focused field receives the selected format at its caret. A single-line field rejects an added newline.
    const payload=!c.invocation&&!formatted.endsWith('\n')?formatted+'\n':formatted;
    c.preview({id:c.identity.segmentId,payload});
    this.emit('preview','请核对本段后发送',raw);
   }else if(c.trial){
    this.saveTrial(c,candidate,receivedAt);
    this.emit('saved','原始转写已保存',raw);
   }else{
    commitContext=makeContext(c.identity,c.documentVersion,candidate.formatIntent,c.plan);
    this.store.commitOriginal(candidate,commitContext);
    if(this.store.journal.operation(c.row.id)?.status!=='COMMITTED')throw Error('local-commit-unconfirmed');
    this.emit('committed',c.onFinal?'正在向电脑发送…':'已保存到本地文稿',raw);
    c.onFinal?.({id:c.row.id,payload:formatFocusedFinal(candidate.formatIntent,raw),rawText:raw,identity:{
     attemptId:c.identity.attemptId,documentId:c.identity.documentId,documentGeneration:c.identity.documentGeneration,
     documentVersion:c.documentVersion,sequence:c.identity.sequence,formatIntent:candidate.formatIntent,
    }},receivedAt);
   }
  }catch(error){
   if(__DEV__&&c.route.kind==='stream'&&!c.cancelled&&error instanceof Error){
    console.info('[voice-asr]',JSON.stringify({outcome:error.message==='final-deadline'?'timeout':'failed'}));
   }
   let row:OpRow|null=null;
   if(!c.preview)try{row=this.store.journal.operation(c.row.id)}catch{}
   if(row?.status==='PENDING'){
    try{
     if(candidate&&!c.cancelled){
      let retrySaved=false;
      if(commitContext){
       try{this.store.saveOriginalForRetry(candidate,commitContext);retrySaved=true}catch{}
      }
      if(!retrySaved)this.store.journal.saveReview({...reservation(row),text:candidate.text,revision:candidate.finalRevision,reason:'mobile-final-write-failed'});
     }
     else this.discard(c);
    }catch{}
   }
   if(row?.status==='COMMITTED'&&candidate)this.emit('committed','已保存到本地文稿',candidate.text);
   else if(this.lease.state.resourceState==='QUARANTINED')this.emit('failed','录音资源异常，请重启应用');
   else if(c.cancelled)this.reportCancellation(c);
   else if(error instanceof Error&&error.message==='final-deadline')this.emit('failed','识别超时，请重说');
   else if(error instanceof Error&&error.message==='offline-no-live-speech')this.emit('failed','停录前未识别到语音，请重说');
   else if(!candidate)this.emit('failed',xfyunFailureMessage(error)??'识别未完成，请重说');
   else this.emit('failed','本段未能写入文稿',candidate.text);
  }finally{
   if(timer!==null)clearTimeout(timer);
   if(onAbort)c.abort.signal.removeEventListener('abort',onAbort);
   c.stream?.cancel();
   try{c.connectedSocket?.close()}catch{}
   this.driver.cleanup();
   if(this.active===c)this.active=null;
   if(['RELEASED','IDLE'].includes(this.lease.state.resourceState))this.feedback?.releaseCapture();
   if(!this.disposed)this.changed();
  }
 }
 cancel(){return this.finishCapture('cancel',true)}
 async dispose(){this.disposed=true;this.setTrial(null);await this.cancel();try{await this.lease.dispose()}catch{}}
}
