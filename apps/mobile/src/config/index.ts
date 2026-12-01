import { AudioConfig } from '../types/audio';
import { FunASRConfig } from '../types/websocket';

export const APP_CONFIG = {
  // WebSocket 配置
  websocket: {
    // 开发环境：局域网
    development: 'ws://127.0.0.1:10095',
    // 生产环境：云端
    production: 'wss://asr.example.com',
  },

  // 音频配置
  audio: {
    sampleRate: 16000,
    channels: 1,
    encoding: 16,
  } as AudioConfig,

  // 摇杆灵敏度
  joystick: {
    threshold: 10, // 触发距离阈值
    longDistance: 0.7, // 长距离操作阈值
    maxDistance: 100, // 最大距离
  },

  // FunASR 配置
  funasr: {
    mode: 'online',
    chunkSize: [5, 10, 5] as [number, number, number],
    chunkInterval: 10,
    audioFs: 16000,
  },
};

// 根据环境选择 WebSocket URL
export const getWebSocketUrl = (): string => {
  return __DEV__
    ? APP_CONFIG.websocket.development
    : APP_CONFIG.websocket.production;
};

// 导出 FunASR 配置
export const getFunASRConfig = (): FunASRConfig => {
  return {
    url: getWebSocketUrl(),
    mode: APP_CONFIG.funasr.mode as 'online' | 'offline',
    chunkSize: APP_CONFIG.funasr.chunkSize,
    chunkInterval: APP_CONFIG.funasr.chunkInterval,
    audioFs: APP_CONFIG.funasr.audioFs,
  };
};
