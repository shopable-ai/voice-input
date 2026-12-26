// Start the business app with npm run web. Set VOICE_WEB_ORIGIN and NODE_PATH for Playwright.
// Optionally set VOICE_BROWSER_CHANNEL and VOICE_GESTURE_EVIDENCE (a directory for screenshots/measurements).
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');

const origin = process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8082';
const evidence = process.env.VOICE_GESTURE_EVIDENCE;
const launch = { channel: process.env.VOICE_BROWSER_CHANNEL };
const id = (page, name) => page.getByTestId(name);
const button = (page, name) => page.getByRole('button', { name, exact: true });
let browser;
before(async () => { browser = await chromium.launch(launch); });
after(async () => { await browser?.close(); });

function save(name, data) {
  if (!evidence) return;
  mkdirSync(evidence, { recursive: true });
  writeFileSync(join(evidence, name), Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2) + '\n');
}

async function open(t, { controlled = false, deferMotionChange = false, viewport = { width: 390, height: 844 } } = {}) {
  const context = await browser.newContext({ viewport, locale: 'zh-CN', reducedMotion: 'no-preference' });
  t.after(() => context.close());
  await context.addInitScript(({ controlled, deferMotionChange }) => {
    window.micRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => { window.micRequests++; throw Error('Unexpected mic request'); };
    window.finishes = [];
    window.starts = 0;
    if (controlled) window.__voiceInputUiTest = {
      start(update) { window.starts++; update({ phase: 'recording', text: '', message: '录音中' }); },
      finish(format, interrupted) { window.finishes.push([format, interrupted]); },
    };
    if (deferMotionChange) {
      const query = '(prefers-reduced-motion: reduce)';
      const match = window.matchMedia.bind(window);
      window.deliverMotionChanges = [];
      window.observeMotionChange = () => {
        window.motionChanged = new Promise(resolve => match(query).addEventListener('change', event => resolve(event.matches), { once:true }));
      };
      window.matchMedia = value => {
        const media = match(value);
        if (value !== query) return media;
        const listen = media.addEventListener.bind(media);
        // Hold the app's callbacks while Chromium applies the actual media query.
        media.addEventListener = (type, listener, options) => listen(type, type === 'change'
          ? event => window.deliverMotionChanges.push(() => listener(event)) : listener, options);
        return media;
      };
    }
    document.addEventListener('pointerdown', e => { window.lastPointer = e.pointerId; }, true);
  }, { controlled, deferMotionChange });
  const page = await context.newPage();
  await page.goto(origin);
  await button(page, '编辑文稿').click({ trial: true });
  if (!controlled) {
    const toolbar = page.getByTestId('app-toolbar');
    await button(toolbar, '展开右侧设备').click();
    await button(page.getByTestId('device-rail'), '本地文稿').click();
    await button(toolbar, '收起右侧设备').click();
  }
  await id(page, 'gesture-handle').waitFor();
  await id(page, 'gesture-handle').locator('img').evaluate(img => img.decode());
  return page;
}

async function hold(page) {
  const b = await id(page, 'gesture-board').boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return { x, y, move: (dx, dy) => page.mouse.move(x + dx, y + dy) };
}

async function captureState(page) {
  return id(page, 'voice-pane').evaluate(el => el.hasPointerCapture(window.lastPointer));
}

