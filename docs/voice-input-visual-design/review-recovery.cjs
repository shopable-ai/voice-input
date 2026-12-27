// node review-recovery.cjs <fresh output directory>
'use strict';
const assert = require('node:assert/strict');
const {mkdirSync, writeFileSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium, webkit} = require('playwright');
const url = pathToFileURL(join(__dirname,'preview.html')).href + '?feedback=meow';
const out = resolve(process.argv[2]);
mkdirSync(out,{recursive:true});

function observe(scenario) {
  const slow=scenario==='recovery';
  const log = window.recovery = {resumes:[], notes:[], hints:[], listens:[], pulses:[], micRequests:0};
  const now = () => performance.now();
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
    log.micRequests++;
    throw Error('No microphone in this preview');
  };
  Object.defineProperty(navigator,'vibrate',{value:value=>{ log.pulses.push(value); return true; }});
  if(scenario==='missing') {
    for(const key of ['AudioContext','webkitAudioContext']) Object.defineProperty(window,key,{value:undefined});
    window.readClock=()=>undefined;
    return;
  }
  const Native = window.AudioContext || window.webkitAudioContext;
  const meters = [];
  let context;
  window.AudioContext = class extends Native {
    constructor(...args) {
      super(...args);
      context = this;
      if (slow && !log.resumes.length) this.pending = super.suspend();
    }
    // Hold only the first request. The native clock must be running before retry.
    get state() { return this.pending ? 'suspended' : super.state; }
    async resume() {
      if (!this.pending) return super.resume();
      const event = {at:now(), delayMs:450};
      log.resumes.push(event);
      await Promise.all([this.pending, new Promise(done=>setTimeout(done,event.delayMs))]);
      event.before = super.state;
      await super.resume();
      this.pending = null;
      Object.assign(event,{done:now(), after:super.state});
    }
    createBufferSource() {
      const source = super.createBufferSource(), {connect,start,stop} = source;
      const note = {stops:[]};
      // Parallel post-gain meter. Read before the output is disconnected.
      source.connect = (gain,...args) => {
        const result = connect.call(source,gain,...args);
        const meter = this.createAnalyser(), disconnect = gain.disconnect;
        meter.fftSize = 16384;
        gain.connect(meter);
        const samples = new Float32Array(meter.fftSize);
        const peak = () => {
          meter.getFloatTimeDomainData(samples);
          return samples.reduce((max,x)=>Math.max(max,Math.abs(x)),0);
        };
        gain.disconnect = (...args) => {
          const value = peak();
          const result = disconnect.apply(gain,args);
          note.disconnect ??= {at:now(), clock:this.currentTime, peak:value};
          return result;
        };
        if (!slow) meters.push(peak);
        return result;
      };
      source.start = (when=0,...args) => {
        if(scenario==='failure' && !log.failedAt) {
          log.failedAt=now();
          throw Error('Injected playback failure');
        }
        start.call(source,when,...args);
        log.notes.push(Object.assign(note,{at:now(), clock:this.currentTime, when,
          duration:source.buffer.duration, channels:source.buffer.numberOfChannels}));
        // Let the scheduler finish registering the voice and its timers before
        // sending the simulated interruption. No Playwright round trip here.
        if(log.notes.length===2 && window.interruptQueued) {
          // A cold audio clock may still be at zero after the second source
          // was scheduled. Trigger inside the actual sounding interval.
          const interrupt=()=>{
            if(this.currentTime<log.notes[0].when+.08) setTimeout(interrupt,5);
            else window.interruptQueued();
          };
          queueMicrotask(interrupt);
        }
      };
      source.stop = (when=0) => {
        stop.call(source,when);
        note.stops.push({at:now(), clock:this.currentTime, when});
      };
      source.addEventListener('ended',()=>note.ended=now());
      return source;
    }
  };
  window.readClock = () => context?.currentTime;
  function switching() {
    log.switch = {at:now(),clock:context.currentTime,peaks:meters.map(read=>read()), drafts:structuredClone({local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))})};
  }
  if(['queued','stop','next','haptic','off','tab','exit','blur','background'].includes(scenario)) {
    window.interruptQueued=()=>{
      const prefs=!document.querySelector('#overlay').hidden;
      const root=prefs?'#feedbackDemo':'#studioFeedback';
      const click=selector=>document.querySelector(selector).click();
      switching();
      if(scenario==='blur') window.dispatchEvent(new Event('blur'));
      else if(scenario==='background') {
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
      } else if(['queued','haptic','off'].includes(scenario)) {
        const mode=scenario==='queued'?'piano':scenario;
        if(prefs) {
          const el=document.querySelector('#interaction');
          el.value=mode; el.dispatchEvent(new Event('change',{bubbles:true}));
        } else click('#feedbackModes [data-value='+mode+']');
      } else click({stop:root+' .listen',next:root+' .nextSong',tab:'#tabs button:first-child',exit:'#exit'}[scenario]);
    };
  }
  document.addEventListener('click',e=>{
    if (e.target.closest('.listen')) log.listens.push({at:now(), sources:log.notes.length});
  },true);
  document.addEventListener('DOMContentLoaded',()=>{
    for (const hint of document.querySelectorAll('.player small')) {
      new MutationObserver(()=>log.hints.push({at:now(), id:hint.id, text:hint.textContent}))
        .observe(hint,{childList:true});
    }
  });
}

