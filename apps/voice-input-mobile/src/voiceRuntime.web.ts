import { openDatabaseAsync } from 'expo-sqlite';
import type { NativeStream } from './capture';
import { LocalVoiceController, type VoiceView } from './controller';
import { browserCaptureAvailable, BrowserPcmCapture, requestBrowserMicrophone } from './browserCapture';
import type { Format } from './core';
import type { FeedbackHooks } from './feedbackEvents';
import { Store } from './storage';
import type { VoiceController } from './voiceRuntime';

type ControlledVoice = {
  start(update: (view: VoiceView) => void): void;
  finish(format: Format, interrupted: boolean): void;
};

export const isBrowser = true;
export {lastMicrophoneInput} from './browserCapture';
export const isCandidateTrialAvailable = () => __DEV__ && process.env.EXPO_PUBLIC_VOICE_REFINEMENT_TRIAL === '1';
export const isCandidateTrialFixture = () => isCandidateTrialAvailable() && new URLSearchParams(window.location.search).get('refinement-fixture') === '1';
const controlledVoice = () => __DEV__ && typeof window !== 'undefined'
  ? (window as Window & { __voiceInputUiTest?: ControlledVoice }).__voiceInputUiTest
  : undefined;
export const isControlledVoice = () => Boolean(controlledVoice());
export const useVoiceStream = () => null;
export async function getPermission() {
  if (isControlledVoice()) return true;
  if (!browserCaptureAvailable()) return false;
  if (!navigator.permissions) return null;
  try { return (await navigator.permissions.query({name: 'microphone' as PermissionName})).state === 'granted'; }
  catch { return null; }
}
export const requestPermission = async () => isControlledVoice() || requestBrowserMicrophone();

export async function openStore() {
  // The first asynchronous call starts the worker before the shared Store uses sync APIs.
  const warmup = await openDatabaseAsync(':memory:');
  await warmup.closeAsync();
  return new Store();
}

export function createVoiceController(
  store: Store, _stream: NativeStream | null, update: (view: VoiceView) => void, refresh: () => void, feedback?:FeedbackHooks,
): VoiceController {
  const measure=isCandidateTrialFixture()?(value:import('./controller').TrialMeasurement)=>{
    window.dispatchEvent(new CustomEvent('voice-candidate-measurement',{detail:value}));
  }:undefined;
  const production = new LocalVoiceController(store, new BrowserPcmCapture(feedback?.playWebCaptureStart), update, refresh, measure,feedback);
  const interrupt = () => { void production.cancel(); };
  window.addEventListener('blur', interrupt);
  window.addEventListener('pagehide', interrupt);
  let active: { input: ControlledVoice } | undefined;
  async function end(format: Format, interrupted = false) {
    if (!active) return;
    const { input } = active;
    active = undefined;
    input.finish(format, interrupted);
    update({ phase: format === 'cancel' ? 'cancelled' : 'idle', text: '', message: format === 'cancel' ? '已取消本段' : '' });
  }
  return {
    get busy() { return Boolean(active) || production.busy; },
    setTrial: trial => production.setTrial(trial),
    isRefining: id => production.isRefining(id),
    cancelRefinement: id => production.cancelRefinement(id),
    submitTrialFixture: (text,format) => production.submitTrialFixture(text,format),
    begin(settings, preview, invocation, onFinal, gate, connectedSocket) {
      const input = controlledVoice();
      if (active || production.busy) return false;
      if (!input) return production.begin(settings, preview, invocation, onFinal, gate, connectedSocket);
      const session = { input };
      active = session;
      input.start(view => { if (active === session) update(view); });
      return true;
    },
    setFormat: format => { if (!active) production.setFormat(format); },
    finish: format => active ? end(format) : production.finish(format),
    cancel: () => active ? end('cancel', true) : production.cancel(),
    async dispose() {
      window.removeEventListener('blur', interrupt);
      window.removeEventListener('pagehide', interrupt);
      await end('cancel', true);
      await production.dispose();
    },
  };
}
