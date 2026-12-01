'use strict';
// Receives normalized, identity-bound full snapshots from a verified adapter.
// No raw provider is_final/rpl inference, no timers or native/remote side effects.
const ID_FIELDS=['sessionId','segmentId','attemptId','generation','connectionGeneration','captureLeaseId','documentId','documentGeneration','sequence','configVersion','identityHash'];
const STRING_IDS=['sessionId','segmentId','attemptId','documentId','configVersion'];
const CLOSED=new Set(['CANCELLED','EMPTY','FAILED','NEEDS_REVIEW','LOCAL_COMMITTED']);
const READY=new Set(['READY','UNDO_READY']);
const int=v=>Number.isSafeInteger(v)&&v>=0;
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
class SegmentLifecycle {
  constructor(identity,{hardWaitMs=2500,allowVerifiedSilenceUndo=false,structuredFormats=[]}={}) {
    if(!identity||!STRING_IDS.every(k=>typeof identity[k]==='string'&&identity[k].length>0&&identity[k].length<=128)||!['generation','connectionGeneration','captureLeaseId','documentGeneration','sequence'].every(k=>int(identity[k])&&identity[k]>0)||!sha(identity.identityHash)||!int(hardWaitMs)||!hardWaitMs)throw Error('invalid-segment-identity-or-deadline');
    this.identity=Object.freeze(Object.fromEntries(ID_FIELDS.map(k=>[k,identity[k]])));
    this.formats=new Set(['plain','up',...structuredFormats.filter(f=>['h1','h2','h3','h4','nl','nn','list','todo','quote','bold'].includes(f))]);
    this.hardWaitMs=hardWaitMs;this.allowVerifiedSilenceUndo=allowVerifiedSilenceUndo===true;
    this.state='STARTING';this.reason=null;this.lastTime=-Infinity;this.deadline=null;
    this.started=false;this.intent=null;this.capture=null;this.snapshot=null;this.speechSeen=false;this.lateSnapshot=null;this.receipt=null;
  }
  matches(identity){return !!identity&&ID_FIELDS.every(k=>identity[k]===this.identity[k]);}
  set(state,reason=null){this.state=state;this.reason=reason;return state;}
  validSnapshot(e){return int(e.revision)&&int(e.throughFrame)&&typeof e.text==='string'&&e.text.length<=100000&&['partial','chunkFinal','utteranceFinal','verifiedSilence'].includes(e.kind)&&e.fullSnapshot===true;}
  rememberLate(e){if(e.type==='snapshot'&&this.validSnapshot(e)&&(!this.lateSnapshot||e.revision>this.lateSnapshot.revision))this.lateSnapshot={revision:e.revision,text:e.text,kind:e.kind,throughFrame:e.throughFrame};}
  dispatch(e) {
    if(!e||!this.matches(e.identity)||!Number.isFinite(e.now)||e.now<0||e.now<this.lastTime)return 'IGNORED_IDENTITY_OR_TIME';
    this.lastTime=e.now;
    if(CLOSED.has(this.state)){if(this.state==='NEEDS_REVIEW')this.rememberLate(e);return this.state;}
    if(e.type==='cancel')return this.set('CANCELLED','system-or-user-cancel');
    // An event entering at or after the hard deadline cannot create new READY.
    // READY already won the event race and may wait for its durable sequence.
    if(!READY.has(this.state)&&this.deadline!==null&&e.now>=this.deadline){this.rememberLate(e);return this.set('NEEDS_REVIEW','final-deadline');}
    switch(e.type){
      case 'captureStarted':this.started=true;break;
      case 'release':
        if(!this.formats.has(e.intent))return this.set('NEEDS_REVIEW','unsupported-format');
        if(this.intent!==null&&this.intent!==e.intent)return this.set('NEEDS_REVIEW','conflicting-release');
        if(this.intent===null){this.intent=e.intent;this.deadline=e.now+this.hardWaitMs;}break;
      case 'captureStopped':{
        if(e.complete!==true||!int(e.lastFrame)||!e.lastFrame||e.frameCount!==e.lastFrame||!['speech','silence','unknown'].includes(e.speechEvidence))return this.set('NEEDS_REVIEW','unconfirmed-capture-or-missing-frames');
        const cap={lastFrame:e.lastFrame,speechEvidence:e.speechEvidence};
        if(this.capture&&JSON.stringify(this.capture)!==JSON.stringify(cap))return this.set('NEEDS_REVIEW','conflicting-capture-proof');
        this.capture=cap;if(cap.speechEvidence==='speech')this.speechSeen=true;break;
      }
      case 'error':return this.set('FAILED','capture-or-provider-error');
      case 'snapshot':{
        if(!this.validSnapshot(e))return this.set('NEEDS_REVIEW','unverified-snapshot-contract');
        const snap={revision:e.revision,throughFrame:e.throughFrame,text:e.text,kind:e.kind,speechEvidence:e.speechEvidence===true,silenceProofHash:e.silenceProofHash||null};
        // Speech evidence is monotone even when a valid older snapshot arrives out of order.
        if(snap.speechEvidence||snap.text.trim())this.speechSeen=true;
        if(this.intent==='up'&&this.speechSeen)return this.set('CANCELLED','spoken-up-swipe');
        if(this.snapshot&&snap.revision<this.snapshot.revision)return this.evaluate();
        if(this.snapshot&&snap.revision===this.snapshot.revision){if(JSON.stringify(snap)!==JSON.stringify(this.snapshot))return this.set('NEEDS_REVIEW','revision-conflict');return this.state;}
        if(READY.has(this.state))return this.set('NEEDS_REVIEW','revision-after-ready');
        if(this.snapshot&&snap.throughFrame<this.snapshot.throughFrame)return this.set('NEEDS_REVIEW','coverage-regression');
        this.snapshot=snap;break;
      }
      case 'deadline':break;
      default:return this.set('NEEDS_REVIEW','unknown-event');
    }
    return this.evaluate();
  }
  evaluate(){
    if(this.intent==='up'&&this.speechSeen)return this.set('CANCELLED','spoken-up-swipe');
    if(!this.intent)return this.set(this.started?'CAPTURING':'STARTING');
    if(!this.started||!this.capture||!this.snapshot)return this.set('WAIT_FINAL');
    const s=this.snapshot,c=this.capture;
    if(!['utteranceFinal','verifiedSilence'].includes(s.kind)||s.throughFrame!==c.lastFrame)return this.set('WAIT_FINAL');
    if(s.kind==='verifiedSilence'){
      if(this.speechSeen||s.text.trim()||c.speechEvidence!=='silence'||!sha(s.silenceProofHash))return this.set('NEEDS_REVIEW','unverified-silence');
      if(this.intent==='up')return this.allowVerifiedSilenceUndo?this.set('UNDO_READY'):this.set('NEEDS_REVIEW','silence-undo-disabled');
      return this.set('EMPTY');
    }
    if(!s.text.trim())return this.set('NEEDS_REVIEW','empty-unverified-final');
    return this.set('READY');
  }
  candidate(){
    if(!READY.has(this.state))return null;
    const i=this.identity,s=this.snapshot;
    const base={operationId:i.segmentId,documentId:i.documentId,documentGeneration:i.documentGeneration,identityHash:i.identityHash};
    return Object.freeze(this.state==='UNDO_READY'?{...base,verifiedSilence:true,silenceProofHash:s.silenceProofHash}:{...base,formatIntent:this.intent,text:s.text,finalRevision:s.revision});
  }
  persistReviewTo(journal){
    if(!['NEEDS_REVIEW','FAILED'].includes(this.state))return {status:'not-review'};
    const s=this.lateSnapshot&&(!this.snapshot||this.lateSnapshot.revision>this.snapshot.revision)?this.lateSnapshot:this.snapshot;
    if(!s||!s.text.trim())return {status:'no-candidate'};
    const i=this.identity;
    return journal.saveReview({operationId:i.segmentId,documentId:i.documentId,documentGeneration:i.documentGeneration,identityHash:i.identityHash,text:s.text,revision:s.revision,reason:this.reason});
  }
  commitTo(journal){
    if(this.state==='LOCAL_COMMITTED')return this.receipt;
    const candidate=this.candidate();if(!candidate)return {status:'not-ready'};
    try{
      const operation=journal.operation(candidate.operationId);
      if(!operation||operation.seq!==this.identity.sequence||operation.doc_id!==this.identity.documentId||operation.generation!==this.identity.documentGeneration||operation.identity_hash!==this.identity.identityHash){this.set('NEEDS_REVIEW','reservation-conflict');return {status:'needs-review'};}
      const receipt=this.state==='UNDO_READY'?journal.undo(candidate):journal.append(candidate);
      if(!receipt||!['committed','duplicate'].includes(receipt.status)||receipt.operation?.id!==candidate.operationId)throw Error('invalid-journal-receipt');
      this.receipt=receipt;this.set('LOCAL_COMMITTED');return receipt;
    }catch(error){
      if(error?.message==='sequence-blocked')return {status:'sequence-blocked'};
      this.set('NEEDS_REVIEW','journal-outcome-not-accepted');return {status:'needs-review'};
    }
  }
}
module.exports={SegmentLifecycle};
