'use strict';

const assert = require('node:assert/strict');
const {mkdirSync,writeFileSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: wait} = require('node:timers/promises');
const {chromium} = require('playwright');
const {renderAppend} = require('../../../../packages/voice-input-core/gesture');

const origin = process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8104';
const output = process.env.VOICE_BROWSER_EVIDENCE ?? join(__dirname, 'browser-results.json');
const screenshots = process.env.VOICE_REAL_SCREENSHOTS;
const button = (page, name) => page.getByRole('button', {name, exact: true});
const field = (page, name) => page.getByRole('textbox', {name, exact: true});
const id = (page, name) => page.getByTestId('trial-' + name);
const matrix = [
 '嗯，请打开设置页面。', '呃，今天我们检查麦克风。', '先先保存这份文稿。',
 '不要关闭 API，必须保留 SQLite 和 Markdown。', '很重要，很重要，重复两次。',
 '保留 12.5%、2026-12-02、500ms 与三十元。',
 '运行并保留代码：' + String.fromCharCode(96) + 'const retry = 2;' + String.fromCharCode(96),
 '路径是 /tmp/session/input.md，URL 是 https://example.test/a?q=1。',
 '呃，禁止覆盖 /tmp/a.md，保留 ٣ 个副本。',
 '嗯，' + ('请保留 API、SQLite、Markdown 和 /tmp/example.md，不要删除第 3 项。').repeat(12),
];
const shorts = Array.from({length:30}, (_,i) => {
 const tails = ['请输入下一行。','不要删除 Markdown 的第 3 段。','文本保留在 /tmp/item.md。','请确认 SQLite 草稿。','非常非常重要。'];
 const fronts = ['嗯，','呃，','先先','我我',''];
 return '样本 ' + (i+1) + '。' + fronts[Math.floor(i/6)] + tails[i%tails.length];
});
const audit = page => page.evaluate(() => window.__voiceCandidateAudit());
const round = ms => Math.round(ms*100)/100;

