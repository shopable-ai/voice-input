'use strict';
// PLAYWRIGHT_MODULE, CHROME_BIN and WEBKIT_BIN can point at existing local installs.
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {existsSync, mkdirSync, readFileSync, writeFileSync} = require('node:fs');
const {pathToFileURL} = require('node:url');
const {createHash} = require('node:crypto');
const pw = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(__dirname,'../..');
const files = ['index.html','app.js','app.css','field/walk.js','field/walk.flac','field/again.flac',
  '../voice-practice-long/fixture.js','../voice-practice-long/sample.flac','adjacent.flac'];
const hashes = () => files.map(name=>createHash('sha256').update(readFileSync(resolve(root,name))).digest('hex').slice(0,12)+' '+name).join('\n');
const out = process.env.SHOTS;
const images = new Map();
const engine = process.env.ENGINE || 'chromium';
async function withPage(browser,width,height,task) {
  const context = await browser.newContext({viewport:{width,height},hasTouch:width < 1000,offline:true,serviceWorkers:'block'});
  try {
    const errors = [];
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{ if(!r.url().startsWith('file:')) errors.push(r.url()); });
    await page.addInitScript(()=>{
      window.micCalls = 0;
      if(navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async()=>{ window.micCalls++; throw Error('Unexpected microphone'); };
      window.denials = [];
      document.addEventListener('securitypolicyviolation',event=>window.denials.push([event.effectiveDirective,event.blockedURI]));
    });
    const el = selector=>page.locator(selector);
    const btn = act=>el(`[data-act="${act}"]`);
    const go = act=>btn(act).click();
    const visit = async(hash='')=>{
      await page.goto('about:blank');
      await page.goto(pathToFileURL(resolve(root,'index.html')).href+hash);
      await el('audio').evaluate(a=>{a.muted=true;});
    };
    const check = async name=>{
      const bad = await page.evaluate(()=>Array.from(document.querySelectorAll('html,body,#app,#app>*,.paper,.voice,.body,dialog[open]'))
        .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className||e.id,e.scrollWidth,e.clientWidth]));
      assert.deepEqual(bad,[],name+' horizontal overflow '+JSON.stringify(bad));
    };
    const snap = async name=>{
      await check(name);
      if(out) images.set(name,await page.screenshot({animations:'allow'}));
    };
    await visit();
    await task({page,el,btn,go,visit,check,snap});
    assert.deepEqual(errors,[]);
    assert.deepEqual(await page.evaluate(()=>[window.micCalls,localStorage.length,sessionStorage.length,window.denials]),[0,0,0,[]]);
    assert.deepEqual(await context.cookies(),[]);
  } finally {await context.close();}
}
async function continuous(browser,report) {
  await withPage(browser,390,844,async({page,go,el,snap})=>{
    if(report){await go('choose');await el('[data-id="report"]').click();}
    await page.evaluate(()=>{
      window.events = [];
      const a = document.querySelector('audio');
      for(const event of ['playing','error','pause','seeking','ended','ratechange'])
        a.addEventListener(event,()=>events.push([event,+a.currentTime.toFixed(3),a.playbackRate]));
    });
    const n = report?'report':'walk', duration=report?154:95.8;
    const start = Date.now();
    await go('start');
    for (const at of [1,59,60,61,duration-1]) {
      await page.waitForFunction(t=>document.querySelector('audio').currentTime>=t,at,{timeout:110000});
      assert.equal(await el('#app').getAttribute('data-screen'),'live');
      assert.equal(await el('audio').evaluate(a=>a.playbackRate),1);
      if (at === 61) {
        assert.match(await el('#caption').innerText(),report?/八家.*还没有答案。/:/指左边/);
        assert.ok(await el('#caption').evaluate(c=>c.scrollHeight<=c.clientHeight+1));
        await snap(n+'-61');
      }
      console.log(n,'active',at,'s',await el('#counter').innerText());
    }
    await el('#app[data-screen="review"]').waitFor({timeout:10000});
    const elapsed = (Date.now()-start)/1000;
    const events = await page.evaluate(()=>window.events);
    assert.ok(elapsed>=duration-.5 && elapsed < duration+10);
    assert.equal(events.filter(([name])=>name==='playing').length,1);
    assert.deepEqual(events.filter(([name,pos,speed])=>name==='error'||speed!==1||name==='seeking'&&pos>.05||name==='pause'&&pos<duration-.1),[]);
    assert.equal(Number(await el('#scrub').getAttribute('max')),duration);
    assert.match(await el('.quote').innerText(),report?/工程师/:/蓝色邮筒/);
    await el('[data-id="lines"]').click();
    const rows=el('.lineText');
    assert.equal(await rows.count(),report?12:13);
    assert.match(await rows.first().innerText(),report?/早班同事/:/半天口哨/);
    assert.match(await rows.last().innerText(),report?/谢谢/:/自行车/);
    console.log('PASS',n,duration,'s @1x wall',elapsed,'s',JSON.stringify(events),'first+tail');
  });
}
async function main() {
  const before=hashes();
  console.log(before);
  if(out) assert.ok(!existsSync(out),'Use an unused screenshot directory');
  const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try {
    console.log(engine,b.version(),'offline, audio muted');
    if(process.argv.includes('--continuous')) {
      const results=await Promise.allSettled([continuous(b,true),continuous(b,false)]);
      for (const r of results) if (r.status==='rejected') throw r.reason;
    } else await interaction(b);
    assert.equal(hashes(),before,'Page changed during verification');
  } finally { await b.close(); }
  if(out) {
    mkdirSync(out);
    for (const [name,buf] of images) writeFileSync(resolve(out,name+'.png'),buf,{flag:'wx'});
  }
  console.log('PASS no mic calls, network, web storage writes detected. Browser closed. Images',images.size);
}
main().catch(e=>{console.error(e);process.exitCode=1});

