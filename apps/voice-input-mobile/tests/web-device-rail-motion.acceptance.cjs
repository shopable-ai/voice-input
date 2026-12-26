// Start Expo Web, then run with VOICE_WEB_ORIGIN and NODE_PATH set as needed.
// Set VOICE_MOTION_TRACE to a directory to save Chromium's per-frame measurements.
const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const origin = new URL(process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8082');
const rows = ['local', 'receiver-fixture-1', 'receiver-fixture-2', 'receiver-fixture-3', 'manage'];
const toggleSelector = '[aria-controls="device-rail"]';
const timingMessage = (label, times) => label + ' (ms): ' + times.map(Math.round).join(', ');
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.VOICE_BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

async function installRecorder(page) {
  await page.evaluate(toggleSelector => {
    const rail = document.querySelector('[data-testid="device-rail"]');
    const trace = { clicks: [], frames: [] };
    function read() {
      const moving = [...rail.querySelectorAll('[data-testid^="device-rail-motion-"]')];
      const measurements = moving.map(element => {
        const style = getComputedStyle(element);
        const matrix = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
        const { y: top } = element.getBoundingClientRect();
        return [element.dataset.testid.slice('device-rail-motion-'.length), {
          x: matrix.m41, y: matrix.m42, top, opacity: Number(style.opacity),
        }];
      });
      return {
        time: performance.now(),
        expanded: document.querySelector(toggleSelector).getAttribute('aria-expanded') === 'true',
        display: getComputedStyle(rail).display,
        rows: Object.fromEntries(measurements),
      };
    }
    document.addEventListener('click', event => {
      if (event.target.closest(toggleSelector)) trace.clicks.push(read());
    }, true);
    function record() {
      if (trace.frames.length >= 1200) trace.frames.shift();
      trace.frames.push(read());
      requestAnimationFrame(record);
    }
    window.deviceRailMotionTrace = trace;
    requestAnimationFrame(record);
  }, toggleSelector);
}

async function withFixture(name, options, run) {
  const { full = false, viewport = { width: 390, height: 844 }, list, reducedMotion = 'no-preference' } = options;
  const context = await browser.newContext({ viewport, hasTouch: true, reducedMotion });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    // Keep Expo's generated HTML, query flags and assets. Replace only its Metro entry.
    await page.route(url => url.origin === origin.origin && /^\/index(?:\.[cm]?[jt]sx?)?\.bundle$/.test(url.pathname)
      && url.searchParams.get('platform') === 'web', route => {
      const entry = new URL(route.request().url());
      entry.pathname = '/tests/fixtures/device-rail-motion.tsx.bundle';
      return route.continue({ url: entry.href });
    });
    const url = new URL(origin);
    if (list) url.searchParams.set('list', list);
    await page.goto(url.href);
    const button = label => page.getByRole('button', { name: label, exact: true });
    const toggle = page.locator(toggleSelector);
    const rail = page.getByTestId('device-rail');
    await toggle.waitFor({ timeout: 10_000 });
    if (full) {
      await button('全屏语音').tap();
      await button('显示文稿').waitFor();
    }
    const box = await toggle.boundingBox();
    const tapToggle = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await run({ page, button, toggle, rail, tapToggle });
    assert.deepEqual(errors, []);
  } finally {
    try {
      if (process.env.VOICE_MOTION_TRACE) {
        const trace = await page.evaluate(() => window.deviceRailMotionTrace);
        if (trace) {
          await mkdir(process.env.VOICE_MOTION_TRACE, { recursive: true });
          await writeFile(join(process.env.VOICE_MOTION_TRACE, name + '.json'), JSON.stringify({
            browser: browser.version(), platform: process.platform, viewport, full, ...trace,
          }));
        }
      }
    } finally {
      await context.close();
    }
  }
}

async function waitForTarget(page, expanded) {
  await page.waitForFunction(({ toggleSelector, expanded }) =>
    document.querySelector(toggleSelector).getAttribute('aria-expanded') === String(expanded), { toggleSelector, expanded });
}

