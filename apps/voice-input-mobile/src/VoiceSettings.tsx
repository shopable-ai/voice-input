import {XfyunDirectSettings} from './XfyunDirectSettings';
import {xfyunNative} from './xfyunNative';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Image, Linking, Platform, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { localAsrDebugEndpoint, resolveAsrRoute } from './asr';
import { BATCH_ASR_UNSUPPORTED, forwardsToCloud, gatewayChoices, gatewayFor, lanIat, xfyunDirectRevision, XFYUN_DIRECT_LABEL } from './asrRoute';
import { checkLanIat, discoverAsrServices, type AsrService, type IatStatus } from './asrDiscovery';
import { NO_MICROPHONE } from './controller';
import type { FeedbackKind } from './feedbackEvents';
import { languageNames, languageTags, options, translate, type Locale } from './i18n';
import { RefinementPanel } from './refinement/RefinementPanel';
import type { AutomaticRefinement } from './refinement/automaticRefinement';
import { nativeTextModel } from './refinement/nativeTextModel';
import { NATIVE_REFINEMENT_GATE } from './refinement/segmentStore';
import type { Settings, Store } from './storage';
import { feedbackAudioHint, readFeedbackAudioBlock, type PracticeAudioBlock } from './voiceFeedback';
import { isBrowser, lastMicrophoneInput } from './voiceRuntime';

export const STREAM_LANGUAGE = '当前流式服务使用中文识别，请在设置中选择中文';
export type MicrophoneRequest = 'idle' | 'requesting' | 'denied' | 'failed' | 'no-device';
type AddressDraft = { value: string; error?: string };
type SaveNotice = 'applied' | 'removed' | 'restored' | 'language-saved';
type TogglePreference = 'guide' | 'haptic' | 'voiceSound' | 'farDouble' | 'localRefinement' | 'authorized';
type Preference = 'uiLocale' | 'lang' | TogglePreference;
export type VoiceSettingsSection = 'voice' | 'preferences' | 'refinement';
type Discovery = { state: 'idle' | 'searching' | 'filled' | 'empty' | 'unavailable' | 'directory' | 'network' | 'timeout' | 'cancelled' }
  | { state: 'choices'; services: AsrService[] };
type Props = {
  section: VoiceSettingsSection;
  locale: Locale;
  settings: Settings;
  offlineStatus?: string;
  store: Store | null;
  automaticRefinement?: AutomaticRefinement;
  canSave: boolean;
  storageError: string;
  saveSettings: (patch: Partial<Settings>) => boolean;
  previewFeedback: (kind: FeedbackKind, onUnavailable: (status: PracticeAudioBlock) => void) => void;
  cancelFeedbackPreview: () => void;
  permission: boolean;
  microphoneRequest: MicrophoneRequest;
  requestMicrophone: () => void;
  serviceError: string;
  recoveryServiceIssue?: 'disconnected' | 'overloaded';
  showServiceStatus?: boolean;
  onConfigureTextModel: () => void;
  focusModelSettings?: boolean;
  onOpenSegmentReview?: () => void;
};

const feedbackCues = [
  ['near', '近档'], ['far', '远档'], ['return', '退档'], ['cancelCandidate', '取消候选'],
  ['start', '开始录音'], ['stop', '结束录音'], ['local', '本地完成'], ['computer', '电脑完成'],
  ['failed', '失败'], ['pending', '待确认'], ['cancelled', '取消结果'],
] as const satisfies ReadonlyArray<readonly [FeedbackKind, string]>;

const recognitionCopy = {
  zh: {
    refresh: '刷新服务', select: '选择讯飞', use: '应用并切换到讯飞',
    info: '讯飞听写 V2.0 · 录音经同一局域网的 Mac 发往讯飞云端，单段限 60 秒。',
    disabled: 'Mac 已停用讯飞，可使用本机普通话。', unavailable: '未连上可信网关，请检查 Mac 和 Wi-Fi。',
    online: '讯飞网关在线', restore: '点铅笔可编辑上次的自定义地址。',
    options: '在线方案与服务地址', offline: '仍在使用本机普通话。选择「在线服务」后才使用下方设置。',
    empty: '此版本没有可选预设。可自动查找或手动填写地址。',
    presets: '点选只会填入地址。请核对接收方后再应用。',
    custom: '自定义地址', draft: '地址草稿 · 尚未应用', pending: '请先应用或取消草稿，再切换到在线服务。',
    destination: '在线录音将发送到当前地址。服务是否可用需试录确认。',
    invalid: '已保存的地址无法使用，请重新填写或自动查找。',
  },
  en: {
    refresh: 'Refresh services', select: 'Select iFLYTEK', use: 'Apply and switch to iFLYTEK',
    info: 'iFLYTEK V2.0 · Your Mac on this network forwards audio to iFLYTEK Cloud. Limit 60 seconds.',
    disabled: 'iFLYTEK is paused on the Mac. On-device Mandarin is available.', unavailable: 'Cannot verify gateway. Check your Mac and Wi-Fi.',
    online: 'iFLYTEK gateway online', restore: 'Tap the pencil to edit your last custom address.',
    options: 'Online options and service address', offline: 'On-device Mandarin is active. Select Online service to use these settings.',
    empty: 'No presets in this build. Find services or enter an address manually.',
    presets: 'Selecting a preset fills in the address. Check the recipient before applying.',
    custom: 'Custom address', draft: 'Draft address · Not applied', pending: 'Apply or cancel your draft before switching online.',
    destination: 'Online recordings go to the current address. Test with a recording to confirm availability.',
    invalid: 'The saved address is unusable. Enter a new one or find services.',
  },
  ja: {
    refresh: 'サービス更新', select: 'iFLYTEK を選択', use: '適用して iFLYTEK に切替',
    info: 'iFLYTEK V2.0 · 同じ LAN の Mac 経由で iFLYTEK クラウドに音声を送信します。上限 60 秒。',
    disabled: 'Mac で停止中です。端末で中国語を認識できます。', unavailable: 'ゲートウェイを確認できません。Mac と Wi-Fi を確認してください。',
    online: 'iFLYTEK ゲートウェイ接続可', restore: '鉛筆で前回のカスタムアドレスを編集できます。',
    options: 'オンラインの選択肢とサービスアドレス', offline: '端末で中国語を認識中です。「オンラインサービス」を選ぶと以下の設定が有効になります。',
    empty: 'プリセットはありません。サービスを検索するか、アドレスを手入力してください。',
    presets: '選択するとアドレスが入力されます。送信先を確認してから適用してください。',
    custom: 'カスタムアドレス', draft: 'アドレスの下書き・未適用', pending: 'オンラインに切り替える前に下書きを適用またはキャンセルしてください。',
    destination: 'オンライン録音は現在のアドレスに送信されます。試しに録音して利用可否を確認してください。',
    invalid: '保存済みのアドレスは使用できません。再入力するか、サービスを検索してください。',
  },
};

