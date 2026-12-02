import { FORMATS, CaptureLease, SegmentLifecycle, hash, uuid, reservation, renderAppend, type FinalCandidate, type Identity, type Format, type Lease, type Segment, type OpRow } from './core';
import { Platform } from 'react-native';
import { resolveAsrRoute } from './asr';
import type { AsrRoute } from './asrRoute';
import { streamAsr } from './streamingAsr';
import type { Store, Settings } from './storage';
import type { VoiceCapture } from './capture';
import {feedbackEvent,type FeedbackHooks,type FeedbackKind,type FeedbackEvidence} from './feedbackEvents';
import { makeContext,prepareReview,type Plan,type SegmentContext } from './refinement/segmentStore';
import type {CandidateTiming,CandidateTrial} from './refinement/candidateTrial';
export type VoicePhase='idle'|'starting'|'recording'|'finalizing'|'saved'|'committed'|'cancelled'|'failed';
export type VoiceView={phase:VoicePhase;text:string;message:string};
export const NO_MICROPHONE='未检测到麦克风。连接设备后在设置中重试。';
type Context={
 row:OpRow;identity:Identity;seg:Segment;config:Settings;route:AsrRoute;cancelled:boolean;
 start:Promise<void>;finish:Promise<void>|null;abort:AbortController;
 plan:Plan;documentVersion:number;releasedAt:number|null;recordTimer:ReturnType<typeof setTimeout>|null;trial:CandidateTrial|null;
 stream:ReturnType<typeof streamAsr>|null;startedAt:number|null;firstPreviewAt:number|null;
 failure:string|null;interrupted:boolean;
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
  const id=this.active?.row.id??null;
  if(phase==='failed')this.signal('failed',id,[NO_MICROPHONE,'请先在设置中授权麦克风','无法启动麦克风，请检查权限后重说'].includes(message)?'captureFailed':['识别超时，请重说','录音超时，未保存本段'].includes(message)?'timeout':message==='没有有效文字，未修改文稿'?'asrEmpty':['无法创建可靠语音段，请检查本地存储','本段未能写入文稿'].includes(message)?'localSaveFailed':'failed');
  else if(phase==='committed')this.signal('local',id,'localCommitted','LOCAL_COMMITTED');
  else if(phase==='saved')this.signal('pending',id,'rawSaved');
  else if(phase==='cancelled')this.signal('cancelled',id,'cancelled');
  this.update({phase,message,text});
 }
 private signal(kind:FeedbackKind,id:string|null,stage:string,evidence:FeedbackEvidence='OBSERVED'){
  if(!this.disposed)try{this.feedback?.emit(feedbackEvent(kind,id,stage,evidence))}catch{/* Feedback cannot change business results. */}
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

 private reserve(settings:Settings,streaming:boolean,trial:CandidateTrial|null){
  const d=this.store.document(),id=uuid(),attempt=uuid(),generation=++this.count;
  const plan=this.store.captureRefinement(settings,Boolean(trial));
  const configVersion=(streaming?'stream-pcm-refinement-v1:':'http-wav-refinement-v1:')+plan.binding;
  const frozen={sessionId:this.session,segmentId:id,attemptId:attempt,generation,connectionGeneration:generation,captureLeaseId:this.lease.sequence+1,documentId:d.id,documentGeneration:d.generation,sequence:d.next_seq,configVersion};
  const identity:Identity={...frozen,identityHash:hash(JSON.stringify(frozen))};
  const row=this.store.journal.reserve(d.id,id,identity.identityHash);
  if(row.seq!==identity.sequence||row.generation!==identity.documentGeneration)throw Error('reservation-race');
  return {row,identity,plan,documentVersion:d.revision,trial};
 }

 submitTrialFixture(text:string,format:Exclude<Format,'cancel'>){
  if(!this.measure||!this.trial||this.active||this.disposed||!text.trim()||text.length>12000||this.store.blockingPending().length)return;
  const confirmedAt=performance.now();
  const item=this.reserve(this.store.settings(),false,this.trial);
  this.saveTrial(item,{...reservation(item.row),text,formatIntent:format,finalRevision:1},confirmedAt);
  this.changed();
 }

 private saveTrial(item:Pick<Context,'row'|'identity'|'plan'|'documentVersion'|'trial'>,candidate:FinalCandidate,confirmedAt:number){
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
  if(c.trial)this.store.discardCapture(c.row.id);
  else this.store.discardHead(c.row.id);
 }
 begin(settings:Settings):boolean{
  if(this.disposed||this.active)return false;
  if(this.lease.state.resourceState==='QUARANTINED'){this.emit('failed','录音资源未确认释放，请重启应用');return false}
  if(!settings.authorized){this.emit('failed','请先在设置中配置并授权实际识别服务');return false}
  let route:AsrRoute;
  try{route=resolveAsrRoute(settings.endpoint)}catch{this.emit('failed','需要已授权的 WSS 或 HTTPS /recognize 服务');return false}
  if(route.kind==='stream'&&settings.lang!=='zh'){this.emit('failed','当前流式服务使用中文识别，请在设置中选择中文');return false}
  try{
   if((this.trial?this.store.blockingPending():this.store.pending()).length){this.emit('failed','请先处理上次未确认的语音段');return false}
   const item=this.reserve(settings,route.kind==='stream',this.trial);
   const c:Context={...item,seg:new SegmentLifecycle(item.identity,{hardWaitMs:FINAL_WAIT,structuredFormats:FORMATS,allowVerifiedSilenceUndo:false}),config:{...settings},route,cancelled:false,start:Promise.resolve(),finish:null,abort:new AbortController(),releasedAt:null,recordTimer:null,stream:null,startedAt:null,firstPreviewAt:null,failure:null,interrupted:false,format:'plain'};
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
  if(this.feedback)await this.feedback.holdCapture();
  if(c.cancelled||this.active!==c)return;
  const permitted=await this.driver.prepare(c.abort.signal);
  if(c.cancelled||this.active!==c)return;
  if(!permitted){
   c.failure='请先在设置中授权麦克风';
   throw Error('microphone-permission-required');
  }
  this.driver.configure(c.route.kind==='stream'?()=>c.stream?.pump():null,()=>{
   if(this.active===c&&!c.cancelled)void this.cancel();
  });
  await this.lease.start();
  if(c.cancelled||this.active!==c)return;
  c.startedAt=performance.now();
  this.event(c,'captureStarted');
  this.signal('start',c.row.id,'captureStarted','CAPTURE_CONFIRMED');
  if(c.route.kind==='stream'){
   c.stream=streamAsr(c.route.endpoint,c.identity.attemptId,(size,flush)=>this.driver.readPcmFrame(size,flush),snapshot=>{
    if(this.active!==c||c.cancelled||c.releasedAt!==null)return;
    c.firstPreviewAt??=performance.now();
    this.emit('recording','录音中',snapshot.text);
   },()=>{
    if(this.active!==c||c.cancelled||c.releasedAt!==null||c.finish)return;
    c.failure='流式识别连接已中断，请重说';
    void this.finishCapture('cancel');
   },Platform.OS==='android');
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
  if(c.failure)this.emit('failed',c.failure);
  else if(c.interrupted){this.signal('failed',c.row.id,'captureInterrupted');if(!this.disposed)this.update({phase:'cancelled',message:'录音已中断',text:''})}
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
   if(this.lease.state.resourceState==='RELEASED'){this.signal('stop',c.row.id,'captureStopped','CAPTURE_CONFIRMED');this.feedback?.releaseCapture();}
   const deadline=stoppedAt+FINAL_WAIT;
   this.event(c,'release',{intent:c.format,now:stoppedAt});
   const bytes=this.driver.finalizedBytes;
   const frames=c.stream?(bytes%2===0&&bytes<=16000*2*65?bytes/2:0):await this.driver.batchFrames(uri);
   if(c.cancelled)throw Error('cancelled');
   if(frames<320){
    this.discard(c);this.emit('failed','没有有效文字，未修改文稿');return;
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
   c.stream?.end(bytes);
   const recognition=c.stream?c.stream.result:this.driver.recognizeBatch(c.config,uri,c.abort.signal).then(text=>({text,revision:1,framesSent:frames}));
   const final=await Promise.race([recognition,timeout,cancelled]);
   if(c.cancelled||this.active!==c)throw Error('cancelled');
   const receivedAt=performance.now();
   if(receivedAt>=deadline)throw Error('final-deadline');
   if(final.framesSent!==frames)throw Error('final-capture-mismatch');
   if(timer!==null){clearTimeout(timer);timer=null}
   const raw=final.text;
   // The server processes the ordered stream before returning its terminal
   // marker. The preceding partials have no corresponding coverage proof.
   this.event(c,'snapshot',{now:receivedAt,revision:final.revision,throughFrame:frames,text:raw,kind:'utteranceFinal',fullSnapshot:true,speechEvidence:!!raw.trim()});
   if(__DEV__&&c.stream&&c.startedAt!==null){
    console.info('[voice-asr]',JSON.stringify({firstPreviewMs:c.firstPreviewAt===null?null:Math.round(c.firstPreviewAt-c.startedAt),releaseToFinalMs:Math.round(receivedAt-c.releasedAt),frames,revision:final.revision}));
   }
   if(!raw.trim()){
    this.discard(c);this.emit('failed','没有有效文字，未修改文稿');return;
   }
   if(c.seg.state!=='READY')throw Error('final-not-ready');
   candidate=c.seg.candidate();
   if(!candidate)throw Error('missing-final-candidate');
   if(c.trial){
    this.saveTrial(c,candidate,receivedAt);
    this.emit('saved','原始转写已保存',raw);
   }else{
    commitContext=makeContext(c.identity,c.documentVersion,candidate.formatIntent,c.plan);
    this.store.commitOriginal(candidate,commitContext);
    if(this.store.journal.operation(c.row.id)?.status!=='COMMITTED')throw Error('local-commit-unconfirmed');
    this.emit('committed','已保存到本地文稿',raw);
   }
  }catch(error){
   if(__DEV__&&c.route.kind==='stream'&&!c.cancelled&&error instanceof Error){
    console.info('[voice-asr]',JSON.stringify({outcome:error.message==='final-deadline'?'timeout':'failed'}));
   }
   let row:OpRow|null=null;
   try{row=this.store.journal.operation(c.row.id)}catch{}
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
   else if(!candidate)this.emit('failed','识别未完成，请重说');
   else this.emit('failed','本段未能写入文稿',candidate.text);
  }finally{
   if(timer!==null)clearTimeout(timer);
   if(onAbort)c.abort.signal.removeEventListener('abort',onAbort);
   c.stream?.cancel();
   this.driver.cleanup();
   if(this.active===c)this.active=null;
   if(['RELEASED','IDLE'].includes(this.lease.state.resourceState))this.feedback?.releaseCapture();
   if(!this.disposed)this.changed();
  }
 }
 cancel(){return this.finishCapture('cancel',true)}
 async dispose(){this.disposed=true;this.setTrial(null);await this.cancel();try{await this.lease.dispose()}catch{}}
}
