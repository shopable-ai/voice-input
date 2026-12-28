'use strict';
// Run with Node and Playwright Chromium. Only file://, simulated local drafts and synthetic touch.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const entry = pathToFileURL(path.resolve(__dirname, '../cloudsea/preview.html'));
const failures = [];
const counts = {};
function check(kind, label, ok, actual) {
  const count = counts[kind] ??= { total: 0, failed: 0 };
  count.total++;
  if (!ok) {
    count.failed++;
    failures.push({ kind, label, actual });
  }
}

async function exercise(browser, width, height, theme, layout) {
  const tag = [width, theme, layout].join('/');
  const ctx = await browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce', offline: true, permissions: [], serviceWorkers: 'block'
  });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.setDefaultTimeout(4000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', r => { if (/^https?:/.test(r.url())) errors.push('network request'); });
    await page.addInitScript(() => {
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => { throw Error('unexpected microphone'); };
      // Keep even simulated copy operations away from the system clipboard.
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async value => { window.copiedText = value; } }
      });
      window.addEventListener('pointerdown', () => { window.lastMove = null; }, true);
      window.addEventListener('pointermove', e => { window.lastMove = [e.clientX, e.clientY]; }, true);
    });
    const url = entry.href + '?' + new URLSearchParams({ theme, layout, feedback: 'off', particles: 'off' });
    const cdp = await ctx.newCDPSession(page);
    const touch = async (type, x, y) => {
      const touchPoints = x === undefined ? [] : [{ x, y, id: 1 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints });
      if (type === 'Move') {
        await page.waitForFunction(([x, y]) => window.lastMove &&
          Math.hypot(lastMove[0] - x, lastMove[1] - y) < 1.1, [x, y]);
      }
    };
    const open = async suffix => {
      await page.goto(url + suffix);
      await page.waitForFunction(mode => document.querySelector('#phone').dataset.layout === mode, layout);
      assert.equal(await page.inputValue('#skin'), theme);
      assert.equal(await page.inputValue('#interaction'), 'off');
      await page.evaluate(() => document.fonts.ready);
    };
    const live = () => page.locator('#phone.live').count();
    const items = () => page.locator('#text p').count();
    const chosen = () => page.evaluate(() => document.querySelector('.guide.chosen')?.dataset.key || 'plain');
    await open('');
    const button = await page.locator('#hold').boundingBox();
    const x = button.x + button.width / 2, y = button.y + button.height / 2;
    if (layout === 'full') {
      for (const side of [-1, 1]) {
        const at = x + side * (button.width / 2 + 18);
        const before = await items();
        await touch('Start', at, y);
        await page.waitForTimeout(70);
        const active = await live();
        await touch('End');
        const added = await items() - before;
        check('outside', tag + '/' + side, active === 1 && added === 1 && !await live(), { active, added });
      }
    }
    await touch('Start', x, y);
    assert.equal(await live(), 1);
    const anchors = await page.locator('.guide[data-key]').evaluateAll(nodes => nodes.map(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      return [el.dataset.key, r.x + r.width / 2, r.y + r.height / 2];
    }));
    assert.equal(anchors.length, 11);
    await touch('Cancel');
    const before = await items();
    for (const [key, tx, ty] of anchors) {
      await touch('Start', x, y);
      await touch('Move', tx, ty);
      const got = await chosen();
      check('label', tag + '/' + key, got === key, got);
      await touch('Cancel');
    }
    for (const [far, near] of [['h1', 'h2'], ['h4', 'h3'], ['nn', 'nl']]) {
      await touch('Start', x, y);
      for (const key of [far, near]) {
        const [, tx, ty] = anchors.find(a => a[0] === key);
        await touch('Move', tx, ty);
        const got = await chosen();
        check('return', tag + '/' + key, got === key, got);
      }
      await touch('Move', x, y);
      assert.equal(await chosen(), 'plain');
      await touch('Cancel');
    }
    assert.equal(await items(), before);
    if (layout === 'full') {
      for (const [key, distance, expected] of [['nl', 55, 1], ['nn', 150, 2]]) {
        await open('&newline=' + key);
        await touch('Start', x, y);
        await touch('Move', x, y + distance);
        assert.equal(await chosen(), key);
        await touch('End');
        await touch('Start', x, y);
        await touch('End');
        assert.equal(await items(), 2);
        await page.tap('#divider');
        await page.tap('#more');
        await page.tap('#editItem');
        const actual = await page.inputValue('#draftSource');
        const lines = await page.locator('#text p').allTextContents();
        check('newline', tag + '/' + key, actual === lines[0].trimEnd() + '\n'.repeat(expected) + lines[1],
          actual.match(/\n/g)?.length || 0);
      }
    }
    if (layout === 'split') {
      // Keep the split tray and its own toggle untouched.
      await touch('Start', x - button.width / 2 - 18, y);
      assert.equal(await live(), 0);
      await touch('End');
      assert.equal(await items(), before);
    } else {
      await open('&controls');
      const left = x - button.width / 2 - 18;
      await touch('Start', left, y);
      await touch('Move', left, y - 55);
      check('outsideCancel', tag, await chosen() === 'cancel', await chosen());
      await touch('End');
      assert.equal(await items(), 0);
      await page.tap('#more');
      await page.touchscreen.tap(left, y);
      assert.equal(await page.isHidden('#morePanel'), true);
      assert.equal(await items(), 0);
    }
    await page.tap('#tap');
    assert.equal(await live(), 1);
    await page.tap('#tap');
    assert.equal(await live(), 0);
    await touch('Start', x, y);
    await touch('End');
    const plain = await page.locator('#text p').allTextContents();
    assert.equal(plain.length, 2);
    if (layout === 'full') {
      await page.tap('#summary');
      assert.equal(await page.getAttribute('#phone', 'data-layout'), 'text');
      await page.tap('#reading');
      assert.equal(await page.getAttribute('#phone', 'data-layout'), 'full');
      await page.tap('#divider');
    }
    await page.tap('#more');
    await page.tap('#editItem');
    assert.equal(await page.locator('textarea').count(), 1);
    assert.equal(await page.inputValue('#draftSource'), plain.join('\n'));
    const manual = '甲  \n\n乙\n\n';
    await page.fill('#draftSource', manual);
    await page.tap('#saveEdit');
    await page.tap('#more');
    await page.tap('#copyItem');
    assert.equal(await page.evaluate(() => window.copiedText), manual);
    const hold = await page.locator('#hold').boundingBox();
    await touch('Start', hold.x + hold.width / 2, hold.y + hold.height / 2);
    await touch('End');
    const last = await page.locator('#text p').last().textContent();
    await page.tap('#more');
    await page.tap('#editItem');
    const reopened = await page.inputValue('#draftSource');
    check('edit', tag, reopened === manual + last, reopened.match(/\n/g)?.length);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    headless: true, args: ['--mute-audio', '--disable-background-networking', '--deny-permission-prompts']
  });
  try {
    for (const [w, h] of [[390, 844], [375, 812]]) {
      for (const theme of ['cloud', 'rose', 'aurora']) {
        for (const layout of ['full', 'split']) await exercise(browser, w, h, theme, layout);
      }
    }
    console.log(JSON.stringify({ chromium: browser.version(), counts, failures }, null, 2));
    if (failures.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
