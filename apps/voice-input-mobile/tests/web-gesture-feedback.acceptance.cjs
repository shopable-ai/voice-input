// Run against the Expo Web development app. See the Web evidence README for the command.
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');
const { writeMicrophoneTone } = require('./fixtures/microphone-tone.cjs');

const origin = process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8082';
const evidence = process.env.VOICE_GESTURE_EVIDENCE;
const { streamUrl, installStreamingFixture, fixtureEvent, pcmWav } = require('./web-paired-gesture.acceptance.cjs');
const stationaryMs = 1000;
const settleMs = 320;
const viewport = { width:390, height:844 };
const button = (scope, name) => scope.getByRole('button', { name, exact:true });
const candidate = page => page.getByTestId('gesture-candidate');
const emptyDraft = page => page.getByTestId('draft-pane').getByText('文稿为空', { exact:true });
let browser, fixtureDirectory;

before(async () => {
  fixtureDirectory = mkdtempSync(join(tmpdir(), 'voice-web-gesture-'));
  const fakeAudio = join(fixtureDirectory, 'microphone.wav');
  writeMicrophoneTone(fakeAudio);
  browser = await chromium.launch({ channel:process.env.VOICE_BROWSER_CHANNEL, headless:true, args:[
    '--mute-audio',
    '--use-fake-device-for-media-stream',
    '--use-file-for-fake-audio-capture=' + fakeAudio,
  ] });
});
after(async () => {
  try { await browser?.close(); }
  finally { if (fixtureDirectory) rmSync(fixtureDirectory, { recursive:true, force:true }); }
});

function save(name, data) {
  if (!evidence) return;
  mkdirSync(evidence, { recursive:true });
  writeFileSync(join(evidence, name), JSON.stringify({ browser:browser.version(), viewport, ...data }, null, 2) + '\n');
}

async function screenshot(page, name) {
  if (evidence) await page.screenshot({ path:join(evidence, name) });
}

async function open(t, { recording = false, vibration = true, hasTouch = false } = {}) {
  const context = await browser.newContext({ viewport, locale:'zh-CN', hasTouch, serviceWorkers:'block' });
  t.after(() => context.close());
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await context.route('**/voice-input/receiver/binding', route => route.fulfill({ body:'null', contentType:'application/json' }));
  const errors = [];
  const sessions = await installStreamingFixture(context, origin, errors);
  t.after(() => assert.deepEqual(errors, []));
  if (!recording) t.after(() => assert.equal(sessions.length, 0, 'Practice never connects to ASR'));
  if (recording) await context.grantPermissions(['microphone'], { origin });
  await context.addInitScript(supportsVibration => {
    window.gestureAudit = { vibration:[], audio:[], microphones:0, tracks:[], captureTimeline:[], pointer:null, secondPointer:null };
    const audit = window.gestureAudit;
    if (supportsVibration) Object.defineProperty(navigator, 'vibrate', { configurable:true, value(pattern) {
      audit.vibration.push([performance.now(), Array.isArray(pattern) ? [...pattern] : pattern]);
      return true;
    } });
    else delete Navigator.prototype.vibrate;
    const play = HTMLMediaElement.prototype.play, pause = HTMLMediaElement.prototype.pause;
    const timers = new WeakMap();
    HTMLMediaElement.prototype.pause = function () {
      clearTimeout(timers.get(this));
      return pause.call(this);
    };
    HTMLMediaElement.prototype.play = function () {
      const url = new URL(this.src, document.baseURI);
      const path = url.searchParams.get('unstable_path') ?? url.pathname;
      const asset = path.match(/\b((?:gesture|voice)-[\w-]+)\.(?:wav|mp3)$/)?.[1];
      if (asset) audit.audio.push([performance.now(), asset, audit.tracks.filter(track => track.readyState === 'live').length]);
      if (asset && audit.simulateCueCompletion) {
        // These scheduling assertions advance a fake clock. Media decoders use a separate real clock.
        const fallbackDuration = asset === 'gesture-far' ? .208 : asset.startsWith('gesture-') ? .145 : .4;
        const duration = Number.isFinite(this.duration) ? this.duration : fallbackDuration;
        timers.set(this, setTimeout(() => {
          Object.defineProperty(this, 'ended', { configurable:true, value:true });
          this.dispatchEvent(new Event('pause'));
          delete this.ended;
        }, Math.ceil(duration * 1000)));
        return Promise.resolve();
      }
      return play.call(this);
    };
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...args) => {
      const capture = ++audit.microphones;
      audit.captureTimeline.push([performance.now(), capture, 'request']);
      const stream = await getUserMedia(...args);
      for (const track of stream.getAudioTracks()) {
        audit.tracks.push(track);
        audit.captureTimeline.push([performance.now(), capture, track.readyState]);
        const stop = track.stop.bind(track);
        track.stop = () => {
          const previous = track.readyState;
          stop();
          if (previous !== track.readyState) audit.captureTimeline.push([performance.now(), capture, track.readyState]);
        };
      }
      return stream;
    };
    document.addEventListener('pointerdown', event => {
      audit.pointer = event.pointerId;
      if (!event.isPrimary) audit.secondPointer = [event.pointerType, event.isTrusted];
    }, true);
  }, vibration);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(origin);
  await button(page, '编辑文稿').click({ trial:true });
  const toolbar = page.getByTestId('app-toolbar');
  await button(toolbar, '展开右侧设备').click();
  await button(page.getByTestId('device-rail'), '本地文稿').click();
  await button(toolbar, '收起右侧设备').click();
  await page.getByTestId('gesture-handle').waitFor();
  if (!recording) {
    // Use the unavailable microphone to isolate gesture practice from ASR refusal cues.
    const dialog = await settings(page);
    await button(dialog, '更改地址').click();
    await dialog.getByRole('textbox', { name:'识别服务地址' }).fill(streamUrl);
    await button(dialog, '应用地址').click();
    await dialog.getByRole('switch', { name:'授权此识别服务', exact:true }).click();
    await button(dialog, '关闭').click();
  }
  return recording ? { page, sessions } : page;
}