async function waitForSettled(page, expanded) {
  await waitForTarget(page, expanded);
  await page.waitForFunction(expanded => {
    const rail = document.querySelector('[data-testid="device-rail"]');
    if (!expanded) return getComputedStyle(rail).display === 'none';
    const visibleRows = [...rail.querySelectorAll('[data-testid^="device-rail-motion-"]')];
    return getComputedStyle(rail).display !== 'none' && visibleRows.length > 0 && visibleRows.every(row => {
      const style = getComputedStyle(row);
      return Number(style.opacity) > .999 && (style.transform === 'none' || new DOMMatrixReadOnly(style.transform).isIdentity);
    });
  }, expanded, { timeout: 1800 });
  await nextPaint(page);
}

function nextPaint(page) {
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

function verifyTimeline(trace, index, opening) {
  const click = trace.clicks[index];
  const nextClickTime = trace.clicks[index + 1]?.time ?? Infinity;
  const frames = trace.frames.filter(frame => frame.time > click.time && frame.time < nextClickTime);
  assert.equal(frames[0].expanded, opening, 'toolbar expanded state must update on the first paint');
  const shown = frames.filter(frame => frame.display !== 'none');
  const firstMotion = rows.map(row => {
    const initialX = shown[0].rows[row].x;
    const moved = shown.find(frame => {
      const { x, opacity } = frame.rows[row];
      return opening ? opacity > .035 || x < initialX - .35 : opacity < .965 || Math.abs(x) > .35;
    });
    assert.ok(moved, row + ' must have a moving frame');
    return moved.time - click.time;
  });
  const order = opening ? firstMotion : [...firstMotion].reverse();
  const gaps = order.slice(1).map((time, index) => time - order[index]);
  const averageGap = (order.at(-1) - order[0]) / gaps.length;
  assert.ok(gaps.every(gap => gap >= 30 && gap <= 92) && averageGap >= 48 && averageGap <= 72, timingMessage('stagger gaps', gaps));
  for (const row of rows) {
    const poses = shown.map(frame => frame.rows[row]);
    const initialTop = poses[0].top;
    assert.ok(poses.every(pose => Math.abs(pose.y) < .01 && Math.abs(pose.top - initialTop) < 1), row + ' moved vertically');
    assert.ok(Math.max(...poses.map(pose => pose.x)) >= (row === 'manage' ? 7 : 10), row + ' never reached the right offset');
    if (opening) {
      assert.ok(Math.min(...poses.map(pose => pose.x)) <= (row === 'manage' ? -.75 : -1.65), row + ' missed the left overshoot');
    } else {
      assert.ok(poses.every((pose, index) => index === 0 || pose.x >= poses[index - 1].x - .05), row + ' must slide right on exit');
    }
    assert.ok(Math.min(...poses.map(pose => pose.opacity)) < .24, row + ' never faded');
  }
  const settled = frames.find(frame => opening
    ? frame.display !== 'none' && rows.every(row => Math.abs(frame.rows[row].x) < .08 && frame.rows[row].opacity > .999)
    : frame.display === 'none');
  assert.ok(settled, 'rail must settle after animation');
  // At 60 Hz the detected onset and settlement are quantized. Allow two frames of CI jitter.
  const duration = settled.time - click.time;
  assert.ok(duration >= 390 && duration <= 485, timingMessage('settlement', [duration]));
  assert.ok(shown.length >= 12, 'keep rendering the overlay as the exit finishes');
  return timingMessage(opening ? 'entry' : 'exit', [...order, duration]);
}

for (const [mode, full, viewport] of [
  ['split', false, { width: 320, height: 568 }],
  ['full', true, { width: 390, height: 844 }],
]) {
  test(mode + ' mode staggers real DeviceRail rows in exact reverse order and shields touch', async context => {
    await withFixture(mode + '-timeline', { full, viewport }, async ({ page, button, toggle, rail, tapToggle }) => {
      const readLayout = () => page.evaluate(() => ['work', 'draft', 'split', 'preview', 'gesture'].map(name =>
        document.querySelector('[data-testid="fixture-' + name + '"]')?.getBoundingClientRect().toJSON() ?? null));
      const stableLayout = await readLayout();
      const readEvents = async () => JSON.parse(await page.getByTestId('fixture-events').textContent());
      const initialEvents = await readEvents();
      const manage = button('添加或管理电脑');
      const receiverRow = rail.getByTestId('device-rail-motion-receiver-fixture-3');
      const tapAt = async ({ x, y, width, height }) => page.touchscreen.tap(x + width / 2, y + height / 2);
      const { y, height } = stableLayout[0];
      const tapOutside = () => page.touchscreen.tap(32, y + height - 32);

      await tapToggle();
      await waitForSettled(page, true);
      const manageBox = await manage.boundingBox();
      const receiverBox = await receiverRow.boundingBox();
      assert.ok(manageBox && receiverBox);
      await tapToggle();
      await waitForSettled(page, false);
      await installRecorder(page);

      await tapToggle();
      await waitForTarget(page, true);
      assert.equal(await rail.getByRole('button').count(), 0, 'entering rows must stay out of the accessibility tree');
      await tapAt(receiverBox);
      await tapAt(manageBox);
      assert.deepEqual(await readEvents(), initialEvents, 'entering rows must block both their own action and the recording gesture');
      assert.deepEqual(await readLayout(), stableLayout);
      await waitForSettled(page, true);
      assert.deepEqual(await readLayout(), stableLayout);

      await tapAt(receiverBox);
      await manage.tap();
      const eventsAfterActivation = { ...initialEvents, selected: 'fixture-3', managementPresses: 1, selectionPresses: 1 };
      assert.deepEqual(await readEvents(), eventsAfterActivation);

      await tapToggle();
      await waitForTarget(page, false);
      assert.equal(await rail.getByRole('button').count(), 0, 'exiting rows must stay out of the accessibility tree');
      await tapAt(manageBox);
      await tapAt(receiverBox);
      assert.deepEqual(await readEvents(), eventsAfterActivation, 'exiting rows must block both their own action and the recording gesture');
      assert.deepEqual(await readLayout(), stableLayout);
      await waitForSettled(page, false);
      assert.deepEqual(await readLayout(), stableLayout);
      assert.equal(await rail.count(), 1);
      assert.equal(await manage.count(), 0);
      const trace = await page.evaluate(() => window.deviceRailMotionTrace);
      context.diagnostic(verifyTimeline(trace, 0, true));
      context.diagnostic(verifyTimeline(trace, 1, false));

      await tapOutside();
      assert.equal((await readEvents()).gesturePresses, 1);
      assert.equal(await toggle.isDisabled(), true);
      await tapToggle();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await tapOutside();
      assert.equal((await readEvents()).gesturePresses, 2);
      assert.equal(await toggle.isEnabled(), true);

      await tapToggle();
      await waitForSettled(page, true);
      await tapOutside();
      assert.equal(await toggle.isDisabled(), true);
      assert.equal(await manage.isDisabled(), true);
      assert.equal(await button('Fixture computer 3').isDisabled(), true);
      const lockedEvents = await readEvents();
      assert.equal(lockedEvents.gesturePresses, 3);
      await tapAt(manageBox);
      await tapAt(receiverBox);
      await tapToggle();
      assert.deepEqual(await readEvents(), lockedEvents);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    });
  });
}

async function waitForMidflight(page, row, opening) {
  await page.waitForFunction(({ row, opening }) => {
    const style = getComputedStyle(document.querySelector('[data-testid="device-rail-motion-' + row + '"]'));
    const x = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform).m41;
    const opacity = Number(style.opacity);
    return opening ? x > 1 && x < 9 && opacity > .1 && opacity < .9 : x > .2 && opacity > .15 && opacity < .9;
  }, { row, opening }, { timeout: 900 });
}

