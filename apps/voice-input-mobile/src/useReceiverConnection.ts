import {useCallback, useEffect, useRef, useState} from 'react';
import {requireOptionalNativeModule} from 'expo-modules-core';
import {AppState, Platform} from 'react-native';
import {hash} from './core';
import type {Settings} from './storage';
import type {AuthorizedReceiverTarget, NativeComputerSettings, ReceiverPairingForm} from './ComputerSettings';
import {candidateAddress, discoverReceivers, isReceiverAddress, normalizeReceiverAddressInput, receiverAddressForForm, receiverAddressForNative, type ReceiverCandidate, type ReceiverSearchState} from './receiverDiscovery';
import type {ReceiverLane, ReceiverTarget, ReceiverTransport, Exchange} from './receiverDelivery';
import {directCaptureStatus, OPEN_FOCUSED_INPUT_INSTRUCTION, RECEIVER_ACCESSIBILITY_PERMISSION, RECEIVER_IDENTITY_REQUIRED, RECEIVER_OFFLINE} from './receiverDeliveryActions';
import {exchangeWebOnce, pairDiscoveredReceiver, ReceiverWebError, receiverWebRequest} from './receiverWeb';

type ReceiverCapabilities = {
  panelDraftV1?: boolean; openDeskInvocation?: boolean; directFocusedInput?: boolean; focusedInputCaptureV1?: boolean;
  focusedInputNewlineV1?: boolean; focusedInputUndoV1?: boolean;
};
type NativeBinding = Omit<ReceiverLane, 'pairingEpoch'> & {
  state: 'ACTIVE' | 'PENDING'; pairingEpoch: string | null;
  address: string; deviceName: string | null; online: boolean; reason: string | null;
  receiveReady: boolean; applyReady: boolean;
  target: ReceiverTarget | null;
  capabilities?: ReceiverCapabilities;
};
type Health = {
  status: 'online' | 'offline' | 'reauthorize';
  problem?: string;
  receiveReady?: boolean;
  applyReady?: boolean;
  target?: ReceiverTarget;
  panelDraftV1: boolean;
  openDeskInvocation: boolean;
  directFocusedInput: boolean;
  focusedInputCaptureV1: boolean;
  focusedInputNewlineV1: boolean;
  focusedInputUndoV1: boolean;
};
type NativeBridge = {
  discover(): Promise<ReceiverCandidate[]>;
  getStoredPairingEpoch?(): Promise<string | null>;
  getBinding(): Promise<NativeBinding | null>;
  reuseBinding(address: string): Promise<NativeBinding | null>;
  pair(address: string, code: string): Promise<NativeBinding>;
  cancelPairing(): boolean;
  revoke(): Promise<{localRevoked: boolean; remoteRevoked: boolean}>;
  exchangeOnce(request: string): Promise<unknown>;
  cancelExchange(attemptId: string): boolean;
};
const native = Platform.OS === 'android' && Number(Platform.Version) >= 31
  ? requireOptionalNativeModule<NativeBridge>('VoiceReceiverNative') : null;
const web = Platform.OS === 'web';
type WebIdentity = NonNullable<ReceiverPairingForm['identity']>;
type WebInspection = {address: string; pin: string; deviceId: string; deviceName: string | null; autoPairingOpen?: boolean; binding?: NativeBinding};

async function inspectWebReceiver(address: string, signal?: AbortSignal) {
  const receiver = await receiverWebRequest<WebInspection>('inspect', {address}, signal);
  if (typeof receiver?.address !== 'string' || !isReceiverAddress(receiver.address) ||
      typeof receiver.pin !== 'string' || !/^[a-f0-9]{64}$/.test(receiver.pin)) throw Error('invalid-inspection');
  return receiver;
}

export const receiverTransport: ReceiverTransport | null = native ? {
  async exchangeOnce(request: Exchange, signal?: AbortSignal) {
    if (signal?.aborted) throw Error('receiver-exchange-cancelled');
    const cancel = () => native.cancelExchange(request.attemptId);
    signal?.addEventListener('abort', cancel, {once: true});
    try { return await native.exchangeOnce(JSON.stringify(request)); }
    finally { signal?.removeEventListener('abort', cancel); }
  },
} : web ? {exchangeOnce: exchangeWebOnce} : null;