async function settings(page) {
  await button(page.getByTestId('app-toolbar'), '打开设置').click();
  const dialog = page.getByRole('dialog', { name:'设置', exact:true });
  await dialog.waitFor();
  return dialog;
}

async function preferences(page, values) {
  const dialog = await settings(page);
  await button(dialog, '偏好设置').click();
  for (const [name, value] of Object.entries(values)) {
    const toggle = dialog.getByRole('switch', { name, exact:true });
    if (await toggle.isChecked() !== value) await toggle.click();
    assert.equal(await toggle.isChecked(), value);
  }
  await button(dialog, '关闭').click();
  await dialog.waitFor({ state:'hidden' });
}

async function clock(page) {
  const now = Date.UTC(2026, 0, 1);
  await page.clock.install({ time:new Date(now) });
  await page.clock.pauseAt(new Date(now + 1000));
  await page.evaluate(() => { window.gestureAudit.simulateCueCompletion = true; });
}

async function center(page) {
  const { x, y, width, height } = await page.getByTestId('gesture-handle').boundingBox();
  return { x:Math.round(x + width / 2), y:Math.round(y + height / 2) };
}

async function hold(page) {
  const { x, y } = await center(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  assert.equal(await hasCapture(page), true);
  return { x, y, move:(dx, dy = 0) => page.mouse.move(x + dx, y + dy) };
}

function hasCapture(page) {
  return page.getByTestId('voice-pane').evaluate(node => node.hasPointerCapture(window.gestureAudit.pointer));
}

async function showCandidate(page, expected, lineStyles) {
  await candidate(page).getByLabel(expected).waitFor();
  const state = await candidate(page).evaluate(node => ({
    text:node.textContent, live:node.querySelector('[aria-live]')?.getAttribute('aria-live'),
    lines:['inner', 'outer'].map(name => getComputedStyle(document.querySelector(
      '[data-testid="gesture-' + name + '-ring"]')).borderTopStyle),
  }));
  assert.ok(state.text.trim());
  assert.equal(state.live, 'polite');
  if (lineStyles) assert.deepEqual(state.lines, lineStyles);
  return state;
}

function audit(page) {
  return page.evaluate(() => {
    const { vibration, audio, microphones, tracks, captureTimeline, secondPointer } = window.gestureAudit;
    return { vibration:vibration.filter(([, pattern]) => pattern !== 0), vibrationStops:vibration.filter(([, pattern]) => pattern === 0).length,
      audio, microphones, tracks:tracks.map(track => track.readyState), captureTimeline, secondPointer };
  });
}

function callsSince(before, after) {
  return { vibration:after.vibration.slice(before.vibration.length), audio:after.audio.slice(before.audio.length) };
}

const patterns = calls => calls.vibration.map(([, pattern]) => pattern);
const assets = calls => calls.audio.map(([, asset]) => asset);
const gestures = calls => assets(calls).filter(asset => asset.startsWith('gesture-'));
const boundaryAsset = kind => kind === 'cancelCandidate' ? 'gesture-cancel' : 'gesture-' + kind;
const webBeats = { near:[14], far:[33], farDouble:[22, 22], return:[10, 10], cancelCandidate:[56] };

function assertHaptics(calls, kinds, message) {
  assert.deepEqual(patterns(calls), kinds.flatMap(kind => webBeats[kind]), message);
  let offset = 0;
  for (const kind of kinds) {
    const beats = webBeats[kind];
    if (beats.length === 2) assert.equal(calls.vibration[offset + 1][0] - calls.vibration[offset][0], kind === 'return' ? 78 : 44);
    offset += beats.length;
  }
}

function assertQuiet(calls, reason) {
  assert.deepEqual(calls, { vibration:[], audio:[] }, reason);
}

test('practice boundary timing, hysteresis and direction changes through pointer capture', async t => {
  const page = await open(t);
  await clock(page);
  const drag = await hold(page);
  const start = await audit(page);
  const rows = [];
  await drag.move(28);
  const firstCandidate = await showCandidate(page, /^H3/);
  await page.clock.runFor(69);
  assertQuiet(callsSince(start, await audit(page)), 'Cue before 70 ms');
  await page.clock.runFor(1);
  const afterNear = await audit(page);
  const first = callsSince(start, afterNear);
  assertHaptics(first, ['near'], 'First cue at 70 ms');
  assert.deepEqual(assets(first), ['gesture-near']);
  rows.push({ movement:[28, 0], candidate:firstCandidate, afterMs:70, calls:first });

  await drag.move(80);
  await showCandidate(page, /^H4/);
  await page.clock.runFor(149);
  assert.equal(callsSince(start, await audit(page)).vibration.length, 1, 'Second cue before minimum 150 ms interval');
  await page.clock.runFor(1);
  const second = callsSince(start, await audit(page));
  assertHaptics(second, ['near', 'far']);
  assert.equal(second.vibration[1][0] - first.vibration[0][0], 150);
  // A started near sound and its far follow-up use the same Expo player queue as normal practice.
  await page.clock.runFor(settleMs);
  const afterFar = callsSince(start, await audit(page));
  assert.deepEqual(assets(afterFar), ['gesture-near', 'gesture-far']);
  rows.push({ movement:[80, 0], afterMs:150, calls:callsSince(afterNear, await audit(page)) });

  async function settled(dx, dy, expected, sound) {
    const before = await audit(page);
    await drag.move(dx, dy);
    const state = await showCandidate(page, expected);
    await page.clock.runFor(settleMs);
    const calls = callsSince(before, await audit(page));
    assert.deepEqual(assets(calls), sound ? [boundaryAsset(sound)] : []);
    assertHaptics(calls, sound ? [sound] : []);
    rows.push({ movement:[dx, dy], candidate:state, calls });
  }

  async function jitter(label, points, stable, expected) {
    const before = await audit(page);
    for (let i = 0; i < 50; i++) {
      await drag.move(...points[i % points.length]);
      await page.clock.runFor(20);
    }
    await drag.move(...stable);
    const state = await showCandidate(page, expected);
    await page.clock.runFor(stationaryMs);
    const calls = callsSince(before, await audit(page));
    assertQuiet(calls, label);
    rows.push({ label, points, samples:50, sampleMs:20, stationaryMs, stable, candidate:state, calls });
  }

  await jitter('right far hysteresis 67–75', [[69, 0], [74, 0]], [69, 0], /^H4/);
  await jitter('right far rapid crossings', [[63, 0], [80, 0]], [80, 0], /^H4/);
  await settled(60, 0, /^H3/, 'return');
  await jitter('center hysteresis 23–28 while near', [[24, 0], [27, 0]], [25, 0], /^H3/);
  await jitter('center rapid crossings while near', [[20, 0], [32, 0]], [32, 0], /^H3/);
  await jitter('angle 22.5° + 4° hysteresis at same tier', [[44, -17], [44, -21]], [44, -21], /^H3/);
  await settled(40, -24, /^待办/, undefined);
  await jitter('rapid angular sector crossings at same tier', [[45, -10], [40, -25]], [40, -25], /^待办/);
  await settled(-45, 0, /^H2/, undefined);
  await settled(-80, 0, /^H1/, 'far');
  await jitter('left far hysteresis 67–75', [[-68, 0], [-73, 0]], [-69, 0], /^H1/);
  await jitter('left far rapid crossings', [[-63, 0], [-81, 0]], [-81, 0], /^H1/);
  await settled(0, 111, /^双换行/, undefined);
  await jitter('down far hysteresis 92–100', [[0, 94], [0, 98]], [0, 95], /^双换行/);
  await jitter('down far rapid crossings', [[0, 89], [0, 108]], [0, 108], /^双换行/);
  await settled(0, 87, /^换行/, 'return');
  await settled(0, 108, /^双换行/, 'far');
  await settled(0, 0, /默认档/, 'return');
  await jitter('center hysteresis 23–28 while centered', [[24, 0], [27, 0]], [25, 0], /默认档/);
  await jitter('center rapid crossings while centered', [[32, 0], [20, 0]], [20, 0], /默认档/);
  await settled(0, -95, /^无录音可取消 · 松手归中$/, 'cancelCandidate');
  await settled(4, -95, /^无录音可取消 · 松手归中$/, undefined);
  const beforeRelease = await audit(page);
  await page.mouse.up();
  await page.clock.runFor(stationaryMs);
  assertQuiet(callsSince(beforeRelease, await audit(page)), 'Practice release');
  assert.equal(await hasCapture(page), false);
  assert.equal(await candidate(page).count(), 0);
  assert.equal((await audit(page)).microphones, 0);
  await emptyDraft(page).waitFor();
  save('web-boundaries.json', { rows });
});

test('50 consecutive practice gestures have exact cue counts, with no results or microphone requests', async t => {
  const page = await open(t);
  await clock(page);
  const cases = [
    { kind:'stationary near', path:[[45, 0, stationaryMs]], expected:['near'] },
    { kind:'stationary center', path:[[15, 0, stationaryMs]], expected:[] },
    { kind:'rapid crossings', path:Array.from({ length:10 }, (_, i) => [i % 2 ? 12 : 44, 0, 20]), expected:[] },
    { kind:'outward followed by inward', path:[[45, 0], [80, 0], [60, 0], [0, 0]], expected:['near', 'far', 'return', 'return'] },
    { kind:'direct far then center', path:[[-85, 0], [0, 0]], expected:['far', 'return'] },
    { kind:'leave the cancel candidate', path:[[0, -95], [0, 0]], expected:['cancelCandidate', 'return'] },
    { kind:'release before the cancel candidate settles', path:[[0, -95, 20]], expected:[] },
  ];
  const rows = [];
  for (let i = 0; i < 50; i++) {
    const { kind, path, expected } = cases[i % cases.length];
    const before = await audit(page);
    const drag = await hold(page);
    for (const [dx, dy, ms = settleMs] of path) {
      await drag.move(dx, dy);
      await page.clock.runFor(ms);
    }
    await page.mouse.up();
    await page.clock.runFor(settleMs);
    assert.equal(await candidate(page).count(), 0);
    const calls = callsSince(before, await audit(page));
    assert.deepEqual(assets(calls), expected.map(boundaryAsset), kind + ' #' + (i + 1));
    assertHaptics(calls, expected, kind + ' #' + (i + 1));
    rows.push({ number:i + 1, kind, calls });
  }
  const { vibration, audio, microphones } = await audit(page);
  assert.deepEqual({ vibration:vibration.length, audio:audio.length, microphones }, { vibration:92, audio:64, microphones:0 });
  await emptyDraft(page).waitFor();
  save('web-practice-50.json', { totals:{ vibrationCalls:vibration.length, gestureCues:audio.length, audioCalls:audio.length, microphones, results:0 }, rows });
});

test('release and browser interruptions invalidate pending cues and the next hold starts clean', async t => {
  const page = await open(t, { hasTouch:true });
  const cdp = await page.context().newCDPSession(page);
  await clock(page);
  const interruptions = [
    ['release', async () => page.mouse.up()],
    ['lost pointer capture', async drag => {
      await page.getByTestId('voice-pane').evaluate(node => node.releasePointerCapture(window.gestureAudit.pointer));
      await drag.move(81);
    }],
    ['Escape', async () => page.keyboard.press('Escape')],
    ['window blur', async () => page.evaluate(() => window.dispatchEvent(new Event('blur')))],
    ['hidden tab', async () => page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable:true, value:true });
      Object.defineProperty(document, 'visibilityState', { configurable:true, value:'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    })],
  ];
  const rows = [];
  for (const [reason, interrupt] of interruptions) {
    const drag = await hold(page);
    await drag.move(45);
    await showCandidate(page, /^H3/);
    await page.clock.runFor(70);
    const afterNear = await audit(page);
    assert.equal(assets(afterNear).at(-1), 'gesture-near');
    await drag.move(80);
    await showCandidate(page, /^H4/);
    await page.clock.runFor(80);
    assertQuiet(callsSince(afterNear, await audit(page)), 'Far crosses stability but still waits for the cue interval');
    await interrupt(drag);
    await page.mouse.up();
    assert.equal(await hasCapture(page), false);
    assert.equal(await candidate(page).count(), 0);
    await page.clock.runFor(stationaryMs);
    const calls = callsSince(afterNear, await audit(page));
    assertQuiet(calls, reason);
    rows.push({ reason, calls });
  }

  const returning = await hold(page);
  await returning.move(85);
  await page.clock.runFor(settleMs);
  const beforeReturn = await audit(page);
  await returning.move(0);
  await showCandidate(page, /默认档/);
  await page.clock.runFor(70);
  const firstBeat = await audit(page);
  assert.deepEqual(patterns(callsSince(beforeReturn, firstBeat)), [10]);
  await page.mouse.up();
  await page.clock.runFor(stationaryMs);
  const stoppedBeat = callsSince(firstBeat, await audit(page));
  assertQuiet(stoppedBeat, 'Release after the first return beat');
  rows.push({ reason:'release after the first return beat', beforeRelease:callsSince(beforeReturn, firstBeat), calls:stoppedBeat });

  const { x, y } = await center(page);
  const point = (id, dx) => ({ id, x:x + dx, y });
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints:points });
  for (const reason of ['pointercancel', 'second finger']) {
    const before = await audit(page);
    await touch('touchStart', [point(1, 0)]);
    assert.equal(await hasCapture(page), true);
    await touch('touchMove', [point(1, 80)]);
    await showCandidate(page, /^H4/);
    await page.clock.runFor(20);
    if (reason === 'pointercancel') await touch('touchCancel', []);
    else {
      await touch('touchStart', [point(1, 80), point(2, 15)]);
      assert.deepEqual((await audit(page)).secondPointer, ['touch', true]);
      await touch('touchEnd', []);
    }
    assert.equal(await candidate(page).count(), 0);
    await page.clock.runFor(stationaryMs);
    const calls = callsSince(before, await audit(page));
    assertQuiet(calls, reason);
    rows.push({ reason, calls });
  }

  const before = await audit(page);
  const next = await hold(page);
  await next.move(-45);
  await showCandidate(page, /^H2/);
  await page.clock.runFor(settleMs);
  await page.mouse.up();
  const calls = callsSince(before, await audit(page));
  assert.deepEqual(assets(calls), ['gesture-near']);
  assertHaptics(calls, ['near']);
  assert.equal((await audit(page)).microphones, 0);
  save('web-interruptions.json', { rows, nextHold:calls });
});

