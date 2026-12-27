import type {PreparedAsrSocket} from './xfyunSocket';
import {xfyunNative} from './xfyunNative';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { WavDriver, type NativeStream } from './capture';
import { LocalVoiceController, type CaptureGate, type VoiceFinal, type VoicePreview, type VoiceView } from './controller';
import type { Format } from './core';
import type { FeedbackHooks } from './feedbackEvents';
import { Store, type Settings } from './storage';
import type { CandidateTrial } from './refinement/candidateTrial';
import { Platform } from 'react-native';
import { androidPcm } from './androidPcm';
import { AndroidRecoveryController } from './androidRecoveryController';
import { resolveAsrRoute } from './asr';
import type { RecoveryRecording } from './androidRecoveryTypes';

export interface VoiceController {
  readonly busy: boolean;
  begin(settings: Settings, preview?: VoicePreview, invocation?: boolean, onFinal?: VoiceFinal, gate?: CaptureGate, connectedSocket?: PreparedAsrSocket): boolean;
  setTrial?(trial: CandidateTrial|null): void;
  isRefining?(id: string): boolean;
  cancelRefinement?(id: string): void;
  submitTrialFixture?(text: string, format: Exclude<Format,'cancel'>): void;
  setFormat?(format: Format): void;
  finish(format: Format): Promise<void>;
  cancel(): Promise<void>;
  dispose(): Promise<void>;
  recovery?(): RecoveryRecording[];
  retryRecording?(id:string,settings:Settings):void;
  discardRecording?(id:string):void;
  cancelWaiting?():void;
  authorizationChanged?(settings:Settings):void;
  suspendCapture?():Promise<void>;
  wake?():void;
}

export const isBrowser = false;
export const lastMicrophoneInput = (): {name:string; echo:boolean}|null => null;
export const isCandidateTrialAvailable = () => false;
export const isCandidateTrialFixture = () => false;
export const isControlledVoice = () => false;
export const useVoiceStream = () => useAudioStream({ sampleRate: 16000, channels: 1, encoding: 'int16' }).stream;
export async function openStore(){
  const store=new Store();
  try {
    if(Platform.OS==='android')await store.checkXfyunSelection(xfyunNative);
    return store;
  } catch(error){store.close();throw error;}
}
export const getPermission = async () => (await getRecordingPermissionsAsync()).granted;
export const requestPermission = async () => (await requestRecordingPermissionsAsync()).granted;

export function createVoiceController(
  store: Store, stream: NativeStream, update: (view: VoiceView) => void, refresh: () => void, feedback?:FeedbackHooks,
): VoiceController {
  const legacy=new LocalVoiceController(store,new WavDriver(stream),update,refresh,undefined,feedback);
  if(Platform.OS!=='android'||!androidPcm)return legacy;
  const recovery=new AndroidRecoveryController(store,androidPcm,update,refresh,feedback);
  const active=()=>recovery.busy?recovery:legacy;
  return {
    get busy(){return recovery.busy||legacy.busy},
    begin(settings,preview,invocation,onFinal,gate,connectedSocket){
      if(legacy.busy||recovery.busy)return false;
      let streaming=false;
      try{streaming=resolveAsrRoute(settings.endpoint).kind==='stream'}catch{}
      if(!settings.offlineMandarin&&streaming&&!preview&&process.env.EXPO_PUBLIC_VOICE_INPUT_ANDROID_RECOVERY!=='0')return recovery.begin(settings,onFinal,gate,connectedSocket);
      return legacy.begin(settings,preview,invocation,onFinal,gate,connectedSocket);
    },
    setFormat:format=>active().setFormat(format),
    finish:format=>active().finish(format),
    cancel:()=>active().cancel(),
    suspendCapture:async()=>{await Promise.all([recovery.suspendCapture(),legacy.cancel()])},
    recovery:()=>recovery.recovery(),
    retryRecording:(id,settings)=>recovery.retryRecording(id,settings),
    discardRecording:id=>recovery.discardRecording(id),
    cancelWaiting:()=>recovery.cancelWaiting(),
    authorizationChanged:settings=>recovery.authorizationChanged(settings),
    wake:()=>recovery.wake(),
    async dispose(){await Promise.all([recovery.dispose(),legacy.dispose()])},
  };
}
