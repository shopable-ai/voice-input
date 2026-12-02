import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Network from 'expo-network';

const web = Platform.OS === 'web';

function validAddress(value: string) {
  const match = /^([a-z0-9.-]+):([0-9]{1,5})$/i.exec(value.trim());
  if (!match) return false;
  const [, host, port] = match;
  if (Number(port) < 1 || Number(port) > 65535 || host.length > 253) return false;
  const labels = host.split('.');
  if (/^[0-9.]+$/.test(host)) {
    return labels.length === 4 && labels.every(label => /^(0|[1-9][0-9]{0,2})$/.test(label) && Number(label) <= 255);
  }
  return labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function ComputerButton({ label, onPress, disabled = false, compact = false, stretch = false, buttonRef }: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  compact?: boolean;
  stretch?: boolean;
  buttonRef?: React.Ref<React.ComponentRef<typeof View>>;
}) {
  return <Pressable ref={buttonRef} accessibilityRole="button" accessibilityState={{ disabled }}
    onPress={onPress} disabled={disabled} style={({ pressed }) => [
      styles.button, stretch && styles.stretch, compact && styles.compact,
      disabled && styles.disabled, pressed && styles.pressed,
    ]}>
    <Text style={[styles.buttonText, disabled && styles.disabledText]}>{label}</Text>
  </Pressable>;
}

export function ComputerSettings({ t }: { t: (key: string) => string }) {
  const [ip, setIp] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState('');
  const [checked, setChecked] = useState<boolean | null>(null);
  const addButton = useRef<React.ComponentRef<typeof View>>(null);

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

  useEffect(() => {
    if (!web) void refreshIp();
  }, []);

  function cancelAddition() {
    setAdding(false);
    setAddress('');
    setChecked(null);
    if (web) (addButton.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
  }

  return <View>
    <View style={styles.network}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={styles.heading}>{t('局域网发现')}</Text>
        {web ? <Text style={styles.status}>{t('网页端无法读取手机 IP')}</Text> : <View style={styles.ip}>
          <Text accessibilityLiveRegion="polite" style={styles.status}>{refreshing || ip === null ? t('读取手机 IP…') : ip || t('无法读取')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('重新读取 IP')} disabled={refreshing}
            style={styles.refresh} onPress={() => void refreshIp()}><Text style={styles.refreshIcon}>↻</Text></Pressable>
        </View>}
      </View>
      <View style={styles.actions}>
        <ComputerButton label={t('查找电脑')} disabled stretch />
        <ComputerButton buttonRef={addButton} label={t('手动添加')} onPress={() => setAdding(true)} stretch />
      </View>
      <Text style={styles.note}>{t('查找和配对暂不可用，当前写入本地文稿。')}</Text>
    </View>

    {adding && <View style={styles.form}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={styles.heading}>{t('新增电脑')}</Text>
        <ComputerButton label={t('取消')} onPress={cancelAddition} compact />
      </View>
      <View style={styles.fields}>
        <View style={styles.field}>
          <Text style={styles.label}>{t('地址')}</Text>
          <TextInput accessibilityLabel={t('地址')} autoFocus autoCapitalize="none" autoCorrect={false}
            inputMode="url" placeholder="192.168.1.101:8088" placeholderTextColor="#6b7972" style={styles.input}
            value={address} onChangeText={value => { setAddress(value); setChecked(null); }} />
        </View>
        <View style={[styles.field, styles.divider]}>
          <Text style={styles.label}>{t('配对码')}</Text>
          <TextInput accessibilityLabel={t('配对码')} accessibilityState={{ disabled: true }} editable={false} tabIndex={-1}
            placeholder={t('配对暂不可用')} placeholderTextColor="#6b7972" style={styles.input} />
        </View>
        <View style={[styles.field, styles.divider]}>
          <Text style={styles.label}>{t('名称')}</Text>
          <TextInput accessibilityLabel={t('名称')} maxLength={30}
            placeholder={t('例如 Mac 主控机')} placeholderTextColor="#6b7972" style={styles.input} />
        </View>
      </View>
      {checked !== null && <Text accessibilityLiveRegion="polite" role="status" style={[styles.note, !checked && styles.error]}>
        {t(checked ? '地址格式有效。' : '请输入有效的主机名或 IPv4 地址及端口。')}
      </Text>}
      <View style={styles.actions}>
        <ComputerButton label={t('检查地址')} onPress={() => setChecked(validAddress(address))} stretch />
        <ComputerButton label={t('保存并选用')} disabled stretch />
      </View>
    </View>}

    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.heading}>{t('已配置电脑')}</Text>
      <Text style={styles.status}>{t('0 台')}</Text>
    </View>
    <Text style={styles.empty}>{t('尚未配置电脑')}</Text>
  </View>;
}

const styles = StyleSheet.create({
  network: { marginBottom: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 24 },
  heading: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: '#28483c' },
  status: { flexShrink: 1, fontSize: 12, color: '#536b60', textAlign: 'right', fontVariant: ['tabular-nums'] },
  ip: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  refresh: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  refreshIcon: { fontSize: 19, color: '#42645d' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  button: { minHeight: 44, borderWidth: 1, borderColor: '#d1e2d9', borderRadius: 9, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 7 },
  stretch: { flex: 1 },
  compact: { paddingHorizontal: 12 },
  disabled: { backgroundColor: '#eaf0ed', borderColor: '#e0e9e4' },
  pressed: { backgroundColor: '#e7f1ed' },
  buttonText: { fontSize: 13, fontWeight: '600', color: '#255b4c', textAlign: 'center' },
  disabledText: { color: '#65786e' },
  note: { fontSize: 12, lineHeight: 17, color: '#536b60', marginTop: 7 },
  error: { color: '#a43d3d' },
  form: { marginBottom: 14, paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: '#e3eae6' },
  fields: { marginTop: 7, borderWidth: 1, borderColor: '#d6e1dc', borderRadius: 10, overflow: 'hidden' },
  field: { flexDirection: 'row', minHeight: 48, alignItems: 'center', gap: 6, paddingHorizontal: 10 },
  divider: { borderTopWidth: 1, borderTopColor: '#e5ebe8' },
  label: { width: 72, flexShrink: 0, fontSize: 13, color: '#486056' },
  input: { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 4, fontSize: 14, color: '#243931' },
  empty: { marginTop: 5, borderTopWidth: 1, borderTopColor: '#e7ece9', paddingVertical: 13,
    fontSize: 13, lineHeight: 19, color: '#536b60' },
});
