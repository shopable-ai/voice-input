'use strict';
// Independent first gesture per document, no preview or programmatic unlock.
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
const pw=require(path.dirname(fs.realpathSync(execFileSync('which',['playwright'],{encoding:'utf8'}).trim())));
const probe=require('./probe.cjs'),file=path.resolve(__dirname,'../index.html');
const report={sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'),time:new Date().toISOString(),engines:{}};
const out=path.resolve(__dirname,'../proof');
fs.mkdirSync(out,{recursive:true});
function p95(rows,key){return rows.map(r=>r[key]).sort((a,b)=>a-b)[Math.ceil(rows.length*.95)-1]}
async function measure(engine){
  const browser=await pw[engine].launch({headless:true,...(engine==='chromium'?{args:['--mute-audio','--disable-background-networking','--autoplay-policy=user-gesture-required']}:{})});
  const result=report.engines[engine]={version:browser.version()};
  try{
    for(const kind of ['touch','mouse']){
      const runs=[];
      const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,permissions:[]});
      await p.route(/^https?:/,r=>r.abort());
      const flags=await probe(p);
      for(let i=0;i<20;i++){
        if(!i)await p.goto(pathToFileURL(file).href);else await p.reload();
        await p.waitForSelector('[data-ready=true]');
        const before=await p.evaluate(()=>{
          pad.addEventListener('pointerdown',e=>{
            window.down={time:performance.now(),trusted:e.isTrusted,type:e.pointerType};
          },{once:true,capture:true});
          pad.addEventListener('pointerdown',()=>{down.end=performance.now();down.count=total;down.nodes=stats.sources.length},{once:true});
          return {total,ac:ac.state,starts:stats.sources.length};
        });
        assert.equal(before.starts,0);
        if(kind==='touch')await p.touchscreen.tap(192,515);else await p.mouse.click(192,515);
        await p.waitForFunction(()=>stats.blocks.some(b=>b.peak>.04),null,{timeout:1500});
        await p.waitForTimeout(70);
        const row=await p.evaluate(()=>({
          ...down,start:stats.sources[0].at-down.time,contact:stats.contacts[0].at-down.time,
          callback:stats.blocks.find(b=>b.peak>.04).at-down.time,sampleRate:stats.rate,
          starts:stats.sources.length,contacts:stats.contacts.length,mic:stats.mic
        }));
        assert.deepEqual([row.trusted,row.type,row.nodes,row.starts,row.contacts,row.count,row.mic],[true,kind,1,1,1,before.total+1,0]);
        assert.ok(row.start<=row.end-row.time&&row.contact<=row.end-row.time);
        runs.push(row);
      }
      await p.close();assert.deepEqual(flags,{errors:[],net:[]});
      result[kind]={runs,p95:Object.fromEntries(['start','contact','callback'].map(k=>[k,p95(runs,k)]))};
      console.log(engine,kind,result[kind].p95);
    }
  }finally{await browser.close()}
}
Promise.all(['chromium','webkit'].map(measure)).then(()=>{
  fs.writeFileSync(path.join(out,'first.json'),JSON.stringify(report,(_,v)=>typeof v==='number'?+v.toFixed(3):v,2)+'\n');
}).catch(e=>{console.error(e);process.exitCode=1});
