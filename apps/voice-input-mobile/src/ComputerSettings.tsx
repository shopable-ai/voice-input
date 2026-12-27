import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Image, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import * as Network from 'expo-network';
import { candidateAddress, isReceiverAddress, receiverCandidateKey, visibleReceiverCandidates, type ReceiverCandidate, type ReceiverSearchState } from './receiverDiscovery';
import type {ReceiverTarget} from './receiverDelivery';
import { computerTitle, type ComputerSelection } from './ComputerChoices';
import { InputDestination, destinationNote, type InputDestinationProps } from './InputDestination';

const web = Platform.OS === 'web';
type ButtonNode = React.ComponentRef<typeof View>;
type PairingOpener = 'manual' | 'edit' | 'discovery';
const stackControls = (width: number, fontScale: number) => fontScale >= 1.6 || width < 320;

function focusControl(node: ButtonNode | null) {
  if (!node) return;
  if (web) (node as unknown as HTMLElement).focus();
  else AccessibilityInfo.sendAccessibilityEvent(node, 'focus');
}

export type AuthorizedReceiverTarget = {
  deviceId: string;
  epoch?: string;
  name: string;
  address: string;
  destination?: ReceiverTarget;
  panelDraft?: boolean;
  status: 'checking' | 'online' | 'blocked' | 'offline' | 'pending' | 'reauthorize';
  reason?: string;
};

export type ReceiverPairingForm = {
  address: string;
  code: string;
  status: 'editing' | 'pairing' | 'error';
  committing?: boolean;
  automatic?: boolean;
  error?: string;
  discovered?: { name: string; address: string };
  fromDiscovery?: boolean;
  identity?: { name: string; fingerprint: string };
  addressChecked?: boolean;
};

export type NativeComputerSettings = {
  target: AuthorizedReceiverTarget | null;
  targets?: AuthorizedReceiverTarget[];
  targetLoading?: boolean;
  bindingReadFailed?: boolean;
  pairing: ReceiverPairingForm | null;
  revoking?: boolean;
  // Error and reason values are user-facing text or translation keys supplied by the controller.
  actionError?: string;
  onStartPairing(source?: ReceiverCandidate | 'edit' | 'discovery', edit?: AuthorizedReceiverTarget): void;
  onAddressChange(address: string): void;
  onCodeChange(code: string): void;
  onPair(input: { address: string; code: string }): void;
  onInspectIdentity?(address: string): void;
  onCancelPairing(): boolean;
  onRevoke(deviceId: string, epoch?: string): void;
  onRefreshTarget?(): Promise<boolean>;
};

const searchMessages = {
  idle: '',
  searching: '正在查找电脑…',
  empty: '没有找到电脑。请确认两台设备在同一局域网且电脑已开启接收，再查找或手动填写地址。',
  error: '暂时无法查找电脑。请重试。',
  found: '找到 {count} 台电脑',
};
const targetMessages: Record<AuthorizedReceiverTarget['status'], string> = {
  checking: '正在检查连接…',
  online: '在线',
  blocked: '已配对 · 在线 · 暂无法使用',
  offline: '离线',
  pending: '配对待确认',
  reauthorize: '需要重新配对',
};

function ComputerButton({ label, onPress, disabled = false, busy = false, stretch = false, primary = false, find = false, buttonRef }: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  busy?: boolean;
  stretch?: boolean;
  primary?: boolean;
  find?: boolean;
  buttonRef?: React.Ref<ButtonNode>;
}) {
  return <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, busy }}
    onPress={onPress} disabled={disabled} style={({ pressed }) => [
      styles.button, stretch && styles.stretch, find && stretch && styles.findStretch,
      primary && styles.primaryButton, disabled && styles.disabled,
      pressed && (primary ? styles.primaryPressed : styles.pressed),
    ]}>
    {find && <View accessible={false} aria-hidden style={[styles.searchIcon, disabled && styles.mutedIcon]}>
      <View style={styles.searchLens} />
      <View style={styles.searchHandle} />
    </View>}
    <Text style={[styles.buttonText, !find && styles.buttonTextInset,
      primary && styles.primaryButtonText, disabled && styles.disabledText]}>{label}</Text>
  </Pressable>;
}

