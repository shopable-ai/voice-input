// Run against an isolated npm run web session. The built-in development
// controller receives formats. No real microphone, pairing or delivery.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const origin = new URL(process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:18671').origin;
assert.equal(new URL(origin).hostname, '127.0.0.1');
const root = process.env.CLOUD_PROOF || fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cloud-home-'));
fs.mkdirSync(root,{recursive:true});
const labels = {h1:'H1',h2:'H2',h3:'H3',h4:'H4',list:'列表',todo:'待办',bold:'加粗',quote:'引用',nl:'换行',nn:'双换行',cancel:'取消'};
const cases = [
  ['h2',-45,0],['h1',-82,0],['h3',45,0],['h4',82,0],['nl',0,50],['nn',0,106],
  ['list',-63,-63],['todo',63,-63],['quote',-63,63],['bold',63,63],['cancel',0,-78],
];
const report = {origin,source:'App.tsx / controlled controller / ephemeral browser storage',layouts:[],pages:[],modelUnavailable:[],errors:[]};
const save=()=>fs.writeFileSync(path.join(root,'results.json'),JSON.stringify(report,null,2)+'\n');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(browser,width,height) {
  const viewport={width,height};
  const context=await browser.newContext({viewport,locale:'zh-CN',reducedMotion:width===375?'reduce':'no-preference',
    ...(process.env.CLOUD_VIDEO&&width===390?{recordVideo:{dir:root,size:viewport}}:{})});
  const page=await context.newPage();
  const id=name=>page.getByTestId(name);
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const snap=async name=>{await wait(180);await page.screenshot({path:path.join(root,width+'-'+name+'.png')});};
  page.setDefaultTimeout(18000);
  page.on('response',res=>{if(res.status()>=400)console.log('HTTP',res.status(),new URL(res.url()).pathname);});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{
    if(m.type()!=='error')return;
    // This is the explicit unavailable response below, matching the existing
    // settings-layout fixture. Every other failed request remains fatal.
    if(m.location().url===origin+'/__voice_refinement/mac96'&&m.text().includes('404'))return;
    report.errors.push(m.text().slice(0,200)+' '+m.location().url.split('?')[0]);
  });
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin&&url.pathname==='/__voice_refinement/mac96'&&route.request().method()==='GET'){
      report.modelUnavailable.push({width,status:404});
      return route.fulfill({status:404,json:{error:'not-found'}});
    }
    if(url.origin===origin&&url.pathname==='/voice-input/receiver/binding'&&route.request().method()==='POST')return route.fulfill({contentType:'application/json',body:'null'});
    if(url.origin===origin&&url.pathname==='/voice-input/receiver-discovery.json')return route.fulfill({json:{version:1,candidates:[]}});
    if(url.origin===origin&&url.pathname==='/voice-input/asr-discovery.json')return route.fulfill({json:{version:1,services:[]}});
    if(url.origin===origin&&route.request().method()==='GET'&&!/^\/(api|voice-)\//.test(url.pathname))return route.continue();
    report.errors.push('unexpected request '+url.pathname);
    return route.abort();
  });
  await context.addInitScript(()=>{
    window.audit={starts:0,ends:[],mic:0,copies:[]};
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.audit.copies.push(text)}});
    document.execCommand=()=>{throw Error('No fallback to the system clipboard in this fixture')};
    navigator.mediaDevices.getUserMedia=async()=>{window.audit.mic++;throw Error('Unexpected microphone request')};
    window.__voiceInputUiTest={
      start(update){window.audit.starts++;update({phase:'recording',message:'录音中',text:'回来的路上，去花店'})},
      finish(format,interrupted){window.audit.ends.push({format,interrupted})},
    };
  });
  try {
    await page.goto(origin,{timeout:60000});
    await button('更多操作').waitFor();
    const invoke=async name=>{
      await button('更多操作').click();
      await button(name,page.getByRole('dialog',{name:'更多操作',exact:true})).click();
      await page.getByRole('dialog',{name:'更多操作',exact:true}).waitFor({state:'detached'});
    };
    for (const label of ['编辑文稿','复制全文','全屏语音']) assert.equal(await button(label).count(),0);
    await invoke('编辑文稿');
    const input=page.getByRole('textbox',{name:'Markdown 源文'});
    const draft='# 海边的周末\n周六早一点出发，沿着海岸线一直往南。赶在日落前，到白色灯塔下看海。\n\n带上相机和野餐垫，记得给小满留一个靠窗的位子。';
    await input.fill(draft);
    if(width===390)await snap('editor');
    await invoke('保存文稿');
    await id('draft-content').getByText('海边的周末',{exact:true}).waitFor();
    report.pages.push(width+' draft edit/save');
    await button('更多操作').press('Enter');
    const actions=await Promise.all(['编辑文稿','复制全文','全屏语音'].map(k=>button(k,page.getByRole('dialog')).boundingBox()));
    assert.ok(actions.every((r,i)=>r.x>=0&&r.x+r.width<=width&&r.y+r.height<=height&&r.height>=44&&r.x===actions[0].x&&(!i||r.y>=actions[i-1].y+actions[i-1].height)));
    await button('复制全文',page.getByRole('dialog')).click();
    assert.deepEqual(await page.evaluate(()=>window.audit.copies),[draft]);
    report.pages.push(width+' isolated copy');
    // The save receipt is a transient App status, not the idle state.
    await page.reload({timeout:60000});
    await id('draft-content').getByText('海边的周末',{exact:true}).waitFor();
    await wait(1250);
    await id('cloud-local').click();
    await page.waitForFunction(()=>document.querySelector('[data-testid="cloud-local"]').getAttribute('aria-pressed')==='true');
    const focusOn=async key=>page.waitForFunction(k=>document.activeElement?.dataset.testid===k,key,{timeout:3000});
    const closeDialog=async name=>{
      const dialog=page.getByRole('dialog',{name,exact:true});
      await button('关闭',dialog).click();
      await dialog.waitFor({state:'detached'});
    };
    await id('cloud-settings').focus();
    for(const key of ['cloud-more','cloud-local','cloud-computer']){
      await page.keyboard.press('Tab');
      await focusOn(key);
    }
    await id('cloud-computer').press('Enter');
    await closeDialog('电脑连接');await focusOn('cloud-computer');
    await id('cloud-settings').press('Enter');
    await closeDialog('设置');await focusOn('cloud-settings');
    for(const name of ['设置','电脑连接']){
      await id('cloud-more').press('Enter');
      const menu=page.getByRole('dialog',{name:'更多操作',exact:true});
      await button(name,menu).click();
      await closeDialog(name);await focusOn('cloud-more');
    }
    await id('cloud-more').press('Enter');
    await page.waitForFunction(()=>document.activeElement?.closest('[aria-modal="true"]'));
    await page.keyboard.press('Escape');await focusOn('cloud-more');
    report.pages.push(width+' toolbar Tab order, settings, computer, both nested routes and Escape focus');
    const splitter=id('draft-splitter'), start=await splitter.boundingBox();
    const moveY=start.y+start.height/2;
    await page.mouse.move(width/2,moveY);await page.mouse.down();
    await page.mouse.move(width/2,moveY-46,{steps:5});await page.mouse.up();
    await wait(180);
    const moved=await splitter.boundingBox();
    assert.ok(moved.y<start.y-30,'splitter did not move');
    await page.mouse.move(width/2,moved.y+moved.height/2);await page.mouse.down();
    await page.mouse.move(width/2,moveY,{steps:5});await page.mouse.up();await wait(180);
    assert.ok(Math.abs((await splitter.boundingBox()).y-start.y)<2);
    assert.equal(await page.evaluate(()=>window.audit.starts),0);
    const dividerY=()=>splitter.boundingBox().then(r=>r.y+r.height/2);
    const resize=async delta=>{
      const y=await dividerY();await page.mouse.move(width/2,y);await page.mouse.down();
      await page.mouse.move(width/2,y+delta,{steps:9});await page.mouse.up();
    };
    assert.ok(start.width>=width*.85);
    await page.mouse.click(width*.18,moveY+9);await id('cloud-layout').waitFor();await id('cloud-layout').click();
    assert.ok(Math.abs(await dividerY()-moveY)<2);
    await resize(-height*.19);await id('cloud-layout').waitFor();await id('cloud-layout').click();
    await resize(height*.3);await id('cloud-return').waitFor();await id('cloud-return').click();
    assert.equal(await page.evaluate(()=>window.audit.starts),0);
    await id('voice-tap').waitFor();
    const bounds=await id('voice-tap').boundingBox();assert.ok(bounds.width>=44&&bounds.height>=44);
    const frames=async prefix=>page.locator('[data-testid^="'+prefix+'"]').evaluateAll(ns=>ns.map(n=>[n.getBoundingClientRect().height,Number(getComputedStyle(n).opacity)]));
    assert.equal(await id('voice-tap-label').textContent(),'轻点录音');
    assert.ok(await id('voice-tap-label').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().height<=28));
    const baseline=await frames('wave-bar-'),stars=await frames('orb-spark-');await wait(525);
    assert.equal(baseline.length,8);assert.equal(stars.length,14);
    if(width!==375){assert.notDeepEqual(baseline,await frames('wave-bar-'));assert.notDeepEqual(stars,await frames('orb-spark-'));}
    else{assert.deepEqual(baseline,await frames('wave-bar-'));assert.deepEqual(stars,await frames('orb-spark-'));}
    for(const stop of ['hands-free','cloud-center-stop']){
      await id('voice-tap').click();await id('cloud-clock').waitFor();
      const b=await id('hands-free').boundingBox();assert.ok(Math.abs(b.x+b.width/2-width/2)<1&&Math.abs(bounds.y-b.y)<1);
      if(stop==='hands-free')await snap('handsfree');
      await id(stop).click();await id('voice-tap').waitFor();
    }
    assert.deepEqual(await page.evaluate(()=>window.audit.ends),[{format:'plain',interrupted:false},{format:'plain',interrupted:false}]);
    assert.equal(await page.evaluate(()=>window.audit.starts),2);
    const orb=await id('gesture-handle').boundingBox();
    await page.mouse.move(width/2,orb.y+orb.height/2);await page.mouse.down();await id('cloud-recording-mic').waitFor();
    assert.equal(await id('voice-tap').count(),0);
    const core=await frames('core-bar-');assert.equal(core.length,8);await wait(280);
    if(width!==375)assert.notDeepEqual(core,await frames('core-bar-'));
    await page.keyboard.press('Escape');await page.mouse.up();await id('voice-tap').waitFor();
    assert.equal(await page.evaluate(()=>window.audit.ends.length),3);
    report.pages.push(width+' split tap, resize, full, text, 14 sparks, wave, held, two single stops');
    await page.reload();await id('voice-tap').waitFor();await wait(250);
    report.pages.push(width+' splitter drag and restore');
    for(const mode of ['split','full']){
      if(mode==='full')await invoke('全屏语音');
      await id('gesture-handle').waitFor();
      await wait(250);
      const record={width,height,mode,passed:[],transitions:[],distances:[]};
      report.layouts.push(record);
      const box=async name=>id(name).boundingBox();
      const board=await box('gesture-board'), x=board.x+board.width/2,y=board.y+board.height/2;
      const initial=await box('voice-transcript');
      const top=['cloud-settings','cloud-more','cloud-local','cloud-computer'];
      record.header=Object.fromEntries(await Promise.all(top.map(async k=>[k,await box(k)])));
      const [settings,more,phone,computer]=top.map(k=>record.header[k]);
      assert.deepEqual(await id('app-toolbar').locator('[role="button"]').evaluateAll(nodes=>
        nodes.map(n=>n.dataset.testid)),[top[0],top[1],...(mode==='full'?['cloud-layout']:[]),top[2],top[3]]);
      for(const r of [settings,more,phone,computer])assert.ok(r.width>=44&&r.height>=44);
      assert.equal(computer.x-phone.x,44);assert.equal(more.x-settings.x,48);
      assert.ok(settings.x>=0&&computer.x+computer.width<=width);
      assert.ok(Math.abs((settings.x+computer.x+computer.width+2)/2-width/2)<1);
      assert.ok(more.x+more.width<=width/2&&phone.x>=width/2);
      assert.ok(Math.abs(more.y-settings.y)<.1);
      if(mode==='full'){
        const layout=await box('cloud-layout');
        assert.ok(more.x+more.width<=layout.x&&layout.x+layout.width<=phone.x);
        assert.ok(Math.abs(more.y-layout.y)<.1&&Math.abs(layout.x+layout.width/2-width/2)<1);
      }else assert.equal(await id('cloud-layout').count(),0);
      assert.equal(await id('cloud-reading').count(),0);
      await button('更多操作').click();
      assert.equal(await id('cloud-reading').getAttribute('aria-pressed'),'false');
      const item=await box('cloud-reading');
      assert.ok(item.x>=0&&item.x<=more.x&&item.x+item.width>=more.x+more.width&&item.y>=more.y+more.height);
      if(width!==375)await snap(mode+'-menu');
      await button('纯文本',page.getByRole('dialog')).click();
      await id('voice-pane').waitFor({state:'detached'});
      await id('draft-content').getByText('海边的周末',{exact:true}).waitFor();
      if(width!==375)await snap(mode+'-text');
      await button('更多操作').click();
      assert.equal(await id('cloud-reading').getAttribute('aria-pressed'),'true');
      if(width===390)await snap(mode+'-checked');
      if(mode==='full')await button('纯文本',page.getByRole('dialog')).click();
      else {
        await page.waitForFunction(()=>document.activeElement?.closest('[aria-modal="true"]'));
        await page.keyboard.press('Escape');await button('返回语音').click();
      }
      await id('gesture-board').waitFor();
      await wait(260);
      assert.equal(await id('draft-pane').count(),mode==='split'?1:0);
      assert.ok(Math.abs((await box('gesture-board')).y-board.y)<1);
      report.pages.push(width+' '+mode+' text and back');
      assert.ok(initial.y>board.y+board.height-2||initial.y+initial.height<=board.y,'idle status must not cover the board');
      record.board=board;record.idleStatus=initial;
      const down=async()=>{
        await page.mouse.move(x,y);await page.mouse.down();
        await id('gesture-candidate').waitFor();
        await id('cloud-clock').waitFor();
      };
      const move=async(key,dx,dy)=>{
        await page.mouse.move(x+dx,y+dy);
        if(key==='plain')await id('anchor-list').waitFor();
        else {
          const visible=id('anchor-'+key);
          await visible.waitFor();
          assert.ok((await visible.innerText()).includes(labels[key]));
          await page.waitForFunction(()=>document.querySelectorAll('[data-testid^="anchor-"]').length===1);
        }
      };
      const end=async(format,interrupted=false)=>{
        if(interrupted)await page.keyboard.press('Escape');
        await page.mouse.up();
        await id('gesture-candidate').waitFor({state:'detached'});
        assert.deepEqual(await page.evaluate(()=>window.audit.ends.at(-1)),{format,interrupted});
      };
      // Reading returns to a fresh board. Record onboarding and true idle separately.
      if(process.env.CLOUD_TOP_ONLY){
        await snap(mode+'-idle');
        await down();await snap(mode+'-locked');
        assert.equal(await id('cloud-more').isDisabled(),true);
        if(mode==='split')await id('draft-content').getByText('海边的周末',{exact:true}).waitFor();
        await move('cancel',0,-82);await end('cancel');continue;
      }
      if(width===390)await snap(mode+'-intro');
      await wait(1100);
      await id('anchor-list').waitFor({state:'detached'});
      await snap(mode+'-idle');
      await down();
      if(mode==='split')await id('draft-content').getByText('海边的周末',{exact:true}).waitFor();
      assert.equal(await id('cloud-more').isDisabled(),true);
      if(mode==='full')assert.equal(await id('cloud-layout').isDisabled(),true);
      assert.equal(await id('app-toolbar').evaluate(n=>getComputedStyle(n).opacity),'0');
      await id('anchor-list').waitFor();
      await wait(120);
      const held=await box('gesture-board');
      record.boardDrift=Math.max(...['x','y','width','height'].map(k=>Math.abs(held[k]-board[k])));
      assert.ok(record.boardDrift<1.1,'moving target '+record.boardDrift);
      const textBoxes=await page.locator('[data-testid^="anchor-"]').evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[
        n.dataset.testid.slice(7),n.firstElementChild.getBoundingClientRect().toJSON()])));
      assert.equal(Object.keys(textBoxes).length,11);
      for(const [a,b] of [['h2','h1'],['h3','h4'],['nl','nn']]){
        const A=textBoxes[a],B=textBoxes[b],axis=a==='nl'?'y':'x',size=a==='nl'?'height':'width';
        const delta=Math.abs(A[axis]+A[size]/2-B[axis]-B[size]/2);
        const gap=delta-(A[size]+B[size])/2;
        record.distances.push({pair:[a,b],delta,gap});
        assert.ok(gap>0,JSON.stringify(record.distances));
      }
      for(const [key,r] of Object.entries(textBoxes)){
        assert.ok(r.left>=0&&r.right<=width&&r.top>=0&&r.bottom<=height,key+' clipped');
      }
      await snap(mode+'-guide');
      for(const [key,dx,dy] of [['h3',74,0],['h4',76,0],['h4',68,0],['h3',66,0],['plain',0,0],
        ['nl',0,99],['nn',0,101],['nn',0,93],['nl',0,91],['plain',0,0],['cancel',0,-86]]){
        await move(key,dx,dy);
        record.transitions.push(key);
        if(['h3','h4','nn','cancel'].includes(key)&&record.transitions.filter(k=>k===key).length===1)await snap(mode+'-'+key);
        if(key==='plain'&&record.transitions.length===5)await snap(mode+'-center');
      }
      await end('cancel');
      for(const [key,dx,dy] of cases){
        await down();await move(key,dx,dy);
        if(key==='todo')await snap(mode+'-todo');
        await end(key);
        record.passed.push(key);
      }
      await down();await move('h4',92,0);await end('cancel',true);
      await down();await move('h2',-52,0);await move('plain',0,0);await end('plain');
      record.interruptAndCenter=true;
      save();
    }
    const grip=await id('cloud-layout').boundingBox();
    await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);
    await page.mouse.down();await page.mouse.move(width/2,height*.37,{steps:8});await page.mouse.up();
    await id('draft-splitter').waitFor();
    await invoke('全屏语音');
    await button('显示文稿').click();
    await invoke('编辑文稿');assert.equal(await input.inputValue(),draft);await invoke('保存文稿');
    report.pages.push(width+' isolated draft unchanged');
    if(width===390){
      await id('cloud-local').click();
      assert.equal(await id('cloud-local').getAttribute('aria-pressed'),'true');
      await id('cloud-computer').click();
      const computerSheet=page.getByRole('dialog',{name:'电脑连接',exact:true});
      await computerSheet.waitFor();await snap('top-computer-sheet');
      await button('关闭',computerSheet).click();
      report.pages.push('本地文稿 → 未配对电脑 → 电脑连接');
      await button('打开设置').click();
      const nav=id('settings-navigation');
      for(const [name,file] of [['语音服务','voice'],['电脑连接','devices'],['偏好设置','preferences'],['文字整理','refinement']]){
        await button(name,nav).click();
        const dialog=page.getByRole('dialog',{name:'设置',exact:true});
        await wait(150);
        assert.ok((await dialog.innerText()).length>36,'empty '+name);
        if(file==='refinement')await dialog.getByText(/未配置.*仍可使用样例/).waitFor();
        await snap('settings-'+file);report.pages.push(name);
      }
      await button('关闭',page.getByRole('dialog',{name:'设置',exact:true})).click();
      await button('更多操作').click();
      await button('电脑连接',page.getByRole('dialog',{name:'更多操作',exact:true})).click();
      await page.getByRole('dialog',{name:'电脑连接',exact:true}).waitFor();
      await snap('computer-sheet');report.pages.push('更多操作 → 电脑连接');
    }
    const audit=await page.evaluate(()=>window.audit);
    assert.equal(audit.mic,0);assert.equal(audit.starts,process.env.CLOUD_TOP_ONLY?2:28);assert.equal(audit.ends.length,audit.starts);
    report[width]=audit;save();
  }catch(error){
    await snap('failure');throw error;
  }finally{
    await context.close();
  }
}
(async()=>{
  console.log('Evidence',root);
  const browser=await chromium.launch();
  try{
    for (const [width,height] of process.env.CLOUD_TOP_ONLY?[[320,640],[390,844]]:[[390,844],[375,667]])await run(browser,width,height);
    assert.deepEqual(report.errors,[]);assert.ok(report.modelUnavailable.length>0);
    report.pass=true;console.log('PASS',report.layouts.map(r=>[r.width,r.mode,r.passed.length]));
  }catch(e){report.failure=String(e.stack);throw e;}
  finally{save();await browser.close();}
})();
