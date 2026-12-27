// NODE_PATH=... node review-feedback.cjs <fresh output directory>
// --cat also writes one.wav and song-1..3.wav. Optionally compare the isolated
// button against a selected 420 ms mono PCM16 WAV with --expected-one <file>.
'use strict';
const assert = require('node:assert/strict');
const {mkdirSync,readFileSync,writeFileSync} = require('node:fs');
const {createHash} = require('node:crypto');
const {join,resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium,webkit} = require('playwright');
const out = resolve(process.argv[2]);
mkdirSync(out,{recursive:true});
const url = pathToFileURL(join(__dirname,'preview.html')).href;
const expectedIndex=process.argv.indexOf('--expected-one');
const expectedSingle=expectedIndex<0?null:readFileSync(resolve(process.argv[expectedIndex+1]));

// Observe native sources, keeping synthesis and graph connections intact.
function probe(mode) {
  // Measure the first strong periodicity, even when a higher partial is louder
  // than the fundamental. Use every lag in range, independent of the score.
  function measuredPitch(data, sampleRate) {
    const start=Math.floor(data.length*.35), end=Math.floor(data.length*.55);
    const max=Math.ceil(sampleRate/210), corr=new Float64Array(max+1);
    for(let lag=Math.floor(sampleRate/1100);lag<=max;lag++) {
      let dot=0, norm=0;
      for(let i=start;i<end;i++) {
        const x=data[i], y=data[i+lag];
        dot+=x*y; norm+=x*x+y*y;
      }
      corr[lag]=2*dot/norm;
    }
    const threshold=Math.max(.7, Math.max(...corr)*.98);
    for(let k=1;k<max;k++) {
      if(corr[k]>=threshold && corr[k]>corr[k-1] && corr[k]>=corr[k+1]) {
        const delta=.5*(corr[k-1]-corr[k+1])/(corr[k-1]+corr[k+1]-2*corr[k]);
        return 69+12*Math.log2(sampleRate/(k+delta)/440);
      }
    }
    return null;
  }
  const trace = window.trace = {notes:[],pulses:[],moves:[],resumes:0,micRequests:0};
  const audition=mode.startsWith('audition');
  let scheduledCount=0;
  if(navigator.mediaDevices) navigator.mediaDevices.getUserMedia=async()=>{
    trace.micRequests++;
    throw Error('No microphone in this preview');
  };
  Object.defineProperty(navigator,'vibrate',{value:mode==='missing'?undefined:value=>{
    if ([value].flat().some(Boolean)) trace.pulses.push(value);
    return true;
  }});
  if (mode==='missing') {
    for (const key of ['AudioContext','webkitAudioContext']) Object.defineProperty(window,key,{value:undefined});
    return;
  }
  document.addEventListener('pointerdown',e=>trace.pointer=e.pointerId,true);
  document.addEventListener('pointermove',e=>{if(e.buttons) trace.moves.push(performance.now());},true);
  const proto = (window.AudioContext || window.webkitAudioContext).prototype;
  const Native = window.AudioContext;
  window.AudioContext = class extends Native {
    constructor(...args) {
      const t=performance.now(); super(...args);
      trace.openMs ??= performance.now()-t;
      if(audition) window.readClock=()=>this.currentTime;
    }
  };
  if (mode==='slow') {
    const resume = proto.resume;
    Object.defineProperty(proto,'state',{get:()=> 'suspended'});
    proto.resume = async function() {
      trace.resumes++;
      await new Promise(done=>setTimeout(done,450));
      return resume.call(this);
    };
  }
  // A source can start and still be cut off before the first audio frame.
  // Sample the post-gain signal without pre-opening or resuming the device.
  if (mode==='quick' || mode==='desktop' || mode==='meow' || mode==='levels' || audition) {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(dest,...args) {
      if (dest === this.context.destination && (!audition || !trace.notes.length)) {
        const meter = this.context.createAnalyser();
        meter.fftSize = 32768;
        connect.call(this,meter);
        const entry = {rate:this.context.sampleRate, gain:this.gain.value};
        (trace.signals ??= []).push(entry);
        // Cold devices can spend part of the first wall-clock window at
        // audio time zero. Sample after the graph has rendered 380 ms.
        const until = this.context.currentTime + .38, deadline = performance.now() + 1400;
        const measure = ()=>{
          if (this.context.currentTime < until && performance.now() < deadline) {
            setTimeout(measure,20);
            return;
          }
          const pcm = new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(pcm);
          const signal = sample=>Math.abs(sample)>8/32767;
          entry.ms = Math.round((pcm.findLastIndex(signal)-pcm.findIndex(signal))*1000/entry.rate);
          entry.peak = pcm.reduce((max,sample)=>Math.max(max,Math.abs(sample)),0);
        };
        setTimeout(measure,380);
      }
      return connect.call(this,dest,...args);
    };
  }
  const create = proto.createBufferSource;
  proto.createBufferSource = function() {
    const node = create.call(this), {start,stop} = node;
    const note = {stops:[]};
    node.start = (...args)=>{
      start.apply(node,args);
      const b=node.buffer, data=b.getChannelData(0), rate=node.playbackRate.value * 2**(node.detune.value/1200);
      if(audition && (!trace.notes.length || (args[0]>0 && !window.songBuffer))) {
        // Keep the real button and first scheduled buffers separately, outside the JSON trace.
        window[trace.notes.length?'songBuffer':'singleBuffer']={sampleRate:b.sampleRate,channel:data.slice()};
        note.source={rate,sampleRate:b.sampleRate,offset:args[1]??0,duration:args[2]??b.duration};
      }
      Object.assign(note,{at:performance.now(),clock:this.currentTime,when:args[0]||0,state:this.state,
        format:capture?.format, seconds:b.duration/rate,peak:data.reduce((m,x)=>Math.max(m,Math.abs(x)),0)});
      // Project PCM onto the expected fundamentals, accounting for playback speed.
      note.channels=b.numberOfChannels;
      const pitches=[59,61,62,64,66,67,69,70,71,72,73,74,76,78,79,81];
      // Keep the spectral measurement for the two-handed piano.
      if(note.channels===1) {
        note.measuredMidi=measuredPitch(data,b.sampleRate*rate);
        note.pitch=note.measuredMidi===null ? null : Math.round(note.measuredMidi);
      } else {
        const from=0;
        const to=Math.floor(.18*b.sampleRate);
        note.energy = pitches.map(midi=>{
          const hz=440*2**((midi-69)/12);
          let re=0,im=0;
          const step=2*Math.PI*hz/(b.sampleRate*rate);
          for(let i=from;i<to;i++) { re+=data[i]*Math.cos(i*step); im+=data[i]*Math.sin(i*step); }
          return Math.hypot(re,im)/(to-from);
        });
        note.pitch=pitches[note.energy.indexOf(Math.max(...note.energy))];
      }
      trace.notes.push(note);
      if(mode==='cat') {
        // review-cat navigates away after its six songs and again after the drag.
        // Send compact snapshots before navigation, without wrapping the player.
        if(note.when>0 && ++scheduledCount===144) {
          window.saveScore(trace.notes.filter(n=>n.when>0).map(({energy,...n})=>n));
        }
        if(trace.notes.length===6 && trace.notes.every(n=>n.format)) {
          node.addEventListener('ended',()=>window.saveDrag(trace.notes.slice(0,6).map(({energy,...n})=>n)));
        }
      }
    };
    node.stop = (when=0)=>{stop.call(node,when); note.stops.push({at:performance.now(),delay:when-this.currentTime});};
    node.addEventListener('ended',()=>note.ended=performance.now());
    return node;
  };
}
function checkDrag(notes) {
  assert.deepEqual(notes.map(n=>n.format),['plain','h2','h1','plain','todo','plain']);
  assert.deepEqual(notes.map(n=>n.pitch),[66,69,76,74,71,69]);
  assert.ok(notes.every(n=>n.ended && !n.stops.length));
}

