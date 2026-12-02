import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { allowLocalAsr, resolveAsrRoute, validateEndpoint } from './asr';
import { NO_MICROPHONE } from './controller';
import { languageNames, languageTags, options, translate, type Locale } from './i18n';
import { RefinementPanel } from './refinement/RefinementPanel';
import { nativeTextModel } from './refinement/nativeTextModel';
import { NATIVE_REFINEMENT_GATE } from './refinement/segmentStore';
import type { Settings, Store } from './storage';
import { isBrowser } from './voiceRuntime';
import type {FeedbackKind} from './feedbackEvents';

export const STREAM_LANGUAGE = '当前流式服务使用中文识别，请在设置中选择中文';
export type MicrophoneRequest = 'idle' | 'requesting' | 'denied' | 'failed' | 'no-device';
export type AddressDraft = { value: string; error?: 'invalid' | 'save' };
type TogglePreference = 'guide' | 'haptic' | 'voiceSound' | 'farDouble' | 'localRefinement' | 'authorized';
type Preference = 'uiLocale' | 'lang' | TogglePreference;
type Props = {
  locale: Locale;
  settings: Settings;
  store: Store | null;
  canSave: boolean;
  storageError: string;
  addressDraft: AddressDraft | null;
  onAddressDraft: (draft: AddressDraft | null) => void;
  saveSettings: (patch: Partial<Settings>) => boolean;
  permission: boolean;
  microphoneRequest: MicrophoneRequest;
  requestMicrophone: () => void;
  serviceError: string;
  previewFeedback: (kind:FeedbackKind)=>void;
};

