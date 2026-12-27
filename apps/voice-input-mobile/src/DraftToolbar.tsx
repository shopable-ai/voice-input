import React from 'react';
import { Animated, Image, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useDeviceRailMotion } from './useDeviceRailMotion';

const icons = {
  edit: require('../assets/toolbar/edit.png'),
  save: require('../assets/toolbar/save.png'),
  copy: require('../assets/toolbar/copy.png'),
  expand: require('../assets/toolbar/expand.png'),
  split: require('../assets/toolbar/split.png'),
  more: require('../assets/toolbar/more.png'),
  devices: require('../assets/toolbar/devices.png'),
  devicesCollapsed: require('../assets/toolbar/devices-collapsed.png'),
  addDevice: require('../assets/toolbar/add-device.png'),
};

type Translate = (key: string) => string;
function ignoreRepeatedActivation(input: unknown) {
  const event = input as React.KeyboardEvent;
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    event.stopPropagation();
  }
}

type ToolbarProps = {
  t: Translate;
  language: string;
  full: boolean;
  editing: boolean;
  busy: boolean;
  menuOpen: boolean;
  devicesExpanded: boolean;
  canToggleDevices: boolean;
  canEdit: boolean;
  canCopy: boolean;
  settingsOpen: boolean;
  settingsButtonRef: React.Ref<React.ComponentRef<typeof View>>;
  editButtonRef: React.Ref<React.ComponentRef<typeof View>>;
  moreButtonRef: React.Ref<React.ComponentRef<typeof View>>;
  devicesButtonRef: React.Ref<React.ComponentRef<typeof View>>;
  onSettings: () => void;
  onRevoke?: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onFull: () => void;
  onMore: () => void;
  onToggleDevices: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
  pointing?: boolean;
  receiverName?: string;
  receiverMode?: 'offline' | 'panel' | 'focused';
  choosingInput?: boolean;
  inputStatus?: string;
  trialStatus?: string;
  segmentsButtonRef?: React.Ref<React.ComponentRef<typeof View>>;
  onSegments?: () => void;
};

function ToolbarButton({ icon, label, language, onPress, disabled=false, expanded, selected, controls, buttonRef }: {
  icon: keyof typeof icons;
  label: string;
  language: string;
  onPress: () => void;
  disabled?: boolean;
  expanded?: boolean;
  selected?: boolean;
  controls?: string;
  buttonRef?: React.Ref<React.ComponentRef<typeof View>>;
}) {
  const compactIcon = icon === 'expand' || icon === 'split';
  return <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={label} disabled={disabled}
    accessibilityState={{ disabled, expanded }} aria-expanded={expanded} aria-pressed={selected} aria-controls={controls} onPress={onPress}
    {...(Platform.OS === 'web' && icon === 'more' ? { onKeyDownCapture: ignoreRepeatedActivation } : {})}
    style={[styles.button, disabled && styles.disabled]}>
    {({ pressed }) => <View pointerEvents="none" style={[styles.iconSlot, (pressed || selected || (controls ? !expanded : expanded)) && styles.active]}>
      <Image accessible={false} source={icons[icon]} style={[styles.icon, compactIcon && styles.compactIcon, selected && styles.selectedIcon]} />
    </View>}
  </Pressable>;
}