async function checkScore(page,id) {
  let scheduled,drag;
  await page.exposeFunction('saveScore',notes=>{scheduled=notes;});
  await page.exposeFunction('saveDrag',notes=>{drag=notes;});
  const data=await require('./review-cat.cjs')(page,url,out,id);
  if(id==='chromium-cat') {
    const single=readFileSync(join(out,'one.wav')), song=readFileSync(join(out,'song-1.wav'));
    assert.equal(single.readUInt32LE(24),song.readUInt32LE(24));
    assert.ok(single.subarray(44).equals(song.subarray(44,single.length)),'one.wav differs from song-1.wav');
    data.singleMatchesSong=true;
  }
  checkDrag(drag);
  data.drag=drag;
  const pieces=await page.evaluate(()=>pianoPieces);
  assert.deepEqual(pieces.map(p=>p.name),['云海晨光','风铃小径','星河夜航']);
  assert.deepEqual(pieces.map(p=>p.rhythm),[[420,260,320],[300,175,275,200],[480,340,390]]);
  assert.equal(data.scores.length,6);
  assert.equal(scheduled.length,144);
  for(const [i,score] of data.scores.entries()) {
    const piece=pieces[i%3];
    assert.equal(score.piece,piece.name);
    assert.equal(score.mode,i<3?'meow':'piano');
    const notes=scheduled.slice(i*24,(i+1)*24);
    assert.deepEqual(notes.map(n=>n.pitch),score.pitches);
    // Legacy times round each onset to whole milliseconds. Check the raw
    // audio-clock intervals too, including the gap until the next actual note.
    const starts=notes.map(n=>1000*Math.max(n.clock,n.when));
    score.beats=notes.map((note,j)=>{
      const beat=j%piece.rhythm.length, ms=piece.rhythm[beat];
      const durationMs=1000*note.seconds;
      const intervalMs=j<23?starts[j+1]-starts[j]:null;
      const errorMs=intervalMs===null?null:intervalMs-ms;
      assert.ok(errorMs===null || Math.abs(errorMs)<=10,score.piece+' #'+(j+1)+' '+errorMs+' ms');
      if(score.mode==='meow') assert.ok(durationMs<(intervalMs??ms),score.piece+' overlap #'+(j+1));
      return {midi:note.pitch,ms,beat,startMs:starts[j]-starts[0],durationMs,intervalMs,errorMs,peak:note.peak};
    });
    score.maxIntervalErrorMs=Math.max(...score.beats.slice(0,-1).map(b=>Math.abs(b.errorMs)));
  }
  const beats=data.scores.slice(0,3).flatMap(s=>s.beats);
  assert.equal(new Set(beats.map(b=>b.midi)).size,16);
  assert.equal(new Set(beats.map(b=>[b.midi,b.ms,b.beat].join('/'))).size,52);
  return data;
}

