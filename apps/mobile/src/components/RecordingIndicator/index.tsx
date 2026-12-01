import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
} from 'react-native-reanimated';

interface RecordingIndicatorProps {
  isRecording: boolean;
  text?: string;
}

export const RecordingIndicator: React.FC<RecordingIndicatorProps> = ({
  isRecording,
  text = '正在聆听...',
}) => {
  const opacity = useSharedValue(1);
  const scale = useSharedValue(1);

  useEffect(() => {
    if (isRecording) {
      // 呼吸灯动画
      opacity.value = withRepeat(
        withSequence(
          withTiming(0.3, { duration: 750 }),
          withTiming(1, { duration: 750 }),
        ),
        -1,
        false,
      );

      scale.value = withRepeat(
        withSequence(
          withTiming(1.2, { duration: 750 }),
          withTiming(1, { duration: 750 }),
        ),
        -1,
        false,
      );
    } else {
      opacity.value = 1;
      scale.value = 1;
    }
  }, [isRecording]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  if (!isRecording) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.indicator, animatedStyle]}>
        <View style={styles.dot} />
      </Animated.View>
      <Text style={styles.text}>{text}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(76, 175, 80, 0.1)',
    borderRadius: 8,
    marginVertical: 8,
  },
  indicator: {
    marginRight: 12,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#4CAF50',
    shadowColor: '#4CAF50',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 8,
    elevation: 8,
  },
  text: {
    fontSize: 16,
    color: '#4CAF50',
    fontWeight: '500',
  },
});
