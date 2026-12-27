// Browser media playback and digital output. Physical audio is an opt-in test below.
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { after, before, test } = require('node:test');
const { promisify } = require('node:util');
const { chromium } = require('playwright');
const { streamUrl, installStreamingFixture, fixtureEvent, pcmWav } = require('./web-paired-gesture.acceptance.cjs');

const origin = process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8082';
const evidence = process.env.VOICE_GESTURE_EVIDENCE;
const realisticSpeech = process.env.VOICE_FEEDBACK_REAL_MIC_SOURCE;
const acousticSpeech = process.env.VOICE_G08_SPEECH_AIFF;
const browserDspControl = process.env.VOICE_G08_DSP_CONTROL ?? '';
const directOutput = process.env.VOICE_FEEDBACK_DIRECT_OUTPUT === '1';
const physicalOutput = directOutput || Boolean(realisticSpeech || acousticSpeech);
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const candidate = page => page.getByTestId('gesture-candidate');
const practiceCues = [
  ['gesture-near', 0.09, [660]], ['gesture-far', 0.208, [660, 880]],
  ['gesture-return', 0.09, [440]], ['gesture-cancel', 0.208, [320, 240]],
];
const recordingCues = [['voice-start', 0.125], ['voice-stop', 0.225], ['voice-success', 1.384375]];
let browser;

before(async () => {
  browser = await chromium.launch({
    channel: process.env.VOICE_BROWSER_CHANNEL ?? 'chrome',
    headless: !physicalOutput,
    ...(physicalOutput ? { ignoreDefaultArgs: ['--mute-audio'] } : {
      args: ['--mute-audio', '--use-fake-device-for-media-stream'],
    }),
  });
});
after(async () => { await browser?.close(); });

function save(name, data) {
  if (!evidence) return;
  mkdirSync(evidence, { recursive: true });
  writeFileSync(join(evidence, name), JSON.stringify({ browser: browser.version(), ...data }, null, 2) + '\n');
}

async function screenshot(page, name) {
  if (evidence) await page.screenshot({ path: join(evidence, name) });
}

async function open(t, { hasTouch = false, reject = false, record = true, configure = false, local = true, vibration = false, monitorPcm = false, dspControl = '' } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', hasTouch, serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await context.route('**/voice-input/receiver/binding', route => route.fulfill({ body:'null', contentType:'application/json' }));
  const transportErrors = [];
  const sessions = await installStreamingFixture(context, origin, transportErrors);
  t.after(() => assert.deepEqual(transportErrors, []));
  if (configure) await context.grantPermissions(['microphone'], { origin });
  await context.addInitScript(({ reject, record, vibration, monitorPcm, dspControl }) => {
    window.feedbackAudit = { media: [], vibrations: [], microphones: 0, inputs: [], screens: 0, pcmConnections: [], releases: [], moves: [] };
    const audit = window.feedbackAudit;
    const tracks = [];
    let lastMedia;
    document.addEventListener('pointermove', event => {
      if (event.buttons) audit.moves.push([performance.now(), event.clientX, event.clientY, event.pointerType]);
    }, true);
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async () => { audit.screens++; throw Error('Unexpected screen capture'); };
    navigator.mediaDevices.getUserMedia = async (...args) => {
      audit.microphones++;
      const requested = args[0];
      let applied = requested;
      if (dspControl === 'echo-off') {
        applied = {audio:{channelCount:{ideal:1}, echoCancellation:false, noiseSuppression:{ideal:true}}, video:false};
      } else if (dspControl === 'all-off') {
        applied = {audio:{channelCount:{ideal:1}, echoCancellation:false, noiseSuppression:false, autoGainControl:false}, video:false};
      }
      const stream = await gum(applied);
      const input = stream.getAudioTracks();
      const {echoCancellation, noiseSuppression, autoGainControl} = input[0].getSettings();
      audit.inputs.push({requested, applied, audio:input.length, video:stream.getVideoTracks().length,
        label: input[0].label, echoCancellation, noiseSuppression, autoGainControl});
      tracks.push(...stream.getAudioTracks());
      for (const track of stream.getAudioTracks()) {
        const stop = track.stop.bind(track);
        track.stop = () => {
          stop();
          audit.releases.push({at: performance.now(), state: track.readyState});
        };
      }
      return stream;
    };
    const connect = MediaStreamAudioSourceNode.prototype.connect;
    if (monitorPcm) window.feedbackPcm = [];
    MediaStreamAudioSourceNode.prototype.connect = function (destination, ...args) {
      if (destination instanceof AudioWorkletNode) {
        audit.pcmConnections.push(performance.now());
        if (monitorPcm) {
          const samples = [];
          window.feedbackPcm.push(samples);
          destination.port.addEventListener('message', ({data}) => {
            if (data instanceof ArrayBuffer) samples.push(btoa(String.fromCharCode(...new Uint8Array(data))));
          });
        }
      }
      return connect.call(this, destination, ...args);
    };
    if (vibration) Object.defineProperty(navigator, 'vibrate', { configurable:true, value(pattern) {
      if (pattern !== 0) audit.vibrations.push({ pattern, at: performance.now(), mediaEnded: lastMedia?.ended });
      return true;
    } });
    else delete Navigator.prototype.vibrate;
    const play = HTMLMediaElement.prototype.play;
    const analysers = new WeakMap();
    let audioContext;
    HTMLMediaElement.prototype.play = function () {
      const path = new URL(this.src).searchParams.get('unstable_path') ?? new URL(this.src).pathname;
      const asset = path.match(/((?:gesture|voice)-[\w-]+)(?:\.[a-f0-9]{32})?\.(?:wav|mp3)$/)?.[1];
      if (!asset) return play.call(this);
      lastMedia = this;
      const start = performance.now();
      const entry = { asset, start, clock: Date.now(), muted: this.muted, volume: this.volume,
        active: navigator.userActivation.isActive, liveTracks: tracks.filter(track => track.readyState === 'live').length,
        events: {}, signal: [] };
      audit.media.push(entry);
      if (reject === true || reject === asset) {
        entry.error = 'NotAllowedError';
        return Promise.reject(new DOMException('UI acceptance rejects playback', 'NotAllowedError'));
      }
      const media = this;
      const capture = () => {
        if (media.paused || media.ended) return;
        const analyser = analysers.get(media);
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        const peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
        const spectrum = new Float32Array(analyser.frequencyBinCount);
        analyser.getFloatFrequencyData(spectrum);
        const bin = spectrum.reduce((max, x, i) => x > spectrum[max] ? i : max, 1);
        entry.signal.push({ time: media.currentTime, peak, hz: bin * audioContext.sampleRate / analyser.fftSize });
        requestAnimationFrame(capture);
      };
      if (record) {
        audioContext ??= new AudioContext();
        if (audioContext.state === 'suspended') void audioContext.resume();
        if (!analysers.has(media)) {
          const analyser = audioContext.createAnalyser();
          analyser.fftSize = 2048;
          analyser.smoothingTimeConstant = 0;
          audioContext.createMediaElementSource(media).connect(analyser).connect(audioContext.destination);
          analysers.set(media, analyser);
        }
      }
      const events = new AbortController();
      for (const type of ['loadeddata', 'playing', 'pause', 'ended', 'error']) {
        media.addEventListener(type, () => {
          entry.events[type] = { afterMs: performance.now() - start, time: media.currentTime, duration: media.duration };
          if (type === 'playing' && record) requestAnimationFrame(capture);
          if (type === 'ended' || type === 'error' || (type === 'pause' && !media.ended)) events.abort();
        }, { once: true, signal: events.signal });
      }
      const pending = play.call(media);
      pending.then(() => { entry.resolved = true; }, error => { entry.error = error.name; events.abort(); });
      return pending;
    };
  }, { record, reject, vibration, monitorPcm, dspControl });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const consoleErrors = [];
  page.on('pageerror', error => consoleErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' || message.text().startsWith('[voice-feedback]')) consoleErrors.push(message.text());
  });
  await page.goto(origin, { timeout: 60000 });
  await button(page, '编辑文稿').click({ trial: true });
  if (local) {
    await button(page.getByTestId('app-toolbar'), '展开右侧设备').click();
    await button(page.getByTestId('device-rail'), '本地文稿').click();
    await button(page.getByTestId('app-toolbar'), '收起右侧设备').click();
  }
  return { page, consoleErrors, sessions };
}