// Keep the original 420 ms beat, including its trailing silence, in the same
// mono PCM16 format as review-cat. Never regenerate or normalize the button sound.
async function exportSingle(page,id) {
  const {sampleRate,frames,encoded}=await page.evaluate(()=>{
    const {sampleRate,channel}=window.singleBuffer;
    const pcm=new Int16Array(Math.round(.420*sampleRate));
    pcm.set(Int16Array.from(channel,x=>Math.round(x*32767)));
    const bytes=new Uint8Array(pcm.buffer), chunks=[];
    for(let i=0;i<bytes.length;i+=8192) chunks.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
    return {sampleRate,frames:channel.length,encoded:btoa(chunks.join(''))};
  });
  const pcm=Buffer.from(encoded,'base64'), h=Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36+pcm.length,4); h.write('WAVEfmt ',8);
  h.writeUInt32LE(16,16); h.writeUInt16LE(1,20); h.writeUInt16LE(1,22);
  h.writeUInt32LE(sampleRate,24); h.writeUInt32LE(2*sampleRate,28); h.writeUInt16LE(2,32);
  h.writeUInt16LE(16,34); h.write('data',36); h.writeUInt32LE(pcm.length,40);
  const wav=Buffer.concat([h,pcm]);
  const file=id==='chromium-audition'?'one.wav':id+'-one.wav';
  writeFileSync(join(out,file),wav);
  if(expectedSingle) assert.ok(wav.equals(expectedSingle),file+' differs from --expected-one');
  return {file,sampleRate,frames,beatMs:420,sha256:createHash('sha256').update(wav).digest('hex'),
    matchesExpected:expectedSingle?true:null};
}

