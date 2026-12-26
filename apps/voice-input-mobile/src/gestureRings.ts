import {useCallback, useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, Animated, Easing, Platform} from 'react-native';
import type {Format} from './core';

export const FAR_FORMATS = new Set<Format>(['h1', 'h4', 'nn']);

export function ringTier(format: Format, canCancel: boolean) {
  if (format === 'cancel') return canCancel ? 'cancel' : 'plain';
  if (format === 'plain') return 'plain';
  return FAR_FORMATS.has(format) ? 'far' : 'near';
}

const pulses = {
  near: {peak: [1.065, 1.020], rebound: [0.986, 1], duration: 220},
  far: {peak: [1.026, 1.050], rebound: [1, 0.989], duration: 220},
  cancel: {peak: [0.979, 0.962], rebound: [1, 1], duration: 180},
} as const;

export function useGestureRings() {
  const [inner] = useState(() => new Animated.Value(1));
  const [outer] = useState(() => new Animated.Value(1));
  const running = useRef<Animated.CompositeAnimation | null>(null);
  const [reducedMotion, setReducedMotion] = useState(true);
  const reduce = useRef(true);
  const [webPreference] = useState(() => Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)') : null);

  const reset = useCallback(() => {
    running.current?.stop();
    running.current = null;
    inner.setValue(1);
    outer.setValue(1);
  }, [inner, outer]);

  useEffect(() => {
    let disposed = false, receivedChange = false;
    function apply(value: boolean) {
      reduce.current = value;
      if (value) reset();
      setReducedMotion(value);
    }
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      receivedChange = true;
      apply(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (!disposed && !receivedChange) apply(value);
    }).catch(() => {});
    return () => {
      disposed = true;
      subscription?.remove();
      reset();
    };
  }, [reset]);

  const play = useCallback((tier: ReturnType<typeof ringTier>) => {
    // A pointer move can arrive after the media query changes and before its event is delivered.
    if (tier === 'plain' || reduce.current || webPreference?.matches) { reset(); return; }
    // Stopping leaves each animated value at its displayed scale. Every target
    // below is absolute, including when a direction changes during the rebound.
    running.current?.stop();
    const {peak, rebound, duration} = pulses[tier];
    function stage(target: readonly [number, number], fraction: number, easing: (t: number) => number) {
      const config = {duration: Math.round(duration * fraction), easing, useNativeDriver: Platform.OS !== 'web', isInteraction: false};
      return Animated.parallel([
        Animated.timing(inner, {...config, toValue: target[0]}),
        Animated.timing(outer, {...config, toValue: target[1]}),
      ]);
    }
    running.current = Animated.sequence([
      stage(peak, .38, Easing.bezier(.2, .7, .3, 1)),
      stage(rebound, .35, Easing.inOut(Easing.ease)),
      stage([1, 1], .27, Easing.out(Easing.ease)),
    ]);
    running.current.start();
  }, [inner, outer, reset, webPreference]);

  return {inner, outer, reducedMotion, play, reset};
}
