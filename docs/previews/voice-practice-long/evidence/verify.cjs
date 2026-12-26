
'use strict';
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const url = pathToFileURL(path.resolve(__dirname,'..','index.html')).href;
const sizes = [['desktop',1280,900],['tablet',820,1180],['mobile',390,844],['compact',320,568]];
const script = '本周目标是十家门店上线，目前已有八家。还有两家在等接口权限。';
const routes = ['导入示例文件','前台连续录','松手续录'];
async function test(browser,label,width,height) {
  const ctx=await browser.newContext({viewport:{width,height},offline:true,hasTouch:label!=='desktop',serviceWorkers:'block'});
  try {
    await ctx.addInitScript(()=>{
      window.mic=0;
      Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia(){window.mic++;throw Error('mic');}}});
    });
    const page=await ctx.newPage();
    const logs=[];
    page.setDefaultTimeout(4500);
    page.on('pageerror',e=>logs.push(String(e)));
    page.on('console',m=>{if(m.type()==='error') logs.push(m.text());});
    page.on('request',r=>{if(!r.url().startsWith('file:'))logs.push(r.url());});
    page.on('websocket',()=>logs.push('unexpected WebSocket'));
    const $=sel=>page.locator(sel);
    const check=async name=>{
      assert.deepEqual(logs,[],name);
      const state=await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth, window.mic,localStorage.length,sessionStorage.length]);
      assert.deepEqual(state,[0,0,0,0],name);
      if(name && (process.env.WRITE_PREVIEW_SCREENSHOTS==='1'||process.env.WRITE_PREVIEW_SCREENSHOTS===label+'-'+name))await page.screenshot({path:path.join(__dirname,label+'-'+name+'.png'),fullPage:true});
    };
    const click=async selector=>{await $(selector).click();await check();};
    const act=id=>click(`[data-action="${id}"]`);
    const choose=async (id,n)=>{await $('#'+id).selectOption(''+n);await check();};
    const see=async (pat,sel='#app')=>assert.match(await $(sel).innerText(),pat);
    const audio=()=>page.evaluate(()=>document.querySelector('audio').currentTime);
    const at=async t=>page.waitForFunction(t=>Math.abs(document.querySelector('audio').currentTime-t)<0.15,t);
    await page.goto(url);
    await page.evaluate(()=>{document.querySelector('audio').muted=true;});
    await check();
    for(const n of [1,2,0]){
      await click(`[data-device="${n}"]`);
      await click(`[data-path="${n}"]`);
      await see(new RegExp(routes[n]),'.tape');
    }
    if(label==='tablet')await click('[data-device="1"]');
    if(width<400)await click('[data-device="2"]');
    if(label==='desktop'||label==='mobile')await check('prepare');
    if(label==='compact'){await $('[data-action="next"]').focus();await page.keyboard.press('Enter');}
    else await act('next');
    await choose('material',1);await see(/自拟演示稿.*进展栏/,'#source');
    await choose('material',3);await see(/授权不足/);assert.equal(await $('#source').count(),0);
    await choose('material',0);await see(/手记.*第 2 段/,'#source');
    if(label==='tablet')await check('material');
    await act('next');await see(/现场历时未知/);
    assert.equal(await $('blockquote').innerText(),script);
    await see(/十家、已上线八家/);await see(/00:48–01:01/,'#evidence');
    if(label==='desktop'||label==='compact')await check('manager');
    if(width<400){
      await click('#evidence .compact-nav');
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'0');
      await click('[data-remark="1"]');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'evidence');
    }
    // Prove real FLAC decoding and a seek across one minute without opening a microphone.
    await act('clip');
    await page.waitForFunction(()=>{const a=document.querySelector('audio');return !a.paused&&a.currentTime>48.05&&a.currentTime<50&&a.duration===154;});
    await act('play');assert.ok(await audio()>48);
    await click('[data-role="1"]');await at(48);
    assert.equal(await $('blockquote').innerText(),script);
    await see(/不能用上线数代替/);await see(/邀请/);await see(/复用与付费未测/,'#source');
    await act('play');
    await page.evaluate(()=>{document.querySelector('audio').currentTime=59.88;});
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>60);
    await act('play');await click('[data-remark="1"]');await at(48);
    if(label==='desktop'||label==='tablet'||label==='mobile')await check('investor');
    await click('[data-remark="0"]');await at(114);await see(/01:50–01:54/,'#evidence');
    await act('clip');await page.waitForFunction(()=>{const a=document.querySelector('audio');return !a.paused&&a.currentTime>=110&&a.currentTime<112;});await act('play');
    await click('#windows summary');await see(/160 秒/);await act('retry');await see(/205 秒/,'#network');
    if(label==='tablet')await check('retry');
    await click('#transcript summary');await click('[data-cue="11"]');await at(139);await see(/扩大试点/,'blockquote');await act('return');await at(114);
    await choose('condition',1);await see(/缺原音/);assert.equal(await $('#tape,[data-action="clip"]').count(),0);assert.doesNotMatch(await $('#app').innerText(),/\d\d:\d\d/);
    if(label==='compact')await check('text');
    await choose('condition',2);await click('[data-remark="1"]');await see(/未选材料/);await see(/数字依据待核/);assert.equal(await $('#source').count(),0);
    await choose('condition',3);await see(/材料授权不足/);await see(/暂停材料核对/);assert.equal(await $('#source').count(),0);
    assert.doesNotMatch(await $('#app').innerText(),/手记支持|复用与付费未测/);
    if(label==='mobile')await check('denied');
    await choose('condition',0);await choose('aim',1);await see(/资金规模、用途和验证节点/);await at(114);
    await click('[data-role="2"]');await see(/第一次交班|首次使用/);await choose('aim',1);await at(37);await see(/第 1 段/,'#source');
    await click('[data-role="1"]');await click('[data-remark="2"]');await at(139);await act('next');
    const custom='下周一起看复用记录，付费意愿仍待核实。';
    await $('#goal').fill('   ');assert.equal(await $('[data-action="next"]').isDisabled(),true);
    await $('#goal').fill(custom);await act('next');await see(/第 2 轮/);await see(new RegExp(custom));
    if(label==='desktop')await check('next');
    await act('next');await see(new RegExp(custom));await act('back');
    await act('back');await click('[data-path="1"]');await act('next');await act('next');await see(/历时 02:34/);
    await act('back');await act('back');await click('[data-path="2"]');await act('next');await act('next');await see(/历时 02:40/);await click('#windows summary');await see(/未录间隔/);
    if(label==='compact')await check('manual');
    await act('reset');await see(/哪台设备/);await page.reload();await check();
    console.log('PASS',label,width,height,'3 devices/routes/roles, 154 s decode, seek, 60 s crossing, citations, retry, fallback, new round, 0 network/mic/overflow/storage');
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{});
  try{ console.log('Chromium',browser.version());for(const size of sizes)await test(browser,...size); }
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