function verifyReversal(trace, index, row, opening) {
  const click = trace.clicks[index];
  const previous = click.rows[row];
  const frames = trace.frames.filter(frame => frame.time > click.time && frame.time < (trace.clicks[index + 1]?.time ?? Infinity));
  assert.equal(frames[0].expanded, opening, 'reversal must update aria-expanded immediately');
  assert.equal(frames[0].display, 'flex', 'reversal must keep the rail visible');
  assert.ok(previous.opacity > .03 && previous.opacity < .97, 'reversal must interrupt a moving row');
  for (const [id, pose] of Object.entries(click.rows)) {
    const next = frames[0].rows[id];
    assert.ok(Math.abs(next.x - pose.x) < 5 && Math.abs(next.opacity - pose.opacity) < .42,
      id + ' jumped between reversal frames: ' + JSON.stringify({ before: pose, after: next }));
  }
  const resumed = frames.filter(frame => frame.display !== 'none' && frame.time - click.time < 300);
  assert.ok(resumed.some(frame => opening ? frame.rows[row].opacity > previous.opacity + .03 : frame.rows[row].opacity < previous.opacity - .03),
    row + ' did not resume toward the new target');
}

test('midflight reversals preserve the rendered pose and 20 rapid touches honor the last target', async () => {
  await withFixture('reversals', {}, async ({ page, rail, toggle, button, tapToggle }) => {
    await installRecorder(page);
    await tapToggle();
    await waitForMidflight(page, 'local', true);
    await tapToggle();
    await waitForSettled(page, false);

    await tapToggle();
    await waitForSettled(page, true);
    await tapToggle();
    await waitForMidflight(page, 'manage', false);
    await tapToggle();
    await waitForSettled(page, true);

    for (let index = 0; index < 20; index++) {
      await tapToggle();
      await waitForTarget(page, index % 2 === 1);
    }
    await waitForSettled(page, true);
    assert.equal(await toggle.evaluate(element => document.activeElement === element), true);
    assert.equal(await rail.locator('[data-testid^="device-rail-motion-"]').count(), rows.length);
    for (const row of rows) assert.equal(await rail.getByTestId('device-rail-motion-' + row).count(), 1);
    assert.equal(await button('添加或管理电脑').count(), 1);
    const trace = await page.evaluate(() => window.deviceRailMotionTrace);
    verifyReversal(trace, 1, 'local', false);
    verifyReversal(trace, 4, 'manage', true);
    assert.equal(trace.clicks.length, 25);
    const rapidClicks = trace.clicks.slice(5);
    assert.ok(rapidClicks.every((click, index) => index === 0 || click.time - rapidClicks[index - 1].time < 170),
      'the burst must reverse before a full transition can settle');
    await tapToggle();
    await waitForSettled(page, false);
    assert.equal(await rail.count(), 1);
    assert.equal(await button('添加或管理电脑').count(), 0);
    assert.equal(await toggle.evaluate(element => document.activeElement === element), true);
  });
});

