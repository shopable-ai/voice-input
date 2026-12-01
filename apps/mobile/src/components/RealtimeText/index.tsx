import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';

interface RealtimeTextProps {
  partialText?: string;
  confirmedText?: string;
  isRecording: boolean;
}

export const RealtimeText: React.FC<RealtimeTextProps> = ({
  partialText = '',
  confirmedText = '',
  isRecording,
}) => {
  const displayText = confirmedText || partialText || '等待口述...';

  if (!isRecording && !partialText && !confirmedText) {
    return null;
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.contentContainer}>
        <Text style={styles.text}>{displayText}</Text>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    maxHeight: 150,
    backgroundColor: 'rgba(100, 181, 246, 0.1)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(100, 181, 246, 0.3)',
    marginVertical: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    flexGrow: 1,
  },
  text: {
    fontSize: 16,
    color: '#333',
    lineHeight: 24,
  },
});
