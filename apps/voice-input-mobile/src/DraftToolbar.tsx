import React from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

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
type ToolbarProps = {
  t: Translate;
  language: string;
  full: boolean;
  editing: boolean;
  busy: boolean;
  menuOpen: boolean;
  devicesExpanded: boolean;
  canEdit: boolean;
  canCopy: boolean;
  moreButtonRef: React.Ref<React.ComponentRef<typeof View>>;
  onEdit: () => void;
  onCopy: () => void;
  onFull: () => void;
  onMore: () => void;
  onToggleDevices: () => void;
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
    style={[styles.button, disabled && styles.disabled]}>
    {({ pressed }) => <View pointerEvents="none" style={[styles.iconSlot, (pressed || selected || (controls ? !expanded : expanded)) && styles.active]}>
      <Image accessible={false} source={icons[icon]} style={[styles.icon, compactIcon && styles.compactIcon, selected && styles.selectedIcon]} />
    </View>}
  </Pressable>;
}

export function DraftToolbar({ t, language, full, editing, busy, menuOpen, devicesExpanded, canEdit, canCopy, moreButtonRef, onEdit, onCopy, onFull, onMore, onToggleDevices, trialStatus, segmentsButtonRef, onSegments }: ToolbarProps) {
  return <View testID="app-toolbar" style={styles.header}>
    <View style={styles.heading}>
      <Text accessibilityRole="header" accessibilityLanguage={language} style={styles.title}>{t('本地文稿')}</Text>
      <Text accessibilityLanguage={language} style={styles.mode}>{trialStatus||t('本地写入')}</Text>
      {trialStatus&&<Pressable ref={segmentsButtonRef} testID="trial-status" style={styles.segmentsTrigger} accessibilityRole="button" accessibilityLabel={t('语音段')+' · '+trialStatus} onPress={onSegments} disabled={busy}/>}
    </View>
    {!full && <>
      <ToolbarButton icon={editing ? 'save' : 'edit'} language={language} label={t(editing ? '保存文稿' : '编辑文稿')}
        selected={editing} disabled={busy || !canEdit} onPress={onEdit} />
      <ToolbarButton icon="copy" language={language} label={t('复制全文')} disabled={busy || !canCopy} onPress={onCopy} />
    </>}
    <ToolbarButton icon={full ? 'split' : 'expand'} language={language} label={t(full ? '显示文稿' : '全屏语音')}
      selected={full} disabled={busy} onPress={onFull} />
    <ToolbarButton buttonRef={moreButtonRef} icon="more" language={language} label={t('更多操作')} expanded={menuOpen} disabled={busy} onPress={onMore} />
    <ToolbarButton icon={devicesExpanded ? 'devices' : 'devicesCollapsed'} language={language}
      label={t(devicesExpanded ? '收起右侧设备' : '展开右侧设备')} expanded={devicesExpanded}
      controls="device-rail" disabled={busy} onPress={onToggleDevices} />
  </View>;
}

export function DeviceRail({ t, language, expanded, full, busy, buttonRef, onDevices, onWidth }: {
  t: Translate;
  language: string;
  expanded: boolean;
  full: boolean;
  busy: boolean;
  buttonRef: React.Ref<React.ComponentRef<typeof View>>;
  onWidth: (width: number) => void;
  onDevices: () => void;
}) {
  return <View nativeID="device-rail" testID="device-rail" pointerEvents="box-none" onLayout={e => {
    if (expanded) onWidth(e.nativeEvent.layout.width);
  }}
    style={[styles.rail, full && styles.railFull, !expanded && styles.hidden]}>
    {expanded && <>
      <View style={styles.localTarget} pointerEvents="none" accessible accessibilityLanguage={language} accessibilityLabel={t('本地文稿')} accessibilityState={{ selected:true }}>
        <Image accessible={false} source={require('../assets/toolbar/local-draft.png')} style={styles.localIcon} />
        <Text style={styles.localLabel}>{t('本地文稿')}</Text>
      </View>
      <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('添加或管理电脑')} disabled={busy} onPress={onDevices}
        style={[styles.button, styles.addButton, busy && styles.disabled]}>
        {({ pressed }) => <View pointerEvents="none" style={[styles.iconSlot, styles.addIconSlot, pressed && styles.active]}>
          <Image accessible={false} source={icons.addDevice} style={styles.icon} />
        </View>}
      </Pressable>
    </>}
  </View>;
}