function PairingField({ label, labelWidth, stacked, divided, onBlur, ...input }: React.ComponentProps<typeof TextInput> & {
  label: string;
  labelWidth: number;
  stacked: boolean;
  divided?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return <View style={[styles.field, styles.pairingField, web && styles.webPairingRow, stacked && styles.stackedField, divided && styles.divider]}>
    <Text accessible={false} aria-hidden style={[styles.prefixLabel, !stacked && (web ? styles.webLabel : { width: labelWidth })]}>{label}</Text>
    <TextInput {...input} accessibilityLabel={label} underlineColorAndroid="transparent"
      style={[styles.input, web && styles.webFieldValue, stacked && styles.stackedInput, input.editable === false && styles.disabled, focused && styles.inputFocused]}
      onFocus={() => setFocused(true)} onBlur={event => { setFocused(false); onBlur?.(event); }} />
  </View>;
}

export function ReceiverDiscoveryResults({ t, discovery, target, targets, onRescan, onManual, onSelect }: {
  t: (key: string) => string;
  discovery: ReceiverSearchState;
  target?: AuthorizedReceiverTarget | null;
  targets?: AuthorizedReceiverTarget[];
  onRescan(): void;
  onManual?: () => void;
  onSelect?: (candidate: ReceiverCandidate) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackControls(width, fontScale);
  const known = targets ?? (target ? [target] : []);
  const candidates = discovery.status === 'found' ? visibleReceiverCandidates(discovery.candidates).filter(candidate =>
    !known.some(item => candidate.deviceId ? candidate.deviceId === item.deviceId
      : candidateAddress(candidate).toLowerCase() === item.address.toLowerCase())) : [];
  const refreshed = discovery.status === 'found' ? discovery.refreshed ?? 0 : 0;
  const message = discovery.status === 'error' && discovery.error ? discovery.error
    : known.length && (discovery.status === 'empty' || (discovery.status === 'found' && !candidates.length)) ? '没有发现其他电脑。'
      : searchMessages[discovery.status];
  const select = t('选择');
  const rowStyle = [styles.field, styles.candidate, styles.divider, stacked && styles.stackedCandidate];
  const detailsStyle = [styles.candidateDetails, stacked && styles.stackedCandidateDetails];

  function renderReceiver(candidate: ReceiverCandidate) {
    const address = candidateAddress(candidate);
    const details = <View style={detailsStyle}>
      <Text style={[styles.heading, web && styles.wrap]}>{candidate.name}</Text>
      <Text style={[styles.candidateAddress, web && styles.wrap]}>{address}</Text>
    </View>;
    const key = receiverCandidateKey(candidate);
    if (!onSelect) return <View key={key} testID="discovered-computer" style={rowStyle}>{details}</View>;
    return <Pressable key={key} testID="discovered-computer" accessibilityRole="button" accessibilityLabel={[select, candidate.name, address].join(', ')}
      onPress={() => onSelect(candidate)} style={({ pressed }) => [...rowStyle, pressed && styles.pressed]}>
      {details}
      <Text accessible={false} style={styles.select}>{select}</Text>
    </Pressable>;
  }
  return <View testID="receiver-discovery-results">
    <View style={styles.row}>
      <View accessibilityLiveRegion="polite" role="status" style={styles.listSummary}>
        {refreshed > 0 && <Text testID="discovery-refreshed" style={styles.heading}>
          {t('已连接 {count} 台已配对电脑').replace('{count}', String(refreshed))}
        </Text>}
        <Text style={[styles.discoveryStatus, discovery.status === 'error' && styles.error]}>
          {t(message).replace('{count}', String(candidates.length))}
        </Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('重新查找')}
        aria-busy={discovery.status === 'searching'} onPress={onRescan}
        style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
        <Image accessible={false} source={require('../assets/toolbar/refresh.png')} style={styles.refreshIcon} />
      </Pressable>
    </View>
    {discovery.status === 'found' && discovery.identityConflict && <Text accessibilityLiveRegion="polite" style={[styles.note, styles.error]}>
      {t('同一地址出现不同的电脑身份，已隐藏该地址。请核对电脑上的连接地址后重新查找。')}
    </Text>}
    {candidates.length > 0 && <View style={styles.results}>{candidates.map(renderReceiver)}</View>}
    {candidates.length > 0 && <Text style={styles.note}>{t(candidates.some(candidate => candidate.deviceId)
      ? '选择电脑后，自动配对开启时会直接连接，否则请输入该电脑显示的六位码。' : '选择后会填入地址。请用电脑上的六位码配对。')}</Text>}
    {onManual && <View style={styles.actions}><ComputerButton label={t('手动填写')} onPress={onManual} stretch /></View>}
  </View>;
}

export function ComputerSettings({ t, native, destination, choices, bridgeLoading, onRetryBridge, deliveryBusy, onConfirmationChange, findButton, onFind }: {
  t: (key: string) => string;
  native?: NativeComputerSettings;
  destination?: InputDestinationProps;
  choices?: ComputerSelection;
  bridgeLoading: boolean;
  onRetryBridge(): void;
  deliveryBusy?: boolean;
  onConfirmationChange?(open: boolean): void;
  findButton: React.RefObject<ButtonNode | null>;
  onFind(): void;
}) {
  const { fontScale, width } = useWindowDimensions();
  const [ip, setIp] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [statusRefresh, setStatusRefresh] = useState<{ deviceId: string; result: 'pending' | 'updated' | 'failed' }>();
  const [addressBlurred, setAddressBlurred] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AuthorizedReceiverTarget | null>(null);
  const addButton = useRef<ButtonNode>(null);
  const editButton = useRef<ButtonNode>(null);
  const revokeButton = useRef<ButtonNode>(null);
  const cancelRevokeButton = useRef<ButtonNode>(null);
  const pairingOpener = useRef<PairingOpener>(null);
  const returnAfterPairingCancel = useRef<PairingOpener>(null);
  const submittedPairing = useRef(false);
  const submittedRevoke = useRef(false);
  const addressInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const codeInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const receiver = native;
  const stackActions = stackControls(width, fontScale);
  const labelWidth = 52 * fontScale;
  // A pending pairing may coexist with an active one on the same computer.
  // Keep both manageable. Never merge by name, host or port.
  const records = receiver?.targets ?? (receiver?.target ? [receiver.target] : []);
  const targets = records.filter((item, index) => index === records.findIndex(other =>
    other.deviceId === item.deviceId && other.epoch === item.epoch));
  const editTarget = useRef<AuthorizedReceiverTarget | undefined>(undefined);
  const target = receiver?.pairing && pairingOpener.current === 'edit'
    ? targets.find(item => item.deviceId === editTarget.current?.deviceId && item.epoch === editTarget.current.epoch)
    : receiver?.target || targets[0];
  const pairing = receiver?.pairing;
  const discovered = pairing?.discovered;
  const editingTarget = !!target && !!pairing && pairingOpener.current === 'edit';
  const pairingBusy = pairing?.status === 'pairing';
  const targetMutationPending = pairingBusy || !!receiver?.revoking;
  const confirmingRevoke = !!target && target.deviceId === revokeTarget?.deviceId && target.epoch === revokeTarget.epoch;
  const discoveryLocked = targetMutationPending || !!(deliveryBusy || pairing || confirmingRevoke);
  const actionsLocked = discoveryLocked || !!receiver?.targetLoading;
  const validPairAddress = !!pairing && isReceiverAddress(pairing.address);
  const needsIdentity = editingTarget && !!receiver?.onInspectIdentity;
  const addressChecked = !!(pairing?.identity || pairing?.addressChecked);
  const codeLocked = needsIdentity && !addressChecked;
  const showDiscoveredName = !!discovered && !pairing.identity && pairing.address.trim() === discovered.address;
  const computerName = pairing?.identity?.name ?? (showDiscoveredName ? discovered.name
    : editingTarget && pairing.address.trim() === target.address ? target.name : undefined);
  const canInspect = validPairAddress && !targetMutationPending;
  const canPair = canInspect && !codeLocked && /^[0-9]{6}$/.test(pairing.code);
  const focusCode = !!discovered && validPairAddress;
  const pairingError = pairing?.status === 'error' ? pairing.error || '配对失败，请重试。' :
    addressBlurred && !validPairAddress ? '请输入有效的主机名或 IP 地址及端口。IPv6 地址需放在方括号内。' : '';

  useEffect(() => {
    if (confirmingRevoke) focusControl(cancelRevokeButton.current);
  }, [confirmingRevoke]);

  useEffect(() => {
    if (!submittedRevoke.current || actionsLocked) return;
    const frame = requestAnimationFrame(() => {
      submittedRevoke.current = false;
      focusControl(editButton.current ?? addButton.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [actionsLocked, target]);
  useEffect(() => {
    onConfirmationChange?.(confirmingRevoke);
    return () => onConfirmationChange?.(false);
  }, [confirmingRevoke, onConfirmationChange]);

  useEffect(() => {
    if (!submittedPairing.current || pairingBusy || (!pairing && actionsLocked)) return;
    const frame = requestAnimationFrame(() => {
      submittedPairing.current = false;
      if (pairing?.status === 'error') (codeLocked ? addressInput.current : codeInput.current)?.focus();
      else if (!pairing) {
        focusControl((pairingOpener.current === 'edit' ? editButton.current : addButton.current) ?? findButton.current);
        pairingOpener.current = null;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [actionsLocked, codeLocked, findButton, pairing, pairingBusy]);

  async function refreshIp() {
    setRefreshing(true);
    try {
      const address = await Network.getIpAddressAsync();
      setIp(address && address !== '0.0.0.0' ? address : '');
    } catch {
      setIp('');
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => { if (!web) void refreshIp(); }, []);

  // A later scan, selection or address edit supersedes the last manual check.
  useEffect(() => {
    if (!statusRefresh || statusRefresh.result === 'pending') return;
    if (statusRefresh.deviceId !== target?.deviceId || target.status === 'checking' ||
        (statusRefresh.result === 'failed' && target.status === 'online')) setStatusRefresh(undefined);
  }, [statusRefresh, target?.deviceId, target?.status]);

  useEffect(() => {
    const opener = returnAfterPairingCancel.current;
    if (actionsLocked || !opener) return;
    const frame = requestAnimationFrame(() => {
      returnAfterPairingCancel.current = null;
      const button = opener === 'discovery' ? findButton.current
        : opener === 'edit' ? editButton.current : addButton.current;
      focusControl(button ?? addButton.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [actionsLocked, findButton]);

  function startPairing(opener: 'manual' | 'edit', edit?: AuthorizedReceiverTarget) {
    editTarget.current = edit;
    pairingOpener.current = opener;
    returnAfterPairingCancel.current = null;
    setAddressBlurred(false);
    receiver?.onStartPairing(opener === 'edit' ? 'edit' : undefined, edit);
  }

  function cancelPairing() {
    if (!receiver?.onCancelPairing()) return;
    submittedPairing.current = false;
    returnAfterPairingCancel.current = pairingOpener.current ?? (pairing?.fromDiscovery ? 'discovery' : 'manual');
    pairingOpener.current = null;
    Keyboard.dismiss();
    setAddressBlurred(false);
  }

  function submitPairing() {
    if (!pairing || !canPair) return;
    submittedPairing.current = true;
    Keyboard.dismiss();
    receiver?.onPair({ address: pairing.address.trim(), code: pairing.code });
  }

  function submitAddress() {
    setAddressBlurred(true);
    if (!pairing || !canInspect) return;
    if (needsIdentity && !addressChecked) {
      submittedPairing.current = true;
      receiver?.onInspectIdentity?.(pairing.address.trim());
    }
    else codeInput.current?.focus();
  }

  async function refreshStatus() {
    if (!receiver?.onRefreshTarget || !target || actionsLocked || statusRefresh?.result === 'pending') return;
    setStatusRefresh({ deviceId: target.deviceId, result: 'pending' });
    const updated = await receiver.onRefreshTarget();
    setStatusRefresh({ deviceId: target.deviceId, result: updated ? 'updated' : 'failed' });
  }

  const pairingForm = receiver && pairing && <View style={[styles.form, confirmingRevoke && styles.hidden]}>
    <View style={[styles.row, web && styles.wrapRow]}>
      <Text accessibilityRole="header" style={styles.heading}>{t(editingTarget ? '编辑电脑' : '新增电脑')}</Text>
      <ComputerButton label={t('取消')} disabled={pairing.committing} onPress={cancelPairing} />
    </View>
    <View style={styles.fields}>
      <PairingField ref={addressInput} label={t('地址')} labelWidth={labelWidth} stacked={stackActions} accessibilityState={{ disabled: targetMutationPending || !!pairing.automatic }}
        autoFocus={!focusCode} autoCapitalize="none" autoCorrect={false} inputMode="url" disableFullscreenUI
        placeholder="192.168.1.101:8088" placeholderTextColor="#6b7972"
        onBlur={() => { if (pairing.address.trim()) setAddressBlurred(true); }}
        returnKeyType="next" blurOnSubmit={web ? false : undefined} submitBehavior="submit" onSubmitEditing={submitAddress}
        editable={!targetMutationPending && !pairing.automatic} value={pairing.address} onChangeText={receiver.onAddressChange} />
      {!pairing.automatic && !codeLocked && <PairingField ref={codeInput} label={t('配对码')} labelWidth={labelWidth} stacked={stackActions} divided
        accessibilityState={{ disabled: targetMutationPending }} autoFocus={focusCode || addressChecked}
        autoComplete="off" importantForAutofill="no" inputMode="numeric" autoCorrect={false} spellCheck={false} disableFullscreenUI returnKeyType="done"
        placeholder={t('电脑显示的六位码')} placeholderTextColor="#6b7972"
        submitBehavior="submit" onSubmitEditing={submitPairing} editable={!targetMutationPending} value={pairing.code}
        onChangeText={value => receiver.onCodeChange(value.replace(/[^0-9]/g, '').slice(0, 6))} /> }
      <View style={[styles.field, web && styles.webPairingRow, styles.divider, stackActions && styles.stackedField]}>
        <Text style={[styles.prefixLabel, !stackActions && (web ? styles.webLabel : { width: labelWidth })]}>{t('名称')}</Text>
        <View style={[styles.candidateDetails, web && styles.webFieldValue, stackActions && styles.stackedCandidateDetails]}>
          <Text style={[computerName ? styles.heading : styles.candidateAddress, web && styles.wrap]}>{computerName ?? t('配对后自动获取')}</Text>
        </View>
      </View>
      {needsIdentity && pairing.identity && <View style={[styles.identity, styles.divider]}>
        <Text style={styles.candidateAddress}>{t('TLS 身份指纹')}</Text>
        <Text selectable style={[styles.candidateAddress, web && styles.wrap]}>{pairing.identity.fingerprint.match(/.{1,8}/g)?.join(' ')}</Text>
      </View>}
    </View>
    {codeLocked && !pairingError && !pairingBusy && <Text style={styles.note}>{t('先检查这个地址是否属于已配对电脑。')}</Text>}
    {pairing.discovered && !codeLocked && !pairingError && !pairingBusy && <Text style={styles.note}>{t('请输入电脑上「连接手机」显示的六位码。')}</Text>}
    {(pairingBusy || !!pairingError) && <Text accessibilityLiveRegion="polite" role="status"
      style={[styles.note, !pairingBusy && styles.error]}>
      {t(pairingBusy ? codeLocked ? '正在检查连接…' : '正在配对…' : pairingError)}
    </Text>}
    <View style={[styles.actions, stackActions && styles.stack]}>
      {codeLocked && <ComputerButton label={t(web ? '检查电脑身份' : '检查连接')} disabled={!canInspect}
        stretch={!stackActions} onPress={submitAddress} />}
      {!pairing.automatic && !codeLocked && <ComputerButton label={t('配对')} primary disabled={!canPair} stretch={!stackActions} onPress={submitPairing} />}
      {editingTarget && target && <Pressable ref={revokeButton} accessibilityRole="button" accessibilityLabel={t('删除电脑')}
        accessibilityState={{ disabled: targetMutationPending }} disabled={targetMutationPending}
        onPress={() => {
          Keyboard.dismiss();
          setRevokeTarget(target);
        }} style={({ pressed }) => [styles.iconButton, styles.deleteButton, pressed && styles.pressed]}>
        <Image accessible={false} source={require('../assets/toolbar/trash.png')}
          style={[styles.actionIcon, styles.trashIcon, targetMutationPending && styles.mutedIcon]} />
      </Pressable>}
    </View>
  </View>;

  const pairedCount = targets.filter(item => item.status !== 'pending' && item.status !== 'reauthorize').length;
  const onlineCount = targets.filter(item => item.status === 'online' || item.status === 'blocked').length;
  const heading = <View style={[styles.row, styles.listHeader]}>
    <View style={styles.listSummary}>
      <Text accessibilityRole="header" style={styles.heading}>{t(destination ? '下一段文字去向' : '已配置电脑')}</Text>
      {receiver && !receiver.bindingReadFailed && <Text testID="computer-counts" accessibilityLiveRegion="polite" style={styles.candidateAddress}>
        {receiver.targetLoading ? t('正在检查连接…') : t('已配对 {count} 台 · 在线 {online} 台')
          .replace('{count}', String(pairedCount)).replace('{online}', String(onlineCount))}
      </Text>}
      {target && statusRefresh?.deviceId === target.deviceId && statusRefresh.result !== 'pending' &&
        <Text role="status" accessibilityLiveRegion="polite" style={styles.candidateAddress}>
          {t(statusRefresh.result === 'updated' || target.status === 'blocked' ? '已刷新连接状态' : '无法刷新连接状态。请重试。')}
        </Text>}
    </View>
    {target && receiver?.onRefreshTarget && <Pressable accessibilityRole="button" accessibilityLabel={t('刷新状态')}
      accessibilityHint={t('刷新状态只检查连接，不发送文稿。')}
      accessibilityState={{ disabled: actionsLocked, busy: target.status === 'checking' }}
      onPress={() => void refreshStatus()}
      style={({ pressed }) => [styles.iconButton, pressed && !actionsLocked && styles.pressed]}>
      <Image accessible={false} source={require('../assets/toolbar/refresh.png')}
        style={[styles.refreshIcon, actionsLocked && styles.mutedIcon]} />
    </Pressable>}
  </View>;

  function computerRow(item: AuthorizedReceiverTarget) {
    const editing = editingTarget && editTarget.current?.deviceId === item.deviceId && editTarget.current.epoch === item.epoch;
    const device = choices?.devices.find(({lane}) => lane.targetDeviceId === item.deviceId && lane.pairingEpoch === item.epoch);
    const current = receiver?.target?.deviceId === item.deviceId && receiver.target.epoch === item.epoch;
    const selectable = !!destination && item.status !== 'pending' && (choices ? !!device : current && destination.paired);
    const selected = selectable && !destination.local && !destination.pointing && (!choices || device?.key === choices.selected);
    const disabled = actionsLocked || item.status === 'reauthorize' || (choices?.disabled ?? destination?.disabled ?? true);
    const name = device ? computerTitle(device) : item.name;
    const online = item.status === 'online';
    const status = t(online && item.panelDraft ? '已配对 · 在线 · 可写入面板' : targetMessages[item.status]);
    const detail = item.reason || (current && destination?.problem) || (online && selectable && targets.length === 1
      ? destinationNote(item.panelDraft ? 'panel' : destination.mode) : undefined);
    const summary = <>
      <Image testID="configured-computer-icon" accessible accessibilityRole="image" accessibilityLabel={status}
        accessibilityLiveRegion="polite"
        source={online ? require('../assets/toolbar/computer-check.png')
          : item.status === 'blocked' || item.status === 'checking' ? require('../assets/toolbar/computer.png')
            : require('../assets/toolbar/computer-x.png')}
        style={[styles.statusIcon, online && styles.onlineStatusIcon, item.status === 'blocked' && styles.blockedStatusIcon]} />
      <View style={styles.deviceSummary}>
        <View style={styles.deviceDetails}>
          <Text style={[styles.deviceName, web && styles.wrap]}>{name}</Text>
          {selected && <Text style={styles.selectedLabel}>{t('已选')}</Text>}
        </View>
        <Text style={[styles.statusDetail, web && styles.wrap]}>{item.address}</Text>
        <Text style={[styles.statusDetail, online && styles.ready]}>{status}</Text>
        {detail && <Text style={styles.reason}>{t(detail)}</Text>}
      </View>
    </>;
    return <View key={item.deviceId + ':' + item.epoch} testID="configured-computer"
      style={[styles.deviceItem, selected && styles.selectedItem]}>
      <View style={styles.deviceRow}>
        {selectable ? <Pressable testID="destination-computer" accessibilityRole="radio"
          accessibilityLabel={[name, item.address, status, detail && t(detail)].filter(Boolean).join(' · ')}
          accessibilityState={{checked: selected, selected, disabled}} aria-checked={selected} disabled={disabled}
          onPress={() => device && choices ? choices.onSelect(device) : destination.onSelect(true)}
          style={({pressed}) => [styles.deviceChoice, pressed && styles.pressed]}>{summary}</Pressable>
          : <View style={styles.deviceChoice}>{summary}</View>}
        <Pressable ref={targets.length === 1 || (item.deviceId === editTarget.current?.deviceId && item.epoch === editTarget.current.epoch)
          ? editButton : undefined} accessibilityRole="button"
          accessibilityLabel={t('编辑电脑') + (targets.length > 1 ? ' ' + name + ' ' + item.address : '')} aria-expanded={editing}
          accessibilityState={{ disabled: actionsLocked, expanded: editing }} disabled={actionsLocked}
          onPress={() => startPairing('edit', item)}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Image accessible={false} source={require('../assets/toolbar/edit.png')}
            style={[styles.editIcon, actionsLocked && styles.mutedIcon]} />
        </Pressable>
      </View>
      {targets.length === 1 && online && item.panelDraft && <Text style={styles.deviceReason}>
        {t('刷新状态只检查连接，不发送文稿。')}
      </Text>}
    </View>;
  }

  const rows = receiver && <>
    {targets.length ? targets.map(computerRow) : <>
      <Text testID="configured-computer-empty" accessibilityLiveRegion="polite" role="status" style={styles.empty}>
        {t(receiver.targetLoading ? '正在读取接收目标…' : receiver.bindingReadFailed
          ? '无法读取手机上的电脑配对。' : '尚未配置电脑')}
      </Text>
      {receiver.bindingReadFailed && !receiver.targetLoading && <View style={styles.actions}>
        <ComputerButton label={t('重试')} onPress={receiver.onRefreshTarget} disabled={actionsLocked} stretch />
      </View>}
    </>}
    {receiver.bindingReadFailed && target && !receiver.targetLoading &&
      <Text accessibilityLiveRegion="polite" role="status" style={[styles.note, styles.error]}>
        {t('无法读取手机上的电脑配对。')}
      </Text>}
    {(receiver.actionError || receiver.revoking) &&
      <Text accessibilityLiveRegion="polite" role="status" style={[styles.note, receiver.actionError && styles.error]}>
        {t(receiver.actionError || '正在撤销配对…')}
      </Text>}
  </>;

  return <View testID="computer-settings-content" style={styles.content}>
    <View style={!!pairing && styles.hidden}>
      <View testID="receiver-discovery-heading" style={[styles.row, stackActions && styles.stack]}>
        <Text accessibilityRole="header" style={styles.heading}>{t('局域网发现')}</Text>
        {!web && <View style={[styles.ip, stackActions && styles.stackedIp]}>
          <Text accessibilityLiveRegion="polite" style={styles.status}>{refreshing || ip === null ? t('读取手机 IP…') : t('手机 IP') + ' · ' + (ip || t('无法读取'))}</Text>
        </View>}
      </View>
      <View style={[styles.actions, stackActions && styles.stack]}>
        <ComputerButton buttonRef={findButton} label={t('查找电脑')} primary find onPress={() => {
          setStatusRefresh(undefined);
          if (!web) void refreshIp();
          onFind();
        }}
          disabled={web ? discoveryLocked : (!receiver || actionsLocked)} stretch={!stackActions} />
        {receiver && <ComputerButton buttonRef={addButton} label={t('手动添加')}
          onPress={() => startPairing('manual')} disabled={actionsLocked} stretch={!stackActions} />}
      </View>
      {!receiver && <>
        <Text role="status" accessibilityLiveRegion="polite" style={styles.note}>{t(web && bridgeLoading ? '正在读取接收目标…'
          : web ? '配对和发送暂不可用，当前写入本地文稿。' : '查找和配对暂不可用，当前写入本地文稿。')}</Text>
        {web && !bridgeLoading && <View style={styles.actions}>
          <ComputerButton label={t('重试')} onPress={() => { focusControl(findButton.current); onRetryBridge(); }} />
        </View>}
      </>}
    </View>

    {pairingForm}
    {confirmingRevoke && <View style={styles.form}>
      {targets.length > 1 && <Text style={styles.heading}>{target.name} · {target.address} · {t(targetMessages[target.status])}</Text>}
      <Text accessibilityLiveRegion="polite" role="status" style={styles.note}>
        {t('删除后将解除配对。再次使用需要重新配对。')}
      </Text>
      <View style={[styles.actions, stackActions && styles.stack]}>
        <ComputerButton buttonRef={cancelRevokeButton} label={t('取消')} onPress={() => {
          setRevokeTarget(null);
          requestAnimationFrame(() => focusControl(revokeButton.current));
        }} stretch={!stackActions} />
        <ComputerButton label={t('确认删除')} disabled={targetMutationPending} onPress={() => {
          submittedRevoke.current = true;
          setRevokeTarget(null);
          cancelPairing();
          returnAfterPairingCancel.current = null;
          receiver?.onRevoke(target.deviceId, target.epoch);
        }} stretch={!stackActions} />
      </View>
    </View>}

    {destination ? <InputDestination {...destination} t={t} header={heading}>{rows}</InputDestination>
      : receiver && <View style={styles.deviceList}>{heading}{rows}</View>}
  </View>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 24 },
  heading: { flexShrink: 1, minWidth: 0, fontSize: 14, lineHeight: 20.3, fontWeight: '600', color: '#28483c' },
  status: { flexShrink: 1, fontSize: 12, color: '#63776d', textAlign: 'right', fontVariant: ['tabular-nums'] },
  ip: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0 },
  stackedIp: { alignSelf: 'flex-end', maxWidth: '100%' },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  actionIcon: { width: 20, height: 20 },
  refreshIcon: { width: 18, height: 18, tintColor: '#60786e' },
  editIcon: { width: 17, height: 17, tintColor: '#60786e' },
  mutedIcon: { opacity: 0.45 },
  deleteButton: { alignSelf: 'flex-end', borderWidth: 1, borderColor: '#efd3d3', backgroundColor: '#fff7f7' },
  trashIcon: { tintColor: '#a43d3d' },
  hidden: { display: 'none' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  stack: { flexDirection: 'column' },
  button: { minWidth: 44, minHeight: 44, maxWidth: '100%', flexShrink: 1, borderRadius: 8, backgroundColor: '#eff4f3',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9 },
  stretch: { flexBasis: 0, flexGrow: 1 },
  findStretch: { flexGrow: 1.25 },
  primaryButton: { backgroundColor: '#087c71' },
  primaryPressed: { backgroundColor: '#096c63' },
  disabled: { backgroundColor: '#eaf0ed' },
  pressed: { backgroundColor: '#e7f1ed' },
  buttonText: { flexShrink: 1, minWidth: 0, marginEnd: 8, fontSize: 13, lineHeight: 19, color: '#2b5750', textAlign: 'center' },
  buttonTextInset: { marginStart: 8 },
  primaryButtonText: { color: '#fff' },
  disabledText: { color: '#65786e' },
  searchIcon: { width: 17, height: 17, marginStart: 8 },
  searchLens: { position: 'absolute', left: 3, top: 3, width: 10, height: 10, borderWidth: 1.3, borderRadius: 5, borderColor: '#fff' },
  searchHandle: { position: 'absolute', left: 11, top: 12, width: 5, height: 1.3, borderRadius: 1,
    backgroundColor: '#fff', transform: [{ rotate: '45deg' }] },
  note: { fontSize: 12, lineHeight: 17, color: '#536b60', marginTop: 7 },
  error: { color: '#a43d3d' },
  form: { paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: '#e3eae6' },
  fields: { marginTop: 7, borderWidth: 1, borderColor: '#d6e1dc', borderRadius: 10, overflow: 'hidden' },
  field: { flexDirection: 'row', minHeight: 48, alignItems: 'center', gap: 6, paddingHorizontal: 10 },
  results: { marginTop: 8 },
  candidate: { justifyContent: 'space-between', minHeight: 62, paddingVertical: 8, paddingHorizontal: 0, gap: 10 },
  stackedCandidate: { flexDirection: 'column', alignItems: 'flex-start' },
  candidateDetails: { flex: 1, minWidth: 0 },
  stackedCandidateDetails: { flex: 0, alignSelf: 'stretch' },
  candidateAddress: { fontSize: 12, color: '#536b60' },
  discoveryStatus: { flexShrink: 1, fontSize: 12, lineHeight: 17, color: '#536b60' },
  select: { flexShrink: 1, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#eff4f3', color: '#2b5750', fontSize: 13 },
  wrap: { overflowWrap: 'anywhere' } as never,
  // Browser text resizing can change the font size without updating React Native's fontScale.
  pairingField: { paddingVertical: 2 },
  wrapRow: { flexWrap: 'wrap' },
  webPairingRow: { flexWrap: 'wrap', paddingHorizontal: 6 },
  webLabel: { width: '6em', maxWidth: '100%' } as never,
  webFieldValue: { minWidth: 'min(100%, 11em)' } as never,
  stackedField: { flexDirection: 'column', alignItems: 'stretch', paddingVertical: 6, gap: 2 },
  prefixLabel: { flexShrink: 0, fontSize: 13, color: '#486056' },
  input: { flex: 1, minWidth: 0, minHeight: 44, fontSize: 14, color: '#243931', backgroundColor: '#fff',
    borderWidth: 1, borderColor: '#84998f', borderRadius: 7, paddingHorizontal: web ? 5 : 8, paddingVertical: 6 },
  inputFocused: { borderColor: '#087c71', backgroundColor: '#f4fbf7' },
  stackedInput: { flex: 0 },
  identity: { gap: 3, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: '#f0f7f3' },
  divider: { borderTopWidth: 1, borderTopColor: '#e5ebe8' },
  deviceList: { marginTop: 12, gap: 6 },
  listHeader: { minHeight: 24 },
  listSummary: { flex: 1, minWidth: 0, gap: 2 },
  deviceItem: { borderWidth: 1, borderColor: '#dbe6e1', borderRadius: 10 },
  selectedItem: { backgroundColor: '#edf7f3', borderColor: '#75ab98' },
  deviceRow: { flexDirection: 'row', alignItems: 'flex-start' },
  deviceChoice: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', gap: 8, paddingLeft: 9, paddingVertical: 9, borderRadius: 9 },
  statusIcon: { width: 20, height: 20, flexShrink: 0, tintColor: '#54636b' },
  onlineStatusIcon: { tintColor: '#16634c' },
  blockedStatusIcon: { tintColor: '#8a5600' },
  deviceSummary: { flex: 1, minWidth: 0, gap: 2 },
  deviceName: { minWidth: 0, flexShrink: 1, fontSize: 15, lineHeight: 21, fontWeight: '600', color: '#1c3c33' },
  deviceDetails: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  selectedLabel: { fontWeight: '600', fontSize: 13, color: '#087062', flexShrink: 1 },
  statusDetail: { fontSize: 13, color: '#4c655b' },
  ready: { color: '#16634c' },
  reason: { fontSize: 12, lineHeight: 17, marginTop: 2, color: '#4c655b' },
  deviceReason: { fontSize: 12, lineHeight: 17, color: '#536b60', marginHorizontal: 10, paddingBottom: 8 },
  empty: { paddingVertical: 13, fontSize: 13, lineHeight: 19.5, color: '#63776c' },
});