test('long scrolled list compresses the stagger and keeps newly exposed rows readable', async context => {
  await withFixture('scroll', { list: 'long', viewport: { width: 320, height: 568 } }, async ({ page, rail, tapToggle }) => {
    const scroll = rail.getByTestId('device-rail-scroll');
    const scrollTop = () => scroll.evaluate(element => element.scrollTop);
    const waitForScroll = top => page.waitForFunction(top =>
      document.querySelector('[data-testid="device-rail-scroll"]').scrollTop > top, top);
    await installRecorder(page);
    await tapToggle();
    await waitForSettled(page, true);
    const box = await scroll.boundingBox();
    const work = await page.getByTestId('fixture-work').boundingBox();
    assert.ok(box.height < work.height && box.y + box.height <= work.y + work.height);
    const firstEntry = await page.evaluate(() => window.deviceRailMotionTrace);
    const opened = firstEntry.frames.filter(frame => frame.expanded && frame.display !== 'none');
    const moving = Object.keys(opened[0].rows).filter(id => id !== 'manage' && opened.some(frame => frame.rows[id].opacity < .95));
    assert.ok(moving.length > 4 && moving.length < 21);
    const firstOnsets = moving.map(id => opened.find(frame => frame.rows[id].opacity > .035).time);
    assert.ok(firstOnsets.every((time, index) => index === 0 || time > firstOnsets[index - 1]));
    assert.ok((firstOnsets.at(-1) - firstOnsets[0]) / (moving.length - 1) < 54);
    const settled = opened.find(frame => frame.rows.manage.opacity === 1 && Math.abs(frame.rows.manage.x) < .01);
    const duration = settled.time - firstEntry.clicks[0].time;
    assert.ok(duration >= 410 && duration <= 485, timingMessage('long-list settlement', [duration]));
    context.diagnostic(timingMessage('long-list entry', [...firstOnsets.map(time => time - firstEntry.clicks[0].time), duration]));
    const wheel = async delta => {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, delta);
    };
    await wheel(180);
    await waitForScroll(100);
    const scrolled = await scrollTop();
    await tapToggle();
    await waitForSettled(page, false);
    await tapToggle();
    await waitForTarget(page, true);
    assert.equal(await scrollTop(), scrolled);
    const sampleVisible = () => scroll.evaluate(element => {
      const box = element.getBoundingClientRect();
      const visibleRows = [...element.querySelectorAll('[data-testid^="device-rail-motion-"]')].filter(row => {
        const rect = row.getBoundingClientRect();
        return rect.top < box.bottom && rect.bottom > box.top;
      });
      return { time: performance.now(), rows: visibleRows.map(row => ({ id: row.dataset.testid, opacity: Number(getComputedStyle(row).opacity) })) };
    });
    const beforeScroll = await sampleVisible();
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height - 24;
    const touch = (type, offset) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: offset == null ? [] : [{ x, y: y - offset }],
    });
    await touch('touchStart', 0);
    try {
      await touch('touchMove', 42);
      await touch('touchMove', 178);
      await waitForScroll(scrolled + 80);
      const sampled = await sampleVisible();
      const trace = await page.evaluate(() => window.deviceRailMotionTrace);
      assert.ok(sampled.time - trace.clicks.at(-1).time < 390, 'touch scroll must expose rows before entry would settle');
      const exposed = sampled.rows.filter(row => !beforeScroll.rows.some(previous => previous.id === row.id));
      assert.ok(exposed.length > 0 && exposed.every(row => row.opacity > .97),
        'scrolling during entry left newly visible rows blank: ' + JSON.stringify(sampled.rows));
    } finally {
      await touch('touchEnd');
    }
    await waitForSettled(page, true);
    const duringMotionScroll = await scrollTop();
    assert.ok(duringMotionScroll > scrolled + 80);
    await tapToggle();
    await waitForSettled(page, false);
    await tapToggle();
    await waitForSettled(page, true);
    assert.equal(await scrollTop(), duringMotionScroll);
  });
});

