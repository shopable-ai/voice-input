'use strict';
const assert=require('node:assert/strict');
const https=require('node:https');
const {execFileSync}=require('node:child_process');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {LocalDraftJournal}=require('../../../packages/voice-input-core/localDraftJournal');
const E=require('../src/refinement/engine');
const {CONTRACT,createTextModelRuntime}=require('../src/refinement/textModel');
const {createHttpsTransport}=require('../scripts/text-model-https.cjs');
const {NATIVE_REFINEMENT_GATE,capturePlan,makeContext,prepareReview,SegmentRefinementStore}=require('../src/refinement/segmentStore');
const {renderAppend}=require('../../../packages/voice-input-core/gesture');
const sha=s=>createHash('sha256').update(s).digest('hex');
const folder=mkdtempSync(join(tmpdir(),'vi-r22-'));
let server,mode='ok',received=0,redirected=0,reads=0,releaseLate,arrival;
const raw='不要修改 API v2；Kubernetis。';
const corrected='不要修改 API v2；Kubernetes。';
const profile=E.normalizeProfile({id:'r22',version:'v1',preset:'context',timeoutMs:2000,context:'fixture context'});
const identity={segmentId:'s',attemptId:'a',documentId:'d',documentVersion:0,documentGeneration:1,sequence:1,profileVersion:'v1',formatIntent:'h2',locale:'mixed',targetId:null,sceneId:'',projectId:''};
const fixtureToken='fixture-token-not-a-real-secret';
const output=(q,from='Kubernetis',to='Kubernetes')=>({schema:q.schema,identity:q.identity,edits:[{start:q.data.inputText.indexOf(from),end:q.data.inputText.indexOf(from)+from.length,from,to,kind:'recognition',reason:'fixture'}],uncertain:[]});
async function main(){
 const key=join(folder,'key.pem'),crt=join(folder,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',crt,'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
 const ca=readFileSync(crt);
 server=https.createServer({key:readFileSync(key),cert:ca},(req,res)=>{
  if(req.url==='/redirect-target'){redirected++;res.end();return}
  received++;
  const chunks=[];req.on('data',b=>chunks.push(b));req.on('end',()=>{
   if(mode==='local-none'?req.headers.authorization!==undefined:req.headers.authorization!=='Bearer '+fixtureToken||mode==='auth'){res.writeHead(401);res.end('untrusted body');return}
   if(mode==='redirect'){res.writeHead(307,{Location:'/redirect-target'});res.end();return}
   if(mode==='rate'){res.writeHead(429);res.end();return}
   const body=JSON.parse(Buffer.concat(chunks).toString('utf8')),q=JSON.parse(body.messages[1].content);
   assert.equal(req.method,'POST');assert.equal(body.model,'fixture-model');assert.equal(body.response_format.type,'json_object');assert.equal(body.stream,false);
   assert.deepEqual(Object.keys(q.identity).sort(),['attemptId','profileVersion','segmentId']);
   assert.ok(!('targetId' in q.data)&&!('documentId' in q.data)&&!('credential' in q.data));
   const content=mode==='bad-json'?'free text':JSON.stringify(mode==='echo'?{...output(q),edits:[{...output(q).edits[0],reason:fixtureToken}]}:mode==='protected'?output(q,'v2','v9'):mode==='negation'?output(q,'不要','需要'):mode==='code'?output(q,'API','XYZ'):output(q));
   const reply=JSON.stringify({model:mode==='wrong-model'?'other':'fixture-model',choices:[{finish_reason:mode==='truncated'?'length':'stop',message:{role:'assistant',content}}]});
   const send=()=>{if(res.destroyed)return;res.writeHead(200,{'Content-Type':'application/json'});if(mode==='oversize')res.end('x'.repeat(140*1024));else res.end(reply)};
   if(mode==='late'){releaseLate=send;arrival?.()}else send();
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const service={location:'company',endpoint:'https://127.0.0.1:'+server.address().port+'/v1/chat/completions',modelId:'fixture-model',contractId:CONTRACT,auth:'bearer'};
 const descriptor={id:'fixture',revision:'1',credentialRevision:'1',evidenceRef:'controlled TLS test only',dataPolicy:'ephemeral fixture server',service};
 const vault={async read(binding){reads++;assert.equal(binding.deploymentId,'fixture');assert.equal(binding.credentialRevision,'1');return fixtureToken}};
 const runtime=createTextModelRuntime({deployments:[descriptor],transport:createHttpsTransport({ca}),credentials:vault});
 const input=(more={})=>({service,profile,identity,rawText:raw,approved:true,purpose:'text-refinement-trial',...more});
 const refine=(ticket,p=profile,id=identity,text=raw,signal)=>E.refine({identity:id,rawText:text},p,{...ticket?.options,signal});
 let count=0;const pass=s=>{count++;console.log('R2.2 PASS '+s)};
 let review=await E.refine({identity,rawText:raw},profile,{service});
 assert.equal(review.modelCalls,0);assert.throws(()=>runtime.authorize(input({approved:false})),/text-authorization-required/);assert.throws(()=>createTextModelRuntime({deployments:[],transport:createHttpsTransport({ca}),credentials:vault}).authorize(input()),/deployment-unverified/);assert.equal(received,0);assert.equal(reads,0);pass('no authorization / zero network and vault calls');
 assert.throws(()=>runtime.authorize(input({service:{...service,modelId:'other'}})),/deployment-unverified/);
 assert.throws(()=>runtime.authorize(input({service:{...service,endpoint:service.endpoint+'?secret=bad'}})));
 assert.throws(()=>createTextModelRuntime({deployments:[{...descriptor,service:{...service,auth:'native'}}]}),/unsupported-contract/);
 assert.throws(()=>createTextModelRuntime({deployments:[{...descriptor,service:{...service,endpoint:service.endpoint+'/unexpected'}}]}),/endpoint-mismatch/);
 assert.equal(received,0);pass('exact verified endpoint/model/protocol/auth binding');
 let ticket=runtime.authorize(input());review=await refine(ticket);
 assert.equal(review.status,'suggestion-ready');assert.equal(review.rawText,raw);assert.equal(review.suggestionText,corrected);assert.equal(review.finalText,null);assert.equal(review.renderedText,null);assert.equal(ticket.diagnostics().attempts,1);assert.equal(received,1);assert.equal(reads,1);
 assert.equal(E.choose(review,'raw',renderAppend).finalText,raw);assert.equal(E.choose(review,'suggestion',renderAppend).finalText,corrected);
 const prior=received;await refine(ticket);assert.equal(received,prior);pass('actual HTTPS bearer/JSON roundtrip, original immutable, one-shot grant');
 ticket=runtime.authorize(input());review=await refine(ticket,{...profile,version:'v2'},{...identity,profileVersion:'v2'});assert.equal(review.modelCalls,0);
 runtime.revoke();await refine(ticket);assert.equal(received,prior);
 ticket=runtime.authorize(input());await refine(ticket,profile,identity,'different text');assert.equal(received,prior);assert.equal(ticket.diagnostics().code,'request-mismatch');pass('profile change, revoke and raw snapshot mismatch');
 for(const [m,code] of [['auth','auth-rejected'],['redirect','redirect-rejected'],['rate','rate-limited'],['wrong-model','response-schema'],['truncated','response-schema'],['bad-json','response-json'],['oversize','response-limit'],['echo','credential-echo']]){
  mode=m;ticket=runtime.authorize(input());const before=received;review=await refine(ticket);
  assert.equal(review.suggestionText,null);assert.equal(review.rawText,raw);assert.equal(ticket.diagnostics().code,code);assert.equal(received,before+1);assert.equal(redirected,0);
  assert.ok(!JSON.stringify(ticket.diagnostics()).includes(fixtureToken));assert.ok(!JSON.stringify(review).includes('untrusted body'));assert.ok(!JSON.stringify(review).includes(fixtureToken));pass(m+' rejected, no retry/redirect');
 }
 mode='ok';
 const wrongVault=createTextModelRuntime({deployments:[descriptor],transport:createHttpsTransport({ca}),credentials:{read:async()=> 'wrong-fixture-token'}});
 ticket=wrongVault.authorize(input());const wrongBefore=received;await refine(ticket);assert.equal(ticket.diagnostics().code,'auth-rejected');assert.equal(received,wrongBefore+1);pass('actual wrong bearer refused without retry');
 mode='local-none';
 const localService={...service,location:'local',auth:'none'};
 const localRuntime=createTextModelRuntime({deployments:[{...descriptor,service:localService}],transport:createHttpsTransport({ca}),credentials:{read:async()=>{throw Error('must not read')}}});
 ticket=localRuntime.authorize(input({service:localService}));review=await refine(ticket);assert.equal(review.suggestionText,corrected);pass('explicitly registered local no-auth service, no credential read');
 mode='ok';
 const untrusted=createTextModelRuntime({deployments:[descriptor],transport:createHttpsTransport(),credentials:vault});ticket=untrusted.authorize(input());const beforeTls=received;review=await refine(ticket);assert.equal(review.suggestionText,null);assert.equal(ticket.diagnostics().code,'network-tls');assert.equal(received,beforeTls);pass('untrusted TLS certificate refused before HTTP request');
 const badVault=createTextModelRuntime({deployments:[descriptor],transport:createHttpsTransport({ca}),credentials:{read:async()=>{throw Error(fixtureToken)}}});ticket=badVault.authorize(input());await refine(ticket);assert.equal(ticket.diagnostics().code,'credential-unavailable');assert.equal(received,beforeTls);pass('vault failure redacted, zero HTTP requests');
 for(const m of ['protected','negation','code']){mode=m;ticket=runtime.authorize(input());review=await refine(ticket);assert.equal(review.suggestionText,null);assert.equal(review.rawText,raw);assert.throws(()=>E.choose(review,'suggestion',renderAppend));pass('engine rejects '+m+' changes after real HTTPS')}
 const waitArrival=p=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('fixture-arrival-timeout')),3000);p.then(()=>{clearTimeout(timer);resolve()})});
 mode='ok';
 let releaseVault,enteredVault;
 const slowVaultRuntime=createTextModelRuntime({deployments:[descriptor],transport:createHttpsTransport({ca}),credentials:{read:()=>new Promise(resolve=>{releaseVault=resolve;enteredVault()})}});
 const vaultArrival=new Promise(resolve=>enteredVault=resolve);
 ticket=slowVaultRuntime.authorize(input());const vaultPending=refine(ticket);await waitArrival(vaultArrival);
 const noSend=received;slowVaultRuntime.revoke();review=await vaultPending;releaseVault(fixtureToken);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(received,noSend);assert.equal(ticket.diagnostics().code,'cancelled');assert.equal(review.suggestionText,null);pass('revocation during delayed secure vault read prevents dispatch');
 mode='late';
 let entered=new Promise(r=>arrival=r);ticket=runtime.authorize(input());const pending=refine(ticket);await waitArrival(entered);runtime.revoke();review=await pending;assert.equal(review.suggestionText,null);assert.equal(ticket.diagnostics().code,'cancelled');releaseLate?.();pass('revoke in-flight; late response cannot become suggestion');
 entered=new Promise(r=>arrival=r);ticket=runtime.authorize(input());const ac=new AbortController();const cancelled=refine(ticket,profile,identity,raw,ac.signal);await waitArrival(entered);ac.abort();review=await cancelled;assert.equal(review.status,'cancelled');assert.equal(review.suggestionText,null);releaseLate?.();pass('external cancel of active HTTPS');
 const quick={...profile,timeoutMs:300};ticket=runtime.authorize(input({profile:quick}));review=await refine(ticket,quick);assert.equal(review.suggestionText,null);assert.equal(review.error,'timeout');releaseLate?.();pass('bounded timeout');
 mode='ok';
 const draft=JSON.stringify({profile,sceneId:'',projectId:'',textLocale:'mixed'});
 const plan=capturePlan(draft,{nativeGate:true,localOptIn:true,aiGate:true},sha);
 const context=makeContext({...identity,identityHash:'fixture',configVersion:'http-wav-refinement-v1:'+plan.binding},0,'h2',plan);
 ticket=runtime.authorize(input({profile:plan.profile,identity:context.identity}));
 const prepared=await prepareReview(context,raw,plan,renderAppend,ticket.options);
 assert.ok(prepared.allowed.includes('suggestion'));assert.equal(prepared.review.rawText,raw);assert.equal(prepared.review.suggestionText,corrected);assert.equal(prepared.review.finalText,null);
 const closed=capturePlan(draft,{nativeGate:NATIVE_REFINEMENT_GATE,localOptIn:true,aiGate:true},sha);
 const closedContext=makeContext({...identity,identityHash:'fixture',configVersion:'http-wav-refinement-v1:'+closed.binding},0,'h2',closed);
 const beforeClosed=received;assert.equal(await prepareReview(closedContext,raw,closed,renderAppend,ticket.options),null);assert.equal(received,beforeClosed);assert.equal(NATIVE_REFINEMENT_GATE,false);pass('R2.1 prepareReview integration, production gate remains closed');
 // Cross the exact R2.1 persistence boundary using the actual TLS adapter.
 // Neither remote response nor attached review authorizes a write.
 const db=new DatabaseSync(join(folder,'r22.sqlite'));
 try{
  const journal=new LocalDraftJournal(db,sha,{render:renderAppend});
  const store=new SegmentRefinementStore(journal,sha,renderAppend);
  db.exec("CREATE TABLE IF NOT EXISTS vi_confirmation (operation_id TEXT PRIMARY KEY,text TEXT NOT NULL,format_intent TEXT NOT NULL,final_revision INTEGER NOT NULL); CREATE TRIGGER IF NOT EXISTS vi_confirmation_resolved AFTER UPDATE OF status ON vi_operation WHEN NEW.status <> 'PENDING' BEGIN DELETE FROM vi_confirmation WHERE operation_id=NEW.id; END;");
  async function saveAndReview(id){
   journal.createDocument('doc-'+id);const d=journal.document('doc-'+id);
   const i={sessionId:'session',segmentId:id,attemptId:'attempt-'+id,generation:d.generation,connectionGeneration:1,captureLeaseId:1,documentId:d.id,documentGeneration:d.generation,sequence:d.next_seq,configVersion:'http-wav-refinement-v1:'+plan.binding};
   i.identityHash=sha(JSON.stringify(i));journal.reserve(d.id,id,i.identityHash);
   const candidate={operationId:id,documentId:d.id,documentGeneration:d.generation,identityHash:i.identityHash,formatIntent:'h2',text:raw,finalRevision:1};
   const ctx=makeContext(i,d.revision,'h2',plan);
   const saved=journal.tx(()=>{const v=store.saveRaw(candidate,ctx);journal.run('INSERT INTO vi_confirmation VALUES (?,?,?,?)',id,raw,'h2',1);return v});
   const auth=runtime.authorize(input({profile:plan.profile,identity:ctx.identity}));
   const result=await prepareReview(ctx,raw,plan,renderAppend,auth.options);
   assert.equal(journal.document(d.id).body,'');assert.equal(store.read(id).rawText,raw);assert.equal(store.read(id).review,null);
   const attached=store.attachReview(id,saved.rawHash,result);
   assert.equal(journal.document(d.id).body,'');assert.equal(store.frozen(id),null);
   return {id,d,saved,attached};
  }
  mode='ok';let x=await saveAndReview('actual-http');
  assert.ok(x.attached.review.allowed.includes('suggestion'));
  assert.throws(()=>store.confirm(x.id,x.saved.rawHash,x.attached.reviewHash,'suggestion'),/asr-confirmation-required/);
  store.acknowledge(x.id,x.saved.rawHash,x.attached.reviewHash);
  assert.equal(journal.document(x.d.id).body,'');const beforeFreeze=received;
  const finalized=store.confirm(x.id,x.saved.rawHash,x.attached.reviewHash,'suggestion');
  assert.equal(finalized.body,renderAppend('','h2',corrected));assert.equal(store.frozen(x.id).snapshot.rawText,raw);assert.equal(store.frozen(x.id).snapshot.finalText,corrected);
  assert.equal(store.confirm(x.id,x.saved.rawHash,x.attached.reviewHash,'suggestion').revision,finalized.revision);assert.equal(received,beforeFreeze);pass('actual HTTPS + actual SQLite: no write before separate ASR confirmation and selection, immutable original and replay');
  mode='protected';x=await saveAndReview('unsafe-http');assert.ok(!x.attached.review.allowed.includes('suggestion'));
  store.acknowledge(x.id,x.saved.rawHash,x.attached.reviewHash);assert.throws(()=>store.confirm(x.id,x.saved.rawHash,x.attached.reviewHash,'suggestion'));
  assert.equal(journal.document(x.d.id).body,'');assert.equal(store.read(x.id).rawText,raw);assert.equal(store.frozen(x.id),null);pass('unsafe HTTPS suggestion cannot write SQLite draft or freeze');
 }finally{db.close()}
 console.log('R2.2 controlled actual HTTPS integration: '+count+' groups PASS (not a deployed AI model)');
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(server){server.closeAllConnections();await new Promise(r=>server.close(r))}rmSync(folder,{recursive:true,force:true})});
