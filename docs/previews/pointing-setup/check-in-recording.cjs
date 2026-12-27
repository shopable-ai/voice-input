const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const M = require('./in-recording');
const {rows,evaluate,protectedEntry,recover,summary}=M;
const get=id=>rows.find(c=>c.id===id);
const blocked = r=>assert.deepEqual([r.writes,r.sends,r.settings,r.enable,r.auth,r.legacyPreview],[0,0,0,0,0,0]);
const modes=['buffer','signal','old'];
assert.equal(new Set(rows.map(c=>c.id)).size, rows.length);
for(const c of rows){
  const r=evaluate(c);
  assert.equal(r.kind,c.expected,c.id);
  assert.equal(r.audioUpload,Number(c.route!=='offline'),c.id);
  if(c.expected!=='正文')blocked(r);
  else assert.deepEqual([r.payload,r.target,r.writes,r.sends],[c.raw,c.lane,1,Number(c.lane!=='本地')]);
}
assert.deepEqual(evaluate(get('good')),evaluate(get('literal')));
assert.deepEqual(evaluate(get('good')),evaluate(get('lost-negative')));
assert.deepEqual(evaluate(get('good')),evaluate(get('bystander')));
assert.deepEqual(evaluate(get('lost-all')),evaluate(get('same-ordinary')));
assert.equal(evaluate(get('lost-all')).sends,1);
blocked(evaluate(get('protected')));
assert.equal(evaluate({...get('protected'),lockAt:get('protected').stop}).sends,1,'a late control must not masquerade as a confirmed setup marker');
for(const id of ['good','tap','lost-all','lost-negative','no-final']){
  const c=get(id), protectedTake={...c,armAt:c.start-1,armAttempt:c.attempt,armConfirmed:true};
  blocked(protectedEntry(protectedTake));
  assert.equal(protectedEntry(protectedTake).opens,1);
  for(const invalid of [{armAt:c.start},{armAt:c.start+1},{armConfirmed:false},{armAttempt:c.attempt+1},{route:'wss'}]){
    const denied=protectedEntry({...protectedTake,...invalid});
    blocked(denied);
    assert.equal(denied.opens,0);
    assert.equal(denied.audioUpload,0);
  }
}
assert.equal(evaluate(get('tap')).aim,'A');
assert.equal(evaluate(get('other-machine')).label,'工作电脑');
assert.equal(evaluate(get('other-machine')).aim,'A');
assert.equal(evaluate(get('other-machine')).target,undefined);
assert.equal(evaluate(get('early-misses-cross'),'signal').aim,'B');
assert.equal(evaluate(get('early-misses-cross')).aim,undefined);
for(const id of ['good','typo','lost-head']){
  const r=evaluate(get(id));
  assert.deepEqual(recover(r,'copy',true),{writes:0,sends:0,settings:0,discardTentative:true});
  assert.equal(recover(r,'save-local',true).writes,1);
  assert.equal(recover(r,'save-local',false).writes,0);
  assert.equal(recover(r,'save-local',true).sends,0);
}
assert.equal(evaluate({...get('format'),lane:'本地'}).sends,0);
for(const m of modes)console.log(m,JSON.stringify(summary(m)));
console.log('Model: '+rows.length+'/'+rows.length+' expected outcomes, including the preserved false-write counterexample.');

async function browserCheck(){
  const browser=await require('playwright').chromium.launch();
  const evidence=process.env.POINTING_PREVIEW_EVIDENCE;
  try {
    const page=await browser.newPage();
    const errors=[], external=[];
    page.on('pageerror', e=>errors.push(e.message));
    page.on('request', req=>{if(!req.url().startsWith('file:'))external.push(req.url());});
    await page.addInitScript(()=>{
      window.micCalls=0;
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{window.micCalls++;throw Error('Unexpected mic request');};
    });
    await page.goto(pathToFileURL(path.join(__dirname,'in-recording.html')).href);
    for(const width of [1200,375,320]){
      await page.setViewportSize({width,height:900});
      for(const c of rows){
        await page.selectOption('#case',c.id);
        await page.locator('#record').press('Enter');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'stop');
        await page.locator('#stop').press('Enter');
        assert.match(await page.locator('[data-mode=buffer] .candidate').innerText(),new RegExp('^'+c.expected));
        for(const m of modes){
          const expected=evaluate(c,m), result=page.locator('[data-mode='+m+']');
          assert.ok((await result.innerText()).includes('模拟落稿 '+expected.writes+'，投递 '+expected.sends+'，识别上传 '+expected.audioUpload+'，启用 '+expected.enable+'。'),c.id);
        }
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,c.id);
        if(evidence && ((c.id==='good'&&width===1200)||(c.id==='lost-all'&&width===375))){
          await page.screenshot({path:path.join(evidence,c.id+'-'+width+'.png'),fullPage:true,animations:'disabled'});
        }
      }
      await page.selectOption('#case','lost-all');
      await page.click('#record');
      await page.click('#protect');
      await page.click('#stop');
      assert.match(await page.locator('[data-mode=buffer]').innerText(),/待判.*落稿 0，投递 0/s);
      await page.click('#arm');
      assert.match(await page.locator('#phase').innerText(),/下一段只设置/);
      await page.click('#record');
      assert.equal(await page.locator('#protect').isEnabled(),false);
      await page.click('#stop');
      assert.match(await page.locator('[data-mode=buffer]').innerText(),/开录前锁定只设置.*待判.*落稿 0，投递 0/s);
      assert.match(await page.locator('[data-mode=old]').innerText(),/正文.*落稿 1，投递 1/s);
      if(evidence && width===375)await page.screenshot({path:path.join(evidence,'protected-375.png'),fullPage:true,animations:'disabled'});
      await page.click('#recover');
      assert.match(await page.locator('#recoverState').innerText(),/书房电脑/);
      await page.selectOption('#case','good');
      await page.click('#record');
      await page.click('#cancel');
      assert.match(await page.locator('[data-mode=buffer]').innerText(),/撤销.*落稿 0，投递 0/s);
      assert.equal(await page.evaluate(()=>window.micCalls),0);
      console.log(width+' px: '+rows.length+' scenarios across three paths, plus explicit setup, recovery and cancel.');
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
  } finally { await browser.close(); }
}
browserCheck().catch(e=>{console.error(e);process.exitCode=1;});