// Sample the browser's paint stack inside the opaque handle disk and the actual text/pill.
// Enable hit testing for this synchronous read only, after checking unmodified production hits.
async function overlap(page, label) {
  return page.evaluate(name => {
    const el = id => document.querySelector('[data-testid="' + id + '"]');
    const handle = el('gesture-handle'), anchor = el('anchor-' + name), glyph = anchor.firstElementChild;
    const h = handle.getBoundingClientRect(), l = glyph.getBoundingClientRect();
    const cx = h.x + h.width / 2, cy = h.y + h.height / 2;
    const points = [];
    for (let y = Math.ceil(l.top - .5); y + .5 < l.bottom; y++) {
      for (let x = Math.ceil(l.left - .5); x + .5 < l.right; x++) {
        if (Math.hypot(x + .5 - cx, y + .5 - cy) < h.width * .45) points.push([x, y]);
      }
    }
    const inside = points[Math.floor(points.length / 2)];
    if (!inside) return { points, handle: h.toJSON(), label: l.toJSON() };
    const natural = points.every(([x,y]) => document.elementFromPoint(x,y) === el('voice-pane'));
    const css = document.createElement('style');
    css.textContent = '[data-testid="gesture-board"], [data-testid="gesture-board"] * {pointer-events:auto!important}';
    document.head.append(css);
    try {
      const stack = [...new Set(document.elementsFromPoint(...inside).map(n => n.closest('[data-testid]')?.dataset.testid).filter(Boolean))];
      return { points, natural, stack, handle: h.toJSON(), label: l.toJSON(), handleZ: getComputedStyle(handle).zIndex,
        labelZ: getComputedStyle(anchor).zIndex, font: getComputedStyle(glyph).fontSize, candidate: el('gesture-candidate').textContent };
    } finally { css.remove(); }
  }, label);
}

async function assertOverlap(page, label, screenshot) {
  // Measure the hit stack and capture the screenshots on the same settled frame.
  await page.clock.runFor(320);
  const { points, ...result } = await overlap(page, label);
  assert.ok(points.length > 0, 'No actual overlap for ' + label + ': ' + JSON.stringify(result));
  assert.ok(result.natural && await captureState(page), 'Transparent board, captured pointer on voice-pane');
  if (screenshot) {
    const original = await page.screenshot({ scale: 'css' });
    save(screenshot + '.png', original);
    const actual = PNG.sync.read(original);
    async function compareLabelStyle(declaration, suffix) {
      const style = await page.addStyleTag({ content: '[data-testid="anchor-' + label + '"]{' + declaration + '}' });
      let buffer;
      try { buffer = await page.screenshot({ scale: 'css' }); } finally { await style.evaluate(el => el.remove()); }
      const comparison = PNG.sync.read(buffer);
      const changed = points.filter(([x,y]) => {
        const offset = 4 * (y * actual.width + x);
        return !actual.data.subarray(offset, offset + 4).equals(comparison.data.subarray(offset, offset + 4));
      }).length;
      save(screenshot + suffix + '.png', buffer);
      return changed;
    }
    result.changedPixels = await compareLabelStyle('visibility:hidden!important', '-without-label');
    assert.equal(result.changedPixels, 0, label + ' pixels visible through the opaque handle');
    result.raisedPixels = await compareLabelStyle('z-index:99!important', '-label-on-top');
    assert.ok(result.raisedPixels > 0, label + ' must paint inside the sampled overlap when raised');
  }
  assert.equal(result.stack[0], 'gesture-handle', JSON.stringify(result));
  assert.ok(result.stack.includes('anchor-' + label) && Number(result.handleZ) > Number(result.labelZ));
  return { anchor: label, points: points.length, ...result };
}

