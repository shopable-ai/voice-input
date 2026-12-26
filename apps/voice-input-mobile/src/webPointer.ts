import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, type View } from 'react-native';

type PointerActions = {
  start(x: number, y: number): boolean;
  move(x: number, y: number): void;
  release(x: number, y: number): void;
  cancel(): void;
  key?(key: string): boolean;
  activate?(): void;
};

// A second device can also report isPrimary. Its down event cancels the old
// gesture during capture and must not start another one as it bubbles.
const interruptingPointers = new WeakSet<PointerEvent>();

export function useWebPointer(actions: PointerActions, cursor: string) {
  const [target, ref] = useState<ComponentRef<typeof View> | null>(null);
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    if (Platform.OS !== 'web' || !target) return;
    const node = target as unknown as HTMLElement;
    let pointer: number | null = null;
    node.style.touchAction = 'none';
    node.style.userSelect = 'none';
    node.style.cursor = cursor;
    function clear() {
      const id = pointer;
      pointer = null;
      node.style.cursor = cursor;
      if (id !== null && node.hasPointerCapture(id)) node.releasePointerCapture(id);
    }
    function cancel() {
      if (pointer === null) return;
      clear();
      latest.current.cancel();
    }
    function start(e: PointerEvent) {
      if (pointer !== null || !e.isPrimary || e.button !== 0 || interruptingPointers.has(e)) return;
      if (!latest.current.start(e.clientX, e.clientY)) return;
      pointer = e.pointerId;
      try { node.setPointerCapture(e.pointerId); } catch { cancel(); }
      if (pointer !== null) {
        if (cursor === 'grab') node.style.cursor = 'grabbing';
        if (node.tabIndex >= 0) node.focus({ preventScroll: true });
      }
      e.preventDefault();
    }
    function move(e: PointerEvent) {
      if (e.pointerId === pointer) latest.current.move(e.clientX, e.clientY);
    }
    function release(e: PointerEvent) {
      if (e.pointerId !== pointer) return;
      clear();
      latest.current.release(e.clientX, e.clientY);
    }
    function lost(e: PointerEvent) { if (e.pointerId === pointer) cancel(); }
    function additionalPointer(e: PointerEvent) {
      if (pointer === null || e.pointerId === pointer) return;
      interruptingPointers.add(e);
      cancel();
    }
    function visibility() { if (document.hidden) cancel(); }
    function click(e: MouseEvent) {
      // Assistive technology can activate the button without a pointer gesture.
      if (e.detail !== 0 || ('pointerType' in e && e.pointerType)) return;
      latest.current.activate?.();
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && pointer !== null) {
        cancel();
        e.preventDefault();
      } else if (e.target === node && latest.current.activate && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (!e.repeat) latest.current.activate();
      } else if (e.target === node && !e.repeat && latest.current.key?.(e.key)) {
        e.preventDefault();
      }
    }
    node.addEventListener('pointerdown', start);
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', release);
    node.addEventListener('pointercancel', lost);
    node.addEventListener('lostpointercapture', lost);
    node.addEventListener('click', click);
    document.addEventListener('pointerdown', additionalPointer, true);
    document.addEventListener('keydown', key);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
    return () => {
      cancel();
      node.removeEventListener('pointerdown', start);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', release);
      node.removeEventListener('pointercancel', lost);
      node.removeEventListener('lostpointercapture', lost);
      node.removeEventListener('click', click);
      document.removeEventListener('pointerdown', additionalPointer, true);
      document.removeEventListener('keydown', key);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pagehide', cancel);
    };
  }, [cursor, target]);
  return Platform.OS === 'web' ? ref : undefined;
}
