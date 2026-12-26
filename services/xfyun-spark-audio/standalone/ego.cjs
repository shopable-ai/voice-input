'use strict';
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const origin='http://127.0.0.1:19172';
const out=process.argv[2];
fs.mkdirSync(out);
const executablePath='/Applications/ego lite.app/Contents/MacOS/ego lite';
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ego-offline-'));
const sample=fs.readFileSync(path.resolve(__dirname,'../../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/samples/S3.wav'));
const expected='请让李明记录会议纪要';
const report={node:process.version,playwright:require('playwright/package.json').version,origin,sample:'S3',sha256:hash(sample),expected,build:[],steps:[],blocked:[],posts:[],assets:[],errors:[]};
const save=()=>fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');
let context,page,failLoad=false;
const id=name=>page.getByTestId(name);
const caption=()=>id('voice-transcript-caption').innerText();
const draft=()=>id('draft-content').innerText();
const wait=async text=>{await id('voice-transcript-caption').filter({hasText:text}).waitFor({timeout:65000})};
async function shot(name){
 await page.waitForTimeout(200);
 const step={name,caption:await caption(),draft:await draft(),toolbar:await id('app-toolbar').innerText(),
  ...await page.evaluate(async()=>({permission:(await navigator.permissions.query({name:'microphone'})).state,mic:window.qa.calls,live:window.qa.live,decode:window.qa.decode,offline:!navigator.onLine}))};
 report.steps.push(step);save();console.log(step);
 await page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});
 assert.equal(report.blocked.length,0);
 assert.ok(report.posts.every(x=>x==='/voice-input/receiver/binding'));
 return step;
}
// Substitute only microphone input and the OS decision. Real AudioWorklet,
// real decoder, production SQLite and unpaired receiver bridge stay enabled.
function input(sample){
 const qa=window.qa={calls:0,live:0,decode:0,deny:false,silence:false,finished:false};
 navigator.mediaDevices.getUserMedia=async()=>{
  qa.calls++;
  if(qa.deny)throw new DOMException('Denied','NotAllowedError');
  const audio=new AudioContext(),dst=audio.createMediaStreamDestination();
  const track=dst.stream.getAudioTracks()[0];
  const stop=track.stop.bind(track);qa.live++;
  track.stop=()=>{if(track.readyState==='live')qa.live--;stop();void audio.close()};
  const src=audio.createBufferSource();
  src.buffer=await audio.decodeAudioData(Uint8Array.from(atob(sample),c=>c.charCodeAt(0)).buffer);
  if(!qa.silence)src.connect(dst);
  qa.finished=false;src.onended=()=>{qa.finished=true};await audio.resume();src.start(audio.currentTime+0.45);
  return dst.stream;
 };
 const post=Worker.prototype.postMessage;
 Worker.prototype.postMessage=function(message,...rest){
  if(message?.action==='audioChunk')qa.decode++;
  if(qa.drop&&message?.action==='retrieveFinalResult')return;
  return post.call(this,message,...rest);
 };
}
async function start(){
 context=await chromium.launchPersistentContext(profile,{executablePath,headless:true,locale:'zh-CN',hasTouch:true,viewport:{width:390,height:844},serviceWorkers:'block',args:['--use-fake-device-for-media-stream']});
 report.browser=context.browser().version();
 await context.route('**/*',route=>{
  const r=route.request(),u=new URL(r.url());
  if(u.origin!==origin){report.blocked.push('external');return route.abort()}
  if(r.method()==='POST'){
   report.posts.push(u.pathname);
   if(u.pathname!=='/voice-input/receiver/binding')return route.abort();
  }
  if(u.pathname==='/vosk-0.0.8.js'||u.pathname==='/mandarin-0.22.tar.gz'){
   report.assets.push({path:u.pathname,denied:failLoad});if(failLoad)return route.abort();
  }
  return route.continue();
 });
 await context.routeWebSocket(/^wss?:\/\/(?!127\.0\.0\.1:1917[23]\/)/,ws=>{report.blocked.push('socket');return ws.close()});
 await context.addInitScript(input,sample.toString('base64'));
 page=context.pages()[0];page.setDefaultTimeout(18000);
 page.on('pageerror',e=>{console.log('error',e.message.slice(0,140));report.errors.push(e.name)});
 const bundle=page.waitForResponse(r=>new URL(r.url()).pathname==='/index.ts.bundle',{timeout:150000});
 await page.goto(origin,{timeout:150000});report.build.push(hash(await(await bundle).body()));
 await id('draft-content').waitFor({timeout:60000});
}
async function hold(cancel=false){
 const box=await id('voice-pane').boundingBox();
 const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
 const cdp=await context.newCDPSession(page);
 const touch=(type,dy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:dy===undefined?[]:[{x,y:y+dy}]});
 await page.evaluate(()=>window.qa.finished=false);
 await touch('touchStart',0);await wait('录音中');
 if(cancel){await touch('touchMove',-145);await page.waitForTimeout(120)}
 else await page.waitForFunction(()=>window.qa.finished);
 return async()=>{await touch('touchEnd');await cdp.detach()};
}
async function run(){
 await start();await id('offline-setup').waitFor();
 const initial=await shot('01-fresh');assert.equal(initial.mic,0);assert.notEqual(initial.permission,'granted');
 if(process.argv.includes('--first-use')){
  // Grant only once the app asks the simulated OS for microphone access.
  await id('offline-setup').tap();
  await page.waitForFunction(()=>window.qa.calls===1);
  await context.grantPermissions(['microphone'],{origin});
  await wait('松手后离线识别');
  const ready=await shot('02-ready');assert.equal(ready.mic,1);assert.equal(ready.live,0);
  await context.setOffline(true);
  const end=await hold();await shot('03-recording');await end();await wait(expected);
  const done=await shot('04-result');assert.equal(done.draft,expected);assert.equal(done.decode,1);assert.equal(done.live,0);
  await context.setOffline(false);
  await page.getByRole('button',{name:'打开设置',exact:true}).tap();
  await page.getByText('录音在设备上处理，无需服务地址。',{exact:true}).waitFor();
  assert.equal(await page.getByRole('switch',{name:'授权此识别服务'}).count(),0);
  await shot('05-settings');assert.deepEqual(report.errors,[]);report.passed=true;return;
 }
 await page.evaluate(()=>window.qa.deny=true);
 await id('offline-setup').tap();await wait('系统设置');
 const denied=await shot('02-denied');assert.equal(denied.live,0);assert.equal(denied.decode,0);
 await page.evaluate(()=>window.qa.deny=false);await context.grantPermissions(['microphone'],{origin});
 await id('offline-setup').tap();await wait('松手后离线识别');
 const ready=await shot('03-ready');assert.equal(ready.live,0);assert.equal(ready.decode,0);
 const end=await hold();const live=await shot('04-recording');assert.equal(live.draft,initial.draft);assert.equal(live.live,1);
 const t=Date.now();await end();await wait(expected);report.afterStopMs=Date.now()-t;
 const done=await shot('05-saved');assert.equal(done.draft,expected);assert.equal(done.decode,1);assert.equal(done.live,0);
 await context.close();context=null;
 await start();await context.grantPermissions(['microphone'],{origin});await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await wait('松手后离线识别');const cold=await shot('06-cold');assert.equal(cold.draft,expected);assert.equal(cold.mic,0);
 const cancel=await hold(true);await cancel();await wait('已取消');assert.equal((await shot('07-cancel')).draft,expected);
 await page.evaluate(()=>window.qa.silence=true);await (await hold())();await wait('未识别到内容');assert.equal((await shot('08-silence')).draft,expected);
 await page.evaluate(()=>{window.qa.silence=false;window.qa.drop=true});await (await hold())();await wait('识别超时');assert.equal((await shot('09-timeout')).draft,expected);
 await page.evaluate(()=>window.qa.drop=false);await context.setOffline(true);
 await id('voice-pane').press('Enter');await wait('录音中');await page.waitForFunction(()=>window.qa.finished);
 await id('hands-free').tap();await wait(expected);
 const offline=await shot('10-airplane');assert.equal(offline.offline,true);assert.equal(offline.draft,expected+' '+expected);assert.equal(offline.decode,2);
 await context.setOffline(false);await context.clearPermissions();await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await id('offline-setup').waitFor();const revoked=await shot('11-revoked');assert.equal(revoked.live,0);assert.equal(revoked.draft,offline.draft);
 await context.close();context=null;
 failLoad=true;await start();await wait('离线模型不可用');const bad=await shot('12-no-model');assert.equal(bad.mic,0);assert.equal(bad.draft,offline.draft);
 failLoad=false;await context.grantPermissions(['microphone'],{origin});await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await id('offline-setup').tap();await wait('松手后离线识别');const recovered=await shot('13-retry');assert.equal(recovered.decode,0);assert.equal(recovered.draft,offline.draft);
 assert.equal(new Set(report.build).size,1);assert.deepEqual(report.errors,[]);report.passed=true;
}
run().catch(async e=>{console.error(e);process.exitCode=1;if(page&&!page.isClosed())await shot('failure').catch(()=>{})}).finally(async()=>{
 save();await context?.close();fs.rmSync(profile,{recursive:true,force:true});
});
