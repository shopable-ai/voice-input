import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,AppState,Image,Linking,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,useWindowDimensions,View,type GestureResponderEvent,type LayoutRectangle,type ViewStyle} from 'react-native';
import {SafeAreaProvider,SafeAreaView,useSafeAreaInsets} from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import {useLocales} from 'expo-localization';
import {classify,downThreshold,formatFocusedFinal,uuid,type DocumentRow,type Format,type OpRow} from './core';
import {DEFAULT_SETTINGS,type Store,type Settings,type PendingFinal} from './storage';
import {NO_MICROPHONE,type VoiceView} from './controller';
import {createVoiceController,getPermission,isBrowser,isCandidateTrialAvailable,isCandidateTrialFixture,isControlledVoice,openStore,requestPermission,useVoiceStream,type VoiceController} from './voiceRuntime';
import {captureSettings,offlineChoice} from './offlinePolicy';
import {prepareOffline} from './offlineMandarin';
import {useWebPointer} from './webPointer';
import {FAR_FORMATS as FAR,ringTier,useGestureRings} from './gestureRings';
import {createGestureBoundaryFeedback} from './gestureBoundaryFeedback';
import {readFeedbackAudioBlock,feedbackAudioHint,useVoiceFeedback,type PracticeAudioBlock} from './voiceFeedback';
import {feedbackEvent} from './feedbackEvents';
import {DeviceRail,DraftToolbar,DraftToolbarMenu} from './DraftToolbar';
import {TranscriptText} from './TranscriptText';
import {ComputerSettings,ReceiverDiscoveryResults} from './ComputerSettings';
import type {ReceiverCandidate} from './receiverDiscovery';
import {ReceiverDeliveryPanel} from './ReceiverDeliveryPanel';
import {awaitsReceiverReceipt,captureFocusedTarget,isAppliedReceipt,isObsoletePendingPanelSegment,matchesReceiverLane,sameReceiverLane,type Delivery,type DeliveryAction,type ReceiverLane,type ReceiverPreview,type ReceiverTarget} from './receiverDelivery';
import {PANEL_WRITTEN,RECEIVER_BINDING_CHANGED,canRecoverDeliveryText,directCaptureStatus,directReceiverSendBlock,focusedNewlineStatus,focusedUndoStatus,receiverActionNeedsTarget,receiverDeliveryActions,receiverDeliveryStatus,receiverSendBlock} from './receiverDeliveryActions';
import {ComputerChoices} from './ComputerChoices';
import {PointingSetup} from './PointingSetup';
import {profileKey,pointingSet,pointedDevice,type PointingDevice,type ReceiverProfile} from './receiverProfiles';
import {requestComputerCue} from './receiverCues';
import {authenticatedPanelKey,connectionFor,sampleDirection,inputTargetChoice,isLocalInputSelected,reconcilePanelChoice,receiverBindingProblem,receiverTransport,useReceiverConnection} from './useReceiverConnection';
import {AppOverlay,OverlayPanel} from './AppOverlays';
import {PendingRecordings} from './PendingRecordings';
import type {RecoveryRecording} from './androidRecoveryTypes';
import {resolveLocale,translate,formatLabel,languageTags,type Locale} from './i18n';
import {VoiceSettings,speechProtocol,speechRoute,STREAM_LANGUAGE,type MicrophoneRequest,type VoiceSettingsSection} from './VoiceSettings';
import {ASR_CHECK_LIMIT_MS,prepareVoiceAsr} from './asrReadiness';
import {BATCH_ASR_UNSUPPORTED,LIVE_ASR_REQUIRED,lanIat,XFYUN_DIRECT_LABEL,XFYUN_DIRECT_SETUP,XFYUN_DIRECT_UNREACHABLE} from './asrRoute';
import {xfyunFailureMessage,xfyunFailureMessages,type PreparedAsrSocket} from './xfyunSocket';
import {type Choice} from './refinement/segmentStore';
import {CandidateReview,type TrialSegment} from './refinement/CandidateReview';
import {warmCandidateTrial,webCandidateTrial} from './refinement/candidateTrial';
import {NativeSegmentReview} from './refinement/NativeSegmentReview';
import {segmentReviewAvailable,useNativeSegmentReview} from './refinement/useNativeSegmentReview';
import type {NativeReviewSegment} from './refinement/nativeReviewStore';
import {AutomaticRefinement,applyFocusedDictionary,captureFocusedDictionary} from './refinement/automaticRefinement';
import {loadWebTextRefinement} from './refinement/webTextRefinement';
import {nativeTextModel} from './refinement/nativeTextModel';

