import {hash} from './core';
import {matchDirection, type Direction, type DirectionRange} from './pointing';
import type {ReceiverLane} from './receiverDelivery';

export type ComputerCue = 'phone' | 'silent' | 'name' | 1 | 2 | 3;
export type ReceiverProfile = {
  mode?: 'panel' | 'focused';
  panelKey?: string;
  range?: DirectionRange;
  alias?: string;
  cue?: ComputerCue;
};
export type ReceiverProfiles = Record<string, ReceiverProfile>;
export type PointingDevice = ReceiverProfile & {key: string; lane: ReceiverLane; name: string; address: string};

export function profileKey(lane: ReceiverLane) {
  return hash(JSON.stringify([lane.senderId, lane.targetDeviceId, lane.pairingEpoch, lane.pin]));
}

export function readProfiles(input: unknown): ReceiverProfiles {
  const profiles: ReceiverProfiles = {};
  if (!input || typeof input !== 'object') return profiles;
  for (const [key, value] of Object.entries(input)) {
    if (!/^[a-f0-9]{64}$/.test(key) || !value || typeof value !== 'object') continue;
    const {mode, panelKey, range, alias, cue} = value as ReceiverProfile;
    const item: ReceiverProfile = {};
    if (mode === 'focused') item.mode = mode;
    if (mode === 'panel' && panelKey && /^[a-f0-9]{64}$/.test(panelKey)) Object.assign(item, {mode, panelKey});
    if (typeof alias === 'string' && alias.trim()) item.alias = alias.trim().slice(0, 50);
    if (cue && ['phone','silent','name',1,2,3].includes(cue)) item.cue = cue;
    if (item.mode && range) {
      const {yaw, pitch, halfWidth, halfHeight} = range;
      if ([yaw, pitch, halfWidth, halfHeight].every(Number.isFinite) && Math.abs(pitch) <= 90 &&
          halfWidth > 0 && halfWidth < 90 && halfHeight > 0 && halfHeight < 90) {
        item.range = {yaw, pitch, halfWidth, halfHeight};
      }
    }
    profiles[key] = item;
  }
  return profiles;
}

// Removing one direction must never widen another's catchment.
export function pointingSet(devices: PointingDevice[]): string | undefined {
  if (devices.length < 2 || devices.some(d => !d.mode || !d.range || (d.mode === 'panel' && !d.panelKey))) return;
  // Bind opt-in to the exact set that passed the trials, including each
  // destination and its measured extent. Discovery order and sound may change.
  return hash(JSON.stringify(devices.map(({key,mode,panelKey,range}) =>
    [key, mode, panelKey, range!.yaw, range!.pitch, range!.halfWidth, range!.halfHeight]
  ).sort(([a],[b]) => String(a).localeCompare(String(b)))));
}

export function pointedDevice(sample: Direction, devices: PointingDevice[], enabled: string) {
  if (!enabled || pointingSet(devices) !== enabled) throw Error('电脑或配对已变化，请重新试指或手选电脑。');
  const key = matchDirection(sample, devices.flatMap(d => d.mode && d.range ? [{key:d.key, range:d.range}] : []));
  const chosen = devices.find(d => d.key === key);
  if (!chosen) throw Error('请对准一台电脑，或手动选择。');
  return chosen;
}
