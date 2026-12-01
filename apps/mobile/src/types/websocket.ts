export interface FunASRConfig {
  url: string;
  mode: 'online' | 'offline';
  chunkSize: [number, number, number];
  chunkInterval: number;
  audioFs: number;
}

export interface FunASRInitMessage {
  mode: string;
  chunk_size: [number, number, number];
  wav_name: string;
  is_speaking: boolean;
  chunk_interval: number;
  audio_fs: number;
}

export interface FunASRResult {
  text: string;
  is_final: boolean;
  timestamp?: number;
  error?: string;
  mode?: string;
}

export interface WebSocketState {
  connected: boolean;
  connecting: boolean;
  error: string | null;
}

export type WebSocketEventType = 'open' | 'close' | 'error' | 'message';
