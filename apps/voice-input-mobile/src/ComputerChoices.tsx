import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ComputerCue, PointingDevice } from './receiverProfiles';

const cues: [ComputerCue, string][] = [
  ['phone', '手机提示'], [1, '短音一'], [2, '短音二'], [3, '短音三'], ['name', '报电脑名'], ['silent', '静音'],
];

export function computerTitle({ name, alias }: Pick<PointingDevice, 'name' | 'alias'>) {
  const label = alias?.trim();
  return label && label !== name ? label + '（' + name + '）' : name;
}

export function computerDestination({ mode }: Pick<PointingDevice, 'mode'>) {
  return mode === 'panel' ? '面板文稿' : mode === 'focused' ? '光标直写' : '未确认去向';
}

type Translate = (key: string) => string;
export type ComputerSelection = {
  devices: PointingDevice[];
  selected?: string;
  disabled: boolean;
  onSelect: (device: PointingDevice) => void;
};

function summary(device: PointingDevice, sound: boolean, t: Translate) {
  const label = cues.find(([value]) => value === device.cue)?.[1] ?? '手机提示';
  return t(computerDestination(device)) + ' · ' + t(label) + (!sound && device.cue !== 'silent' ? t('（提示音已关闭）') : '');
}

export function ComputerChoices({ devices, selected, disabled, onSelect, onCue, sound, single, compact, t = key => key }: ComputerSelection & {
  single: boolean; sound: boolean; compact?: boolean; t?: Translate;
  onCue: (key: string, cue: ComputerCue) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return <View style={s.group} testID="computer-choices">
    {!compact && !single && <>
      <Text style={s.title}>{t('手选电脑')}</Text>
      <Text style={s.note}>{t('逐台点选，确认面板或光标去向。手选后退出指向选机。')}</Text>
      {devices.map(device => {
        const active = device.key === selected;
        const title = computerTitle(device);
        const detail = summary(device, sound, t);
        return <Pressable key={device.key} accessibilityRole="button" disabled={disabled}
          accessibilityLabel={[title, device.address, detail].join(' · ')}
          accessibilityState={{ selected: active, disabled }} aria-pressed={active} onPress={() => onSelect(device)}
          style={[s.item, active && s.selected, disabled && s.dim]}>
          <Text style={s.title}>{active ? t('已选') + ' · ' : ''}{title}</Text>
          <Text style={s.note}>{device.address}</Text>
          <Text style={s.note}>{detail}</Text>
        </Pressable>;
      })}
    </>}
    <Pressable accessibilityRole="button" accessibilityLabel={t('写入成功提示')} accessibilityState={{ expanded }}
      aria-expanded={expanded} onPress={() => setExpanded(value => !value)} style={s.toggle}>
      <Text style={s.title}>{t('写入成功提示')}</Text><Text style={s.note}>{t(expanded ? '收起' : '展开')}</Text>
    </Pressable>
    {expanded && <>
      <Text style={s.note}>{t(sound ? '电脑提示需接收器支持，启用后手机不再提示成功。报名字使用电脑端名称。' : '提示音已关闭，可在偏好设置中开启。')}</Text>
      {devices.map(device => {
        const title = computerTitle(device);
        const identity = title + ' · ' + device.address;
        return <View key={device.key} style={s.group}>
          <Text style={s.title}>{title}</Text>
          <Text style={s.note}>{device.address}</Text>
          {!compact && <Text style={s.note}>{summary(device, sound, t)}</Text>}
          <View accessibilityRole="radiogroup" accessibilityLabel={identity} style={s.row}>
            {cues.map(([cue, label]) => {
              const checked = (device.cue ?? 'phone') === cue;
              return <Pressable key={cue} accessibilityRole="radio" accessibilityLabel={t(label) + ' · ' + identity}
                accessibilityState={{ checked, disabled }} aria-checked={checked} disabled={disabled} onPress={() => onCue(device.key, cue)}
                style={[s.item, checked && s.selected, disabled && s.dim]}>
                <Text style={s.note}>{checked ? '✓ ' : ''}{t(label)}</Text>
              </Pressable>;
            })}
          </View>
        </View>;
      })}
    </>}
  </View>;
}

const s = StyleSheet.create({
  group: { gap: 6, marginTop: 10 },
  title: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: '#29483e', flexShrink: 1 },
  note: { fontSize: 13, lineHeight: 19, color: '#4c655b', flexShrink: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  item: { minHeight: 44, minWidth: 44, maxWidth: '100%', justifyContent: 'center', padding: 9, borderRadius: 8, backgroundColor: '#f1f5f4' },
  toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 8 },
  selected: { backgroundColor: '#d9efe6' },
  dim: { opacity: 0.6 },
});
