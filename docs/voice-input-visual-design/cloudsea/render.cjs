// Run with a local Playwright install, Chrome and ffmpeg. No network requests.
'use strict';
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const keys=[
  ['01-idle',0,'todo'],['02-live',3.25,'todo'],['03-todo',5,'todo'],
  ['04-cancel',5,'cancel'],['05-committed',7,'todo'],['06-cancelled',7,'cancel'],
  ['07-near',2.75,'return'],['08-far',3.5,'return'],['09-back',4.25,'return'],
  ['10-center',5,'return'],['11-plain',7,'return'],['12-guide',2.2,'todo']
];
const branches=['todo','cancel','return'];
process.chdir(__dirname);
async function still(page,branch,t,png){
  const [data,state]=await page.evaluate(([branch,t,png])=>{
    const state=paintVoice(t,8,branch);
    const ctx=window.composite.getContext('2d');
    ctx.drawImage(sky.canvas,0,0);ctx.drawImage(ui,0,0);
    return [ctx.canvas.toDataURL(png?'image/png':'image/jpeg',.985).split(',')[1],state];
  },[branch,t,png]);
  assert(!(state.added&&state.caption));
  assert.equal(Boolean(state.added),branch!=='cancel'&&t>=6.2);
  assert.equal(state.todo,branch==='todo'&&t>=6.2);
  assert.equal(state.held,t>=1&&t<5.8);
  return Buffer.from(data,'base64');
}
async function movie(page,branch){
  const dest=branch+'.mp4';
  const encoder=spawn('ffmpeg',['-v','error','-nostdin','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','pipe:0','-i','audio/'+branch+'.m4a','-map','0:v','-map','1:a','-vf','scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-preset','fast','-crf','15','-c:a','copy','-movflags','+faststart',dest],{stdio:['pipe','ignore','inherit']});
  const exit=once(encoder,'close');
  try{
    for(let i=0;i<240;i++){
      const frame=await still(page,branch,i/30,false);
      if(!encoder.stdin.write(frame))await once(encoder.stdin,'drain');
      if(i%60===0)console.log(branch,i,'/ 240');
    }
  }finally{encoder.stdin.end();}
  assert.equal((await exit)[0],0);
  console.log(dest,fs.statSync(dest).size);
}
async function main(){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>{
      const url=new URL(r.request().url());
      const relative=url.pathname.slice(1);
      if(url.origin!=='http://preview.invalid'||!['index.html','voice.js','sky.js','dawn.png','orb.svg',...branches.map(b=>'audio/'+b+'.m4a')].includes(relative))return r.abort();
      return r.fulfill({path:path.resolve(relative)});
    });
    await page.goto('http://preview.invalid/index.html?render');
    await page.evaluate(async()=>{
      await orbReady;
      window.composite=document.createElement('canvas');
      composite.width=1080;composite.height=1920;
    });
    fs.mkdirSync('frames',{recursive:true});
    for(const [name,t,branch] of keys)fs.writeFileSync('frames/'+name+'.png',await still(page,branch,t,true));
    const strip=keys.slice(0,5).map(([name])=>['-i','frames/'+name+'.png']).flat();
    execFileSync('ffmpeg',['-nostdin','-v','error','-y',...strip,'-filter_complex','hstack=inputs=5,scale=1800:640:flags=lanczos','-q:v','1','-frames:v','1','states.jpg']);
    console.log(keys.length,'screens ready');
    const args=process.argv.slice(2);
    for(const branch of branches)if(!args.length||args.includes(branch))await movie(page,branch);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
