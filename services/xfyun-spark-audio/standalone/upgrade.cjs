'use strict';
// Two real bundles on a single, isolated origin. Only a synthetic binding and
// recoverable recording metadata come from fixtures. No real app data.
const {chromium}=require('playwright');
const {resolve,join}=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {installFocusedReceiver,installBrowserFields,sha256}=require(resolve(__dirname,'../../../apps/voice-input-mobile/tests/fixtures/focused-web-receiver.cjs'));
const origin='http://127.0.0.1:19172',previous='http://127.0.0.1:19174';
const out=process.argv[2];fs.mkdirSync(out);
const endpoint='wss://demo.example.test/v1';
const text='原有文稿 🟣';
const report={bundles:[],shots:[],errors:[]};
const save=()=>fs.writeFileSync(join(out,'results.json'),JSON.stringify(report,null,2)+'\n');
function read(seed){
 const mod=[...globalThis.__r.getModules().values()].find(m=>m.verboseName==='src/storage.ts');
 const store=new mod.publicModule.exports.Store();
 try {
  const settings=store.settings();
  if(seed){
   const recordings=store.androidRecordings;
   recordings.reserve(store.document(),'synthetic-failure','synthetic-binding','synthetic-attempt',true);
   recordings.seal('synthetic-failure',{bytes:1600,hash:'a'.repeat(64),complete:true},'plain','failed','disconnected');
  }
  const dictionary=JSON.parse(store.refinementDraft()||'null');
  return {document:store.document(),settings,terms:dictionary?.profile.terms,recordings:store.androidRecordings.rows(store.document())};
 } finally {store.close()}
}
(async()=>{
 const b=await chromium.launch({executablePath:'/Applications/ego lite.app/Contents/MacOS/ego lite'});
 let old=true,page;
 try{
  const c=await b.newContext({locale:'zh-CN',hasTouch:true,viewport:{width:390,height:844},permissions:['microphone']});
  await c.addInitScript(()=>{window.micCalls=0;navigator.mediaDevices.getUserMedia=async()=>{window.micCalls++;throw Error('unexpected microphone')}});
  await c.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin){report.errors.push('external request');return route.abort()}
   if(u.pathname==='/index.ts.bundle'&&old){
    const response=await route.fetch({url:previous+u.pathname+u.search,timeout:120000});
    return route.fulfill({response});
   }
   if(u.pathname.startsWith('/__voice_'))return route.fulfill({status:404});
   return route.continue();
  });
  await c.routeWebSocket(/^wss?:\/\/(?!127\.0\.0\.1:1917[2345]\/)/,ws=>{report.errors.push('external socket');return ws.close()});
  const receiver=await installFocusedReceiver(c,origin,[],report.errors);
  receiver.binding.deviceName='合成电脑';
  const fields=await c.newPage();await installBrowserFields(fields,receiver);
  const original=await receiver.fields.read();
  page=await c.newPage();page.setDefaultTimeout(20000);
  const btn=name=>page.getByRole('button',{name,exact:true});
  const click=name=>btn(name).click();
  const label=name=>page.getByLabel(name,{exact:true});
  async function load(){
   const bundle=page.waitForResponse(r=>new URL(r.url()).pathname==='/index.ts.bundle',{timeout:120000});
   await page.goto(origin,{timeout:120000});report.bundles.push(sha256(await(await bundle).body()));
   await page.getByText('输入到 合成电脑',{exact:true}).waitFor();
  }
  async function snap(name){
   await page.waitForTimeout(300);
   const current=await receiver.fields.read();assert.deepEqual(current,original);
   const step={name,...await page.evaluate(read,false),mic:await page.evaluate(()=>window.micCalls),fields:current,posts:receiver.posts.length,captures:receiver.captureCount};
   await page.screenshot({path:join(out,name+'.png')});report.shots.push(step);save();
   assert.equal(await page.getByTestId('offline-setup').count(),0);
   assert.equal(step.posts+step.mic+step.captures,0);console.log(name,step.settings.authorized,step.document.body);return step;
  }
  await load();await click('编辑文稿');await page.getByTestId('draft-content').fill(text);await click('保存文稿');
  await click('打开设置');await click('更改地址');await label('识别服务地址').fill(endpoint);await click('应用地址');
  const toggle=page.getByRole('switch',{name:'授权此识别服务',exact:true});assert.equal(await toggle.isChecked(),false);await toggle.click();
  await click('文字整理');await label('快速方案').selectOption('dictionary');await click('个人词库');await click('新增词条');
  await label('误识别别名（每行一个）').fill('马克当');await label('标准写法').fill('Markdown');await label('语境关键词（每行一个）').fill('文档');
  await click('确认词条');await click('保存整理设置');await page.getByText('已保存整理设置。',{exact:true}).waitFor();await click('关闭');
  await page.evaluate(read,true);await load();const before=await snap('01-before');
  assert.equal(before.settings.authorized,true);assert.equal(before.document.body,text);assert.ok(JSON.stringify(before.terms).includes('Markdown'));
  assert.equal(before.recordings[0].state,'failed');
  old=false;await load();const after=await snap('02-after');assert.notEqual(report.bundles[1],report.bundles[2]);
  assert.deepEqual({...before,name:after.name},after);
  await click('打开设置');assert.equal(await toggle.isChecked(),true);await snap('03-consent');
  await toggle.click();await click('关闭');await load();const revoked=await snap('04-revoked');assert.equal(revoked.settings.authorized,false);
  await page.getByTestId('voice-pane').press('Enter');await page.getByText(/未开始录音.*识别服务未授权/).waitFor();await snap('05-blocked');
  await click('打开设置');await toggle.click();await click('更改地址');await label('识别服务地址').fill('wss://other.example.test/v2');await click('应用地址');
  assert.equal(await toggle.isChecked(),false);await snap('06-new-endpoint');await click('关闭');
  await click('展开右侧设备');await page.getByTestId('device-rail-motion-local').click();await page.getByText('本地写入',{exact:true}).waitFor();
  await page.reload();await page.getByText('本地写入',{exact:true}).waitFor();const local=await snap('07-old-pair-local');
  assert.equal(local.settings.localInputPairingEpoch,receiver.binding.pairingEpoch);assert.deepEqual(local.recordings,before.recordings);
  assert.deepEqual(local.document,before.document);assert.deepEqual(local.terms,before.terms);assert.deepEqual(report.errors,[]);report.passed=true;
 } catch(e){if(page){await page.screenshot({path:join(out,'failure.png')}); console.log((await page.locator('body').innerText()).slice(-480))}throw e}
 finally{save();await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
