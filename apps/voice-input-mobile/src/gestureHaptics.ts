import { requireOptionalNativeModule } from 'expo';
import { AndroidHaptics, ImpactFeedbackStyle, impactAsync, performAndroidHapticsAsync } from 'expo-haptics';
import { AppState, Platform } from 'react-native';
import type { BoundaryCue } from './gestureBoundaryFeedback';

type Pulse = Readonly<{
  ios: ImpactFeedbackStyle;
  android: AndroidHaptics;
  android34?: AndroidHaptics;
  webMs: number;
  durationMs: number;
}>;

const near: Pulse = {
  ios: ImpactFeedbackStyle.Light,
  android: AndroidHaptics.Context_Click,
  android34: AndroidHaptics.Segment_Tick,
  webMs: 14, durationMs: 35,
};
const far: Pulse = {
  ios: ImpactFeedbackStyle.Rigid,
  android: AndroidHaptics.Virtual_Key,
  webMs: 33, durationMs: 50,
};
const farDoublePulse: Pulse = { ...far, webMs: 22 };
const back: Pulse = {
  ios: ImpactFeedbackStyle.Soft,
  android: AndroidHaptics.Clock_Tick,
  android34: AndroidHaptics.Segment_Frequent_Tick,
  webMs: 10, durationMs: 35,
};
const cancelCandidate: Pulse = {
  ios: ImpactFeedbackStyle.Heavy,
  android: AndroidHaptics.Long_Press,
  webMs: 56, durationMs: 65,
};

const patterns = {
  near: { pulse: near, secondAtMs: 0 },
  far: { pulse: far, secondAtMs: 0 },
  farDouble: { pulse: farDoublePulse, secondAtMs: 44 },
  return: { pulse: back, secondAtMs: 78 },
  cancelCandidate: { pulse: cancelCandidate, secondAtMs: 0 },
} as const;

const nativeHaptics = Platform.OS === 'ios' || Platform.OS === 'android'
  ? requireOptionalNativeModule('ExpoHaptics')
  : null;

type PlayPulse = (pulse: Pulse) => boolean | Promise<void>;
type GestureHaptic = Readonly<{ durationMs: number; cancel?: () => void }>;

function pulsePlayer(): PlayPulse | undefined {
  if (Platform.OS === 'web') {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    return pulse => navigator.vibrate(pulse.webMs);
  }
  if (!nativeHaptics) return;
  if (Platform.OS === 'ios') return pulse => impactAsync(pulse.ios);
  if (Platform.OS === 'android') {
    const supportsSegmentTicks = Number(Platform.Version) >= 34;
    return pulse => performAndroidHapticsAsync(
      supportsSegmentTicks ? pulse.android34 ?? pulse.android : pulse.android,
    );
  }
}

// The caller includes the active cue and the app haptic preference in isCurrent.
// durationMs is a scheduling budget since the native device chooses its pulse shape.
export function playGestureHaptic(
  kind: BoundaryCue,
  farDouble: boolean,
  isCurrent: () => boolean,
): GestureHaptic | undefined {
  const canPlay = () => AppState.currentState === 'active' && isCurrent();
  if (!canPlay()) return;
  const play = pulsePlayer();
  if (!play) return;

  const { pulse, secondAtMs } = patterns[kind === 'far' && farDouble ? 'farDouble' : kind];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const playBeat = () => {
    try {
      const dispatched = play(pulse);
      if (typeof dispatched === 'boolean') return dispatched;
      void dispatched.catch(cancel);
      return true;
    } catch {
      return false;
    }
  };

  if (!playBeat()) return;
  const durationMs = secondAtMs + (Platform.OS === 'web' ? pulse.webMs : pulse.durationMs);
  if (!secondAtMs) return { durationMs };

  timer = setTimeout(() => {
    timer = undefined;
    if (canPlay()) playBeat();
  }, secondAtMs);
  return { durationMs, cancel };
}
