import { openDatabaseAsync } from 'expo-sqlite';
import type { NativeStream } from './capture';
import type { VoiceView } from './controller';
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
export const getPermission = async () => isControlledVoice();
export const requestPermission = getPermission;

export async function openStore() {
  // The first asynchronous call starts the worker before the shared Store uses sync APIs.
  const warmup = await openDatabaseAsync(':memory:');
  await warmup.closeAsync();
  return new Store();
}

export function createVoiceController(
  _store: Store, _stream: NativeStream | null, update: (view: VoiceView) => void,
): VoiceController {
  let active: { input: ControlledVoice } | undefined;
  async function end(format: Format, interrupted = false) {
    if (!active) return;
    const { input } = active;
    active = undefined;
    input.finish(format, interrupted);
    update({ phase: format === 'cancel' ? 'cancelled' : 'idle', text: '', message: format === 'cancel' ? '已取消本段' : '' });
  }
  return {
    get busy() { return Boolean(active); },
    begin() {
      const input = controlledVoice();
      if (active || !input) return false;
      const session = { input };
      active = session;
      input.start(view => { if (active === session) update(view); });
      return true;
    },
    finish: end,
    cancel: () => end('cancel', true),
    dispose: () => end('cancel', true),
  };
}
