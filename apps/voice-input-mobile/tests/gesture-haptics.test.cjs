'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { compileFunction } = require('node:vm');
const ts = require('typescript');

const filename = require.resolve('../src/gestureHaptics.ts');
const source = ts.transpileModule(readFileSync(filename, 'utf8'), {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loadAdapter = compileFunction(source, ['require', 'exports', 'navigator'], { filename });

function harness(t, OS, options = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const calls = [];
  const AppState = { currentState: 'active' };
  const Platform = { OS, Version: options.version ?? 33 };
  function nativePulse(value) {
    calls.push([Date.now(), value]);
    return options.reject ? Promise.reject(new Error('unavailable')) : Promise.resolve();
  }
  const imports = {
    expo: { requireOptionalNativeModule: name => {
      assert.equal(name, 'ExpoHaptics');
      return options.noBridge ? null : {};
    } },
    'expo-haptics': {
      AndroidHaptics: {
        Context_Click: 'context-click', Segment_Tick: 'segment-tick', Virtual_Key: 'virtual-key',
        Clock_Tick: 'clock-tick', Segment_Frequent_Tick: 'segment-frequent-tick', Long_Press: 'long-press',
      },
      ImpactFeedbackStyle: { Light: 'light', Rigid: 'rigid', Soft: 'soft', Heavy: 'heavy' },
      performAndroidHapticsAsync: value => {
        assert.equal(OS, 'android');
        return nativePulse(value);
      },
      impactAsync: value => {
        assert.equal(OS, 'ios');
        return nativePulse(value);
      },
    },
    'react-native': { AppState, Platform },
  };
  const browser = options.noVibrate ? {} : { vibrate(ms) {
    assert.equal(OS, 'web');
    calls.push([Date.now(), ms]);
    return !options.reject;
  } };
  const exports = {};
  loadAdapter(name => {
    assert.ok(Object.hasOwn(imports, name), `Unexpected runtime dependency: ${name}`);
    return imports[name];
  }, exports, browser);
  return { play: exports.playGestureHaptic, calls, AppState, tick: ms => t.mock.timers.tick(ms) };
}

const current = () => true;

for (const [platform, version, pulses] of [
  ['ios', 18, ['light', 'rigid', 'soft', 'heavy']],
  ['android', 33, ['context-click', 'virtual-key', 'clock-tick', 'long-press']],
  ['android', 34, ['segment-tick', 'virtual-key', 'segment-frequent-tick', 'long-press']],
]) {
  test(`${platform} ${version} uses distinct system cues and honors the far double option`, t => {
    const h = harness(t, platform, { version });
    const [near, far, back, cancelCandidate] = pulses;
    assert.deepEqual(h.play('near', false, current), { durationMs: 35 });
    h.tick(200);
    assert.deepEqual(h.play('far', false, current), { durationMs: 50 });
    h.tick(200);
    assert.equal(h.play('far', true, current).durationMs, 94);
    h.tick(43);
    assert.equal(h.calls.length, 3);
    h.tick(1);
    assert.deepEqual(h.calls.at(-1), [444, far]);
    h.tick(156);
    assert.equal(h.play('return', false, current).durationMs, 113);
    h.tick(77);
    assert.equal(h.calls.length, 5);
    h.tick(1);
    assert.deepEqual(h.calls.at(-1), [678, back]);
    h.tick(122);
    assert.deepEqual(h.play('cancelCandidate', true, current), { durationMs: 65 });
    h.tick(1000);
    assert.deepEqual(h.calls, [
      [0, near], [200, far], [400, far], [444, far], [600, back], [678, back], [800, cancelCandidate],
    ]);
  });
}

test('Web calls navigator.vibrate separately for each guarded beat', t => {
  const h = harness(t, 'web');
  assert.deepEqual(h.play('near', false, current), { durationMs: 14 });
  h.tick(150);
  assert.deepEqual(h.play('far', false, current), { durationMs: 33 });
  h.tick(150);
  assert.equal(h.play('far', true, current).durationMs, 66);
  h.tick(44);
  h.tick(106);
  assert.equal(h.play('return', true, current).durationMs, 88);
  h.tick(78);
  h.tick(72);
  assert.deepEqual(h.play('cancelCandidate', false, current), { durationMs: 56 });
  assert.deepEqual(h.calls, [[0, 14], [150, 33], [300, 22], [344, 22], [450, 10], [528, 10], [600, 56]]);
});

test('stale or disabled feedback is suppressed before dispatch and before the second beat', t => {
  const h = harness(t, 'ios');
  let activeCue = 'first';
  let hapticsEnabled = true;
  const firstIsCurrent = () => activeCue === 'first' && hapticsEnabled;
  assert.equal(h.play('near', false, () => false), undefined);
  h.play('far', true, firstIsCurrent);
  activeCue = 'next';
  h.tick(100);
  assert.deepEqual(h.calls, [[0, 'rigid']]);

  const nextIsCurrent = () => activeCue === 'next' && hapticsEnabled;
  h.play('return', false, nextIsCurrent);
  hapticsEnabled = false;
  h.tick(100);
  assert.equal(h.play('return', false, nextIsCurrent), undefined);
  assert.deepEqual(h.calls, [[0, 'rigid'], [100, 'soft']]);
});

test('explicit cancellation and backgrounding each suppress a scheduled beat', t => {
  const h = harness(t, 'android');
  const first = h.play('far', true, current);
  first.cancel();
  first.cancel();
  h.tick(100);
  h.play('return', false, current);
  h.AppState.currentState = 'background';
  h.tick(100);
  assert.equal(h.play('near', false, current), undefined);
  h.AppState.currentState = 'active';
  h.play('near', false, current);
  h.tick(100);
  assert.deepEqual(h.calls, [[0, 'virtual-key'], [100, 'clock-tick'], [200, 'context-click']]);
});

for (const [platform, options] of [['ios', { noBridge: true }], ['android', { noBridge: true }], ['web', { noVibrate: true }]]) {
  test(`${platform} without a supported haptic provider is silent`, t => {
    const h = harness(t, platform, options);
    assert.equal(h.play('return', false, current), undefined);
    h.tick(1000);
    assert.deepEqual(h.calls, []);
  });
}

test('a denied Web request does not schedule the second beat', t => {
  const h = harness(t, 'web', { reject: true });
  assert.equal(h.play('return', false, current), undefined);
  h.tick(1000);
  assert.deepEqual(h.calls, [[0, 10]]);
});

test('a rejected native request is swallowed and clears the second beat', async t => {
  const h = harness(t, 'android', { reject: true });
  h.play('return', false, current);
  await Promise.resolve();
  h.tick(1000);
  assert.deepEqual(h.calls, [[0, 'clock-tick']]);
});