test('sound and vibration preferences are independent and missing vibration leaves the live candidate', async t => {
  const rows = [];
  for (const [name, sound, haptic, supported] of [
    ['only sound', true, false, true], ['only vibration', false, true, true],
    ['both off', false, false, true], ['vibration unavailable', true, true, false],
  ]) {
    const page = await open(t, { vibration:supported });
    await preferences(page, { '识别提示音':sound, '震动反馈':haptic });
    await clock(page);
    const before = await audit(page);
    assert.equal(await page.evaluate(() => typeof navigator.vibrate === 'function'), supported);
    const drag = await hold(page);
    await drag.move(46);
    const state = await showCandidate(page, /^H3/, ['solid', 'dashed']);
    await page.clock.runFor(settleMs);
    await page.mouse.up();
    await page.clock.runFor(settleMs);
    const calls = callsSince(before, await audit(page));
    assert.deepEqual(assets(calls), sound ? ['gesture-near'] : []);
    assertHaptics(calls, haptic && supported ? ['near'] : []);
    rows.push({ name, sound, haptic, supported, candidate:state, calls });
  }

  const page = await open(t);
  await clock(page);
  const drag = await hold(page);
  const before = await audit(page);
  await drag.move(45);
  await showCandidate(page, /^H3/);
  await page.clock.runFor(20);
  // Keyboard activation preserves pointer capture while changing the public switches.
  await button(page.getByTestId('app-toolbar'), '打开设置').press('Enter');
  const dialog = page.getByRole('dialog', { name:'设置', exact:true });
  await button(dialog, '偏好设置').press('Enter');
  for (const name of ['识别提示音', '震动反馈']) {
    const toggle = dialog.getByRole('switch', { name, exact:true });
    await toggle.press('Space');
    assert.equal(await toggle.isChecked(), false);
    await toggle.press('Space');
    assert.equal(await toggle.isChecked(), true);
  }
  await button(dialog, '关闭').press('Enter');
  await dialog.waitFor({ state:'hidden' });
  assert.equal(await hasCapture(page), true);
  await page.clock.runFor(settleMs);
  const afterToggle = await audit(page);
  assertQuiet(callsSince(before, afterToggle), 'A pending cue cannot replay after the switches are re-enabled');
  await drag.move(85);
  await showCandidate(page, /^H4/);
  await page.clock.runFor(settleMs);
  const afterNewTransition = callsSince(afterToggle, await audit(page));
  assertHaptics(afterNewTransition, ['far']);
  assert.deepEqual(assets(afterNewTransition), ['gesture-far']);
  await page.mouse.up();
  save('web-preferences.json', { rows, preferenceWhilePending:{ afterToggle:callsSince(before, afterToggle), afterNewTransition } });
});

