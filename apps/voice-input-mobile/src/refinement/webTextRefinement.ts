import {createTextModelRuntime,type Deployment,type StrictTransport} from './textModel';

// The existing URL identifies the bundled deployment and is shared with older Web bundles.
const route='/__voice_refinement/mac96';
const bridgeErrors=new Set(['credential-unavailable','credential-echo','network-tls','network-failed','timeout','response-type','response-json','response-limit']);
export async function loadWebTextRefinement(signal:AbortSignal,{focusedVoice=false}={}){
 const response=await fetch(route,{signal,redirect:'error',cache:'no-store',credentials:'omit'});
 if(!response.ok)return null;
 const descriptor:Deployment=await response.json();
 const version=encodeURIComponent(JSON.stringify([descriptor.id,descriptor.revision,descriptor.credentialRevision]));
 const managedBearerTransport:StrictTransport={
  async request({body,signal}){
   const response=await fetch(route,{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',
    headers:{'Content-Type':'application/json','X-Voice-Deployment':version,
     ...(focusedVoice?{'X-Voice-Refinement-Purpose':'focused-voice-refinement'}:{})},body,signal});
   const reply=await response.json();
   if(!response.ok)throw Error(bridgeErrors.has(reply?.error)?reply.error:'network-failed');
   if(!Number.isInteger(reply?.status)||typeof reply.contentType!=='string'||typeof reply.body!=='string')throw Error('response-schema');
   return reply;
  }
 };
 return {descriptor,runtime:createTextModelRuntime({deployments:[descriptor],managedBearerTransport})};
}
