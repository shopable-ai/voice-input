import {normalizeProfile,refine,type Service,type TrialIdentity} from './engine';
import type {Registration} from './nativeAdapter';
import type {Deployment,TrialTicket} from './textModel';

// The real Mac96 settings run took 291–1709 ms, including cold model loading.
// This deadline also covers resolving the live deployment and reading its credential.
export const AUTOMATIC_REFINEMENT_WAIT_MS=2400;
const PURPOSE='focused-voice-refinement';

export type AutomaticRefinementGrant=Readonly<{version:1;deploymentBinding:string}>;
export type FocusedVoiceFinal=Readonly<{
 id:string;
 payload:string;
 rawText:string;
 identity:Pick<TrialIdentity,'attemptId'|'documentId'|'documentGeneration'|'documentVersion'|'sequence'|'formatIntent'>;
}>;
type Snapshot=Readonly<{grant:AutomaticRefinementGrant|null;result:'succeeded'|'failed'|'auth-rejected'|null}>;

function serviceFields(service:Service){
 return [service.location,service.endpoint,service.modelId,service.contractId,service.auth];
}
function deploymentBinding({id,revision,credentialRevision,evidenceRef,dataPolicy,service}:Deployment){
 return JSON.stringify([id,revision,credentialRevision,evidenceRef,dataPolicy,...serviceFields(service)]);
}
export function grantForDeployment(descriptor:Deployment):AutomaticRefinementGrant{
 return Object.freeze({version:1,deploymentBinding:deploymentBinding(descriptor)});
}
export function matchesAutomaticDeployment(grant:AutomaticRefinementGrant|null,descriptor:Deployment){
 return grant?.deploymentBinding===deploymentBinding(descriptor);
}
export function matchesRefinementSelection(grant:AutomaticRefinementGrant,selection:{modelMode?:string;service:Service;focusedDictionary?:boolean}){
 // A missing flag predates dictionary support. A malformed flag cannot authorize a model.
 if(selection?.focusedDictionary!==undefined&&selection.focusedDictionary!==false)return false;
 // Drafts predating modelMode stored the selected service directly.
 if(!selection?.service||(selection.modelMode!==undefined&&selection.modelMode!=='mac96'&&selection.modelMode!=='custom'))return false;
 try{
  const binding=JSON.parse(grant.deploymentBinding),fields=serviceFields(selection.service);
  return Array.isArray(binding)&&binding.length===5+fields.length&&fields.every((value,i)=>typeof value==='string'&&value===binding[i+5]);
 }catch{return false}
}
export function readAutomaticRefinementGrant(value:string):AutomaticRefinementGrant|null{
 try{
  const grant=JSON.parse(value);
  if(grant?.version!==1||typeof grant.deploymentBinding!=='string'||!grant.deploymentBinding||grant.deploymentBinding.length>8192)return null;
  return Object.freeze({version:1,deploymentBinding:grant.deploymentBinding});
 }catch{return null}
}

// The trial's scene, project, language and sample text aren't live capture metadata.
export function captureFocusedDictionary(load:()=>string|null){
 try{
  const saved=load();
  if(!saved)return null;
  const selection=JSON.parse(saved);
  if(selection?.focusedDictionary!==true||selection.profile?.preset!=='dictionary')return null;
  return {saved,profile:normalizeProfile(selection.profile)};
 }catch{return null}
}