test('actual painted handle covers selected and ordinary direction labels and preserves mouse targets', async t => {
  const page = await open(t);
  await pauseClock(page);
  const drag = await hold(page), rows = [];
  for (const [label, dx, dy, text, shots] of [
    ['h2',-50,0,'H2','after-h2'], ['h1',-100,0,'H1'], ['h3',50,0,'H3'], ['h4',100,0,'H4','after-h4'],
    ['h3',68,0,'H4'], ['h1',-100,0,'H1'], ['h2',-68,0,'H1'], // ordinary pills with a different candidate
    ['nl',0,52,'换行'], ['nn',0,110,'双换行','after-double-newline'], ['list',-75,-75,'列表'], ['todo',75,-75,'待办'],
    ['quote',-75,75,'引用'], ['bold',75,75,'加粗'], ['cancel',0,-100,'无录音可取消','after-practice-up'],
  ]) {
    await drag.move(dx,dy);
    await id(page, 'gesture-candidate').getByText(new RegExp('^' + text)).waitFor();
    if (label === 'cancel') {
      // The top hint has its own clearance. Keep the other eleven hit-stack checks.
      await page.clock.runFor(320);
      const {handle, label:hint} = await overlap(page,label);
      assert.ok(handle.top >= hint.bottom, 'the upward handle must leave the cancellation hint readable');
      assert.ok(await captureState(page));
      rows.push({anchor: label, clearance:handle.top-hint.bottom});
      save(shots+'.png', await page.screenshot({scale:'css'}));
    } else rows.push(await assertOverlap(page, label, shots));
  }
  await page.mouse.up();
  await id(page, 'gesture-candidate').waitFor({ state: 'hidden' });
  await button(page, '更多操作').click();
  await page.getByRole('dialog', { name: '更多操作' }).waitFor();
  save('paint-order.json', { browser: browser.version(), viewport: page.viewportSize(), rows });
});

test('the compact board paints the handle over the lower double-newline label', async t => {
  const page = await open(t, { viewport: { width: 320, height: 548 } });
  await pauseClock(page);
  const drag = await hold(page);
  await drag.move(0,110);
  await id(page, 'gesture-candidate').getByText(/^双换行/).waitFor();
  const overlap = await assertOverlap(page, 'nn', 'compact-double-newline');
  await page.mouse.up();
  save('compact-paint-order.json', { browser: browser.version(), viewport: page.viewportSize(), overlap });
});

async function pauseClock(page) {
  const epoch = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: epoch });
  await page.clock.pauseAt(new Date(+epoch + 1000));
}

// Advance RN Animated on a controlled browser clock. Read both computed transforms every frame.
async function instrument(page) {
  await pauseClock(page);
  await page.evaluate(() => {
    const ring = name => document.querySelector('[data-testid="gesture-' + name + '-ring"]');
    const nodes = [ring('inner'),ring('outer')];
    if (nodes.includes(null)) throw Error('Actual app is missing a testable feedback ring');
    window.readRings = () => nodes.map(el => {
      const css = getComputedStyle(el);
      return { scale: new DOMMatrix(css.transform).a, inlineScale: new DOMMatrix(el.style.transform).a, line: css.borderTopStyle,
        width: parseFloat(css.borderTopWidth), color: css.borderTopColor };
    });
    window.frames = [];
    function sample() {
      window.frames.push([performance.now(), ...window.readRings().map(r => r.scale)]);
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
}

const expected = { near: [1.065,1.02], far: [1.026,1.05], cancel: [.979,.962] };
const lines = { plain: ['dashed','dashed'], near: ['solid','dashed'], far: ['solid','solid'], cancel: ['dashed','solid'] };
async function observe(page, move, tier, pulse, text) {
  await page.evaluate(() => { window.frames = []; });
  await move();
  await page.clock.runFor(320);
  const { frames, rings, caption, live } = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="gesture-candidate"]');
    return { frames: window.frames, rings: window.readRings(), caption: c?.querySelector('[aria-live]')?.getAttribute('aria-label'),
      live: c?.querySelector('[aria-live]')?.getAttribute('aria-live') };
  });
  assert.deepEqual(rings.map(r => r.line), lines[tier]);
  assert.deepEqual(rings.map(r => r.scale), [1,1], 'Both rings must settle');
  if (text) { assert.match(caption, text); assert.equal(live, 'polite'); }
  if (tier === 'far') assert.ok(rings[1].width > rings[0].width);
  if (tier === 'cancel') {
    const [red, green, blue] = rings[1].color.match(/\d+/g).map(Number);
    assert.ok(red > green * 1.5 && red > blue * 1.5);
  }
  assert.ok(frames.length >= 18);
  const targets = expected[tier];
  const peaks = [1,2].map((index, i) => {
    const samples = frames.map(frame => frame[index]);
    if (!pulse) { assert.ok(samples.every(n => n === 1), 'Unexpected replay: ' + caption); return 1; }
    const peak = tier === 'cancel' ? Math.min(...samples) : Math.max(...samples);
    assert.ok(Math.abs(peak - targets[i]) < .003, 'Unexpected peak ' + peak + ' for ' + caption);
    const moving = samples.map(n => Math.abs(n - 1) > .001);
    const significant = samples.map(n => (n - 1) / (targets[i] - 1) > .6);
    assert.equal(significant.filter((b, j) => b && !significant[j-1]).length, 1, 'Expected one pulse');
    assert.ok(moving.lastIndexOf(true) <= (tier === 'cancel' ? 14 : 16));
    return peak;
  });
  return { caption, tier, lines: rings.map(r => r.line), peaks, frames: frames.map(([ms,a,b]) => [ms - frames[0][0], a, b]) };
}

