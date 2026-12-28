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
    window.audit={starts:0,ends:[],mic:0};
    navigator.mediaDevices.getUserMedia=async()=>{window.audit.mic++;throw Error('Unexpected microphone request')};
    window.__voiceInputUiTest={
      start(update){window.audit.starts++;update({phase:'recording',message:'录音中',text:'回来的路上，去花店'})},
      finish(format,interrupted){window.audit.ends.push({format,interrupted})},
    };
  });
  try {
    await page.goto(origin,{timeout:60000});
    await button('更多操作').waitFor();
    await id('cloud-local').click();
    await id('gesture-board').waitFor();
    await wait(1500);
    await page.evaluate(()=>{
      const start=performance.now(),clock=()=>Math.round(performance.now()-start);
      window.trace={frames:[],events:[],geometry:[]};
      let pointer=null;
      const box=id=>{
        const el=q(id);
        if (!el) return null;
        const {x,y,width,height}=el.getBoundingClientRect();
        return [x+width/2,y+height/2,width,height].map(n=>+n.toFixed(3));
      };
      const q=s=>document.querySelector('[data-testid="'+s+'"]');
      let all=[];
      const read=()=>{
        const anchors=[...document.querySelectorAll('[data-testid^="anchor-"]')];
        if(anchors.length===11)all=anchors;
        const visible=[...new Set([...all,...anchors])].filter(n=>n.isConnected&&+getComputedStyle(n).opacity>=.55);
        const status=q('gesture-candidate');
        const ms=clock();
        window.trace.geometry.push({ms,pointer,board:box('gesture-board'),orb:box('gesture-handle'),
          inner:box('gesture-inner-ring'),mic:box(q('cloud-mic')?'cloud-mic':'cloud-recording-mic'),
          pane:box('voice-pane'),split:box('draft-splitter'),caption:box('voice-transcript'),
          selection:status?(anchors.length===1?anchors[0].dataset.testid.slice(7):'plain'):'idle'});
        return [ms,status?status.innerText:'',visible.length,
          visible.length===1?visible[0].dataset.testid?.slice(7):'',
          Math.round(100*Number(anchors[0]?getComputedStyle(anchors[0]).opacity:0))];
      };
      const tick=()=>{window.trace.frames.push(read());requestAnimationFrame(tick)};
      tick();
      for (const k of ['pointerdown','pointerup','pointermove','gotpointercapture','lostpointercapture','pointercancel'])addEventListener(k,e=>{
        if(k==='pointerdown'||(pointer&&k==='pointermove'))pointer=[e.clientX,e.clientY];
        if(k==='pointerup'||k==='pointercancel')pointer=null;
        window.trace.events.push([clock(),k,e.clientX,e.clientY,e.target.closest?.('[data-testid]')?.dataset.testid]);
      },true);
      window.nowOffset=clock;
    });
    for(const mode of ['split','full']){
      if(mode==='full'){await button('更多操作').click();await button('全屏语音').click();await wait(420);}
      const board=await id('gesture-board').boundingBox();
      const result={mode,width,height,board,steps:[],bounds:[]};
      report.layouts.push(result);
      const x=Math.round(board.x+board.width/2),y=Math.round(board.y+board.height/2);
      const at=()=>page.evaluate(()=>window.nowOffset());
      const down=async()=>{await page.mouse.move(x,y);await page.mouse.down();await id('gesture-candidate').waitFor()};
      const up=async format=>{
        await page.mouse.up(); await id('gesture-candidate').waitFor({state:'detached'});
        assert.equal(await page.evaluate(()=>window.audit.ends.at(-1).format),format);
      };
      const go=async(k,dx,dy,rest=300)=>{
        const t=await at();
        await page.mouse.move(x+dx,y+dy);
        await page.waitForFunction(key=>{
          const a=[...document.querySelectorAll('[data-testid^="anchor-"]')];
          return key==='plain'?a.length===11:a.length===1&&a[0].dataset.testid==='anchor-'+key;
        },k,{timeout:1800});
        const ready=await at();
        // A test ID or an accessibility label alone does not establish
        // visibility. Check both independent text areas and their ancestors.
        const observe=async()=>page.evaluate(key=>{
          const visibleText=id=>{
            const node=document.querySelector('[data-testid="'+id+'"]');
            if(!node)return null;
            const range=document.createRange();
            range.selectNodeContents(node);
            const box=range.getBoundingClientRect();
            let left=Math.max(0,box.left),right=Math.min(innerWidth,box.right);
            let top=Math.max(0,box.top),bottom=Math.min(innerHeight,box.bottom),opacity=1;
            for(let p=node;p;p=p.parentElement){
              const style=getComputedStyle(p),rect=p.getBoundingClientRect();
              if(style.display==='none'||style.visibility!=='visible')return null;
              opacity*=Number(style.opacity);
              if(style.overflowX!=='visible'){left=Math.max(left,rect.left);right=Math.min(right,rect.right);}
              if(style.overflowY!=='visible'){top=Math.max(top,rect.top);bottom=Math.min(bottom,rect.bottom);}
            }
            if(right<=left||bottom<=top||opacity<.95)return null;
            return {text:node.innerText.trim(),opacity,width:right-left,height:bottom-top};
          };
          return {caption:visibleText('voice-transcript-caption'),status:visibleText('gesture-candidate'),
            label:key==='plain'?null:visibleText('anchor-'+key)};
        },k);
        const immediate=await observe();
        await wait(rest);
        const settled=await observe();
        result.steps.push({k,dx,dy,t,ready,immediate,settled});
        for(const sample of [immediate,settled]){
          assert.equal(sample.caption?.text,'回来的路上，去花店');
          assert.ok(sample.status?.text,k+' release action not visible');
          if(k!=='plain')assert.ok(sample.label?.text,k+' selected label not visible');
        }
        if(process.env.CLOUD_LABEL_SHOTS==='1')await page.screenshot({
          path:path.join(root,[width,mode,result.steps.length,k].join('-')+'.png')});
      };
      const hold=async(k,points)=>{
        const start=await at();
        for (const [dx,dy] of points){await page.mouse.move(x+dx,y+dy);await wait(32)}
        const end=await at();
        const frames=await page.evaluate(([a,b])=>window.trace.frames.filter(f=>f[0]>=a&&f[0]<=b),[start,end]);
        result.bounds.push({k,start,end,frames:frames.length,errors:frames.filter(f=>k==='plain'?f[2]!==11:f[2]!==1||f[3]!==k)});
        assert.ok(frames.length>2);
        assert.deepEqual(result.bounds.at(-1).errors,[]);
      };
      const zig=(a,b)=>Array.from({length:12},(_,i)=>i%2?a:b);
      result.continuous=await at();
      await down();await wait(580);
      await hold('plain',zig([26,1],[24,-1]));
      await go('h3',53,0);await hold('h3',zig([72,1],[74,-1]));
      await go('h4',86,0);await hold('h4',zig([68,1],[76,-1]));
      await go('h3',65,0);await hold('h3',zig([54,20],[54,25]));
      await go('bold',54,32);await hold('bold',zig([54,21],[54,24]));
      await go('nn',0,108);await hold('nn',zig([0,93],[0,101]));
      await go('nl',0,86);await go('plain',0,0);await go('h2',-54,0);await go('h1',-86,0);
      await go('list',-62,-62);await go('cancel',0,-82);await hold('cancel',zig([31,-72],[26,-72]));
      await go('todo',62,-62);await go('quote',-62,62);await go('plain',0,0);await go('cancel',0,-82);
      await up('cancel');await wait(360);
      result.rapid=await at();
      // Intentional re-press stress. Keep these events separate from one continuous hold.
      for(const [k,dx,dy] of cases){
        await down();await page.mouse.move(x+dx,y+dy);
        await id('anchor-'+k).waitFor();
        await wait(64);
        await up(k);await wait(60);
      }
      result.end=await at();await wait(420);
      result.settled=await at();
      const stats=await page.evaluate(({rapid,end,continuous})=>{
        const {frames,events}=window.trace;
        const ranges=events.filter(e=>e[0]>=rapid&&e[0]<end&&e[1]==='pointerdown').map(d=>{
          const next=events.find(e=>e[0]>=d[0]&&e[1]==='pointermove');
          return {start:d[0],ms:next[0]-d[0]};
        });
        const count=(a,b)=>frames.filter(f=>f[0]>=a&&f[0]<b&&f[2]>=8).length;
        const rapidPresses=ranges.filter(r=>r.ms<60);
        const briefFlashes=rapidPresses.filter(r=>count(r.start,r.start+r.ms)>0);
        return {ranges,briefFlashes,rapidGuideFrames:count(rapid,end),heldGuideFrames:count(continuous,rapid)};
      },result);
      result.stats=stats;
      assert.equal(stats.ranges.length,11);assert.ok(stats.heldGuideFrames>0);
      assert.ok(stats.ranges.some(r=>r.ms<60),'no brief re-press recorded');
      assert.deepEqual(stats.briefFlashes,[]);
      save();
    }
    report.audit=await page.evaluate(()=>window.audit);
    assert.equal(report.audit.mic,0);assert.equal(report.audit.starts,24);
    assert.equal(report.audit.ends.length,24);assert.deepEqual(report.errors,[]);
    for(const layout of report.layouts){
      const sample=await page.evaluate(([start,end])=>window.trace.geometry.filter(f=>f.ms>=start&&f.ms<=end),[layout.continuous,layout.settled]);
      const [x,y]=sample[0].board;
      const max=fn=>+Math.max(...sample.map(fn)).toFixed(3);
      const radius=([u,v])=>Math.hypot(u-x,v-y);
      layout.geometry={frames:sample.length,center:[x,y],boardDrift:max(f=>radius(f.board)),orbDrift:max(f=>radius(f.orb)),
        micDrift:max(f=>radius(f.mic)),maxWidthStep:max((f,i)=>i?Math.abs(f.orb[2]-sample[i-1].orb[2]):0)};
      console.log(layout.mode,layout.geometry);
    }
    for(const {geometry:g} of report.layouts){
      assert.ok(g.boardDrift<=.5&&g.orbDrift<=.5&&g.micDrift<=.5,JSON.stringify(g));
    }
    report.pass=true;
  }catch(e){report.failure=String(e.stack);await snap('failure');throw e;}
  finally{
    const trace=await page.evaluate(()=>window.trace);
    if(trace)fs.writeFileSync(path.join(root,'trace.json'),JSON.stringify(trace));
    await context.close();save();
  }
}
// A runner can inject a dedicated browser it already owns.
module.exports={run};
if(require.main===module)(async()=>{
 const browser=await chromium.launch();
 try{await run(browser,390,844);console.log('PASS stability',report.layouts.map(x=>[x.mode,x.bounds.length,x.steps.length]))}
 finally{await browser.close()}
})();
