import { openDatabaseAsync } from 'expo-sqlite';
import type { NativeStream } from './capture';
import { LocalVoiceController, type VoiceView } from './controller';
import { browserCaptureAvailable, BrowserPcmCapture, requestBrowserMicrophone } from './browserCapture';
import type { Format } from './core';
import { Store } from './storage';
import type { VoiceController } from './voiceRuntime';

type ControlledVoice = {
  start(update: (view: VoiceView) => void): void;
  finish(format: Format, interrupted: boolean): void;
};

export const isBrowser = true;
const controlledVoice = () => __DEV__ && typeof window !== 'undefined'
  ? (window as Window & { __voiceInputUiTest?: ControlledVoice }).__voiceInputUiTest
  : undefined;
export const isControlledVoice = () => Boolean(controlledVoice());
export const useVoiceStream = () => null;
export async function getPermission() {
  if (isControlledVoice()) return true;
  if (!browserCaptureAvailable() || !navigator.permissions) return false;
  try { return (await navigator.permissions.query({name: 'microphone' as PermissionName})).state === 'granted'; }
  catch { return false; }
}
export const requestPermission = async () => isControlledVoice() || requestBrowserMicrophone();

export async function openStore() {
  // The first asynchronous call starts the worker before the shared Store uses sync APIs.
  const warmup = await openDatabaseAsync(':memory:');
  await warmup.closeAsync();
  return new Store();
}

export function createVoiceController(
  store: Store, _stream: NativeStream | null, update: (view: VoiceView) => void, refresh: () => void,
): VoiceController {
  const production = new LocalVoiceController(store, new BrowserPcmCapture(), update, refresh);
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
    begin(settings) {
      const input = controlledVoice();
      if (active || production.busy) return false;
      if (!input) return production.begin(settings);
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