async function checkAudition(page,id,mobile) {
  const root=mobile?'#feedbackDemo':'#studioFeedback';
  const press=selector=>mobile?page.tap(selector):page.click(selector);
  const play=button=>press(root+' .'+button);
  const choose=value=>mobile?page.selectOption('#interaction',value):press('#feedbackModes [data-value='+value+']');
  const prefs=async()=>{
    if(!mobile) return;
    await press('#settings'); await press('#tabs button:nth-child(3)');
    await page.locator(root).evaluate(el=>el.scrollIntoView({block:'center'}));
  };
  const report={steps:[]};
  const expected={local:[],desk:[],laptop:[]};
  const snapshot=async (name,position,effect,mode='meow')=>{
    const state=await page.evaluate(()=>({
      mode:document.querySelector('#interaction').value,
      selected:[...document.querySelectorAll('#feedbackModes [aria-pressed=true]')].map(b=>b.dataset.value),
      effect:document.querySelector('#effect').value,pattern:document.querySelector('#phone').dataset.effect,
      players:[...document.querySelectorAll('.player')].map(p=>
        [...p.querySelectorAll('.piece b,.piece span,.step,.listen,.nextSong')].map(el=>el.textContent)),
      sources:trace.notes.length, drafts:{local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))},live:!!capture,overlay:!document.querySelector('#overlay').hidden
    }));
    const controls=['云海晨光','第 1 首　'+position+' / 24 拍',mode==='meow'?'试听一声':'弹一拍','试听整曲','下一首'];
    assert.deepEqual(state.players,[controls,controls]);
    assert.equal(state.mode,mode); assert.deepEqual(state.selected,[mode]);
    assert.equal(state.effect,effect); assert.equal(state.pattern,effect);
    assert.equal(state.live,false); assert.equal(state.overlay,mobile);
    assert.deepEqual(state.drafts,expected);
    assert.equal(await page.locator(root+' button:visible:enabled').count(),3);
    const screenshot=id+'-'+name+'.png';
    await page.screenshot({path:join(out,screenshot)});
    report.steps.push({name,screenshot,...state});
  };
  await page.goto(url+'?feedback=meow');
  await prefs();
  report.before=await page.evaluate(()=>({local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))}));
  assert.deepEqual(report.before,expected);
  await snapshot('ready',0,'star');
  assert.equal(await page.evaluate(()=>trace.openMs),undefined);
  // Record transient changes as well as the final UI. The existing preferences
  // drawer stays open on mobile until the gesture starts.
  await page.evaluate(()=>{
    trace.positions=[]; trace.unexpected=[];
    const [drawer,studio]=document.querySelectorAll('.piece span');
    new MutationObserver(()=>trace.positions.push({at:performance.now(),clock:readClock(),
      value:drawer.textContent,studio:studio.textContent})).observe(drawer,{childList:true});
    window.guard=new MutationObserver(records=>{
      for(const r of records) {
        if(r.target.id==='overlay' || (r.target.id==='phone' && (r.target.classList.contains('live') || /\blive\b/.test(r.oldValue))))
          trace.unexpected.push(r.target.id);
        for(const el of r.addedNodes) if(el.matches?.('dialog,[role=dialog],[role=alertdialog]')) trace.unexpected.push('dialog');
      }
    });
    window.watch=()=>guard.observe(document.body,{subtree:true,childList:true,attributes:true,
      attributeOldValue:true,attributeFilter:['class','hidden']});
    watch();
  });
  await play('step');
  await page.waitForFunction(()=>trace.notes[0]?.ended && trace.signals?.[0].peak>0);
  const first=await page.evaluate(()=>trace);
  assert.equal(first.notes.length,1);
  const [n]=first.notes;
  assert.equal(n.pitch,66); assert.equal(n.channels,1); assert.equal(n.when,0);
  assert.equal(n.source.rate,1); assert.equal(n.source.offset,0);
  assert.equal(n.source.duration,n.seconds); assert.deepEqual(n.stops,[]);
  assert.ok(n.seconds<.420 && first.signals[0].ms>310 && first.signals[0].peak>.07 && first.signals[0].peak<1);
  report.single=await exportSingle(page,id);
  await snapshot('single',1,'star');
  if(mobile) await page.selectOption('#effect','paw'); else await press('#effects [data-value=paw]');
  assert.deepEqual(await page.locator('.piece span').allTextContents(),['第 1 首　1 / 24 拍','第 1 首　1 / 24 拍']);
  await play('step');
  await page.waitForFunction(()=>trace.notes[1]?.ended);
  await snapshot('two',2,'paw');
  assert.deepEqual(await page.evaluate(()=>trace.notes.map(n=>n.pitch)),[66,69]);
  await page.evaluate(()=>{trace.positions=[];});
  await play('listen');
  // The stop button changes immediately. Wait for the first displayed beat
  // before taking a screenshot so capture cannot block its position timer.
  await page.waitForFunction(()=>trace.positions.length>=2 && document.querySelector('.listen').textContent==='停止试听');
  await page.screenshot({path:join(out,id+'-playing.png')});
  await page.waitForFunction(()=>document.querySelector('.listen').textContent==='试听整曲',null,{timeout:12000});
  await snapshot('complete',2,'paw');
  const full=await page.evaluate(()=>{
    const one=singleBuffer.channel, song=songBuffer.channel;
    return {positions:trace.positions,notes:trace.notes.slice(2).map(({energy,...n})=>n),
      identical:singleBuffer.sampleRate===songBuffer.sampleRate && one.length===song.length && one.every((x,i)=>x===song[i])};
  });
  assert.ok(full.identical,'The button sound differs from the first beat of the song');
  assert.deepEqual(full.notes[0].source,n.source);
  assert.equal(full.notes.length,24);
  assert.ok(full.notes.every(n=>n.channels===1 && n.ended && !n.stops.length));
  assert.deepEqual(full.positions.map(p=>p.value),[0,...Array.from({length:24},(_,i)=>i+1),2].map(i=>'第 1 首　'+i+' / 24 拍'));
  assert.ok(full.positions.every(p=>p.value===p.studio));
  full.displayOffsetMs=full.notes.map((note,i)=>1000*(full.positions[i+1].clock-note.when));
  full.intervalErrorsMs=full.notes.slice(1).map((note,i)=>{
    const prev=full.notes[i];
    return 1000*(Math.max(note.clock,note.when)-Math.max(prev.clock,prev.when))-[420,260,320][i%3];
  });
  assert.ok(full.intervalErrorsMs.every(ms=>Math.abs(ms)<=10));
  assert.deepEqual(full.notes.map(n=>n.pitch),await page.evaluate(()=>pianoPieces[0].bars.flatMap(([line])=>line)));
  report.full=full;
  const resume=async name=>{
    const before=await page.evaluate(()=>{
      guard.disconnect();
      return {count:trace.notes.length,unexpected:trace.unexpected};
    });
    assert.deepEqual(before.unexpected,[]);
    if(mobile) await press('#exit');
    await press('#hold'); await page.waitForTimeout(620);
    const result=await page.evaluate(start=>({notes:trace.notes.slice(start),
      drafts:{local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))},live:!!capture,
      positions:[...document.querySelectorAll('.piece span')].map(el=>el.textContent)}),before.count);
    assert.deepEqual(result.notes.map(n=>n.pitch),[76]);
    assert.ok(result.notes[0].ended && !result.notes[0].stops.length);
    assert.deepEqual(result.positions,['第 1 首　3 / 24 拍','第 1 首　3 / 24 拍']);
    assert.equal(result.live,false);
    expected.local.push({format:'plain',text:expected.local.length?'带上相机和三脚架。':'明早六点，去山顶看日出。'});
    assert.deepEqual(result.drafts,expected);
    report[name]=result;
    await page.screenshot({path:join(out,id+'-'+name+'.png')});
  };
  await resume('after-complete');
  await prefs(); await choose('piano'); await snapshot('piano',0,'paw','piano');
  await choose('meow');
  await page.evaluate(()=>watch());
  await play('step'); await play('step');
  await snapshot('before-stop',2,'paw');
  const count=await page.evaluate(()=>trace.notes.length);
  assert.deepEqual(await page.evaluate(()=>trace.notes.slice(27).map(n=>n.pitch)),[66,69]);
  await play('listen');
  await page.waitForFunction(()=>document.querySelector('.piece span').textContent.includes('　1 / 24'));
  await play('listen');
  const stopped=await page.evaluate(()=>trace.notes.length);
  assert.ok(stopped>count);
  await page.waitForTimeout(620);
  await snapshot('stopped',2,'paw');
  assert.equal(await page.evaluate(()=>trace.notes.length),stopped);
  assert.ok(await page.evaluate(()=>trace.notes.at(-1).stops.length));
  await resume('after-stop');
  // Stop simulated tap-to-record while the fourth note is still sounding.
  await press('#tap');
  await page.waitForFunction(()=>capture?.pointer===null && trace.notes.at(-1).pitch===74);
  await page.evaluate(()=>document.querySelector('#hold').addEventListener('click',()=>{
    trace.stopTap=performance.now();
  },{once:true,capture:true}));
  await press('#hold'); await page.waitForTimeout(620);
  expected.local.push({format:'plain',text:'等第一缕阳光照亮云海。'});
  report.afterTap=await page.evaluate(()=>({drafts:{local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))},live:!!capture,at:trace.stopTap}));
  assert.deepEqual(report.afterTap.drafts,expected); assert.equal(report.afterTap.live,false);
  await page.screenshot({path:join(out,id+'-tap-stop.png')});
  const final=await page.evaluate(()=>trace);
  assert.deepEqual(final.notes.slice(stopped).map(n=>n.pitch),[76,74]);
  const tap=final.notes.at(-1);
  assert.ok(tap.at<=final.stopTap && final.stopTap<tap.ended && !tap.stops.length);
  assert.deepEqual(final.pulses,[]); assert.equal(final.micRequests,0);
  report.signals=final.signals;
  report.gestures=final.notes.slice(26).map(({energy,...n})=>n);
  return report;
}

