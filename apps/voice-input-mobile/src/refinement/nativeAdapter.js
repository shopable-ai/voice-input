'use strict';
const {CONTRACT,createTextModelRuntime}=require('./textModel');
const {validateService}=require('./engine');
const allowedErrors=new Set(['cancelled','timeout','request-mismatch','request-limit','credential-unavailable','credential-invalid','network-tls','network-failed','redirect-rejected','auth-rejected','rate-limited','http-failed','response-limit','response-type','response-json','response-schema']);
const fail=code=>{throw Error(code)};
const sameService=(a,b)=>['location','endpoint','modelId','contractId','auth'].every(k=>a?.[k]===b?.[k]);
const nonempty=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;

// Only app settings may provision one explicitly user-attested deployment.
// The native bridge stores one descriptor + credential atomically. Neither
// metadata nor a successful save is consent to transfer any transcript.
function createNativeModelManager(native,newId){
 let current=null,busy=false,loading=null;
 const revoke=()=>current?.runtime.revoke();
 const retire=()=>{revoke();current=null};
 function entry(binding){
  const d=JSON.parse(binding),service=validateService(d.service);
  const descriptor=Object.freeze({id:d.id,revision:d.revision,credentialRevision:d.credentialRevision,evidenceRef:d.evidenceRef,dataPolicy:d.dataPolicy,service});
  if(Object.keys(d).length!==6||Object.keys(d.service).length!==5)fail('deployment-unverified');
  const e={runtime:null};
  const check=signal=>{if(current!==e||busy||signal?.aborted)fail('cancelled')};
  const transport={async request(input){
   check(input.signal);
   if(input.endpoint!==service.endpoint)fail('request-mismatch');
   const id=newId();
   // Existing native binaries only expose the unmarked request reservation.
   const reserved=input.purpose==='focused-voice-refinement' && typeof native.reserveFocusedVoice==='function'
    ? native.reserveFocusedVoice(id) : native.reserve(id);
   if(!reserved)fail('network-failed');
   const cancel=()=>{try{native.cancel(id)}catch{}};
   input.signal.addEventListener('abort',cancel,{once:true});
   try{
    check(input.signal);
    const response=await native.request(id,binding,input.endpoint,input.headers.Authorization||'',input.body,input.timeoutMs,input.maxResponseBytes);
    check(input.signal);
    if(response?.error)fail(allowedErrors.has(response.error)?response.error:'network-failed');
    return {status:response?.status,contentType:response?.contentType,body:response?.body};
   }finally{input.signal.removeEventListener('abort',cancel);cancel()}
  }};
  const credentials={async read(b,signal){
   check(signal);
   if(b.deploymentId!==d.id||b.deploymentRevision!==d.revision||b.credentialRevision!==d.credentialRevision||!sameService(b.service,service))fail('credential-unavailable');
   const token=await native.read(binding);
   check(signal);
   return token;
  }};
  e.runtime=createTextModelRuntime({deployments:[descriptor],transport,credentials});
  const runtime=Object.freeze({
   describe(s){check();return e.runtime.describe(s)},
   authorize(input){check();return e.runtime.authorize(input)},
   revoke(){e.runtime.revoke()}
  });
  e.registration=Object.freeze({descriptor,runtime});
  return e;
 }
 async function operation(work){
  if(busy)fail('configuration-busy');
  retire();busy=true;
  try{return await work()}catch{retire();fail('credential-unavailable')}finally{busy=false}
 }
 return Object.freeze({
  revoke,
  async load(){
   if(loading)return loading;
   if(current&&!busy)return current.registration;
   loading=operation(async()=>{
   const binding=await native.load();
   if(binding===null||binding===undefined)return null;
   const e=entry(binding);current=e;return e.registration;
   });
   try{return await loading}finally{loading=null}
  },
  async save({service:input,evidenceRef,dataPolicy,secret,attested}){
   if(attested!==true)fail('deployment-unverified');
   const service=validateService(input);
   if(service.contractId!==CONTRACT||!['bearer','none'].includes(service.auth)||!nonempty(evidenceRef,300)||!nonempty(dataPolicy,1000))fail('deployment-unverified');
   if(typeof secret!=='string'||(service.auth==='none'?secret!=='':!/^[\x21-\x7e]{1,4096}$/.test(secret)))fail('credential-invalid');
   // No secret or unrecognized property in descriptor. Do not use caller's
   // provided version: any update rotates all three binding identifiers.
   const descriptor={id:newId(),revision:newId(),credentialRevision:newId(),evidenceRef:evidenceRef.trim(),dataPolicy:dataPolicy.trim(),service};
   const binding=JSON.stringify(descriptor);
   if(secret&&binding.includes(secret))fail('credential-invalid');
   const e=entry(binding);
   return operation(async()=>{await native.save(binding,secret);current=e;return e.registration});
  },
  async remove(){return operation(async()=>{await native.remove();return null})}
 });
}
module.exports={createNativeModelManager};
