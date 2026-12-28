import React from 'react';
import { Animated, Image, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useWebPointer } from './webPointer';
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

const headerArt = {
  phone: require('../assets/cloudsea/top-mobile.png'),
  computer: require('../assets/cloudsea/top-screen.png'),
  split: require('../assets/cloudsea/top-split.png'),
  voice: require('../assets/cloudsea/top-voiceview.png'),
  settings: require('../assets/cloudsea/top-gear.png'),
  selection: require('../assets/cloudsea/top-selection.png'),
};

type ToolbarProps = {
  localSelected: boolean;
  receiverSelected: boolean;
  reading: boolean;
  onReading: () => void;
  onLocal: () => void;
  onComputer: () => void;
  onToggleDevices: () => void;
  devicesExpanded: boolean;
  checking: boolean;
  targetLocked: boolean;
  ready: boolean;
  computerOpen: boolean;
  recoveryLabel?: string;
  t: Translate;
  language: string;
  full: boolean;
  busy: boolean;
  menuOpen: boolean;
  canToggleDevices: boolean;
  settingsOpen: boolean;
  settingsHint?: string;
  settingsButtonRef: React.Ref<React.ComponentRef<typeof View>>;
  moreButtonRef: React.Ref<React.ComponentRef<typeof View>>;
  railToggleRef?: React.Ref<React.ComponentRef<typeof View>>;
  devicesButtonRef: React.Ref<React.ComponentRef<typeof View>>;
  onSettings: () => void;
  onRevoke?: () => void;
  onFull: (readInstead?:boolean) => void;
  onMore: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
  pointing?: boolean;
  testDraft?: boolean;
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
    style={[styles.button, disabled && styles.disabled]}>
    {({ pressed }) => <View pointerEvents="none" style={[styles.iconSlot, styles.utility, (pressed || selected || (controls ? !expanded : expanded)) && styles.active]}>
      <Image accessible={false} source={icons[icon]} style={[styles.icon, compactIcon && styles.compactIcon, selected && styles.selectedIcon]} />
    </View>}
  </Pressable>;
}