async function preferences(page) {
  await button(page, '打开设置').click();
  const dialog = page.getByRole('dialog', { name: '设置', exact: true });
  await button(dialog, '偏好设置').click();
  await dialog.getByRole('heading', { name: '输入反馈', exact: true }).waitFor();
  return dialog;
}

async function configureSpeech(page, endpoint = streamUrl) {
  await button(page, '打开设置').click();
  const setup = page.getByRole('dialog', { name: '设置', exact: true });
  await button(setup, '更改地址').click();
  await setup.getByRole('textbox', { name: '识别服务地址' }).fill(endpoint);
  await button(setup, '应用地址').click();
  await setup.getByRole('switch', { name: '授权此识别服务' }).click();
  await button(setup, '关闭').click();
}

async function setting(dialog, name, value) {
  const toggle = dialog.getByRole('switch', { name, exact: true });
  if (await toggle.isChecked() !== value) await toggle.click();
  assert.equal(await toggle.isChecked(), value);
}

const audit = page => page.evaluate(() => window.feedbackAudit);
const waitForEnd = (page, index) => page.waitForFunction(i => window.feedbackAudit.media[i]?.events.ended, index);

function checkPlayback(entry, [asset, duration, tones], record = true) {
  assert.equal(entry.asset, asset);
  assert.equal(entry.muted, false);
  assert.equal(entry.volume, 1);
  assert.equal(entry.resolved, true);
  assert.ok(entry.events.playing);
  assert.ok(Math.abs(entry.events.ended.time - duration) < 0.015);
  assert.ok(entry.events.ended.afterMs < duration * 1000 + 700, JSON.stringify(entry.events));
  if (!record) return;
  assert.ok(entry.signal.some(frame => frame.peak > 0.01), asset + ' decoded silence');
  if (tones) for (const [i, hz] of tones.entries()) {
    assert.ok(entry.signal.some(frame => frame.peak > 0.01 && Math.abs(frame.hz - hz) < 55 &&
      (i === 0 ? frame.time < 0.09 : frame.time >= 0.118)), asset + ' missing ' + hz + ' Hz: ' + JSON.stringify(entry.signal));
  }
}