const errorCode = (error: unknown) => (error as {code?: string} | null)?.code;
const panelUUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const invocationUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const requiresPairing = (reason: string | null) =>
  ['authorization-revoked','identity-mismatch','tls-certificate-invalid','vault-unavailable'].includes(reason ?? '');

export function normalizeBinding(binding: NativeBinding | null): NativeBinding | null {
  if (native && binding) binding = {...binding, address: receiverAddressForForm(binding.address)};
  if (binding?.capabilities?.directFocusedInput === true) {
    return {...binding, target: null, capabilities: {...binding.capabilities, openDeskInvocation: false}};
  }
  if (binding?.capabilities?.panelDraftV1 === true) {
    const {target} = binding;
    const panel = binding.online && target?.kind === 'opendesk-panel' && panelUUID.test(target.id) && target.bindingId === target.id
      ? target : null;
    return {...binding, target: panel, applyReady: !!panel && binding.applyReady};
  }
  if (binding?.capabilities?.openDeskInvocation !== true) return binding;
  const {target} = binding;
  const invocation = binding.online && target?.kind === 'macos_ax' && typeof target.id === 'string' &&
    invocationUUID.test(target.id) && typeof target.label === 'string' && target.label.trim()
    ? {...target, invocationId: target.id} : null;
  return {...binding, target: invocation, applyReady: !!invocation && binding.applyReady};
}

function automaticPairingProblem(reason: string | undefined): string {
  switch (reason) {
    case 'identity-mismatch':
    case 'tls-certificate-invalid':
    case 'auto-pairing-rejected':
      return '无法核验所选电脑。请重新查找，并核对电脑上「连接手机」显示的地址。';
    case 'auto-pairing-closed':
      return '自动配对已关闭或过期。请输入电脑上「连接手机」显示的六位码。';
    case 'auto-pairing-busy':
    case 'receiver-busy':
      return '电脑正在处理另一项配对。请稍后重试，或输入当前六位码。';
    case 'auto-pairing-rate-limited':
      return '配对尝试过多。请稍等片刻，再查找并选择电脑。';
    case 'offline':
    case 'timeout':
      return '暂时连不到所选电脑。请确认两台设备在同一局域网，且电脑上的 OpenDesk 已开启接收，再重试。';
    case 'bridge-unavailable':
    case 'receiver-web-unavailable':
      return '网页配对服务暂不可用。请刷新网页后重试。';
    default: return '自动配对结果未确认。请重新查找电脑，或核对地址后输入当前六位码。';
  }
}

export function receiverBindingProblem(binding: NativeBinding): string | undefined {
  if (binding.state !== 'ACTIVE') return '配对结果待确认。恢复连接后请刷新原电脑的状态。';
  if (requiresPairing(binding.reason)) return RECEIVER_IDENTITY_REQUIRED;
  if (!binding.online) return RECEIVER_OFFLINE;
  if (binding.capabilities?.panelDraftV1 && !binding.capabilities.directFocusedInput) {
    if (binding.reason === 'receiver-paused') return '手机接收已暂停。请在电脑的 OpenDesk 中恢复手机接收。';
    if (binding.reason === 'panel-draft-unbound') return '面板文稿未绑定。请在电脑上选择「文稿与缓存 → 测试与缓存 → 恢复面板文稿接收」，然后重试。';
    if (!binding.receiveReady || !binding.applyReady || !binding.target) return 'OpenDesk 暂时无法接收。请检查小应用的接收状态。';
  }
  if (binding.reason === 'receiver-paused' && !binding.capabilities?.directFocusedInput) return '电脑已暂停接收。';
  if (!binding.receiveReady) return binding.capabilities?.directFocusedInput
    ? directCaptureStatus('upgrade-required') : '此电脑暂时无法接收文稿。请检查电脑上的接收状态，然后重试。';
  if (binding.capabilities?.directFocusedInput === true) {
    if (binding.applyReady) return binding.capabilities.focusedInputCaptureV1 ? undefined : directCaptureStatus('upgrade-required');
    return binding.reason ? directCaptureStatus(binding.reason) : '电脑暂时无法接收输入。请检查电脑上的接收状态。';
  }
  if (binding.capabilities?.openDeskInvocation === true) {
    if (binding.target && binding.applyReady) return;
    if (binding.reason === 'permission-required') return RECEIVER_ACCESSIBILITY_PERMISSION;
    switch (binding.reason) {
      case 'shortcut-permission-required': return '请在 Mac 的「隐私与安全性 → 输入监控」中授权接收器使用 ⌃⇧V。';
      case 'focus-required':
        return binding.target ? '原输入框已失去焦点或本次投递已过期。原文已保留，请按 ⌃⇧V 重新发起并核对。'
          : OPEN_FOCUSED_INPUT_INSTRUCTION;
    }
    const issue = binding.target?.issue ?? binding.reason;
    if (issue === 'unavailable') return 'Mac 无法写入这个位置。请聚焦受支持的可编辑输入框，再按 ⌃⇧V。密码框和只读内容无法接收。';
    if (!binding.target) return OPEN_FOCUSED_INPUT_INSTRUCTION;
    if (issue === 'focus-required') return '请在 Mac 上回到本次语音输入的原输入框。';
    if (issue === 'caret-at-end-required') return '此接收器需要将光标移到原输入框末尾。';
    if (issue === 'editable-body-required') return '请在 Mac 的原正文框取消选区并结束输入法组合。';
    return '原输入框暂不可写入。请检查原窗口和辅助功能权限。';
  }
  if (!binding.applyReady && binding.target?.kind === 'macos_ax') return '请在电脑上检查所选窗口和接收授权。';
  if (!binding.applyReady) return binding.target?.kind === 'opendesk-panel'
    ? 'OpenDesk 暂时无法接收。请检查小应用的接收状态。' : '请在电脑上绑定或聚焦接收文稿。';
}

