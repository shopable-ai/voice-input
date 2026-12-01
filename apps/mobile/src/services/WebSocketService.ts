import {ConnectionLease, TransportOutcome} from './resourceLifecycle';
import {FunASRConfig, FunASRResult, WebSocketState} from '../types/websocket';

export type WebSocketCallback = (result: FunASRResult, generation: number) => void;
export type StateCallback = (state: WebSocketState) => void;
export type SendOutcome = TransportOutcome;

/** One socket generation owns its callbacks. Reconnect never replays audio. */
export class WebSocketService {
  private readonly lease: ConnectionLease;
  constructor(config: FunASRConfig) {
    this.lease = new ConnectionLease(config, {
      createSocket: url => new WebSocket(url),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: id => clearTimeout(id),
    });
  }
  connect(): Promise<number> { return this.lease.connect(); }
  sendAudioData(data: ArrayBuffer, generation: number): SendOutcome {
    return this.lease.sendAudioData(data, generation);
  }
  sendEndSignal(generation: number): SendOutcome { return this.lease.sendEndSignal(generation); }
  close(): void { this.lease.close(); }
  dispose(): void { this.lease.dispose(); }
  onResult(callback: WebSocketCallback): void { this.lease.resultObserver = callback; }
  onStateChange(callback: StateCallback): void { this.lease.stateObserver = callback; }
  getState(): WebSocketState { return this.lease.state; }
}
