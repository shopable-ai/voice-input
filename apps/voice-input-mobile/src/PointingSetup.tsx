import React, { useLayoutEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { computerDestination as destination, computerTitle as title } from './ComputerChoices';
import { calibrateDirection, matchDirection, type Direction, type DirectionRange } from './pointing';
import { listenForPointingCommand } from './pointingCommand';
import type { PointingDevice } from './receiverProfiles';

type Device = Pick<PointingDevice, 'key' | 'name' | 'address' | 'mode' | 'panelKey' | 'range' | 'alias'>;

type Props = {
  t?: (key: string) => string;
  devices: Device[];
  enabled: boolean;
  disabled: boolean;
  sample: () => Promise<Direction>;
  onSave: (key: string, range: DirectionRange, alias?: string) => boolean;
  onToggle: (enabled: boolean) => boolean;
  onBeforeListen?: () => void;
  onIdentify: (key: string, signal: AbortSignal) => Promise<string>;
};

const positions = ['中心', '左侧', '右侧', '上方', '下方'];

function Action({ label, onPress, disabled = false, primary = false }: {
  label: string; onPress: () => void; disabled?: boolean; primary?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button,
      primary && !disabled && styles.primary, disabled && styles.disabled, pressed && styles.pressed]}>
    <Text style={[styles.buttonLabel, primary && !disabled && styles.primaryLabel]}>{label}</Text>
  </Pressable>;
}

export function PointingSetup(props: Props) {
  const [expanded, setExpanded] = useState(false);
  const t = props.t ?? (key => key);
  const state = t(props.enabled ? '已启用' : '未启用');
  // Invalidate in-flight commands, samples and trial results on pairing or
  // configuration changes. Ordinary status refreshes may reorder the list.
  const configuration = props.devices.map(({ key, name, address, mode, panelKey, range, alias }) =>
    JSON.stringify([key, name, address, mode, panelKey, alias, range?.yaw, range?.pitch, range?.halfWidth, range?.halfHeight])).sort();
  return <View style={styles.section} testID="pointing-setup">
    <Pressable accessibilityRole="button" accessibilityLabel={t('指向选机')} accessibilityValue={{ text: state }} accessibilityState={{expanded}}
      aria-expanded={expanded} onPress={() => setExpanded(value => !value)}
      style={({ pressed }) => [styles.header, pressed && styles.pressed]}>
      <Text style={styles.heading}>{t('指向选机')}</Text>
      <Text style={styles.note}>{state} · {t(expanded ? '收起' : '展开')}</Text>
    </Pressable>
    {expanded && <PointingPanel key={JSON.stringify([props.enabled, configuration])} {...props} />}
  </View>;
}

type Calibration = { device: Device; alias: string; samples: Direction[]; result?: DirectionRange };