// A new pairing may succeed before an editor is focused. Reusing a pairing
// also requests a working connection to that specific receiver.
function pairingFailed(binding: NativeBinding, reused: boolean) {
  if (binding.reason === 'cancelled') return false;
  return binding.state !== 'ACTIVE' || !binding.online || requiresPairing(binding.reason) ||
    (reused && !!receiverBindingProblem(binding));
}

type Connection = ReturnType<typeof useReceiverConnection>;
type InputChoice = Pick<Settings, 'receiverAutoSendEpoch' | 'localInputPairingEpoch' | 'localInputUnpaired' | 'panelSelection'>;

// Bind an explicit choice to the authenticated lane and panel, never to a display name or network address.
function authenticatedPanelKey({binding, health}: Connection) {
  const target = health?.target;
  if (!binding || health?.status !== 'online' || !health.panelDraftV1 || health.directFocusedInput ||
      target?.kind !== 'opendesk-panel' || !panelUUID.test(target.id) || target.bindingId !== target.id) return;
  return hash(JSON.stringify([binding.senderId, binding.targetDeviceId, binding.pairingEpoch, binding.pin, target.id]));
}

function writablePanelKey(receiver: Connection) {
  const health = receiver.health;
  return health?.receiveReady && health.applyReady && !health.problem ? authenticatedPanelKey(receiver) : undefined;
}

export function inputTargetChoice(receiver: Connection, settings: InputChoice, computer: boolean): InputChoice {
  const epoch = receiver.binding?.pairingEpoch ?? null;
  const key = computer ? writablePanelKey(receiver) : undefined;
  const panelUnavailable = receiver.health?.status === 'offline' || (receiver.health?.status === 'online' &&
    receiver.health.panelDraftV1 && !receiver.health.directFocusedInput);
  const saved = settings.panelSelection;
  const pendingKey = computer && panelUnavailable ? authenticatedPanelKey(receiver) ?? saved?.key : undefined;
  // Local cancels pending intent. An unavailable panel cannot enable automatic delivery.
  return {
    localInputPairingEpoch: computer ? null : epoch,
    localInputUnpaired: !computer && !epoch,
    receiverAutoSendEpoch: key ? epoch : null,
    panelSelection: key ? {key, pending: false} : pendingKey ? {key: pendingKey, pending: true}
      : !computer && saved ? {...saved, pending: false} : undefined,
  };
}

