'use strict';
const assert=require('node:assert/strict');
const E=require('../src/refinement/engine');
const {CONTRACT}=require('../src/refinement/textModel');
const {createNativeModelManager}=require('../src/refinement/nativeAdapter');
let record=null,active=null,reads=0,sends=0,stops=0,seq=0,late=null,entered=null,mode='ok';
const secret='controlled-bridge-fixture-secret';
const raw='不要修改 API v2；Kubernetis。';
const service={location:'company',endpoint:'https://fixture.example/v1/chat/completions',modelId:'fixture',contractId:CONTRACT,auth:'bearer'};
const profile=E.normalizeProfile({id:'p',version:'1',preset:'context',timeoutMs:2000});
const identity={segmentId:'s',attemptId:'a',documentId:'trial-only',documentVersion:0,documentGeneration:0,sequence:0,profileVersion:'1',formatIntent:'plain',locale:'mixed',targetId:null,sceneId:'',projectId:''};
const bridge={
 async load(){return record?.binding??null},
 async save(binding,token){assert.ok(!binding.includes(token));record={binding,token}},
 async remove(){record=null},
 async read(binding){reads++;assert.equal(binding,record.binding);return record.token},
 reserve(id){if(active)return false;active=id;return true},
 cancel(id){if(active===id){active=null;stops++}},
 async request(id,binding,url,auth,body,timeout,limit){
  assert.equal(id,active);assert.equal(binding,record.binding);assert.equal(url,service.endpoint);assert.equal(auth,'Bearer '+secret);assert.ok(!body.includes(secret));assert.equal(limit,131072);assert.equal(timeout,2000);sends++;
  const q=JSON.parse(JSON.parse(body).messages[1].content),start=q.data.inputText.indexOf('Kubernetis');
  const result={status:200,contentType:'application/json',body:JSON.stringify({model:'fixture',choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({schema:q.schema,identity:q.identity,edits:[{start,end:start+10,from:'Kubernetis',to:'Kubernetes',kind:'recognition',reason:'fixture'}],uncertain:[]})}}]})};
  if(mode==='late')return new Promise(r=>{late=()=>r(result);entered()});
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
 assert.equal(review.suggestionText,null);assert.equal(ticket.diagnostics().code,'cancelled');assert.equal(active,null);assert.ok(stops>=2);
 mode='err';ticket=registration.runtime.authorize(input);review=await run(ticket);assert.equal(ticket.diagnostics().code,'network-failed');assert.ok(!JSON.stringify(review).includes(secret));
 await manager.remove();assert.equal(record,null);assert.throws(()=>registration.runtime.authorize(input));assert.equal(await manager.load(),null);
 console.log('R2.2-B controlled native-bridge contract: save/attest/rotate/load/one-shot/cancel/redaction/delete PASS (not platform vault or network)');
}
main().catch(e=>{console.error(e);process.exitCode=1});
