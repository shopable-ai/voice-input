'use strict';
// From apps/voice-input-mobile: node --experimental-strip-types --test tests/pointing.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { calibrateDirection, matchDirection } = require('../src/pointing.ts');

const direction = (yaw, pitch = 0) => ({ yaw, pitch });
const computer = (key, yaw, pitch, halfWidth, halfHeight) => ({
  key, range: { yaw, pitch, halfWidth, halfHeight },
});
const desk = offset => [
  computer('A', offset - 20, 0, 13, 9),
  computer('B', offset, 0, 15, 7),
  computer('C', offset + 24, 0, 16, 10),
];

for (const offset of [0, 359, -178.25, 707.5]) {
  test('SE17 coverage and nearest center at ' + offset + '°', () => {
    const devices = desk(offset);
    const match = (yaw, pitch = 0) => matchDirection(direction((offset + yaw) % 360, pitch), devices);
    assert.deepEqual([-30, -14, 9, 14, 38].map(yaw => match(yaw)), ['A', 'A', 'B', 'C', 'C']);
    assert.throws(() => match(0, 9), /范围/);
    assert.throws(() => match(50), /范围/);
  });

  test('SE18 ties, strict 3° lead and offline nearest at ' + offset + '°', () => {
    const devices = desk(offset);
    devices[2].online = false;
    devices[1].online = true;
    const match = yaw => matchDirection(direction((offset + yaw) % 360), devices);
    for (const yaw of [-10, 12, 13, 13.5]) assert.throws(() => match(yaw), /方向太接近/);
    // Only C may proceed to the caller's connection check, even though B covers +14°.
    assert.equal(match(14), 'C');
  });
}

test('all calibrated computers participate, including paused, overlapping and out-of-range entries', () => {
  const devices = desk(0);
  devices[2].paused = true;
  devices[2].range.halfWidth = 8;
  assert.throws(() => matchDirection(direction(14), devices), /范围/);
  // Even an uncovered runner-up can prevent a close call from being selected.
  assert.throws(() => matchDirection(direction(11), devices), /方向太接近/);
  devices[2].range.halfWidth = 16;
  assert.equal(matchDirection(direction(14), Object.freeze(devices.reverse())), 'C');
  assert.equal(matchDirection(direction(13.5001), devices), 'C');
});

test('spherical distance, vertical separation and short arcs work with two computers or one', () => {
  // At 60° elevation, 20° of yaw is only about 10° of angular distance.
  const devices = [computer('yaw', 20, 60, 22, 8), computer('pitch', 0, 45, 15, 18)];
  assert.equal(matchDirection(direction(0, 60), devices), 'yaw');
  const stack = [computer('top', 1, 6, 10, 9), computer('bottom', 1, -6, 10, 9)];
  assert.equal(matchDirection(direction(359, 2), stack), 'top');
  assert.equal(matchDirection(direction(359, -2), stack), 'bottom');
  assert.throws(() => matchDirection(direction(1, 1.5), stack), /方向太接近/);
  assert.throws(() => matchDirection(direction(1, 0), stack), /方向太接近/);
  const single = [computer('one', 359, 5, 2, 7)];
  assert.equal(matchDirection(direction(1, 12), single), 'one');
  assert.equal(matchDirection(direction(-3, -2), single), 'one');
  assert.throws(() => matchDirection(direction(1.01, 5), single), /范围/);
  assert.throws(() => matchDirection(direction(359, -2.01), single), /范围/);
});

test('malformed directions, missing records and duplicate identities cannot promote another computer', () => {
  const point = direction(0);
  for (const bad of [undefined, null, direction(NaN), direction(Infinity), direction(0, -90), direction(0, 95)]) {
    assert.throws(() => matchDirection(bad, desk(0)), /不可靠/);
  }
  assert.throws(() => matchDirection(point, []), /校准/);
  const partial = desk(0);
  delete partial[2];
  assert.throws(() => matchDirection(point, partial), /校准/);
  for (const bad of [null, { key: 'C' }, computer(' ', 1, 1, 1, 1), computer('B', 0, 0, 5, 5),
    computer('D', NaN, 0, 15, 10), computer('D', 0, 0, Infinity, 10), computer('D', 0, 0, 15, -1)]) {
    assert.throws(() => matchDirection(point, [...desk(0), bad]), /校准/);
  }
  assert.throws(() => matchDirection(point, [computer('A', 0, 0, 5, 5), computer('B', 0, 0, 5, 5)]), /方向太接近/);
});

function holds({ yaw, pitch, halfWidth, halfHeight }) {
  return [[0, 0], [-halfWidth, 0], [halfWidth, 0], [0, halfHeight], [0, -halfHeight]]
    .flatMap(([x, y]) => [-0.4, 0.6, 0].map(jitter => direction((yaw + x + jitter + 360) % 360, pitch + y + jitter)));
}

test('SE13 three holds per position produce independent ranges without retaining any samples', () => {
  const ranges = desk(0).map(({ key, range }) => {
    const samples = Object.freeze(holds(range).map(Object.freeze));
    const calibrated = calibrateDirection(samples);
    assert.deepEqual(calibrated, range);
    return { key, range: calibrated };
  });
  assert.deepEqual([-14, 14, 0, -30].map(yaw => matchDirection(direction(yaw), ranges)), ['A', 'C', 'B', 'A']);
});

test('medians unwrap both seams and asymmetric holds never expand the shorter side', () => {
  const samples = holds({ yaw: 180, pitch: -12, halfWidth: 11, halfHeight: 5 });
  for (const d of samples) if (d.yaw > 180) d.yaw -= 360;
  for (const d of samples.slice(6, 9)) d.yaw += 3;
  for (const d of samples.slice(9, 12)) d.pitch += 2;
  assert.deepEqual(calibrateDirection(samples), { yaw: -180, pitch: -12, halfWidth: 11, halfHeight: 5 });
});

test('calibration rejects incomplete, noisy, non-finite, transposed and collapsed positions', () => {
  const samples = holds(desk(0)[1].range);
  const replace = (start, size, value) => samples.map((d, i) => i >= start && i < start + size ? value : d);
  for (const bad of [samples.slice(1), [...samples, direction(0)], replace(0, 1, null),
    replace(5, 1, direction(NaN)), replace(1, 1, direction(40)), replace(12, 1, direction(0, -40)),
    replace(3, 3, direction(-110)), replace(9, 3, direction(2, 75)),
    replace(3, 3, direction(15)), replace(6, 3, direction(0)), replace(9, 3, direction(0, -7)),
    replace(12, 3, direction(60, -7)), Array(15).fill(direction(0))]) {
    assert.throws(() => calibrateDirection(bad), /校准|三次/);
  }
});

test('calibration cannot treat ambiguous center and edge repetitions as a reliable range', () => {
  const narrow = holds({ yaw: 0, pitch: 0, halfWidth: 3, halfHeight: 4 });
  // A wrong-side edge hold or a center hold reaching an edge can still have
  // a good-looking median and less than five degrees of total spread.
  for (const [index, yaw] of [[4, 0.2], [1, 3.1]]) {
    const samples = narrow.slice();
    samples[index] = direction(yaw);
    assert.throws(() => calibrateDirection(samples), /范围不清楚/);
  }
});