test('starting without a computer or local selection produces one decoded failure sound', async t => {
  const { page, consoleErrors } = await open(t, { local:false });
  const pane = page.getByTestId('voice-transcript');
  await page.getByTestId('app-toolbar').getByText('电脑未配对', { exact:true }).waitFor();
  const handle = await page.getByTestId('gesture-handle').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await pane.getByText(/请先配对电脑，或选择本地文稿/).waitFor();
  await waitForEnd(page, 0);
  await page.mouse.up();
  const result = await audit(page);
  assert.equal(result.media.length, 1);
  assert.equal(result.microphones, 0);
  assert.equal(result.media[0].liveTracks, 0);
  checkPlayback(result.media[0], ['voice-failure', 0.39175]);
  assert.deepEqual(consoleErrors, []);
  save('web-unpaired-decoded-failure.json', { ...result, physicalOutput:false, consoleErrors });
});

test('missing and unauthorized recognition each play one failure before release', async t => {
  const { page, consoleErrors } = await open(t);
  for (const [index, reason] of ['识别服务尚未配置', '识别服务未授权'].entries()) {
    const handle = await page.getByTestId('gesture-handle').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.getByTestId('voice-transcript').getByText('未开始录音 · ' + reason, { exact: true }).waitFor();
    await waitForEnd(page, index);
    await page.waitForTimeout(650);
    await screenshot(page, 'asr-blocked-held-' + index + '.png');
    await page.mouse.up();
    const dialog = page.getByRole('dialog', { name: '设置', exact: true });
    assert.equal(await dialog.count(), 0);
    const result = await audit(page);
    assert.equal(result.microphones, 0);
    assert.equal(result.media.length, index + 1);
    assert.equal(result.media[index].liveTracks, 0);
    checkPlayback(result.media[index], ['voice-failure', 0.39175]);
    if (index === 0) {
      await button(page, '打开语音设置').click();
      await dialog.waitFor();
      await button(dialog, '更改地址').click();
      await dialog.getByRole('textbox', { name: '识别服务地址' }).fill(streamUrl);
      await button(dialog, '应用地址').click();
      await button(dialog, '关闭').click();
    }
  }
  assert.deepEqual(consoleErrors, []);
  save('web-asr-blocked-decoded-failure.json', { ...await audit(page), physicalOutput: false });
});

test('an unreachable saved stream stays out of capture and quick release cancels a late handshake', async t => {
  const { page, sessions } = await open(t, {configure:true});
  // Playwright opens intercepted sockets immediately. Control only this preflight socket's handshake here.
  await page.evaluate(endpoint => {
    const NativeWebSocket = window.WebSocket;
    window.handshakeAttempts = [];
    window.WebSocket = class extends NativeWebSocket {
      constructor(url, protocols) {
        if (url !== endpoint) return new NativeWebSocket(url, protocols);
        const socket = { readyState:NativeWebSocket.CONNECTING, closed:false,
          close() { this.closed = true; this.readyState = NativeWebSocket.CLOSED; },
        };
        window.handshakeAttempts.push(socket);
        return socket;
      }
    };
  }, streamUrl);
  await configureSpeech(page);
  const pane = page.getByTestId('voice-transcript');
  const handle = page.getByTestId('gesture-handle');
  async function hold(index) {
    const {x, y, width, height} = await handle.boundingBox();
    await page.mouse.move(x+width/2, y+height/2);
    await page.mouse.down();
    await pane.getByText('正在连接语音服务…', {exact:true}).waitFor();
    await page.waitForFunction(i => window.handshakeAttempts.length === i + 1, index);
  }
  await hold(0);
  await screenshot(page, 'asr-service-checking-held.png');
  assert.deepEqual((await audit(page)).media, []);
  await page.evaluate(() => window.handshakeAttempts[0].onerror(new Event('error')));
  const unreachable = pane.getByText('未开始录音 · 语音服务无法连接，请检查设置', {exact:true});
  await unreachable.waitFor();
  await waitForEnd(page, 0);
  await screenshot(page, 'asr-service-unreachable-held.png');
  await page.mouse.up();
  await hold(1);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => {
    const socket = window.handshakeAttempts[1];
    const state = [socket.closed, socket.onopen];
    socket.onopen?.(new Event('open'));
    return state;
  }), [true, null], 'Release closes the pending socket and removes its open handler');
  await unreachable.waitFor();
  const result = await audit(page);
  assert.equal(result.microphones, 0);
  assert.equal(result.media.length, 1);
  checkPlayback(result.media[0], ['voice-failure', 0.39175]);
  await page.getByTestId('draft-pane').getByText('文稿为空', {exact:true}).waitFor();
  await screenshot(page, 'asr-service-unreachable-released.png');

  await hold(2);
  await waitForEnd(page, 1);
  assert.equal((await audit(page)).microphones, 0);
  await screenshot(page, 'asr-service-timeout-held.png');
  await page.mouse.up();
  assert.equal((await audit(page)).media.length, 2);
  assert.equal(sessions.length, 0);
  assert.deepEqual(await page.evaluate(() => window.handshakeAttempts.map(socket => socket.closed)), [true, true, true]);
  save('web-asr-service-unreachable.json', {...result, handshakeAttempts:3});
});

