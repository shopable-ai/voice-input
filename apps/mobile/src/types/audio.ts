export interface AudioConfig {
  sampleRate: number;
  channels: number;
  encoding: number;
}

export interface AudioRecorderState {
  isRecording: boolean;
  currentTime: number;
  currentMetering?: number;
  resourceState?: 'IDLE' | 'ACQUIRING' | 'RECORDING' | 'STOP_REQUESTED' | 'DRAINING' | 'RELEASED' | 'QUARANTINED' | 'DISPOSED';
  leaseId?: number;
  nativeStateUnknown?: boolean;
}

export type AudioEncoderAndroid =
  | 'aac'
  | 'aac_eld'
  | 'amr_nb'
  | 'amr_wb'
  | 'he_aac'
  | 'vorbis';

export type AudioSourceAndroid =
  | 'default'
  | 'mic'
  | 'voice_uplink'
  | 'voice_downlink'
  | 'voice_call'
  | 'camcorder'
  | 'voice_recognition'
  | 'voice_communication';
