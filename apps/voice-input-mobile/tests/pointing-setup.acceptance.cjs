// From apps/voice-input-mobile with Playwright available on NODE_PATH:
// VOICE_BROWSER_CHANNEL=chrome node --test tests/pointing-setup.acceptance.cjs
// Set POINTING_SETUP_RUN to a new directory name to archive full viewport PNGs.
const assert = require('node:assert/strict');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { bundle, sha256 } = require('./pointing-setup.fixture.cjs');

function archiveDirectory() {
  const tag = process.env.POINTING_SETUP_RUN;
  if (!tag) return;
  assert.match(tag, /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
  const base = join(__dirname, '../evidence/f52-2026-12-26/setup');
  mkdirSync(base, { recursive: true });
  const dir = join(base, tag);
  mkdirSync(dir); // Refuse to overwrite an earlier run.
  return dir;
}

// Check all of the scrollable content, including rows outside the saved viewport.
function layout() {
  const scroller = document.querySelector('[data-testid="settings-scroll"]');
  const box = scroller.getBoundingClientRect();
  const violations = [];
  let targets = 0;
  let minWidth = Infinity;
  let minHeight = Infinity;
  for (const el of scroller.querySelectorAll('*')) {
    const rect = el.getBoundingClientRect();
    if (rect.left < box.left - 1 || rect.right > box.right + 1 || el.scrollWidth > el.clientWidth + 1) {
      violations.push(['overflow', el.outerHTML.slice(0, 130), rect.left, rect.right]);
    }
    if (el.matches('[role="button"], [role="radio"], input')) {
      targets++;
      minWidth = Math.min(minWidth, rect.width);
      minHeight = Math.min(minHeight, rect.height);
    }
    if (el.firstChild?.nodeType === Node.TEXT_NODE) {
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const line of range.getClientRects()) {
        if (line.left < rect.left - 1 || line.right > rect.right + 1 || line.top < rect.top - 1 || line.bottom > rect.bottom + 1) {
          violations.push(['clipped', el.textContent, line.toJSON(), rect.toJSON()]);
        }
      }
    }
  }
  return { left: box.left, right: box.right, width: document.documentElement.scrollWidth,
    top: scroller.scrollTop, height: scroller.clientHeight, content: scroller.scrollHeight,
    fontScale: window.fontScale, pageY: window.scrollY, targets, minWidth, minHeight, violations };
}