export function DraftToolbar({ t, language, full, editing, busy, menuOpen, devicesExpanded, canToggleDevices, canEdit, canCopy, settingsOpen, settingsButtonRef, editButtonRef, moreButtonRef, devicesButtonRef, onSettings, onRevoke, onEdit, onCopy, onFull, onMore, onToggleDevices, onLayout, pointing, receiverName, receiverMode, choosingInput, inputStatus, trialStatus, segmentsButtonRef, onSegments }: ToolbarProps) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = width - 18 - (full ? 4 : 6) * 44 < 66 * fontScale;
  const inputMode = pointing ? receiverName ? receiverName+' · '+(receiverMode==='panel'?'面板文稿':'光标') : '请对准电脑' : choosingInput ? t('选择输入方式')
    : receiverMode === 'offline' && receiverName ? receiverName
    : inputStatus ? t(inputStatus) : receiverName ? t('输入到 {computer}').replace('{computer}', () => receiverName) : t('本地写入');
  const title = t(pointing ? '指向选机' : choosingInput ? '语链' : receiverMode === 'offline' ? '电脑离线'
    : receiverMode === 'panel' ? '面板文稿' : inputStatus || receiverMode === 'focused' ? '电脑直写' : '本地文稿');
  return <View testID="app-toolbar" onLayout={onLayout} style={[styles.header, stacked && styles.headerStacked]}>
    <View style={[styles.identity, stacked && styles.identityStacked]}>
    <Pressable ref={settingsButtonRef} accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t(onRevoke?'撤回识别服务授权':'打开设置')}
      accessibilityState={{ disabled: busy&&!onRevoke, expanded: settingsOpen }} aria-expanded={settingsOpen} disabled={busy&&!onRevoke} onPress={onRevoke??onSettings}
      style={[styles.button, busy && styles.disabled]}>
      {({ pressed }) => <View pointerEvents="none" style={[styles.iconSlot, (pressed || settingsOpen) && styles.active]}>
        <Text accessible={false} allowFontScaling={false} style={styles.settingsGlyph}>⚙︎</Text>
      </View>}
    </Pressable>
    <View style={styles.heading}>
      <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.title}>{title}</Text>
      <Text accessibilityLanguage={language} numberOfLines={trialStatus ? undefined : 1} style={styles.mode}>{trialStatus || inputMode}</Text>
      {trialStatus&&<Pressable ref={segmentsButtonRef} testID="trial-status" style={styles.segmentsTrigger} accessibilityRole="button" accessibilityLabel={t('语音段')+' · '+trialStatus} onPress={onSegments} disabled={busy}/>}
    </View>
    </View>
    <View style={styles.actions}>
    {!full && <>
      <ToolbarButton buttonRef={editButtonRef} icon={editing ? 'save' : 'edit'} language={language} label={t(editing ? '保存文稿' : '编辑文稿')}
        selected={editing} disabled={busy || !canEdit} onPress={onEdit} />
      <ToolbarButton icon="copy" language={language} label={t('复制全文')} disabled={busy || !canCopy} onPress={onCopy} />
    </>}
    <ToolbarButton icon={full ? 'split' : 'expand'} language={language} label={t(full ? '显示文稿' : '全屏语音')}
      selected={full} disabled={busy} onPress={onFull} />
    <ToolbarButton buttonRef={moreButtonRef} icon="more" language={language} label={t('更多操作')} expanded={menuOpen} disabled={busy} onPress={onMore} />
    <ToolbarButton buttonRef={devicesButtonRef} icon={devicesExpanded ? 'devices' : 'devicesCollapsed'} language={language}
      label={t(devicesExpanded ? '收起右侧设备' : '展开右侧设备')} expanded={devicesExpanded}
      controls="device-rail" disabled={busy || !canToggleDevices} onPress={onToggleDevices} />
    </View>
  </View>;
}

type RailDevice = { id: string; name: string; onPress: () => void; selected?: boolean; disabled?: boolean };

