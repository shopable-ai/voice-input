import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform, Vibration } from 'react-native';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { feedbackEvent, type FeedbackEvent, type FeedbackKind } from './feedbackEvents';
import { BOUNDARY_INTERVAL_MS, type BoundaryCue } from './gestureBoundaryFeedback';
import { playGestureHaptic } from './gestureHaptics';
type Prefs={voiceSound:boolean;haptic:boolean;farDouble:boolean};
type Player=ReturnType<typeof useAudioPlayer>;
export const feedbackAudioHint={
 ringerMuted:'系统处于静音或振动模式。',
 ringerVibrate:'系统处于振动模式。切换到响铃后可试听。',
 ringerSilent:'系统处于静音模式。切换到响铃后可试听。',
 captureBusy:'录音尚未结束。请在麦克风释放后重试。',
 mediaMuted:'媒体音量已静音。请调高媒体音量。',
 noOutput:'当前没有媒体声音输出。请检查扬声器或耳机。',
 unavailable:'提示音播放失败。请检查媒体音量和声音输出设备，然后重试。',
} as const;
export type PracticeAudioBlock=keyof typeof feedbackAudioHint;
type PlaybackBlock=PracticeAudioBlock|'captureRoute';
type RoutedFeedback={event:FeedbackEvent;isCurrent?:()=>boolean;captureBoundary?:boolean;delivery?:boolean;onUnavailable?:(status:PracticeAudioBlock)=>void};
// The longest delivery cue is under 400 ms. Bound a stalled player before opening the mic.
const DELIVERY_HANDOFF_MS=450;
const PLAYBACK_START_TIMEOUT_MS=450;
const PREPARE_TIMEOUT_MS=600;
const PLAYER_POLL_MS=30;
// Player gain only. Keep live headset cues about 12 dB below the same samples in practice.
const CAPTURE_GESTURE_GAIN=.25;
// Other events (including a blocked recording) reuse the failure sound and keep their own haptics.
function isAudioOnly(item:RoutedFeedback){
 const {kind,stage}=item.event;
 return item.delivery||(stage==='settingsPreview'&&(kind==='computer'||kind==='failed'||kind==='pending'));
}
// A JS timeout cannot cancel a native call. Its continuation must also check the playback generation.
function boundedWait(task:Promise<void>,ms:number,onTimeout:()=>void){
 return new Promise<void>(resolve=>{
  const timer=setTimeout(()=>{onTimeout();resolve()},ms);
  void task.then(()=>{clearTimeout(timer);resolve()});
 });
}
function isBoundary(kind:FeedbackKind):kind is BoundaryCue{
 return kind==='near'||kind==='far'||kind==='return'||kind==='cancelCandidate';
}
const patterns:Record<Exclude<FeedbackKind,BoundaryCue>,number[]>={start:[70],stop:[50],local:[45,55,45],computer:[35,60,70],failed:[120,65,120],pending:[60,90,60,90,60],cancelled:[120,50,30]};
const ios:typeof patterns={start:[0],stop:[0,160],local:[0,60],computer:[0,250],failed:[0,90,90],pending:[0,260,260],cancelled:[0,500]};

function androidAudioBlock(duringCapture:false):PracticeAudioBlock|null;
function androidAudioBlock(duringCapture:boolean):PlaybackBlock|null;
function androidAudioBlock(duringCapture:boolean):PlaybackBlock|null {
 const native=Platform.OS==='android'?requireOptionalNativeModule<{
  feedbackAudioBlock?:()=>PracticeAudioBlock|null;
  captureFeedbackAudioBlock?:()=>PlaybackBlock|null;
 }>('VoiceRecordingNative'):null;
 if(Platform.OS!=='android')return null;
 if(!duringCapture)return native?.feedbackAudioBlock?native.feedbackAudioBlock()??null:'unavailable';
 return native?.captureFeedbackAudioBlock?native.captureFeedbackAudioBlock():'captureRoute';
}

export function readFeedbackAudioBlock():PracticeAudioBlock|null {
 try{return androidAudioBlock(false)}catch{return 'unavailable'}
}

