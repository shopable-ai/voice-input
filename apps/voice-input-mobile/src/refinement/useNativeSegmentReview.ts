import {useEffect,useRef,useState} from 'react';
import {AppState,Platform} from 'react-native';
import {uuid} from '../core';
import type {Store} from '../storage';
import {normalizeProfile,refine,type TrialIdentity} from './engine';
import {nativeTextModel} from './nativeTextModel';
import {loadWebTextRefinement} from './webTextRefinement';
import type {NativeReviewSegment} from './nativeReviewStore';
import type {TrialTicket} from './textModel';
import {refinementFailure,type Status} from './modelFailure';

const isWeb=Platform.OS==='web';
export const segmentReviewAvailable=isWeb||Platform.OS==='android'&&!!nativeTextModel;
export type SegmentConsent={endpoint:string;model:string;policy:string;confirm:()=>void};

export function useNativeSegmentReview(store:React.RefObject<Store|null>){
 const [statuses,setStatuses]=useState<Record<string,Status>>({});
 const attempts=useRef(new Map<string,AbortController>());
 const epoch=useRef(0);
 const mounted=useRef(false);
 const update=(id:string,status:Status)=>{if(mounted.current)setStatuses(previous=>({...previous,[id]:status}))};
 useEffect(()=>{
  if(!segmentReviewAvailable)return;
  mounted.current=true;
  function revoke(){
   epoch.current++;
   nativeTextModel?.revoke();
   for(const controller of attempts.current.values())controller.abort();
  }
  const listener=AppState.addEventListener('change',value=>{if(value!=='active')revoke()});
  return()=>{mounted.current=false;listener.remove();revoke()};
 },[]);

 async function prepare(row:NativeReviewSegment,signal:AbortSignal,refresh:()=>void):Promise<SegmentConsent|undefined>{
  const local=store.current;
  if(!local||!row.range||attempts.current.has(row.id)||AppState.currentState!=='active')return;
  const session=epoch.current;
  const active=()=>!signal.aborted&&epoch.current===session&&AppState.currentState==='active'&&store.current===local;
  let registration;
  try{registration=isWeb?await loadWebTextRefinement(signal):await nativeTextModel?.load()}
  catch{if(active())update(row.id,isWeb?refinementFailure('network-failed'):refinementFailure('credential-unavailable'));return}
  if(!active())return;
  if(!registration){update(row.id,{busy:false,message:isWeb?'请选择 Mac96 网关，再保存配置。':'请先在设置中登记电脑的 HTTPS 文本服务。',settings:true});return}
  const {descriptor,runtime}=registration;
  const {service}=descriptor;
  function serviceSelected(){
   if(!isWeb||!local)return true;
   try{return !!runtime.describe(JSON.parse(local.refinementDraft()??'null')?.service)}catch{return false}
  }
  if(!serviceSelected()){update(row.id,{busy:false,message:'请选择 Mac96 网关，再保存配置。',settings:true});return}
  // Keep this grant scoped to the selected transcript. A settings trial may include a glossary.
  const profile=normalizeProfile({id:'mobile-segment',version:descriptor.revision,preset:'custom',s2:false,s3:true,s4:true,timeoutMs:5000});
  const documentId=local.docId;
  const identity:TrialIdentity={segmentId:row.id,attemptId:uuid(),documentId,documentVersion:row.documentVersion,
   documentGeneration:row.documentGeneration,sequence:row.sequence,profileVersion:profile.version,formatIntent:row.format,locale:'mixed',targetId:null,sceneId:'',projectId:''};
  let confirmed=false;
  return {endpoint:service.endpoint,model:service.modelId,policy:descriptor.dataPolicy,confirm(){
   if(confirmed||attempts.current.has(row.id))return;
   confirmed=true;
   if(!active()||!serviceSelected()){
    update(row.id,refinementFailure('cancelled'));return;
   }
   void run();
  }};

  async function run(){
   if(!local)return;

   const abort=new AbortController();
   attempts.current.set(row.id,abort);
   update(row.id,{busy:true,message:'正在修复'});
   let ticket:TrialTicket|undefined;
   try{
    const current=local.nativeReview.list(documentId).find(item=>item.id===row.id);
    if(!current?.range||current.rawText!==row.rawText||current.documentGeneration!==row.documentGeneration||
       current.finalRevision!==row.finalRevision||current.currentRevision!==row.currentRevision||current.choice||current.review){
     update(row.id,{busy:false,message:'文稿已变化，仍可复制原文'});refresh();return;
    }
    ticket=runtime.authorize({service,profile,identity,rawText:row.rawText,approved:true,purpose:'text-refinement-trial',independent:true});
    const review=await refine({rawText:row.rawText,identity},profile,{...ticket.options,signal:abort.signal});
    const code=review.error==='timeout'?'timeout':ticket.diagnostics().code??review.error;
    if(abort.signal.aborted||epoch.current!==session||store.current!==local){update(row.id,refinementFailure('cancelled'));return}
    if(code||!['suggestion-ready','needs-review'].includes(review.status)){update(row.id,refinementFailure(code));return}
    local.nativeReview.attach(documentId,row.id,review);
    update(row.id,{busy:false,message:''});refresh();
   }catch{update(row.id,refinementFailure(ticket?.diagnostics().code??'cancelled'))}
   finally{ticket?.cancel();attempts.current.delete(row.id)}
  }
 }

 function cancel(id:string){attempts.current.get(id)?.abort()}
 function clearStatus(id:string){if(!attempts.current.has(id))update(id,{busy:false,message:''})}
 function choose(row:NativeReviewSegment,choice:'raw'|'suggestion',refresh:()=>void){
  const local=store.current;
  if(!local)return false;
  try{
   cancel(row.id);
   local.nativeReview.choose(local.docId,row.id,choice,row.review,row.currentRevision);
   update(row.id,{busy:false,message:''});refresh();return true;
  }catch{update(row.id,{busy:false,message:'文稿已变化，仍可复制原文'});refresh();return false}
 }
 return {statuses,prepare,cancel,choose,clearStatus};
}
