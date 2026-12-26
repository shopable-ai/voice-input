import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform } from 'react-native';

const SLIDE_TIME = 186;
const STAGGER = 60;
const MAX_STAGGER_SPAN = 184;
const MANAGE_GAP = 49;
const OVERSHOOT_AT = .68;
const easeIn = Easing.in(Easing.quad);
const easeOut = Easing.out(Easing.cubic);
const clamp = (value: number) => Math.max(0, Math.min(1, value));

type Phase = 'hidden' | 'moving' | 'open';
type Card = { x: Animated.Value; opacity: Animated.Value };
type Track = { card: Card; delay: number; distance: number; overshoot: number; offset: number; x: number };
type Motion = { time: number; duration: number; opening: boolean; tracks: Track[] };

function makeCard(): Card {
  return { x: new Animated.Value(0), opacity: new Animated.Value(1) };
}

function translation(p: number, { distance, overshoot }: Track, opening: boolean) {
  if (!opening) return distance * easeIn(1 - p);
  if (p <= OVERSHOOT_AT) return distance - (distance + overshoot) * easeOut(p / OVERSHOOT_AT);
  return -overshoot * (1 - easeOut((p - OVERSHOOT_AT) / (1 - OVERSHOOT_AT)));
}

function progress(track: Track, time: number) {
  return clamp((time - track.delay) / SLIDE_TIME);
}

function paint(track: Track, motion: Motion, startTime: number) {
  const p = progress(track, motion.time);
  const remaining = motion.opening ? 1 - p : p;
  const start = progress(track, startTime);
  const span = motion.opening ? 1 - start : start;
  track.x = translation(p, track, motion.opening) + track.offset * (span ? remaining / span : 0);
  track.card.x.setValue(track.x);
  track.card.opacity.setValue(p);
}

function reducedMotionOnWeb() {
  return typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => Platform.OS === 'web' ? reducedMotionOnWeb()?.matches ?? true : true);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const query = reducedMotionOnWeb();
      if (!query) return;
      const update = () => setReduced(query.matches);
      query.addEventListener('change', update);
      update();
      return () => query.removeEventListener('change', update);
    }
    let changed = false;
    let mounted = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (mounted && !changed) setReduced(value);
    }).catch(() => {});
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

export function useDeviceRailMotion(expanded: boolean, rowCount: number, rowHeight: number, listHeight: number) {
  const cards = useMemo(() => Array.from({ length: rowCount }, makeCard), [rowCount]);
  const [manage] = useState(makeCard);
  const [phase, setPhase] = useState<Phase>(expanded ? 'open' : 'hidden');
  const reduced = useReducedMotion();
  const previousTarget = useRef(expanded);
  const running = useRef<Motion | null>(null);
  const scrollOffset = useRef(0);
  const geometry = useRef({ rowHeight, listHeight });
  geometry.current = { rowHeight, listHeight };

  useLayoutEffect(() => {
    const changed = previousTarget.current !== expanded;
    previousTarget.current = expanded;
    if (reduced) {
      running.current = null;
      for (const card of [...cards, manage]) {
        card.x.setValue(0);
        card.opacity.setValue(1);
      }
      setPhase(expanded ? 'open' : 'hidden');
      return;
    }
    let motion = running.current;
    if (!changed && !motion) return;
    if (!motion || motion.tracks.some(track => track.card !== manage && !cards.includes(track.card))) {
      const { rowHeight, listHeight } = geometry.current;
      const offset = Math.min(scrollOffset.current, Math.max(0, cards.length * rowHeight - listHeight));
      const visible = listHeight > 0 ? cards.slice(Math.floor(offset / rowHeight), Math.ceil((offset + listHeight) / rowHeight)) : [];
      const gaps = Math.max(0, visible.length - 1);
      const step = Math.min(STAGGER, MAX_STAGGER_SPAN / Math.max(1, gaps));
      const manageDelay = visible.length ? gaps * step + MANAGE_GAP : 0;
      const duration = manageDelay + SLIDE_TIME;
      const tracks = visible.map((card, index) => ({ card, delay: index * step, distance: 12, overshoot: 2.5, offset: 0, x: expanded ? 12 : 0 }));
      tracks.push({ card: manage, delay: manageDelay, distance: 9, overshoot: 1.5, offset: 0, x: expanded ? 9 : 0 });
      for (const card of cards) {
        card.x.setValue(0);
        card.opacity.setValue(1);
      }
      motion = { time: expanded ? 0 : duration, duration, opening: expanded, tracks };
    }
    const current = motion;
    const startTime = current.time;
    const startedAt = performance.now();
    current.opening = expanded;
    for (const track of current.tracks) {
      // At a direction change, start from the last painted frame and blend into the new curve.
      track.offset = track.x - translation(progress(track, startTime), track, expanded);
      paint(track, current, startTime);
    }
    running.current = current;
    setPhase('moving');
    let frame = requestAnimationFrame(tick);

    function tick(now: number) {
      if (running.current !== current) return;
      const elapsed = Math.max(0, now - startedAt);
      current.time = Math.min(current.duration, Math.max(0, startTime + (expanded ? elapsed : -elapsed)));
      for (const track of current.tracks) paint(track, current, startTime);
      if (current.time === (expanded ? current.duration : 0)) {
        running.current = null;
        setPhase(expanded ? 'open' : 'hidden');
      } else frame = requestAnimationFrame(tick);
    }

    return () => cancelAnimationFrame(frame);
  }, [cards, expanded, manage, reduced]);

  function onScroll(offset: number) {
    if (Math.abs(offset - scrollOffset.current) < .5) return;
    scrollOffset.current = offset;
    const motion = running.current;
    if (!motion?.opening) return;
    // A scroll exposes cards outside the original stagger. Keep every row readable during it.
    for (const track of motion.tracks) {
      track.card.x.setValue(0);
      track.card.opacity.setValue(1);
    }
    running.current = null;
    setPhase('open');
  }

  return { cards, manage, phase, scrollOffset, onScroll };
}