export function DraftToolbar({ t, language, full, busy, menuOpen, localSelected, receiverSelected, canToggleDevices, reading, onReading, onLocal, onComputer, checking, targetLocked, ready, computerOpen, recoveryLabel, onToggleDevices, devicesExpanded, settingsOpen, settingsHint, settingsButtonRef, moreButtonRef, devicesButtonRef, railToggleRef, onSettings, onRevoke, onFull, onMore, onLayout, pointing, testDraft, receiverName, receiverMode, choosingInput, inputStatus, trialStatus, segmentsButtonRef, onSegments }: ToolbarProps) {
  const {width,height}=useWindowDimensions();
  const computerChosen=receiverSelected&&ready;
  const status=checking?t('正在检查电脑连接…'):receiverMode==='offline'?t('电脑离线'):receiverSelected&&!ready?t('电脑待检查'):'';
  // The selected device already has an icon and a spoken name. Keep only
  // actionable status in the visible second row, independent of draft ID.
  const details=!!(pointing||choosingInput||inputStatus||trialStatus||receiverMode==='offline'||(receiverSelected&&!ready));
  const quiet=busy&&!onRevoke&&!details;
  const inset=Math.min(width*.04,Math.max(4,(width-236)/2));
  const top=height<720?5:Math.min(18,Math.max(6,height*.018));
  const title = receiverName || t(pointing ? '指向选机' : choosingInput || inputStatus || receiverMode ? '语链' : '本地文稿');
  const inputMode = receiverMode === 'offline' ? t('电脑离线') : pointing ? t(receiverName ? '指向选机' : '请对准电脑')
    : choosingInput ? t('选择输入方式') : inputStatus ? t(inputStatus) : undefined;
  const subtitle = [trialStatus,inputMode||status].filter(Boolean).join(' · ');
  busy=busy||checking;
  // Only gestures starting on the grip can reveal the draft. The split
  // separator and recording surface keep their own responders.
  const origin=React.useRef<{x:number;y:number}|null>(null);
  const gripRef=useWebPointer({
    start(x,y){if(busy)return false;origin.current={x,y};return true},
    cancel(){origin.current=null},move(){},
    release(x,y){
      const start=origin.current;origin.current=null;
      if(!start||busy)return;
      const dx=Math.abs(x-start.x),dy=y-start.y;
      if(Math.hypot(dx,dy)<6)onFull();
      else if(dy>=height*.08&&dy>dx)onFull(y>=height*.76);
    },
    activate(){if(!busy)onFull()},
  },'ns-resize');
  const grip=<View pointerEvents="none" style={styles.grip}/>;
  const layout=Platform.OS==='web'
    ?<View testID="cloud-layout" ref={gripRef} accessibilityRole="button" accessibilityLanguage={language}
       accessibilityLabel={t('显示文稿')} aria-disabled={busy} tabIndex={busy?-1:0} style={styles.button}>{grip}</View>
    :<View testID="cloud-layout" accessible accessibilityRole="button" accessibilityLanguage={language}
       accessibilityLabel={t('显示文稿')} accessibilityState={{disabled:busy}} style={styles.button}
       accessibilityActions={[{name:'activate'}]} onAccessibilityAction={()=>{if(!busy)onFull()}}
       onAccessibilityTap={Platform.OS==='ios'?()=>{if(!busy)onFull()}:undefined}
       onStartShouldSetResponder={()=>!busy}
       onResponderGrant={({nativeEvent:e})=>{origin.current=e.touches.length===1?{x:e.pageX,y:e.pageY}:null}}
       onResponderMove={({nativeEvent:e})=>{if(e.touches.length!==1)origin.current=null}}
       onResponderTerminate={()=>{origin.current=null}}
       onResponderRelease={({nativeEvent:e})=>{
        const start=origin.current;origin.current=null;
        if(!start||busy||e.touches.length||e.changedTouches.length!==1)return;
        const end=e.changedTouches[0],dx=Math.abs(end.pageX-start.x),dy=end.pageY-start.y;
        if(Math.hypot(dx,dy)<6)onFull();
        else if(dy>=height*.08&&dy>dx)onFull(end.pageY>=height*.76);
       }}>{grip}</View>;
  return <View testID="app-toolbar" onLayout={onLayout} pointerEvents={quiet?'none':'auto'}
    accessibilityElementsHidden={quiet} importantForAccessibility={quiet?'no-hide-descendants':'auto'} aria-hidden={quiet}
    style={[styles.header,{paddingHorizontal:inset,paddingTop:top},quiet&&styles.quiet]}>
    <View style={styles.row}>
      <View style={styles.actions}>
        <Pressable testID="cloud-settings" ref={settingsButtonRef} accessibilityRole="button" accessibilityLanguage={language}
          accessibilityHint={onRevoke?undefined:settingsHint} accessibilityLabel={t(onRevoke?'撤回识别服务授权':'打开设置')}
          accessibilityState={{disabled:busy&&!onRevoke,expanded:settingsOpen}} aria-expanded={settingsOpen} disabled={busy&&!onRevoke} onPress={onRevoke??onSettings}
          style={({pressed})=>[styles.glass,(pressed||settingsOpen)&&styles.active,busy&&!onRevoke&&styles.disabled]}>
          <Image accessible={false} style={[styles.symbol,{width:22,height:22}]} source={headerArt.settings}/>
        </Pressable>
        <Pressable testID="cloud-more" ref={moreButtonRef} accessibilityRole="button" accessibilityLanguage={language}
          accessibilityLabel={t('更多操作')} accessibilityState={{disabled:busy,expanded:menuOpen}}
          aria-expanded={menuOpen} disabled={busy} onPress={onMore}
          {...(Platform.OS==='web'?{onKeyDownCapture:ignoreRepeatedActivation}:{})}
          style={({pressed})=>[styles.glass,(pressed||menuOpen)&&styles.active,busy&&styles.disabled]}>
          <Image accessible={false} source={icons.more} style={styles.symbol}/>
        </Pressable>
      </View>
      <View style={styles.middle}>
          {reading?<Pressable testID="cloud-return" accessibilityRole="button" accessibilityLanguage={language}
            accessibilityLabel={t('返回语音')} disabled={busy} onPress={onReading}
            style={({pressed})=>[styles.glass,styles.textView,pressed&&styles.active]}>
            <Image accessible={false} style={[styles.symbol,styles.selectedIcon]} source={full?headerArt.voice:headerArt.split}/>
          </Pressable>:full?layout:null}
      </View>
      <View style={styles.destination}>
        <Pressable testID="cloud-local" accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('本地文稿')} accessibilityHint={testDraft?t('测试文稿'):undefined}
          accessibilityState={{selected:localSelected,disabled:busy||targetLocked||!canToggleDevices}} aria-pressed={localSelected}
          disabled={busy||targetLocked||!canToggleDevices} onPress={onLocal} style={({pressed})=>[styles.button,pressed&&styles.disabled]}>
          {localSelected&&<Image source={headerArt.selection} accessible={false} style={styles.selection}/>}
          <Image accessible={false} source={headerArt.phone} style={[styles.symbol,localSelected&&styles.chosen]}/>
        </Pressable>
        <Pressable testID="cloud-computer" ref={devicesButtonRef} accessibilityRole="button" accessibilityLanguage={language}
          accessibilityHint={recoveryLabel?[receiverName,status].filter(Boolean).join(' · ')||undefined:undefined}
          accessibilityLabel={recoveryLabel||[receiverName||t('选择或配对电脑'),status].filter(Boolean).join(' · ')}
          accessibilityState={{selected:computerChosen,expanded:computerOpen,busy:checking,disabled:busy||targetLocked||!canToggleDevices}}
          aria-expanded={computerOpen} aria-pressed={computerChosen} aria-busy={checking} disabled={busy||targetLocked||!canToggleDevices} onPress={onComputer}
          style={({pressed})=>[styles.button,pressed&&styles.disabled]}>
          {(computerOpen||checking)&&!computerChosen&&<View testID="cloud-pending" pointerEvents="none" style={styles.pending}/>}
          {computerChosen&&<Image source={headerArt.selection} accessible={false} style={styles.selection}/>}
          <Image accessible={false} source={headerArt.computer} style={[styles.symbol,computerChosen&&styles.chosen]}/>
          {(checking||receiverMode==='offline'||receiverSelected&&!ready)&&<View testID="cloud-dot" pointerEvents="none" style={[styles.offlineDot,(checking||receiverMode!=='offline')&&styles.waitingDot]}/>}
        </Pressable>
      </View>
    </View>
    <View testID={details?'cloud-alert-row':'cloud-spoken-only'} style={details?styles.statusLine:styles.spokenTitle}>
    <View style={styles.heading}>
      <Text accessibilityRole="header" accessibilityLanguage={language} accessibilityLabel={[title,testDraft&&t('测试文稿')].filter(Boolean).join(' · ')} numberOfLines={1} style={details&&receiverName?styles.title:styles.spokenTitle}>{details?receiverName:null}</Text>
      {details&&!!subtitle&&<Text accessibilityLanguage={language} numberOfLines={trialStatus?undefined:1} style={styles.mode}>{subtitle}</Text>}
      {!!trialStatus&&<Pressable ref={segmentsButtonRef} testID="trial-status" style={styles.segmentsTrigger} accessibilityRole="button" accessibilityLabel={t('语音段')+' · '+trialStatus} onPress={onSegments} disabled={busy}/>}
    </View>
    {details&&<View style={styles.railToggle}><ToolbarButton icon={devicesExpanded?'devices':'devicesCollapsed'} language={language}
      label={t(devicesExpanded?'收起右侧设备':'展开右侧设备')} expanded={devicesExpanded}
      controls="device-rail" buttonRef={railToggleRef} disabled={busy||targetLocked||!canToggleDevices} onPress={onToggleDevices}/></View>}
    </View>
  </View>;
}