export function DeviceRail({ t, language, expanded, full, busy, workHeight, minTop = 0, devices, localSelected, onLocal, buttonRef, onDevices, onLayout }: {
  t: Translate;
  language: string;
  expanded: boolean;
  full: boolean;
  busy: boolean;
  workHeight: number;
  minTop?: number;
  devices: readonly RailDevice[];
  localSelected: boolean;
  onLocal: () => void;
  buttonRef: React.Ref<React.ComponentRef<typeof View>>;
  onDevices: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const { height, fontScale } = useWindowDimensions();
  const top = full ? Math.max(52, minTop) : 8;
  const rowHeight = Math.max(46, Math.ceil(18 * fontScale) + 12);
  const listHeight = Math.min(rowHeight * (devices.length + 1), 264, Math.max(0, (workHeight || height - HEADER_HEIGHT) - top - 53));
  const { cards, manage, phase, scrollOffset, onScroll } = useDeviceRailMotion(expanded, devices.length + 1, rowHeight, listHeight);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const shown = expanded || phase !== 'hidden';
  const interactive = expanded && phase === 'open';
  const canPress = interactive && !busy;
  React.useLayoutEffect(() => {
    if (shown && scrollOffset.current > 0) scroll.current?.scrollTo({ y: scrollOffset.current, animated: false });
  }, [shown, scrollOffset]);

  const targets = [{ id: 'local', name: t('本地文稿'), onPress: onLocal, selected: localSelected, local: true, disabled: false },
    ...devices.map(device => ({ ...device, local: false }))];

  return <View nativeID="device-rail" testID="device-rail" pointerEvents="box-none" aria-hidden={!interactive} onLayout={onLayout}
    importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!interactive}
    style={[styles.rail, { top }, !shown && styles.hidden]}>
    <ScrollView ref={scroll} testID="device-rail-scroll" style={[styles.railScroll, { height: listHeight }]}
      scrollEnabled={expanded} scrollEventThrottle={16} removeClippedSubviews={false} overScrollMode="never" bounces={false}
      onScroll={event => { if (expanded) onScroll(Math.max(0, event.nativeEvent.contentOffset.y)); }}>
      {targets.map((device, index) => {
        const card = cards[index];
        const enabled = canPress && !device.disabled;
        return <Animated.View key={device.id} testID={device.local ? 'device-rail-motion-local' : 'device-rail-motion-receiver-' + device.id}
          style={[styles.railCard, { height: rowHeight, opacity: card.opacity, transform: [{ translateX: card.x }] }]}
          pointerEvents={canPress ? 'box-none' : 'none'}>
          <Pressable accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={device.name}
            accessibilityState={{ disabled: !enabled, selected: !!device.selected }} aria-pressed={!!device.selected}
            disabled={!enabled} tabIndex={enabled ? 0 : -1} onPress={device.onPress}
            style={({ pressed }) => [styles.target, pressed && styles.active, device.selected && styles.selectedTarget, (busy || device.disabled) && styles.disabled]}>
            <Image accessible={false} source={device.local ? require('../assets/toolbar/local-draft.png') : icons.devices} style={styles.targetIcon} />
            <Text numberOfLines={1} style={styles.targetLabel}>{device.name}</Text>
          </Pressable>
        </Animated.View>;
      })}
    </ScrollView>
    <View style={styles.manageSlot} collapsable={false}>
      <Animated.View testID="device-rail-motion-manage" pointerEvents={canPress ? 'box-none' : 'none'}
        style={{ opacity: manage.opacity, transform: [{ translateX: manage.x }] }}>
        <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('添加或管理电脑')}
          disabled={!canPress} tabIndex={canPress ? 0 : -1} onPress={onDevices} style={[styles.button, busy && styles.disabled]}>
          {({ pressed }) => <View pointerEvents="none" style={[styles.iconSlot, styles.addIconSlot, pressed && styles.active]}>
            <Image accessible={false} source={icons.addDevice} style={styles.icon} />
          </View>}
        </Pressable>
      </Animated.View>
    </View>
  </View>;
}

export function DraftToolbarMenu({ t, language, toolbarHeight, firstItemRef, onSend, onDevices, recovery, computerActions, onSettings }: {
  t: Translate;
  language: string;
  toolbarHeight: number;
  firstItemRef: React.Ref<React.ComponentRef<typeof View>>;
  onSend?: () => void;
  onDevices: () => void;
  recovery?: React.ReactNode;
  computerActions: { name: string; label: string; onPress: () => void }[];
  onSettings: () => void;
}) {
  const rows = [
    { name: 'send', label: t('发送到电脑'), onPress: onSend },
    { name: 'devices', label: t('电脑连接'), onPress: onDevices },
    ...computerActions,
    { name: 'settings', label: t('设置'), onPress: onSettings },
  ];
  const firstEnabled = onSend ? 'send' : 'devices';
  return <ScrollView style={[styles.menu, { marginTop: (toolbarHeight || HEADER_HEIGHT) + 1 }]}
    contentContainerStyle={styles.menuContent} accessibilityViewIsModal>
    {recovery ? <View style={styles.recovery}>{recovery}</View> : rows.map(({ name, label, onPress }) => <React.Fragment key={name}>
      {name === 'settings' && <View aria-hidden style={styles.menuDivider} />}
      <Pressable ref={name === firstEnabled ? firstItemRef : undefined} accessibilityRole="button" accessibilityLanguage={language}
        disabled={!onPress} tabIndex={onPress ? 0 : -1} onPress={onPress}
        {...(Platform.OS === 'web' ? { onKeyDownCapture: ignoreRepeatedActivation } : {})}
        style={({ pressed }) => [styles.menuItem, pressed && styles.menuActive]}>
        <Text style={[styles.menuText, !onPress && styles.menuDisabled]}>{label}</Text>
      </Pressable>
    </React.Fragment>)}
  </ScrollView>;
}

