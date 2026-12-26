import type {FeedbackKind} from './feedbackEvents';

export type BoundaryCue = Extract<FeedbackKind, 'near' | 'far' | 'return' | 'cancelCandidate'>;
type Tier = 'plain' | 'near' | 'far' | 'cancel';
type Deliver = (kind: BoundaryCue, isCurrent: () => boolean) => void;

export const BOUNDARY_STABLE_MS = 70;
export const BOUNDARY_INTERVAL_MS = 150;

const rank = {plain: 0, near: 1, far: 2};
const systemClock = {
  now: () => performance.now(),
  schedule(delay: number, callback: () => void) {
    const timer = setTimeout(callback, delay);
    return () => clearTimeout(timer);
  },
};

function cueFor(previous: Tier, next: Tier): BoundaryCue | undefined {
  if (next === 'cancel') return 'cancelCandidate';
  if (previous === 'cancel') return next === 'plain' ? 'return' : next;
  if (rank[next] < rank[previous]) return 'return';
  if (rank[next] > rank[previous] && next !== 'plain') return next;
}

// One instance per pointer. The instantaneous, spatially hysteretic format
// still drives the board, announcements and the release decision.
export function createGestureBoundaryFeedback(prepare: () => Deliver, clock = systemClock) {
  let active = true;
  let confirmed: Tier = 'plain';
  let candidate: Tier = 'plain';
  let revision = 0;
  let lastCue = -Infinity;
  let cancelTimer: (() => void) | undefined;

  function update(next: Tier) {
    if (!active || next === candidate) return;
    candidate = next;
    const version = ++revision;
    cancelTimer?.();
    cancelTimer = undefined;
    if (next === confirmed) return;
    const deliver = prepare();
    const cue = cueFor(confirmed, next);
    const now = clock.now();
    const delay = cue ? Math.max(BOUNDARY_STABLE_MS, lastCue + BOUNDARY_INTERVAL_MS - now) : BOUNDARY_STABLE_MS;
    const isCurrent = () => active && revision === version;
    cancelTimer = clock.schedule(delay, () => {
      if (!isCurrent()) return;
      cancelTimer = undefined;
      confirmed = next;
      if (cue) {
        lastCue = clock.now();
        deliver(cue, isCurrent);
      }
    });
  }

  function end() {
    active = false;
    cancelTimer?.();
    cancelTimer = undefined;
  }

  return {update, end};
}
