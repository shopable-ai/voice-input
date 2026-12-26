import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { RecoveryReason, RecoveryRecording } from './androidRecoveryTypes';
import {xfyunFailureMessages} from './xfyunSocket';
import { languageTags, translate, type Locale } from './i18n';

const reasons: Record<RecoveryReason, string> = {
  ...xfyunFailureMessages,
  timeout: '识别超时，未收到结果',
  disconnected: '识别服务连接断开',
  overloaded: '识别服务拥塞',
  restarted: '应用重启，识别未完成',
  interrupted: '录音中断',
  expired: '原音已过保留期限',
  'low-storage': '设备存储空间不足',
  microphone: '麦克风权限中断',
  authorization: '识别服务未授权',
  'route-changed': '识别服务地址或语言已更改',
  'no-audio': '没有有效的录音',
  'no-speech': '未识别到语音，可重试或重说',
  recognition: '识别未完成',
  'write-failed': '本段未能写入文稿',
  'document-changed': '文稿已更改，无法按原位置写入',
};

const audioLabels: Record<RecoveryRecording['audio'], string> = {
  saved: '原音已保留',
  partial: '已保留部分原音',
  missing: '原音不可用',
};

function nextStep(row: RecoveryRecording) {
  if (row.audio === 'missing') return '无法重试';
  if (row.retryBlockedBy === 'route-changed') return '恢复原服务设置并授权后可重试';
  if (row.retryBlockedBy === 'authorization') return '授权原识别服务后可重试';
  return '';
}

type Props = {
  rows: RecoveryRecording[];
  locale: Locale;
  onRetry: (id: string) => void;
  onDiscard: (recording: RecoveryRecording) => void;
  discardFocus?: { id: string; ref: React.Ref<React.ComponentRef<typeof View>> };
  error: string;
};

export function PendingRecordings({ rows, locale, onRetry, onDiscard, discardFocus, error }: Props) {
  const language = languageTags[locale];
  const t = (key: string) => translate(locale, key);
  return <View testID="voice-settings-pending-recordings" style={styles.section}>
    <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.heading}>{t('待处理录音')}</Text>
    {!!error && <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t(error)}</Text>}
    {rows.map(row => {
      const title = t('第 {number} 段').replace('{number}', String(row.seq));
      const step = nextStep(row);
      const retryLabel = t(row.computerIntent ? '重试并保存到本地文稿' : '重试这一段');
      const expires = row.audio !== 'missing' && row.expiresAt > 0
        ? new Date(row.expiresAt).toLocaleString(language, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
      return <View key={row.id} testID={'pending-recording-' + row.seq} style={styles.recording}>
        <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.segment}>{title}</Text>
        {row.reason && <Text testID={'pending-recording-reason-' + row.seq} accessibilityLanguage={language} style={styles.detail}>{t(reasons[row.reason])}</Text>}
        <Text testID={'pending-recording-audio-' + row.seq} accessibilityLanguage={language} style={styles.detail}>{t(audioLabels[row.audio])}</Text>
        {!!step && <Text accessibilityLanguage={language} style={styles.detail}>{t(step)}</Text>}
        {!!expires && <Text accessibilityLanguage={language} style={styles.expiry}>{t('原音保留至 {time}').replace('{time}', expires)}</Text>}
        <View style={styles.actions}>
          {!step && <Pressable testID={'pending-recording-retry-' + row.seq} accessibilityRole="button" accessibilityLanguage={language}
            accessibilityLabel={retryLabel + ' · ' + title} style={styles.action} onPress={() => onRetry(row.id)}>
            <Text style={styles.link}>{retryLabel}</Text>
          </Pressable>}
          <Pressable ref={discardFocus?.id === row.id ? discardFocus.ref : undefined} testID={'pending-recording-discard-' + row.seq}
            accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('放弃录音') + ' · ' + title}
            style={styles.action} onPress={() => onDiscard(row)}>
            <Text style={styles.detail}>{t('放弃录音')}</Text>
          </Pressable>
        </View>
      </View>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 7, marginBottom: 16 },
  recording: { borderWidth: 1, borderColor: '#dae5df', borderRadius: 8, paddingHorizontal: 12, paddingTop: 10, gap: 3 },
  heading: { color: '#263e36', fontWeight: '700', fontSize: 16 },
  segment: { color: '#263e36', fontWeight: '600', fontSize: 14 },
  detail: { color: '#4c665c', fontSize: 14 },
  error: { color: '#95332c', fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
  action: { minWidth: 48, minHeight: 48, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 8 },
  expiry: { color: '#4c665c', fontSize: 12, marginTop: 3 },
  link: { color: '#086b5e', fontWeight: '600', fontSize: 14 },
});
