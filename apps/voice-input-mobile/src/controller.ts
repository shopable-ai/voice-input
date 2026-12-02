import { File } from 'expo-file-system';
import { FORMATS, CaptureLease, SegmentLifecycle, hash, uuid, reservation, type Identity, type Format, type Lease, type Segment, type OpRow } from './core';
import { validateEndpoint, validateWav, recognizeWav } from './asr';
import type { Store, Settings } from './storage';
import type { WavDriver } from './capture';
import { makeContext,prepareReview,type Plan } from './refinement/segmentStore';
import { renderAppend } from './core';
export type VoicePhase='idle'|'starting'|'recording'|'finalizing'|'awaiting_confirmation'|'committed'|'cancelled'|'failed';
export type VoiceView={phase:VoicePhase;text:string;message:string};
type Context={
 row:OpRow;identity:Identity;seg:Segment;config:Settings;cancelled:boolean;
 start:Promise<void>;finish:Promise<void>|null;abort:AbortController;
 plan:Plan;documentVersion:number;raw:string|null;releasedAt:number|null;recordTimer:ReturnType<typeof setTimeout>|null;
};
const FINAL_WAIT=30000; // provisional HTTP batch deadline, not a measured SLO
const RECORD_MAX=60000;
export class LocalVoiceController {
 private active:Context|null=null;
 private lease:Lease;
 private disposed=false;
 private session=uuid();
 private count=0;
 constructor(private store:Store,private driver:WavDriver,private update:(v:VoiceView)=>void,private changed:()=>void){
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
  try{validateEndpoint(settings.endpoint)}catch{this.emit('failed','需要已授权的 HTTPS /recognize 服务');return false}
  try{
   if(this.store.pending().length){this.emit('failed','请先处理上次未确认的语音段');return false}
   const d=this.store.document(),id=uuid(),attempt=uuid(),generation=++this.count;
   const plan=this.store.captureRefinement(settings);
   const frozen={sessionId:this.session,segmentId:id,attemptId:attempt,generation,connectionGeneration:generation,captureLeaseId:this.lease.sequence+1,documentId:d.id,documentGeneration:d.generation,sequence:d.next_seq,configVersion:'http-wav-refinement-v1:'+plan.binding};
   const identity:Identity={...frozen,identityHash:hash(JSON.stringify(frozen))};
   const row=this.store.journal.reserve(d.id,id,identity.identityHash);
   if(row.seq!==identity.sequence||row.generation!==identity.documentGeneration)throw Error('reservation-race');
   const c:Context={row,identity,seg:new SegmentLifecycle(identity,{hardWaitMs:FINAL_WAIT,structuredFormats:FORMATS,allowVerifiedSilenceUndo:false}),config:{...settings},plan,documentVersion:d.revision,cancelled:false,start:Promise.resolve(),finish:null,abort:new AbortController(),raw:null,releasedAt:null,recordTimer:null};
   this.active=c;
   this.emit('starting','启动麦克风…');
   c.start=this.lease.start().then(()=>{
    if(this.active!==c||c.cancelled)return;
    this.event(c,'captureStarted');
    if(c.releasedAt===null)this.emit('recording','录音中');
   });
   // A rejected start is handled even when the finger has not been released.
   void c.start.catch(()=>{if(this.active===c&&!c.finish)void this.finish('cancel',true)});
   c.recordTimer=setTimeout(()=>{if(this.active===c)void this.finish('cancel',true)},RECORD_MAX);
   return true;
  }catch{this.emit('failed','无法创建可靠语音段，请检查本地存储');this.changed();return false}
 }
 finish(format:Format,interrupted=false):Promise<void>{
  const c=this.active;if(!c)return Promise.resolve();
  if(format==='cancel'){
   c.cancelled=true;c.abort.abort();this.event(c,'cancel');
  }else if(c.releasedAt===null){
   c.releasedAt=performance.now();this.event(c,'release',{intent:format});
  }
  if(c.finish)return c.finish;
  if(c.recordTimer!==null)clearTimeout(c.recordTimer);
  this.emit('finalizing',c.cancelled?'取消中…':'识别中（松手后）');
  c.finish=this.complete(c,interrupted);
  return c.finish;
 }
 private async complete(c:Context,interrupted:boolean){
  let timer:ReturnType<typeof setTimeout>|null=null;
  try{
   // stop() requests early-stop synchronously, even during native acquisition.
   const [,uri]=await Promise.all([c.start,this.lease.stop()]);
   if(this.active!==c)throw Error('capture-owner-changed');
   if(c.cancelled){this.store.discardHead(c.row.id);this.emit('cancelled',interrupted?'录音已中断':'已取消本段');return}
   const file=new File(uri);
   const frames=validateWav(await file.bytes());
   this.event(c,'captureStopped',{complete:true,lastFrame:frames,frameCount:frames,speechEvidence:'unknown'});
   if(c.cancelled){this.store.discardHead(c.row.id);this.emit('cancelled','已取消本段');return}
   const remaining=FINAL_WAIT-(performance.now()-(c.releasedAt??0));
   if(remaining<=0)throw Error('final-deadline');
   const timeout=new Promise<never>((_,reject)=>{
    timer=setTimeout(()=>{c.abort.abort();reject(Error('final-deadline'))},remaining);
   });
   const cancelled=new Promise<never>((_,reject)=>{
    if(c.abort.signal.aborted)reject(Error('cancelled'));
    else c.abort.signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
   });
   const raw=await Promise.race([recognizeWav(c.config,uri,c.abort.signal),timeout,cancelled]);
   if(c.cancelled||this.active!==c){this.store.discardHead(c.row.id);this.emit('cancelled','已取消本段');return}
   c.raw=raw;
   // The lifecycle reducer always receives the original full ASR snapshot.
   this.event(c,'snapshot',{revision:1,throughFrame:frames,text:raw,kind:'utteranceFinal',fullSnapshot:true,speechEvidence:!!raw.trim()});
   if(!raw.trim()){
    this.store.discardHead(c.row.id);this.emit('failed','没有有效文字，未修改文稿');return;
   }
   if(c.seg.state!=='READY'){c.seg.persistReviewTo(this.store.journal);throw Error('final-not-ready')}
   // HTTP has no visible realtime preview; PRD 4.1 requires explicit confirmation.
   const candidate=c.seg.candidate();
   if(!candidate)throw Error('missing-final-candidate');
   const context=makeContext(c.identity,c.documentVersion,candidate.formatIntent,c.plan);
   const saved=this.store.saveConfirmation(candidate,context);
   // Raw and the explicit HTTP confirmation are already durable. Refinement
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
  }catch{
   // Preserve a real nonempty result for explicit review instead of retrying
   // with another operation ID or silently rewriting already-committed text.
   let row:OpRow|null=null;
   try{row=this.store.journal.operation(c.row.id)}catch{}
   if(row?.status==='PENDING'){
    if(c.cancelled&&this.lease.state.resourceState!=='QUARANTINED'){
     try{this.store.discardHead(c.row.id)}catch{}
    }else if(c.raw?.trim()){
     try{if(!this.store.pendingFinal())this.store.journal.saveReview({...reservation(row),text:c.raw,revision:1,reason:'mobile-final-review'})}catch{}
    }
   }
   if(c.cancelled&&this.lease.state.resourceState!=='QUARANTINED')this.emit('cancelled','已取消本段');
   else this.emit('failed',this.lease.state.resourceState==='QUARANTINED'?'录音资源异常，请重启应用':'本段未确认；请处理待确认内容',c.raw??'');
  }finally{
   if(timer!==null)clearTimeout(timer);
   this.driver.cleanup();
   if(this.active===c)this.active=null;
   if(!this.disposed)this.changed();
  }
 }
 cancel(){return this.finish('cancel',true)}
 async dispose(){this.disposed=true;await this.cancel();try{await this.lease.dispose()}catch{}}
}