const EMPTY:VoiceView={phase:'idle',message:'',text:''};
const MICROPHONE_DENIED='请先在设置中授权麦克风';
const MIC_FAILURES=[NO_MICROPHONE,MICROPHONE_DENIED,'无法启动麦克风，请检查权限后重说'];
const RECOVERY_CAPTURE_FAILURES=[MICROPHONE_DENIED,'存储空间不足，无法保存录音','录音失败，请重说'];
const NO_SPEECH='未识别到内容，可重说';
const SERVICE_FAILURES=['流式识别连接已中断，请重说','识别超时，请重说','识别未完成，请重说',...Object.values(xfyunFailureMessages)];
type Pointer={x:number;y:number;downFar:number;identifier?:number;format:Format;unavailable:string;failureReported:boolean;dragged:boolean;boundary:ReturnType<typeof createGestureBoundaryFeedback>};
const TAP_SLOP=12;
type FocusedShortcut='newline'|'undo';
type FocusedSwipe={x:number;y:number;lane:ReceiverLane|null;reauthorize:boolean;identifier?:number;tapUntil:number};
const FOCUSED_SWIPE_DISTANCE=60;
function focusedSwipeAction(x:number,y:number):FocusedShortcut|null{
 if(Math.abs(y)<FOCUSED_SWIPE_DISTANCE||Math.abs(x)>Math.abs(y)*.65)return null;
 return y<0?'undo':'newline';
}
const BLOCKED_BY_PENDING='请先处理上次未确认的语音段';
const CHECKING_COMPUTER='正在检查电脑连接…';
const CHECKING_FOCUSED_TARGET='正在检查原接收目标…';
const CHECKING_ASR='正在连接语音服务…';
const ASR_UNREACHABLE='语音服务无法连接，请检查设置';
const PAIR_COMPUTER='请先配对电脑，或选择本地文稿。';
const CHECK_COMPUTER='请检查电脑连接，或选择本地文稿。';
const VOICE_ICON_SIZE=44;
const VOICE_ACTION_MIN_WIDTH=56;
const RECEIVER_CHECK_LIMIT_MS=6000;
const SPLIT_HEIGHT=12;
const SPLIT_HIT_HEIGHT=44;
const HANDLE_IMAGES={normal:require('../assets/gesture-handle.png'),cancel:require('../assets/gesture-handle-cancel.png')};
type ButtonNode=React.ComponentRef<typeof View>;
function focusButton(node:ButtonNode|null){
 if(!node)return;
 if(isBrowser)(node as unknown as HTMLElement).focus({preventScroll:true});
 else AccessibilityInfo.sendAccessibilityEvent(node,'focus');
}
function displayLiteral(text:string){return text.replace(/\\([\\*_\[\]#><\x60!|~+.)-])/g,'$1')}
function Inline({value}:{value:string}){
 return <>{value.split(/(\*\*[^*]+\*\*)/g).map((t,i)=>t.startsWith('**')&&t.endsWith('**')?<Text key={i} style={{fontWeight:'700'}}>{displayLiteral(t.slice(2,-2))}</Text>:<Text key={i}>{displayLiteral(t)}</Text>)}</>;
}
function DraftPreview({value,locale}:{value:string;locale:Locale}){
 if(!value)return <Text style={s.placeholder}>{translate(locale,'文稿为空')}</Text>;
 return <>{value.split('\n').map((line,i)=><DraftLine key={i} line={line}/>)}</>;
}
function DraftLine({line}:{line:string}){
 const h=/^(#{1,4}) (.*)$/.exec(line);
 if(h){const fontSize=22-h[1].length*2;return <Text style={[s.paragraph,{fontSize,lineHeight:Math.round(fontSize*1.25),fontWeight:'700',marginTop:4,marginBottom:6}]}><Inline value={h[2]}/></Text>}
 const item=/^- (\[ \] )?(.*)$/.exec(line);
 if(item)return <Text style={[s.paragraph,{paddingLeft:12}]}>{item[1]?'☐ ':'• '}<Inline value={item[2]}/></Text>;
 if(line.startsWith('> '))return <Text style={[s.paragraph,{borderLeftWidth:3,borderLeftColor:'#b1d4cc',paddingLeft:9,color:'#53666b'}]}><Inline value={line.slice(2)}/></Text>;
 return line?<Text style={s.paragraph}><Inline value={line}/></Text>:<View style={s.blankLine}/>;
}
const CANCEL_OFFSET=0.43;
const ANCHORS:ReadonlyArray<[Format,number,number,string?]>=[
 ['cancel',0,-CANCEL_OFFSET,'↑'],['list',-.325,-.317,'↖'],['todo',.325,-.317,'↗'],
 ['h1',-.42,0],['h2',-.24,0],['h3',.24,0],['h4',.42,0],
 ['quote',-.325,.317,'↙'],['bold',.325,.317,'↘'],['nl',0,.23],['nn',0,.43],
];
const boardReducedMotionRule = `@media (prefers-reduced-motion: reduce) {
 #voice-inner-ring, #voice-outer-ring, #voice-resting-handle { transform: none !important; }
}`;
function handlePosition(dx:number,dy:number,format:Format,rim:number,downFar:number){
 const distance=Math.hypot(dx,dy);
 if(!distance)return {x:0,y:0};
 // Match the preview's visual travel. The classifier still receives raw pointer offsets.
 const far=format==='nl'||format==='nn'?downFar:75;
 const travel=rim*(distance<28?.24*distance/28:.24+.76*Math.min(1,(distance-28)/(far-28)));
 return {x:dx*travel/distance,y:dy*travel/distance};
}
function Board({size,downFar,width,maxWidth,dx,dy,candidate,guide,active,practice,canUndo,locale,rings}:{size:number;downFar:number;width:number;maxWidth:number;dx:number;dy:number;candidate:Format;guide:boolean;active:boolean;practice:boolean;canUndo:boolean;locale:Locale;rings:ReturnType<typeof useGestureRings>}){
 const tier=ringTier(active?candidate:'plain',!practice);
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
 // Keep the handle below the cancel hint. Hit testing still uses raw motion.
 const topTravel=guide?Math.max(0,size*CANCEL_OFFSET-(knob+pillHeight)/2-4):outer;
 const position=useRef(new Animated.ValueXY()).current;
 useEffect(()=>{
  if(active||rings.reducedMotion){
   position.stopAnimation();
   const offset=handlePosition(dx,dy,candidate,outer,downFar);
   position.setValue({x:offset.x,y:Math.max(-topTravel,offset.y)});
   return;
  }
  const spring=Animated.spring(position,{toValue:{x:0,y:0},speed:26,bounciness:0,useNativeDriver:!isBrowser});
  spring.start();return()=>spring.stop();
 },[active,dx,dy,candidate,outer,downFar,topTravel,position,rings.reducedMotion]);
 const dot={left:(layoutWidth-knob)/2,top:(size-knob)/2,width:knob,height:knob,borderRadius:knob/2};
 const center=(radius:number)=>({left:layoutWidth/2-radius,top:size/2-radius,width:radius*2,height:radius*2,borderRadius:radius});
 return <View testID="gesture-board" collapsable={false} pointerEvents="none" accessible={false} aria-hidden importantForAccessibility="no-hide-descendants" style={{width:layoutWidth,height:size,zIndex:0}}>
  {/* The browser applies the preference before the asynchronous accessibility event resets the animation. */}
  {isBrowser&&<style href="voice-gesture-reduced-motion" precedence="default">{boardReducedMotionRule}</style>}
  {[0,45,90,135].map(angle=><View key={angle} style={[s.axis,{width:outer*2,left:layoutWidth/2-outer,top:size/2,transform:[{rotate:angle+'deg'}]}]}/>)}
  <Animated.View testID="gesture-outer-ring" nativeID={isBrowser?'voice-outer-ring':undefined} style={[s.ring,center(outer),active&&s.outerTracking,tier==='far'&&s.outerFar,tier==='cancel'&&s.outerCancel,{transform:[{scale:rings.outer}]}]}/>
  <Animated.View testID="gesture-inner-ring" nativeID={isBrowser?'voice-inner-ring':undefined} style={[s.ring,s.inner,center(inner),tier==='near'&&s.innerNear,tier==='far'&&s.innerFar,tier==='cancel'&&s.innerCancel,{transform:[{scale:rings.inner}]}]}/>
  {active&&(dx!==0||dy!==0)&&<View style={[s.origin,dot]}/>}
  {guide&&ANCHORS.map(([format,x,y,arrow])=>{
   const label=format==='cancel'?translate(locale,practice?'归中':active?'取消本段':canUndo?'取消 / 撤销':'取消'):formatLabel(locale,format);
   const heading=format.startsWith('h'),far=FAR.has(format),selected=active&&candidate===format;
   const labelWidth=heading?Math.min(68,layoutWidth*.16):x===0?layoutWidth*.66:layoutWidth*.36;
   let labelY=y;
   if(largeLabels&&x!==0&&y<0)labelY=-.20;
   if(compactKnob&&x===0&&y>0)labelY=format==='nl'?.31:.48;
   return <View key={format} testID={'anchor-'+format} style={[s.anchor,{left:layoutWidth*(.5+x)-labelWidth/2,width:labelWidth,top:size*(.5+labelY)-pillHeight/2,height:pillHeight},selected&&s.activeDirection]}>
    <Text {...(Platform.OS==='android'?{
     // Keep these decorative hints within the fixed gesture diagram. The
     // accessible action names and the separate status text still scale fully.
     numberOfLines:1,adjustsFontSizeToFit:!heading,allowFontScaling:!heading,
     maxFontSizeMultiplier:Math.max(1,pillHeight/(fontSize*1.4)),
    }:{})} onLayout={format==='h1'?e=>setHeadingHeight(e.nativeEvent.layout.height):undefined} style={[s.anchorText,{fontSize},far&&s.farAnchor,
     heading&&[s.pill,{minWidth:Math.max(20,(far?42:46)*scale),lineHeight:headingLineHeight},far&&s.farPill,selected&&s.selectedPill],
     format==='cancel'&&!practice&&s.cancelText,selected&&s.activeAnchor,selected&&tier==='cancel'&&s.cancelAnchor]}>{arrow?(x>0?label+' '+arrow:arrow+' '+label):label}</Text>
   </View>;
  })}
  <Animated.View testID="gesture-handle" nativeID={isBrowser&&!active?'voice-resting-handle':undefined} style={[s.knob,dot,{transform:position.getTranslateTransform()}]}>
   <Image accessible={false} source={tier==='cancel'?HANDLE_IMAGES.cancel:HANDLE_IMAGES.normal} style={s.knobImage}/>
  </Animated.View>
 </View>;
}
export default function App(){return <SafeAreaProvider style={isBrowser&&s.webBackdrop}><Main/></SafeAreaProvider>}
function Main(){
 const stream=useVoiceStream();
 const systemLocales=useLocales();
 const safeInsets=useSafeAreaInsets();
 const {width:windowWidth,height:windowHeight,fontScale:windowFontScale}=useWindowDimensions();
 const webFrame:ViewStyle|undefined=isBrowser?{
  width:'100%',alignSelf:'center',
  maxWidth:windowWidth>windowHeight&&windowHeight<=650?undefined:480,
  maxHeight:windowWidth>=650?900:undefined,
 }:undefined;
 const store=useRef<Store|null>(null),controller=useRef<VoiceController|null>(null),pointer=useRef<Pointer|null>(null);
 const [automaticRefinement]=useState(()=>new AutomaticRefinement(async signal=>
  isBrowser?loadWebTextRefinement(signal,{focusedVoice:true}):await nativeTextModel?.load()??null));
 const blockedVoicePress=useRef(false);
 const nativeReview=useNativeSegmentReview(store);
 const [reviewRows,setReviewRows]=useState<NativeReviewSegment[]|null>(null);
 const [reviewId,setReviewId]=useState<string>();
 const draftScroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
 const [toolbarHeight,setToolbarHeight]=useState(0);
 const followDraftEnd=useRef(true),lastDraftAppend=useRef<string|undefined>(undefined);
 const drag=useRef<{y:number;ratio:number}|null>(null);
 const lastConfirmed=useRef<string|null>(null);
 const sheetClose=useRef<ButtonNode>(null),settingsButton=useRef<ButtonNode>(null),voiceSettingsButton=useRef<ButtonNode>(null);
 const editButton=useRef<ButtonNode>(null),clearButton=useRef<ButtonNode>(null);
 const voicePane=useRef<ButtonNode>(null);
 const moreButton=useRef<ButtonNode>(null),menuFirstItem=useRef<ButtonNode>(null),deviceButton=useRef<ButtonNode>(null);
 const devicesToggle=useRef<ButtonNode>(null);
 const sheetOrigin=useRef<'more'|'settingsButton'|'voiceSettings'|'voiceComputerButton'|'voicePane'|'deviceRail'|'clearDraft'|'segments'|'recovery'|null>(null);
 const voiceComputerButton=useRef<ButtonNode>(null);
 const segmentsButton=useRef<ButtonNode>(null),recoveryButton=useRef<ButtonNode>(null);
 const pendingDiscardButton=useRef<ButtonNode>(null);
 const restorePendingFocus=useRef(false);
 const discardRecoveryButton=useRef<ButtonNode>(null),restoreRecoveryActions=useRef(false);
 const sheetContent=useRef<React.ComponentRef<typeof ScrollView>>(null);
 const receiverFindButton=useRef<ButtonNode>(null),discoveryClose=useRef<ButtonNode>(null);
 const discoveryContent=useRef<React.ComponentRef<typeof ScrollView>>(null);
 const [showReceiverDiscovery,setShowReceiverDiscovery]=useState(false);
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
 const [permission,setPermission]=useState(false);
 const [permissionRequest,setPermissionRequest]=useState<MicrophoneRequest>('idle');
 const [storeAttempt,setStoreAttempt]=useState(0);
 const [view,setView]=useState<VoiceView>(EMPTY),[error,setError]=useState(''),[sheet,setSheet]=useState<'settings'|'devices'|'delivery'|'confirm'|'more'|'segments'|null>(null);
 const [recordings,setRecordings]=useState<RecoveryRecording[]|null>(null);
 const [recordingError,setRecordingError]=useState('');
 const [pendingDiscardId,setPendingDiscardId]=useState<string>();
 const [settingsSection,setSettingsSection]=useState<VoiceSettingsSection|'devices'>('voice');
 const [focusModelSettings,setFocusModelSettings]=useState(false);
 const settingsRef=useRef(settings);
 const {emit:emitVoiceFeedback,emitDelivery:emitDeliveryFeedback,emitReceiverFailure,emitCaptureBlocked,clear:stopVoiceFeedback,clearSound,clearHaptic,holdCapture,releaseCapture,playWebCaptureStart,clearGesture,prepareGesture,preview:previewFeedback,cancelPreview:cancelFeedbackPreview}=useVoiceFeedback(settingsRef);
 const [asrCaptureFailure,setAsrCaptureFailure]=useState('');
 const receiverVisible=sheet==='devices'||(sheet==='settings'&&settingsSection==='devices');
 const receiverDiscoveryOpen=receiverVisible&&showReceiverDiscovery;
 const deliveryVisible=sheet==='delivery';
 const manual=useReceiverConnection(receiverVisible||deliveryVisible,emitReceiverFailure);
 const devices:PointingDevice[]=manual.multi?manual.computers.flatMap(({binding,target})=>{
  if(!binding||!target)return [];
  const key=profileKey(binding);
  return [{key,lane:binding,address:target.address,name:target.name,...settings.receiverProfiles?.[key]}];
 }):[];
 const auto=!!settings.pointingEnabled&&!isControlledVoice();
 const liveDevices=useRef(devices);
 liveDevices.current=devices;
 const [pointed,setPointed]=useState<ReturnType<typeof connectionFor>>();
 // A successful voice lock remains explicit for non-voice actions. They never sample sensors.
 const locked=auto&&pointed?.binding&&devices.some(d=>sameReceiverLane(d.lane,pointed.binding))?pointed:undefined;
 const receiver=auto?{...manual,binding:locked?.binding??null,target:locked?.target??null,health:locked?.health??null,
  refresh:async(_fresh?:boolean)=>locked?.binding?manual.authenticate(locked.binding):undefined}:manual;
 const cueRequest=useRef<AbortController|null>(null);
 const currentDeliveryId=useRef<string|undefined>(undefined);
 const announced=useRef(new Set<string>());
 const receiverEpoch=receiver.binding?.pairingEpoch;
 const panelDraftMode=receiver.health?.panelDraftV1===true&&!receiver.health.directFocusedInput;
 const localSelected=!auto&&isLocalInputSelected(receiver,settings);
 const receiverSelected=auto||(!localSelected&&!!receiverEpoch);
 const liveReceiver=useRef(receiver);
 liveReceiver.current=receiver;
 const [receiverCaptureFailure,setReceiverCaptureFailure]=useState<string>();
 const [receiverPreview,setReceiverPreview]=useState<ReceiverPreview|null>(null);
 const [delivery,setDelivery]=useState<ReturnType<ReturnType<Store['receiver']>['current']>>({entry:null,segment:null});
 const [deliveryBusy,setDeliveryBusy]=useState(false),[deliveryError,setDeliveryError]=useState<string>();
 const [focusedFeedback,setFocusedFeedback]=useState<string>();
 const [draftDeliveryFeedback,setDraftDeliveryFeedback]=useState<string>();
 const [deliveryAudioBlock,setDeliveryAudioBlock]=useState<PracticeAudioBlock|'computer'>();
 const deliveryAudioRevision=useRef(0);
 const [shortcutFeedback,setShortcutFeedback]=useState<string>();
 const [confirmingReceiverRevoke,setConfirmingReceiverRevoke]=useState(false);
 const sendingReceiver=useRef<boolean|{focusedVoice:ReceiverLane}>(false);
 const queuedFinals=useRef(0);
 const directDeliveryQueue=useRef(Promise.resolve());
 const pendingVoiceStart=useRef<{abort:AbortController;timer:ReturnType<typeof setTimeout>}|null>(null);
 const foregroundGeneration=useRef(0);
 const voiceInteraction=useRef(0);
 const deliveryHeading=useRef<ButtonNode>(null);
 const deliveryFocus=useRef<'preview'|'receipt'|null>(null);
 const [confirmation,setConfirmation]=useState<{title:string;detail:string;label:string;segment?:number;apply:()=>void}|null>(null);
 const receiverManagementLocked=!!(confirmation||confirmingReceiverRevoke||receiver.settings?.pairing);
 const receiverControlsLocked=receiverManagementLocked||receiver.checking;
 const [editing,setEditing]=useState(false),[edit,setEdit]=useState(''),[full,setFull]=useState(false);
 useLayoutEffect(()=>{
  const previous=lastDraftAppend.current;
  const appended=doc?.last_voice_op??undefined;
  lastDraftAppend.current=appended;
  if(!previous||previous===appended||!appended||!followDraftEnd.current||sheet||editing||full)return;
  const frame=requestAnimationFrame(()=>draftScroll.current?.scrollToEnd({animated:false}));
  return()=>cancelAnimationFrame(frame);
 },[doc?.last_voice_op,sheet,editing,full]);
 const [candidate,setCandidate]=useState<Format>('plain');
 const rings=useGestureRings();
 const [motion,setMotion]=useState({x:0,y:0}),[voiceHold,setVoiceHold]=useState<'checking'|'checking-asr'|'record'|'practice'|null>(null);
 const [practiceAudioBlock,setPracticeAudioBlock]=useState<PracticeAudioBlock>();
 const shortcutPointer=useRef<FocusedSwipe|null>(null);
 const [shortcutCandidate,setShortcutCandidate]=useState<FocusedShortcut|null>(null);

 const [workHeight,setWorkHeight]=useState(0),[pendingHeight,setPendingHeight]=useState(0),[voiceSize,setVoiceSize]=useState({width:0,height:0});
 const [transcriptHeight,setTranscriptHeight]=useState(42);
 const [settingsNavigationWidth,setSettingsNavigationWidth]=useState(0);
 const [deviceRailLayout,setDeviceRailLayout]=useState<LayoutRectangle>();
 const [voiceActionSize,setVoiceActionSize]=useState({width:0,height:0});
 const [ratio,setRatio]=useState(.4);
 const trialStatusSeen=useRef(new Map<string,string>());
 const checkingStart=voiceHold==='checking'||voiceHold==='checking-asr';
 const busy=checkingStart||voiceHold==='record'||(recordings!==null?!!controller.current?.busy:['starting','recording','finalizing'].includes(view.phase));
 const controlled=isControlledVoice();
 const locale=resolveLocale(settings.uiLocale,systemLocales[0]?.languageTag);
 // Four Chinese labels of four glyphs, two 2px insets per tab and three gaps.
 const compactSettingsNavigation=locale==='zh'&&settingsNavigationWidth>=4*(Math.ceil(48*windowFontScale)+4)+6;
 const compactSettingsTabWidth=(settingsNavigationWidth-6)/4;
 const language=languageTags[locale];
 const t=(key:string)=>translate(locale,key);
 useEffect(()=>{
  if(isBrowser){
   document.documentElement.lang=language;
   document.title=translate(locale,'语链');
  }
 },[language,locale]);
 const focusSheetEntry=React.useCallback(()=>{
  if(sheet==='confirm'&&restoreRecoveryActions.current)return;
  // Web may already have focused a menu action before this frame. Moving
  // back to the first row would redirect the user's Enter to Send.
  if(isBrowser&&sheet==='more'&&document.activeElement?.matches('[aria-modal="true"] [role="button"]:not([aria-disabled="true"])'))return;
  if(restorePendingFocus.current&&sheet==='settings'&&!confirmation){
   restorePendingFocus.current=false;
   focusButton(pendingDiscardButton.current??sheetClose.current);return;
  }
  focusButton(sheet==='more'?menuFirstItem.current:sheetClose.current);
 },[sheet,confirmation]);
 function onRecoveryContentSizeChange(){
  if(!restoreRecoveryActions.current)return;
  sheetContent.current?.scrollToEnd({animated:false});
  requestAnimationFrame(()=>{
   if(!restoreRecoveryActions.current)return;
   restoreRecoveryActions.current=false;
   focusButton(discardRecoveryButton.current);
  });
 }
 const onOverlayShow=React.useCallback(()=>{if(!isBrowser)focusSheetEntry()},[focusSheetEntry]);
 const restoreSheetFocus=React.useCallback(()=>{
  const origin=sheetOrigin.current;
  if(!origin)return;
  sheetOrigin.current=null;
  if(origin==='deviceRail'){
   focusButton((settingsRef.current.devicesExpanded&&deviceButton.current)||devicesToggle.current);
   return;
  }
  if(origin==='clearDraft'){focusButton(clearButton.current??editButton.current);return;}
  const triggers={more:moreButton,settingsButton,voiceSettings:voiceSettingsButton,voiceComputerButton,voicePane,segments:segmentsButton,recovery:recoveryButton};
  const fallback=origin==='voiceSettings'?settingsButton.current:origin==='voiceComputerButton'?voicePane.current:moreButton.current;
  focusButton(triggers[origin].current??fallback);
 },[]);
 const onOverlayDismiss=React.useCallback(()=>{
  requestAnimationFrame(restoreSheetFocus);
 },[restoreSheetFocus]);
 const focusSheet=sheet!==null||confirmation!==null;
 function syncReceiverDelivery(preview=receiverPreview){
  const local=store.current;
  if(!receiverTransport||!local)return;
  try{setDelivery(currentReceiverDelivery(local.receiver(),preview))}
  catch{setDeliveryError('无法读取本机的投递记录。')}
 }
 function currentReceiverDelivery(saved:ReturnType<Store['receiver']>,preview:ReceiverPreview|null){
  const live=liveReceiver.current;
  const lane=live.binding;
  if(live.multi){
   // Pending proof remains on the original pairing even with local input selected.
   // Prefer actionable lookups to detached entries and unsent previews.
   const pending=live.computers.flatMap(({binding})=>binding?[saved.current(null,binding).entry]:[])
    .find(entry=>entry&&entry.status!=='PENDING'&&(!entry.receipt||['RECEIVED','APPLYING','UNKNOWN'].includes(entry.receipt.state)));
   if(pending)return {entry:pending,segment:null};
   const previous=saved.current(null);
   if(previous.entry&&(previous.entry.status!=='ACKED'||previous.entry.receipt?.state==='RECEIVED')&&
      (!lane||!matchesReceiverLane(previous.entry,lane))&&previous.entry.status!=='PENDING')return previous;
  }
  if(live.health?.directFocusedInput)return saved.current(null,lane,true);
  const previewForLane=preview&&sameReceiverLane(preview.lane,lane)?preview:null;
  const current=saved.current(previewForLane,lane??undefined,false,true);
  const unresolved=(entry:Delivery|null)=>entry&&(entry.status!=='ACKED'||awaitsReceiverReceipt(entry));
  if(current.segment||unresolved(current.entry)||canRecoverDeliveryText(current.entry))return current;
  // Keep earlier pending deliveries visible without allowing recovery on the new pairing.
  const previous=saved.current(preview,preview?.lane,false);
  return previous.segment||unresolved(previous.entry)?previous:current;
 }
 function resetDeliveryAudioBlock(){
  const revision=++deliveryAudioRevision.current;
  setDeliveryAudioBlock(undefined);
  return revision;
 }
 function reportDeliveryCue(kind:'computer'|'failed'|'pending',id:string|null,stage:string,show:()=>boolean,revision?:number){
  const latest=revision??(show()?resetDeliveryAudioBlock():undefined);
  emitDeliveryFeedback(feedbackEvent(kind,id,stage),block=>{
   if(latest!==undefined&&latest===deliveryAudioRevision.current&&show())setDeliveryAudioBlock(block);
  });
 }
 async function computerCue(device:PointingDevice, result?:Delivery, signal?:AbortSignal){
  const cue=device.cue??'phone';
  if(!receiverTransport||!settingsRef.current.voiceSound||cue==='phone'||cue==='silent'||AppState.currentState!=='active')return '';
  if(signal?.aborted||pendingVoiceStart.current||controller.current?.busy)return '';
  const block=readFeedbackAudioBlock();
  if(block)return feedbackAudioHint[block];
  cueRequest.current?.abort();
  const abort=new AbortController();cueRequest.current=abort;
  const cancel=()=>abort.abort();
  signal?.addEventListener('abort',cancel,{once:true});
  const timeout=setTimeout(cancel,4500);
  try{
   const played=await requestComputerCue(receiverTransport,device.lane,cue,abort.signal,result);
   return played?'':'未确认电脑提示音，请检查接收器和音量。';
  }finally{
   clearTimeout(timeout);
   signal?.removeEventListener('abort',cancel);
   if(cueRequest.current===abort)cueRequest.current=null;
  }
 }
 function reportDelivery(result:Delivery,inVoicePane=true,lookup=false,show=()=>true){
  if(result.purpose==='newline'){
   if(show()){
    if(inVoicePane)reportShortcut(focusedNewlineStatus(result));
    else setShortcutFeedback(focusedNewlineStatus(result));
   }
   return;
  }
  const revision=show()?resetDeliveryAudioBlock():undefined;
  if(revision!==undefined){
   const message=receiverDeliveryStatus({entry:result,segment:null},false,false,undefined,lookup&&(isBrowser||!!result.wire.invocationId));
   if(inVoicePane)setFocusedFeedback(message);
   else{
    setFocusedFeedback(undefined);
    setDraftDeliveryFeedback(message||'电脑结果待查，已保留原投递。');
   }
  }
  // On multi-computer senders a late result belongs only in the original ledger.
  const id=result.wire.deliveryId;
  if(manual.multi&&!show())return;
  if(result.status==='ACKED'&&isAppliedReceipt(result.receipt)){
   if((result.directFocusedInput&&!result.newlyProved)||announced.current.has(id))return;
   announced.current.add(id);
   if(announced.current.size>1024)announced.current.delete(announced.current.values().next().value!);
   const device=devices.find(item=>matchesReceiverLane(result,item.lane));
   const cue=device&&settingsRef.current.receiverProfiles?.[device.key]?.cue;
   if(device&&cue&&cue!=='phone'){
    // Mark the terminal receipt even when muted, superseding any queued pending tone.
    emitDeliveryFeedback(feedbackEvent('computer',id,'receiverApplied'),()=>{},false);
    if(show()&&result.newlyProved&&(!lookup||id===currentDeliveryId.current))void computerCue({...device,cue},result).then(hint=>{
     if(hint&&show()&&deliveryAudioRevision.current===revision)setDeliveryAudioBlock('computer');
    });
   }else reportDeliveryCue('computer',id,'receiverApplied',show,revision);
  }else if(canRecoverDeliveryText(result)){
   reportDeliveryCue('failed',id,'receiverRejected',show,revision);
  }else if(!lookup&&result.receipt?.copyOnly!==true){
   reportDeliveryCue('pending',id,'receiverUnconfirmed',show,revision);
  }
 }
 useEffect(()=>{syncReceiverDelivery()},[receiverPreview,doc,receiver.binding?.pairingEpoch,receiver.health?.directFocusedInput]);
 useEffect(()=>{
  if(!isBrowser)return;
  if(!deliveryVisible){deliveryFocus.current=null;return;}
  const action=deliveryFocus.current;
  if(!action||deliveryBusy)return;
  if(action==='preview'&&!delivery.segment&&!delivery.waitingPreview)return;
  if(action==='receipt'&&!delivery.entry)return;
  deliveryFocus.current=null;
  (deliveryHeading.current as unknown as HTMLElement|null)?.focus();
 },[delivery,deliveryBusy,deliveryVisible]);
 function discardReceiverPreview(){
  if(sendingReceiver.current||receiverControlsLocked)return;
  if(receiverPreview){
   try{store.current?.receiver().discardReview(receiverPreview.id)}
   catch{setDeliveryError('无法更新本机的待发文稿。');return;}
  }
  setReceiverPreview(null);setDeliveryError(undefined);setSheet(null);
  setView(current=>current.phase==='preview'?{phase:'cancelled',message:'已取消本段',text:''}:current);
 }
 function rejectDraft(message:string){
  setDraftDeliveryFeedback(message);
  reportDeliveryCue('failed',null,'draftBlocked',()=>AppState.currentState==='active');
 }
 function reportDraftError(dispatchedId:string|undefined){
  const message='投递未完成，请检查电脑连接和本地投递记录。';
  if(!dispatchedId){rejectDraft(message);return;}
  // After dispatch starts, an exception cannot establish that the computer wrote nothing.
  setDraftDeliveryFeedback('电脑结果待查，已保留原投递。');
  reportDeliveryCue('pending',dispatchedId,'receiverUnconfirmed',()=>AppState.currentState==='active');
 }
 async function sendCurrentDraft(){
  const local=store.current,lane=receiver.binding,transport=receiverTransport;
  const direct=receiver.health?.directFocusedInput===true;
  const shown=receiver.health?.target;
  if(!local||!lane||!transport||receiverPreview||sendingReceiver.current||queuedFinals.current||receiver.working||receiverControlsLocked||controller.current?.busy)return;
  if(editing&&!saveEdit())return;
  const snapshot=local.document();
  if(!snapshot.body.trim())return;
  const foreground=foregroundGeneration.current;
  const stillActive=()=>store.current===local&&foregroundGeneration.current===foreground&&AppState.currentState==='active';
  closeSheet();
  if(new TextEncoder().encode(snapshot.body).length>65536){rejectDraft('文稿太长，请缩短后再发送。');return;}
  sendingReceiver.current=true;setDeliveryBusy(true);setDeliveryError(undefined);
  resetDeliveryAudioBlock();
  setDraftDeliveryFeedback('正在向电脑发送…');
  let dispatchedId:string|undefined;
  try{
   const saved=local.receiver(), previous=saved.current(null,lane,direct).entry;
   if(previous&&awaitsReceiverReceipt(previous)){
    rejectDraft('请先处理上次未确认的投递');return;
   }
   const fresh=await receiver.refresh(true);
   if(!stillActive()){setDraftDeliveryFeedback(undefined);return;}
   if(!fresh||!fresh.pairingEpoch||fresh.state!=='ACTIVE'||!sameReceiverLane(lane,{...fresh,pairingEpoch:fresh.pairingEpoch})){
    rejectDraft('原配对不可用。请检查电脑连接。');return;
   }
   const problem=directReceiverSendBlock(direct,fresh.capabilities?.directFocusedInput===true,
    fresh.online&&fresh.receiveReady&&fresh.applyReady,false,receiverBindingProblem(fresh));
   if(problem){rejectDraft(problem);return;}
   let target=fresh.target;
   if(direct){
    if(fresh.capabilities?.focusedInputCaptureV1!==true){rejectDraft(directCaptureStatus('upgrade-required'));return;}
    const frozen=await captureFocusedTarget(lane,transport);
    if(!frozen.target){
     rejectDraft(directCaptureStatus(frozen.reason));return;
    }
    target=frozen.target;
   }else{
    const blocked=receiverSendBlock(shown,target??undefined,true);
    if(blocked){rejectDraft(blocked);return;}
   }
   if(!stillActive()){setDraftDeliveryFeedback(undefined);return;}
   const current=local.document();
   if(current.generation!==snapshot.generation||current.revision!==snapshot.revision){
    rejectDraft('当前文稿已变化，请重新发送。');return;
   }
   if(!target||!sameReceiverLane(lane,liveReceiver.current.binding)){
    rejectDraft('原配对不可用。请检查电脑连接。');return;
   }
   const draft:ReceiverPreview={id:uuid(),payload:snapshot.body,lane,target,purpose:'draft',directFocusedInput:direct};
   const entry=saved.enqueue(draft);
   currentDeliveryId.current=dispatchedId=entry.wire.deliveryId;
   const result=await saved.dispatch(entry,direct?'send-direct':'send',transport);
   if(stillActive())reportDelivery(result,false,false,stillActive);
  }
  catch{if(stillActive())reportDraftError(dispatchedId)}
  finally{
   sendingReceiver.current=false;setDeliveryBusy(false);syncReceiverDelivery();void receiver.refresh();
  }
 }
 function showReceiverPreview(preview:ReceiverPreview){
  if(!store.current)throw Error('store-unavailable');
  store.current.receiver().saveReview(preview);
  setDeliveryError(undefined);setReceiverPreview(preview);
 }
 async function deliver(action:DeliveryAction){
  const local=store.current, lane=action==='query'?lookupLane:receiver.binding;
  if(!local||!lane||!receiverTransport||sendingReceiver.current||queuedFinals.current||receiver.working||receiverControlsLocked||controller.current?.busy||
    (action==='query'?lookupRevoked:receiver.health?.status==='reauthorize'))return;
  sendingReceiver.current=true;setDeliveryBusy(true);setDeliveryError(undefined);
  const foreground=foregroundGeneration.current;
  const stillActive=()=>store.current===local&&foregroundGeneration.current===foreground&&AppState.currentState==='active';
  let remainingPreview=receiverPreview;
  let dispatchedId:string|undefined;
  try{
   const saved=local.receiver(), current=currentReceiverDelivery(saved,receiverPreview);
   const displayedId=delivery.entry?.wire.deliveryId??delivery.segment?.id;
   if(displayedId!==(current.entry?.wire.deliveryId??current.segment?.id)){
    setDeliveryError('当前语音段已变化，请重新核对。');
    return;
   }
   if(!receiverDeliveryActions(current).includes(action))return;
   if(current.segment&&!sameReceiverLane(current.segment.lane,lane))return;
   if(current.entry&&!matchesReceiverLane(current.entry,lane))return;
   if(receiverActionNeedsTarget(action,current.entry)){
    const originalTarget=current.entry?.target??current.segment?.target;
    const blocked=receiverSendBlock(originalTarget,receiver.health?.target,
     receiver.health?.status==='online'&&!!receiver.health.receiveReady&&!!receiver.health.applyReady,
     receiver.checking,receiver.target?.reason,!isBrowser&&!receiver.health?.openDeskInvocation);
    if(blocked){setDeliveryError(blocked);return;}
    const fresh=await receiver.refresh(true);
    if(!stillActive()||!sameReceiverLane(lane,liveReceiver.current.binding))return;
    if(!fresh||fresh.state!=='ACTIVE'||!fresh.pairingEpoch||!sameReceiverLane(lane,{...fresh,pairingEpoch:fresh.pairingEpoch})){
     setDeliveryError(fresh?'原配对已失效，已保留原投递。':'原接收目标暂不可写入。');return;
    }
    const changed=receiverSendBlock(originalTarget,fresh.target??undefined,fresh.online&&fresh.receiveReady&&fresh.applyReady,
     false,receiverBindingProblem(fresh),!isBrowser&&fresh.capabilities?.openDeskInvocation!==true);
    if(changed){setDeliveryError(changed);return;}
   }
   const entry=current.entry??(current.segment?saved.enqueue(current.segment):null);
   if(!entry||!matchesReceiverLane(entry,lane))return;
   if(current.segment){
    remainingPreview=null;setReceiverPreview(null);
    if(isBrowser)deliveryFocus.current='receipt';
    saved.discardReview(current.segment.id);
    setView(current=>current.phase==='preview'?EMPTY:current);
   }
   if(action!=='query'){
    setSheet(current=>current==='delivery'?null:current);
    resetDeliveryAudioBlock();
    setDraftDeliveryFeedback('正在向电脑发送…');
   }
   dispatchedId=entry.wire.deliveryId;
   if(action!=='query')currentDeliveryId.current=dispatchedId;
   const result=await saved.dispatch(entry,action,receiverTransport);
   if(!stillActive())return;
   // A deliberate lookup may finish an older computer's delivery. Close its
   // menu on proof without replacing a newer segment's caption or cue.
   const currentResult=()=>stillActive()&&(action!=='query'||!manual.multi||
    currentDeliveryId.current===dispatchedId||(!currentDeliveryId.current&&!voiceInteraction.current));
   reportDelivery(result,false,action==='query',currentResult);
   // F5.5: a proved send or original-ID lookup ends in the existing home status.
   // A late reply must never dismiss a different sheet the user has opened.
   if(result.status==='ACKED'&&isAppliedReceipt(result.receipt)){
    deliveryFocus.current=null;
    setSheet(current=>current==='delivery'?null:current);
    return;
   }
   if(isBrowser&&action!=='send'){
    const next=currentReceiverDelivery(saved,remainingPreview);
    if(next.segment)deliveryFocus.current='preview';
    else if(!receiverDeliveryActions(next).includes(action))deliveryFocus.current='receipt';
   }
   if(result.status==='UNCONFIRMED'||(result.status==='BLOCKED'&&result.receipt?.state!=='APPLYING'))setDeliveryError(result.panelChanged?RECEIVER_BINDING_CHANGED:'未能确认电脑回执。恢复连接后可查询原投递。');
  }catch{
   const message='投递未完成，请检查电脑连接和本地投递记录。';
   setDeliveryError(message);
   if(action!=='query'&&stillActive())reportDraftError(dispatchedId);
  }
  finally{
   sendingReceiver.current=false;setDeliveryBusy(false);
   syncReceiverDelivery(remainingPreview);
   if(action!=='query'||!manual.multi)void receiver.refresh();
  }
 }
 useEffect(()=>{
  // Run with Web's focus trap cleanup. A later frame can steal the next Tab or Enter.
  if(!focusSheet&&isBrowser){restoreSheetFocus();return;}
  if(!focusSheet&&(Platform.OS!=='android'||!sheetOrigin.current))return;
  const frame=requestAnimationFrame(focusSheet?focusSheetEntry:restoreSheetFocus);
  return()=>cancelAnimationFrame(frame);
 },[focusSheetEntry,confirmation,focusSheet,restoreSheetFocus]);
 function refresh(){
  try{const d=store.current?.document();if(d)setDoc(d);setPending(store.current?.blockingPending()??[]);setPendingFinal(store.current?.pendingFinal()??null);const rows=store.current?.trialSegments()??[];for(const row of rows){const prior=trialStatusSeen.current.get(row.id);if(prior==='PENDING'&&row.status==='COMMITTED')emitVoiceFeedback(feedbackEvent('local',row.id,'localCommitted','LOCAL_COMMITTED'));trialStatusSeen.current.set(row.id,row.status)}setTrialRows(rows)}
  catch{setError('本地存储读取失败')}
  refreshRecordings();
 }
 function readDraftReview(open:boolean){
  const local=store.current;
  if(!segmentReviewAvailable||!local)return;
  let rows:NativeReviewSegment[];
  try{rows=local.nativeReview.list(local.docId)}
  catch{rows=[]}
  setReviewRows(current=>open||current!==null?rows:null);
 }
 function closeDraftReview(){
  if(reviewRows===null)return;
  if(reviewId)nativeReview.clearStatus(reviewId);
  setReviewId(undefined);setReviewRows(null);
  sheetContent.current?.scrollTo({y:0,animated:false});
 }
 function refreshRecordings(){
  const current=controller.current;
  if(!current?.recovery){setRecordings(null);return}
  try{setRecordings([...current.recovery()])}catch{setRecordingError('待处理录音操作失败，请重试。')}
 }
 function wakeRecordings(){
  const current=controller.current;
  try{
   if(current?.wake)current.wake();
   else if(current?.recovery)refreshRecordings();
  }catch{setRecordingError('待处理录音操作失败，请重试。')}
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
    const initialTrials=local.trialSegments(),refinementGrant=local.automaticRefinement();
    const c=createVoiceController(local,stream,v=>{
     if(disposed)return;
     setView(previous=>v.phase==='finalizing'&&v.message!=='取消中…'&&!v.text?{...v,text:previous.text}:v);
     if(v.phase==='failed'&&v.message===NO_MICROPHONE)setPermissionRequest('no-device');
     else if(v.phase==='failed'&&v.message===MICROPHONE_DENIED){setPermission(false);setPermissionRequest('denied')}
     else if(v.phase==='failed'&&MIC_FAILURES.includes(v.message))setPermissionRequest('failed');
     if(!pendingVoiceStart.current&&!blockedVoicePress.current&&['finalizing','failed','cancelled','committed','saved'].includes(v.phase))resetPointer();
    },()=>{if(!disposed)refresh()},{emit:emitVoiceFeedback,holdCapture,releaseCapture,playWebCaptureStart});
    store.current=local;controller.current=c;
    automaticRefinement.setGrant(refinementGrant);
    if(receiverTransport)try{setReceiverPreview(local.receiver().review())}catch{setDeliveryError('无法读取本机的投递记录。')}
    settingsRef.current=pref;setDoc(d);setPending(rows);setPendingFinal(final);trialStatusSeen.current=new Map(initialTrials.map(row=>[row.id,row.status]));setTrialRows(initialTrials);setSettings(pref);setRatio(pref.split);setError('');
    if(trialFixture)Object.assign(window,{__voiceCandidateAudit:()=>({document:local.document(),rows:local.trialSegments()})});
    refreshRecordings();
    refreshPermission();
   }catch{try{local.close()}catch{}setError('暂时打不开本地文稿。')}
  }).catch(cause=>{
   if(disposed)return;
   const detail=cause instanceof Error?cause.message:String(cause);
   if(__DEV__)console.warn('[voice-storage]',detail);
   setError(isBrowser&&/createSyncAccessHandle.*another open Access Handle/i.test(detail)
    ?'暂时打不开本地文稿。如果还开着其他「语链」页面，请关闭那一页，再点「重试」。':'暂时打不开本地文稿。');
  });
  const sub=AppState.addEventListener('change',state=>{
   if(state==='active'){
    refreshPermission();
    wakeRecordings();
    return;
   }
   cueRequest.current?.abort();
   foregroundGeneration.current++;
   automaticRefinement.cancelPending();
   setFocusedFeedback(previous=>previous==='正在修复'?'已保存到本地文稿':previous);
   stopVoiceFeedback();
   cancelFocusedSwipe();
   const current=controller.current;
   if(Platform.OS==='android'&&current?.suspendCapture){
    resetPointer();
    void current.suspendCapture().then(()=>{if(!disposed)refresh()},()=>{
     if(!disposed)setRecordingError('待处理录音操作失败，请重试。');
    });
   }else cancelPointer();
  });
  const blur=Platform.OS==='android'?AppState.addEventListener('blur',cancelFocusedSwipe):undefined;
  if(isBrowser)window.addEventListener('focus',refreshPermission);
  return()=>{
   cueRequest.current?.abort();disposed=true;sub.remove();blur?.remove();warming.current?.abort();cancelPendingVoiceCheck();
   pointer.current?.boundary.end();
   clearGesture();
   if(isBrowser)window.removeEventListener('focus',refreshPermission);
   const local=store.current,c=controller.current;
   controller.current=null;store.current=null;automaticRefinement.setGrant(null);
   if(c&&local)void c.dispose().finally(()=>local.close());
  };
 },[stream,storeAttempt,emitVoiceFeedback,stopVoiceFeedback,holdCapture,releaseCapture,playWebCaptureStart,clearGesture,trialFixture,automaticRefinement]);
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
 function openSegments(){
  if(controller.current?.busy||editing&&!saveEdit())return;
  if(sheet!=='settings')sheetOrigin.current='segments';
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
  const previous=settingsRef.current;
  if(patch.xfyunDirect&&!previous.xfyunDirect&&patch.offlineMandarin!==false)return false;
  const next={...previous,...patch};
  if(next.offlineMandarin)delete next.xfyunDirect;
  if(next.endpoint!==previous.endpoint){next.authorized=false;delete next.legacyUsbGrant;}
  try{local.saveSettings(next)}catch{
   try{settingsRef.current=local.settings();setSettings(settingsRef.current)}catch{/* Keep the last confirmed snapshot. */}
   return false;
  }
  settingsRef.current=next;setSettings(next);
  if(patch.voiceSound!==undefined)resetDeliveryAudioBlock();
  if(patch.voiceSound===false){cueRequest.current?.abort();clearSound();}if(patch.haptic===false)clearHaptic();
  if(next.offlineMandarin!==previous.offlineMandarin||next.endpoint!==previous.endpoint||next.authorized!==previous.authorized||next.lang!==previous.lang||next.xfyunDirect!==previous.xfyunDirect){
   // An earlier success must not mask the requirements of the newly selected service.
   setFocusedFeedback(previous=>previous===PANEL_WRITTEN?undefined:previous);
   setDraftDeliveryFeedback(previous=>previous===PANEL_WRITTEN?undefined:previous);
   if(controller.current?.authorizationChanged){
    try{controller.current.authorizationChanged(next);refreshRecordings()}
    catch{setRecordingError('待处理录音操作失败，请重试。')}
   }
   setView(v=>v.phase==='failed'&&(SERVICE_FAILURES.includes(v.message)||v.message===STREAM_LANGUAGE||
    (next.xfyunDirect&&v.message===NO_SPEECH)||
    v.message===LIVE_ASR_REQUIRED||v.message===BATCH_ASR_UNSUPPORTED)?EMPTY:v);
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
 function openSheet(kind:'settings'|'devices',origin?:'settingsButton'|'voiceSettings'|'voiceComputerButton'|'voicePane'|'deviceRail'){
  if(controller.current?.busy||pendingVoiceStart.current)return;
  if(editing&&!saveEdit())return;
  if(origin)sheetOrigin.current=origin;
  if(kind==='settings'){
   setSettingsSection('voice');
   setFocusModelSettings(false);
   setRecordingError('');
   refreshRecordings();
  }
  setSheet(kind);
 }
 function selectSettingsSection(section:typeof settingsSection,focusModel=false){
  if(section!=='devices'&&!cancelPairingOnExit())return;
  closeDraftReview();
  setFocusModelSettings(focusModel);
  setSettingsSection(section);
  sheetContent.current?.scrollTo({y:0,animated:false});
 }
 function retryRecording(id:string){
  setRecordingError('');
  try{
   controller.current?.retryRecording?.(id,settingsRef.current);refresh();
   focusButton(sheetClose.current);
  }
  catch{setRecordingError('待处理录音操作失败，请重试。')}
 }
 function confirmDiscardRecording(recording:RecoveryRecording){
  setPendingDiscardId(recording.id);
  const detail=recording.audio==='missing'?'将清除这段录音的故障提示。':'放弃后，本机保留的原音将删除，无法再重试这一段。';
  setConfirmation({title:'放弃录音？',detail,label:'放弃录音',segment:recording.seq,apply:()=>{
   setRecordingError('');
   try{
    controller.current?.discardRecording?.(recording.id);refresh();
    if(recording.audio==='missing')setView(current=>current.phase==='failed'&&RECOVERY_CAPTURE_FAILURES.includes(current.message)?EMPTY:current);
   }
   catch{setRecordingError('待处理录音操作失败，请重试。')}
  }});
 }
 function cancelPairingOnExit(){
  const connection=receiver.settings;
  return !receiverVisible||!connection?.pairing||connection.onCancelPairing();
 }
 function openReceiverDiscovery(){
  setShowReceiverDiscovery(true);
  void receiver.discover();
 }
 useEffect(()=>{
  if(!receiverDiscoveryOpen)return;
  const frame=requestAnimationFrame(()=>focusButton(discoveryClose.current));
  return()=>cancelAnimationFrame(frame);
 },[receiverDiscoveryOpen]);
 function closeReceiverDiscovery(restoreFocus=true){
  setShowReceiverDiscovery(false);
  receiver.cancelDiscovery();
  if(restoreFocus)requestAnimationFrame(()=>focusButton(receiverFindButton.current));
 }
 function chooseDiscoveredComputer(candidate?:ReceiverCandidate){
  if(!receiver.settings)return;
  closeReceiverDiscovery(false);
  receiver.settings.onStartPairing(candidate ?? 'discovery');
 }
 function rescanReceivers(){
  discoveryContent.current?.scrollTo({y:0,animated:false});
  void receiver.discover();
 }
 function closeSheet(){
  if(confirmation){
   restoreRecoveryActions.current=sheet==='confirm';
   if(confirmation.segment!==undefined)restorePendingFocus.current=true;
   setConfirmation(null);return;
  }
  if(!cancelPairingOnExit())return;
  restorePendingFocus.current=false;
  restoreRecoveryActions.current=false;
  closeDraftReview();
  setSheet(null);
 }
 function saveEdit(){
  if(!doc||!store.current||controller.current?.busy)return false;
  try{setDoc(store.current.edit(doc,edit));setEditing(false);notify('已保存');return true}
  catch{notify('文稿版本已变化，未覆盖；请先复制编辑内容');return false}
 }
 function toggleEdit(){if(editing){saveEdit();return}setEdit(doc?.body??'');setEditing(true)}
 function toggleFull(){if(editing&&!saveEdit())return;setFull(v=>!v)}
 function toggleDevices(){
  if(busy||controller.current?.busy||pendingVoiceStart.current)return;
  const expanded=!settingsRef.current.devicesExpanded;
  if(!persist({devicesExpanded:expanded})){notify('设置保存失败');return;}
  if(!expanded&&isBrowser)focusButton(devicesToggle.current);
 }
 function saveProfile(key:string,patch:ReceiverProfile,reset=false){
  const current=settingsRef.current.receiverProfiles;
  if(!devices.some(d=>d.key===key))return false;
  const ok=persist({receiverProfiles:{...current,[key]:{...current?.[key],...patch}},...(reset?{pointingEnabled:undefined}:{})});
  if(ok&&reset)setPointed(undefined);
  return ok;
 }
 function togglePointing(enable:boolean){
  const key=enable?pointingSet(devices):undefined;
  if(enable&&!key||!persist({pointingEnabled:key}))return false;
  setPointed(undefined);setReceiverCaptureFailure(undefined);setFocusedFeedback(undefined);setDraftDeliveryFeedback(undefined);
  setFull(enable||!isLocalInputSelected(manual,settingsRef.current));
  return true;
 }
 function lanePresent(lane:ReceiverLane){
  const live=liveReceiver.current;
  return live.multi?live.computers.some(c=>sameReceiverLane(lane,c.binding)&&c.health?.status!=='reauthorize')
   :sameReceiverLane(lane,live.binding);
 }
 async function checkedComputer(device:PointingDevice){
  const name=device.alias||device.name;
  const fresh=await manual.authenticate(device.lane).catch(()=>undefined);
  if(!fresh||!lanePresent(device.lane))throw Error(name+' 配对不可用，请检查电脑连接。');
  const chosen=connectionFor(fresh);
  if(chosen.health?.status==='offline')throw Error(name+' 离线，请检查连接。');
  if(chosen.health?.problem)throw Error(name+' · '+chosen.health.problem);
  if(!sameReceiverLane(device.lane,chosen.binding)||!chosen.health?.receiveReady||!chosen.health.applyReady||
     !(device.mode==='panel'?device.panelKey&&authenticatedPanelKey(chosen)===device.panelKey:
       device.mode==='focused'&&chosen.health.directFocusedInput&&chosen.health.focusedInputCaptureV1)){
   throw Error('电脑接收设置已更改，请重新手选这台电脑。');
  }
  return chosen;
 }
 async function chooseComputer(device:PointingDevice){
  if(!doc||busy||controller.current?.busy||pendingVoiceStart.current||manual.working||editing&&!saveEdit())return;
  voiceInteraction.current++;
  currentDeliveryId.current=undefined;
  const selected=await manual.selectComputer(device.lane);
  if(!selected?.binding){setReceiverCaptureFailure('选择失败，请检查原电脑配对。');return;}
  const saved=settingsRef.current.receiverProfiles;
  const previous=saved?.[device.key];
  const panelKey=authenticatedPanelKey(selected);
  const mode=panelKey?'panel':selected.health?.directFocusedInput&&selected.health.focusedInputCaptureV1?'focused':undefined;
  const changed=previous?.mode!==mode||previous?.panelKey!==panelKey;
  const profile:ReceiverProfile=mode?{...previous,mode,panelKey,...(changed?{range:undefined}:{})}:previous??{};
  const choice=inputTargetChoice(selected,{...settingsRef.current,panelSelection:profile.panelKey?{key:profile.panelKey,pending:false}:undefined},true);
  if(!persist({...choice,pointingEnabled:undefined,receiverProfiles:{...saved,[device.key]:profile}})){
   notify('设置保存失败');return;
  }
  setPointed(undefined);setReceiverCaptureFailure(selected.health?.problem);setFocusedFeedback(undefined);
  setDraftDeliveryFeedback(undefined);setShortcutFeedback(undefined);resetDeliveryAudioBlock();setFull(true);
 }
 function selectInputTarget(useReceiver:boolean,fromRail=false){
  if(!doc||busy||controller.current?.busy||pendingVoiceStart.current||manual.working||(sendingReceiver.current&&!manual.multi))return;
  if(useReceiver&&manual.multi){
   const device=devices.find(d=>sameReceiverLane(d.lane,manual.binding));
   if(device)void chooseComputer(device);
   return;
  }
  if(useReceiver&&!receiverEpoch)return;
  if(!useReceiver){voiceInteraction.current++;currentDeliveryId.current=undefined;receiver.cancelSelectionCheck();}
  if(useReceiver?receiverSelected:localSelected&&!settingsRef.current.panelSelection?.pending){
   if(useReceiver&&fromRail&&!full&&(!editing||saveEdit()))setFull(true);
   if(useReceiver)void receiver.checkSelection(setReceiverCaptureFailure);
   return;
  }
  if(editing&&!saveEdit())return;
  if(!persist({...inputTargetChoice(manual,settingsRef.current,useReceiver),pointingEnabled:undefined})){
   notify('设置保存失败');return;
  }
  setPointed(undefined);cancelFocusedSwipe();
  setReceiverCaptureFailure(undefined);
  setFocusedFeedback(undefined);
  setDraftDeliveryFeedback(undefined);
  resetDeliveryAudioBlock();
  setShortcutFeedback(undefined);
  setFull(useReceiver);
  if(useReceiver)void receiver.checkSelection(setReceiverCaptureFailure);
 }
 function clear(){
  if(!doc||!store.current||controller.current?.busy)return;
  sheetOrigin.current='clearDraft';
  const detail=recordings?.length?'将同时清除待处理录音、待确认段和原始转写。'
   :pending.length?'将同时清除待确认段和原始转写。':'此操作将清除文稿与其原始转写。';
  setConfirmation({title:'清空文稿？',detail,label:'清空',apply:()=>{
    if(controller.current?.busy)return;
    try{
     const local=store.current;if(!local)return;
     setDoc(local.clear(local.document()));
    }catch{notify('清空失败，文稿未确认修改');return}
    wakeRecordings();
    refresh();
    setEdit('');setEditing(false);setView({...EMPTY,message:'已清空'});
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
 function cueFormat(next:Format,p:Pointer){
  if(next===p.format)return;
  const practice=Boolean(p.unavailable);
  const tier=ringTier(next,!practice);
  rings.play(tier);
  p.boundary.update(ringTier(next,true));
 }
 function resetPointer(finishPracticeSound=false){
  pointer.current?.boundary.end();
  clearGesture(finishPracticeSound);
  rings.reset();
  cancelPendingVoiceCheck();
  pointer.current=null;blockedVoicePress.current=false;setVoiceHold(null);setMotion({x:0,y:0});setCandidate('plain');
 }
 function cancelPendingVoiceCheck(){
  const pendingStart=pendingVoiceStart.current;
  if(!pendingStart)return;
  pendingVoiceStart.current=null;
  clearTimeout(pendingStart.timer);pendingStart.abort.abort();
 }
 useEffect(()=>{
  if(!isBrowser)return;
  function cancelPendingStart(){
   cueRequest.current?.abort();
   foregroundGeneration.current++;
   automaticRefinement.cancelPending();
   setFocusedFeedback(previous=>previous==='正在修复'?'已保存到本地文稿':previous);
   stopVoiceFeedback();
   if(pendingVoiceStart.current)resetPointer();
  }
  window.addEventListener('blur',cancelPendingStart);
  window.addEventListener('pagehide',cancelPendingStart);
  return()=>{
   window.removeEventListener('blur',cancelPendingStart);
   window.removeEventListener('pagehide',cancelPendingStart);
  };
 },[stopVoiceFeedback,automaticRefinement]);
 function cancelPointer(){
  const current=controller.current;
  if(pendingVoiceStart.current||blockedVoicePress.current){resetPointer();return;}
  if(Platform.OS==='android'&&current?.suspendCapture&&(!pointer.current||AppState.currentState!=='active'))return;
  resetPointer();void current?.cancel();
 }
 function cancelSegment(){resetPointer();void controller.current?.finish('cancel')}
 function revokeDuringCapture(){
  if(pointer.current||!controller.current?.busy||!(settingsRef.current.xfyunDirect?.authorized??settingsRef.current.authorized))return;
  sheetOrigin.current='settingsButton';
  setConfirmation({title:'撤回识别服务授权？',detail:'仍在录音。撤回将立即停止发送并取消本段，已发送的音频无法收回。',
   label:'取消本段并撤回授权',apply:()=>{
    // Stop the stream synchronously, before even attempting a storage write.
    cancelSegment();
    const direct=settingsRef.current.xfyunDirect;
    if(!persist(direct?{xfyunDirect:{...direct,authorized:false}}:{authorized:false}))setError('授权撤回未保存，请在语音服务中重试。');
   }});
 }
 const directIat=Platform.OS==='android'?settings.xfyunDirect:undefined;
 const activeAsrSettings=captureSettings(settings,false);
 const activeRoute=speechRoute(activeAsrSettings.endpoint,!!directIat);
 const waitingRecordings=recordings??[];
 const pendingRecordings=waitingRecordings.filter(row=>row.state==='failed'||row.state==='missing');
 const recognizingCount=waitingRecordings.filter(row=>row.state==='recognizing').length;
 const showFocusedNewline=!!(doc&&receiverSelected&&receiver.health?.directFocusedInput&&receiver.health.focusedInputNewlineV1);
 const showFocusedUndo=!!(doc&&receiverSelected&&receiver.health?.directFocusedInput&&receiver.health.focusedInputUndoV1);
 function canUseFocusedShortcut(fromMenu=false){
  return !!doc&&!!store.current&&AppState.currentState==='active'&&!busy&&!editing&&!confirmation&&!drag.current&&!pointer.current&&!blockedVoicePress.current&&
   !controller.current?.busy&&recognizingCount===0&&!pendingVoiceStart.current&&!queuedFinals.current&&
   !sendingReceiver.current&&!receiver.working&&sheet===(fromMenu?'more':null);
 }
 function reportShortcut(message:string){
  setShortcutFeedback(message);
  if(Platform.OS==='ios'&&AppState.currentState==='active')AccessibilityInfo.announceForAccessibility(t(message));
 }
 async function runFocusedShortcut(action:FocusedShortcut,fromMenu=false){
  const local=store.current,lane=receiver.binding,health=receiver.health,transport=receiverTransport;
  if(!local||!lane||!transport||shortcutPointer.current||!canUseFocusedShortcut(fromMenu)||
   (action==='newline'?!showFocusedNewline:!showFocusedUndo))return;
  if(fromMenu)closeSheet();
  setReceiverCaptureFailure(undefined);
  setFocusedFeedback(undefined);
  if(health?.status!=='online'||!health.receiveReady){
   reportShortcut(health?.problem||CHECK_COMPUTER);
   return;
  }
  const currentLane=()=>store.current===local&&sameReceiverLane(lane,liveReceiver.current.binding)&&
   (auto||settingsRef.current.localInputPairingEpoch!==lane.pairingEpoch)&&liveReceiver.current.health?.status!=='reauthorize';
  sendingReceiver.current=true;setDeliveryBusy(true);setDeliveryError(undefined);
  setShortcutFeedback(action==='newline'?'正在请求电脑换行…':'正在撤销上一句…');
  try{
   const saved=local.receiver();
   if(action==='undo'){
    const result=await saved.undoLastVoice(lane,transport);
    if(currentLane())reportShortcut(focusedUndoStatus(result));
    return;
   }
   const outstanding=saved.pendingNewline(lane);
   if(outstanding){
    const result=await saved.dispatch(outstanding,'query',transport);
    if(currentLane())reportShortcut(focusedNewlineStatus(result));
    return;
   }
   if(!health.focusedInputCaptureV1){reportShortcut(directCaptureStatus('upgrade-required'));return;}
   const frozen=await captureFocusedTarget(lane,transport);
   if(!currentLane())return;
   if(!frozen.target){reportShortcut(directCaptureStatus(frozen.reason));return;}
   const entry=saved.enqueue({id:uuid(),payload:'\n',lane,target:frozen.target,directFocusedInput:true,purpose:'newline'});
   const result=await saved.dispatch(entry,'send-direct',transport);
   if(currentLane())reportShortcut(focusedNewlineStatus(result));
  }catch{
   if(currentLane())reportShortcut('电脑操作未确认，请检查电脑连接。');
  }finally{
   sendingReceiver.current=false;
   if(store.current===local){setDeliveryBusy(false);syncReceiverDelivery();}
  }
 }
 const latestServiceReason=waitingRecordings.reduce<RecoveryRecording|undefined>((latest,row)=>{
  if(row.state!=='failed'||row.retryBlockedBy||(row.reason!=='disconnected'&&row.reason!=='overloaded'))return latest;
  return !latest||row.seq>latest.seq?row:latest;
 },undefined)?.reason;
 const recoveryServiceIssue=latestServiceReason==='disconnected'||latestServiceReason==='overloaded'?latestServiceReason:undefined;
 const trialPending=trialRows.filter(row=>row.status==='PENDING');
 const restorableTrialId=doc&&doc.next_seq===doc.resolved_seq+1
  ?trialRows.find(row=>row.id===doc.last_voice_op&&row.snapshot.final?.appliedRevision===doc.revision)?.id
  :undefined;
 const refining=trialPending.filter(row=>!row.choice&&controller.current?.isRefining?.(row.id)).length;
 const reviewing=trialPending.filter(row=>!row.choice).length-refining;
 const trialStatus=trialPending.length?[
  refining?t('待修复')+' '+refining:'',reviewing?t('待审阅')+' '+reviewing:'',trialPending.length-refining-reviewing?t('待写入')+' '+(trialPending.length-refining-reviewing):'',
 ].filter(Boolean).join(' · '):undefined;
 // Never infer a new destination from an unreachable or unreadable binding.
 const unpaired=!auto&&!manual.computers?.length&&!!receiver.settings&&!receiver.bindingLoading&&!receiver.settings.bindingReadFailed&&
  !receiver.binding&&!receiver.target&&!receiver.health&&!receiver.working;
 const offlineMode=doc&&!controlled&&Platform.OS==='android'
  ?offlineChoice(settings,localSelected,unpaired):'hidden';
 const offline=offlineMode==='active';
 const [modelState,setModelState]=useState<'idle'|'loading'|'ready'|'failed'>('idle');
 const [loadAttempt,retryLoad]=useState(0);
 const [choiceFailed,setChoiceFailed]=useState(false);
 useEffect(()=>{
  if(!offline){setModelState('idle');return;}
  let disposed=false;
  setModelState('loading');
  void prepareOffline().then(()=>{if(!disposed)setModelState('ready')},()=>{if(!disposed)setModelState('failed')});
  return ()=>{disposed=true};
 },[offline,loadAttempt]);
 const offlineStatus=modelState==='ready'?'':modelState==='failed'?'离线模型不可用，检查存储空间后重试':'正在准备离线识别…';
 const asrSetupReason=offline?offlineStatus:directIat&&!directIat.revision?XFYUN_DIRECT_SETUP:activeAsrSettings.legacyUsbGrant?'请在语音服务中选择本机普通话':!activeRoute?(settings.endpoint?'当前地址无效':'识别服务尚未配置')
  :activeRoute.kind==='http'?BATCH_ASR_UNSUPPORTED
  :!activeAsrSettings.authorized?directIat?'请在语音服务中允许录音直发讯飞':'识别服务未授权'
  :activeAsrSettings.lang!=='zh'?STREAM_LANGUAGE:'';
 const setupReason=asrSetupReason||(permissionRequest==='no-device'?NO_MICROPHONE:permissionRequest==='failed'?'麦克风无法使用'
  :permissionRequest==='requesting'?'等待授权…':!permission||permissionRequest==='denied'?'麦克风未授权':'');
 useEffect(()=>{setAsrCaptureFailure('')},[asrSetupReason,activeAsrSettings.endpoint,offline]);
 const unavailable=!doc?(error||'正在打开本地文稿…')
  :pending.length||(!trialEnabled&&trialPending.length)?BLOCKED_BY_PENDING:setupReason;
 const serviceFailure=view.phase==='failed'&&SERVICE_FAILURES.includes(view.message)?view.message:'';
 const {binding:voiceLane,health:voiceReceiverHealth}=receiver;
 const legacyWithoutTarget=!isBrowser&&!voiceReceiverHealth?.openDeskInvocation&&!voiceReceiverHealth?.panelDraftV1;
 const pairingProblem=directIat&&(receiver.settings?.bindingReadFailed?'无法读取手机上的电脑配对。'
  :receiver.target?.status==='pending'?voiceReceiverHealth?.problem||'配对待确认':receiver.working?CHECKING_COMPUTER:undefined);
 const receiverBlock=auto?(manual.bindingLoading||manual.working?CHECKING_COMPUTER:manual.settings?.bindingReadFailed?'无法读取手机上的电脑配对。':''):localSelected||controlled?'':receiver.bindingLoading?CHECKING_COMPUTER
  :pairingProblem?pairingProblem
  :!voiceLane?voiceReceiverHealth?.problem||(receiverTransport?PAIR_COMPUTER:CHECK_COMPUTER)
  :!receiverTransport||!voiceReceiverHealth?CHECK_COMPUTER
  :directIat&&voiceReceiverHealth.status==='offline'?'电脑离线，可在「电脑连接」改选「本地文稿」'
  :voiceReceiverHealth.status!=='online'||!voiceReceiverHealth.receiveReady||!voiceReceiverHealth.applyReady
   ?voiceReceiverHealth.problem||CHECK_COMPUTER
  :panelDraftMode&&settings.panelSelection?.pending?CHECKING_COMPUTER
  :voiceReceiverHealth.directFocusedInput
   ?voiceReceiverHealth.focusedInputCaptureV1?'':directCaptureStatus('upgrade-required')
   :voiceReceiverHealth.target||legacyWithoutTarget?'':CHECK_COMPUTER;
 const canFixSetup=!!doc&&!controlled&&!receiverBlock&&!pending.length&&!!setupReason;
 useLayoutEffect(()=>{
  if(auto||!doc||!receiverEpoch)return;
  const choice=reconcilePanelChoice(liveReceiver.current,settingsRef.current);
  if((choice||settingsRef.current.localInputUnpaired)&&!persist({...choice,localInputUnpaired:false}))notify('设置保存失败');
 },[auto,doc?.id,receiverEpoch,receiver.binding?.targetDeviceId,receiver.binding?.senderId,receiver.binding?.pin,panelDraftMode,
    receiver.health?.status,receiver.health?.target?.id,receiver.health?.target?.bindingId,receiver.health?.applyReady,
    receiver.health?.receiveReady,receiver.health?.problem]);
 const laneInventory=devices.map(d=>d.key).sort().join(',');
 useEffect(()=>{
  if(!doc||!manual.multi||manual.bindingLoading||manual.settings?.bindingReadFailed||manual.working)return;
  const current=settingsRef.current.receiverProfiles;
  if(!current)return;
  const valid=Object.entries(current).filter(([key])=>devices.some(d=>d.key===key));
  if(valid.length!==Object.keys(current).length)persist({receiverProfiles:Object.fromEntries(valid)});
 },[doc?.id,laneInventory,manual.bindingLoading,manual.settings?.bindingReadFailed,manual.working]);
 const offerOffline=offlineMode==='offer'&&!pending.length&&!trialPending.length;
 const needsOfflineSetup=offerOffline||offline&&canFixSetup;
 function setupOffline(){
  if(!canStartVoice()||!needsOfflineSetup||permissionRequest==='requesting')return;
  if(offerOffline){
   if(!persist({offlineMandarin:true,...(!localSelected?{localInputUnpaired:true}:{})})){
    setChoiceFailed(true);return;
   }
   setChoiceFailed(false);
   setReceiverCaptureFailure(undefined);
  }
  if(modelState==='failed'){retryLoad(n=>n+1);return;}
  if(permissionRequest==='denied'){void Linking.openSettings().catch(()=>setPermissionRequest('failed'));return;}
  if(!permission||permissionRequest!=='idle')void grantMicrophone();
 }
 const previousReceiverBlock=useRef(receiverBlock);
 useEffect(()=>{
  const previous=previousReceiverBlock.current;
  previousReceiverBlock.current=receiverBlock;
  if(previous&&previous!==receiverBlock)setReceiverCaptureFailure(message=>message===previous?receiverBlock||undefined:message);
 },[receiverBlock]);
 useEffect(()=>{if(!auto)setReceiverCaptureFailure(undefined);setShortcutFeedback(undefined)},[auto,localSelected,receiverEpoch]);
 function canStartVoice(){
  const canCaptureWhileQueued=auto||receiverSelected&&voiceReceiverHealth?.directFocusedInput===true;
  // Only automatic focused voice can overlap a fresh capture. Writes stay serialized.
  const sending=sendingReceiver.current;
  if(sending&&(sending===true||!canCaptureWhileQueued||controlled||receiverBlock||unavailable||
    !auto&&!sameReceiverLane(sending.focusedVoice,voiceLane)))return false;
  return AppState.currentState==='active'&&!editing&&!sheet&&!confirmation&&!drag.current&&!pointer.current&&!blockedVoicePress.current&&!shortcutPointer.current&&!busy&&!controller.current?.busy&&!pendingVoiceStart.current&&(!queuedFinals.current||canCaptureWhileQueued);
 }
 function cueUnavailable(reason:string){
  emitVoiceFeedback(feedbackEvent(reason===BLOCKED_BY_PENDING?'pending':'failed',null,'captureUnavailable'));
 }
 function rejectReceiverCapture(reason:string){
  voiceInteraction.current++;
  setShortcutFeedback(undefined);
  setReceiverCaptureFailure(reason);
  emitCaptureBlocked();
  if(Platform.OS==='ios')AccessibilityInfo.announceForAccessibility(t(reason));
 }
 function rejectAsrCapture(reason:string){
  voiceInteraction.current++;
  setDraftDeliveryFeedback(undefined);
  setFocusedFeedback(undefined);setShortcutFeedback(undefined);setAsrCaptureFailure(reason);
  emitCaptureBlocked();
  if(Platform.OS==='ios')AccessibilityInfo.announceForAccessibility(t('未开始录音')+' · '+t(reason));
 }
 function startVoice(){
  if(!canStartVoice()||!doc)return false;
  setDraftDeliveryFeedback(undefined);
  if(receiverBlock){rejectReceiverCapture(receiverBlock);return false;}
  if(unavailable&&!controlled){
   if(unavailable===asrSetupReason)rejectAsrCapture(unavailable);
   else cueUnavailable(unavailable);
   return false;
  }
  cueRequest.current?.abort();
  currentDeliveryId.current=undefined;
  const manualPanel=!auto&&!localSelected&&!controlled&&manual.multi&&panelDraftMode&&manual.binding
   ?devices.find(d=>sameReceiverLane(d.lane,manual.binding)):undefined;
  if(!auto&&!manualPanel)return startLockedVoice(manual);
  const enabled=settingsRef.current.pointingEnabled;
  if(auto&&!enabled)return false;
  const deadline=performance.now()+RECEIVER_CHECK_LIMIT_MS;
  const start={abort:new AbortController(),timer:setTimeout(()=>fail('检查电脑超时，请重新对准或手选电脑。'),RECEIVER_CHECK_LIMIT_MS)};
  function fail(message:string){
   if(pendingVoiceStart.current!==start)return;
   resetPointer();rejectReceiverCapture(message);
  }
  pendingVoiceStart.current=start;
  setVoiceHold('checking');setCandidate('plain');setReceiverCaptureFailure(undefined);
  setPointed(undefined);setFocusedFeedback(undefined);
  const current=()=>pendingVoiceStart.current===start&&AppState.currentState==='active'&&settingsRef.current.pointingEnabled===enabled;
  void (async()=>{
   const device=manualPanel
    ?{...manualPanel,mode:'panel' as const,panelKey:settingsRef.current.panelSelection?.key??authenticatedPanelKey(manual)}
    :pointedDevice(await sampleDirection(),liveDevices.current,enabled!);
   if(!current())return;
   const chosen=await checkedComputer(device);
   if(!current())return;
   if(performance.now()>=deadline){fail('检查电脑超时，请重新对准。');return;}
   clearTimeout(start.timer);pendingVoiceStart.current=null;
   if(auto)setPointed(chosen);
   if(!startLockedVoice(chosen))resetPointer();
  })().catch(error=>fail(error instanceof Error?error.message:'请对准一台电脑，或手动选择。'));
  return true;
 }
 function startLockedVoice(connection:ReturnType<typeof connectionFor>){
  const capture=controller.current,local=store.current,transport=receiverTransport;
  const config=captureSettings(settingsRef.current,offline);
  const lane=localSelected||controlled?null:connection.binding;
  const voiceReceiverHealth=connection.health;
  const panelDraftMode=voiceReceiverHealth?.panelDraftV1===true&&!voiceReceiverHealth.directFocusedInput;
  if(auto&&(!lane||!voiceReceiverHealth))return false;
  if(!capture||!local)return false;
  if(lane&&receiverPreview&&!panelDraftMode&&!voiceReceiverHealth?.directFocusedInput){notify('请先发送或丢弃待发文稿。');return false;}
  const interaction=++voiceInteraction.current;
  resetDeliveryAudioBlock();
  const generation=foregroundGeneration.current;
  const inForeground=()=>foregroundGeneration.current===generation&&AppState.currentState==='active';
  const canReport=()=>inForeground()&&voiceInteraction.current===interaction;
  function receiverProblem(){
   const live=liveReceiver.current,health=live.health;
   if(auto)return lane&&lanePresent(lane)&&settingsRef.current.pointingEnabled===settings.pointingEnabled&&
    pointingSet(liveDevices.current)===settings.pointingEnabled?undefined:CHECK_COMPUTER;
   if(!lane||!sameReceiverLane(lane,live.binding))return CHECK_COMPUTER;
   if(health?.status!=='online'||!health.receiveReady||!health.applyReady||health.directFocusedInput!==voiceReceiverHealth?.directFocusedInput)
    return health?.problem||CHECK_COMPUTER;
  }
  const gate=lane?{check:receiverProblem,blocked:(reason:string)=>{if(canReport())rejectReceiverCapture(reason)}}:undefined;
  function begin(preview?:Parameters<VoiceController['begin']>[1],target?:ReceiverTarget,onFinal?:Parameters<VoiceController['begin']>[3]){
   function record(socket?:PreparedAsrSocket){
    if(!capture?.begin(config,preview,!!target?.invocationId,onFinal,gate,socket))return false;
    const format=pointer.current?.format??'plain';
    capture.setFormat?.(format);
    setAsrCaptureFailure('');setRecordingError('');setReceiverCaptureFailure(undefined);setFocusedFeedback(undefined);setShortcutFeedback(undefined);
    if(lane){if(!panelDraftMode)setReceiverPreview(null);setDeliveryError(undefined);}
    setVoiceHold('record');setCandidate(format);return true;
   }
   if(offline||controlled)return record();
   if(activeRoute?.kind!=='stream')return false;
   const current=()=>pendingVoiceStart.current===start;
   function fail(error?:unknown){
    if(!current())return;
    const held=Boolean(pointer.current);
    resetPointer();
    blockedVoicePress.current=held;
    if(canReport()&&!(isBrowser&&document.hidden))rejectAsrCapture(directIat?xfyunFailureMessage(error)??XFYUN_DIRECT_UNREACHABLE:ASR_UNREACHABLE);
   }
   const deadline=performance.now()+ASR_CHECK_LIMIT_MS;
   const start={abort:new AbortController(),timer:setTimeout(fail,ASR_CHECK_LIMIT_MS)};
   pendingVoiceStart.current=start;
   setVoiceHold('checking-asr');setReceiverCaptureFailure(undefined);
   void prepareVoiceAsr(activeRoute,start.abort.signal,Platform.OS).then(socket=>{
    const latest=captureSettings(settingsRef.current,false);
    if(!current()||!canReport()||controller.current!==capture||store.current!==local||
       latest.endpoint!==config.endpoint||latest.authorized!==config.authorized||
       latest.lang!==config.lang||settingsRef.current.offlineMandarin===true||(isBrowser&&document.hidden)){
     socket?.close();
     if(current())resetPointer();
     return;
    }
    if(performance.now()>=deadline||socket&&socket.readyState!==WebSocket.OPEN){
     socket?.close();fail(socket&&'failure' in socket&&socket.failure?Error(socket.failure):undefined);return;
    }
    pendingVoiceStart.current=null;
    clearTimeout(start.timer);
    // A delayed pairing read can supersede the local choice during the ASR handshake.
    const problem=lane?receiverProblem():directIat&&!isLocalInputSelected(liveReceiver.current,settingsRef.current)?CHECK_COMPUTER:undefined;
    if(problem){socket?.close();resetPointer();rejectReceiverCapture(problem);return;}
    if(!record(socket)){socket?.close();resetPointer();}
   },fail);
   return true;
  }
  if(!lane)return begin();
  if(!transport||!voiceReceiverHealth)return false;
  if(panelDraftMode){
   const panel=voiceReceiverHealth.target;
   if(panel?.kind!=='opendesk-panel'||panel.bindingId!==panel.id){rejectReceiverCapture(CHECK_COMPUTER);return false;}
   const target={...panel};
   const stillSelected=()=>store.current===local&&inForeground()&&
    (manual.multi?lanePresent(lane):sameReceiverLane(lane,liveReceiver.current.binding)&&settingsRef.current.receiverAutoSendEpoch===lane.pairingEpoch);
   let finalQueued=false;
   return begin(undefined,undefined,segment=>{
    if(finalQueued)return;
    finalQueued=true;
    if(canReport())currentDeliveryId.current=segment.id;
    const payload=segment.payload.endsWith('\n')?segment.payload:segment.payload+'\n';
    const preview={id:segment.id,payload,lane,target};
    let saved:ReturnType<Store['receiver']>;
    try{saved=local.receiver();saved.enqueue(preview);}
    catch{
     if(canReport()){
      const message='投递未完成，请检查电脑连接和本地投递记录。';
      setFocusedFeedback(message);setDeliveryError(message);
     }
     if(stillSelected())reportDeliveryCue('failed',segment.id,'panelEnqueueFailed',canReport);
     return;
    }
    queuedFinals.current++;
    directDeliveryQueue.current=directDeliveryQueue.current.then(async()=>{
     let feedback='电脑无法接收。原文已保存在本地文稿，可复制。';
     try{
      if(!stillSelected())return;
      const fresh=manual.multi?await manual.authenticate(lane):await receiver.refresh(true);
      if(!stillSelected())return;
      sendingReceiver.current=true;setDeliveryBusy(true);setDeliveryError(undefined);
      const result=await saved.sendPanelSegment(preview,fresh,transport);
      if(result){
       feedback=receiverDeliveryStatus({entry:result,segment:null},false,false)||feedback;
       if(stillSelected())reportDelivery(result,true,false,canReport);
      }else{
       if(stillSelected())reportDeliveryCue('failed',segment.id,'panelBlocked',canReport);
       const reason=fresh?receiverBindingProblem(fresh):liveReceiver.current.health?.problem;
       feedback=receiverSendBlock(target,fresh?.target??undefined,
        !!fresh?.online&&fresh.receiveReady&&fresh.applyReady,false,reason)||'请先处理上次未确认的语音段';
      }
      if(canReport()&&!isAppliedReceipt(result?.receipt))setDeliveryError(feedback);
     }catch{
      feedback='投递未完成，请检查电脑连接和本地投递记录。';
      if(stillSelected())reportDeliveryCue('pending',segment.id,'receiverUnconfirmed',canReport);
     }
     finally{
      queuedFinals.current--;sendingReceiver.current=false;
      if(canReport())setFocusedFeedback(feedback);
      if(store.current===local){
       setDeliveryBusy(false);
       try{
        const pending=saved.review();
        setReceiverPreview(pending);
        syncReceiverDelivery(pending);
       }catch{setDeliveryError('无法读取本机的投递记录。');}
      }
     }
    });
   });
  }
  const fixedTarget=(target?:ReceiverTarget)=>begin(segment=>showReceiverPreview({...segment,lane,target}),target);
  if(!voiceReceiverHealth.directFocusedInput&&!voiceReceiverHealth.openDeskInvocation)return fixedTarget(voiceReceiverHealth.target);
  const deadline=performance.now()+RECEIVER_CHECK_LIMIT_MS;
  function timedOut(){
   if(pendingVoiceStart.current!==start)return;
   resetPointer();rejectReceiverCapture(directCaptureStatus());
  }
  const start={abort:new AbortController(),timer:setTimeout(timedOut,RECEIVER_CHECK_LIMIT_MS)};
  pendingVoiceStart.current=start;
  setVoiceHold('checking');setCandidate('plain');setReceiverCaptureFailure(undefined);
  const check=async()=>{
   const result=voiceReceiverHealth.directFocusedInput
    ?await captureFocusedTarget(lane,transport,start.abort.signal)
    :await receiver.refresh(true).then(fresh=>{
     if(fresh?.online&&fresh.receiveReady&&fresh.applyReady&&fresh.state==='ACTIVE'&&fresh.pairingEpoch&&
        sameReceiverLane(lane,{...fresh,pairingEpoch:fresh.pairingEpoch})&&fresh.target?.invocationId)return {target:fresh.target};
     return {message:fresh?receiverBindingProblem(fresh):undefined};
    });
   if(pendingVoiceStart.current!==start)return;
   if(controller.current!==capture||store.current!==local||AppState.currentState!=='active'||(isBrowser&&document.hidden)){
    resetPointer();return;
   }
   if(performance.now()>=deadline){timedOut();return;}
   pendingVoiceStart.current=null;
   clearTimeout(start.timer);
   const frozen=result.target;
   const problem=receiverProblem();
   if(problem||!frozen){
    resetPointer();
    const reason='reason' in result?result.reason:undefined;
    rejectReceiverCapture(problem||('message' in result?result.message||CHECK_COMPUTER:directCaptureStatus(reason)));
    if(voiceReceiverHealth.directFocusedInput&&reason&&reason!=='NO_EDITABLE_FOCUS'&&reason!=='unavailable')void receiver.refresh();
    return;
   }
   if(!voiceReceiverHealth.directFocusedInput){if(!fixedTarget(frozen))resetPointer();return;}
   const modelGrant=automaticRefinement.getSnapshot().grant;
   const dictionary=modelGrant?null:captureFocusedDictionary(()=>local.refinementDraft());
   const recognitionLanguage=config.lang;
   const frozenLane=lane;
   const ownsDelivery=()=>store.current===local&&inForeground();
   let finalQueued=false;
   function maySendFinal(segmentId:string){
    const live=liveReceiver.current;
    if(manual.multi&&lanePresent(frozenLane))return true;
    if(!manual.multi&&settingsRef.current.localInputPairingEpoch!==frozenLane.pairingEpoch&&sameReceiverLane(frozenLane,live.binding)&&
      live.health?.status==='online'&&live.health.receiveReady&&live.health.applyReady&&live.health.directFocusedInput)return true;
    const reason=sameReceiverLane(frozenLane,live.binding)&&live.health?.problem||'电脑无法接收。原文已保存在本地文稿，可复制。';
    if(canReport()){
     setFocusedFeedback(reason);
    }
    reportDeliveryCue('failed',segmentId,'receiverBlocked',canReport);
    setDeliveryError(reason);
    return false;
   }
   if(!begin(undefined,undefined,(segment,readyAt=performance.now())=>{
    if(finalQueued||!inForeground())return;
    finalQueued=true;
    if(canReport())currentDeliveryId.current=segment.id;
    queuedFinals.current++;
    directDeliveryQueue.current=directDeliveryQueue.current.then(async()=>{
     try{
      if(!ownsDelivery()||!maySendFinal(segment.id))return;
      let payload=segment.payload;
      if(dictionary){
       const text=await applyFocusedDictionary(dictionary,segment,recognitionLanguage,readyAt);
       if(!ownsDelivery()||!maySendFinal(segment.id))return;
       if(text!==segment.rawText&&!automaticRefinement.getSnapshot().grant&&
          captureFocusedDictionary(()=>local.refinementDraft())?.saved===dictionary.saved){
        payload=formatFocusedFinal(segment.identity.formatIntent,text);
       }
      }else if(modelGrant&&automaticRefinement.getSnapshot().grant===modelGrant){
       if(canReport())setFocusedFeedback('正在修复');
       const text=await automaticRefinement.run(modelGrant,segment,()=>local.saveAutomaticRefinement(null),readyAt);
       if(!ownsDelivery()||!maySendFinal(segment.id))return;
       if(automaticRefinement.getSnapshot().grant===modelGrant&&text!==segment.rawText){
        payload=formatFocusedFinal(segment.identity.formatIntent,text);
       }
      }
      if(canReport())setFocusedFeedback('正在向电脑发送…');
      sendingReceiver.current=true;setDeliveryBusy(true);setDeliveryError(undefined);
      const saved=local.receiver();
      const entry=saved.enqueue({id:segment.id,payload,lane,target:frozen,directFocusedInput:true,purpose:'voice'});
      const result=await saved.dispatch(entry,'send-direct',{
       exchangeOnce(request,signal){
        // send-direct may follow a lost POST with a lookup, which stays exclusive.
        sendingReceiver.current=request.method==='POST'?{focusedVoice:frozenLane}:true;
        return transport.exchangeOnce(request,signal);
       }
      });
      if(ownsDelivery())reportDelivery(result,true,false,canReport);
     }catch{
      if(!inForeground())return;
      const reason='投递未完成，请检查电脑连接和本地投递记录。';
      if(canReport()){
       setFocusedFeedback(reason);
      }
      if(ownsDelivery())reportDeliveryCue('pending',segment.id,'receiverUnconfirmed',canReport);
      setDeliveryError(reason);
     }
     finally{
      queuedFinals.current--;sendingReceiver.current=false;
      if(store.current===local){setDeliveryBusy(false);syncReceiverDelivery();}
     }
    });
   }))resetPointer();
  };
  void check();
  return true;
 }
 function grant(e:GestureResponderEvent){
  const touches=e.nativeEvent.touches;
  if(touches.length===1)beginPointer(touches[0].pageX,touches[0].pageY,touches[0].identifier);
 }
 function beginPointer(x:number,y:number,identifier?:number){
  if(!canStartVoice())return false;
  clearGesture();
  if(needsOfflineSetup){
   setupOffline();
   blockedVoicePress.current=true;return true;
  }
  // A blocked press may explore the board, but it can never arm the mic on recovery.
  const computerFailure=doc&&receiverBlock;
  const reason=computerFailure||(controlled?'':unavailable);
  if(!reason&&!startVoice())return false;
  const failureReported=!!computerFailure||!!reason&&reason===asrSetupReason;
  if(computerFailure)rejectReceiverCapture(computerFailure);
  else if(failureReported)rejectAsrCapture(reason);
  const bottom=isBrowser&&window.visualViewport?window.visualViewport.offsetTop+window.visualViewport.height:windowHeight;
  const downFar=downThreshold(bottom-safeInsets.bottom-y);
  setPracticeAudioBlock(undefined);
  const boundary=createGestureBoundaryFeedback(()=>prepareGesture(Boolean(reason),reason?setPracticeAudioBlock:undefined));
  pointer.current={x,y,identifier,downFar,format:'plain',unavailable:reason,failureReported,dragged:false,boundary};return true;
 }
 function movePointer(pageX:number,pageY:number){
  const p=pointer.current;if(!p)return;
  const x=pageX-p.x,y=pageY-p.y;
  if(pendingVoiceStart.current){p.format=classify(x,y,p.format,p.downFar);setCandidate(p.format);setMotion({x,y});return;}
  if(p.unavailable&&!p.dragged){
   if(Math.hypot(x,y)<TAP_SLOP)return;
   p.dragged=true;
   setVoiceHold('practice');
  }
  const f=classify(x,y,p.format,p.downFar);
  cueFormat(f,p);
  if(!p.unavailable)controller.current?.setFormat?.(f);
  p.format=f;
  setCandidate(f);setMotion({x,y});
 }
 function releasePointer(pageX:number,pageY:number){
  if(blockedVoicePress.current){blockedVoicePress.current=false;return;}
  const p=pointer.current;if(!p)return;
  const x=pageX-p.x,y=pageY-p.y;
  const f=classify(x,y,p.format,p.downFar);
  const wasChecking=!!pendingVoiceStart.current;
  resetPointer(Boolean(p.unavailable&&p.dragged));
  if(wasChecking)return;
  if(!p.unavailable)void controller.current?.finish(f);
  else if(!p.dragged&&!p.failureReported){
   if(canFixSetup&&Math.hypot(x,y)<TAP_SLOP)openSheet('settings','voicePane');
   else cueUnavailable(p.unavailable);
  }
 }
 function accessibleActivate(){
  if(pointer.current)return;
  if(pendingVoiceStart.current){resetPointer();return}
  if(controller.current?.busy){if(view.phase==='recording'||view.phase==='starting'){resetPointer();void controller.current.finish('plain')}return}
  if(needsOfflineSetup){setupOffline();return}
  if(canStartVoice()&&canFixSetup&&!asrSetupReason){openSheet('settings','voicePane');return}
  startVoice();
 }
 function cancelFocusedSwipe(){
  if(!shortcutPointer.current)return;
  shortcutPointer.current=null;setShortcutCandidate(null);
 }
 function canRestartDictation(){
  return view.phase!=='failed'||view.message===NO_SPEECH||view.message==='识别未完成，请重说';
 }
 function canTapToRecord(){
  if(auto)return !unavailable&&!receiverBlock&&!controlled;
  return !!(receiverSelected&&(voiceReceiverHealth?.directFocusedInput||panelDraftMode)&&!unavailable&&!receiverBlock&&
   !receiverCaptureFailure&&!controlled&&!waitingForReceipt&&canRestartDictation());
 }
 function beginFocusedSwipe(x:number,y:number,identifier?:number){
  const lane=receiver.binding;
  if((!lane&&!auto)||shortcutPointer.current||!canUseFocusedShortcut()||!(showFocusedUndo||showFocusedNewline||canTapToRecord()))return false;
  shortcutPointer.current={x,y,lane,identifier,reauthorize:receiver.health?.status==='reauthorize',
   tapUntil:canTapToRecord()?performance.now()+300:0};return true;
 }
 function focusedSwipeStillValid(origin:FocusedSwipe){
  if(auto)return canUseFocusedShortcut()&&canTapToRecord()&&(origin.lane?sameReceiverLane(origin.lane,receiver.binding):!receiver.binding);
  return !!origin.lane&&canUseFocusedShortcut()&&(showFocusedUndo||showFocusedNewline||canTapToRecord())&&sameReceiverLane(origin.lane,receiver.binding)&&
   settingsRef.current.localInputPairingEpoch!==origin.lane.pairingEpoch&&
   (origin.reauthorize||receiver.health?.status!=='reauthorize');
 }
 function focusedSwipeAt(origin:FocusedSwipe,x:number,y:number){
  const action=focusedSwipeAction(x-origin.x,y-origin.y);
  return (action==='undo'&&showFocusedUndo)||(action==='newline'&&showFocusedNewline)?action:null;
 }
 function moveFocusedSwipe(x:number,y:number){
  const origin=shortcutPointer.current;
  if(!origin)return;
  if(!focusedSwipeStillValid(origin)){cancelFocusedSwipe();return;}
  // A drag that returns to its origin must never turn into a microphone tap.
  if(Math.hypot(x-origin.x,y-origin.y)>=TAP_SLOP)origin.tapUntil=0;
  setShortcutCandidate(focusedSwipeAt(origin,x,y));
 }
 function releaseFocusedSwipe(x:number,y:number){
  const origin=shortcutPointer.current;
  cancelFocusedSwipe();
  if(!origin||!focusedSwipeStillValid(origin))return;
  const action=focusedSwipeAt(origin,x,y);
  if(action)void runFocusedShortcut(action);
  else if(performance.now()<origin.tapUntil&&Math.hypot(x-origin.x,y-origin.y)<TAP_SLOP&&canTapToRecord())startVoice();
 }
 useLayoutEffect(()=>{
  const origin=shortcutPointer.current;
  if(origin&&!focusedSwipeStillValid(origin))cancelFocusedSwipe();
 });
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
 const voiceRef=useWebPointer({start:beginPointer,move:movePointer,release:releasePointer,cancel:cancelPointer,activate:accessibleActivate},'grab');
 const shortcutSwipeRef=useWebPointer({start:beginFocusedSwipe,move:moveFocusedSwipe,release:releaseFocusedSwipe,cancel:cancelFocusedSwipe},'grab');
 const bindVoicePane=React.useCallback((node:ButtonNode|null)=>{
  voicePane.current=node;
  voiceRef?.(node);
 },[voiceRef]);
 const nativeSplit=isBrowser?{}:{onStartShouldSetResponder:()=>!busy&&!editing,
  onResponderGrant:(e:GestureResponderEvent)=>{if(e.nativeEvent.touches.length===1)startSplit(e.nativeEvent.pageX,e.nativeEvent.pageY)},
  onResponderMove:(e:GestureResponderEvent)=>{
   if(e.nativeEvent.touches.length!==1){cancelSplit();return}moveSplit(e.nativeEvent.pageX,e.nativeEvent.pageY);
  },
  onResponderRelease:(e:GestureResponderEvent)=>releaseSplit(e.nativeEvent.pageX,e.nativeEvent.pageY),onResponderTerminate:cancelSplit};
 const nativeVoice=isBrowser?{}:{onStartShouldSetResponder:()=>canStartVoice(),
  onResponderGrant:grant,onResponderMove:(e:GestureResponderEvent)=>{
   const touches=e.nativeEvent.touches;
   if(touches.length!==1){cancelPointer();return;}
   if(!pointer.current)return;
   if(touches[0].identifier!==pointer.current.identifier){cancelPointer();return;}
   movePointer(touches[0].pageX,touches[0].pageY);
  },onResponderRelease:(e:GestureResponderEvent)=>{
   const {touches,changedTouches}=e.nativeEvent;
   if(blockedVoicePress.current){resetPointer();return;}
   if(!pointer.current)return;
   const released=changedTouches[0];
   if(touches.length||changedTouches.length!==1||released.identifier!==pointer.current.identifier){cancelPointer();return;}
   releasePointer(released.pageX,released.pageY);
  },
  onResponderTerminationRequest:()=>true,onResponderTerminate:cancelPointer,
  onTouchStart:(e:GestureResponderEvent)=>{if(e.nativeEvent.touches.length>1&&pointer.current)cancelPointer()}};
 const nativeShortcutSwipe=isBrowser?{}:{onStartShouldSetResponder:()=>canUseFocusedShortcut(),
  onTouchStart:(e:GestureResponderEvent)=>{if(e.nativeEvent.touches.length>1)cancelFocusedSwipe()},
  onResponderGrant:(e:GestureResponderEvent)=>{
   const {touches}=e.nativeEvent;
   if(touches.length===1)beginFocusedSwipe(touches[0].pageX,touches[0].pageY,touches[0].identifier);
  },onResponderMove:(e:GestureResponderEvent)=>{
   const {touches}=e.nativeEvent;
   if(touches.length!==1||touches[0].identifier!==shortcutPointer.current?.identifier){cancelFocusedSwipe();return;}
   moveFocusedSwipe(touches[0].pageX,touches[0].pageY);
  },onResponderRelease:(e:GestureResponderEvent)=>{
   const {touches,changedTouches}=e.nativeEvent;
   const released=changedTouches.length===1&&changedTouches[0];
   if(touches.length||!released||released.identifier!==shortcutPointer.current?.identifier){cancelFocusedSwipe();return;}
   releaseFocusedSwipe(released.pageX,released.pageY);
  },onResponderTerminationRequest:()=>true,onResponderTerminate:cancelFocusedSwipe,onTouchCancel:cancelFocusedSwipe};
 const practice=voiceHold==='practice';
 const draftOpenFailed=!doc&&!!error;
 const practiceReason=practice&&!draftOpenFailed?pointer.current?.unavailable:undefined;
 const setupVisible=needsOfflineSetup&&!busy&&!practice&&!editing;
 const setupAction=offerOffline?'仅在本机使用':modelState==='failed'?'重试':
  permissionRequest==='requesting'||modelState!=='ready'?undefined:permissionRequest==='denied'?'打开系统设置':'授权麦克风';
 const setupCaption=offerOffline?(choiceFailed?'设置保存失败':'普通话离线识别，文字保存在本地文稿'):
  offlineStatus|| (permissionRequest==='denied'?'请在系统设置允许麦克风后重试':setupReason);
 const offlineAction=setupVisible?setupAction:undefined;
 const deliveryFeedback=draftDeliveryFeedback||(receiverSelected?focusedFeedback:undefined);
 // A proved panel write belongs to the current caption, never a second line above it.
 const panelWritten=deliveryFeedback===PANEL_WRITTEN;
 const deliveryCaption=panelWritten?undefined:deliveryFeedback;
 // A restored destination has no failed press to supply a recovery message.
 const restoredBlock=!auto&&(pairingProblem||(receiverSelected&&(voiceReceiverHealth?.status==='offline'||(panelDraftMode&&voiceReceiverHealth?.problem))));
 const recoveryReason=receiverCaptureFailure||(!deliveryCaption&&restoredBlock&&
  !receiver.bindingLoading&&view.phase==='idle'?receiverBlock:undefined);
 const recoveryAction=!setupVisible&&!busy&&!practice&&recoveryReason?(recoveryReason===PAIR_COMPUTER?'配对电脑':'检查电脑'):undefined;
 const recoveryRailTop=recoveryAction?Math.max(52,Math.ceil(transcriptHeight)+8):undefined;
 const captionBoardTop=Math.max(50,Math.ceil(transcriptHeight)+8);
 const boardMaxWidth=Math.max(0,Math.min(480,voiceSize.width-16));
 const boardSizeAt=(top:number)=>Math.max(64,Math.min(420,voiceSize.width,voiceSize.height-top-30));
 const boardWidthAt=(size:number)=>Math.min(Math.max(size,200),boardMaxWidth);
 const defaultBoardWidth=boardWidthAt(boardSizeAt(captionBoardTop));
 const boardTop=full&&recoveryRailTop&&settings.devicesExpanded&&deviceRailLayout&&
  (voiceSize.width-defaultBoardWidth)/2<deviceRailLayout.width
  ?Math.max(captionBoardTop,recoveryRailTop+Math.ceil(deviceRailLayout.height)+4):captionBoardTop;
 const boardSize=boardSizeAt(boardTop);
 const boardWidth=boardWidthAt(boardSize);
 const waitingFinalAction=!busy&&!practice&&!recoveryAction&&recognizingCount>0&&view.phase==='idle'&&view.message==='正在识别，可继续录音';
 const asrUnreachable=asrCaptureFailure===ASR_UNREACHABLE||asrCaptureFailure===XFYUN_DIRECT_UNREACHABLE||
  (!!directIat&&SERVICE_FAILURES.includes(asrCaptureFailure));
 const showSetup=!setupVisible&&!busy&&!practice&&!receiverBlock&&!recoveryAction&&!waitingFinalAction&&!!doc&&!controlled&&!pending.length&&(!!setupReason||!!serviceFailure||asrUnreachable);
 const checkingTarget=voiceHold==='checking';
 const handsFreeActive=!pointer.current&&(checkingStart||voiceHold==='record'&&(view.phase==='starting'||view.phase==='recording'));
 const candidateLabel=candidate==='cancel'?t(practice?'无录音可取消':'取消本段'):formatLabel(locale,candidate);
 const tierLabel=candidate==='cancel'?'':t(candidate==='plain'?'默认档':FAR.has(candidate)?'远档':'近档');
 const releaseLabel=t(checkingStart?'未开始录音':practice?'松手归中':candidate==='cancel'?'松手取消':view.phase==='starting'?'等待麦克风':handsFreeActive?'录音中':'松手完成');
 const candidateText=[candidateLabel,tierLabel,releaseLabel].filter(Boolean).join(' · ');
 const hasWideVoiceAction=!!offlineAction||handsFreeActive||waitingFinalAction;
 const transcriptActionStyle=hasWideVoiceAction?{
  paddingRight:Math.max(voiceActionSize.width,VOICE_ACTION_MIN_WIDTH)+6,
  minHeight:Math.max(44,voiceActionSize.height),
 }:showSetup||recoveryAction?s.transcriptWithIcon:undefined;
 const showFinalCancel=busy&&view.phase==='finalizing'&&!['取消中…','正在保存录音…'].includes(view.message);
 const idleCaption=offline?'按住说普通话，边说边看本机字幕':'按住说话，拖动选格式';
 const tapLocalVoice=(offline||!!directIat)&&localSelected&&!controlled&&!unavailable&&!busy&&!editing&&!sheet&&!confirmation&&
  !waitingFinalAction&&!recognizingCount&&!showSetup&&!recoveryAction&&!deliveryCaption&&!asrCaptureFailure&&
  canRestartDictation();
 const idleVoice=offline&&tapLocalVoice?t('本机普通话')+' · '+t('轻点这里录音，或按住麦克风说话'):!offline&&directIat?t(XFYUN_DIRECT_LABEL)+' · '+t(tapLocalVoice?'轻点这里录音，或按住麦克风说话':idleCaption):!offline&&lanIat&&settings.endpoint===lanIat.endpoint?t(lanIat.label)+' · '+t(idleCaption):t(idleCaption);
 const focusedCaption=!busy&&!practice&&deliveryCaption?t(deliveryCaption):'';
 const shortcutMessage=shortcutCandidate?(shortcutCandidate==='undo'?'松手撤销上一句':'松手换行'):shortcutFeedback;
 const shortcutCaption=receiverSelected&&!busy&&!practice&&shortcutMessage?t(shortcutMessage):'';
 const staleRecoveryMessage=recordings!==null&&!busy&&(view.phase==='finalizing'
  ||(view.message==='正在识别，可继续录音'&&!recognizingCount));
 const showBackgroundRecognition=!busy&&recognizingCount>0&&(view.phase==='idle'||view.phase==='committed');
 const voiceCaption=showBackgroundRecognition?t('正在识别，可继续录音')
  :staleRecoveryMessage?idleVoice:view.text||(view.message?t(view.message):idleVoice);
 const discardedPending=view.phase==='cancelled'&&view.message==='未确认段已放弃';
 const asrBlockedCaption=!receiverBlock&&!controlled&&!practice&&asrCaptureFailure&&(asrCaptureFailure===unavailable||asrUnreachable)
  ?t('未开始录音')+' · '+t(asrCaptureFailure):'';
 const showPanelProof=panelWritten&&!busy&&!practice&&!checkingStart&&!setupVisible&&!recoveryAction&&!asrBlockedCaption&&!showBackgroundRecognition;
 const caption=view.phase==='recording'&&!practice&&!checkingStart?voiceCaption:
  showPanelProof?(unavailable?t(unavailable):view.phase==='committed'&&view.text?view.text:idleVoice):
  setupVisible?t(setupCaption):draftOpenFailed&&!practice?t('未开始录音'):checkingStart?t(checkingTarget?auto&&!locked?'正在判断方向…':CHECKING_FOCUSED_TARGET:CHECKING_ASR):recoveryAction&&recoveryReason?t(recoveryReason):focusedCaption||(receiverBlock===CHECKING_COMPUTER?t(CHECKING_COMPUTER):practice?t('手势练习 · 未录音'):
  asrBlockedCaption||(view.phase==='failed'?t(view.message):!busy&&unavailable&&!receiverBlock&&!controlled&&!discardedPending?t(unavailable):voiceCaption));
 const deliverySoundNote=deliveryAudioBlock&&(showPanelProof||focusedCaption&&caption===focusedCaption)?
  ' · '+t(deliveryAudioBlock==='computer'?'未确认电脑提示音，请检查接收器和音量。':deliveryAudioBlock==='unavailable'?'提示音播放失败。可到偏好设置试听。':feedbackAudioHint[deliveryAudioBlock]):'';
 const captionLabel=showPanelProof?caption+' · '+t(PANEL_WRITTEN)+deliverySoundNote:practiceReason?caption+' · '+t(practiceReason)
  :view.phase==='recording'&&view.text?t('录音中')+' '+view.text:recordings!==null?caption+deliverySoundNote:undefined;
 const showTranscript=!!view.text&&caption===view.text;
 const androidVoice=Platform.OS==='android';
 const captionProps:React.ComponentProps<typeof Text>={
  testID:shortcutCaption?undefined:'voice-transcript-caption',accessibilityLiveRegion:shortcutCaption?'none':'polite',
  role:showPanelProof||recoveryAction||focusedCaption||asrBlockedCaption||view.phase==='failed'?'status':undefined,
  accessibilityLanguage:view.text&&!practice&&!focusedCaption&&!recoveryAction&&!asrBlockedCaption?undefined:language,
  // Android can keep a prior content description when the label is removed.
  accessibilityLabel:captionLabel??(androidVoice?caption+deliverySoundNote:undefined),
 };
 const voicePaneLabel=t('语音操作区');
 // Android clears the button's content description when its accessibilityValue is removed.
 const gestureActive=voiceHold==='record'||practice||checkingStart&&(motion.x!==0||motion.y!==0);
 const voicePaneAccessibilityLabel=androidVoice&&voiceHold?voicePaneLabel+', '+(checkingStart?caption:candidateText):voicePaneLabel;
 const waitingForReceipt=!!delivery.entry&&awaitsReceiverReceipt(delivery.entry);
 const shortcutSurfaceEnabled=canUseFocusedShortcut()&&(showFocusedNewline||showFocusedUndo||canTapToRecord());
 const shortcutActions=[
  ...(showFocusedNewline?[{name:'newline' as const,label:t('换行')}]:[]),
  ...(showFocusedUndo?[{name:'undo' as const,label:t('撤销上一句')}]:[]),
 ];
 const transcriptBody=<>
  {/* Measure the original status so wrapped shortcut feedback cannot move the recording board. */}
  <View onLayout={e=>setTranscriptHeight(e.nativeEvent.layout.height)} pointerEvents={shortcutCaption?'none':'auto'}
   style={[s.transcript,busy&&s.transcriptActive,showPanelProof&&s.transcriptApplied,transcriptActionStyle,!!shortcutCaption&&s.concealedStatus]}
     aria-hidden={shortcutCaption?true:undefined} accessibilityElementsHidden={!!shortcutCaption}
   importantForAccessibility={shortcutCaption?'no-hide-descendants':'auto'}>
   {busy&&<View style={[s.dot,{backgroundColor:view.phase==='recording'?'#138269':'#a36c24'}]}/>}
   <View style={s.transcriptCopy}>
    {showTranscript?<TranscriptText {...captionProps} text={caption.trimEnd()+deliverySoundNote}/>:
     <Text {...captionProps} style={s.transcriptText}>{caption+deliverySoundNote}</Text>}
    {panelDraftMode&&!!focusedCaption&&view.phase==='committed'&&!!view.text&&
     <TranscriptText testID="voice-panel-transcript" text={view.text}/>}
    {recoveryAction&&receiver.feedbackHint&&<Text accessibilityLiveRegion="polite" style={s.practiceHint}>{t(receiver.feedbackHint)}</Text>}
    {!!practiceReason&&<Text accessibilityLanguage={language} style={s.practiceHint}>{t(practiceReason)}</Text>}
    {practice&&settings.voiceSound&&practiceAudioBlock&&<Text accessibilityLanguage={language}
     accessibilityLiveRegion="polite" style={s.practiceHint}>{t(feedbackAudioHint[practiceAudioBlock])}</Text>}
   </View>
  </View>
  {!!shortcutCaption&&<View pointerEvents="none" style={[s.transcript,s.shortcutStatus,transcriptActionStyle,{minHeight:Math.max(42,transcriptHeight)}]}>
   <Text testID="voice-transcript-caption" accessibilityLanguage={language} numberOfLines={2} style={[s.transcriptCopy,s.transcriptText]}
    accessibilityLiveRegion={shortcutCandidate?'none':'polite'} role={shortcutCandidate?undefined:'status'}>{shortcutCaption}</Text>
  </View>}
 </>;
 const voiceTranscript=tapLocalVoice?<Pressable testID="voice-transcript" accessibilityRole="button" accessibilityLanguage={language}
  accessibilityHint={t('轻点这里录音，或按住麦克风说话')} style={s.transcriptSurface}
  onPress={()=>{
   const current=settingsRef.current;
   if((offline?current.offlineMandarin===true:!current.offlineMandarin&&current.xfyunDirect?.authorized)&&
      isLocalInputSelected(liveReceiver.current,current))startVoice();
  }}>{transcriptBody}</Pressable>:<View ref={shortcutSurfaceEnabled?shortcutSwipeRef:undefined} testID="voice-transcript"
  pointerEvents={shortcutSurfaceEnabled?'auto':'none'} style={s.transcriptSurface} {...(shortcutSurfaceEnabled?nativeShortcutSwipe:{})}>
  {transcriptBody}
 </View>;
 const presentation=confirmation?'dialog':sheet==='more'||deliveryVisible?'menu':sheet==='settings'?'drawer':'sheet';
 const reviewRow=reviewRows?.find(row=>row.id===reviewId);
 const sheetTitle=t(confirmation?.title??(presentation==='menu'?'更多操作':sheet==='devices'?'电脑连接':sheet==='confirm'?'恢复语音段':sheet==='segments'?'语音段':'设置'));
 const discoveryTitle=t('发现的电脑');
 const receiverReauthorize=receiver.health?.status==='reauthorize';
 const lookupEntry=delivery.entry;
 const lookupOriginal=manual.multi&&lookupEntry&&receiverDeliveryActions(delivery).includes('query');
 const lookupDevice=lookupOriginal?manual.computers.find(c=>matchesReceiverLane(lookupEntry,c.binding)):undefined;
 const lookupLane=lookupOriginal?lookupDevice?.binding??null:receiver.binding;
 const lookupRevoked=lookupDevice?lookupDevice.health?.status==='reauthorize':receiverReauthorize;
 const sendBlock=receiverSendBlock(delivery.entry?.target??delivery.segment?.target,receiver.health?.target,
  receiver.health?.status==='online'&&!!receiver.health.receiveReady&&!!receiver.health.applyReady,
  receiver.checking,receiver.target?.reason,!isBrowser&&!receiver.health?.openDeskInvocation);
 const currentPanel=receiver.health?.target;
 const obsoletePending=receiver.health?.status==='online'&&receiver.health.applyReady&&receiver.health.receiveReady&&
  isObsoletePendingPanelSegment(delivery.entry,currentPanel)&&matchesReceiverLane(delivery.entry,receiver.binding)?delivery.entry:null;
 function cancelObsoleteDelivery(){
  const local=store.current,lane=receiver.binding;
  if(!local||!lane||!currentPanel||!obsoletePending||sendingReceiver.current||queuedFinals.current||receiver.working||receiverControlsLocked)return;
  try{
   const saved=local.receiver();
   if(!saved.cancelObsoletePanelSegment(obsoletePending.wire.deliveryId,lane,currentPanel)){
    notify('当前语音段已变化，请重新核对。');
   }else{
    setDeliveryError(undefined);setFocusedFeedback(undefined);setSheet(null);
    notify('已取消待发投递，原文仍在本地文稿。');
   }
  }catch{notify('无法更新本机的待发文稿。');}
  syncReceiverDelivery();
 }
 const directMode=receiver.health?.directFocusedInput===true;
 // An upgraded phone may already have an authenticated destination and no
 // pointing profile. Display that destination without enrolling it for trials.
 const choiceDevices=receiverVisible&&!auto&&receiverSelected&&manual.health?.status==='online'
  ?devices.map(device=>{
    if(!sameReceiverLane(device.lane,manual.binding))return device;
    if(authenticatedPanelKey(manual))return {...device,mode:'panel' as const};
    if(directMode&&manual.health?.focusedInputCaptureV1)return {...device,mode:'focused' as const};
    return device;
   }):devices;
 const canSendDraft=!!(receiver.binding&&!receiverReauthorize&&(directMode||receiver.health?.openDeskInvocation||((isBrowser||receiver.health?.panelDraftV1)&&receiver.health?.target))&&!receiverPreview&&(editing?edit:doc?.body)?.trim());
 const hasPendingDelivery=!!(receiverPreview||deliveryError||waitingForReceipt||delivery.entry?.receipt?.state==='NOT_APPLIED');
 const testDraft=doc?.id==='local-test-draft';
 const switchBlocked=!doc||!editing||edit!==doc.body||busy||!!pending.length||!!trialPending.length||!!recognizingCount||
  hasPendingDelivery||deliveryBusy||receiverControlsLocked||receiver.working||!!sheet;
 function switchDraft(){
  const local=store.current;
  if(!local||!doc||switchBlocked||controller.current?.busy||pendingVoiceStart.current||sendingReceiver.current||queuedFinals.current)return;
  try{
   const next=local.switchDraft(doc);
   voiceInteraction.current++;
   followDraftEnd.current=true;
   setDoc(next);setEdit('');setEditing(false);setView(EMPTY);
   setFocusedFeedback(undefined);setDraftDeliveryFeedback(undefined);setShortcutFeedback(undefined);
   refresh();
  }catch{notify('文稿未切换，请先处理未完成的操作。')}
 }
 const canUseMenuShortcuts=canUseFocusedShortcut(true);
 function openDelivery(){
  if(editing&&!saveEdit())return;
  if(receiverPreview)setDeliveryError(undefined);
  setSheet('delivery');
 }
 const menuComputerActions:{name:string;label:string;onPress:()=>void}[]=canUseMenuShortcuts
  ?shortcutActions.map(({name,label})=>({name,label,onPress:()=>void runFocusedShortcut(name,true)})):[];
 const canViewPendingDelivery=!busy&&!deliveryBusy&&(directMode?waitingForReceipt||canRecoverDeliveryText(delivery.entry):hasPendingDelivery);
 if(canViewPendingDelivery)menuComputerActions.push({name:'delivery',label:t('查看投递'),onPress:openDelivery});
 const canSendFromMenu=canSendDraft&&!waitingForReceipt&&!busy&&!deliveryBusy&&!receiver.working&&!receiverControlsLocked;
 return <SafeAreaView style={[s.safe,webFrame,isBrowser&&s.webShadow]} edges={['top','bottom','left','right']}
  onTouchStart={isBrowser?undefined:(e:GestureResponderEvent)=>{if(e.nativeEvent.touches.length>1)cancelFocusedSwipe()}}>
  <DraftToolbar t={t} language={language} full={full} editing={editing} busy={busy} menuOpen={presentation==='menu'} devicesExpanded={settings.devicesExpanded} canToggleDevices={!!doc}
   onLayout={e=>setToolbarHeight(e.nativeEvent.layout.height)} editButtonRef={editButton}
   settingsOpen={sheet==='settings'} settingsButtonRef={settingsButton} onSettings={()=>openSheet('settings','settingsButton')}
   onRevoke={handsFreeActive&&view.phase==='recording'&&!offline&&activeAsrSettings.authorized&&!controlled?revokeDuringCapture:undefined}
   canEdit={!!doc&&pending.length===0&&trialPending.length===0} canCopy={!!doc} onEdit={toggleEdit} onCopy={copyDraft}
   pointing={auto} receiverName={receiverSelected?devices.find(d=>sameReceiverLane(d.lane,receiver.binding))?.alias||receiver.target?.name:undefined}
   receiverMode={!receiverSelected||!receiver.binding?undefined:receiver.health?.status==='offline'?'offline':panelDraftMode?'panel':'focused'}
   choosingInput={offerOffline&&!localSelected}
   inputStatus={!auto&&!localSelected&&!controlled?(receiver.bindingLoading?CHECKING_COMPUTER:receiverSelected?(receiverBlock?'电脑待检查':undefined):receiver.target||pairingProblem?'电脑待检查':'电脑未配对'):undefined}
   testDraft={testDraft} trialStatus={trialStatus} segmentsButtonRef={segmentsButton} onSegments={openSegments}
   onFull={toggleFull} moreButtonRef={moreButton} onMore={()=>{sheetOrigin.current='more';setSheet('more')}} devicesButtonRef={devicesToggle} onToggleDevices={toggleDevices}/>
  {error?<View style={s.storageAlert}>
   <Text accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityLanguage={language} style={[s.error,{flex:1}]}>{t(error)}</Text>
   {!doc&&<Pressable accessibilityRole="button" accessibilityLanguage={language} style={s.voiceAction} onPress={()=>{setError('');setStoreAttempt(attempt=>attempt+1)}}><Text style={s.link}>{t('重试')}</Text></Pressable>}
  </View>:null}
  <View style={s.work} onLayout={e=>setWorkHeight(e.nativeEvent.layout.height)}>
   {!full&&<>
    <View testID="draft-pane" style={[s.draft,{height:available?draftHeight:'40%'}]}>
    {editing?<><TextInput testID="draft-content" accessibilityLabel={t("Markdown 源文")} multiline value={edit} onChangeText={setEdit} style={s.editor} textAlignVertical="top" maxLength={1000000}/>
     <View style={{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap'}}>
     {Platform.OS==='android'&&<Pressable testID="switch-draft" accessibilityRole="button" accessibilityLanguage={language}
      disabled={switchBlocked} accessibilityState={{disabled:switchBlocked}} style={[s.voiceAction,s.clearDraft,switchBlocked&&s.disabled]}
      onPress={switchDraft}><Text style={s.link}>{t(testDraft?'返回日用文稿':'切换到测试文稿')}</Text></Pressable>}
     <Pressable ref={clearButton} accessibilityRole="button" accessibilityLanguage={language} disabled={busy||trialPending.length>0}
      style={[s.voiceAction,s.clearDraft]} onPress={clear}><Text style={s.cancelText}>{t('清空文稿')}</Text></Pressable>
     </View>
    </>:<ScrollView ref={draftScroll} testID="draft-content" style={s.editor} contentContainerStyle={{paddingBottom:12}}
     onScroll={({nativeEvent:{contentOffset,layoutMeasurement,contentSize}})=>{
      followDraftEnd.current=contentOffset.y+layoutMeasurement.height>=contentSize.height-SPLIT_HIT_HEIGHT;
     }} scrollEventThrottle={32}>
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
    {pendingFinal&&<Pressable ref={recoveryButton} accessibilityRole="button" style={s.voiceAction} onPress={()=>{sheetOrigin.current='recovery';setSheet('confirm')}}><Text style={s.link}>{t('恢复语音段')}</Text></Pressable>}
    {head.review_text&&<Pressable accessibilityRole="button" style={s.voiceAction} onPress={()=>void copy(head.review_text!)}><Text style={s.link}>{t('复制')}</Text></Pressable>}
    <Pressable accessibilityRole="button" style={s.voiceAction} onPress={()=>discard(head)}><Text style={s.cancelText}>{t('放弃')}</Text></Pressable>
   </View>}
   <View style={s.voice}>
   {androidVoice&&voiceTranscript}
   <View ref={bindVoicePane} testID="voice-pane" style={s.voice} onLayout={e=>setVoiceSize(e.nativeEvent.layout)}
    accessible accessibilityRole="button" accessibilityLanguage={language}
    accessibilityLabel={voicePaneAccessibilityLabel}
    accessibilityHint={t(offlineAction??(canFixSetup&&!asrSetupReason?'打开语音设置':'按住说话并滑动选择 Markdown 格式，向上取消'))}
    accessibilityValue={!androidVoice&&voiceHold?{text:checkingStart?caption:candidateText}:undefined} tabIndex={0}
    accessibilityActions={[{name:'activate',label:t('开始或结束语音输入')},...(!isBrowser&&shortcutSurfaceEnabled?shortcutActions:[])]}
    onAccessibilityAction={e=>{
     const name=e.nativeEvent.actionName;
     if(name==='activate')accessibleActivate();
     else if(name==='newline'||name==='undo')void runFocusedShortcut(name);
    }} onAccessibilityTap={Platform.OS==='ios'?accessibleActivate:undefined} {...nativeVoice}>
    {!androidVoice&&voiceTranscript}
   <View pointerEvents="none" style={[s.boardArea,{paddingTop:boardTop}]}>{voiceSize.width>0&&<Board locale={locale} downFar={pointer.current?.downFar??100} size={boardSize} width={boardWidth} maxWidth={boardMaxWidth} dx={motion.x} dy={motion.y} candidate={candidate} guide={settings.guide} active={gestureActive} practice={practice} canUndo={shortcutSurfaceEnabled&&showFocusedUndo} rings={rings}/>}</View>
    <View pointerEvents="none" style={s.feedback}>
     {gestureActive?<View testID="gesture-candidate" pointerEvents="none" style={[s.candidate,candidate==='cancel'&&!practice&&s.cancelKnob]}>
      <Text accessibilityLiveRegion="polite" accessibilityLanguage={language} accessibilityLabel={candidateText} style={s.candidateText}>
       {candidateLabel}{tierLabel&&<Text style={s.candidateTier}>{'  '+tierLabel}</Text>}
       <Text style={[s.candidateAction,candidate==='cancel'&&!practice&&s.candidateCancelAction]}>{'  '+releaseLabel}</Text>
      </Text>
     </View>:!focusedCaption&&!shortcutCaption&&!asrBlockedCaption&&!recoveryAction&&view.phase!=='failed'&&view.phase!=='finalizing'&&view.text&&view.message&&view.message!=='正在向电脑发送…'?<Text numberOfLines={1} style={s.result}>{t(view.message)}</Text>:null}
    </View>
   </View>
   {showSetup&&<Pressable ref={voiceSettingsButton} testID="voice-settings" accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('打开语音设置')}
    style={({pressed})=>[s.icon,s.voiceIcon,pressed&&s.iconPressed]} onPress={()=>openSheet('settings','voiceSettings')}><Text accessible={false} style={s.iconText}>{'⚙︎'}</Text></Pressable>}
   {recoveryAction&&<Pressable ref={voiceComputerButton} testID="voice-computer-action" accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t(recoveryAction)}
    style={({pressed})=>[s.icon,s.voiceIcon,pressed&&s.iconPressed]} onPress={()=>openSheet('devices','voiceComputerButton')}>
    <View pointerEvents="none" style={s.voiceComputerGlyph}>
     <Image accessible={false} style={s.voiceComputerIcon} source={require('../assets/toolbar/computer.png')}/>
     {recoveryAction==='配对电脑'&&<Image accessible={false} style={s.voiceComputerPlus} source={require('../assets/toolbar/add-device.png')}/>}
    </View>
   </Pressable>}
   {offlineAction&&<Pressable testID="offline-setup" accessibilityRole="button" accessibilityLanguage={language}
    style={[s.voiceAction,s.voiceSetup]} onLayout={e=>setVoiceActionSize(e.nativeEvent.layout)} onPress={setupOffline}>
    <Text style={[s.link,s.voiceActionLabel]}>{t(offlineAction)}</Text></Pressable>}
   {handsFreeActive&&<Pressable testID="hands-free" accessibilityRole="button" accessibilityLanguage={language} style={[s.voiceAction,s.voiceSetup]}
    onLayout={e=>setVoiceActionSize(e.nativeEvent.layout)} onPress={checkingStart||view.phase==='starting'?cancelSegment:accessibleActivate}><Text style={[s.link,s.voiceActionLabel]}>{t(checkingStart||view.phase==='starting'?'取消本段':'停止')}</Text></Pressable>}
   {waitingFinalAction&&<Pressable testID="cancel-waiting-final" accessibilityRole="button" accessibilityLanguage={language} style={[s.voiceAction,s.voiceSetup]}
    onLayout={e=>setVoiceActionSize(e.nativeEvent.layout)} onPress={()=>controller.current?.cancelWaiting?.()}><Text style={[s.link,s.voiceActionLabel]}>{t('取消本段')}</Text></Pressable>}
   </View>
   <DeviceRail t={t} language={language} expanded={settings.devicesExpanded} busy={busy} full={full}
    workHeight={full||!available?workHeight:draftHeight+SPLIT_HEIGHT+8}
    minTop={recoveryRailTop}
    onLayout={e=>setDeviceRailLayout(e.nativeEvent.layout)}
    localSelected={localSelected} onLocal={()=>selectInputTarget(false)}
    devices={manual.multi?devices.map(device=>({id:device.key,name:(device.alias||device.name)+
     (devices.filter(d=>(d.alias||d.name)===(device.alias||device.name)).length>1?' · '+device.address:''),
     selected:receiverSelected&&sameReceiverLane(device.lane,receiver.binding),disabled:manual.working,onPress:()=>void chooseComputer(device)})):receiver.target?[{id:receiver.target.deviceId,name:receiver.target.name,selected:receiverSelected,disabled:!receiver.binding,onPress:()=>selectInputTarget(true,true)}]:[]}
    buttonRef={deviceButton} onDevices={()=>openSheet('devices','deviceRail')}/>
   {showFinalCancel&&<View pointerEvents="box-none" style={s.feedback}>
    {view.text?<Text pointerEvents="none" numberOfLines={1} style={s.result}>{t(view.message)}</Text>:null}
    <Pressable accessibilityRole="button" accessibilityLanguage={language} style={s.format} onPress={cancelSegment}><Text style={s.cancelText}>{t('取消本段')}</Text></Pressable>
   </View>}
  </View>
  <AppOverlay visible={focusSheet} presentation={presentation} frameStyle={webFrame}
   title={receiverDiscoveryOpen?discoveryTitle:sheetTitle} dismissLabel={t('关闭')}
   avoidWebKeyboard={receiverVisible}
   onShow={onOverlayShow} onDismiss={onOverlayDismiss} onClose={receiverDiscoveryOpen?()=>closeReceiverDiscovery():closeSheet}
   foreground={receiverDiscoveryOpen&&<OverlayPanel presentation="sheet" showHandle title={discoveryTitle} language={language}
    closeLabel={t('关闭发现结果')} closeRef={discoveryClose} contentRef={discoveryContent} onClose={()=>closeReceiverDiscovery()}>
    <ReceiverDiscoveryResults t={t} discovery={receiver.discovery} target={manual.target} targets={manual.settings?.targets} onRescan={rescanReceivers}
     onManual={receiver.settings?()=>chooseDiscoveredComputer():undefined} onSelect={receiver.settings?chooseDiscoveredComputer:undefined}/>
   </OverlayPanel>}>
   {presentation==='menu'?<DraftToolbarMenu t={t} language={language} toolbarHeight={toolbarHeight} firstItemRef={menuFirstItem}
    onSend={canSendFromMenu?()=>void sendCurrentDraft():undefined} onDevices={()=>openSheet('devices')}
    recovery={deliveryVisible&&<>
      <View style={s.line}>
       <Text accessibilityRole="header" style={s.deliveryTitle}>{t('查看投递')}</Text>
       <Pressable ref={sheetClose} accessibilityRole="button" accessibilityLanguage={language} onPress={closeSheet} style={s.deliveryClose}>
        <Text style={s.link}>{t('关闭')}</Text>
       </Pressable>
      </View>
      {lookupDevice?.target&&<Text style={s.deliveryTitle}>{lookupDevice.target.name} · {lookupDevice.target.address}</Text>}
      <ReceiverDeliveryPanel t={t} language={language} {...delivery} receiver={lookupLane}
        busy={deliveryBusy||receiver.working} controlsLocked={receiverControlsLocked} headingRef={deliveryHeading}
        reauthorize={lookupRevoked} sendBlock={sendBlock} error={obsoletePending?undefined:deliveryError}
        onCancelPending={obsoletePending?cancelObsoleteDelivery:undefined} onAction={deliver}
        onDiscard={discardReceiverPreview} onCopy={payload=>void copy(payload)}/>
    </>}
    computerActions={menuComputerActions} onSettings={()=>openSheet('settings')}/>:
   <OverlayPanel presentation={presentation} title={sheetTitle} language={language} closeLabel={t('关闭')}
    closeRef={sheetClose} contentRef={sheetContent}
    scrollNavigation={Platform.OS==='android'&&receiverVisible&&windowFontScale>=1.6}
    navigation={presentation==='drawer'&&<View testID="settings-navigation"
     onLayout={event=>setSettingsNavigationWidth(event.nativeEvent.layout.width)}
     style={[s.settingsNavigation,compactSettingsNavigation&&s.compactSettingsNavigation]}>
     {([
      ['voice','语音服务'],['devices','电脑连接'],['preferences','偏好设置'],['refinement','文字整理'],
     ] as const).map(([section,label])=>{
      const selected=settingsSection===section;
      return <Pressable key={section} accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t(label)}
       aria-pressed={selected} accessibilityState={isBrowser?undefined:{selected}} onPress={()=>selectSettingsSection(section)}
       style={({pressed})=>[s.settingsItem,compactSettingsNavigation?[s.compactSettingsItem,{width:compactSettingsTabWidth}]:s.wrappedSettingsItem,
        (selected||pressed)&&s.settingsItemSelected]}>
       <Text style={[s.settingsLabel,compactSettingsNavigation&&s.compactSettingsLabel,selected&&s.settingsLabelSelected]}>{t(label)}</Text>
      </Pressable>;
     })}
    </View>}
    onContentSizeChange={sheet==='confirm'&&!confirmation?onRecoveryContentSizeChange:undefined} onClose={closeSheet}>
      {confirmation?<>
       {confirmation.segment!==undefined&&<Text style={s.sectionTitle} accessibilityLanguage={language}>{t('第 {number} 段').replace('{number}',String(confirmation.segment))}</Text>}
       <Text style={s.paragraph}>{t(confirmation.detail)}</Text>
       <View style={s.confirmActions}>
        <Pressable style={s.format} accessibilityRole="button" onPress={closeSheet}><Text style={s.link}>{t('取消')}</Text></Pressable>
        <Pressable testID={confirmation.segment===undefined?undefined:'confirm-discard-recording'} style={[s.format,s.destructive]} accessibilityRole="button"
         onPress={()=>{setConfirmation(null);confirmation.apply()}}><Text style={s.cancelText}>{t(confirmation.label)}</Text></Pressable>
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
       <View style={s.line}><Pressable ref={discardRecoveryButton} accessibilityRole="button" onPress={()=>{if(head)discard(head)}}><Text style={{color:'#a03832'}}>{t("取消本段")}</Text></Pressable><Pressable accessibilityRole="button" onPress={()=>void copy(pendingFinal.text)}><Text style={s.link}>{t("复制待确认文字")}</Text></Pressable></View></>:<Text style={s.help}>{t("暂无可确认终稿")}</Text>}
      </>:sheet==='segments'?<CandidateReview rows={trialRows} locale={locale} t={t} available={trialAvailable} enabled={trialEnabled} warm={trialWarm} fixture={trialFixture} scrollRef={sheetContent}
       onToggle={toggleTrial} working={id=>controller.current?.isRefining?.(id)===true} onCancel={id=>controller.current?.cancelRefinement?.(id)}
       onSubmit={(text,format)=>{
        try{controller.current?.submitTrialFixture?.(text,format);return true}catch{notify('本段未能写入文稿');return false}
       }} onChoose={chooseTrial} onCopy={text=>void copy(text)} restoreId={restorableTrialId} onRestore={id=>{
        try{store.current?.restoreTrial(id);notify('已保存');refresh()}
        catch{notify('文稿已变化，仍可复制原文')}
       }}/>
      :receiverVisible?<>
       <ComputerSettings t={t} native={receiver.settings} bridgeLoading={receiver.bindingLoading||receiver.checking}
        findButton={receiverFindButton} onFind={openReceiverDiscovery}
        destination={!receiverManagementLocked&&!reviewRows?{
         onSettings:sheet==='settings'?selectSettingsSection:undefined,
         recognition:offline?'本机普通话':asrSetupReason||speechProtocol(activeRoute),permission,sounds:settings.voiceSound,
         local:localSelected,pointing:auto,paired:!!manual.binding&&devices.length<2,computer:manual.target?.name,multi:devices.length>=2,
         problem:receiver.bindingLoading?CHECKING_COMPUTER:pairingProblem||receiver.health?.problem,
         mode:panelDraftMode?'panel':directMode?'focused':'review',
         disabled:busy||!doc||receiver.working||receiver.bindingLoading||!!pairingProblem||deliveryBusy,onSelect:selectInputTarget,
        }:undefined}
        choices={manual.multi&&!receiverManagementLocked?{devices:choiceDevices,
         selected:!auto&&receiverSelected&&manual.binding?profileKey(manual.binding):undefined,
         disabled:busy||!doc||manual.working||manual.checking||deliveryBusy,onSelect:chooseComputer}:undefined}
        onRetryBridge={receiver.refreshByUser} deliveryBusy={deliveryBusy} onConfirmationChange={setConfirmingReceiverRevoke}/>
       {manual.multi&&!receiverManagementLocked&&<>
        {sheet==='settings'&&devices.length>0&&<ComputerChoices t={t} compact devices={choiceDevices} single={devices.length===1&&!!manual.binding} selected={!auto&&receiverSelected&&manual.binding?profileKey(manual.binding):undefined}
         sound={settings.voiceSound} disabled={busy||!doc||manual.working||manual.checking||deliveryBusy} onSelect={chooseComputer}
         onCue={(key,cue)=>{if(!saveProfile(key,{cue}))notify('设置保存失败')}}/>}
        {(devices.length>=2||auto)&&<PointingSetup t={t} devices={devices} enabled={auto}
         disabled={busy||!doc||manual.working||manual.checking||deliveryBusy} sample={sampleDirection}
         onSave={(key,range,alias)=>saveProfile(key,{range,alias},true)} onToggle={togglePointing}
         onBeforeListen={()=>cueRequest.current?.abort()}
         onIdentify={async (key,signal)=>{
          const device=devices.find(d=>d.key===key);
          if(!device)throw Error('请检查电脑配对。');
          await checkedComputer(device);
          return computerCue(device,undefined,signal);
         }}/>}
       </>}
       {sheet==='devices'&&!directMode&&!canViewPendingDelivery&&canSendFromMenu&&<Pressable testID="open-receiver-delivery" accessibilityRole="button" accessibilityLanguage={language}
        accessibilityState={{disabled:receiverManagementLocked}} disabled={receiverManagementLocked}
        style={s.voiceAction} onPress={()=>void sendCurrentDraft()}><Text style={s.link}>{t('发送当前文稿')}</Text></Pressable>}
      </>:<>
       {settingsSection==='voice'&&(pendingRecordings.length>0||!!recordingError)&&<PendingRecordings rows={pendingRecordings} locale={locale}
        onRetry={retryRecording} onDiscard={confirmDiscardRecording} error={recordingError}
        discardFocus={pendingDiscardId?{id:pendingDiscardId,ref:pendingDiscardButton}:undefined}/>}
       {settingsSection==='refinement'&&(trialAvailable||trialRows.length>0)&&
        <Pressable accessibilityRole="button" accessibilityLanguage={language} style={s.voiceAction} onPress={openSegments}>
         <Text style={s.link}>{t('语音段')}</Text>
        </Pressable>}
       {settingsSection==='refinement'&&reviewRows!==null?(reviewRow?
        <NativeSegmentReview key={reviewRow.id} row={reviewRow} t={t} language={language} actions={nativeReview}
         scrollRef={sheetContent} pendingWrites={!!doc&&doc.next_seq!==doc.resolved_seq+1}
         refresh={()=>{refresh();readDraftReview(false)}} onSettings={closeDraftReview} onClose={closeDraftReview} onCopy={text=>void copy(text)}/>:<>
         <Pressable accessibilityRole="button" accessibilityLanguage={language} style={s.voiceAction} onPress={closeDraftReview}>
          <Text style={s.link}>{t('返回文字整理')}</Text>
         </Pressable>
         {reviewRows.map(row=><Pressable key={row.id} accessibilityRole="button" accessibilityLanguage={language} style={s.voiceAction}
          onPress={()=>{setReviewId(row.id);sheetContent.current?.scrollTo({y:0,animated:false})}}>
          <Text numberOfLines={2} style={s.link}>{t('第 {number} 段').replace('{number}',String(row.sequence))} · {row.rawText}</Text>
         </Pressable>)}
         {!reviewRows.length&&<Text style={s.help}>{t('暂无可修复的语音文字')}</Text>}
        </>):<VoiceSettings key={settingsSection} section={settingsSection==='devices'?'voice':settingsSection}
       locale={locale} settings={settings} offlineStatus={offline?offlineStatus||'本机离线识别 · 普通话':undefined} store={store.current} canSave={!!doc} storageError={error} automaticRefinement={automaticRefinement}
       saveSettings={patch=>persist({...patch,...(patch.offlineMandarin&&unpaired?{localInputUnpaired:true}:{})})} previewFeedback={previewFeedback} cancelFeedbackPreview={cancelFeedbackPreview} permission={permission}
       microphoneRequest={permissionRequest} requestMicrophone={()=>void grantMicrophone()}
       serviceError={serviceFailure} recoveryServiceIssue={recoveryServiceIssue} showServiceStatus={recordings!==null}
       onConfigureTextModel={()=>selectSettingsSection('refinement',true)} focusModelSettings={focusModelSettings}
       onOpenSegmentReview={segmentReviewAvailable&&!!doc?()=>{
        setFocusModelSettings(false);
        readDraftReview(true);
        sheetContent.current?.scrollTo({y:0,animated:false});
       }:undefined}/>}
      </>}
   </OverlayPanel>}
  </AppOverlay>
 </SafeAreaView>;
}
const s=StyleSheet.create({
 deliveryTitle:{fontSize:15,fontWeight:'600',color:'#28483c',flexShrink:1},
 deliveryClose:{minWidth:44,minHeight:44,justifyContent:'center',alignItems:'center'},
 safe:{flex:1,backgroundColor:'#fff'},webBackdrop:{backgroundColor:'#edf0f3'},webShadow:{boxShadow:'0px 0px 28px #172b3516'},
 icon:{width:VOICE_ICON_SIZE,height:VOICE_ICON_SIZE,alignItems:'center',justifyContent:'center'},iconText:{fontSize:22,color:'#42645d'},disabled:{opacity:.35},
 settingsNavigation:{flexDirection:'row',flexWrap:'wrap',gap:4,paddingVertical:4,borderBottomWidth:1,borderBottomColor:'#e2ebe6'},
 compactSettingsNavigation:{flexWrap:'nowrap',gap:2},
 settingsItem:{minHeight:44,borderRadius:7,justifyContent:'center',alignItems:'center'},
 wrappedSettingsItem:{flexBasis:'46%',flexGrow:1,paddingHorizontal:6,
  ...(isBrowser?{minWidth:'min-content',maxWidth:'100%'}:{})},
 compactSettingsItem:{minWidth:44,paddingHorizontal:2},
 settingsItemSelected:{backgroundColor:'#deeee7'},
 settingsLabel:{fontSize:13,color:'#39554a',textAlign:'center',alignSelf:'stretch',
  ...(isBrowser?{overflowWrap:'break-word',hyphens:'auto'}:{})},
 settingsLabelSelected:{color:'#135749',fontWeight:'700'},
 compactSettingsLabel:{fontSize:12},
 work:{flex:1,minHeight:0,overflow:'hidden'},draft:{backgroundColor:'#fff',overflow:'hidden',flexShrink:0},
 sectionTitle:{fontWeight:'600',color:'#2c4440',flexShrink:1},editor:{flex:1,paddingHorizontal:15,paddingVertical:10,color:'#202b32',fontSize:14},
 placeholder:{fontSize:14,color:'#63786e',marginTop:3},paragraph:{fontSize:14,lineHeight:21,color:'#202b32'},blankLine:{height:9},
 split:{height:SPLIT_HEIGHT,flexShrink:0,alignItems:'center',justifyContent:'center',backgroundColor:'#f3f8f5',borderTopWidth:1,borderTopColor:'#cedbd4'},
   splitHit:{position:'absolute',width:88,height:SPLIT_HIT_HEIGHT,alignSelf:'center',zIndex:2},grip:{height:4,width:38,borderRadius:3,backgroundColor:'#5e8275'},
 voice:{flex:1,minHeight:0,overflow:'hidden',backgroundColor:'#f5f9f7'},
 transcriptSurface:{position:'absolute',top:4,left:12,right:12,minHeight:44,zIndex:1},
 transcript:{minHeight:42,flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:9,paddingVertical:3,borderWidth:1,borderRadius:7,borderColor:'#dce7e2'},
   transcriptApplied:{borderColor:'#138269'},
   transcriptActive:{backgroundColor:'#fff',borderColor:'#a4cbbd'},transcriptCopy:{flex:1,minWidth:0},transcriptText:{fontSize:14,color:'#35564a',lineHeight:18,flexShrink:0,includeFontPadding:false},
   concealedStatus:{position:'absolute',top:0,left:0,right:0,opacity:0},shortcutStatus:{backgroundColor:'#f5f9f7'},
   practiceHint:{fontSize:12,color:'#48685d'},voiceSetup:{position:'absolute',top:4,right:12,maxWidth:'45%',zIndex:1,paddingHorizontal:9},
   transcriptWithIcon:{paddingRight:VOICE_ICON_SIZE+6,minHeight:VOICE_ICON_SIZE},
   voiceIcon:{position:'absolute',top:4,right:12,zIndex:2,borderRadius:7},iconPressed:{backgroundColor:'#dcebe5'},
   voiceComputerGlyph:{flexDirection:'row',alignItems:'center'},voiceComputerIcon:{width:20,height:20},
   voiceComputerPlus:{width:16,height:16,marginLeft:-3},
   voiceActionLabel:{textAlign:'center',flexShrink:1},
   clearDraft:{alignSelf:'flex-end',paddingHorizontal:15},
   voiceAction:{minHeight:44,minWidth:VOICE_ACTION_MIN_WIDTH,alignItems:'center',justifyContent:'center'},storageAlert:{flexDirection:'row',alignItems:'center',backgroundColor:'#fff0ed'},
 dot:{width:7,height:7,borderRadius:4,marginTop:6,alignSelf:'flex-start'},boardArea:{flex:1,alignItems:'center',justifyContent:'center',paddingBottom:30},
 axis:{position:'absolute',zIndex:0,height:1,backgroundColor:'#d5dfdb'},ring:{position:'absolute',zIndex:1,borderWidth:1,borderStyle:'dashed',borderColor:'#c7d6d2'},
 inner:{borderColor:'#a6c8bf'},outerTracking:{borderColor:'#9abdb3'},
 innerNear:{borderStyle:'solid',borderWidth:2,borderColor:'#388676'},innerFar:{borderStyle:'solid',borderColor:'#5e8c81'},
 outerFar:{borderStyle:'solid',borderWidth:2,borderColor:'#087f75'},innerCancel:{borderColor:'#c99893'},outerCancel:{borderStyle:'solid',borderWidth:2,borderColor:'#ad3e3e'},
 origin:{position:'absolute',zIndex:2,backgroundColor:'#087f7521'},
 anchor:{position:'absolute',zIndex:3,alignItems:'center',justifyContent:'center'},anchorText:{color:'#283a36',fontWeight:'600',textAlign:'center',flexShrink:0},
 activeDirection:{zIndex:4},
 pill:{borderRadius:8,borderWidth:1,borderColor:'transparent',backgroundColor:'#e2eeea',paddingHorizontal:3,paddingVertical:2},farPill:{backgroundColor:'#e9eeeb'},farAnchor:{color:'#475b55'},
 selectedPill:{borderColor:'#08796b'},
 activeAnchor:{color:'#075e54',backgroundColor:'#d7ebe4',fontWeight:'700'},cancelText:{color:'#a03832',fontWeight:'600'},
 cancelAnchor:{backgroundColor:'#fae4e2',color:'#a62b2b'},
 knob:{position:'absolute',zIndex:5,elevation:4,boxShadow:'0px 2px 5px #204b3e29'},knobImage:{width:'100%',height:'100%'},
 cancelKnob:{backgroundColor:'#ad3e3e'},
 feedback:{position:'absolute',bottom:0,left:8,right:8,minHeight:30,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:8},
 candidate:{backgroundColor:'#193e34',paddingHorizontal:9,paddingVertical:3,borderRadius:7,flexShrink:1},
 candidateText:{fontSize:12,lineHeight:18,color:'#fff',fontWeight:'700',textAlign:'center'},
 candidateTier:{fontSize:10,color:'#ebf7f1',fontWeight:'500'},
 candidateAction:{fontSize:11,color:'#d6e9df',fontWeight:'400'},candidateCancelAction:{color:'#ffe3e0'},
 result:{fontSize:12,color:'#385a4d',flexShrink:1},testLabel:{fontSize:10,color:'#755521'},
 pending:{paddingHorizontal:12,flexDirection:'row',alignItems:'center',backgroundColor:'#fff2dd'},
 line:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:46,gap:10},link:{fontSize:15,fontWeight:'600',color:'#08796b'},
 help:{fontSize:12,lineHeight:18,color:'#556e64',marginVertical:8},
 formats:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:8},format:{minHeight:44,justifyContent:'center',paddingHorizontal:11,paddingVertical:8,borderRadius:7,borderWidth:1,borderColor:'#d6e0de'},
 selected:{backgroundColor:'#dbeee8',borderColor:'#83b7a7'},confirmActions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:8,marginTop:12},
 destructive:{backgroundColor:'#faefee',borderColor:'#e6c5c2'},error:{padding:8,color:'#a03832',backgroundColor:'#fff0ed'},
});