test('far double maps to its own beat length and a queued gesture cannot replay after release', async t => {
  const page = await open(t);
  await preferences(page, { '震动反馈':true, '远档双短震':true });
  await clock(page);
  const rows = [];
  for (const releaseWhileQueued of [false, true]) {
    const before = await audit(page);
    const drag = await hold(page);
    await drag.move(85);
    await showCandidate(page, /^H4/);
    // Both far beats finish while the far sound is still playing.
    await page.clock.runFor(120);
    const afterFar = await audit(page);
    const farDouble = callsSince(before, afterFar);
    assertHaptics(farDouble, ['farDouble']);
    assert.deepEqual(assets(farDouble), ['gesture-far']);

    await drag.move(0);
    await showCandidate(page, /默认档/);
    await page.clock.runFor(100);
    const queued = await audit(page);
    const beforeDrain = callsSince(afterFar, queued);
    assert.deepEqual(patterns(beforeDrain), [10], 'The return cue has started its haptic pattern');
    assert.deepEqual(assets(beforeDrain), [], 'Return audio waits for the far sound');

    if (releaseWhileQueued) await page.mouse.up();
    await page.clock.runFor(settleMs);
    const settled = await audit(page);
    const afterDrain = callsSince(queued, settled);
    if (releaseWhileQueued) {
      assertQuiet(afterDrain, 'Release drops the queued return sound and its remaining haptic beat');
    } else {
      assertHaptics(callsSince(afterFar, settled), ['return']);
      assert.deepEqual(assets(afterDrain), ['gesture-return']);
      await page.mouse.up();
    }
    rows.push({ releaseWhileQueued, farDouble, beforeDrain, afterDrain });
  }
  save('web-queued-outputs.json', { rows });
});