const HEADER_HEIGHT = 52;
const styles = StyleSheet.create({
  header: { minHeight:HEADER_HEIGHT, flexShrink:0, paddingHorizontal:9, flexDirection:'row', alignItems:'center', backgroundColor:'#fff', borderBottomWidth:1, borderBottomColor:'#e5e8ea' },
  headerStacked: { flexWrap:'wrap' },
  identity: { flex:1, minWidth:0, flexDirection:'row', alignItems:'center' },
  identityStacked: { flexBasis:'100%', flexGrow:0, flexShrink:0 },
  actions: { flexDirection:'row', flexShrink:0, marginLeft:'auto' },
  heading: { flex:1, minWidth:0, paddingVertical:4, justifyContent:'center' },
  title: { fontSize:15, lineHeight:20, fontWeight:'700', color:'#283a34' },
  mode: { fontSize:10, lineHeight:13, color:'#647970' },
  segmentsTrigger: { position:'absolute', top:0, right:0, bottom:0, left:0, minHeight:44, borderRadius:5 },
  button: { width:44, height:44, flexShrink:0, alignItems:'center', justifyContent:'center' },
  iconSlot: { width:36, height:38, alignItems:'center', justifyContent:'center', borderRadius:7 },
  icon: { width:20, height:20 },
  settingsGlyph: { fontSize: 23, lineHeight: 25, color: '#365b4d' },
  compactIcon: { width:19, height:19 },
  selectedIcon: { tintColor:'#087c71' },
  active: { backgroundColor:'#e7f1ed' },
  disabled: { opacity:.35 },
  hidden: { display:'none' },
  rail: { position:'absolute', right:0, zIndex:3, maxWidth:'44%' },
  railScroll: { flexGrow:0, flexShrink:0, maxWidth:144 },
  railCard: { alignSelf:'flex-end', maxWidth:'100%', paddingLeft:3, paddingRight:12, paddingBottom:2 },
  target: { flex:1, flexDirection:'row', alignItems:'center', gap:6, paddingHorizontal:8, borderRadius:7,
    borderWidth:1, borderColor:'#d8e6e1', backgroundColor:'#f4f8f6' },
  selectedTarget: { borderColor:'#8bc3b8', borderLeftWidth:3, borderLeftColor:'#087c71', backgroundColor:'#cfe9e2' },
  manageSlot: { flexShrink:0, alignItems:'flex-end', paddingRight:12 },
  targetLabel: { fontSize:12, fontWeight:'600', color:'#115950', flexShrink:1 },
  targetIcon: { width:12, height:12 },
  addIconSlot: { height:36, borderWidth:1, borderColor:'#d8e6e1', backgroundColor:'#f4f8f6' },
  menu: { marginRight:8, minWidth:160, maxWidth:'90%', flexGrow:0, flexShrink:1, marginBottom:8, borderRadius:9, borderWidth:1, borderColor:'#dce4e1', backgroundColor:'#fff', elevation:6, boxShadow:'0px 5px 18px #19352b18' },
  recovery: { paddingHorizontal:8, width:264, maxWidth:'100%' },
  menuContent: { paddingHorizontal:4, paddingVertical:2 },
  menuItem: { minHeight:44, justifyContent:'center', borderRadius:5, paddingHorizontal:10, paddingVertical:4 },
  menuDivider: { height:1, marginHorizontal:10, marginVertical:1, backgroundColor:'#e5ebe8' },
  menuActive: { backgroundColor:'#f0f6f3' },
  menuText: { fontSize:14, color:'#243931' },
  menuDisabled: { color:'#76847e' },
});
