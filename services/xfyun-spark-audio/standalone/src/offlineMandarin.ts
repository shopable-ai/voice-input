interface NativeDecoder {
  cancel(): Promise<void>;
  prepare(): Promise<void>;
  recognize(pcm: Uint8Array): Promise<string>;
}

function decoder() {
  const {requireOptionalNativeModule} = require('expo-modules-core') as typeof import('expo-modules-core');
  const engine = requireOptionalNativeModule<NativeDecoder>('VoiceOfflineNative');
  if (!engine) throw Error('offline-model-unavailable');
  return engine;
}

export async function prepareOffline() {
  await decoder().prepare();
}

export async function transcribeOffline(pcm: Uint8Array, signal: AbortSignal) {
  if (signal.aborted) throw Error('cancelled');
  const engine = decoder();
  const abort = () => { void engine.cancel().catch(() => {}); };
  signal.addEventListener('abort', abort, {once:true});
  try {
    const text = await engine.recognize(pcm);
    if (signal.aborted) throw Error('cancelled');
    return text;
  } finally { signal.removeEventListener('abort', abort); }
}
