import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Modal,Pressable,ScrollView,StyleSheet,Switch,Text,TextInput,Vibration,View,type GestureResponderEvent} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {useAudioStream,getRecordingPermissionsAsync,requestRecordingPermissionsAsync} from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as Network from 'expo-network';
import {FORMATS,classify,clampKnob,type DocumentRow,type Format,type OpRow} from './core';
import {Store,type Settings,type PendingFinal} from './storage';
import {WavDriver} from './capture';
import {LocalVoiceController,type VoiceView} from './controller';
import {validateEndpoint} from './asr';
import {options,resolveLocale,translate,formatLabel,type Locale} from './i18n';
import {RefinementPanel} from './refinement/RefinementPanel';
import {nativeTextModel} from './refinement/nativeTextModel';
import {NATIVE_REFINEMENT_GATE,type Choice} from './refinement/segmentStore';

const EMPTY:VoiceView={phase:'idle',message:'',text:''};
const DEFAULT:Settings={endpoint:'',lang:'zh',uiLocale:'system',authorized:false,haptic:true,guide:true,farDouble:false,split:.4,localRefinement:false};
const FAR=new Set<Format>(['h1','h4','nn']);
type Pointer={x:number;y:number;format:Format};
function IconButton({label,glyph,onPress,disabled=false}:{label:string;glyph:string;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[s.icon,disabled&&s.disabled]}><Text style={s.iconText}>{glyph}</Text></Pressable>;
}
function displayLiteral(text:string){return text.replace(/\\([\\*_\[\]#><\x60!|~+.)-])/g,'$1')}
function Inline({value}:{value:string}){
 return <>{value.split(/(\*\*[^*]+\*\*)/g).map((t,i)=>t.startsWith('**')&&t.endsWith('**')?<Text key={i} style={{fontWeight:'700'}}>{displayLiteral(t.slice(2,-2))}</Text>:<Text key={i}>{displayLiteral(t)}</Text>)}</>;
}
function DraftPreview({value,locale}:{value:string;locale:Locale}){
 const t=(key:string)=>translate(locale,key);
 if(!value)return <Text style={s.placeholder}>{t("文稿")}</Text>;
 return <>{value.split('\n').map((line,i)=>{
  const h=/^(#{1,4}) (.*)$/.exec(line);
  if(h)return <Text key={i} style={[s.paragraph,{fontSize:25-h[1].length*2,fontWeight:'700',marginTop:6}]}><Inline value={h[2]}/></Text>;
  const item=/^- (\[ \] )?(.*)$/.exec(line);
  if(item)return <Text key={i} style={[s.paragraph,{paddingLeft:8}]}>{item[1]?'☐  ':'•  '}<Inline value={item[2]}/></Text>;
  if(line.startsWith('> '))return <Text key={i} style={[s.paragraph,{borderLeftWidth:3,borderLeftColor:'#9eb6b2',paddingLeft:8,color:'#526760'}]}><Inline value={line.slice(2)}/></Text>;
  return <Text key={i} style={s.paragraph}><Inline value={line||' '}/></Text>;
 })}</>;
}
const ANCHORS:ReadonlyArray<[Format,number,number]>=[['cancel',0,-.36],['list',-.26,-.26],['todo',.26,-.26],['h2',-.34,0],['h3',.34,0],['quote',-.26,.26],['bold',.26,.26],['nl',0,.35],['h1',-.46,0],['h4',.46,0],['nn',0,.46]];
function Board({size,dx,dy,candidate,guide,active,locale}:{size:number;dx:number;dy:number;candidate:Format;guide:boolean;active:boolean;locale:Locale}){
 const knob=Math.max(42,size*.19),p=clampKnob(dx,dy,size*.5);
 return <View pointerEvents="none" style={{width:size,height:size}}>
  <View style={[s.ring,{width:size,height:size,borderRadius:size/2}]}/>
  <View style={[s.inner,{width:size*.78,height:size*.78,borderRadius:size*.39,left:size*.11,top:size*.11}]}/>
  {guide&&ANCHORS.map(([format,x,y])=><View key={format} style={{position:'absolute',left:size*(.5+x)-24,top:size*(.5+y)-10,width:48,height:20,alignItems:'center',justifyContent:'center'}}>
   <Text adjustsFontSizeToFit numberOfLines={1} style={[s.anchor,{fontSize:Math.max(11,Math.min(14,size*.052)),color:candidate===format&&active?'#08796b':'#637776',fontWeight:candidate===format&&active?'800':'500'}]}>{formatLabel(locale,format)}</Text>
  </View>)}
  {active&&<View style={{position:'absolute',left:(size-knob)/2,top:(size-knob)/2,width:knob,height:knob,borderRadius:knob/2,backgroundColor:'#a3beba66'}}/>}
  <View style={[s.knob,{width:knob,height:knob,borderRadius:knob/2,left:(size-knob)/2+p.x,top:(size-knob)/2+p.y,backgroundColor:candidate==='cancel'&&active?'#b24f4a':'#275b55'}]}>
   <View style={s.mic}><View style={s.micStem}/><View style={s.micFoot}/></View>
  </View>
 </View>;
}
export default function App(){return <SafeAreaProvider><Main/></SafeAreaProvider>}
function Main(){
 const {stream}=useAudioStream({sampleRate:16000,channels:1,encoding:'int16'});
 const store=useRef<Store|null>(null),controller=useRef<LocalVoiceController|null>(null),pointer=useRef<Pointer|null>(null);
 const drag=useRef<{y:number;ratio:number}|null>(null);
 const [doc,setDoc]=useState<DocumentRow|null>(null),[pending,setPending]=useState<OpRow[]>([]),[pendingFinal,setPendingFinal]=useState<PendingFinal|null>(null),[settings,setSettings]=useState<Settings>(DEFAULT);
 const [config,setConfig]=useState<Settings>(DEFAULT),[permission,setPermission]=useState(false);
 const [view,setView]=useState<VoiceView>(EMPTY),[error,setError]=useState(''),[sheet,setSheet]=useState<'settings'|'devices'|'confirm'|null>(null);
 const [ip,setIp]=useState(''),[editing,setEditing]=useState(false),[edit,setEdit]=useState(''),[full,setFull]=useState(false);
 const [candidate,setCandidate]=useState<Format>('plain'),[preferred,setPreferred]=useState<Format>('plain');
 const [motion,setMotion]=useState({x:0,y:0}),[held,setHeld]=useState(false);
 const [layout,setLayout]=useState({width:320,height:500}),[voiceSize,setVoiceSize]=useState({width:320,height:280});
 const [ratio,setRatio]=useState(.4);
 const settingsRef=useRef(settings);settingsRef.current=settings;
 const busy=['starting','recording','finalizing'].includes(view.phase);
 const locale=resolveLocale(settings.uiLocale,Intl.DateTimeFormat().resolvedOptions().locale);
 const t=(key:string)=>translate(locale,key);
 const localeTitle=(p:Settings['uiLocale'])=>p==='system'?t('跟随系统'):p==='zh'?'简体中文':p==='ja'?'日本語':'English';
 function refresh(){
  try{const d=store.current?.document();if(d)setDoc(d);setPending(store.current?.pending()??[]);setPendingFinal(store.current?.pendingFinal()??null)}
  catch{setError('本地存储读取失败')}
 }
 function notify(message:string){setView(v=>({...v,message}))}
 useEffect(()=>{
  let local:Store;
  try{local=new Store()}catch{setError('无法打开本地文稿数据库');return}
  // Read all persisted state before publishing a usable controller. A corrupt
  // or inconsistent confirmation must fail closed, not crash the mount or
  // allow a second capture over unresolved original data.
  try{
   const d=local.document(),rows=local.pending(),final=local.pendingFinal(),pref=local.settings();
   setDoc(d);setPending(rows);setPendingFinal(final);setSettings(pref);setRatio(pref.split);
  }catch{try{local.close()}catch{}setError('本地存储读取失败');return}
  store.current=local;
  const c=new LocalVoiceController(local,new WavDriver(stream),v=>{
   setView(v);
   if(settingsRef.current.haptic){
    if(v.phase==='recording')Vibration.vibrate(70);
    if(v.phase==='cancelled')Vibration.vibrate([0,120,50,30]);
   }
   if(['failed','cancelled','awaiting_confirmation','committed'].includes(v.phase)){pointer.current=null;setHeld(false);setMotion({x:0,y:0});setCandidate('plain')}
   if(v.phase==='awaiting_confirmation')setSheet('confirm');
  },refresh);
  controller.current=c;
  void getRecordingPermissionsAsync().then(p=>setPermission(p.granted)).catch(()=>setPermission(false));
  const sub=AppState.addEventListener('change',state=>{
   if(state!=='active'){
    pointer.current=null;setHeld(false);setMotion({x:0,y:0});setCandidate('plain');void c.cancel();
   }else void getRecordingPermissionsAsync().then(p=>setPermission(p.granted)).catch(()=>setPermission(false));
  });
  return()=>{sub.remove();controller.current=null;store.current=null;void c.dispose().finally(()=>local.close())};
 },[stream]);
 function persist(v:Settings){try{store.current?.saveSettings(v);setSettings(v);return true}catch{notify('设置保存失败');return false}}
 function openSheet(kind:'settings'|'devices'){
  if(controller.current?.busy)return;
  if(editing&&!saveEdit())return;
  setConfig({...settings});setSheet(kind);
  if(kind==='devices'){setIp('');void Network.getIpAddressAsync().then(setIp).catch(()=>setIp('无法读取'))}
 }
 function closeSheet(){
  if(sheet==='settings'){
   try{if(config.endpoint.trim()||config.authorized)validateEndpoint(config.endpoint)}catch{Alert.alert(t('服务地址无效'),t('请填写实际授权的 HTTPS /recognize 地址，或关闭服务授权。'));return}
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
  Alert.alert(t('清空文稿？'),t(pending.length?'将同时清除待确认段和原始转写。':'此操作将清除文稿与其原始转写。'),[
   {text:t('取消'),style:'cancel'},{text:t('清空'),style:'destructive',onPress:()=>{
    if(controller.current?.busy)return;
    try{const d=store.current?.document();if(!d||!store.current)return;setDoc(store.current.clear(d));setPending([]);setPendingFinal(null);setEdit('');setEditing(false);notify('已清空')}
    catch{notify('清空失败，文稿未确认修改')}
   }}
  ]);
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
  Alert.alert(t('放弃未确认段？'),t('不会删除已经保存的文稿。'),[{text:t('取消'),style:'cancel'},{text:t('放弃'),style:'destructive',onPress:()=>{
   try{store.current?.discardHead(row.id);refresh();setSheet(null);notify('未确认段已放弃')}catch{notify('未能处理该段')}
  }}])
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
  if(AppState.currentState!=='active'||editing||sheet||controller.current?.busy)return false;
  if(!permission){notify('请先在设置中授权麦克风');return false}
  if(!controller.current?.begin(settings))return false;
  setHeld(true);setCandidate(preferred);return true;
 }
 function grant(e:GestureResponderEvent){
  if(e.nativeEvent.touches.length!==1||!startVoice())return;
  pointer.current={x:e.nativeEvent.pageX,y:e.nativeEvent.pageY,format:'plain'};
 }
 function move(e:GestureResponderEvent){
  const p=pointer.current;if(!p)return;
  if(e.nativeEvent.touches.length!==1){cancelPointer();return}
  const x=e.nativeEvent.pageX-p.x,y=e.nativeEvent.pageY-p.y;
  const f=classify(x,y,p.format);haptic(f,p.format);p.format=f;
  setCandidate(f==='plain'?preferred:f);setMotion({x,y});
 }
 function release(e:GestureResponderEvent){
  const p=pointer.current;if(!p)return;
  const x=e.nativeEvent.pageX-p.x,y=e.nativeEvent.pageY-p.y;
  const f=classify(x,y,p.format);const chosen=f==='plain'?preferred:f;
  resetPointer();setPreferred('plain');void controller.current?.finish(chosen);
 }
 function accessibleActivate(){
  if(controller.current?.busy){if(view.phase==='recording'||view.phase==='starting'){resetPointer();void controller.current.finish(preferred);setPreferred('plain')}return}
  startVoice();
 }
 const boardSize=Math.max(110,Math.min(320,voiceSize.width-38,voiceSize.height-62));
 const head=pending[0],showPending=!!head&&!busy;
 return <SafeAreaView style={s.safe} edges={['top','bottom','left','right']}>
  <View style={s.header}>
   <Text style={s.brand}>Voice Input</Text>
   <Pressable onPress={()=>openSheet('devices')} disabled={busy} accessibilityRole="button" accessibilityLabel={t("电脑连接")} style={s.localTab}><Text style={s.localLabel}>{t("本地文稿")}</Text><Text style={s.plus}>＋</Text></Pressable>
   <IconButton label={t(full?'显示文稿':'全屏语音')} glyph={full?'⊟':'⊞'} disabled={busy} onPress={toggleFull}/>
   <IconButton label={t("设置")} glyph="⚙" disabled={busy} onPress={()=>openSheet('settings')}/>
  </View>
  {error?<Text accessibilityRole="alert" style={s.error}>{t(error)}</Text>:null}
  <View style={s.work} onLayout={e=>setLayout(e.nativeEvent.layout)}>
   {!full&&<View style={[s.draft,{height:Math.max(70,Math.min(layout.height-130,layout.height*ratio))}]}>
    <View style={s.tools}>
     <Text style={s.sectionTitle}>{t("文稿")}</Text>
     <IconButton label={t(editing?'保存文稿':'编辑文稿')} glyph={editing?'✓':'✎'} disabled={busy||!doc||pending.length>0} onPress={toggleEdit}/>
     <IconButton label={t("复制全文")} glyph="▣" disabled={!doc} onPress={()=>void copy(editing?edit:doc?.body??'')}/>
     <IconButton label={t("清空文稿")} glyph="⌫" disabled={busy||!doc} onPress={clear}/>
    </View>
    {editing?<TextInput accessibilityLabel={t("Markdown 源文")} multiline value={edit} onChangeText={setEdit} style={s.editor} textAlignVertical="top" maxLength={1000000}/>:<ScrollView style={s.editor} contentContainerStyle={{paddingBottom:12}}><DraftPreview value={doc?.body??''} locale={locale}/></ScrollView>}
   </View>}
   {!full&&<View accessibilityRole="adjustable" accessibilityLabel={t("调整文稿高度")} accessibilityActions={[{name:'increment'},{name:'decrement'}]} onAccessibilityAction={e=>{
     if(busy)return;const n=Math.max(.25,Math.min(.6,ratio+(e.nativeEvent.actionName==='increment'?.05:-.05)));setRatio(n);persist({...settings,split:n})
    }} style={s.split} onStartShouldSetResponder={()=>!busy&&!editing} onResponderGrant={e=>{drag.current={y:e.nativeEvent.pageY,ratio}}} onResponderMove={e=>{
     if(drag.current)setRatio(Math.max(.25,Math.min(.60,drag.current.ratio+(e.nativeEvent.pageY-drag.current.y)/Math.max(1,layout.height))))
    }} onResponderRelease={e=>{
     const d=drag.current;if(!d)return;const n=Math.max(.25,Math.min(.60,d.ratio+(e.nativeEvent.pageY-d.y)/Math.max(1,layout.height)));drag.current=null;setRatio(n);persist({...settings,split:n})
    }} onResponderTerminate={()=>{if(drag.current)setRatio(drag.current.ratio);drag.current=null}}>
     <View style={s.grip}/>
   </View>}
   {showPending&&<View style={s.pending}><Text numberOfLines={2} style={{flex:1,color:'#73562b'}}>{pendingFinal?.text||head.review_text||t('上次语音段未确认，无可恢复文字。')}</Text>
    {pendingFinal&&<IconButton label={t("查看并确认终稿")} glyph="✓" onPress={()=>setSheet('confirm')}/>}
    {head.review_text&&<IconButton label={t("复制待确认文字")} glyph="▣" onPress={()=>void copy(head.review_text!)}/>}
    <IconButton label={t("放弃待确认段")} glyph="×" onPress={()=>discard(head)}/>
   </View>}
   <View style={s.voice} onLayout={e=>setVoiceSize(e.nativeEvent.layout)}
    accessible accessibilityRole="button" accessibilityLabel={t("语音操作区")} accessibilityHint={t("按住说话并滑动选择 Markdown 格式，向上取消")}
    accessibilityActions={[{name:'activate',label:t('开始或结束语音输入')}]} onAccessibilityAction={accessibleActivate}
    onStartShouldSetResponder={()=>!busy&&!editing}
    onResponderGrant={grant} onResponderMove={move} onResponderRelease={release}
    onResponderTerminationRequest={()=>true} onResponderTerminate={cancelPointer}
    onTouchStart={e=>{if(e.nativeEvent.touches.length>1&&pointer.current)cancelPointer()}}>
    <View pointerEvents="none" style={s.transcript}>
     <View style={{flexDirection:'row',alignItems:'center',gap:7}}>
      {busy&&<View style={[s.dot,{backgroundColor:view.phase==='recording'?'#d7554f':'#d5a451'}]}/>}
      <Text accessibilityLiveRegion="polite" numberOfLines={2} style={s.transcriptText}>{view.text||(view.message?t(view.message):(preferred!=='plain'?t('已选择 ')+formatLabel(locale,preferred):t('按住说话')))}</Text>
     </View>
    </View>
    <View pointerEvents="none" style={s.boardArea}><Board locale={locale} size={boardSize} dx={motion.x} dy={motion.y} candidate={candidate} guide={settings.guide} active={held}/></View>
    {held&&<View pointerEvents="none" style={s.candidate}><Text style={s.candidateText}>{formatLabel(locale,candidate)} · {t(candidate==='cancel'?'松手取消':'松手识别')}</Text></View>}
   </View>
  </View>
  <Modal visible={sheet!==null} transparent animationType="slide" onRequestClose={closeSheet}>
   <SafeAreaView style={s.modalBg} edges={['bottom']}>
    <View style={s.sheet}>
     <View style={s.sheetHeader}><Text style={s.sheetTitle}>{t(sheet==='devices'?'电脑连接':sheet==='confirm'?'确认终稿':'设置')}</Text><IconButton label={t("关闭并保存")} glyph="×" onPress={closeSheet}/></View>
     <ScrollView keyboardShouldPersistTaps="handled">
      {sheet==='confirm'?<>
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
       <View style={s.line}><Text>{ip==='无法读取'?t(ip):ip||t('读取手机 IP…')}</Text><IconButton label={t("重新读取 IP")} glyph="↻" onPress={()=>{void Network.getIpAddressAsync().then(setIp).catch(()=>setIp('无法读取'))}}/></View>
       <Text style={s.help}>{t("电脑自动发现、安全配对与发送尚未接入；不会向未授权电脑发送文字。")}</Text>
      </>:<>
       <View style={s.line}><Text style={s.sectionTitle}>{t("麦克风权限")}</Text><Pressable onPress={()=>{void requestRecordingPermissionsAsync().then(p=>setPermission(p.granted)).catch(()=>setPermission(false))}}><Text style={s.link}>{t(permission?'已授权':'授权')}</Text></Pressable></View>
       <Text style={s.sectionTitle}>{t("语音识别服务")}</Text>
       <TextInput autoCapitalize="none" autoCorrect={false} keyboardType="url" value={config.endpoint} onChangeText={endpoint=>setConfig(v=>({...v,endpoint,authorized:false}))} placeholder="https://…/recognize" style={s.field}/>
       <View style={s.line}><Text>{t("已确认并授权此 HTTPS 服务")}</Text><Switch value={config.authorized} onValueChange={authorized=>setConfig(v=>({...v,authorized}))}/></View>
       <Text style={s.help}>{t("当前只支持仓库 FunASR HTTP 文件契约候选（松手后识别，再确认全文）。必须使用您核验过的服务；尚未接入实时 WS，不会自动上传至默认地址。")}</Text>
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
       <View style={s.formats}>{FORMATS.filter(f=>f!=='cancel').map(f=><Pressable key={f} accessibilityRole="radio" accessibilityState={{selected:preferred===f}} onPress={()=>setPreferred(f)} style={[s.format,preferred===f&&s.selected]}><Text>{formatLabel(locale,f)}</Text></Pressable>)}</View>
       <Text style={s.help}>{t("选择后回到语音区，按住说话或使用屏幕阅读器的开始/结束操作；上滑仅取消当前段。静音撤销在证据齐备前禁用。")}</Text>
      </>}
     </ScrollView>
    </View>
   </SafeAreaView>
  </Modal>
 </SafeAreaView>;
}
const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:'#f3f6f5'},header:{minHeight:49,flexDirection:'row',alignItems:'center',backgroundColor:'#fff',paddingHorizontal:8,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#dce4e2'},
 brand:{fontSize:16,fontWeight:'700',color:'#243b38',flex:1},icon:{width:42,height:42,alignItems:'center',justifyContent:'center'},iconText:{fontSize:23,color:'#42645d'},disabled:{opacity:.35},
 localTab:{paddingHorizontal:9,minHeight:34,borderRadius:8,flexDirection:'row',alignItems:'center',gap:5,backgroundColor:'#e1efeb'},localLabel:{fontSize:12,fontWeight:'600',color:'#216c60'},plus:{fontSize:17,color:'#216c60'},
 work:{flex:1},draft:{backgroundColor:'#fff',marginHorizontal:8,marginTop:6,borderRadius:9,overflow:'hidden'},tools:{flexDirection:'row',alignItems:'center',height:42,paddingLeft:10,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#e2e8e6'},sectionTitle:{fontWeight:'600',color:'#2c4440',flex:1},editor:{flex:1,paddingHorizontal:10,paddingVertical:6,color:'#263c38',fontSize:15},
 placeholder:{fontSize:15,color:'#a5b2ae',marginTop:8},paragraph:{fontSize:15,lineHeight:22,color:'#293d38'},
 split:{height:14,alignItems:'center',justifyContent:'center'},grip:{height:4,width:38,borderRadius:3,backgroundColor:'#aabbb6'},
 voice:{flex:1,minHeight:100,overflow:'hidden',backgroundColor:'#edf3f1',position:'relative'},transcript:{position:'absolute',top:8,left:10,right:10,minHeight:40,paddingHorizontal:12,paddingVertical:8,borderRadius:10,backgroundColor:'#ffffffdd',zIndex:3},
 transcriptText:{fontSize:14,color:'#405954',lineHeight:20,flex:1},dot:{width:8,height:8,borderRadius:4},boardArea:{flex:1,alignItems:'center',justifyContent:'center',paddingTop:42,paddingBottom:10},
 ring:{position:'absolute',borderWidth:1,borderStyle:'dashed',borderColor:'#91b0a8',backgroundColor:'#e4eeea'},inner:{position:'absolute',borderWidth:1,borderColor:'#b8cdc7',backgroundColor:'#eff5f3'},anchor:{textAlign:'center'},
 knob:{position:'absolute',alignItems:'center',justifyContent:'center',elevation:4,shadowColor:'#31594f',shadowOpacity:.25,shadowRadius:5,shadowOffset:{width:0,height:2}},
 mic:{width:13,height:22,alignItems:'center'},micStem:{height:15,width:9,borderRadius:5,backgroundColor:'#fff'},micFoot:{width:13,height:6,borderBottomWidth:2,borderLeftWidth:2,borderRightWidth:2,borderColor:'#fff',borderBottomLeftRadius:7,borderBottomRightRadius:7},
 candidate:{position:'absolute',bottom:8,alignSelf:'center',backgroundColor:'#fff',paddingHorizontal:16,paddingVertical:6,borderRadius:18},candidateText:{fontSize:12,color:'#31584e',fontWeight:'600'},pending:{marginHorizontal:8,paddingLeft:10,flexDirection:'row',alignItems:'center',backgroundColor:'#fff2dd',borderRadius:8},
 modalBg:{flex:1,backgroundColor:'#162e2b55',justifyContent:'flex-end'},sheet:{maxHeight:'90%',backgroundColor:'#fff',borderTopLeftRadius:17,borderTopRightRadius:17,paddingHorizontal:16,paddingBottom:14},sheetHeader:{flexDirection:'row',alignItems:'center',borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#dae2df',marginBottom:8},sheetTitle:{flex:1,fontSize:18,fontWeight:'700',color:'#253c37'},line:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:46,gap:10},link:{fontSize:15,fontWeight:'600',color:'#08796b'},help:{fontSize:12,lineHeight:18,color:'#6b7c76',marginVertical:8},field:{padding:10,borderWidth:1,borderColor:'#d8e2df',borderRadius:7,marginTop:7,color:'#253c37'},formats:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:8},format:{paddingHorizontal:11,paddingVertical:8,borderRadius:7,borderWidth:1,borderColor:'#d6e0de'},selected:{backgroundColor:'#dbeee8',borderColor:'#83b7a7'},error:{padding:8,color:'#a03832',backgroundColor:'#fff0ed'}
});
