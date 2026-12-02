import type {CandidateRequest} from './engine';

export type CandidateTiming={modelMs:number;loadMs:number;upstreamMs:number};
export type CandidateReply=CandidateTiming&{choice:number};
export type CandidateTrial={
 choose(input:CandidateRequest,signal:AbortSignal):Promise<CandidateReply>;
};

export const webCandidateTrial:CandidateTrial={
 async choose(input,signal){
  const reply=await trialRequest('/choose',input,signal);
  if(Object.keys(reply).length!==4||!Number.isSafeInteger(reply.choice)||!validTiming(reply))throw Error('response-schema');
  return {...reply,choice:reply.choice as number};
 },
};

function validTiming(value:Record<string,unknown>):value is Record<string,unknown>&CandidateTiming{
 return ['modelMs','loadMs','upstreamMs'].every(key=>typeof value[key]==='number'&&Number.isFinite(value[key])&&value[key]>=0);
}

async function trialRequest(path:'/choose'|'/warm',input:unknown,signal:AbortSignal){
 const response=await fetch('/__voice_refinement'+path,{method:'POST',redirect:'error',cache:'no-store',
  headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal});
 if(!response.ok)throw Error(response.status===504?'timeout':'provider-failed');
 const text=await response.text();
 if(text.length>1024)throw Error('response-limit');
 let value:unknown;
 try{value=JSON.parse(text)}catch{throw Error('response-json')}
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('response-schema');
 return value as Record<string,unknown>;
}

export async function warmCandidateTrial(signal:AbortSignal){
 const result=await trialRequest('/warm',{},signal);
 if(!validTiming(result))throw Error('response-schema');
 return result;
}
