import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,AppState,Image,KeyboardAvoidingView,Modal,Pressable,ScrollView,StyleSheet,Text,TextInput,useWindowDimensions,View,type GestureResponderEvent,type ViewStyle} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import {useLocales} from 'expo-localization';
import {FORMATS,classify,clampKnob,type DocumentRow,type Format,type OpRow} from './core';
import {DEFAULT_SETTINGS,type Store,type Settings,type PendingFinal} from './storage';
import {NO_MICROPHONE,type VoiceView} from './controller';
import {createVoiceController,getPermission,isBrowser,isCandidateTrialAvailable,isCandidateTrialFixture,isControlledVoice,openStore,requestPermission,useVoiceStream,type VoiceController} from './voiceRuntime';
import {useWebPointer} from './webPointer';
import {useVoiceFeedback} from './voiceFeedback';
import {feedbackEvent} from './feedbackEvents';
import {DeviceRail,DraftToolbar,DraftToolbarMenu} from './DraftToolbar';
import {ComputerSettings} from './ComputerSettings';
import {resolveLocale,translate,formatLabel,languageTags,type Locale} from './i18n';
import {VoiceSettings,radioKeyboard,speechRoute,STREAM_LANGUAGE,type AddressDraft,type MicrophoneRequest} from './VoiceSettings';
import {type Choice} from './refinement/segmentStore';
import {CandidateReview,type TrialSegment} from './refinement/CandidateReview';
import {warmCandidateTrial,webCandidateTrial} from './refinement/candidateTrial';

