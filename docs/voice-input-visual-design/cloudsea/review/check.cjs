'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const {classify,renderAppend}=require('../../../../packages/voice-input-core/gesture');
process.chdir(path.resolve(__dirname,'..'));
const notes=[];
const log=(...args)=>{console.log(...args);notes.push(args.join(' '));};
const branches=['todo','cancel','return'];
const sample='明早六点，去山顶看日出。';
const base='带上相机和三脚架。';
const ffmpeg=(...args)=>execFileSync('ffmpeg',['-v','error','-nostdin','-xerror',...args]);
for(const branch of branches){
  const file=branch+'.mp4';
  const {streams:[v,a]}=JSON.parse(execFileSync('ffprobe',['-v','error','-of','json','-show_streams',file]));
  assert.deepEqual([v.codec_name,v.width,v.height,v.r_frame_rate,+v.nb_frames,+v.duration,a.codec_name,+a.sample_rate,+a.duration],['h264',1080,1920,'30/1',240,8,'aac',48000,8]);
  ffmpeg('-i',file,'-f','null','-');
  const sound=f=>ffmpeg('-i',f,'-map','0:a','-f','hash','-hash','sha256','-').toString();
  assert.equal(sound(file),sound('audio/'+branch+'.m4a'));
  ffmpeg('-y','-i',file,'-vf',"select='eq(n,0)+eq(n,36)+eq(n,66)+eq(n,83)+eq(n,105)+eq(n,128)+eq(n,150)+eq(n,173)+eq(n,179)+eq(n,213)',scale=324:576:flags=lanczos,tile=5x2:padding=4:color=0x0a1122",'-frames:v','1','-q:v','1','review/'+branch+'.jpg');
  log(file,'1080x1920 H264 30 fps 240 frames, 8 s, AAC 48 kHz, full decode OK, PCM matches',sound(file).trim());
}
async function check(){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({reducedMotion:'reduce'});
    const errors=[];p.on('pageerror',e=>errors.push(String(e)));
    await p.goto(pathToFileURL(path.resolve('index.html')).href);
    await p.evaluate(()=>orbReady);
    assert.equal(await p.evaluate(()=>!frame && !time && !enabled),true);
    for(const [width,height] of [[1280,800],[320,568],[390,844]]){
      await p.setViewportSize({width,height});
      const inside=await p.evaluate(()=>[...document.querySelectorAll('main,button')].every(el=>{
        const {x,y,right,bottom}=el.getBoundingClientRect();
        return x>=0 && y>=0 && right<=innerWidth+.5 && bottom<=innerHeight+.5;
      }));
      await p.screenshot({path:'review/preview-'+width+'.png'});
      log(width,height,'visible controls',inside);assert(inside);
    }
    for(const b of branches){
      const states=await p.evaluate(b=>Array.from({length:240},(_,i)=>scene(i/30,b)),b);
      let changes=0,previous='';
      for(const [i,s] of states.entries()){
        assert.equal(Boolean(s.added),b!=='cancel'&&i>=186);
        assert(!(s.caption&&s.added));assert.equal(s.todo,b==='todo'&&i>=186);
        if(s.added!==previous)changes++;
        previous=s.added;
        if(i>=30&&i<174)assert.equal(s.seconds,Math.floor((i-30)/30));
      }
      assert.equal(changes,b==='cancel'?0:1);
      assert.equal(states[150].caption,sample);assert.equal(states[97].caption,'明早六点，去山顶');
      assert.equal(states[173].intent,b==='return'?'plain':b);
      assert.equal(states.at(-1).added,b==='cancel'?'':sample);
      if(b==='todo')assert.equal(renderAppend(base,'todo',sample),'\n- [ ] '+sample+'\n');
      if(b==='return')assert.equal(renderAppend(base,'plain',sample),' '+sample);
      let prev='plain';
      for(const [i,x,y] of b==='return'?[[82,-50,0],[105,-81,0],[127,-50,0],[150,0,0]]:[[150,b==='todo'?44:0,b==='todo'?-44:-62]]){
        prev=classify(x,y,prev);assert.equal(states[i].intent,prev);
      }
      log(b,'240 simulated states OK, result transitions',changes,'final intent',prev);
    }
    const click=id=>p.locator('#'+id).click();
    await click('sound');await p.waitForFunction(()=>feedback.currentTime>.1);
    await click('play');assert(await p.evaluate(()=>!frame&&feedback.paused));
    await click('play');await p.waitForFunction(()=>!feedback.paused);
    await click('layers');assert(await p.evaluate(()=>feedback.paused&&ui.hidden));
    await click('branch');await p.waitForFunction(()=>time>=4.55);
    assert(await p.evaluate(()=>path==='cancel'&&!ui.hidden&&scene(time,path).intent==='cancel'&&!feedback.paused));
    await p.screenshot({path:'review/preview-cancel.png'});
    await p.waitForFunction(()=>time===8&&!frame);assert(await p.evaluate(()=>!scene(time,path).added));
    await click('back');await p.waitForFunction(()=>time>=3.32);
    assert(await p.evaluate(()=>path==='return'&&!feedback.paused&&scene(time,path).intent==='h1'));
    await p.waitForFunction(()=>time===8&&!frame);assert(await p.evaluate(()=>scene(time,path).intent==='plain'));
    await click('back');assert(await p.evaluate(()=>path==='todo'));
    await click('reset');await p.waitForFunction(()=>time>=4.8);
    await p.screenshot({path:'review/preview-todo.png'});
    await p.waitForFunction(()=>time===8&&!frame);assert(await p.evaluate(()=>scene(time,path).todo));
    await click('sound');assert(await p.evaluate(()=>!enabled&&feedback.paused));
    assert.deepEqual(errors,[]);
    log('Reduced motion, user-started audio, pause, play, hide UI, switch branches, restart, three endings and mute OK. No page errors.');
    fs.writeFileSync('review/check.txt',notes.join('\n')+'\n');
  }finally{await browser.close();}
}
check().catch(e=>{console.error(e);process.exitCode=1;});
