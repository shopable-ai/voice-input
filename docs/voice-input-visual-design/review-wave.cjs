// node review-wave.cjs <output-directory>  — default file, static markup and feedback failures.
'use strict';
const assert = require('node:assert/strict');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium, webkit} = require('playwright');
const out = resolve(process.argv[2]);
mkdirSync(out, {recursive:true});
const original = join(__dirname,'preview.html');
const temp = mkdtempSync(join(tmpdir(),'wave-fixtures-'));
const results = {};

// Keep both the normal entry and its assets untouched. Only the feedback file
// differs in these fixtures. A missing resource must fail a real file request.
function fixture(mode) {
  if (!['legacy','missing','release'].includes(mode)) return pathToFileURL(original).href;
  const script = join(temp,mode+'.js');
  if (mode === 'legacy') writeFileSync(script,
    'function createInteractionFeedback(select, players, hints) { for (const hint of hints) hint.hidden = true; }');
  if (mode === 'release') writeFileSync(script,
    'function createInteractionFeedback() { return {start(){}, release(){ throw Error("release failed") }} }');
  const file = join(temp,mode+'.html');
  writeFileSync(file,readFileSync(original,'utf8')
    .replace('<head>', '<head><base href="'+pathToFileURL(original).href+'">')
    .replace('src="interaction.js"','src="'+pathToFileURL(script).href+'"'));
  return pathToFileURL(file).href;
}

