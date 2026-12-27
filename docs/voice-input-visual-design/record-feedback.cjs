// Chromium, offline. Tee the actual speaker-bound signal after the gain ramp.
// The worklet has silent output. It cannot read the microphone or system audio.
'use strict';
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { chromium } = require('playwright');
const out = resolve(process.argv[2]);
mkdirSync(out, {recursive:true});

async function monitor() {
  const context = window.audio;
  const code = 'class Meter extends AudioWorkletProcessor {' +
    ' process([input], [output]) {this.port.postMessage([currentFrame,input[0] || output[0],input[1] || output[0]]);return true;}' +
    '} registerProcessor("meter",Meter)';
  await context.audioWorklet.addModule('data:text/javascript,'+encodeURIComponent(code));
  const meter = new AudioWorkletNode(context, 'meter', {channelCount:2,channelCountMode:'explicit'});
  meter.connect(context.destination);
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function(dest,...args) {
    if (dest === context.destination) connect.call(this,meter);
    return connect.call(this,dest,...args);
  };
  window.framesPCM = [];
  window.attacks = [];
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function(...args) {
    attacks.push(Math.max(args[0] || 0, context.currentTime));
    return start.apply(this,args);
  };
  meter.port.onmessage = ({data}) => framesPCM.push(data);
}

function wave(pcm,rate) {
  const data = Buffer.alloc(44+pcm.length*2);
  data.write('RIFF'); data.writeUInt32LE(data.length-8,4); data.write('WAVEfmt ',8);
  data.writeUInt32LE(16,16); data.writeUInt16LE(1,20); data.writeUInt16LE(2,22);
  data.writeUInt32LE(rate,24); data.writeUInt32LE(rate*4,28);
  data.writeUInt16LE(4,32); data.writeUInt16LE(16,34);
  data.write('data',36); data.writeUInt32LE(pcm.length*2,40);
  pcm.forEach((x,i)=>data.writeInt16LE(x,44+2*i));
  return data;
}