export function isLocalInputSelected(receiver: Connection, settings: InputChoice & Pick<Settings,'xfyunDirect'>) {
  // A failed read or an unfinished pairing cannot confirm a previous local choice.
  if (settings.xfyunDirect && (receiver.settings?.bindingReadFailed || receiver.target?.status === 'pending' || receiver.working)) return false;
  const epoch = receiver.binding?.pairingEpoch;
  if (epoch) {
    if (settings.localInputPairingEpoch === epoch) return true;
    if (receiver.health?.status === 'offline') return false;
    const panel = receiver.health?.panelDraftV1 && !receiver.health.directFocusedInput;
    const key = panel ? authenticatedPanelKey(receiver) : undefined;
    const saved = settings.panelSelection;
    if (saved?.pending) return receiver.health?.status !== 'online' || !panel || !!(key && key !== saved.key);
    return !!panel && (settings.receiverAutoSendEpoch !== epoch || !!(key && saved && saved.key !== key));
  }
  // On Android the vault can confirm a saved local choice before the network check returns.
  // Never infer local intent from a timeout, an unreadable vault or a pending pairing.
  if (receiver.bindingLoading && settings.xfyunDirect && !settings.receiverAutoSendEpoch && !settings.panelSelection?.pending) {
    const stored = receiver.storedPairingEpoch;
    return stored === null ? settings.localInputUnpaired : !!stored && stored === settings.localInputPairingEpoch;
  }
  // Missing pairing data is not consent to start recording into a different destination (S01).
  return !receiver.bindingLoading && settings.localInputUnpaired;
}

export function reconcilePanelChoice(receiver: Connection, settings: InputChoice): Partial<InputChoice> | undefined {
  const epoch = receiver.binding?.pairingEpoch;
  const health = receiver.health;
  if (!epoch || !health || health.status === 'offline') return;
  const saved = settings.panelSelection;
  const panel = health.panelDraftV1 && !health.directFocusedInput;
  const key = authenticatedPanelKey(receiver);
  if (saved?.pending) {
    if (settings.localInputPairingEpoch !== epoch && saved.key === writablePanelKey(receiver)) {
      return {receiverAutoSendEpoch: epoch, panelSelection: {...saved, pending: false}};
    }
    if (health.status === 'online' && panel && (key === saved.key ||
        (!key && !health.target && (!health.receiveReady || !health.applyReady)))) return;
    return {localInputPairingEpoch: epoch, receiverAutoSendEpoch: null, panelSelection: undefined};
  }
  if (health.status !== 'online' || !panel || settings.localInputPairingEpoch === epoch) return;
  if (key && saved && saved.key !== key) return {localInputPairingEpoch: epoch, receiverAutoSendEpoch: null, panelSelection: undefined};
  if (settings.receiverAutoSendEpoch !== epoch) return {localInputPairingEpoch: epoch};
  // Preserve explicit choices from older builds without opting a new pairing into automatic sending.
  if (key && !saved) return {panelSelection: {key, pending: false}};
}