test('a refused streaming handshake gives feedback before opening the microphone', async t => {
  const {page} = await open(t, {configure:true});
  // The test server on this local port serves plain HTTP, so its TLS upgrade fails.
  const refusedUrl = 'wss://' + new URL(origin).host + '/refused-stream';
  await page.routeWebSocket(refusedUrl, socket => { socket.connectToServer(); });
  await configureSpeech(page, refusedUrl);
  const handle = await page.getByTestId('gesture-handle').boundingBox();
  await page.mouse.move(handle.x+handle.width/2, handle.y+handle.height/2);
  await page.mouse.down();
  await page.getByTestId('voice-transcript').getByText('未开始录音 · 语音服务无法连接，请检查设置', {exact:true}).waitFor();
  await waitForEnd(page, 0);
  await screenshot(page, 'asr-stream-handshake-refused-held.png');
  await page.mouse.up();
  const result = await audit(page);
  assert.equal(result.microphones, 0);
  assert.deepEqual(result.media.map(entry => entry.asset), ['voice-failure']);
  checkPlayback(result.media[0], ['voice-failure', 0.39175]);
  save('web-asr-stream-handshake-refused.json', result);
});

test('feedback previews respect switches without starting capture and preferences persist', async t => {
  const { page, consoleErrors } = await open(t, { record: false });
  let dialog = await preferences(page);
  await dialog.getByRole('radiogroup', { name: '界面语言', exact: true })
    .getByRole('radio', { name: '跟随系统', exact: true }).waitFor();
  await dialog.getByRole('radiogroup', { name: '识别语言', exact: true })
    .getByRole('radio', { name: '中文', exact: true }).waitFor();

  await setting(dialog, '方向文字', false);
  await setting(dialog, '远档双短震', true);
  await setting(dialog, '震动反馈', false);
  assert.equal(await dialog.getByRole('switch', { name: '远档双短震', exact: true }).count(), 0);
  await setting(dialog, '识别提示音', false);
  const preview = button(dialog, '试听：近档');
  const status = dialog.getByTestId('feedback-preview-status');
  await preview.click();
  await status.getByText(/提示音与震动均已关闭。请开启.*识别提示音/).waitFor();
  assert.deepEqual((await audit(page)).media, []);
  await setting(dialog, '识别提示音', true);
  await preview.click();
  await status.getByText('试听：近档').waitFor();
  await waitForEnd(page, 0);
  assert.equal((await audit(page)).media[0].asset, 'gesture-near');
  await setting(dialog, '震动反馈', true);
  assert.equal(await dialog.getByRole('switch', { name: '远档双短震', exact: true }).isChecked(), true);

  await setting(dialog, '识别提示音', false);
  await button(dialog, '关闭').click();
  await dialog.waitFor({ state: 'hidden' });
  const { media, microphones } = await audit(page);
  assert.equal(media.length, 1);
  assert.equal(microphones, 0);
  assert.deepEqual(consoleErrors, []);

  await page.reload();
  await button(page, '编辑文稿').click({ trial: true });
  dialog = await preferences(page);
  for (const [name, checked] of [['方向文字', false], ['识别提示音', false], ['震动反馈', true], ['远档双短震', true]]) {
    assert.equal(await dialog.getByRole('switch', { name, exact: true }).isChecked(), checked, name);
  }
});

const previewCues = [
  ['近档', ...practiceCues[0]], ['远档', ...practiceCues[1]], ['退档', ...practiceCues[2]], ['取消候选', ...practiceCues[3]],
  ['开始录音', ...recordingCues[0]], ['结束录音', ...recordingCues[1]], ['本地完成', ...recordingCues[2]],
  ['电脑完成', 'voice-computer', 0.265], ['失败', 'voice-failure', 0.39175], ['待确认', 'voice-pending', 0.345],
  ['取消结果', 'voice-cancel', 0.285],
];
const audioOnly = new Set(['电脑完成', '失败', '待确认']);
for (const [sound, haptic] of [[true, true], [true, false], [false, true], [false, false]]) {
  const name = (sound ? 'sound' : 'muted') + '-' + (haptic ? 'haptic' : 'quiet');
  test('SF04 eleven previews with saved preferences ' + name, async t => {
    const { page, consoleErrors } = await open(t, { vibration: true });
    let dialog = await preferences(page);
    await setting(dialog, '识别提示音', sound);
    await setting(dialog, '震动反馈', haptic);
    await page.reload();
    await button(page, '编辑文稿').click({ trial:true });
    dialog = await preferences(page);
    for (const [label, value] of [['识别提示音', sound], ['震动反馈', haptic]]) {
      assert.equal(await dialog.getByRole('switch', { name:label, exact:true }).isChecked(), value);
    }
    const mutations = [];
    page.on('request', req => { if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method())) mutations.push(req.method()); });
    const status = dialog.getByTestId('feedback-preview-status');
    const outcomes = [];
    assert.equal(await dialog.getByRole('button', { name:/^试听：/ }).count(), previewCues.length);
    for (const [index, [label, asset, duration]] of previewCues.entries()) {
      const before = await audit(page);
      await button(dialog, '试听：' + label).click();
      if (sound) await waitForEnd(page, index);
      else await status.getByText(/请开启.*识别提示音/).waitFor();
      await page.waitForTimeout(145);
      const result = await audit(page);
      assert.equal(result.media.length, sound ? index + 1 : 0, label);
      if (sound) checkPlayback(result.media[index], [asset, duration]);
      assert.equal(result.microphones, 0);
      assert.deepEqual(result.pcmConnections, []);
      const vibrations = result.vibrations.slice(before.vibrations.length);
      if (!haptic || audioOnly.has(label)) assert.deepEqual(vibrations, [], label);
      else if (label === '近档') assert.ok(vibrations.length > 0, 'gesture vibration control');
      outcomes.push({label, asset:sound ? asset : null, vibrations});
      if (label === '待确认') await screenshot(page, 'previews-' + name + '.png');
    }
    await button(dialog, '关闭').click();
    await page.getByTestId('draft-pane').getByText('文稿为空', {exact:true}).waitFor();
    assert.deepEqual(mutations, []);
    assert.deepEqual(consoleErrors, []);
    save('previews-' + name + '.json', {sound, haptic, outcomes, ...await audit(page), mutations, physicalOutput:false, simulatedVibration:true});
  });
}

