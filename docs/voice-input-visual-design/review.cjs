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
const size = width => ({width, height:width === 320 ? 568 : 844});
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
    const checks = ['#home','header','#settings','#destination','#text','#caption','#tap','#choice','#outcome','.guide','#hold'];
    const errors=[];
    for (const el of document.querySelectorAll(checks.join(','))) {
      const r = el.getBoundingClientRect();
      if (!r.height) continue;
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight+.1 || r.right > innerWidth+.1 || el.scrollWidth > el.clientWidth+1) errors.push(el.id||el.innerText);
    }
    const all = [...document.querySelectorAll('.guide,#hold,#tap,#caption,footer')].map(el=>el.getBoundingClientRect()).filter(r=>r.height>0);
    for(const [i,a] of all.entries()) for (const b of all.slice(i+1)) {
      if (Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5) errors.push([a,b]);
    }
    return errors;
  });
  assert.deepEqual(errors,[]);
}
async function design(page,id,theme) {
  const visit = () => page.goto(preview+'?sample&theme='+theme);
  const shot = state => screen(page,id+'-'+state);
  await visit();
  assert.deepEqual(await draft(page),body);
  assert.equal(await page.textContent('h1'),title);
  assert.equal(await page.textContent('#target'),'本地文稿');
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
  await page.click('#destination');
  await shot('targets');
  await page.keyboard.press('Escape');
  assert.equal(await focus(page),'destination');
  const move = await press(page);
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
  const select = async key => {
    await page.click('#destination');
    await page.click('[data-id='+key+']');
    assert.equal(await focus(page),'destination');
  };
  await select('panel');
  await shot('panel');
  await page.tap('#tap');
  await page.tap('#tap');
  assert.deepEqual(await draft(page),[...body,phrase]);
  assert.equal(await page.innerText('#choice'),'已模拟写入电脑面板');
  assert.ok(await page.isHidden('#overlay'));
  await shot('panel-result');
  await select('cursor');
  assert.deepEqual(await draft(page),body);
  await page.click('#settings');
  await page.click('#tabs button:nth-child(2)');
  await page.check('#offline');
  await page.click('#exit');
  await page.tap('#hold');
  assert.equal(await page.innerText('#choice'),'测试电脑离线');
  assert.equal(await page.innerText('#target'),'测试电脑 · 光标');
  assert.deepEqual(await draft(page),body);
  await shot('offline');
  await page.click('#settings');
  await page.click('#tabs button:nth-child(2)');
  await page.uncheck('#offline');
  await page.click('#exit');
  const move = await press(page);
  await move(0,108);
  await page.mouse.up();
  assert.deepEqual(await draft(page),[...body,phrase+'\n\n']);
  assert.equal(await page.innerText('#choice'),'已模拟写入电脑光标处');
  assert.ok(await page.isHidden('#overlay'));
  await shot('cursor-result');
  await select('local');
  assert.deepEqual(await draft(page),body);
  await select('panel');
  assert.deepEqual(await draft(page),[...body,phrase]);
  await select('local');
  await page.click('#settings');
  await page.click('#tabs button:nth-child(3)');
  await page.selectOption('#side','right');
  await page.click('#exit');
  assert.equal(await focus(page),'settings');
  assert.ok((await rect(page,'#settings'))[0] > 200);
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
  assert.ok(await page.isHidden('#voice'));
  await page.$eval('#text',el=>{el.scrollTop=0;});
  await shot('expanded');
  await page.click('#reading');
  assert.ok(await page.isVisible('#hold'));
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
  const visible = selector => page.$$eval(selector, els => els.filter(el => {
    const css = getComputedStyle(el);
    return el.getClientRects().length && css.visibility === 'visible' && +css.opacity > .99;
  }).map(el => el.dataset.key || el.id || el.tagName));
  const checkLive = async () => {
    assert.deepEqual(await visible('header,#reading'),[]);
    for (const el of ['#settings','#destination','#reading']) assert.ok(await page.isDisabled(el));
    assert.deepEqual(await visible('#caption,#tap'),['tap','caption']);
    assert.ok(await page.isHidden('#overlay'));
    await verifyLayout(page);
  };
  const text = '明早六点，去山顶看日出。';
  await page.goto(preview);
  const mic = await rect(page,'#hold');
  const tap = await rect(page,'#tap');
  assert.equal(await hint(),'guide');
  await verifyLayout(page);
  await shot('intro');
  assert.equal((await visible('.guide')).length,11);
  await page.waitForFunction(() => {
    const opacity = +getComputedStyle(document.querySelector('.guide')).opacity;
    return !document.querySelector('#phone').dataset.hint && opacity > 0 && opacity < 1;
  }, null, {timeout:6500});
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.guide')).opacity === '0');
  const fadedAt = await page.evaluate(() => performance.now());
  assert.ok(fadedAt >= 5000 && fadedAt < 7500);
  await shot('idle');
  assert.deepEqual(await visible('.guide,footer,#state'),[]);
  assert.deepEqual(await rect(page,'#hold'),mic);
  await page.reload();
  assert.equal(await hint(),'');
  await page.tap('#settings');
  await page.tap('#tabs button:nth-child(3)');
  await page.tap('#replay');
  assert.ok(await page.isHidden('#overlay'));
  assert.equal(await hint(),'guide');
  const move = await press(page);
  await page.waitForFunction(() => document.querySelector('#caption').textContent.length >= 3);
  await shot('press');
  await checkLive();
  assert.equal((await visible('.guide')).length,11);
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
  assert.ok(await page.isEnabled('#settings'));
  assert.deepEqual(await draft(page),['☐ '+text,'带上相机和三脚架。']);
  await page.tap('#reading');
  await page.tap('#destination');
  await page.tap('[data-id=panel]');
  assert.ok(await page.isVisible('#hold'));
  assert.deepEqual(await draft(page),[]);
  await page.tap('#settings');
  await page.tap('#tabs button:nth-child(2)');
  await page.check('#offline');
  await page.tap('#exit');
  await page.tap('#tap');
  assert.equal(await hint(),'error');
  assert.deepEqual(await visible('footer,header'),['HEADER','FOOTER']);
  assert.deepEqual(await draft(page),[]);
  await shot('offline');
  return {mic,segments:2,cancelled:2};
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
  const header = async () => {
    const sizes=await page.$$eval('header button > svg', els=>els.map(e=>{
      const r=e.getBoundingClientRect(), glyph=e.querySelector('use').getBoundingClientRect();
      return [r.width,r.height,Math.round(glyph.width),Math.round(glyph.height)];
    }));
    for(const [w,h,gw,gh] of sizes) assert.ok(w>=44 && h>=44 && gw>=13 && gh>=13,JSON.stringify(sizes));
    assert.deepEqual(sizes[0].slice(0,2),sizes[1].slice(0,2));
    const [x] = await center('#hold');
    assert.ok(Math.abs((await center('#target'))[0]-x)<=2);
    const [a,y] = await center('#destination > svg'), [b,z] = await center('#settings > svg');
    assert.ok(Math.abs(a+b-2*x)<2 && Math.abs(y-z)<1);
    return sizes;
  };
  const paused = () => page.evaluate(()=>['.mist i','.mist i+i','.orbit b','.orbit i'].every(s=>
    getComputedStyle(document.querySelector(s)).animationPlayState==='paused'));
  for (const skin of ['rose','aurora','cloud']) {
    await page.goto(preview+'?theme='+skin);
    assert.deepEqual(await draft(page),[]);
    assert.ok(await page.isHidden('#reading') && await page.isHidden('#text'));
  }
  const icons=await header();
  await page.waitForFunction(()=>document.getAnimations().some(a=>a.animationName==='revolve' && a.currentTime>150));
  const sky=await page.evaluate(()=>{
    const orbits = document.getAnimations().filter(a=>['revolve','mist-near','mist-far'].includes(a.animationName));
    const middle=e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]};
    const [x,y]=middle(document.querySelector('#hold'));
    return [0,9,30,60,90,120].map(t=>{
      for(const a of orbits) a.currentTime=t*1000;
      const bodies=[...document.querySelectorAll('.orbit > *')].map(el=>{
        const [u,v]=middle(el), m=new DOMMatrix(getComputedStyle(el).transform);
        return [Math.hypot(u-x,v-y), Math.atan2(u-x,y-v)*180/Math.PI, Math.atan2(m.b,m.a)*180/Math.PI].map(n=>+n.toFixed(2));
      });
      return {t,bodies,mist:[...document.querySelectorAll('.mist i')].map(e=>+middle(e)[0].toFixed(2))};
    });
  });
  const d=(a,b)=>Math.abs((a-b+900)%360-180);
  for(const {t,bodies} of sky) {
    for(const [i,[radius,angle,light]] of bodies.entries()) {
      const [r0,a0,l0]=sky[0].bodies[i];
      assert.ok(Math.abs(radius-r0)<1 && radius>65 && d(angle,a0+t*(i===2?4:3))<1 && d(light,l0)<1,JSON.stringify({t,i,radius,angle,light,r0,a0,l0}));
    }
    assert.ok(d(bodies[3][1],bodies[4][1]+180)<1);
  }
  const shifts=sky[1].mist.map((n,i)=>+(n-sky[0].mist[i]).toFixed(1));
  assert.ok(shifts[0]>1 && shifts[1]<-1);
  await page.reload();
  await page.evaluate(()=>document.getAnimations().forEach(a=>{if(a.animationName==='revolve'||a.animationName==='rim')a.currentTime=10000;}));
  await shot('orbit');
  const waveState = () => page.evaluate(()=>{
    const tray = document.querySelector('#tap .wave');
    return [getComputedStyle(tray.firstChild).animationName,
      document.querySelector('#hold .wave').getClientRects().length > 0,
      document.querySelector('#glyph').getAttribute('href')];
  });
  assert.deepEqual(await waveState(),['glint',false,'#mic']);
  await press(page);
  assert.deepEqual(await waveState(),['voice-level',true,'#mic']);
  assert.ok(await page.$eval('#tap .wave',e=>Number(getComputedStyle(e).getPropertyValue('--activity'))<.6));
  assert.ok(await paused());
  // Simulate visibility events without changing another app's foreground tab.
  const background = hidden=>page.evaluate(value=>{
    if(value) Object.defineProperty(document,'hidden',{value,configurable:true});
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await background(true); await page.mouse.up();
  assert.ok(await paused()); assert.deepEqual(await draft(page),[]);
  await background(false); assert.ok(!(await paused()));
  await page.tap('#settings'); assert.ok(await paused());
  await page.tap('#tabs button:nth-child(3)');
  await page.selectOption('#side','left'); await page.tap('#exit');
  await header(); assert.equal(await focus(page),'settings');
  const select=async key=>{await page.tap('#target');await page.tap('[data-id='+key+']');await header();};
  const first='明早六点，去山顶看日出。';
  await select('panel');
  await page.tap('#tap'); assert.ok(await paused());
  assert.deepEqual(await waveState(),['voice-level',false,'#stop']);
  await page.waitForFunction(t=>document.querySelector('#caption').textContent===t,first);
  const live=await center('#caption');
  await page.tap('#hold');
  assert.deepEqual(await draft(page),[first]);
  assert.ok(await page.isHidden('#overlay'));
  const written=await center('#summary');
  assert.ok(await page.isVisible('#summary') && written.every((v,i)=>Math.abs(v-live[i])<=2));
  assert.equal(await page.innerText('#choice'),'已模拟写入电脑面板');
  await shot('panel');
  await select('cursor'); assert.deepEqual(await draft(page),[]);
  await page.tap('#tap'); await page.tap('#tap');
  assert.deepEqual(await draft(page),[first]);
  assert.equal(await page.innerText('#choice'),'已模拟写入电脑光标处');
  assert.ok(await page.isHidden('#overlay'));
  await shot('cursor');
  await select('local'); assert.deepEqual(await draft(page),[]);
  await page.tap('#tap'); await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.deepEqual(await draft(page),[]);
  for(let step=0;step<24;step++) {await page.tap('#tap'); await page.tap('#tap');}
  const all=await draft(page);
  assert.ok(all.join('').length>100 && all.length===24);
  assert.ok(await page.isHidden('#text'));
  assert.equal(await page.textContent('#summary'),all.slice(-2).join('\n'));
  assert.ok(await page.$eval('#summary',el=>{
    const r=el.getBoundingClientRect(),last=el.firstElementChild.getBoundingClientRect();
    return r.height>30 && r.height <= 2*parseFloat(getComputedStyle(el).lineHeight)+1 &&
      getComputedStyle(el).overflowY==='clip' && Math.abs(r.bottom-last.bottom)<1;
  }));
  await page.waitForTimeout(450); await shot('tail');
  await page.tap('#summary'); assert.ok(await paused());
  assert.deepEqual(await draft(page),all);
  assert.ok(await page.$eval('#text',el=>el.scrollHeight>el.clientHeight && el.scrollTop===0));
  await shot('reader');
  await page.$eval('#text',el=>{el.scrollTop=el.scrollHeight;});
  assert.ok(await page.$eval('#text',el=>el.scrollTop>0)); await shot('end');
  await page.keyboard.press('Escape'); assert.ok(await page.isVisible('#hold'));
  await select('panel'); assert.deepEqual(await draft(page),[first]);
  await page.goto(preview+'?sample'); assert.deepEqual(await draft(page),body);
  await page.evaluate(()=>{
    const phone=document.querySelector('#phone');
    for(const [s,n] of Object.entries({t:24,b:18,l:8,r:4})) phone.style.setProperty('--safe-'+s,n+'px');
  });
  await header();
  assert.ok(await page.evaluate(()=>{
    const r=s=>document.querySelector(s).getBoundingClientRect();
    return r('#summary').top>=r('header').bottom && r('#summary').bottom<r('.orbit').top && r('#tap').bottom<=innerHeight-18;
  }));
  await shot('safe');
  await page.tap('#settings'); await page.tap('#tabs button:nth-child(3)');
  await page.check('#still'); await page.tap('#exit');
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
  await page.tap('#tap');assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
  await shot('still'); await page.keyboard.press('Escape');
  assert.deepEqual(await draft(page),body);
  return {icons,live,written,shifts,orbits:sky,segments:all.length};
}
async function run(engine, cases) {
  const browser = await engine.launch();
  try {
    report[engine.name()] = browser.version();
    await Promise.all(cases.map(async ([width,theme,fn]) => {
      const id = theme+'-'+width;
      const page = await browser.newPage({viewport:size(width),hasTouch:true,isMobile:true});
      page.setDefaultTimeout(5000);
      page.on('pageerror',err=>issues.push(String(err)));
      page.on('request',r=>{ if (r.url().startsWith('http')) issues.push(r.url()); });
      try { report[id] = await fn(page,id,theme); }
      catch(e) { await screen(page,id+'-error');issues.push(id+' '+e.stack); }
      finally { await page.close(); }
    }));
  } finally { await browser.close(); }
}
(async () => {
  await run(chromium,[320,390].flatMap(w=>[['cloud',guidance],['orbit',orbitStudy],['simple',baseline],['rose',design],['aurora',design],['touch',touch],['routes',routes]].map(([t,f])=>[w,t,f])));
  await run(webkit,[320,390].flatMap(w=>[[w,'webkit',routes],[w,'webkit-cloud',guidance],[w,'webkit-orbit',orbitStudy]]));
  assert.deepEqual(issues,[]);
  writeFileSync(join(out,'layout.json'),JSON.stringify(report,Object.keys(report).concat(['gear','mic','document','target','drawer','close','white','tail','scroll','segments','commits','cancelled','icons','live','written','shifts','orbits','t','bodies','mist']).sort(),2)+'\n');
  console.log('Passed:',Object.keys(report));
})().catch(e=>{console.error(e); process.exitCode=1;});
