import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { Joystick } from '../../components/Joystick';
import { MarkdownEditor } from '../../components/MarkdownEditor';
import { RecordingIndicator } from '../../components/RecordingIndicator';
import { RealtimeText } from '../../components/RealtimeText';
import { WebSocketService } from '../../services/WebSocketService';
import { AudioService } from '../../services/AudioService';
import { getFunASRConfig, APP_CONFIG } from '../../config';
import { JoystickGesture } from '../../types/direction';
import { FunASRResult } from '../../types/websocket';
import { generateMarkdownContent } from '../../utils/markdown';

export const HomeScreen: React.FC = () => {
  const [markdownContent, setMarkdownContent] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [partialText, setPartialText] = useState('');
  const [confirmedText, setConfirmedText] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [currentGesture, setCurrentGesture] = useState<JoystickGesture | null>(null);

  const wsServiceRef = useRef<WebSocketService | null>(null);
  const audioServiceRef = useRef<AudioService | null>(null);

  useEffect(() => {
    // 初始化服务
    const wsConfig = getFunASRConfig();
    wsServiceRef.current = new WebSocketService(wsConfig);
    audioServiceRef.current = new AudioService(APP_CONFIG.audio);

    // 设置 WebSocket 回调
    wsServiceRef.current.onResult(handleRecognitionResult);
    wsServiceRef.current.onStateChange((state) => {
      setIsConnected(state.connected);
      if (state.error) {
        Alert.alert('连接错误', state.error);
      }
    });

    // 连接 WebSocket
    wsServiceRef.current.connect().catch((error) => {
      console.error('[HomeScreen] WebSocket 连接失败:', error);
      Alert.alert('连接失败', '无法连接到语音识别服务');
    });

    return () => {
      // 清理资源
      if (wsServiceRef.current) {
        wsServiceRef.current.close();
      }
      if (audioServiceRef.current) {
        audioServiceRef.current.dispose();
      }
    };
  }, []);

  const handleRecognitionResult = (result: FunASRResult) => {
    if (result.is_final) {
      // 最终结果
      setConfirmedText(result.text);
      setPartialText('');
    } else {
      // 部分结果（实时预览）
      setPartialText(result.text);
    }
  };

  const handleJoystickStart = async () => {
    console.log('[HomeScreen] 开始录音');
    setIsRecording(true);
    setPartialText('');
    setConfirmedText('');
    setCurrentGesture(null);

    try {
      // 开始录音
      await audioServiceRef.current?.startRecording();
    } catch (error) {
      console.error('[HomeScreen] 开始录音失败:', error);
      Alert.alert('录音失败', '无法启动录音功能');
      setIsRecording(false);
    }
  };

  const handleJoystickMove = (gesture: JoystickGesture) => {
    setCurrentGesture(gesture);
  };

  const handleJoystickEnd = async (gesture: JoystickGesture) => {
    console.log('[HomeScreen] 停止录音', gesture);
    setIsRecording(false);

    try {
      // 停止录音
      await audioServiceRef.current?.stopRecording();
      wsServiceRef.current?.sendEndSignal();

      // 处理方向操作
      const finalText = confirmedText || partialText;
      if (gesture.direction && finalText) {
        const newContent = generateMarkdownContent(
          gesture.direction,
          gesture.distance,
          finalText,
          markdownContent,
        );

        if (newContent === 'CLEAR_ALL') {
          setMarkdownContent('');
        } else if (newContent === 'DELETE_LINE') {
          const lines = markdownContent.split('\n');
          lines.pop();
          setMarkdownContent(lines.join('\n'));
        } else if (newContent === 'DELETE_CHAR') {
          setMarkdownContent(markdownContent.slice(0, -1));
        } else if (newContent === '') {
          // 取消输入
          console.log('[HomeScreen] 取消输入');
        } else {
          setMarkdownContent(markdownContent + newContent);
        }
      } else if (finalText && !gesture.direction) {
        // 无方向操作，直接追加文本
        setMarkdownContent(markdownContent + '\n\n' + finalText);
      }

      // 清空状态
      setPartialText('');
      setConfirmedText('');
      setCurrentGesture(null);
    } catch (error) {
      console.error('[HomeScreen] 停止录音失败:', error);
      Alert.alert('停止录音失败', '无法停止录音');
    }
  };

  const handleClearContent = () => {
    Alert.alert('清空内容', '确定要清空所有内容吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '确定',
        style: 'destructive',
        onPress: () => setMarkdownContent(''),
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>FunASR 语音识别</Text>
        <View style={styles.statusContainer}>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: isConnected ? '#4CAF50' : '#F44336' },
            ]}
          />
          <Text style={styles.statusText}>
            {isConnected ? '已连接' : '未连接'}
          </Text>
        </View>
      </View>

      <View style={styles.content}>
        {/* Markdown 编辑器 */}
        <View style={styles.editorContainer}>
          <MarkdownEditor
            value={markdownContent}
            onChange={setMarkdownContent}
            theme="dark"
          />
        </View>

        {/* 实时文本显示 */}
        <View style={styles.realtimeContainer}>
          <RecordingIndicator isRecording={isRecording} />
          <RealtimeText
            partialText={partialText}
            confirmedText={confirmedText}
            isRecording={isRecording}
          />
        </View>

        {/* 虚拟摇杆 */}
        <View style={styles.joystickContainer}>
          <Joystick
            size={300}
            onStart={handleJoystickStart}
            onMove={handleJoystickMove}
            onEnd={handleJoystickEnd}
            disabled={!isConnected}
          />
        </View>

        {/* 操作按钮 */}
        <View style={styles.buttonContainer}>
          <TouchableOpacity
            style={styles.button}
            onPress={handleClearContent}>
            <Text style={styles.buttonText}>清空</Text>
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#121212',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: '#1E1E1E',
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFF',
  },
  statusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusText: {
    fontSize: 14,
    color: '#AAA',
  },
  content: {
    flex: 1,
    padding: 16,
  },
  editorContainer: {
    flex: 1,
    backgroundColor: '#1E1E1E',
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 16,
  },
  realtimeContainer: {
    marginBottom: 16,
  },
  joystickContainer: {
    alignItems: 'center',
    marginBottom: 16,
  },
  buttonContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  button: {
    backgroundColor: '#F44336',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    minWidth: 100,
    alignItems: 'center',
  },
  buttonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
