'use strict';
const assert = require('node:assert/strict');
const {mkdirSync,writeFileSync} = require('node:fs');
const {join} = require('node:path');
const {chromium} = require('playwright');

const origin = process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:8118';
const output = process.env.VOICE_UI_EVIDENCE || '/tmp/voice-r22-ui';
const labels = {
 'zh-CN': {lang:'zh-Hans',more:'更多操作',segments:'语音段',close:'关闭',full:'全屏语音',split:'显示文稿',authorize:'授权本次网页试用',revoke:'撤回文字授权',back:'返回语音段',apply:'采用 AI 建议并写入',counts:'待修复 2 · 待审阅 1',queued:'待修复 2 · 待写入 1'},
 'en-US': {lang:'en',more:'More actions',segments:'Voice segments',close:'Close',full:'Full-screen voice',split:'Show draft',authorize:'Authorize this browser trial',revoke:'Revoke text authorization',back:'Back to voice segments',apply:'Use AI suggestion and save',counts:'Refining 2 · To review 1',queued:'Refining 2 · Queued 1'},
 'ja-JP': {lang:'ja',more:'その他の操作',segments:'音声区間',close:'閉じる',full:'全画面音声入力',split:'下書きを表示',authorize:'このページでの試用を許可する',revoke:'テキスト送信の許可を取り消す',back:'音声区間に戻る',apply:'AI提案を採用して保存',counts:'修正中 2 · 確認待ち 1',queued:'修正中 2 · 書き込み待ち 1'},
};
const long = '嗯，请检查 /tmp/' + 'LongUnbrokenFileName'.repeat(25) + '.md，不要删除第 3 项。'.repeat(50);
const button = (page,name) => page.getByRole('button',{name,exact:true});
const id = (page,key) => page.getByTestId('trial-'+key);
const reply = {choice:1,modelMs:1,loadMs:0,upstreamMs:1};

// Scale text in CSS pixels with the viewport and non-text controls unchanged.
function doubleText() {
 const scale = () => {
  const pending = [...document.querySelectorAll('div, textarea, input')].filter(el =>
   !el.dataset.text200 && (el.matches('input,textarea') || [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())));
  const sizes = pending.map(el => {
   const style = getComputedStyle(el);
   return [el,parseFloat(style.fontSize),parseFloat(style.lineHeight)];
  });
  for (const [el,size,line] of sizes) {
   el.dataset.text200 = 'true';
   el.style.fontSize = 2*size+'px';
   if (Number.isFinite(line)) el.style.lineHeight = 2*line+'px';
  }
 };
 new MutationObserver(scale).observe(document,{subtree:true,childList:true,characterData:true});
}