test('reduced motion opens and hides without moving frames or leaving hidden focus targets', async () => {
  await withFixture('reduced-motion', { reducedMotion: 'reduce' }, async ({ page, button, rail, toggle, tapToggle }) => {
    await installRecorder(page);
    await tapToggle();
    await waitForSettled(page, true);
    const receiver = button('Fixture computer 3');
    await receiver.focus();
    assert.equal(await receiver.evaluate(element => document.activeElement === element), true);
    await tapToggle();
    await waitForSettled(page, false);
    const { clicks, frames } = await page.evaluate(() => window.deviceRailMotionTrace);
    const entering = frames.filter(frame => frame.time > clicks[0].time && frame.time < clicks[1].time);
    const exiting = frames.filter(frame => frame.time > clicks[1].time);
    assert.ok(entering.length && exiting.length);
    assert.ok(entering.every(frame => frame.expanded && frame.display !== 'none' &&
      rows.every(row => frame.rows[row].x === 0 && frame.rows[row].opacity === 1)));
    assert.ok(exiting.every(frame => !frame.expanded && frame.display === 'none'));
    assert.equal(await rail.count(), 1);
    assert.equal(await receiver.count(), 0);
    assert.equal(await button('添加或管理电脑').count(), 0);
    assert.equal(await toggle.evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Tab');
    assert.equal(await rail.evaluate(element => element.contains(document.activeElement)), false);
  });
});
