import {useCallback, useEffect, useRef, useState} from 'react';
import {requireOptionalNativeModule} from 'expo-modules-core';
import {AppState, Platform} from 'react-native';
import {hash} from './core';
import type {Settings} from './storage';
import type {AuthorizedReceiverTarget, NativeComputerSettings, ReceiverPairingForm} from './ComputerSettings';
import {candidateAddress, discoverReceivers, isReceiverAddress, normalizeReceiverAddressInput, receiverAddressForForm, receiverAddressForNative, receiverAddresses, receiverEndpoints, visibleReceiverCandidates, type ReceiverCandidate, type ReceiverSearchState} from './receiverDiscovery';
import type {ReceiverLane, ReceiverTarget, ReceiverTransport, Exchange} from './receiverDelivery';
import {directCaptureStatus, OPEN_FOCUSED_INPUT_INSTRUCTION, RECEIVER_ACCESSIBILITY_PERMISSION, RECEIVER_IDENTITY_REQUIRED, RECEIVER_OFFLINE} from './receiverDeliveryActions';
import {exchangeWebOnce, pairDiscoveredReceiver, ReceiverWebError, receiverWebRequest} from './receiverWeb';

type ReceiverCapabilities = {
  panelDraftV1?: boolean; openDeskInvocation?: boolean; directFocusedInput?: boolean; focusedInputCaptureV1?: boolean;
  focusedInputNewlineV1?: boolean; focusedInputUndoV1?: boolean;
};
export type NativeBinding = Omit<ReceiverLane, 'pairingEpoch'> & {
  confirmationTimedOut?: boolean;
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
  listBindings?(): Promise<NativeBinding[]>;
  selectBinding?(id:string, epoch:string): Promise<NativeBinding>;
  checkBinding?(id:string, epoch:string|null): Promise<NativeBinding>;
  revokeBinding?(id:string, epoch:string): Promise<{remoteRevoked:boolean}>;
  sampleDirection?(): Promise<import('./pointing').Direction>;
  getStoredPairingEpoch?(): Promise<string | null>;
  getBinding(): Promise<NativeBinding | null>;
  reuseKnownBinding?(address: string, deviceId: string, epoch: string): Promise<NativeBinding>;
  reuseBinding(address: string): Promise<NativeBinding | null>;
  pairForDevice?(address: string, deviceId: string, code: string): Promise<NativeBinding>;
  pairDiscovered?(address: string, deviceId: string): Promise<NativeBinding | null>;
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

async function inspectWebReceiver(address: string, signal?: AbortSignal, deviceId?: string) {
  const receiver = await receiverWebRequest<WebInspection>('inspect', deviceId ? {address, deviceId} : {address}, signal);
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
      return '电脑正在处理另一项配对。请稍后重新查找并选择电脑。';
    case 'auto-pairing-rate-limited':
      return '配对尝试过多。请稍等片刻，再查找并选择电脑。';
    case 'offline':
    case 'timeout':
      return '暂时连不到所选电脑。请确认两台设备在同一局域网，且电脑上的 OpenDesk 已开启接收，再重试。';
    case 'bridge-unavailable':
    case 'receiver-web-unavailable':
      return '网页配对服务暂不可用。请刷新网页后重试。';
    default: return '自动配对结果未确认。请先检查电脑连接状态。';
  }
}

