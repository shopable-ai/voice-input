'use strict';
// This local verification always uses a fake microphone and a temporary browser profile.
(async function test(){
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 const assert=require('node:assert/strict');
 const {pathToFileURL}=require('node:url');
 const {resolve}=require('node:path');
 const {createHash}=require('node:crypto');
 const {readFileSync}=require('node:fs');
 const file=resolve(__dirname,'../index.html'), url=pathToFileURL(file).href;
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN, args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']});
 try {
   console.log('Chromium',browser.version(),createHash('sha256').update(readFileSync(file)).digest('hex').slice(0,12));
   for(const [width,height] of [[1220,850],[390,844],[320,568]]){
     const page=await browser.newPage({viewport:{width,height},offline:true});
     page.setDefaultTimeout(5500);
     const errors=[];
     page.on('pageerror',e=>errors.push(e.message));
     page.on('request',r=>{if(!/^(file|blob):/.test(r.url()))errors.push(r.url())});
     await page.addInitScript(()=>{
       window.streams=[];window.revokes=[];window.requests=0;
       document.addEventListener('securitypolicyviolation',e=>{throw Error(e.effectiveDirective)});
       const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices), revoke=URL.revokeObjectURL;
       URL.revokeObjectURL=u=>{window.revokes.push(u);revoke(u)};
       navigator.mediaDevices.getUserMedia=async opts=>{
         window.requests++;
         if(window.deny)throw Error('no permission');
         const stream=await get(opts);window.streams.push(stream);
         if(window.delayPermission)await new Promise(r=>window.release=r);
         return stream;
       };
     });
     const loc=s=>page.locator(s), btn=id=>loc(`[data-action="${id}"]`), hit=id=>btn(id).click();
     const content=()=>loc('body').innerText();
     const shot=async name=>{
       assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow');
       if(name&&process.env.WRITE_PREVIEW_SCREENSHOTS==='1')await page.screenshot({path:resolve(__dirname,name+'.png'),fullPage:true});
     };
     const done=()=>page.waitForFunction(()=>window.streams.every(s=>!s.active));
     const play=async num=>{
       await loc('audio').nth(num).evaluate(a=>{a.muted=true;return a.play()});
       await page.waitForFunction(i=>document.querySelectorAll('audio')[i].ended,num);
     };
     await page.goto(url);
     await shot(width!==320?'task-'+width:null);
     await hit('assign');await shot(width===320?'claim-320':null);await hit('accept');
     await hit('hide');assert.ok(await loc('#story').isHidden());await hit('hide');
     assert.ok(await btn('submit').isDisabled());
     await loc('summary').click();await loc('[name=text]').first().check();await hit('submit');
     assert.doesNotMatch(await content(),/雨把窗边的书打湿了/);
     assert.ok(await btn('return').isDisabled());
     await loc('[aria-labelledby=m0]').getByText('已表达',{exact:true}).click();await loc('[aria-labelledby=m1]').getByText('未表达',{exact:true}).click();
     assert.match(await content(),/1 \/ 2 项/);await shot(width===1220?'judge-text':null);
     await hit('return');assert.match(await content(),/搬书 · 已表达/);assert.match(await content(),/贴箭头 · 未表达/);assert.match(await content(),/为什么还要贴箭头/);await shot(width===390?'feedback':null);
     await hit('family');assert.doesNotMatch(await content(),/说法甲|雨从窗户|第 1 遍|1 \/ 2 项/);await shot(width===390?'family':null);await hit('close');
     await hit('revise');await hit('judge:0:2');await hit('return');
     assert.match(await content(),/待复核/);assert.doesNotMatch(await content(),/\/ 2 项/);await shot(width===320?'incomplete':null);
     await hit('again');assert.ok(await loc('#story').isHidden());assert.ok(await btn('submit').isDisabled());
     await loc('summary').click();await loc('[name=text]').last().check();await hit('submit');
     assert.ok(await btn('return').isDisabled());await loc('[aria-labelledby=m0]').getByText('未表达',{exact:true}).click();await loc('[aria-labelledby=m1]').getByText('未表达',{exact:true}).click();assert.match(await content(),/0 \/ 2 项/);await loc('[aria-labelledby=m0]').getByText('已表达',{exact:true}).click();await loc('[aria-labelledby=m1]').getByText('已表达',{exact:true}).click();await hit('return');
     assert.match(await content(),/2 \/ 2 项/);await hit('revise');await hit('withdraw');assert.equal(await loc('audio').count(),0);
     assert.equal(await page.evaluate(()=>window.requests),0);
     await loc('#clear').click();await loc('[name=task]').last().check();await hit('assign');await hit('accept');
     assert.match(await content(),/提一个建议/);
     await page.evaluate(()=>window.deny=true);await hit('mic');await loc('#warning').waitFor({state:'visible'});
     await shot(width===320?'denied':null);await page.evaluate(()=>window.deny=false);
     await page.evaluate(()=>window.delayPermission=true);await hit('mic');await page.waitForFunction(()=>window.release);await hit('cancel');
     await page.evaluate(()=>{window.delayPermission=false;window.release()});await done();
     await hit('mic');await btn('stop').waitFor();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden});await done();
     assert.equal(await loc('audio').count(),0);
     for(let i=0;i<2;i++){
       await hit('mic');await btn('stop').waitFor();await page.waitForTimeout(1450+i*800);
       await hit('stop');await loc('audio').nth(i).waitFor();await done();await play(i);
     }
     const sources=await loc('audio').evaluateAll(list=>list.map(a=>a.src));assert.notEqual(sources[0],sources[1]);
     await hit('use:2');await shot(width===390?'two-takes':null);await hit('submit');
     assert.equal(await loc('audio').count(),1);assert.equal(await loc('audio').getAttribute('src'),sources[1]);assert.doesNotMatch(await content(),/第 1 遍/);
     await play(0);await loc('[aria-labelledby=m0]').getByText('已表达',{exact:true}).click();await loc('[aria-labelledby=m1]').getByText('未表达',{exact:true}).click();
     assert.match(await content(),/支持你选这个位置/);await shot(width===1220?'judge-recording':null);
     await hit('return');await hit('family');assert.equal(await loc('audio').count(),0);await hit('close');
     await hit('again');await hit('delete:1');assert.equal(await loc('audio').count(),1);await loc('#clear').click();
     assert.equal(await loc('audio').count(),0);assert.deepEqual(await page.evaluate(()=>window.revokes),sources);
     assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);await done();
     assert.deepEqual(errors,[]);console.log(width,'two tasks, text, refusal, late grant, interruption, two recordings, replay, review, reattempt, cleanup OK');
     await page.close();
   }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
