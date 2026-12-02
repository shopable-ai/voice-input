// Run by ego-browser nodejs. repoRoot and spaceId come from the command in README.md.
const assert = (await import('node:assert/strict')).default;
const fs = await import('node:fs/promises');
const task = await taskSpace(spaceId ?? 'Voice Input Mobile R1.2');
const tabs = await task.tabs();
const preview = tabs.find(tab=>tab.label && tab.url.endsWith('/voice-input.html'))?.page ?? await task.newPage();
const app = tabs.find(tab=>tab.label && tab.url.startsWith('http://127.0.0.1:8096/'))?.page
  ?? tabs.find(tab=>tab.label && tab.url==='about:blank')?.page ?? await task.newPage();
const dir = repoRoot + '/apps/voice-input-mobile/evidence/r1.2-web';
console.log({ spaceId: task.spaceId });
const byId = id => '[data-testid="' + id + '"]';
const button = label => 'button[aria-label="' + label + '"]';
const host = 'http://127.0.0.1:';
const reference = host + (typeof referencePort === 'number' ? referencePort : 8094) + '/voice-input.html';
const result = [];
const formats = [
  ['plain','普通文字',0,0], ['h1','H1',-90,0], ['h2','H2',-60,0], ['h3','H3',60,0], ['h4','H4',90,0],
  ['nl','换行',0,60], ['nn','双换行',0,110], ['list','列表',-46,-46], ['todo','待办',46,-46],
  ['quote','引用',-46,46], ['bold','加粗',46,46], ['cancel','取消',0,-60],
];

async function size(page,width,height) {
  await page.cdp('Page.bringToFront');
  await page.cdp('Emulation.setDeviceMetricsOverride',{ width, height, deviceScaleFactor:1, mobile:false });
  await page.waitForFunction(([w,h]) => innerWidth === w && innerHeight === h,[width,height]);
}
async function frame(page) {
  await page.waitForFunction(() => document.readyState === 'complete');
  await new Promise(resolve => setTimeout(resolve,80));
}
async function capture(page,name) {
  const { data } = await page.cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  await fs.writeFile(dir + '/' + name + '.png', Buffer.from(data, 'base64'));
}
async function metrics(page, prototype = false) {
  return page.evaluate(prototype => {
    const box = selector => {
      const b = document.querySelector(selector)?.getBoundingClientRect();
      return b ? [b.x,b.y,b.width,b.height].map(n => Math.round(n*10)/10) : null;
    };
    const id = name => '[data-testid="'+name+'"]';
    return { width:innerWidth, height:innerHeight, scrollHeight:document.documentElement.scrollHeight,
      header:box(prototype?'header':id('app-toolbar')), draft:box(prototype?'.doc':id('draft-pane')),
      splitter:box(prototype?'#splitter':id('draft-splitter-line')), splitterHit:box(id('draft-splitter')),
      voice:box(prototype?'#toucharea':id('voice-pane')), transcript:box(prototype?'#voicePreview':id('voice-transcript')),
      board:box(prototype?'#svg':id('gesture-board')), alert:document.querySelector('[role=alert]')?.textContent ?? null };
  },prototype);
}
async function mouse(type,x,y) {
  await app.cdp('Input.dispatchMouseEvent',{ type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1 });
}
const down = (x,y) => mouse('mousePressed',x,y);
const move = (x,y) => mouse('mouseMoved',x,y);
const up = (x,y) => mouse('mouseReleased',x,y);
const touch = (type,points) => app.cdp('Input.dispatchTouchEvent',{type,touchPoints:points});

async function checkCandidate(label) {
  await app.waitForFunction(({label,selector}) => document.querySelector(selector)?.textContent?.startsWith(label+' ·'),
    { label,selector:byId('gesture-candidate') },{timeout:2500});
}
async function checkFinish(format,interrupted=false) {
  const e = await app.evaluate(() => window.__voiceEvents.splice(0));
  assert.deepEqual(e,['start',[format,interrupted]]);
}
function anchorMetrics() {
  const anchor = [...document.querySelectorAll('[data-testid^="anchor-"]')].map(n=>{
    const r = n.getBoundingClientRect();
    return [n.dataset.testid,r.x,r.y,getComputedStyle(n.firstElementChild).fontSize];
  });
  const center = id => {
    const r = document.querySelector('[data-testid='+id+']').getBoundingClientRect();
    return [r.x+r.width/2,r.y+r.height/2,r.width/2];
  };
  return {anchor,outer:center('gesture-outer-ring'),handle:center('gesture-handle')};
}

