// Run with an existing Playwright install. Only write to the named output directory.
'use strict';
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium, webkit } = require('playwright');
const out = resolve(process.argv[2]);
mkdirSync(out, {recursive:true});
const url = file => pathToFileURL(join(__dirname, file)).href;
const original = url('../../apps/prototype-preview/voice-input.html');
const preview = url('preview.html');
const title = '海边的周末';
const body = ['周六早一点出发，沿着海岸线一直往南。赶在日落前，到白色灯塔下看海。','带上相机和野餐垫，记得给小满留一个靠窗的位置。'];
const phrase = '回来的路上，去花店买一束玫瑰。';
const issues = [];
const report = {};
const size = width => ({width, height:width === 320 ? 568 : width===1152 ? 900 : 844});
const screen = async (page, id) => page.screenshot({ path:join(out, id+'.png'), animations:'disabled' });
const focus = page => page.evaluate(() => document.activeElement.id);
const draft = page => page.locator('#text p').allTextContents();
const rect = async (page, selector) => {
  const {x,y,width,height} = await page.locator(selector).boundingBox();
  return [x,y,width,height].map(Math.round);
};
async function press(page, selector='#hold') {
  const b = await page.locator(selector).boundingBox();
  const x = b.x + b.width/2, y = b.y + b.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  return (dx,dy) => page.mouse.move(x+dx,y+dy,{steps:4});
}
async function baseline(page, id) {
  await page.addInitScript(md => {
    localStorage.setItem('voice-gesture-demo-r2', JSON.stringify({
      localSelected:true, collapsed:true, devices:[], deviceListInitialized:true, target:-1,
      md, asr:{url:'wss://asr.example.test/'}, sound:false, haptic:false
    }));
  }, ['## '+title, ...body].join('\n\n'));
  await page.goto(original);
  const standard = await rect(page, '#settingsButton');
  await page.goto(original+'?dev=1');
  assert.deepEqual(await rect(page,'#settingsButton'),standard);
  assert.equal(await page.textContent('#state'),'本地文稿');
  await page.click('#settingsButton');
  await screen(page,id+'-settings');
  await page.click('#openPreferences');
  await page.locator('details:has(#sample) summary').click();
  await page.fill('#sample',phrase);
  await page.click('#closeSettings');
  assert.equal(await focus(page),'settingsButton');
  const info = {gear:await rect(page,'#settingsButton'), mic:await rect(page,'#thumbDisc'),
    document:await rect(page,'#textView'), target:await rect(page,'#foldTop')};
  await page.mouse.move(1,1);
  await screen(page,id+'-idle');
  await page.click('#foldTop');
  await screen(page,id+'-targets');
  await page.click('#foldTop');
  const move = await press(page,'#thumbDisc');
  assert.equal(await page.textContent('#tempText'),phrase);
  await screen(page,id+'-live');
  await move(-46,0);
  await screen(page,id+'-near');
  await move(-95,0);
  await screen(page,id+'-far');
  await move(0,-70);
  await screen(page,id+'-cancel');
  await page.mouse.up();
  assert.ok(!(await page.innerText('#textView')).includes(phrase));
  await press(page,'#thumbDisc');
  await page.mouse.up();
  await page.waitForFunction(s=>document.getElementById('textView').innerText.includes(s),phrase);
  assert.equal((await page.innerText('#textView')).split(phrase).length,2);
  await screen(page,id+'-released');
  return info;
}
async function verifyLayout(page) {
  const errors = await page.evaluate(() => {
    const checks = ['#home','header','#settings','#destination','#local','#computer','#reading','#text','#caption','#tap','#choice','#outcome','.guide','#hold'];
    const errors=[];
    for (const el of document.querySelectorAll(checks.join(','))) {
      const r = el.getBoundingClientRect();
      if (!r.height) continue;
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight+.1 || r.right > innerWidth+.1 || el.scrollWidth > el.clientWidth+1) {
        errors.push({element:el.id||el.innerText,rect:r.toJSON(),clientWidth:el.clientWidth,scrollWidth:el.scrollWidth});
      }
    }
    const all = [...document.querySelectorAll('.guide,#hold,#tap,#caption,footer')].map(el=>el.getBoundingClientRect()).filter(r=>r.height>0);
    for(const [i,a] of all.entries()) for (const b of all.slice(i+1)) {
      if (Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5) errors.push([a,b]);
    }
    return errors;
  });
  assert.deepEqual(errors,[]);
}
const controls = ['computer','local','reading','settings'];
async function verifyHeader(page,side) {
  assert.equal(await page.locator('#target,#device,#targets').count(),0);
  assert.deepEqual(await page.$$eval('header #destination[role=group] button',els=>els.map(e=>e.id).sort()),['computer','local']);
  const row = await page.$$eval('header button:not(#devicePicker *)',els=>els.map(el=>{
    const {left,right,top,width,height}=el.getBoundingClientRect();
    const glyph=el.querySelector('svg > use')?.getBoundingClientRect();
    return {id:el.id,left,right,y:top+height/2,visible:getComputedStyle(el).visibility==='visible',
      size:[width,height,Math.round(glyph?.width || 0),Math.round(glyph?.height || 0)]};
  }).sort((a,b)=>a.left-b.left));
  assert.deepEqual(row.map(b=>b.id).sort(),controls);
  assert.equal(row[side==='left'?0:row.length-1].id,'settings');
  const [x,,width]=await rect(page,'#hold');
  assert.ok(Math.abs((row[0].left+row.at(-1).right)/2-(x+width/2))<=2,JSON.stringify(row));
  for (const [i,b] of row.entries()) {
    const [w,h,gw,gh]=b.size;
    // The portrait phone glyph is narrower than the other icons.
    assert.ok(b.visible && w>=44 && h>=44 && gw>0 && gh>0 && Math.max(gw,gh)>=13,JSON.stringify(b));
    assert.ok(Math.abs(b.y-row[0].y)<1 && (!i || b.left>=row[i-1].right-.5),JSON.stringify(row));
    assert.ok(b.left>=0 && b.right<=page.viewportSize().width+.1,JSON.stringify(b));
  }
  return row.map(b=>b.size);
}
async function verifyLocked(page,locked) {
  for (const id of controls) assert.equal(await page.isDisabled('#'+id),locked,id);
}
async function verifyView(page,layout,hasDraft) {
  const reading = layout==='text';
  assert.equal(await page.getAttribute('#phone','data-layout'),layout);
  assert.ok(await page.isVisible('#reading') && await page.isEnabled('#reading'));
  assert.equal(await page.getAttribute('#reading','aria-pressed'),String(reading));
  assert.equal(await page.$eval('#voice',el=>el.hidden),reading);
  assert.equal(await page.isHidden('#voice'),reading);
  assert.equal(await page.isVisible('#hold'),!reading);
  assert.equal(await page.isVisible('#text'),hasDraft && layout!=='full');
  const summary = hasDraft && layout==='full';
  assert.equal(await page.isVisible('#summary'),summary);
}
const desk = '#deviceList [data-device=desk]';
async function verifyDestination(page,selected,{offline=false,expanded=false}={}) {
  for (const id of ['local','computer']) assert.equal(await page.getAttribute('#'+id,'aria-pressed'),String(id===selected),id);
  assert.equal(await page.getAttribute('#computer','aria-expanded'),String(expanded));
  assert.equal(await page.getAttribute('#computer','aria-controls'),'devicePicker');
  assert.equal(await page.isVisible('#devicePicker'),expanded);
  assert.equal(await page.locator('#computerMode,#computerMenu').count(),0);
  assert.equal(await page.getAttribute('#local','aria-label'),'本地文稿');
  const label = selected==='local' ? (offline ? '选择或配对电脑' : '切换到测试电脑') : '测试电脑'+(offline?'（离线）':'');
  assert.equal(await page.getAttribute('#computer','aria-label'),label);
  const title = await page.getAttribute('#computer','title');
  if (selected==='local') assert.equal(title,label);
  else assert.ok(title?.includes(label));
  assert.equal(await page.textContent('#state'),selected==='local'?'轻点模拟录音':offline?'测试电脑离线':'发往测试电脑');
  assert.equal((await page.textContent('#computer')).trim(),'');
  assert.deepEqual((await rect(page,'#computer')).slice(2),[44,44]);
  assert.equal(await page.locator('#computer svg').count(),1);
  assert.equal(await page.getAttribute('#computer svg use','href'),'#screen');
  assert.deepEqual((await rect(page,'#computer svg')).slice(2),[21,21]);
  if (expanded) {
    assert.ok((await page.getAttribute('#devicePicker','aria-description'))?.includes(selected==='local'?'本地文稿':'测试电脑'));
    assert.equal(await page.innerText(desk),'测试电脑');
    assert.equal(await page.getAttribute(desk,'aria-pressed'),String(selected==='computer'));
    assert.equal(await page.getAttribute(desk,'aria-description'),
      offline?'离线':'在线');
    assert.equal(await page.isDisabled(desk),offline);
  }
  assert.ok(await page.isHidden('#overlay'));
}
async function selectDestination(page,selected,{key,from='local'}={}) {
  const before = await draft(page), sent = await received(page);
  if (selected==='local') await page.tap('#local');
  else {
    await verifyDestination(page,from);
    if (key) await page.keyboard.press(key);
    else await page.tap('#computer');
    // Arrows only browse. Enter and taps switch before a row is activated.
    const browsing = key==='ArrowRight' || key==='ArrowDown';
    await verifyDestination(page,browsing ? from : 'computer',{expanded:true});
    assert.equal(await page.locator(desk+':focus').count(),1);
    if (key) await page.keyboard.press('Enter');
    else await page.tap(from==='local' ? '#computer' : desk);
    assert.equal(await focus(page),'computer');
  }
  await verifyDestination(page,selected);
  assert.deepEqual(await draft(page),before);
  assert.deepEqual(await received(page),sent);
}
async function openComputerSettings(page) {
  await page.tap('#settings');
  assert.ok(await page.isHidden('#offline'));
  await page.tap('#tabs button:nth-child(2)');
  await page.tap('#configuredComputers [data-device=desk] .configuredEdit');
  assert.equal(await page.locator('#codeForm select').count(),0);
  assert.ok(await page.isVisible('#panels #offline'));
}
const received = page => page.evaluate(() => computers[0].received.map(entry => entry.text));
async function design(page,id,theme) {
  const visit = () => page.goto(preview+'?sample&theme='+theme);
  const shot = state => screen(page,id+'-'+state);
  await visit();
  assert.deepEqual(await draft(page),body);
  assert.equal(await page.textContent('h1'),title);
  await verifyDestination(page,'local');
  await verifyView(page,'split',true);
  const info = {gear:await rect(page,'#settings'),mic:await rect(page,'#hold'),document:await rect(page,'#draft'),target:await rect(page,'#destination')};
  await verifyLayout(page);
  await shot('idle');
  await page.click('#settings');
  assert.equal(await focus(page),'exit');
  assert.equal(await page.innerText('#tabs [aria-pressed=true]'),'语音服务');
  info.drawer = await rect(page,'#dialog');
  info.close = await rect(page,'#exit');
  info.white = await rect(page,'#panels');
  info.tail = await rect(page,'#panels section:first-child p:last-child');
  await shot('settings');
  await page.click('#tabs button:nth-child(3)');
  await page.locator('#panels a').scrollIntoViewIfNeeded();
  info.scroll = await page.$eval('#panels',el=>el.scrollTop);
  assert.deepEqual(info.close,await rect(page,'#exit'));
  await shot('prefs');
  await page.click('#exit');
  assert.equal(await focus(page),'settings');
  await page.click('#settings');
  assert.equal(await page.innerText('#tabs [aria-pressed=true]'),'语音服务');
  await page.keyboard.press('Escape');
  assert.equal(await focus(page),'settings');
  assert.deepEqual(await draft(page),body);
  await page.locator('#computer').focus();
  await selectDestination(page,'computer',{key:'Enter'});
  await shot('targets');
  await selectDestination(page,'local');
  const move = await press(page);
  await verifyLocked(page,true);
  await page.waitForFunction(s=>document.querySelector('#caption').textContent===s, phrase);
  assert.deepEqual(await draft(page),body);
  for(const [dx,dy,key,state] of [[0,0,null,'live'],[-46,0,'h2','near'],[-95,0,'h1','far'],[0,55,'nl','line'],[0,109,'nn','double'],[0,-68,'cancel','cancel']]) {
    await move(dx,dy);
    await verifyLayout(page);
    assert.equal(await page.evaluate(()=>document.querySelector('.chosen')?.dataset.key || null), key);
    await shot(state);
  }
  await page.mouse.up();
  assert.deepEqual(await draft(page),body);
  assert.equal(await page.innerText('#choice'),'已取消本段');
  await verifyLocked(page,false);
  await shot('cancelled');
  await press(page);
  await page.mouse.up();
  assert.deepEqual(await draft(page),[...body,phrase]);
  assert.equal(await page.innerText('#choice'),'已写入本地文稿');
  assert.ok(await page.isHidden('#overlay'));
  await shot('released');
  await page.click('#tap');
  assert.ok((await page.innerText('#state')).includes('停止'));
  await page.waitForFunction(()=>document.querySelector('#caption').textContent.endsWith('。'));
  await shot('stop');
  await page.click('#hold');
  assert.equal((await draft(page)).length,4);
  assert.equal(await page.innerText('#choice'),'已写入本地文稿');
  assert.ok(await page.isHidden('#overlay'));
  await shot('stopped');
  await visit();
  await page.emulateMedia({reducedMotion:'reduce'});
  const reduced = await press(page);
  await reduced(95,0);
  assert.equal(await page.innerText('#choice'),'远档 · 四级标题 H4');
  await page.waitForFunction(s=>document.querySelector('#caption').textContent===s, phrase);
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
  await shot('reduced');
  await page.mouse.up();
  assert.deepEqual(await draft(page),[...body,phrase]);
  return info;
}
async function routes(page,id) {
  await page.goto(preview+'?sample&theme=rose');
  const shot = state => screen(page,id+'-'+state);
  await verifyHeader(page,'left');
  await verifyDestination(page,'local');
  await selectDestination(page,'computer');
  await shot('receiver');
  await page.tap('#tap');
  await page.tap('#tap');
  assert.deepEqual(await draft(page),body);
  assert.deepEqual(await received(page),[phrase]);
  assert.equal(await page.innerText('#choice'),'已模拟发送到测试电脑');
  assert.ok(await page.isHidden('#overlay'));
  await shot('stop-result');
  await openComputerSettings(page);
  await page.check('#offline');
  await page.tap('#saveComputer');
  await page.click('#exit');
  await page.tap('#hold');
  assert.equal(await page.innerText('#choice'),'测试电脑离线');
  await verifyDestination(page,'computer',{offline:true});
  assert.deepEqual(await draft(page),body);
  await shot('offline');
  await openComputerSettings(page);
  await page.uncheck('#offline');
  await page.tap('#saveComputer');
  await page.click('#exit');
  const move = await press(page);
  await move(0,108);
  await page.mouse.up();
  assert.deepEqual(await draft(page),body);
  const sent = [phrase,'如果天气好，就在海边多住一天。\n\n'];
  assert.deepEqual(await received(page),sent);
  assert.equal(await page.innerText('#choice'),'已模拟发送到测试电脑');
  assert.ok(await page.isHidden('#overlay'));
  await shot('hold-result');
  await selectDestination(page,'local');
  assert.deepEqual(await draft(page),body);
  await selectDestination(page,'computer');
  assert.deepEqual(await draft(page),body);
  assert.deepEqual(await received(page),sent);
  await selectDestination(page,'local');
  assert.deepEqual(await draft(page),body);
  await page.click('#settings');
  await page.click('#tabs button:nth-child(3)');
  await page.selectOption('#side','right');
  await page.click('#exit');
  assert.equal(await focus(page),'settings');
  assert.ok((await rect(page,'#settings'))[0] > 200);
  await verifyHeader(page,'right');
  await shot('right');
  const held = await press(page);
  for (const [x,y,f] of [[45,0,'h3'],[96,0,'h4'],[38,38,'bold'],[0,50,'nl'],[0,109,'nn'],[-45,45,'quote'],[-48,0,'h2'],[-85,0,'h1'],[-50,-50,'list'],[0,-55,'cancel'],[45,-45,'todo'],[0,0,null]]) {
    await held(x,y);
    assert.equal(await page.evaluate(()=>document.querySelector('.chosen')?.dataset.key || null), f);
  }
  await page.mouse.up();
  assert.deepEqual(await draft(page),[...body,phrase]);
  await page.locator('#hold').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  assert.equal(await page.innerText('#choice'),'已取消本段');
  assert.deepEqual(await draft(page),[...body,phrase]);
  for (let i=0; i<6; i++) { await page.tap('#tap'); await page.tap('#hold'); }
  const long = await draft(page);
  assert.equal(long.length,9);
  assert.ok(await page.$eval('#text',el=>el.scrollTop>0));
  await shot('long');
  await page.click('#reading');
  await verifyView(page,'text',true);
  await page.$eval('#text',el=>{el.scrollTop=0;});
  await shot('expanded');
  await page.click('#reading');
  await verifyView(page,'split',true);
  assert.deepEqual(await draft(page),long);
  await page.evaluate(()=>{
    const p=document.getElementById('phone');
    p.style.setProperty('--safe-t','24px');
    p.style.setProperty('--safe-b','18px');
  });
  await page.click('#settings');
  const drawer = await rect(page,'#dialog');
  assert.equal(drawer[1],24);
  assert.equal(drawer[3],page.viewportSize().height-42);
  await shot('insets');
  await page.mouse.click(page.viewportSize().width-5,350);
  assert.equal(await focus(page),'settings');
  return {drawer,segments:long.length-2};
}
async function touch(page,id) {
  await page.goto(preview+'?sample&theme=rose');
  const cdp=await page.context().newCDPSession(page);
  const [left,top,w,h]=await rect(page,'#hold');
  const event=(type,x=0,y=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:['touchEnd','touchCancel'].includes(type)?[]:[{id:1,x:left+w/2+x,y:top+h/2+y}]});
  await event('touchStart');
  await event('touchMove',-48);
  await page.waitForSelector('[data-key=h2].chosen');
  await event('touchMove',-92);
  await page.waitForSelector('[data-key=h1].chosen');
  await event('touchEnd');
  assert.deepEqual(await draft(page),[...body,phrase]);
  assert.ok(await page.isVisible('#text .h1'));
  await screen(page,id+'-h1');
  await event('touchStart');
  await event('touchMove',0,-72);
  await event('touchEnd');
  assert.equal(await page.innerText('#choice'),'已取消本段');
  await event('touchStart');
  await event('touchCancel');
  assert.deepEqual(await draft(page),[...body,phrase]);
  return {commits:1,cancelled:2};
}
// Check the real controls after timers expire as well as during the introduction.
async function guidance(page,id) {
  const shot = state => screen(page,id+'-'+state);
  const hint = () => page.getAttribute('#phone','data-hint');
  const checkWave = async () => {
    const wave = page.locator('#tap svg.wave').first();
    const button = await page.locator('#tap').boundingBox();
    assert.ok(button.width>=44 && button.height>=44);
    assert.deepEqual((await rect(page,'#tap svg.wave:first-child')).slice(2),[37,22]);
    assert.deepEqual(await wave.locator('rect').evaluateAll(bars=>bars.map(bar=>bar.getBBox().height)),
      [3,7,12,6,19,11,6,3]);
    assert.equal(await wave.locator('rect').evaluateAll(bars=>bars.every(bar=>
      bar.getBoundingClientRect().height>0 && getComputedStyle(bar).animationName==='idle-wave')),true);
  };
  const visible = selector => page.$$eval(selector, els => els.filter(el => {
    const css = getComputedStyle(el);
    return el.getClientRects().length && css.visibility === 'visible' && +css.opacity > .99;
  }).map(el => el.dataset.key || el.id || el.tagName));
  const checkLive = async () => {
    assert.ok(await page.isHidden('#reminder'));
    assert.deepEqual(await visible('header,#reading'),[]);
    await verifyLocked(page,true);
    assert.ok(await page.isHidden('#summary'));
    assert.deepEqual(await visible('#caption,#tap'),['tap','caption']);
    assert.ok(await page.isHidden('#overlay'));
    await verifyLayout(page);
  };
  const text = '明早六点，去山顶看日出。';
  await page.goto(preview);
  // Sample the one-second intro before spending time on unrelated toolbar queries.
  assert.equal(await hint(),'guide');
  await verifyLayout(page);
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.guide')).opacity==='1');
  const mic = await rect(page,'#hold');
  const tap = await rect(page,'#tap');
  assert.equal((await visible('.guide')).length,11);
  assert.ok(await page.isHidden('#reminder'));
  await checkWave();
  await shot('intro');
  // Inspect the very first visible frame, before the reminder reaches full opacity.
  const handoff = await page.waitForFunction(() => {
    if (+getComputedStyle(document.querySelector('#reminder')).opacity === 0) return false;
    const overlap = [...document.querySelectorAll('.guide,footer,#state')]
      .filter(el => +getComputedStyle(el).opacity > 0).map(el => el.dataset.key || el.id || el.tagName);
    return {fadedAt:performance.now(), overlap};
  }, null, {timeout:3500});
  const {fadedAt, overlap} = await handoff.jsonValue();
  assert.deepEqual(overlap, [], 'The previous instructions must disappear before the reminder');
  // One second of guidance plus the 600 ms fade, measured from navigation.
  assert.ok(fadedAt >= 1550 && fadedAt < 3500, 'Reminder first visible at '+fadedAt);
  const reminderTime = async phase => {
    const time = await page.waitForFunction(phase => {
      const style = getComputedStyle(document.querySelector('#reminder'));
      const opacity = Number(style.opacity);
      const current = opacity === 1 ? 'readable' : style.visibility === 'hidden' ? 'hidden' : 'fading';
      return current === phase && performance.now();
    },phase,{timeout:4500});
    return time.jsonValue();
  };
  const readableAt = await reminderTime('readable');
  await verifyView(page,'full',false);
  await verifyDestination(page,'local');
  await verifyLayout(page);
  await checkWave();
  await shot('reminder');
  assert.equal(await page.innerText('#reminder'),'按住麦克风说话，手势提示会自动出现');
  assert.ok(await page.$eval('#reminder',el=>{
    const r = s => document.querySelector(s).getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return getComputedStyle(el).pointerEvents === 'none' && el.scrollWidth <= el.clientWidth &&
      box.left >= r('#home').left && box.right <= r('#home').right &&
      box.top > r('#hold').bottom && box.bottom < r('#tap').top;
  }));
  assert.deepEqual(await visible('.guide,footer,#state'),[]);
  assert.deepEqual(await rect(page,'#hold'),mic);
  assert.deepEqual(await draft(page),[]);
  let readingMs, fadeMs;
  if (page.viewportSize().width === 320) {
    // Measure actual time at full opacity, excluding both transitions.
    const fadingAt = await reminderTime('fading');
    readingMs = Math.round(fadingAt - readableAt);
    assert.ok(readingMs >= 2800 && readingMs < 3400, 'Reading time: '+readingMs);
    fadeMs = Math.round(await reminderTime('hidden') - fadingAt);
    assert.ok(fadeMs >= 1000 && fadeMs < 2000, 'Fade time: '+fadeMs);
    assert.equal(await hint(),'');
    await checkWave();
    await shot('idle');
  } else {
    const drag = await press(page);
    assert.ok(await page.isHidden('#reminder'));
    await shot('rediscovered');
    assert.equal((await visible('.guide')).length,11);
    await drag(0,-80);
    await page.mouse.up();
    assert.deepEqual(await draft(page),[]);
  }
  await page.reload();
  assert.equal(await hint(),'guide');
  assert.ok(await page.isHidden('#reminder'));
  await checkWave();
  await page.tap('#settings');
  await page.tap('#tabs button:nth-child(3)');
  await page.tap('#replay');
  assert.ok(await page.isHidden('#overlay'));
  assert.equal(await hint(),'guide');
  const move = await press(page);
  await page.waitForFunction(() => document.querySelector('#caption').textContent.length >= 3);
  assert.equal((await visible('.guide')).length,11);
  await shot('press');
  await checkLive();
  assert.ok((await rect(page,'#hold'))[2]<mic[2]);
  assert.deepEqual(await draft(page),[]);
  await page.waitForFunction(t=>document.querySelector('#caption').textContent===t,text);
  await shot('listening');
  await checkLive();
  assert.deepEqual(await visible('.guide,footer'),[]);
  for (const [x,y,key] of [[-46,0,'h2'],[-95,0,'h1'],[0,-65,'cancel'],[0,0,null],[52,-52,'todo']]) {
    await move(x,y);
    await shot(key || 'center');
    assert.deepEqual(await visible('.guide'),key?[key]:[]);
    assert.equal(await page.textContent('#caption'),text);
    assert.deepEqual(await draft(page),[]);
  }
  await page.mouse.up();
  await shot('written');
  assert.equal(await hint(),'result');
  assert.deepEqual(await draft(page),['☐ '+text]);
  assert.equal(await page.innerText('#choice'),'已写入本地文稿');
  await verifyLocked(page,false);
  await verifyView(page,'full',true);
  assert.deepEqual(await visible('header,#reading'),['HEADER','reading']);
  assert.deepEqual(await rect(page,'#hold'),mic);
  assert.ok(await page.isHidden('#overlay'));
  await page.tap('#tap');
  assert.equal(await hint(),'guide');
  assert.ok((await page.textContent('#choice')).includes('停止'));
  await page.waitForFunction(() => document.querySelector('#state').textContent.includes('00:02'));
  await shot('stop');
  await checkLive();
  assert.equal(await page.getAttribute('#hold','aria-label'),'停止');
  assert.deepEqual(await visible('.guide,footer'),[]);
  const stop = await rect(page,'#tap');
  assert.equal(stop[1],tap[1]);
  assert.ok(Math.abs(stop[0]+stop[2]/2 - tap[0]-tap[2]/2) < 2);
  await page.tap('#tap');
  assert.deepEqual(await draft(page),['☐ '+text,'带上相机和三脚架。']);
  assert.equal(await page.innerText('#choice'),'已写入本地文稿');
  assert.ok(await page.isHidden('#overlay'));
  await shot('stopped');
  const cancel = await press(page);
  await cancel(0,-80);
  await page.waitForFunction(() => !document.querySelector('#phone').dataset.hint);
  await shot('cancel-held');
  assert.deepEqual(await visible('.guide'),['cancel']);
  await page.mouse.up();
  assert.equal(await page.textContent('#choice'),'已取消本段');
  assert.deepEqual(await draft(page),['☐ '+text,'带上相机和三脚架。']);
  await shot('cancelled');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('#hold').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
  await page.keyboard.press('Escape');
  await verifyLocked(page,false);
  assert.equal(await page.innerText('#choice'),'已取消本段');
  assert.deepEqual(await draft(page),['☐ '+text,'带上相机和三脚架。']);
  await page.tap('#reading');
  await verifyView(page,'text',true);
  await selectDestination(page,'computer');
  await verifyView(page,'full',true);
  assert.deepEqual(await draft(page),['☐ '+text,'带上相机和三脚架。']);
  assert.deepEqual(await received(page),[]);
  await openComputerSettings(page);
  await page.check('#offline');
  await page.tap('#saveComputer');
  await page.tap('#exit');
  await page.tap('#tap');
  assert.equal(await hint(),'error');
  assert.equal(await page.innerText('#choice'),'测试电脑离线');
  await verifyDestination(page,'computer',{offline:true});
  assert.deepEqual(await visible('footer,header'),['HEADER','FOOTER']);
  assert.deepEqual(await draft(page),['☐ '+text,'带上相机和三脚架。']);
  assert.deepEqual(await received(page),[]);
  await shot('offline');
  await page.tap('#local');
  await verifyDestination(page,'local',{offline:true});
  await page.tap('#computer');
  await verifyDestination(page,'local',{offline:true,expanded:true});
  if (await page.isEnabled(desk)) await page.tap(desk);
  assert.equal(await page.getAttribute('#local','aria-pressed'),'true');
  assert.equal(await page.getAttribute('#computer','aria-pressed'),'false');
  assert.deepEqual(await draft(page),['☐ '+text,'带上相机和三脚架。']);
  return {mic,segments:2,cancelled:2,fadedAt,readingMs,fadeMs};
}
async function checkSky(page,state,sparkCount=14) {
  const layers = await page.evaluate(()=>{
    const rays = document.querySelector('.rays');
    const styles = Array.from(document.querySelectorAll('.mist i,.orbit > *,#sparks svg'),el=>getComputedStyle(el));
    styles.push(getComputedStyle(rays,'::before'),getComputedStyle(rays,'::after'),
      getComputedStyle(document.querySelector('.orbit'),'::before'));
    return styles.map(s=>({name:s.animationName,state:s.animationPlayState,position:s.animationName==='rim'?s.rotate:s.transform}));
  });
  assert.equal(layers.length,10+sparkCount);
  for (const layer of layers) assert.equal(layer.state,state,layer.name);
  return layers;
}
// A running animation can still be hidden or stuck at one position.
async function checkMovingSky(page,sparkCount=14) {
  const before = await checkSky(page,'running',sparkCount);
  await page.waitForTimeout(450);
  const after = await checkSky(page,'running',sparkCount);
  after.forEach((layer,i)=>assert.notEqual(layer.position,before[i].position,'Stationary '+layer.name));
  if (sparkCount) assert.ok(await page.$eval('#sparks',el=>el.getClientRects().length && +getComputedStyle(el).opacity>0));
}
// Sample the rendered orbit at known times. A rotating texture alone would
// move the highlight, and a matrix interpolation could cut across the ring.
async function orbitStudy(page,id) {
  const shot = async name => {
    await page.waitForTimeout(420);
    await page.screenshot({path:join(out,id+'-'+name+'.png')});
  };
  const center = async selector => page.$eval(selector,e=>{
    const r=e.getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2];
  });
  const verifyMotion = async state => {
    await checkSky(page,state);
    assert.equal(await page.$eval('#tap .wave rect',bar=>getComputedStyle(bar).animationPlayState),state);
  };
  let icons;
  for (const skin of ['rose','aurora','cloud']) {
    await page.goto(preview+'?theme='+skin);
    assert.deepEqual(await draft(page),[]);
    await verifyView(page,skin==='cloud'?'full':'split',false);
    await verifyDestination(page,'local');
    icons=await verifyHeader(page,skin==='rose'?'left':'right');
  }
  await page.waitForFunction(()=>document.getAnimations().some(a=>a.animationName==='revolve' && a.currentTime>150));
  await shot('dawn');
  await checkMovingSky(page);
  await shot('drift');
  const {tags,periods,sky}=await page.evaluate(()=>{
    const orbits = document.getAnimations().filter(a=>['revolve','mist-near','mist-far'].includes(a.animationName));
    const elements = [...document.querySelectorAll('.orbit > *')];
    const periods = elements.map(el=>{
      const duration=getComputedStyle(el).animationDuration;
      return parseFloat(duration)/(duration.endsWith('ms')?1000:1);
    });
    const middle=e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]};
    const [x,y]=middle(document.querySelector('#hold'));
    const sky=[0,9,30,60,90,120].map(t=>{
      for(const a of orbits) a.currentTime=t*1000;
      const bodies=elements.map(el=>{
        const [u,v]=middle(el), m=new DOMMatrix(getComputedStyle(el).transform);
        return [Math.hypot(u-x,v-y), Math.atan2(u-x,y-v)*180/Math.PI, Math.atan2(m.b,m.a)*180/Math.PI].map(n=>+n.toFixed(2));
      });
      return {t,bodies,mist:[...document.querySelectorAll('.mist i')].map(e=>+middle(e)[0].toFixed(2))};
    });
    return {tags:elements.map(el=>el.localName),periods,sky};
  });
  assert.deepEqual(tags,['i','i','i','b','b']);
  assert.ok(periods.every(p=>Number.isFinite(p) && p>0),JSON.stringify(periods));
  const radii=sky[0].bodies.map(([radius])=>radius);
  for (const i of [1,3]) {
    assert.equal(periods[i],periods[0]);
    assert.ok(Math.abs(radii[i]-radii[0])<1,JSON.stringify(radii));
  }
  // Check inner tracks by distance, independent of which body is closer.
  const [inner,middle]=[2,4].sort((a,b)=>radii[a]-radii[b]);
  assert.ok(radii[inner]<radii[middle] && radii[middle]<radii[0],JSON.stringify(radii));
  assert.ok(periods[inner]<periods[middle] && periods[middle]<periods[0],JSON.stringify({radii,periods}));
  const d=(a,b)=>Math.abs(((a-b)%360+540)%360-180);
  for(const {t,bodies} of sky) {
    for(const [i,[radius,angle,light]] of bodies.entries()) {
      const [r0,a0,l0]=sky[0].bodies[i];
      const expected=a0+t*360/periods[i];
      assert.ok(Math.abs(radius-r0)<1 && radius>65 && d(angle,expected)<1 && d(light,l0)<1,JSON.stringify({t,i,radius,angle,expected,light,r0,l0}));
    }
  }
  const shifts=sky[1].mist.map((n,i)=>+(n-sky[0].mist[i]).toFixed(1));
  assert.equal(shifts.length,2);
  assert.ok(shifts[0]>1 && shifts[1]<-1);
  await page.reload();
  await page.evaluate(()=>document.getAnimations().forEach(a=>{if(a.animationName==='revolve'||a.animationName==='rim')a.currentTime=10000;}));
  await shot('orbit');
  const waveState = () => page.evaluate(()=>{
    const tray = document.querySelector('#tap .wave');
    return [getComputedStyle(tray.querySelector('rect')).animationName,
      document.querySelector('#hold .wave').getClientRects().length > 0,
      document.querySelector('#glyph').getAttribute('href')];
  });
  assert.deepEqual(await waveState(),['idle-wave',false,'#mic']);
  await press(page);
  assert.deepEqual(await waveState(),['voice-level',true,'#mic']);
  assert.ok(await page.$eval('#tap .wave',e=>Number(getComputedStyle(e).getPropertyValue('--activity'))<.6));
  await checkMovingSky(page);
  // Simulate visibility events without changing another app's foreground tab.
  const background = hidden=>page.evaluate(value=>{
    if(value) Object.defineProperty(document,'hidden',{value,configurable:true});
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await background(true); await page.mouse.up();
  await verifyMotion('paused'); assert.deepEqual(await draft(page),[]);
  await background(false); await verifyMotion('running');
  await page.tap('#settings'); await verifyMotion('paused');
  await page.tap('#tabs button:nth-child(3)');
  await page.selectOption('#side','left'); await page.tap('#exit');
  await verifyHeader(page,'left'); assert.equal(await focus(page),'settings');
  const first='明早六点，去山顶看日出。';
  await selectDestination(page,'computer');
  await verifyHeader(page,'left');
  await page.tap('#tap'); await checkMovingSky(page);
  assert.deepEqual(await waveState(),['voice-level',false,'#stop']);
  await page.waitForFunction(t=>document.querySelector('#caption').textContent===t,first);
  const live=await center('#caption');
  assert.ok(Math.abs(live[0]-(await center('#hold'))[0])<=2);
  await page.tap('#hold');
  assert.deepEqual(await draft(page),[]);
  assert.deepEqual(await received(page),[first]);
  assert.ok(await page.isHidden('#overlay'));
  await verifyView(page,'full',false);
  assert.equal(await page.innerText('#choice'),'已模拟发送到测试电脑');
  await shot('receiver');
  await selectDestination(page,'local');
  await verifyHeader(page,'left');
  await verifyView(page,'full',false);
  assert.deepEqual(await draft(page),[]);
  await page.tap('#tap'); await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.deepEqual(await draft(page),[]);
  for(let step=0;step<24;step++) {await page.tap('#tap'); await page.tap('#tap');}
  const all=await draft(page);
  assert.ok(all.join('').length>100 && all.length===24);
  assert.deepEqual(await page.$eval('#phone',e=>[e.scrollLeft,e.scrollTop]),[0,0]);
  await verifyView(page,'full',true);
  assert.equal(await page.textContent('#summary'),all.slice(-2).join('\n'));
  assert.ok(await page.$eval('#summary',el=>{
    const r=el.getBoundingClientRect(),last=el.firstElementChild.getBoundingClientRect();
    return r.height>30 && r.height <= 2*parseFloat(getComputedStyle(el).lineHeight)+1 &&
      getComputedStyle(el).overflowY==='clip' && Math.abs(r.bottom-last.bottom)<1;
  }));
  await page.waitForTimeout(450); await shot('tail');
  await page.tap('#summary');
  await verifyView(page,'text',true);
  await verifyMotion('paused');
  assert.deepEqual(await draft(page),all);
  assert.ok(await page.$eval('#text',el=>el.scrollHeight>el.clientHeight && el.scrollTop===0));
  await shot('reader');
  await page.$eval('#text',el=>{el.scrollTop=el.scrollHeight;});
  assert.ok(await page.$eval('#text',el=>el.scrollTop>0)); await shot('end');
  await page.keyboard.press('Escape');
  await verifyView(page,'full',true);
  await verifyMotion('running');
  assert.deepEqual(await draft(page),all);
  await selectDestination(page,'computer');
  await verifyHeader(page,'left');
  assert.deepEqual(await draft(page),all);
  assert.deepEqual(await received(page),[first]);
  await page.goto(preview+'?sample'); assert.deepEqual(await draft(page),body);
  await page.evaluate(()=>{
    const phone=document.querySelector('#phone');
    for(const [s,n] of Object.entries({t:24,b:18,l:8,r:4})) phone.style.setProperty('--safe-'+s,n+'px');
  });
  await verifyHeader(page,'right');
  await verifyView(page,'full',true);
  assert.ok(await page.evaluate(()=>{
    const r=s=>document.querySelector(s).getBoundingClientRect();
    const toolbarBottom=Math.max(...Array.from(document.querySelectorAll('header button,#divider'),el=>el.getBoundingClientRect().bottom));
    return r('#summary').top+.1>=toolbarBottom && r('#summary').bottom<r('.orbit').top && r('#tap').bottom<=innerHeight-18;
  }));
  await shot('safe');
  await page.tap('#settings'); await page.tap('#tabs button:nth-child(3)');
  await page.check('#still'); await page.tap('#exit');
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
  await page.tap('#tap');assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
  await shot('still'); await page.keyboard.press('Escape');
  assert.deepEqual(await draft(page),body);
  return {icons,live,shifts,periods,orbits:sky,segments:all.length};
}
// Use the same file in phone and desktop viewports. No media permissions.
async function layouts(page,id) {
  const {height,width}=page.viewportSize();
  const shot=async state=>{
    await page.waitForTimeout(270);
    await page.screenshot({path:join(out,id+'-'+state+'.png')});
  };
  await page.goto(preview+'?sample=long');
  const original=await draft(page);
  assert.ok(original.length>8);
  async function check(mode) {
    await verifyView(page,mode,true);
    assert.deepEqual(await draft(page),original);
    assert.ok(await page.isHidden('#overlay') && !await page.locator('.live').count());
    assert.ok(await page.evaluate(()=>{
      const root=document.scrollingElement, p=document.querySelector('#phone');
      const r=s=>document.querySelector(s).getBoundingClientRect();
      return !p.scrollLeft && !p.scrollTop && root.scrollWidth<=innerWidth && root.scrollHeight<=innerHeight &&
        r('#divider').height>=44 && r('#divider').bottom<=r('#phone').bottom && r('#text').bottom<=r('#divider').top+.5;
    }),mode);
  }
  const slide=async (fraction,cancel=false)=>{
    const [x,y,w,h]=await rect(page,'#divider');
    await page.mouse.move(x+w/2,y+h/2);
    await page.mouse.down();
    await page.mouse.move(width/2,height*fraction,{steps:6});
    await checkSky(page,'paused');
    const edge=await rect(page,'#divider');
    assert.ok(Math.abs(edge[1]+edge[3]/2-height*fraction)<4,JSON.stringify(edge));
    if(cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
  };
  await check('full');
  await slide(.43); await check('split');
  await slide(.85,true); await check('split');
  await checkSky(page,'running');
  await selectDestination(page,'computer');
  await selectDestination(page,'local');
  const region=()=>page.$eval('#text',e=>[e.scrollTop,e.scrollHeight,e.clientHeight,getComputedStyle(e).scrollbarWidth]);
  const [top,content,view,bar]=await region();
  assert.ok(content>view && view>42 && top===0 && bar==='none',JSON.stringify([top,content,view,bar]));
  await shot('split');
  await page.focus('#text');
  // Measure from the last scroll event, independently of the fade duration.
  await page.evaluate(()=>{
    const thumb=document.querySelector('#thumb');
    let last;
    document.querySelector('#text').addEventListener('scroll',()=>{last=performance.now()});
    const observer=new MutationObserver(()=>{
      if (thumb.classList.contains('visible')) return;
      thumb.dataset.delay=String(Math.round(performance.now()-last));
      observer.disconnect();
    });
    observer.observe(thumb,{attributes:true,attributeFilter:['class']});
  });
  await page.keyboard.press('PageDown');
  await page.waitForFunction(()=>document.getElementById('text').scrollTop>0 && getComputedStyle(document.getElementById('thumb')).opacity>.6);
  await page.screenshot({path:join(out,id+'-scroll.png')});
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('thumb')).opacity==='0');
  const thumbDelay=Number(await page.getAttribute('#thumb','data-delay'));
  assert.ok(thumbDelay>=630 && thumbDelay<=850,String(thumbDelay));
  await page.evaluate(()=>document.getElementById('text').blur());
  await shot('rest');
  await page.focus('#text');
  await page.keyboard.press('Home');
  await page.waitForFunction(()=>!document.getElementById('text').scrollTop);
  await slide(.93); await check('text');
  assert.ok((await region())[2]>view);
  await shot('text');
  await page.tap('#divider'); await check('split');
  await page.tap('#reading'); await check('text');
  await page.keyboard.press('Escape'); await check('split');
  await slide(.08); await check('full');
  await page.focus('#divider');
  for(const [key,mode] of [['ArrowDown','split'],['End','text'],['ArrowUp','split'],['Home','full']]) {
    await page.keyboard.press(key); await check(mode);
  }
  // Real touch cancellation and a drag passing through the microphone.
  if (page.context().browser().browserType()===chromium) {
    const touch=await page.context().newCDPSession(page);
    const send=(type,y)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{id:1,x:width/2,y}]:[]});
    const [,y,,h]=await rect(page,'#divider');
    for(const ending of ['touchCancel','touchEnd']) {
      await send('touchStart',y+h/2);
      await send('touchMove',height*.48);
      await send('touchMove',height*.93);
      await send(ending);
      await check(ending==='touchEnd'?'text':'full');
    }
    await touch.detach();
    await page.tap('#reading'); await check('full');
  }
  await page.goto(preview);
  await page.focus('#local');
  await selectDestination(page,'computer',{key:'ArrowRight'});
  await page.keyboard.press('ArrowLeft');
  assert.equal(await focus(page),'local');
  await verifyDestination(page,'computer');
  await page.keyboard.press('Enter'); await verifyDestination(page,'local');
  await page.tap('#divider'); await verifyView(page,'split',false);
  await page.tap('#tap'); await verifyLocked(page,true);
  await checkSky(page,'running');
  assert.ok(await page.isHidden('#divider') && await page.isDisabled('#divider'));
  await page.tap('#tap');
  assert.deepEqual(await draft(page),['明早六点，去山顶看日出。']);
  assert.ok(await page.isHidden('#overlay'));
  assert.equal(await page.innerText('#choice'),'已写入本地文稿');
  await shot('written');
  await selectDestination(page,'computer'); assert.deepEqual(await draft(page),['明早六点，去山顶看日出。']);
  await selectDestination(page,'computer',{from:'computer'});
  await openComputerSettings(page);
  await shot('computer');
  await page.tap('#tabs button:nth-child(3)');
  await page.selectOption('#layout','full');
  await shot('preferences');
  for(const effect of ['heart','paw','off','star']) {
    await page.selectOption('#effect',effect);
    const count=await page.locator('#sparks svg').count();
    if(effect==='off') assert.equal(count,0);
    else {
      assert.ok(count>0);
      assert.equal(await page.locator('#sparks use').first().getAttribute('href'),'#'+effect);
    }
    await page.tap('#exit');
    await verifyView(page,'full',true);
    await shot(effect);
    await checkSky(page,'running',count);
    await press(page);
    await checkMovingSky(page,count);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.tap('#settings');
    await checkSky(page,'paused',count);
    await page.tap('#tabs button:nth-child(3)');
  }
  await page.tap('#exit');
  assert.deepEqual(await draft(page),['明早六点，去山顶看日出。']);
  return {segments:original.length,document:[content,view],thumbDelay};
}
async function desktop(page,id) {
  await page.goto(preview);
  await page.click('#effects [data-value=paw]');
  await page.click('#layouts [data-value=split]');
  await page.click('#sample');
  await verifyView(page,'split',true);
  assert.equal(await page.inputValue('#effect'),'paw');
  await page.click('#layouts [data-value=text]');
  await verifyView(page,'text',true);
  await page.click('#divider');
  await verifyView(page,'split',true);
  for(const theme of ['rose','aurora','cloud']) {
    await page.click('#themes [data-value='+theme+']');
    assert.equal(await page.isVisible('#effects'),theme==='cloud');
    for(const mode of ['full','text','split']) {
      await page.click('#layouts [data-value='+mode+']');
      await verifyView(page,mode,true);
    }
  }
  await page.click('#sample');
  await page.click('#effects [data-value=star]');
  await page.click('#layouts [data-value=full]');
  await page.mouse.move(1,1);
  await verifyView(page,'full',false);
  assert.equal(await page.evaluate(()=>document.scrollingElement.scrollHeight),900);
  await page.waitForTimeout(700);
  await page.screenshot({path:join(out,id+'.png')});
  const mic = await rect(page,'#hold');
  const move = await press(page);
  await page.waitForFunction(()=>!document.querySelector('#phone').dataset.hint);
  await checkMovingSky(page);
  await page.screenshot({path:join(out,id+'-listening.png')});
  await move(52,-52);
  await checkSky(page,'running');
  await page.mouse.up();
  await checkSky(page,'running');
  assert.deepEqual(await draft(page),['☐ 明早六点，去山顶看日出。']);
  return {mic};
}
async function simulation(page,id) {
  await page.route(/^https?:/, route => route.abort());
  await page.addInitScript(() => {
    window.previewRecognitionCalls = [];
    const unexpected = api => function () {
      window.previewRecognitionCalls.push(api);
      throw new Error(api + ' is outside the offline preview');
    };
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:unexpected('getUserMedia')}});
    for (const api of ['MediaRecorder','SpeechRecognition','webkitSpeechRecognition','WebSocket']) window[api] = unexpected(api);
  });
  await page.goto(preview+'?feedback=off');
  const disclosure = '预览不会打开麦克风，增量字幕来自预设句子，无法验证真实语音识别。';
  const notice = page.locator('#panels #simulationNotice');
  const assertNoBanner = async () => {
    assert.ok(await notice.isHidden());
    assert.doesNotMatch(await page.innerText('#phone'),/无法验证真实语音识别/);
    assert.ok(await page.locator('#home').evaluate(home => {
      const phone = home.parentElement;
      const inset = parseFloat(getComputedStyle(phone).getPropertyValue('--safe-t'));
      return Math.abs(home.getBoundingClientRect().top - phone.getBoundingClientRect().top - inset) < 1;
    }), 'the home screen should start at the top safe inset');
  };
  await assertNoBanner();
  for (const selector of ['#hold','#tap']) {
    assert.ok((await page.getAttribute(selector,'aria-describedby')).split(/\s+/).includes('simulationNotice'));
  }
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#reminder')).visibility === 'hidden' &&
    document.querySelector('#phone').dataset.hint === '',null,{timeout:8000});
  await assertNoBanner();
  await screen(page,id+'-idle');

  const samples = ['明早六点，去山顶看日出。','带上相机和三脚架。'];
  for (const [i, mode] of ['hold','tap'].entries()) {
    const expected = samples[i];
    if (mode === 'hold') await press(page);
    else await page.click('#tap');
    const partial = await page.textContent('#caption');
    assert.ok(partial && expected.startsWith(partial) && partial.length < expected.length);
    await page.waitForFunction(({expected,partial}) => {
      const current = document.getElementById('caption').textContent;
      return expected.startsWith(current) && current.length > partial.length && current.length < expected.length;
    },{expected,partial});
    await assertNoBanner();
    assert.deepEqual(await draft(page),samples.slice(0,i));
    await screen(page,id+'-'+mode);
    if (mode === 'hold') await page.mouse.up();
    else await page.click('#tap');
    assert.deepEqual(await draft(page),samples.slice(0,i+1));
    assert.equal(await page.textContent('#caption'),'');
    await assertNoBanner();
  }
  await page.click('#reading');
  assert.ok(await page.isHidden('#voice'));
  await assertNoBanner();
  await screen(page,id+'-text');
  await page.click('#settings');
  assert.ok(await notice.isVisible());
  assert.equal(await notice.innerText(),disclosure);
  await screen(page,id+'-settings');
  await page.click('#exit');
  await assertNoBanner();
  assert.deepEqual(await page.evaluate(() => window.previewRecognitionCalls),[]);
  return {notice:disclosure,segments:samples};
}
let active;
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
  try { await active?.close(); } finally { process.exit(130); }
});
async function run(engine, cases) {
  const browser = active = await engine.launch();
  try {
    report[engine.name()] = browser.version();
    const check = async ([width,theme,fn]) => {
      const id = theme+'-'+width;
      const mobile = width !== 1152;
      const page = await browser.newPage({viewport:size(width),hasTouch:mobile,isMobile:mobile});
      page.setDefaultTimeout(5000);
      page.on('pageerror',err=>issues.push(String(err)));
      page.on('request',r=>{ if (r.url().startsWith('http')) issues.push(r.url()); });
      try { report[id] = await fn(page,id,theme); }
      catch(e) { await screen(page,id+'-error');issues.push(id+' '+e.stack); }
      finally { await page.close(); }
    };
    // Sample the short hint transitions without competing with other screenshot runs.
    for (const item of cases.filter(([, ,fn]) => fn === guidance)) await check(item);
    const other = cases.filter(([, ,fn]) => fn !== guidance);
    for(let i=0;i<other.length;i+=4) await Promise.all(other.slice(i,i+4).map(check));
  } finally { await browser.close(); }
}
(async () => {
  for (const engine of [chromium,webkit]) {
    const prefix=engine===chromium?'':'webkit-';
    const simulationOnly = process.argv.includes('--simulation-only');
    const layoutsOnly = process.argv.includes('--layouts-only');
    const cases=simulationOnly ? [] : [[320,prefix+'layouts',layouts],[390,prefix+'layouts',layouts],[1152,prefix+'desk',desktop]];
    if (!layoutsOnly) for (const width of [320,390,1152]) cases.push([width,prefix+'simulation',simulation]);
    if (!simulationOnly && !layoutsOnly) {
      for(const w of [320,390]) {
        cases.push([w,prefix+'cloud',guidance],[w,prefix+'orbit',orbitStudy],[w,engine===chromium?'routes':'webkit',routes]);
        if(engine===chromium) cases.push([w,'simple',baseline],[w,'rose',design],[w,'aurora',design],[w,'touch',touch]);
      }
    }
    await run(engine,cases);
  }
  assert.deepEqual(issues,[]);
  writeFileSync(join(out,'layout.json'),JSON.stringify(report,Object.keys(report).concat(['gear','mic','document','target','drawer','close','white','tail','scroll','segments','notice','commits','cancelled','icons','live','written','shifts','periods','orbits','t','bodies','mist','fadedAt','readingMs','fadeMs','thumbDelay']).sort(),2)+'\n');
  console.log('Passed:',Object.keys(report));
})().catch(e=>{console.error(e); process.exitCode=1;});