type RailDevice = { id: string; name: string; onPress: () => void; selected?: boolean; disabled?: boolean };

export function DeviceRail({ t, language, expanded, dismissed = false, full, busy, workHeight, devices, localSelected, onLocal, buttonRef, onDevices }: {
  t: Translate;
  language: string;
  expanded: boolean;
  dismissed?: boolean;
  full: boolean;
  busy: boolean;
  workHeight: number;
  devices: readonly RailDevice[];
  localSelected: boolean;
  onLocal: () => void;
  buttonRef: React.Ref<React.ComponentRef<typeof View>>;
  onDevices: () => void;
}) {
  const { height, fontScale } = useWindowDimensions();
  const top = 8;
  const rowHeight = Math.max(46, Math.ceil(18 * fontScale) + 12);
  const listHeight = Math.min(rowHeight * (devices.length + 1), 264, Math.max(0, (workHeight || height - HEADER_HEIGHT) - top - 53));
  const { cards, manage, phase, scrollOffset, onScroll } = useDeviceRailMotion(expanded, devices.length + 1, rowHeight, listHeight);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const shown = !dismissed && (expanded || phase !== 'hidden');
  const interactive = shown && expanded && phase === 'open' && !busy;
  React.useLayoutEffect(() => {
    if (shown && scrollOffset.current > 0) scroll.current?.scrollTo({ y: scrollOffset.current, animated: false });
  }, [shown, scrollOffset]);

  const targets = [{ id: 'local', name: t('本地文稿'), onPress: onLocal, selected: localSelected, local: true, disabled: false },
    ...devices.map(device => ({ ...device, local: false }))];

  return <View nativeID="device-rail" testID="device-rail" pointerEvents={busy?'none':'box-none'} aria-hidden={!interactive}
    importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!interactive}
    style={[styles.rail, { top }, full && styles.voiceRail, busy && styles.quiet, !shown && styles.hidden]}>
    <ScrollView ref={scroll} testID="device-rail-scroll" style={[styles.railScroll, { height: listHeight }]}
      keyboardShouldPersistTaps="handled" scrollEnabled={expanded} scrollEventThrottle={16} removeClippedSubviews={false} overScrollMode="never" bounces={false}
      onScroll={event => { if (expanded) onScroll(Math.max(0, event.nativeEvent.contentOffset.y)); }}>
      {targets.map((device, index) => {
        const card = cards[index];
        const enabled = interactive && !device.disabled;
        return <Animated.View key={device.id} testID={device.local ? 'device-rail-motion-local' : 'device-rail-motion-receiver-' + device.id}
          style={[styles.railCard, { height: rowHeight, opacity: card.opacity, transform: [{ translateX: card.x }] }]}
          pointerEvents={interactive ? 'box-none' : 'none'}>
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
    <View style={styles.manageSlot} pointerEvents={interactive?'box-none':'auto'} collapsable={false}>
      <Animated.View testID="device-rail-motion-manage" pointerEvents={interactive ? 'box-none' : 'none'}
        style={{ opacity: manage.opacity, transform: [{ translateX: manage.x }] }}>
        <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLanguage={language} accessibilityLabel={t('添加或管理电脑')}
          disabled={!interactive} tabIndex={interactive ? 0 : -1} onPress={onDevices} style={[styles.button, busy && styles.disabled]}>
          {({ pressed }) => <View pointerEvents="none" style={[styles.iconSlot, styles.addIconSlot, pressed && styles.active]}>
            <Image accessible={false} source={icons.addDevice} style={styles.icon} />
          </View>}
        </Pressable>
      </Animated.View>
    </View>
  </View>;
}

export function DraftToolbarMenu({ t, language, toolbarHeight, firstItemRef, reading, onReading, onSend, onDevices, recovery, computerActions, onSettings }: {
  t: Translate;
  language: string;
  toolbarHeight: number;
  firstItemRef: React.Ref<React.ComponentRef<typeof View>>;
  reading: boolean;
  onReading?: () => void;
  onSend?: () => void;
  onDevices: () => void;
  recovery?: React.ReactNode;
  computerActions: { name: string; label: string; onPress?: () => void }[];
  onSettings: () => void;
}) {
  const rows = [
    { name: 'send', label: t('发送到电脑'), onPress: onSend },
    { name: 'devices', label: t('电脑连接'), onPress: onDevices },
    ...computerActions,
    { name: 'reading', label: t('纯文本'), onPress: onReading },
    { name: 'settings', label: t('设置'), onPress: onSettings },
  ];
  const firstEnabled = onSend ? 'send' : 'devices';
  return <ScrollView style={[styles.menu, { marginTop: (toolbarHeight || HEADER_HEIGHT) + 1 }]}
    contentContainerStyle={styles.menuContent} accessibilityViewIsModal>
    {recovery ? <View style={styles.recovery}>{recovery}</View> : rows.map(({ name, label, onPress }) => <React.Fragment key={name}>
      {name === 'settings' && <View aria-hidden style={styles.menuDivider} />}
      <Pressable ref={name === firstEnabled ? firstItemRef : undefined} accessibilityRole="button" accessibilityLanguage={language}
        {...(name==='reading'?{testID:'cloud-reading',accessibilityLabel:label,
          accessibilityState:{selected:reading,disabled:!onPress},'aria-pressed':reading}:{})}
        disabled={!onPress} tabIndex={onPress ? 0 : -1} onPress={onPress}
        {...(Platform.OS === 'web' ? { onKeyDownCapture: ignoreRepeatedActivation } : {})}
        style={({ pressed }) => [styles.menuItem, pressed && styles.menuActive]}>
        <Text style={[styles.menuText, !onPress && styles.menuDisabled]}>{label}{name==='reading'&&reading?'  ✓':''}</Text>
      </Pressable>
    </React.Fragment>)}
  </ScrollView>;
}

const HEADER_HEIGHT = 52;
const styles = StyleSheet.create({
  header: {minHeight:HEADER_HEIGHT, flexShrink:0},
  quiet: {opacity:0},
  row: {flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  destination: {width:92,height:46,flexDirection:'row',alignItems:'center',justifyContent:'center',
    borderRadius:28,borderWidth:1,borderColor:'#d6e5ff2b',backgroundColor:'#bbd0ff11'},
  selection: {width:40,height:40,position:'absolute',left:2,top:2},
  symbol: {width:21,height:21,tintColor:'#e1e9ff'},
  chosen: {tintColor:'#2e3054'},
  pending:{position:'absolute',width:39,height:39,borderRadius:20,borderWidth:1.5,borderColor:'#ffe0a9',backgroundColor:'#ffe0a91c'},
  waitingDot:{backgroundColor:'#ffbf55'},
  offlineDot:{position:'absolute',left:21,top:8,width:8,height:8,borderRadius:4,backgroundColor:'#db463c',borderWidth:1,borderColor:'#fff'},
  glass:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'#d6e5ff2b',backgroundColor:'#bbd0ff11'},
  grip:{width:40,height:4,borderRadius:2,backgroundColor:'#dce7ffbb'},
  middle:{flexDirection:'row',flex:1,alignItems:'center',justifyContent:'center'},
  actions:{flexDirection:'row',gap:4},
  utility:{borderWidth:0,backgroundColor:'transparent'},
  textView:{borderColor:'#ffdda780'},
  statusLine:{flexDirection:'row',alignItems:'center',paddingRight:44},
  railToggle:{position:'absolute',right:0,top:0},
  heading:{flex:1,minHeight:44,justifyContent:'center',paddingVertical:3},
  spokenTitle:{position:'absolute',width:1,height:1,overflow:'hidden',opacity:0},
  title: { fontSize:15, lineHeight:20, fontWeight:'700', color:'#fff' },
  mode: { fontSize:10, lineHeight:13, color:'#e2ebff' },
  segmentsTrigger: { position:'absolute', top:0, right:0, bottom:0, left:0, minHeight:44, borderRadius:5 },
  button: { width:44, height:44, flexShrink:0, alignItems:'center', justifyContent:'center' },
  iconSlot: { width:38, height:38, alignItems:'center', justifyContent:'center', borderRadius:19, borderWidth:1, borderColor:'#d6e5ff38',backgroundColor:'#c9dfff0f' },
  icon: { width:20, height:20, tintColor:'#edf2ff' },
  settingsGlyph: { fontSize: 23, lineHeight: 25, color: '#fff' },
  compactIcon: { width:19, height:19, tintColor:'#e1e9ff' },
  selectedIcon: { tintColor:'#ffdda7' },
  active: { backgroundColor:'#ffffff28' },
  disabled: { opacity:.35 },
  hidden: { display:'none' },
  rail: { position:'absolute', right:0, zIndex:3, maxWidth:'44%' },
  // Keep the central hold target clear even in a short landscape viewport.
  voiceRail: { maxWidth:'36%' },
  railScroll: { flexGrow:0, flexShrink:0, maxWidth:144 },
  railCard: { alignSelf:'flex-end', maxWidth:'100%', paddingLeft:3, paddingRight:12, paddingBottom:2 },
  target: { flex:1, flexDirection:'row', alignItems:'center', gap:6, paddingHorizontal:8, borderRadius:7,
    borderWidth:1, borderColor:'#d8e6e1', backgroundColor:'#f4f8f6' },
  selectedTarget: { borderColor:'#8bc3b8', borderLeftWidth:3, borderLeftColor:'#087c71', backgroundColor:'#cfe9e2' },
  manageSlot: { flexShrink:0, alignItems:'flex-end', paddingRight:12 },
  targetLabel: { fontSize:12, fontWeight:'600', color:'#115950', flexShrink:1 },
  targetIcon: { width:12, height:12 },
  addIconSlot: { height:38, borderWidth:1, borderColor:'#d8e6e1', backgroundColor:'#182d58' },
  menu: { alignSelf:'flex-start', marginLeft:8, minWidth:160, maxWidth:'90%', flexGrow:0, flexShrink:1, marginBottom:8, borderRadius:9, borderWidth:1, borderColor:'#dce4e1', backgroundColor:'#fff', elevation:6, boxShadow:'0px 5px 18px #19352b18' },
  recovery: { paddingHorizontal:8, width:264, maxWidth:'100%' },
  menuContent: { paddingHorizontal:4, paddingVertical:2 },
  menuItem: { minHeight:44, justifyContent:'center', borderRadius:5, paddingHorizontal:10, paddingVertical:4 },
  menuDivider: { height:1, marginHorizontal:10, marginVertical:1, backgroundColor:'#e5ebe8' },
  menuActive: { backgroundColor:'#f0f6f3' },
  menuText: { fontSize:14, color:'#243931' },
  menuDisabled: { color:'#76847e' },
});