async function focused(locator) {
 await locator.evaluate(el => new Promise(resolve => requestAnimationFrame(resolve)));
 assert.ok(await locator.evaluate(el => el === document.activeElement),'Focus should be on '+await locator.innerText());
}
async function tabTo(page,target,dialog) {
 for (let i=0; i<40; i++) {
  if (await target.evaluate(el => el === document.activeElement)) return;
  await page.keyboard.press('Tab');
  if (dialog) assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)),'Tab left the dialog');
 }
 assert.fail('Tab could not reach '+await target.innerText());
}
async function checkTrap(page,dialog) {
 for (const key of ['Shift+Tab','Tab']) {
  for (let i=0; i<22; i++) {
   await page.keyboard.press(key);
   assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)),key+' left the dialog');
  }
 }
}
async function geometry(page) {
 const keys = ['voice-pane','gesture-board','gesture-outer-ring','gesture-handle','draft-splitter','draft-splitter-line'];
 const out = {};
 for (const key of keys) {
  const target = page.getByTestId(key);
  out[key] = await target.count() ? await target.boundingBox() : null;
 }
 const {width,height} = page.viewportSize();
 const voice = out['voice-pane'], board = out['gesture-board'];
 const outer = page.getByTestId('gesture-outer-ring');
 const inner = await outer.locator('xpath=following-sibling::*[1]').boundingBox();
 out['gesture-inner-ring'] = inner;
 assert.ok(inner.width < out['gesture-outer-ring'].width && inner.width === inner.height);
 assert.ok(voice && voice.height>=104 && voice.x>=-1 && voice.x+voice.width<=width+1 && voice.y+voice.height<=height+1,JSON.stringify(out));
 assert.ok(board && board.y>=voice.y-1 && board.y+board.height<=voice.y+voice.height+1,'Gesture board clipped: '+JSON.stringify(out));
 if (out['draft-splitter']) {
  assert.equal(out['draft-splitter-line'].height,12);
  assert.equal(out['draft-splitter'].height,44);
 }
 return out;
}
async function dragSplitter(page,context,touch) {
 const splitter = page.getByTestId('draft-splitter');
 const before = await splitter.boundingBox();
 const x = Math.round(before.x+before.width/2), y = Math.round(before.y+before.height/2);
 assert.ok(await splitter.evaluate((el,p) => document.elementFromPoint(p.x,p.y)===el,{x,y}));
 if (touch) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+28}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await cdp.detach();
 } else {
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x,y+28,{steps:4});
  await page.mouse.up();
 }
 await page.waitForFunction(top => document.querySelector('[data-testid="draft-splitter"]').getBoundingClientRect().top > top+4,before.y);
 const moved = await splitter.boundingBox();
 await splitter.focus();
 await page.keyboard.press('Home');
 await page.waitForFunction(top => Math.abs(document.querySelector('[data-testid="draft-splitter"]').getBoundingClientRect().top-top) <= 1,before.y);
 return {input:touch?'touch':'mouse',travel:moved.y-before.y};
}
async function widths(locator) {
 return locator.evaluate(el => {
  const overflowing = [...el.querySelectorAll('*')].find(node => node instanceof HTMLElement && node.clientWidth>0 && node.scrollWidth>node.clientWidth+1 &&
   getComputedStyle(node).webkitLineClamp === 'none' && !node.matches('textarea,input'));
  return {client:el.clientWidth,scroll:el.scrollWidth,overflow:overflowing?.textContent?.slice(0,80) ?? null};
 });
}
async function run(browser,{locale,width,height,scale},evidence) {
 const t = labels[locale];
 const touch = scale===100;
 const context = await browser.newContext({locale,viewport:{width,height},hasTouch:touch});
 const page = await context.newPage();
 page.setDefaultTimeout(6500);
 const key = [locale,width+'x'+height,scale].join('-');
 const keep = key==='zh-CN-320x568-200' || key==='zh-CN-844x390-100' || key==='zh-CN-430x932-100' || locale!=='zh-CN';
 const shot = async state => {
  if (!keep) return;
  const file = key+'-'+state+'.png';
  await page.screenshot({path:join(output,file)});
  (evidence.screenshots ??= []).push(file);
 };
 const dialog = page.getByRole('dialog',{name:t.segments,exact:true});
 const open = async full => {
  if (full) await button(page,t.full).click();
  const more = button(page,t.more);
  if (touch) await more.tap();
  else await more.click();
  const item = button(page,t.segments);
  if (touch) await item.tap();
  else {await tabTo(page,item,page.getByRole('dialog'));await page.keyboard.press('Enter');}
  await dialog.waitFor();
  await focused(button(dialog,t.close));
 };
 const submit = async (seq,value) => {
  await id(page,'fixture-text').fill(value);
  await id(page,'fixture-submit').click();
  await id(page,'segment-'+seq).waitFor();
 };
 let unhold;
 const gate = new Promise(resolve => {unhold=resolve;});
 try {
  page.on('pageerror',error => evidence.pageErrors.push(error.message));
  if (scale===200) await page.addInitScript(doubleText);
  await page.route('**/__voice_refinement/warm',route => route.fulfill({json:reply}));
  await page.route('**/__voice_refinement/choose',async route => {
   const {text} = route.request().postDataJSON();
   if (text.endsWith('阻塞。')) await gate;
   await route.fulfill({json:{...reply,choice:text.startsWith('嗯，')?1:0}}).catch(() => {});
  });
  await page.goto(origin+'/?refinement-fixture=1');
  await page.waitForFunction(() => typeof window.__voiceCandidateAudit === 'function');
  assert.equal(await page.locator('html').getAttribute('lang'),t.lang);
  evidence.geometryBefore = await geometry(page);
  await open(true);
  await button(dialog,t.authorize).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await focused(button(page,t.more));
  evidence.geometryFull = await geometry(page);
  await button(page,t.split).click();
  await open(false);
  await button(dialog,t.authorize).click();
  await button(dialog,t.revoke).waitFor();
  await id(page,'warm-status').waitFor();
  if (locale!=='zh-CN') await shot('authorized');

  // Leave the first and third requests in flight while the second is chosen.
  await submit(1,'甲阻塞。');
  await submit(2,'嗯，请保存本地文稿。');
  await submit(3,'丙阻塞。');
  await button(dialog,t.close).click();
  const trigger = id(page,'status');
  await button(page,t.segments+' · '+t.counts).waitFor();
  evidence.counter = await trigger.boundingBox();
  assert.ok(evidence.counter.width>=44 && evidence.counter.height>=44);
  evidence.geometryPending = await geometry(page);
  await page.evaluate(() => document.activeElement?.blur());
  await tabTo(page,trigger);
  evidence.focusVisible = await trigger.evaluate(el => {
   const s=getComputedStyle(el);
   return el.matches(':focus-visible') && s.outlineStyle!=='none' && parseFloat(s.outlineWidth)>0;
  });
  assert.ok(evidence.focusVisible,'Keyboard focus on the counter is invisible');
  // The combined counter must fit its heading and the header must stay on screen.
  const header = await widths(page.getByTestId('app-toolbar'));
  assert.ok(header.scroll<=header.client+1 && !header.overflow,JSON.stringify(header));
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  await focused(button(dialog,t.close));
  await id(page,'segment-2').click();
  await button(dialog,t.apply).click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await focused(trigger);
  await button(page,t.segments+' · '+t.queued).waitFor();
  assert.equal(await page.evaluate(() => window.__voiceCandidateAudit().document.body),'');
  evidence.outOfOrderCounter = t.queued;
  unhold();
  if (locale==='zh-CN') await shot('counter');

  await page.keyboard.press('Enter');
  await dialog.waitFor();
  await focused(button(dialog,t.close));
  await checkTrap(page,dialog);
  for (let seq=4;seq<17;seq++) await submit(seq,'样本 '+seq+'。');
  await submit(17,long);
  const sheet = page.getByTestId('sheet-content');
  const last = id(page,'segment-17');
  await sheet.evaluate(el => {el.scrollTop=el.scrollHeight;});
  const atBottom = await last.boundingBox();
  const viewport = await sheet.boundingBox();
  assert.ok(atBottom && viewport && atBottom.y>=viewport.y-1 && atBottom.y+atBottom.height<=viewport.y+viewport.height+1,'Last row not fully visible after scrolling');
  evidence.scroll = {viewport,last:atBottom};
  if (touch) await last.tap();
  else await last.click();
  const review = id(page,'review');
  await review.waitFor();
  const apply = button(dialog,t.apply);
  await apply.waitFor();
  evidence.detailTop = await sheet.evaluate(el => el.scrollTop);
  evidence.detailWidths = await widths(sheet);
  assert.ok(evidence.detailTop<=1,'Opening a detail retains the queue scroll offset of '+evidence.detailTop+' px');
  await focused(button(dialog,t.back));
  evidence.diff = await review.locator('span').allTextContents();
  assert.ok(evidence.diff.includes('嗯，'));
  assert.ok(evidence.detailWidths.scroll<=evidence.detailWidths.client+1 && !evidence.detailWidths.overflow,JSON.stringify(evidence.detailWidths));
  await shot('diff');
  await apply.scrollIntoViewIfNeeded();
  const box = await apply.boundingBox();
  evidence.apply = box;
  assert.ok(box.height>=44 && box.width>=44 && box.x>=viewport.x-1 && box.x+box.width<=viewport.x+viewport.width+1 && box.y>=viewport.y-1 && box.y+box.height<=viewport.y+viewport.height+1);
  await shot('apply');
  await button(dialog,t.back).click();
  await focused(last);
  await page.keyboard.press('Escape');
  await focused(trigger);
  evidence.splitter = await dragSplitter(page,context,touch);
  evidence.status='pass';
 } catch (error) {
  evidence.status='fail';
  evidence.error=error.message;
  await page.screenshot({path:join(output,key+'-failure.png')}).catch(() => {});
 } finally {
  unhold();
  await context.close();
 }
}
async function main() {
 mkdirSync(output,{recursive:true});
 const browser = await chromium.launch({channel:'chrome',headless:process.env.VOICE_HEADED!=='1'});
 const out = {capturedAt:new Date().toISOString(),browser:browser.version(),origin,cases:[]};
 const chinese = [[320,568],[360,640],[390,844],[430,932],[844,390]].flatMap(([width,height]) =>
  [100,200].map(scale => ({locale:'zh-CN',width,height,scale})));
 const cases = [...chinese,...['en-US','ja-JP'].map(locale => ({locale,width:320,height:568,scale:200}))];
 try {
  for (const item of cases) {
   const name = [item.locale,item.width+'x'+item.height,item.scale].join('-');
   if (process.env.VOICE_UI_FILTER && !new RegExp(process.env.VOICE_UI_FILTER).test(name)) continue;
   const entry = {...item,pageErrors:[]};
   out.cases.push(entry);
   await run(browser,item,entry);
   console.log(name,entry.status,entry.error || '');
  }
 } finally {
  await browser.close();
  writeFileSync(join(output,'matrix.json'),JSON.stringify(out,null,2)+'\n');
 }
 assert.ok(out.cases.length && out.cases.every(item => item.status==='pass' && item.pageErrors.length===0));
}
main().catch(error => {console.error(error);process.exitCode=1;});