test('SF04 rejected failure preview explains recovery and never substitutes vibration', async t => {
  const {page} = await open(t, {reject:'voice-failure', vibration:true});
  const dialog = await preferences(page);
  await setting(dialog, '识别提示音', true);
  await setting(dialog, '震动反馈', true);
  await button(dialog, '试听：失败').click();
  await dialog.getByTestId('feedback-preview-status').getByText(/提示音播放失败。请检查媒体音量/).waitFor();
  await screenshot(page, 'preview-blocked.png');
  await button(dialog, '试听：电脑完成').click();
  await waitForEnd(page, 1);
  await page.waitForTimeout(150);
  const result = await audit(page);
  assert.equal(result.media[0].error, 'NotAllowedError');
  assert.equal(result.media.length, 2);
  checkPlayback(result.media[1], ['voice-computer', 0.265]);
  assert.deepEqual(result.vibrations, []);
  assert.equal(result.microphones, 0);
  save('preview-blocked.json', result);
});

for (const hasTouch of [false, true]) test('practice audio through ' + (hasTouch ? 'trusted touchscreen input' : 'mouse input'), async t => {
  const record = !directOutput;
  const { page, consoleErrors } = await open(t, { hasTouch, record });
  await configureSpeech(page);
  const handle = await page.getByTestId('gesture-handle').boundingBox();
  const x = Math.round(handle.x + handle.width / 2), y = Math.round(handle.y + handle.height / 2);
  const cdp = hasTouch && await page.context().newCDPSession(page);
  async function pointer(type, dx = 0, dy = 0) {
    if (cdp) return cdp.send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[type],
      touchPoints: type === 'up' ? [] : [{ x: x + dx, y: y + dy }] });
    if (type !== 'up') await page.mouse.move(x + dx, y + dy);
    if (type === 'down') await page.mouse.down();
    if (type === 'up') await page.mouse.up();
  }
  await pointer('down');
  assert.equal((await audit(page)).media.length, 0);
  await pointer('move', 46);
  await waitForEnd(page, 0);
  await candidate(page).getByText(/^H3/).waitFor();
  assert.equal(await candidate(page).locator('[aria-live="polite"]').count(), 1);
  await pointer('move', 85);
  await waitForEnd(page, 1);
  await pointer('move', 69);
  await pointer('move', 60);
  await waitForEnd(page, 2);
  await pointer('move', 42, 12);
  await pointer('move', 37, 32);
  await pointer('move', 45, 8);
  await page.waitForTimeout(190);
  await pointer('move', 0, -95);
  await candidate(page).getByText(/无录音可取消/).waitFor();
  await waitForEnd(page, 3);
  await screenshot(page, hasTouch ? 'web-touch-cancel-candidate.png' : 'web-mouse-cancel-candidate.png');
  await pointer('up');
  await candidate(page).waitFor({ state: 'hidden' });
  await page.getByTestId('draft-pane').getByText('文稿为空', { exact: true }).waitFor();
  assert.equal(await page.getByText('已取消本段', { exact: true }).count(), 0);
  const result = await audit(page);
  save(hasTouch ? 'web-touch-playback.json' : 'web-mouse-playback.json', { physicalOutput, ...result, consoleErrors });
  assert.deepEqual(result.media.map(entry => entry.asset), practiceCues.map(([asset]) => asset));
  result.media.forEach((entry, i) => checkPlayback(entry, practiceCues[i], record));
  assert.equal(result.microphones, 0);
  assert.deepEqual(consoleErrors, []);
});

test('rejected practice playback without vibration leaves a live status and candidate', async t => {
  const { page, consoleErrors } = await open(t, { reject: true });
  await configureSpeech(page);
  assert.equal(await page.evaluate(() => typeof navigator.vibrate), 'undefined');
  const board = await page.getByTestId('gesture-board').boundingBox();
  const x = board.x + board.width / 2, y = board.y + board.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y);
  const status = page.getByText('提示音播放失败。请检查媒体音量和声音输出设备，然后重试。', { exact: true });
  await status.waitFor();
  assert.equal(await status.getAttribute('aria-live'), 'polite');
  await candidate(page).locator('[aria-live="polite"]').getByText(/^H3/).waitFor();
  await page.mouse.up();
  await candidate(page).waitFor({ state: 'hidden' });
  const result = await audit(page);
  assert.deepEqual(result.media.map(({ asset, error }) => [asset, error]), [['gesture-near', 'NotAllowedError']]);
  assert.equal(result.microphones, 0);
  save('web-playback-rejection.json', { ...result, consoleErrors });
});

