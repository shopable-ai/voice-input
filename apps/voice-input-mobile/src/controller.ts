import { FORMATS, CaptureLease, SegmentLifecycle, hash, uuid, reservation, type Identity, type Format, type Lease, type Segment, type OpRow } from './core';
import { Platform } from 'react-native';
import { resolveAsrRoute } from './asr';
import type { AsrRoute } from './asrRoute';
import { streamAsr } from './streamingAsr';
import type { Store, Settings } from './storage';
import type { VoiceCapture } from './capture';
import { makeContext,prepareReview,type Plan } from './refinement/segmentStore';
import { renderAppend } from './core';
export type VoicePhase='idle'|'starting'|'recording'|'finalizing'|'awaiting_confirmation'|'committed'|'cancelled'|'failed';
export type VoiceView={phase:VoicePhase;text:string;message:string};
type Context={
 row:OpRow;identity:Identity;seg:Segment;config:Settings;route:AsrRoute;cancelled:boolean;
 start:Promise<void>;finish:Promise<void>|null;abort:AbortController;
 plan:Plan;documentVersion:number;raw:string|null;finalRevision:number;releasedAt:number|null;recordTimer:ReturnType<typeof setTimeout>|null;
 stream:ReturnType<typeof streamAsr>|null;startedAt:number|null;firstPreviewAt:number|null;
 failure:string|null;interrupted:boolean;
 format:Exclude<Format,'cancel'>;autoStopped:boolean;
};
const FINAL_WAIT=8000;
const RECORD_MAX=60000;
export class LocalVoiceController {
 private active:Context|null=null;
 private lease:Lease;
 private disposed=false;
 private session=uuid();
 private count=0;
 constructor(private store:Store,private driver:VoiceCapture,private update:(v:VoiceView)=>void,private changed:()=>void){
  this.lease=new CaptureLease(driver,{owner:null});
 }
 private emit(phase:VoicePhase,message:string,text=''){
  if(!this.disposed)this.update({phase,message,text});
 }
 private event(c:Context,type:string,fields:Record<string,unknown>={}){
  return c.seg.dispatch({type,identity:c.identity,now:performance.now(),...fields});
 }
 get busy(){return !!this.active}
 begin(settings:Settings):boolean{
  if(this.disposed||this.active)return false;
  if(this.lease.state.resourceState==='QUARANTINED'){this.emit('failed','录音资源未确认释放，请重启应用');return false}
  if(!settings.authorized){this.emit('failed','请先在设置中配置并授权实际识别服务');return false}
  let route:AsrRoute;
  try{route=resolveAsrRoute(settings.endpoint)}catch{this.emit('failed','需要已授权的 WSS 或 HTTPS /recognize 服务');return false}
  if(route.kind==='stream'&&settings.lang!=='zh'){this.emit('failed','当前流式服务使用中文识别，请在设置中选择中文');return false}
  try{
   if(this.store.pending().length){this.emit('failed','请先处理上次未确认的语音段');return false}
   const d=this.store.document(),id=uuid(),attempt=uuid(),generation=++this.count;
   const plan=this.store.captureRefinement(settings);
   const configVersion=(route.kind==='stream'?'stream-pcm-refinement-v1:':'http-wav-refinement-v1:')+plan.binding;
   const frozen={sessionId:this.session,segmentId:id,attemptId:attempt,generation,connectionGeneration:generation,captureLeaseId:this.lease.sequence+1,documentId:d.id,documentGeneration:d.generation,sequence:d.next_seq,configVersion};
   const identity:Identity={...frozen,identityHash:hash(JSON.stringify(frozen))};
   const row=this.store.journal.reserve(d.id,id,identity.identityHash);
   if(row.seq!==identity.sequence||row.generation!==identity.documentGeneration)throw Error('reservation-race');
   const c:Context={row,identity,seg:new SegmentLifecycle(identity,{hardWaitMs:FINAL_WAIT,structuredFormats:FORMATS,allowVerifiedSilenceUndo:false}),config:{...settings},route,plan,documentVersion:d.revision,cancelled:false,start:Promise.resolve(),finish:null,abort:new AbortController(),raw:null,finalRevision:0,releasedAt:null,recordTimer:null,stream:null,startedAt:null,firstPreviewAt:null,failure:null,interrupted:false,format:'plain',autoStopped:false};
   this.active=c;
   this.emit('starting','启动麦克风…');
   c.start=this.startCapture(c);
   void c.start.catch(()=>{
    if(this.active===c&&!c.finish){
     c.failure??=c.startedAt===null?'无法启动麦克风，请检查权限后重说':'流式识别连接已中断，请重说';
     void this.finishCapture('cancel');
    }
   });
   return true;
  }catch{this.emit('failed','无法创建可靠语音段，请检查本地存储');this.changed();return false}
 }

