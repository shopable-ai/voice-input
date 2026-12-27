// node review-feedback.cjs <fresh directory> --cat
// Reuse the native audio probe. Save the exact mono buffers at their scheduled
// offsets for listening, not a recording of the system or its microphone.
'use strict';
const assert = require('node:assert/strict');
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');

function saveWave(file, rate, bytes) {
  const h=Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36+bytes.length,4); h.write('WAVEfmt ',8);
  h.writeUInt32LE(16,16); h.writeUInt16LE(1,20); h.writeUInt16LE(1,22);
  h.writeUInt32LE(rate,24); h.writeUInt32LE(2*rate,28); h.writeUInt16LE(2,32);
  h.writeUInt16LE(16,34); h.write('data',36); h.writeUInt32LE(bytes.length,40);
  writeFileSync(file,Buffer.concat([h,bytes]));
}

module.exports = async (page,url,out,id)=>{
  const shot=name=>page.screenshot({path:join(out,id+'-'+name+'.png')});
  const click=selector=>page.click(selector), wait=ms=>page.waitForTimeout(ms);
  const choose=value=>click('#feedbackModes [data-value='+value+']');
  const read=()=>page.evaluate(()=>trace.notes.map(({energy,...note})=>note));
  const positions=()=>page.locator('.piece span').allTextContents();
  const documents=()=>page.evaluate(()=>({local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))}));
  const data={scores:[],interruptions:{}};
  await page.goto(url+'?feedback=meow&effect=paw');
  for (let i=0;i<2;i++) {
    await click('#sample'); await page.waitForURL(u=>u.searchParams.has('sample')===(i===0));
    assert.equal(await page.inputValue('#interaction'),'meow');
    assert.equal(await page.getAttribute('#phone','data-effect'),'paw');
    assert.equal(await page.evaluate(()=>trace.openMs),undefined);
  }
  await page.evaluate(()=>{
    window.sounds=[];
    const create=AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource=function(){
      const src=create.call(this), start=src.start;
      src.start=(...args)=>{start(...args); sounds.push(src.buffer)};
      return src;
    };
  });
  const before=await documents();
  const pieces=await page.evaluate(()=>pianoPieces);
  for(const mode of ['meow','piano']) {
    if(mode==='piano') await choose(mode);
    for(const [i,piece] of pieces.entries()) {
      const line=piece.bars.flatMap(([right])=>right);
      const rhythm=line.map((_,n)=>piece.rhythm[n%piece.rhythm.length]);
      const ms=rhythm.reduce((a,b)=>a+b);
      if(i===0 && mode==='meow') { await click('#studioTry'); await click('#studioTry'); }
      const saved=await positions(); assert.equal(saved[0],saved[1]);
      if(i===0 && mode==='meow') assert.match(saved[0],/2 \/ 24/);
      const first=(await read()).length;
      await click('#studioFeedback .listen');
      if(i===0 && mode==='meow') { await wait(650); await shot('playing'); }
      await page.waitForFunction(()=>document.querySelector('#studioFeedback .listen').textContent==='试听整曲',null,{timeout:15000});
      const notes=(await read()).slice(first);
      assert.deepEqual(notes.map(n=>n.pitch),line);
      assert.deepEqual(await positions(),saved);
      assert.deepEqual(await documents(),before);
      assert.equal(await page.locator('#phone.live, #overlay:visible').count(),0);
      const times=notes.map(n=>Math.round((Math.max(n.clock,n.when)-notes[0].when)*1000));
      const drift=times.slice(1).map((t,j)=>Math.abs(t-times[j]-rhythm[j]));
      assert.ok(Math.max(...drift)<=10,JSON.stringify(times));
      for(const [j,note] of notes.entries()) {
        assert.equal(note.channels,mode==='meow'?1:2);
        assert.ok(note.peak>.04 && note.peak<1 && !note.stops.length);
        if(mode==='meow') assert.ok(note.seconds*1000<rhythm[j]);
      }
      data.scores.push({mode,piece:piece.name,pitches:notes.map(n=>n.pitch),times,peak:Math.max(...notes.map(n=>n.peak)),maxErrorMs:Math.max(...drift)});
      if(mode==='meow' && id.startsWith('chromium')) {
        const {rate,encoded}=await page.evaluate(({first,ms,times})=>{
          const rate=sounds[first].sampleRate;
          const pcm=new Int16Array(Math.round(ms*rate/1000));
          times.forEach((t,j)=>{
            const channel=sounds[first+j].getChannelData(0), start=Math.round(t*rate/1000);
            for(let k=0;k<channel.length;k++) pcm[start+k]=Math.round(channel[k]*32767);
          });
          const bytes=new Uint8Array(pcm.buffer), chunks=[];
          for(let j=0;j<bytes.length;j+=8192) chunks.push(String.fromCharCode(...bytes.subarray(j,j+8192)));
          return {rate,encoded:btoa(chunks.join(''))};
        },{first,ms,times});
        saveWave(join(out,'song-'+(i+1)+'.wav'),rate,Buffer.from(encoded,'base64'));
      }
      await click('#studioFeedback .nextSong');
    }
  }
  await choose('meow');
  await click('#studioTry'); await click('#studioTry');
  const saved=await positions();
  for(const action of ['stop','next','piano','off','haptic','blur','background','tab','exit']) {
    const prefs=action==='tab'||action==='exit';
    if(prefs) { await click('#settings'); await click('#tabs button:nth-child(3)'); }
    await click(prefs?'#feedbackDemo .listen':'#studioFeedback .listen'); await wait(80);
    // Time from dispatch, excluding the automation round trip.
    const {elapsed,count}=await page.evaluate(action=>{
      const count=trace.notes.length, start=performance.now();
      if(action==='blur') window.dispatchEvent(new Event('blur'));
      else if(action==='background') {
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden; document.dispatchEvent(new Event('visibilitychange'));
      } else {
        const targets={stop:'#studioFeedback .listen',next:'#studioFeedback .nextSong',tab:'#tabs button:first-child',exit:'#exit'};
        document.querySelector(targets[action] || '#feedbackModes [data-value='+action+']').click();
      }
      return {count,elapsed:trace.notes.at(-1).stops.at(-1)?.at-start};
    },action);
    assert.ok(elapsed>=0 && elapsed<=60,action+' '+elapsed);
    data.interruptions[action]=elapsed;
    await wait(620); assert.equal((await read()).length,count);
    if(action==='stop') { assert.deepEqual(await positions(),saved); await shot('stopped'); }
    if(action==='tab') await click('#exit');
    if(await page.inputValue('#interaction')!=='meow') await choose('meow');
  }
  assert.deepEqual(await documents(),before);
  assert.equal(await page.textContent('#studioFeedback .piece b'),'云海晨光');
  await click('#studioTry'); await click('#studioTry');
  await click('#studioFeedback .listen'); await wait(80);
  const firstGesture=await read();
  await click('#hold'); await wait(620);
  const count=(await read()).findIndex((n,i)=>i>=firstGesture.length && n.when===0);
  assert.ok(count>=firstGesture.length);
  const notes=await read(); assert.equal(notes.length,count+1);
  assert.ok(notes[count-1].stops.length); assert.equal(notes[count].pitch,76);
  data.handoff=await documents();
  assert.deepEqual(data.handoff,{local:[{text:'明早六点，去山顶看日出。',format:'plain'}],desk:[],laptop:[]});
  await shot('handoff');
  assert.deepEqual(await page.evaluate(()=>trace.pulses),[]);
  assert.equal(await page.evaluate(()=>trace.micRequests),0);
  await page.goto(url+'?feedback=meow');
  const b=await page.locator('#hold').boundingBox();
  const move=(x,y=0)=>page.mouse.move(b.x+b.width/2+x,b.y+b.height/2+y);
  await move(0); await page.mouse.down();
  for(const [x,y] of [[-46,0],[-100,0],[0,0],[59,-59]]) {
    await wait(480); await move(x,y);
  }
  await wait(480); await page.mouse.up(); await wait(400);
  await click('#tap'); await wait(340); await click('#hold'); await wait(500);
  data.six=(await read()).map(n=>n.pitch);
  assert.deepEqual(data.six,[66,69,76,74,71,69]);
  data.documents=await documents();
  assert.deepEqual(data.documents,{local:[{text:'☐ 明早六点，去山顶看日出。',format:'todo'},
    {text:'带上相机和三脚架。',format:'plain'}],desk:[],laptop:[]});
  assert.equal(await page.locator('#phone.live, #overlay:visible').count(),0);
  await shot('six');
  await click('#computer');
  assert.equal(await page.getAttribute('#local','aria-pressed'),'true');
  await click('#deviceList [data-device=desk]');
  assert.ok(await page.isHidden('#devicePicker'));
  assert.equal(await page.getAttribute('#computer','aria-pressed'),'true');
  await click('#settings'); await click('#tabs button:nth-child(2)');
  await click('#configuredComputers [data-device=desk] .configuredEdit');
  await page.check('#offline'); await click('#saveComputer'); await click('#exit');
  assert.equal(await page.getAttribute('#computer','aria-pressed'),'true');
  assert.equal(await page.getAttribute('#computer','aria-label'),'测试电脑（离线）');
  await click('#hold'); await click('#tap'); await wait(320);
  assert.equal(await page.locator('#phone.live, #overlay:visible, #devicePicker:visible').count(),0);
  assert.equal(await page.innerText('#choice'),'测试电脑离线');
  assert.equal((await read()).length,6);
  assert.deepEqual(await documents(),data.documents);
  // Inject one failed playback without changing subsequent user gestures.
  await click('#local');
  await page.evaluate(()=>{
    const proto=AudioContext.prototype, create=proto.createBufferSource;
    proto.createBufferSource=function(){ proto.createBufferSource=create; throw Error('test'); };
  });
  await click('#studioTry'); await wait(610);
  data.failure=await page.locator('.player small').allTextContents();
  assert.equal(data.failure.length,2);
  for(const text of data.failure) assert.match(text,/暂时无法发声/);
  assert.equal((await read()).length,6); await shot('failure');
  await click('#studioTry'); await wait(450); assert.equal((await read()).length,7);
  assert.deepEqual(await documents(),data.documents);
  assert.deepEqual(await page.evaluate(()=>trace.pulses),[]);
  assert.equal(await page.evaluate(()=>trace.micRequests),0);

  // Cross several candidates within the 70 ms dwell window. Dispatch these
  // moves together so a slow automation connection cannot turn them into holds.
  await page.goto(url+'?feedback=meow');
  await move(0); await page.mouse.down(); await wait(300); await move(-46);
  await page.waitForFunction(()=>trace.notes.length===2);
  await move(-49); await wait(180);
  await page.evaluate(()=>{
    const ball=document.querySelector('#hold'), rect=ball.getBoundingClientRect();
    for(const dx of [-100,46,100,0]) ball.dispatchEvent(new PointerEvent('pointermove',{
      pointerId:trace.pointer,buttons:1,isPrimary:true,
      clientX:rect.x+rect.width/2+dx,clientY:rect.y+rect.height/2}));
  });
  await page.waitForFunction(()=>trace.notes.length===3);
  await move(0,-90); await page.mouse.up(); await wait(620);
  const swept=await read();
  data.sweep={pitches:swept.map(note=>note.pitch),documents:await documents(),
    cancelMs:swept.at(-1).stops.at(-1)?.at-await page.evaluate(()=>trace.moves.at(-1))};
  assert.deepEqual(data.sweep.pitches,[66,69,76]);
  assert.deepEqual(data.sweep.documents,{local:[],desk:[],laptop:[]});
  assert.ok(data.sweep.cancelMs>=0 && data.sweep.cancelMs<=60);
  assert.equal(await page.locator('#phone.live, #overlay:visible').count(),0);
  await shot('cancel');
  return data;
};