async function verifyChoices(page, scale, shot) {
  const list = page.getByTestId('computer-choices');
  const button = name => page.getByRole('button', { name, exact: true });
  const rows = list.getByRole('button').filter({ hasText: /:\d{4}/ });
  const groups = list.getByRole('radiogroup');
  const devices = [
    { key: 'a', name: '工作机', alias: '左侧', address: '192.0.2.11:8088', mode: 'panel', cue: 1 },
    { key: 'b', name: '工作机', address: '192.0.2.12:8088', mode: 'focused', cue: 'name' },
    { key: 'c', name: '会议室长名称工作站工作机', address: 'desktopmulticomputerlabstation03.example.test:9088' },
  ];
  const names = ['左侧（工作机）', '工作机', '会议室长名称工作站工作机'];
  const details = ['面板文稿 · 短音一', '光标直写 · 报电脑名', '未确认去向 · 手机提示'];
  await page.evaluate(devices => {
    fixture.props.devices = devices;
    fixture.choices = true;
    fixture.render();
  }, devices);
  await rows.nth(2).waitFor();
  const fontSize = await rows.first().locator(':scope > *').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  assert.equal(fontSize, 15 * scale);
  assert.equal(await list.getByText('已选 ·', { exact: false }).count(), 0);
  for (const i of [0, 2, 1]) {
    const row = rows.nth(i);
    assert.equal(await row.getAttribute('aria-label'), [names[i], devices[i].address, details[i]].join(' · '));
    await row.click();
    await list.getByText('已选 · ' + names[i], { exact: true }).waitFor();
    assert.deepEqual((await row.innerText()).split('\n'), ['已选 · ' + names[i], devices[i].address, details[i]]);
    assert.equal(await list.getByRole('button', { pressed: true }).count(), 1);
    assert.equal(await row.getAttribute('aria-pressed'), 'true');
  }
  await shot(({ 1: '19-choices', 1.6: '20-choices-160', 2: '21-choices-200' })[scale], page, list);
  if (scale === 2) await shot('22-long-address', page, rows.nth(1));
  await button('写入成功提示').click();
  await groups.nth(2).waitFor();
  assert.equal(await button('写入成功提示').getAttribute('aria-expanded'), 'true');
  const selected = () => list.locator('[role="radio"][aria-checked="true"]').allInnerTexts();
  assert.deepEqual(await selected(), ['✓ 短音一', '✓ 报电脑名', '✓ 手机提示']);
  for (const [i, label] of [[0, '短音二'], [2, '短音三'], [1, '静音']]) {
    const identity = names[i] + ' · ' + devices[i].address;
    const group = groups.nth(i);
    assert.equal(await group.getAttribute('aria-label'), identity);
    assert.equal(await group.getByRole('radio').count(), 6);
    const radio = group.getByRole('radio', { name: label + ' · ' + identity, exact: true });
    await radio.click();
    assert.equal(await radio.getAttribute('aria-checked'), 'true');
    assert.equal(await group.locator('[aria-checked="true"]').count(), 1);
    if (scale === 2) await shot(['23-cue-a', '25-cue-b', '24-cue-c'][i], page, group.locator('..'));
  }
  assert.deepEqual(await selected(), ['✓ 短音二', '✓ 静音', '✓ 短音三']);
  await page.evaluate(() => { fixture.muted = true; fixture.render(); });
  const muted = list.getByText('提示音已关闭，可在偏好设置中开启。');
  await muted.waitFor();
  assert.match(await rows.nth(0).innerText(), /面板文稿 · 短音二（提示音已关闭）/);
  assert.match(await rows.nth(1).innerText(), /光标直写 · 静音/);
  if (scale === 1.6) await shot('26-muted', page, muted);
  await button('写入成功提示').click();
  assert.equal(await button('写入成功提示').getAttribute('aria-expanded'), 'false');
  await button('指向选机').click();
  assert.ok(await button('试指').isDisabled());
  assert.ok(await button('确认启用').isDisabled());
  await button('校准方向').click();
  const select = button('校准 工作机 · ' + devices[1].address);
  if (scale === 2) await shot('27-pick-address', page, select);
  await select.click();
  const alias = page.getByRole('textbox', { name: '本机别名' });
  await alias.waitFor();
  if (scale === 2) await shot('28-large-cancel', page, alias);
  await button('取消校准').click();
  await button('确认启用').scrollIntoViewIfNeeded();
  const end = await page.evaluate(layout);
  assert.ok(end.top > 0 && !end.pageY && end.content > end.height);
  assert.deepEqual(end.violations, []);
  if (scale === 2) await shot('29-end', page, button('确认启用'));
  await page.evaluate(() => { fixture.props.disabled = true; fixture.render(); });
  assert.ok(await rows.first().isDisabled());
  await button('写入成功提示').click();
  assert.ok(await groups.first().getByRole('radio').first().isDisabled());
  await page.evaluate(() => { fixture.props.devices = fixture.props.devices.slice(0, 1); fixture.render(); });
  await button('指向选机').waitFor({ state: 'detached' });
  assert.equal(await rows.count(), 0);
  assert.deepEqual(await selected(), ['✓ 短音二']);
  const events = await page.evaluate(() => fixture.events);
  assert.deepEqual(events, [
    { select: 'a' }, { select: 'c' }, { select: 'b' },
    { key: 'a', cue: 2 }, { key: 'c', cue: 3 }, { key: 'b', cue: 'silent' },
  ]);
  return { scale, fontSize, events, end };
}

