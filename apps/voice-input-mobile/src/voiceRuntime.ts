import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { WavDriver, type NativeStream } from './capture';
import { LocalVoiceController, type VoiceView } from './controller';
import type { Format } from './core';
import { Store, type Settings } from './storage';

export interface VoiceController {
  readonly busy: boolean;
  begin(settings: Settings): boolean;
  setFormat?(format: Format): void;
  finish(format: Format): Promise<void>;
  cancel(): Promise<void>;
  dispose(): Promise<void>;
}

export const isBrowser = false;
export const isControlledVoice = () => false;
export const useVoiceStream = () => useAudioStream({ sampleRate: 16000, channels: 1, encoding: 'int16' }).stream;
export const openStore = async () => new Store();
export const getPermission = async () => (await getRecordingPermissionsAsync()).granted;
export const requestPermission = async () => (await requestRecordingPermissionsAsync()).granted;

export function createVoiceController(
  store: Store, stream: NativeStream, update: (view: VoiceView) => void, refresh: () => void,
): VoiceController {
  return new LocalVoiceController(store, new WavDriver(stream), update, refresh);
}