export function speechRoute(endpoint: string, allowDirect = false) {
  if (!allowDirect && xfyunDirectRevision(endpoint)) return null;
  try { return resolveAsrRoute(endpoint); }
  catch { return null; }
}

export function speechProtocol(route: ReturnType<typeof speechRoute>) {
  if (!route) return '在线听写需要 WSS 实时识别地址。';
  if (xfyunDirectRevision(route.endpoint)) return XFYUN_DIRECT_LABEL;
  if (route.kind === 'http') return 'HTTPS /recognize · 无法用于实时听写';
  return route.endpoint.startsWith('wss:') ? 'WSS · 实时转写' : 'WS · 实时转写';
}

function addressFormatError(value: string) {
  const address = value.trim();
  if (!address) return '请填写服务地址。';
  const authority = /^(?:wss?|https?):\/\/([^/\s]+)/i.exec(address)?.[1];
  if (!authority) return;
  if (/[?#]/.test(address) || authority.includes('@')) {
    return '请移除地址中的账号、密码、查询参数或片段。';
  }
  const hostPort = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(authority);
  const host = hostPort?.[1].replace(/\.$/, '');
  if (!host || (hostPort?.[2] !== undefined && (Number(hostPort[2]) < 1 || Number(hostPort[2]) > 65535)) ||
    (!host.startsWith('[') && (host.length > 253 || !host.split('.').every(label =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))))) {
    return '识别服务地址格式有误，请检查主机名和端口。';
  }
}

export function radioKeyboard(checked: boolean, onSelect: () => void, disabled = false) {
  if (!isBrowser) return {};
  return {
    tabIndex: checked && !disabled ? 0 as const : -1 as const,
    onKeyDown(input: unknown) {
      const event = input as React.KeyboardEvent<HTMLElement>;
      if (disabled) return;
      if (event.key === ' ') {
        event.preventDefault();
        if (!event.repeat && !checked) onSelect();
        return;
      }
      const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      const group = event.currentTarget.closest('[role="radiogroup"]');
      if (!group) return;
      const choices = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]:not([aria-disabled="true"])'));
      const index = choices.indexOf(event.currentTarget);
      if (index < 0) return;
      event.preventDefault();
      const next = choices[(index + step + choices.length) % choices.length];
      next.focus();
      next.click();
    },
  };
}

