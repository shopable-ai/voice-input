import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

type NativeBridge = { discoverAsrBonjour(): Promise<unknown> };

const native = Platform.OS === 'android' && Number(Platform.Version) >= 31
  ? requireOptionalNativeModule<NativeBridge>('VoiceReceiverNative') : null;
export const asrBonjourAvailable = typeof native?.discoverAsrBonjour === 'function';

function abortError(): Error {
  const error = new Error('asr-discovery-cancelled');
  error.name = 'AbortError';
  return error;
}

export async function discoverAsrBonjour(signal: AbortSignal): Promise<unknown> {
  if (signal.aborted) throw abortError();
  if (typeof native?.discoverAsrBonjour !== 'function') return { version: 1, services: [] };

  let onAbort: (() => void) | undefined;
  try {
    const directory = await new Promise<unknown>((resolve, reject) => {
      onAbort = () => reject(abortError());
      signal.addEventListener('abort', onAbort, { once: true });
      native.discoverAsrBonjour().then(resolve, reject);
    });
    if (signal.aborted) throw abortError();
    return directory;
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}
