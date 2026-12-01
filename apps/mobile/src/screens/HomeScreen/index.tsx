import React, { useState } from 'react';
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
import { JoystickGesture } from '../../types/direction';

export const HomeScreen: React.FC = () => {
  const [markdownContent, setMarkdownContent] = useState('');
  // Migration starter: no verified provider/PCM bridge, segment finalizer or durable journal.
  // Keep the existing layout and manual editor. Fail closed instead of exposing
  // partial text as a committed utterance or running destructive swipe actions.
  const isRecording = false;
  const isConnected = false;
  const partialText = '';
  const confirmedText = '';
  const handleJoystickStart = () => {
    Alert.alert('语音输入暂不可用', '真实音频采集与最终识别尚未接通。');
  };
  const handleJoystickMove = (_gesture: JoystickGesture) => {};
  const handleJoystickEnd = (_gesture: JoystickGesture) => {};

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