export function VoiceSettings({ section, locale, settings, offlineStatus, store, automaticRefinement, canSave, storageError,
  saveSettings, previewFeedback, cancelFeedbackPreview, permission, microphoneRequest, requestMicrophone,
  serviceError, recoveryServiceIssue, showServiceStatus, onConfigureTextModel, focusModelSettings, onOpenSegmentReview }: Props) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [onlineExpanded, setOnlineExpanded] = useState(false);
  const [addressDraft, setAddressDraft] = useState<AddressDraft | null>(null);
  const [languageDraft, setLanguageDraft] = useState<Settings['lang'] | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [saveNotice, setSaveNotice] = useState<SaveNotice | null>(null);
  const [discovery, setDiscovery] = useState<Discovery>({ state: 'idle' });
  const [iatStatus, setIatStatus] = useState<IatStatus | 'checking' | 'unavailable'>();
  const iatCheck = useRef<AbortController | null>(null);
  const scan = useRef<AbortController | null>(null);
  const [failed, setFailed] = useState<Partial<Record<Preference, boolean>>>({});
  const [systemSettingsError, setSystemSettingsError] = useState(false);
  const [previewStatus, setPreviewStatus] = useState<{ cue?: string; failure?: PracticeAudioBlock }>({});
  const [audioBlock, setAudioBlock] = useState<PracticeAudioBlock | null>(null);
  const addressField = useRef<React.ComponentRef<typeof TextInput>>(null);
  const addressEditor = useRef<React.ComponentRef<typeof View>>(null);
  const changeAddress = useRef<React.ComponentRef<typeof View>>(null);
  const advancedToggle = useRef<React.ComponentRef<typeof View>>(null);
  const saveFeedback = useRef<React.ComponentRef<typeof Text>>(null);
  const addressFocus = useRef<'field' | 'opener' | 'advanced' | null>(null);
  const saveAutomaticRefinement = useCallback((grant: Parameters<Store['saveAutomaticRefinement']>[0]) => {
    if (!store || !canSave) throw Error('store-unavailable');
    store.saveAutomaticRefinement(grant);
  }, [store, canSave]);
  const t = (key: string) => translate(locale, key);
  const copy = recognitionCopy[locale];
  const route = speechRoute(settings.endpoint);
  const activeGateway = route ? gatewayFor(route.endpoint) : undefined;
  const previousCustom = activeGateway || !route ? settings.customAsr : undefined;
  const direct = Platform.OS==='android' && !offlineStatus ? settings.xfyunDirect : undefined;
  const showOnline = !direct && (!offlineStatus || onlineExpanded);
  const editing = addressDraft !== null;
  const hasDraft = editing || languageDraft !== null;
  const addressValue = addressDraft?.value ?? settings.endpoint;
  const activeLanguage = languageDraft ?? settings.lang;
  const removingAddress = !!settings.endpoint && !addressValue.trim();
  const searching = discovery.state === 'searching';
  const permissionFailed = microphoneRequest === 'failed';
  const permissionDenied = microphoneRequest === 'denied';
  const noDevice = microphoneRequest === 'no-device';
  const language = languageTags[locale];
  const requesting = microphoneRequest === 'requesting';
  const microphoneReady = permission && !permissionFailed && !permissionDenied && !noDevice && !requesting;
  const input = isBrowser && microphoneReady ? lastMicrophoneInput() : null;
  const streamNeedsChinese = !offlineStatus && route?.kind === 'stream' && settings.lang !== 'zh';
  const formatError = editing && !removingAddress ? addressFormatError(addressValue) : undefined;
  const draftRoute = editing ? (formatError ? null : speechRoute(addressValue)) : route;
  const draftGateway = draftRoute ? gatewayFor(draftRoute.endpoint) : undefined;
  const changingRecipient = editing && draftRoute?.endpoint !== route?.endpoint;
  const iatDraft = !!lanIat && editing && draftRoute?.endpoint === lanIat.endpoint;
  const iatReady = iatStatus === '04';
  const protocol = speechProtocol(draftRoute);
  const debugEndpoint = isBrowser ? null : localAsrDebugEndpoint;
  const serviceStatus = settings.legacyUsbGrant ? '已保留原服务设置，本版本请使用本机普通话。' : (!route ? (settings.endpoint ? '当前地址无效' : '识别服务尚未配置') : route.kind === 'http' ? BATCH_ASR_UNSUPPORTED : !settings.authorized ? '识别服务未授权'
    : recoveryServiceIssue === 'disconnected' ? '识别服务连接断开'
    : recoveryServiceIssue === 'overloaded' ? '识别服务拥塞' : '识别服务已授权');
  const previewMessage = !settings.voiceSound
    ? settings.haptic ? '请开启「识别提示音」后试听声音。' : '提示音与震动均已关闭。请开启「识别提示音」后试听声音。'
    : audioBlock ? feedbackAudioHint[audioBlock]
    : previewStatus.failure ? feedbackAudioHint[previewStatus.failure] : '';

  useEffect(() => () => {
    iatCheck.current?.abort();
    const controller = scan.current;
    scan.current = null;
    controller?.abort();
  }, []);
  useEffect(() => {
    if (section === 'preferences') return cancelFeedbackPreview;
  }, [section, cancelFeedbackPreview]);
  useEffect(() => {
    if (section !== 'preferences' || Platform.OS !== 'android' || !settings.voiceSound) return;
    const refresh = () => {
      if (AppState.currentState === 'active') setAudioBlock(readFeedbackAudioBlock());
    };
    refresh();
    const subscription = AppState.addEventListener('change', refresh);
    // The hardware volume keys can change the media stream while this page stays open.
    const timer = setInterval(refresh, 1000);
    return () => { subscription.remove(); clearInterval(timer); };
  }, [section, settings.voiceSound]);
  useEffect(() => {
    const target = addressFocus.current;
    addressFocus.current = null;
    if (target === 'field') addressField.current?.focus();
    const button = target === 'advanced' ? advancedToggle.current : target === 'opener' ? changeAddress.current : null;
    if (button) {
      if (isBrowser) (button as unknown as HTMLElement).focus();
      else AccessibilityInfo.sendAccessibilityEvent(button, 'focus');
    }
  }, [editing, languageDraft]);
  useEffect(() => {
    if (isBrowser && addressDraft?.error) {
      (addressEditor.current as unknown as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    }
  }, [addressDraft?.error]);
  useEffect(() => {
    if (isBrowser && saveNotice) {
      (saveFeedback.current as unknown as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    }
  }, [saveNotice]);

  function fillAddress(endpoint: string) {
    setSaveError(false);
    setSaveNotice(null);
    setAddressDraft({ value: endpoint });
  }

  async function refreshIat() {
    iatCheck.current?.abort();
    const request = new AbortController();
    iatCheck.current = request;
    setIatStatus('checking');
    const status = await checkLanIat(request.signal).catch(() => 'unavailable' as const);
    if (!request.signal.aborted) setIatStatus(status);
  }

  useEffect(() => {
    if (!lanIat || section !== 'voice' || direct) return;
    void refreshIat();
    return () => iatCheck.current?.abort();
  }, [section, !!direct]);

  function endDiscovery(state: 'idle' | 'cancelled' | 'timeout' = 'idle') {
    const controller = scan.current;
    scan.current = null;
    controller?.abort();
    setDiscovery({ state });
  }

  function openAddress(value: string) {
    endDiscovery();
    if (editing) addressField.current?.focus();
    else addressFocus.current = 'field';
    fillAddress(value);
  }

  function closeDraft(notice: SaveNotice) {
    endDiscovery();
    addressFocus.current = editing ? 'opener' : 'advanced';
    setAddressDraft(null);
    setLanguageDraft(null);
    setSaveError(false);
    setSaveNotice(notice);
  }

  function chooseRecognition(offlineMandarin: boolean) {
    if (!canSave || (!direct && !!offlineStatus === offlineMandarin)) return;
    // Never activate a previously authorized recipient behind a pending draft.
    if (!offlineMandarin && hasDraft) return;
    endDiscovery();
    if (!saveSettings(direct?{offlineMandarin,xfyunDirect:undefined}:{offlineMandarin})) { setSaveError(true); return; }
    setOnlineExpanded(false);
    setAddressDraft(null);
    setLanguageDraft(null);
    setSaveError(false);
    setSaveNotice(null);
  }

  function chooseXfyunDirect() {
    if (!canSave || direct || hasDraft || !xfyunNative) return;
    endDiscovery();
    setSaveNotice(null);
    setOnlineExpanded(false);
    setSaveError(!saveSettings({offlineMandarin:false,xfyunDirect:{revision:null,authorized:false}}));
  }

  function editLanguage(value: Settings['lang']) {
    setLanguageDraft(value === settings.lang ? null : value);
    setSaveError(false);
    setSaveNotice(null);
  }

  async function findServices() {
    if (scan.current) return;
    setSaveNotice(null);
    const controller = new AbortController();
    scan.current = controller;
    setDiscovery({ state: 'searching' });
    const timeout = setTimeout(() => {
      if (scan.current === controller) endDiscovery('timeout');
    }, 8000);
    controller.signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    try {
      const { services, issue } = await discoverAsrServices(isBrowser, controller.signal);
      if (scan.current !== controller) return;
      if (services.length === 1) {
        fillAddress(services[0].endpoint);
        setDiscovery({ state: 'filled' });
      } else if (services.length) {
        setDiscovery({ state: 'choices', services });
      } else {
        setDiscovery({ state: issue ?? 'empty' });
      }
    } catch {
      if (scan.current === controller) setDiscovery({ state: 'unavailable' });
    } finally {
      clearTimeout(timeout);
      if (scan.current === controller) scan.current = null;
    }
  }

  function persist<K extends Preference>(key: K, value: Settings[K]) {
    const saved = saveSettings({ [key]: value });
    if (saved && (key === 'voiceSound' || key === 'haptic')) setPreviewStatus({});
    setFailed(previous => ({ ...previous, [key]: !saved }));
  }

  function applyAddress() {
    if (!canSave || (!addressDraft && languageDraft === null) || scan.current) return;
    let patch: Partial<Settings> = {};
    if (addressDraft) {
      const endpoint = removingAddress ? '' : draftRoute?.endpoint;
      if (endpoint === undefined) {
        setAddressDraft({ ...addressDraft, error: formatError ?? '请填写有效的 WSS 或 HTTPS /recognize 地址。' });
        addressField.current?.focus();
        return;
      }
      patch = { endpoint, authorized: draftRoute?.kind === 'stream' && route?.endpoint === endpoint && settings.authorized };
      // Only applying a preset can park the last manual endpoint. Do not
      // store a draft, an obsolete USB address, or its microphone grant.
      if (draftGateway && route && !activeGateway && !settings.legacyUsbGrant &&
          /^(wss|https):/.test(route.endpoint)) {
        patch.customAsr = {endpoint:route.endpoint, lang:settings.lang};
      } else if (!draftGateway && endpoint && settings.customAsr) {
        if (endpoint === previousCustom?.endpoint) patch.lang = previousCustom.lang;
        // The applied manual endpoint now lives in settings.endpoint again.
        patch.customAsr = undefined;
      }
    }
    if (languageDraft !== null && !removingAddress) patch.lang = languageDraft;
    if (iatDraft) {
      if (!iatReady) return;
      patch.offlineMandarin = false;
      patch.lang = 'zh';
      setOnlineExpanded(false);
    }
    if (!saveSettings(patch)) {
      setSaveError(true);
      return;
    }
    setFailed(previous => ({ ...previous, authorized: false }));
    closeDraft(removingAddress ? 'removed' : addressDraft ? 'applied' : 'language-saved');
  }

  function action(label: string, onPress: () => void, disabled = false, primary = false, wide = false) {
    return <Pressable accessibilityRole="button" accessibilityLanguage={language} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.action, primary ? styles.primary : styles.secondary,
        wide && styles.wide, disabled && styles.disabled, pressed && styles.pressed]}>
      <Text style={primary ? styles.primaryText : styles.actionText}>{t(label)}</Text>
    </Pressable>;
  }

  function fieldError(key: Preference) {
    return failed[key] && <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t('设置保存失败')}</Text>;
  }

  function feedbackToggle(key: 'guide' | 'voiceSound' | 'haptic' | 'farDouble', label: string, detail?: string) {
    const checked = settings[key];
    return <View>
      <Pressable accessibilityRole="switch" accessibilityLanguage={language} accessibilityLabel={t(label)}
        accessibilityState={{ checked, disabled: !canSave }} aria-checked={checked}
        {...(isBrowser ? { onKeyDown: (input: unknown) => {
          const event = input as React.KeyboardEvent<HTMLElement>;
          if (event.key !== ' ') return;
          event.preventDefault();
          if (!event.repeat && canSave) persist(key, !checked);
        } } : {})}
        disabled={!canSave} onPress={() => persist(key, !checked)}
        style={({ pressed }) => [styles.feedbackRow, key === 'farDouble' && styles.hapticStyleRow,
          !canSave && styles.disabled, pressed && styles.pressed]}>
        <View aria-hidden importantForAccessibility="no-hide-descendants" style={[styles.check, checked && styles.checkOn]}>
          {checked && <View style={styles.checkMark} />}
        </View>
        <View style={styles.feedbackCopy}>
          <Text style={styles.feedbackLabel}>{t(label)}</Text>
          {detail && <Text style={styles.detail}>{t(detail)}</Text>}
        </View>
      </Pressable>
      {fieldError(key)}
    </View>;
  }

  function audition(kind: FeedbackKind, cue: string) {
    if (!settings.voiceSound && !settings.haptic) return;
    setPreviewStatus({ cue });
    if (settings.voiceSound) setAudioBlock(readFeedbackAudioBlock());
    previewFeedback(kind, status => {
      if (status === 'unavailable' || status === 'captureBusy') setPreviewStatus({ cue, failure: status });
      else setAudioBlock(status);
    });
  }

  function toggle(key: TogglePreference, label: string, blockGrant = false) {
    const checked = settings[key];
    const disabled = !canSave || (blockGrant && !checked);
    return <View>
      <View style={styles.row}>
        <Text style={styles.label}>{t(label)}</Text>
        {isBrowser ? <button type="button" role="switch" lang={language} aria-label={t(label)} aria-checked={checked}
          disabled={disabled} onClick={() => persist(key, !checked)} style={{
            flexShrink: 0, width: 44, height: 44, padding: 0, border: 0, borderRadius: 6, background: 'transparent',
            display: 'grid', placeItems: 'center', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? .45 : 1,
          }}>
          <View aria-hidden pointerEvents="none" style={[styles.switchTrack, checked && styles.switchTrackOn]}>
            <View style={styles.switchThumb} />
          </View>
        </button> : <Switch accessibilityLanguage={language} accessibilityLabel={t(label)} value={checked}
          disabled={disabled} onValueChange={value => persist(key, value)} />}
      </View>
      {fieldError(key)}
    </View>;
  }

  function option(id: string, label: string, checked: boolean, onPress: () => void, labelLanguage = language, disabled = !canSave) {
    return <Pressable key={id} accessibilityRole="radio" accessibilityLanguage={labelLanguage} accessibilityState={{ checked, disabled }} aria-checked={checked}
      {...radioKeyboard(checked, onPress, disabled)} disabled={disabled} onPress={onPress}
      style={[styles.option, checked && styles.selected, disabled && styles.disabled]}>
      <Text {...(isBrowser ? { lang: labelLanguage } : {})} style={styles.optionLabel}>{label}</Text>
    </Pressable>;
  }

  const addressError = addressDraft?.error && t(addressDraft.error);
  const addressErrorNotice = addressError && <Text nativeID="asr-address-error" accessibilityRole="alert"
    accessibilityLanguage={language} style={styles.error}>{addressError}</Text>;

  const storageNotice = !canSave && <Text accessibilityRole="alert" style={styles.error}>{t(storageError || '正在打开本地文稿…')}</Text>;
  if (section === 'refinement') return <>
    {NATIVE_REFINEMENT_GATE && toggle('localRefinement', '正式语音使用本地词库')}
    {storageNotice}
    {store && canSave && <RefinementPanel nativeModel={nativeTextModel} locale={locale} load={() => store.refinementDraft()}
      focusModelSettings={focusModelSettings} onOpenSegmentReview={onOpenSegmentReview}
      automaticRefinement={automaticRefinement} saveAutomaticRefinement={saveAutomaticRefinement}
      save={value => store.saveRefinementDraft(value)} />}
  </>;
  if (section === 'preferences') return <>
    {storageNotice}
    <View style={styles.preferences}>
      <View accessibilityRole="group" accessibilityLanguage={language} accessibilityLabel={t('输入反馈')}>
        <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.heading}>{t('输入反馈')}</Text>
        {feedbackToggle('guide', '方向文字')}
        {feedbackToggle('voiceSound', '识别提示音')}
        {Platform.OS==='android'&&settings.voiceSound&&<Text style={styles.detail}>{t('为避免录入提示音，录音中的起始音和手势音仅在确认有线或 USB 耳麦输出时播放。')}</Text>}
        {feedbackToggle('haptic', '震动反馈')}
        {settings.haptic && <View style={styles.hapticStyle}>
          <Text style={styles.fieldLabel}>{t('远档震动方式')}</Text>
          {feedbackToggle('farDouble', '远档双短震', settings.farDouble ? '短震近档 / 双震远档' : '短震近档 / 长震远档')}
        </View>}
      </View>
      <View>
        <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.heading}>{t('反馈试听')}</Text>
        <Text style={styles.auditionNote}>{t('试听无需麦克风。电脑完成、失败和待确认只播放声音，不震动。')}</Text>
        <View style={styles.auditionGrid}>
          {feedbackCues.map(([kind, label]) => <Pressable key={kind} accessibilityRole="button" accessibilityLanguage={language}
            accessibilityLabel={t('试听：{cue}').replace('{cue}', t(label))} onPress={() => audition(kind, label)}
            style={({ pressed }) => [styles.auditionButton, pressed && styles.pressed]}>
            <Text style={styles.auditionButtonText}>{t(label)}</Text>
          </Pressable>)}
        </View>
        <Text testID="feedback-preview-status" role="status" accessibilityLiveRegion="polite" accessibilityLanguage={language}
          style={[styles.auditionNote, !previewStatus.cue && !previewMessage && styles.emptyStatus]}>
          {previewStatus.cue ? t('试听：{cue}').replace('{cue}', t(previewStatus.cue)) : ''}
          {previewStatus.cue && previewMessage ? ' · ' : ''}
          {previewMessage ? t(previewMessage) : ''}
        </Text>
      </View>
      <View style={styles.languagePreferences}>
        <View accessibilityRole="radiogroup" accessibilityLanguage={language} accessibilityLabel={t('界面语言')}>
          <Text accessibilityLanguage={language} style={styles.heading}>{t('界面语言')}</Text>
          <View style={styles.options}>{options.map(value => option(value, value === 'system' ? t('跟随系统') : languageNames[value],
            settings.uiLocale === value, () => persist('uiLocale', value), value === 'system' ? language : languageTags[value]))}</View>
          {fieldError('uiLocale')}
        </View>
        <View testID="speech-language-options" accessibilityRole="radiogroup" accessibilityLanguage={language} accessibilityLabel={t('识别语言')}>
          <Text accessibilityLanguage={language} style={styles.heading}>{t('识别语言')}</Text>
          <View style={styles.options}>
            {option('zh', '中文', settings.lang === 'zh', () => persist('lang', 'zh'), languageTags.zh)}
            {option('en', languageNames.en, settings.lang === 'en', () => persist('lang', 'en'), languageTags.en)}
          </View>
          {settings.xfyunDirect && <Text style={styles.detail}>{t('讯飞直连使用中英混说听写。此处语言选择保留给其他在线服务。')}</Text>}
          {fieldError('lang')}
        </View>
      </View>
    </View>
  </>;

  const selectedService = discovery.state === 'choices' && discovery.services.some(service => service.endpoint === addressDraft?.value);
  const discoveryStatus = {
    idle: '', searching: '正在查找识别服务…', filled: '已填入地址。请核对后应用。',
    choices: selectedService ? '已填入地址。请核对后应用。' : '找到多个识别服务，请选择。',
    empty: '没有找到识别服务。请确认已连接公司局域网，或手动填写地址。',
    unavailable: '暂时无法查找识别服务。请重试，或向公司 IT 获取地址。',
    directory: '识别服务目录暂不可用。可重试或手动填写地址。',
    network: '当前无法通过局域网查找。请检查 Wi-Fi 或局域网权限，也可手动填写地址。',
    timeout: '查找识别服务超时。可重试或手动填写地址。',
    cancelled: '已取消查找。',
  }[discovery.state];
  const saveStatus = saveNotice && {
    applied: '地址已应用。', removed: '地址已移除。', restored: '未保存的语音设置已放弃。',
    'language-saved': '语音设置已保存。',
  }[saveNotice];

  return <>
    {storageNotice}
    {canSave && <View style={styles.section}>
      {Platform.OS === 'android' && <View style={styles.summary}>
        <Text style={styles.heading}>{t('识别方式')}</Text>
        <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={t('识别方式')}>
          {option('offline', t('本机普通话'), !!offlineStatus, () => chooseRecognition(true), language)}
          {option('network', t('在线服务'), !offlineStatus&&!direct, () => chooseRecognition(false), language, !!offlineStatus && hasDraft)}
          {xfyunNative && option('direct', t(XFYUN_DIRECT_LABEL), !!direct, chooseXfyunDirect, language, hasDraft)}
        </View>
        {xfyunNative && !direct && <Text style={styles.detail}>{t('讯飞直连通过互联网把录音发给讯飞，边说边看字幕，无需家中电脑。')}</Text>}
        {direct && xfyunNative && <XfyunDirectSettings native={xfyunNative} direct={direct} t={t}
          save={choice=>{
            setSaveError(false);
            return saveSettings({xfyunDirect:choice});
          }}/>}
        {lanIat && !direct && <View style={styles.services}>
          <Text style={styles.detail}>{copy.info}</Text>
          <Text accessibilityLiveRegion="polite" style={iatReady ? styles.authorizedStatus : styles.detail}>
            {iatReady ? copy.online
              : iatStatus === 'disabled' ? copy.disabled : iatStatus === 'unavailable' ? copy.unavailable : t('正在查找识别服务…')}
          </Text>
          <View style={styles.addressActions}>
            {action(copy.refresh, () => void refreshIat(), iatStatus === 'checking')}
            {iatReady && (offlineStatus || route?.endpoint !== lanIat.endpoint) && !hasDraft &&
              action(copy.select, () => { if (lanIat) { endDiscovery(); setOnlineExpanded(true); fillAddress(lanIat.endpoint); } }, false, true)}
          </View>
        </View>}
        {offlineStatus && <>
          <Text style={styles.detail}>{t('边说边看本机字幕，停录后确认终稿。音频只在本机处理。')}</Text>
          <Text accessibilityLiveRegion="polite" testID="voice-service-status" style={styles.authorizedStatus}>{t(offlineStatus)}</Text>
          <Pressable testID="asr-online-options" accessibilityRole="button" accessibilityLanguage={language}
            accessibilityState={{expanded: onlineExpanded}} accessibilityLabel={copy.options}
            onPress={() => {
              if (onlineExpanded) {
                endDiscovery();
                setAddressDraft(null);
                setLanguageDraft(null);
                setSaveNotice(null);
                setSaveError(false);
              }
              setOnlineExpanded(!onlineExpanded);
            }} style={styles.advancedDisclosure}>
            <Text style={styles.advancedLabel}>{copy.options}{gatewayChoices.length > 0 ? ' · ' + gatewayChoices.length : ''}</Text>
            <Text aria-hidden style={styles.detail}>{onlineExpanded ? '−' : '＋'}</Text>
          </Pressable>
          {onlineExpanded && !iatDraft && <Text accessibilityLiveRegion="polite" style={styles.detail}>{hasDraft ? copy.pending : copy.offline}</Text>}
        </>}
        {saveError && (offlineStatus||direct) && <Text accessibilityRole="alert" style={styles.error}>{t('设置保存失败')}</Text>}
      </View>}
      {showOnline && <><View style={styles.serviceHeader}>
        <Text accessibilityRole="header" accessibilityLanguage={language} style={[styles.heading, styles.serviceHeading]}>{t('语音识别服务')}</Text>
        <Pressable accessibilityRole="button" accessibilityLanguage={language}
          accessibilityLabel={t(searching ? '取消查找' : '自动查找')}
          onPress={searching ? () => endDiscovery('cancelled') : () => void findServices()}
          style={({ pressed }) => [styles.action, styles.secondary, pressed && styles.pressed]}>
          <Text style={styles.actionText}>{t(searching ? '取消查找' : '自动查找')}</Text>
        </Pressable>
      </View>
      <View ref={addressEditor} style={styles.addressField}>
        <Text testID="asr-address-state" accessibilityLiveRegion="polite" style={styles.fieldLabel}>
          {editing ? copy.draft : route ? t('当前地址') : t('识别服务地址')}
          {draftRoute && (' · ' + (draftGateway ? t(draftGateway.label) : copy.custom))}
        </Text>
        <View style={[styles.addressRow, !!addressError && styles.invalidAddress]}>
          {addressDraft ? <TextInput ref={addressField} accessibilityLanguage={language} accessibilityLabel={t('识别服务地址')}
            aria-invalid={!!addressError} aria-describedby={addressError ? 'asr-address-error asr-protocol' : 'asr-protocol'}
            accessibilityHint={!isBrowser ? addressError : undefined} autoCapitalize="none" autoCorrect={false}
            {...(isBrowser ? { multiline: true, numberOfLines: 1, inputMode: 'url' as const, onKeyPress: (input: unknown) => {
              const event = input as React.KeyboardEvent<HTMLElement>;
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (!removingAddress) applyAddress();
            } } : { submitBehavior: 'submit' as const, onSubmitEditing: () => { if (!removingAddress) applyAddress(); } })}
            keyboardType="url" disableFullscreenUI value={addressDraft.value}
            returnKeyType="done"
            onFocus={() => { if (scan.current) endDiscovery(); }}
            onChangeText={value => { endDiscovery(); fillAddress(value); }} editable={canSave}
            placeholder="wss://…" placeholderTextColor="#566b62" style={styles.input} />
          : <Pressable ref={changeAddress} accessibilityRole="button" accessibilityLanguage={language}
            accessibilityLabel={t('更改地址')}
            {...(isBrowser ? { 'aria-describedby': 'asr-address-readback' } : { accessibilityHint: route?.endpoint || t('尚未配置') })}
            onPress={() => openAddress(previousCustom?.endpoint ?? route?.endpoint ?? '')} style={({ pressed }) => [styles.addressPreview, pressed && styles.pressed]}>
            <Text nativeID="asr-address-readback" testID={route ? 'active-asr-address' : undefined}
              style={[styles.address, styles.currentAddress, !route && styles.addressPlaceholder]}>
              {route?.endpoint || t('手动填写')}
            </Text>
            <Image accessible={false} source={require('../assets/toolbar/edit.png')} style={styles.editIcon} />
          </Pressable>}
          <Pressable accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('清除识别服务地址')}
            disabled={!addressValue} onPress={() => openAddress('')}
            style={({ pressed }) => [styles.iconButton, !addressValue && styles.disabled, pressed && styles.pressed]}>
            <Text aria-hidden style={styles.clearIcon}>×</Text>
          </Pressable>
        </View>
        {!editing && previousCustom && <Text style={styles.detail}>{copy.restore}</Text>}
        {changingRecipient && forwardsToCloud(draftGateway) && <Text style={styles.detail}>{t('此网关会把本段录音转交云端识别。')}</Text>}
        <Text nativeID="asr-protocol" testID="asr-protocol" style={styles.detail}>{t(protocol)}</Text>
        <Text ref={saveFeedback} role="status" accessibilityLiveRegion="polite"
          style={[styles.detail, saveStatus ? styles.authorizedStatus : styles.emptyStatus]}>{saveStatus ? t(saveStatus) : ''}</Text>
        {addressErrorNotice}
        {hasDraft && <View style={styles.addressActions}>
          {action(removingAddress ? '移除地址' : iatDraft ? copy.use : editing ? '应用地址' : '保存设置', applyAddress, searching || (iatDraft && !iatReady), !removingAddress)}
          {action('取消', () => closeDraft('restored'))}
          {debugEndpoint && action('填入本机调试地址', () => openAddress(debugEndpoint))}
        </View>}
        {saveError && !offlineStatus && <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t('设置保存失败')}</Text>}
        <Text role="status" accessibilityLiveRegion="polite" style={[styles.detail, !discoveryStatus && styles.emptyStatus]}>
          {discoveryStatus ? t(discoveryStatus) : ''}
        </Text>
        {discovery.state === 'choices' && <View style={styles.services}>
          {discovery.services.map(service => {
            const selected = addressDraft?.value === service.endpoint;
            return <Pressable key={service.endpoint} accessibilityRole="button" accessibilityLanguage={language} aria-pressed={selected}
              onPress={() => fillAddress(service.endpoint)} style={({ pressed }) => [styles.service, (selected || pressed) && styles.selected]}>
              <Text style={styles.heading}>{service.name}</Text>
              <Text style={styles.address}>{service.endpoint}</Text>
            </Pressable>;
          })}
        </View>}
      </View>
      <View style={styles.summary}>
        {editing && route && <Text style={styles.detail}>
          {t('当前地址')}{' · '}{activeGateway ? t(activeGateway.label) : copy.custom}{' · '}
          {t(speechProtocol(route))}{' · '}
          <Text selectable testID="active-asr-address" style={styles.address}>{route.endpoint}</Text>
        </Text>}
        <Text testID={!offlineStatus && showServiceStatus ? 'voice-service-status' : 'asr-online-status'} accessibilityLiveRegion="polite"
          accessibilityLanguage={language} style={[styles.detail, route?.kind === 'stream' && settings.authorized && !recoveryServiceIssue && styles.authorizedStatus]}>{t(serviceStatus)}</Text>
        {(!route || settings.legacyUsbGrant) && !!settings.endpoint && <Text style={styles.detail}>{copy.invalid}</Text>}
        {route && !settings.legacyUsbGrant && <>
          {forwardsToCloud(activeGateway) && <Text style={styles.detail}>{t('此网关会把本段录音转交云端识别。')}</Text>}
          {route.kind === 'stream' && !activeGateway && !settings.authorized && <Text style={styles.detail}>{t('请先确认这个地址由谁接收和处理录音。')}</Text>}
          {toggle('authorized', '授权此识别服务', route.kind !== 'stream' || changingRecipient || !!offlineStatus || (!!lanIat && activeGateway === lanIat && !iatReady))}
          {changingRecipient && <Text style={styles.detail}>{t('授权仅适用于上方当前地址。更改地址后需重新授权。')}</Text>}
          {!offlineStatus && route.kind === 'stream' && <Text style={styles.detail}>{settings.authorized ? copy.destination : t('授权后，录音音频将发送至当前地址。')}</Text>}
        </>}
      </View>
      {!searching && (gatewayChoices.length ? <View style={styles.services}>
        <Text style={styles.fieldLabel}>{t('预设识别服务')}</Text>
        <Text style={styles.detail}>{copy.presets}</Text>
        <View style={styles.options}>
          {gatewayChoices.map(({id, label, endpoint}) => <Pressable key={id} testID={'asr-gateway-' + id}
            accessibilityRole="button" accessibilityLanguage={language} accessibilityState={{selected: draftGateway?.id === id}}
            aria-pressed={draftGateway?.id === id}
            onPress={() => { endDiscovery(); fillAddress(endpoint); }}
            style={({pressed}) => [styles.service, (pressed || draftGateway?.id === id) && styles.selected]}>
            <Text style={styles.actionText}>{t(label)}</Text>
          </Pressable>)}
        </View>
      </View> : !lanIat && <Text testID="asr-no-presets" style={styles.detail}>{copy.empty}</Text>)}
      <Pressable ref={advancedToggle} accessibilityRole="button" accessibilityLanguage={language}
        accessibilityState={{ expanded: advancedOpen }} aria-expanded={advancedOpen}
        onPress={() => setAdvancedOpen(value => !value)} style={styles.advancedDisclosure}>
        <Text style={styles.advancedLabel}>{t('高级选项（语音识别）')}</Text>
        <Text aria-hidden style={styles.detail}>{advancedOpen ? '−' : '＋'}</Text>
      </Pressable>
      {advancedOpen && <View style={styles.advancedOptions}>
        <View style={styles.serviceDefault}>
          <Text style={styles.fieldLabel}>{t('模型 ID')}</Text>
          <Text style={styles.label}>{t('服务默认')}</Text>
        </View>
        <Text style={styles.detail}>{t('识别模型由语音服务部署决定。')}</Text>
        <View testID="asr-language-options" accessibilityRole="radiogroup" accessibilityLanguage={language} accessibilityLabel={t('识别语言')}>
          <Text style={styles.fieldLabel}>{t('识别语言')}</Text>
          <View style={styles.options}>
            {option('zh', '中文', activeLanguage === 'zh', () => editLanguage('zh'), languageTags.zh)}
            {option('en', languageNames.en, activeLanguage === 'en', () => editLanguage('en'), languageTags.en)}
          </View>
        </View>
      </View>}
      </>}
      {!!serviceError && !offlineStatus && !recoveryServiceIssue && <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t(serviceError)}</Text>}
      {streamNeedsChinese && <View>
        <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t('当前流式服务需要使用中文识别。')}</Text>
        {action('切换为中文识别', () => { setLanguageDraft(null); persist('lang', 'zh'); }, !canSave)}
        {fieldError('lang')}
      </View>}
    </View>}
    <View style={styles.modelLink}>
      {action('去配置文字整理模型', onConfigureTextModel, false, false, true)}
      <Text style={styles.detail}>{t('原样输入和个人词库无需文字模型。仅在使用 AI 整理时配置。')}</Text>
    </View>
    <View style={styles.microphoneSection}>
      <View style={[styles.row, styles.microphoneRow]}>
        <View style={styles.microphoneCopy}>
          <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.heading}>{t('麦克风权限')}</Text>
          <Text accessibilityLiveRegion="polite" style={styles.detail}>{t(requesting ? '等待授权…' : microphoneReady ? '已授权'
            : noDevice ? '未检测到麦克风' : permissionFailed ? '麦克风无法使用' : '麦克风未授权')}</Text>
        </View>
        {action(microphoneReady ? '检查麦克风' : permissionDenied || permissionFailed || noDevice ? '重试' : '授权',
          requestMicrophone, requesting, !microphoneReady)}
      </View>
      {input && <View testID="microphone-input" accessibilityLiveRegion="polite">
        <Text style={styles.address}>{t('上次输入设备')} · {input.name || t('浏览器未提供名称')}</Text>
        <Text style={styles.detail}>{t(input.echo ? '回声消除已开启' : '未确认回声消除')} · {t('若录到电脑声音，请在浏览器中选择实体麦克风并戴上耳机。')}</Text>
      </View>}
      {permissionDenied && <>
        <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t(isBrowser
          ? '在浏览器的网站权限中允许麦克风，再点「重试」。' : '在系统的应用权限中允许麦克风，再点「重试」。')}</Text>
        {!isBrowser && action('打开系统设置', () => {
          setSystemSettingsError(false);
          void Linking.openSettings().catch(() => setSystemSettingsError(true));
        })}
        {systemSettingsError && <Text accessibilityRole="alert" style={styles.error}>{t('无法打开系统设置')}</Text>}
      </>}
      {permissionFailed && <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t('无法启动麦克风，请检查权限后重说')}</Text>}
      {noDevice && <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t(NO_MICROPHONE)}</Text>}
    </View>
    <Pressable accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('公司服务使用说明')}
      accessibilityState={{ expanded: helpOpen }} aria-expanded={helpOpen}
      onPress={() => setHelpOpen(value => !value)} style={styles.disclosure}>
      <Text style={styles.heading}>{t('公司服务使用说明')}</Text>
      <Text aria-hidden style={styles.detail}>{helpOpen ? '−' : '＋'}</Text>
    </Pressable>
    {helpOpen && <View style={styles.help}>
      <Text style={styles.detail}>{t('连接 SO 公司局域网，点击「自动查找」。确认是公司提供的服务后，应用地址并开启「授权此识别服务」。')}</Text>
      <Text style={styles.detail}>{t('找到多个服务时，请按公司 IT 提供的名称和地址核对。也可以向 IT 索取完整的 WSS 实时识别地址，手动填入后应用。')}</Text>
      <Text style={styles.detail}>{t('电脑直写就绪时，轻点语音状态框开始录音，再点「停止」。按住中央手柄说话，松手结束。')}</Text>
      <Text style={styles.detail}>{t('首次使用请授权麦克风。流式 WSS 服务请选择中文识别。返回文稿界面，用一句非敏感文字试录。')}</Text>
    </View>}
  </>;
}