test('Web microphone check shows the last actual input and handles unknown DSP without requesting playback audio', {skip:physicalOutput}, async t => {
  const {page,consoleErrors}=await open(t,{configure:true,local:false});
  await page.evaluate(()=>{
    const media=navigator.mediaDevices, gum=media.getUserMedia.bind(media);
    window.checkedInputs=[];
    media.getUserMedia=async constraints=>{
      const stream=await gum(constraints);
      const track=stream.getAudioTracks()[0];
      const index=window.checkedInputs.length;
      window.checkedInputs.push(track);
      Object.defineProperty(track,'label',{value:index ? '' : 'USB Mic'});
      track.getSettings=()=>index ? {} : {echoCancellation:'all'};
      return stream;
    };
  });
  await button(page,'打开设置').click();
  const dialog=page.getByRole('dialog',{name:'设置',exact:true});
  assert.equal((await audit(page)).microphones,0);
  const input=dialog.getByTestId('microphone-input');
  await button(dialog,'检查麦克风').click();
  await input.getByText(/USB Mic/).waitFor();
  assert.match(await input.innerText(),/回声消除已开启/);
  await input.scrollIntoViewIfNeeded();
  await screenshot(page,'input-echo.png');
  await button(dialog,'检查麦克风').click();
  await input.getByText(/浏览器未提供名称/).waitFor();
  assert.match(await input.innerText(),/未确认回声消除/);
  await input.scrollIntoViewIfNeeded();
  await screenshot(page,'input-unknown.png');
  await page.evaluate(()=>{
    const media=navigator.mediaDevices, gum=media.getUserMedia.bind(media);
    media.getUserMedia=async constraints=>{
      const stream=await gum(constraints);
      const extra=stream.getAudioTracks()[0].clone();
      window.checkedInputs.push(extra);
      stream.addTrack(extra);
      return stream;
    };
  });
  await button(dialog,'检查麦克风').click();
  await dialog.getByText('麦克风无法使用',{exact:true}).waitFor();
  assert.equal(await input.count(),0);
  assert.deepEqual(await page.evaluate(()=>window.checkedInputs.map(track=>track.readyState)),Array(4).fill('ended'));
  const result=await audit(page);
  assert.equal(result.microphones,3);
  assert.equal(result.screens,0);
  assert.deepEqual(result.pcmConnections,[]);
  assert.ok(result.media.every(entry=>entry.asset==='voice-failure' && entry.liveTracks===0));
  assert.deepEqual(consoleErrors,[]);
  save('input-check.json',result);
});

test('rejected Web start playback still allows PCM capture and releases the track', { skip: physicalOutput }, async t => {
  const { page, sessions } = await open(t, { configure: true, reject: 'voice-start', record: false });
  await configureSpeech(page);
  const handle = await page.getByTestId('gesture-handle').boundingBox();
  const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.getByTestId('voice-transcript').getByText('录音中', { exact: true }).waitFor();
    assert.equal(sessions.length, 1);
    await fixtureEvent(sessions[0].pcm, 'first PCM after rejected playback');
    const result = await audit(page);
    assert.deepEqual(result.media.map(({ asset, error }) => [asset, error]), [['voice-start', 'NotAllowedError']]);
    assert.equal(result.pcmConnections.length, 1);
    await page.mouse.move(x, y - 90);
    await candidate(page).getByText(/松手取消/).waitFor();
  } finally {
    await page.mouse.up();
  }
  await page.getByTestId('voice-transcript').getByText('已取消本段', { exact: true }).waitFor();
  await waitForEnd(page, 1);
  await fixtureEvent(sessions[0].closed, 'canceled connection to close');
  assert.equal(sessions[0].timeline.stopMarkers, 0);
  assert.deepEqual((await audit(page)).media.map(entry => [entry.asset, entry.liveTracks]), [['voice-start', 1], ['voice-cancel', 0]]);
});