async function setup(page,evidence){
 page.on('pageerror', error=>evidence.pageErrors.push(error.message));
 await page.addInitScript(() => {
  window.trialEvents={warm:[],measured:[],rendered:[]};
  for(const [event,key] of [['warm','warm'],['measurement','measured'],['reviewable','rendered']]){
   window.addEventListener('voice-candidate-'+event,event=>window.trialEvents[key].push(event.detail));
  }
 });
}
async function mount(page){
 await page.goto(origin+'/?refinement-fixture=1');
 await page.waitForFunction(() => typeof window.__voiceCandidateAudit === 'function');
}
async function open(page){
 await button(page,'更多操作').click();
 await button(page,'语音段').click();
}
async function authorize(page){
 await id(page,'authorization').click();
 await page.waitForFunction(() => window.trialEvents.warm.length, null, {timeout:26000});
 await page.getByText('模型已预热',{exact:true}).waitFor();
 return (await page.evaluate(()=>window.trialEvents.warm))[0];
}
async function submit(page,text){
 const sequence=(await audit(page)).document.next_seq;
 await id(page,'fixture-text').fill(text);
 await id(page,'fixture-submit').click();
 await id(page,'segment-'+sequence).waitFor();
 return sequence;
}
async function result(page,sequence){
 await page.waitForFunction(seq => window.trialEvents.measured.some(item=>item.sequence===seq), sequence, {timeout:10000});
 const measured=await page.evaluate(seq => window.trialEvents.measured.find(item=>item.sequence===seq), sequence);
 const row=(await audit(page)).rows.find(item=>item.sequence===sequence);
 let rendered=null;
 if(row?.snapshot.review){
  await page.waitForFunction(segment => window.trialEvents.rendered.some(item=>item.id===segment), measured.id);
  rendered=await page.evaluate(segment => window.trialEvents.rendered.find(item=>item.id===segment), measured.id);
 }
 return {...measured,endToEndMs:round((rendered?.renderedAt??measured.readyAt)-measured.confirmedAt)};
}
async function select(page,sequence,choice){
 await id(page,'segment-'+sequence).click();
 await id(page,'choice-'+choice).click();
 await button(page,'返回语音段').click();
}
function reconcile(data,expected){
 assert.equal(data.rows.length,expected.size);
 assert.equal(new Set(data.rows.map(row=>row.id)).size,expected.size);
 let body='';
 for(const {sequence,snapshot:s,status} of data.rows){
  assert.equal(status,'COMMITTED');
  assert.equal(s.rawText,expected.get(sequence));
  assert.equal(s.final.rawText,s.rawText);
  assert.equal(s.final.sequence,sequence);
  assert.equal(s.final.renderedText,renderAppend(body,s.final.formatIntent,s.final.finalText));
  body+=s.final.renderedText;
 }
 assert.equal(data.document.body,body);
}
function stat(values){
 if(!values.length)return null;
 const ordered=[...values].sort((a,b)=>a-b);
 return {n:values.length,p50:round(ordered[Math.ceil(ordered.length*.50)-1]),p95:round(ordered[Math.ceil(ordered.length*.95)-1])};
}
async function real(browser,evidence){
 const page=await browser.newPage({locale:'zh-CN',viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,permissions:['clipboard-read','clipboard-write']});
 await setup(page,evidence);
 const attempts=[];
 page.on('request',req=>{if(req.url().endsWith('/__voice_refinement/choose'))attempts.push(req.postDataJSON())});
 await mount(page);await open(page);
 assert.equal(attempts.length,0);
 evidence.warm=await authorize(page);

 const expected=new Map();
 for(const text of matrix){
  const seq=await submit(page,text);
  expected.set(seq,text);
  const measurement=await result(page,seq);
  const row=(await audit(page)).rows.find(item=>item.sequence===seq);
  assert.equal(row.snapshot.rawText,text);
  const suggested=row.snapshot.review?.review.suggestionText;
  if(suggested){
   const change=row.snapshot.review.review.aiChanges[0];
   assert.ok(['嗯，','呃，','先先'].includes(change.from));
   assert.equal(suggested,text.slice(0,change.start)+change.to+text.slice(change.end));
   evidence.adopted.push({seq,before:text,after:suggested});
  }
  await id(page,'segment-'+seq).click();
  const review=id(page,'review');
  assert.ok((await review.innerText()).includes(text),'Original visible in the review');
  if(suggested){
   assert.ok((await review.innerText()).includes(suggested),'Actual suggestion visible in the review');
   assert.ok((await review.locator('span').allTextContents()).includes(row.snapshot.review.review.aiChanges[0].from),'Removed text visible in the diff');
  }
  const capture=screenshots&&suggested&&evidence.adopted.length===1;
  if(capture)await page.screenshot({path:join(screenshots,'390x844-real-diff.png')});
  await id(page,suggested?'choice-suggestion':'choice-raw').click();
  const saved=(await audit(page)).rows.at(-1).snapshot.final;
  assert.equal(saved.finalText,suggested??text);
  assert.ok((await review.innerText()).includes(saved.renderedText.trim()));
  if(capture)await page.screenshot({path:join(screenshots,'390x844-real-adopted.png')});
  await button(page,'返回语音段').click();
  evidence.matrix.push({...measurement,length:text.length,choice:suggested?'suggestion':'raw'});
 }
 const matrixDraft=await audit(page);
 reconcile(matrixDraft,expected);
 await button(page,'关闭').click();
 await button(page,'复制全文').click();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),matrixDraft.document.body);
 await open(page);
 evidence.visibleReviewAndMarkdownCopy=true;
 evidence.kept=evidence.matrix.filter(row=>row.outcome==='model-kept').length;

 for(const text of shorts){
  assert.ok(text.length<=120);
  const seq=await submit(page,text);
  expected.set(seq,text);
  evidence.hot.push({...await result(page,seq),length:text.length});
  await select(page,seq,'raw');
 }
 reconcile(await audit(page),expected);
 const successes=evidence.hot.filter(row=>['model-kept','suggestion-ready'].includes(row.outcome)&&!row.error&&row.timing);
 evidence.statistics={
  within5s:successes.filter(row=>row.endToEndMs<=5000).length,
  pageEndToEndMs:stat(successes.map(row=>row.endToEndMs)),
  ollamaReportedMs:stat(successes.map(row=>row.timing.modelMs)),
  mac96UpstreamRoundTripMs:stat(successes.map(row=>row.timing.upstreamMs)),
 };
 assert.equal(attempts.length,matrix.length+shorts.length);
 for(const seq of [4,5,6,7,8])assert.equal(attempts[seq-1].candidates.length,0);
 assert.equal(evidence.pageErrors.length,0);
 assert.ok(evidence.adopted.length>=2,'At least two real model edits must be manually used');
 assert.ok(evidence.kept>0,'Explicit keeps must be counted separately');
 assert.ok(evidence.statistics.within5s>=29);
 assert.ok(evidence.statistics.pageEndToEndMs.p50<=2000);
 assert.ok(evidence.statistics.pageEndToEndMs.p95<=4000);

 const last=evidence.adopted[0], seq=await submit(page,last.before);
 assert.equal((await result(page,seq)).outcome,'suggestion-ready');
 await select(page,seq,'suggestion');
 await id(page,'segment-'+seq).click();
 await id(page,'restore-original').click();
 const restored=await audit(page);
 assert.equal(restored.rows.at(-1).snapshot.final.finalText,last.after);
 assert.ok(restored.document.body.endsWith(last.before));
 evidence.restoreOriginal=true;
 // A manual draft edit invalidates the most recent segment's insertion anchor.
 await button(page,'返回语音段').click();
 const invalid=await submit(page,last.before);
 assert.equal((await result(page,invalid)).outcome,'suggestion-ready');
 await select(page,invalid,'suggestion');
 await button(page,'关闭').click();
 await button(page,'编辑文稿').click();
 await field(page,'Markdown 源文').fill('手动编辑后的文稿');
 await button(page,'保存文稿').click();
 await open(page);
 await id(page,'segment-'+invalid).click();
 assert.equal(await id(page,'restore-original').count(),0);
 await button(page,'复制原文').click();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),last.before);
 assert.equal((await audit(page)).document.body,'手动编辑后的文稿');
 evidence.invalidAnchorOriginalCopy=true;
 await page.close();
}