test('F5.2 controlled calibration, identification, cancellation and enablement', async () => {
  const dir = archiveDirectory();
  const { script, sources } = bundle();
  const viewport = { width: 320, height: 568 };
  const audit = {
    started: new Date().toISOString(), viewport, node: process.version,
    playwright: require('playwright/package.json').version,
    sources, bundleSha256: sha256(script), runnerSha256: sha256(readFileSync(__filename)),
    fixtureSha256: sha256(readFileSync(require.resolve('./pointing-setup.fixture.cjs'))),
    screenshots: [], checks: [], requests: 0, pageErrors: [],
  };
  const browser = await chromium.launch({ channel: process.env.VOICE_BROWSER_CHANNEL, headless: true });
  try {
    audit.browser = browser.version();
    async function open(fontScale) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1, locale: 'zh-CN', serviceWorkers: 'block' });
      page.setDefaultTimeout(5000);
      page.on('pageerror', error => audit.pageErrors.push(error.message));
      await page.route('**/*', route => { audit.requests++; return route.abort(); });
      await page.routeWebSocket('**/*', socket => { audit.requests++; return socket.close(); });
      const margin = fontScale > 1 ? 28 : 12;
      await page.setContent('<meta charset="utf-8"><style>body{margin:0 ' + margin + 'px}</style><div id="app"></div>');
      await page.evaluate(factor => { window.fontScale = factor; }, fontScale);
      await page.addScriptTag({ content: script });
      return page;
    }
    const page = await open(1);
    const button = name => page.getByRole('button', { name, exact: true });
    const click = name => button(name).click();
    const wait = text => page.getByText(text).first().waitFor();
    const events = () => page.evaluate(() => fixture.events);
    const profiles = () => page.evaluate(() => fixture.props.devices);
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const enable = button('确认启用');
    const alias = page.getByRole('textbox', { name: '本机别名' });

    async function shot(name, target = page, anchor) {
      if (anchor) await anchor.evaluate(el => el.scrollIntoView({ block: 'start' }));
      const bounds = await target.evaluate(layout);
      assert.ok(bounds.width <= viewport.width && bounds.left >= 0 && bounds.right <= viewport.width, name);
      assert.equal(bounds.pageY, 0);
      assert.deepEqual(bounds.violations, [], name);
      assert.ok(bounds.minWidth >= 44 && bounds.minHeight >= 44, JSON.stringify(bounds));
      const png = await target.screenshot({ animations: 'disabled' });
      const file = name + '.png';
      if (dir) writeFileSync(join(dir, file), png);
      audit.screenshots.push({ file, sha256: sha256(png), bounds, text: await target.locator('#app').innerText() });
    }

    async function listen(command) {
      await page.evaluate(value => { fixture.command = value; }, command);
      await click('说口令选电脑');
      await wait('说完了');
      assert.deepEqual((await events()).slice(-3), ['before', 'prepare', 'start']);
    }

    async function measure(yaw, halfWidth, halfHeight) {
      await page.evaluate(([y, w, h]) => {
        fixture.points = [[y, 0], [y - w, 0], [y + w, 0], [y, h], [y, -h]]
          .flatMap(([yaw, pitch]) => Array.from({ length: 3 }, () => ({ yaw, pitch })));
      }, [yaw, halfWidth, halfHeight]);
      for (const position of ['中心', '左侧', '右侧', '上方', '下方']) {
        for (let n = 1; n <= 3; n++) {
          await wait('对准' + position + ' · 第 ' + n + ' 次');
          await click('采集方向');
        }
      }
    }

    async function trial(yaw, expected) {
      await page.evaluate(yaw => fixture.points.push({ yaw, pitch: 0 }), yaw);
      await click('试指');
      await page.getByRole('status').filter({ hasText: expected }).waitFor();
    }

    await button('指向选机').waitFor();
    assert.equal(await button('校准方向').count(), 0);
    await click('指向选机');
    assert.ok(await enable.isDisabled());
    assert.ok(await button('试指').isDisabled());
    await click('校准方向');
    await wait('请先手选这台电脑');
    assert.equal(await button('校准 工作机 · c.test:8088').count(), 0);
    assert.deepEqual(await events(), []);
    await listen('把这个方向设为工作机');
    await click('说完了');
    await wait('有多台电脑同名');
    assert.equal(await button('采集方向').count(), 0);
    await shot('01-duplicate');
    await click('重新校准 工作机 · b.test:8088');
    await wait('对准中心');
    await click('取消校准');
    assert.deepEqual(await events(), ['before', 'prepare', 'start', 'stop', 'release', 'decode']);
    audit.checks.push('duplicate name blocked, address selection cancelled, no automatic capture');

    await click('校准方向');
    await listen('把这个方向设为电脑 A');
    await shot('02-listen');
    await click('说完了');
    await alias.fill(' 左边 ');
    await click('采集方向'); // No stable sample yet.
    await wait('请重新对准');
    await wait('已采集 0/15');
    await shot('03-retry');
    await measure(-20, 13, 9);
    await wait('已采集 15 次');
    assert.ok(!(await events()).some(e => e.save));
    await shot('04-confirm');
    await click('保存方向');
    await wait('左边（电脑 A）');
    assert.ok(await enable.isDisabled());
    assert.deepEqual((await events()).filter(e => e.save), [
      { save: 'a', range: { yaw: -20, pitch: 0, halfWidth: 13, halfHeight: 9 }, alias: '左边' },
    ]);
    audit.checks.push('voice selection, unstable sample retried, 15 holds saved only on confirmation');

    // Simulate the parent confirming C's destination, then calibrate by address.
    await page.evaluate(() => { Object.assign(fixture.props.devices[2], { mode: 'panel', panelKey: 'panel-c' }); fixture.render(); });
    await wait('c.test:8088 · 未校准');
    await click('校准方向');
    await click('校准 工作机 · c.test:8088');
    await measure(24, 16, 10);
    await click('保存方向');
    await wait('已试指 0/3');
    assert.deepEqual((await profiles()).map(d => d.range), [
      { yaw: -20, pitch: 0, halfWidth: 13, halfHeight: 9 },
      { yaw: 0, pitch: 0, halfWidth: 15, halfHeight: 7 },
      { yaw: 24, pitch: 0, halfWidth: 16, halfHeight: 10 },
    ]);
    await trial(-10, '方向太接近');
    await shot('05-ambiguous');
    await trial(-14, 'a.test:8088 · 已确认');
    await trial(-20, 'a.test:8088 · 已确认');
    await wait('已试指 1/3');
    await trial(9, 'b.test:8088 · 已确认');
    await wait('已试指 2/3');
    await page.evaluate(() => { fixture.offline = 'c'; });
    await trial(14, 'c.test:8088 · 离线');
    assert.ok(await enable.isDisabled());
    await shot('06-offline');
    await page.evaluate(() => { fixture.offline = null; });
    await trial(14, 'c.test:8088 · 已确认');
    await wait('已试指 3/3');
    assert.deepEqual((await events()).filter(e => e.identify).map(e => e.identify), ['a', 'a', 'b', 'c', 'c']);
    assert.ok(await enable.isEnabled());
    assert.equal((await events()).filter(e => e.enabled !== undefined).length, 0);
    await shot('07-ready');
    await page.evaluate(() => { fixture.rejectToggle = true; });
    await click('确认启用');
    await wait('未能更改指向选机');
    assert.equal(await button('关闭指向选机').count(), 0);
    await shot('10-enable-rejected');
    await page.evaluate(() => { fixture.rejectToggle = false; });
    await click('确认启用');
    await button('关闭指向选机').waitFor();
    await shot('08-enabled');
    await click('关闭指向选机');
    await wait('已试指 0/3');
    assert.ok(await enable.isDisabled());
    audit.checks.push('three independent ranges, ties, duplicates, offline without fallback, explicit enable and disable');

    await page.evaluate(() => fixture.points.push(new Promise(resolve => { fixture.late = resolve; })));
    await click('试指');
    await click('取消试指');
    await page.evaluate(() => { fixture.late({ yaw: -20, pitch: 0 }); fixture.delayIdentify = true; });
    await trial(24, '正在检查连接');
    await shot('11-identifying');
    await click('取消试指');
    assert.equal((await events()).at(-1), 'identify-aborted');
    await page.evaluate(() => { fixture.resolveIdentify('迟到提示'); fixture.delayIdentify = false; });
    await settle();
    assert.equal(await page.getByRole('status').count(), 0);
    await wait('已试指 0/3');
    await shot('12-trial-cancelled');
    await trial(-20, 'a.test:8088 · 已确认');
    await wait('已试指 1/3');
    assert.equal(await page.getByText('迟到提示').count(), 0);
    await page.evaluate(() => { fixture.props.devices[0].key = 'a2'; fixture.render(); });
    await wait('已试指 0/3');
    assert.ok(await enable.isDisabled());
    audit.checks.push('cancel before and during identify, abort signal, late result ignored, replacement key clears trials');

    const before = await profiles();
    await click('校准方向');
    await listen('把这个方向设为左边');
    await click('说完了');
    await alias.fill('靠窗');
    await click('仅保存别名');
    await wait('靠窗（电脑 A）');
    await click('校准方向');
    await click('重新校准 工作机 · b.test:8088');
    await measure(0, 0, 0);
    await wait('方向范围不清楚');
    await wait('已采集 0/15');
    await shot('09-rejected');
    await click('取消校准');
    before[0].alias = '靠窗';
    assert.deepEqual(await profiles(), before);
    audit.checks.push('alias-only update and rejected recalibration preserve all prior ranges');

    for (const exit of ['取消校准', '指向选机', 'disabled']) {
      await click('校准方向');
      await listen('把这个方向设为靠窗');
      if (exit === 'disabled') await page.evaluate(() => { fixture.props.disabled = true; fixture.render(); });
      else await click(exit);
      await button('说完了').waitFor({ state: 'detached' });
      assert.deepEqual((await events()).slice(-2), ['stop', 'release']);
      if (exit === '指向选机') await click('指向选机');
    }
    assert.ok(await button('校准方向').isDisabled());
    audit.events = await events();
    const ids = audit.events.filter(e => e.identify);
    assert.deepEqual(ids.map(e => e.identify), ['a', 'a', 'b', 'c', 'c', 'c', 'a']);
    assert.ok(ids.every(e => e.signal));
    assert.deepEqual(audit.events.filter(e => e.enabled !== undefined), [{ enabled: true }, { enabled: false }]);
    assert.deepEqual(audit.events.filter(e => e.save).map(e => e.save), ['a', 'c', 'a2']);
    for (const name of ['before', 'start', 'stop', 'release']) assert.equal(audit.events.filter(e => e === name).length, 6);
    assert.equal(audit.events.filter(e => e === 'decode').length, 3);
    audit.checks.push('cancel, collapse and disable release microphone without decoding');
    await page.evaluate(() => {
      fixture.props.disabled = false;
      fixture.denied = true;
      fixture.render();
    });
    await click('校准方向');
    await click('说口令选电脑');
    await wait('授权麦克风');
    assert.equal((await events()).at(-1), 'before');
    await shot('13-permission');
    await page.evaluate(() => {
      fixture.denied = false;
      fixture.prepare = new Promise(resolve => { fixture.ready = resolve; });
    });
    await click('说口令选电脑');
    await wait('正在准备本机普通话');
    await click('取消校准');
    await page.evaluate(() => fixture.ready());
    await settle();
    assert.equal((await events()).at(-1), 'prepare');
    await click('校准方向');
    await page.evaluate(() => { fixture.decode = new Promise(resolve => { fixture.decoded = resolve; }); });
    await listen('把这个方向设为靠窗');
    await click('说完了');
    await wait('正在本机识别');
    await shot('14-decoding');
    await click('取消校准');
    await page.evaluate(() => fixture.decoded());
    await settle();
    assert.deepEqual((await events()).slice(-4), ['stop', 'release', 'decode', 'cancel']);
    assert.equal(await button('采集方向').count(), 0);
    await click('校准方向');
    await click('重新校准 工作机 · b.test:8088');
    await page.evaluate(() => fixture.points.push(new Promise(resolve => { fixture.late = resolve; })));
    await click('采集方向');
    await wait('请保持手机稳定');
    await click('取消校准');
    await page.evaluate(() => fixture.late({ yaw: 0, pitch: 0 }));
    await settle();
    await click('校准方向');
    await click('重新校准 工作机 · b.test:8088');
    await wait('已采集 0/15');
    await shot('15-fresh-calibration');
    await click('取消校准');
    assert.deepEqual(await profiles(), before);
    audit.checks.push('permission denial, cancellation during prepare, decode and measurement, late results ignored');

    // Keep successes across an ordinary reorder, invalidate them on a new
    // destination even if the device and its saved angles stayed the same.
    await trial(-20, 'a.test:8088 · 已确认');
    await page.evaluate(() => { fixture.props.devices.reverse(); fixture.render(); });
    await wait('已试指 1/3');
    await trial(0, 'b.test:8088 · 已确认');
    await page.evaluate(() => { fixture.delayIdentify = true; });
    await trial(24, '正在检查连接');
    assert.ok(await enable.isDisabled());
    await page.evaluate(() => { fixture.props.devices[0].panelKey = 'changed'; fixture.render(); });
    await wait('已试指 0/3');
    assert.equal((await events()).at(-1), 'identify-aborted');
    await page.evaluate(() => { fixture.resolveIdentify('旧面板'); fixture.delayIdentify = false; });
    await settle();
    assert.ok(await enable.isDisabled());
    assert.equal(await page.getByRole('status').count(), 0);
    await shot('16-panel-change');
    await page.evaluate(() => { fixture.props.devices.shift(); fixture.render(); });
    await wait('已试指 0/2');
    await trial(-20, 'a.test:8088 · 已确认');
    await trial(0, 'b.test:8088 · 已确认');
    await wait('已试指 2/2');
    assert.ok(await enable.isEnabled());
    await shot('17-two-ready');
    await page.evaluate(() => { fixture.offline = 'b'; });
    await trial(0, 'b.test:8088 · 离线');
    await wait('已试指 1/2');
    assert.ok(await enable.isDisabled());
    await shot('18-two-offline');
    audit.events = await events();
    assert.deepEqual(audit.events.filter(e => e.enabled !== undefined), [{ enabled: true }, { enabled: false }]);
    assert.deepEqual(audit.events.filter(e => e.save).map(e => e.save), ['a', 'c', 'a2']);
    audit.checks.push('target change aborts final check, two computers require separate trials, failed recheck revokes eligibility');
    audit.buffersCleared = await page.evaluate(() => fixture.buffers.every(bytes => bytes.every(b => !b)));
    assert.ok(audit.buffersCleared);
    await page.close();
    audit.choices = [];
    for (const scale of [1, 1.6, 2]) {
      const choices = await open(scale);
      audit.choices.push(await verifyChoices(choices, scale, shot));
      await choices.close();
    }
    assert.equal(audit.requests, 0);
    assert.deepEqual(audit.pageErrors, []);
    audit.checks.push('independent per-computer selection and feedback, compact text at 100%, 160% and 200%, PCM cleared, zero page requests');
    audit.passed = true;
  } finally {
    await browser.close();
    audit.browserClosed = !browser.isConnected();
    if (dir) writeFileSync(join(dir, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
    assert.ok(audit.browserClosed);
  }
});
