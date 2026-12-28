// Isolated Playwright Chromium + WebKit. No user profile, no microphone, no speaker output.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{execFileSync}=require('node:child_process');
const pw=require(path.dirname(fs.realpathSync(execFileSync('which',['playwright'],{encoding:'utf8'}).trim())));
const probe=require('./probe.cjs');
const root=path.resolve(__dirname,'..'), proof=path.join(root,'proof');
fs.mkdirSync(proof,{recursive:true});
const pagePath=path.join(root,'index.html'),file=pathToFileURL(pagePath).href;
const sha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(pagePath)).digest('hex');
const cases=[
  ['stone',273,659,78,667,308,699,78,705,188,548],
  ['light',269,665,85,671,303,704,85,710,187,519],
  ['ai-stone',273,659,78,667,308,699,78,705,188,548],
  ['ai-light',269,665,85,671,303,704,85,710,187,519],
  ['front',303,633,69,641,332,665,69,675,195,674]
];
const report={sha256,time:new Date().toISOString(),engines:[],runs:[],method:'Local single-file. Isolated mobile emulation. Audio observed after master gain. Hardware output routed through zero gain. No device or physical listening.'};
const wait=(p,t=120)=>p.waitForTimeout(t);
const state=p=>p.evaluate(()=>({
  scene:prefs.scene,prefs:{...prefs},total,contacts:stats.contacts.length,sources:stats.sources.length,
  live:stats.live,buffers:buffers.size,mic:stats.mic,open:dialog.open,focus:document.activeElement.id,
  playing:!!last?.preview,muted:muted(),countLabel:$('total').hidden?null:$('total').textContent,
  warning:['notice','audioNotice'].map(id=>$(id).hidden?'':$(id).textContent).join(''),
  gain:master?.gain.value??null
}));
const noEffect=(a,b,why)=>{
  for(const key of ['total','sources','contacts'])assert.equal(b[key],a[key],why+': '+key);
  assert.equal(b.warning,'',why+' warning');
};
const peak=p=>p.evaluate(()=>Math.max(0,...stats.blocks.slice(-5).map(b=>b.peak)));
const source=p=>p.evaluate(()=>stats.sources.at(-1));
const lastContact=p=>p.evaluate(()=>stats.contacts.at(-1));
const tap=(p,id)=>p.locator(id).tap();
const scene=(p,k)=>tap(p,'[name="scene"][value="'+k+'"]');
const tone=(p,k)=>tap(p,'[name="tone"][value="'+k+'"]');
async function open(p){
  await tap(p,'#open');await p.locator('#settings').waitFor();await p.evaluate(()=>Promise.all($('sheet').getAnimations().map(a=>a.finished)));
}
async function close(p){
  await tap(p,'#done');await p.locator('#settings').waitFor({state:'hidden'});
  assert.equal((await state(p)).focus,'open');
}
async function geometry(p,group){
  const result=await p.evaluate(()=>{
    const boxes=[...document.querySelectorAll(dialog.open?'dialog button,dialog input':'main button')].filter(el=>el.getClientRects().length).map(el=>{
      const {width,height,left,right,top,bottom}=el.getBoundingClientRect();
      return {name:el.id||el.value,width,height,left,right,top,bottom};
    });
    return {boxes,overflowX:document.documentElement.scrollWidth-innerWidth,scroll:dialog.open?$('options').scrollHeight-$('options').clientHeight:0};
  });
  assert.equal(result.overflowX,0);assert.equal(result.scroll,0);
  for(const box of result.boxes){
    assert.ok(box.width>=43.99&&box.height>=43.99,group+' tiny '+JSON.stringify(box));
    assert.ok(box.left>=-.1&&box.right<=p.viewportSize().width+.1&&box.top>=-.1&&box.bottom<=p.viewportSize().height+.1,group+' overflow '+JSON.stringify(box));
  }
  return {group,count:result.boxes.length,minSize:Math.min(...result.boxes.flatMap(b=>[b.width,b.height])),scroll:result.scroll};
}
async function setup(b,engine,width,height,reduced){
  const viewport={width,height};
  const p=await b.newPage({offline:engine==='chromium',permissions:[],isMobile:true,hasTouch:true,viewport,screen:viewport,
    deviceScaleFactor:1,reducedMotion:reduced?'reduce':'no-preference'});
  p.setDefaultTimeout(6500);
  await p.route(/^https?:/,route=>route.abort());
  const flags=await probe(p);
  await p.goto(file);await p.locator('body[data-ready=true]').waitFor({timeout:14000});
  return {p,flags};
}
async function run(b,engine,width,height){
  const reduced=width===320, tag=[engine,width].join('-');
  const row={tag,width,height,reduced,checks:[],shots:[],dimensions:[],taps:[],previews:[]};
  report.runs.push(row);
  const {p,flags}=await setup(b,engine,width,height,reduced);
  row.flags=flags;
  const screenshot=async name=>{
    if(engine==='webkit'&&width!==320)return;

    const out=tag+'-'+name+'.png';
    await wait(p,245);await p.screenshot({path:path.join(proof,out)});row.shots.push(out);
  };
  const check=label=>{row.checks.push(label);console.log(tag,label)};
  const tapPoint=async(x,y,kind,muted=false)=>{
    const scale=Math.min(width/390,height/844);
    const before=await state(p);
    const X=width/2+(x-195)*scale,Y=height/2+(y-422)*scale;
    await p.touchscreen.tap(X,Y);
    await p.waitForFunction(n=>stats.contacts.length>n,before.contacts);
    await wait(p,muted?200:105);
    const after=await state(p),event=await lastContact(p),src=await source(p),max=await peak(p);
    row.taps.push({x:X,y:Y,kind,event,source:muted?null:src,peak:max});
    assert.equal(after.contacts,before.contacts+1);
    assert.equal(after.sources,before.sources+(muted?0:1),'unexpected sound at '+X+','+Y+' '+JSON.stringify(after));
    assert.equal(after.total,before.total+(kind==='wood'?1:0));
    assert.equal(event.kind,kind);assert.equal(event.muted,muted);
    assert.equal(event.tone,kind==='bowl'?before.prefs.tone:kind);
    if(muted)assert.equal(max,0);
    else{
      assert.ok(max>.00001,'zero peak '+JSON.stringify(row.taps.at(-1)));
      assert.equal(src.sample,event.tone);assert.ok(Math.abs(src.duration-await p.evaluate(k=>buffers.get(k).duration,event.tone))<.001);
    }
    if(reduced){assert.equal(event.notes,0);assert.equal(event.rendered,false)}
  };
  try{
    await wait(p);const init=row.initial=await state(p);
    assert.deepEqual(init.prefs,{scene:'stone',tone:'warm',volume:65,quiet:false,count:true,pace:'slow'});
    assert.equal(init.scene,'stone');assert.equal(init.total,0);assert.equal(init.live,1);assert.equal(init.sources,0);
    assert.equal(init.buffers,6);assert.equal(init.countLabel,null);
    assert.equal(await p.title(),'木鱼');
    row.dimensions.push(await geometry(p,'stage'));
    row.stageTree=await p.locator('body').ariaSnapshot();
    await screenshot('home');
    check('silent startup, defaults, six decoded samples');
    await open(p);row.settingsTree=await p.locator('#settings').ariaSnapshot();
    row.dimensions.push(await geometry(p,'appearance'));await screenshot('settings');
    const cards=p.locator('[name=scene]');
    assert.deepEqual(await cards.evaluateAll(els=>els.map(el=>el.value)),['stone','light','front','ai-stone','ai-light']);
    const labels=await p.locator('#skins label').allInnerTexts();
    assert.deepEqual(labels,['静坐','流光','窗下','雕塑许愿','光体许愿']);
    assert.equal(await p.locator('#skins input:disabled').count(),0);
    assert.doesNotMatch(await p.locator('dialog').innerText(),/待接入|AI\s*许愿/);
    const dimensions=await cards.evaluateAll(els=>els.map(e=>[e.offsetWidth,e.offsetHeight]));
    assert.ok(dimensions.every(([w,h])=>Math.abs(w-dimensions[0][0])<=1&&h===dimensions[0][1]));
    check('five enabled peer cards, no status rows');
    await scene(p,'light');await scene(p,'front');await scene(p,'stone');
    await tap(p,'#counting');await tap(p,'#counting');
    await tone(p,'deep');await tone(p,'clear');await tone(p,'warm');
    await tap(p,'#quiet');assert.ok(await p.locator('#try').isDisabled());
    await tap(p,'#quiet');await close(p);await wait(p);
    const after=await state(p);noEffect(init,after,'settings only');assert.equal(after.live,1);
    assert.equal(after.countLabel,null);
    check('touch only settings, switch skins, tones, mute, close, no source or contact');
    await tapPoint(78,705,'bowl');
    await tapPoint(308,699,'bell');
    await tapPoint(188,548,'wood');
    assert.equal((await state(p)).countLabel,'1 次');
    await screenshot('count');
    check('default warm bowl, bell and wood isolated');
    for(const [key,bx,by,ex,ey,cx,cy,px,py,wx,wy] of cases){
      const before=await state(p);
      await open(p);await scene(p,key);await close(p);await wait(p);
      noEffect(before,await state(p),'apply skin '+key);
      assert.equal((await state(p)).scene,key);
      if(engine==='chromium'&&key!=='stone')await screenshot(key);
      const actual=await p.evaluate(()=>({
        scene:play.dataset.theme,layer:lighting.canvas.dataset.theme,ambient:$('atmos').childElementCount,
        strength:lighting.canvas.dataset.strength,checked:document.querySelector('[name=scene]:checked').value,
        width:frames[prefs.scene].naturalWidth,height:frames[prefs.scene].naturalHeight
      }));
      assert.equal(actual.scene,key);assert.equal(actual.checked,key);assert.equal(actual.layer,key);
      assert.equal(actual.ambient,1);assert.equal(actual.strength,'medium');
      assert.equal(actual.width,780);assert.equal(actual.height,1688);
      const prior=await state(p);
      await p.reload();await p.waitForSelector('[data-ready=true]');await wait(p);
      const next=await state(p);
      assert.equal(next.scene,key);assert.deepEqual(next.prefs,prior.prefs);
      assert.equal(next.total,prior.total);assert.equal(next.sources,0);assert.equal(next.contacts,0);
      (row.restoredSkins??=[]).push(actual);
      await tapPoint(bx,by,'bell');await tapPoint(ex,ey,'wood');
      await tapPoint(cx,cy,'bell');await tapPoint(px,py,'bowl');await tapPoint(wx,wy,'wood');
    }
    check('audit crossbar and empty floor plus instrument centers, all skins');
    await open(p);
    const measure=async()=>{
      const mark=await p.evaluate(()=>stats.blocks.length);
      await tap(p,'#try');await wait(p,380);
      const result=await p.evaluate(mark=>({gain:master.gain.value,peak:Math.max(...stats.blocks.slice(mark).map(b=>b.peak)),name:stats.sources.at(-1).sample}),mark);
      await tap(p,'#try');await wait(p,250);
      return result;
    };
    row.reference=await measure();
    const vol=await p.locator('#vol').boundingBox();
    await p.touchscreen.tap(vol.x+12+(vol.width-24)*.31,vol.y+vol.height/2);
    await wait(p);row.lowVolume=await state(p);
    assert.ok(Math.abs(row.lowVolume.prefs.volume-31)<=2,JSON.stringify(row.lowVolume));
    row.quieter=await measure();
    assert.ok(Math.abs(row.quieter.gain-row.lowVolume.prefs.volume/100)<.005,JSON.stringify(row.quieter));
    assert.equal(row.reference.name,'warm');assert.equal(row.quieter.name,'warm');
    assert.ok(Math.abs(row.quieter.peak/row.reference.peak-row.lowVolume.prefs.volume/65)<.015,JSON.stringify([row.reference,row.quieter]));
    await p.locator('#vol').focus();await p.keyboard.press('ArrowRight');await wait(p);
    assert.equal((await state(p)).prefs.volume,row.lowVolume.prefs.volume+1);
    await p.keyboard.press('Home');assert.ok(await p.locator('#try').isDisabled());
    await p.keyboard.press('End');await wait(p);assert.equal((await state(p)).prefs.volume,100);
    await p.touchscreen.tap(vol.x+12+(vol.width-24)*.37,vol.y+vol.height/2);await wait(p);
    assert.ok(Math.abs((await state(p)).prefs.volume-37)<=2);
    check('touch volume, keyboard steps, zero disables preview and 100 restores');
    for(const name of ['warm','clear','bowl','deep']){
      const a=await state(p);
      await tone(p,name);await wait(p);noEffect(a,await state(p),'tone change');
      await tap(p,'#try');await wait(p,240);
      const now=await state(p),src=await source(p),max=await peak(p);
      row.previews.push({name,src,max});
      assert.equal(now.sources,a.sources+1);assert.equal(now.contacts,a.contacts);
      assert.equal(now.total,a.total);assert.ok(now.playing);assert.ok(max>0);
      assert.equal(src.sample,name);assert.ok(Math.abs(src.duration-await p.evaluate(k=>buffers.get(k).duration,name))<.001);
      if(name!=='deep'){
        await tap(p,'#try');await wait(p,220);
        assert.equal((await state(p)).playing,false);assert.equal(await peak(p),0);
      }
    }
    const during=await state(p);await close(p);await wait(p,275);
    noEffect(during,await state(p),'close preview');assert.equal(await peak(p),0);
    check('four intentional previews, stop and dismiss, zero residual signal');
    const before=await state(p);
    await open(p);await tap(p,'#counting');await close(p);
    assert.equal((await state(p)).countLabel,null);
    await open(p);await tap(p,'#counting');await tap(p,'#quiet');
    await p.touchscreen.tap(6,6);await wait(p,185);
    assert.equal((await state(p)).open,false);noEffect(before,await state(p),'backdrop close');
    assert.equal((await state(p)).countLabel,before.total+' 次');
    await tapPoint(195,674,'wood',true);await tapPoint(69,675,'bowl',true);await tapPoint(332,665,'bell',true);
    check('counter hide/show, outside tap dismiss, mute all instruments while counting wood');
    const saved=row.saved=await state(p);
    await p.reload();await p.locator('body[data-ready=true]').waitFor({timeout:14000});await wait(p);
    const restored=row.restored=await state(p);
    assert.deepEqual(restored.prefs,saved.prefs);assert.equal(restored.scene,'front');
    assert.equal(restored.total,saved.total);assert.equal(restored.live,0);assert.equal(restored.sources,0);
    check('reload restores skin, tone, level, mute, count visibility and same-tab count');
    await p.keyboard.press(engine==='webkit'?'Alt+Tab':'Tab');assert.equal((await state(p)).focus,'hit');
    assert.equal(await p.evaluate(()=>getComputedStyle($('play'),'::after').content),'""');
    await p.keyboard.press('Enter');await wait(p,150);assert.equal((await state(p)).total,saved.total+1);
    await p.keyboard.press(engine==='webkit'?'Alt+Tab':'Tab');assert.equal((await state(p)).focus,'bowl');await p.keyboard.press('Space');await wait(p);
    await p.keyboard.press(engine==='webkit'?'Alt+Tab':'Tab');assert.equal((await state(p)).focus,'bell');await p.keyboard.press('Enter');await wait(p);
    await p.keyboard.press(engine==='webkit'?'Alt+Tab':'Tab');assert.equal((await state(p)).focus,'open');
    const prev=await state(p);
    await p.keyboard.press('Enter');await wait(p,240);
    assert.equal((await state(p)).focus,'done');
    await p.keyboard.press('Shift+Tab');assert.equal((await state(p)).focus,'counting');
    await p.keyboard.press(engine==='webkit'?'Alt+Tab':'Tab');assert.equal((await state(p)).focus,'done');
    await p.keyboard.press(engine==='webkit'?'Alt+Tab':'Tab');
    assert.equal(await p.evaluate(()=>document.activeElement.name),'scene');
    await p.keyboard.press('ArrowLeft');assert.equal((await state(p)).scene,'light');
    await p.keyboard.press('Escape');await wait(p);const back=await state(p);
    assert.equal(back.open,false);assert.equal(back.focus,'open');
    noEffect(prev,back,'keyboard dialog');
    await p.keyboard.press('Space');await wait(p,245);await p.keyboard.press('Enter');await wait(p);
    assert.equal((await state(p)).open,false);noEffect(prev,await state(p),'keyboard done');
    check('keyboard all instruments, dialog focus loop, skin arrows, Escape, restore and Done');
    await open(p);await tap(p,'#quiet');await close(p);await wait(p,240);
    assert.equal((await state(p)).sources,0);
    await tapPoint(85,710,'bowl');
    check('unmute no replay, deep bowl after reload');
    const n=await state(p);
    await p.mouse.move(width/2,height*.45);await p.mouse.down();await p.mouse.move(width/2,height*.62,{steps:4});await p.mouse.up();await wait(p);
    const dragged=await state(p);
    assert.equal(dragged.contacts,n.contacts+1);
    await p.mouse.move(width/2,height*.45);await p.mouse.down();await wait(p,400);
    assert.equal((await state(p)).contacts,n.contacts+2);
    await p.mouse.up();await wait(p,180);
    assert.equal((await state(p)).contacts,n.contacts+2);
    for(let i=0;i<10;i++)await p.touchscreen.tap(width/2,height*.55);
    await wait(p,200);assert.equal((await state(p)).total,n.total+12);assert.equal((await state(p)).sources,n.sources+12);
    check('down is final, drag stops repeats, up never adds a strike, rapid touch 10/10');
    row.race=await p.evaluate(async()=>{
      const results=[];
      for(const kind of ['bowl','bell','wood']){
        for(const direction of ['muted-down','mute-unmute','mute','open-dismiss']){
          const before=stats.sources.length,t=total;
          if(direction==='muted-down'){prefs.quiet=true;sync()}
          tap(kind);
          if(direction==='mute-unmute'||direction==='mute'){prefs.quiet=true;sync()}
          if(direction==='open-dismiss'){openSettings();closeSettings()}
          if(direction!=='mute'){prefs.quiet=false;sync()}
          await new Promise(resolve=>setTimeout(resolve,180));
          results.push({kind,direction,sources:stats.sources.length-before,count:total-t});
          prefs.quiet=false;sync();
        }
      }
      return results;
    });
    for(const r of row.race){
      assert.equal(r.sources,+(r.kind==='wood'&&r.direction!=='muted-down'),JSON.stringify(r));
      assert.equal(r.count,+(r.kind==='wood'));
    }
    check('white-box mute permission, metal queue and immediate wood, no replay');
    if(reduced){
      assert.equal(await p.evaluate(()=>getComputedStyle($('atmos')).display),'none');
      assert.equal(await p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length),0);
      check('reduced motion no moving wood, notes, or idle animations');
    }
    await p.setViewportSize({width:568,height:320});await wait(p);
    await open(p);await wait(p,240);
    row.dimensions.push(await geometry(p,'landscape'));await screenshot('landscape');
    assert.ok(await p.locator('#done').isVisible());
    const pos=await p.locator('#done').boundingBox();
    assert.ok(pos.y>=0&&pos.y+pos.height<=320);
    await close(p);
    check('short landscape fits one screen, Done stays reachable');
    row.final=await state(p);assert.equal(row.final.mic,0);assert.deepEqual(flags,{errors:[],net:[]});
    row.status='PASS';
  }catch(err){
    row.error=err.stack;
    row.snapshot=await state(p).catch(()=>null);
    row.body=await p.locator('body').ariaSnapshot().catch(()=>null);
    console.error(tag,err.message.slice(0,500),row.snapshot);
  }finally{await p.close()}
}
(async()=>{
 for(const engine of process.argv.slice(2).length?process.argv.slice(2):['chromium','webkit']){
  const b=await pw[engine].launch({headless:true,...(engine==='chromium'?{args:['--mute-audio','--disable-background-networking','--autoplay-policy=user-gesture-required']}:{})});
  report.engines.push({engine,version:b.version()});
  try{
    for(const [width,height] of [[390,844],[320,568]]){
      await run(b,engine,width,height);
      fs.writeFileSync(path.join(proof,process.argv[2]?'tests-'+process.argv[2]+'.json':'tests.json'),JSON.stringify(report,null,2)+'\n');
    }
  }finally{await b.close()}
 }
 if(report.runs.some(row=>row.status!=='PASS'))process.exitCode=1;
 else console.log(report.runs.length,'PASS');
})().catch(err=>{console.error(err);process.exitCode=1});