test('one recording follows the dual-ring trajectory, fast release uses its final coordinates, and cancellation keeps the draft', async t => {
  const { page, sessions } = await open(t, { recording:true });
  const transcripts = ['边界稳定轨迹', '松手帧最终坐标'];
  const caption = page.getByTestId('voice-transcript');
  async function preview(session, text) {
    session.reply(text);
    await caption.getByText(text, { exact:true }).waitFor();
    assert.equal(session.timeline.stopMarkers, 0);
  }
  async function finish(session, transcript, number) {
    await fixtureEvent(session.stop, 'stop marker');
    assert.equal((await audit(page)).tracks.at(-1), 'ended', 'Capture releases before the terminal reply');
    const pcm = session.audio();
    let peak = 0;
    for (let offset = 0; offset < pcm.length; offset += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(offset)));
    assert.ok(peak > 200, 'Stream contains non-silent fake-device PCM');
    if (evidence) {
      mkdirSync(evidence, { recursive:true });
      writeFileSync(join(evidence, 'web-fake-mic-' + number + '.wav'), pcmWav(pcm));
    }
    session.reply(transcript, true);
    await fixtureEvent(session.closed, 'completed connection to close');
    Object.assign(session.timeline, { peak, durationMs:pcm.length / 32 });
  }
  const dialog = await settings(page);
  await button(dialog, '更改地址').click();
  await dialog.getByRole('textbox', { name:'识别服务地址' }).fill(streamUrl);
  await button(dialog, '应用地址').click();
  await dialog.getByRole('switch', { name:'授权此识别服务' }).click();
  await button(dialog, '关闭').click();
  await dialog.waitFor({ state:'hidden' });
  const cdp = await page.context().newCDPSession(page);
  await clock(page);

  async function startRecording() {
    const index = sessions.length;
    const drag = await hold(page);
    for (let attempt = 0; attempt < 20 && assets(await audit(page)).at(-1) !== 'voice-start'; attempt++) {
      await page.clock.runFor(50);
      await delay(25);
    }
    assert.equal(assets(await audit(page)).at(-1), 'voice-start');
    await page.clock.runFor(700);
    await page.getByTestId('voice-transcript').getByText('录音中', { exact:true }).waitFor();
    assert.equal(sessions.length, index + 1);
    const session = sessions[index];
    await fixtureEvent(session.pcm, 'first PCM frame');
    await delay(350); // Give the audio activity gate real PCM before partial replies.
    await page.clock.runFor(600);
    assert.equal((await audit(page)).tracks.at(-1), 'live');
    return { ...drag, session };
  }

  const draft = page.getByTestId('draft-pane');
  const rows = [];
  const near = ['solid', 'dashed'], far = ['solid', 'solid'], plain = ['dashed', 'dashed'];
  const drag = await startRecording();
  await preview(drag.session, transcripts[0].slice(0, 4));
  for (const [dx, label, lines, cues] of [
    [45, /^H3/, near, ['near']], [80, /^H4/, far, ['far']], [69, /^H4/, far, []],
    [60, /^H3/, near, ['return']], [-45, /^H2/, near, []], [0, /默认档/, plain, ['return']], [-50, /^H2/, near, ['near']],
  ]) {
    const before = await audit(page);
    await drag.move(dx);
    const state = await showCandidate(page, label, lines);
    await page.clock.runFor(settleMs);
    const after = await audit(page);
    const calls = callsSince(before, after);
    assert.equal(drag.session.timeline.stopMarkers, 0, 'The same session keeps recording during the gesture');
    assert.equal(after.tracks.at(-1), 'live');
    assertHaptics(calls, cues, 'Haptics at movement ' + dx);
    assert.deepEqual(assets(calls), [], 'No speaker cue during capture');
    rows.push({ dx, candidate:state, calls });
  }
  await preview(drag.session, transcripts[0]);
  await emptyDraft(page).waitFor();
  await page.mouse.up();
  await finish(drag.session, transcripts[0], 1);
  await draft.getByText(transcripts[0], { exact:true }).waitFor();
  await page.clock.runFor(1500);
  assert.equal(sessions.length, 1);
  await button(page, '编辑文稿').click();
  const source = page.getByRole('textbox', { name:'Markdown 源文', exact:true });
  const firstMarkdown = await source.inputValue();
  assert.equal(firstMarkdown, '## ' + transcripts[0] + '\n');
  await button(page, '保存文稿').click();

  const quick = await startRecording();
  await preview(quick.session, transcripts[1]);
  const beforeQuick = await audit(page);
  await quick.move(-50);
  const lastMove = await showCandidate(page, /^H2/, near);
  await page.clock.runFor(20);
  assertQuiet(callsSince(beforeQuick, await audit(page)), 'Fast release happens before any temporary cue');
  await cdp.send('Input.dispatchMouseEvent', { type:'mouseReleased', button:'left', buttons:0, x:quick.x + 90, y:quick.y });
  await finish(quick.session, transcripts[1], 2);
  await draft.getByText(transcripts[1], { exact:true }).waitFor();
  await page.clock.runFor(1500);
  const quickCalls = callsSince(beforeQuick, await audit(page));
  assert.deepEqual(gestures(quickCalls), []);
  assert.ok(patterns(quickCalls).every(pattern => !Object.values(webBeats).flat().includes(pattern)));
  assert.equal(sessions.length, 2);
  assert.equal(await hasCapture(page), false);

  const cancel = await startRecording();
  await cancel.move(70, -67);
  await showCandidate(page, /^待办/);
  await page.clock.runFor(settleMs);
  const beforeJitter = await audit(page);
  for (let i = 0; i < 50; i++) {
    await cancel.move(...(i % 2 ? [70, -67] : [20, -90]));
    await page.clock.runFor(20);
  }
  await showCandidate(page, /^待办/);
  await page.clock.runFor(stationaryMs);
  const cancelJitter = callsSince(beforeJitter, await audit(page));
  assertQuiet(cancelJitter, '50 rapid crossings between cancel and near');
  await cancel.move(0, -95);
  const cancelState = await showCandidate(page, /^取消本段 · 松手取消$/, ['dashed', 'solid']);
  await page.clock.runFor(settleMs);
  await screenshot(page, 'web-recording-cancel-candidate.png');
  const beforeCancel = await audit(page);
  const cancelCandidate = callsSince(beforeJitter, beforeCancel);
  assert.deepEqual(assets(cancelCandidate), []);
  assertHaptics(cancelCandidate, ['cancelCandidate']);
  await page.mouse.up();
  await page.getByTestId('voice-transcript').getByText('已取消本段', { exact:true }).waitFor();
  await page.clock.runFor(2000);
  const finalAudit = await audit(page);
  const cancelResult = callsSince(beforeCancel, finalAudit);
  assert.deepEqual(assets(cancelResult), ['voice-cancel']);
  assert.deepEqual(patterns(cancelResult), [[0, 120, 50, 30]]);
  assert.deepEqual(assets(finalAudit), ['voice-start', 'voice-stop', 'voice-success', 'voice-start', 'voice-stop', 'voice-success', 'voice-start', 'voice-cancel']);
  assert.deepEqual(finalAudit.tracks, ['ended', 'ended', 'ended']);
  assert.deepEqual(finalAudit.captureTimeline.map(([, capture, phase]) => [capture, phase]), [1, 2, 3].flatMap(capture =>
    ['request', 'live', 'ended'].map(phase => [capture, phase])));
  assert.ok(finalAudit.audio.every(([, asset, liveTracks]) => liveTracks === (asset === 'voice-start' ? 1 : 0)));
  const trackEnded = capture => finalAudit.captureTimeline.find(([, id, phase]) => id === capture && phase === 'ended')[0];
  const results = finalAudit.audio.filter(([, asset]) => asset !== 'voice-start');
  for (const [index, capture] of [1, 1, 2, 2, 3].entries()) {
    assert.ok(results[index][0] >= trackEnded(capture), 'Result playback follows its own capture end');
  }
  await fixtureEvent(cancel.session.closed, 'canceled connection to close');
  assert.equal(sessions.length, 3);
  assert.deepEqual(sessions.map(session => session.timeline.stopMarkers), [1, 1, 0]);
  assert.deepEqual(cancel.session.timeline.events.map(event => event.kind), ['connect', 'init', 'first-pcm', 'close']);
  await button(page, '编辑文稿').click();
  const markdown = await source.inputValue();
  assert.equal(markdown, firstMarkdown + '\n#### ' + transcripts[1] + '\n');
  await screenshot(page, 'web-recording-final-markdown.png');
  save('web-recording.json', { rows, firstMarkdown, fastRelease:{ lastMove, releasedAt:[90, 0], calls:quickCalls },
    cancellation:{ jitterSamples:50, sampleMs:20, callsDuringJitter:cancelJitter, candidate:cancelState, candidateCalls:cancelCandidate, resultCalls:cancelResult },
    streaming:sessions.map(session => session.timeline), markdown, finalAudit });
});