function dequeue(queue:RoutedFeedback[],allowed:(item:RoutedFeedback)=>boolean=()=>true){
 for(let i=0;i<queue.length;){
  if(!allowed(queue[i])){i++;continue}
  const [item]=queue.splice(i,1);
  if(!item.isCurrent||item.isCurrent())return item;
 }
}

// On Pixel 5, ExoPlayer can drain a whole sub-250 ms clip into a paused AudioTrack
// before its first play. Attach these local sources only when playback is requested.
const shortSources={
 start:require('../assets/sounds/voice-start.wav'),
 stop:require('../assets/sounds/voice-stop.wav'),
 near:require('../assets/sounds/gesture-near.wav'),
 far:require('../assets/sounds/gesture-far.wav'),
 return:require('../assets/sounds/gesture-return.wav'),
 cancelCandidate:require('../assets/sounds/gesture-cancel.wav'),
} as const;
function useShortPlayer(kind:keyof typeof shortSources){
 return useAudioPlayer(Platform.OS==='android'?null:shortSources[kind]);
}
function isShortAndroidCue(kind:FeedbackKind):kind is keyof typeof shortSources{
 return Platform.OS==='android'&&kind in shortSources;
}

export function useVoiceFeedback(prefs:{current:Prefs}) {
 const start=useShortPlayer('start');
 const end=useShortPlayer('stop');
 const success=useAudioPlayer(require('../assets/sounds/voice-success.mp3'));
 const failure=useAudioPlayer(require('../assets/sounds/voice-failure.mp3'));
 const pending=useAudioPlayer(require('../assets/sounds/voice-pending.wav'));
 const cancelled=useAudioPlayer(require('../assets/sounds/voice-cancel.wav'));
 const computer=useAudioPlayer(require('../assets/sounds/voice-computer.wav'));
 const near=useShortPlayer('near');
 const far=useShortPlayer('far');
 const back=useShortPlayer('return');
 const cancelCandidate=useShortPlayer('cancelCandidate');
 const players=useRef<Partial<Record<FeedbackKind,Player>>>({});
 players.current={start,stop:end,local:success,failed:failure,pending,cancelled,computer,near,far,return:back,cancelCandidate};
 const stopWebStart=useRef<(()=>void)|null>(null);
 const state=useRef({held:false,captureReady:false,generation:0,soundPreference:0,hapticPreference:0,task:Promise.resolve(),
  audio:[] as RoutedFeedback[],haptics:[] as RoutedFeedback[],seen:new Set<string>(),terminalIds:new Set<string>(),
  audioTimer:null as ReturnType<typeof setTimeout>|null, audioStarted:false, removeAudioListener:undefined as (()=>void)|undefined,
  readPlayback:undefined as (()=>void)|undefined,
  audioStopped:undefined as (()=>void)|undefined,
  policyTimer:null as ReturnType<typeof setInterval>|null,
  queuedPolicyTimer:null as ReturnType<typeof setInterval>|null,
  hapticTimer:null as ReturnType<typeof setTimeout>|null,
  currentAudio:null as RoutedFeedback|null,currentHaptic:null as RoutedFeedback|null,cancelHaptic:undefined as (()=>void)|undefined});
 const pause=useCallback(()=>{for(const p of Object.values(players.current))try{p?.pause()}catch{}},[]);
 const stopAudio=useCallback((pausePlayer=true)=>{
  const s=state.current;
  s.generation++;
  const player=s.currentAudio&&players.current[s.currentAudio.event.kind];
  s.currentAudio=null;
  s.audioStarted=false;
  s.readPlayback=undefined;
  s.removeAudioListener?.();s.removeAudioListener=undefined;
  if(s.audioTimer!==null){clearTimeout(s.audioTimer);s.audioTimer=null;}
  if(s.policyTimer!==null){clearInterval(s.policyTimer);s.policyTimer=null;}
  if(pausePlayer)try{player?.pause()}catch{}
  const settled=s.audioStopped;s.audioStopped=undefined;settled?.();
 },[]);
 const stopHaptic=useCallback(()=>{
  const s=state.current;
  if(s.hapticTimer!==null)clearTimeout(s.hapticTimer);
  s.hapticTimer=null;s.currentHaptic=null;
  try{s.cancelHaptic?.()}catch{}
  s.cancelHaptic=undefined;
 },[]);
 const drainHaptic:()=>void=useCallback(()=>{
  const s=state.current;if(s.hapticTimer!==null||AppState.currentState!=='active')return;
  if(!prefs.current.haptic){s.haptics=[];return}
  const item=dequeue(s.haptics);if(!item)return;
  const {kind,stage}=item.event;
  let duration:number;
  try{
   if(isBoundary(kind)){
    const valid=()=>s.currentHaptic===item&&prefs.current.haptic&&AppState.currentState==='active'&&(item.isCurrent?.()??true);
    s.currentHaptic=item;
    const haptic=playGestureHaptic(kind,prefs.current.farDouble,valid);
    if(!haptic){s.currentHaptic=null;drainHaptic();return}
    duration=Math.max(haptic.durationMs,BOUNDARY_INTERVAL_MS);s.cancelHaptic=haptic.cancel;
   }else{
    const pattern=patterns[kind],iosPattern=Platform.OS==='ios'?ios[kind]:null;
    Vibration.vibrate(iosPattern??(pattern.length===1?pattern[0]:[0,...pattern]));
    duration=(iosPattern?iosPattern.length*400+iosPattern.reduce((a,b)=>a+b,0):pattern.reduce((a,b)=>a+b,0))+40;
    s.currentHaptic=item;s.cancelHaptic=()=>Vibration.cancel();
   }
  }catch{
   s.currentHaptic=null;
   if(__DEV__)console.warn('[voice-feedback] haptic unavailable',stage);
   drainHaptic();return;
  }
  s.hapticTimer=setTimeout(()=>{s.hapticTimer=null;s.currentHaptic=null;s.cancelHaptic=undefined;drainHaptic()},duration);
 },[prefs]);
 const enqueueHaptic=useCallback((item:RoutedFeedback)=>{
  const s=state.current;
  if(item.isCurrent&&s.currentHaptic?.event.kind==='start')stopHaptic();
  s.haptics=s.haptics.filter(x=>!isBoundary(x.event.kind));s.haptics.push(item);
  if(!isBoundary(item.event.kind)&&s.currentHaptic&&isBoundary(s.currentHaptic.event.kind))stopHaptic();
  drainHaptic();
 },[drainHaptic,stopHaptic]);
 const stopQueuedPolicyWatch=useCallback(()=>{
  const s=state.current;
  if(s.queuedPolicyTimer!==null)clearInterval(s.queuedPolicyTimer);
  s.queuedPolicyTimer=null;
 },[]);
 const watchQueuedPolicy=useCallback(()=>{
  const s=state.current;
  if(Platform.OS!=='android'||s.queuedPolicyTimer!==null)return;
  s.queuedPolicyTimer=setInterval(()=>{
   const waiting=s.audio.filter(isAudioOnly);
   if(!waiting.length){stopQueuedPolicyWatch();return}
   const block=readFeedbackAudioBlock();
   if(!block)return;
   s.audio=s.audio.filter(x=>!isAudioOnly(x));
   stopQueuedPolicyWatch();
   if(AppState.currentState!=='active'||!prefs.current.voiceSound)return;
   for(const item of waiting)item.onUnavailable?.(block);
  },PLAYER_POLL_MS);
 },[prefs,stopQueuedPolicyWatch]);
 const drainAudio:()=>void=useCallback(()=>{
  const s=state.current;
  if(s.currentAudio||AppState.currentState!=='active')return;
  if(!prefs.current.voiceSound)return;
  // During capture only a current live cue may pass queued post-release results.
  const liveIndex=s.held?s.audio.findIndex(item=>item.captureBoundary):-1;
  const item=s.held?(liveIndex<0?undefined:s.audio.splice(liveIndex,1)[0]):dequeue(s.audio);
  if(!item)return;
  const e=item.event,tracked=item.delivery||e.stage==='settingsPreview';
  const player=players.current[e.kind];if(!player){
   item.onUnavailable?.('unavailable');
   drainAudio();return;
  }
  s.currentAudio=item;const generation=s.generation;
  const valid=()=>generation===s.generation&&s.held===Boolean(item.captureBoundary)&&(!s.held||s.captureReady)&&
   prefs.current.voiceSound&&AppState.currentState==='active'&&(item.isCurrent?.()??true);
  function finish(error?:unknown,block?:PlaybackBlock){
   if(generation!==s.generation||s.currentAudio!==item)return;
   const report=tracked?prefs.current.voiceSound&&AppState.currentState==='active':valid();
   if(error&&report){
    item.onUnavailable?.(readFeedbackAudioBlock()??'unavailable');
    if(__DEV__)console.warn('[voice-feedback] playback unavailable',e.stage,error);
   }
   if(block&&block!=='captureRoute'&&report)item.onUnavailable?.(block);
   stopAudio(Boolean(error)||Boolean(block));
   drainAudio();
  }
  function timeout(ms:number,message:string){
   if(s.audioTimer!==null)clearTimeout(s.audioTimer);
   s.audioTimer=setTimeout(()=>finish(message),ms);
  }
  const play=()=>{
   const duration=Number.isFinite(player.duration)?player.duration*1000:0;
   const onStatus=(status:Player['currentStatus'])=>{
    if(generation!==s.generation||s.currentAudio!==item)return;
    if(status.error){finish(status.error);return}
    // Expo Android's currentStatus returns didJustFinish=false even at the natural end.
    // A mic handoff can read this snapshot before the completion event reaches JS.
    const ended=Platform.OS==='android'&&status.playbackState==='ended'&&status.currentTime>0;
    if(ended||(status.didJustFinish&&(!tracked||s.audioStarted||status.currentTime>0))){
     finish();return;
    }
    // Android also reports play intent while buffering. Expo Web's onplay can precede playback.
    if(tracked&&!s.audioStarted&&status.playing&&!status.isBuffering&&status.currentTime>0){
     s.audioStarted=true;
     const playedDuration=Number.isFinite(status.duration)&&status.duration>0?status.duration*1000:duration;
     timeout(Math.max(playedDuration,400)+250,'Playback did not complete');
    }
   };
   const subscription=player.addListener('playbackStatusUpdate',onStatus);
   s.removeAudioListener=()=>subscription.remove();
   if(tracked){
    timeout(PLAYBACK_START_TIMEOUT_MS,'Playback did not start');
    s.readPlayback=()=>{
     try{const status=player.currentStatus;if(status)onStatus(status)}catch(error){finish(error)}
    };
    // These clips can finish between Expo's regular status events.
    if(Platform.OS!=='android')s.policyTimer=setInterval(s.readPlayback,PLAYER_POLL_MS);
   }else timeout(duration+(item.captureBoundary?250:3000),'Playback did not complete');
   player.play();
   if(!tracked&&s.currentAudio===item)s.audioStarted=true;
  };
  if(Platform.OS==='web'){
   try{
    if(!valid()){finish();return}
    // Expo's Web seek sets currentTime synchronously, preserving the gesture's activation for playback.
    void player.seekTo(0).catch(finish);
    play();
   }catch(error){finish(error)}
   return;
  }
  // Serialize session mutations and seeking with subsequent microphone acquisition.
  if(item.captureBoundary)timeout(BOUNDARY_INTERVAL_MS,'Live cue expired');
  // Watch policy even while the native mode or seek call is still pending.
  if(tracked&&Platform.OS==='android')s.policyTimer=setInterval(()=>{
   const block=readFeedbackAudioBlock();
   if(block)finish(undefined,block);
   else s.readPlayback?.();
  },PLAYER_POLL_MS);
  const prepare=async()=>{
   try{
    if(!valid()){finish();return}
    const duringCapture=Boolean(item.captureBoundary);
    const block=androidAudioBlock(duringCapture);
    if(block){finish(undefined,block);return}
    // Expo groups Android Silent and Vibrate together. The native gate distinguishes them.
    if(!duringCapture)await setAudioModeAsync({allowsRecording:false,playsInSilentMode:Platform.OS==='android',interruptionMode:'mixWithOthers'});
    if(!valid()){finish();return}
    if(isShortAndroidCue(e.kind)){
     // Clear playWhenReady from a previous completion before reattaching the source.
     if(player.isLoaded)player.pause();
     // The same player is reused for live gestures, practice and Settings previews.
     if(isBoundary(e.kind)||e.kind==='start')player.volume=duringCapture?CAPTURE_GESTURE_GAIN:1;
     player.replace(shortSources[e.kind]);
    }else await player.seekTo(0);
    if(!valid()){finish();return}
    // Media policy can change while the source is prepared.
    const currentBlock=androidAudioBlock(duringCapture);
    if(currentBlock){finish(undefined,currentBlock);return}
    if(Platform.OS==='android'&&!tracked){
     s.policyTimer=setInterval(()=>{
      if(!prefs.current.voiceSound||AppState.currentState!=='active'||(duringCapture&&!valid())){
       stopAudio();drainAudio();return;
      }
      try{
       const block=androidAudioBlock(duringCapture);
       if(block)finish(undefined,block);
      }catch(error){finish(error)}
     },PLAYER_POLL_MS);
    }
    play();
   }catch(error){finish(error)}
  };
  // A superseded native call may still be settling. Give the next attempt its own timeout.
  s.task=s.task.then(()=>boundedWait(prepare(),PREPARE_TIMEOUT_MS,()=>finish('Playback could not prepare')));
 },[prefs,stopAudio]);
 const route=useCallback((item:RoutedFeedback,sound:boolean,haptic:boolean)=>{
  const s=state.current,e=item.event;if(s.seen.has(e.eventId))return;s.seen.add(e.eventId);
  if(s.seen.size>1024)s.seen.delete(s.seen.values().next().value!);
  if(AppState.currentState!=='active')return;
  const audioOnly=isAudioOnly(item);
  if(item.delivery&&e.segmentId){
   if(s.terminalIds.has(e.segmentId))return;
   // A pre-dispatch failure leaves the same ID available for an explicit send.
   if(e.kind==='computer'||e.stage==='receiverRejected'){
    s.terminalIds.add(e.segmentId);
    if(s.terminalIds.size>1024)s.terminalIds.delete(s.terminalIds.values().next().value!);
    const superseded=(x:RoutedFeedback|null)=>x?.delivery&&x.event.segmentId===e.segmentId&&x.event.kind==='pending';
    s.audio=s.audio.filter(x=>!superseded(x));
    if(superseded(s.currentAudio))s.readPlayback?.();
    if(superseded(s.currentAudio)&&!s.audioStarted)stopAudio();
   }
  }
  if(e.kind==='start'&&e.evidenceLevel==='CAPTURE_CONFIRMED'&&s.held){
   s.captureReady=true;
   // Only a verified private route may play the original start cue while
   // recording. The player checks again before and during playback.
   if(Platform.OS==='android'&&sound&&prefs.current.voiceSound){
    try{if(!androidAudioBlock(true))item={...item,captureBoundary:true}}catch{/* haptics only */}
   }
  }
  if(!audioOnly){
   const startingDuringGesture=e.kind==='start'&&s.currentHaptic?.isCurrent?.();
   if(haptic&&prefs.current.haptic&&!startingDuringGesture)enqueueHaptic(item);
  }
  if(!sound||!prefs.current.voiceSound||!players.current[e.kind]){
   if(sound&&prefs.current.voiceSound)item.onUnavailable?.('unavailable');
   return;
  }
  if(item.captureBoundary?(!s.held||!s.captureReady):(s.held&&(isBoundary(e.kind)||e.kind==='start')))return;
  // A result that arrived while muted must not sound on a later release after unmuting.
  if(audioOnly){
   const block=readFeedbackAudioBlock();
   if(block){item.onUnavailable?.(block);return}
  }
  if(!s.held||item.captureBoundary)s.audio=s.audio.filter(x=>!isBoundary(x.event.kind));
  s.audio.push(item);
  if(!isBoundary(e.kind)&&s.currentAudio&&isBoundary(s.currentAudio.event.kind)&&!s.currentAudio.captureBoundary)stopAudio();
  drainAudio();
  if(audioOnly&&s.audio.includes(item))watchQueuedPolicy();
 },[prefs,drainAudio,enqueueHaptic,stopAudio,watchQueuedPolicy]);
 const emit=useCallback((event:FeedbackEvent)=>route({event},true,true),[route]);
 const emitDelivery=useCallback((event:FeedbackEvent,onUnavailable:(status:PracticeAudioBlock)=>void, phoneSound=true)=>
  route({event,delivery:true,onUnavailable},phoneSound,false),[route]);
 const emitReceiverFailure=useCallback((onHint:(message:string)=>void)=>{
  if(AppState.currentState!=='active')return;
  const {voiceSound,haptic}=prefs.current;
  // Check at the time of the action too. A muted cue queued behind another sound
  // must not become audible after the user restores sound.
  const block=voiceSound?readFeedbackAudioBlock():null;
  if(!voiceSound)onHint(haptic?'提示音已关闭，仅震动。':'提示音与震动均已关闭');
  else if(block)onHint(feedbackAudioHint[block]);
  const event=feedbackEvent('failed',null,'receiverConnectionFailed');
  route({event:{...event,expiresOnCapture:true},onUnavailable:reason=>onHint(feedbackAudioHint[reason])},
   voiceSound&&!block&&!state.current.held,true);
 },[prefs,route]);
 const emitCaptureBlocked=useCallback(()=>{
  const s=state.current;
  const keep=(item:RoutedFeedback|null)=>item?.delivery||item?.event.stage==='captureBlocked';
  s.audio=s.audio.filter(keep);s.haptics=s.haptics.filter(keep);
  if(!keep(s.currentAudio))stopAudio();
  if(!keep(s.currentHaptic))stopHaptic();
  const event=feedbackEvent('failed',null,'captureBlocked');
  route({event:{...event,expiresOnCapture:true}},true,true);
 },[route,stopAudio,stopHaptic]);
 const holdCapture=useCallback(async()=>{
  const s=state.current;s.held=true;s.captureReady=false;
  s.audio=s.audio.filter(x=>!isBoundary(x.event.kind)&&!x.event.expiresOnCapture&&x.event.kind!=='stop');
  s.haptics=s.haptics.filter(x=>!x.event.expiresOnCapture&&x.event.kind!=='stop');
  if(s.currentHaptic&&(s.currentHaptic.event.expiresOnCapture||s.currentHaptic.event.kind==='stop'))stopHaptic();
  if(s.currentAudio?.delivery)s.readPlayback?.();
  const current=s.currentAudio;
  if(current?.delivery){
   if(!s.audioStarted){s.audio.unshift(current);watchQueuedPolicy()}
   else{
    // A result still buffering may move past release. Once it plays, never replay it.
    await new Promise<void>(resolve=>{
     const timeout=setTimeout(()=>stopAudio(),DELIVERY_HANDOFF_MS);
     s.audioStopped=()=>{clearTimeout(timeout);resolve()};
    });
   }
  }else if(s.currentAudio&&!s.currentAudio.event.expiresOnCapture){
   const {kind}=s.currentAudio.event;
   const completion=kind==='local'||kind==='computer';
   // A completion already handed to the player must never sound like the next segment's result.
   if((completion&&!s.audioStarted)||kind==='failed'||kind==='pending'||kind==='cancelled')s.audio.unshift(s.currentAudio);
  }
  stopAudio();pause();
  const preparing=s.task;
  await boundedWait(preparing,DELIVERY_HANDOFF_MS,()=>{
   // stopAudio invalidated this attempt before waiting. A late mode/seek cannot call play().
   if(s.task===preparing)s.task=Promise.resolve();
  });
  pause();
 },[pause,stopAudio,stopHaptic,watchQueuedPolicy]);
 const releaseCapture=useCallback(()=>{
  const s=state.current;s.held=false;s.captureReady=false;
  stopWebStart.current?.();
  s.audio=s.audio.filter(item=>!item.captureBoundary);
  if(s.currentAudio?.captureBoundary)stopAudio();
  drainHaptic();
  drainAudio();
 },[drainAudio,drainHaptic,stopAudio]);
 const clearSound=useCallback(()=>{
  const s=state.current;
  s.soundPreference++;s.audio=[];stopQueuedPolicyWatch();stopAudio();stopWebStart.current?.();
 },[stopAudio,stopQueuedPolicyWatch]);
 const playWebCaptureStart=useCallback(async(signal:AbortSignal)=>{
  const player=players.current.start;
  if(Platform.OS!=='web'||!state.current.held||!player||!prefs.current.voiceSound||
     AppState.currentState!=='active'||signal.aborted)return false;
  return new Promise<boolean>(resolve=>{
   const finish=()=>{
    if(stopWebStart.current!==finish)return;
    clearTimeout(timer);
    listener.remove();
    signal.removeEventListener('abort',finish);
    stopWebStart.current=null;
    try{player.pause()}catch{}
    resolve(true);
   };
   const listener=player.addListener('playbackStatusUpdate',status=>{
    if(status.didJustFinish||status.error)finish();
   });
   // Playback is optional. Cancel a stalled load before connecting microphone PCM.
   const timer=setTimeout(finish,500);
   stopWebStart.current=finish;
   signal.addEventListener('abort',finish,{once:true});
   try{
    void player.seekTo(0).catch(finish);
    player.play();
   }catch{finish()}
  });
 },[prefs]);
 const clearHaptic=useCallback(()=>{
  const s=state.current;s.hapticPreference++;s.haptics=[];stopHaptic();
 },[stopHaptic]);
 const clearGesture=useCallback((finishStartedSound=false)=>{
  const s=state.current;
  s.audio=s.audio.filter(x=>!x.isCurrent);s.haptics=s.haptics.filter(x=>!x.isCurrent);
  if(s.currentAudio?.isCurrent&&!(finishStartedSound&&s.audioStarted)){stopAudio();drainAudio()}
  if(s.currentHaptic?.isCurrent){stopHaptic();drainHaptic()}
 },[drainAudio,drainHaptic,stopAudio,stopHaptic]);
 const clear=useCallback(()=>{clearHaptic();clearSound()},[clearSound,clearHaptic]);
 useEffect(()=>clear,[clear]);
 const prepareGesture=useCallback((practice:boolean,onUnavailable?:(status:PracticeAudioBlock)=>void)=>{
  const {soundPreference,hapticPreference}=state.current;
  const sound=(practice||Platform.OS==='android')&&prefs.current.voiceSound,haptic=prefs.current.haptic;
  return (kind:BoundaryCue,isCurrent:()=>boolean)=>route({event:feedbackEvent(kind,null,'gesture'),isCurrent,onUnavailable,captureBoundary:!practice},
   sound&&soundPreference===state.current.soundPreference,haptic&&hapticPreference===state.current.hapticPreference);
 },[prefs,route]);
 const cancelPreview=useCallback(()=>{
  const s=state.current;
  const isPreview=(item:RoutedFeedback|null)=>item?.event.stage==='settingsPreview';
  s.audio=s.audio.filter(item=>!isPreview(item));
  s.haptics=s.haptics.filter(item=>!isPreview(item));
  if(isPreview(s.currentAudio)){stopAudio();drainAudio()}
  if(isPreview(s.currentHaptic)){stopHaptic();drainHaptic()}
 },[drainAudio,drainHaptic,stopAudio,stopHaptic]);
 const preview=useCallback((kind:FeedbackKind,onUnavailable:(status:PracticeAudioBlock)=>void)=>{
  cancelPreview();
  if(state.current.held){onUnavailable('captureBusy');return}
  route({event:{...feedbackEvent(kind,null,'settingsPreview'),expiresOnCapture:true},onUnavailable},true,true);
 },[cancelPreview,route]);
 return {emit,emitDelivery,emitReceiverFailure,emitCaptureBlocked,holdCapture,releaseCapture,playWebCaptureStart,clear,clearSound,clearHaptic,clearGesture,prepareGesture,preview,cancelPreview};
}