export function DraftToolbarMenu({ t, language, canManage, canClear, canRecord, selectedFormat, frameStyle, firstItemRef, onRecord, onFormat, onDevices, onClear, onSettings, onClose, onSegments }: {
  t: Translate;
  language: string;
  canManage: boolean;
  canClear: boolean;
  canRecord: boolean;
  selectedFormat?: string;
  frameStyle?: ViewStyle;
  firstItemRef: React.Ref<React.ComponentRef<typeof View>>;
  onRecord: () => void;
  onFormat: () => void;
  onDevices: () => void;
  onClear: () => void;
  onSettings: () => void;
  onClose: () => void;
  onSegments?: () => void;
}) {
  return <View style={styles.menuOverlay}>
    {Platform.OS === 'web' ? (
      <View aria-hidden onStartShouldSetResponder={() => true} onResponderRelease={onClose}
        style={StyleSheet.absoluteFill} />
    ) : (
      <Pressable accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('关闭')}
        onPress={onClose} style={StyleSheet.absoluteFill} />
    )}
    <SafeAreaView pointerEvents="box-none" style={[styles.menuArea, frameStyle]} edges={['top','left','right']}>
      <View style={styles.menu}>
        {canRecord && <>
          <Pressable ref={firstItemRef} accessibilityRole="button" accessibilityLanguage={language} onPress={onRecord}
            style={({ pressed }) => [styles.menuItem, pressed && styles.active]}>
            <Text style={styles.menuText}>{t('点击录音')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('下一段格式')} accessibilityHint={selectedFormat} onPress={onFormat}
            style={({ pressed }) => [styles.menuItem, pressed && styles.active]}>
            <Text style={styles.menuText}>{t('下一段格式')}</Text>
            {selectedFormat && <Text style={styles.menuHint}>{selectedFormat}</Text>}
          </Pressable>
        </>}
        <Pressable ref={canRecord ? undefined : firstItemRef} accessibilityRole="button" accessibilityLanguage={language} onPress={onDevices}
          style={({ pressed }) => [styles.menuItem, pressed && styles.active]}>
          <Text style={styles.menuText}>{t('电脑连接')}</Text>
        </Pressable>
        {onSegments&&<Pressable accessibilityRole="button" accessibilityLanguage={language} onPress={onSegments}
          style={({pressed})=>[styles.menuItem,pressed&&styles.active]}><Text style={styles.menuText}>{t('语音段')}</Text></Pressable>}
        <Pressable accessibilityRole="button" accessibilityLanguage={language} disabled={!canManage||!canClear} onPress={onClear}
          style={({ pressed }) => [styles.menuItem, pressed && styles.active, (!canManage||!canClear) && styles.disabled]}>
          <Text style={styles.clear}>{t('清空文稿')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLanguage={language} disabled={!canManage} onPress={onSettings}
          style={({ pressed }) => [styles.menuItem, pressed && styles.active, !canManage && styles.disabled]}>
          <Text style={styles.menuText}>{t('设置')}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  </View>;
}

const HEADER_HEIGHT = 52;
const styles = StyleSheet.create({
  header: { minHeight:HEADER_HEIGHT, flexShrink:0, paddingLeft:9, paddingRight:5, flexDirection:'row', alignItems:'center', backgroundColor:'#fff', borderBottomWidth:1, borderBottomColor:'#e5e8ea' },
  heading: { flex:1, minWidth:0, paddingVertical:4, justifyContent:'center' },
  title: { fontSize:15, lineHeight:20, fontWeight:'700', color:'#283a34' },
  mode: { fontSize:10, lineHeight:13, color:'#647970', marginTop:2 },
  segmentsTrigger: { position:'absolute', top:0, right:0, bottom:0, left:0, minHeight:44, borderRadius:5 },
  button: { width:44, height:44, flexShrink:0, alignItems:'center', justifyContent:'center' },
  iconSlot: { width:36, height:38, alignItems:'center', justifyContent:'center', borderRadius:7 },
  icon: { width:20, height:20 },
  compactIcon: { width:19, height:19 },
  selectedIcon: { tintColor:'#087c71' },
  active: { backgroundColor:'#e7f1ed' },
  disabled: { opacity:.35 },
  hidden: { display:'none' },
  rail: { position:'absolute', top:8, right:12, zIndex:3, alignItems:'flex-end', maxWidth:'44%' },
  railFull: { top:52 },
  localTarget: { flexDirection:'row', alignItems:'center', gap:6, minWidth:104, maxWidth:'100%', minHeight:36, paddingHorizontal:8, borderRadius:7,
    borderWidth:1, borderColor:'#8bc3b8', borderLeftWidth:3, borderLeftColor:'#087c71', backgroundColor:'#cfe9e2' },
  localLabel: { fontSize:12, fontWeight:'600', color:'#115950', flexShrink:1 },
  localIcon: { width:12, height:12 },
  addButton: { marginRight:-4 },
  addIconSlot: { height:36, borderWidth:1, borderColor:'#d8e6e1', backgroundColor:'#f4f8f6' },
  menuOverlay: { flex:1 },
  menuArea: { flex:1, alignItems:'flex-end' },
  menu: { marginTop:HEADER_HEIGHT+1, marginRight:8, width:176, padding:4, borderRadius:9, borderWidth:1, borderColor:'#dce4e1', backgroundColor:'#fff', elevation:6, boxShadow:'0px 5px 18px #19352b18' },
  menuItem: { minHeight:44, justifyContent:'center', borderRadius:5, paddingHorizontal:10 },
  menuText: { fontSize:14, color:'#243931' },
  menuHint: { fontSize:12, color:'#48685d' },
  clear: { fontSize:14, color:'#a03832' },
});