export function receiverBindingProblem(binding: NativeBinding): string | undefined {
  if (binding.state !== 'ACTIVE') return '配对结果待确认。恢复连接后请刷新原电脑的状态。';
  if (requiresPairing(binding.reason)) return RECEIVER_IDENTITY_REQUIRED;
  if (!binding.online) return RECEIVER_OFFLINE;
  if (binding.capabilities?.panelDraftV1 && !binding.capabilities.directFocusedInput) {
    if (binding.reason === 'receiver-paused') return '手机接收已暂停。请在电脑的 OpenDesk 中恢复手机接收。';
    if (binding.reason === 'panel-draft-unbound') return '电脑接收尚未绑定。结果待查时先点「查询原投递」，不要重发。请在电脑「连接手机」窗口点「恢复接收」，旧版可在托盘菜单选「恢复面板接收」。回手机点「刷新状态」。若接收设置已变，请先在电脑上核实，再重新选择电脑。';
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

type Connection = {binding:ReceiverLane|null; health: Health|null; multi?: boolean; pairedFromDiscovery?: boolean; renewedFromEpoch?: string};
export async function sampleDirection() {
  if (!native?.sampleDirection) throw Error('方向传感器不可用，请手选电脑。');
  try { return await native.sampleDirection(); }
  catch (error) { throw Error((error as Error)?.message || '方向不稳定，请对准后重试。'); }
}
type InputChoice = Pick<Settings, 'receiverAutoSendEpoch' | 'localInputPairingEpoch' | 'localInputUnpaired' | 'panelSelection'>;

// Bind an explicit choice to the authenticated lane and panel, never to a display name or network address.
export function authenticatedPanelKey({binding, health}: Connection) {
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

// The first saved computer becomes the default device. An explicit local
// destination must survive that transition, even for a direct-input receiver.
function carryLocalChoice(receiver: Connection, settings: InputChoice) {
  if (settings.receiverAutoSendEpoch || settings.panelSelection?.pending) return false;
  // A scoped renewal can carry the explicit phone choice, never an old send permission.
  if (receiver.renewedFromEpoch && receiver.renewedFromEpoch === settings.localInputPairingEpoch) return true;
  return (receiver.multi || receiver.pairedFromDiscovery) && settings.localInputUnpaired && !settings.localInputPairingEpoch;
}

export function isLocalInputSelected(receiver: ReturnType<typeof useReceiverConnection>, settings: InputChoice & Pick<Settings,'xfyunDirect'>) {
  // A failed read or an unfinished pairing cannot confirm a previous local choice.
  if (settings.xfyunDirect && (receiver.settings?.bindingReadFailed || receiver.target?.status === 'pending' || receiver.working)) return false;
  const epoch = receiver.binding?.pairingEpoch;
  if (epoch) {
    if (settings.localInputPairingEpoch === epoch || carryLocalChoice(receiver, settings)) return true;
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
  if (epoch && carryLocalChoice(receiver, settings)) return inputTargetChoice(receiver, settings, false);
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

function sameRegistration(a: NativeBinding, b: NativeBinding | ReceiverLane) {
  return a.targetDeviceId === b.targetDeviceId && a.senderId === b.senderId && a.pin === b.pin && a.pairingEpoch === b.pairingEpoch;
}

export function connectionFor(registration: NativeBinding | null, targetLoading = false) {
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
    target = {deviceId: registration.targetDeviceId, name: registration.deviceName || registration.address, epoch: registration.pairingEpoch ?? '',
      address: registration.address, status: targetStatus,
      panelDraft: health.panelDraftV1 && !directFocusedInput};
    target.destination = health.target;
    if (!targetLoading) target.reason = health.problem;
  }

  return {binding, health, target};
}

export function useReceiverConnection(visible: boolean, onConnectionFailure: (onHint: (message: string) => void) => void) {
  const [bindings, setBindings] = useState<NativeBinding[]>([]);
  // Frozen voice segments and settings callbacks can outlive the render that
  // created them. Check their lane against the latest vault snapshot.
  const inventory = useRef<NativeBinding[]>([]);
  const latestChecks = useRef(new Map<string, {lane: ReceiverLane; generation: number; done: Promise<void>}>());
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [registration, setRegistration] = useState<NativeBinding | null>(null);
  const discoveredBinding = useRef<NativeBinding | null>(null);
  const [discovery, setDiscovery] = useState<ReceiverSearchState>({status: 'idle'});
  const [pairing, setPairing] = useState<ReceiverPairingForm | null>(null);
  const [bindingLoading, setBindingLoading] = useState(Boolean(native || web));
  const [initialEpoch, setInitialEpoch] = useState<string | null>();
  const [targetLoading, setTargetLoading] = useState(Boolean(native));
  const [bindingReadFailed, setBindingReadFailed] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [confirmationTimedOut, setConfirmationTimedOut] = useState(false);
  const [pairedDeviceId, setPairedDeviceId] = useState<string>();
  const [reusedPairingEpoch, setReusedPairingEpoch] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [feedbackHint, setFeedbackHint] = useState<string>();
  const feedbackGeneration = useRef(0);
  const checkPending = useRef(false);
  const [webAvailable, setWebAvailable] = useState(false);
  const mutation = useRef(false);
  const update = useRef(0);
  const refreshing = useRef<Promise<NativeBinding | null | undefined> | null>(null);
  const knownInputMode = useRef<{binding: NativeBinding; capabilities: ReceiverCapabilities} | null>(null);
  const editing = useRef<AuthorizedReceiverTarget | undefined>(undefined);
  const renewal = useRef<{deviceId:string; before:string; after:string} | null>(null);
  const pairAction = useRef(0);
  const pairAbort = useRef<AbortController | null>(null);
  const discoveryRequest = useRef<AbortController | null>(null);

  function publishBindings(rows: NativeBinding[]) {
    inventory.current = rows;
    setBindings(rows);
  }

  function activeLane(lane: ReceiverLane) {
    return !!lane.pairingEpoch && inventory.current.some(row => row.state === 'ACTIVE' && sameRegistration(row, lane));
  }

  function updateBinding(row: NativeBinding) {
    publishBindings(inventory.current.map(item => sameRegistration(item, row) ? row : item));
  }

  function withKnownMode(row: NativeBinding) {
    if (row.online || row.state !== 'ACTIVE') return row;
    // Offline checks can omit capabilities. Keep only this exact pairing's
    // input mode, never its previous target or permission to write.
    const previous = inventory.current.find(item => sameRegistration(item, row))?.capabilities;
    const known = knownInputMode.current;
    const capabilities = previous ?? (known && sameRegistration(row, known.binding) ? known.capabilities : undefined);
    return capabilities ? {...row, capabilities, target: null, applyReady: false} : row;
  }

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

  // Authentication for an immutable lane must never change the manual selection.
  async function authenticate(lane: ReceiverLane) {
    if (!native?.checkBinding || !activeLane(lane)) return;
    const id = lane.targetDeviceId;
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    const request = {lane, generation: update.current, done};
    latestChecks.current.set(id, request);
    try {
      const result = normalizeBinding(await native.checkBinding(id, lane.pairingEpoch));
      if (latestChecks.current.get(id) !== request) return;
      if (!result || result.state !== 'ACTIVE' || !sameRegistration(result, lane) || !activeLane(lane)) return;
      if (result.reason === 'authorization-revoked') {
        publishBindings(inventory.current.filter(item => !sameRegistration(item, result)));
        setRegistration(item => item && sameRegistration(item, result) ? null : item);
        return;
      }
      const row = withKnownMode(result);
      if (request.generation === update.current && !mutation.current) {
        updateBinding(row);
        setRegistration(item => item && sameRegistration(item, row) ? row : item);
      }
      return row;
    } finally {
      if (latestChecks.current.get(id) === request) latestChecks.current.delete(id);
      finish();
    }
  }

  async function selectComputer(lane: ReceiverLane) {
    if (!native?.selectBinding || mutation.current || !activeLane(lane)) return;
    const action = beginAction();
    mutation.current = true;
    update.current++;
    setTargetLoading(true);
    setActionError(undefined);
    try {
      await refreshing.current;
      if (!activeLane(lane)) throw Error('binding-unavailable');
      const result = normalizeBinding(await native.selectBinding(lane.targetDeviceId, lane.pairingEpoch));
      if (!result || !sameRegistration(result, lane) || result.state !== 'ACTIVE' || !activeLane(lane)) throw Error('identity-mismatch');
      const row = withKnownMode(result);
      if (row.reason === 'authorization-revoked') {
        publishBindings(inventory.current.filter(item => !sameRegistration(item, row)));
        setRegistration(null);
        throw Error('authorization-revoked');
      }
      updateBinding(row);
      setRegistration(row);
      setBindingReadFailed(false);
      if (receiverBindingProblem(row)) action.reportFailure();
      return connectionFor(row);
    } catch {
      setActionError(RECEIVER_IDENTITY_REQUIRED);
      action.reportFailure();
    } finally {
      mutation.current = false;
      setTargetLoading(false);
      setBindingLoading(false);
    }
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
            if (id === update.current) setInitialEpoch(epoch);
          } catch { /* Fall back to the full check. */ }
        }
        let current = normalizeBinding(native ? await native.getBinding() : await receiverWebRequest<NativeBinding | null>(
          'binding', addresses.length ? {addresses} : {}, AbortSignal.timeout(15_000)));
        if (id === update.current) {
          if (web) setWebAvailable(true);
          if (native) setBindingReadFailed(false);
          if (!current || current.online) {
            knownInputMode.current = (current?.capabilities?.panelDraftV1 || current?.capabilities?.openDeskInvocation || current?.capabilities?.directFocusedInput) && current.pairingEpoch
              ? {binding: current, capabilities: current.capabilities} : null;
          }
          if (current) current = withKnownMode(current);
          if (native?.listBindings) {
            let rows = (await native.listBindings()).map(row => normalizeBinding(row)!);
            if (id !== update.current) return;
            // Resolve uncertain finishes using pinned health. A recovered epoch
            // can replace an old one but cannot inherit the manual selection.
            const pending = rows.filter(row => row.state === 'PENDING');
            if (pending.length && native.checkBinding && (visibleRef.current || fresh)) {
              await Promise.allSettled(pending.map(row => native.checkBinding!(row.targetDeviceId, null)));
              if (id !== update.current) return;
              rows = (await native.listBindings()).map(row => normalizeBinding(row)!);
              if (id !== update.current) return;
            }
            if (current && !rows.some(row => sameRegistration(row, current!))) current = null;
            // listBindings is local-only. Keep the verified health of the
            // selected computer in its own row when the user switches away.
            publishBindings(rows.map(row => current && sameRegistration(row, current) ? current : withKnownMode(row)));
            // Only connection management actively probes the other computers.
            if (visibleRef.current) for (const row of rows) {
              if (row.pairingEpoch && row.state === 'ACTIVE' && (!current || !sameRegistration(row, current))) {
                // A second native probe would cancel an in-flight voice check.
                const running = latestChecks.current.get(row.targetDeviceId);
                if (running && sameRegistration(row, running.lane)) running.generation = id;
                else void authenticate({...row, pairingEpoch:row.pairingEpoch}).catch(() => {});
              }
            }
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
    let current = await refresh(true);
    // Web has no OS discovery cache. Re-selecting a disconnected computer
    // may need fresh Bonjour hints even if the user never opened Find.
    if (web && onSelection && action.current() && registration && current?.state === 'ACTIVE' &&
        sameRegistration(current, registration) && !current.online && current.reason !== 'authorization-revoked') {
      try {
        const {endpoints} = receiverEndpoints(await discoverReceivers(AbortSignal.timeout(15_000)));
        const addresses = receiverAddresses(endpoints, current.targetDeviceId);
        if (action.current() && addresses.length) current = await refresh(true, addresses);
      } catch { /* Keep the authenticated check's error if discovery is unavailable. */ }
    }
    if (!action.current()) return false;
    checkPending.current = false;
    if (mutation.current || current?.reason === 'cancelled') return false;
    // A working bridge may legitimately have no paired device. A previously
    // selected computer disappearing or changing identity is a failed check.
    const changed = registration && (!current || !sameRegistration(registration, current));
    const problem = current === undefined ? '无法刷新连接状态。请重试。'
      : changed ? RECEIVER_IDENTITY_REQUIRED : current ? receiverBindingProblem(current) : undefined;
    if (problem) action.reportFailure();
    onSelection?.(problem);
    return !problem;
  }

  const refreshByUser = () => {
    setReusedPairingEpoch(undefined);
    return checkConnection();
  };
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
    setPairedDeviceId(undefined);
    setReusedPairingEpoch(undefined);
    if (native?.cancelPairing()) pairAction.current++;
    pairAbort.current?.abort();
    cancelDiscovery();
    editing.current = undefined;
    setPairing(null);
  }, [visible]);

  function startPairing(source?: ReceiverCandidate | 'edit' | 'discovery', edit?: AuthorizedReceiverTarget) {
    if (mutation.current) return;
    setActionError(undefined);
    setPairedDeviceId(undefined);
    setReusedPairingEpoch(undefined);
    setConfirmationTimedOut(false);
    editing.current = source === 'edit' ? edit : undefined;
    const candidate = typeof source === 'object' ? source : undefined;
    const discovered = candidate && {name: candidate.name, address: candidateAddress(candidate)};
    const form: ReceiverPairingForm = {address: discovered?.address ?? (source === 'edit' ? edit?.address ?? registration?.address ?? '' : ''),
      discovered, fromDiscovery: !!discovered || source === 'discovery', code: '', status: 'editing'};
    if ((web || native?.pairDiscovered) && candidate?.deviceId) void pairDiscovered(candidate, form);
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
    pairAbort.current = abort;
    mutation.current = true;
    const checking = {...form, status: 'pairing' as const, automatic: true};
    const current = () => id === pairAction.current && !abort.signal.aborted && visibleRef.current;
    let manual = form;
    let result: NativeBinding | null = null;
    let reused = false;
    setPairing(checking);
    try {
      await refreshing.current;
      if (!current()) return;
      if (native?.pairDiscovered) {
        // The native bridge owns the TLS connection, proof and encrypted pending record.
        result = await native.pairDiscovered(receiverAddressForNative(form.address), candidate.deviceId);
        reused = !!result?.pairingEpoch && result.pairingEpoch === registration?.pairingEpoch;
      } else {
        const receiver = await inspectWebReceiver(form.address, abort.signal, candidate.deviceId);
        if (!current()) return;
        if (receiver.deviceId !== candidate.deviceId || receiver.address !== form.address) throw new ReceiverWebError('identity-mismatch');
        manual = {...form, address: receiver.address,
          identity: {fingerprint: receiver.pin, name: receiver.deviceName || receiver.address}};
        reused = !!receiver.binding;
        result = receiver.binding ?? (receiver.autoPairingOpen === true
          ? await pairDiscoveredReceiver<NativeBinding>(receiver, abort.signal) : null);
      }
      if (!current()) return;
      if (result) {
        if (result.targetDeviceId !== candidate.deviceId) throw new ReceiverWebError('identity-mismatch');
        const binding = normalizeBinding(result);
        if (!native?.listBindings) {
          discoveredBinding.current = binding;
          knownInputMode.current = (binding?.capabilities?.panelDraftV1 || binding?.capabilities?.openDeskInvocation || binding?.capabilities?.directFocusedInput) && binding.pairingEpoch
            ? {binding, capabilities: binding.capabilities} : null;
          setRegistration(binding);
        }
        setPairedDeviceId(binding?.targetDeviceId);
        setPairing(null);
        if (binding && pairingFailed(binding, reused)) reportFailure();
      } else {
        setPairing(manual);
      }
    } catch (error) {
      if (!current()) return;
      const reason = errorCode(error);
      // Only a closed window is an invitation to type a code. Keep the
      // keyboard closed for refusals, throttling and uncertain outcomes.
      const closed = reason === 'auto-pairing-closed';
      setPairing({...manual, identity: closed ? manual.identity : undefined, automatic: !closed,
        status: 'error', error: automaticPairingProblem(reason)});
      reportFailure();
    } finally {
      pairAbort.current = null;
      mutation.current = false;
      // Cancellation can race a vault commit. Re-read the inventory without
      // applying the late response to the form or selecting its computer.
      if (native?.listBindings && (result || abort.signal.aborted)) void refresh();
    }
  }

  async function inspectIdentity(address: string) {
    if ((!web && !native) || mutation.current || !isReceiverAddress(address)) return;
    const {reportFailure} = beginAction();
    const id = ++pairAction.current;
    const abort = web ? new AbortController() : null;
    const origin = {discovered: pairing?.discovered, fromDiscovery: pairing?.fromDiscovery};
    if (abort) pairAbort.current = abort;
    mutation.current = true;
    setPairing({address, ...origin, code:'', status:'pairing'});
    try {
      await refreshing.current;
      if (id !== pairAction.current || abort?.signal.aborted) return;
      const edit = editing.current;
      const candidate = native ? null : await inspectWebReceiver(address, abort?.signal, edit?.deviceId);
      let existing = normalizeBinding(candidate?.binding ?? null);
      if (web && edit && !edit.epoch && (!existing || existing.targetDeviceId !== edit.deviceId)) {
        // Checking an unresolved row never turns Edit into an unscoped add.
        throw Error('binding-unavailable');
      }
      if (web && edit?.epoch) {
        // A known row only moves after the bridge proves this exact registration.
        // A preview of a different machine belongs in Add manually, never Edit.
        if (!registration || registration.targetDeviceId !== edit.deviceId || registration.pairingEpoch !== edit.epoch ||
            !existing?.online || existing.state !== 'ACTIVE' || !sameRegistration(existing, registration)) {
          throw Error('identity-mismatch');
        }
      } else if (native && edit?.epoch) {
        // An edit must never move another saved computer or become a first pairing.
        const row = inventory.current.find(item => item.targetDeviceId === edit.deviceId && item.pairingEpoch === edit.epoch);
        if (!row || !native.reuseKnownBinding) throw Error('binding-unavailable');
        existing = normalizeBinding(await native.reuseKnownBinding(receiverAddressForNative(address), edit.deviceId, edit.epoch));
        if (!existing?.online || !sameRegistration(existing, row)) throw Error('identity-mismatch');
      } else if (native && edit) {
        // An unresolved finish is scoped to the original pending record.
        if (!native.checkBinding) throw Error('binding-unavailable');
        existing = normalizeBinding(await native.checkBinding(edit.deviceId, null));
        if (!existing || existing.targetDeviceId !== edit.deviceId) throw Error('identity-mismatch');
      } else if (native) existing = normalizeBinding(await native.reuseBinding(receiverAddressForNative(address)));
      if (id !== pairAction.current || abort?.signal.aborted) return;
      if (existing) {
        if (!native?.listBindings) setRegistration(existing);
        setPairedDeviceId(existing.targetDeviceId);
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
      if (abort) pairAbort.current = null;
      mutation.current = false;
      if (native?.listBindings && id === pairAction.current) void refresh();
    }
  }

  async function pair({address, code}: {address: string; code: string}) {
    const retryDeviceId = pairing?.retryDeviceId;
    if ((!native && !web) || mutation.current || (editing.current && retryDeviceId !== editing.current.deviceId) ||
        (retryDeviceId && (retryDeviceId !== editing.current?.deviceId || bindingReadFailed ||
          pairing?.address.trim() !== address || pairing.code !== code))) return;
    // A delayed submit event from the old row cannot re-pair a renewed one.
    if (retryDeviceId && native?.listBindings && inventory.current.some(row =>
      row.targetDeviceId === retryDeviceId && row.state === 'ACTIVE' && row.pairingEpoch !== editing.current?.epoch)) return;
    const origin = {discovered: pairing?.discovered, fromDiscovery: pairing?.fromDiscovery, retryDeviceId};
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
    if (abort) pairAbort.current = abort;
    try {
      await refreshing.current;
      if (id !== pairAction.current || abort?.signal.aborted) return;
      let reused: NativeBinding | undefined;
      if (web && (!identity || retryDeviceId)) {
        inspecting = true;
        const receiver = await inspectWebReceiver(address, abort?.signal, retryDeviceId);
        if (retryDeviceId && (receiver.deviceId !== retryDeviceId ||
            (receiver.binding && receiver.binding.targetDeviceId !== retryDeviceId))) throw new ReceiverWebError('identity-mismatch');
        if (id !== pairAction.current || abort?.signal.aborted) return;
        pairAddress = receiver.address;
        identity = {fingerprint: receiver.pin, name: receiver.deviceName || pairAddress};
        reused = receiver.binding;
        inspecting = false;
      }
      let result = reused;
      if (native && retryDeviceId) {
        if (!native.pairForDevice) throw Error('unsupported');
        result = await native.pairForDevice(receiverAddressForNative(address), retryDeviceId, code);
      } else if (native) result = await native.pair(receiverAddressForNative(address), code);
      else if (!result && identity) {
        // The bridge can save the new binding after the browser disconnects.
        pairAbort.current = null;
        setPairing(form => form && {...form, committing: true});
        result = await receiverWebRequest<NativeBinding>('pair', {address: pairAddress, code, pin: identity.fingerprint});
      }
      if (!result || (retryDeviceId && result.targetDeviceId !== retryDeviceId)) throw Error('invalid-pairing');
      const current = normalizeBinding(result);
      if (id !== pairAction.current || abort?.signal.aborted) return;
      knownInputMode.current = (current?.capabilities?.panelDraftV1 || current?.capabilities?.openDeskInvocation || current?.capabilities?.directFocusedInput) && current.pairingEpoch
        ? {binding: current, capabilities: current.capabilities} : null;
      if (!native?.listBindings) setRegistration(current);
      if (current?.reason === 'authorization-revoked') {
        setPairing({address:pairAddress,...origin,code:'',status:'error',error:'配对未获确认，请在电脑上生成新码后重试。'});
        reportFailure();
        return;
      }
      setConfirmationTimedOut(current?.confirmationTimedOut === true);
      setPairedDeviceId(current?.targetDeviceId);
      setPairing(null);
      // Editing B while A is selected must compare the result with B. Never
      // infer reuse from its address, a pending row or a matching name.
      const previous = retryDeviceId && native?.listBindings
        ? inventory.current.find(row => row.targetDeviceId === retryDeviceId && row.pairingEpoch === editing.current?.epoch)
        : registration;
      const sameBinding = !!current?.pairingEpoch && !!previous && sameRegistration(current, previous);
      const edit = editing.current;
      if (retryDeviceId && edit?.deviceId === retryDeviceId && edit.epoch && current?.state === 'ACTIVE' &&
          current.pairingEpoch && current.pairingEpoch !== edit.epoch) {
        renewal.current = {deviceId:retryDeviceId, before:edit.epoch, after:current.pairingEpoch};
      }
      setReusedPairingEpoch(retryDeviceId && sameBinding && current.state === 'ACTIVE' && current.online
        ? current.pairingEpoch ?? undefined : undefined);
      if (current && pairingFailed(current, !!reused || sameBinding)) reportFailure();
    } catch (error) {
      const reason = errorCode(error);
      const inspectAgain = inspecting || ['inspection-required', 'identity-mismatch', 'tls-certificate-invalid'].includes(reason ?? '');
      if (id === pairAction.current && !abort?.signal.aborted) {
        setPairing({address: pairAddress, ...origin, code: '', status: 'error', addressChecked, identity:inspectAgain ? undefined : identity,
          error: reason === 'timeout' ? '连接超时，请检查电脑后重新输入配对码。'
          : retryDeviceId && reason === 'offline' ? '无法连接已配对电脑。'
          : reason === 'incorrect-code'
          ? '六位码不匹配，请核对后重试。' : reason === 'code-unavailable'
            ? '六位码已失效，请在电脑上生成新码。' : reason === 'code-locked'
              ? '配对尝试过多，请稍后在电脑上生成新码。' : inspectAgain ? '无法核验电脑身份。请检查地址和接收器。'
            : '配对失败，请核对地址及六位码是否仍有效。'});
        reportFailure();
      }
    } finally {
      if (abort) pairAbort.current = null;
      mutation.current = false;
      if (id === pairAction.current && !abort?.signal.aborted) void refresh();
    }
  }

  function cancelPairing() {
    if (mutation.current && pairing?.status === 'pairing') {
      if (web) {
        if (!pairAbort.current) return false;
        pairAbort.current.abort();
      } else if (pairAbort.current) {
        // A selected candidate can still be waiting for the previous refresh.
        pairAbort.current.abort();
        native?.cancelPairing();
      } else if (!native?.cancelPairing()) return false;
      pairAction.current++;
    }
    cancelSelectionCheck();
    editing.current = undefined;
    setPairing(null);
    return true;
  }

  async function revoke(deviceId: string, epoch?: string) {
    const specific = native?.revokeBinding && epoch !== undefined;
    if ((!native && !web) || mutation.current || (!specific && deviceId !== registration?.targetDeviceId)) return;
    cancelSelectionCheck();
    mutation.current = true;
    update.current++;
    setRevoking(true);
    setActionError(undefined);
    try {
      await refreshing.current;
      const result = specific ? await native!.revokeBinding!(deviceId,epoch!) : native ? await native.revoke() : await receiverWebRequest<{remoteRevoked:boolean}>('revoke', {});
      if (specific) publishBindings(inventory.current.filter(row => row.targetDeviceId !== deviceId || (row.pairingEpoch ?? '') !== epoch));
      if (!specific || (registration?.targetDeviceId === deviceId && (registration.pairingEpoch ?? '') === epoch)) setRegistration(null);
      if (!result.remoteRevoked) setActionError('本机的配对已撤销，请到原电脑撤销接收授权。');
    } catch { setActionError('撤销失败，请检查原电脑的连接后重试。'); }
    finally {
      mutation.current = false;
      setRevoking(false);
      void refresh();
    }
  }

  const {binding, health, target} = connectionFor(registration, targetLoading);
  const storedPairingEpoch = native?.listBindings && !bindingLoading
    ? binding?.pairingEpoch ?? (bindings.some(row => row.state === 'PENDING') ? '' : null) : initialEpoch;
  const records = bindings.map(row => registration && sameRegistration(row, registration) ? registration : row);
  const computers = records.map(row => connectionFor(row, targetLoading));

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
      const raw = native ? await native.discover() : await discoverReceivers(request.signal);
      if (request.signal.aborted) return;
      // Android's discover() seeds the NSD cache. Its native health probe
      // authenticates all candidate addresses and commits only the original
      // lane. listBindings() alone would replace this proof with unchecked rows.
      await refreshing.current;
      if (request.signal.aborted) return;
      const saved = native?.listBindings ? inventory.current : registration ? [registration] : [];
      const known = saved.map(row => ({deviceId: row.targetDeviceId, address: row.address}));
      const {endpoints, identityConflict} = receiverEndpoints(raw, known);
      const active = saved.filter(row => row.state === 'ACTIVE' && row.pairingEpoch);
      const advertised = new Set(endpoints.map(candidate => candidate.deviceId).filter(Boolean));
      let refreshed = 0;
      if (native?.checkBinding && native.listBindings) {
        await Promise.all(active.map(async row => {
          // A probe started before discovery may still be using stale cache.
          // Let it finish so a management action cannot cancel a voice check.
          await latestChecks.current.get(row.targetDeviceId)?.done;
          if (request.signal.aborted || mutation.current) return;
          const checked = await authenticate({...row, pairingEpoch:row.pairingEpoch!}).catch(() => undefined);
          if (checked?.online && advertised.has(row.targetDeviceId)) refreshed++;
        }));
      } else if (registration) {
        const addresses = registration.state === 'ACTIVE' ? receiverAddresses(endpoints, registration.targetDeviceId) : [];
        const checked = await refresh(true, addresses);
        if (addresses.length && checked?.online && sameRegistration(checked, registration)) refreshed++;
      }
      if (request.signal.aborted) return;
      // Never promote a failed probe to a new pairing in this same scan.
      const candidates = visibleReceiverCandidates(endpoints, known);
      setDiscovery(candidates.length || identityConflict || refreshed
        ? {status: 'found', candidates, identityConflict, ...(refreshed ? {refreshed} : {})} : {status: 'empty'});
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
    target, targets: native?.listBindings ? computers.flatMap(c => c.target ? [c.target] : []) : undefined,
    targetLoading, bindingReadFailed, pairing, revoking, actionError: actionError ?? feedbackHint,
    onStartPairing: startPairing,
    pairedDeviceId, reusedPairingEpoch, confirmationTimedOut,
    supportsScopedPairing: web || !!native?.pairForDevice,
    onInspectIdentity: web || native?.reuseKnownBinding || (registration?.state === 'ACTIVE' && target?.status !== 'reauthorize') ? inspectIdentity : undefined,
    onAddressChange: value => setPairing(current => current && current.status !== 'pairing' ? {
      ...current, address: normalizeReceiverAddressInput(value),
      code:current.retryDeviceId || current.identity ? '' : current.code, retryDeviceId:undefined,
      identity: undefined, addressChecked: false, status: 'editing', error: undefined,
    } : current),
    onCodeChange: value => {
      const edit = editing.current;
      if (mutation.current || (edit && (bindingReadFailed || edit.status === 'pending' || (!web && !native?.pairForDevice)))) return;
      const code = value.replace(/[^0-9]/g, '').slice(0,6);
      // Apply the first digit and its scope together. Clearing the field
      // restores Check without sending a code or losing the original trust.
      setPairing(current => current && current.status !== 'pairing' ? {
        ...current, code, retryDeviceId:code ? edit?.deviceId : undefined, status:'editing', error:undefined,
      } : current);
    },
    onPair: pair,
    onCancelPairing: cancelPairing,
    onRevoke: revoke,
    onRefreshTarget: refreshByUser,
  } : undefined;
  const pairedFromDiscovery = !!(binding && discoveredBinding.current && sameRegistration(discoveredBinding.current, binding));
  const renewedFromEpoch = binding && renewal.current?.deviceId === binding.targetDeviceId &&
    renewal.current.after === binding.pairingEpoch ? renewal.current.before : undefined;
  return {computers, multi: !!native?.listBindings, pairedFromDiscovery, renewedFromEpoch, authenticate, selectComputer, settings, binding, bindingLoading, storedPairingEpoch, health, target, refresh, refreshByUser, checkSelection, cancelSelectionCheck,
    feedbackHint, discovery, discover, cancelDiscovery, checking: targetLoading, working: !!revoking || mutation.current};
}
