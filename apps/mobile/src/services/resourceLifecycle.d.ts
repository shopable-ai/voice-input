import {FunASRConfig, FunASRResult, WebSocketState} from '../types/websocket';
import {AudioRecorderState} from '../types/audio';
export interface TransportOutcome {
  status: 'accepted-by-transport' | 'rejected' | 'uncertain';
  generation: number;
  reason?: string;
}
export class ConnectionLease {
  constructor(config: FunASRConfig, runtime: {
    createSocket: (url: string) => WebSocket;
    setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
  });
  resultObserver: ((result: FunASRResult, generation: number) => void) | null;
  stateObserver: ((state: WebSocketState) => void) | null;
  state: WebSocketState;
  connect(): Promise<number>;
  sendAudioData(data: ArrayBuffer, generation: number): TransportOutcome;
  sendEndSignal(generation: number): TransportOutcome;
  close(): void;
  dispose(): void;
}
export class CaptureLease {
  constructor(driver: {
    start: () => Promise<string>;
    stop: () => Promise<string>;
    listen: (cb: (event: {currentPosition: number; currentMetering?: number}) => void) => unknown;
    unlisten: () => unknown;
  }, registry: {owner: object | null});
  observer: ((state: AudioRecorderState) => void) | null;
  state: AudioRecorderState;
  start(): Promise<void>;
  stop(): Promise<string>;
  dispose(): Promise<void>;
}