// Optional exact-viewport screencast. Match the browser frame timestamps to
// the same start as the PCM, holding each frame until its successor arrives.
async function video(page) {
  const session=await page.context().newCDPSession(page);
  const frames=[];
  session.on('Page.screencastFrame',({data,metadata,sessionId})=>{
    frames.push({at:metadata.timestamp*1000,image:Buffer.from(data,'base64')});
    void session.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
  });
  await session.send('Page.startScreencast',{format:'jpeg',quality:94});
  return async (start,duration)=>{
    await session.send('Page.stopScreencast');
    await session.detach();
    assert.ok(frames.length && frames[0].at<=start && frames.at(-1).at>start+duration-250);
    const input=[];
    for(let i=0,j=0;i<Math.ceil(duration*25/1000);i++) {
      while (frames[j+1]?.at<=start+i*40) j++;
      input.push(frames[j].image);
    }
    const proc=spawnSync('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','25','-i','pipe:0',
      '-i',join(out,'gesture.wav'),'-c:v','libx264','-pix_fmt','yuv420p','-crf','17','-c:a','aac','-b:a','128k',
      '-movflags','+faststart','-shortest',join(out,'gesture.mp4')],{input:Buffer.concat(input)});
    if (proc.error) throw proc.error;
    assert.equal(proc.status,0,proc.stderr.toString());
  };
}
async function record(page) {
  await page.addInitScript(()=>{
    window.AudioContext = class extends AudioContext {
      constructor(...args) { super(...args); window.audio=this; }
    };
  });
  await page.goto(pathToFileURL(join(__dirname,'preview.html')).href);
  const wait=ms=>page.waitForTimeout(ms);
  assert.equal(await page.evaluate(()=>!!window.audio),false);
  await page.tap('#settings'); await page.tap('#tabs button:nth-child(3)');
  // Initialize the worklet, then return to the first piece without replaying it.
  await page.tap('#tryFeedback');
  await page.waitForFunction(()=>window.audio?.state==='running');
  for (let i=0;i<3;i++) await page.tap('#feedbackDemo .nextSong');
  await page.evaluate(monitor);
  await page.waitForFunction(()=>framesPCM.length>=100);
  async function begin() {
    return page.evaluate(()=>{
      window.attacks=[]; window.framesPCM=[];
      return {time:audio.currentTime,wall:Date.now(),rate:audio.sampleRate};
    });
  }
  async function save(name, start, count) {
    const {rate}=start;
    const {samples,notes,clipped}=await page.evaluate(begin=>{
      const pcm=[];
      for (const [frame,left,right] of framesPCM) {
        if (frame<begin) continue;
        if (frame!==begin+pcm.length/2) throw Error('Incomplete PCM timeline at '+(begin+pcm.length/2)+' received '+frame);
        for(let i=0;i<left.length;i++) pcm.push(Math.round(left[i]*32767),Math.round(right[i]*32767));
      }
      const bytes = new Uint8Array(new Int16Array(pcm).buffer);
      const chunks=[];
      for(let i=0;i<bytes.length;i+=8192) chunks.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
      return {samples:btoa(chunks.join('')),notes:attacks.map(t=>Math.round(1000*(t-begin/audio.sampleRate))),
        clipped:pcm.some(x=>Math.abs(x)>=32767)};
    },Math.round(start.time*rate));
    const bytes=Buffer.from(samples,'base64');
    const pcm=new Int16Array(bytes.buffer,bytes.byteOffset,bytes.length/2);
    let peak=0,gap=0,longest=0,stereo=false;
    for(let i=0;i<pcm.length;i+=2) {
      const a=Math.max(Math.abs(pcm[i]),Math.abs(pcm[i+1]));
      peak=Math.max(peak,a);
      if (pcm[i]!==pcm[i+1]) stereo=true;
      if (i/2>rate*(notes[0]+30)/1000 && i/2<rate*notes.at(-1)/1000) {
        gap=a<16?gap+1:0;
        longest=Math.max(longest,gap);
      }
    }
    const stats={rate,durationMs:Math.round(pcm.length*500/rate),peak:peak/32767,stereo,
      gapMs:Math.round(longest*10000/rate)/10,notes};
    console.log(name,stats);
    assert.equal(notes.length,count);
    assert.ok(!clipped && stereo && peak>3000 && peak<32767 && stats.gapMs<40);
    assert.ok(stats.durationMs-notes.at(-1)>1750);
    writeFileSync(join(out,name+'.wav'),wave(pcm,rate));
    writeFileSync(join(out,name+'.json'),JSON.stringify(stats,null,2)+'\n');
    return stats.durationMs;
  }
  if(process.argv.includes('--songs')) {
    for(let i=1;i<=3;i++) {
      const start=await begin();
      await page.tap('#feedbackDemo .listen');
      await page.waitForFunction(()=>document.querySelector('#feedbackDemo .listen').textContent==='试听整曲',null,{timeout:15000});
      assert.equal(await page.locator('#text p').count(),0);
      assert.ok((await page.innerText('#feedbackDemo .piece span')).endsWith('0 / 24 拍'));
      await save('piece-'+i,start,24);
      await page.tap('#feedbackDemo .nextSong');
    }
  }
  await page.tap('#exit');
  const saveVideo=process.argv.includes('--video') && await video(page);
  await wait(400);
  const start=await begin();
  const b=await page.locator('#hold').boundingBox();
  const move=(x,y=0)=>page.mouse.move(b.x+b.width/2+x,b.y+b.height/2+y);
  await move(0); await wait(500); await page.mouse.down();
  for(const [x,y,ms] of [[-46,0,380],[-100,0,265],[0,0,340],[49,0,420],[100,0,260],
    [59,59,320],[0,70,420],[-59,59,260],[0,0,320],[59,-59,420]]) {
    await wait(ms); await move(x,y);
  }
  await wait(370); await page.mouse.up();
  await wait(290); await page.tap('#tap'); await wait(930); await page.tap('#hold');
  await wait(1100);
  assert.deepEqual(await page.locator('#text p').allTextContents(),['☐ 明早六点，去山顶看日出。','带上相机和三脚架。']);
  assert.ok(await page.isHidden('#overlay'));
  const duration=await save('gesture',start,12);
  if (saveVideo) await saveVideo(start.wall,duration);
}
let browser;
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
  try { await browser?.close(); } finally { process.exit(130); }
});
(async()=>{
  browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await record(page);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
