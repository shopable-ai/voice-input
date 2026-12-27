// node review-first-use.cjs <output-directory>  (main flow and duration live in review.cjs)
'use strict';
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium, webkit } = require('playwright');
if (!process.argv[2]) throw Error('Usage: node review-first-use.cjs <output-directory>');
const out = resolve(process.argv[2]);
mkdirSync(out, {recursive:true});
const preview = pathToFileURL(join(__dirname,'preview.html')).href + '?feedback=off';
const results = {};

async function check(browser, name, width) {
  const id = browser.browserType().name() + '-' + name;
  const mobile = width < 1000;
  const viewport = {width, height:width === 320 ? 568 : mobile ? 844 : 900};
  const page = await browser.newPage({viewport, isMobile:mobile, hasTouch:mobile});
  const result = results[id] = {viewport, images:[], errors:[]};
  page.on('pageerror', e => result.errors.push(e.message));
  page.setDefaultTimeout(8000);
  const hint = () => page.getAttribute('#phone','data-hint');
  const shot = async phase => {
    const file = id + '-' + phase + '.png';
    await page.screenshot({path:join(out,file)});
    result.images.push(file);
  };
  const replay = name.startsWith('replay');
  try {
    if (name === 'reduced') await page.emulateMedia({reducedMotion:'reduce'});
    if (name === 'no-storage') await page.addInitScript(() => {
      Object.defineProperty(window,'localStorage',{get() { throw new DOMException('Storage disabled','SecurityError'); }});
    });
    await page.goto(preview + (name === 'text' ? '&layout=text&sample=long' : ''));
    if (name === 'text') {
      assert.ok(await page.isVisible('#text') && await page.isHidden('#voice'));
      assert.equal(await hint(),'');
      await shot('first');
      await page.tap('#reading');
    }
    if (name === 'reload') {
      // A returning visitor can still have the old flag. Reload even before the cue appears.
      await page.evaluate(() => localStorage.setItem('voice-design-guide-v1','seen'));
      for (let i = 0; i < 6; i++) {
        await page.reload();
        assert.equal(await hint(),'guide');
        assert.ok(await page.isHidden('#reminder'));
      }
    }
    if (replay) {
      // Returning from text mode within the same page must not restart the guide.
      assert.equal(await hint(),'guide');
      await page.click('#reading');
      await page.click('#reading');
      assert.equal(await hint(),'');
      assert.ok(await page.isHidden('#reminder'));
      if (mobile) {
        await page.tap('#settings');
        await page.locator('#tabs').getByText('偏好设置',{exact:true}).tap();
        await page.tap('#replay');
        assert.ok(await page.isHidden('#overlay'));
      } else await page.click('#again');
    }
    assert.equal(await hint(),'guide');
    await page.waitForFunction(() => {
      const guide = document.querySelector('.guide');
      return guide.getClientRects().length && getComputedStyle(guide).opacity === '1';
    });
    if (name === 'quick') {
      // Sample the real tap before the page replaces the intro with its recording state.
      await page.evaluate(() => {
        const phone = document.querySelector('#phone');
        document.querySelector('#tap').addEventListener('click', () => {
          const trace = window.introTrace = {hint:phone.dataset.hint,
            opacity:+getComputedStyle(document.querySelector('#reminder')).opacity, rebound:false};
          new MutationObserver(() => {
            if (phone.dataset.hint === 'reminder') trace.rebound = true;
          }).observe(phone,{attributeFilter:['data-hint']});
        }, {capture:true,once:true});
      });
      await page.waitForFunction(() => +getComputedStyle(document.querySelector('#reminder')).opacity > 0);
      await page.tap('#tap');
      assert.ok(await page.isVisible('#phone.live #caption') && await page.isHidden('#reminder'));
      await shot('live');
      await page.tap('#tap');
      assert.equal(await hint(),'result');
      await page.waitForTimeout(3200); // Past both the handoff and the short recording receipt.
      result.tap = await page.evaluate(() => window.introTrace);
      assert.equal(result.tap.hint,'reminder');
      assert.ok(result.tap.opacity > 0 && result.tap.opacity < 1);
      assert.equal(result.tap.rebound,false);
      assert.equal(await hint(),'');
      assert.ok(await page.isHidden('#reminder'));
      await shot('idle');
    } else {
      const readable = await page.waitForFunction(() =>
        getComputedStyle(document.querySelector('#reminder')).opacity === '1' && performance.now());
      const start = await readable.jsonValue();
      if (replay) await page.waitForTimeout(2000);
      result.reminder = await page.$eval('#reminder', (el,start) => ({
        text:el.innerText, elapsedMs:Math.round(performance.now()-start), opacity:+getComputedStyle(el).opacity,
        fits:el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight
      }),start);
      assert.equal(await hint(),'reminder');
      assert.ok(await page.isVisible('#reminder') && result.reminder.fits);
      assert.equal(result.reminder.opacity,1);
      assert.equal(result.reminder.text,'按住麦克风说话，手势提示会自动出现');
      await shot(replay ? '2s' : 'reminder');
      if (replay || name === 'reduced' || name === 'reload') {
        const end = await page.waitForFunction(() => !document.querySelector('#phone').dataset.hint && performance.now());
        result.readingMs = Math.round(await end.jsonValue() - start);
        assert.ok(result.readingMs >= 2800 && result.readingMs < 3400);
        if (name === 'reduced') assert.ok(await page.isHidden('#reminder'));
      }
    }
  } catch (e) {
    result.errors.push(e.stack);
    await shot('error').catch(err => result.errors.push(err.message));
  } finally { await page.close(); }
  console.log(id, result.errors.length ? result.errors : 'PASS');
  if (result.errors.length) process.exitCode = 1;
}

let active;
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,async () => {
  try { await active?.close(); } finally { process.exit(130); }
});
(async () => {
  for (const engine of [chromium,webkit]) {
    active = await engine.launch();
    try {
      await Promise.all([
        check(active,'replay-mobile',390), check(active,'replay-desktop',1152).then(() => check(active,'reduced',390)),
        check(active,'text',320).then(() => check(active,'quick',390)),
        check(active,'no-storage',320).then(() => check(active,'reload',320))
      ]);
    } finally { await active.close(); }
  }
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => {
  writeFileSync(join(out,'first-use.json'), JSON.stringify(results,null,2)+'\n');
});
