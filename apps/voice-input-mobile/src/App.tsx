import React,{useEffect,useRef,useState} from 'react';
import {Animated,AppState,Modal,Pressable,ScrollView,StyleSheet,Switch,Text,TextInput,Vibration,View,type GestureResponderEvent} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Network from 'expo-network';
import {FORMATS,classify,clampKnob,type DocumentRow,type Format,type OpRow} from './core';
import {type Store,type Settings,type PendingFinal} from './storage';
import type {VoiceView} from './controller';
import {createVoiceController,getPermission,isBrowser,isControlledVoice,openStore,requestPermission,useVoiceStream,type VoiceController} from './voiceRuntime';
import {useWebPointer} from './webPointer';
import {validateEndpoint} from './asr';
import {options,resolveLocale,translate,formatLabel,type Locale} from './i18n';
import {RefinementPanel} from './refinement/RefinementPanel';
import {nativeTextModel} from './refinement/nativeTextModel';
import {NATIVE_REFINEMENT_GATE,type Choice} from './refinement/segmentStore';

const EMPTY:VoiceView={phase:'idle',message:'',text:''};
const DEFAULT:Settings={endpoint:'',lang:'zh',uiLocale:'system',authorized:false,haptic:true,guide:true,farDouble:false,split:.4,localRefinement:false};
const FAR=new Set<Format>(['h1','h4','nn']);
type Pointer={x:number;y:number;format:Format};
const SPLIT_HEIGHT=12;
function IconButton({label,glyph,onPress,disabled=false}:{label:string;glyph:string;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[s.icon,disabled&&s.disabled]}><Text style={s.iconText}>{glyph}</Text></Pressable>;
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
  if(h)return <Text key={i} style={[s.paragraph,{fontSize:25-h[1].length*2,fontWeight:'700',marginTop:6}]}><Inline value={h[2]}/></Text>;
  const item=/^- (\[ \] )?(.*)$/.exec(line);
  if(item)return <Text key={i} style={[s.paragraph,{paddingLeft:8}]}>{item[1]?'☐  ':'•  '}<Inline value={item[2]}/></Text>;
  if(line.startsWith('> '))return <Text key={i} style={[s.paragraph,{borderLeftWidth:3,borderLeftColor:'#9eb6b2',paddingLeft:8,color:'#526760'}]}><Inline value={line.slice(2)}/></Text>;
  return <Text key={i} style={s.paragraph}><Inline value={line||' '}/></Text>;
 })}</>;
}
const ANCHORS:ReadonlyArray<[Format,number,number,string?]>=[
 ['cancel',0,-.43,'↑'],['list',-.325,-.317,'↖'],['todo',.325,-.317,'↗'],
 ['h1',-.42,0],['h2',-.24,0],['h3',.24,0],['h4',.42,0],
 ['quote',-.325,.317,'↙'],['bold',.325,.317,'↘'],['nl',0,.23],['nn',0,.43],
];
function Board({size,width,dx,dy,candidate,guide,active,locale}:{size:number;width:number;dx:number;dy:number;candidate:Format;guide:boolean;active:boolean;locale:Locale}){
 const outer=size*122/360,inner=size*62/360,knob=Math.max(25,Math.round(size*86/360));
 const position=useRef(new Animated.ValueXY()).current;
 useEffect(()=>{
  if(active){position.stopAnimation();position.setValue(clampKnob(dx,dy,outer));return}
  const spring=Animated.spring(position,{toValue:{x:0,y:0},speed:26,bounciness:0,useNativeDriver:!isBrowser});
  spring.start();return()=>spring.stop();
 },[active,dx,dy,outer,position]);
 const dot={left:(width-knob)/2,top:(size-knob)/2,width:knob,height:knob,borderRadius:knob/2};
 const center=(radius:number)=>({left:width/2-radius,top:size/2-radius,width:radius*2,height:radius*2,borderRadius:radius});
 return <View testID="gesture-board" pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width,height:size}}>
  {[0,45,90,135].map(angle=><View key={angle} style={[s.axis,{width:outer*2,left:width/2-outer,top:size/2,transform:[{rotate:angle+'deg'}]}]}/>)}
  <View testID="gesture-outer-ring" style={[s.ring,center(outer),active&&FAR.has(candidate)&&s.activeRing]}/>
  <View style={[s.ring,s.inner,center(inner),active&&candidate!=='plain'&&!FAR.has(candidate)&&s.activeRing]}/>
  {active&&(dx!==0||dy!==0)&&<View style={[s.origin,dot]}/>}
  {guide&&ANCHORS.map(([format,x,y,arrow])=><View key={format} testID={'anchor-'+format} style={[s.anchor,{left:width*(.5+x)-34,top:size*(.5+y)-9}]}>
   <Text numberOfLines={1} style={[s.anchorText,{fontSize:Math.max(11,Math.min(15,size*.044))},format.startsWith('h')&&s.pill,format==='cancel'&&s.cancelText,active&&candidate===format&&s.activeAnchor]}>{arrow?arrow+' ':''}{formatLabel(locale,format)}</Text>
  </View>)}
  <Animated.View testID="gesture-handle" style={[s.knob,dot,{transform:position.getTranslateTransform()},active&&candidate==='cancel'&&s.cancelKnob]}>
   <View style={[s.mic,{transform:[{scale:Math.max(.8,knob/48)}]}]}><View style={s.micStem}/><View style={s.micFoot}/><View style={s.micStand}/></View>
  </Animated.View>
 </View>;
}
export default function App(){return <SafeAreaProvider><Main/></SafeAreaProvider>}
function Main(){
 const stream=useVoiceStream();
 const store=useRef<Store|null>(null),controller=useRef<VoiceController|null>(null),pointer=useRef<Pointer|null>(null);
 const drag=useRef<{y:number;ratio:number}|null>(null);
 const [doc,setDoc]=useState<DocumentRow|null>(null),[pending,setPending]=useState<OpRow[]>([]),[pendingFinal,setPendingFinal]=useState<PendingFinal|null>(null),[settings,setSettings]=useState<Settings>(DEFAULT);
 const [config,setConfig]=useState<Settings>(DEFAULT),[permission,setPermission]=useState(false);
 const [view,setView]=useState<VoiceView>(EMPTY),[error,setError]=useState(''),[sheet,setSheet]=useState<'settings'|'devices'|'confirm'|null>(null);
 const [confirmation,setConfirmation]=useState<{title:string;detail:string;label:string;apply:()=>void}|null>(null);
 const [ip,setIp]=useState(''),[editing,setEditing]=useState(false),[edit,setEdit]=useState(''),[full,setFull]=useState(false),[configError,setConfigError]=useState(false);
 const [candidate,setCandidate]=useState<Format>('plain'),[preferred,setPreferred]=useState<Format>('plain');
 const [motion,setMotion]=useState({x:0,y:0}),[held,setHeld]=useState(false);
 const [workHeight,setWorkHeight]=useState(0),[pendingHeight,setPendingHeight]=useState(0),[voiceSize,setVoiceSize]=useState({width:0,height:0});
 const [ratio,setRatio]=useState(.4);
 const settingsRef=useRef(settings);settingsRef.current=settings;
 const busy=held||['starting','recording','finalizing'].includes(view.phase);
 const controlled=isControlledVoice();
 const locale=resolveLocale(settings.uiLocale,Intl.DateTimeFormat().resolvedOptions().locale);
 const t=(key:string)=>translate(locale,key);
 const localeTitle=(p:Settings['uiLocale'])=>p==='system'?t('跟随系统'):p==='zh'?'简体中文':p==='ja'?'日本語':'English';
 function refresh(){
  try{const d=store.current?.document();if(d)setDoc(d);setPending(store.current?.pending()??[]);setPendingFinal(store.current?.pendingFinal()??null)}
  catch{setError('本地存储读取失败')}
 }
 function notify(message:string){setView(v=>({...v,message}));}
 useEffect(()=>{
  let disposed=false;
  function refreshPermission(){void getPermission().then(granted=>{if(!disposed)setPermission(granted)}).catch(()=>{if(!disposed)setPermission(false)});}
  void openStore().then(local=>{
   if(disposed){local.close();return}
   try{
    const d=local.document(),rows=local.pending(),final=local.pendingFinal(),pref=local.settings();
    let previousPhase:VoiceView['phase']='idle';
    const c=createVoiceController(local,stream,v=>{
     if(disposed)return;
     setView(previous=>v.phase==='finalizing'&&v.message!=='取消中…'&&!v.text?{...v,text:previous.text}:v);
     if(settingsRef.current.haptic&&v.phase!==previousPhase){
      if(v.phase==='recording')Vibration.vibrate(70);
      if(v.phase==='cancelled')Vibration.vibrate([0,120,50,30]);
      if(v.phase==='committed')Vibration.vibrate([0,35,40,70]);
     }
     previousPhase=v.phase;
     if(['failed','cancelled','awaiting_confirmation','committed'].includes(v.phase))resetPointer();
     if(v.phase==='awaiting_confirmation')setSheet('confirm');
    },()=>{if(!disposed)refresh()});
    store.current=local;controller.current=c;
    setDoc(d);setPending(rows);setPendingFinal(final);setSettings(pref);setRatio(pref.split);setError('');
    refreshPermission();
   }catch{try{local.close()}catch{}setError('本地存储读取失败')}
  }).catch(()=>{if(!disposed)setError('无法打开本地文稿数据库')});
  const sub=AppState.addEventListener('change',state=>{
   if(state!=='active')cancelPointer();
   else refreshPermission();
  });
  return()=>{
   disposed=true;sub.remove();
   const local=store.current,c=controller.current;
   controller.current=null;store.current=null;
   if(c&&local)void c.dispose().finally(()=>local.close());
  };
 },[stream]);
 function persist(v:Settings){try{store.current?.saveSettings(v);setSettings(v);return true}catch{notify('设置保存失败');return false}}
 function openSheet(kind:'settings'|'devices'){
  if(controller.current?.busy)return;
  if(editing&&!saveEdit())return;
  setConfig({...settings});setConfigError(false);setSheet(kind);
  if(kind==='devices'&&!isBrowser)refreshIp();
 }
 function refreshIp(){setIp('');void Network.getIpAddressAsync().then(setIp).catch(()=>setIp('无法读取'))}
 function closeSheet(){
  if(confirmation){setConfirmation(null);return}
  if(sheet==='settings'){
   try{if(config.endpoint.trim()||config.authorized)validateEndpoint(config.endpoint)}catch{setConfigError(true);return}
   if(!persist({...config,split:ratio}))return;
  }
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
    try{const d=store.current?.document();if(!d||!store.current)return;setDoc(store.current.clear(d));setPending([]);setPendingFinal(null);setEdit('');setEditing(false);notify('已清空')}
    catch{notify('清空失败，文稿未确认修改')}
  }});
 }
 function acknowledge(){
  if(!pendingFinal?.refinement||!store.current||controller.current?.busy)return;
  const r=pendingFinal.refinement;
  try{store.current.acknowledgeHead(pendingFinal.operation_id,r.rawHash,r.reviewHash);refresh()}
  catch{notify('确认失败，文稿状态待核验');refresh()}
 }
 function confirm(choice:Choice='raw'){
  if(!pendingFinal||!store.current||controller.current?.busy||editing)return;
  try{
   const r=pendingFinal.refinement;
   const text=choice==='raw'?pendingFinal.text:choice==='local'?r?.review?.review.localText:r?.review?.review.suggestionText;
   if(!text)throw Error('missing-selection');
   // One explicit click for an original-only segment. When a review exists,
   // ASR confirmation and choice are separate actions and separately persisted.
   if(r&&!r.review&&r.state==='RAW_SAVED'&&choice==='raw')store.current.acknowledgeHead(pendingFinal.operation_id,r.rawHash,r.reviewHash);
   setDoc(store.current.confirmHead(pendingFinal.operation_id,choice,r?.rawHash,r?.reviewHash??null));refresh();setSheet(null);
   setView({phase:'committed',message:'已保存到本地文稿',text});
   if(settings.haptic)Vibration.vibrate([0,35,40,70]);
  }catch{notify('确认失败，文稿状态待核验');refresh()}
 }
 function discard(row:OpRow){
  setConfirmation({title:'放弃未确认段？',detail:'不会删除已经保存的文稿。',label:'放弃',apply:()=>{
   try{store.current?.discardHead(row.id);refresh();setSheet(null);notify('未确认段已放弃')}catch{notify('未能处理该段')}
  }});
 }
 async function copy(value:string){try{await Clipboard.setStringAsync(value);notify('已复制')}catch{notify('复制失败')}}
 function haptic(next:Format,prev:Format){
  if(!settings.haptic||next===prev)return;
  if(next==='cancel')Vibration.vibrate([0,35,45,35]);
  else if(FAR.has(next))Vibration.vibrate(settings.farDouble?[0,35,45,35]:95);
  else Vibration.vibrate(next==='plain'||FAR.has(prev)?18:35);
 }
 function resetPointer(){pointer.current=null;setHeld(false);setMotion({x:0,y:0});setCandidate('plain')}
 function cancelPointer(){resetPointer();void controller.current?.cancel()}
 function startVoice(){
  if(AppState.currentState!=='active'||editing||sheet||confirmation||drag.current||controller.current?.busy)return false;
  if(isBrowser&&!isControlledVoice()){notify('浏览器版的录音当前不可用');return false}
  if(!isBrowser&&!permission){notify('请先在设置中授权麦克风');return false}
  if(!controller.current?.begin(settings))return false;
  controller.current.setFormat?.(preferred);
  setHeld(true);setCandidate(preferred);return true;
 }
 function grant(e:GestureResponderEvent){
  if(e.nativeEvent.touches.length===1)beginPointer(e.nativeEvent.pageX,e.nativeEvent.pageY);
 }
 function beginPointer(x:number,y:number){
  if(!startVoice())return false;
  pointer.current={x,y,format:'plain'};return true;
 }
 function movePointer(pageX:number,pageY:number){
  const p=pointer.current;if(!p)return;
  const x=pageX-p.x,y=pageY-p.y;
  const f=classify(x,y,p.format);haptic(f,p.format);p.format=f;
  controller.current?.setFormat?.(f==='plain'?preferred:f);
  setCandidate(f==='plain'?preferred:f);setMotion({x,y});
 }
 function releasePointer(pageX:number,pageY:number){
  const p=pointer.current;if(!p)return;
  const x=pageX-p.x,y=pageY-p.y;
  const f=classify(x,y,p.format);const chosen=f==='plain'?preferred:f;
  resetPointer();setPreferred('plain');void controller.current?.finish(chosen);
 }
 function accessibleActivate(){
  if(pointer.current)return;
  if(controller.current?.busy){if(view.phase==='recording'||view.phase==='starting'){resetPointer();void controller.current.finish(preferred);setPreferred('plain')}return}
  startVoice();
 }
 const head=pending[0],showPending=!!head&&!busy;
 const available=Math.max(0,workHeight-SPLIT_HEIGHT-(showPending?pendingHeight:0));
 const minRatio=available?Math.max(.25,Math.min(120,Math.round(available*.30))/available):.25;
 const maxRatio=available?Math.min(.60,1-Math.min(280,Math.round(available*.58))/available):.60;
 const clampRatio=(n:number)=>Math.min(maxRatio,Math.max(minRatio,n));
 const draftRatio=clampRatio(ratio);
 function startSplit(_x:number,y:number){
  if(busy||editing||controller.current?.busy||drag.current)return false;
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
 function applySplit(value:number){const next=clampRatio(value);setRatio(next);persist({...settings,split:next});}
 function stepSplit(key:string){
  if(busy||editing)return false;
  if(key==='Home'){applySplit(.4);return true}
  if(key==='ArrowDown'||key==='ArrowUp'){applySplit(draftRatio+(key==='ArrowDown'?.05:-.05));return true}
  return false;
 }
 const splitActions={start:startSplit,move:moveSplit,release:releaseSplit,cancel:cancelSplit,key:stepSplit};
 const splitRef=useWebPointer(splitActions,'ns-resize');
 const splitExtensionRef=useWebPointer(splitActions,'ns-resize');
 const voiceRef=useWebPointer({start:beginPointer,move:movePointer,release:releasePointer,cancel:cancelPointer,key:key=>{
  if(key!=='Enter'&&key!==' ')return false;
  accessibleActivate();return true;
 }},'default');
 const nativeSplit=isBrowser?{}:{onStartShouldSetResponder:()=>!busy&&!editing,
  onResponderGrant:(e:GestureResponderEvent)=>{if(e.nativeEvent.touches.length===1)startSplit(e.nativeEvent.pageX,e.nativeEvent.pageY)},
  onResponderMove:(e:GestureResponderEvent)=>{
   if(e.nativeEvent.touches.length!==1){cancelSplit();return}moveSplit(e.nativeEvent.pageX,e.nativeEvent.pageY);
  },
  onResponderRelease:(e:GestureResponderEvent)=>releaseSplit(e.nativeEvent.pageX,e.nativeEvent.pageY),onResponderTerminate:cancelSplit};
 const nativeVoice=isBrowser?{}:{onStartShouldSetResponder:()=>!busy&&!editing,
  onResponderGrant:grant,onResponderMove:(e:GestureResponderEvent)=>{
   if(e.nativeEvent.touches.length!==1){cancelPointer();return}movePointer(e.nativeEvent.pageX,e.nativeEvent.pageY);
  },onResponderRelease:(e:GestureResponderEvent)=>releasePointer(e.nativeEvent.pageX,e.nativeEvent.pageY),
  onResponderTerminationRequest:()=>true,onResponderTerminate:cancelPointer,
  onTouchStart:(e:GestureResponderEvent)=>{if(e.nativeEvent.touches.length>1&&pointer.current)cancelPointer()}};
 const boardSize=Math.max(64,Math.min(420,voiceSize.width-20,voiceSize.height-80));
 const boardWidth=Math.min(Math.max(boardSize,200),Math.max(0,voiceSize.width-16));
 const tier=candidate==='plain'?'默认档':FAR.has(candidate)?'远档':'近档';
 return <SafeAreaView style={s.safe} edges={['top','bottom','left','right']}>
  <View testID="app-toolbar" style={s.header}>
   <View style={s.localTabSlot}>
    <Pressable onPress={()=>openSheet('devices')} disabled={busy} accessibilityRole="button" accessibilityLabel={t("电脑连接")} style={s.localTab}>
     <Text numberOfLines={1} style={s.localLabel}>{t("本地文稿")}</Text><Text style={s.plus}>＋</Text>
    </Pressable>
   </View>
   {!full&&<>
    <IconButton label={t(editing?'保存文稿':'编辑文稿')} glyph={editing?'✓':'✎'} disabled={busy||!doc||pending.length>0} onPress={toggleEdit}/>
    <IconButton label={t("复制全文")} glyph="⧉" disabled={busy||!doc} onPress={()=>void copy(editing?edit:doc?.body??'')}/>
    <IconButton label={t("清空文稿")} glyph="⌫" disabled={busy||!doc} onPress={clear}/>
   </>}
   <IconButton label={t(full?'显示文稿':'全屏语音')} glyph={full?'⊟':'⛶'} disabled={busy} onPress={toggleFull}/>
   <IconButton label={t("设置")} glyph="⚙" disabled={busy} onPress={()=>openSheet('settings')}/>
  </View>
  {error?<Text accessibilityRole="alert" style={s.error}>{t(error)}</Text>:null}
  <View style={s.work} onLayout={e=>setWorkHeight(e.nativeEvent.layout.height)}>
   {!full&&<>
    <View testID="draft-pane" style={[s.draft,{height:available?Math.round(available*draftRatio):'40%'}]}>
    {editing?<TextInput accessibilityLabel={t("Markdown 源文")} multiline value={edit} onChangeText={setEdit} style={s.editor} textAlignVertical="top" maxLength={1000000}/>:<ScrollView style={s.editor} contentContainerStyle={{paddingBottom:12}}><DraftPreview value={doc?.body??''} locale={locale}/></ScrollView>}
     {!editing&&!busy&&<View ref={splitExtensionRef} testID="draft-splitter-extension" accessible={false} style={s.splitExtension} {...nativeSplit}/>}
    </View>
    <View ref={splitRef} testID="draft-splitter" accessibilityRole="adjustable" accessibilityLabel={t("调整文稿高度")}
     tabIndex={busy||editing?-1:0} accessibilityState={{disabled:busy||editing}}
     accessibilityValue={{min:Math.round(minRatio*100),max:Math.round(maxRatio*100),now:Math.round(draftRatio*100)}}
     accessibilityActions={[{name:'increment'},{name:'decrement'}]} onAccessibilityAction={e=>stepSplit(e.nativeEvent.actionName==='increment'?'ArrowDown':'ArrowUp')}
     style={s.split} {...nativeSplit}><View pointerEvents="none" style={[s.grip,(busy||editing)&&s.disabled]}/></View>
   </>}
   {showPending&&<View style={s.pending} onLayout={e=>setPendingHeight(e.nativeEvent.layout.height)}><Text numberOfLines={2} style={{flex:1,color:'#73562b'}}>{pendingFinal?.text||head.review_text||t('上次语音段未确认，无可恢复文字。')}</Text>
    {pendingFinal&&<IconButton label={t("查看并确认终稿")} glyph="✓" onPress={()=>setSheet('confirm')}/>}
    {head.review_text&&<IconButton label={t("复制待确认文字")} glyph="▣" onPress={()=>void copy(head.review_text!)}/>}
    <IconButton label={t("放弃待确认段")} glyph="×" onPress={()=>discard(head)}/>
   </View>}
   <View ref={voiceRef} testID="voice-pane" style={s.voice} onLayout={e=>setVoiceSize(e.nativeEvent.layout)}
    accessible accessibilityRole="button" accessibilityLabel={t("语音操作区")} accessibilityHint={t("按住说话并滑动选择 Markdown 格式，向上取消")}
    tabIndex={0} accessibilityActions={[{name:'activate',label:t('开始或结束语音输入')}]} onAccessibilityAction={accessibleActivate} {...nativeVoice}>
    <View testID="voice-transcript" pointerEvents="none" style={[s.transcript,busy&&s.transcriptActive]}>
     {busy&&<View style={[s.dot,{backgroundColor:view.phase==='recording'?'#138269':'#a36c24'}]}/>}
     <Text accessibilityLiveRegion="polite" accessibilityLabel={view.phase==='recording'?t('录音中')+' '+view.text:undefined}
      numberOfLines={2} style={s.transcriptText}>{view.text||(view.message?t(view.message):(preferred!=='plain'?t('已选择 ')+formatLabel(locale,preferred):t('按住说话，拖动选格式')))}</Text>
    </View>
    <View pointerEvents="none" style={s.boardArea}>{voiceSize.width>0&&<Board locale={locale} size={boardSize} width={boardWidth} dx={motion.x} dy={motion.y} candidate={candidate} guide={settings.guide} active={held}/>}</View>
    <View pointerEvents="none" style={s.feedback}>
     {controlled&&<Text style={s.testLabel}>{t('UI 测试 · 受控输入')}</Text>}
     {held?<View testID="gesture-candidate" pointerEvents="none" style={[s.candidate,candidate==='cancel'&&s.cancelKnob]}>
      <Text accessibilityLiveRegion="polite" style={s.candidateText}>{formatLabel(locale,candidate)} · {t(tier)} · {t(candidate==='cancel'?'松手取消':'松手识别')}</Text>
     </View>:view.text&&view.message?<Text numberOfLines={1} style={s.result}>{t(view.message)}</Text>:null}
    </View>
   </View>
   {view.phase==='finalizing'&&<View pointerEvents="box-none" style={s.feedback}>
    <Pressable accessibilityRole="button" style={s.format} onPress={cancelPointer}><Text style={s.cancelText}>{t('取消本段')}</Text></Pressable>
   </View>}
  </View>
  <Modal visible={sheet!==null||confirmation!==null} transparent animationType="slide" onRequestClose={closeSheet}>
   <SafeAreaView style={s.modalBg} edges={['bottom']}>
    <View style={s.sheet}>
     <View style={s.sheetHeader}><Text accessibilityRole="header" style={s.sheetTitle}>{t(confirmation?.title??(sheet==='devices'?'电脑连接':sheet==='confirm'?'确认终稿':'设置'))}</Text><IconButton label={t(sheet==='settings'&&!confirmation?'关闭并保存':'关闭')} glyph="×" onPress={closeSheet}/></View>
     <ScrollView style={s.sheetContent} keyboardShouldPersistTaps="handled">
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
      </>:sheet==='devices'?<>
       <View style={s.line}><Text style={s.sectionTitle}>{t("本地文稿")}</Text><Text style={{color:'#08796b'}}>✓</Text></View>
       {!isBrowser&&<View style={s.line}><Text>{ip==='无法读取'?t(ip):ip||t('读取手机 IP…')}</Text><IconButton label={t("重新读取 IP")} glyph="↻" onPress={refreshIp}/></View>}
       <Text style={s.help}>{t("电脑自动发现、安全配对与发送尚未接入；不会向未授权电脑发送文字。")}</Text>
      </>:<>
       {isBrowser?<Text style={s.help}>{t('浏览器版的录音当前不可用')}</Text>:<>
       <View style={s.line}><Text style={s.sectionTitle}>{t("麦克风权限")}</Text><Pressable onPress={()=>{void requestPermission().then(setPermission).catch(()=>setPermission(false))}}><Text style={s.link}>{t(permission?'已授权':'授权')}</Text></Pressable></View>
       <Text style={s.sectionTitle}>{t("语音识别服务")}</Text>
       <TextInput accessibilityLabel={t('语音识别服务')} autoCapitalize="none" autoCorrect={false} keyboardType="url" value={config.endpoint} onChangeText={endpoint=>{setConfigError(false);setConfig(v=>({...v,endpoint,authorized:false}))}} placeholder="https://…/recognize" style={s.field}/>
       {configError&&<Text accessibilityRole="alert" style={s.error}>{t('请填写实际授权的 HTTPS /recognize 地址，或关闭服务授权。')}</Text>}
       <View style={s.line}><Text style={s.sectionTitle}>{t("已确认并授权此 HTTPS 服务")}</Text><Switch accessibilityLabel={t("已确认并授权此 HTTPS 服务")} value={config.authorized} onValueChange={authorized=>setConfig(v=>({...v,authorized}))}/></View>
       <Text style={s.help}>{t("当前只支持仓库 FunASR HTTP 文件契约候选（松手后识别，再确认全文）。必须使用您核验过的服务；尚未接入实时 WS，不会自动上传至默认地址。")}</Text>
       </>}
       <Text style={s.sectionTitle}>{t('界面语言')}</Text>
       <View style={s.formats}>{options.map(p=><Pressable key={p} accessibilityRole="radio" accessibilityState={{selected:config.uiLocale===p}} onPress={()=>setConfig(v=>({...v,uiLocale:p}))} style={[s.format,config.uiLocale===p&&s.selected]}><Text>{localeTitle(p)}</Text></Pressable>)}</View>
       <Text style={s.help}>{t('界面语言与识别语言独立；当前 HTTP 仅支持中文和英文，不保证混合语音识别。')}</Text>
       <View style={s.line}><Text>{t("识别语言")}</Text><Pressable onPress={()=>setConfig(v=>({...v,lang:v.lang==='zh'?'en':'zh'}))}><Text style={s.link}>{config.lang==='zh'?'中文':'English'}</Text></Pressable></View>
       <View style={s.line}><Text>{t("方向文字")}</Text><Switch value={config.guide} onValueChange={guide=>setConfig(v=>({...v,guide}))}/></View>
       <View style={s.line}><Text>{t("震动反馈")}</Text><Switch value={config.haptic} onValueChange={haptic=>setConfig(v=>({...v,haptic}))}/></View>
       <View style={s.line}><Text>{t("远档双短震")}</Text><Switch value={config.farDouble} onValueChange={farDouble=>setConfig(v=>({...v,farDouble}))}/></View>
       <View style={s.line}><Text style={{flex:1}}>{t('正式语音使用本地词库')}</Text><Switch accessibilityLabel={t('正式语音使用本地词库')} disabled={!NATIVE_REFINEMENT_GATE} value={NATIVE_REFINEMENT_GATE&&config.localRefinement} onValueChange={localRefinement=>setConfig(v=>({...v,localRefinement}))}/></View>
       {!NATIVE_REFINEMENT_GATE&&<Text style={s.help}>{t('正式修复尚未通过真机验收；当前保留原样输入。')}</Text>}
       <RefinementPanel nativeModel={nativeTextModel} locale={locale} load={()=>store.current?.refinementDraft()??null} save={value=>{if(!store.current)throw Error("store-unavailable");store.current.saveRefinementDraft(value)}}/>
       <Text style={s.sectionTitle}>{t("点选本次格式")}</Text>
       <View style={s.formats}>{FORMATS.map(f=><Pressable key={f} testID={'format-'+f} accessibilityRole="radio" accessibilityLabel={formatLabel(locale,f)} accessibilityState={{selected:preferred===f}} onPress={()=>setPreferred(f)} style={[s.format,preferred===f&&s.selected]}><Text>{formatLabel(locale,f)}</Text></Pressable>)}</View>
       <Text style={s.help}>{t("选择后回到语音区，按住说话或使用屏幕阅读器的开始/结束操作；上滑仅取消当前段。静音撤销在证据齐备前禁用。")}</Text>
      </>}
     </ScrollView>
    </View>
   </SafeAreaView>
  </Modal>
 </SafeAreaView>;
}
const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:'#f5f9f7'},
 header:{height:52,flexDirection:'row',alignItems:'center',backgroundColor:'#fff',paddingHorizontal:8,borderBottomWidth:1,borderBottomColor:'#dae4df'},
 icon:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:7},iconText:{fontSize:22,color:'#42645d'},disabled:{opacity:.35},
 localTabSlot:{flex:1,minWidth:0,alignItems:'flex-start'},localTab:{paddingHorizontal:6,minHeight:44,maxWidth:'100%',flexDirection:'row',alignItems:'center',gap:4},
 localLabel:{fontSize:14,fontWeight:'700',color:'#216c60',flexShrink:1},plus:{fontSize:16,color:'#216c60'},
 work:{flex:1,minHeight:0,overflow:'hidden'},draft:{backgroundColor:'#fff',overflow:'hidden',flexShrink:0},
 sectionTitle:{fontWeight:'600',color:'#2c4440',flexShrink:1},editor:{flex:1,paddingHorizontal:14,paddingVertical:10,color:'#263c38',fontSize:15},
 placeholder:{fontSize:14,color:'#63786e',marginTop:3},paragraph:{fontSize:15,lineHeight:22,color:'#293d38'},
 split:{height:SPLIT_HEIGHT,flexShrink:0,alignItems:'center',justifyContent:'center',backgroundColor:'#f3f8f5',borderTopWidth:1,borderTopColor:'#cedbd4'},
 splitExtension:{position:'absolute',bottom:0,width:88,height:32,alignSelf:'center',zIndex:1},grip:{height:4,width:38,borderRadius:3,backgroundColor:'#5e8275'},
 voice:{flex:1,minHeight:0,overflow:'hidden',backgroundColor:'#f5f9f7'},
 transcript:{position:'absolute',top:4,left:12,right:12,height:42,flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:9,borderWidth:1,borderRadius:7,borderColor:'#dce7e2',zIndex:1},
 transcriptActive:{backgroundColor:'#fff',borderColor:'#a4cbbd'},transcriptText:{fontSize:14,color:'#35564a',lineHeight:18,flex:1},
 dot:{width:7,height:7,borderRadius:4,marginTop:6,alignSelf:'flex-start'},boardArea:{flex:1,alignItems:'center',justifyContent:'center',paddingTop:50,paddingBottom:30},
 axis:{position:'absolute',height:1,backgroundColor:'#d5dfdb'},ring:{position:'absolute',borderWidth:1,borderStyle:'dashed',borderColor:'#c7d6d2'},
 inner:{borderColor:'#a6c8bf'},activeRing:{borderColor:'#087f75',borderWidth:2},origin:{position:'absolute',backgroundColor:'#087f7521'},
 anchor:{position:'absolute',width:68,height:18,alignItems:'center',justifyContent:'center'},anchorText:{color:'#283a36',fontWeight:'600',textAlign:'center'},
 pill:{minWidth:20,borderRadius:5,backgroundColor:'#e2eeea',paddingHorizontal:3},activeAnchor:{color:'#075e54',backgroundColor:'#d7ebe4'},cancelText:{color:'#a03832',fontWeight:'600'},
 knob:{position:'absolute',alignItems:'center',justifyContent:'center',elevation:4,backgroundColor:'#087f75',boxShadow:'0px 2px 5px #25473c55'},
 cancelKnob:{backgroundColor:'#ad3e3e'},mic:{width:15,height:21,alignItems:'center',justifyContent:'center'},
 micStem:{width:7,height:11,borderRadius:5,borderWidth:1.5,borderColor:'#fff'},
 micFoot:{width:13,height:7,borderBottomWidth:1.5,borderLeftWidth:1.5,borderRightWidth:1.5,borderColor:'#fff',borderBottomLeftRadius:7,borderBottomRightRadius:7,marginTop:-3},
 micStand:{width:2,height:4,backgroundColor:'#fff'},
 feedback:{position:'absolute',bottom:0,left:8,right:8,minHeight:30,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:8},
 candidate:{backgroundColor:'#193e34',paddingHorizontal:8,paddingVertical:3,borderRadius:7,flexShrink:1},candidateText:{fontSize:12,lineHeight:17,color:'#fff',fontWeight:'600'},
 result:{fontSize:12,color:'#385a4d',flexShrink:1},testLabel:{fontSize:10,color:'#755521'},
 pending:{paddingHorizontal:12,flexDirection:'row',alignItems:'center',backgroundColor:'#fff2dd'},
 modalBg:{flex:1,backgroundColor:'#162e2b55',justifyContent:'flex-end'},
 sheet:{maxHeight:'90%',width:'100%',maxWidth:560,alignSelf:'center',backgroundColor:'#fff',borderTopLeftRadius:17,borderTopRightRadius:17,paddingHorizontal:16,paddingBottom:14},
 sheetHeader:{flexShrink:0,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:'#dae2df',marginBottom:8},
 sheetTitle:{flex:1,fontSize:18,fontWeight:'700',color:'#253c37'},sheetContent:{flexGrow:0,flexShrink:1},
 line:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:46,gap:10},link:{fontSize:15,fontWeight:'600',color:'#08796b'},
 help:{fontSize:12,lineHeight:18,color:'#556e64',marginVertical:8},field:{padding:10,borderWidth:1,borderColor:'#d8e2df',borderRadius:7,marginTop:7,color:'#253c37'},
 formats:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:8},format:{minHeight:44,justifyContent:'center',paddingHorizontal:11,paddingVertical:8,borderRadius:7,borderWidth:1,borderColor:'#d6e0de'},
 selected:{backgroundColor:'#dbeee8',borderColor:'#83b7a7'},confirmActions:{flexDirection:'row',justifyContent:'flex-end',gap:8,marginTop:12},
 destructive:{backgroundColor:'#faefee',borderColor:'#e6c5c2'},error:{padding:8,color:'#a03832',backgroundColor:'#fff0ed'},
});