export function speechRoute(endpoint: string) {
  try { return resolveAsrRoute(endpoint); }
  catch { return null; }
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

export function VoiceSettings({ locale, settings, store, canSave, storageError, addressDraft, onAddressDraft,
  saveSettings, permission, microphoneRequest, requestMicrophone, serviceError, previewFeedback }: Props) {
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [failed, setFailed] = useState<Partial<Record<Preference, boolean>>>({});
  const [systemSettingsError, setSystemSettingsError] = useState(false);
  const addressField = useRef<React.ComponentRef<typeof TextInput>>(null);
  const addressEditor = useRef<React.ComponentRef<typeof View>>(null);
  const t = (key: string) => translate(locale, key);
  const route = speechRoute(settings.endpoint);
  const editing = editorOpen || addressDraft !== null || !route;
  const permissionFailed = microphoneRequest === 'failed';
  const permissionDenied = microphoneRequest === 'denied';
  const noDevice = microphoneRequest === 'no-device';
  const language = languageTags[locale];
  const requesting = microphoneRequest === 'requesting';
  const microphoneReady = permission && !permissionFailed && !permissionDenied && !noDevice && !requesting;
  const streamNeedsChinese = route?.kind === 'stream' && settings.lang !== 'zh';

  useEffect(() => {
    if (isBrowser && addressDraft?.error === 'invalid') {
      (addressEditor.current as unknown as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    }
  }, [addressDraft?.error]);

  function persist<K extends Preference>(key: K, value: Settings[K]) {
    const saved = saveSettings({ [key]: value });
    setFailed(previous => ({ ...previous, [key]: !saved }));
  }

  function applyAddress() {
    const value = addressDraft?.value ?? settings.endpoint;
    let endpoint: string;
    try { endpoint = validateEndpoint(value); }
    catch {
      onAddressDraft({ value, error: 'invalid' });
      addressField.current?.focus();
      return;
    }
    const authorized = route?.endpoint === endpoint && settings.authorized;
    if (!saveSettings({ endpoint, authorized })) {
      onAddressDraft({ value, error: 'save' });
      return;
    }
    setFailed(previous => ({ ...previous, authorized: false }));
    // Keep the editor and its focus in place. The status above reflects the saved address.
    setEditorOpen(true);
    onAddressDraft(null);
  }

  function action(label: string, onPress: () => void, disabled = false, primary = false) {
    return <Pressable accessibilityRole="button" accessibilityLanguage={language} disabled={disabled} onPress={onPress}
      style={[styles.action, primary && styles.primary, disabled && styles.disabled]}>
      <Text style={primary ? styles.primaryText : styles.actionText}>{t(label)}</Text>
    </Pressable>;
  }

  function fieldError(key: Preference) {
    return failed[key] && <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t('设置保存失败')}</Text>;
  }

  function toggle(key: TogglePreference, label: string, enabled = true) {
    return <View>
      <View style={styles.row}>
        <Text style={styles.label}>{t(label)}</Text>
        <Switch accessibilityLanguage={language} accessibilityLabel={t(label)} value={enabled && settings[key]}
          disabled={!canSave || !enabled} onValueChange={value => persist(key, value)} />
      </View>
      {fieldError(key)}
    </View>;
  }

  function option(id: string, label: string, checked: boolean, onPress: () => void, labelLanguage = language) {
    return <Pressable key={id} accessibilityRole="radio" accessibilityLanguage={labelLanguage} accessibilityState={{ checked }} aria-checked={checked}
      {...radioKeyboard(checked, onPress, !canSave)} disabled={!canSave} onPress={onPress}
      style={[styles.option, checked && styles.selected, !canSave && styles.disabled]}>
      <Text {...(isBrowser ? { lang: labelLanguage } : {})} style={styles.label}>{label}</Text>
    </Pressable>;
  }

  const addressError = addressDraft?.error === 'invalid' ? t('请填写有效的 WSS 或 HTTPS /recognize 地址。')
    : addressDraft?.error === 'save' ? t('设置保存失败') : undefined;

  return <>
    {!canSave && <Text accessibilityRole="alert" style={styles.error}>{t(storageError || '正在打开本地文稿…')}</Text>}
    <View style={styles.section}>
      <View style={styles.row}>
        <View style={styles.label}>
          <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.heading}>{t('麦克风权限')}</Text>
          <Text accessibilityLiveRegion="polite" style={styles.detail}>{t(requesting ? '等待授权…' : microphoneReady ? '已授权'
            : noDevice ? '未检测到麦克风' : permissionFailed ? '麦克风无法使用' : '麦克风未授权')}</Text>
        </View>
        {action(microphoneReady ? '检查麦克风' : permissionDenied || permissionFailed || noDevice ? '重试' : '授权',
          requestMicrophone, requesting, !microphoneReady)}
      </View>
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

    <View style={styles.section}>
      <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.heading}>{t('语音识别服务')}</Text>
      <View style={[styles.row, editing && styles.addressStatus]}>
        <View style={styles.label} accessibilityLiveRegion="polite">
          <Text style={styles.detail}>{t(route ? '当前地址' : settings.endpoint ? '当前地址无效' : '尚未配置')}</Text>
          {!!settings.endpoint && <Text selectable testID="active-asr-address" style={styles.address}>{settings.endpoint}</Text>}
        </View>
        {!editing && action('更改地址', () => {
          setEditorOpen(true);
          requestAnimationFrame(() => addressField.current?.focus());
        }, !canSave)}
      </View>
      {!!serviceError && <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t(serviceError)}</Text>}
      {streamNeedsChinese && <View>
        <Text accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{t('当前流式服务需要使用中文识别。')}</Text>
        {action('切换为中文识别', () => persist('lang', 'zh'), !canSave)}
        {!preferencesOpen && fieldError('lang')}
      </View>}
      {editing && <View ref={addressEditor} style={styles.edit}>
        <Text style={styles.label}>{t('识别服务地址')}</Text>
        <TextInput ref={addressField} accessibilityLanguage={language} accessibilityLabel={t('识别服务地址')}
          aria-invalid={addressDraft?.error === 'invalid'} aria-describedby={addressError ? 'asr-address-error' : undefined}
          accessibilityHint={!isBrowser ? addressError : undefined} autoCapitalize="none" autoCorrect={false}
          keyboardType="url" value={addressDraft?.value ?? settings.endpoint}
          onChangeText={value => onAddressDraft({ value })} editable={canSave} placeholder="wss://…" style={styles.input} />
        {addressError && <Text nativeID="asr-address-error" accessibilityRole="alert" accessibilityLanguage={language} style={styles.error}>{addressError}</Text>}
        <View style={styles.addressActions}>
          {allowLocalAsr && action('填入本机调试地址', () => onAddressDraft({ value: 'ws://127.0.0.1:18767' }), !canSave)}
          {action('应用地址', applyAddress, !canSave, true)}
        </View>
      </View>}
      {route && <>
        {toggle('authorized', '授权此识别服务')}
        {!settings.authorized && <Text style={styles.detail}>{t('授权后，录音音频将发送至当前地址。')}</Text>}
      </>}
    </View>

    <View style={[styles.section, styles.lastSection]}>
      <Pressable accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('偏好设置')} accessibilityState={{ expanded: preferencesOpen }} aria-expanded={preferencesOpen}
        onPress={() => setPreferencesOpen(value => !value)} style={styles.disclosure}>
        <Text style={styles.heading}>{t('偏好设置')}</Text><Text aria-hidden style={styles.detail}>{preferencesOpen ? '−' : '＋'}</Text>
      </Pressable>
      {preferencesOpen && <View style={styles.preferences}>
        <View accessibilityRole="radiogroup" accessibilityLanguage={language} accessibilityLabel={t('界面语言')}>
          <Text accessibilityLanguage={language} style={styles.heading}>{t('界面语言')}</Text>
          <View style={styles.options}>{options.map(value => option(value, value === 'system' ? t('跟随系统') : languageNames[value],
            settings.uiLocale === value, () => persist('uiLocale', value), value === 'system' ? language : languageTags[value]))}</View>
          {fieldError('uiLocale')}
        </View>
        <View accessibilityRole="radiogroup" accessibilityLanguage={language} accessibilityLabel={t('识别语言')}>
          <Text accessibilityLanguage={language} style={styles.heading}>{t('识别语言')}</Text>
          <View style={styles.options}>
            {option('zh', '中文', settings.lang === 'zh', () => persist('lang', 'zh'), languageTags.zh)}
            {option('en', languageNames.en, settings.lang === 'en', () => persist('lang', 'en'), languageTags.en)}
          </View>
          {fieldError('lang')}
        </View>
        {toggle('guide', '方向文字')}
        {toggle('haptic', '震动反馈')}
        {toggle('voiceSound', '识别提示音')}
        <Text style={styles.heading}>{t('反馈试听')}</Text>
        <View style={styles.options}>{([['start','试听开始'],['stop','结束录音'],['local','本地完成'],['computer','电脑完成'],['failed','试听失败'],['pending','待确认'],['cancelled','取消']] as const).map(([kind,label])=><Pressable key={kind} accessibilityRole="button" onPress={()=>previewFeedback(kind)}><Text style={{padding:8}}>{t(label)}</Text></Pressable>)}</View>
        {toggle('farDouble', '远档双短震')}
        {NATIVE_REFINEMENT_GATE && toggle('localRefinement', '正式语音使用本地词库')}
      </View>}
    </View>
    <RefinementPanel nativeModel={nativeTextModel} locale={locale} load={() => store?.refinementDraft() ?? null}
      save={value => { if (!store) throw Error('store-unavailable'); store.saveRefinementDraft(value); }} />
  </>;
}