const styles = StyleSheet.create({
  section: { marginTop: 8, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: 12 },
  microphoneSection: { paddingTop: 8, gap: 6 },
  microphoneRow: { flexWrap: 'wrap', gap: 8 },
  microphoneCopy: { flexBasis: '48%', flexGrow: 1 },
  summary: { gap: 2 },
  serviceHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  serviceHeading: { flexBasis: '45%', flexGrow: 1 },
  authorizedStatus: { color: '#175d4b' },
  iconButton: { flexShrink: 0, width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  clearIcon: { fontSize: 23, color: '#49655b' },
  editIcon: { width: 15, height: 15, tintColor: '#49655b' },
  currentAddress: { flex: 1, color: '#1c3b32', fontSize: 15, lineHeight: 21 },
  addressPlaceholder: { color: '#566b62' },
  label: { flexShrink: 1, color: '#263e36' },
  heading: { color: '#263e36', fontSize: 15, fontWeight: '700' },
  detail: { color: '#6c797e', fontSize: 12, lineHeight: 18 },
  address: { color: '#53636a', fontSize: 13, lineHeight: 19, ...(isBrowser ? { overflowWrap: 'anywhere' } : {}) },
  emptyStatus: { height: 0, marginVertical: 0, overflow: 'hidden' },
  addressField: { gap: 5 },
  addressRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#718d81', borderRadius: 8 },
  invalidAddress: { borderColor: '#ad322b' },
  addressPreview: { minWidth: 0, minHeight: 44, flex: 1, flexDirection: 'row', alignItems: 'center',
    gap: 6, paddingStart: 8, paddingVertical: 6, borderRadius: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 8, paddingVertical: 8, color: '#1c3b32', fontSize: 15, lineHeight: 21,
    ...(isBrowser ? { fieldSizing: 'content', maxHeight: 200, overflowWrap: 'anywhere' } : {}) },
  services: { gap: 6 },
  service: { maxWidth: '100%', paddingVertical: 8, paddingHorizontal: 10, minHeight: 44, borderRadius: 7, borderWidth: 1, borderColor: '#b8cbc4' },
  addressActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  advancedDisclosure: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderTopWidth: 1, borderTopColor: '#dbe8e2', gap: 8 },
  advancedLabel: { flexShrink: 1, color: '#315b4e', fontSize: 13, fontWeight: '600' },
  advancedOptions: { gap: 6, paddingBottom: 8 },
  serviceDefault: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, minHeight: 44,
    padding: 8, borderWidth: 1, borderColor: '#718d81', borderRadius: 8 },
  modelLink: { gap: 4, marginTop: 8 },
  action: { alignSelf: 'flex-start', minHeight: 44, minWidth: 44, maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 8,
    alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  actionText: { fontSize: 14, lineHeight: 20, color: '#2b5750' },
  secondary: { backgroundColor: '#eff4f3' },
  primary: { backgroundColor: '#087c71' },
  primaryText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: '#fff' },
  wide: { alignSelf: 'stretch' },
  pressed: { opacity: .78 },
  disabled: { opacity: .45 },
  error: { padding: 8, color: '#95332c', backgroundColor: '#fff0ed', borderRadius: 5, fontSize: 13, lineHeight: 18 },
  disclosure: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  help: { gap: 6, padding: 10, borderRadius: 7, backgroundColor: '#f1f7f4' },
  preferences: { paddingTop: 8, gap: 4 },
  feedbackRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 4, borderRadius: 6 },
  feedbackCopy: { flexShrink: 1 },
  feedbackLabel: { fontSize: 14, lineHeight: 20, color: '#53636a' },
  check: { flexShrink: 0, width: 15, height: 15, borderWidth: 1, borderColor: '#657a71', borderRadius: 3,
    alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: '#087c71', borderColor: '#087c71' },
  checkMark: { width: 5, height: 8, marginTop: -2, borderRightWidth: 2, borderBottomWidth: 2,
    borderColor: '#fff', transform: [{ rotate: '45deg' }] },
  hapticStyle: { marginTop: 4, gap: 5 },
  fieldLabel: { color: '#39564b', fontSize: 14, fontWeight: '600' },
  hapticStyleRow: { paddingHorizontal: 8, borderWidth: 1, borderColor: '#718d81', borderRadius: 8 },
  auditionNote: { color: '#6c797e', fontSize: 12, lineHeight: 18, marginVertical: 4 },
  auditionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  auditionButton: { flexBasis: '30%', flexGrow: 1, maxWidth: '33.33%', minHeight: 44, paddingHorizontal: 3,
    paddingVertical: 8, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eff4f3' },
  auditionButtonText: { alignSelf: 'stretch', color: '#2b5750', fontSize: 12, lineHeight: 17, textAlign: 'center',
    ...(isBrowser ? { overflowWrap: 'anywhere', hyphens: 'auto' } : {}) },
  languagePreferences: { gap: 8, borderTopWidth: 1, borderTopColor: '#e2ebe6', paddingTop: 6 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 },
  option: { maxWidth: '100%', minHeight: 44, minWidth: 44, paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#b8cbc4', borderRadius: 7 },
  optionLabel: { color: '#263e36', fontSize: 13, lineHeight: 18 },
  selected: { backgroundColor: '#dbeee8', borderColor: '#549384' },
  switchTrack: { width: 36, height: 20, padding: 2, borderRadius: 10, justifyContent: 'center', backgroundColor: '#567067' },
  switchTrackOn: { alignItems: 'flex-end', backgroundColor: '#086b5e' },
  switchThumb: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff' },
});
