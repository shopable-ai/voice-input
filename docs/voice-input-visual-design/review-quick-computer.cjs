// node review-quick-computer.cjs <out> — V07, default cloud preview on a touch screen.
'use strict';
const assert = require('node:assert/strict');
const {mkdirSync, writeFileSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

assert.ok(process.argv[2], 'node review-quick-computer.cjs <out>');
const out = resolve(process.argv[2]);
const url = pathToFileURL(join(__dirname,'preview.html')).href + '?feedback=off';
const names = {desk:'测试电脑', laptop:'随行电脑'};
const drafts = page => page.evaluate(() => ({local:localDraft, computers:Object.fromEntries(
  computers.map(device => [device.id,device.received]))}));
const overlays = '[role=dialog]:visible,dialog:visible,#overlay:visible,.connectionOverlay:visible';

async function review(page, result) {
  const $ = selector => page.locator(selector);
  const tap = selector => $(selector).tap();
  const row = id => '#deviceList [data-device='+id+']';
  const picker = $('#devicePicker');
  const focus = () => page.evaluate(() => document.activeElement.id || document.activeElement.dataset.device);
  const home = async (target, open = false, offline = false) => {
    const local = target === 'local';
    assert.equal(await $('#phone.live').count(),0);
    assert.equal(await $('#local').getAttribute('aria-pressed'),String(local));
    assert.equal(await $('#computer').getAttribute('aria-pressed'),String(!local));
    assert.equal(await $('#computer').getAttribute('aria-expanded'),String(open));
    const expanded = await picker.isVisible();
    assert.equal(expanded,open);
    assert.equal(await $(overlays).count(),open ? 1 : 0);
    if (open) {
      const selected = await $('#deviceList [aria-pressed=true]').evaluateAll(rows => rows.map(r => r.dataset.device));
      assert.deepEqual(selected,local ? [] : [target]);
    }
    if (!local) {
      assert.equal(await $('#computer').getAttribute('aria-label'),names[target]+(offline ? '（离线）' : ''));
      assert.equal(await $('#state').textContent(),offline ? names[target]+'离线' : '发往'+names[target]);
      await page.waitForFunction(() => {
        const el = document.querySelector('#state');
        return el.getBoundingClientRect().width > 0 && getComputedStyle(el).opacity === '1';
      });
    }
    const selected = await $('#destination [aria-pressed=true]').getAttribute('aria-label');
    return {selected,expanded};
  };
  const setOffline = async (id, offline = true) => {
    await tap('#settings');
    await tap('#tabs button:nth-child(2)');
    await tap('#configuredComputers [data-device='+id+'] .configuredEdit');
    await $('#offline').setChecked(offline);
    await tap('#saveComputer');
    await tap('#exit');
  };
  const stayOpen = async (reason,target) => {
    await home(target,true);
    const start = await page.evaluate(() => performance.now());
    await page.waitForTimeout(5200);
    result.selections[reason] = await home(target,true);
    result.openMs[reason] = await page.evaluate(t => Math.round(performance.now()-t),start);
  };
  // Measure the hidden transition in the page, independent of Playwright polling latency.
  const timedClose = async (start,target) => {
    const elapsed = await picker.evaluateHandle(el => {
      const time = {};
      const observer = new MutationObserver(() => {
        if (!el.hidden) time.start = performance.now();
        else { time.ms = performance.now()-time.start; observer.disconnect(); }
      });
      observer.observe(el,{attributes:true,attributeFilter:['hidden']});
      if (!el.hidden) el.addEventListener('pointerleave',() => { time.start = performance.now(); },{once:true});
      return time;
    });
    await start();
    await home(target,true);
    await picker.waitFor({state:'hidden',timeout:6500});
    const {ms} = await elapsed.jsonValue();
    await elapsed.dispose();
    assert.ok(ms >= 4950 && ms < 6500,'Unexpected idle timeout '+ms+' ms');
    await home(target);
    assert.equal(await focus(),'computer');
    return Math.round(ms);
  };

  result.step = 'single online computer';
  await page.goto(url+'&paired=1');
  const single = await drafts(page);
  await tap('#computer');
  result.selections.single = await home('desk');
  assert.deepEqual(await drafts(page),single);

  result.step = 'first online, choose again, return to last, discard previous timeout';
  await page.goto(url);
  const empty = await drafts(page);
  await home('local');
  await tap('#computer');
  result.selections.first = await home('desk',true);
  await tap(row('desk'));
  result.selections.reselected = await home('desk');
  assert.equal(await focus(),'computer');
  await tap('#computer');
  await page.waitForTimeout(1100);
  await tap(row('laptop'));
  result.selections.manual = await home('laptop');
  assert.equal(await focus(),'computer');
  await tap('#local');
  await home('local');
  assert.equal(await $('#computer').getAttribute('aria-label'),'切换到随行电脑');
  result.idleMs = await timedClose(() => tap('#computer'),'laptop');
  result.afterIdle = await $('#state').textContent();
  assert.deepEqual(await drafts(page),empty);

  result.step = 'hover, leave and restart timer';
  await tap('#computer');
  await $(row('desk')).hover();
  await stayOpen('hover','laptop');
  result.afterLeaveMs = await timedClose(() => page.mouse.move(1,1),'laptop');

  result.step = 'keyboard browsing cancels touch timer, Enter selects';
  await tap('#computer');
  await page.keyboard.press('ArrowUp');
  await stayOpen('keyboard','laptop');
  assert.equal(await focus(),'desk');
  await page.keyboard.press('Enter');
  await home('desk');
  assert.equal(await focus(),'computer');
  await tap('#computer');
  await tap('#computer');
  await home('desk');
  await tap('#computer');
  await page.touchscreen.tap(380,400);
  await home('desk');
  await tap('#computer');
  await tap('#local');
  await home('local');
  assert.deepEqual(await drafts(page),empty);

  result.step = 'first entry offline, all offline and no computers';
  await page.goto(url+'&paired=0');
  await tap('#computer');
  result.selections.noDevices = await home('local',true);
  assert.equal(await $('#deviceNotice').textContent(),'暂无已配对电脑');
  await page.goto(url);
  await setOffline('desk');
  await tap('#computer');
  result.selections.firstOnline = await home('laptop',true);
  assert.ok(await $(row('desk')).isDisabled());
  await tap('#local');
  await setOffline('laptop');
  await tap('#computer');
  result.selections.allOffline = await home('local',true);
  assert.equal(await $('#deviceList button:disabled').count(),2);
  assert.deepEqual(await drafts(page),empty);

  result.step = 'browse from local and record locally';
  await page.reload();
  await home('local');
  await $('#computer').press('ArrowDown');
  await home('local',true);
  await oneWrite(page,result,'tap','local');

  result.step = 'one tap from local, hold to record and release to desk';
  await tap('#computer');
  await home('desk',true);
  assert.deepEqual(await drafts(page),result.deliveries.at(-1).after);
  await oneWrite(page,result,'hold','desk');

  result.step = 'one tap to return to laptop, tap to start and stop';
  const prior = await drafts(page);
  await tap('#computer');
  await tap(row('laptop'));
  await home('laptop');
  await tap('#local');
  await home('local');
  await tap('#computer');
  result.selections.restored = await home('laptop',true);
  assert.deepEqual(await drafts(page),prior);
  await oneWrite(page,result,'tap','laptop');
  await home('laptop');

  result.step = 'offline current and remembered laptop never redirect to desk';
  const saved = await drafts(page);
  await setOffline('laptop');
  await home('laptop',false,true);
  await tap('#tap');
  result.selections.blocked = await home('laptop',false,true);
  await tap('#local');
  await tap('#computer');
  await stayOpen('offline','local');
  assert.ok(await $(row('laptop')).isDisabled());
  assert.ok(await $(row('desk')).isEnabled());
  await page.keyboard.press('Escape');
  await home('local');
  assert.equal(await focus(),'computer');
  await setOffline('laptop',false);
  await home('local');
  assert.deepEqual(await drafts(page),saved);

  result.step = 'simulated pairing keeps local and last choice, management return stays open';
  await tap('#settings');
  await tap('#tabs button:nth-child(2)');
  await tap('#findComputer');
  await tap('#nearby [data-device=study]');
  await $('#pairCode').fill(await $('#codeHint b').textContent());
  await tap('#saveComputer');
  assert.equal(await $('#connectionInfo').textContent(),'下一段去向 · 本地文稿');
  await tap('#exit');
  result.selections.paired = await home('local');
  await tap('#computer');
  await home('laptop',true);
  await tap('#manageComputers');
  await tap('#closeConnection');
  await stayOpen('managementReturn','laptop');
  assert.deepEqual(await drafts(page),{local:saved.local,computers:{...saved.computers,study:[]}});

  result.step = 'reload restores local without previous simulated state';
  await page.reload();
  result.selections.reloaded = await home('local');
  assert.deepEqual(await drafts(page),empty);
  await tap('#computer');
  await home('desk',true);
}

async function oneWrite(page,result,input,target) {
  const before = await drafts(page);
  const tap = page.locator('#tap');
  const hold = input === 'hold';
  // A continuous touch needs a separate down and up, unlike touchscreen.tap().
  const session = hold && await page.context().newCDPSession(page);
  if (hold) {
    const {x,y,width,height} = await page.locator('#hold').boundingBox();
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
  } else await tap.tap();
  let locked, first, next, pickerOpen;
  try {
    assert.ok(await page.locator('#phone.live').isVisible());
    pickerOpen = await page.locator('#devicePicker').isVisible();
    assert.equal(pickerOpen,false);
    assert.equal(await page.locator(overlays).count(),0);
    assert.equal(await page.locator('#computer').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('header button:enabled').count(),0);
    locked = await page.evaluate(() => capture.receiver?.id ?? 'local');
    assert.equal(locked,target);
    if (!hold) assert.match(await page.locator('#state').textContent(),/^停止/);
    first = await page.locator('#caption').textContent();
    await page.waitForFunction(text => document.querySelector('#caption').textContent.length > text.length,first);
    next = await page.locator('#caption').textContent();
    assert.deepEqual(await drafts(page),before);
  } finally {
    if (hold) {
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await session.detach();
    } else await tap.tap();
  }
  assert.equal(await page.locator('#phone.live').count(),0);
  assert.equal(await page.locator('#phone').getAttribute('data-hint'),'result');
  const receipt = await page.locator('#choice').textContent();
  assert.equal(receipt,target === 'local' ? '已写入本地文稿' : '已模拟发送到'+names[target]);
  assert.equal(await page.locator(overlays).count(),0);
  const expected = structuredClone(before);
  const entries = target === 'local' ? expected.local : expected.computers[target];
  entries.push({text:'明早六点，去山顶看日出。',format:'plain'});
  assert.deepEqual(await drafts(page),expected);
  await page.locator('#phone[data-hint=result]').waitFor({state:'detached'});
  const after = await drafts(page);
  assert.deepEqual(after,expected);
  const dialogs = await page.locator(overlays).count();
  assert.equal(dialogs,0);
  result.deliveries.push({input,target,locked,pickerOpen,captions:[first,next],receipt,dialogs,before,after});
}

async function run() {
  const browser = await chromium.launch();
  const viewport = {width:390,height:844};
  const result = {engine:'chromium',version:browser.version(),...viewport,hasTouch:true,
    selections:{},openMs:{},deliveries:[],issues:[]};
  try {
    const context = await browser.newContext({viewport,hasTouch:true,isMobile:true});
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror',error => result.issues.push(String(error)));
    page.on('websocket',socket => result.issues.push(socket.url()));
    await page.route(/^https?:/,route => { result.issues.push(route.request().url()); return route.abort(); });
    await page.exposeFunction('reportRealMicAccess',() => result.issues.push('Microphone requested'));
    await page.addInitScript(() => {
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
        await window.reportRealMicAccess();
        throw new Error('Preview attempted microphone access');
      };
    });
    await review(page,result);
    assert.deepEqual(result.issues,[]);
    await context.close();
    delete result.step;
    result.ok = true;
  } catch (error) {
    result.error = error.stack;
    process.exitCode = 1;
  } finally { await browser.close(); }
  mkdirSync(out,{recursive:true});
  writeFileSync(join(out,'quick-computer.json'),JSON.stringify([result],null,2)+'\n');
  console.log(result.engine,result.version,viewport,result.ok ? 'PASS' : result.step+'\n'+result.error);
}

run().catch(error => { console.error(error); process.exitCode = 1; });
