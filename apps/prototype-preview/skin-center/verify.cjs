'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
require('./build.cjs');
const output = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'skin-center-'));
fs.mkdirSync(output, {recursive:true});
const root = path.resolve(__dirname, '../../../docs/voice-input-visual-design');
const original = path.join(root, 'preview.html');
const candidate = path.join(__dirname, 'index.html');
const sample = process.env.SKIN_SAMPLE || path.join(root, 'art/aurora.png');
const key = 'voice-input.center-preview.v1';
async function check(browser, width, height) {
  const context = await browser.newContext({viewport:{width,height}, reducedMotion:'reduce', offline:true});
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('requestfailed', r => errors.push(r.url()));
  page.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  const snap = name => page.screenshot({path:path.join(output,width+'-'+name+'.png'), animations:'disabled'});
  const click = selector => page.locator(selector).click();
  const prefs = async () => { await click('#settings'); await click('#tabs button:nth-child(3)'); };
  const read = () => page.evaluate(() => ({
    boxes: ['header', '#destination','#tools','#tap','#hold','#divider','#text','footer'].map(selector => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return [rect.x, rect.y, rect.width, rect.height];
    }),
    destination: document.querySelector('#destination [aria-pressed=true]').id,
    text: document.getElementById('text').textContent,
    scroll: document.getElementById('text').scrollTop,
    layout: document.getElementById('phone').dataset.layout,
    live: document.getElementById('phone').classList.contains('live'),
  }));
  const load = async (file, layout='split') => {
    await page.goto(pathToFileURL(file).href+'?sample=long&feedback=off&layout='+layout);
    await click('#settings'); await click('#exit');
    await page.locator('#text').evaluate(el => { el.scrollTop = 97; });
  };
  const stored = () => page.evaluate(k => localStorage.getItem(k), key);
  const pick = async (file=sample) => {
    const chosen = page.waitForEvent('filechooser');
    await click('#pickPicture');
    await (await chosen).setFiles(file);
  };
  const preview = async () => {
    await pick();
    await page.waitForSelector('#applyPicture:visible');
    await page.locator('#picturePreview').evaluate(el => el.decode());
  };
  try {
    await load(original);
    const readingHit = () => page.locator('#reading').evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2).closest('button')?.id;
    });
    const originalHit = await readingHit();
    const baseline = await read();
    const originalImage = await snap('original');
    await load(candidate);
    assert.deepEqual(await read(),baseline);
    assert.ok((await snap('default')).equals(originalImage),'default differs from original');
    await prefs();
    await page.dispatchEvent('#pictureFile','cancel',{bubbles:false});
    assert.match(await page.textContent('#pictureNote'),/已取消/);
    for (const [buffer,message] of [[Buffer.from('<svg/>'),/只支持/],
      [fs.readFileSync(sample).subarray(0,54),/损坏/],[Buffer.alloc(3*1024*1024+1),/超过 3/]]) {
      await pick({name:'test.png',mimeType:'image/png',buffer});
      await page.locator('#pictureNote').filter({hasText:message}).waitFor();
      assert.equal(await stored(),null);
    }
    await snap('reject');
    await preview();
    await snap('preview');
    await click('#cancelPicture'); await click('#exit');
    assert.equal(await stored(),null);
    assert.deepEqual(await read(),baseline);
    await prefs(); await preview(); await click('#exit'); await prefs();
    assert.equal(await page.isVisible('#applyPicture'),false);
    await preview(); await click('#applyPicture');
    await page.locator('#centerPicture').evaluate(el => el.decode());
    assert.deepEqual(await read(),baseline);
    const saved = await stored();
    assert.ok(saved?.startsWith('data:image/png;base64,') && !saved.includes(path.basename(sample)));
    const appliedImage = await snap('applied');
    assert.ok(!appliedImage.equals(originalImage),'background must change');
    const phone = await page.locator('#phone').boundingBox();
    const changedRows = await page.evaluate(async ([first,second,rect]) => {
      const canvas = document.createElement('canvas');
      canvas.width=rect.width; canvas.height=rect.height;
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      async function pixels(base64) {
        const img = new Image();
        img.src = 'data:image/png;base64,' + base64;
        await img.decode();
        ctx.drawImage(img,-Math.round(rect.x),-Math.round(rect.y));
        return ctx.getImageData(0,0,canvas.width,canvas.height).data;
      }
      const a = await pixels(first), b = await pixels(second);
      let top = canvas.height, bottom = -1;
      for (let i=0; i<a.length; i++) if (a[i]!==b[i]) {
        const y = Math.floor(i / (4*canvas.width));
        top = Math.min(top,y); bottom = Math.max(bottom,y);
      }
      return [top,bottom];
    }, [originalImage.toString('base64'),appliedImage.toString('base64'),phone]);
    assert.ok(changedRows[0] >= Math.floor(phone.height*.17));
    assert.ok(changedRows[1] < Math.ceil(phone.height*.84));
    assert.ok(changedRows[1] > changedRows[0]);
    await page.reload();
    await page.locator('#centerPicture').evaluate(el => el.decode());
    assert.ok(await page.isVisible('#centerPicture'));
    assert.ok(await stored()===saved);
    await prefs(); await preview();
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('quota','QuotaExceededError'); }; });
    await click('#applyPicture');
    assert.match(await page.textContent('#pictureNote'),/未保存/);
    assert.ok(await stored()===saved);
    const visible = await page.locator('#pictureNote').evaluate(el => {
      const r = el.getBoundingClientRect(), panel = el.closest('#panels').getBoundingClientRect();
      return r.top >= panel.top && r.bottom <= panel.bottom;
    });
    assert.ok(visible,'save error must be visible');
    await snap('quota');
    await click('#cancelPicture'); await click('#exit');
    assert.equal(await readingHit(),originalHit);
    if (originalHit === 'reading') await click('#reading');
    else {
      console.warn('Existing reading control occluded:',width,originalHit);
      await prefs();
      await page.selectOption('#layout','text');
      await click('#exit');
    }
    assert.equal(await page.isVisible('#centerPicture'),false);
    await snap('text');
    const interrupt = async () => {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      assert.match(await page.textContent('#choice'),/已取消/);
      return read();
    };
    await load(original,'full');
    const full = await read();
    await click('#tap');
    const originalCancel = await interrupt();
    await load(candidate,'full');
    assert.ok(await page.isVisible('#centerPicture'));
    assert.deepEqual(await read(),full);
    await snap('full');
    await click('#tap');
    await page.waitForFunction(() => document.querySelector('#caption').textContent.trim().length>0);
    assert.ok(await page.isDisabled('#settings'));
    assert.equal(await page.getAttribute('#hold','aria-label'),'停止');
    await snap('live');
    const cancelled = await interrupt();
    assert.deepEqual(cancelled,originalCancel);
    assert.equal(cancelled.text,full.text);
    assert.equal(cancelled.live,false);
    await snap('interrupt');
    await prefs(); await click('#restorePicture');
    assert.equal(await stored(),null);
    await load(candidate);
    assert.deepEqual(await read(),baseline);
    assert.ok((await snap('restored')).equals(originalImage));
    await page.evaluate(k => localStorage.setItem(k, 'unusable'), key);
    await page.reload(); await prefs();
    assert.match(await page.textContent('#pictureNote'),/副本无法显示/);
    assert.equal(await stored(),null);
    await snap('invalid');
    if (width===390) {
      await click('#exit');
      await click('#computer');
      await click('#deviceList button:first-child');
      const before = await read();
      assert.equal(before.destination,'computer');
      await prefs();
      await page.addStyleTag({content:'#personalStyle :is(h3,p,button){font-size:21px!important}'});
      await preview(); await snap('larger'); await click('#applyPicture');
      assert.deepEqual(await read(),before);
      await prefs(); await click('#restorePicture');
      assert.deepEqual(await read(),before);
    }
    assert.deepEqual(errors,[]);
    console.log(width,height,'local image checks', {changedRows,originalHit,scroll:baseline.scroll,phone});
  } catch (error) {
    await snap('failure');
    console.error(errors,await page.textContent('#pictureNote',{timeout:400}).catch(()=>''));
    throw error;
  } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try {
    console.log(browser.version(),output);
    for (const [w,h] of [[390,844],[320,568],[844,390]]) await check(browser,w,h);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