for (const physical of [false, true]) test(physical
  ? 'physical Web microphone contains the test speech and releases before result sounds'
  : 'Chromium fake microphone supplies PCM and releases before browser result playback', {
  skip: physical ? !realisticSpeech : physicalOutput,
}, async t => {
  const { page, consoleErrors, sessions } = await open(t, { configure: true, record: !physical });
  const transcript = physical ? '实麦轨迹样例' : '假设备轨迹样例';
  const evidenceName = physical ? 'web-physical-mic' : 'web-fake-mic-playback';
  await configureSpeech(page);
  const handle = await page.getByTestId('gesture-handle').boundingBox();
  const x = Math.round(handle.x + handle.width / 2), y = Math.round(handle.y + handle.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.getByTestId('voice-transcript').getByText('录音中', { exact: true }).waitFor();
  for (const [dx, label] of [[45, /^H3/], [85, /^H4/], [60, /^H3/], [-49, /^H2/]]) {
    await page.mouse.move(x + dx, y);
    await candidate(page).getByText(label).waitFor();
    await page.waitForTimeout(290);
  }
  assert.deepEqual((await audit(page)).media.map(entry => entry.asset), ['voice-start']);
  if (physical) await promisify(execFile)('afplay', [realisticSpeech]);
  else await page.waitForTimeout(400); // Let the AudioWorklet accumulate at least 1.3 s of fake PCM.
  assert.equal(sessions.length, 1);
  const [session] = sessions;
  await fixtureEvent(session.pcm, 'first PCM frame');
  const caption = page.getByTestId('voice-transcript');
  for (const text of [transcript.slice(0, 4), transcript]) {
    session.reply(text);
    await caption.getByText(text, { exact:true }).waitFor();
  }
  await page.getByTestId('draft-pane').getByText('文稿为空', { exact:true }).waitFor();
  assert.equal(session.timeline.stopMarkers, 0);
  await page.mouse.up();
  await fixtureEvent(session.stop, 'stop marker');
  assert.deepEqual((await audit(page)).releases.map(release => release.state), ['ended']);
  await page.getByTestId('draft-pane').getByText('文稿为空', { exact:true }).waitFor();
  session.reply(transcript, true);
  await fixtureEvent(session.closed, 'completed connection to close');
  assert.equal(sessions.length, 1);
  const wav = pcmWav(session.audio());
  await page.getByTestId('draft-pane').getByText(transcript, { exact: true }).waitFor();
  await waitForEnd(page, 2);
  const result = await audit(page);
  assert.deepEqual(result.media.map(entry => [entry.asset, entry.liveTracks]), [['voice-start', 1], ['voice-stop', 0], ['voice-success', 0]]);
  result.media.forEach((entry, i) => checkPlayback(entry, recordingCues[i], !physical));
  const start = result.media[0];
  assert.equal(result.pcmConnections.length, 1);
  assert.ok(result.pcmConnections[0] >= start.start + start.events.ended.afterMs + 95);
  assert.equal(result.microphones, 1);
  assert.equal(result.screens,0);
  const [input]=result.inputs;
  assert.equal(input.audio,1);
  assert.equal(input.video,0);
  assert.deepEqual(input.requested,{audio:{channelCount:{ideal:1},echoCancellation:{ideal:true},
    noiseSuppression:{ideal:true},advanced:[{echoCancellation:'all'}]},video:false});
  assert.deepEqual(consoleErrors, []);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  const frames = { sampleRate: wav.readUInt32LE(24), duration: (wav.length - 44) / (wav.readUInt32LE(24) * 2) };
  assert.equal(frames.sampleRate, 16000);
  assert.ok(frames.duration > 1.3);
  const peaks = [];
  for (let start = 44; start + 3200 < wav.length; start += 3200) {
    let peak = 0;
    for (let offset = start; offset < start + 3200; offset += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(offset)));
    peaks.push(peak);
  }
  assert.ok(Math.max(...peaks) > 200, 'The WSS stream should contain non-silent PCM');
  save(evidenceName + '.json', { physical, stubbedFinal: transcript, ...result, ...frames, peaksEvery100Ms: peaks, streaming:session.timeline, consoleErrors });
  if (evidence) writeFileSync(join(evidence, evidenceName + '.wav'), wav);
});