export function useReceiverConnection(visible: boolean, onConnectionFailure: (onHint: (message: string) => void) => void) {
  const [registration, setRegistration] = useState<NativeBinding | null>(null);
  const [discovery, setDiscovery] = useState<ReceiverSearchState>({status: 'idle'});
  const [pairing, setPairing] = useState<ReceiverPairingForm | null>(null);
  const [bindingLoading, setBindingLoading] = useState(Boolean(native || web));
  const [storedPairingEpoch, setStoredPairingEpoch] = useState<string | null>();
  const [targetLoading, setTargetLoading] = useState(Boolean(native));
  const [bindingReadFailed, setBindingReadFailed] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [feedbackHint, setFeedbackHint] = useState<string>();
  const feedbackGeneration = useRef(0);
  const checkPending = useRef(false);
  const [webAvailable, setWebAvailable] = useState(false);
  const mutation = useRef(false);
  const update = useRef(0);
  const refreshing = useRef<Promise<NativeBinding | null | undefined> | null>(null);
  const knownInputMode = useRef<{epoch: string; capabilities: ReceiverCapabilities} | null>(null);
  const pairAction = useRef(0);
  const webPair = useRef<AbortController | null>(null);
  const discoveryRequest = useRef<AbortController | null>(null);

  const cancelSelectionCheck = useCallback(() => {
    feedbackGeneration.current++;
    checkPending.current = false;
    setFeedbackHint(undefined);
  }, []);

  function beginAction() {
    cancelSelectionCheck();
    const generation = feedbackGeneration.current;
    let reported = false;
    const current = () => generation === feedbackGeneration.current && AppState.currentState === 'active';
    function reportFailure() {
      if (reported || !current()) return;
      reported = true;
      onConnectionFailure(message => {
        if (current()) setFeedbackHint(message);
      });
    }
    return {current, reportFailure};
  }

  const refresh = useCallback(async (fresh = false, addresses: string[] = []) => {
    if ((!native && !web) || mutation.current) return;
    if (refreshing.current) {
      if (!fresh) return refreshing.current;
      await refreshing.current;
      if (mutation.current) return;
      if (refreshing.current) return refreshing.current;
    }
    const id = ++update.current;
    setTargetLoading(true);
    const request = (async () => {
      try {
        if (id === 1 && native?.getStoredPairingEpoch) {
          try {
            const epoch = await native.getStoredPairingEpoch();
            if (id === update.current) setStoredPairingEpoch(epoch);
          } catch { /* Fall back to the full check. */ }
        }
        let current = normalizeBinding(native ? await native.getBinding() : await receiverWebRequest<NativeBinding | null>(
          'binding', addresses.length ? {addresses} : {}, AbortSignal.timeout(15_000)));
        if (id === update.current) {
          if (web) setWebAvailable(true);
          if (native) setBindingReadFailed(false);
          if (!current || current.online) {
            knownInputMode.current = (current?.capabilities?.panelDraftV1 || current?.capabilities?.openDeskInvocation || current?.capabilities?.directFocusedInput) && current.pairingEpoch
              ? {epoch: current.pairingEpoch, capabilities: current.capabilities} : null;
          }
          if (current && !current.online && knownInputMode.current && current.pairingEpoch === knownInputMode.current.epoch) {
            current = {...current, capabilities: knownInputMode.current.capabilities, target: null, applyReady: false};
          }
          setRegistration(current);
          return current;
        }
      } catch (error) {
        if (id === update.current) {
          setRegistration(current => current && {...current, online:false, receiveReady:false, applyReady:false,
            target:current.capabilities?.openDeskInvocation || current.capabilities?.directFocusedInput ? null : current.target,
            reason:errorCode(error) ?? 'offline'});
          if (native) setBindingReadFailed(true);
        }
      } finally {
        refreshing.current = null;
        if (id === update.current) {
          setTargetLoading(false);
          setBindingLoading(false);
        }
      }
    })();
    refreshing.current = request;
    return request;
  }, []);

  // Only explicit actions own feedback. Foreground checks, delivery preflights
  // and post-pair refreshes can share the same transport without producing cues.
  async function checkConnection(onSelection?: (problem?: string) => void) {
    if (checkPending.current || mutation.current || (!web && !native)) return false;
    const action = beginAction();
    checkPending.current = true;
    const current = await refresh(true);
    if (!action.current()) return false;
    checkPending.current = false;
    if (mutation.current || current?.reason === 'cancelled') return false;
    // A working bridge may legitimately have no paired device. A previously
    // selected computer disappearing or changing identity is a failed check.
    const changed = registration && (registration.targetDeviceId !== current?.targetDeviceId ||
      (registration.pairingEpoch && registration.pairingEpoch !== current?.pairingEpoch));
    const problem = current === undefined ? '无法刷新连接状态。请重试。'
      : changed ? RECEIVER_IDENTITY_REQUIRED : current ? receiverBindingProblem(current) : undefined;
    if (problem) action.reportFailure();
    onSelection?.(problem);
    return !problem;
  }

  const refreshByUser = () => checkConnection();
  const checkSelection = (onResult: (problem?: string) => void) => checkConnection(onResult);

  useEffect(() => {
    cancelSelectionCheck();
    void refresh();
    return () => { feedbackGeneration.current++; };
  }, [refresh, visible, cancelSelectionCheck]);
  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') cancelSelectionCheck();
      if (native && state === 'active' && previous !== 'active') void refresh();
      previous = state;
    });
    return () => subscription.remove();
  }, [refresh, cancelSelectionCheck]);
  useEffect(() => {
    if (visible) return;
    if (native?.cancelPairing()) pairAction.current++;
    webPair.current?.abort();
    cancelDiscovery();
    setPairing(null);
  }, [visible]);

  function startPairing(source?: ReceiverCandidate | 'edit' | 'discovery') {
    if (mutation.current) return;
    setActionError(undefined);
    const candidate = typeof source === 'object' ? source : undefined;
    const discovered = candidate && {name: candidate.name, address: candidateAddress(candidate)};
    const form: ReceiverPairingForm = {address: discovered?.address ?? (source === 'edit' ? registration?.address ?? '' : ''),
      discovered, fromDiscovery: !!discovered || source === 'discovery', code: '', status: 'editing'};
    if (web && candidate?.deviceId) void pairDiscovered(candidate, form);
    else {
      cancelSelectionCheck();
      setPairing(form);
    }
  }

  async function pairDiscovered(candidate: ReceiverCandidate, form: ReceiverPairingForm) {
    if (!candidate.deviceId || mutation.current) return;
    const {reportFailure} = beginAction();
    const id = ++pairAction.current;
    const abort = new AbortController();
    webPair.current = abort;
    mutation.current = true;
    const checking = {...form, status: 'pairing' as const, automatic: true};
    const current = () => id === pairAction.current && !abort.signal.aborted;
    let manual = form;
    setPairing(checking);
    try {
      await refreshing.current;
      if (!current()) return;
      const receiver = await inspectWebReceiver(form.address, abort.signal);
      if (!current()) return;
      if (receiver.deviceId !== candidate.deviceId) throw new ReceiverWebError('identity-mismatch');
      manual = {...form, address: receiver.address,
        identity: {fingerprint: receiver.pin, name: receiver.deviceName || receiver.address}};
      const result = receiver.binding ?? (receiver.autoPairingOpen === true
        ? await pairDiscoveredReceiver<NativeBinding>(receiver, abort.signal) : null);
      if (!current()) return;
      if (result) {
        const binding = normalizeBinding(result);
        knownInputMode.current = (binding?.capabilities?.panelDraftV1 || binding?.capabilities?.openDeskInvocation || binding?.capabilities?.directFocusedInput) && binding.pairingEpoch
          ? {epoch: binding.pairingEpoch, capabilities: binding.capabilities} : null;
        setRegistration(binding);
        setPairing(null);
        if (binding && pairingFailed(binding, !!receiver.binding)) reportFailure();
      } else {
        setPairing(manual);
      }
    } catch (error) {
      if (!current()) return;
      const reason = errorCode(error);
      const identityRejected = ['identity-mismatch', 'tls-certificate-invalid', 'auto-pairing-rejected'].includes(reason ?? '');
      setPairing({...manual, identity: identityRejected ? undefined : manual.identity,
        status: 'error', error: automaticPairingProblem(reason)});
      reportFailure();
    } finally {
      webPair.current = null;
      mutation.current = false;
    }
  }

  async function inspectIdentity(address: string) {
    if ((!web && !native) || mutation.current || !isReceiverAddress(address)) return;
    const {reportFailure} = beginAction();
    const id = ++pairAction.current;
    const abort = web ? new AbortController() : null;
    const origin = {discovered: pairing?.discovered, fromDiscovery: pairing?.fromDiscovery};
    if (abort) webPair.current = abort;
    mutation.current = true;
    setPairing({address, ...origin, code:'', status:'pairing'});
    try {
      await refreshing.current;
      if (id !== pairAction.current || abort?.signal.aborted) return;
      const candidate = native ? null : await inspectWebReceiver(address, abort?.signal);
      const existing = normalizeBinding(native ? await native.reuseBinding(receiverAddressForNative(address)) : candidate?.binding ?? null);
      if (id !== pairAction.current || abort?.signal.aborted) return;
      if (existing) {
        setRegistration(existing);
        setPairing(null);
        if (pairingFailed(existing, true)) reportFailure();
      } else if (candidate) {
        const identity: WebIdentity = {fingerprint:candidate.pin, name:candidate.deviceName || candidate.address};
        setPairing({address:candidate.address, ...origin, code:'', status:'editing', identity});
      } else {
        setPairing({address, ...origin, code:'', status:'editing', addressChecked:true});
      }
    } catch {
      if (id === pairAction.current && !abort?.signal.aborted) {
        setPairing({address, ...origin, code:'', status:'error', error:'无法核验电脑身份。请检查地址和接收器。'});
        reportFailure();
      }
    } finally {
      if (abort) webPair.current = null;
      mutation.current = false;
    }
  }

  async function pair({address, code}: {address: string; code: string}) {
    if ((!native && !web) || mutation.current) return;
    const origin = {discovered: pairing?.discovered, fromDiscovery: pairing?.fromDiscovery};
    if (!isReceiverAddress(address)) {
      setPairing({address, ...origin, code, status: 'error', error: '请输入有效的主机名或 IP 地址及端口。IPv6 地址需放在方括号内。'});
      return;
    }
    if (!/^[0-9]{6}$/.test(code)) return;
    const {reportFailure} = beginAction();
    let identity = pairing?.address.trim() === address ? pairing.identity : undefined;
    const addressChecked = pairing?.addressChecked;
    let pairAddress = address;
    let inspecting = false;
    const id = ++pairAction.current;
    update.current++;
    mutation.current = true;
    setTargetLoading(false);
    setPairing({address, ...origin, code: '', status: 'pairing', identity, addressChecked});
    const abort = web ? new AbortController() : null;
    if (abort) webPair.current = abort;
    try {
      await refreshing.current;
      if (id !== pairAction.current || abort?.signal.aborted) return;
      let reused: NativeBinding | undefined;
      if (web && !identity) {
        inspecting = true;
        const receiver = await inspectWebReceiver(address, abort?.signal);
        if (id !== pairAction.current || abort?.signal.aborted) return;
        pairAddress = receiver.address;
        identity = {fingerprint: receiver.pin, name: receiver.deviceName || pairAddress};
        reused = receiver.binding;
        inspecting = false;
      }
      let result = reused;
      if (native) result = await native.pair(receiverAddressForNative(address), code);
      else if (!result && identity) {
        // The bridge can save the new binding after the browser disconnects.
        webPair.current = null;
        setPairing(form => form && {...form, committing: true});
        result = await receiverWebRequest<NativeBinding>('pair', {address: pairAddress, code, pin: identity.fingerprint});
      }
      if (!result) throw Error('invalid-pairing');
      const current = normalizeBinding(result);
      if (id !== pairAction.current || abort?.signal.aborted) return;
      knownInputMode.current = (current?.capabilities?.panelDraftV1 || current?.capabilities?.openDeskInvocation || current?.capabilities?.directFocusedInput) && current.pairingEpoch
        ? {epoch: current.pairingEpoch, capabilities: current.capabilities} : null;
      setRegistration(current);
      setPairing(null);
      // Android's pair() may internally reuse the active binding.
      const sameBinding = !!registration?.pairingEpoch && registration.pairingEpoch === current?.pairingEpoch &&
        registration.targetDeviceId === current.targetDeviceId;
      if (current && pairingFailed(current, !!reused || sameBinding)) reportFailure();
    } catch (error) {
      const reason = errorCode(error);
      const inspectAgain = inspecting || ['inspection-required', 'identity-mismatch', 'tls-certificate-invalid'].includes(reason ?? '');
      if (id === pairAction.current && !abort?.signal.aborted) {
        setPairing({address: pairAddress, ...origin, code: '', status: 'error', addressChecked, identity:inspectAgain ? undefined : identity, error: reason === 'incorrect-code'
          ? '六位码不匹配，请核对后重试。' : reason === 'code-unavailable'
            ? '六位码已失效，请在电脑上生成新码。' : reason === 'code-locked'
              ? '配对尝试过多，请稍后在电脑上生成新码。' : inspectAgain ? '无法核验电脑身份。请检查地址和接收器。'
            : '配对失败，请核对地址及六位码是否仍有效。'});
        reportFailure();
      }
    } finally {
      if (abort) webPair.current = null;
      mutation.current = false;
      if (id === pairAction.current && !abort?.signal.aborted) void refresh();
    }
  }

  function cancelPairing() {
    if (mutation.current && pairing?.status === 'pairing') {
      if (web) {
        if (!webPair.current) return false;
        webPair.current.abort();
      } else if (!native?.cancelPairing()) return false;
      pairAction.current++;
    }
    cancelSelectionCheck();
    setPairing(null);
    return true;
  }

  async function revoke(deviceId: string) {
    if ((!native && !web) || mutation.current || deviceId !== registration?.targetDeviceId) return;
    cancelSelectionCheck();
    mutation.current = true;
    update.current++;
    setRevoking(true);
    setActionError(undefined);
    try {
      await refreshing.current;
      const result = native ? await native.revoke() : await receiverWebRequest<{remoteRevoked:boolean}>('revoke', {});
      setRegistration(null);
      if (!result.remoteRevoked) setActionError('本机的配对已撤销，请到原电脑撤销接收授权。');
    } catch { setActionError('撤销失败，请检查原电脑的连接后重试。'); }
    finally {
      mutation.current = false;
      setRevoking(false);
      void refresh();
    }
  }

  let target: AuthorizedReceiverTarget | null = null;
  let health: Health | null = null;
  const binding: ReceiverLane | null = registration?.state === 'ACTIVE' && registration.pairingEpoch ?
    {senderId: registration.senderId, targetDeviceId: registration.targetDeviceId, pin: registration.pin,
      pairingEpoch: registration.pairingEpoch} : null;
  if (registration) {
    const status = requiresPairing(registration.reason) ? 'reauthorize' : registration.online ? 'online' : 'offline';
    const openDeskInvocation = registration.capabilities?.openDeskInvocation === true;
    const directFocusedInput = registration.capabilities?.directFocusedInput === true;
    health = {status, problem: receiverBindingProblem(registration), receiveReady: registration.receiveReady, applyReady: registration.applyReady,
      target: registration.target ?? undefined, panelDraftV1: registration.capabilities?.panelDraftV1 === true,
      openDeskInvocation, directFocusedInput,
      focusedInputCaptureV1: registration.capabilities?.focusedInputCaptureV1 === true,
      focusedInputNewlineV1: registration.capabilities?.focusedInputNewlineV1 === true,
      focusedInputUndoV1: registration.capabilities?.focusedInputUndoV1 === true};
    const targetStatus = registration.state === 'PENDING' ? 'pending' : targetLoading ? 'checking'
      : status === 'online' && health.problem ? 'blocked' : status;
    target = {deviceId: registration.targetDeviceId, name: registration.deviceName || registration.address,
      address: registration.address, status: targetStatus,
      panelDraft: health.panelDraftV1 && !directFocusedInput};
    target.destination = health.target;
    if (!targetLoading) target.reason = health.problem;
  }

  function cancelDiscovery() {
    if (discoveryRequest.current || discovery.status !== 'idle') cancelSelectionCheck();
    discoveryRequest.current?.abort();
    discoveryRequest.current = null;
    setDiscovery({status: 'idle'});
  }

  async function discover() {
    if (discoveryRequest.current || (!native && !web)) return;
    const {reportFailure} = beginAction();
    const request = new AbortController();
    discoveryRequest.current = request;
    setDiscovery({status: 'searching'});
    const timeout = web ? setTimeout(() => {
      if (discoveryRequest.current === request) {
        setDiscovery({status: 'error'});
        reportFailure();
      }
      request.abort();
    }, 15_000) : undefined;
    try {
      const candidates = native ? await native.discover() : await discoverReceivers(request.signal);
      if (request.signal.aborted) return;
      setDiscovery(candidates.length ? {status: 'found', candidates} : {status: 'empty'});
      if (registration) {
        const addresses = candidates.filter(candidate => candidate.deviceId === registration.targetDeviceId)
          .map(candidateAddress).slice(0, 4);
        void refresh(true, addresses);
      }
    } catch {
      if (!request.signal.aborted) {
        setDiscovery({status: 'error'});
        reportFailure();
      }
    } finally {
      clearTimeout(timeout);
      if (discoveryRequest.current === request) discoveryRequest.current = null;
    }
  }

  const settings: NativeComputerSettings | undefined = native || webAvailable ? {
    target, targetLoading, bindingReadFailed, pairing, revoking, actionError: actionError ?? feedbackHint,
    onStartPairing: startPairing,
    onInspectIdentity: web || (registration?.state === 'ACTIVE' && target?.status !== 'reauthorize') ? inspectIdentity : undefined,
    onAddressChange: value => setPairing(current => current && {...current, address: normalizeReceiverAddressInput(value),
      identity: undefined, addressChecked: false, status: 'editing', error: undefined}),
    onCodeChange: code => setPairing(current => current && {...current, code: code.replace(/[^0-9]/g, ''), status: 'editing'}),
    onPair: pair,
    onCancelPairing: cancelPairing,
    onRevoke: revoke,
    onRefreshTarget: refreshByUser,
  } : undefined;
  return {settings, binding, bindingLoading, storedPairingEpoch, health, target, refresh, refreshByUser, checkSelection, cancelSelectionCheck,
    feedbackHint, discovery, discover, cancelDiscovery, checking: targetLoading, working: !!revoking || mutation.current};
}
