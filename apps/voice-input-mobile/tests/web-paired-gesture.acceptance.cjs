// From apps/voice-input-mobile, start Expo with: npm run web -- 8356 8357
// With Playwright and Chromium available (NODE_PATH works, VOICE_BROWSER_CHANNEL=chrome selects system Chrome):
// node tests/web-paired-gesture.acceptance.cjs writes evidence to a new temporary directory.
// VOICE_WEB_ORIGIN overrides the Expo URL. The HTML server uses a separate ephemeral loopback port.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdir, mkdtemp, readFile, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');

const expo = new URL(process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8356');
const streamUrl = 'wss://paired-asr.example.test/online';
const viewports = [{ width:390, height:844 }, { width:320, height:568 }, { width:844, height:390 }];
const coverage = [
  { case:'Live H2 subtitle', html:'Built-in mock text while held', expo:'Fake browser microphone, PCM and two intercepted FunASR WSS snapshots before mouse release' },
  { case:'Old failed recognition', html:'Delayed failure arrives during the next H2 hold', expo:'Second capture is gated while the earlier stream awaits a final result; concurrent old-result UI unverified' },
  { case:'Old unknown outcome', html:'Unverified by this replay', expo:'Unverified by this replay' },
  { case:'Pending H2 recovery', html:'Mock local save failure and explicit retry after reload', expo:'Injected first local write failure; recover persisted recognized text through the Web UI after reload' },
  { case:'Pending native recording recovery', html:'Unverified', expo:'Unverified: saved PCM, native recovery and physical-device behavior require the separate Android run' },
];
const labels = {
  plain:/普通文字|普通段/, h1:/H1/, h2:/H2/, h3:/H3/, h4:/H4/, nl:/^换行/,
  nn:/双换行/, list:/列表/, todo:/待办/, quote:/引用/, bold:/加粗/, cancel:/取消本段/,
};
const lineStyles = { plain:['dashed', 'dashed'], near:['solid', 'dashed'], far:['solid', 'solid'], cancel:['dashed', 'solid'] };
const sweep = [
  ['center', 0, 0, 'plain', true], ['right-near', 45, 0, 'h3', true], ['right-far', 80, 0, 'h4', true],
  ['right-hysteresis', 69, 0, 'h4'], ['right-return', 60, 0, 'h3'], ['left-near', -45, 0, 'h2', true],
  ['return-center', 0, 0, 'plain', true], ['left-near-again', -50, 0, 'h2'],
];
const directions = [
  ['left-far', -82, 0, 'h1', true], ['left-hysteresis', -69, 0, 'h1'], ['left-return', -60, 0, 'h2'],
  ['list', -55, -55, 'list', true], ['todo', 55, -55, 'todo', true], ['bold', 55, 55, 'bold', true],
  ['quote', -55, 55, 'quote', true], ['down-near', 0, 51, 'nl', true], ['down-far', 0, 110, 'nn', true],
  ['down-hysteresis', 0, 95, 'nn'], ['down-return', 0, 88, 'nl'], ['up-cancel', 0, -90, 'cancel', true],
];
const steps = { settleMs:280, minimumPcmMs:850, htmlAsrDelayMs:2200 };
const ringExtrema = {
  'right-near':{ edge:'max', scales:[1.065, 1.020] }, 'right-far':{ edge:'max', scales:[1.026, 1.050] },
  'right-hysteresis':{ edge:'max', scales:[1, 1] }, 'left-near':{ edge:'max', scales:[1.065, 1.020] },
  'up-cancel':{ edge:'min', scales:[0.979, 0.962] }, 'touch-full-far':{ edge:'max', scales:[1, 1] },
};
const id = (page, name) => page.getByTestId(name);
const button = (scope, name) => scope.getByRole('button', { name, exact:true });

// Capture trusted input, playback and microphone state without replacing the app controller.
async function installAudit(context) {
  await context.addInitScript(() => {
    const audit = window.pairedAudit = { events:[], audio:[], haptics:[], microphones:0, tracks:[], pointer:null };
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
      document.addEventListener(type, event => {
        if (type === 'pointerdown' && event.isPrimary) audit.pointer = event.pointerId;
        audit.events.push({ type, x:event.clientX, y:event.clientY, pointer:event.pointerId,
          pointerType:event.pointerType, primary:event.isPrimary, trusted:event.isTrusted, ms:Math.round(performance.now()) });
      }, true);
    }
    Object.defineProperty(navigator, 'vibrate', { configurable:true, value(pattern) {
      audit.haptics.push({ pattern, ms:Math.round(performance.now()) });
      return true;
    } });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const url = new URL(this.src, document.baseURI);
      const asset = (url.searchParams.get('unstable_path') ?? url.pathname).match(/\b((?:gesture|voice)-[\w-]+)\.(?:wav|mp3)$/)?.[1];
      if (asset) audit.audio.push({ asset, ms:Math.round(performance.now()) });
      return play.call(this);
    };
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...args) => {
      audit.microphones++;
      const stream = await real(...args);
      audit.tracks.push(...stream.getAudioTracks());
      return stream;
    };
  });
}