async function exercise(page,mobile,scenario,id,report) {
  const prefs=mobile || scenario==='tab' || scenario==='exit';
  const root=prefs?'#feedbackDemo':'#studioFeedback';
  const listen = root+' .listen';
  const press = selector=>mobile?page.tap(selector):page.click(selector);
  const shot = name=>page.screenshot({path:join(out,id+'-'+name+'.png')});
  const open=async()=>{
    await press('#settings'); await press('#tabs button:nth-child(3)');
    await page.locator(root).evaluate(el=>el.scrollIntoView({block:'center'}));
  };
  const capture = async name=>{
    const snap = report[name] = await page.evaluate(()=>({
      at:performance.now(), clock:readClock(), sources:recovery.notes.length, drafts:{local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))},
      live:document.querySelector('#phone').classList.contains('live'),
      mode:document.querySelector('#interaction').value,
      overlay:!document.querySelector('#overlay').hidden,
      selected:document.querySelector('#feedbackModes [aria-pressed=true]').dataset.value,
      players:[...document.querySelectorAll('.player')].map(el=>({
        song:el.querySelector('.piece b').textContent, step:el.querySelector('.step').textContent,
        hint:el.querySelector('small').textContent, position:el.querySelector('.piece span').textContent,
        listen:el.querySelector('.listen').textContent}))
    }));
    assert.deepEqual(snap.drafts,{local:[], desk:[], laptop:[]});
    assert.equal(snap.live,false);
    assert.equal(snap.mode,snap.selected);
    assert.deepEqual(snap.players[0],snap.players[1]);
    return snap;
  };
  await page.addInitScript(observe,scenario);
  await page.goto(url);
  if (prefs) await open();
  const initial = await capture('initial');
  assert.equal(initial.mode,'meow');
  assert.equal(initial.sources,0);
  assert.equal(initial.overlay,prefs);
  assert.equal(initial.players[0].song,'云海晨光');
  assert.equal(initial.players[0].position,'第 1 首　0 / 24 拍');
  assert.equal(initial.players[0].step,'试听一声');
  if(scenario==='missing') {
    assert.match(initial.players[0].hint,/不支持猫叫/);
    assert.equal(await page.locator('.player :is(.piece,.step,.listen,.nextSong)[hidden]').count(),8);
    assert.ok(await page.isVisible(root+' small'));
    await shot('unavailable');
    if(prefs) await press('#exit');
    await press('#tap'); await press('#hold'); await page.waitForTimeout(620);
    report.dictation=await page.evaluate(()=>({drafts:{local:localDraft, ...Object.fromEntries(computers.map(device => [device.id,device.received]))},live:!!capture}));
    assert.deepEqual(report.dictation,{live:false,drafts:{local:[{text:'明早六点，去山顶看日出。',format:'plain'}],desk:[],laptop:[]}});
    await shot('dictation');
  } else if(scenario==='failure') {
    await press(root+' .step');
    await page.waitForFunction(()=>recovery.failedAt);
    await page.waitForTimeout(620);
    const failed=await capture('failed');
    assert.equal(failed.sources,0);
    assert.equal(failed.mode,'meow');
    assert.equal(failed.players[0].position,initial.players[0].position);
    assert.match(failed.players[0].hint,/暂时无法发声，请检查浏览器的声音权限或重试/);
    assert.ok(await page.isVisible(root+' small'));
    await shot('failed');
    await press(root+' .step');
    await page.waitForFunction(()=>recovery.notes[0]?.disconnect);
    const retried=await capture('retried');
    assert.equal(retried.sources,1);
    assert.equal(retried.players[0].hint,initial.players[0].hint);
    assert.equal(retried.players[0].position,'第 1 首　1 / 24 拍');
    const [n]=await page.evaluate(()=>recovery.notes);
    assert.ok(n.channels===1 && n.disconnect.peak>.01 && !n.stops.length);
    await shot('retried');
  } else if (scenario==='recovery') {
    await press(listen);
    await page.waitForFunction(()=>recovery.hints.some(h=>h.text.includes('暂时无法发声')));
    const timeout = await capture('timeout');
    await page.waitForFunction(()=>recovery.resumes[0]?.done);
    await page.waitForTimeout(620);
    const idle = await capture('afterResume');
    await shot('timeout');
    const {resumes,hints} = await page.evaluate(()=>recovery);
    assert.equal(resumes.length,1);
    const [r] = resumes;
    assert.equal(r.before,'suspended');
    assert.equal(r.after,'running');
    assert.ok(r.done-r.at>=449 && idle.at-r.done>=619);
    const errors = hints.filter(h=>h.text.includes('暂时无法发声'));
    assert.deepEqual(errors.map(h=>h.id).sort(),['feedbackHint','studioHint']);
    report.hintDelayMs = errors.map(h=>h.at-r.at);
    assert.ok(errors.every(h=>h.at-r.at>=99 && h.at<r.done));
    assert.equal(timeout.sources,0);
    assert.equal(idle.sources,0);
    assert.deepEqual(idle.players,timeout.players);
    assert.match(idle.players[0].hint,/暂时无法发声，请检查浏览器的声音权限或重试/);
    assert.equal(idle.players[0].listen,'试听整曲');
    assert.equal(idle.players[0].position,initial.players[0].position);
    assert.ok(await page.isVisible(mobile?'#feedbackHint':'#studioHint'));
    await press(listen);
    await page.waitForFunction(()=>recovery.notes.length>0);
    const playing = await capture('retry');
    assert.equal(playing.players[0].listen,'停止试听');
    assert.equal(playing.players[0].hint,initial.players[0].hint);
    await shot('retry');
    await page.waitForFunction(()=>document.querySelector('.listen').textContent==='试听整曲',null,{timeout:12000});
    const done = await capture('complete');
    const {notes,listens} = await page.evaluate(()=>recovery);
    assert.deepEqual(listens.map(event=>event.sources),[0,0]);
    assert.equal(done.sources,24);
    assert.deepEqual(done.players,initial.players);
    await shot('complete');
    const starts=notes.map(n=>1000*Math.max(n.clock,n.when));
    report.intervalErrorsMs=starts.slice(1).map((t,i)=>t-starts[i]-[420,260,320][i%3]);
    assert.ok(report.intervalErrorsMs.every(ms=>Math.abs(ms)<=10));
    assert.ok(notes.every(n=>n.at>=listens[1].at && n.channels===1 && !n.stops.length && n.disconnect?.peak>.01));
  } else {
    await press(listen);
    // Wait for a scheduled source, not a fixed wall-clock offset from the click.
    await page.waitForFunction(()=>recovery.switch && recovery.notes.length>=2,null,{polling:5});
    const switched = await capture('switched');
    await page.waitForTimeout(620);
    if(['tab','exit','blur','background'].includes(scenario)) {
      const away=await capture('away');
      assert.equal(away.sources,2);
      if(scenario==='exit') await open();
      if(scenario==='tab') await press('#tabs button:nth-child(3)');
      if(scenario==='blur') await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      if(scenario==='background') await page.evaluate(()=>{
        delete document.hidden; document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForTimeout(620);
    }
    const idle = await capture('afterSwitch');
    await shot('stopped');
    const {notes,switch:event} = await page.evaluate(()=>recovery);
    assert.deepEqual(event.drafts,initial.drafts);
    assert.equal(switched.sources,2);
    assert.equal(idle.sources,2);
    assert.equal(idle.mode,({queued:'piano',haptic:'haptic',off:'off'})[scenario]??'meow');
    assert.equal(idle.overlay,prefs);
    assert.equal(idle.players[0].listen,'试听整曲');
    assert.equal(idle.players[0].song,scenario==='next'?'风铃小径':'云海晨光');
    assert.equal(idle.players[0].position,scenario==='next'?'第 2 首　0 / 24 拍':initial.players[0].position);
    assert.deepEqual(idle.players,switched.players);
    const [active,queued] = notes;
    assert.ok(active.when<event.clock && event.clock<active.when+active.duration);
    assert.ok(event.peaks[0]>.01 && event.peaks[1]===0);
    assert.ok(queued.clock<queued.when && queued.at<=event.at && event.clock<queued.when);
    assert.ok(notes.every(n=>n.channels===1 && n.stops.length===1));
    report.stopDelayMs = notes.map(n=>n.stops[0].at-event.at);
    assert.ok(report.stopDelayMs.every(ms=>ms>=0 && ms<=60));
    assert.ok(active.stops[0].when<=event.clock+.06);
    assert.ok(queued.stops[0].clock<queued.when && queued.stops[0].when<=queued.stops[0].clock);
    assert.ok(queued.disconnect.at>=event.at && queued.disconnect.clock<queued.when);
    assert.equal(queued.disconnect.peak,0);
    assert.ok(idle.at-event.at>=619);
    // Non-audio modes close the context, freezing its clock.
    if(!['off','haptic'].includes(scenario)) assert.ok(idle.clock>queued.when+queued.duration);
  }
  const trace = await page.evaluate(()=>recovery);
  assert.deepEqual(trace.pulses,[]);
  assert.equal(trace.micRequests,0);
}

let browser;
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
  try { await browser?.close(); } finally { process.exit(130); }
});
(async()=>{
  for (const engine of [chromium,webkit]) {
    browser = await engine.launch();
    try {
      const sizes={desktop:{width:1152,height:900},mobile:{width:320,height:568},'mobile-390':{width:390,height:844}};
      const scenarios=['recovery','failure','missing','queued','stop','next','off','haptic','blur','background','tab','exit'];
      for (const scenario of scenarios) for (const [device,viewport] of Object.entries(sizes)) {
        const mobile=device!=='desktop';
        const id = [engine.name(),device,scenario].join('-');
        const report = {version:browser.version(),viewport,errors:[]};
        const page = await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile});
        try {
          page.setDefaultTimeout(3500);
          page.on('pageerror',e=>report.errors.push(e.message));
          page.on('dialog',d=>{report.errors.push('Unexpected dialog: '+d.type()); return d.dismiss();});
          page.on('popup',popup=>{report.errors.push('Unexpected popup'); return popup.close();});
          await page.route(/^https?:/,route=>{report.errors.push('Unexpected network');return route.abort();});
          await exercise(page,mobile,scenario,id,report);
          assert.deepEqual(report.errors,[]);
          console.log(id,'PASS');
        } catch (error) {
          report.errors.push(error.stack);
          await page.screenshot({path:join(out,id+'-error.png')}).catch(()=>{});
          console.error(id,error);
          process.exitCode = 1;
        } finally {
          report.trace = await page.evaluate(()=>window.recovery).catch(()=>null);
          await page.close();
          writeFileSync(join(out,id+'.json'),JSON.stringify(report,null,2));
        }
      }
    } finally { await browser.close(); }
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