const EMPTY:VoiceView={phase:'idle',message:'',text:''};
const FAR=new Set<Format>(['h1','h4','nn']);
const MICROPHONE_DENIED='请先在设置中授权麦克风';
const MIC_FAILURES=[NO_MICROPHONE,MICROPHONE_DENIED,'无法启动麦克风，请检查权限后重说'];
const SERVICE_FAILURES=['流式识别连接已中断，请重说','识别超时，请重说','识别未完成，请重说'];
type Pointer={x:number;y:number;format:Format;practice:boolean;dragged:boolean};
const TAP_SLOP=12;
const SPLIT_HEIGHT=12;
const SPLIT_HIT_HEIGHT=44;
const HANDLE_IMAGES={normal:require('../assets/gesture-handle.png'),cancel:require('../assets/gesture-handle-cancel.png')};
type ButtonNode=React.ComponentRef<typeof View>;
function focusButton(node:ButtonNode|null){
 if(!node)return;
 if(isBrowser)(node as unknown as HTMLElement).focus({preventScroll:true});
 else AccessibilityInfo.sendAccessibilityEvent(node,'focus');
}
function IconButton({label,glyph,language,onPress,buttonRef}:{label:string;glyph:string;language:string;onPress:()=>void;buttonRef?:React.Ref<ButtonNode>}){
 return <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={label} onPress={onPress} style={s.icon}><Text style={s.iconText}>{glyph}</Text></Pressable>;
}
function displayLiteral(text:string){return text.replace(/\\([\\*_\[\]#><\x60!|~+.)-])/g,'$1')}
function Inline({value}:{value:string}){
 return <>{value.split(/(\*\*[^*]+\*\*)/g).map((t,i)=>t.startsWith('**')&&t.endsWith('**')?<Text key={i} style={{fontWeight:'700'}}>{displayLiteral(t.slice(2,-2))}</Text>:<Text key={i}>{displayLiteral(t)}</Text>)}</>;
}
function DraftPreview({value,locale}:{value:string;locale:Locale}){
 const t=(key:string)=>translate(locale,key);
 if(!value)return <Text style={s.placeholder}>{t('文稿为空')}</Text>;
 return <>{value.split('\n').map((line,i)=>{
  const h=/^(#{1,4}) (.*)$/.exec(line);
  if(h){const fontSize=22-h[1].length*2;return <Text key={i} style={[s.paragraph,{fontSize,lineHeight:Math.round(fontSize*1.25),fontWeight:'700',marginTop:4,marginBottom:6}]}><Inline value={h[2]}/></Text>}
  const item=/^- (\[ \] )?(.*)$/.exec(line);
  if(item)return <Text key={i} style={[s.paragraph,{paddingLeft:12}]}>{item[1]?'☐ ':'• '}<Inline value={item[2]}/></Text>;
  if(line.startsWith('> '))return <Text key={i} style={[s.paragraph,{borderLeftWidth:3,borderLeftColor:'#b1d4cc',paddingLeft:9,color:'#53666b'}]}><Inline value={line.slice(2)}/></Text>;
  return line?<Text key={i} style={s.paragraph}><Inline value={line}/></Text>:<View key={i} style={s.blankLine}/>;
 })}</>;
}
const ANCHORS:ReadonlyArray<[Format,number,number,string?]>=[
 ['cancel',0,-.43,'↑'],['list',-.325,-.317,'↖'],['todo',.325,-.317,'↗'],
 ['h1',-.42,0],['h2',-.24,0],['h3',.24,0],['h4',.42,0],
 ['quote',-.325,.317,'↙'],['bold',.325,.317,'↘'],['nl',0,.23],['nn',0,.43],
];
function Board({size,width,maxWidth,dx,dy,candidate,guide,active,locale}:{size:number;width:number;maxWidth:number;dx:number;dy:number;candidate:Format;guide:boolean;active:boolean;locale:Locale}){
 const scale=size/360,outer=122*scale,inner=62*scale;
 const scaledKnob=Math.round(86*scale);
 const knob=Math.min(Math.max(46,scaledKnob),Math.max(25,Math.floor(size*.44)));
 const compactKnob=knob>scaledKnob;
 const pillHeight=Math.max(17,Math.round(34*scale));
 const fontSize=Math.max(11,Math.min(17,Math.round(15*scale)));
 const headingLineHeight=Math.ceil(fontSize*1.2);
 const [headingHeight,setHeadingHeight]=useState(0);
 // Keep the gesture targets fixed. Give the visual labels more horizontal space when the rendered text grows.
 const largeLabels=headingHeight>headingLineHeight*1.5+4;
 const layoutWidth=largeLabels?maxWidth:width;
 const position=useRef(new Animated.ValueXY()).current;
 useEffect(()=>{
  if(active){position.stopAnimation();position.setValue(clampKnob(dx,dy,outer));return}
  const spring=Animated.spring(position,{toValue:{x:0,y:0},speed:26,bounciness:0,useNativeDriver:!isBrowser});
  spring.start();return()=>spring.stop();
 },[active,dx,dy,outer,position]);
 const dot={left:(layoutWidth-knob)/2,top:(size-knob)/2,width:knob,height:knob,borderRadius:knob/2};
 const center=(radius:number)=>({left:layoutWidth/2-radius,top:size/2-radius,width:radius*2,height:radius*2,borderRadius:radius});
 return <View testID="gesture-board" pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:layoutWidth,height:size}}>
  {[0,45,90,135].map(angle=><View key={angle} style={[s.axis,{width:outer*2,left:layoutWidth/2-outer,top:size/2,transform:[{rotate:angle+'deg'}]}]}/>)}
  <View testID="gesture-outer-ring" style={[s.ring,center(outer),active&&FAR.has(candidate)&&s.activeRing]}/>
  <View style={[s.ring,s.inner,center(inner),active&&candidate!=='plain'&&!FAR.has(candidate)&&s.activeRing]}/>
  {active&&(dx!==0||dy!==0)&&<View style={[s.origin,dot]}/>}
  {guide&&ANCHORS.map(([format,x,y,arrow])=>{
   const label=formatLabel(locale,format);
   const heading=format.startsWith('h'),far=FAR.has(format),selected=active&&candidate===format;
   const labelWidth=heading?Math.min(68,layoutWidth*.16):x===0?layoutWidth*.66:layoutWidth*.36;
   let labelY=y;
   if(largeLabels&&x!==0&&y<0)labelY=-.20;
   if(compactKnob&&x===0&&y>0)labelY=format==='nl'?.31:.48;
   return <View key={format} testID={'anchor-'+format} style={[s.anchor,{left:layoutWidth*(.5+x)-labelWidth/2,width:labelWidth,top:size*(.5+labelY)-pillHeight/2,height:pillHeight},selected&&s.activeDirection]}>
    <Text onLayout={format==='h1'?e=>setHeadingHeight(e.nativeEvent.layout.height):undefined} style={[s.anchorText,{fontSize},far&&s.farAnchor,
     heading&&[s.pill,{minWidth:Math.max(20,(far?42:46)*scale),lineHeight:headingLineHeight},far&&s.farPill,selected&&s.selectedPill],
     format==='cancel'&&s.cancelText,selected&&s.activeAnchor]}>{arrow?(x>0?label+' '+arrow:arrow+' '+label):label}</Text>
   </View>;
  })}
  <Animated.View testID="gesture-handle" style={[s.knob,dot,{transform:position.getTranslateTransform()}]}>
   <Image accessible={false} source={active&&candidate==='cancel'?HANDLE_IMAGES.cancel:HANDLE_IMAGES.normal} style={s.knobImage}/>
  </Animated.View>
 </View>;
}
export default function App(){return <SafeAreaProvider style={isBrowser&&s.webBackdrop}><Main/></SafeAreaProvider>}
function Main(){
 const stream=useVoiceStream();
 const systemLocales=useLocales();
 const {width:windowWidth,height:windowHeight}=useWindowDimensions();
 const webFrame:ViewStyle|undefined=isBrowser?{
  width:'100%',alignSelf:'center',
  maxWidth:windowWidth>windowHeight&&windowHeight<=650?undefined:480,
  maxHeight:windowWidth>=650?900:undefined,
 }:undefined;
 const store=useRef<Store|null>(null),controller=useRef<VoiceController|null>(null),pointer=useRef<Pointer|null>(null);
 const drag=useRef<{y:number;ratio:number}|null>(null);
 const lastConfirmed=useRef<string|null>(null);
 const sheetClose=useRef<ButtonNode>(null),voiceSettingsButton=useRef<ButtonNode>(null),recordActionButton=useRef<ButtonNode>(null);
 const moreButton=useRef<ButtonNode>(null),menuFirstItem=useRef<ButtonNode>(null),deviceButton=useRef<ButtonNode>(null);
 const sheetOrigin=useRef<'more'|'voiceSettings'|'deviceRail'|'recording'|'segments'|null>(null),followRecordingFocus=useRef(false);
 const segmentsButton=useRef<ButtonNode>(null);
 const sheetContent=useRef<React.ComponentRef<typeof ScrollView>>(null);
 const [trialEnabled,setTrialEnabled]=useState(false),[trialRows,setTrialRows]=useState<TrialSegment[]>([]);
 const [trialWarm,setTrialWarm]=useState<'idle'|'starting'|'ready'|'failed'>('idle');
 const warming=useRef<AbortController|null>(null);
 const trialAvailable=isCandidateTrialAvailable(),trialFixture=isCandidateTrialFixture();
 const reportedTrialRows=useRef(new Set<string>());
 useLayoutEffect(()=>{
  if(!trialFixture)return;
  for(const {id,snapshot} of trialRows){
   if(!snapshot.review||reportedTrialRows.current.has(id))continue;
   reportedTrialRows.current.add(id);
   window.dispatchEvent(new CustomEvent('voice-candidate-reviewable',{detail:{id,renderedAt:performance.now()}}));
  }
 },[trialRows,trialFixture]);
 const [doc,setDoc]=useState<DocumentRow|null>(null),[pending,setPending]=useState<OpRow[]>([]),[pendingFinal,setPendingFinal]=useState<PendingFinal|null>(null),[settings,setSettings]=useState<Settings>(DEFAULT_SETTINGS);
 const [addressDraft,setAddressDraft]=useState<AddressDraft|null>(null),[permission,setPermission]=useState(false);
 const [permissionRequest,setPermissionRequest]=useState<MicrophoneRequest>('idle');
 const [storeAttempt,setStoreAttempt]=useState(0);
 const [view,setView]=useState<VoiceView>(EMPTY),[error,setError]=useState(''),[sheet,setSheet]=useState<'settings'|'devices'|'confirm'|'more'|'format'|'segments'|null>(null);
 const [confirmation,setConfirmation]=useState<{title:string;detail:string;label:string;apply:()=>void}|null>(null);
 const [editing,setEditing]=useState(false),[edit,setEdit]=useState(''),[full,setFull]=useState(false);
 const [devicesExpanded,setDevicesExpanded]=useState(true);
 const [deviceRailWidth,setDeviceRailWidth]=useState(104);
 const [candidate,setCandidate]=useState<Format>('plain'),[preferred,setPreferred]=useState<Format>('plain');
 const recordingFormat=useRef<Format>('plain');
 const [motion,setMotion]=useState({x:0,y:0}),[voiceHold,setVoiceHold]=useState<'record'|'practice'|null>(null);
 const [workHeight,setWorkHeight]=useState(0),[pendingHeight,setPendingHeight]=useState(0),[voiceSize,setVoiceSize]=useState({width:0,height:0});
 const [transcriptHeight,setTranscriptHeight]=useState(42);
 const [voiceActionSize,setVoiceActionSize]=useState({width:0,height:0});
 const [ratio,setRatio]=useState(.4);
 const settingsRef=useRef(settings);
 const {emit:emitVoiceFeedback,clear:stopVoiceFeedback,clearSound,clearHaptic,holdCapture,releaseCapture,gesture:gestureFeedback,preview:previewVoiceFeedback}=useVoiceFeedback(settingsRef);
 const trialStatusSeen=useRef(new Map<string,string>());
 const busy=voiceHold==='record'||['starting','recording','finalizing'].includes(view.phase);
 const controlled=isControlledVoice();
 const locale=resolveLocale(settings.uiLocale,systemLocales[0]?.languageTag);
 const language=languageTags[locale];
 const t=(key:string)=>translate(locale,key);
 useEffect(()=>{
  if(isBrowser)document.documentElement.lang=language;
 },[language]);
 function focusSheetEntry(){
  focusButton(sheet==='more'?menuFirstItem.current:sheetClose.current);
 }
 function restoreSheetFocus(){
  const origin=sheetOrigin.current;
  if(!origin)return;
  sheetOrigin.current=null;
  const trigger=origin==='recording'?recordActionButton.current:origin==='voiceSettings'?voiceSettingsButton.current:origin==='deviceRail'?deviceButton.current:origin==='segments'?segmentsButton.current:null;
  focusButton(trigger??moreButton.current);
 }
 const focusSheet=sheet==='more'||sheet==='settings'||sheet==='format'||sheet==='devices'||sheet==='segments'||(sheetOrigin.current==='more'&&!!confirmation);
 useEffect(()=>{
  if(isBrowser&&sheet==='more')return; // The web modal already focuses its first menu item.
  if(!focusSheet&&(sheet||confirmation||isBrowser||!sheetOrigin.current))return;
  const frame=requestAnimationFrame(focusSheet?focusSheetEntry:restoreSheetFocus);
  return()=>cancelAnimationFrame(frame);
 },[sheet,confirmation,focusSheet]);
 function refresh(){
  try{const d=store.current?.document();if(d)setDoc(d);setPending(store.current?.blockingPending()??[]);setPendingFinal(store.current?.pendingFinal()??null);const rows=store.current?.trialSegments()??[];for(const row of rows){const prior=trialStatusSeen.current.get(row.id);if(prior==='PENDING'&&row.status==='COMMITTED')emitVoiceFeedback(feedbackEvent('local',row.id,'localCommitted','LOCAL_COMMITTED'));trialStatusSeen.current.set(row.id,row.status)}setTrialRows(rows)}
  catch{setError('本地存储读取失败')}
 }
 function notify(message:string){setView(v=>({...v,message}));}
 useEffect(()=>{
  let disposed=false;
  function refreshPermission(){
   void getPermission().then(granted=>{
    if(disposed||granted===null)return;
    setPermission(granted);
    if(granted){
     setPermissionRequest(current=>current==='denied'?'idle':current);
     setView(v=>v.phase==='failed'&&v.message===MICROPHONE_DENIED?EMPTY:v);
    }
   }).catch(()=>{if(!disposed)setPermission(false)});
  }
  void openStore().then(local=>{
   if(disposed){local.close();return}
   try{
    const d=local.document(),rows=local.blockingPending(),final=local.pendingFinal(),pref=local.settings();
    const c=createVoiceController(local,stream,v=>{
     if(disposed)return;
     setView(previous=>v.phase==='finalizing'&&v.message!=='取消中…'&&!v.text?{...v,text:previous.text}:v);
     if(v.phase==='failed'&&v.message===NO_MICROPHONE)setPermissionRequest('no-device');
     else if(v.phase==='failed'&&v.message===MICROPHONE_DENIED){setPermission(false);setPermissionRequest('denied')}
     else if(v.phase==='failed'&&MIC_FAILURES.includes(v.message))setPermissionRequest('failed');
     if(['failed','cancelled','committed','saved'].includes(v.phase))resetPointer();
    },()=>{if(!disposed)refresh()},{emit:emitVoiceFeedback,holdCapture,releaseCapture});
    store.current=local;controller.current=c;
    settingsRef.current=pref;setDoc(d);setPending(rows);setPendingFinal(final);const initialTrials=local.trialSegments();trialStatusSeen.current=new Map(initialTrials.map(row=>[row.id,row.status]));setTrialRows(initialTrials);setSettings(pref);setRatio(pref.split);setError('');
    if(trialFixture)Object.assign(window,{__voiceCandidateAudit:()=>({document:local.document(),rows:local.trialSegments()})});
    refreshPermission();
   }catch{try{local.close()}catch{}setError('本地存储读取失败')}
  }).catch(cause=>{
   if(disposed)return;
   const detail=cause instanceof Error?cause.message:String(cause);
   if(__DEV__)console.warn('[voice-storage]',detail);
   setError(isBrowser&&/createSyncAccessHandle.*another open Access Handle/i.test(detail)
    ?'暂时打不开本地文稿。如果还开着其他 Voice Input 页面，请关闭那一页，再点「重试」。':'无法打开本地文稿数据库');
  });
  const sub=AppState.addEventListener('change',state=>{
   if(state!=='active'){stopVoiceFeedback();cancelPointer()}
   else refreshPermission();
  });
  if(isBrowser)window.addEventListener('focus',refreshPermission);
  return()=>{
   disposed=true;sub.remove();warming.current?.abort();
   if(isBrowser)window.removeEventListener('focus',refreshPermission);
   const local=store.current,c=controller.current;
   controller.current=null;store.current=null;
   if(c&&local)void c.dispose().finally(()=>local.close());
  };
 },[stream,storeAttempt,emitVoiceFeedback,stopVoiceFeedback,holdCapture,releaseCapture,trialFixture]);
 function toggleTrial(){
  if(!trialAvailable||!controller.current?.setTrial)return;
  warming.current?.abort();
  if(trialEnabled){
   controller.current.setTrial(null);setTrialEnabled(false);setTrialWarm('idle');refresh();return;
  }
  const abort=new AbortController();warming.current=abort;
  controller.current.setTrial(webCandidateTrial);setTrialEnabled(true);setTrialWarm('starting');
  const startedAt=performance.now();
  const timeout=setTimeout(()=>{abort.abort();if(warming.current===abort)setTrialWarm('failed')},20000);
  void warmCandidateTrial(abort.signal).then(value=>{
   if(abort.signal.aborted)return;
   setTrialWarm('ready');
   if(trialFixture)window.dispatchEvent(new CustomEvent('voice-candidate-warm',{detail:{...value,elapsedMs:performance.now()-startedAt}}));
  }).catch(()=>{if(!abort.signal.aborted)setTrialWarm('failed')}).finally(()=>clearTimeout(timeout));
 }
 function openSegments(fromMenu=false){
  if(controller.current?.busy||editing&&!saveEdit())return;
  if(!fromMenu)sheetOrigin.current='segments';
  setSheet('segments');
 }
 function chooseTrial(row:TrialSegment,choice:Choice){
  if(!store.current||editing)return;
  try{
   const snapshot=row.snapshot;
   store.current.chooseTrial(row.id,choice,snapshot.rawHash,snapshot.reviewHash);
   controller.current?.cancelRefinement?.(row.id);
  }catch{emitVoiceFeedback(feedbackEvent('failed',null,'trialChoiceFailed'));notify('确认失败，文稿状态待核验')}
  refresh();
 }
 function persist(patch:Partial<Settings>){
  const local=store.current;if(!local)return false;
  const next={...settingsRef.current,...patch};
  try{local.saveSettings(next)}catch{
   try{settingsRef.current=local.settings();setSettings(settingsRef.current)}catch{/* Keep the last confirmed snapshot. */}
   return false;
  }
  settingsRef.current=next;setSettings(next);
  if(patch.voiceSound===false)clearSound();if(patch.haptic===false)clearHaptic();
  if(patch.endpoint!==undefined||patch.authorized!==undefined||patch.lang!==undefined){
   setView(v=>v.phase==='failed'&&(SERVICE_FAILURES.includes(v.message)||v.message===STREAM_LANGUAGE||
    v.message==='需要已授权的 WSS 或 HTTPS /recognize 服务')?EMPTY:v);
  }
  return true;
 }
 async function grantMicrophone(){
  setPermissionRequest('requesting');
  try{
   const granted=await requestPermission();
   setPermission(granted);setPermissionRequest(granted?'idle':'denied');
   if(granted)setView(v=>v.phase==='failed'&&MIC_FAILURES.includes(v.message)?EMPTY:v);
   else emitVoiceFeedback(feedbackEvent('failed',null,'capturePermissionDenied'));
  }catch(error){
   setPermission(false);
   const name=error instanceof Error?error.name:'';
   setPermissionRequest(name==='NotFoundError'?'no-device':name==='NotAllowedError'||name==='SecurityError'?'denied':'failed');
   emitVoiceFeedback(feedbackEvent('failed',null,'capturePermissionFailed'));
  }
 }
 function openSheet(kind:'settings'|'devices'|'format',origin?:'voiceSettings'|'deviceRail'){
  if(controller.current?.busy)return;
  if(editing&&!saveEdit())return;
  if(origin)sheetOrigin.current=origin;
  setSheet(kind);
 }
 function closeSheet(){
  if(confirmation){setConfirmation(null);return}
  setSheet(null);
 }
 function saveEdit(){
  if(!doc||!store.current||controller.current?.busy)return false;
  try{setDoc(store.current.edit(doc,edit));setEditing(false);notify('已保存');return true}
  catch{notify('文稿版本已变化，未覆盖；请先复制编辑内容');return false}
 }
 function toggleEdit(){if(editing){saveEdit();return}setEdit(doc?.body??'');setEditing(true)}
 function toggleFull(){if(editing&&!saveEdit())return;setFull(v=>!v)}
 function clear(){
  if(!doc||!store.current||controller.current?.busy)return;
  setConfirmation({title:'清空文稿？',detail:pending.length?'将同时清除待确认段和原始转写。':'此操作将清除文稿与其原始转写。',label:'清空',apply:()=>{
    if(controller.current?.busy)return;
    try{const d=store.current?.document();if(!d||!store.current)return;setDoc(store.current.clear(d));setPending([]);setPendingFinal(null);setTrialRows([]);setEdit('');setEditing(false);setView({...EMPTY,message:'已清空'})}
    catch{notify('清空失败，文稿未确认修改')}
  }});
 }
 function acknowledge(){
  if(!pendingFinal?.refinement||!store.current||controller.current?.busy)return;
  const r=pendingFinal.refinement;
  try{store.current.acknowledgeHead(pendingFinal.operation_id,r.rawHash,r.reviewHash);refresh()}
  catch{emitVoiceFeedback(feedbackEvent('failed',null,'asrConfirmationFailed'));notify('确认失败，文稿状态待核验');refresh()}
 }
 function confirm(choice:Choice='raw'){
  if(!pendingFinal||!store.current||controller.current?.busy||editing)return;
  const operationId=pendingFinal.operation_id;
  if(lastConfirmed.current===operationId)return;
  try{
   const r=pendingFinal.refinement;
   const text=choice==='raw'?pendingFinal.text:choice==='local'?r?.review?.review.localText:r?.review?.review.suggestionText;
   if(!text)throw Error('missing-selection');
   // One explicit click for an original-only segment. When a review exists,
   // ASR confirmation and choice are separate actions and separately persisted.
   if(r&&!r.review&&r.state==='RAW_SAVED'&&choice==='raw')store.current.acknowledgeHead(operationId,r.rawHash,r.reviewHash);
   const saved=store.current.confirmHead(operationId,choice,r?.rawHash,r?.reviewHash??null);
   if(store.current.journal.operation(operationId)?.status!=='COMMITTED')throw Error('confirmation-unproven');
   lastConfirmed.current=operationId;
   setDoc(saved);refresh();setSheet(null);
   setView({phase:'committed',message:'已保存到本地文稿',text});
   emitVoiceFeedback(feedbackEvent('local',operationId,'localCommitted','LOCAL_COMMITTED'));
  }catch{emitVoiceFeedback(feedbackEvent('failed',null,'confirmFailed'));notify('确认失败，文稿状态待核验');refresh()}
 }
 function discard(row:OpRow){
  setConfirmation({title:'放弃未确认段？',detail:'不会删除已经保存的文稿。',label:'放弃',apply:()=>{
   try{
    if(!store.current)throw Error('store-unavailable');store.current.discardHead(row.id);if(store.current.journal.operation(row.id)?.status!=='SKIPPED')throw Error('discard-unconfirmed');refresh();setSheet(null);emitVoiceFeedback(feedbackEvent('cancelled',row.id,'cancelled'));
    setView({phase:'cancelled',text:'',message:'未确认段已放弃'});
   }catch{emitVoiceFeedback(feedbackEvent('failed',null,'discardFailed'));notify('未能处理该段')}
  }});
 }
 async function copy(value:string){try{await Clipboard.setStringAsync(value);notify('已复制')}catch{notify('复制失败')}}
 function copyDraft(){
  const value=editing?edit:doc?.body??'';
  if(!value){notify('文稿为空');return}
  void copy(value);
 }
 function haptic(next:Format,prev:Format){
  if(!settings.haptic||next===prev)return;
  if(next==='cancel')gestureFeedback('cancelCandidate');
  else if(FAR.has(next))gestureFeedback('far');
  else gestureFeedback(next==='plain'||FAR.has(prev)?'return':'near');
 }
 function resetPointer(){pointer.current=null;setVoiceHold(null);setMotion({x:0,y:0});setCandidate('plain')}
 function cancelPointer(){resetPointer();void controller.current?.cancel()}
 function cancelSegment(){resetPointer();void controller.current?.finish('cancel')}
 const activeRoute=speechRoute(settings.endpoint);
 const trialPending=trialRows.filter(row=>row.status==='PENDING');
 const restorableTrialId=doc&&doc.next_seq===doc.resolved_seq+1
  ?trialRows.find(row=>row.id===doc.last_voice_op&&row.snapshot.final?.appliedRevision===doc.revision)?.id
  :undefined;
 const refining=trialPending.filter(row=>!row.choice&&controller.current?.isRefining?.(row.id)).length;
 const reviewing=trialPending.filter(row=>!row.choice).length-refining;
 const trialStatus=trialPending.length?[
  refining?t('待修复')+' '+refining:'',reviewing?t('待审阅')+' '+reviewing:'',trialPending.length-refining-reviewing?t('待写入')+' '+(trialPending.length-refining-reviewing):'',
 ].filter(Boolean).join(' · '):undefined;
 const setupReason=!activeRoute?(settings.endpoint?'当前地址无效':'识别服务尚未配置')
  :!settings.authorized?'识别服务未授权'
  :permissionRequest==='no-device'?NO_MICROPHONE:permissionRequest==='failed'?'麦克风无法使用'
  :permissionRequest==='requesting'?'等待授权…':!permission||permissionRequest==='denied'?'麦克风未授权'
  :activeRoute.kind==='stream'&&settings.lang!=='zh'?STREAM_LANGUAGE:'';
 const unavailable=!doc?(error||'正在打开本地文稿…')
  :pending.length||(!trialEnabled&&trialPending.length)?'请先处理上次未确认的语音段':setupReason;
 const serviceFailure=view.phase==='failed'&&SERVICE_FAILURES.includes(view.message)?view.message:'';
 const canFixSetup=!!doc&&!controlled&&!pending.length&&!!setupReason;
 function canStartVoice(fromMenu=false){
  return AppState.currentState==='active'&&!editing&&sheet===(fromMenu?'more':null)&&!confirmation&&!drag.current&&!pointer.current&&!busy&&!controller.current?.busy;
 }
 function startVoice(fromMenu=false){
  if(!canStartVoice(fromMenu))return false;
  if(unavailable&&!controlled){emitVoiceFeedback(feedbackEvent(pending.length||trialPending.length?'pending':'failed',null,'captureUnavailable'));return false;}
  if(!controller.current?.begin(settingsRef.current))return false;
  recordingFormat.current=preferred;
  controller.current.setFormat?.(recordingFormat.current);
  setPreferred('plain');
  setVoiceHold('record');setCandidate(preferred);return true;
 }
 function startMenuRecording(){
  if(!startVoice(true))return;
  sheetOrigin.current='recording';
  followRecordingFocus.current=true;
  setSheet(null);
 }
 function grant(e:GestureResponderEvent){
  if(e.nativeEvent.touches.length===1)beginPointer(e.nativeEvent.pageX,e.nativeEvent.pageY);
 }
 function beginPointer(x:number,y:number){
  if(!canStartVoice())return false;
  const practice=!controlled&&Boolean(unavailable);
  if(practice&&!canFixSetup)emitVoiceFeedback(feedbackEvent(pending.length||trialPending.length?'pending':'failed',null,'captureUnavailable'));
  if(!practice&&!startVoice())return false;
  pointer.current={x,y,format:'plain',practice,dragged:false};return true;
 }
 function movePointer(pageX:number,pageY:number){
  const p=pointer.current;if(!p)return;
  const x=pageX-p.x,y=pageY-p.y;
  if(p.practice&&!p.dragged){
   if(Math.hypot(x,y)<TAP_SLOP)return;
   p.dragged=true;
   setVoiceHold('practice');
  }
  const f=classify(x,y,p.format);
  const chosen=f==='plain'&&!p.practice?recordingFormat.current:f;
  if(!p.practice){haptic(f,p.format);controller.current?.setFormat?.(chosen)}
  p.format=f;
  setCandidate(chosen);setMotion({x,y});
 }
 function releasePointer(pageX:number,pageY:number){
  const p=pointer.current;if(!p)return;
  const x=pageX-p.x,y=pageY-p.y;
  const f=classify(x,y,p.format);const chosen=f==='plain'?recordingFormat.current:f;
  resetPointer();
  if(!p.practice)void controller.current?.finish(chosen);
  else if(canFixSetup&&!p.dragged&&Math.hypot(x,y)<TAP_SLOP)openSheet('settings','voiceSettings');
 }
 function accessibleActivate(){
  if(pointer.current)return;
  if(controller.current?.busy){if(view.phase==='recording'||view.phase==='starting'){resetPointer();void controller.current.finish(recordingFormat.current)}return}
  if(canStartVoice()&&canFixSetup){openSheet('settings','voiceSettings');return}
  startVoice();
 }
 const head=pending[0],showPending=!!head&&!busy;
 const available=Math.max(0,workHeight-SPLIT_HEIGHT-(showPending?pendingHeight:0));
 const minRatio=available?Math.max(.25,Math.min(120,Math.round(available*.30))/available):.25;
 const maxRatio=available?Math.min(.60,1-Math.min(280,Math.round(available*.58))/available):.60;
 const clampRatio=(n:number)=>Math.min(maxRatio,Math.max(minRatio,n));
 const draftRatio=clampRatio(ratio);
 const draftHeight=available?Math.round(available*draftRatio):0;
 const splitLocked=busy||editing;
 function startSplit(_x:number,y:number){
  if(splitLocked||controller.current?.busy||drag.current||pointer.current||sheet||confirmation)return false;
  drag.current={y,ratio:draftRatio};return true;
 }
 function moveSplit(_x:number,y:number){
  if(drag.current)setRatio(clampRatio(drag.current.ratio+(y-drag.current.y)/Math.max(1,available)));
 }
 function releaseSplit(_x:number,y:number){
  const d=drag.current;if(!d)return;
  drag.current=null;applySplit(d.ratio+(y-d.y)/Math.max(1,available));
 }
 function cancelSplit(){if(drag.current)setRatio(drag.current.ratio);drag.current=null;}
 function applySplit(value:number){
  const next=clampRatio(value);
  if(!store.current||persist({split:next})){setRatio(next);return}
  setRatio(settingsRef.current.split);notify('设置保存失败');
 }
 function stepSplit(key:string){
  if(splitLocked||drag.current||pointer.current||sheet||confirmation)return false;
  if(key==='Home'){applySplit(.4);return true}
  if(key==='ArrowDown'||key==='ArrowUp'){applySplit(draftRatio+(key==='ArrowDown'?.05:-.05));return true}
  return false;
 }
 const splitActions={start:startSplit,move:moveSplit,release:releaseSplit,cancel:cancelSplit,key:stepSplit};
 const splitRef=useWebPointer(splitActions,splitLocked?'default':'ns-resize');
 const splitLineRef=useWebPointer(splitActions,splitLocked?'default':'ns-resize');
 const voiceRef=useWebPointer({start:beginPointer,move:movePointer,release:releasePointer,cancel:cancelPointer,key:key=>{
  if(key!=='Enter'&&key!==' ')return false;
  accessibleActivate();return true;
 }},'grab');
 const nativeSplit=isBrowser?{}:{onStartShouldSetResponder:()=>!busy&&!editing,
  onResponderGrant:(e:GestureResponderEvent)=>{if(e.nativeEvent.touches.length===1)startSplit(e.nativeEvent.pageX,e.nativeEvent.pageY)},
  onResponderMove:(e:GestureResponderEvent)=>{
   if(e.nativeEvent.touches.length!==1){cancelSplit();return}moveSplit(e.nativeEvent.pageX,e.nativeEvent.pageY);
  },
  onResponderRelease:(e:GestureResponderEvent)=>releaseSplit(e.nativeEvent.pageX,e.nativeEvent.pageY),onResponderTerminate:cancelSplit};
 const nativeVoice=isBrowser?{}:{onStartShouldSetResponder:()=>canStartVoice(),
  onResponderGrant:grant,onResponderMove:(e:GestureResponderEvent)=>{
   if(e.nativeEvent.touches.length!==1){cancelPointer();return}movePointer(e.nativeEvent.pageX,e.nativeEvent.pageY);
  },onResponderRelease:(e:GestureResponderEvent)=>releasePointer(e.nativeEvent.pageX,e.nativeEvent.pageY),
  onResponderTerminationRequest:()=>true,onResponderTerminate:cancelPointer,
  onTouchStart:(e:GestureResponderEvent)=>{if(e.nativeEvent.touches.length>1&&pointer.current)cancelPointer()}};
 const boardTop=Math.max(50,Math.ceil(transcriptHeight)+12);
 const boardSize=Math.max(64,Math.min(420,voiceSize.width,voiceSize.height-boardTop-30));
 const boardMaxWidth=Math.max(0,Math.min(480,voiceSize.width-16));
 const boardWidth=Math.min(Math.max(boardSize,200),boardMaxWidth);
 const tier=candidate==='plain'?'默认档':FAR.has(candidate)?'远档':'近档';
 const practice=voiceHold==='practice';
 const showSetup=!busy&&!practice&&!!doc&&!controlled&&!pending.length&&(!!setupReason||!!serviceFailure);
 const handsFreeActive=voiceHold==='record'&&!pointer.current&&(view.phase==='starting'||view.phase==='recording');
 const transcriptActionStyle=showSetup||handsFreeActive?{
  paddingRight:handsFreeActive?Math.max(voiceActionSize.width,108)+6:50,
  minHeight:handsFreeActive?Math.max(44,voiceActionSize.height):44,
 }:undefined;
 const canUseVoiceMenu=!editing&&!busy&&!practice&&!unavailable;
 const showFinalCancel=view.phase==='finalizing'&&view.message!=='取消中…';
 useEffect(()=>{
  if(sheet||sheetOrigin.current==='recording'||!followRecordingFocus.current)return;
  const frame=requestAnimationFrame(()=>{
   if(!busy)followRecordingFocus.current=false;
   if(isBrowser){
    const active=document.activeElement;
    if(active!==document.body&&active!==(moreButton.current as unknown as HTMLElement|null))return;
   }
   focusButton(recordActionButton.current??(!busy?moreButton.current:null));
  });
  return()=>cancelAnimationFrame(frame);
 },[sheet,busy,handsFreeActive,showFinalCancel]);
 const showPracticeHint=!busy&&!practice&&!controlled&&(canFixSetup||!doc);
 const idleCaption='按住说话，拖动选格式';
 const voiceCaption=view.text||(view.message?t(view.message):t(idleCaption));
 const discardedPending=view.phase==='cancelled'&&view.message==='未确认段已放弃';
 const caption=practice?t('手势练习 · 未录音'):!busy&&unavailable&&!controlled&&!discardedPending?t(unavailable):voiceCaption;
 const draftEditorStyle=[s.editor,devicesExpanded&&{paddingRight:deviceRailWidth+22}];
 const isSettingsSheet=sheet==='settings';
 const avoidSettingsKeyboard=!isBrowser&&isSettingsSheet;
 const SheetBackdrop=avoidSettingsKeyboard?KeyboardAvoidingView:View;
 const sheetTitle=t(confirmation?.title??(sheet==='devices'?'电脑连接':sheet==='confirm'?'恢复语音段':sheet==='format'?'下一段格式':sheet==='segments'?'语音段':'设置'));
 return <SafeAreaView style={[s.safe,webFrame,isBrowser&&s.webShadow]} edges={['top','bottom','left','right']}>
  <DraftToolbar t={t} language={language} full={full} editing={editing} busy={busy} menuOpen={sheet==='more'} devicesExpanded={devicesExpanded}
   canEdit={!!doc&&pending.length===0&&trialPending.length===0} canCopy={!!doc} onEdit={toggleEdit} onCopy={copyDraft}
   trialStatus={trialStatus} segmentsButtonRef={segmentsButton} onSegments={()=>openSegments()}
   onFull={toggleFull} moreButtonRef={moreButton} onMore={()=>{sheetOrigin.current='more';setSheet('more')}} onToggleDevices={()=>setDevicesExpanded(expanded=>!expanded)}/>
  {error?<View style={s.storageAlert}>
   <Text accessibilityRole="alert" accessibilityLanguage={language} style={[s.error,{flex:1}]}>{t(error)}</Text>
   {!doc&&isBrowser&&<Pressable accessibilityRole="button" style={s.voiceAction} onPress={()=>{setError('');setStoreAttempt(attempt=>attempt+1)}}><Text style={s.link}>{t('重试')}</Text></Pressable>}
  </View>:null}
  <View style={s.work} onLayout={e=>setWorkHeight(e.nativeEvent.layout.height)}>
   {!full&&<>
    <View testID="draft-pane" style={[s.draft,{height:available?draftHeight:'40%'}]}>
    {editing?<TextInput accessibilityLabel={t("Markdown 源文")} multiline value={edit} onChangeText={setEdit} style={draftEditorStyle} textAlignVertical="top" maxLength={1000000}/>:<ScrollView style={draftEditorStyle} contentContainerStyle={{paddingBottom:12}}>
     {doc?<DraftPreview value={doc.body} locale={locale}/>:error?null:
      <Text accessibilityLiveRegion="polite" style={s.placeholder}>{t('正在打开本地文稿…')}</Text>}
    </ScrollView>}
    </View>
    <View ref={splitLineRef} testID="draft-splitter-line" accessible={false} style={s.split} {...nativeSplit}>
     <View pointerEvents="none" style={[s.grip,splitLocked&&s.disabled]}/>
    </View>
    <View ref={splitRef} testID="draft-splitter" accessibilityRole="adjustable" accessibilityLanguage={language} accessibilityLabel={t("调整文稿高度")}
     tabIndex={splitLocked?-1:0} aria-disabled={splitLocked} accessibilityState={{disabled:splitLocked}} pointerEvents={splitLocked?'none':'auto'}
     aria-valuemin={Math.round(minRatio*100)} aria-valuemax={Math.round(maxRatio*100)} aria-valuenow={Math.round(draftRatio*100)}
     accessibilityValue={{min:Math.round(minRatio*100),max:Math.round(maxRatio*100),now:Math.round(draftRatio*100)}}
     accessibilityActions={[{name:'increment'},{name:'decrement'}]} onAccessibilityAction={e=>stepSplit(e.nativeEvent.actionName==='increment'?'ArrowDown':'ArrowUp')}
     style={[s.splitHit,{top:draftHeight-(SPLIT_HIT_HEIGHT-SPLIT_HEIGHT)}]} {...nativeSplit}/>
   </>}
   {showPending&&<View style={s.pending} onLayout={e=>setPendingHeight(e.nativeEvent.layout.height)}><Text numberOfLines={2} style={{flex:1,color:'#73562b'}}>{pendingFinal?.text||head.review_text||t('上次语音段未确认，无可恢复文字。')}</Text>
    {pendingFinal&&<Pressable accessibilityRole="button" style={s.voiceAction} onPress={()=>setSheet('confirm')}><Text style={s.link}>{t('恢复语音段')}</Text></Pressable>}
    {head.review_text&&<Pressable accessibilityRole="button" style={s.voiceAction} onPress={()=>void copy(head.review_text!)}><Text style={s.link}>{t('复制')}</Text></Pressable>}
    <Pressable accessibilityRole="button" style={s.voiceAction} onPress={()=>discard(head)}><Text style={s.cancelText}>{t('放弃')}</Text></Pressable>
   </View>}
   <View style={s.voice}>
   <View ref={voiceRef} testID="voice-pane" style={s.voice} onLayout={e=>setVoiceSize(e.nativeEvent.layout)}
    accessible accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t("语音操作区")} accessibilityHint={t(canFixSetup?'打开语音设置':'按住说话并滑动选择 Markdown 格式，向上取消')}
    tabIndex={0} accessibilityActions={[{name:'activate',label:t('开始或结束语音输入')}]} onAccessibilityAction={accessibleActivate} {...nativeVoice}>
    <View testID="voice-transcript" pointerEvents="none" onLayout={e=>setTranscriptHeight(e.nativeEvent.layout.height)} style={[s.transcript,busy&&s.transcriptActive,transcriptActionStyle]}>
     {busy&&<View style={[s.dot,{backgroundColor:view.phase==='recording'?'#138269':'#a36c24'}]}/>}
     <View style={s.transcriptCopy}>
      <Text accessibilityLiveRegion="polite" accessibilityLanguage={view.text&&!practice?undefined:language} accessibilityLabel={view.phase==='recording'?t('录音中')+' '+view.text:undefined}
       numberOfLines={view.text&&!practice?2:undefined} style={s.transcriptText}>{caption}</Text>
      {showPracticeHint&&<Text accessibilityLanguage={language} style={s.practiceHint}>{t('拖动可练习手势 · 未录音')}</Text>}
     </View>
    </View>
    <View pointerEvents="none" style={[s.boardArea,{paddingTop:boardTop}]}>{voiceSize.width>0&&<Board locale={locale} size={boardSize} width={boardWidth} maxWidth={boardMaxWidth} dx={motion.x} dy={motion.y} candidate={candidate} guide={settings.guide} active={voiceHold!==null}/>}</View>
    <View pointerEvents="none" style={s.feedback}>
     {controlled&&<Text style={s.testLabel}>{t('UI 测试 · 受控输入')}</Text>}
     {voiceHold?<View testID="gesture-candidate" pointerEvents="none" style={[s.candidate,candidate==='cancel'&&s.cancelKnob]}>
      <Text accessibilityLiveRegion="polite" accessibilityLanguage={language} style={s.candidateText}>{formatLabel(locale,candidate)} · {t(tier)} · {t(practice?'松手归中':candidate==='cancel'?'松手取消':view.phase==='starting'?'等待麦克风':handsFreeActive?'录音中':'松手完成')}</Text>
     </View>:view.phase!=='finalizing'&&view.text&&view.message?<Text numberOfLines={1} style={s.result}>{t(view.message)}</Text>:null}
    </View>
   </View>
   {showSetup&&<Pressable ref={voiceSettingsButton} testID="voice-settings" accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('打开语音设置')}
    style={({pressed})=>[s.icon,s.voiceSettings,pressed&&s.iconPressed]} onPress={()=>openSheet('settings','voiceSettings')}><Text accessible={false} style={s.iconText}>{'⚙︎'}</Text></Pressable>}
   {handsFreeActive&&<Pressable ref={recordActionButton} testID="hands-free" accessibilityRole="button" accessibilityLanguage={language} style={[s.voiceAction,s.voiceSetup,s.handsFree]}
    onLayout={e=>setVoiceActionSize(e.nativeEvent.layout)} onPress={view.phase==='starting'?cancelSegment:accessibleActivate}><Text style={[s.link,s.voiceActionLabel]}>{t(view.phase==='starting'?'取消本段':'停止')}</Text></Pressable>}
   </View>
   <DeviceRail t={t} language={language} expanded={devicesExpanded} busy={busy} full={full} buttonRef={deviceButton} onWidth={setDeviceRailWidth} onDevices={()=>openSheet('devices','deviceRail')}/>
   {showFinalCancel&&<View pointerEvents="box-none" style={s.feedback}>
    {view.text?<Text pointerEvents="none" numberOfLines={1} style={s.result}>{t(view.message)}</Text>:null}
    <Pressable ref={recordActionButton} accessibilityRole="button" accessibilityLanguage={language} style={s.format} onPress={cancelSegment}><Text style={s.cancelText}>{t('取消本段')}</Text></Pressable>
   </View>}
  </View>
  <Modal visible={sheet!==null||confirmation!==null} transparent animationType="none" accessibilityLabel={sheet==='more'?t('更多操作'):sheetTitle}
    onRequestClose={closeSheet} onDismiss={isBrowser?restoreSheetFocus:undefined}
    onShow={()=>{if(!isBrowser&&focusSheet)focusSheetEntry()}}>
   {sheet==='more'?<DraftToolbarMenu t={t} language={language} canManage={!!doc&&!busy} canRecord={canUseVoiceMenu} frameStyle={webFrame} firstItemRef={menuFirstItem} onClose={closeSheet}
    selectedFormat={preferred==='plain'?undefined:t('已选择 ')+formatLabel(locale,preferred)} onRecord={startMenuRecording} onFormat={()=>openSheet('format')}
    onDevices={()=>openSheet('devices')} onSettings={()=>openSheet('settings')} onClear={()=>{setSheet(null);clear()}} canClear={trialPending.length===0}
    onSegments={trialAvailable||trialRows.length?()=>openSegments(true):undefined}/>:
   <SheetBackdrop style={s.modalBg} {...(avoidSettingsKeyboard?{behavior:'padding' as const}:{})}>
   {isBrowser?<View testID="sheet-backdrop" aria-hidden onStartShouldSetResponder={()=>true}
    onResponderRelease={closeSheet} style={StyleSheet.absoluteFill}/>:
    <Pressable testID="sheet-backdrop" accessible={false} accessibilityElementsHidden
     importantForAccessibility="no-hide-descendants" onPress={closeSheet} style={StyleSheet.absoluteFill}/>}
   <SafeAreaView pointerEvents="box-none" style={[s.modalFrame,webFrame,isSettingsSheet&&isBrowser&&s.settingsFrame]}
    edges={isSettingsSheet?['top','left','right']:['top','bottom','left','right']}>
    <SafeAreaView testID="floating-sheet" edges={isSettingsSheet?['bottom']:[]} style={[s.sheet,isSettingsSheet&&s.settingsSheet,
     sheet==='devices'&&s.computerSheet,
     sheet==='devices'&&windowWidth>windowHeight&&windowHeight<=650&&s.landscapeComputerSheet]}>
     <View style={s.sheetHeader}>
      <Text accessibilityRole="header" accessibilityLanguage={language} style={s.sheetTitle}>{sheetTitle}</Text>
      <IconButton buttonRef={sheetClose} label={t('关闭')} language={language} glyph="×" onPress={closeSheet}/>
     </View>
     <ScrollView ref={sheetContent} testID="sheet-content" style={s.sheetContent} contentContainerStyle={isSettingsSheet?s.settingsContent:undefined} keyboardShouldPersistTaps="handled">
      {confirmation?<>
       <Text style={s.paragraph}>{t(confirmation.detail)}</Text>
       <View style={s.confirmActions}>
        <Pressable style={s.format} accessibilityRole="button" onPress={closeSheet}><Text style={s.link}>{t('取消')}</Text></Pressable>
        <Pressable style={[s.format,s.destructive]} accessibilityRole="button" onPress={()=>{setConfirmation(null);confirmation.apply()}}><Text style={s.cancelText}>{t(confirmation.label)}</Text></Pressable>
       </View>
      </>:sheet==='confirm'?<>
       {pendingFinal?<><Text style={s.sectionTitle}>{formatLabel(locale,pendingFinal.format_intent)}</Text>
       <Text style={s.help}>{t('原始转写')}</Text><Text selectable style={[s.paragraph,{marginBottom:12}]}>{pendingFinal.text}</Text>
       {pendingFinal.refinement?.review&&<View>
        <Text style={s.sectionTitle}>{t('本地结果')}</Text><Text selectable style={s.paragraph}>{pendingFinal.refinement.review.review.localText}</Text>
        <Text style={[s.sectionTitle,{marginTop:10}]}>{t('AI 建议')}</Text><Text selectable style={s.paragraph}>{pendingFinal.refinement.review.review.suggestionText??t('未生成')}</Text>
        {[...pendingFinal.refinement.review.review.localChanges,...pendingFinal.refinement.review.review.aiChanges].map((c,i)=><Text selectable key={i} style={s.help}>{c.from} → {c.to} · {c.source} · {c.reason}</Text>)}
        {pendingFinal.refinement.review.review.uncertain.map((u,i)=><Text selectable key={i} style={s.help}>{t('待确认')}：{u.text} · {u.source} · {u.reason}</Text>)}
        <Text style={s.help}>{t('实际模型调用')}：{pendingFinal.refinement.review.review.modelCalls}</Text>
       </View>}
       {pendingFinal.refinement?.review&&pendingFinal.refinement.state==='RAW_SAVED'?
        <Pressable style={[s.format,s.selected]} accessibilityRole="button" onPress={acknowledge}><Text style={s.link}>{t('确认识别原文（不写入文稿）')}</Text></Pressable>:
        <View style={s.formats}>
         <Pressable style={[s.format,s.selected]} accessibilityRole="button" onPress={()=>confirm('raw')}><Text style={s.link}>{t('采用原文并写入')}</Text></Pressable>
         {pendingFinal.refinement?.review?.allowed.includes('local')&&<Pressable style={s.format} accessibilityRole="button" onPress={()=>confirm('local')}><Text style={s.link}>{t('采用本地结果并写入')}</Text></Pressable>}
         {pendingFinal.refinement?.review?.allowed.includes('suggestion')&&<Pressable style={s.format} accessibilityRole="button" onPress={()=>confirm('suggestion')}><Text style={s.link}>{t('采用 AI 建议并写入')}</Text></Pressable>}
        </View>}
       <View style={s.line}><Pressable accessibilityRole="button" onPress={()=>{if(head)discard(head)}}><Text style={{color:'#a03832'}}>{t("取消本段")}</Text></Pressable><Pressable accessibilityRole="button" onPress={()=>void copy(pendingFinal.text)}><Text style={s.link}>{t("复制待确认文字")}</Text></Pressable></View></>:<Text style={s.help}>{t("暂无可确认终稿")}</Text>}
      </>:sheet==='segments'?<CandidateReview rows={trialRows} locale={locale} t={t} available={trialAvailable} enabled={trialEnabled} warm={trialWarm} fixture={trialFixture} scrollRef={sheetContent}
       onToggle={toggleTrial} working={id=>controller.current?.isRefining?.(id)===true} onCancel={id=>controller.current?.cancelRefinement?.(id)}
       onSubmit={(text,format)=>{
        try{controller.current?.submitTrialFixture?.(text,format);return true}catch{notify('本段未能写入文稿');return false}
       }} onChoose={chooseTrial} onCopy={text=>void copy(text)} restoreId={restorableTrialId} onRestore={id=>{
        try{store.current?.restoreTrial(id);notify('已保存');refresh()}
        catch{notify('文稿已变化，仍可复制原文')}
       }}/>
      :sheet==='devices'?<ComputerSettings t={t}/>:sheet==='format'?<>
       <Text style={s.help}>{t('只用于下一段录音，之后恢复普通文字。')}</Text>
       <View accessibilityRole="radiogroup" accessibilityLabel={t('下一段格式')} style={s.formats}>
        {FORMATS.filter(format=>format!=='cancel').map(format=><Pressable key={format} testID={'format-'+format}
         accessibilityRole="radio" accessibilityLanguage={language} accessibilityState={{checked:preferred===format}} aria-checked={preferred===format}
         {...radioKeyboard(preferred===format,()=>setPreferred(format))} onPress={()=>setPreferred(format)}
         style={[s.format,preferred===format&&s.selected]}><Text>{formatLabel(locale,format)}</Text></Pressable>)}
       </View>
      </>:<VoiceSettings locale={locale} settings={settings} store={store.current} canSave={!!doc} storageError={error}
       addressDraft={addressDraft} onAddressDraft={setAddressDraft} saveSettings={persist} permission={permission}
       microphoneRequest={permissionRequest} requestMicrophone={()=>void grantMicrophone()}
       serviceError={serviceFailure} previewFeedback={previewVoiceFeedback}/>}
     </ScrollView>
    </SafeAreaView>
   </SafeAreaView>
   </SheetBackdrop>}
  </Modal>
 </SafeAreaView>;
}
const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:'#fff'},webBackdrop:{backgroundColor:'#edf0f3'},webShadow:{boxShadow:'0px 0px 28px #172b3516'},
 icon:{width:44,height:44,alignItems:'center',justifyContent:'center'},iconText:{fontSize:22,color:'#42645d'},disabled:{opacity:.35},
 work:{flex:1,minHeight:0,overflow:'hidden'},draft:{backgroundColor:'#fff',overflow:'hidden',flexShrink:0},
 sectionTitle:{fontWeight:'600',color:'#2c4440',flexShrink:1},editor:{flex:1,paddingHorizontal:15,paddingVertical:10,color:'#202b32',fontSize:14},
 placeholder:{fontSize:14,color:'#63786e',marginTop:3},paragraph:{fontSize:14,lineHeight:21,color:'#202b32'},blankLine:{height:9},
 split:{height:SPLIT_HEIGHT,flexShrink:0,alignItems:'center',justifyContent:'center',backgroundColor:'#f3f8f5',borderTopWidth:1,borderTopColor:'#cedbd4'},
   splitHit:{position:'absolute',width:88,height:SPLIT_HIT_HEIGHT,alignSelf:'center',zIndex:2},grip:{height:4,width:38,borderRadius:3,backgroundColor:'#5e8275'},
 voice:{flex:1,minHeight:0,overflow:'hidden',backgroundColor:'#f5f9f7'},
 transcript:{position:'absolute',top:4,left:12,right:12,minHeight:42,flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:9,paddingVertical:3,borderWidth:1,borderRadius:7,borderColor:'#dce7e2',zIndex:1},
   transcriptActive:{backgroundColor:'#fff',borderColor:'#a4cbbd'},transcriptCopy:{flex:1,minWidth:0},transcriptText:{fontSize:14,color:'#35564a',lineHeight:18},
   practiceHint:{fontSize:12,color:'#48685d'},voiceSetup:{position:'absolute',top:4,right:12,maxWidth:'45%',zIndex:1,paddingHorizontal:9},
   voiceSettings:{position:'absolute',top:4,right:12,zIndex:2,borderRadius:7},iconPressed:{backgroundColor:'#dcebe5'},
   voiceActionLabel:{textAlign:'center',flexShrink:1},
   handsFree:{minWidth:108},
   voiceAction:{minHeight:44,minWidth:56,alignItems:'center',justifyContent:'center'},storageAlert:{flexDirection:'row',alignItems:'center',backgroundColor:'#fff0ed'},
 dot:{width:7,height:7,borderRadius:4,marginTop:6,alignSelf:'flex-start'},boardArea:{flex:1,alignItems:'center',justifyContent:'center',paddingBottom:30},
 axis:{position:'absolute',height:1,backgroundColor:'#d5dfdb'},ring:{position:'absolute',borderWidth:1,borderStyle:'dashed',borderColor:'#c7d6d2'},
 inner:{borderColor:'#a6c8bf'},activeRing:{borderColor:'#087f75',borderWidth:2},origin:{position:'absolute',backgroundColor:'#087f7521'},
 anchor:{position:'absolute',alignItems:'center',justifyContent:'center'},anchorText:{color:'#283a36',fontWeight:'600',textAlign:'center',flexShrink:0},
 activeDirection:{zIndex:1},
 pill:{borderRadius:8,borderWidth:1,borderColor:'transparent',backgroundColor:'#e2eeea',paddingHorizontal:3,paddingVertical:2},farPill:{backgroundColor:'#e9eeeb'},farAnchor:{color:'#475b55'},
 selectedPill:{borderColor:'#08796b'},
 activeAnchor:{color:'#075e54',backgroundColor:'#d7ebe4',fontWeight:'700'},cancelText:{color:'#a03832',fontWeight:'600'},
 knob:{position:'absolute',elevation:4,boxShadow:'0px 2px 5px #204b3e29'},knobImage:{width:'100%',height:'100%'},
 cancelKnob:{backgroundColor:'#ad3e3e'},
 feedback:{position:'absolute',bottom:0,left:8,right:8,minHeight:30,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:8},
 candidate:{backgroundColor:'#193e34',paddingHorizontal:8,paddingVertical:3,borderRadius:7,flexShrink:1},candidateText:{fontSize:12,lineHeight:17,color:'#fff',fontWeight:'600'},
 result:{fontSize:12,color:'#385a4d',flexShrink:1},testLabel:{fontSize:10,color:'#755521'},
 pending:{paddingHorizontal:12,flexDirection:'row',alignItems:'center',backgroundColor:'#fff2dd'},
 modalBg:{flex:1,backgroundColor:'#0003'},modalFrame:{flex:1,justifyContent:'flex-end'},
 sheet:{maxHeight:'90%',width:'100%',maxWidth:560,alignSelf:'center',backgroundColor:'#fff',borderTopLeftRadius:17,borderTopRightRadius:17,paddingHorizontal:16,paddingBottom:14},
 settingsFrame:{maxHeight:'100%'},settingsSheet:{paddingBottom:0},settingsContent:{paddingBottom:12},
 computerSheet:{paddingTop:8,paddingBottom:18,elevation:8,boxShadow:'0px -8px 24px #0002'},
 landscapeComputerSheet:{maxWidth:'100%'},
 sheetHeader:{flexShrink:0,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:'#dae2df',marginBottom:8},
 sheetTitle:{flex:1,fontSize:18,fontWeight:'700',color:'#253c37'},sheetContent:{flexGrow:0,flexShrink:1},
 line:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:46,gap:10},link:{fontSize:15,fontWeight:'600',color:'#08796b'},
 help:{fontSize:12,lineHeight:18,color:'#556e64',marginVertical:8},
 formats:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:8},format:{minHeight:44,justifyContent:'center',paddingHorizontal:11,paddingVertical:8,borderRadius:7,borderWidth:1,borderColor:'#d6e0de'},
 selected:{backgroundColor:'#dbeee8',borderColor:'#83b7a7'},confirmActions:{flexDirection:'row',justifyContent:'flex-end',gap:8,marginTop:12},
 destructive:{backgroundColor:'#faefee',borderColor:'#e6c5c2'},error:{padding:8,color:'#a03832',backgroundColor:'#fff0ed'},
});
