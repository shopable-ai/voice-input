'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {spawnSync}=require('node:child_process');
const {LocalDraftJournal}=require('../../../packages/voice-input-core/localDraftJournal');
const {renderAppend}=require('../../../packages/voice-input-core/gesture');
const E=require('../src/refinement/engine');
const {NATIVE_REFINEMENT_GATE,capturePlan,makeContext,prepareReview,SegmentRefinementStore}=require('../src/refinement/segmentStore');
const sha=s=>createHash('sha256').update(s).digest('hex');
const childMode=process.argv[2]==='--kill-child';
const folder=childMode?null:mkdtempSync(join(tmpdir(),'vi-r21-'));
const file=childMode?process.argv[3]:join(folder,'draft.sqlite');
const term={id:'kube',version:'1',source:'user-confirmed',confirmed:true,enabled:true,scope:'personal',scopeId:'',language:'any',match:'word',priority:50,standard:'Kubernetes',aliases:['Kubernetis'],hints:[]};
const draft=(version='v1',preset='dictionary',terms=[term])=>JSON.stringify({profile:{id:'dev',version,preset,terms},sceneId:'dev',projectId:'p',textLocale:'mixed'});
const raw='不要修改 API v2；Kubernetis。';
const corrected='不要修改 API v2；Kubernetes。';
let db,j,s,count=0;
function open(){
 db=new DatabaseSync(file);
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;');
 j=new LocalDraftJournal(db,sha,{render:renderAppend});j.createDocument('doc');
 s=new SegmentRefinementStore(j,sha,renderAppend);
 // The same confirmation schema and resolved trigger as native Store.
 db.exec("CREATE TABLE IF NOT EXISTS vi_confirmation (operation_id TEXT PRIMARY KEY,text TEXT NOT NULL,format_intent TEXT NOT NULL,final_revision INTEGER NOT NULL); CREATE TRIGGER IF NOT EXISTS vi_confirmation_resolved AFTER UPDATE OF status ON vi_operation WHEN NEW.status <> 'PENDING' BEGIN DELETE FROM vi_confirmation WHERE operation_id=NEW.id; END;");
}
function reopen(){db.close();open()}
function reserve(id,plan,format='h2',text=raw){
 const d=j.document('doc');
 const i={sessionId:'session',segmentId:id,attemptId:'attempt-'+id,generation:d.generation,connectionGeneration:1,captureLeaseId:1,documentId:d.id,documentGeneration:d.generation,sequence:d.next_seq,configVersion:'http-wav-refinement-v1:'+plan.binding};
 i.identityHash=sha(JSON.stringify(i));
 const row=j.reserve(d.id,id,i.identityHash);
 const input={operationId:id,documentId:d.id,documentGeneration:d.generation,identityHash:i.identityHash,formatIntent:format,text,finalRevision:1};
 const context=makeContext(i,d.revision,format,plan);
 const snap=j.tx(()=>{const saved=s.saveRaw(input,context);j.run('INSERT INTO vi_confirmation VALUES (?,?,?,?)',id,text,format,1);return saved});
 return {input,context,snap,row,plan};
}
const plan=(v='v1',opt={})=>capturePlan(draft(v),{nativeGate:true,localOptIn:true,...opt},sha);
const prepare=x=>prepareReview(x.context,x.input.text,x.plan,renderAppend);
const attach=async x=>s.attachReview(x.input.operationId,x.snap.rawHash,await prepare(x));
const ack=(x,v)=>s.acknowledge(x.input.operationId,x.snap.rawHash,v?.reviewHash??null);
const confirm=(x,v,choice='raw')=>s.confirm(x.input.operationId,x.snap.rawHash,v?.reviewHash??null,choice);
const skip=x=>j.skip(x.input);
const clear=()=>{const d=j.document('doc');return j.clear(d.id,d.generation,d.revision)};
function pass(name){count++;console.log('R2.1 PASS '+name)}
async function main(){
 open();
 assert.equal(NATIVE_REFINEMENT_GATE,false);
 const gated=capturePlan(draft(),{localOptIn:true,nativeGate:NATIVE_REFINEMENT_GATE,aiGate:true},sha);
 let x=reserve('gated',gated),calls=0;
 assert.equal(await prepareReview(x.context,raw,gated,renderAppend,{provider:async()=>{calls++;throw Error('not allowed')}}),null);
 assert.equal(calls,0);assert.equal(s.read('gated').rawText,raw);assert.equal(j.document('doc').body,'');
 assert.throws(()=>confirm(x,null),/asr-confirmation-required/);
 assert.throws(()=>j.append(x.input),/refinement-not-frozen/);
 ack(x,null);const d0=confirm(x,null);assert.equal(d0.body,renderAppend('','h2',raw));assert.equal(s.frozen('gated').snapshot.finalText,raw);
 assert.equal(confirm(x,null).revision,d0.revision);assert.throws(()=>confirm(x,null,'local'),/frozen-selection-conflict/);
 pass('closed production gate, zero model calls, explicit ASR confirmation, replay');
 clear();
 x=reserve('local',plan());const rawSaved=s.read('local');assert.equal(rawSaved.state,'RAW_SAVED');assert.equal(rawSaved.review,null);
 let v=await attach(x);assert.equal(v.review.review.localText,corrected);assert.equal(v.review.review.rawText,raw);assert.equal(v.review.review.modelCalls,0);
 assert.ok(v.review.allowed.includes('local'));assert.equal(v.review.review.suggestionText,null);
 assert.throws(()=>confirm(x,v,'local'),/asr-confirmation-required/);
 reopen();assert.equal(s.read('local').reviewHash,v.reviewHash);ack(x,v);reopen();
 assert.equal(s.read('local').state,'ASR_CONFIRMED');const committed=confirm(x,v,'local'),f=s.frozen('local');
 assert.equal(committed.body,renderAppend('','h2',corrected));assert.equal(f.snapshot.rawText,raw);assert.equal(f.snapshot.localText,corrected);assert.equal(f.snapshot.finalText,corrected);assert.equal(f.snapshot.renderedText,committed.body);
 assert.equal(f.snapshot.targetId,null);assert.equal(f.snapshot.sequence,x.row.seq);assert.equal(f.snapshot.profileVersion,'v1');
 assert.equal(db.prepare("SELECT raw_text FROM vi_voice_snapshot WHERE operation_id='local'").get().raw_text,raw);
 assert.equal(db.prepare("SELECT count(*) n FROM vi_confirmation").get().n,0);
 reopen();assert.deepEqual(s.frozen('local'),f);assert.ok(Object.isFrozen(s.frozen('local').snapshot));
 assert.equal(confirm(x,v,'local').revision,committed.revision);
 assert.throws(()=>s.attachReview('local',x.snap.rawHash,v.review),/unissued-review|stale-review/);
 pass('local repair, original retained, reopen raw/review/ack/final, exact Markdown and duplicate');
 clear();
 x=reserve('restore',plan(),'todo');v=await attach(x);ack(x,v);
 assert.equal(confirm(x,v,'raw').body,renderAppend('','todo',raw));assert.equal(s.frozen('restore').snapshot.localText,corrected);
 pass('explicit original restoration before commit');
 clear();
 x=reserve('interrupted',plan(),'list');reopen();
 assert.equal(s.read('interrupted').rawText,raw);assert.equal(s.read('interrupted').review,null);ack(x,null);confirm(x,null);
 assert.equal(s.frozen('interrupted').snapshot.finalText,raw);
 const y=reserve('same-text',plan(),'list');v=await attach(y);ack(y,v);confirm(y,v,'local');
 assert.notEqual(s.frozen('interrupted').hash,s.frozen('same-text').hash);
 assert.equal(s.frozen('same-text').snapshot.sequence,2);assert.equal(s.frozen('interrupted').snapshot.rawText,s.frozen('same-text').snapshot.rawText);
 pass('crash before review falls back to raw; equal-text separate IDs/sequences');
 clear();
 x=reserve('stale-config',plan('v1'));
 const otherPlan=plan('v2');
 await assert.rejects(prepareReview(x.context,raw,otherPlan,renderAppend),/review-plan-conflict/);
 v=await attach(x);
 assert.throws(()=>s.acknowledge('stale-config',x.snap.rawHash,null),/asr-confirmation-conflict/);
 ack(x,v);confirm(x,v,'local');
 assert.equal(s.frozen('stale-config').snapshot.profileVersion,'v1');
 const z=reserve('new-config',otherPlan);
 assert.throws(()=>s.attachReview('new-config',z.snap.rawHash,v.review),/unissued-review|review-context-conflict/);
 // A genuinely engine-issued review for the previous segment cannot attach.
 const issuedOld=await prepare(x);
 assert.throws(()=>s.attachReview('new-config',z.snap.rawHash,issuedOld),/review-context-conflict/);
 let late=await prepare(z);skip(z);
 assert.equal(s.read('new-config'),null);
 assert.throws(()=>s.attachReview('new-config',z.snap.rawHash,late),/stale-review/);
 pass('captured config version and cross-segment/late/cancel rejection');
 clear();
 x=reserve('clear-late',plan());late=await prepare(x);clear();
 assert.equal(s.read('clear-late'),null);assert.equal(j.operation('clear-late').status,'INVALIDATED');
 assert.throws(()=>s.attachReview('clear-late',x.snap.rawHash,late),/stale-review/);
 assert.equal(s.frozen('stale-config'),null);assert.equal(db.prepare('SELECT count(*) n FROM vi_segment_refinement').get().n,0);
 pass('clear generation purges raw/review/final and blocks late callback');
 x=reserve('edit-conflict',plan());v=await attach(x);
 const d=j.document('doc');j.edit(d.id,d.generation,d.revision,'user edit');
 assert.throws(()=>ack(x,v),/document-version-conflict/);assert.equal(s.read('edit-conflict').rawText,raw);assert.equal(j.document('doc').body,'user edit');
 skip(x);clear();pass('document version conflict preserves raw and manual edit');
 x=reserve('rollback',plan());v=await attach(x);ack(x,v);
 db.exec("CREATE TRIGGER injected_failure BEFORE INSERT ON vi_voice_snapshot BEGIN SELECT RAISE(ABORT,'injected'); END");
 assert.throws(()=>confirm(x,v,'local'));
 assert.equal(s.read('rollback').state,'ASR_CONFIRMED');assert.equal(s.read('rollback').final,null);assert.equal(j.document('doc').body,'');assert.equal(j.operation('rollback').status,'PENDING');
 assert.equal(db.prepare("SELECT count(*) n FROM vi_confirmation").get().n,1);
 db.exec('DROP TRIGGER injected_failure');confirm(x,v,'local');assert.equal(s.frozen('rollback').snapshot.finalText,corrected);
 pass('atomic final snapshot, journal, raw snapshot and confirmation rollback');
 clear();
 const ap=capturePlan(draft('ai-v1','context',[]),{nativeGate:true,localOptIn:false,aiGate:true},sha);
 x=reserve('ai-fixture',ap,'quote','Kubernetis');
 const service={location:'company',endpoint:'https://model.example.test/v1/refine',modelId:'fixture',contractId:'fixture-v1',auth:'bearer'};
 const grant={...service,purpose:'text-refinement-trial',approved:true,profileId:ap.profile.id,profileVersion:ap.profile.version,profileBinding:E.profileBinding(ap.profile)};
 let prepared=await prepareReview(x.context,x.input.text,ap,renderAppend,{service,grant,provider:async q=>({schema:q.schema,identity:q.identity,edits:[{start:0,end:10,from:'Kubernetis',to:'Kubernetes',kind:'recognition',reason:'fixture'}],uncertain:[]})});
 assert.ok(prepared.allowed.includes('suggestion'),JSON.stringify({status:prepared.review.status,error:prepared.review.error,calls:prepared.review.modelCalls}));v=s.attachReview('ai-fixture',x.snap.rawHash,prepared);
 ack(x,v);reopen();confirm(x,v,'suggestion');assert.equal(s.frozen('ai-fixture').snapshot.suggestionText,'Kubernetes');assert.equal(s.frozen('ai-fixture').snapshot.finalText,'Kubernetes');
 assert.throws(()=>confirm(x,v,'raw'),/frozen-selection-conflict/);
 pass('controlled injected suggestion, verified choice and frozen retry');
 clear();
 x=reserve('ai-unauthorized',ap,'plain','Kubernetis');
 const blockedService={...service,auth:'none'};
 const noAuth=await prepareReview(x.context,x.input.text,ap,renderAppend,{service:blockedService,grant:{...grant,auth:'none'},provider:async()=>{calls++;throw Error('must not call')}});
 assert.equal(noAuth.review.error,'service-unverified');assert.equal(noAuth.review.modelCalls,0);
 prepared=await prepareReview(x.context,x.input.text,ap,renderAppend,{service,provider:async()=>{calls++;throw Error('must not call')}});
 assert.equal(calls,0);assert.equal(prepared.review.modelCalls,0);assert.ok(!prepared.allowed.includes('suggestion'));
 v=s.attachReview('ai-unauthorized',x.snap.rawHash,prepared);ack(x,v);assert.throws(()=>confirm(x,v,'suggestion'),/choice-unavailable/);confirm(x,v);
 pass('unauthorized AI blocked and original selectable');
 clear();
 x=reserve('aborted',plan());const abort=new AbortController();abort.abort();
 await assert.rejects(prepareReview(x.context,raw,x.plan,renderAppend,{signal:abort.signal}),/cancelled/);skip(x);assert.equal(s.read('aborted'),null);
 pass('cancelled processing cannot commit');
 clear();
 x=reserve('long-original',plan(),'plain','a'.repeat(12001));assert.equal(await prepare(x),null);ack(x,null);confirm(x,null);assert.equal(s.frozen('long-original').snapshot.rawText.length,12001);
 pass('long ASR original not truncated by engine bound');
 clear();
 x=reserve('corrupt-original',plan());const originalRow=s.row('corrupt-original');
 db.prepare('UPDATE vi_segment_refinement SET raw_text=? WHERE operation_id=?').run('different','corrupt-original');
 assert.throws(()=>s.read('corrupt-original'),/raw-integrity/);
 assert.throws(()=>ack(x,null),/raw-integrity/);assert.equal(j.document('doc').body,'');
 db.prepare('UPDATE vi_segment_refinement SET raw_text=? WHERE operation_id=?').run(originalRow.raw_text,'corrupt-original');
 skip(x);clear();
 pass('stored raw integrity failure blocks acknowledgement and mutation');
 // Actual process termination after a committed SQLite transaction, not just a
 // normal close/reopen. Parent and child share only the same on-disk database.
 for(const phase of ['ack','frozen']){
  clear();db.close();db=null;
  const id='kill-'+phase;
  const child=spawnSync(process.execPath,[__filename,'--kill-child',file,id,phase],{encoding:'utf8',timeout:15000});
  assert.equal(child.signal,'SIGKILL',child.stderr||child.stdout||String(child.error));
  open();
  const persisted=s.read(id);assert.equal(persisted.rawText,raw);assert.equal(persisted.review.review.localText,corrected);
  if(phase==='ack'){
   assert.equal(persisted.state,'ASR_CONFIRMED');assert.equal(j.document('doc').body,'');
   s.confirm(id,persisted.rawHash,persisted.reviewHash,'local');
  }else assert.equal(persisted.state,'FROZEN');
  const f=s.frozen(id),before=j.document('doc');assert.equal(f.snapshot.rawText,raw);
  assert.equal(f.snapshot.finalText,corrected);assert.equal(before.body,renderAppend('','list',corrected));
  assert.equal(s.confirm(id,persisted.rawHash,persisted.reviewHash,'local').revision,before.revision);
 }
 pass('real child SIGKILL recovery after ASR confirmation and after frozen commit; no duplicate append');
 console.log('R2.1 segment refinement: '+count+' real Node SQLite groups PASS (controlled transcript/provider inputs; no native/real ASR/model/delivery claim)');
}
async function killChild(){
 open();const x=reserve(process.argv[4],plan(),'list');const v=await attach(x);ack(x,v);
 if(process.argv[5]==='frozen')confirm(x,v,'local');
 // No explicit close: recover the durable committed state from WAL.
 process.kill(process.pid,'SIGKILL');
}
(childMode?killChild():main()).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{db?.close();if(folder)rmSync(folder,{recursive:true,force:true})});
