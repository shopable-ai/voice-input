import React from 'react';
import {Platform, Pressable, StyleSheet, Text, View} from 'react-native';
import {matchesReceiverLane, sameReceiverLane, type Delivery, type DeliveryAction, type ReceiverLane, type ReceiverPreview} from './receiverDelivery';
import {canRecoverDeliveryText, receiverActionNeedsTarget, receiverDeliveryActions, receiverDeliveryStatus} from './receiverDeliveryActions';

type Props = {
  t: (value: string) => string;
  language: string;
  entry: Delivery | null;
  segment: ReceiverPreview | null;
  waitingPreview?: ReceiverPreview;
  receiver: ReceiverLane | null;
  headingRef: React.Ref<React.ComponentRef<typeof View>>;
  sendBlock?: string;
  busy: boolean;
  controlsLocked?: boolean;
  reauthorize: boolean;
  error: string | undefined;
  onAction(action: DeliveryAction): void;
  onDiscard(): void;
  onCancelPending?(): void;
  onCopy(payload: string): void;
};

const web = Platform.OS === 'web';

export function ReceiverDeliveryPanel({t, language, entry, segment, waitingPreview, receiver, headingRef, sendBlock, busy, controlsLocked, reauthorize, error, onAction, onDiscard, onCancelPending, onCopy}: Props) {
  const preview = segment ?? waitingPreview;
  if (!entry && !preview && !error && !busy) return null;
  const sameLane = entry ? matchesReceiverLane(entry, receiver) : !segment || sameReceiverLane(segment.lane, receiver);
  const available = sameLane && !reauthorize;
  const message = receiverDeliveryStatus({entry, segment}, busy, !available, sendBlock, web || !!entry?.wire.invocationId);
  const applied = entry?.receipt?.state === 'APPLIED';
  const displayStatus = busy ? message : error ?? (waitingPreview ? '请先处理上次未确认的投递' : message);

  const actions = receiver && available && !applied ? receiverDeliveryActions({entry, segment}) : [];
  const canCopyOriginal = canRecoverDeliveryText(entry);
  const panelVoice = entry?.target?.kind === 'opendesk-panel' && entry.wire.kind === 'segment';
  function button(label: string, onPress: () => void, disabled = busy) {
    const unavailable = disabled || !!controlsLocked;
    return <Pressable key={label} accessibilityRole="button" accessibilityLanguage={language} disabled={unavailable} accessibilityState={{disabled:unavailable}}
      style={({pressed}) => [styles.button, (unavailable || pressed) && styles.dim]} onPress={onPress}>
      <Text style={styles.buttonText}>{t(label)}</Text>
    </Pressable>;
  }
  return <View style={styles.panel} testID="receiver-delivery">
    <View ref={headingRef} tabIndex={web ? -1 : undefined}>
      {displayStatus ? <Text testID="receiver-delivery-status" role="status" accessibilityLiveRegion="polite" accessibilityLanguage={language}
        style={error ? styles.error : styles.detail}>{t(displayStatus)}</Text> : null}
    </View>
    {preview && <View testID="receiver-delivery-preview" style={styles.previewGroup}>
      <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.heading}>{t('Markdown 源文')}</Text>
      <Text testID="receiver-preview-body" selectable style={[styles.preview, web && styles.wrap]}>{preview.payload}</Text>
      <View style={styles.actions}>
        {!entry && actions.includes('send') && button('发送到电脑', () => onAction('send'), busy || !!sendBlock)}
        {(preview.directFocusedInput || preview.target?.invocationId) && button('复制待确认文字', () => onCopy(preview.payload))}
        {button(preview.purpose === 'draft' ? '取消发送' : '丢弃本段', onDiscard)}
      </View>
    </View>}
    {panelVoice && canCopyOriginal && <View style={styles.previewGroup}>
      <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.heading}>{t('Markdown 源文')}</Text>
      <Text testID="receiver-rejected-segment" numberOfLines={4} style={[styles.preview, web && styles.wrap]}>{entry.wire.payload}</Text>
    </View>}
    {entry && (actions.length > 0 || canCopyOriginal) && <View style={styles.actions}>
      {actions.map(action => button({send:panelVoice?'发送本段':'发送到电脑', query:'查询原投递', retry:'明确重试原投递'}[action],
        () => onAction(action), busy || (receiverActionNeedsTarget(action, entry) && !!sendBlock)))}
      {canCopyOriginal && button(panelVoice?'复制原段':'复制待确认文字', () => onCopy(entry.wire.payload))}
      {onCancelPending && button('取消待发投递', onCancelPending)}
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  panel: {gap: 8, paddingBottom: 8},
  heading: {fontSize: 14, fontWeight: '600', color: '#28483c'},
  previewGroup: {gap: 6, marginBottom: 6},
  preview: {fontSize: 15, color: '#28483c', backgroundColor: '#f0f5f2', padding: 8},
  detail: {fontSize: 12, color: '#455e53'},
  wrap: {overflowWrap: 'anywhere'} as never,
  error: {fontSize: 13, color: '#873d23'},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  button: {minHeight: 45, minWidth: 45, maxWidth: '100%', paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center',
    borderRadius: 7, backgroundColor: '#dcebe3'},
  buttonText: {fontSize: 14, color: '#23483a', fontWeight: '600'},
  dim: {opacity: 0.65},
});
