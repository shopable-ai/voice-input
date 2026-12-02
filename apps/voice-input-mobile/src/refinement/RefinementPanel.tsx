import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Pressable,StyleSheet,Switch,Text,TextInput,View} from 'react-native';
import {renderAppend,uuid,type Format} from '../core';
import {translate,formatLabel,type Locale} from '../i18n';
import {PRESETS,normalizeProfile,validateService,refine,choose,protectedSpans,type Profile,type Preset,type Term,type Scope,type TextLocale,type Service,type Review,type Selection} from './engine';
import {CONTRACT,type Diagnostics,type TextModelRuntime,type TrialTicket} from './textModel';
import type {NativeModelManager,Registration} from './nativeAdapter';
type Draft={profile:Profile;service:Service;sceneId:string;projectId:string;textLocale:TextLocale};
const initial=():Draft=>({profile:{id:'mobile-default',version:'initial',preset:'raw',s2:false,s3:false,s4:false,terms:[],context:'',prompt:'',timeoutMs:2000,failure:'review'},service:{location:'local',endpoint:'',modelId:'',contractId:'',auth:'none'},sceneId:'',projectId:'',textLocale:'mixed'});
function readDraft(load:()=>string|null):Draft{
 try{
  const data=load();if(!data)return initial();
  const d=JSON.parse(data),profile=normalizeProfile(d.profile);
  const service=d.service,valid=(s:unknown,n:number)=>typeof s==='string'&&s.length<=n;
  if(!service||!['local','company'].includes(service.location)||!['none','bearer','native'].includes(service.auth)||!valid(service.endpoint,500)||!valid(service.modelId,150)||!valid(service.contractId,120)||!valid(d.sceneId,100)||!valid(d.projectId,100)||!['zh','en','ja','mixed','any'].includes(d.textLocale))throw Error('invalid-draft');
  // Explicit whitelist; no grant or credential can be loaded or saved.
  return {profile,service:{location:service.location,endpoint:service.endpoint,modelId:service.modelId,contractId:service.contractId,auth:service.auth},sceneId:d.sceneId,projectId:d.projectId,textLocale:d.textLocale};
 }catch{return initial()}
}
const presets:ReadonlyArray<[Preset,string]>=[['raw','原样输入'],['dictionary','个人错词纠正'],['context','上下文 AI 纠错'],['clean','AI 纠错 + 口语清理'],['custom','自定义组合']];
const scopes:ReadonlyArray<[Scope,string]>=[['personal','个人'],['scene','场景'],['project','项目']];
const languages:ReadonlyArray<[TextLocale,string]>=[['zh','中文'],['en','English'],['ja','日本語'],['mixed','中英混合文本'],['any','不限']];
const newTerm=():Term=>({id:'',version:'',source:'user-confirmed',enabled:true,confirmed:true,scope:'personal',scopeId:'',language:'any',match:'context',priority:50,standard:'',aliases:[],hints:[]});
function Field({label,value,onChange,maxLength=2000,multiline=false}:{label:string;value:string;onChange:(value:string)=>void;maxLength?:number;multiline?:boolean}){
 return <View style={s.fieldWrap}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} autoCorrect={false} autoCapitalize="none" multiline={multiline} maxLength={maxLength} style={[s.field,multiline&&{minHeight:64,textAlignVertical:'top'}]}/></View>;
}
function Choice({label,selected,onPress}:{label:string;selected?:boolean;onPress:()=>void}){
 return <Pressable accessibilityRole={selected===undefined?'button':'radio'} accessibilityState={selected===undefined?{}:{selected}} onPress={onPress} style={[s.choice,selected&&s.selected]}><Text style={s.choiceText}>{label}</Text></Pressable>;
}
function Line({label,value,onChange,disabled=false}:{label:string;value:boolean;onChange?:(v:boolean)=>void;disabled?:boolean}){
 return <View style={s.line}><Text style={s.flex}>{label}</Text><Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled}/></View>;
}
// Settings-only trial. No document or outbox access.
export function RefinementPanel({locale,load,save,modelRuntime:injectedRuntime,nativeModel}:{locale:Locale;load:()=>string|null;save:(value:string)=>void;modelRuntime?:TextModelRuntime;nativeModel?:NativeModelManager}){
 const t=(key:string)=>translate(locale,key);
 const [expanded,setExpanded]=useState(false),[draft,setDraft]=useState<Draft>(()=>readDraft(load)),[message,setMessage]=useState('');
 const [editing,setEditing]=useState<Term|null>(null),[aliasText,setAliasText]=useState(''),[hintText,setHintText]=useState(''),[priority,setPriority]=useState('50');
 const [raw,setRaw]=useState(''),[format,setFormat]=useState<Exclude<Format,'cancel'>>('plain'),[review,setReview]=useState<Review|null>(null),[selection,setSelection]=useState<Selection|null>(null),[running,setRunning]=useState(false);
 const generation=useRef(0);
 const [registered,setRegistered]=useState<Registration|null>(null),[credentialWorking,setCredentialWorking]=useState(!!nativeModel);
 const [secret,setSecret]=useState(''),[evidenceRef,setEvidenceRef]=useState(''),[dataPolicy,setDataPolicy]=useState('');
 const credentialBusy=useRef(!!nativeModel),mounted=useRef(false);
 const modelRuntime=injectedRuntime??registered?.runtime;
 const registrationDirty=!!(secret||evidenceRef||dataPolicy);
 useEffect(()=>{
  mounted.current=true;
  if(nativeModel){
   credentialBusy.current=true;setCredentialWorking(true);
   void nativeModel.load().then(v=>{if(mounted.current)setRegistered(v)}).catch(()=>{if(mounted.current)setMessage('安全存储不可用')}).finally(()=>{credentialBusy.current=false;if(mounted.current)setCredentialWorking(false)});
  }
  return()=>{mounted.current=false;nativeModel?.revoke()};
 },[nativeModel]);
 const [diagnostics,setDiagnostics]=useState<Diagnostics|null>(null);
 const cancelTrial=useRef<AbortController|null>(null);
 useEffect(()=>{
  generation.current++;cancelTrial.current?.abort();cancelTrial.current=null;setReview(null);setSelection(null);setDiagnostics(null);setRunning(false);
  const sub=AppState.addEventListener('change',state=>{if(state!=='active'){generation.current++;cancelTrial.current?.abort();modelRuntime?.revoke();setSecret('');setReview(null);setSelection(null);setDiagnostics(null);setRunning(false)}});
  return()=>{sub.remove();generation.current++;cancelTrial.current?.abort();modelRuntime?.revoke()};
 },[modelRuntime]);
 function invalidate(){generation.current++;cancelTrial.current?.abort();cancelTrial.current=null;modelRuntime?.revoke();setDiagnostics(null);setReview(null);setSelection(null);setRunning(false);setMessage('')}
 function update(value:Draft){invalidate();setDraft(value)}
 function profile(p:Partial<Profile>){update({...draft,profile:{...draft.profile,...p}})}
 function service(p:Partial<Service>){setSecret('');setEvidenceRef('');setDataPolicy('');update({...draft,service:{...draft.service,...p}})}
 function configureNative(){
  if(!nativeModel||credentialBusy.current||running)return;
  try{
   const checked=validateService(draft.service);
   if(checked.contractId!==CONTRACT||!['bearer','none'].includes(checked.auth)||!evidenceRef.trim()||!dataPolicy.trim()||(checked.auth==='bearer'&&!secret))throw Error('missing-configuration');
   const seq=generation.current;
   Alert.alert(t('登记已核验服务'),t('确认您已独立核实地址、模型、协议、认证、TLS 和数据保留政策，并获准使用此服务。保存不会发送文本。')+'\n\n'+checked.endpoint+'\n'+checked.modelId,[
    {text:t('取消'),style:'cancel'},
    {text:t('确认登记'),onPress:()=>{if(generation.current===seq&&AppState.currentState==='active')void writeNative(false)}}
   ]);
  }catch{setMessage('请填写已核验服务资料和凭据')}
 }
 async function writeNative(remove:boolean){
  if(!nativeModel||credentialBusy.current)return;
  credentialBusy.current=true;setCredentialWorking(true);invalidate();setRegistered(null);
  const token=secret;setSecret('');
  try{
   const result=remove?await nativeModel.remove():await nativeModel.save({service:draft.service,evidenceRef,dataPolicy,secret:draft.service.auth==='none'?'':token,attested:true});
   if(mounted.current){setRegistered(result);setEvidenceRef('');setDataPolicy('');setMessage(remove?'已删除安全凭据与登记':'已登记服务并安全保存凭据；尚未授权文本传输')}
  }catch{if(mounted.current)setMessage('安全存储或服务登记失败；本次未授权传输')}
  finally{credentialBusy.current=false;if(mounted.current)setCredentialWorking(false)}
 }
 function removeNative(){
  if(!nativeModel||credentialBusy.current)return;
  const seq=generation.current;
  Alert.alert(t('删除安全凭据与登记？'),t('删除后必须重新登记，且旧授权失效。'),[
   {text:t('取消'),style:'cancel'},{text:t('删除'),style:'destructive',onPress:()=>{if(generation.current===seq&&AppState.currentState==='active')void writeNative(true)}}
  ]);
 }
 function preset(p:Preset){if(p==='custom'){profile({preset:p});return}const [s2,s3,s4]=PRESETS[p];profile({preset:p,s2,s3,s4})}
 function toggle(k:'s2'|'s3'|'s4',v:boolean){profile({preset:'custom',[k]:v})}
 function startEdit(term:Term){invalidate();setEditing({...term});setAliasText(term.aliases.join('\n'));setHintText(term.hints.join('\n'));setPriority(String(term.priority))}
 function commitTerm(){
  if(!editing)return;
  try{
   const term={...editing,id:editing.id||uuid(),version:uuid(),source:'user-confirmed',confirmed:true as const,aliases:aliasText.split(/\n/).map(v=>v.trim()).filter(Boolean),hints:hintText.split(/\n/).map(v=>v.trim()).filter(Boolean),priority:priority.trim()?Number(priority):NaN};
   const terms=[...draft.profile.terms.filter(x=>x.id!==term.id),term];
   const checked=normalizeProfile({...draft.profile,terms});
   profile({terms:checked.terms});setEditing(null);
  }catch{setMessage('词条无效：检查别名长度、语境、范围和优先级')}
 }
 function saveDraft(){
  try{if(editing){setMessage('请先确认或取消词条编辑');return}
   const p=normalizeProfile({...draft.profile,version:uuid()});
   // Do not persist URL credentials, queries or fragments even in an incomplete configuration draft.
   if(draft.service.endpoint){const u=new URL(draft.service.endpoint);if(u.href!==draft.service.endpoint||u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!['/chat/completions','/v1/chat/completions'].includes(u.pathname))throw Error('unsafe-draft-url')}
   const next={...draft,profile:p};
   save(JSON.stringify(next));update(next);setMessage('已保存修复配置草稿');
  }catch{setMessage('修复配置保存失败')}
 }
 function requestRemoteTrial(){
  if(editing||running||credentialBusy.current||registrationDirty||!raw.trim()||!modelRuntime||(!draft.profile.s3&&!draft.profile.s4))return;
  try{
   const d=modelRuntime.describe(draft.service),seq=generation.current;
   Alert.alert(t('独立 AI 文本传输授权'),t('仅本次：发送原文、本地修复结果、专业语境、词库和提示词；不发送音频、文稿或电脑身份。')+'\n\n'+d.service.endpoint+'\n'+d.service.modelId+'\n'+d.dataPolicy,[
    {text:t('取消'),style:'cancel'},
    {text:t('授权并试运行'),onPress:()=>{if(generation.current===seq&&AppState.currentState==='active'&&!credentialBusy.current)void trial(true)}}
   ]);
  }catch{setMessage('真实文本服务未连接')}
 }
 async function trial(remote=false){
  if(editing){setMessage('请先确认或取消词条编辑');return}
  if(remote&&(!modelRuntime||credentialBusy.current||AppState.currentState!=='active'))return;
  invalidate();
  const seq=generation.current,ac=new AbortController();cancelTrial.current=ac;setRunning(true);
  let ticket:TrialTicket|undefined;
  try{
   const p=normalizeProfile({...draft.profile,version:uuid()});
   const identity={segmentId:uuid(),attemptId:uuid(),documentId:'trial-only',documentVersion:0,documentGeneration:0,sequence:0,profileVersion:p.version,formatIntent:format,locale:draft.textLocale,targetId:null,sceneId:draft.sceneId,projectId:draft.projectId};
   if(remote)ticket=modelRuntime!.authorize({service:draft.service,profile:p,identity,rawText:raw,approved:true,purpose:'text-refinement-trial'});
   const result=await refine({rawText:raw,identity},p,{service:draft.service,...ticket?.options,signal:ac.signal});
   if(generation.current===seq&&!ac.signal.aborted){setReview(result);setDiagnostics(ticket?.diagnostics()??null);if(result.status!=='cancelled')setSelection(choose(result,'local',renderAppend))}
  }catch{if(generation.current===seq)setMessage('试运行失败，请检查输入和配置')}
  finally{ticket?.cancel();if(generation.current===seq){setRunning(false);cancelTrial.current=null}}
 }
 const p=draft.profile;
 let remoteAvailable=false;
 try{remoteAvailable=!credentialWorking&&!registrationDirty&&!!modelRuntime?.describe(draft.service)}catch{}
 const failureReason=review?.error==='timeout'?'timeout':diagnostics?.code??review?.error;
 const status=(r:Review)=>r.status==='blocked'?t('真实 AI 尚未授权或接入，本次仅执行本地阶段'):r.status==='suggestion-ready'?t('已收到 AI 建议，需手动审阅'):r.error?t('修复失败，原文已保留'):r.uncertain.length?t('有待确认内容，未擅自修改'):t('本地试运行完成');
 return <View style={s.root}>
  <Pressable accessibilityRole="button" accessibilityLabel={t('语音纠错与处理')} accessibilityState={{expanded}} aria-expanded={expanded} onPress={()=>{invalidate();setSecret('');setExpanded(v=>!v)}} style={s.line}><Text style={s.heading}>{t('语音纠错与处理')}</Text><Text aria-hidden style={s.choiceText}>{expanded?'−':'＋'}</Text></Pressable>
  {expanded&&<>
   <Text style={s.help}>{t('试运行仅处理输入文字，不改文稿、不发送电脑。正式语音仍为原样输入。')}</Text>
   <Text style={s.heading}>{t('快速方案')}</Text>
   <View style={s.wrap}>{presets.map(([id,label])=><Choice key={id} label={t(label)} selected={p.preset===id} onPress={()=>preset(id)}/>)}</View>
   <Text style={s.fixed}>S0 · {t('识别配置')}  ·  S1 · {t('原始转写')}</Text>
   <Line label={'S2 · '+t('本地词库')} value={p.s2} onChange={v=>toggle('s2',v)}/>
   <Line label={'S3 · '+t('上下文 AI 纠错')} value={p.s3} onChange={v=>toggle('s3',v)}/>
   <Line label={'S4 · '+t('口语清理')} value={p.s4} onChange={v=>toggle('s4',v)}/>
   <Text style={s.fixed}>S5 · {t('Markdown 合成与保护')}</Text>
   <Text style={s.help}>S6 · {t('全文优化（手动，尚未接入）')}</Text>
   <Text style={s.help}>{['S0','S1',p.s2?'S2':'',p.s3&&p.s4?'S3+S4':p.s3?'S3':p.s4?'S4':'','S5'].filter(Boolean).join(' → ')} · {t('每段模型调用上限')}: {p.s3||p.s4?1:0}</Text>
   <Text style={s.heading}>{t('个人与专业词库')}</Text>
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
   </View>}
   <Text style={s.heading}>{t('专业语境与提示词')}</Text>
   <Field label={t('专业背景 / 项目术语')} value={p.context} onChange={context=>profile({context})} multiline/>
   <Field label={t('补充提示词（不能覆盖保护约束）')} value={p.prompt} onChange={prompt=>profile({prompt})} multiline/>
   <Text style={s.heading}>{t('独立文本模型服务')}</Text>
   <View style={s.wrap}><Choice label={t('本地')} selected={draft.service.location==='local'} onPress={()=>service({location:'local'})}/><Choice label={t('公司')} selected={draft.service.location==='company'} onPress={()=>service({location:'company',auth:draft.service.auth==='none'?'bearer':draft.service.auth})}/></View>
   <Field label="HTTPS URL" value={draft.service.endpoint} onChange={endpoint=>service({endpoint})} maxLength={500}/>
   <Field label={t('模型 ID')} value={draft.service.modelId} onChange={modelId=>service({modelId})} maxLength={150}/>
   <Field label={t('已核验协议 ID')} value={draft.service.contractId} onChange={contractId=>service({contractId})} maxLength={120}/>
   <Choice label={CONTRACT} onPress={()=>service({contractId:CONTRACT})}/>
   <Text style={s.label}>{t('认证方式')}</Text>
   <View style={s.wrap}>{(['none','bearer'] as const).map(id=><Choice key={id} label={t(id==='none'?'无认证':'Bearer')} selected={draft.service.auth===id} onPress={()=>service({auth:id})}/>)}</View>
   <Text style={s.label}>{t('超时')}</Text>
   <View style={s.wrap}>{[1000,2000,5000,10000].map(ms=><Choice key={ms} label={String(ms)+' ms'} selected={p.timeoutMs===ms} onPress={()=>profile({timeoutMs:ms})}/>)}</View>
   <View style={s.wrap}><Choice label={t('失败时待确认')} selected={p.failure==='review'} onPress={()=>profile({failure:'review'})}/><Choice label={t('失败时回退本地')} selected={p.failure==='local'} onPress={()=>profile({failure:'local'})}/></View>
   <Choice label={t('检查配置（仅格式）')} onPress={()=>{try{validateService(draft.service);setMessage('格式通过，不代表服务已连接')}catch{setMessage('文本模型配置无效')}}}/>
   <Text style={s.help}>{t(remoteAvailable?'每次真实试运行需要独立授权':'真实文本服务未连接')}</Text>
   <Line label={t('自动采用 AI 结果')} value={false} disabled/>
   <Text style={s.help}>{t('凭据由原生安全存储提供，未核验的服务禁止传输。')}</Text>
   {nativeModel?<View style={s.term}>
    <Text style={s.help}>{t('仅登记您已经核验并获准使用的服务。资料中不要填写密钥；凭据仅在下方输入。')}</Text>
    {registered&&<>
     <Text style={s.label}>{t('已登记服务')} · {registered.descriptor.service.modelId}</Text>
     <Text selectable style={s.help}>{registered.descriptor.service.endpoint}</Text>
     <Text style={s.help}>{registered.descriptor.dataPolicy}</Text>
     <Choice label={t('使用已登记服务')} onPress={()=>service(registered.descriptor.service)}/>
    </>}
    <Field label={t('核验资料引用')} value={evidenceRef} onChange={v=>{invalidate();setEvidenceRef(v)}} maxLength={300}/>
    <Field label={t('数据保留与处理政策')} value={dataPolicy} onChange={v=>{invalidate();setDataPolicy(v)}} multiline maxLength={1000}/>
    {draft.service.auth==='bearer'&&<View style={s.fieldWrap}>
     <Text style={s.label}>{t('新 Bearer 凭据（不显示已保存密钥）')}</Text>
     <TextInput accessibilityLabel={t('新 Bearer 凭据（不显示已保存密钥）')} value={secret} onChangeText={v=>{invalidate();setSecret(v)}} secureTextEntry autoCorrect={false} autoCapitalize="none" autoComplete="off" contextMenuHidden maxLength={4096} style={s.field}/>
    </View>}
    <Pressable accessibilityRole="button" disabled={credentialWorking||running} onPress={configureNative} style={[s.run,(credentialWorking||running)&&{opacity:.45}]}><Text style={s.runText}>{t('登记已核验服务')}</Text></Pressable>
    <Pressable accessibilityRole="button" disabled={credentialWorking||running} onPress={removeNative} style={[s.choice,(credentialWorking||running)&&{opacity:.45}]}><Text style={s.choiceText}>{t('删除安全凭据与登记')}</Text></Pressable>
    {credentialWorking&&<Text style={s.help}>{t('安全存储处理中…')}</Text>}
   </View>:<Text style={s.help}>{t('原生安全模块不可用；仅本地试运行')}</Text>}
   <Choice label={t('保存配置草稿')} onPress={saveDraft}/>
   {message!==''&&<Text accessibilityLiveRegion="polite" style={s.help}>{t(message)}</Text>}
   <Text style={s.heading}>{t('试运行与差异审阅')}</Text>
   <Field label={t('试运行项目 ID')} value={draft.projectId} onChange={projectId=>update({...draft,projectId})} maxLength={100}/>
   <Field label={t('试运行场景 ID')} value={draft.sceneId} onChange={sceneId=>update({...draft,sceneId})} maxLength={100}/>
   <View style={s.wrap}>{languages.map(([id,label])=><Choice key={id} label={t(label)} selected={draft.textLocale===id} onPress={()=>update({...draft,textLocale:id})}/>)}</View>
   <Field label={t('待修复文字')} value={raw} onChange={v=>{invalidate();setRaw(v)}} multiline maxLength={12000}/>
   <Choice label={t('填入示例原文')} onPress={()=>{invalidate();setRaw('把 Kubernetis 的 deployment 和 config map 写到马克当文档里。')}}/>
   <View style={s.wrap}>{(['plain','h2','list','todo','quote','bold'] as const).map(f=><Choice key={f} label={formatLabel(locale,f)} selected={format===f} onPress={()=>{invalidate();setFormat(f)}}/>)}</View>
   <Pressable accessibilityRole="button" disabled={running||!raw.trim()} onPress={()=>void trial()} style={[s.run,(running||!raw.trim())&&{opacity:.45}]}><Text style={s.runText}>{t(running?'处理中…':'本地试运行')}</Text></Pressable>
   <Pressable accessibilityRole="button" disabled={!remoteAvailable||running||!raw.trim()||(!p.s3&&!p.s4)} onPress={requestRemoteTrial} style={[s.run,(!remoteAvailable||running||!raw.trim()||(!p.s3&&!p.s4))&&{opacity:.45}]}><Text style={s.runText}>{t('授权并试运行')}</Text></Pressable>
   {running&&<Choice label={t('取消试运行')} onPress={()=>{invalidate();setMessage('试运行已取消')}}/>}
   {review&&<View style={s.term}>
    <Text style={s.help}>{status(review)} · {t('模型请求尝试')}: {diagnostics?.attempts??0} · {review.elapsedMs} ms</Text>
    {failureReason&&<Text selectable style={s.help}>{t('失败原因')}: {failureReason}</Text>}
    <Text style={s.heading}>{t('原文')}</Text><Text selectable>{review.rawText}</Text>
    <Text style={s.heading}>{t('本地结果')}</Text><Text selectable>{review.localText}</Text>
    <Text style={s.heading}>{t('AI 建议')}</Text><Text>{review.suggestionText??t('未生成')}</Text>
    {review.localChanges.map((c,i)=><Text key={'local-'+i} style={s.diff}>{c.from} → {c.to} · {c.source}</Text>)}
    {review.aiChanges.map((c,i)=><Text key={'ai-'+i} style={s.diff}>{c.from} → {c.to} · {c.reason}</Text>)}
    {review.uncertain.map((u,i)=><Text key={i} style={s.help}>{t('待确认')}: {u.text} · {t(u.reason==='term-conflict'?'词条冲突':'保护或范围限制')}</Text>)}
    <Text style={s.help}>{t('受保护片段')}: {protectedSpans(review.rawText).length}</Text>
    <View style={s.wrap}><Choice label={t('采用原文')} selected={selection?.choice==='raw'} onPress={()=>setSelection(choose(review,'raw',renderAppend))}/><Choice label={t('采用本地结果')} selected={selection?.choice==='local'} onPress={()=>setSelection(choose(review,'local',renderAppend))}/>{review.status==='suggestion-ready'&&<Choice label={t('采用 AI 建议')} selected={selection?.choice==='suggestion'} onPress={()=>setSelection(choose(review,'suggestion',renderAppend))}/>}</View>
    <Text style={s.heading}>{t('最终文字预览')}</Text><Text selectable>{selection?.finalText}</Text>
    <Text style={s.heading}>{t('Markdown 预览')}</Text><Text selectable>{selection?.renderedText}</Text>
   </View>}
  </>}
 </View>;
}
const s=StyleSheet.create({root:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#d8e2df',marginTop:12,paddingTop:8,gap:6},heading:{color:'#253c37',fontSize:15,fontWeight:'600',marginTop:5},help:{color:'#60716b',fontSize:12,lineHeight:18},line:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},flex:{flex:1,color:'#304b43'},fixed:{fontSize:13,color:'#627b73',paddingVertical:4},wrap:{flexDirection:'row',flexWrap:'wrap',gap:6},choice:{minHeight:40,paddingHorizontal:10,paddingVertical:8,borderWidth:1,borderColor:'#d6e0de',borderRadius:7,justifyContent:'center'},selected:{backgroundColor:'#dbeee8',borderColor:'#83b7a7'},choiceText:{fontSize:13,color:'#24574c'},fieldWrap:{gap:3,marginTop:4},label:{fontSize:13,color:'#334d46'},field:{color:'#253c37',padding:9,borderWidth:1,borderColor:'#d6e0de',borderRadius:7,minHeight:40},term:{padding:10,borderRadius:8,backgroundColor:'#f3f6f5',gap:5},diff:{fontSize:13,color:'#08796b'},run:{backgroundColor:'#275b55',borderRadius:8,minHeight:44,justifyContent:'center',alignItems:'center',marginTop:6},runText:{color:'#fff',fontWeight:'600'}});
