import AudioRecorderPlayer, {
  AVEncoderAudioQualityIOSType,
  AVEncodingOption,
  AudioEncoderAndroidType,
  AudioSourceAndroidType,
} from 'react-native-audio-recorder-player';
import { Platform } from 'react-native';
import { AudioConfig, AudioRecorderState } from '../types/audio';

export type AudioDataCallback = (data: ArrayBuffer) => void;
export type StateCallback = (state: AudioRecorderState) => void;

/**
 * 音频录制服务
 */
export class AudioService {
  private audioRecorderPlayer: AudioRecorderPlayer;
  private config: AudioConfig;
  private isRecording = false;
  private onAudioDataCallback: AudioDataCallback | null = null;
  private onStateChangeCallback: StateCallback | null = null;
  private recordingState: AudioRecorderState = {
    isRecording: false,
    currentTime: 0,
  };

  constructor(config: AudioConfig) {
    this.audioRecorderPlayer = new AudioRecorderPlayer();
    this.config = config;
  }

  /**
   * 开始录音
   */
  async startRecording(): Promise<void> {
    if (this.isRecording) {
      console.warn('[AudioService] 已在录音中');
      return;
    }

    try {
      const audioSet = this.getAudioConfig();
      const uri = await this.audioRecorderPlayer.startRecorder(undefined, audioSet);

      console.log('[AudioService] 开始录音:', uri);
      this.isRecording = true;
      this.updateState({ isRecording: true, currentTime: 0 });

      // 监听录音数据
      this.audioRecorderPlayer.addRecordBackListener((e) => {
        this.updateState({
          isRecording: true,
          currentTime: e.currentPosition,
          currentMetering: e.currentMetering,
        });

        // TODO: 将音频数据转换为 PCM 格式并发送
        // 这里需要原生模块支持实时获取音频数据
        if (this.onAudioDataCallback) {
          // this.onAudioDataCallback(audioData);
        }
      });
    } catch (error) {
      console.error('[AudioService] 开始录音失败:', error);
      this.isRecording = false;
      this.updateState({ isRecording: false, currentTime: 0 });
      throw error;
    }
  }

  /**
   * 停止录音
   */
  async stopRecording(): Promise<string> {
    if (!this.isRecording) {
      console.warn('[AudioService] 未在录音中');
      return '';
    }

    try {
      const result = await this.audioRecorderPlayer.stopRecorder();
      this.audioRecorderPlayer.removeRecordBackListener();

      console.log('[AudioService] 停止录音:', result);
      this.isRecording = false;
      this.updateState({ isRecording: false, currentTime: 0 });

      return result;
    } catch (error) {
      console.error('[AudioService] 停止录音失败:', error);
      throw error;
    }
  }

  /**
   * 获取音频配置
   */
  private getAudioConfig() {
    if (Platform.OS === 'ios') {
      return {
        AVEncoderAudioQualityKeyIOS: AVEncoderAudioQualityIOSType.high,
        AVNumberOfChannelsKeyIOS: this.config.channels,
        AVFormatIDKeyIOS: AVEncodingOption.lpcm,
        AVSampleRateKeyIOS: this.config.sampleRate,
      };
    } else {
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

  /**
   * 更新状态
   */
  private updateState(state: AudioRecorderState) {
    this.recordingState = state;
    if (this.onStateChangeCallback) {
      this.onStateChangeCallback(state);
    }
  }

  /**
   * 设置音频数据回调
   */
  onAudioData(callback: AudioDataCallback) {
    this.onAudioDataCallback = callback;
  }

  /**
   * 设置状态变化回调
   */
  onStateChange(callback: StateCallback) {
    this.onStateChangeCallback = callback;
  }

  /**
   * 获取录音状态
   */
  getState(): AudioRecorderState {
    return this.recordingState;
  }

  /**
   * 清理资源
   */
  dispose() {
    if (this.isRecording) {
      this.stopRecording();
    }
  }
}
