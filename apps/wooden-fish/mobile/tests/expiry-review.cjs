'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const pw=require(path.dirname(fs.realpathSync(execFileSync('which',['playwright'],{encoding:'utf8'}).trim())));
const probe=require('./probe.cjs'),html=path.resolve(process.argv[2]);
const report={sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(html)).digest('hex')};
async function test(engine){
 const b=await pw[engine].launch({headless:true,...(engine==='chromium'?{args:['--mute-audio']}:{} )});
 try{
 const p=await b.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,permissions:[]});
 const flags=await probe(p);
 await p.goto(pathToFileURL(html).href);await p.waitForSelector('[data-ready=true]');
 await p.evaluate(async()=>{
   await ac.suspend();
   window.timeline=[{state:ac.state,at:performance.now()}];ac.onstatechange=()=>timeline.push({state:ac.state,at:performance.now()});
   window.wake=ac.resume.bind(ac);
   ac.resume=()=>new Promise(resolve=>setTimeout(()=>{timeline.push({action:"resume",at:performance.now()});resolve(wake())},350));
 });
 await p.touchscreen.tap(181,444);await p.waitForTimeout(670);
 const expired=await p.evaluate(()=>({total,timeline,first:stats.blocks.find(b=>b.peak>.04)?.at,down:stats.contacts[0]?.down,held:!!owner,voices:voices.size,mic:stats.mic,warning:$('notice').hidden?'':$('notice').textContent,
      starts:stats.sources.length,blocks:stats.blocks.length,peak:Math.max(0,...stats.blocks.map(b=>b.peak)),state:ac.state}));
 await p.evaluate(()=>ac.resume=wake);
 await p.touchscreen.tap(181,444);await p.waitForTimeout(350);
 const next=await p.evaluate(()=>({total,starts:stats.sources.length,peak:Math.max(0,...stats.blocks.map(b=>b.peak)),state:ac.state}));
 report[engine]={flags,expired,next};
 assert.deepEqual(flags,{net:[],errors:[]});
 assert.equal(expired.peak,0);
 assert.equal(expired.state,'running');
 assert.equal(expired.total,1);
 assert.ok(expired.warning&&expired.blocks);
 assert.ok(next.peak>.04&&next.total===2);
 }finally{await b.close()}
}
Promise.allSettled(['chromium','webkit'].map(test)).then(results=>{report.pass=results.every(r=>r.status==='fulfilled'); console.log(JSON.stringify(report,null,2));if(!report.pass){console.error(results);process.exitCode=1}});
