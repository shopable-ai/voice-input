import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type PcmCause = 'interrupted' | 'microphone-permission' | 'low-disk' | 'storage' | 'background';

export type PcmRecording = {
  bytes: number;
  hash: string;
  complete: boolean;
  /** Elapsed realtime on Android, in milliseconds, when the microphone was released. */
  releaseMs?: number;
  uri: string;
  cause?: PcmCause;
};

export type PcmReader = {
  frame(frameBytes: number, flush: boolean): Uint8Array<ArrayBuffer> | null;
  close(): void;
};

type NativeReader = {
  frame(frameBytes: number, flush: boolean): ArrayBuffer | null;
  close(): void;
};

type NativeEvents = {
  pcmAvailable: { id: string; bytes: number };
  pcmInterrupted: { id: string; bytes: number; reason: number };
};

type Subscription = { remove(): void };

type NativePcm = {
  start(id: string): Promise<void>;
  stop(id: string): Promise<PcmRecording | null>;
  inspect(id: string): Promise<PcmRecording | null>;
  remove(id: string): Promise<void>;
  ids(): Promise<string[]>;
  checkSpace(): Promise<boolean>;
  openReader(id: string, bytes: number | null): NativeReader;
  addListener<K extends keyof NativeEvents>(name: K, listener: (event: NativeEvents[K]) => void): Subscription;
};

type AndroidPcm = Omit<NativePcm, 'openReader' | 'addListener' | 'start'> & {
  start(id: string, onPcm?: (bytes: number) => void, onInterrupted?: (cause: PcmCause) => void): Promise<void>;
  read(recording: PcmRecording): PcmReader;
  openLive(id: string): PcmReader;
};

const causes: Partial<Record<number, PcmCause>> = {
  1: 'interrupted',
  2: 'microphone-permission',
  3: 'low-disk',
  4: 'storage',
  5: 'background',
};

function reader(source: NativeReader): PcmReader {
  return {
    frame(frameBytes, flush) {
      if (!Number.isInteger(frameBytes) || frameBytes < 2 || frameBytes > 0x7fffffff || frameBytes % 2 !== 0) {
        throw Error('invalid-pcm-size');
      }
      const buffer = source.frame(frameBytes, flush);
      return buffer === null ? null : new Uint8Array(buffer);
    },
    close: () => source.close(),
  };
}

function bind(native: NativePcm): AndroidPcm {
  const listeners = new Map<string, Subscription[]>();
  const detach = (id: string, subscriptions: Subscription[] | undefined) => {
    if (!subscriptions || listeners.get(id) !== subscriptions) return;
    listeners.delete(id);
    for (const subscription of subscriptions) subscription.remove();
  };
  return {
    async start(id, onPcm, onInterrupted) {
      if (listeners.has(id)) throw Error('native-capture-busy');
      const subscriptions: Subscription[] = [];
      listeners.set(id, subscriptions);
      try {
        if (onPcm) subscriptions.push(native.addListener('pcmAvailable', event => {
          if (event.id === id && listeners.get(id) === subscriptions) onPcm(event.bytes);
        }));
        subscriptions.push(native.addListener('pcmInterrupted', event => {
          if (event.id !== id || listeners.get(id) !== subscriptions) return;
          detach(id, subscriptions);
          onInterrupted?.(causes[event.reason] ?? 'interrupted');
        }));
        await native.start(id);
      } catch (error) {
        detach(id, subscriptions);
        throw error;
      }
    },
    async stop(id) {
      const subscriptions = listeners.get(id);
      try { return await native.stop(id); }
      finally { detach(id, subscriptions); }
    },
    inspect: id => native.inspect(id),
    async remove(id) {
      const subscriptions = listeners.get(id);
      await native.remove(id);
      detach(id, subscriptions);
    },
    ids: () => native.ids(),
    checkSpace: () => native.checkSpace(),
    read(recording) {
      const filename = recording.uri.slice(recording.uri.lastIndexOf('/') + 1);
      const id = /^([A-Za-z0-9][A-Za-z0-9_-]{0,127})[.](?:pcm|part)$/.exec(filename)?.[1];
      if (!id) throw Error('invalid-recording-uri');
      return reader(native.openReader(id, recording.bytes));
    },
    openLive: id => reader(native.openReader(id, null)),
  };
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativePcm>('VoiceRecordingNative') : null;
export const androidPcm: AndroidPcm | null = native ? bind(native) : null;