async function inspect(page, html) {
  return page.evaluate(html => {
    const el = selector => document.querySelector(selector);
    const test = name => el('[data-testid="' + name + '"]');
    const visible = node => !!node?.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
    const text = node => visible(node) ? node.innerText ?? node.textContent : null;
    const box = node => {
      if (!visible(node)) return null;
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    };
    const audit = window.pairedAudit;
    const pane = html ? el('#toucharea') : test('voice-pane');
    const board = html ? el('#svg') : test('gesture-board');
    const status = html ? el('#voiceStatus') : test('voice-transcript');
    const candidate = html ? el('#candidate') : test('gesture-candidate');
    const state = html ? window.__voiceDemo.state : null;
    const rings = (html ? [el('#svg .inner'), el('#svg .outer')] : [test('gesture-inner-ring'), test('gesture-outer-ring')])
      .filter(Boolean).map(ring => {
        const css = getComputedStyle(ring);
        return { line:html ? (css.strokeDasharray === 'none' ? 'solid' : 'dashed') : css.borderTopStyle,
          scale:new DOMMatrix(css.transform).a, color:html ? css.stroke : css.borderTopColor };
      });
    return {
      candidate:text(candidate), tier:html ? text(el('#gestureTier')) : null,
      release:html ? text(el('#releaseAction')) : null,
      live:html ? el('#gestureAnnouncement')?.textContent : candidate?.querySelector('[aria-live="polite"]')?.textContent ?? null,
      value:pane.getAttribute('aria-valuetext'), capture:pane.hasPointerCapture(audit.pointer), rings,
      transcript:html ? text(el('#tempText')) : text(status),
      result:html ? text(el('#voiceHint')) : Array.from(pane.querySelectorAll('div')).find(node =>
        node.childElementCount === 0 && text(node) === '已保存到本地文稿')?.textContent ?? null,
      resultKind:status.dataset.result ?? null,
      draft:html ? state.md : text(test('draft-content')),
      deliveries:html ? state.deliveries.length : null, format:state?.format ?? null,
      recognitionRows:html ? window.__voiceR23.rows.map(row => ({ seq:row.seq, state:row.state, format:row.format, error:row.error })) : null,
      recognitionChip:html ? text(el('#voiceHint')) : null,
      geometry:{ pane:box(pane), board:box(board), status:box(status), candidate:box(candidate),
        transcript:box(html ? el('#voicePreview') : status), draft:box(html ? el('.doc') : test('draft-pane')) },
      microphones:audit.microphones, tracks:audit.tracks.map(track => track.readyState),
      feedback:html ? window.__voiceDemo.feedback.map(({ kind, stage, soundStatus, hapticStatus }) => ({ kind, stage, soundStatus, hapticStatus })) : null,
      webAudio:audit.audio, haptics:audit.haptics,
      eventCount:audit.events.length, reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
    };
  }, html);
}

async function configureExpo(page, endpoint) {
  await button(id(page, 'app-toolbar'), '打开设置').click();
  const settings = page.getByRole('dialog', { name:'设置', exact:true });
  await settings.waitFor();
  const changeAddress = button(settings, '更改地址');
  await changeAddress.click();
  await settings.getByRole('textbox', { name:'识别服务地址' }).fill(endpoint);
  await button(settings, '应用地址').click();
  const authorization = settings.getByRole('switch', { name:'授权此识别服务' });
  if (!await authorization.isChecked()) await authorization.click();
  assert.equal(await authorization.isChecked(), true);
  await button(settings, '关闭').click();
  await settings.waitFor({ state:'hidden' });
}

// Shared by the three gesture suites. Playwright is the FunASR peer and no PCM reaches a speech service.
async function installStreamingFixture(context, origin, errors) {
  const socketOrigin = origin.replace(/^http/, 'ws');
  await context.routeWebSocket(url => url.origin !== socketOrigin, socket => {
    errors.push('Unexpected WebSocket: ' + socket.url());
    socket.close();
  });
  await context.route(url => /\/recognize\/?$/.test(url.pathname), async route => {
    errors.push('Unexpected batch recognition: ' + route.request().url());
    await route.abort();
  });
  const sessions = [];
  await context.routeWebSocket(streamUrl, socket => {
    const timeline = { init:null, pcmFrames:0, pcmBytes:0, stopMarkers:0, events:[] };
    const frames = [];
    const pcm = Promise.withResolvers(), stop = Promise.withResolvers(), closed = Promise.withResolvers();
    let didClose = false;
    const mark = (kind, extra = {}) => timeline.events.push({ kind, ms:performance.now(), ...extra });
    sessions.push({ timeline, pcm:pcm.promise, stop:stop.promise, closed:closed.promise, audio:() => Buffer.concat(frames),
      reply(text, final = false) {
        assert.ok(timeline.init && timeline.pcmFrames, 'Respond to an active PCM stream');
        assert.equal(timeline.stopMarkers, final ? 1 : 0);
        assert.ok(!timeline.events.some(event => ['final', 'failure', 'close'].includes(event.kind)));
        mark(final ? 'final' : 'partial', { text });
        socket.send(JSON.stringify({ mode:'online', wav_name:timeline.init.wav_name, text_mode:'snapshot', text, is_final:final,
          ...(final ? { through_samples:timeline.pcmBytes / 2 } : {}) }));
      },
      fail() {
        assert.equal(timeline.stopMarkers, 1);
        mark('failure');
        socket.close({ code:1011, reason:'Fixture failed before final' });
      },
    });
    mark('connect');
    socket.onClose(() => {
      if (didClose) return;
      didClose = true;
      mark('close');
      closed.resolve();
    });
    socket.onMessage(message => {
      try {
        if (typeof message !== 'string') {
          assert.ok(timeline.init && !timeline.stopMarkers, 'PCM outside capture');
          assert.ok(message.byteLength > 0 && message.byteLength <= 1920 && message.byteLength % 2 === 0);
          assert.equal(frames.at(-1)?.byteLength ?? 1920, 1920, 'Only the final PCM frame may be short');
          frames.push(message);
          timeline.pcmBytes += message.byteLength;
          if (++timeline.pcmFrames === 1) mark('first-pcm', { bytes:message.byteLength });
          pcm.resolve();
          return;
        }
        const control = JSON.parse(message);
        if (control.is_speaking === true) {
          assert.equal(timeline.init, null);
          assert.ok(typeof control.wav_name === 'string' && control.wav_name.length);
          assert.ok(!sessions.some(session => session.timeline.init?.wav_name === control.wav_name), 'Fresh attempt ID');
          assert.deepEqual(control, { mode:'online', is_speaking:true, wav_name:control.wav_name,
            wav_format:'pcm', audio_fs:16000, chunk_size:[5, 10, 5], chunk_interval:10, text_mode:'snapshot' });
          timeline.init = control;
          mark('init');
        } else {
          assert.deepEqual(control, { is_speaking:false });
          assert.ok(timeline.pcmBytes > 0 && timeline.stopMarkers === 0);
          timeline.stopMarkers++;
          mark('stop', { pcmBytes:timeline.pcmBytes });
          stop.resolve();
        }
      } catch (error) {
        errors.push('Streaming fixture: ' + error.message);
        socket.close({ code:1011 });
      }
    });
  });
  return sessions;
}

