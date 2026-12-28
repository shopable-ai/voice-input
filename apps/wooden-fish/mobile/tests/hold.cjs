'use strict';
// node hold.cjs path/to/mobile.html [--quick] > hold-results.json
// Input timing uses page performance.now(). Signal timing uses a 1024-frame
// callback after master gain. Neither timestamp measures speaker latency.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'), {pathToFileURL}=require('node:url');
const pw=require(path.dirname(fs.realpathSync(execFileSync('which',['playwright'],{encoding:'utf8'}).trim())));
const probe=require('./probe.cjs'), html=path.resolve(process.argv[2]);
const duration=process.argv.includes('--quick')?3400:30000;
const report={time:new Date().toISOString(),sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(html)).digest('hex'),
  duration,method:'390x844, isolated browsers, zero output gain. Callback peak >0.04, 1024 frames. Simulated lifecycle events named fixture.',engines:{}};
function summary(values){
  const sorted=[...values].sort((a,b)=>a-b);
  return {n:sorted.length,min:sorted[0],p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};
}
async function run(engine){
  const chromium=engine==='chromium', result=report.engines[engine]={cases:[]};
  const browser=await pw[engine].launch(chromium?{headless:true,args:['--mute-audio','--disable-background-networking','--autoplay-policy=user-gesture-required']}:{headless:true});
  try{
    result.version=browser.version();
    const viewport={width:390,height:844};
    const context=await browser.newContext({offline:chromium,viewport,screen:viewport,deviceScaleFactor:1,hasTouch:true,isMobile:true,permissions:[]});
    const p=await context.newPage();
    p.setDefaultTimeout(6500);
    await p.route(/^https?:/,r=>r.abort());
    result.flags=await probe(p);
    await p.goto(pathToFileURL(html).href);
    await p.waitForSelector('body[data-ready=true]',{state:'attached',timeout:18000});
    result.initial=await p.locator('body').ariaSnapshot();
    await p.evaluate(()=>{
      window.gestures=[];
      // Capture both ends of the trusted event. An animation frame cannot run between these callbacks.
      pad.addEventListener('pointerdown',e=>gestures.push({type:e.type,at:performance.now(),before:total,trusted:e.isTrusted,input:e.pointerType}),true);
      pad.addEventListener('pointerdown',()=>{
        Object.assign(gestures.at(-1),{after:total,label:$('total').textContent,visual:!$('wood').hidden||!!$('notes').childElementCount});
      });
      for(const type of ['pointerup','pointercancel','pointerleave'])pad.addEventListener(type,e=>gestures.push({type,at:performance.now(),trusted:e.isTrusted}));
    });
    const wait=ms=>p.waitForTimeout(ms),tap=id=>p.locator(id).tap();
    const cdp=chromium?await context.newCDPSession(p):null;
    const touch=(type,...pts)=>cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:pts.map(([x,y],id)=>({x,y,id:id+1,force:1}))});
    const down=async()=>{if(chromium)return touch('Start',[185,490]);await p.mouse.move(185,490);await p.mouse.down()};
    const up=()=>chromium?touch('End'):p.mouse.up();
    async function settings(values){
      await tap('#open');
      await p.evaluate(()=>Promise.all($('sheet').getAnimations().map(a=>a.finished)));
      for(const value of values)await tap('input[value="'+value+'"]');
      await tap('#done');
    }
    // Count relative deltas across scene changes. Keep the original session intact.
    async function check(label,operation,expected,tones=Array(expected).fill('wood'),settle=230){
      const before=await p.evaluate(()=>[total,stats.contacts.length,stats.sources.length,stats.blocks.length,gestures.length]);
      await operation();
      await wait(settle);
      const row=await p.evaluate(([n,c,s,b,g])=>{
        const blocks=stats.blocks.slice(b);
        const onsets=[];
        let prior=-Infinity;
        for(const block of blocks){
          if(block.peak>.04){
            if(block.context-prior>.04)onsets.push(block.at);
            prior=block.context;
          }
        }
        return {total:total-n,contacts:stats.contacts.slice(c),sources:stats.sources.slice(s),input:gestures.slice(g),onsets,
          peak:Math.max(0,...blocks.map(b=>b.peak)),tail:Math.max(0,...blocks.slice(-4).map(b=>b.peak)),held:!!owner,queue:queue.length,mic:stats.mic,scroll:scrollY};
      },before);
      row.label=label;result.cases.push(row);
      console.error(engine,label,row.total,row.sources.length,row.onsets.length);
      assert.equal(row.total,expected,label+' wood count');
      assert.deepEqual(row.sources.map(s=>s.sample),tones,label+' sample starts');
      assert.equal(row.contacts.filter(c=>c.kind==='wood').length,expected,label+' contacts');
      assert.equal(row.queue+row.mic+row.scroll,0,label);
      assert.equal(row.held,false,label);
      for(const d of row.input.filter(e=>e.type==='pointerdown')){
        assert.ok(d.trusted&&d.after===d.before+1,label+' synchronous count');
        assert.ok(d.label.includes(String(d.after))&&d.visual,label+' synchronous feedback');
      }
      return row;
    }
    await wait(750);
    assert.deepEqual(await p.evaluate(()=>[stats.contacts.length,stats.sources.length,total,prefs.pace]),[0,0,0,'slow']);
    result.rate=await p.evaluate(()=>ac?.sampleRate);
    // Check the first gesture without using preview or another audio unlock.
    const first=await check('cold tap',()=>p.touchscreen.tap(185,490),1);
    assert.equal(first.onsets.length,1);
    first.sourceMs=first.sources[0].at-first.input[0].at;
    first.signalCallbackMs=first.onsets[0]-first.input[0].at;
    for(const input of ['touch','mouse','mouse burst']){
      const rapid=await check('rapid '+input,async()=>{
        for(let i=0;i<30;i++){
          if(input==='touch')await p.touchscreen.tap(185,490);
          else await p.mouse.click(185,490);
          if(input!=='mouse burst')await wait(107);
        }
      },30);
      const downs=rapid.input.filter(d=>d.type==='pointerdown');
      assert.equal(downs.length,30);
      rapid.contactMs=summary(downs.map((d,i)=>rapid.contacts[i].at-d.at));
      rapid.sourceMs=summary(downs.map((d,i)=>rapid.sources[i].at-d.at));
      rapid.intervals=summary(downs.slice(1).map((d,i)=>d.at-downs[i].at));
      // Unpaced mouse events can share a rendering block, so individual
      // acoustic onsets are only distinguishable for the spaced inputs.
      if(input!=='mouse burst'){
        assert.equal(rapid.onsets.length,30);
        rapid.signalCallbackMs=summary(downs.map((d,i)=>rapid.onsets[i]-d.at));
        assert.ok(rapid.signalCallbackMs.min>=0);
      }
    }
    const period=chromium?1200:1000;
    if(!chromium)await settings(['light','steady']);
    const count=1+Math.ceil((duration-620)/period);
    const held=await check('continuous press',async()=>{await down();await wait(duration);await up()},count,undefined,period+200);
    const start=held.input.find(e=>e.type==='pointerdown'),end=held.input.find(e=>e.type==='pointerup');
    held.duration=end.at-start.at;
    held.secondMs=held.contacts[1].at-start.at;
    held.intervalMs=summary(held.contacts.slice(2).map((c,i)=>c.at-held.contacts[i+1].at));
    held.signalAfterContactMs=summary(held.onsets.map((at,i)=>at-held.contacts[i].at));
    held.afterRelease=held.contacts.filter(c=>c.at>end.at).length;
    assert.equal(held.afterRelease,0);
    assert.equal(held.onsets.length,count);
    assert.ok(Math.abs(held.secondMs-620)<100);
    assert.ok(held.contacts.every((c,i)=>c.repeat===(i>0)&&c.count===held.contacts[0].count+i&&!c.muted));
    assert.equal(held.tail,0);
    await settings(['front','single']);
    await check('single press mode',async()=>{await down();await wait(940);await up()},1);
    await settings(['stone','steady']);
    await check('leave and return',async()=>{
      await down();await wait(120);
      if(chromium){await touch('Move',[218,490]);await touch('Move',[185,490])}
      else{await p.mouse.move(218,490);await p.mouse.move(185,490)}
      await wait(795);await up();
    },1);
    const cancel=await check(chromium?'trusted touch cancel':'pointercancel fixture',async()=>{
      await down();
      if(chromium)await touch('Cancel');
      else{await p.evaluate(()=>pad.dispatchEvent(new PointerEvent('pointercancel',{pointerId:owner.id})));await up()}
      await wait(880);
    },1);
    assert.ok(cancel.input.some(e=>e.type==='pointercancel'&&e.trusted===chromium));
    await check('settings stop and change skin',async()=>{
      await down();await wait(155);await p.evaluate(()=>$('open').click());
      await up();await tap('input[value="light"]');await wait(710);await tap('#done');
      assert.equal(await p.evaluate(()=>prefs.scene),'light');
    },1);
    await check('focus loss fixture',async()=>{
      await down();await wait(160);await p.evaluate(()=>window.dispatchEvent(new Event('blur')));await wait(800);await up();
    },1);
    await check('visibility fixture and context suspend',async()=>{
      await down();await wait(160);
      await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))});
      await p.waitForFunction(()=>ac.state==='suspended');
      await wait(760);await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
      await wait(805);await up();
    },1);
    const wake=await check('wake on next trusted tap',()=>p.touchscreen.tap(185,490),1);
    assert.equal(wake.onsets.length,1);
    // Toggle the actual control handlers programmatically so settings do not
    // preempt and invalidate the precise down/up-to-contact test window.
    const quiet=on=>p.evaluate(on=>{$('quiet').checked=on;$('quiet').dispatchEvent(new Event('change'))},on);
    await wait(540);
    await quiet(true);
    const silent=await check('muted hold then unmute',async()=>{
      await down();await wait(90);await quiet(false);await wait(780);await up();
    },2,[]);
    assert.equal(silent.peak,0);assert.ok(silent.contacts.every(c=>c.muted));
    const revoked=await check('mute and unmute during hold',async()=>{
      await down();await wait(105);await quiet(true);await wait(40);await quiet(false);await wait(680);await up();
    },2,['wood']);
    assert.deepEqual(revoked.contacts.map(c=>c.muted),[false,true]);assert.equal(revoked.tail,0);
    for(const id of ['bowl','bell']){
      for(const mode of ['off-on','on-off','on-off-on']){
        await quiet(mode==='off-on');
        const race=await check(id+' pending '+mode,async()=>{
          await p.evaluate(({id,mode})=>{
            $(id).addEventListener('pointerup',()=>{
              window.race={queued:queue.length,release:performance.now()};
              for(const state of mode.split('-').slice(1)){
                $('quiet').checked=state==='off';$('quiet').dispatchEvent(new Event('change'));
              }
              window.race.changed=performance.now();
            },{once:true});
          },{id,mode});
          await tap('#'+id);
        },0,[]);
        race.toggle=await p.evaluate(()=>window.race);
        assert.ok(race.toggle.queued===1&&race.contacts.length===1&&race.contacts[0].kind===id&&race.contacts[0].muted);
        assert.ok(race.toggle.changed<=race.contacts[0].at);
        assert.equal(race.peak,0);
      }
    }
    await quiet(false);
    await check('space autorepeat',async()=>{
      await p.focus('#hit');await p.keyboard.down('Space');
      for(let i=0;i<5;i++){await wait(152);await p.keyboard.down('Space')}
      await p.keyboard.up('Space');await wait(1120);
    },2);
    // A scheduled fade freezes with a suspended audio clock. Resume the graph
    // without a new strike and check that the old bell signal cannot return.
    await tap('#bell');await wait(190);
    await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))});
    await p.waitForFunction(()=>ac.state==='suspended');await wait(230);
    const frozen=await p.evaluate(()=>({source:stats.sources.at(-1).sample,starts:stats.sources.length,offset:stats.blocks.length,
      voices:voices.size,amps:[...voices].map(v=>v.amp.gain.value),context:ac.currentTime}));
    await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));return ac.resume()});
    await wait(315);
    const resumed=await p.evaluate(offset=>({starts:stats.sources.length,blocks:stats.blocks.slice(offset).map(b=>b.peak),voices:voices.size}),frozen.offset);
    result.suspend={frozen,resumed};
    assert.equal(frozen.source,'bell');
    assert.ok(frozen.amps.every(v=>!v),'live gain frozen during suspension');
    assert.equal(resumed.starts,frozen.starts);
    // The first callback can contain a partial block rendered before suspension.
    assert.ok(resumed.blocks.length>=3&&resumed.blocks.slice(1).every(v=>v===0),'stale audio on resume');
    assert.equal(resumed.voices,0);
    // Trusted navigation tears down the document during an active gesture.
    await p.evaluate(()=>{
      function log(e){
        const history=JSON.parse(sessionStorage.getItem('lifecycle')||'[]');
        history.push({event:e.type,trusted:e.isTrusted,hidden:document.hidden,held:!!owner,pending:queue.length,total});
        sessionStorage.setItem('lifecycle',JSON.stringify(history));
      }
      addEventListener('pagehide',log);document.addEventListener('visibilitychange',log);
    });
    await down();await wait(165);
    const countBefore=await p.evaluate(()=>total);
    await p.reload();await p.waitForSelector('body[data-ready=true]',{state:'attached'});await wait(810);
    result.navigation=await p.evaluate(()=>({history:JSON.parse(sessionStorage.getItem('lifecycle')||'[]'),total,pace:prefs.pace,scene:prefs.scene,starts:stats.sources.length,contacts:stats.contacts.length}));
    assert.ok(result.navigation.history.some(e=>e.event==='pagehide'&&e.trusted&&!e.held&&!e.pending));
    assert.deepEqual([result.navigation.total,result.navigation.pace,result.navigation.scene,result.navigation.starts,result.navigation.contacts],[countBefore,'steady','light',0,0]);
    assert.deepEqual(result.flags,{errors:[],net:[]});result.pass=true;
  }catch(e){result.error=e.stack;console.error(engine,e);process.exitCode=1}
  finally{await browser.close()}
}
Promise.all(['chromium','webkit'].map(run)).finally(()=>{
  report.pass=Object.values(report.engines).every(r=>r.pass);
  console.log(JSON.stringify(report,(_,v)=>typeof v==='number'?+v.toFixed(4):v,2));
});
