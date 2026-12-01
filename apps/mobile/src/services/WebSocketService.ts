import {
  FunASRConfig,
  FunASRInitMessage,
  FunASRResult,
  WebSocketState,
} from '../types/websocket';

export type WebSocketCallback = (result: FunASRResult) => void;
export type StateCallback = (state: WebSocketState) => void;

/**
 * WebSocket 通信服务
 */
export class WebSocketService {
  private ws: WebSocket | null = null;
  private config: FunASRConfig;
  private reconnectInterval = 5000;
  private maxReconnectAttempts = 5;
  private reconnectAttempts = 0;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private onResultCallback: WebSocketCallback | null = null;
  private onStateChangeCallback: StateCallback | null = null;
  private state: WebSocketState = {
    connected: false,
    connecting: false,
    error: null,
  };

  constructor(config: FunASRConfig) {
    this.config = config;
  }

  /**
   * 连接到 WebSocket
   */
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }

      this.updateState({ connecting: true, error: null });

      try {
        this.ws = new WebSocket(this.config.url);

        this.ws.onopen = () => {
          console.log('[WebSocket] 连接已建立');
          this.reconnectAttempts = 0;
          this.updateState({ connected: true, connecting: false, error: null });
          this.sendInitMessage();
          this.startHeartbeat();
          resolve();
        };

        this.ws.onmessage = (event) => {
          try {
            const result: FunASRResult = JSON.parse(event.data);
            if (result.text && this.onResultCallback) {
              this.onResultCallback(result);
            }
          } catch (error) {
            console.error('[WebSocket] 解析消息失败:', error);
          }
        };

        this.ws.onerror = (error) => {
          console.error('[WebSocket] 错误:', error);
          this.updateState({
            connected: false,
            connecting: false,
            error: 'WebSocket 连接错误',
          });
          reject(error);
        };

        this.ws.onclose = () => {
          console.log('[WebSocket] 连接已关闭');
          this.updateState({ connected: false, connecting: false, error: null });
          this.stopHeartbeat();
          this.attemptReconnect();
        };
      } catch (error) {
        console.error('[WebSocket] 创建连接失败:', error);
        this.updateState({
          connected: false,
          connecting: false,
          error: '无法创建 WebSocket 连接',
        });
        reject(error);
      }
    });
  }

  /**
   * 发送初始化消息
   */
  private sendInitMessage() {
    const initMsg: FunASRInitMessage = {
      mode: this.config.mode,
      chunk_size: this.config.chunkSize,
      wav_name: 'stream',
      is_speaking: true,
      chunk_interval: this.config.chunkInterval,
      audio_fs: this.config.audioFs,
    };

    this.send(JSON.stringify(initMsg));
  }

  /**
   * 发送音频数据
   */
  sendAudioData(audioData: ArrayBuffer) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(audioData);
    } else {
      console.warn('[WebSocket] 未连接，无法发送音频数据');
    }
  }

  /**
   * 发送结束信号
   */
  sendEndSignal() {
    const endMsg = { is_speaking: false };
    this.send(JSON.stringify(endMsg));
  }

  /**
   * 发送消息
   */
  private send(message: string | ArrayBuffer) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(message);
    } else {
      console.warn('[WebSocket] 未连接，无法发送消息');
    }
  }

  /**
   * 关闭连接
   */
  close() {
    this.stopHeartbeat();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.updateState({ connected: false, connecting: false, error: null });
  }

  /**
   * 尝试重连
   */
  private attemptReconnect() {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      setTimeout(() => {
        this.reconnectAttempts++;
        console.log(
          `[WebSocket] 尝试重连 (${this.reconnectAttempts}/${this.maxReconnectAttempts})`,
        );
        this.connect().catch((error) => {
          console.error('[WebSocket] 重连失败:', error);
        });
      }, this.reconnectInterval);
    } else {
      console.error('[WebSocket] 已达到最大重连次数');
      this.updateState({
        connected: false,
        connecting: false,
        error: '无法连接到服务器',
      });
    }
  }

  /**
   * 启动心跳检测
   */
  private startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send(JSON.stringify({ type: 'ping' }));
      }
    }, 30000);
  }

  /**
   * 停止心跳检测
   */
  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * 更新状态
   */
  private updateState(partialState: Partial<WebSocketState>) {
    this.state = { ...this.state, ...partialState };
    if (this.onStateChangeCallback) {
      this.onStateChangeCallback(this.state);
    }
  }

  /**
   * 设置结果回调
   */
  onResult(callback: WebSocketCallback) {
    this.onResultCallback = callback;
  }

  /**
   * 设置状态变化回调
   */
  onStateChange(callback: StateCallback) {
    this.onStateChangeCallback = callback;
  }

  /**
   * 获取当前状态
   */
  getState(): WebSocketState {
    return this.state;
  }
}