async function faults(browser,evidence){
 const context=await browser.newContext({locale:'zh-CN',viewport:{width:390,height:844}});
 const page=await context.newPage();
 await setup(page,evidence);
 const requests=new Map(), holds=new Map();
 const reply={choice:1,modelMs:1,loadMs:0,upstreamMs:1};
 await page.route('**/__voice_refinement/warm',route=>route.fulfill({json:{modelMs:1,loadMs:0,upstreamMs:1}}));
 const controlledReply=async route=>{
  const {text}=route.request().postDataJSON();
  requests.set(text,(requests.get(text)??0)+1);
  try{
   if(/甲|丙|丁/u.test(text))await new Promise(resolve=>holds.set(text,resolve));
   if(text.includes('坏 JSON'))await route.fulfill({status:200,contentType:'application/json',body:'{'});
   else if(text.includes('重复回包'))await route.fulfill({json:[reply,reply]});
   else await route.fulfill({json:reply});
  }catch{/* Cancelled fetch can disconnect the intercepted request. */}
 };
 const modelRoute='**/__voice_refinement/choose';
 await page.route(modelRoute,controlledReply);
 const expected=new Map();
 const add=async text=>{const seq=await submit(page,text);expected.set(seq,text);return seq};
 await mount(page);await open(page);await authorize(page);
 const first='嗯，甲等候。',second='嗯，乙先返回。',third='嗯，丙超时。';
 const firstSeq=await add(first),secondSeq=await add(second),thirdSeq=await add(third);
 assert.equal((await result(page,secondSeq)).outcome,'suggestion-ready');
 await select(page,secondSeq,'suggestion');
 assert.match(await id(page,'segment-state-'+secondSeq).innerText(),/等待前段写入/);
 assert.equal((await audit(page)).document.body,'');
 holds.get(first)();
 assert.equal((await result(page,firstSeq)).outcome,'suggestion-ready');
 await select(page,firstSeq,'raw');
 assert.equal((await audit(page)).rows[1].status,'COMMITTED');
 evidence.faults.outOfOrder=true;
 const timeout=await result(page,thirdSeq);
 assert.equal(timeout.error,'timeout');
 assert.ok(timeout.endToEndMs<=5300);
 await select(page,thirdSeq,'raw');
 const beforeLate=(await audit(page)).document.body;
 holds.get(third)();await wait(100);
 assert.equal((await audit(page)).document.body,beforeLate);
 evidence.faults.timeoutAndLate=timeout;

 const cancelled='嗯，丁取消本段修复。';
 const fourth=await add(cancelled);
 await id(page,'segment-'+fourth).click();await id(page,'cancel-refinement').click();
 assert.equal((await result(page,fourth)).error,'cancelled');
 await id(page,'choice-raw').click();await button(page,'返回语音段').click();
 holds.get(cancelled)?.();
 evidence.faults.cancelled=true;
 for(const [text,error,key] of [['嗯，坏 JSON。','response-json','invalidJson'],['嗯，重复回包。','response-schema','duplicateReply']]){
  const seq=await add(text);assert.equal((await result(page,seq)).error,error);await select(page,seq,'raw');evidence.faults[key]=true;
 }
 await page.unroute(modelRoute,controlledReply);
 await context.setOffline(true);
 const offline=await add('嗯，断线。');
 assert.ok((await result(page,offline)).error);
 await select(page,offline,'raw');
 await context.setOffline(false);
 await page.route(modelRoute,controlledReply);
 const online=await add('嗯，已重连。');
 assert.equal((await result(page,online)).outcome,'suggestion-ready');
 await select(page,online,'raw');
 evidence.faults.offlineReconnect=true;

 const refreshText='嗯，甲刷新时仍在处理。',refreshSeq=await add(refreshText);
 await mount(page);holds.get(refreshText)?.();
 await open(page);
 assert.equal(await id(page,'authorization').innerText(),'授权本次网页试用');
 assert.equal((await audit(page)).rows.find(row=>row.sequence===refreshSeq).snapshot.rawText,refreshText);
 await select(page,refreshSeq,'raw');
 await mount(page);
 reconcile(await audit(page),expected);
 assert.ok([...requests.values()].every(count=>count===1));
 assert.equal(evidence.pageErrors.length,0);
 evidence.faults.reloadAndRawRecovery=true;
 evidence.faults.reconciledSegments=expected.size;

 await button(page,'更多操作').click();await button(page,'设置').click();
 await button(page,'语音纠错与处理').click();await button(page,'新增词条').click();
 await field(page,'误识别别名（每行一个）').fill('迈克风');
 await field(page,'标准写法').fill('麦克风');
 await field(page,'语境关键词（每行一个）').fill('检查');
 await button(page,'确认词条').click();await button(page,'保存配置草稿').click();
 await button(page,'关闭').click();await open(page);await authorize(page);
 const dictionary='请检查迈克风，坏 JSON。', dictionarySeq=await add(dictionary);
 assert.equal((await result(page,dictionarySeq)).error,'response-json');
 await id(page,'segment-'+dictionarySeq).click();
 const dictionaryReview=await id(page,'review').innerText();
 assert.ok(dictionaryReview.includes(dictionary)&&dictionaryReview.includes('请检查麦克风，坏 JSON。')&&dictionaryReview.includes('迈克风 → 麦克风'));
 await id(page,'choice-local').click();
 await button(page,'返回语音段').click();
 const dictionaryRow=(await audit(page)).rows.at(-1);
 assert.equal(dictionaryRow.snapshot.rawText,dictionary);
 assert.equal(dictionaryRow.snapshot.final.finalText,'请检查麦克风，坏 JSON。');
 reconcile(await audit(page),expected);
 evidence.faults.dictionaryFallback=true;
 evidence.faults.reconciledSegments=expected.size;
 await context.close();
}

(async()=>{
 const evidence={date:new Date().toISOString(),origin,matrix:[],hot:[],adopted:[],faults:{},pageErrors:[]};
 const browser=await chromium.launch(process.env.VOICE_BROWSER_EXECUTABLE?{executablePath:process.env.VOICE_BROWSER_EXECUTABLE}:{});
 try{
  evidence.browser=browser.version();
  if(screenshots)mkdirSync(screenshots,{recursive:true});
  if(process.env.VOICE_FAULTS_ONLY!=='1')await real(browser,evidence);
  if(process.env.VOICE_REAL_ONLY!=='1')await faults(browser,evidence);
 }catch(error){evidence.error=error.stack;process.exitCode=1;console.error(error)}
 finally{await browser.close();writeFileSync(output,JSON.stringify(evidence,null,2)+String.fromCharCode(10))}
})();