if (await preview.url()!==reference) await preview.goto(reference);
if (await app.url()!==host+'8096/') await app.goto(host+'8096/');
else await app.reload();
await app.waitForSelector(button('编辑文稿')+':not([disabled])',{timeout:12000});
await app.waitForSelector('.__expo_fast_refresh_show',{state:'hidden'});
assert.equal(await app.evaluate(()=>crossOriginIsolated),true);
await app.focus(byId('draft-splitter'));
await app.keyboard.press('Home');
for (const [width,height] of [[320,568],[360,640],[390,844],[844,390]]) {
  const name = width+'x'+height;
  await size(preview,width,height);
  await frame(preview);
  const reference = await metrics(preview,true);
  await capture(preview,'prototype-'+name);
  await size(app,width,height);
  await app.waitForFunction(() => {
    const r = document.querySelector('[data-testid=voice-pane]').getBoundingClientRect();
    return Math.abs(r.bottom-innerHeight)<1 && r.height>=innerHeight*.5;
  },undefined,{timeout:3000});
  await frame(app);
  const production = await metrics(app);
  assert.equal(production.alert,null,name);
  assert.equal(production.scrollHeight,height,name);
  assert.equal(production.splitter[3],12,name);
  assert.equal(production.splitterHit[3],44,name);
  assert.equal(production.splitterHit[1]+22,production.splitter[1]+6,name);
  assert.equal(production.transcript[3],42,name);
  assert.equal(production.voice[1],reference.voice[1],name);
  await capture(app,'app-after-'+name);
  result.push({name,reference,production});
}

const transcript = '【布局验收】受控字幕第一行。\n受控字幕第二行，检查文字不会被候选提示遮挡。';
await app.evaluate(text => {
  window.__voiceEvents = [];
  window.__vibration = [];
  window.__browserFaults = [];
  window.addEventListener('error',e=>window.__browserFaults.push(e.message));
  window.addEventListener('unhandledrejection',e=>window.__browserFaults.push(String(e.reason)));
  Object.defineProperty(navigator,'vibrate',{configurable:true,value:pattern=>{window.__vibration.push(pattern);return true}});
  window.__voiceInputUiTest = {
    start(update) { window.__voiceEvents.push('start'); update({phase:'recording', message:'录音中',text}); },
    finish(format,interrupted) { window.__voiceEvents.push([format,interrupted]); },
  };
},transcript);

for (const row of result) {
  const {width,height} = row.production;
  await size(app,width,height);
  await frame(app);
  for (const full of [false,true]) {
    if (full) await app.click(button('全屏语音'));
    await frame(app);
    const layout = await metrics(app);
    if (full) {
      assert.equal(layout.draft,null);
      assert.equal(layout.splitter,null);
      assert.ok(layout.voice[3]/height>=.8);
    }
    const x = Math.round(width/2), y = Math.round(Math.min(height-112,layout.voice[1]+layout.voice[3]/2));
    const fixed = await app.evaluate(anchorMetrics);
    assert.equal(fixed.anchor.length,11);
    assert.ok(fixed.anchor.every(a=>parseFloat(a[3])>=11));
    for (const [format,label,dx,dy] of formats) {
      await down(x,y);
      if (dx || dy) await move(x+dx,y+dy);
      await checkCandidate(label);
      await up(x+dx,y+dy);
      await checkFinish(format);
    }
    for (const [qx,qy] of [[4,layout.voice[1]+8],[width-4,layout.voice[1]+20],[4,height-5],[width-4,height-5]]) {
      await down(qx,qy);await up(qx,qy);await checkFinish('plain');
    }
    await down(x,y);
    for (const [dx,dy,label] of [[27,0,'普通文字'],[28,0,'H3'],[24,0,'H3'],[22,0,'普通文字'],[75,0,'H4'],[71,0,'H4'],[66,0,'H3'],[59,26,'H3'],[53,32,'加粗'],[0,100,'双换行'],[0,93,'双换行'],[0,91,'换行'],[0,0,'普通文字']]) {
      await move(x+dx,y+dy);await checkCandidate(label);
    }
    await up(x,y);await checkFinish('plain');
    await down(x,y);
    await move(x+142,y);
    await checkCandidate('H4');
    await frame(app);
    const moved = await app.evaluate(anchorMetrics);
    assert.deepEqual(moved.anchor,fixed.anchor);
    assert.ok(Math.abs(Math.hypot(moved.handle[0]-moved.outer[0],moved.handle[1]-moved.outer[1])-moved.outer[2])<1.5);
    assert.equal(await app.evaluate(()=>document.querySelector('[data-testid=voice-transcript]').innerText),transcript);
    if (!full && (width===390||width===844)) await capture(app,'app-controlled-'+row.name);
    if (full && width===390) await capture(app,'app-full-controlled-'+row.name);
    await up(x+142,y);await checkFinish('h4');
    await app.waitForFunction(() => {
      const rect = id=>document.querySelector('[data-testid='+id+']').getBoundingClientRect();
      const h=rect('gesture-handle'),o=rect('gesture-outer-ring');
      return Math.hypot(h.x+h.width/2-o.x-o.width/2,h.y+h.height/2-o.y-o.height/2)<1;
    },undefined,{timeout:2000});
    if (full) await app.click(button('显示文稿'));
    console.log(row.name,full?'full':'split','12 endings, edges, hysteresis, fixed anchors and return passed');
  }
}