function pcmWav(pcm) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24); header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function fixtureEvent(event, label) {
  const timeout = new AbortController();
  try {
    await Promise.race([event, delay(5000, undefined, { signal:timeout.signal }).then(() => {
      throw Error('Streaming fixture timed out waiting for ' + label);
    })]);
  } finally { timeout.abort(); }
}

async function runSurface(browser, viewport, surface, url, directory, pairedTranscripts = {}) {
  const html = surface === 'html';
  const context = await browser.newContext({ viewport, deviceScaleFactor:1, locale:'zh-CN', hasTouch:true,
    reducedMotion:'no-preference', serviceWorkers:'block' });
  const rows = [], checks = [], errors = [];
  let sessions = [];
  const transcripts = {};
  let fixture;
  const check = (name, expected, actual) => {
    let pass = true;
    try { assert.deepEqual(actual, expected); } catch { pass = false; }
    checks.push({ name, pass, expected, actual });
  };
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin
      ? route.continue() : route.abort());
    if (!html) {
      sessions = await installStreamingFixture(context, expo.origin, errors);
      await context.grantPermissions(['microphone'], { origin:expo.origin });
      await context.route('**/voice-input/receiver/binding', route => route.fulfill({ json:null }));
    } else {
      await context.routeWebSocket('**/*', socket => {
        errors.push('Unexpected prototype WebSocket: ' + socket.url());
        socket.close();
      });
    }
    await installAudit(context);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { timeout:60000 });
    const pane = html ? page.locator('#toucharea') : id(page, 'voice-pane');
    const board = html ? page.locator('#svg') : id(page, 'gesture-board');
    const draft = html ? page.locator('.doc') : id(page, 'draft-pane');
    const caption = html ? page.locator('#recordStatus') : id(page, 'voice-transcript');
    const cdp = await context.newCDPSession(page);
    if (html) {
      await page.waitForFunction(() => window.__voiceR23);
      await page.locator('#settingsButton').click();
      await page.locator('#openService').click();
      await page.locator('#asrUrl').fill(streamUrl);
      await page.locator('#saveService').click();
      if (await page.locator('#closeSettings').isVisible()) await page.locator('#closeSettings').click();
      const state = await page.evaluate(() => window.__voiceDemo.state);
      if (state.inputMode !== 'local') await page.getByRole('tab', { name:'本地文稿', exact:true }).click();
      else if (state.full) await page.locator('#full').click();
      await page.locator('#edit').click();
      await page.locator('#editor').fill('');
      await page.locator('#edit').click();
    } else {
      await button(page, '编辑文稿').click({ trial:true });
      const toolbar = id(page, 'app-toolbar');
      await button(toolbar,'展开右侧设备').click();
      await button(id(page,'device-rail'),'本地文稿').click();
      await button(toolbar,'收起右侧设备').click();
      await configureExpo(page, streamUrl);
    }
    await draft.waitFor();

    async function sample(name, screenshot = false, input = null) {
      const state = await inspect(page, html);
      const frame = screenshot ? surface + '-' + name + '.png' : null;
      rows.push({ name, input, frame, ...state });
      if (frame) await page.screenshot({ path:join(directory, frame), scale:'css' });
      return state;
    }

    async function hold(touch = false, expectRecording = true) {
      const b = await board.boundingBox();
      assert.ok(b, 'Gesture board is visible');
      const x = Math.round(b.x + b.width / 2), y = Math.round(b.y + b.height / 2);
      const point = (dx, dy, id = 1) => ({ id, x:x + dx, y:y + dy });
      const dispatch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const hit = await pane.evaluate((node, { x, y }) => node.contains(document.elementFromPoint(x, y)), { x, y });
      assert.ok(hit, 'Board center must hit the real voice pane at ' + x + ',' + y);
      if (touch) await dispatch('touchStart', [point(0, 0)]);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
      }
      if (expectRecording) await (html ? caption : caption.getByText('录音中', { exact:true })).waitFor();
      return { x, y, point, dispatch,
        move:(dx, dy) => touch ? dispatch('touchMove', [point(dx, dy)]) : page.mouse.move(x + dx, y + dy),
        release:() => touch ? dispatch('touchEnd', []) : page.mouse.up(),
        releaseAt:(dx, dy) => cdp.send('Input.dispatchMouseEvent', {
          type:'mouseReleased', button:'left', buttons:0, x:x + dx, y:y + dy,
        }),
      };
    }

    async function moveAndCheck(drag, [name, dx, dy, format, screenshot], before, settleMs = steps.settleMs) {
      const extrema = ringExtrema[name];
      if (extrema) await page.evaluate(html => {
        const selectors = html ? ['#svg .inner', '#svg .outer'] : ['[data-testid="gesture-inner-ring"]', '[data-testid="gesture-outer-ring"]'];
        const rings = selectors.map(selector => document.querySelector(selector));
        const trace = window.pairedRingTrace = { frames:[], request:0 };
        function read() {
          trace.frames.push(rings.map(ring => new DOMMatrix(getComputedStyle(ring).transform).a));
          trace.request = requestAnimationFrame(read);
        }
        trace.request = requestAnimationFrame(read);
      }, html);
      await drag.move(dx, dy);
      if (settleMs) await delay(settleMs);
      if (extrema) {
        const frames = await page.evaluate(() => {
          const trace = window.pairedRingTrace;
          cancelAnimationFrame(trace.request);
          return trace.frames;
        });
        const actual = extrema.scales.map((_, index) => Math[extrema.edge](...frames.map(frame => frame[index])));
        const tolerance = extrema.scales.every(scale => scale === 1) ? 0.002 : 0.012;
        checks.push({ name:name + ' / ring animation', expected:extrema, actual, tolerance, samples:frames.length,
          pass:frames.length > 1 && actual.every((scale, index) => Math.abs(scale - extrema.scales[index]) <= tolerance) });
      }
      const input = { origin:[drag.x, drag.y], offset:[dx, dy], settleMs, format };
      const state = await sample(name, screenshot, input);
      const tier = format === 'plain' || format === 'cancel' ? format : ['h1', 'h4', 'nn'].includes(format) ? 'far' : 'near';
      check(name + ' / visible candidate', true, labels[format].test(state.candidate ?? ''));
      if (html) check(name + ' / HTML format', format, state.format);
      check(name + ' / capture while held', true, state.capture);
      check(name + ' / draft unchanged while held', before.draft, state.draft);
      check(name + ' / ring lines', lineStyles[tier], state.rings.map(ring => ring.line));
      check(name + ' / accessible candidate', true, labels[format].test(state.live ?? ''));
      const box = state.geometry.candidate;
      check(name + ' / candidate inside viewport', true, !!box && box.x >= -1 && box.y >= -1 &&
        box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1);
      check(name + ' / no stream stop while held', before.stops, stoppedStreams());
      check(name + ' / capture source', !html, state.tracks.includes('live'));
      return state;
    }

    async function readMarkdown() {
      if (html) return page.evaluate(() => window.__voiceDemo.state.md);
      await button(page, '编辑文稿').click();
      const source = page.getByRole('textbox', { name:'Markdown 源文', exact:true });
      const body = await source.inputValue();
      await button(page, '保存文稿').click();
      return body;
    }

    async function arm(name, { wait = false, fail = false } = {}) {
      fixture = { name, text:pairedTranscripts[name] ?? '配对轨迹 ' + name, sessionIndex:sessions.length };
      if (html) await page.evaluate(options => window.__voiceR23.setNext(options), {
        asr:wait ? steps.htmlAsrDelayMs : 0, asrFail:fail,
      });
    }

    async function preview(text = fixture.text) {
      const stream = sessions[fixture.sessionIndex];
      assert.ok(stream, 'The hold opens one recognition connection');
      await fixtureEvent(stream.pcm, 'first PCM frame');
      stream.reply(text);
      await caption.getByText(text, { exact:true }).waitFor();
      return stream;
    }

    async function recognized(name, drag, format, before, { wait = false, fail = false, alreadyPreviewed = false, at, onWaiting, preparedText } = {}) {
      const transcript = preparedText ?? (html ? await page.locator('#tempText').innerText() : fixture.text);
      const stream = html ? null : alreadyPreviewed ? sessions[fixture.sessionIndex] : await preview();
      if (stream) stream.timeline.name = name;
      transcripts[name] = transcript;
      const input = { origin:[drag.x, drag.y], releaseOffset:at ?? null, format };
      if (at) await drag.releaseAt(...at);
      else await drag.release();
      if (wait) {
        if (html) await page.waitForFunction(() => window.__voiceR23.rows.at(-1)?.state === 'asr');
        else await page.getByText('正在识别本段…', { exact:true }).waitFor();
        const state = await sample(name + '-waiting', true, input);
        if (!html) rows.at(-1).waitingLabel = await page.getByText('正在识别本段…', { exact:true }).innerText();
        check(name + ' / visible waiting status', html ? '模拟转写中' : '正在识别本段…', html ? state.recognitionChip : rows.at(-1).waitingLabel);
        check(name + ' / no write while waiting', before.draft, state.draft);
        check(name + ' / captured pointer released while waiting', false, state.capture);
        if (onWaiting) await onWaiting();
      }
      if (stream) {
        await fixtureEvent(stream.stop, 'stop marker');
        check(name + ' / microphone released before terminal reply', false, (await inspect(page, html)).tracks.includes('live'));
        if (fail) stream.fail();
        else stream.reply(transcript, true);
      }
      if (html) {
        await page.waitForFunction(fail => window.__voiceR23.rows.at(-1)?.state === (fail ? 'asrFailed' : 'local'), fail);
      } else {
        await (fail ? caption.getByText('识别未完成，请重说', { exact:true })
          : id(page, 'draft-pane').getByText(transcript, { exact:true })).waitFor();
      }
      const state = await sample(name + (fail ? '-failed' : '-committed'), true, input);
      check(name + ' / candidate cleared', null, state.candidate);
      check(name + ' / capture cleared', false, state.capture);
      check(name + ' / recognition outcome', html ? (fail ? 'asrFailed' : 'local') : (fail ? '识别未完成，请重说' : '已保存到本地文稿'),
        html ? state.recognitionRows.at(-1).state : fail ? state.transcript : state.result);
      const markdown = await readMarkdown();
      rows.at(-1).markdown = markdown;
      const leading = !before.markdown || before.markdown.endsWith('\n\n') ? '' : before.markdown.endsWith('\n') ? '\n' : '\n\n';
      const suffix = format === 'plain' ? (before.markdown && !before.markdown.endsWith('\n') ? ' ' : '') + transcript
        : leading + '#'.repeat(Number(format[1])) + ' ' + transcript + '\n';
      check(name + ' / exact Markdown', fail ? before.markdown : before.markdown + suffix, markdown);
      check(name + ' / one session and stop marker', [before.sessions + Number(!html), before.stops + Number(!html)], [sessions.length, stoppedStreams()]);
      return markdown;
    }

    const stoppedStreams = () => sessions.filter(session => session.timeline.stopMarkers).length;
    async function baseline() {
      const markdown = await readMarkdown();
      return { ...await inspect(page, html), markdown, sessions:sessions.length, stops:stoppedStreams() };
    }

    async function stopped(name, before, full = false) {
      if (!html) await caption.getByText(/已取消本段|录音已中断/).waitFor();
      const state = await sample(name, true);
      const expected = name === 'up-cancelled' ? '已取消本段' : html ? '本段已中断' : '录音已中断';
      check(name + ' / visible result', expected, html ? state.result : state.transcript);
      check(name + ' / capture reset', false, state.capture);
      check(name + ' / candidate reset', null, state.candidate);
      if (full) {
        await (html ? page.locator('#full') : button(page, '显示文稿')).click();
        await draft.waitFor();
      }
      check(name + ' / exact Markdown preserved', before.markdown, await readMarkdown());
      check(name + ' / no stream stop on cancellation', before.stops, stoppedStreams());
      if (!html) await fixtureEvent(sessions.at(-1).closed, 'canceled connection to close');
      check(name + ' / no delivery', html ? 0 : null, state.deliveries);
      check(name + ' / no live microphone', false, state.tracks.includes('live'));
    }

    const initial = await baseline();
    await sample('idle-split', true);
    await arm('h2', { wait:true });
    const first = await hold();
    for (const step of sweep.slice(0, -1)) await moveAndCheck(first, step, initial);
    const heldH2 = sweep.at(-1);
    await moveAndCheck(first, heldH2, initial);
    if (!html) {
      await preview(fixture.text.slice(0, Math.floor(fixture.text.length / 2)));
      await sample('h2-first-stream-snapshot');
      await preview();
    }
    const subtitle = await sample('h2-live-subtitle', true, { origin:[first.x, first.y], offset:heldH2.slice(1, 3), format:'h2' });
    check('H2 subtitle / visible alongside candidate', true, labels.h2.test(subtitle.candidate) && Boolean(subtitle.transcript));
    check('H2 subtitle / pointer still captured', true, subtitle.capture);
    check('H2 subtitle / draft unchanged', initial.draft, subtitle.draft);
    if (!html) {
      check('H2 subtitle / second snapshot shown before release', fixture.text, subtitle.transcript);
      check('H2 subtitle / transport still recording', 0, sessions[0].timeline.stopMarkers);
      check('H2 subtitle / microphone still live', true, subtitle.tracks.includes('live'));
    }
    await recognized('h2', first, 'h2', initial, { wait:true, alreadyPreviewed:true });
    if (!html) {
      await fixtureEvent(sessions[0].closed, 'completed connection to close');
      check('H2 streaming / ordered single session', ['connect', 'init', 'first-pcm', 'partial', 'partial', 'stop', 'final', 'close'],
        sessions[0].timeline.events.map(event => event.kind));
    }

    const beforeCancel = await baseline();
    const cancel = await hold();
    // The far threshold is frozen on press and shrinks near the lower edge.
    const downFar = Math.min(100, Math.max(56, page.viewportSize().height - cancel.y - 8));
    for (const step of directions) {
      const dy = { 'down-far':downFar, 'down-hysteresis':downFar - 5, 'down-return':downFar - 12 }[step[0]];
      await moveAndCheck(cancel, dy === undefined ? step : [step[0], step[1], dy, ...step.slice(3)], beforeCancel);
    }
    await cancel.release();
    await stopped('up-cancelled', beforeCancel);

    const beforeFast = await baseline();
    await arm('fast-h4');
    const fast = await hold();
    await delay(steps.minimumPcmMs);
    if (!html) await preview();
    const fastText = html ? await page.locator('#tempText').innerText() : fixture.text;
    await moveAndCheck(fast, ['before-coordinate-release', -50, 0, 'h2', false], beforeFast, 0);
    await recognized('fast-h4', fast, 'h4', beforeFast, { at:[90, 0], alreadyPreviewed:true, preparedText:fastText });

    const beforePlain = await baseline();
    await arm('center-return');
    const center = await hold();
    await moveAndCheck(center, ['center-return-left', -82, 0, 'h1', false], beforePlain);
    await moveAndCheck(center, ['center-return-default', 0, 0, 'plain', false], beforePlain);
    await recognized('center-return', center, 'plain', beforePlain);

    const beforeFail = await baseline();
    await arm('asr-error', { wait:true, fail:true });
    const fail = await hold();
    await moveAndCheck(fail, ['failure-center', 0, 0, 'plain', false], beforeFail);
    await recognized('asr-error', fail, 'plain', beforeFail, { wait:true, fail:true, onWaiting:async () => {
      const newer = await hold(false, html);
      await newer.move(-50, 0);
      if (html) {
        const overlap = await sample('old-failure-next-hold');
        await page.waitForFunction(() => window.__voiceR23.rows.at(-1)?.state === 'asrFailed');
        const settled = await sample('old-failure-next-h2', true);
        check('old failure / new simulated subtitle unchanged', overlap.transcript, settled.transcript);
        check('old failure / new H2 still captured', true, settled.capture && labels.h2.test(settled.candidate));
        await page.keyboard.press('Escape');
      } else {
        const blocked = await sample('old-failure-next-h2', true);
        check('old failure / second capture gated while awaiting previous terminal', false, blocked.capture);
        check('old failure / no new microphone', beforeFail.microphones + 1, blocked.microphones);
      }
      await newer.release();
    } });
    const afterFailure = await baseline();

    await (html ? page.locator('#full') : button(page, '全屏语音')).click();
    await draft.waitFor({ state:'hidden' });
    await page.emulateMedia({ reducedMotion:'reduce' });
    await sample('idle-full-reduced-motion', true);
    const touch = await hold(true);
    const full = await moveAndCheck(touch, ['touch-full-far', 80, 0, 'h4', true], { ...afterFailure, draft:html ? afterFailure.draft : null });
    check('touch-full-far / reduced motion', true, full.reducedMotion);
    check('touch-full-far / rings at rest', [1, 1], full.rings.map(ring => ring.scale));
    await touch.dispatch('touchCancel', []);
    await stopped('touch-interrupted', afterFailure, true);

    const interrupted = await hold();
    await moveAndCheck(interrupted, ['escape-hold', -45, 0, 'h2', false], afterFailure);
    await page.keyboard.press('Escape');
    await interrupted.release();
    await stopped('escape-interrupted', afterFailure);

    const lost = await hold();
    await moveAndCheck(lost, ['capture-loss-hold', 45, 0, 'h3', false], afterFailure);
    await pane.evaluate(node => node.releasePointerCapture(window.pairedAudit.pointer));
    await lost.move(80, 0);
    await lost.release();
    await stopped('capture-lost', afterFailure);

    const second = await hold(true);
    await moveAndCheck(second, ['second-finger-hold', 45, 0, 'h3', false], afterFailure);
    await second.dispatch('touchStart', [second.point(45, 0), second.point(0, 45, 2)]);
    if (!html) await caption.getByText('录音已中断', { exact:true }).waitFor();
    const afterSecond = await sample('second-finger', true);
    // HTML ignores the secondary pointer. Expo cancels the owner when it arrives.
    check('second finger / original capture follows surface policy', html, afterSecond.capture);
    check('second finger / candidate is unchanged or cleared', true, html ? labels.h3.test(afterSecond.candidate) : afterSecond.candidate === null);
    await second.dispatch('touchCancel', []);
    await stopped('second-finger-cleanup', afterFailure);

    // A failed HTML queue head blocks subsequent local writes until it is discarded.
    if (html) {
      const queue = page.getByRole('dialog', { name:/^语音段(详情)?$/ });
      await page.locator('#settingsButton').click();
      await page.locator('#openService').click();
      await page.locator('#openPendingSegments').click();
      await queue.locator('[data-segment]').filter({ hasText:'识别失败' }).click();
      page.once('dialog', dialog => dialog.accept());
      await button(queue, '取消该段').click();
      await button(queue, '关闭语音段').click();
      if (await page.locator('#closeSettings').isVisible()) await page.locator('#closeSettings').click();
    }

    const beforeRecovery = await baseline();
    await arm('pending-h2');
    if (html) await page.evaluate(() => window.__voiceR23.setNext({ localFail:true }));
    else await page.evaluate(() => {
      const module = [...globalThis.__r.getModules().values()].find(item => item.verboseName === 'src/storage.ts');
      const { Store } = module.publicModule.exports;
      const original = Store.prototype.commitOriginal;
      Store.prototype.commitOriginal = function () {
        Store.prototype.commitOriginal = original;
        window.pairedCommitFailure = true;
        throw Error('Paired fixture: first local write failed');
      };
    });
    const pending = await hold();
    await delay(steps.minimumPcmMs);
    await moveAndCheck(pending, ['pending-h2-hold', -50, 0, 'h2', false], beforeRecovery);
    const pendingStream = html ? null : await preview();
    if (pendingStream) pendingStream.timeline.name = 'pending-h2';
    const pendingText = html ? await page.locator('#tempText').innerText() : fixture.text;
    transcripts['pending-h2'] = pendingText;
    await pending.release();
    if (pendingStream) {
      await fixtureEvent(pendingStream.stop, 'pending H2 stop marker');
      pendingStream.reply(pendingText, true);
    }
    const recoveryButton = html ? page.locator('#openPendingSegments') : button(page, '恢复语音段');
    if (html) await page.waitForFunction(() => window.__voiceR23.rows.at(-1)?.state === 'localFailed');
    else {
      await recoveryButton.waitFor();
      check('pending H2 / real fallback after injected write failure', true, await page.evaluate(() => window.pairedCommitFailure));
    }
    const pendingState = await sample('pending-h2-before-reload', true);
    check('pending H2 / body preserved', beforeRecovery.draft, pendingState.draft);
    check('pending H2 / capture stopped', false, pendingState.capture || pendingState.tracks.includes('live'));

    const audit = await page.evaluate(() => window.pairedAudit.events);
    for (const row of rows.filter(row => row.input?.offset)) {
      const { origin, offset } = row.input;
      const event = audit.slice(0, row.eventCount).findLast(event => event.primary && event.trusted && ['pointerdown', 'pointermove'].includes(event.type));
      row.input.observedOffset = event ? [event.x - origin[0], event.y - origin[1]] : null;
      check(row.name + ' / trusted pointer offset', offset, row.input.observedOffset);
    }
    const fastIndex = audit.findIndex((event, index) => {
      const previous = audit[index - 1];
      return event.type === 'pointerup' && event.trusted && event.x === fast.x + 90 && event.y === fast.y &&
        previous?.type === 'pointermove' && previous.x === fast.x - 50 && previous.y === fast.y;
    });
    check('CDP release uses distinct trusted final coordinates', true, fastIndex > 0);
    const fastReleaseMs = fastIndex > 0 ? audit[fastIndex].ms - audit[fastIndex - 1].ms : null;
    check('CDP release before 70 ms feedback window', true, fastReleaseMs !== null && fastReleaseMs < 70);
    check('trusted browser touch cancellation', true, audit.some(event => event.type === 'pointercancel' && event.trusted && event.pointerType === 'touch'));
    check('trusted secondary touch', true, audit.some(event => event.type === 'pointerdown' && event.trusted && event.pointerType === 'touch' && !event.primary));
    for (const session of sessions) await fixtureEvent(session.closed, 'recognition connection to close');
    const finalized = sessions.filter(session => session.timeline.stopMarkers);
    check('stream stop order', html ? [] : ['h2', 'fast-h4', 'center-return', 'asr-error', 'pending-h2'],
      finalized.map(session => session.timeline.name));
    check('all normal releases streamed non-silent PCM', true, finalized.every(session => session.audio().some(byte => byte !== 0)));
    check('one WSS connection per recording including canceled holds', html ? 0 : 10, sessions.length);
    check('microphone mode and count', html ? 0 : 10, await page.evaluate(() => window.pairedAudit.microphones));
    if (!html) check('no gesture audio during recording', [], (await inspect(page, html)).webAudio.filter(call => call.asset.startsWith('gesture-')));

    await page.reload();
    if (html) {
      await page.locator('#settingsButton').click();
      await page.locator('#openService').click();
    }
    await recoveryButton.click();
    const recovery = page.getByRole('dialog', { name:html ? /^语音段(详情)?$/ : /^恢复语音段$/ });
    if (html) await recovery.locator('[data-segment]').filter({ hasText:'保存失败' }).click();
    await recovery.getByText(pendingText, { exact:true }).first().waitFor();
    await recovery.getByText(html ? /二级标题 H2/ : 'H2', { exact:!html }).first().waitFor();
    await sample('pending-h2-recovery-after-reload', true);
    rows.at(-1).recoveryText = await recovery.innerText();
    check('pending H2 / original and format available after reload', true, rows.at(-1).recoveryText.includes(pendingText) && rows.at(-1).recoveryText.includes('H2'));
    await button(recovery, html ? '重试保存' : '采用原文并写入').click();
    if (html) await button(recovery, '关闭语音段').click();
    await recovery.waitFor({ state:'hidden' });
    const headingBreak = beforeRecovery.markdown.endsWith('\n') ? '\n' : '\n\n';
    const recovered = beforeRecovery.markdown + headingBreak + '## ' + pendingText + '\n';
    if (!html) await draft.getByText(pendingText, { exact:true }).waitFor();
    await page.reload();
    await draft.waitFor();
    await sample('pending-h2-recovered-once', true);
    rows.at(-1).markdown = await readMarkdown();
    check('pending H2 / exact single write survives second reload', recovered, rows.at(-1).markdown);
    check('pending H2 / recovery action cleared', false, await recoveryButton.isVisible());
    check('pending H2 / no extra recognition during recovery', beforeRecovery.sessions + Number(!html), sessions.length);
    check('uncaught errors', [], errors);
    return { surface, url, rows, checks, streaming:sessions.map(session => session.timeline), events:audit, errors, transcripts, fastReleaseMs };
  } catch (error) {
    errors.push(error.stack);
    check('surface completed', true, false);
    const page = context.pages()[0];
    if (page) await page.screenshot({ path:join(directory, surface + '-harness-error.png'), timeout:3000 }).catch(() => {});
    const events = page ? await page.evaluate(() => window.pairedAudit?.events).catch(() => null) : null;
    return { surface, url, rows, checks, streaming:sessions.map(session => session.timeline), events, errors, transcripts };
  } finally {
    await context.close();
  }
}

