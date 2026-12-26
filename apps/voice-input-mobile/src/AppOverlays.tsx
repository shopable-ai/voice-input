import React, { useEffect, useRef, useState } from 'react';
import {
  Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  useWindowDimensions, type LayoutChangeEvent, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scrollDrawerNavigation } from './overlayLayout';

type Presentation = 'sheet' | 'menu' | 'dialog' | 'drawer';

type OverlayProps = {
  presentation: Presentation;
  title: string;
  dismissLabel: string;
  frameStyle?: ViewStyle;
  avoidWebKeyboard?: boolean;
  visible: boolean;
  onClose: () => void;
  onDismiss: () => void;
  onShow: () => void;
  foreground?: React.ReactNode;
  children: React.ReactNode;
};

const web = Platform.OS === 'web';
const supportedOrientations = ['portrait', 'portrait-upside-down', 'landscape'] as const;

function wrapOverlayTab(input: unknown) {
  const event = input as React.KeyboardEvent<HTMLElement>;
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'))
    .filter(element => element.tabIndex >= 0 && !element.matches(':disabled, [aria-disabled="true"]') &&
      !element.closest('[hidden], [aria-hidden="true"], [inert]') && element.getClientRects().length > 0);
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (document.activeElement !== (event.shiftKey ? first : last)) return;
  event.preventDefault();
  (event.shiftKey ? last : first)?.focus();
}

export function AppOverlay({ presentation, title, dismissLabel, frameStyle, avoidWebKeyboard, visible, onClose, onDismiss, onShow, foreground, children }: OverlayProps) {
  const backdropPressed = useRef(false);
  const frameRef = useRef<React.ComponentRef<typeof View>>(null);
  const { height: windowHeight } = useWindowDimensions();
  const modalHeight = useRef(0);
  const lastKeyboardHide = useRef(-Infinity);
  const [keyboardFrame, setKeyboardFrame] = useState<ViewStyle>();
  const constrainToVisualViewport = avoidWebKeyboard || presentation === 'drawer';
  useEffect(() => { backdropPressed.current = false; }, [visible, presentation]);
  useEffect(() => {
    if (Platform.OS !== 'android' || !visible) return;
    lastKeyboardHide.current = -Infinity;
    const hide = Keyboard.addListener('keyboardDidHide', () => { lastKeyboardHide.current = performance.now(); });
    return () => hide.remove();
  }, [visible]);
  useEffect(() => {
    if (!web || !visible || !constrainToVisualViewport) return;
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setKeyboardFrame(viewport.scale === 1 && viewport.height < window.innerHeight - 1 ? {
      position: 'absolute', left: 0, right: 0, top: viewport.offsetTop, height: viewport.height,
    } : undefined);
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      setKeyboardFrame(undefined);
    };
  }, [visible, constrainToVisualViewport]);
  useEffect(() => {
    if (!keyboardFrame) return;
    const frame = frameRef.current as unknown as HTMLElement | null;
    if (!frame) return;
    const contents = frame.querySelector('[data-testid="sheet-content"]')?.firstElementChild;
    let update = 0;
    const revealInput = () => {
      cancelAnimationFrame(update);
      update = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active?.matches('input, textarea') && frame.contains(active)) {
          active.scrollIntoView({block: 'nearest', inline: 'nearest'});
        }
      });
    };
    const layout = typeof ResizeObserver === 'function' && contents ? new ResizeObserver(revealInput) : undefined;
    if (contents) layout?.observe(contents);
    frame.addEventListener('focusin', revealInput);
    revealInput();
    return () => {
      frame.removeEventListener('focusin', revealInput);
      layout?.disconnect();
      cancelAnimationFrame(update);
    };
  }, [keyboardFrame]);
  const positions = { sheet: styles.bottom, menu: styles.top, dialog: styles.center, drawer: styles.left };
  // The Web Modal keeps its focus trap for another render when visible turns
  // false. Unmount it with the closing content, before the next key event.
  if (web && !visible) return null;
  const Frame = web || presentation === 'menu' ? View : KeyboardAvoidingView;
  const scrimInAppFrame = web && presentation === 'drawer';
  function requestClose() {
    if (Platform.OS === 'android') {
      // Android may resize the dialog independently of the activity. Key-up
      // can also arrive just after the IME has handled the same Back press.
      const resized = modalHeight.current > 0 && windowHeight - modalHeight.current > 80;
      if (Keyboard.isVisible() || (resized && TextInput.State.currentlyFocusedInput())) {
        lastKeyboardHide.current = performance.now();
        Keyboard.dismiss();
        return;
      }
      if (performance.now() - lastKeyboardHide.current < 200) return;
    }
    onClose();
  }
  return <Modal visible={visible} transparent animationType="none" accessibilityLabel={title}
    supportedOrientations={supportedOrientations}
    onRequestClose={requestClose} onDismiss={Platform.OS === 'ios' ? onDismiss : undefined} onShow={onShow}>
    <Frame style={[styles.fill, presentation !== 'menu' && !scrimInAppFrame && styles.scrim, keyboardFrame]}
      {...(web ? { ref: frameRef } : {})}
      {...(!web && presentation !== 'menu' ? { behavior: 'padding' as const } : {})}>
      {web ? <div data-testid="sheet-backdrop" aria-hidden style={{ position: 'absolute', inset: 0 }}
        onPointerDown={event => { backdropPressed.current = event.isPrimary && event.button === 0; }}
        onPointerCancel={() => { backdropPressed.current = false; }}
        onClick={() => {
          // A touch can open the overlay on pointerup and deliver its click to the newly mounted backdrop.
          if (!backdropPressed.current) return;
          backdropPressed.current = false;
          onClose();
        }} />
        : <Pressable testID="sheet-backdrop" accessibilityRole={presentation === 'menu' ? 'button' : undefined}
          accessibilityLabel={presentation === 'menu' ? dismissLabel : undefined}
          accessible={presentation === 'menu'} importantForAccessibility={presentation === 'menu' ? 'auto' : 'no-hide-descendants'}
          accessibilityElementsHidden={presentation !== 'menu'} focusable={presentation === 'menu'}
          onPress={onClose} style={StyleSheet.absoluteFill} />}
      <SafeAreaView pointerEvents={foreground ? 'none' : 'box-none'} aria-hidden={foreground ? true : undefined}
        onLayout={Platform.OS === 'android' ? event => { modalHeight.current = event.nativeEvent.layout.height; } : undefined}
        accessibilityElementsHidden={!!foreground} importantForAccessibility={foreground ? 'no-hide-descendants' : 'auto'}
        {...(web && foreground ? { inert: true } : {})}
        style={[styles.fill, positions[presentation], frameStyle, scrimInAppFrame && styles.scrim,
        presentation === 'sheet' && styles.sheetFrame]}
        edges={presentation === 'sheet' ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']}>
        {children}
      </SafeAreaView>
      {foreground && <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <SafeAreaView pointerEvents="box-none" style={[styles.fill, styles.bottom, frameStyle, styles.foregroundScrim, styles.sheetFrame]}
          edges={['top', 'left', 'right']}>
          {foreground}
        </SafeAreaView>
      </View>}
    </Frame>
  </Modal>;
}