test('one hold replays only on classifier changes, including demotion, direction change and re-entry', async t => {
  const page = await open(t);
  await instrument(page);
  const drag = await hold(page), rows = [];
  for (const [dx,dy,tier,pulse,text] of [
    [14,0,'plain',false,/默认档/], [-50,0,'near',true,/H2/], [-80,0,'far',true,/H1/],
    [-70,0,'far',false,/H1/], [-68,0,'far',false,/H1/], [-64,0,'near',true,/H2/],
    [50,0,'near',true,/H3/], [0,0,'plain',false,/默认档/], [50,0,'near',true,/H3/],
    [0,-90,'plain',false,/^无录音可取消 · 松手归中$/],
  ]) rows.push(await observe(page, () => drag.move(dx,dy), tier,pulse,text));
  await page.mouse.up();
  assert.equal(await captureState(page), false);
  assert.equal(await id(page,'gesture-candidate').count(), 0);
  assert.equal(await page.evaluate(() => window.micRequests), 0);
  await id(page,'draft-pane').getByText('文稿为空').waitFor();
  save('classifier-frames.json', rows);
});

test('rapid switch continues at displayed scale, reduced motion stops and never replays on preference change', async t => {
  const page = await open(t, { deferMotionChange: true });
  await instrument(page);
  const drag = await hold(page);
  const scales = (key = 'scale') => page.evaluate(key => window.readRings().map(r => r[key]), key);
  const setPreference = async reducedMotion => {
    await page.evaluate(() => window.observeMotionChange());
    await page.emulateMedia({ reducedMotion });
    assert.equal(await page.evaluate(() => window.motionChanged), reducedMotion === 'reduce');
  };
  const deliverPreference = () => page.evaluate(() => {
    for (const callback of window.deliverMotionChanges.splice(0)) callback();
  });
  await drag.move(50,0);
  await page.clock.runFor(48);
  const near = await scales();
  assert.ok(near[0] > 1.035 && near[1] > 1.01);
  await drag.move(90,0);
  assert.deepEqual(await scales(), near, 'No jump to rest on a rapid transition');
  await page.clock.runFor(64);
  const far = await scales();
  assert.ok(far[0] < near[0] && far[0] >= 1.025 && far[1] > 1.04 && far[1] <= 1.051);
  await setPreference('reduce');
  assert.deepEqual(await scales(), [1,1], 'The browser applies reduced motion before the app receives the event');
  assert.ok((await scales('inlineScale'))[1] > 1.04, 'The application callback is still pending');
  await deliverPreference();
  await page.clock.runFor(32);
  assert.deepEqual(await scales('inlineScale'), [1,1], 'The change event stops the underlying pulse');
  await observe(page, () => drag.move(-48,0), 'near',false,/H2/);
  await setPreference('no-preference');
  await deliverPreference();
  await observe(page, () => drag.move(-50,0), 'near',false,/H2/);
  await observe(page, () => drag.move(-90,0), 'far',true,/H1/);
  await setPreference('reduce');
  // A classifier change during the delivery gap must not run a masked animation.
  await drag.move(50,0);
  await id(page, 'gesture-candidate').getByText(/^H3/).waitFor();
  await page.clock.runFor(48);
  const deferredScales = await scales('inlineScale');
  assert.deepEqual(deferredScales, [1,1], 'A new pulse started before the reduced-motion change event arrived');
  await setPreference('no-preference');
  assert.deepEqual(await scales(), [1,1], 'Re-enabling motion must not reveal a pulse from the delivery gap');
  await deliverPreference();
  await page.mouse.up();
  save('rapid-switch.json', {near, far, deferredScales});
});