export async function applyFocusedDictionary(plan:NonNullable<ReturnType<typeof captureFocusedDictionary>>,
 segment:FocusedVoiceFinal,locale:'zh'|'en',readyAt:number){
 const {rawText,identity}=segment;
 const expired=()=>performance.now()-readyAt>=AUTOMATIC_REFINEMENT_WAIT_MS;
 if(expired()||rawText.length>12000)return rawText;
 // Keep quoted speech verbatim, distinguishing single quotes from apostrophes in English words.
 if(/[“”‘「」『』«»"]|(?:^|[^a-z])['’]|['’](?![a-z])/iu.test(rawText))return rawText;
 try{
  const review=await refine({rawText,identity:{...identity,segmentId:segment.id,profileVersion:plan.profile.version,
   locale,targetId:null,sceneId:'',projectId:''}},plan.profile);
  if(expired()||review.status!=='local-ready'||review.error||review.uncertain.length||review.modelCalls)return rawText;
  return review.localText;
 }catch{return rawText}
}

export class AutomaticRefinement {
 private snapshot:Snapshot={grant:null,result:null};
 private listeners=new Set<()=>void>();
 private pending=new Set<AbortController>();

 constructor(private load:(signal:AbortSignal)=>Promise<Registration|null>,private waitMs=AUTOMATIC_REFINEMENT_WAIT_MS){}

 getSnapshot=()=>this.snapshot;
 subscribe=(listener:()=>void)=>{
  this.listeners.add(listener);
  return ()=>{this.listeners.delete(listener)};
 };
 private publish(snapshot:Snapshot){
  this.snapshot=snapshot;
  for(const listener of this.listeners)listener();
 }
 setGrant(grant:AutomaticRefinementGrant|null){
  this.cancelPending();
  this.publish({grant,result:null});
 }
 cancelPending(){
  for(const attempt of this.pending)attempt.abort();
 }

 async run(grant:AutomaticRefinementGrant,segment:FocusedVoiceFinal,revokeStoredGrant:()=>void,readyAt=performance.now()):Promise<string>{
  const {rawText}=segment;
  const deadline=readyAt+this.waitMs;
  const remainingMs=()=>deadline-performance.now();
  if(this.snapshot.grant!==grant||remainingMs()<=0)return rawText;
  const abort=new AbortController();
  this.pending.add(abort);
  const active=()=>!abort.signal.aborted&&this.snapshot.grant===grant;
  let ticket:TrialTicket|undefined;
  const timeout=setTimeout(()=>abort.abort(),Math.max(1,Math.ceil(remainingMs())));
  const interrupted=new Promise<never>((_,reject)=>{
   abort.signal.addEventListener('abort',()=>reject(Error('automatic-refinement-interrupted')),{once:true});
  });
  try{
   const registration=await Promise.race([interrupted,this.load(abort.signal)]);
   if(!active())return rawText;
   if(remainingMs()<=0)throw Error('automatic-refinement-failed');
   if(!registration)throw Error('deployment-unavailable');
   const {descriptor,runtime}=registration;
   if(!matchesAutomaticDeployment(grant,descriptor)){
    this.setGrant(null);
    revokeStoredGrant();
    return rawText;
   }
   const profile=normalizeProfile({id:'focused-voice',version:descriptor.revision,preset:'custom',
    s2:false,s3:true,s4:true,timeoutMs:AUTOMATIC_REFINEMENT_WAIT_MS});
   const identity:TrialIdentity={...segment.identity,segmentId:segment.id,profileVersion:profile.version,
    locale:'mixed',targetId:null,sceneId:'',projectId:''};
   ticket=runtime.authorize({service:descriptor.service,profile,identity,rawText,approved:true,purpose:PURPOSE,independent:true});
   const review=await Promise.race([interrupted,refine({rawText,identity},profile,
    {...ticket.options,purpose:PURPOSE,signal:abort.signal,remainingMs})]);
   if(!active())return rawText;
   const diagnostics=ticket.diagnostics();
   if(diagnostics.code==='auth-rejected'){
    this.cancelPending();
    this.publish({grant:null,result:'auth-rejected'});
    revokeStoredGrant();
    return rawText;
   }
   if(remainingMs()<=0||review.error||diagnostics.phase!=='response-received')throw Error('automatic-refinement-failed');
   this.publish({grant,result:'succeeded'});
   if(review.status==='suggestion-ready'&&!review.uncertain.length&&review.suggestionText!==null)return review.suggestionText;
  }catch{
   if(this.snapshot.grant===grant&&(!abort.signal.aborted||remainingMs()<=0))this.publish({grant,result:'failed'});
  }finally{
   clearTimeout(timeout);
   ticket?.cancel();
   this.pending.delete(abort);
  }
  return rawText;
 }
}
