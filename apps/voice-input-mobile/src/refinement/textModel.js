'use strict';
// A single-use request for either a trial or an authorized focused final. No ASR, storage
// or delivery authority. The composition root must supply verified deployments,
// a platform-proven no-redirect HTTPS transport, and a secure credential vault.
const E=require('./engine');
const CONTRACT='chat-completions-json-edits-v1';
const LIMIT=128*1024, REQUEST_LIMIT=256*1024;
const fail=code=>{throw Error(code)};
const same=(a,b)=>['location','endpoint','modelId','contractId','auth'].every(k=>a[k]===b[k]);
const str=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
const safeCodes=new Set(['cancelled','timeout','request-mismatch','request-limit','credential-unavailable','credential-invalid','credential-echo','network-tls','network-failed','redirect-rejected','auth-rejected','rate-limited','http-failed','response-limit','response-type','response-json','response-schema']);
function deployment(d){
 const service=E.validateService(d?.service);
 // Historical desktop code is not a deployment attestation. Only this narrow
 // candidate protocol is supported; arbitrary compatible-looking URLs are not.
 if(service.contractId!==CONTRACT||!['bearer','none'].includes(service.auth))fail('unsupported-contract');
 const url=new URL(service.endpoint);
 if(url.href!==service.endpoint||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!['/chat/completions','/v1/chat/completions'].includes(url.pathname))fail('endpoint-mismatch');
 if(!str(d.id,100)||!str(d.revision,100)||!str(d.evidenceRef,300)||!str(d.dataPolicy,1000)||!str(d.credentialRevision,100))fail('deployment-unverified');
 return Object.freeze({id:d.id,revision:d.revision,credentialRevision:d.credentialRevision,evidenceRef:d.evidenceRef,dataPolicy:d.dataPolicy,service});
}
function decode(reply,model){
 if(!reply||!Number.isInteger(reply.status))fail('response-schema');
 if(reply.status>=300&&reply.status<400)fail('redirect-rejected');
 if(reply.status===401||reply.status===403)fail('auth-rejected');
 if(reply.status===429)fail('rate-limited');
 if(reply.status!==200)fail('http-failed');
 if(typeof reply.body!=='string'||reply.body.length>LIMIT)fail('response-limit');
 if(!/^application\/json(?:\s*;|$)/i.test(reply.contentType||''))fail('response-type');
 let envelope;
 try{envelope=JSON.parse(reply.body)}catch{fail('response-json')}
 const c=envelope?.choices?.[0],m=c?.message;
 if(envelope?.model!==model||!Array.isArray(envelope.choices)||envelope.choices.length!==1||c.finish_reason!=='stop'||m?.role!=='assistant'||m.refusal||m.tool_calls||m.function_call||typeof m.content!=='string'||m.content.length>100000)fail('response-schema');
 // The existing engine alone validates exact offsets, identity, protected
 // spans and allowed kinds. Never unwrap prose, Markdown fences or tool calls.
 try{return JSON.parse(m.content)}catch{fail('response-json')}
}
function createTextModelRuntime({deployments=[],transport,credentials,managedBearerTransport}={}){
 const registry=deployments.map(deployment);
 if(new Set(registry.map(d=>JSON.stringify(d.service))).size!==registry.length||new Set(registry.map(d=>d.id)).size!==registry.length)fail('duplicate-deployment');
 const active=new Set();
 const describe=service=>{
  const s=E.validateService(service),d=registry.find(x=>same(x.service,s));
  const validTransport=typeof transport?.request==='function'&&(s.auth!=='bearer'||typeof credentials?.read==='function');
  const managed=s.auth==='bearer'&&typeof managedBearerTransport?.request==='function';
  if(!d||(!validTransport&&!managed))fail('deployment-unverified');
  return d;
 };
 function retire(ticket){if(active.delete(ticket))ticket.abort.abort()}
 function revoke(){for(const ticket of active)retire(ticket)}
 function authorize({service,profile:input,identity,rawText,approved,purpose,independent=false}={}){
  if(!independent)revoke();
  if(approved!==true||(purpose!=='text-refinement-trial'&&purpose!=='focused-voice-refinement'))fail('text-authorization-required');
  const d=describe(service),profile=E.normalizeProfile(input);
  if(!profile.s3&&!profile.s4)fail('no-ai-stage');
  if(!str(rawText,12000)||!str(identity?.segmentId,160)||!str(identity?.attemptId,160)||identity.profileVersion!==profile.version||!['zh','en','ja','mixed','any'].includes(identity.locale))fail('request-mismatch');
  const expected=Object.freeze({segmentId:identity.segmentId,attemptId:identity.attemptId,profileVersion:identity.profileVersion,locale:identity.locale,formatIntent:identity.formatIntent});
  const allowed=[...(profile.s3?['recognition']:[]),...(profile.s4?['filler','repetition','self-correction','punctuation']:[])];
  const terms=profile.s3?profile.terms.filter(t=>t.enabled&&(t.scope==='personal'||(t.scope==='scene'&&t.scopeId===identity.sceneId)||(t.scope==='project'&&t.scopeId===identity.projectId))&&(t.language==='any'||identity.locale==='mixed'||t.language===identity.locale)).slice(0,100).map(t=>({aliases:t.aliases,standard:t.standard,hints:t.hints,language:t.language})):[];
  const grant=Object.freeze({...d.service,purpose,approved:true,profileId:profile.id,profileVersion:profile.version,profileBinding:E.profileBinding(profile)});
  const abort=new AbortController(),ticket={abort,used:false};
  let diagnostics=Object.freeze({phase:'authorized',code:null,attempts:0});
  const record=(phase,code=null,attempts=diagnostics.attempts)=>{diagnostics=Object.freeze({phase,code,attempts})};
  active.add(ticket);
  const provider=async(request,signal)=>{
   if(!active.has(ticket)||ticket.used||abort.signal.aborted||signal?.aborted)fail('cancelled');
   ticket.used=true;
   const stop=()=>abort.abort();
   signal?.addEventListener('abort',stop,{once:true});
   let timer, timedOut=false;
   // Race both the vault and transport; even a broken adapter cannot publish a
   // late response. Only a tested native transport can guarantee no late send.
   let remove=()=>{};
   const interrupted=new Promise((_,reject)=>{
    const onAbort=()=>reject(Error(timedOut?'timeout':'cancelled'));
    abort.signal.addEventListener('abort',onAbort,{once:true});
    remove=()=>abort.signal.removeEventListener('abort',onAbort);
    timer=setTimeout(()=>{timedOut=true;abort.abort()},profile.timeoutMs);
   });
   const check=()=>{if(!active.has(ticket)||abort.signal.aborted||signal?.aborted)fail(timedOut?'timeout':'cancelled')};
   const run=async()=>{
    check();
    const data=request?.data;
    if(request?.schema!=='voice-input.refinement.edits.v1'||request.modelId!==d.service.modelId||!['segmentId','attemptId','profileVersion'].every(k=>request.identity?.[k]===expected[k])||data?.rawText!==rawText||data.locale!==expected.locale||data.formatIntent!==expected.formatIntent||data.context!==profile.context||data.userHint!==profile.prompt||JSON.stringify(data.allowed)!==JSON.stringify(allowed)||JSON.stringify(data.terms)!==JSON.stringify(terms)||!str(data.inputText,12000)||!str(request.system,10000))fail('request-mismatch');
    const body=JSON.stringify({model:d.service.modelId,messages:[{role:'system',content:request.system},{role:'user',content:JSON.stringify({schema:request.schema,identity:{segmentId:expected.segmentId,attemptId:expected.attemptId,profileVersion:expected.profileVersion},data:{rawText,inputText:data.inputText,locale:expected.locale,formatIntent:expected.formatIntent,allowed,context:profile.context,userHint:profile.prompt,terms}})}],response_format:{type:'json_object'},temperature:0,max_tokens:4096,stream:false});
    // Conservative UTF-8 upper bound, also enforced by transport.
    if(body.length*3>REQUEST_LIMIT)fail('request-limit');
    const headers={'Content-Type':'application/json','Accept':'application/json'};
    const managed=d.service.auth==='bearer'&&managedBearerTransport;
    if(d.service.auth==='bearer'&&!managed){
     let token;
     try{token=await credentials.read({deploymentId:d.id,deploymentRevision:d.revision,credentialRevision:d.credentialRevision,service:d.service},abort.signal)}catch{fail('credential-unavailable')}
     check();
     if(typeof token!=='string'||!/^[\x21-\x7e]{1,4096}$/.test(token))fail('credential-invalid');
     headers.Authorization='Bearer '+token;
     token=null;
    }
    check();
    record('requesting',null,1);
    const reply=await (managed||transport).request({endpoint:d.service.endpoint,purpose:grant.purpose,headers,body,signal:abort.signal,timeoutMs:profile.timeoutMs,maxResponseBytes:LIMIT});
    check();
    const value=decode(reply,d.service.modelId);
    // Never expose an echoed bearer credential in a review or its reasons.
    if(headers.Authorization){
     const secret=headers.Authorization.slice(7);
     const contains=v=>typeof v==='string'?v.includes(secret):v&&typeof v==='object'?Object.keys(v).some(k=>k.includes(secret)||contains(v[k])):false;
     if(contains(value))fail('credential-echo');
    }
    record('response-received');return value;
   };
   try{return await Promise.race([interrupted,run()])}
   catch(e){
    const code=timedOut?'timeout':abort.signal.aborted||signal?.aborted?'cancelled':safeCodes.has(e?.message)?e.message:'network-failed';
    record('failed',code);throw Error(code);
   }finally{clearTimeout(timer);remove();signal?.removeEventListener('abort',stop);active.delete(ticket)}
  };
  return Object.freeze({options:Object.freeze({service:d.service,grant,provider}),diagnostics:()=>diagnostics,cancel:()=>retire(ticket)});
 }
 return Object.freeze({describe,authorize,revoke});
}
module.exports={CONTRACT,createTextModelRuntime};
