const assert = require('node:assert/strict');

// Runs in the page. Keep the original player and read a digital sample downstream
// of each HTMLMediaElement. Headless Chrome cannot prove speaker audibility.
function installReceiverProbe() {
  const play = HTMLMediaElement.prototype.play;
  const analysers = new WeakMap();
  let context;
  const sounds = window.deliverySounds = [];
  const events = window.receiverEvents = {audio:[], vibrations:[], windows:[]};
  Object.defineProperty(navigator, 'vibrate', {configurable:true, value(pattern) {
    if (pattern !== 0) events.vibrations.push({pattern, at:Date.now()});
    return true;
  }});
  HTMLMediaElement.prototype.play = function () {
    const url = new URL(this.src, document.baseURI);
    const asset = url.searchParams.get('unstable_path') ?? url.pathname;
    const name = asset.match(/voice-(computer|failure|pending|success)[.]/)?.[1];
    if (!name) return play.call(this);
    sounds.push(name);
    const row = {name, request:Date.now(), muted:this.muted, volume:this.volume, peak:0};
    events.audio.push(row);
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    if (!analysers.has(this)) {
      const analyser = context.createAnalyser();
      context.createMediaElementSource(this).connect(analyser).connect(context.destination);
      analysers.set(this, analyser);
    }
    const analyser = analysers.get(this), values = new Float32Array(analyser.fftSize);
    const listeners = new AbortController();
    const sample = () => {
      if (listeners.signal.aborted || this.paused || this.ended) return;
      analyser.getFloatTimeDomainData(values);
      for (const x of values) row.peak = Math.max(row.peak, Math.abs(x));
      if (this.currentTime > 0 && row.peak > 0.001) row.firstSignal ??= Date.now();
      requestAnimationFrame(sample);
    };
    for (const type of ['playing','pause','ended','error']) this.addEventListener(type, () => {
      row[type] = Date.now();
      if (type === 'playing') sample();
      if (type === 'ended') Object.assign(row, {time:this.currentTime, duration:this.duration});
      if (type === 'ended' || type === 'error' || (type === 'pause' && !this.ended)) listeners.abort();
    }, {signal:listeners.signal, once:true});
    const promise = play.call(this);
    promise.catch(error => { row.error = error.name; listeners.abort(); });
    return promise;
  };

  // An explicitly opened menu/sheet may disappear on send or proof. A new one
  // must never mount, even if it is removed again before the next paint.
  const overlays = '[role="dialog"],[role="alertdialog"],[data-testid="sheet-backdrop"],[data-testid="receiver-delivery-preview"]';
  let watch;
  window.beginDelivery = () => {
    if (watch) throw new Error('Previous transaction not checked');
    watch = new Set(document.querySelectorAll(overlays));
    return {audio:events.audio.length, vibrations:events.vibrations.length, at:Date.now()};
  };
  window.endDelivery = () => { watch = null; };
  const send = '[role="dialog"][aria-label="Send to computer"], [role="dialog"][aria-label="发送到电脑"], [data-testid="sheet-content"] [data-testid="receiver-delivery"]';
  new MutationObserver(records => {
    for (const record of records) {
      for (const el of record.type === 'attributes' ? [record.target] : record.addedNodes) {
        if (el.nodeType !== 1) continue;
        if (el.matches(send) || el.querySelector(send)) window.reportDeliveryWindow('send dialog');
        if (!watch) continue;
        for (const node of [el, ...el.querySelectorAll(overlays)]) {
          if (node.matches(overlays) && !watch.has(node)) events.windows.push(node.getAttribute('aria-label') || node.dataset.testid || node.role);
        }
      }
    }
  }).observe(document, {subtree:true, childList:true, attributes:true, attributeFilter:['aria-label','role','data-testid']});
}

async function beginDelivery(page) {
  return page.evaluate(() => window.beginDelivery());
}

async function checkDelivery(page, mark, cue, {recorded=false, menu=false}={}) {
  if (cue) await page.waitForFunction(index => {
    const row = window.receiverEvents.audio[index];
    return row?.ended || row?.error;
  }, mark.audio);
  // Include the former post-play pulse and async fallbacks in the observation.
  await page.waitForTimeout(cue ? 160 : 650);
  const result = await page.evaluate(mark => {
    window.endDelivery();
    const {audio, vibrations, windows} = window.receiverEvents;
    const caption = document.querySelector('[data-testid="voice-transcript-caption"]');
    return {at:mark.at, audio:audio.slice(mark.audio), vibrations:vibrations.slice(mark.vibrations), windows,
      caption:caption?.textContent, label:caption?.getAttribute('aria-label'), checked:Date.now()};
  }, mark);
  assert.deepEqual(result.windows, []);
  if (!menu) assert.equal(await page.locator('[role="dialog"],[role="alertdialog"],[data-testid="sheet-backdrop"],[data-testid="receiver-delivery-preview"],[data-testid="receiver-delivery"]').count(), 0);
  assert.deepEqual(result.audio.map(a => a.name), cue ? [cue] : [], JSON.stringify(result));
  for (const a of result.audio) {
    assert.ok(!a.error && !a.muted && a.volume > 0 && a.playing <= a.firstSignal && a.firstSignal <= a.ended &&
      a.peak > 0.001 && a.time > 0 && Math.abs(a.time - a.duration) < 0.02, JSON.stringify(a));
  }
  // Distinguish the application's independent confirmed-start and stop pulses.
  assert.deepEqual(result.vibrations.map(v => v.pattern), recorded ? [70,50] : [], JSON.stringify(result));
  return result;
}

module.exports = {installReceiverProbe, beginDelivery, checkDelivery};