async function check(page,mode,id) {
  await page.addInitScript(probe,mode);
  if(mode.startsWith('audition')) return checkAudition(page,id,mode!=='audition');
  if (mode==='cat') return checkScore(page,id);
  if(mode==='links') {
    for(const effect of ['heart','paw','off']) {
      await page.goto(url+'?effect='+effect);
      assert.equal(await page.getAttribute('#phone','data-effect'),effect);
      assert.equal(await page.locator('#sparks svg').count(),effect==='off'?0:14);
      const b=await page.locator('#hold').boundingBox();
      const x=b.x+b.width/2,y=b.y+b.height/2;
      await page.mouse.move(x,y); await page.mouse.down();
      await page.mouse.move(x-43,y); await page.mouse.up();
      await page.tap('#summary');
      assert.equal(await page.locator('#text p').first().getAttribute('class'),'h2');
      await page.tap('#divider'); await page.tap('#tap'); await page.tap('#tap');
      assert.deepEqual(await page.locator('#text p').allTextContents(),['明早六点，去山顶看日出。','带上相机和三脚架。']);
      assert.equal(await page.locator('#phone.live, #overlay:visible').count(),0);
      assert.equal(await page.evaluate(()=>trace.micRequests),0);
    }
    await page.goto(url+'?sample=long&layout=split&feedback=piano');
    const original=await page.locator('#text p').allTextContents();
    assert.equal(original.length,11);
    assert.equal(await page.getAttribute('#phone','data-layout'),'split');
    await page.tap('#reading'); await page.tap('#divider');
    assert.equal(await page.getAttribute('#phone','data-layout'),'split');
    assert.equal(await page.inputValue('#interaction'),'piano');
    assert.equal(await page.evaluate(()=>trace.openMs),undefined);
    await page.tap('#settings'); await page.tap('#tabs button:nth-child(3)');
    await page.screenshot({path:join(out,id+'-piano.png')});
    await page.tap('#exit'); await page.tap('#tap'); await page.waitForTimeout(340);
    await page.keyboard.press('Escape'); await page.waitForTimeout(270);
    assert.deepEqual(await page.locator('#text p').allTextContents(),original);
    assert.deepEqual(await page.evaluate(()=>trace.notes.map(n=>n.pitch)),[66]);
    return;
  }
  await page.goto(url);
  const click = key=>page.click('#'+key), wait=ms=>page.waitForTimeout(ms);
  const prefs=async (tab=3)=>{await click('settings'); await click('tabs button:nth-child('+tab+')');};
  const select=value=>page.selectOption('#interaction',value);
  const draft=()=>page.locator('#text p').allTextContents();
  const selectComputer=async local=>{
    await click('computer');
    assert.ok(await page.isVisible('#devicePicker'));
    assert.deepEqual(await draft(),local);
    await click('deviceList [data-device=desk]');
    assert.ok(await page.isHidden('#devicePicker'));
    assert.equal(await page.getAttribute('#computer','aria-pressed'),'true');
    assert.deepEqual(await draft(),local);
  };
  const idle=async()=>assert.equal(await page.locator('#phone.live, #overlay:visible').count(),0);
  const read=()=>page.evaluate(()=>window.trace);
  const count=async n=>assert.equal((await read()).notes.length,n);
  const press=async()=>{
    const b=await page.locator('#hold').boundingBox();
    const move=(dx,dy=0)=>page.mouse.move(b.x+b.width/2+dx,b.y+b.height/2+dy);
    await move(0); await page.mouse.down(); return move;
  };
  if(mode==='levels') {
    for (const [i,timbre] of ['piano','meow'].entries()) {
      const choose=value=>click('feedbackModes [data-value='+value+']');
      const offset=i*5;
      await choose(timbre);
      await click('studioTry');
      await page.waitForFunction(n=>trace.signals?.[n]?.peak>0,offset);
      // Reset the instrument so the two measurements use identical samples.
      await choose('off'); await choose(timbre);
      await click('tap');
      await page.waitForFunction(n=>trace.signals?.[n]?.peak>0,offset+1);
      await click('tap');
      await click('studioTry');
      await page.waitForFunction(n=>trace.notes.length===n,offset+3);
      const move=await press();
      await page.waitForFunction(n=>trace.notes.length===n,offset+4);
      await move(50);
      await page.waitForFunction(n=>trace.notes.length===n,offset+5);
      await move(0,-90); await page.mouse.up();
      await idle();
      await page.waitForFunction(n=>trace.signals?.[n]?.peak!==undefined,offset+4);
      const trace=await read(), notes=trace.notes.slice(offset), signals=trace.signals.slice(offset);
      assert.equal(notes[0].pitch,notes[1].pitch);
      assert.deepEqual(signals.map(s=>s.gain),[1,.25,1,.25,.25]);
      assert.ok(Math.abs(signals[1].peak/signals[0].peak-.25)<.005,JSON.stringify(signals));
      assert.ok(notes[2].stops.length && notes[2].stops[0].at <= notes[3].at,'stop full-volume single before dictation');
      assert.ok(notes[4].stops.length,'cancel stops the quieter gesture');
      assert.equal((await draft()).length,i+1);
      await page.screenshot({path:join(out,id+'-'+timbre+'.png')});
    }
    return;
  }
  if(mode==='meow') {
    await page.goto(url+'?feedback=meow');
    assert.equal(await page.inputValue('#effect'),'star');
    await prefs();
    assert.equal(await page.inputValue('#interaction'),'meow');
    assert.equal(await page.innerText('#tryFeedback'),'试听一声');
    await page.selectOption('#effect','paw');
    assert.equal((await read()).openMs,undefined);
    await page.screenshot({path:join(out,id+'-preferences.png')});
    await click('tryFeedback'); await wait(500); await count(1);
    await select('piano'); await click('tryFeedback'); await wait(120);
    await select('meow'); await wait(150); await count(2);
    assert.ok((await read()).notes[1].stops.length);
    await click('exit'); await idle(); assert.deepEqual(await draft(),[]);
    assert.equal(await page.getAttribute('#phone','data-effect'),'paw');
    const move=await press(); await wait(320); await move(-46); await wait(220);
    await move(-49); await wait(110); await count(4);
    await move(0); await wait(180); await page.mouse.up(); await wait(440);
    await idle(); await count(5);
    const {notes,signals}=await read();
    assert.deepEqual(notes.map(n=>n.pitch),[66,66,66,69,76]);
    assert.ok(signals[0].ms>310 && signals[0].peak>.07 && signals[0].peak<1,JSON.stringify(signals));
    assert.deepEqual(notes.map(n=>n.channels),[1,2,1,1,1]);
    assert.ok(notes[4].ended && !notes[4].stops.length);
    const local=['明早六点，去山顶看日出。'];
    assert.deepEqual(await draft(),local);
    assert.match(await page.innerText('#choice'),/已写入本地文稿/);
    await page.screenshot({path:join(out,id+'-result.png')});
    const cancel=await press(); await wait(100); await cancel(0,-90); await page.mouse.up();
    await wait(300); await idle(); await count(6);
    assert.ok((await read()).notes[5].stops.length);
    assert.deepEqual(await draft(),local);
    assert.deepEqual((await read()).pulses,[]);
    await selectComputer(local);
    await click('local'); assert.deepEqual(await draft(),local);
    await count(6);
    return;
  }
  if(mode==='timbre') {
    await page.goto(url+'?effect=paw&feedback=meow');
    await wait(600);
    const choose=value=>click('feedbackModes [data-value='+value+']');
    assert.equal(await page.getAttribute('#feedbackModes [aria-pressed=true]','data-value'),'meow');
    assert.equal((await read()).openMs,undefined);
    await page.screenshot({path:join(out,id+'-start.png')});
    await click('studioTry'); await wait(450);
    await click('effects [data-value=star]'); await click('studioTry');
    await click('studioFeedback .nextSong'); await choose('piano');
    await click('studioTry'); await wait(140); await choose('meow'); await count(3);
    assert.equal(await page.textContent('#studioFeedback .piece b'),'风铃小径');
    await click('studioFeedback .listen');
    await page.waitForFunction(()=>document.querySelector('#studioFeedback .listen').textContent==='试听整曲',null,{timeout:12000});
    await idle(); assert.deepEqual(await draft(),[]);
    const score=await page.evaluate(()=>pianoPieces[1].bars.flatMap(([line])=>line));
    const notes=(await read()).notes;
    assert.deepEqual(notes.map(n=>n.pitch),[66,69,score[0],...score]);
    assert.ok(notes.slice(3).every(n=>n.channels===1 && n.peak>.05 && n.peak<1 && !n.stops.length));
    assert.ok((await page.textContent('#studioFeedback .piece span')).endsWith('　0 / 24 拍'));
    assert.equal(await page.inputValue('#effect'),'star');
    await click('studioFeedback .listen'); await wait(100); await choose('off');
    const stopped=(await read()).notes.length; await wait(450); await count(stopped);
    assert.ok((await read()).notes.at(-1).stops.length);
    await choose('meow');
    const original=await read();
    assert.equal(original.micRequests,0);
    assert.deepEqual(original.pulses,[]);
    await click('sample'); await page.waitForURL(u=>u.searchParams.has('sample'));
    assert.equal(await page.inputValue('#interaction'),'meow');
    assert.equal((await read()).openMs,undefined);
    return original;
  }
  if(mode==='songs') {
    await prefs();
    const position=async(name,n)=>{
      for(const id of ['feedbackDemo','studioFeedback']) {
        assert.equal(await page.textContent('#'+id+' .piece b'),name);
        assert.ok((await page.textContent('#'+id+' .piece span')).endsWith('　'+n+' / 24 拍'));
      }
    };
    await position('云海晨光',0);
    await page.focus('#tryFeedback');
    for(let n=1;n<=24;n++) {
      await page.keyboard.press(n%2?'Enter':'Space'); await wait(115);
      await count(n);
    }
    await position('云海晨光',24);
    await page.tap('#tryFeedback'); await count(25); await position('风铃小径',1);
    await page.screenshot({path:join(out,id+'-transition.png')});
    await click('feedbackDemo .nextSong'); await position('星河夜航',0); await count(25);
    await click('feedbackDemo .listen'); await wait(880);
    assert.equal(await page.innerText('#feedbackDemo .listen'),'停止试听');
    await click('feedbackDemo .listen'); await position('星河夜航',0);
    const stopped=(await read()).notes.length;
    assert.ok(stopped>=27); await wait(630); await count(stopped);
    await click('feedbackDemo .nextSong'); await position('云海晨光',0);
    await click('feedbackDemo .listen'); await wait(160); await click('exit');
    // One audible beat. A second source may already be scheduled, but must
    // be disconnected and cancelled before its attack, never played late.
    const exited=(await read()).notes.slice(stopped);
    assert.ok(exited.length===1 || exited.length===2);
    assert.ok(exited[0].stops.length);
    if(exited[1]) assert.ok(exited[1].stops[0]?.delay<=0);
    await wait(640); await count(stopped+exited.length); await idle();
    assert.ok((await read()).notes.every(n=>n.ended || n.stops.length));
    assert.deepEqual(await draft(),[]);
    return;
  }
  if(mode==='quick' || mode==='desktop') {
    assert.equal(await page.inputValue('#interaction'),'piano');
    assert.equal((await read()).openMs,undefined);
    const quick=mode==='quick';
    if(quick) {
      await page.tap('#hold');
    } else {
      await wait(550); // Let the initial labels finish fading in.
      await page.screenshot({path:join(out,id+'-start.png')});
      const move=await press();
      for(const [x,y] of [[-46,0],[-100,0],[0,0],[59,-59]]) {
        await wait(480); await move(x,y);
      }
      await wait(480); await page.mouse.up();
      await click('tap'); await wait(340); await click('hold');
    }
    await idle(); await wait(1980);
    const {notes,signals}=await read();
    assert.deepEqual(notes.map(n=>n.pitch),quick?[66]:[66,69,76,74,71,69]);
    if(!quick) checkDrag(notes);
    assert.ok(notes.every(n=>n.ended && !n.stops.length));
    // Check legato within the drag. The sixth note belongs to a new gesture.
    assert.ok(notes.slice(1,5).every((n,i)=>n.at<notes[i].ended));
    assert.equal(signals.length,notes.length);
    assert.ok(signals.every(s=>s.ms>=300 && s.gain===.25 && s.peak>.02 && s.peak<.08), JSON.stringify(signals));
    const expected=quick?['明早六点，去山顶看日出。']:['☐ 明早六点，去山顶看日出。','带上相机和三脚架。'];
    assert.deepEqual(await draft(),expected);
    await page.screenshot({path:join(out,id+'-result.png')});
    if(quick) return;
    await click('studioTry'); await wait(430); await count(7);
    assert.deepEqual(await draft(),expected);
    await click('feedbackModes [data-value=off]');
    assert.ok(await page.isHidden('#studioTry'));
    await prefs(); assert.equal(await page.inputValue('#interaction'),'off');
    await select('haptic'); await click('exit');
    assert.equal(await page.getAttribute('#feedbackModes [aria-pressed=true]','data-value'),'haptic');
    await click('studioTry'); assert.deepEqual((await read()).pulses,[18]);
    await click('feedbackModes [data-value=off]');
    await count(7); await idle(); assert.deepEqual(await draft(),expected);
    const original=await read();
    assert.equal(original.micRequests,0);
    for(let i=0;i<2;i++) {
      await click('sample'); await page.waitForURL(u=>u.searchParams.has('sample')===(i===0));
      assert.equal(await page.inputValue('#interaction'),'off');
      await click('hold'); await wait(200); await count(0);
      assert.equal((await read()).micRequests,0);
      assert.equal((await read()).openMs,undefined);
    }
    return original;
  }
  await prefs();
  assert.equal(await page.inputValue('#interaction'),'piano');
  await select('off');
  assert.equal(await page.inputValue('#interaction'),'off');
  await click('exit');
  await press(); await page.mouse.up(); await idle();
  const local=await draft(); assert.equal(local.length,1);
  await prefs(); assert.deepEqual((await read()).pulses,[]);
  const missing = async pattern=>{
    assert.ok(await page.isHidden('#tryFeedback'));
    assert.ok(await page.isVisible('#feedbackHint'));
    assert.match(await page.innerText('#feedbackHint'),pattern);
  };
  await select('haptic');
  if(mode==='missing') await missing(/无法轻振/);
  else await click('tryFeedback');
  assert.equal((await read()).pulses.length,mode==='missing'?0:1);
  if(mode==='normal') {
    await click('exit');
    const vibrate=await press(); await vibrate(-46); await wait(210);
    await vibrate(-50); await wait(120); await vibrate(0,-74); await page.mouse.up();
    await idle(); assert.deepEqual(await draft(),local);
    assert.deepEqual((await read()).pulses,[18,18,18]);
    await prefs();
  }
  if(mode==='missing') { await select('meow'); await missing(/不支持猫叫/); }
  await select('piano'); await wait(190); await count(0);
  assert.equal((await read()).openMs,undefined);
  if(mode==='slow') {
    await select('meow'); await click('tryFeedback'); await wait(550);
    assert.match(await page.textContent('#feedbackHint'),/暂时无法发声/);
    await count(0); await select('off'); await select('piano');
  }
  if(mode!=='normal') {
    if(mode==='missing') await missing(/不支持琴音/);
    else await click('tryFeedback');
    await click('exit'); await wait(600);
    if(mode==='slow') assert.ok((await read()).resumes>0);
    await count(0); await idle(); assert.deepEqual(await draft(),local);
    await page.tap('#tap'); await wait(180);
    if(mode==='slow') assert.match(await page.textContent('#feedbackHint'),/暂时无法发声/);
    await wait(380); await page.tap('#hold');
    await count(0); await idle();
    assert.deepEqual(await draft(),[...local,'带上相机和三脚架。']);
    return;
  }
  await page.screenshot({path:join(out,id+'-preferences.png')});
  await click('tryFeedback'); await wait(220);
  await count(1);
  for(let i=2;i<=7;i++) { await click('tryFeedback'); await wait(200); await count(i); }
  await click('tryFeedback'); await select('off'); await wait(230); await count(8);
  await select('piano'); await click('exit'); await idle();
  await page.evaluate(()=>{window.trace.moves=[];});
  assert.deepEqual(await draft(),local);
  const move=await press(); await wait(190); await count(9);
  await move(-46); await page.waitForFunction(()=>trace.notes.length===10,null,{polling:15,timeout:1500});
  await move(-49); await count(10);
  // Synchronous sweep cannot accidentally dwell on intermediate candidates under load.
  await page.evaluate(()=>{
    const el=document.querySelector('#hold'), b=el.getBoundingClientRect();
    for(const dx of [-96,45,90,0]) el.dispatchEvent(new PointerEvent('pointermove',{
      pointerId:window.trace.pointer,buttons:1,isPrimary:true,clientX:b.x+b.width/2+dx,clientY:b.y+b.height/2}));
  });
  await move(0); await page.waitForFunction(()=>trace.notes.length===11,null,{polling:15,timeout:1500});
  await move(0,-90); await wait(180); await page.mouse.up(); await wait(200);
  await idle(); await count(11); assert.deepEqual(await draft(),local);
  const {notes,moves}=await read();
  assert.deepEqual(notes.map(n=>n.pitch),[66,69,76,74,71,69,66,64,66,69,76]);
  assert.ok(notes[9].at-moves[0]>=65);
  assert.ok(notes[10].at-notes[9].at>=145);
  assert.ok(notes[10].stops.some(s=>s.delay<.06 && s.at>=moves.at(-1) && s.at-moves.at(-1)<60));
  for(const event of ['blur','visibilitychange']) {
    await press();
    await page.evaluate(type=>{
      // Interrupt the move before it can settle, even on a busy test host.
      const el=document.querySelector('#hold'), b=el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent('pointermove',{pointerId:trace.pointer,buttons:1,isPrimary:true,
        clientX:b.x+b.width/2+55,clientY:b.y+b.height/2}));
      if(type==='blur') window.dispatchEvent(new Event(type));
      else for(const value of [true,false]) {
        Object.defineProperty(document,'hidden',{value,configurable:true});
        document.dispatchEvent(new Event(type));
      }
    },event);
    await page.mouse.up(); await wait(260); await idle(); assert.deepEqual(await draft(),local);
  }
  await count(13);
  assert.ok((await read()).notes.slice(11,13).every(n=>n.stops.some(s=>s.delay<.06)));
  await selectComputer(local);
  await prefs(2); await page.click('#configuredComputers [data-device=desk] .configuredEdit');
  await page.check('#offline'); await click('saveComputer'); await click('exit');
  assert.equal(await page.getAttribute('#computer','aria-pressed'),'true');
  await click('hold'); await wait(220); await idle(); await count(13);
  assert.deepEqual(await draft(),local); assert.match(await page.innerText('#choice'),/离线/);
  assert.equal(await page.evaluate(() => computers[0].received.length),0);
  await prefs(2); await page.click('#configuredComputers [data-device=desk] .configuredEdit');
  await page.uncheck('#offline'); await click('saveComputer'); await click('exit');
  await page.tap('#tap'); await wait(180); await page.tap('#tap'); await idle(); await count(14);
  assert.deepEqual(await draft(),local);
  assert.equal(await page.evaluate(() => computers[0].received.length),1);
  await press(); await wait(165); await page.mouse.up(); await wait(260); await idle(); await count(15);
  assert.equal(await page.evaluate(() => computers[0].received.length),2);
  assert.deepEqual(await draft(),local); await click('local'); assert.deepEqual(await draft(),local);
  // Held Enter must not repeat-start, stop, or commit. The next fresh key
  // and a tab switch exercise cancellation and an interrupted audition.
  await page.focus('#hold'); await page.keyboard.down('Enter'); await page.keyboard.down('Enter');
  await page.keyboard.up('Enter'); await wait(170); await count(16);
  await page.keyboard.press('Escape'); await idle(); assert.deepEqual(await draft(),local);
  await prefs(); await click('tryFeedback'); await click('tabs button:first-child');
  await wait(230); await count(17);
  const result=await read(); assert.equal(result.pulses.length,3);
  assert.ok(result.notes.at(-1).stops.length);
  for(const n of result.notes) {
    assert.ok(n.peak>0 && n.peak<=1 && n.when<=n.clock+.05 && n.state==='running');
    assert.ok(n.ended || n.stops.length);
  }
}
let active;
for(const signal of ['SIGTERM','SIGINT']) process.once(signal,async()=>{
  try { await active?.close(); } finally { process.exit(130); }
});
(async()=>{
  const modes = process.argv.includes('--cat') ? ['audition','cat'] :
    process.argv.includes('--auditions-only') ? ['audition-320','audition-390'] :
    ['levels','audition-320','audition-390','meow','timbre','desktop','quick','songs','normal','missing','slow','links'];
  for(const engine of [chromium,webkit]) {
    active=await engine.launch();
    try {
      for(const mode of modes) {
        const id=engine.name()+'-'+mode, errors=[];
        const mobile=!['desktop','levels','timbre','cat','audition'].includes(mode);
        const viewport=!mobile?{width:1152,height:900}:['links','meow','audition-320'].includes(mode)?{width:320,height:568}:{width:390,height:844};
        const page=await active.newPage({viewport,isMobile:mobile,hasTouch:mobile});
        await page.route(/^https?:/,route=>{errors.push('Unexpected network request');return route.abort();});
        page.setDefaultTimeout(3500);
        page.on('pageerror',e=>errors.push(String(e)));
        page.on('dialog',d=>{errors.push('Unexpected dialog: '+d.type()); return d.dismiss();});
        page.on('popup',popup=>{errors.push('Unexpected popup'); return popup.close();});
        let trace;
        try {
          trace=await check(page,mode,id);
          assert.equal(await page.evaluate(()=>trace.micRequests),0);
          assert.deepEqual(errors,[]); console.log(id,'PASS');
        } catch(e) { errors.push(e.stack); console.error(id,e); process.exitCode=1; }
        finally {
          trace ??= await page.evaluate(()=>({...window.trace,hint:document.querySelector('#feedbackHint')?.textContent})).catch(()=>null);
          if(errors.length) await page.screenshot({path:join(out,id+'-error.png')}).catch(()=>{});
          writeFileSync(join(out,id+".json"),JSON.stringify({version:active.version(),viewport,errors,trace},null,2));
          await page.close();
        }
      }
    } finally { await active.close(); }
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