test('physical G08 Web controls use microphone PCM and local SenseVoice', {
  skip: !acousticSpeech, timeout: 150_000,
}, async t => {
  assert.ok(evidence && process.env.VOICE_G08_DECODER_PYTHON && process.env.VOICE_G08_REFERENCE);
  assert.ok(['', 'echo-off', 'all-off'].includes(browserDspControl));
  const exec = promisify(execFile);
  const capture = join(__dirname, '../../../docs/voice-input-visual-design/feedback/capture');
  const cat = join(capture, '../cat-voice/calls.wav');
  const reference = process.env.VOICE_G08_REFERENCE;
  const {page, consoleErrors, sessions} = await open(t, {configure:true, record:false, monitorPcm:true, dspControl:browserDspControl});
  const pane = page.getByTestId('voice-transcript');
  const draft = page.getByTestId('draft-pane');
  const mutations = [], bindingChecks = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'POST' || !path.startsWith('/voice-input/receiver/')) return;
    (path === '/voice-input/receiver/binding' ? bindingChecks : mutations).push(path);
  });
  const decode = async wav => {
    const {stdout} = await exec(process.env.VOICE_G08_DECODER_PYTHON, [join(capture, 'replay.py'),
      '--feature-python', process.env.VOICE_G08_FEATURE_PYTHON ?? '/usr/bin/python3', '--decode-wav', wav],
    {timeout: 15_000});
    return JSON.parse(stdout);
  };
  await configureSpeech(page);
  // Run the optional diagnostic in a fresh context with different getUserMedia constraints.
  const scenarios = browserDspControl ? [{id:'clean-' + browserDspControl, feedback:false, speechGain:1}] : [
    {id:'silence', feedback:false},
    {id:'background-only', feedback:true, background:true},
    {id:'clean', feedback:false, speechGain:1},
    {id:'weak-clean', feedback:false, speechGain:.25},
    {id:'weak-mixed', feedback:true, speechGain:.25, background:true, stopButton:true},
  ];
  const results = [];
  for (const [index, scenario] of scenarios.entries()) {
    const current = {...scenario, reference:scenario.speechGain ? reference : ''};
    const prefs = await preferences(page);
    await setting(prefs, '识别提示音', scenario.feedback);
    await button(prefs, '关闭').click();
    current.before = (await draft.innerText()).trim();
    const before = await audit(page);
    if (scenario.stopButton) await page.getByTestId('voice-pane').press('Enter');
    else {
      const box = await page.getByTestId('gesture-handle').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
    }
    await pane.getByText('录音中', {exact:true}).waitFor();
    await page.waitForFunction(n => window.feedbackAudit.pcmConnections.length === n, index + 1);
    const mark = () => page.evaluate(() => performance.now());
    current.playback = {invoked:await mark()};
    const sources = [];
    if (scenario.speechGain) sources.push(exec('/usr/bin/afplay', ['-v', String(scenario.speechGain), acousticSpeech], {timeout:12000}));
    if (scenario.background) sources.push(exec('/usr/bin/afplay', ['-v', '1', cat], {timeout:12000}));
    if (sources.length) await Promise.all(sources);
    else await page.waitForTimeout(2400);
    current.playback.returned = await mark();
    await page.waitForTimeout(250);
    const session = sessions[index];
    assert.ok(session);
    await fixtureEvent(session.pcm, 'first physical PCM frame');
    // The local decoder probes a captured prefix while the microphone is still live.
    // A normal stop returns that result on the existing socket without a second decode.
    const prefix = join(evidence, scenario.id + '-stream-prefix.wav');
    writeFileSync(prefix, pcmWav(session.audio()));
    current.decode = await decode(prefix);
    current.response = current.decode.event === '<|Speech|>' && current.decode['windows_ge_0.7'] > 0 ? current.decode.raw_text : '';
    if (current.response) {
      session.reply(current.response);
      await pane.getByText(current.response, {exact:true}).waitFor();
    }
    if (scenario.stopButton) await button(page, '停止').click();
    else await page.mouse.up();
    await page.waitForFunction(n => window.feedbackAudit.releases.length === n, index + 1);
    // The browser can discard quiet audio without asking the peer to finalize.
    await fixtureEvent(Promise.race([session.stop, session.closed]), 'physical stream stop or quiet cancellation');
    if (session.timeline.stopMarkers) session.reply(current.response, true);
    await fixtureEvent(session.closed, 'physical stream to close');
    current.streaming = session.timeline;
    try {
      await page.waitForFunction(previous => {
        const status = document.querySelector('[data-testid="voice-transcript"]')?.textContent ?? '';
        const text = document.querySelector('[data-testid="draft-pane"]').innerText.trim();
        return /未识别到内容|识别未完成|识别超时/.test(status) || text !== previous;
      }, current.before, {timeout:16_000});
      if (scenario.feedback) await waitForEnd(page, before.media.length + 2);
    } catch (error) {
      current.uiError = String(error);
    }
    current.after = (await draft.innerText()).trim();
    const after = await audit(page);
    current.timeline = {input:after.inputs[index], pcm:after.pcmConnections[index], release:after.releases[index],
      media:after.media.slice(before.media.length), screens:after.screens};
    current.modalCount = await page.getByRole('dialog').count();
    current.status = await pane.innerText().catch(() => null);
    const chunks = await page.evaluate(i => window.feedbackPcm[i], index);
    const pcm = Buffer.concat(chunks.map(part => Buffer.from(part, 'base64')));
    writeFileSync(join(evidence, scenario.id + '.wav'), pcmWav(pcm));
    const transported = session.audio();
    assert.ok(transported.length > 0 && transported.length <= pcm.length, scenario.id);
    assert.deepEqual(transported, pcm.subarray(0, transported.length), scenario.id + ' worklet PCM matches WSS');
    if (current.streaming.stopMarkers) assert.equal(transported.length, pcm.length, scenario.id);
    current.rawFinalMatchesReference = current.response === current.reference;
    current.draftUnchanged = current.after === current.before;
    results.push(current);
    await screenshot(page, scenario.id + '.png');
    save('g08-controls.json', {results, mutations, bindingChecks, consoleErrors, reference, browserDspControl});
  }
  assert.equal(sessions.length, scenarios.length);
  const beforeReload = (await draft.innerText()).trim();
  await page.reload();
  await button(page, '编辑文稿').click({trial:true});
  const afterReload = (await draft.innerText()).trim();
  save('g08-controls.json', {results, mutations, bindingChecks, consoleErrors, reference, browserDspControl, beforeReload, afterReload});
  assert.deepEqual(mutations, []);
  assert.equal(afterReload, beforeReload);
  for (const row of results) {
    if (row.response) assert.equal(row.streaming.stopMarkers, 1, row.id);
    assert.equal(row.uiError, undefined, row.id);
    assert.equal(row.modalCount, 0, row.id);
    assert.equal(row.timeline.input.audio, 1, row.id);
    if (browserDspControl) assert.equal(row.timeline.input.echoCancellation, false, row.id);
    assert.equal(row.timeline.screens, 0, row.id);
    assert.equal(row.timeline.release.state, 'ended', row.id);
    assert.ok(row.timeline.pcm <= row.playback.invoked && row.playback.returned < row.timeline.release.at, row.id);
    assert.deepEqual(row.timeline.media.map(cue => [cue.asset, cue.liveTracks]), row.feedback
      ? [['voice-start', 1], ['voice-stop', 0], [row.reference ? 'voice-success' : 'voice-failure', 0]] : [], row.id);
    if (row.feedback) {
      const [start] = row.timeline.media;
      assert.ok(row.timeline.pcm >= start.start + start.events.ended.afterMs + 95, row.id);
    }
    assert.equal(row.draftUnchanged, !row.reference, row.id + ' draft disposition');
  }
  // Keep raw decoding failures visible even when the app prevented a write.
  assert.deepEqual(results.map(row => [row.id, row.response]), results.map(row => [row.id, row.reference]));
});
