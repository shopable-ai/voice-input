// Both files produced by docs/cloudsea-v3-home-20261227/build-preview.py.
// The reference runs the archived visual code with optional audio removed.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs');
const out=process.argv[2],results=[];
const mid=({x,y,width,height})=>[x+width/2,y+height/2];
async function check(browser,variant,width,height,mode) {
  const page=await browser.newPage({viewport:{width,height}});
  const errors=[];
  await page.route(/^https?:/,route=>{errors.push(route.request().url());return route.abort()});
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(6500);
  const path=join(out,variant+'-'+width+'-'+mode);
  const snap=name=>page.screenshot({path:path+'-'+name+'.png'});
  const at=id=>page.locator('#'+id);
  const click=id=>at(id).click();
  const box=id=>at(id).boundingBox();
  const altered=variant==='cloud-v3';
  try {
    await page.goto(pathToFileURL(join(out,variant+'.html')).href+'?layout='+mode);
    await page.waitForTimeout(400);
    assert.deepEqual(errors,[]);
    const orig=await box('hold');
    if(width===390)await snap('idle');
    if(altered){
      const more=await box('more'),settings=await box('settings');
      assert.ok(more.width>=44&&more.height>=44&&more.x+more.width<=settings.x);
      assert.ok(Math.abs(mid(more)[1]-mid(settings)[1])<.1);
      if(mode==='full'){
        const grip=await box('divider');
        assert.ok(grip.x+grip.width<more.x);
      }
      await click('more');
      assert.equal(await at('readItem').getAttribute('aria-pressed'),'false');
      if(width===390)await snap('menu');
      await click('readItem');
      assert.equal(await at('phone').getAttribute('data-layout'),'text');
      assert.equal(await at('reading').getAttribute('aria-label'),'返回语音');
      if(width===390)await snap('text');
      await click('more');
      assert.equal(await at('readItem').getAttribute('aria-pressed'),'true');
      if(mode==='split'){await page.keyboard.press('Escape');await click('reading');}
      else await click('readItem');
      assert.equal(await at('phone').getAttribute('data-layout'),mode);
      // Exercise the actual drag hit area, then return to the original layout.
      if(mode==='full'){
        const [u,v]=mid(await box('divider'));
        await page.mouse.move(u,v);await page.mouse.down();
        await page.mouse.move(u,v+height*.37,{steps:8});await page.mouse.up();
        assert.equal(await at('phone').getAttribute('data-layout'),'split');
        assert.equal(await at('morePanel').isVisible(),false);
        await click('divider');
        assert.equal(await at('phone').getAttribute('data-layout'),'full');
      }
    }
    await page.waitForTimeout(230);
    const [x,y]=mid(orig);
    await page.evaluate(()=>{
      const samples=window.samples=[];
      function tick(){
        const r=document.querySelector('#hold').getBoundingClientRect();
        samples.push([r.x+r.width/2,r.y+r.height/2,r.width]);
        window.auditAnimationId=requestAnimationFrame(tick);
      }
      tick();
    });
    await page.mouse.move(x,y);await page.mouse.down();await page.waitForTimeout(260);
    if(altered){
      assert.ok(await at('more').isDisabled());
      assert.equal(await at('caption').innerText(),'');
      if(mode==='split')assert.ok(await at('draft').isVisible());
      if(width===390)await snap('empty');
      await page.waitForFunction(()=>document.querySelector('#caption').textContent.length>0);
    }
    if(width===390)await snap('live');
    const pathChecks=[];
    for(const [k,a,b] of [['h3',49,0],['h4',90,0],['todo',65,-65],['h1',-82,0],['nl',0,48],['plain',0,0],['cancel',0,-90]]){
      await page.mouse.move(x+a,y+b);
      await page.waitForTimeout(85);
      const selected=await page.evaluate(()=>document.querySelector('.guide.chosen')?.dataset.key||'plain');
      assert.equal(selected,k);
      pathChecks.push(selected);
      if(k==='todo'&&width===390)await snap('todo');
    }
    await page.mouse.up();await page.waitForTimeout(430);
    const sample=await page.evaluate(()=>{cancelAnimationFrame(window.auditAnimationId);return window.samples});
    const max=Math.max(...sample.map(([u,v])=>Math.hypot(x-u,y-v)));
    assert.ok(max<.5);
    if(altered){
      if(mode==='split'){
        await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:v=>window.copied=v}}));
        await click('more');await click('editItem');await at('draftSource').fill('云海测试');await click('saveEdit');
        await click('more');await click('copyItem');assert.equal(await page.evaluate(()=>window.copied),'云海测试');
        await click('more');await click('fullItem');assert.equal(await at('phone').getAttribute('data-layout'),'full');
      }
      await click('computer');assert.equal(await at('computer').getAttribute('aria-pressed'),'true');
      await page.locator('[data-device="laptop"]').first().click();
      await click('local');await click('computer');assert.ok((await at('computer').getAttribute('aria-label')).includes('随行电脑'));
      await click('local');await page.evaluate(()=>{computers[1].offline=true});await click('computer');
      assert.ok((await at('computer').getAttribute('aria-label')).includes('测试电脑'));
      await click('local');await page.evaluate(()=>{computers[0].offline=true});await click('computer');
      assert.equal(await at('computer').getAttribute('aria-pressed'),'false');
      assert.equal(await at('computer').getAttribute('aria-expanded'),'true');
      assert.equal(await at('deviceNotice').textContent(),'电脑离线');
    }
    assert.deepEqual(errors,[]);
    results.push({variant,width,height,mode,orig,max,frames:sample.length,pathChecks});
    console.log('PASS',variant,width,mode,max);
  }catch(e){await snap('failure');console.log(variant,width,mode,errors);throw e;}
  finally{await page.close();fs.writeFileSync(join(out,'preview-results.json'),JSON.stringify(results,null,2));}
}
(async()=>{
 const browser=await chromium.launch();
 try{
   for(const [width,height] of [[390,844],[320,640]]){
     for(const mode of ['full','split']){
       if(width===390)await check(browser,'reference',width,height,mode);
       await check(browser,'cloud-v3',width,height,mode);
     }
   }
 }finally{await browser.close()}
})();
