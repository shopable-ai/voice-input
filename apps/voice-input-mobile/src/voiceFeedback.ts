import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform, Vibration } from 'react-native';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { feedbackEvent, type FeedbackEvent, type FeedbackKind } from './feedbackEvents';
type Prefs={voiceSound:boolean;haptic:boolean;farDouble:boolean};
type Player=ReturnType<typeof useAudioPlayer>;
const transient=new Set<FeedbackKind>(['near','far','return','cancelCandidate']);
const patterns:Record<FeedbackKind,number[]>={start:[70],stop:[50],local:[45,55,45],computer:[35,60,70],failed:[120,65,120],pending:[60,90,60,90,60],cancelled:[120,50,30],near:[35],far:[95],return:[18],cancelCandidate:[30,35,30]};
// iOS has fixed-duration pulses; physical discrimination remains unverified.
const ios:Record<FeedbackKind,number[]>={start:[0],stop:[0,160],local:[0,60],computer:[0,250],failed:[0,90,90],pending:[0,260,260],cancelled:[0,500],near:[0],far:[0,90],return:[0],cancelCandidate:[0,180]};
export function useVoiceFeedback(prefs:{current:Prefs}) {
 const start=useAudioPlayer(require('../assets/sounds/voice-start.wav'));
 const end=useAudioPlayer(require('../assets/sounds/voice-stop.wav'));
 const success=useAudioPlayer(require('../assets/sounds/voice-success.mp3'));
 const failure=useAudioPlayer(require('../assets/sounds/voice-failure.mp3'));
 const pending=useAudioPlayer(require('../assets/sounds/voice-pending.wav'));
 const cancelled=useAudioPlayer(require('../assets/sounds/voice-cancel.wav'));
 const computer=useAudioPlayer(require('../assets/sounds/voice-computer.wav'));
 const players=useRef<Partial<Record<FeedbackKind,Player>>>({});
 players.current={start,stop:end,local:success,failed:failure,pending,cancelled,computer};
 const state=useRef({held:false,generation:0,task:Promise.resolve(),audio:[] as FeedbackEvent[],haptics:[] as FeedbackEvent[],seen:new Set<string>(),audioTimer:null as ReturnType<typeof setTimeout>|null,hapticTimer:null as ReturnType<typeof setTimeout>|null,current:null as FeedbackEvent|null});
 const pause=useCallback(()=>{for(const p of Object.values(players.current))try{p?.pause()}catch{}},[]);
 const drainAudio:()=>void=useCallback(()=>{
  const s=state.current;
  if(s.held||s.current||AppState.currentState!=='active')return;
  const e=s.audio.shift();if(!e)return;
  if(!prefs.current.voiceSound){s.audio=[];return}
  const player=players.current[e.kind];if(!player){drainAudio();return}
  s.current=e;const generation=s.generation;
  const valid=()=>generation===s.generation&&!s.held&&prefs.current.voiceSound&&AppState.currentState==='active';
  // Serialize session mutations and seeking with subsequent microphone acquisition.
  s.task=s.task.then(async()=>{
   try{
    if(!valid())return;
    if(Platform.OS!=='web')await setAudioModeAsync({allowsRecording:false,playsInSilentMode:false,interruptionMode:'mixWithOthers'});
    if(!valid())return;
    await player.seekTo(0);
    if(!valid())return;
    player.play();
    const duration=Number.isFinite(player.duration)&&player.duration>0?Math.max(250,Math.ceil(player.duration*1000)+80):1000;
    s.audioTimer=setTimeout(()=>{s.audioTimer=null;if(s.current===e)s.current=null;try{player.pause()}catch{}drainAudio()},duration);
   }catch{if(__DEV__)console.warn('[voice-feedback] playback unavailable',e.stage);}
   finally{if(generation===s.generation&&s.audioTimer===null){s.current=null;drainAudio()}}
  });
 },[prefs]);
 const drainHaptic:()=>void=useCallback(()=>{
  const s=state.current;if(s.hapticTimer!==null||AppState.currentState!=='active')return;
  const e=s.haptics.shift();if(!e)return;
  if(!prefs.current.haptic){s.haptics=[];return}
  let pattern=patterns[e.kind];if(e.kind==='far'&&prefs.current.farDouble)pattern=[35,45,35];
  const iosPattern=Platform.OS==='ios'?ios[e.kind]:null;
  try{Vibration.vibrate(iosPattern??(pattern.length===1?pattern[0]:[0,...pattern]))}catch{if(__DEV__)console.warn('[voice-feedback] haptic unavailable',e.stage)}
  const duration=iosPattern?iosPattern.length*400+iosPattern.reduce((a,b)=>a+b,0):pattern.reduce((a,b)=>a+b,0);
  s.hapticTimer=setTimeout(()=>{s.hapticTimer=null;drainHaptic()},duration+40);
 },[prefs]);
 const emit=useCallback((e:FeedbackEvent)=>{
  const s=state.current;if(s.seen.has(e.eventId))return;s.seen.add(e.eventId);
  if(s.seen.size>1024)s.seen.delete(s.seen.values().next().value!);
  if(AppState.currentState!=='active')return;
  if(prefs.current.haptic){
   if(transient.has(e.kind)&&s.haptics.some(x=>!transient.has(x.kind)))return;
   s.haptics=s.haptics.filter(x=>!transient.has(x.kind));s.haptics.push(e);drainHaptic();
  }
  // Never replay a live start after the recording ends.
  if(prefs.current.voiceSound&&players.current[e.kind]&&!(s.held&&e.kind==='start')){s.audio.push(e);drainAudio()}
 },[prefs,drainAudio,drainHaptic]);
 const holdCapture=useCallback(async()=>{
  const s=state.current;s.held=true;s.generation++;
  const startedPlaying=s.audioTimer!==null;
  if(s.audioTimer!==null){clearTimeout(s.audioTimer);s.audioTimer=null}
  if(s.current){
   const {kind}=s.current;
   const completion=kind==='local'||kind==='computer';
   // A completion already handed to the player must never sound like the next segment's result.
   if((completion&&!startedPlaying)||kind==='failed'||kind==='pending'||kind==='cancelled')s.audio.unshift(s.current);
  }
  s.current=null;pause();
  await s.task;pause();
 },[pause]);
 const releaseCapture=useCallback(()=>{state.current.held=false;drainAudio()},[drainAudio]);
 const clearSound=useCallback(()=>{
  const s=state.current;s.generation++;s.audio=[];s.current=null;
  if(s.audioTimer!==null)clearTimeout(s.audioTimer);s.audioTimer=null;pause();
 },[pause]);
 const clearHaptic=useCallback(()=>{
  const s=state.current;s.haptics=[];
  if(s.hapticTimer!==null)clearTimeout(s.hapticTimer);s.hapticTimer=null;
  try{Vibration.cancel()}catch{}
 },[]);
 const clear=useCallback(()=>{clearSound();clearHaptic()},[clearSound,clearHaptic]);
 useEffect(()=>clear,[clear]);
 const gesture=useCallback((kind:FeedbackKind)=>emit(feedbackEvent(kind,null,'gesture')),[emit]);
 const preview=useCallback((kind:FeedbackKind)=>emit(feedbackEvent(kind,null,'preview','PREVIEW')),[emit]);
 return {emit,holdCapture,releaseCapture,clear,clearSound,clearHaptic,gesture,preview};
}