function PointingPanel({ devices, enabled, disabled, sample, onSave, onToggle, onIdentify, onBeforeListen, t = key => key }: Props) {
  const chooseComputer = t('请先手选这台电脑，再校准方向。');
  const [calibrating, setCalibrating] = useState(false);
  const [current, setCurrent] = useState<Calibration>();
  const [tried, setTried] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [finishVoice, setFinishVoice] = useState<() => void>();
  const operation = useRef<AbortController | null>(null);
  const locked = disabled || busy;
  const candidates = devices.flatMap(({ key, range }) => range ? [{ key, range }] : []);
  const configured = devices.length >= 2 && devices.every(device => device.mode && device.range);
  const ready = configured && devices.every(device => tried.includes(device.key));

  function cancel() {
    operation.current?.abort();
    operation.current = null;
    setBusy(false);
    setFinishVoice(undefined);
    setCurrent(undefined);
    setCalibrating(false);
    setMessage('');
  }

  useLayoutEffect(() => {
    if (disabled) cancel();
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') cancel();
    });
    return () => {
      operation.current?.abort();
      subscription.remove();
    };
  }, [disabled]);

  async function run(progress: string, task: (signal: AbortSignal) => Promise<void>) {
    if (disabled || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setMessage(t(progress));
    try {
      await task(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(t(error instanceof Error ? error.message : '请重新对准或手动选择电脑。'));
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null;
        setBusy(false);
        setFinishVoice(undefined);
      }
    }
  }

  function select(device: Device) {
    if (!device.mode) { setMessage(chooseComputer); return; }
    setCurrent({ device, alias: device.alias ?? '', samples: [] });
    setMessage('');
  }

  function speak() {
    void run('正在准备本机普通话…', async signal => {
      onBeforeListen?.();
      const key = await listenForPointingCommand(devices, signal, finish => {
        setFinishVoice(() => finish);
        setMessage(t('请说口令，8 秒后自动结束。'));
      }, () => {
        setFinishVoice(undefined);
        setMessage(t('正在本机识别…'));
      });
      if (signal.aborted) return;
      const device = devices.find(item => item.key === key);
      if (device) select(device);
    });
  }

  function measure() {
    if (!current || current.result) return;
    void run('请保持手机稳定…', async signal => {
      const direction = await sample();
      if (signal.aborted) return;
      const samples = [...current.samples, direction];
      if (samples.length < 15) {
        setCurrent({ ...current, samples });
      } else {
        // Discard all raw holds after the estimate, including on rejection.
        setCurrent({ ...current, samples: [] });
        const result = calibrateDirection(samples);
        setCurrent({ ...current, samples: [], result });
      }
      setMessage('');
    });
  }

  function save(range: DirectionRange) {
    if (!current || locked) return;
    if (!onSave(current.device.key, range, current.alias.trim() || undefined)) {
      setMessage(t('方向未保存，请检查电脑配对后重试。'));
      return;
    }
    cancel();
    setTried([]);
    setMessage(t('方向已保存。请逐台试指后再启用。'));
  }

  function tryPointing() {
    // An uncalibrated neighbour would be missing from the angle comparison.
    if (!configured) return;
    void run('请对准电脑并保持稳定…', async signal => {
      const direction = await sample();
      if (signal.aborted) return;
      const key = matchDirection(direction, candidates);
      const device = devices.find(item => item.key === key);
      if (!device?.mode) throw Error(chooseComputer);
      const hit = [title(device), t(destination(device)), device.address].join(' · ');
      setMessage(hit + ' · ' + t('正在检查连接…'));
      setTried(previous => previous.filter(item => item !== key));
      try {
        const hint = await onIdentify(key, signal);
        if (signal.aborted) return;
        setTried(previous => [...previous, key]);
        setMessage([hit, t(hint)].filter(Boolean).join(' · '));
      } catch (error) {
        if (signal.aborted) return;
        // Receiver errors can describe an editor. Announce only connection advice during a trial.
        const name = device.alias || device.name;
        const reason = error instanceof Error ? error.message : '';
        const detail = reason === name + ' 离线，请检查连接。' ? t('{name} 离线，请检查连接。').replace('{name}', () => name)
          : reason === name + ' 配对不可用，请检查电脑连接。' ? t('{name} 配对不可用，请检查电脑连接。').replace('{name}', () => name)
          : reason === '电脑接收设置已更改，请重新手选这台电脑。' ? t(reason)
          : reason === '离线' ? t('离线') : t('请检查电脑连接。');
        setMessage(hit + ' · ' + detail);
      }
    });
  }

  function toggle() {
    if (locked || (!enabled && !ready)) return;
    if (!onToggle(!enabled)) { setMessage(t('未能更改指向选机，请检查电脑连接。')); return; }
    setTried([]);
    setMessage('');
  }

  const status = !!message && <Text accessibilityLiveRegion="polite" role="status" style={styles.message}>{message}</Text>;
  const cancelCalibration = <Action label={t('取消校准')} onPress={cancel} />;
  const count = current?.samples.length ?? 0;
  const next = positions[Math.floor(count / 3)];
  return <View style={styles.content}>
    {!calibrating ? <>
      <Text style={styles.note}>{t(devices.length ? '坐在平时的位置，用手机顶边指向电脑。试指只核对电脑，不发送文字。' : '请先配对电脑，再逐台手动选择。')}</Text>
      {devices.map(device => <View key={device.key} style={styles.item}>
        <Text style={styles.heading}>{title(device)} · {t(destination(device))}</Text>
        <Text style={styles.note}>{device.address} · {t(!device.mode || !device.range ? '未校准' :
          tried.includes(device.key) ? '已试指' : '已校准')}</Text>
      </View>)}
      {devices.length > 0 && <View style={styles.actions}>
        <Action label={t('校准方向')} disabled={locked} onPress={() => { setMessage(''); setCalibrating(true); }} />
        <Action label={t('试指')} disabled={locked || !configured} onPress={tryPointing} />
      </View>}
    </> : current ? <>
      <Text style={styles.heading}>{title(current.device)} · {t(destination(current.device))}</Text>
      <Text style={styles.note}>{current.device.address}</Text>
      <TextInput accessibilityLabel={t('本机别名')} placeholder={t('本机别名（选填）')} value={current.alias}
        editable={!locked} style={styles.input} maxLength={50} autoCorrect={false} autoCapitalize="none"
        onChangeText={alias => setCurrent(value => value && { ...value, alias })} />
      {current.result ? <>
        <Text style={styles.note}>{t('已采集 15 次。保存只更新这台电脑，并关闭指向选机。请重新试指后启用。')}</Text>
        <Action label={t('保存方向')} primary disabled={locked} onPress={() => save(current.result!)} />
      </> : <>
        {!count && current.device.range && current.alias.trim() !== (current.device.alias ?? '') && <>
          <Text style={styles.note}>{t('可保留原方向。保存后需重新试指并启用。')}</Text>
          <Action label={t('仅保存别名')} disabled={locked} onPress={() => save(current.device.range!)} />
        </>}
        <Text style={styles.note}>{t('用手机顶边依次对准中心、左、右、上、下，每处各指三次。每次自然放下再举起，握稳后点采集。')}</Text>
        <Text accessibilityLiveRegion="polite" style={styles.heading}>{t('对准{position} · 第 {attempt} 次（已采集 {count}/15）')
          .replace('{position}', t(next)).replace('{attempt}', String(count % 3 + 1)).replace('{count}', String(count))}</Text>
        <Action label={t('采集方向')} primary disabled={locked} onPress={measure} />
      </>}
      {status}
      {cancelCalibration}
    </> : <>
      <Text style={styles.heading}>{t('校准方向')}</Text>
      {Platform.OS === 'android' && <>
        <Text style={styles.note}>{t('说「把这个方向设为电脑 A」，换成配对名称或本机别名。口令仅在本机识别，不保存、不发送。')}</Text>
        {finishVoice ? <Action label={t('说完了')} primary onPress={finishVoice} /> :
          <Action label={t('说口令选电脑')} disabled={locked || !devices.some(device => device.mode)} onPress={speak} />}
      </>}
      {status}
      {cancelCalibration}
      <Text style={styles.note}>{t('点选要校准的电脑。重名时请核对地址。')}</Text>
      {devices.map(device => <View key={device.key} style={styles.item}>
        <Text style={styles.note}>{t(destination(device))}</Text>
        {device.mode ? <Action label={t(device.range ? '重新校准' : '校准') + ' ' + title(device) + ' · ' + device.address}
          disabled={locked} onPress={() => select(device)} /> : <>
          <Text style={styles.heading}>{title(device)} · {device.address}</Text>
          <Text style={styles.note}>{chooseComputer}</Text>
        </>}
      </View>)}
    </>}
    {!calibrating && <>
      {status}
      {busy && <Action label={t('取消试指')} onPress={cancel} />}
      {!enabled && devices.length > 0 && <Text style={styles.note}>{t(devices.length < 2 ? '至少配对两台电脑后才能启用。' :
        !configured ? '请逐台手选电脑并校准方向，再逐台试指。' : '已试指 {tried}/{total} 台。请核对结果，指错时先重新校准。')
        .replace('{tried}', String(tried.length)).replace('{total}', String(devices.length))}</Text>}
      {(enabled || devices.length > 0) && <Action label={t(enabled ? '关闭指向选机' : '确认启用')} primary={!enabled}
        disabled={locked || (!enabled && !ready)} onPress={toggle} />}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  section: { marginTop: 8, gap: 8 },
  header: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4, columnGap: 8, alignItems: 'center', justifyContent: 'space-between',
    minHeight: 44, paddingHorizontal: 9, paddingVertical: 8, borderRadius: 8, backgroundColor: '#eff4f3' },
  heading: { fontSize: 14, lineHeight: 21, color: '#28483c', fontWeight: '600', flexShrink: 1 },
  note: { fontSize: 13, lineHeight: 19, color: '#536b60', flexShrink: 1 },
  content: { gap: 8 },
  item: { gap: 4, borderTopColor: '#e5ebe8', borderTopWidth: 1, paddingTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 44, minWidth: 44, maxWidth: '100%', flexGrow: 1, padding: 9, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#eff4f3' },
  buttonLabel: { color: '#2b5750', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  primary: { backgroundColor: '#087c71' },
  primaryLabel: { color: '#fff' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.55 },
  input: { minHeight: 44, borderColor: '#84998f', borderWidth: 1, borderRadius: 7, paddingHorizontal: 8, fontSize: 14, color: '#243931' },
  message: { fontSize: 14, lineHeight: 21, color: '#28483c', backgroundColor: '#f0f7f3', padding: 8, borderRadius: 8 },
});
