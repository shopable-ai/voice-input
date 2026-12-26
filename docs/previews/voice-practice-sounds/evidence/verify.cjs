'use strict';
// No system microphone. Always launch a temporary Chromium profile with synthetic input.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const url = pathToFileURL(resolve(__dirname, '../index.html')).href;
const sizes = [
  [1280, 900],
  [390, 844],
  [320, 568],
];
async function run(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, offline: true });
  const errors = [];
  page.on('request', (r) => {
    if (!/^(file:|blob:)/.test(r.url())) errors.push(r.url());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const act = (name, i) =>
    page.locator('[data-act="' + name + '"]' + (i === undefined ? '' : '[data-index="' + i + '"]'));
  const tap = (name, i) => act(name, i).click();
  const contents = (id) => page.locator('#' + id).innerText();
  const fit = async (name) => {
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      name,
    );
    if (name && process.env.WRITE_PREVIEW_SCREENSHOTS === '1')
      await page.screenshot({
        path: resolve(__dirname, name + '.png'),
        fullPage: !(await page.locator('dialog').isVisible()),
      });
  };
  const ended = async (name, i) => {
    const before = await page.evaluate(() => window.finishes);
    await tap(name, i);
    await page.waitForFunction((n) => window.finishes > n, before, { timeout: 5500 });
    assert.equal(await contents('status'), '');
  };
  await page.addInitScript(() => {
    window.attempts = 0;
    window.tracks = [];
    window.finishes = 0;
    document.addEventListener(
      'ended',
      (e) => {
        if (e.target.id === 'player') {
          window.finishes++;
          window.lastSound = e.target.src;
        }
      },
      true,
    );
    const request = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (options) => {
      window.attempts++;
      if (window.deny) throw new DOMException('denied', 'NotAllowedError');
      const stream = await request(options);
      window.tracks.push(...stream.getTracks());
      if (window.delay) await new Promise((r) => (window.resumeMic = r));
      return stream;
    };
  });
  page.setDefaultTimeout(5200);
  try {
    await page.goto(url);
    const wide = width === 1280,
      narrow = width === 320;
    if (!narrow) await fit(wide ? 'zh-start' : 'phone-start');
    for (let i = 0; i < 6; i++) {
      if (i === 3) await tap('lang', 1);
      await tap('lesson', i);
      assert.ok(await act('answer', 0).isDisabled());
      if (wide) {
        await ended('word', 0);
        await ended('word', 1);
      }
      if (i === 0) {
        await tap('question');
        await tap('step', 1);
        await tap('step', 0);
        assert.ok(await act('answer', 1).isDisabled());
      }
      await ended('question');
      const correct = Number(await page.evaluate(() => window.lastSound.slice(-5, -4)));
      assert.ok([0, 1].includes(correct));
      const pick = i % 2 ? 1 - correct : correct;
      await tap('answer', pick);
      assert.ok(await act('answer', pick).isDisabled());
      assert.equal((await contents('task')).includes('答对了'), i % 2 === 0);
      if (narrow && i === 5) await fit('compact-wrong');
      if (wide && i === 3) await fit('en-answer');
      await fit();
      await tap('again');
      assert.ok(await act('answer', 0).isDisabled());
      await tap('step', 1);
      if (wide) await ended('line');
      await tap('method', 0);
      assert.equal(await act('line').count(), 0);
      if (narrow && i === 4) await fit('compact-free');
      await tap('method', 1);
      assert.equal(await act('line').count(), 1);
      await fit();
    }
    assert.equal(await page.evaluate(() => window.attempts), 0);
    await tap('lang', 0);
    await tap('step', 1);
    await page.evaluate(() => (window.deny = true));
    await tap('record');
    await page.getByText('未取得可用录音', { exact: false }).waitFor();
    if (narrow) await fit('compact-deny');
    await page.evaluate(() => {
      window.deny = false;
      window.delay = true;
    });
    await tap('record');
    await page.waitForFunction(() => window.resumeMic !== undefined);
    await tap('stop');
    await page.evaluate(() => {
      window.resumeMic();
      window.delay = false;
    });
    const stopped = () =>
      page.waitForFunction(() => window.tracks.every((t) => t.readyState === 'ended'));
    await stopped();
    const start = async () => {
      await tap('record');
      await page.getByText('停止录音').waitFor();
    };
    await start();
    await tap('lang', 1);
    assert.match(await contents('status'), /请先停止/);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
    });
    await stopped();
    assert.equal(await act('take').count(), 0);
    for (let i = 0; i < 2; i++) {
      await start();
      await page.waitForTimeout(700);
      await tap('stop');
      await act('take', i).waitFor();
      await stopped();
      await ended('take', i);
    }
    assert.equal(await act('record').count(), 0);
    await tap('review', 2);
    if (!narrow && !wide) await fit('phone-review');
    await tap('method', 0);
    assert.equal(await act('take').count(), 0);
    await tap('method', 1);
    assert.equal(await act('take').count(), 2);
    await page.locator('#coach').click();
    assert.match(await contents('dialog'), /想请人听听/);
    assert.equal(await page.locator('dialog audio,dialog [data-act="take"]').count(), 0);
    if (wide) await fit('family');
    assert.ok(
      await page.evaluate(() =>
        getComputedStyle(document.querySelector('dialog'), '::backdrop').backgroundColor.startsWith(
          'rgb(',
        ),
      ),
    );
    await tap('role', 1);
    assert.match(await contents('dialog'), /下次课堂/);
    if (!narrow && !wide) await fit('teacher');
    await page.keyboard.press('Escape');
    await tap('remove', 0);
    assert.equal(await act('take').count(), 1);
    await ended('take', 0);
    await tap('clear');
    await tap('confirm');
    await tap('step', 1);
    assert.equal(await act('take').count(), 0);
    if (wide) {
      await start();
      await act('take', 0).waitFor({ timeout: 17500 });
      await stopped();
      assert.match(await act('take', 0).innerText(), /15\./);
      await page.reload();
      await tap('step', 1);
      assert.equal(await act('take').count(), 0);
    }
    assert.deepEqual(errors, []);
    console.log(
      width +
        ' OK · 6 lessons, quiz, role cards, cancellation, synthetic record/replay/delete, zero external requests' +
        (wide ? ', 18 clips + 15s auto-stop' : ''),
    );
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    console.log('Chromium', browser.version());
    const result = await Promise.allSettled(sizes.map(([w, h]) => run(browser, w, h)));
    for (const r of result)
      if (r.status === 'rejected') {
        console.error(r.reason);
        process.exitCode = 1;
      }
  } finally {
    await browser.close();
  }
})();
