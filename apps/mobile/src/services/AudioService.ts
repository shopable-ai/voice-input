import AudioRecorderPlayer, {
  AVEncoderAudioQualityIOSType, AVEncodingOption,
  AudioEncoderAndroidType, AudioSourceAndroidType,
} from 'react-native-audio-recorder-player';
import {Platform} from 'react-native';
import {AudioConfig, AudioRecorderState} from '../types/audio';
import {CaptureLease} from './resourceLifecycle';

export type AudioDataCallback = (data: ArrayBuffer) => void;
export type StateCallback = (state: AudioRecorderState) => void;

// Native recorder may be shared across instances. Unknown stop does not unlock it.
const nativeRegistry: {owner: object | null} = {owner: null};

/** File recorder only. Meter callbacks are not PCM frames. */
export class AudioService {
  private readonly audioRecorderPlayer = new AudioRecorderPlayer();
  private readonly lease: CaptureLease;
  readonly supportsStreamingPCM = false;
  constructor(private readonly config: AudioConfig) {
    this.lease = new CaptureLease({
      start: () => this.audioRecorderPlayer.startRecorder(undefined, this.getAudioConfig()),
      stop: () => this.audioRecorderPlayer.stopRecorder(),
      listen: cb => this.audioRecorderPlayer.addRecordBackListener(cb),
      unlisten: () => this.audioRecorderPlayer.removeRecordBackListener(),
    }, nativeRegistry);
  }
  startRecording(): Promise<void> { return this.lease.start(); }
  stopRecording(): Promise<string> { return this.lease.stop(); }
  onAudioData(_callback: AudioDataCallback): never {
    throw new Error('PCM streaming unsupported by the file recorder');
  }
  onStateChange(callback: StateCallback): void { this.lease.observer = callback; }
  getState(): AudioRecorderState { return this.lease.state; }
  dispose(): Promise<void> { return this.lease.dispose(); }

  private getAudioConfig() {
    if (Platform.OS === 'ios') {
      return {
        AVEncoderAudioQualityKeyIOS: AVEncoderAudioQualityIOSType.high,
        AVNumberOfChannelsKeyIOS: this.config.channels,
        AVFormatIDKeyIOS: AVEncodingOption.lpcm,
        AVSampleRateKeyIOS: this.config.sampleRate,
      };
    }
    return {
      AudioEncoderAndroid: AudioEncoderAndroidType.AAC,
      AudioSourceAndroid: AudioSourceAndroidType.MIC,
      AudioSamplingRate: this.config.sampleRate,
      AudioChannels: this.config.channels,
      AudioEncodingBitRate: 16000,
      AudioEncoding: this.config.encoding,
    };
  }
}
