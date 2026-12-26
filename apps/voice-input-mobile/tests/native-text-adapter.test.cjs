'use strict';
const assert=require('node:assert/strict');
const E=require('../src/refinement/engine');
const {CONTRACT}=require('../src/refinement/textModel');
const {createNativeModelManager}=require('../src/refinement/nativeAdapter');
let record=null,reads=0,sends=0,stops=0,seq=0,late=null,entered=null,mode='ok';
const active=new Map(),delayed=new Map(),sentPurposes=new Map();
const secret='controlled-bridge-fixture-secret';
const raw='不要修改 API v2；Kubernetis。';
const service={location:'company',endpoint:'https://fixture.example/v1/chat/completions',modelId:'fixture',contractId:CONTRACT,auth:'bearer'};
const profile=E.normalizeProfile({id:'p',version:'1',preset:'context',timeoutMs:2000});
const identity={segmentId:'s',attemptId:'a',documentId:'trial-only',documentVersion:0,documentGeneration:0,sequence:0,profileVersion:'1',formatIntent:'plain',locale:'mixed',targetId:null,sceneId:'',projectId:''};
function reserve(id,mode){
 if(active.has(id))return false;
 active.set(id,mode);return true;
}
const bridge={
 async load(){return record?.binding??null},
 async save(binding,token){assert.ok(!binding.includes(token));record={binding,token}},
 async remove(){record=null},
 async read(binding){reads++;assert.equal(binding,record.binding);return record.token},
 reserve(id){return reserve(id,'unmarked')},
 reserveFocusedVoice(id){return reserve(id,'focused')},
 cancel(id){if(active.delete(id))stops++},
 async request(id,binding,url,auth,body,timeout,limit){
  assert.equal(arguments.length,7);
  assert.ok(active.has(id));assert.equal(binding,record.binding);assert.equal(url,service.endpoint);assert.equal(auth,'Bearer '+secret);assert.ok(!body.includes(secret));assert.equal(limit,131072);assert.equal(timeout,2000);sends++;
  const q=JSON.parse(JSON.parse(body).messages[1].content),start=q.data.inputText.indexOf('Kubernetis');
  assert.ok(!body.includes('X-Caller-Header'));
  sentPurposes.set(q.identity.segmentId,active.get(id));
  const result={status:200,contentType:'application/json',body:JSON.stringify({model:'fixture',choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({schema:q.schema,identity:q.identity,edits:[{start,end:start+10,from:'Kubernetis',to:'Kubernetes',kind:'recognition',reason:'fixture'}],uncertain:[]})}}]})};
  if(mode==='late')return new Promise(r=>{late=()=>r(result);entered()});
  if(mode==='parallel')return new Promise(r=>{delayed.set(q.identity.segmentId,()=>r(result));if(delayed.size===2)entered()});
  if(mode==='err')return {error:'unexpected '+secret};
  return result;
 }
};
const manager=createNativeModelManager(bridge,()=>String(++seq));
const config={service,evidenceRef:'controlled bridge fixture, not an actual deployment',dataPolicy:'synthetic',secret,attested:true};
const input={service,profile,identity,rawText:raw,approved:true,purpose:'text-refinement-trial'};
const run=ticket=>E.refine({identity,rawText:raw},profile,ticket.options);
async function main(){
 assert.equal(await manager.load(),null);
 await assert.rejects(manager.save({...config,attested:false}),/deployment-unverified/);
 await assert.rejects(manager.save({...config,service:{...service,endpoint:'http://fixture.example/v1/chat/completions'}}));
 assert.equal(record,null);assert.equal(sends,0);
 let registration=await manager.save(config);
 assert.ok(!JSON.stringify(registration.descriptor).includes(secret));
 assert.equal(reads,0);assert.equal(sends,0);assert.throws(()=>registration.runtime.authorize({...input,approved:false}));
 assert.throws(()=>registration.runtime.describe({...service,modelId:'other'}));
 let ticket=registration.runtime.authorize(input),review=await run(ticket);
 assert.equal(review.suggestionText,'不要修改 API v2；Kubernetes。');assert.equal(review.rawText,raw);assert.equal(review.finalText,null);assert.equal(sends,1);
 await run(ticket);assert.equal(sends,1);
 const old=registration,oldRevision=old.descriptor.credentialRevision;
 registration=await manager.save(config);assert.notEqual(registration.descriptor.credentialRevision,oldRevision);
 assert.throws(()=>old.runtime.authorize(input),/cancelled/);assert.equal(sends,1);
 registration=await manager.load();assert.equal(reads,1);assert.equal(sends,1);
 mode='late';const arrival=new Promise(r=>entered=r);
 ticket=registration.runtime.authorize(input);const pending=run(ticket);await arrival;manager.revoke();review=await pending;late();
 assert.equal(review.suggestionText,null);assert.equal(ticket.diagnostics().code,'cancelled');assert.equal(active.size,0);assert.ok(stops>=2);
 mode='parallel';
 const bothArrived=new Promise(r=>entered=r);
 const otherIdentity={...identity,segmentId:'other',attemptId:'other-attempt'};
 const callerHeaders={'X-Voice-Refinement-Purpose':'focused-voice-refinement','X-Caller-Header':'ignored'};
 const firstTicket=registration.runtime.authorize({...input,independent:true,headers:callerHeaders});
 const otherTicket=registration.runtime.authorize({...input,identity:otherIdentity,purpose:'focused-voice-refinement',independent:true});
 const firstResult=E.refine({identity,rawText:raw},profile,{...firstTicket.options,
  provider:(request,signal)=>firstTicket.options.provider({...request,purpose:'focused-voice-refinement',headers:callerHeaders},signal)});
 const otherResult=E.refine({identity:otherIdentity,rawText:raw},profile,{...otherTicket.options,purpose:'focused-voice-refinement'});
 await bothArrived;
 assert.equal(sentPurposes.get('s'),'unmarked');
 assert.equal(sentPurposes.get('other'),'focused');
 assert.equal(await manager.load(),registration);
 delayed.get('other')();
 assert.equal((await otherResult).identity.segmentId,'other');
 manager.revoke();
 assert.equal((await firstResult).suggestionText,null);
 delayed.get('s')();
 assert.equal(active.size,0);
 mode='err';ticket=registration.runtime.authorize(input);review=await run(ticket);assert.equal(ticket.diagnostics().code,'network-failed');assert.ok(!JSON.stringify(review).includes(secret));
 mode='ok';
 const legacyBridge={...bridge};delete legacyBridge.reserveFocusedVoice;
 const legacy=await createNativeModelManager(legacyBridge,()=>String(++seq)).load();
 for(const purpose of ['text-refinement-trial','focused-voice-refinement']){
  const legacyTicket=legacy.runtime.authorize({...input,purpose});
  const result=await E.refine({identity,rawText:raw},profile,{...legacyTicket.options,purpose});
  assert.equal(result.suggestionText,'不要修改 API v2；Kubernetes。');
  assert.equal(sentPurposes.get('s'),'unmarked');
 }
 const rejected=await createNativeModelManager({...bridge,reserveFocusedVoice:()=>false},()=>String(++seq)).load();
 const focusedPurpose='focused-voice-refinement';
 const rejectedTicket=rejected.runtime.authorize({...input,purpose:focusedPurpose});
 const beforeRejected=sends;
 await E.refine({identity,rawText:raw},profile,{...rejectedTicket.options,purpose:focusedPurpose});
 assert.equal(rejectedTicket.diagnostics().code,'network-failed');
 assert.equal(sends,beforeRejected);
 const sentBeforeRotation=sends;
 const oldAddressTicket=registration.runtime.authorize(input);
 const moved={...service,endpoint:'https://new-fixture.example/v1/chat/completions'};
 registration=await manager.save({...config,service:moved});
 await run(oldAddressTicket);assert.equal(sends,sentBeforeRotation);
 const oldModelTicket=registration.runtime.authorize({...input,service:moved});
 const changedModel={...moved,modelId:'other-model'};
 registration=await manager.save({...config,service:changedModel});
 await run(oldModelTicket);assert.equal(sends,sentBeforeRotation);
 await manager.remove();assert.equal(record,null);assert.throws(()=>registration.runtime.authorize({...input,service:changedModel}));assert.equal(await manager.load(),null);
 console.log('R2.2-B native bridge: purpose binding, concurrent reservations, legacy bridge, refused reservation, one-shot, cancel and vault lifecycle PASS');
}
main().catch(e=>{console.error(e);process.exitCode=1});
