import React,{useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Alert,AppState,Platform,Pressable,StyleSheet,Switch,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {renderAppend,uuid,type Format} from '../core';
import {translate,formatLabel,type Locale} from '../i18n';
import {PRESETS,normalizeProfile,validateService,refine,choose,protectedSpans,type Profile,type Preset,type Term,type Scope,type TextLocale,type Service,type Review,type Selection} from './engine';
import {CONTRACT,type Diagnostics,type TextModelRuntime,type TrialTicket} from './textModel';
import type {NativeModelManager,Registration} from './nativeAdapter';
import {focusRefinementControl} from './nativeTextModel';
import {refinementFailure} from './modelFailure';
import {loadWebTextRefinement} from './webTextRefinement';
import {grantForDeployment,matchesAutomaticDeployment,matchesRefinementSelection,type AutomaticRefinement,type AutomaticRefinementGrant} from './automaticRefinement';
type ModelMode='none'|'mac96'|'custom';
type Draft={profile:Profile;focusedDictionary?:boolean;modelMode:ModelMode;service:Service;sceneId:string;projectId:string;textLocale:TextLocale};
const emptyService:Service={location:'local',endpoint:'',modelId:'',contractId:CONTRACT,auth:'none'};
const mac96Example:Service={...emptyService,endpoint:'https://mac96.example.test:19443/v1/chat/completions',modelId:'qwen2.5:1.5b',auth:'bearer'};
const initial=():Draft=>({profile:{id:'mobile-default',version:'initial',preset:'raw',s2:false,s3:false,s4:false,terms:[],context:'',prompt:'',timeoutMs:2000,failure:'review'},modelMode:'none',service:emptyService,sceneId:'',projectId:'',textLocale:'mixed'});
const sameService=(a:Service,b:Service)=>a.endpoint===b.endpoint&&a.modelId===b.modelId&&a.contractId===b.contractId&&a.auth===b.auth&&a.location===b.location;
type ModelField='endpoint'|'modelId'|'auth';
function checkModelFields(service:Service):{service:Service}|{field:ModelField;key:string}{
 const address=service.endpoint.trim(),modelId=service.modelId.trim();
 if(!address)return {field:'endpoint',key:'请输入模型接口地址。'};
 if(/[?#]/.test(address)||/^https:\/\/[^/]*@/i.test(address))return {field:'endpoint',key:'模型地址不能包含账号、密码、查询参数或片段。'};
 const invalidAddress={field:'endpoint',key:'请输入有效的 HTTPS 模型接口地址。'} as const;
 // React Native's URL parser does not validate authority or normalize default ports.
 const match=/^https:\/\/(\[[a-f\d:]+\]|[a-z\d.-]+)(?::(\d{1,5}))?(\/[^\s\\%]*)?$/i.exec(address);
 if(!match)return invalidAddress;
 const [,host,portText,path]=match,port=portText===undefined?443:Number(portText);
 const validHost=host.startsWith('[')||(host.length<=253&&host.replace(/\.$/,'').split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)));
 if(!validHost||port<1||port>65535)return invalidAddress;
 if(path!=='/chat/completions'&&path!=='/v1/chat/completions')return {field:'endpoint',key:'请输入以 /v1/chat/completions 或 /chat/completions 结尾的完整地址。'};
 if(!modelId||/[\u0000-\u001f\u007f]/.test(modelId))return {field:'modelId',key:'请输入有效的模型 ID。'};
 if(service.location==='company'&&service.auth!=='bearer')return {field:'auth',key:'公司服务需要 Bearer 认证。'};
 const endpoint='https://'+host.toLowerCase()+(port===443?'':':'+port)+path;
 try {
  const url=new URL(endpoint);
  return {service:{...service,endpoint:url.href,modelId,contractId:CONTRACT}};
 } catch {return invalidAddress}
}
function readDraft(load:()=>string|null):Draft|null{
 try{
  const data=load();if(data===null)return null;
  const d=JSON.parse(data),profile=normalizeProfile(d.profile);
  const service=d.service,valid=(s:unknown,n:number)=>typeof s==='string'&&s.length<=n;
  if(!service||!['local','company'].includes(service.location)||!['none','bearer','native'].includes(service.auth)||!valid(service.endpoint,500)||!valid(service.modelId,150)||!valid(service.contractId,120)||!valid(d.sceneId,100)||!valid(d.projectId,100)||!['zh','en','ja','mixed','any'].includes(d.textLocale))throw Error('invalid-draft');
  // Explicit whitelist; no grant or credential can be loaded or saved.
  const modelMode:ModelMode=d.modelMode==='mac96'||d.modelMode==='custom'||d.modelMode==='none'?d.modelMode:service.endpoint||service.modelId?'custom':'none';
  return {profile,modelMode,focusedDictionary:profile.preset==='dictionary'&&d.focusedDictionary===true,
   service:{location:service.location,endpoint:service.endpoint,modelId:service.modelId,contractId:service.contractId,auth:service.auth},sceneId:d.sceneId,projectId:d.projectId,textLocale:d.textLocale};
 }catch{return initial()}
}
const presets:ReadonlyArray<[Preset,string]>=[['raw','原样输入'],['dictionary','个人错词纠正'],['context','上下文 AI 纠错'],['clean','AI 纠错 + 口语清理'],['custom','自定义组合']];
const scopes:ReadonlyArray<[Scope,string]>=[['personal','个人'],['scene','场景'],['project','项目']];
const languages:ReadonlyArray<[TextLocale,string]>=[['zh','中文'],['en','English'],['ja','日本語'],['mixed','中英混合文本'],['any','不限']];
const trialSamples = {
 combo: {label:'术语、口语和原样保留项', text:'嗯，先先核对库伯内提斯，再记录 Kubernetis 的状态。不要改 30s 和 /tmp/sample，保留代码 \x60timeout=30s\x60。'},
 disfluency: { label:'语气词和重复', text:'嗯，我想，呃，先先把 React Native 的语音识别接上。' },
 multilingual: { label:'中英混说术语', text:'把 Kubernetis 的 deployment 和 config map 写到马克当文档里。' },
 selfCorrection: { label:'明显口误', text:'先把它放在首页，不对，不放首页，放到设置里面。' },
 protected: { label:'数字、否定、代码和路径', text:'不要改 API v2 的 timeout=30s，路径 /apps/voice-input-mobile/src/App.tsx。' },
 ambiguous: { label:'语境不足的疑似错词', text:'识别出来的是三峡，但我不确定这里指的是哪个专业术语。' },
};
type TrialSample = keyof typeof trialSamples;
const optionalStages = [
 { key:'s2', code:'S2', title:'本地词库纠错', description:'已确认的别名、术语和限定范围规则；离线执行', state:'本地' },
 { key:'s3', code:'S3', title:'上下文 AI 识别修复', description:'纠正发音误识别、同音词、英文术语和明确口误；保留原语言', state:'可选 AI' },
 { key:'s4', code:'S4', title:'口语与表达清理', description:'清理无意义填充、重复和废弃半句；保留有效自我修正', state:'可选 AI' },
] as const;
type MessageArea = 'model' | 'dictionary' | 'trial' | 'save';
const newTerm=():Term=>({id:'',version:'',source:'user-confirmed',enabled:true,confirmed:true,scope:'personal',scopeId:'',language:'any',match:'context',priority:50,standard:'',aliases:[],hints:[]});
type InputHandle=React.ComponentRef<typeof TextInput>;
function Field({label,value,onChange,maxLength=2000,multiline=false,trialInput=false,inputRef,error,url=false}:{label:string;value:string;onChange:(value:string)=>void;maxLength?:number;multiline?:boolean;trialInput?:boolean;inputRef?:React.Ref<InputHandle>;error?:string;url?:boolean}){
 const errorId=React.useId();
 return <View style={trialInput?s.trialField:s.fieldWrap}>
  <Text style={s.label}>{label}</Text>
  <TextInput ref={inputRef} accessibilityLabel={label} accessibilityHint={error} value={value} onChangeText={onChange} autoCorrect={false} autoCapitalize="none"
   keyboardType={url?'url':'default'} autoComplete={url?'off':undefined} {...(Platform.OS==='web'&&error&&{'aria-invalid':true,'aria-describedby':errorId})}
   multiline={multiline} maxLength={maxLength} style={[s.field,multiline&&s.multiline,trialInput&&s.trialInput]}/>
  {error&&<Text nativeID={errorId} accessibilityRole="alert" accessibilityLiveRegion="assertive" style={s.automaticError}>{error}</Text>}
 </View>;
}
function Choice({label,selected,onPress}:{label:string;selected?:boolean;onPress:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityState={selected===undefined?undefined:{selected}} aria-pressed={selected}
  onPress={onPress} style={[s.choice,selected&&s.selected]}><Text style={s.choiceText}>{label}</Text></Pressable>;
}
function Select<Value extends string>({label,value,items,onChange,inline=false,stack=false,focusRequested=false}:{
 label:string;value:Value;items:ReadonlyArray<readonly [Value,string]>;onChange:(value:Value)=>void;inline?:boolean;stack?:boolean;focusRequested?:boolean;
}){
 const [expanded,setExpanded] = useState(false);
 const webSelect=useRef<HTMLSelectElement>(null);
 const nativeSelect=useRef<React.ComponentRef<typeof View>>(null);
 useEffect(()=>{
  if(!focusRequested)return;
  const frame=requestAnimationFrame(()=>{
   webSelect.current?.scrollIntoView({block:'nearest'});webSelect.current?.focus({preventScroll:true});
   if(nativeSelect.current)focusRefinementControl(nativeSelect.current);
  });
  return()=>cancelAnimationFrame(frame);
 },[focusRequested]);
 const selected=items.find(([id])=>id===value)?.[1];
 return <View>
  <View style={inline&&!stack?s.selectRow:s.selectColumn}>
   <Text style={s.label}>{label}</Text>
   {Platform.OS==='web'?<select ref={webSelect} aria-label={label} value={value} style={{
    appearance:'none',background:'linear-gradient(45deg,transparent 50%,#34594c 50%) right 14px center/5px 5px no-repeat,linear-gradient(135deg,#34594c 50%,transparent 50%) right 9px center/5px 5px no-repeat #fff',
    border:'1px solid #cbd6d8',borderRadius:8,boxSizing:'border-box',
    color:'#202b32',font:'inherit',fontSize:'14px',minHeight:44,minWidth:0,padding:'8px 30px 8px 8px',flex:1,width:'100%',
   }} onChange={event=>{
    const next=items.find(([id])=>id===event.currentTarget.value);
    if(next)onChange(next[0]);
   }}>
    {items.map(([id,caption])=><option key={id} value={id}>{caption}</option>)}
   </select>:<Pressable ref={nativeSelect} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{text:selected}}
    accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)} style={s.selectButton}>
    <Text style={s.selectValue}>{selected}</Text><Text aria-hidden style={s.caret}>{expanded?'▴':'▾'}</Text>
   </Pressable>}
  </View>
  {expanded&&<View accessibilityRole="radiogroup" accessibilityLabel={label} style={s.selectOptions}>
   {items.map(([id,caption])=><Pressable key={id} accessibilityRole="radio" accessibilityState={{checked:value===id}}
    style={[s.selectOption,value===id&&s.selected]} onPress={()=>{onChange(id);setExpanded(false)}}>
    <Text style={s.choiceText}>{caption}</Text>
   </Pressable>)}
  </View>}
 </View>;
}
function Stage({code,title,description,state,compact,stack,checked,onToggle,unavailable=false}:{
 code:string;title:string;description:string;state:string;compact:boolean;stack:boolean;checked?:boolean;onToggle?:()=>void;unavailable?:boolean;
}){
 const card=[s.stage,compact&&s.compactStage,!onToggle&&s.lockedStage,unavailable&&s.unavailableStage];
 const stateText=<Text style={[s.stageState,compact&&!stack&&s.compactState,stack&&s.stackedState]}>{state}</Text>;
 const content=<>
  {onToggle&&<View pointerEvents="none" style={[s.checkbox,checked&&s.checkedBox]}>{checked&&<View style={s.checkmark}/>}</View>}
  <Text style={[s.stageCode,compact&&s.compactCode,!onToggle&&s.lockedCode]}>{code}</Text>
  <View style={s.stageCopy}>
   <Text style={s.stageTitle}>{title}</Text>
   <Text style={[s.stageDescription,compact&&!stack&&s.compactDescription]}>{description}</Text>
   {stack&&stateText}
  </View>
  {!stack&&stateText}
 </>;
 if(!onToggle)return <View style={card}>{content}</View>;
 return <Pressable accessibilityRole="checkbox" accessibilityLabel={code+' · '+title}
  accessibilityHint={description+' · '+state} accessibilityState={{checked}} aria-checked={checked}
  {...(Platform.OS==='web'&&{onKeyDown:(input:unknown)=>{
   const event=input as React.KeyboardEvent<HTMLElement>;
   if(event.key!==' ')return;
   event.preventDefault();
   if(!event.repeat)onToggle();
  }})}
  onPress={onToggle} style={card}>{content}</Pressable>;
}
function Disclosure({label,expanded,onPress,summary}:{label:string;expanded:boolean;onPress:()=>void;summary?:string}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={summary} accessibilityState={{expanded}} onPress={onPress} style={s.disclosure}>
  <Text aria-hidden style={s.caret}>{expanded?'▾':'▸'}</Text>
  <View style={s.stageCopy}><Text style={s.disclosureLabel}>{label}</Text>{summary&&<Text style={s.help}>{summary}</Text>}</View>
 </Pressable>;
}
const noAutomaticRefinement={grant:null,result:null} as const;
const readNoAutomaticRefinement=()=>noAutomaticRefinement;
const subscribeNoAutomaticRefinement=()=>()=>{};
export function RefinementPanel({locale,load,save,modelRuntime:injectedRuntime,nativeModel,automaticRefinement,saveAutomaticRefinement,focusModelSettings=false,onOpenSegmentReview}:{
 locale:Locale;load:()=>string|null;save:(value:string)=>void;modelRuntime?:TextModelRuntime;nativeModel?:NativeModelManager;
 automaticRefinement?:AutomaticRefinement;saveAutomaticRefinement?:(grant:AutomaticRefinementGrant|null)=>void;
 focusModelSettings?:boolean;onOpenSegmentReview?:()=>void;
}){
 const t=(key:string)=>translate(locale,key);
 const {width,fontScale}=useWindowDimensions();
 const compact=width<=360;
 const stack=fontScale>=1.5;
 const [savedDraft,setSavedDraft]=useState(()=>readDraft(load));
 const [draft,setDraft]=useState<Draft>(()=>savedDraft??initial());
 const [message,setMessage]=useState<{key:string;area:MessageArea}|null>(null);
 const [showModelSettings,setShowModelSettings]=useState(focusModelSettings);
 const [modelIssue,setModelIssue]=useState<{field:ModelField;key:string}|null>(null);
 const modelEndpoint=useRef<InputHandle>(null),modelId=useRef<InputHandle>(null);
 const customModel=useRef(draft.modelMode==='custom'?draft.service:emptyService);
 const [showDictionary,setShowDictionary]=useState(false);
 const [showTrialOptions,setShowTrialOptions]=useState(false);
 const [showAdvanced,setShowAdvanced]=useState(false);
 const [showAutomatic,setShowAutomatic]=useState(false);
 const [sample,setSample]=useState<TrialSample|''>('');
 const [editing,setEditing]=useState<Term|null>(null),[aliasText,setAliasText]=useState(''),[hintText,setHintText]=useState(''),[priority,setPriority]=useState('50');
 const [raw,setRaw]=useState(''),[format,setFormat]=useState<Exclude<Format,'cancel'>>('plain'),[review,setReview]=useState<Review|null>(null),[selection,setSelection]=useState<Selection|null>(null),[running,setRunning]=useState(false);
 const generation=useRef(0);
 const [registered,setRegistered]=useState<Registration|null>(null),[credentialWorking,setCredentialWorking]=useState(!!nativeModel);
 const [webModel,setWebModel]=useState<Awaited<ReturnType<typeof loadWebTextRefinement>>>(null);
 const [webConsent,setWebConsent]=useState(false);
 const [automaticConsent,setAutomaticConsent]=useState<Registration|null>(null);
 const [automaticError,setAutomaticError]=useState(false);
 const [automaticNotice,setAutomaticNotice]=useState<string|null>(null);
 const automaticSwitch=useRef<HTMLButtonElement>(null);
 const nativeAutomaticSwitch=useRef<React.ComponentRef<typeof Switch>>(null);
 const automaticConsentIntro=useRef<HTMLDivElement>(null);
 const nativeAutomaticConsentHeading=useRef<React.ComponentRef<typeof Text>>(null);
 const {grant:automaticGrant,result:automaticResult}=useSyncExternalStore(
  automaticRefinement?.subscribe??subscribeNoAutomaticRefinement,
  automaticRefinement?.getSnapshot??readNoAutomaticRefinement,
  readNoAutomaticRefinement,
 );
 const registration=Platform.OS==='web'?webModel:registered;
 const automaticDeployment=registration&&(!savedDraft||matchesRefinementSelection(grantForDeployment(registration.descriptor),savedDraft))?registration:null;
 const canAuthorizeModel=!!automaticDeployment&&!draft.focusedDictionary;
 const pendingAutomaticConsent=canAuthorizeModel&&automaticConsent===automaticDeployment&&!automaticGrant?automaticConsent:null;
 useEffect(()=>{
  if(!pendingAutomaticConsent)return;
  if(Platform.OS==='web')automaticConsentIntro.current?.focus();
  else if(nativeAutomaticConsentHeading.current)focusRefinementControl(nativeAutomaticConsentHeading.current);
 },[pendingAutomaticConsent]);
 const [secret,setSecret]=useState(''),[evidenceRef,setEvidenceRef]=useState(''),[dataPolicy,setDataPolicy]=useState('');
 const credentialBusy=useRef(!!nativeModel),mounted=useRef(false);
 const modelRuntime=injectedRuntime??registered?.runtime??webModel?.runtime;
 const supportsRemoteTrial=!!(nativeModel||injectedRuntime||webModel);
 const registrationDirty=!!(secret||evidenceRef||dataPolicy);
 const persistAutomaticGrant=useCallback((grant:AutomaticRefinementGrant|null)=>{
  if(!automaticRefinement||!saveAutomaticRefinement){setAutomaticError(true);return false}
  try{saveAutomaticRefinement(grant)}catch{setAutomaticError(true);return false}
  automaticRefinement.setGrant(grant);
  setAutomaticError(false);
  return true;
 },[automaticRefinement,saveAutomaticRefinement]);
 useEffect(()=>{
  mounted.current=true;
  let current=true;
  if(nativeModel){
   credentialBusy.current=true;setCredentialWorking(true);
   void nativeModel.load().then(v=>{
    if(!current)return;
    setRegistered(v);
    if(v&&generation.current<=1)setDraft(d=>d.profile.version==='initial'&&d.modelMode==='none'
     ?{...d,modelMode:'custom',service:v.descriptor.service}:d);
   }).catch(()=>{if(current)setMessage({key:'安全存储不可用',area:'model'})}).finally(()=>{if(current){credentialBusy.current=false;setCredentialWorking(false)}});
  }
  return()=>{current=false;mounted.current=false};
 },[nativeModel]);
 useEffect(()=>{
  if(Platform.OS!=='web'||injectedRuntime)return;
  const controller=new AbortController();
  void loadWebTextRefinement(controller.signal).then(model=>{
   if(controller.signal.aborted)return;
   setWebModel(model);
   if(model)setDraft(d=>d.modelMode==='mac96'?{...d,service:model.descriptor.service}:d);
  }).catch(()=>{});
  return()=>controller.abort();
 },[injectedRuntime]);
 useEffect(()=>{
  if(!automaticRefinement||!saveAutomaticRefinement||!registration)return;
  const grant=automaticRefinement.getSnapshot().grant;
  if(!grant)return;
  const {runtime,descriptor}=registration;
  let verified;
  try{verified=runtime.describe(descriptor.service)}catch{return}
  if(!matchesAutomaticDeployment(grant,verified)&&persistAutomaticGrant(null)){
   setAutomaticNotice('模型登记已变更，旧授权已撤回。');
  }
 },[automaticRefinement,saveAutomaticRefinement,registration,automaticGrant,persistAutomaticGrant]);
 const [diagnostics,setDiagnostics]=useState<Diagnostics|null>(null);
 const [lastConnection,setLastConnection]=useState<{runtime:TextModelRuntime;service:Service;elapsedMs:number}|null>(null);
 const cancelTrial=useRef<AbortController|null>(null);
 useEffect(()=>{
  generation.current++;cancelTrial.current?.abort();cancelTrial.current=null;setReview(null);setSelection(null);setDiagnostics(null);setRunning(false);
  const sub=AppState.addEventListener('change',state=>{if(state!=='active'){generation.current++;cancelTrial.current?.abort();cancelTrial.current=null;setSecret('');setWebConsent(false);setAutomaticConsent(null);setReview(null);setSelection(null);setDiagnostics(null);setRunning(false)}});
  return()=>{sub.remove();generation.current++;cancelTrial.current?.abort()};
 },[modelRuntime]);
 function notice(area:MessageArea){return message?.area===area&&<Text accessibilityLiveRegion="polite" style={s.help}>{t(message.key)}</Text>}
 function invalidate(){generation.current++;cancelTrial.current?.abort();cancelTrial.current=null;setWebConsent(false);setDiagnostics(null);setReview(null);setSelection(null);setRunning(false);setMessage(null)}
 function closeAutomaticConsent(){
  setAutomaticConsent(null);
  if(Platform.OS==='web')automaticSwitch.current?.focus();
  else if(pendingAutomaticConsent&&nativeAutomaticSwitch.current)focusRefinementControl(nativeAutomaticSwitch.current);
 }
 function toggleAutomatic(value:boolean){
  if(!mounted.current||!automaticRefinement||!saveAutomaticRefinement||AppState.currentState!=='active')return;
  setAutomaticError(false);setAutomaticNotice(null);
  if(automaticRefinement.getSnapshot().grant){
   if(!value&&persistAutomaticGrant(null))closeAutomaticConsent();
  }else if(pendingAutomaticConsent){
   closeAutomaticConsent();
  }else if(value&&canAuthorizeModel&&!credentialBusy.current){
   setAutomaticConsent(automaticDeployment);
  }
 }
 function confirmAutomatic(){
  if(!mounted.current||!automaticRefinement||automaticRefinement.getSnapshot().grant||!pendingAutomaticConsent||
   AppState.currentState!=='active'||credentialBusy.current)return;
  const {descriptor,runtime}=pendingAutomaticConsent;
  const grant=grantForDeployment(descriptor);
  try{
   if(!matchesAutomaticDeployment(grant,runtime.describe(descriptor.service)))throw Error('deployment-changed');
  }catch{
   setAutomaticNotice('暂时无法核对已核验模型。');closeAutomaticConsent();return;
  }
  if(persistAutomaticGrant(grant))closeAutomaticConsent();
 }
 function update(value:Draft){invalidate();setDraft(value)}
 function profile(p:Partial<Profile>){
  const next={...draft.profile,...p};
  update({...draft,profile:next,focusedDictionary:next.preset==='dictionary'&&draft.focusedDictionary});
 }
 function chooseModel(mode:ModelMode){
  if(draft.modelMode==='custom')customModel.current=draft.service;
  setModelIssue(null);setLastConnection(null);setSecret('');setEvidenceRef('');setDataPolicy('');
  update({...draft,modelMode:mode,service:mode==='mac96'?(webModel?.descriptor.service??mac96Example):mode==='custom'?customModel.current:emptyService,
   profile:mode==='mac96'&&webModel?{...draft.profile,timeoutMs:5000}:draft.profile});
 }
 function service(p:Partial<Service>){
  setModelIssue(null);setLastConnection(null);setSecret('');setEvidenceRef('');setDataPolicy('');
  update({...draft,modelMode:'custom',service:{...draft.service,...p}});
 }
 function handleModelIssue(issue:{field:ModelField;key:string}){
  setModelIssue(issue);setMessage(null);setShowModelSettings(true);
  if(issue.field==='auth')return;
  requestAnimationFrame(()=>{
   const input=(issue.field==='endpoint'?modelEndpoint:modelId).current;
   if(Platform.OS==='web') (input as unknown as HTMLElement|null)?.scrollIntoView({block:'center'});
   input?.focus();
  });
 }
 function configureNative(){
  if(!nativeModel||credentialBusy.current||running)return;
  const fields=checkModelFields(draft.service);
  if('field' in fields){handleModelIssue(fields);return}
  try{
   const checked=validateService(fields.service);
   if(checked.contractId!==CONTRACT||!['bearer','none'].includes(checked.auth)||!evidenceRef.trim()||!dataPolicy.trim()||(checked.auth==='bearer'&&!secret))throw Error('missing-configuration');
   const seq=generation.current;
   Alert.alert(t('登记已核验服务'),t('确认您已独立核实地址、模型、协议、认证、TLS 和数据保留政策，并获准使用此服务。保存不会发送文本。')+'\n\n'+checked.endpoint+'\n'+checked.modelId,[
    {text:t('取消'),style:'cancel'},
    {text:t('确认登记'),onPress:()=>{if(generation.current===seq&&AppState.currentState==='active')void writeNative(checked)}}
   ]);
  }catch{setMessage({key:'请填写已核验服务资料和凭据',area:'model'})}
 }
 async function writeNative(serviceToRegister:Service|null){
  if(!nativeModel||credentialBusy.current)return;
  setAutomaticConsent(null);
  if(automaticRefinement?.getSnapshot().grant){
   if(!persistAutomaticGrant(null)){
    setMessage({key:'自动修复授权撤回失败，模型登记未更改。',area:'model'});return;
   }
   setAutomaticNotice('自动修复授权已撤回。');
  }
  credentialBusy.current=true;setCredentialWorking(true);invalidate();setRegistered(null);
  const seq=generation.current;
  const token=secret;setSecret('');
  try{
   const result=serviceToRegister?await nativeModel.save({service:serviceToRegister,evidenceRef,dataPolicy,secret:serviceToRegister.auth==='none'?'':token,attested:true}):await nativeModel.remove();
   if(mounted.current){
    setRegistered(result);setEvidenceRef('');setDataPolicy('');
    if(result&&generation.current===seq)setDraft(d=>({...d,service:result.descriptor.service}));
    setMessage({key:serviceToRegister?'已登记服务并安全保存凭据；尚未授权文本传输':'已删除安全凭据与登记',area:'model'});
   }
  }catch{if(mounted.current)setMessage({key:'安全存储或服务登记失败；本次未授权传输',area:'model'})}
  finally{credentialBusy.current=false;if(mounted.current)setCredentialWorking(false)}
 }
 function removeNative(){
  if(!nativeModel||credentialBusy.current)return;
  const seq=generation.current;
  Alert.alert(t('删除安全凭据与登记？'),t('删除后必须重新登记，且旧授权失效。'),[
   {text:t('取消'),style:'cancel'},{text:t('删除'),style:'destructive',onPress:()=>{if(generation.current===seq&&AppState.currentState==='active')void writeNative(null)}}
  ]);
 }
 function preset(p:Preset){if(p==='custom'){profile({preset:p});return}const [s2,s3,s4]=PRESETS[p];profile({preset:p,s2,s3,s4})}
 function toggle(k:'s2'|'s3'|'s4',v:boolean){profile({preset:'custom',[k]:v})}
 function startEdit(term:Term){invalidate();setShowDictionary(true);setEditing({...term});setAliasText(term.aliases.join('\n'));setHintText(term.hints.join('\n'));setPriority(String(term.priority))}
 function commitTerm(){
  if(!editing)return;
  try{
   const term={...editing,id:editing.id||uuid(),version:uuid(),source:'user-confirmed',confirmed:true as const,aliases:aliasText.split(/\n/).map(v=>v.trim()).filter(Boolean),hints:hintText.split(/\n/).map(v=>v.trim()).filter(Boolean),priority:priority.trim()?Number(priority):NaN};
   const terms=[...draft.profile.terms.filter(x=>x.id!==term.id),term];
   const checked=normalizeProfile({...draft.profile,terms});
   profile({terms:checked.terms});setEditing(null);
  }catch{setMessage({key:'词条无效：检查别名长度、语境、范围和优先级',area:'dictionary'})}
 }
 function saveDraft(){
  try{if(editing){setMessage({key:'请先确认或取消词条编辑',area:'save'});return}
   const p=normalizeProfile({...draft.profile,version:uuid()});
   const result=draft.modelMode==='none'?{service:emptyService}:checkModelFields(draft.service);
   if('field' in result){handleModelIssue(result);return}
   const next={...draft,profile:p,service:result.service};
   save(JSON.stringify(next));
   const grant=automaticRefinement?.getSnapshot().grant;
   if(grant&&!matchesRefinementSelection(grant,next)){
    automaticRefinement!.setGrant(null);
    setAutomaticNotice(next.focusedDictionary?'自动修复授权已撤回。':'模型登记已变更，旧授权已撤回。');
   }
   setAutomaticConsent(null);setSavedDraft(next);update(next);setMessage({key:'已保存整理设置。',area:'save'});
  }catch{setMessage({key:'修复配置保存失败',area:'save'})}
 }
 function requestRemoteTrial(){
  if(editing||running||credentialBusy.current||registrationDirty||!raw.trim()||!modelRuntime||(!draft.profile.s3&&!draft.profile.s4))return;
  try{
   const d=modelRuntime.describe(draft.service),seq=generation.current;
   if(webModel){setWebConsent(true);return}
   Alert.alert(t('独立 AI 文本传输授权'),t('仅本次：发送原文、本地修复结果、专业语境、词库和提示词；不发送音频、文稿或电脑身份。')+'\n\n'+d.service.endpoint+'\n'+d.service.modelId+'\n'+d.dataPolicy,[
    {text:t('取消'),style:'cancel'},
    {text:t('授权并试运行'),onPress:()=>{if(generation.current===seq&&AppState.currentState==='active'&&!credentialBusy.current)void trial(true)}}
   ]);
  }catch{setMessage({key:'真实文本服务未连接',area:'trial'})}
 }
 async function trial(remote=false){
  if(editing){setMessage({key:'请先确认或取消词条编辑',area:'trial'});return}
  if(remote&&(!modelRuntime||cancelTrial.current||credentialBusy.current||AppState.currentState!=='active'))return;
  invalidate();
  const seq=generation.current,ac=new AbortController();cancelTrial.current=ac;setRunning(true);
  let ticket:TrialTicket|undefined;
  try{
   const trialProfile=remote?(webModel?{context:'',prompt:''}:{}):{preset:'custom',s3:false,s4:false} as const;
   const p=normalizeProfile({...draft.profile,...trialProfile,version:uuid()});
   const identity={segmentId:uuid(),attemptId:uuid(),documentId:'trial-only',documentVersion:0,documentGeneration:0,sequence:0,profileVersion:p.version,formatIntent:format,locale:draft.textLocale,targetId:null,sceneId:draft.sceneId,projectId:draft.projectId};
   if(remote)ticket=modelRuntime!.authorize({service:draft.service,profile:p,identity,rawText:raw,approved:true,purpose:'text-refinement-trial',independent:true});
   const result=await refine({rawText:raw,identity},p,{service:draft.service,...ticket?.options,signal:ac.signal});
   if(generation.current===seq&&!ac.signal.aborted){
    const details=ticket?.diagnostics()??null;
    setReview(result);setDiagnostics(details);
    if(remote&&modelRuntime&&details?.attempts){
     setLastConnection(details.phase==='response-received'&&!result.error?{runtime:modelRuntime,service:draft.service,elapsedMs:result.elapsedMs}:null);
    }
    if(result.status!=='cancelled')setSelection(choose(result,remote?'raw':'local',renderAppend));
   }
  }catch{if(generation.current===seq)setMessage({key:'试运行失败，请检查输入和配置',area:'trial'})}
  finally{ticket?.cancel();if(generation.current===seq){setRunning(false);cancelTrial.current=null}}
 }
 const p=draft.profile;
 let remoteAvailable=false;
 try{remoteAvailable=!credentialWorking&&!registrationDirty&&!!modelRuntime?.describe(draft.service)}catch{}
 const failureCode=review?.error==='timeout'?'timeout':diagnostics?.code??review?.error;
 const credentialHelp=webModel?'请检查 Expo 主机钥匙串中的网关凭据，然后重启网页桥接并重试。':refinementFailure('auth-rejected').message;
 const failureReason=['credential-unavailable','auth-rejected'].includes(failureCode??'')?
  credentialHelp:failureCode?refinementFailure(failureCode).message:null;
 const status=(r:Review)=>r.status==='blocked'?t('真实 AI 尚未授权或接入，本次仅执行本地阶段'):r.status==='suggestion-ready'?t(r.aiChanges.length?'已收到 AI 建议，需手动审阅':'模型未提出改动'):r.error?t('修复失败，原文已保留'):r.uncertain.length?t('有待确认内容，未擅自修改'):t('本地试运行完成');
 const connectionResult=remoteAvailable&&lastConnection?.runtime===modelRuntime&&lastConnection?.service===draft.service
  ?t('本次打开期间已收到有效模型响应').concat(' · ',String(Math.round(lastConnection.elapsedMs)),' ms'):null;
 const modelStagesEnabled=p.s3||p.s4;
 const hasTrialInput=!!raw.trim();
 const localDisabled=running||!hasTrialInput;
 const remoteDisabled=localDisabled||!modelStagesEnabled||!remoteAvailable;
 const dictionaryExpanded=showDictionary||!!editing;
 const automaticChecked=!!automaticGrant;
 const automaticDisabled=!saveAutomaticRefinement||(!automaticChecked&&(credentialWorking||!canAuthorizeModel));
 const automaticStatus=!automaticGrant?'自动修复未授权':!automaticDeployment?'自动修复授权已保存，暂时无法核对模型。':
  matchesAutomaticDeployment(automaticGrant,automaticDeployment.descriptor)?'自动修复授权已保存':'已保存的自动修复授权与当前模型不匹配。';
 const automaticLabel=t('电脑直写时自动修复');
 const modelStatus=remoteAvailable?(connectionResult??t('已核验 · 文本传输需要单独授权')):t(draft.modelMode==='none'?'未配置 · 仍可使用样例':'模型未核验，当前无法传输文字');
 const modelError=(field:ModelField)=>modelIssue?.field===field?t(modelIssue.key):undefined;
 const dictionary = <View style={s.section}>
  {(p.s2||editing)&&<Text accessibilityRole="header" style={s.heading}>{t('个人与专业词库')}</Text>}
  {p.terms.map(term=><View key={term.id} style={s.term}>
   <Text style={s.label}>{term.aliases.join(' / ')} → {term.standard}</Text>
   <Text style={s.help}>{t(scopes.find(([id])=>id===term.scope)?.[1]??'个人')} {term.scopeId} · {term.priority} · {term.enabled?'✓':'—'}</Text>
   <View style={s.wrap}><Choice label={t('编辑')} onPress={()=>startEdit(term)}/><Choice label={t(term.enabled?'停用':'启用')} onPress={()=>profile({terms:p.terms.map(x=>x.id===term.id?{...x,enabled:!x.enabled,version:uuid()}:x)})}/><Choice label={t('删除')} onPress={()=>{profile({terms:p.terms.filter(x=>x.id!==term.id)});if(editing?.id===term.id)setEditing(null)}}/></View>
  </View>)}
  <Choice label={t('新增词条')} onPress={()=>startEdit(newTerm())}/>
  {editing&&<View style={s.term}>
   <Field label={t('误识别别名（每行一个）')} value={aliasText} onChange={setAliasText} multiline maxLength={2000}/>
   <Field label={t('标准写法')} value={editing.standard} onChange={standard=>setEditing({...editing,standard})} maxLength={128}/>
   <View style={s.wrap}>{scopes.map(([id,label])=><Choice key={id} label={t(label)} selected={editing.scope===id} onPress={()=>setEditing({...editing,scope:id})}/>)}</View>
   {editing.scope!=='personal'&&<Field label={t('作用域 ID')} value={editing.scopeId} onChange={scopeId=>setEditing({...editing,scopeId})} maxLength={100}/>}
   <View style={s.wrap}>{languages.map(([id,label])=><Choice key={id} label={t(label)} selected={editing.language===id} onPress={()=>setEditing({...editing,language:id})}/>)}</View>
   <View style={s.wrap}><Choice label={t('完整词匹配')} selected={editing.match==='word'} onPress={()=>setEditing({...editing,match:'word'})}/><Choice label={t('语境匹配')} selected={editing.match==='context'} onPress={()=>setEditing({...editing,match:'context'})}/></View>
   <Field label={t('语境关键词（每行一个）')} value={hintText} onChange={setHintText} multiline maxLength={1000}/>
   <Field label={t('优先级（0–100）')} value={priority} onChange={setPriority} maxLength={3}/>
   <View style={s.wrap}><Choice label={t('确认词条')} onPress={commitTerm}/><Choice label={t('取消')} onPress={()=>setEditing(null)}/></View>
   {notice('dictionary')}
  </View>}
 </View>;
 return <View testID="refinement-panel" style={s.root}>
   <Text testID="refinement-intro" style={s.intro}>{t('整理已转写的文字。原样输入和个人词库无需模型。可先试用样例，需要实际 AI 纠错或自动修复时再配置模型。')}</Text>
   <View testID="refinement-preset" style={s.preset}>
    <Select label={t('快速方案')} value={p.preset} items={presets.map(([id,label])=>[id,t(label)] as const)}
     onChange={preset} inline stack={stack}/>
   </View>
   <Text style={s.help}>{t(p.preset==='raw'?'保留转写原文。':p.preset==='dictionary'?'使用个人词库，不请求模型。':'此方案可包含模型步骤。')}</Text>
   <Text style={s.savedProfile}>{t('已保存方案为「{profile}」。').replace('{profile}',t(presets.find(([id])=>id===savedDraft?.profile.preset)?.[1]??'原样输入'))}</Text>
   {automaticRefinement&&p.preset==='dictionary'&&<View style={s.serviceCard}>
    <View style={s.automaticRow}>
     <Text style={[s.label,s.automaticTitle]}>{t('电脑直写时使用个人词库')}</Text>
     <Switch testID="focused-dictionary-switch" accessibilityLabel={t('电脑直写时使用个人词库')}
      value={!!draft.focusedDictionary} onValueChange={value=>{
       if(value)setAutomaticConsent(null);
       update({...draft,focusedDictionary:value});
      }}/>
    </View>
    <Text style={s.help}>{t('保存后只在本机纠正已启用的个人词条，原稿留在文稿中。开启会撤回模型自动修复授权。')}</Text>
    {!p.terms.some(term=>term.enabled&&term.scope==='personal')&&<Text style={s.help}>{t('请在「个人词库」添加或启用个人词条。')}</Text>}
   </View>}
   <Disclosure label={t('独立文本模型服务')} expanded={showModelSettings} summary={modelStatus}
    onPress={()=>{setShowModelSettings(!showModelSettings);if(showModelSettings)setSecret('')}}/>
   {showModelSettings&&<View testID="refinement-model-settings" style={[s.section,s.serviceCard]}>
    <Text style={s.help}>{t('供 AI 纠错和口语清理使用。核验模型后，文本传输需要独立授权。')}</Text>
    <Select<ModelMode> label={t('模型服务')} value={draft.modelMode} focusRequested={focusModelSettings} onChange={chooseModel}
     items={[[ 'none',t('暂不配置模型服务')],['mac96',t(webModel?'Mac96 本地文字模型':'Mac96 本地千问（示例）')],['custom',t('自定义模型服务')]]}/>
    {draft.modelMode==='mac96'&&<View testID="refinement-managed-model" style={s.modelDetails}>
     <Text style={s.label}>{t('模型接口地址')}</Text><Text selectable style={s.help}>{draft.service.endpoint}</Text>
     <Text style={s.label}>{t('模型 ID')}</Text><Text selectable style={s.help}>{draft.service.modelId}</Text>
     <Text style={s.label}>{t('认证方式')}</Text>
     <Text style={s.help}>{t(webModel?'Bearer · 本机钥匙串托管':'Bearer · 部署核验后由应用安全存储管理')}</Text>
     {!webModel&&<Text style={s.help}>{t('这是示例地址。请通过自定义模型服务填写已核验的实际地址。')}</Text>}
    </View>}
    {draft.modelMode==='custom'&&<>
     <Field label={t('模型接口地址')} value={draft.service.endpoint} onChange={endpoint=>service({endpoint})} maxLength={500} inputRef={modelEndpoint} error={modelError('endpoint')} url/>
     <Field label={t('模型 ID')} value={draft.service.modelId} onChange={id=>service({modelId:id})} maxLength={150} inputRef={modelId} error={modelError('modelId')}/>
     <Select label={t('认证方式')} value={draft.service.auth==='bearer'?'bearer':'none'}
      items={[[ 'none',t('无认证')],['bearer',t('Bearer Token')]]} onChange={auth=>service({auth})}/>
     {modelError('auth')&&<Text accessibilityRole="alert" style={s.automaticError}>{modelError('auth')}</Text>}
     {draft.service.auth==='bearer'&&(nativeModel?<View style={s.fieldWrap}>
      <Text style={s.label}>{t('新 Bearer 凭据（不显示已保存密钥）')}</Text>
      <TextInput accessibilityLabel={t('新 Bearer 凭据（不显示已保存密钥）')} value={secret} onChangeText={v=>{invalidate();setSecret(v)}} secureTextEntry autoCorrect={false} autoCapitalize="none" autoComplete="off" contextMenuHidden maxLength={4096} style={s.field}/>
     </View>:<Text style={s.help}>{t('Web 由主机安全存储提供已核验服务的 Bearer 凭据。')}</Text>)}
    </>}
    {draft.modelMode!=='none'&&<View style={s.modelDetails}>
     <Text style={s.label}>{t('接口协议')}</Text><Text selectable style={s.help}>{CONTRACT}</Text>
    </View>}
    <Text accessibilityLiveRegion="polite" style={s.help}>{modelStatus}</Text>
    {(nativeModel&&(draft.modelMode==='custom'||registered))&&<View style={s.term}>
    {draft.modelMode==='custom'&&<View style={s.wrap}>
     <Choice label={t('本地')} selected={draft.service.location==='local'} onPress={()=>service({location:'local'})}/>
     <Choice label={t('公司')} selected={draft.service.location==='company'} onPress={()=>service({location:'company',auth:'bearer'})}/>
    </View>}
    <Text style={s.help}>{t('仅登记您已经核验并获准使用的服务。资料中不要填写密钥；凭据仅在下方输入。')}</Text>
    {registered&&<>
     <Text style={s.label}>{t('已登记服务')} · {registered.descriptor.service.modelId}</Text>
     <Text selectable style={s.help}>{registered.descriptor.service.endpoint}</Text>
     <Text style={s.help}>{registered.descriptor.dataPolicy}</Text>
     {!sameService(draft.service,registered.descriptor.service)&&<Choice label={t('使用已登记服务')} onPress={()=>service(registered.descriptor.service)}/>}
     <Choice label={t('撤回试运行授权')} onPress={()=>{invalidate();setMessage({key:'本次文本授权已取消，原文已保留。',area:'model'})}}/>
    </>}
    {draft.modelMode==='custom'&&<>
    <Field label={t('核验资料引用')} value={evidenceRef} onChange={v=>{invalidate();setEvidenceRef(v)}} maxLength={300}/>
    <Field label={t('数据保留与处理政策')} value={dataPolicy} onChange={v=>{invalidate();setDataPolicy(v)}} multiline maxLength={1000}/>
    <Pressable accessibilityRole="button" disabled={credentialWorking||running} onPress={configureNative} style={[s.run,(credentialWorking||running)&&{opacity:.45}]}><Text style={s.runText}>{t('登记已核验服务')}</Text></Pressable>
    </>}
    {registered&&<Pressable accessibilityRole="button" disabled={credentialWorking||running} onPress={removeNative} style={[s.choice,(credentialWorking||running)&&{opacity:.45}]}><Text style={s.choiceText}>{t('删除安全凭据与登记')}</Text></Pressable>}
    {credentialWorking&&<Text style={s.help}>{t('安全存储处理中…')}</Text>}
   </View>}
    {notice('model')}
   </View>}
   <View testID="refinement-trial" style={s.trial}>
    <Text accessibilityRole="header" style={s.heading}>{t('试运行与差异审阅')}</Text>
    <Select<TrialSample|''> label={t('测试场景')} value={sample}
     items={[[ '',t('选择示例或自行输入')],...(Object.keys(trialSamples) as TrialSample[]).map(id=>[id,t(trialSamples[id].label)] as const)]}
     onChange={id=>{setSample(id);if(id){invalidate();setRaw(trialSamples[id].text)}}}/>
    <Field label={t('待修复文字')} value={raw} onChange={v=>{invalidate();setSample('');setRaw(v)}} multiline trialInput maxLength={12000}/>
    <Pressable accessibilityRole="button" disabled={localDisabled} onPress={()=>void trial()}
     style={[s.run,s.localRun,localDisabled&&s.disabled]}><Text style={s.localRunText}>{t(running?'处理中…':'本地试运行')}</Text></Pressable>
    {supportsRemoteTrial&&!webConsent&&<Pressable accessibilityRole="button" disabled={remoteDisabled} onPress={requestRemoteTrial}
     style={[s.run,remoteDisabled&&s.disabled]}><Text style={s.runText}>{t(webModel?'AI 试运行…':'授权并试运行')}</Text></Pressable>}
    {webConsent&&webModel&&<View testID="refinement-web-consent" style={s.term}>
     <Text accessibilityRole="header" style={s.heading}>{t('独立 AI 文本传输授权')}</Text>
     <Text style={s.help}>{t('本次将原文、本地结果和适用词条发送给 Mac96 网关。模型仅审阅可定位的修改候选。')}</Text>
     <Text selectable style={s.help}>{webModel.descriptor.service.endpoint} · {webModel.descriptor.service.modelId}</Text>
     <Text style={s.help}>{t(webModel.descriptor.dataPolicy)}</Text>
     <View style={s.wrap}>
      <Choice label={t('取消')} onPress={()=>setWebConsent(false)}/>
      <Choice label={t('授权并试运行')} onPress={()=>void trial(true)}/>
     </View>
    </View>}
    {running&&<Choice label={t('取消试运行')} onPress={()=>{invalidate();setMessage({key:'试运行已取消',area:'trial'})}}/>}
    {notice('trial')}
    {review&&<View testID="refinement-result" style={s.result}>
     <View style={s.resultRow}>
      <Text style={s.resultLabel}>{t('原文')}</Text><Text selectable style={s.resultValue}>{review.rawText}</Text>
     </View>
     <View style={s.resultRow}>
      <Text style={s.resultLabel}>{t('本地结果')}</Text><Text selectable style={s.resultValue}>{review.localText}</Text>
     </View>
     {review.suggestionText!==null&&(!webModel||review.aiChanges.length>0)&&<View style={s.resultRow}>
      <Text style={s.resultLabel}>{t('AI 建议')}</Text><Text selectable style={s.resultValue}>{review.suggestionText}</Text>
     </View>}
     <View style={s.resultFinal}>
      <Text style={s.resultLabel}>{t('最终文字预览')}</Text><Text selectable style={s.resultValue}>{selection?.finalText}</Text>
     </View>
     <Text accessibilityLiveRegion="polite" style={s.metric}>{status(review)} · {t('模型请求尝试')}: {diagnostics?.attempts??0} · {review.elapsedMs} ms</Text>
     {failureReason&&<Text accessibilityLiveRegion="polite" style={s.help}>{t(failureReason)}</Text>}
     {review.localChanges.map((c,i)=><Text key={'local-'+i} style={s.diff}>{c.from} → {c.to} · {c.source}</Text>)}
     {review.aiChanges.map((c,i)=><Text key={'ai-'+i} style={s.diff}>{c.from} → {c.to} · {c.reason}</Text>)}
     {review.uncertain.map((u,i)=><Text key={i} style={s.help}>{t('待确认')}: {u.text} · {t(u.reason==='term-conflict'?'词条冲突':'保护或范围限制')}</Text>)}
     <Text style={s.metric}>{t('受保护片段')}: {protectedSpans(review.rawText).length}</Text>
     <View style={s.wrap}><Choice label={t('采用原文')} selected={selection?.choice==='raw'} onPress={()=>setSelection(choose(review,'raw',renderAppend))}/><Choice label={t('采用本地结果')} selected={selection?.choice==='local'} onPress={()=>setSelection(choose(review,'local',renderAppend))}/>{review.status==='suggestion-ready'&&(!webModel||review.aiChanges.length>0)&&<Choice label={t('采用 AI 建议')} selected={selection?.choice==='suggestion'} onPress={()=>setSelection(choose(review,'suggestion',renderAppend))}/>}</View>
     <View style={s.resultRow}>
      <Text style={s.resultLabel}>{t('Markdown 预览')}</Text><Text selectable style={s.resultValue}>{selection?.renderedText}</Text>
     </View>
    </View>}
    <Text style={s.help}>{t('试运行及预览选择只影响本次结果，不修改文稿或发送到电脑。')}</Text>
   </View>
   <Disclosure label={t('个人词库')} expanded={dictionaryExpanded} onPress={()=>setShowDictionary(!showDictionary)}/>
   {dictionaryExpanded&&dictionary}
   {onOpenSegmentReview&&<View style={s.reviewEntry}>
    <Pressable accessibilityRole="button" testID="segment-review-open" onPress={onOpenSegmentReview} style={[s.run,s.localRun]}>
     <Text style={s.localRunText}>{t('段落审阅')}</Text>
    </Pressable>
    <Text style={s.help}>{t('查看已有语音段的原文，逐段比较和采用建议。')}</Text>
   </View>}
   {automaticRefinement&&<Disclosure label={automaticLabel} expanded={showAutomatic||!!pendingAutomaticConsent}
    onPress={()=>{if(showAutomatic)closeAutomaticConsent();setShowAutomatic(!showAutomatic)}}/>}
   {showAutomatic&&<View testID="refinement-automatic" style={[s.section,s.serviceCard]}>
    <View style={s.automaticRow}>
     <Text style={[s.help,s.automaticTitle]}>{t('电脑直写录音正常结束后，模型只接收该段有效识别终稿。')}</Text>
     {Platform.OS==='web'?<button type="button" role="switch" ref={automaticSwitch}
      data-testid="refinement-automatic-switch" aria-label={automaticLabel} aria-checked={automaticChecked}
      aria-controls={pendingAutomaticConsent?'refinement-automatic-consent':undefined}
      disabled={automaticDisabled} onClick={()=>toggleAutomatic(!automaticChecked)} style={{
       flexShrink:0,width:44,height:44,padding:0,border:0,borderRadius:6,background:'transparent',
       display:'grid',placeItems:'center',cursor:automaticDisabled?'default':'pointer',opacity:automaticDisabled ? .45 : 1,
      }}>
      <View aria-hidden pointerEvents="none" style={[s.automaticTrack,automaticChecked&&s.automaticTrackOn]}>
       <View style={s.automaticThumb}/>
      </View>
     </button>:<Switch ref={nativeAutomaticSwitch} testID="refinement-automatic-switch" accessibilityLabel={automaticLabel}
      disabled={automaticDisabled} value={automaticChecked} onValueChange={toggleAutomatic}/>}
    </View>
    {automaticDeployment&&(automaticChecked||canAuthorizeModel)?<Text style={s.help}>{t(webModel?'Mac96 本地文字模型':'已登记服务')} · {automaticDeployment.descriptor.service.modelId}</Text>:
     !automaticChecked&&<Text style={s.help}>{t(savedDraft?.focusedDictionary||draft.focusedDictionary?'请先关闭个人词库直写并保存，再授权模型。':'需有已核验的模型才能启用。')}</Text>}
    <Text accessibilityLiveRegion="polite" style={s.help}>{t(automaticStatus)}</Text>
    <Text accessibilityLiveRegion="polite" style={s.help}>{t('最近自动修复请求')} · {t(automaticResult==='succeeded'?'已完成自动修复检查':
     automaticResult==='auth-rejected'?credentialHelp:automaticResult==='failed'?'未能取得有效模型响应':'暂无结果')}</Text>
    {pendingAutomaticConsent&&<View nativeID="refinement-automatic-consent" testID="refinement-automatic-consent" style={s.term}>
     {Platform.OS==='web'?<div ref={automaticConsentIntro} role="group" tabIndex={-1}
      aria-labelledby="refinement-automatic-consent-title" aria-describedby="refinement-automatic-consent-scope">
      <Text nativeID="refinement-automatic-consent-title" accessibilityRole="header" style={s.heading}>{t('自动修复文字传输授权')}</Text>
      <Text nativeID="refinement-automatic-consent-scope" style={s.help}>{t('电脑直写录音正常结束后，模型只接收该段有效识别终稿。')}</Text>
     </div>:<>
      <Text ref={nativeAutomaticConsentHeading} accessibilityRole="header" style={s.heading}>{t('自动修复文字传输授权')}</Text>
      <Text style={s.help}>{t('电脑直写录音正常结束后，模型只接收该段有效识别终稿。')}</Text>
     </>}
     <Text style={s.help}>{t('处理位置')} · {t(webModel?'Mac96 本地文字模型':pendingAutomaticConsent.descriptor.service.location==='company'?'公司':'本地')}</Text>
     <Text selectable style={s.help}>{t('服务地址')} · {pendingAutomaticConsent.descriptor.service.endpoint}</Text>
     <Text selectable style={s.help}>{t('模型 ID')} · {pendingAutomaticConsent.descriptor.service.modelId}</Text>
     <Text selectable style={s.help}>{t('数据保留与处理政策')} · {t(pendingAutomaticConsent.descriptor.dataPolicy)}</Text>
     <Text style={s.help}>{t('授权会保存在此设备，并绑定此模型。随时关闭上方开关即可撤回。')}</Text>
     <View style={s.wrap}>
      <Choice label={t('取消')} onPress={()=>{setAutomaticError(false);closeAutomaticConsent()}}/>
      <Choice label={t('授权并启用自动修复')} onPress={confirmAutomatic}/>
     </View>
    </View>}
    {automaticError&&<Text accessibilityRole="alert" style={s.automaticError}>{t('自动修复授权保存失败，设置未更改。')}</Text>}
    {automaticNotice&&<Text accessibilityLiveRegion="polite" style={s.help}>{t(automaticNotice)}</Text>}
   </View>}
   <Disclosure label={t('高级整理选项')} expanded={showAdvanced} onPress={()=>setShowAdvanced(!showAdvanced)}/>
   {showAdvanced&&<View style={s.section}>
   <View testID="refinement-stages" style={s.stageList}>
    {optionalStages.map(stage=><Stage key={stage.key} code={stage.code} title={t(stage.title)}
     description={t(stage.description)} state={t(stage.state)} compact={compact} stack={stack}
     checked={p[stage.key]} onToggle={()=>toggle(stage.key,!p[stage.key])}/>)}
   </View>
    {!webModel&&<>
     <Field label={t('专业语境 / 项目背景')} value={p.context} onChange={context=>profile({context})} multiline/>
     <Field label={t('补充提示词（不能覆盖保护约束）')} value={p.prompt} onChange={prompt=>profile({prompt})} multiline/>
     <Text style={s.label}>{t('设置试运行超时')}</Text>
     <View style={s.wrap}>{[1000,2000,5000,10000].map(ms=><Choice key={ms} label={String(ms)+' ms'} selected={p.timeoutMs===ms} onPress={()=>profile({timeoutMs:ms})}/>)}</View>
     <View style={s.wrap}><Choice label={t('失败时待确认')} selected={p.failure==='review'} onPress={()=>profile({failure:'review'})}/><Choice label={t('失败时回退本地')} selected={p.failure==='local'} onPress={()=>profile({failure:'local'})}/></View>
    </>}
    <Disclosure label={t('试运行参数')} expanded={showTrialOptions} onPress={()=>setShowTrialOptions(!showTrialOptions)}/>
    {showTrialOptions&&<View style={s.section}>
     <Field label={t('试运行项目 ID')} value={draft.projectId} onChange={projectId=>update({...draft,projectId})} maxLength={100}/>
     <Field label={t('试运行场景 ID')} value={draft.sceneId} onChange={sceneId=>update({...draft,sceneId})} maxLength={100}/>
     <View style={s.wrap}>{languages.map(([id,label])=><Choice key={id} label={t(label)} selected={draft.textLocale===id} onPress={()=>update({...draft,textLocale:id})}/>)}</View>
     <View style={s.wrap}>{(['plain','h2','list','todo','quote','bold'] as const).map(f=><Choice key={f} label={formatLabel(locale,f)} selected={format===f} onPress={()=>{invalidate();setFormat(f)}}/>)}</View>
    </View>}
   </View>}
   {notice('save')}
   <Pressable accessibilityRole="button" onPress={saveDraft} style={[s.run,s.save]}>
    <Text style={s.runText}>{t('保存整理设置')}</Text>
   </Pressable>
 </View>;
}
const s=StyleSheet.create({
 root:{minWidth:0,paddingTop:8},
 modelDetails:{gap:4},reviewEntry:{gap:6,marginBottom:8},
 intro:{fontSize:12,lineHeight:18.6,color:'#536b61',backgroundColor:'#f3f7f4',borderRadius:8,paddingVertical:9,paddingHorizontal:10},
 savedProfile:{fontSize:12,lineHeight:18.6,fontWeight:'600',color:'#245744',marginTop:6,marginBottom:9},
 preset:{marginTop:5.5,marginBottom:3.5},
 selectRow:{flexDirection:'row',alignItems:'center',gap:12},
 selectColumn:{gap:6},
 selectButton:{flexGrow:1,flexShrink:1,flexDirection:'row',alignItems:'center',gap:8,minHeight:44,
  borderWidth:1,borderColor:'#d0d9dc',borderRadius:8,padding:8,backgroundColor:'#fff'},
 selectValue:{flex:1,fontSize:14,color:'#202b32'},
 caret:{flexShrink:0,fontSize:14,color:'#315d50'},
 selectOptions:{marginTop:4,gap:3,padding:4,borderWidth:1,borderColor:'#d0d9dc',borderRadius:8},
 selectOption:{minHeight:44,justifyContent:'center',borderRadius:6,padding:8},
 metrics:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:8,marginBottom:8},
 metric:{color:'#527064',fontSize:10,lineHeight:14.5},
 metricStrong:{color:'#176b5c',fontWeight:'700'},
 stageList:{gap:6},
 stage:{minHeight:44,flexDirection:'row',alignItems:'center',gap:7,padding:8,borderWidth:1,borderColor:'#e0e9e3',borderRadius:8,backgroundColor:'#fff'},
 compactStage:{gap:5,paddingVertical:7,paddingHorizontal:6},
 lockedStage:{backgroundColor:'#f6f8f6'},
 unavailableStage:{backgroundColor:'#fafafa',borderStyle:'dashed'},
 stageCode:{minWidth:28,fontFamily:Platform.select({ios:'Menlo',default:'monospace'}),color:'#1b7566',backgroundColor:'#e8f3ee',
  borderRadius:5,paddingVertical:3,paddingHorizontal:4,fontWeight:'700',fontSize:10,lineHeight:15,textAlign:'center'},
 compactCode:{minWidth:25},
 lockedCode:{color:'#53685c',backgroundColor:'#e9eeea'},
 stageCopy:{flex:1,minWidth:0,gap:1},
 stageTitle:{fontSize:12,lineHeight:16.2,fontWeight:'700',color:'#263c33'},
 stageDescription:{fontSize:10,lineHeight:14,color:'#5e7066'},
 compactDescription:{fontSize:9,lineHeight:12.6},
 stageState:{maxWidth:'31%',flexShrink:1,fontSize:9,lineHeight:11.7,color:'#596f63',textAlign:'right'},
 compactState:{fontSize:8,lineHeight:10.4},
 stackedState:{maxWidth:'100%',textAlign:'left'},
 checkbox:{width:17,height:17,borderWidth:1,borderColor:'#767676',borderRadius:2,alignItems:'center',justifyContent:'center'},
 checkedBox:{backgroundColor:'#087c71',borderColor:'#087c71'},
 checkmark:{width:5,height:9,borderColor:'#fff',borderBottomWidth:2,borderRightWidth:2,transform:[{rotate:'45deg'}],marginTop:-2},
 flow:{fontSize:10,lineHeight:15,color:'#315d50',backgroundColor:'#edf5f0',borderRadius:7,paddingVertical:8,paddingHorizontal:9,marginTop:8,marginBottom:10},
 disclosure:{minHeight:44,flexDirection:'row',alignItems:'flex-start',gap:6,paddingHorizontal:9,paddingVertical:11,
  borderWidth:1,borderColor:'#dce6e0',borderRadius:8,backgroundColor:'#fbfdfb',marginBottom:6},
 disclosureLabel:{fontSize:14,lineHeight:20,fontWeight:'600',color:'#254f43'},
 section:{gap:6,marginBottom:8},
 serviceCard:{padding:9,borderWidth:1,borderColor:'#e0e9e3',borderRadius:8,backgroundColor:'#fbfdfb'},
 automaticRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,minHeight:44},
 automaticTitle:{flex:1,minWidth:0},
 automaticTrack:{width:34,height:20,borderRadius:10,paddingHorizontal:3,justifyContent:'center',backgroundColor:'#606d67'},
 automaticTrackOn:{backgroundColor:'#087c71',alignItems:'flex-end'},
 automaticThumb:{height:14,width:14,borderRadius:7,backgroundColor:'#fff'},
 automaticError:{fontSize:12,lineHeight:18,color:'#9b342d'},
 heading:{color:'#263c33',fontSize:14,lineHeight:20,fontWeight:'700'},
 help:{color:'#60716b',fontSize:12,lineHeight:18},
 wrap:{flexDirection:'row',flexWrap:'wrap',gap:6},
 choice:{minHeight:44,paddingHorizontal:10,paddingVertical:8,borderWidth:1,borderColor:'#d6e0de',borderRadius:7,justifyContent:'center'},
 selected:{backgroundColor:'#dbeee8',borderColor:'#83b7a7'},
 choiceText:{fontSize:13,color:'#24574c'},
 fieldWrap:{gap:4,marginTop:4},
 label:{fontSize:14,lineHeight:20.3,color:'#53636a'},
 field:{color:'#253c37',fontSize:14,lineHeight:20.3,padding:9,borderWidth:1,borderColor:'#d0d9dc',borderRadius:8,minHeight:44,backgroundColor:'#fff'},
 multiline:{minHeight:64,textAlignVertical:'top'},
 term:{padding:10,borderRadius:8,backgroundColor:'#f3f6f5',gap:5},
 trial:{borderTopWidth:1,borderColor:'#e4ebe7',paddingTop:12,marginTop:12,gap:10},
 trialField:{gap:6},
 trialInput:{minHeight:81},
 result:{backgroundColor:'#f8faf8',borderWidth:1,borderColor:'#dce8df',padding:10,borderRadius:9,gap:6},
 resultRow:{paddingVertical:6,borderBottomWidth:1,borderColor:'#e5ece7',gap:3},
 resultLabel:{fontSize:10,lineHeight:14.5,fontWeight:'700',color:'#526b60'},
 resultValue:{fontSize:12,lineHeight:18.6,color:'#263c33'},
 resultFinal:{backgroundColor:'#edf6f0',borderWidth:1,borderColor:'#d9e9dd',borderRadius:7,padding:8,gap:3},
 diff:{fontSize:13,color:'#08796b'},
 run:{backgroundColor:'#087c71',borderRadius:8,minHeight:44,paddingVertical:8,paddingHorizontal:10,justifyContent:'center',alignItems:'center'},
 runText:{color:'#fff',fontSize:14,textAlign:'center',fontWeight:'600'},
 localRun:{backgroundColor:'#eff4f3'},
 localRunText:{color:'#2b5750',fontSize:14,textAlign:'center'},
 disabled:{opacity:.45},
 productionNote:{marginBottom:6},
 save:{marginTop:10},
});