type PanelProps = {
  presentation: Exclude<Presentation, 'menu'>;
  title: string;
  language: string;
  closeLabel: string;
  closeText?: string;
  showHandle?: boolean;
  closeRef: React.Ref<React.ComponentRef<typeof View>>;
  contentRef: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  navigation?: React.ReactNode;
  scrollNavigation?: boolean;
  onContentSizeChange?: () => void;
  onClose: () => void;
  children: React.ReactNode;
};

export function OverlayPanel({ presentation, title, language, closeLabel, closeText, showHandle, closeRef, contentRef, navigation, scrollNavigation, onContentSizeChange, onClose, children }: PanelProps) {
  const sheet = presentation === 'sheet';
  const drawer = presentation === 'drawer';
  const { width, height, fontScale } = useWindowDimensions();
  const [drawerHeight, setDrawerHeight] = useState<number>();
  const scrollHeight = useRef(0);
  // Wrapped tabs can leave less than a single device card visible on small
  // screens. Scroll the tabs with the form while keeping its header fixed.
  const navigationInScroll = drawer && (scrollNavigation || scrollDrawerNavigation(width, drawerHeight ?? height, fontScale));

  function revealFocusedInput(event: LayoutChangeEvent) {
    const { height: visibleHeight } = event.nativeEvent.layout;
    const shrank = visibleHeight < scrollHeight.current;
    scrollHeight.current = visibleHeight;
    const scroll = contentRef.current;
    const inner = scroll?.getInnerViewRef();
    const input = TextInput.State.currentlyFocusedInput();
    if (!shrank || !scroll || !inner || !input) return;
    input.measureLayout(inner, (_x, y, _width, inputHeight) => {
      if (input === TextInput.State.currentlyFocusedInput()) {
        scroll.scrollTo({ y: Math.max(0, y + inputHeight - visibleHeight), animated: false });
      }
    }, () => {});
  }

  const contents = <>
    {showHandle && <View aria-hidden style={styles.handle} />}
    <View testID="overlay-panel-header" style={[styles.header, drawer && styles.drawerHeader]}>
      <Text accessibilityRole="header" accessibilityLanguage={language} style={[styles.title, drawer && styles.drawerTitle]}>{title}</Text>
      <Pressable ref={closeRef} accessibilityRole="button" accessibilityLanguage={language}
        accessibilityLabel={closeLabel} onPress={onClose} style={closeText ? styles.back : styles.close}>
        <Text style={closeText ? styles.backLabel : styles.closeGlyph}>{closeText ?? '×'}</Text>
      </Pressable>
    </View>
    {!navigationInScroll && navigation}
    <ScrollView key={presentation} ref={contentRef} testID="sheet-content" style={styles.scroll} contentContainerStyle={styles.content}
      onContentSizeChange={onContentSizeChange}
      onLayout={Platform.OS === 'android' ? revealFocusedInput : undefined}
      keyboardShouldPersistTaps="handled" automaticallyAdjustContentInsets={false}>
      {navigationInScroll && navigation}
      {children}
    </ScrollView>
  </>;

  const panel = <SafeAreaView testID={sheet ? 'floating-sheet' : drawer ? 'settings-drawer' : undefined} accessibilityViewIsModal
    {...(web ? { onKeyDownCapture: wrapOverlayTab } : {})}
    edges={sheet ? ['bottom'] : []}
    style={[styles.panel, drawer ? styles.drawer : [styles.surface, sheet ? styles.sheet : styles.dialog],
      sheet && height > 650 && styles.wideSheet]}>
    {drawer ? <View testID="settings-drawer-surface" style={[styles.surface, styles.drawerSurface]}>
      {contents}
    </View> : contents}
  </SafeAreaView>;
  if (!drawer) return panel;
  return <View pointerEvents="box-none" style={styles.drawerViewport}
    onLayout={({ nativeEvent: { layout } }) => setDrawerHeight(layout.height)}>
    {panel}
  </View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrim: { backgroundColor: '#0003' },
  foregroundScrim: { backgroundColor: '#172e2680' },
  top: { alignItems: 'flex-end' },
  left: { alignItems: 'flex-start' },
  bottom: { justifyContent: 'flex-end' },
  sheetFrame: { maxHeight: '100%', paddingTop: 16 },
  center: { justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  panel: { width: '100%', alignSelf: 'center', flexShrink: 1 },
  surface: { backgroundColor: '#fff', paddingHorizontal: 16 },
  sheet: { borderTopLeftRadius: 17, borderTopRightRadius: 17 },
  dialog: { maxWidth: 420, borderRadius: 16 },
  drawerViewport: { flex: 1, minHeight: 0, alignSelf: 'stretch' },
  drawer: { width: '80%', maxWidth: 400, height: '100%', alignSelf: 'flex-start', backgroundColor: '#edf3f0',
    borderRightWidth: 1, borderColor: '#d8e6e1' },
  drawerSurface: { flexShrink: 1, minHeight: 0, borderBottomWidth: 1, borderBottomColor: '#d8e6e1' },
  wideSheet: { maxWidth: 560 },
  handle: { width: 34, height: 4, borderRadius: 2, marginTop: 8, alignSelf: 'center', backgroundColor: '#ced9d3' },
  header: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1,
    borderBottomColor: '#dae2df', marginBottom: 8 },
  drawerHeader: { zIndex: 1, backgroundColor: '#fff', borderBottomColor: '#d8e6e1', marginBottom: 0 },
  title: { flex: 1, fontSize: 18, fontWeight: '700', color: '#253c37' },
  drawerTitle: { fontSize: 17, color: '#202b32' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  back: { maxWidth: '58%', minHeight: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  backLabel: { color: '#086b5e', fontSize: 14, fontWeight: '600' },
  closeGlyph: { fontSize: 24, color: '#63767c' },
  scroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  content: { paddingBottom: 12 },
});