await size(app,390,844);
await frame(app);
const original = await metrics(app);
const x = 195, y = original.splitter[1]-12;
await down(x,y);await move(x,y+40);await up(x,y+40);
await frame(app);
const dragged = await metrics(app);
assert.ok(dragged.draft[3]>original.draft[3]+30);
assert.deepEqual(await app.evaluate(()=>window.__voiceEvents),[]);

const voiceY = Math.round(dragged.voice[1]+60);
await touch('touchStart',[{x,y:voiceY,id:1}]);
await touch('touchMove',[{x:x+60,y:voiceY,id:1}]);
await checkCandidate('H3');
await touch('touchStart',[{x:x+60,y:voiceY,id:1},{x:x-40,y:voiceY,id:2}]);
await touch('touchEnd',[]);
await checkFinish('cancel',true);
await down(x,voiceY);await app.evaluate(()=>window.dispatchEvent(new Event('blur')));await up(x,voiceY);
await checkFinish('cancel',true);
await down(x,voiceY);await app.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await up(x,voiceY);
await checkFinish('cancel',true);
await down(x,voiceY);await app.keyboard.press('Escape');await up(x,voiceY);
await checkFinish('cancel',true);

assert.ok(await app.evaluate(()=>window.__vibration.includes(70) && window.__vibration.includes(35) && window.__vibration.includes(95) && window.__vibration.includes(18)));
assert.deepEqual(await app.evaluate(()=>window.__browserFaults),[]);

await app.click(button('更多操作'));
await app.click(button('设置'));
await app.waitForSelector(button('关闭并保存'));
await capture(app,'app-settings-390x844');
assert.equal(await app.evaluate(()=>document.querySelectorAll('[role=radio]').length),16);
await app.click(byId('format-h2'));
await app.click(button('关闭并保存'));
await app.waitForSelector('[role=dialog]',{state:'hidden'});
await app.focus(byId('voice-pane'));
await app.keyboard.press('Enter');
await checkCandidate('H2');
await app.keyboard.press('Enter');
await checkFinish('h2');
console.log('Settings: 12 format options, keyboard start and end, and accessible dialog close passed');

const sample = '# UI 验收文稿\n- 两处可编辑的 Markdown 字符';
assert.match(await app.evaluate(()=>document.querySelector('[data-testid=draft-pane]').innerText),/文稿为空/);
await app.click(button('编辑文稿'));
await app.fill('textarea[aria-label="Markdown 源文"]',sample);
assert.equal(await app.evaluate(()=>document.querySelector('[data-testid=draft-splitter]').getAttribute('aria-disabled')),'true');
await app.click(button('保存文稿'));
await app.waitForFunction(() => document.querySelector('[data-testid=draft-pane]').innerText.includes('UI 验收文稿'));
await app.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async text=>{window.__copied=text}}));
await app.click(button('复制全文'));
await app.waitForFunction(expected=>window.__copied===expected,sample);
await app.reload();
await size(app,390,844);
await app.waitForFunction(() => document.querySelector('[data-testid=draft-pane]')?.innerText.includes('UI 验收文稿'));
await frame(app);
assert.equal((await metrics(app)).splitter[1],dragged.splitter[1]);
await app.click(button('更多操作'));
await app.click(button('清空文稿'));
await app.click('loc=role:button[name="取消"]');
await app.waitForSelector('[role=dialog]',{state:'hidden'});
assert.match(await app.evaluate(()=>document.querySelector('[data-testid=draft-pane]').innerText),/UI 验收文稿/);
await app.click(button('更多操作'));
await app.click(button('清空文稿'));
await app.click('loc=role:button[name="清空"]');
await app.waitForSelector('[role=dialog]',{state:'hidden'});
await app.waitForFunction(() => document.querySelector('[data-testid=draft-pane]').innerText.includes('文稿为空'));
await app.focus(byId('draft-splitter'));
await app.keyboard.press('Home');
await frame(app);
assert.equal((await metrics(app)).splitter[1],original.splitter[1]);
await app.click(button('更多操作'));
await app.click(button('设置'));
await app.waitForSelector(button('关闭并保存'));
await app.waitForFunction(() => Boolean(document.activeElement.closest('[role=dialog]')));
await app.keyboard.press('Escape');
await app.waitForSelector(button('关闭并保存'),{state:'hidden'});
await fs.writeFile(dir+'/geometry.json',JSON.stringify(result,null,2)+'\n');
console.log('96 endings, 32 edge starts, 8 hysteresis and fixed-anchor suites, interruption, haptic calls, settings, document tools and SQLite reload passed');