const styles = StyleSheet.create({
  section: { paddingVertical: 8, gap: 6, borderBottomWidth: 1, borderBottomColor: '#dce6e1' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: 12 },
  addressStatus: { minHeight: 0 },
  lastSection: { borderBottomWidth: 0, paddingBottom: 0 },
  label: { flexShrink: 1, color: '#263e36' },
  heading: { color: '#263e36', fontSize: 15, fontWeight: '700' },
  detail: { color: '#4c665c', fontSize: 13, lineHeight: 18 },
  address: { color: '#263e36', fontSize: 14, lineHeight: 20 },
  edit: { gap: 6, paddingVertical: 6 },
  input: { minHeight: 44, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: '#6c887d', borderRadius: 7, color: '#253c37' },
  addressActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
  action: { alignSelf: 'flex-start', minHeight: 44, minWidth: 44, maxWidth: '100%', paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  actionText: { fontSize: 14, fontWeight: '600', color: '#086b5e' },
  primary: { backgroundColor: '#086b5e' },
  primaryText: { fontSize: 14, fontWeight: '600', color: '#fff' },
  disabled: { opacity: .45 },
  error: { padding: 8, color: '#95332c', backgroundColor: '#fff0ed', borderRadius: 5, fontSize: 13, lineHeight: 18 },
  disclosure: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  preferences: { paddingBottom: 6, gap: 8 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 },
  option: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', borderWidth: 1, borderColor: '#b8cbc4', borderRadius: 7 },
  selected: { backgroundColor: '#dbeee8', borderColor: '#549384' },
});
