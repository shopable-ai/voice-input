'use strict';
// R2.1: extension of the existing draft journal, not a second document writer.
// No provider or network is constructed here. The runtime gate stays closed.
const engine=require('./engine');
const NATIVE_REFINEMENT_GATE=false;
const schema='voice-input.segment-refinement.v1';
const choices=['raw','local','suggestion'];
const issued=new WeakSet();
const formats=['plain','h1','h2','h3','h4','nl','nn','list','todo','quote','bold'];
const fail=s=>{throw Error(s)};
const freeze=v=>{if(v&&typeof v==='object'&&!Object.isFrozen(v)){Object.values(v).forEach(freeze);Object.freeze(v)}return v};
const json=JSON.stringify;
const validText=t=>typeof t==='string'&&t.trim().length>0&&t.length<=100000;
const bounded=(v,n)=>typeof v==='string'&&v.length<=n;
const matchesPlan=(version,binding)=>version==='http-wav-refinement-v1:'+binding||version==='stream-pcm-refinement-v1:'+binding;
const rawProfile=()=>engine.normalizeProfile({id:'mobile-default',version:'initial',preset:'raw'});
// Settings are captured once, not reread on final/late responses. A trial save
// is not production authorization; explicit opt-in AND the native gate are needed.
function capturePlan(draft,{localOptIn=false,nativeGate=false,aiGate=false,locale='mixed'}={},sha){
 let profile=rawProfile(),sceneId='',projectId='',textLocale=locale;
 try{
  if(draft){
   const d=JSON.parse(draft);
   profile=engine.normalizeProfile(d.profile);
   if(!bounded(d.sceneId,100)||!bounded(d.projectId,100)||!['zh','en','ja','mixed','any'].includes(d.textLocale))fail('invalid-draft');
   sceneId=d.sceneId;projectId=d.projectId;textLocale=d.textLocale;
  }
 }catch{profile=rawProfile();sceneId='';projectId='';textLocale=locale}
 const localEnabled=nativeGate===true&&localOptIn===true&&profile.s2;
 const aiEnabled=nativeGate===true&&aiGate===true&&(profile.s3||profile.s4);
 const effective=engine.normalizeProfile({...profile,preset:'custom',s2:localEnabled,s3:aiEnabled&&profile.s3,s4:aiEnabled&&profile.s4});
 const binding=sha(json([engine.profileBinding(profile),engine.profileBinding(effective),sceneId,projectId,textLocale]));
 return freeze({profile:effective,binding,sceneId,projectId,locale:textLocale,localEnabled,aiEnabled});
}
function makeContext(identity,documentVersion,formatIntent,plan){
 if(!formats.includes(formatIntent)||!matchesPlan(identity.configVersion,plan.binding))fail('context-config');
 return freeze({schema,identityHash:identity.identityHash,configVersion:identity.configVersion,profileId:plan.profile.id,
  identity:{segmentId:identity.segmentId,attemptId:identity.attemptId,documentId:identity.documentId,documentGeneration:identity.documentGeneration,
   documentVersion,sequence:identity.sequence,profileVersion:plan.profile.version,formatIntent,locale:plan.locale,targetId:null,sceneId:plan.sceneId,projectId:plan.projectId},
  localEnabled:plan.localEnabled,aiEnabled:plan.aiEnabled});
}
// Engine-issued choices are validated *before* serialization. Reopen never
// calls the engine again, and only the persisted validated choices are offered.
async function prepareReview(context,raw,plan,render,options={}){
 if(!matchesPlan(context.configVersion,plan.binding)||context.profileId!==plan.profile.id||
  context.identity.profileVersion!==plan.profile.version||context.localEnabled!==plan.localEnabled||context.aiEnabled!==plan.aiEnabled)fail('review-plan-conflict');
 if(options.signal?.aborted)fail('cancelled');
 if(!context.localEnabled&&!context.aiEnabled)return null;
 // Long ASR results remain intact; the isolated engine has its own lower limit.
 if(raw.length>12000)return null;
 const review=await engine.refine({identity:context.identity,rawText:raw},plan.profile,context.aiEnabled?options:{signal:options.signal});
 if(options.signal?.aborted||review.status==='cancelled')fail('cancelled');
 const allowed=['raw'];
 if(context.localEnabled){engine.choose(review,'local',render);allowed.push('local')}
 if(context.aiEnabled){try{engine.choose(review,'suggestion',render);allowed.push('suggestion')}catch{}}
 const prepared=freeze({review,allowed});issued.add(prepared);return prepared;
}
class SegmentRefinementStore{
 constructor(journal,sha,render){
  this.j=journal;this.sha=sha;this.render=render;
  journal.tx(()=>{
   journal.db.exec(`CREATE TABLE IF NOT EXISTS vi_segment_refinement (
    operation_id TEXT PRIMARY KEY, context_json TEXT NOT NULL, raw_text TEXT NOT NULL, raw_hash TEXT NOT NULL,
    final_revision INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('RAW_SAVED','ASR_CONFIRMED','FROZEN')),
    review_json TEXT, review_hash TEXT, final_json TEXT, final_hash TEXT
   );
   CREATE TRIGGER IF NOT EXISTS vi_refinement_discard AFTER UPDATE OF status ON vi_operation
    WHEN NEW.status IN ('SKIPPED','INVALIDATED') BEGIN DELETE FROM vi_segment_refinement WHERE operation_id=NEW.id; END;
   CREATE TRIGGER IF NOT EXISTS vi_refinement_clear AFTER UPDATE OF generation ON vi_document
    WHEN NEW.generation<>OLD.generation BEGIN DELETE FROM vi_segment_refinement WHERE operation_id IN
    (SELECT id FROM vi_operation WHERE doc_id=OLD.id AND generation=OLD.generation); END;
   CREATE TRIGGER IF NOT EXISTS vi_refinement_commit_guard BEFORE UPDATE OF status ON vi_operation
    WHEN NEW.status='COMMITTED' AND EXISTS(SELECT 1 FROM vi_segment_refinement WHERE operation_id=NEW.id AND state<>'FROZEN')
    BEGIN SELECT RAISE(ABORT,'refinement-not-frozen'); END;`);
  });
 }
 row(id){return this.j.get('SELECT * FROM vi_segment_refinement WHERE operation_id=?',id)||null}
 read(id){
  const r=this.row(id);if(!r)return null;
  if(this.sha(json([r.context_json,r.raw_text,r.final_revision]))!==r.raw_hash)fail('raw-integrity');
  if((r.review_json===null)!==(r.review_hash===null)||(r.final_json===null)!==(r.final_hash===null))fail('snapshot-integrity');
  if(r.review_json!==null&&this.sha(json([r.raw_hash,r.review_json]))!==r.review_hash)fail('review-integrity');
  if(r.final_json!==null&&this.sha(json([r.raw_hash,r.review_hash,r.final_json]))!==r.final_hash)fail('final-integrity');
  if((r.state==='FROZEN')!==(r.final_json!==null))fail('snapshot-state');
  const context=JSON.parse(r.context_json),review=r.review_json===null?null:JSON.parse(r.review_json),final=r.final_json===null?null:JSON.parse(r.final_json);
  return freeze({context,rawText:r.raw_text,rawHash:r.raw_hash,finalRevision:r.final_revision,state:r.state,review,reviewHash:r.review_hash,final,finalHash:r.final_hash});
 }
 // Must be called inside the same transaction as the ASR confirmation
 // INSERT. A verified READY candidate, not a model response, authorizes raw storage.
 saveRaw(input,context){
  const o=this.j.checked(input),d=this.j.head(o),id=context.identity;
  if(o.review_revision!==null||!validText(input.text)||context.schema!==schema||context.identityHash!==o.identity_hash||
   id.segmentId!==o.id||id.documentId!==o.doc_id||id.documentGeneration!==o.generation||id.sequence!==o.seq||
   id.documentVersion!==d.revision||id.formatIntent!==input.formatIntent||id.targetId!==null||!formats.includes(id.formatIntent)||
   !Number.isSafeInteger(input.finalRevision)||input.finalRevision<0)fail('raw-context-conflict');
  const c=json(context),digest=this.sha(json([c,input.text,input.finalRevision])),old=this.row(o.id);
  if(old){if(old.raw_hash!==digest)fail('raw-replay-conflict');return this.read(o.id)}
  this.j.run("INSERT INTO vi_segment_refinement(operation_id,context_json,raw_text,raw_hash,final_revision,state) VALUES (?,?,?,?,?,'RAW_SAVED')",o.id,c,input.text,digest,input.finalRevision);
  return this.read(o.id);
 }
 active(snapshot,id){
  const c=snapshot.context,identity=c.identity;
  const o=this.j.checked({operationId:id,documentId:identity.documentId,documentGeneration:identity.documentGeneration,identityHash:c.identityHash});
  const d=this.j.head(o);
  if(o.seq!==identity.sequence||d.revision!==identity.documentVersion)fail('document-version-conflict');
  return {o,d};
 }
 attachReview(id,rawHash,prepared){
  if(!prepared)return null;
  if(!issued.has(prepared))fail('unissued-review');
  return this.j.tx(()=>{
   const s=this.read(id);if(!s||s.rawHash!==rawHash||s.state!=='RAW_SAVED'||s.review)fail('stale-review');
   this.active(s,id);
   const r=prepared.review,allowed=prepared.allowed;
   if(!r||r.schema!=='voice-input.refinement.review.v1'||r.productionEnabled!==false||r.finalText!==null||r.renderedText!==null||
    Object.keys(s.context.identity).some(k=>r.identity[k]!==s.context.identity[k])||r.profileId!==s.context.profileId||r.profileVersion!==s.context.identity.profileVersion||
    r.rawText!==s.rawText||!validText(r.localText)||r.status==='cancelled'||!Array.isArray(allowed)||allowed[0]!=='raw'||
    allowed.some(x=>!choices.includes(x))||new Set(allowed).size!==allowed.length||
    (!s.context.localEnabled&&(r.localText!==s.rawText||allowed.includes('local')))||
    (!s.context.aiEnabled&&(r.modelCalls!==0||r.suggestionText!==null||allowed.includes('suggestion')))||
    (allowed.includes('suggestion')&&(r.status!=='suggestion-ready'||r.uncertain.length||!validText(r.suggestionText))))fail('review-context-conflict');
   const data=json(prepared);if(data.length>500000)fail('review-size');
   const digest=this.sha(json([s.rawHash,data]));
   this.j.run("UPDATE vi_segment_refinement SET review_json=?,review_hash=? WHERE operation_id=? AND state='RAW_SAVED' AND review_json IS NULL AND raw_hash=?",data,digest,id,rawHash);
   return this.read(id);
  });
 }
 acknowledge(id,rawHash,reviewHash){
  return this.j.tx(()=>{
   const s=this.read(id);if(!s||s.rawHash!==rawHash||s.reviewHash!==reviewHash||s.state==='FROZEN')fail('asr-confirmation-conflict');
   this.active(s,id);
   if(s.state==='RAW_SAVED')this.j.run("UPDATE vi_segment_refinement SET state='ASR_CONFIRMED' WHERE operation_id=? AND state='RAW_SAVED'",id);
   return this.read(id);
  });
 }
 finalText(s,choice){
  if(!choices.includes(choice))fail('invalid-choice');
  if(choice==='raw')return s.rawText;
  if(!s.review?.allowed.includes(choice))fail('choice-unavailable');
  const v=choice==='local'?s.review.review.localText:s.review.review.suggestionText;
  if(!validText(v))fail('invalid-choice-text');return v;
 }
 confirm(id,rawHash,reviewHash,choice){
  const s=this.read(id);
  if(!s||s.rawHash!==rawHash||s.reviewHash!==reviewHash)fail('selection-conflict');
  const i=s.context.identity;
  if(s.state==='FROZEN'){
   const o=this.j.operation(id),d=this.j.document(i.documentId);
   if(s.final.choice!==choice||o?.status!=='COMMITTED'||d.generation!==i.documentGeneration)fail('frozen-selection-conflict');
   return d;
  }
  if(s.state!=='ASR_CONFIRMED')fail('asr-confirmation-required');
  const {o,d}=this.active(s,id),text=this.finalText(s,choice);
  const renderedText=this.render(d.body,i.formatIntent,text);
  const final=freeze({schema,segmentId:id,attemptId:i.attemptId,documentId:i.documentId,documentGeneration:i.documentGeneration,
   sequence:i.sequence,documentVersion:i.documentVersion,appliedRevision:d.revision+1,configVersion:s.context.configVersion,profileVersion:i.profileVersion,
   identityHash:s.context.identityHash,targetId:i.targetId,formatIntent:i.formatIntent,finalRevision:s.finalRevision,choice,rawText:s.rawText,
   localText:s.review?.review.localText??null,suggestionText:s.review?.review.suggestionText??null,finalText:text,renderedText});
  const data=json(final),digest=this.sha(json([s.rawHash,s.reviewHash,data]));
  const result=this.j.append({operationId:o.id,documentId:o.doc_id,documentGeneration:o.generation,identityHash:o.identity_hash,
   text,formatIntent:i.formatIntent,finalRevision:s.finalRevision,refinement:{rawText:s.rawText,documentVersion:i.documentVersion,binding:digest}},
   committed=>{
    if(committed.inserted!==renderedText||committed.revision!==final.appliedRevision)fail('render-or-revision-conflict');
    this.j.run("UPDATE vi_segment_refinement SET state='FROZEN',final_json=?,final_hash=? WHERE operation_id=? AND state='ASR_CONFIRMED' AND raw_hash=? AND review_hash IS ?",data,digest,id,rawHash,reviewHash);
   });
  if(result.status!=='committed')fail('unexpected-replay');
  return this.j.document(i.documentId);
 }
 // For R2.3 only: a frozen local snapshot, not a delivery authorization.
 frozen(id){
  const s=this.read(id);if(!s||s.state!=='FROZEN')return null;
  const o=this.j.operation(id),d=this.j.document(s.context.identity.documentId);
  return o?.status==='COMMITTED'&&d.generation===s.context.identity.documentGeneration?freeze({snapshot:s.final,hash:s.finalHash}):null;
 }
}
module.exports={NATIVE_REFINEMENT_GATE,capturePlan,makeContext,prepareReview,SegmentRefinementStore};