async function interaction(browser) {
  const viewports = [['phone',390,844],['small',320,568],['desktop',1280,900],['landscape',844,390],['tablet',820,1180]];
  for (const [label,w,h] of viewports) await withPage(browser,w,h,async ({page,el,btn,go,visit,check,snap})=>{
    const shot = async (name,save) => save.includes(label) ? snap(label+'-'+name) : check(name);
    const body = () => el('#app').innerText();
    const audio = fn=>el('audio').evaluate(fn);
    const settled = async()=>page.waitForFunction(()=>!document.querySelector('audio').paused && document.querySelector('audio').currentTime>0.05);
    const entered = id=>el(`${id==='lines'?'nav ':''}[data-id="${id}"]`).click();
    const noCut = async act=>{
      const ok=await btn(act).first().evaluate(e=>{const b=e.getBoundingClientRect();return b.top>=0 && b.bottom<=innerHeight+.1 && document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)?.closest('button')===e});
      assert.ok(ok,label+' obscured '+act);
    };
    await shot('ready',['phone','small','desktop']);
    assert.doesNotMatch(await body(), /主管|投资人|选设备|随机|答题/);
    for(const id of ['start','example','intent','write'])await noCut(id);
    await go('back');
    const original = await el('.document').innerText();
    assert.doesNotMatch(await body(),/练习|历史/);
    await go('more');await shot('entry',['phone']);await go('enter');
    assert.equal(await audio(a=>a.paused),true);
    if(label!=='landscape'){
      const before=await el('.paper').evaluate(e=>e.clientHeight);
      await el('#split').press('ArrowUp');assert.ok(await el('.paper').evaluate(e=>e.clientHeight)<before);
      await el('#split').press('ArrowDown');
    }
    await go('hide');assert.doesNotMatch(await body(),/木桥/);await go('hide');
    await go('start');await settled();await noCut('stop');
    if(label==='phone')await page.waitForFunction(()=>document.querySelector('audio').currentTime>=1.1);
    await go('mark');await go('pause');
    const position=await page.evaluate(()=>elapsed());assert.ok(position<5.4);
    assert.equal(await audio(a=>a.paused),true);
    if(label==='phone')await page.waitForTimeout(1150);
    assert.equal(await page.evaluate(()=>elapsed()),position);
    assert.equal(await audio(a=>a.paused),true);
    await shot('pause',['phone']);await go('resume');await settled();
    await page.waitForFunction(t=>document.querySelector('audio').currentTime>t,position);
    assert.ok(await audio(a=>a.currentTime)<position+.65);await go('stop');
    assert.doesNotMatch(await body(),/蓝色邮筒|对比两种开头/);
    assert.equal(await btn('line').count(),0);
    assert.equal(await el('#notice').innerText(),'');
    await shot('stopped',['phone']);
    assert.ok(Number(await el('#scrub').getAttribute('max'))<5.4);
    if(label==='phone') assert.match(await body(),/暂停 00:01/);
    await go('example');
    assert.match(await body(),/蓝色邮筒/);
    await noCut('line');await shot('review',['phone','small','landscape']);
    await go('clip'); await settled();
    assert.ok(Math.abs((await audio(a=>a.currentTime))-75.7)<1.6,'start of key sentence');
    await go('clip');assert.equal(await audio(a=>a.paused),true);
    await go('play');await settled();await go('rate');assert.equal(await audio(a=>a.playbackRate),1.25);
    await el('#scrub').press('Home');await el('#scrub').press('ArrowRight');await settled();
    assert.ok((await audio(a=>a.currentTime))<2,'seek while playing');
    await go('play');await go('compare');await shot('compare',['phone']);
    await entered('original');await settled();assert.match(await audio(a=>a.src),/walk\.flac$/);
    await entered('new');await settled();assert.match(await audio(a=>a.src),/again\.flac$/);
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.querySelector('audio').paused);
    await go('reminder');await el('#note').fill('先说时间，再讲趣事');await go('save-note');
    await go('line');await noCut('stop');assert.match(await body(),/先说时间/);assert.match(await body(),/蓝色邮筒/);
    if(label==='phone')await page.waitForTimeout(1230);
    assert.equal(await audio(a=>a.paused),true);await shot('repeat',['phone']);await go('stop');
    assert.match(await body(),/单句练习/);
    await go('intent');await el('#who').fill('刚搬来的邻居');await el('#goal').fill('记住下雨时的安排');await shot('edit',['phone']);await go('save-intent');
    assert.doesNotMatch(await body(),/先说时间|示例建议|第一句就说清/);
    assert.match(await body(),/刚搬来的邻居能记住下雨时的安排/);
    await entered('lines');await shot('sentences',['phone']);
    await el('[data-act="select"][data-i="11"]').click();
    assert.match(await el('.quote').innerText(),/改天/);await shot('custom',['small']);
    await go('whole');await noCut('stop');await go('stop');assert.match(await body(),/整段练习/);
    await go('done');assert.equal(await el('.document').innerText(),original);
    await go('more');await go('enter');await go('choose');await entered('report');
    await go('start');await settled();await audio(a=>{a.currentTime=61;});
    await page.waitForFunction(()=>document.querySelector('#caption').innerText.includes('还没有答案'));
    assert.ok(await el('#caption').evaluate(c=>c.scrollHeight<=c.clientHeight+1));
    await noCut('stop');
    await go('example');await shot('report',['tablet']);await go('reference');assert.match(await el('dialog').innerText(),/复用与付费未测/);await go('close');
    await go('compare');await entered('new');await settled();assert.match(await audio(a=>a.src),/adjacent\.flac$/);await go('close');
    await go('intent');await go('clear-intent');await go('save-intent');assert.match(await body(),/添加听众/);
    assert.doesNotMatch(await body(),/把请求和限制放在一起/);
    await go('back');await go('write');await el('#outline').fill('开场 · 先介绍我自己\nWhat did I learn? <草稿>');await go('use');
    assert.match(await body(),/<草稿>/);await go('start');await noCut('stop');
    if(label==='small')await page.waitForTimeout(1420);
    await go('mark');await go('stop');
    assert.match(await body(),/标记/);assert.equal(await el('#scrub,.quote').count(),0);
    await go('whole');if(label==='small')await page.waitForTimeout(2280);
    await go('stop');assert.match(await body(),/第 2 遍/);await shot('self',['small']);
    await go('done');assert.equal(await el('.document').innerText(),original);
    if(label==='phone') {
      await go('edit-draft');await el('#draft').fill('临时草稿 <草稿>');await go('save-draft');
      await go('more');await go('enter');assert.match(await body(),/临时草稿/);await go('start');await go('stop');await go('done');
      assert.equal(await el('.document').innerText(),'临时草稿 <草稿>');await visit('#home');assert.equal(await el('.document').innerText(),original);
    }
    await visit();
    const rect=await btn('start').boundingBox();
    await page.mouse.move(rect.x+rect.width/2,rect.y+25);await page.mouse.down();await page.waitForTimeout(570);await page.mouse.up();
    await btn('resume').waitFor();assert.ok(await audio(a=>a.paused));
    await go('back');await go('abandon');
    await go('intent');await el('#who').fill('同'.repeat(40));await el('#goal').fill('goal'.repeat(30));await go('save-intent');
    await go('example');await check('large custom goal');await noCut('line');await go('line');await noCut('stop');await go('stop');
    await page.evaluate(()=>{document.documentElement.style.fontSize='20px';});
    await check('125%');await noCut('line');await go('line');await noCut('stop');
    console.log('PASS',label,w,h,'draft + menu, tap/hold/resume/stop, mark, partial, cue, rate/seek, A/B, custom goal, notes, drill, handout, free practice, long text and 125%');
  });
}