 private async startCapture(c:Context){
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
   c.autoStopped=true;
   void this.finishCapture(c.format);
  },RECORD_MAX);
  this.emit('recording','录音中');
 }

 setFormat(format:Format){
  const c=this.active;
  if(c&&!c.cancelled&&c.releasedAt===null&&format!=='cancel')c.format=format;
 }

 finish(format:Format){
  if(this.active?.autoStopped)return this.active.finish??Promise.resolve();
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
   this.emit('finalizing','识别中（松手后）');
  }
  if(c.finish)return c.finish;
  if(c.recordTimer!==null)clearTimeout(c.recordTimer);
  c.finish=this.complete(c);
  return c.finish;
 }

 private reportCancellation(c:Context){
  if(c.failure)this.emit('failed',c.failure);
  else this.emit('cancelled',c.interrupted?'录音已中断':'已取消本段');
 }

 private async complete(c:Context){
  let timer:ReturnType<typeof setTimeout>|null=null;
  let onAbort:(()=>void)|undefined;
  try{
   // stop() requests early-stop synchronously, even during native acquisition.
   const [,uri]=await Promise.all([c.start,this.lease.stop()]);
   if(this.active!==c)throw Error('capture-owner-changed');
   if(c.cancelled||c.releasedAt===null)throw Error('cancelled');
   const stoppedAt=performance.now();
   const deadline=stoppedAt+FINAL_WAIT;
   this.event(c,'release',{intent:c.format,now:stoppedAt});
   const bytes=this.driver.finalizedBytes;
   const frames=c.stream?(bytes%2===0&&bytes<=16000*2*65?bytes/2:0):await this.driver.batchFrames(uri);
   if(c.cancelled)throw Error('cancelled');
   if(frames<320){
    this.store.discardHead(c.row.id);this.emit('failed','没有有效文字，未修改文稿');return;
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
   c.raw=raw;
   c.finalRevision=final.revision;
   // The server processes the ordered stream before returning its terminal
   // marker. The preceding partials have no corresponding coverage proof.
   this.event(c,'snapshot',{now:receivedAt,revision:final.revision,throughFrame:frames,text:raw,kind:'utteranceFinal',fullSnapshot:true,speechEvidence:!!raw.trim()});
   if(__DEV__&&c.stream&&c.startedAt!==null){
    console.info('[voice-asr]',JSON.stringify({firstPreviewMs:c.firstPreviewAt===null?null:Math.round(c.firstPreviewAt-c.startedAt),releaseToFinalMs:Math.round(receivedAt-c.releasedAt),frames,revision:final.revision}));
   }
   if(!raw.trim()){
    this.store.discardHead(c.row.id);this.emit('failed','没有有效文字，未修改文稿');return;
   }
   if(c.seg.state!=='READY'){c.seg.persistReviewTo(this.store.journal);throw Error('final-not-ready')}
   // HTTP has no preview. The online protocol cannot prove the visible preview
   // covered the finished recording. Both routes use explicit confirmation.
   const candidate=c.seg.candidate();
   if(!candidate)throw Error('missing-final-candidate');
   const context=makeContext(c.identity,c.documentVersion,candidate.formatIntent,c.plan);
   const saved=this.store.saveConfirmation(candidate,context);
   // Raw and its explicit confirmation are already durable. Refinement
   // failure cannot consume them. No provider is supplied by this controller.
   try{
    const prepared=await prepareReview(context,raw,c.plan,renderAppend,{signal:c.abort.signal});
    if(c.cancelled||this.active!==c||c.abort.signal.aborted)throw Error('cancelled');
    if(prepared)this.store.attachRefinement(c.row.id,saved.rawHash,prepared);
   }catch(error){
    if(c.cancelled||this.active!==c||c.abort.signal.aborted)throw error;
    // Fail closed to the durable original, not a new segment or model retry.
   }
   if(c.cancelled||this.active!==c||c.abort.signal.aborted)throw Error('cancelled');
   this.emit('awaiting_confirmation','请确认最终文字',raw);
  }catch(error){
   if(__DEV__&&c.route.kind==='stream'&&!c.cancelled&&error instanceof Error){
    console.info('[voice-asr]',JSON.stringify({outcome:error.message==='final-deadline'?'timeout':'failed'}));
   }
   // Preserve a real nonempty result for explicit review instead of retrying
   // with another operation ID or silently rewriting already-committed text.
   let row:OpRow|null=null;
   try{row=this.store.journal.operation(c.row.id)}catch{}
   if(row?.status==='PENDING'){
    if(c.cancelled||!c.raw?.trim()){
     try{this.store.discardHead(c.row.id)}catch{}
    }else if(c.raw?.trim()){
     try{if(!this.store.pendingFinal())this.store.journal.saveReview({...reservation(row),text:c.raw,revision:c.finalRevision,reason:'mobile-final-review'})}catch{}
    }
   }
   if(this.lease.state.resourceState==='QUARANTINED')this.emit('failed','录音资源异常，请重启应用');
   else if(c.cancelled)this.reportCancellation(c);
   else if(error instanceof Error&&error.message==='final-deadline')this.emit('failed','识别超时，请重说');
   else if(!c.raw?.trim())this.emit('failed','识别未完成，请重说');
   else this.emit('failed','本段未确认；请处理待确认内容',c.raw);
  }finally{
   if(timer!==null)clearTimeout(timer);
   if(onAbort)c.abort.signal.removeEventListener('abort',onAbort);
   c.stream?.cancel();
   this.driver.cleanup();
   if(this.active===c)this.active=null;
   if(!this.disposed)this.changed();
  }
 }
 cancel(){return this.finishCapture('cancel',true)}
 async dispose(){this.disposed=true;await this.cancel();try{await this.lease.dispose()}catch{}}
}
