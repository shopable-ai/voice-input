// Run with an empty evidence directory. All participant data stays in temporary browser profiles.
'use strict';
const assert = require('node:assert/strict');
const {readFileSync,writeFileSync,mkdirSync} = require('node:fs');
const {resolve,join} = require('node:path');
const {pathToFileURL} = require('node:url');
const {execFileSync} = require('node:child_process');
const {chromium,webkit} = require('playwright');
const out = resolve(process.argv[2]);
mkdirSync(out,{recursive:true});
execFileSync(process.execPath,[join(__dirname,'feedback/cat-voice/build-listen.cjs'),'--check']);
const url = file=>pathToFileURL(join(__dirname,'feedback',file)).href;
const delay = ms=>new Promise(done=>setTimeout(done,ms));
function probe() {
  const proto=AudioContext.prototype, original=proto.createBufferSource;
  window.events=[];
  proto.createBufferSource=function() {
    if (window.fail) { window.fail=false; throw Error('Injected before playback'); }
    const source=original.call(this), start=source.start;
    source.start=function(time) { start.call(this,time); events.push({time,buffer:this.buffer}); };
    return source;
  };
}
async function download(page,selector) {
  const [file]=await Promise.all([page.waitForEvent('download'),page.click(selector)]);
  const data=JSON.parse(readFileSync(await file.path(),'utf8'));
  await file.delete();
  return data;
}
async function review(browser,engine) {
  const errors=[], stats={version:browser.version(),errors};
  const screen=(page,name)=>page.screenshot({path:join(out,engine.name()+'-'+name+'.png')});
  async function open(file, mobile) {
    const viewport=mobile?{width:320,height:568}:{width:1152,height:900};
    const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,acceptDownloads:true});
    page.on('pageerror',e=>errors.push(String(e)));
    page.setDefaultTimeout(5500);
    await page.route(/^https?:/,route=>{errors.push('Unexpected network');return route.abort();});
    await page.addInitScript(probe);
    await page.goto(url(file));
    return page;
  }
  async function neutral(page) {
    const text=await page.evaluate(()=>[location.href,document.title,document.body.innerText,...Array.from(
      document.querySelectorAll('[aria-label],[title],[placeholder],[alt],[src],[href]'),el=>el.outerHTML.split('>')[0])].join(' '));
    assert.doesNotMatch(text,/猫|喵|琴|口哨|哔|钢|音色|云海|风铃|星河|meow|piano|kitten|cat-voice|自测/i);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  const mobile=engine===webkit;
  const page=await open('listen.html',mobile);
  const click=selector=>mobile?page.tap(selector):page.click(selector);
  const clean=()=>page.evaluate(()=>events.length);
  await neutral(page);
  await screen(page,'ready');
  assert.equal(await clean(),0);
  assert.ok(await page.isDisabled('#next') && await page.isDisabled('#answer'));
  await page.evaluate(()=>window.fail=true);
  await click('#play');
  await page.waitForSelector('#status.error');
  assert.equal(await clean(),0);
  assert.ok(await page.isDisabled('#answer') && await page.isEnabled('#play'));
  await screen(page,'retry');
  const records=[];
  // Exercise one complete randomized session at each size in each engine.
  const sizes=[{width:1152,height:900},{width:320,height:568},{width:390,height:844}];
  stats.viewports=mobile ? [sizes[1],sizes[0],sizes[2]] : sizes;
  for (let r=0;r<3;r++) {
    await page.setViewportSize(stats.viewports[r]);
    await neutral(page);
    await screen(page,'start-'+stats.viewports[r].width);
    const answers=[];
    for(let i=0;i<8;i++) {
      await neutral(page);
      assert.equal(await page.textContent('#index'),(i+1)+' / 8');
      assert.equal(await page.inputValue('#answer'),'');
      await click('#play');
      await page.evaluate(()=>document.querySelector('#play').click());
      await page.waitForSelector('#answer:enabled');
      assert.ok(await page.isDisabled('#play') && await page.isDisabled('#next'));
      await neutral(page);
      if (!i && !r) {
        await screen(page,'reply');
        await page.fill('#answer','   ');
        assert.ok(await page.isDisabled('#next'));
      }
      const answer=' 自测 '+(r+1)+' / '+(i+1)+' <文本> ';
      answers.push(answer);
      await page.fill('#answer',answer);
      await click('#next');
    }
    await neutral(page);
    const record=await download(page,'#save');
    assert.deepEqual(record.answers,answers);
    assert.deepEqual([...record.order].sort(),[0,1,2,3,4,5,6,7]);
    assert.deepEqual(record.interrupted,[]);
    // Compare both channels of each actual scheduled buffer with the preview renderers.
    const count=await page.evaluate(({order})=>{
      let k=0;
      const expected=[[3,24,[59]],[3,1,[71]],[2,15,[81]],[2,6,[74,71,67,69]]];
      for(const slot of order) {
        const [song,start,pitches]=expected[slot%4];
        const piece=pianoPieces[song-1], width=piece.rhythm.length;
        const render=(slot<4?createMeow:createPiano)(new OfflineAudioContext(2,1,events[k].buffer.sampleRate));
        let t=events[k].time;
        for(const [j,pitch] of pitches.entries()) {
          const index=start-1+j;
          if (piece.bars[Math.floor(index/width)][0][index%width]!==pitch) throw Error('Incorrect pitch');
          const {buffer,time}=events[k++], ref=render(piece,index);
          if(Math.abs(time-t)>1e-6 || buffer.numberOfChannels!==ref.numberOfChannels || buffer.length!==ref.length) throw Error('Unexpected source');
          for(let c=0;c<ref.numberOfChannels;c++) {
            const data=buffer.getChannelData(c);
            if (ref.getChannelData(c).some((v,n)=>data[n]!==v)) throw Error('PCM differs');
          }
          t+=piece.rhythm[index%width]/1000;
        }
      }
      return events.splice(0).length;
    },record);
    assert.equal(count,14);
    records.push(record);
    await click('#another');
  }
  assert.equal(new Set(records.map(r=>r.id)).size,3);
  assert.ok(new Set(records.map(r=>r.order.join())).size>1);
  stats.sessions=3;
  stats.checkedSources=42;
  stats.uniqueOrders=new Set(records.map(r=>r.order.join())).size;
  await neutral(page);
  await page.setViewportSize(stats.viewports[0]);
  await page.evaluate(()=>{
    const proto=AudioBufferSourceNode.prototype, start=proto.start;
    proto.start=function(...args){start.apply(this,args);setTimeout(()=>window.dispatchEvent(new Event('blur')),10);};
  });
  await click('#play');
  await page.waitForSelector('#status.error');
  assert.match(await page.textContent('#status'),/仅供练习/);
  await delay(650);
  assert.ok(await page.isDisabled('#answer') && await page.isEnabled('#play'));
  await screen(page,'interrupted');
  stats.interruption='practice only';
  await page.close();

  const host=await open('cat-voice/verify.html',!mobile);
  const files=async list=>{
    await host.setInputFiles('#files',list.map((r,i)=>({name:i+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(r))})));
    await host.waitForFunction(()=>!document.querySelector('#files').disabled);
  };
  assert.equal(await host.locator('article').count(),0);
  const first=records[0];
  await files([{...first,order:Array(8).fill(0)},{...first,answers:[]},{...first,version:'old'},{...first,interrupted:[2]}]);
  assert.match(await host.textContent('#count'),/^0/);
  await files([first,first,records[1]]);
  assert.match(await host.textContent('#count'),/^2/);
  assert.match(await host.textContent('#notice'),/重复/);
  assert.doesNotMatch(await host.innerText('body'),/自测|通过/);
  assert.equal(await host.locator('article').count(),0);
  await screen(host,'waiting');
  await files([records[2]]);
  assert.equal(await host.locator('.quote').count(),24);
  assert.equal(await host.locator('#clips select').count(),12);
  assert.equal(await host.locator('audio').count(),3);
  assert.deepEqual(await host.locator('.quote').allTextContents(),Array.from({length:8},(_,slot)=>records.map(r=>r.answers[r.order.indexOf(slot)])).flat());
  if (!mobile) await host.locator('article').first().scrollIntoViewIfNeeded();
  await screen(host,'mapping');
  const status=()=>host.textContent('#status');
  await host.evaluate(()=>{
    for(const [i,s] of document.querySelectorAll('#clips select').entries()) s.value=i%3===2?'no':'yes';
    document.querySelector('select').dispatchEvent(new Event('input',{bubbles:true}));
  });
  assert.match(await status(),/待验/);
  await host.check('#confirm');
  assert.match(await status(),/待验/);
  assert.equal(await host.locator('#songs select:disabled').count(),3);
  stats.fullPlayback=[];
  for (const i of [0,1,2]) {
    const player=host.locator('audio').nth(i);
    await player.scrollIntoViewIfNeeded();
    // WebKit's ended flag may change before the event reaches the page.
    // Wait for the actual listener and inspect the UI after that event.
    await player.evaluate(audio=>audio.addEventListener('ended',()=>audio.dataset.done='true'));
    if (i===0) {
      await player.evaluate(async audio=>{await audio.play(); audio.currentTime=audio.duration-.45;});
      await host.waitForSelector('audio[data-done]');
      assert.ok(await host.locator('#songs select').first().isDisabled());
      assert.match(await host.locator('#songs small').first().textContent(),/未播放/);
      await player.evaluate(audio=>{delete audio.dataset.done; audio.currentTime=0;});
    }
    await player.evaluate(audio=>audio.play());
    await host.waitForFunction(i=>document.querySelectorAll('audio')[i].dataset.done,i,{timeout:15000});
    const rating=host.locator('#songs select').nth(i);
    const played=await player.evaluate(a=>[a.duration,a.played.length,a.played.start(0),a.played.end(0)]);
    assert.ok(await rating.isEnabled(),JSON.stringify(played));
    stats.fullPlayback.push(played[0]);
    if (i===0) {
      await player.evaluate(audio=>audio.closest('article').scrollIntoView({block:'center'}));
      await screen(host,'full');
    }
    await rating.selectOption('yes');
    if (i<2) assert.match(await status(),/待验/);
  }
  await host.uncheck('#confirm');
  assert.match(await status(),/待验/);
  await host.check('#confirm');
  assert.match(await status(),/^听感通过/);
  await host.locator('#clips select').first().selectOption('no');
  assert.match(await status(),/未通过/);
  await host.locator('#clips select').first().selectOption('yes');
  await host.locator('#songs select').first().selectOption('no');
  assert.match(await status(),/待验/);
  await host.locator('#songs textarea').first().fill('自测');
  assert.match(await status(),/未通过/);
  const report=await download(host,'#export');
  assert.deepEqual(report.records,records);
  assert.match(report.result,/未通过/);
  assert.equal(report.full[0].notes,'自测');
  stats.host='duplicates, incomplete, mismatch, interruption, mapping, per-clip threshold, notes and export checked with simulated data';
  await host.close();
  assert.deepEqual(errors,[]);
  writeFileSync(join(out,engine.name()+'.json'),JSON.stringify(stats,null,2)+'\n');
}
let active;
for(const signal of ['SIGTERM','SIGINT']) process.once(signal,async()=>{
  try { await active?.close(); } finally { process.exit(130); }
});
(async()=>{
  for(const engine of [chromium,webkit]) {
    active=await engine.launch();
    try { await review(active,engine); console.log(engine.name(),'blind tool PASS (synthetic only)'); }
    finally { await active.close(); }
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