// Count separate bright strokes across the actual painted centre line. A
// transparent SVG, hidden bars or an empty round button must fail this check.
async function pixels(page, path) {
  const svg = page.locator('#tap svg.wave').first();
  const png = await svg.screenshot({path});
  const peaks = await page.evaluate(async src => {
    const img = new Image();
    img.src = 'data:image/png;base64,'+src;
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img,0,0);
    const row = ctx.getImageData(0,Math.floor(img.height/2),img.width,1).data;
    const peaks = [];
    let bright = false;
    for (let x=0; x<row.length; x+=4) {
      if (row[x] > 145 && !bright) peaks.push(0);
      bright = row[x] > 145;
      if (bright) peaks[peaks.length-1] = Math.max(peaks.at(-1),row[x]);
    }
    return peaks;
  },png.toString('base64'));
  assert.equal(peaks.length,8,JSON.stringify(peaks));
  return peaks;
}
async function check(browser, mode) {
  const id = browser.browserType().name()+'-'+mode;
  const split = mode === 'missing';
  const page = await browser.newPage({isMobile:true,hasTouch:true,javaScriptEnabled:mode!=='static',
    reducedMotion:mode==='still'?'reduce':'no-preference',
    viewport:split ? {width:390,height:844} : {width:320,height:568}});
  const result = results[id] = {errors:[],failed:[],warnings:[]};
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>result.errors.push(e.message));
  page.on('console',msg=>{
    if(msg.type()==='warning' && msg.text().includes('手势反馈')) result.warnings.push(msg.text().split('\n')[0]);
  });
  const file = name => join(out,id+'-'+name+'.png');
  const shot = name => page.screenshot({path:file(name)});
  const wave = page.locator('#tap svg.wave').first();
  const bars = () => wave.locator('rect').evaluateAll(nodes=>nodes.map(n=>+n.getBoundingClientRect().height.toFixed(2)));
  const tap = page.locator('#tap');
  try {
    // WebKit does not consistently emit requestfailed for missing file URLs.
    await page.addInitScript(()=>{
      window.failedScripts = [];
      window.addEventListener('error',e=>{
        if (e.target instanceof HTMLScriptElement) window.failedScripts.push(e.target.src.split('/').pop());
      },true);
    });
    await page.goto(fixture(mode)+(split?'?layout=split':''));
    if (mode !== 'static') {
      result.failed = await page.evaluate(()=>window.failedScripts);
      assert.deepEqual(result.failed,mode==='missing'?['missing.js']:[]);
      assert.equal(await page.getAttribute('#phone','data-hint'),'guide');
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('#reminder')).opacity==='1');
    }
    const {width,height} = await tap.boundingBox();
    assert.ok(await page.isHidden('#summary'));
    result.button = [width,height];
    assert.deepEqual(result.button,[81,46]);
    result.heights = await wave.locator('rect').evaluateAll(nodes=>nodes.map(n=>n.getBBox().height));
    assert.deepEqual(result.heights,[3,7,12,6,19,11,6,3]);
    const idle = await bars();
    await page.waitForTimeout(320);
    if (mode==='still') assert.deepEqual(await bars(),result.heights);
    else assert.notDeepEqual(await bars(),idle);
    result.peaks = await pixels(page);
    await shot(mode==='static'?'idle':'reminder');
    if (mode === 'static') return;
    if (mode === 'normal' || mode === 'still') {
      const still = mode === 'still';
      const frames = [];
      for(const ms of [0,960]) {
        const count = await wave.evaluate((svg,ms)=>{
          const animations = svg.getAnimations({subtree:true});
          for(const a of animations) { a.pause(); a.currentTime=ms; }
          return animations.length;
        },ms);
        assert.equal(count,still?0:8);
        await page.waitForTimeout(120);
        frames.push({heights:await bars(),peaks:await pixels(page,file('frame-'+ms))});
      }
      result.frames = frames;
      if (still) assert.deepEqual(frames[0],frames[1]);
      else {
        // Half a cycle later, the middle has fallen while the outer bar has risen.
        const [a,b] = frames;
        assert.ok(a.heights[4]>b.heights[4]+6 && b.heights[0]>a.heights[0]+1,JSON.stringify(frames));
        assert.ok(a.peaks[4]>b.peaks[4]+15 && b.peaks[0]>a.peaks[0]+15,JSON.stringify(frames));
      }
    }
    const snapshots = [];
    const first = '明早六点，去山顶看日出。', second = '带上相机和三脚架。';
    async function verify(choice, expected) {
      const sample = await page.evaluate(()=>({
        choice:document.querySelector('#choice').textContent,
        text:[...document.querySelectorAll('#text p')].map(p=>p.textContent),
        drafts:Object.fromEntries(Object.entries({local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))}).map(([key,rows])=>[key,rows.map(r=>r.text)])),
        overlay:!document.querySelector('#overlay').hidden
      }));
      assert.deepEqual(sample,{choice,text:expected,drafts:{local:expected,desk:[],laptop:[]},overlay:false});
      snapshots.push(sample);
    }
    await tap.tap();
    assert.ok(await page.isHidden('#reminder') && await page.isVisible('#caption'));
    assert.equal(await page.getAttribute('#glyph','href'),'#stop');
    assert.match(await page.textContent('#state'),/^停止　00:/);
    assert.equal(await page.locator('header button:disabled').count(),4);
    assert.ok(await page.isHidden('header'));
    const start = await bars();
    await page.waitForTimeout(240);
    if (mode==='still') assert.deepEqual(await bars(),start);
    else assert.notDeepEqual(await bars(),start);
    if(mode==='legacy' || mode==='still') await shot('tap');
    await tap.tap();
    await verify('已写入本地文稿',[first]);
    const stopped = await bars();
    await page.waitForTimeout(320);
    if (mode==='still') assert.deepEqual(await bars(),result.heights);
    else assert.notDeepEqual(await bars(),stopped);
    if (['legacy','still','release'].includes(mode)) {
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('header')).opacity==='1');
      await shot('stopped');
    }
    if (['missing','legacy','release'].includes(mode)) {
      assert.equal(result.warnings.length,1);
      assert.ok(await page.isDisabled('#interaction'));
      assert.match(await page.textContent('#feedbackHint'),/暂不可用/);
    } else assert.ok(await page.isEnabled('#interaction'));
    const mic = await page.locator('#hold').boundingBox();
    const x = mic.x+mic.width/2, y = mic.y+mic.height/2;
    await page.mouse.move(x,y); await page.mouse.down();
    await page.mouse.move(x,y-70); await page.mouse.up();
    await verify('已取消本段',[first]);
    await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.up();
    await verify('已写入本地文稿',[first,second]);
    result.snapshots = snapshots;
    assert.deepEqual(result.errors,[]);
  } catch(e) {
    result.errors.push(e.stack);
    await shot('error');
    throw e;
  } finally { await page.close(); }
}
let active;
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
  try { await active?.close(); } finally { rmSync(temp,{recursive:true,force:true}); process.exit(130); }
});
(async()=>{
  for (const engine of [chromium,webkit]) {
    active = await engine.launch();
    try {
      for (const mode of ['normal','still','static','legacy','missing','release']) {
        try { await check(active,mode); console.log(engine.name(),mode,'PASS'); }
        catch (e) { console.error(engine.name(),mode,e); process.exitCode = 1; }
      }
    } finally { await active.close(); }
  }
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  rmSync(temp,{recursive:true,force:true});
  writeFileSync(join(out,'wave.json'),JSON.stringify(results,null,2)+'\n');
});