function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function gallery(results) {
  const sections = results.map(({ name, html, expo }) => {
    const names = [...new Set([html, expo].flatMap(surface => surface.rows.filter(row => row.frame).map(row => row.name)))];
    const rows = names.map(label => {
      const cells = [html, expo].map(surface => {
        const row = surface.rows.find(item => item.name === label);
        if (!row?.frame) return '<td>Missing capture</td>';
        return '<td><a href="' + name + '/' + row.frame + '"><img loading="lazy" src="' + name + '/' + row.frame +
          '" alt="' + surface.surface + ' ' + label + '"></a><p>' + escapeHtml([row.candidate, row.waitingLabel ?? row.result, row.transcript].filter(Boolean).join(' · ')) + '</p></td>';
      }).join('');
      return '<tr><th scope="row">' + label + '</th>' + cells + '</tr>';
    }).join('');
    return '<h2>' + name + '</h2><table><thead><tr><th scope="col">Checkpoint</th><th scope="col">HTML</th>' +
      '<th scope="col">Expo Web</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }).join('');
  return '<!doctype html><meta charset="utf-8"><title>Paired voice gesture evidence</title>' +
    '<style>body{font:16px system-ui;margin:24px;background:#f4f6f5;color:#15201d}table{table-layout:fixed;width:min(100%,1100px)}' +
    'th:first-child{width:9rem;text-align:left}td,th{padding:6px;vertical-align:top}img{max-width:100%;max-height:550px}p{margin:4px 0}</style>' +
    '<h1>Paired voice gesture evidence</h1><p><a href="report.json">State and assertions</a></p><ul>' + coverage.map(row =>
      '<li><strong>' + escapeHtml(row.case) + '</strong> · HTML ' + escapeHtml(row.html) + ' · Expo Web ' + escapeHtml(row.expo) + '</li>').join('') +
    '</ul>' + sections + '\n';
}

async function main() {
  assert.ok(expo.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(expo.hostname), 'Use a local Expo Web server');
  const evidence = process.env.VOICE_PAIRED_EVIDENCE ? resolve(process.env.VOICE_PAIRED_EVIDENCE)
    : await mkdtemp(join(tmpdir(), 'voice-paired-gesture-'));
  await mkdir(evidence, { recursive:true });
  const source = await readFile(join(__dirname, '../../prototype-preview/voice-input.html'));
  const sourcePaths = ['src/App.tsx', 'src/gestureRings.ts', 'src/controller.ts', 'src/streamingAsr.ts', 'src/voiceRuntime.web.ts'];
  const sha256 = contents => createHash('sha256').update(contents).digest('hex');
  const expoWorkingTreeSha256 = Object.fromEntries(await Promise.all(sourcePaths.map(async path =>
    [path, sha256(await readFile(join(__dirname, '..', path))) ])));
  const server = createServer((request, response) => {
    if (new URL(request.url, 'http://localhost').pathname === '/voice-input.html') {
      response.writeHead(200, { 'content-type':'text/html; charset=utf-8', 'cache-control':'no-store' }).end(source);
    } else response.writeHead(404).end();
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const htmlUrl = 'http://127.0.0.1:' + server.address().port + '/voice-input.html?dev=1';
  let browser;
  try {
    browser = await chromium.launch({ channel:process.env.VOICE_BROWSER_CHANNEL,
      args:['--use-fake-device-for-media-stream', '--mute-audio',
        '--use-file-for-fake-audio-capture=' + join(__dirname,'../evidence/web-voice-quality-latency-2026-12-04/samples/S5.wav')] });
    const results = [];
    const report = { browser:browser.version(), startedAt:new Date().toISOString(), htmlSha256:sha256(source), expoWorkingTreeSha256, coverage,
      inputs:{ ...steps, html:'Built-in simulated capture and recognition fixtures', expo:'Chromium fake audio with intercepted FunASR WSS',
        viewportUnits:'CSS pixels', deviceScaleFactor:1, locale:'zh-CN' }, results };
    for (const viewport of viewports) {
      const name = viewport.width + 'x' + viewport.height;
      const directory = join(evidence, name);
      await mkdir(directory, { recursive:true });
      const html = await runSurface(browser, viewport, 'html', htmlUrl, directory);
      const app = await runSurface(browser, viewport, 'expo', expo.href, directory, html.transcripts);
      const failures = [html, app].flatMap(surface => surface.checks.filter(check => !check.pass)
        .map(check => ({ surface:surface.surface, ...check })));
      const comparedOutcomes = ['h2-committed', 'fast-h4-committed', 'center-return-committed', 'asr-error-failed', 'pending-h2-recovered-once'].map(label => {
        const markdown = surface => surface.rows.find(row => row.name === label)?.markdown ?? null;
        const expected = markdown(html), actual = markdown(app);
        return { name:label + ' / identical Markdown', expected, actual, pass:expected !== null && actual === expected };
      });
      const subtitle = surface => surface.rows.find(row => row.name === 'h2-live-subtitle')?.transcript ?? null;
      comparedOutcomes.push({ name:'H2 visible subtitles match while held', expected:subtitle(html), actual:subtitle(app),
        pass:subtitle(html) !== null && subtitle(html) === subtitle(app) });
      failures.push(...comparedOutcomes.filter(check => !check.pass).map(check => ({ surface:'pair', ...check })));
      results.push({ name, viewport, html, expo:app, comparedOutcomes, failures });
      console.log(name, html.checks.length + app.checks.length + comparedOutcomes.length, 'checks,', failures.length, 'failed');
      for (const failure of failures) console.log('  ', failure.surface, failure.name, JSON.stringify(failure.actual));
      for (const surface of [html, app]) for (const error of surface.errors) console.log('  ', surface.surface, error);
      await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n');
      await writeFile(join(evidence, 'index.html'), gallery(results));
    }
    console.log('Evidence:', evidence);
    if (results.some(result => result.failures.length)) process.exitCode = 1;
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}

module.exports = { streamUrl, installStreamingFixture, fixtureEvent, pcmWav };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
