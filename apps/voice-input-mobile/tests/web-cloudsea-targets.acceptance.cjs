// No production bridge, receiver or audio. Only the existing two-lane loopback fixture.
const {buildPointingApp,openPointingApp}=require('./fixtures/web-pointing-entry.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const out=process.env.CLOUD_PROOF||fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cloud-targets-'));
fs.mkdirSync(out,{recursive:true});
const results=[];
async function run(browser,app,paired,width,full){
  const fixture=await openPointingApp(browser,app,{paired,viewport:{width,height:width===320?640:844}});
  const {page}=fixture,tag=paired.length+'-'+width+'-'+(full?'full':'split');
  const snap=name=>page.screenshot({path:path.join(out,tag+'-'+name+'.png')});
  const phone=page.getByTestId('cloud-local'),pc=page.getByTestId('cloud-computer');
  const sheet=page.getByRole('dialog',{name:'电脑连接',exact:true});
  const waitSelected=async(local,name='')=>{
    await page.waitForFunction(({local,name})=>{
      const id=k=>document.querySelector('[data-testid="cloud-'+k+'"]');
      return id('local')?.getAttribute('aria-pressed')===String(local)&&
       id('computer')?.getAttribute('aria-pressed')===String(!local)&&
       id('computer')?.getAttribute('aria-label')?.includes(name)&&id('computer')?.getAttribute('aria-busy')!=='true';
    },{local,name},{timeout:5000});
  };
  const close=async()=>{await sheet.getByRole('button',{name:'关闭',exact:true}).click();await sheet.waitFor({state:'detached'})};
  const local=async()=>{
    await phone.click();await waitSelected(true);
    if(full&&!(await page.getByTestId('cloud-layout').count())){
      await page.getByTestId('cloud-more').click();
      await page.getByRole('button',{name:'全屏语音',exact:true}).click();
    }
  };
  const checks=async value=>page.evaluate(v=>{pointingEntry.checks=v},value);
  const record=async state=>{
    const audit=await fixture.audit();
    assert.equal(audit.microphone,0);assert.deepEqual(fixture.timeline,[]);assert.ok(!audit.command.includes("start"));
    results.push({tag,state,phone:await phone.getAttribute('aria-pressed'),pc:await pc.getAttribute('aria-pressed'),
     name:await pc.getAttribute('aria-label'),expanded:await pc.getAttribute('aria-expanded'),checks:audit.bridge.map(r=>r.action+' '+(r.deviceName||''))});
    console.log('PASS',tag,state);
    fs.writeFileSync(path.join(out,'targets.json'),JSON.stringify(results,null,2));
  };
  try{
    await local();await record('phone');
    assert.equal(await page.getByTestId('cloud-alert-row').count(),0);
    assert.equal(await page.getByTestId('voice-settings').count(),0);
    await snap('clean-phone');
    if(!paired.length){
      await pc.click();await sheet.waitFor();await waitSelected(true);
      await page.getByTestId('cloud-pending').waitFor();
      assert.equal(await pc.getAttribute('aria-expanded'),'true');
      await snap('no-pair');await record('no-pair');await close();await waitSelected(true);
    }else{
      await checks({A:'delay'});await pc.click();await page.waitForFunction(()=>!!pointingEntry.finishCheck);
      assert.equal(await pc.getAttribute('aria-busy'),'true');
      assert.equal(await pc.getAttribute('aria-pressed'),'false');
      assert.equal(await phone.isDisabled(),true);
      await snap('checking');await record('checking');
      await page.evaluate(()=>{pointingEntry.checks={};pointingEntry.finishCheck()});
      await waitSelected(false,'电脑 A');
      if(paired.length===2){
        await sheet.waitFor();await record('two');await snap('manual');
        await sheet.getByRole('radio',{name:/电脑 B.*192\.0\.2\.12/}).first().click();
        await waitSelected(false,'电脑 B');await close();await record('manual B');
        await local();await pc.click();await sheet.waitFor();await waitSelected(false,'电脑 B');await close();await record('remember B');
        await local();await checks({B:'offline'});await pc.click();await sheet.waitFor();
        await waitSelected(false,'电脑 A');await close();await record('fallback A');
      }else{
        assert.equal(await sheet.count(),0);await record('one');
      }
      assert.equal(await page.getByTestId('cloud-alert-row').count(),0);
      await snap('selected');
      // Lose the selected lane during a normal connection refresh. No automatic switch to B.
      await page.evaluate(()=>Object.assign(pointingEntry.bindings[0],{online:false,receiveReady:false,applyReady:false}));
      await pc.click();await sheet.waitFor();
      await page.waitForFunction(()=>document.querySelector('[data-testid="cloud-alert-row"]')?.innerText.includes('电脑离线'));
      assert.equal(await pc.getAttribute('aria-label'),'检查电脑');
      assert.equal(await page.getByTestId('voice-computer-action').count(),0);
      await close();await page.getByTestId('cloud-dot').waitFor();
      assert.equal(await pc.getAttribute('aria-pressed'),'false');
      assert.equal(await phone.getAttribute('aria-pressed'),'false');
      assert.equal(await page.evaluate(()=>pointingEntry.selected),'A');
      assert.match(await page.getByTestId('cloud-alert-row').innerText(),/电脑离线/);
      await snap('disconnected');await record('lost A without switching');
      await page.evaluate(()=>Object.assign(pointingEntry.bindings[0],{online:true,receiveReady:true,applyReady:true}));
      await local();await record('return phone');
      await checks({A:'offline',B:'offline'});await pc.click();await sheet.waitFor();await waitSelected(true);
      assert.equal(await page.getByTestId('header-connection-status').textContent(),'电脑离线');
      await snap('offline');await record('offline');
      const before=(await fixture.audit()).bridge.filter(x=>x.action==='select').length;
      // Refresh the currently selected device as offline in the panel too.
      if(paired.length===2){
        const unavailable=sheet.getByRole('radio',{name:/电脑 B.*192\.0\.2\.12/}).first();
        await unavailable.click();await waitSelected(true);
        assert.equal((await fixture.audit()).bridge.filter(x=>x.action==='select').length,before);
        await record('manual offline rejected');
      }
      await close();
      await checks({A:'generation',B:'generation'});await pc.click();await sheet.waitFor();await waitSelected(true);
      assert.equal(await page.getByTestId('header-connection-status').textContent(),'电脑待检查');
      await record('identity changed');await close();
    }
    assert.deepEqual(fixture.blocked,[]);assert.deepEqual(fixture.errors,[]);
  }catch(e){await snap('failure');console.error((await page.locator('body').innerText()).slice(0,420),fixture.errors,fixture.blocked);throw e}
  finally{await fixture.close()}
}
(async()=>{
 const app=await buildPointingApp();
 try{
  const browser=await app.launch();
  try{for(const [w,full] of [[390,false],[320,true]])for(const paired of [[],['A'],['A','B']])await run(browser,app,paired,w,full)}
  finally{await browser.close()}
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