test('recording cancel, interruption, lost capture, and release-only far crossing use the business responder', async t => {
  const page = await open(t, { controlled: true });
  await instrument(page);
  const completed = [];
  const cdp = await page.context().newCDPSession(page);
  for (const reason of ['releaseCancel','pointercancel','lostpointercapture','Escape','blur','releaseFar']) {
    const drag = await hold(page);
    if (reason === 'releaseCancel') {
      const row = await observe(page, () => drag.move(0,-95), 'cancel', true, /^取消本段 · 松手取消$/);
      save('recording-cancel.json', row);
      if (evidence) save('recording-cancel.png', await page.screenshot());
    } else {
      await drag.move(95,0); // Directly enter far, with no intervening near move.
      await page.clock.runFor(48);
      assert.ok(await page.evaluate(() => window.readRings()[1].scale > 1.03));
    }
    assert.equal(await captureState(page), true);
    assert.deepEqual(await page.evaluate(() => window.finishes), completed);
    if (reason === 'releaseFar') {
      await drag.move(-50,0);
      assert.match(await id(page,'gesture-candidate').textContent(), /^H2/);
      await cdp.send('Input.dispatchMouseEvent', { type:'mouseReleased', button:'left', buttons:0, x:drag.x+90, y:drag.y });
    } else if (reason === 'lostpointercapture') {
      await id(page,'voice-pane').evaluate(el => el.releasePointerCapture(window.lastPointer));
      await drag.move(94,0); // UA dispatches the trusted lostpointercapture before this move.
    } else if (reason === 'pointercancel') {
      await id(page,'voice-pane').evaluate(el => el.dispatchEvent(new PointerEvent('pointercancel', {pointerId:window.lastPointer,bubbles:true})));
    } else if (reason === 'Escape') await page.keyboard.press('Escape');
    else if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else await page.mouse.up();
    const interrupted = !['releaseFar','releaseCancel'].includes(reason);
    completed.push([reason === 'releaseFar' ? 'h4' : 'cancel',interrupted]);
    assert.deepEqual(await page.evaluate(() => window.finishes), completed);
    assert.equal(await captureState(page), false);
    assert.equal(await id(page,'gesture-candidate').count(), 0);
    assert.deepEqual(await page.evaluate(() => window.readRings().map(r => [r.scale,r.line])), [[1,'dashed'],[1,'dashed']]);
    if (interrupted || reason === 'releaseFar') await page.mouse.up();
  }
  save('terminations.json', completed);
});

test('voice activation reports missing ASR, then the recovery button opens settings and regains focus', async t => {
  const page = await open(t);
  const pane = button(page,'语音操作区');
  for (const activate of [() => pane.press('Enter'), () => pane.press('Space'), () => pane.evaluate(el => el.click())]) {
    await activate();
    await page.getByText('未开始录音 · 识别服务尚未配置',{exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog',{name:'设置'}).count(),0);
    await button(page,'打开语音设置').click();
    const dialog = page.getByRole('dialog',{name:'设置'});
    await dialog.getByRole('heading',{name:'麦克风权限'}).waitFor();
    await button(dialog,'关闭').click();
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(() => document.activeElement?.dataset.testid === 'voice-settings');
  }
  assert.equal(await page.evaluate(() => window.micRequests), 0);
});
