const assert = require('node:assert/strict');

// Runs in the page. Keep the original player and read a digital sample downstream
// of each HTMLMediaElement. Headless Chrome cannot prove speaker audibility.
function installReceiverProbe() {
  const play = HTMLMediaElement.prototype.play;
  const sources = new WeakMap();
  const context = new AudioContext();
  let meterReady = false;
  let meterError;
  // The render thread keeps playing while the page is busy. A 265 ms clip can
  // finish before the playing listener or the first animation frame runs.
  const moduleUrl = URL.createObjectURL(new Blob([`
    registerProcessor('receiver-peak', class extends AudioWorkletProcessor {
      constructor({processorOptions}) {
        super();
        this.result = new Int32Array(processorOptions);
        this.peak = 0;
      }
      process([channels]) {
        if (Atomics.load(this.result, 2)) return false;
        for (const samples of channels) for (let i = 0; i < samples.length; i++) {
          const sample = Math.abs(samples[i]);
          if (sample > 0.001 && Atomics.load(this.result, 1) === 0) {
            Atomics.store(this.result, 1, currentFrame + i + 1);
          }
          this.peak = Math.max(this.peak, sample);
        }
        Atomics.store(this.result, 0, Math.floor(this.peak * 1e6));
        return true;
      }
    });
  `], {type:'text/javascript'}));
  window.receiverProbeReady = context.audioWorklet.addModule(moduleUrl).then(
    () => { meterReady = true; }, error => { meterError = String(error); }
  ).finally(() => URL.revokeObjectURL(moduleUrl));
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
    const listeners = new AbortController();
    let source, meter, result;
    try {
      if (!meterReady) throw new Error(meterError ?? 'Audio meter is still loading');
      // Give each play its own accumulator so a replay cannot reuse an old peak.
      result = new Int32Array(new SharedArrayBuffer(3 * Int32Array.BYTES_PER_ELEMENT));
      meter = new AudioWorkletNode(context, 'receiver-peak', {processorOptions:result.buffer});
      if (!sources.has(this)) {
        const node = context.createMediaElementSource(this);
        node.connect(context.destination);
        sources.set(this, node);
      }
      source = sources.get(this);
      row.requestFrame = Math.round(context.currentTime * context.sampleRate);
      // The meter's output is silent. Only the direct source path plays to the destination.
      source.connect(meter).connect(context.destination);
      if (context.state === 'suspended') void context.resume().catch(error => { row.probeError = String(error); });
    } catch (error) { row.probeError = String(error); }
    const stop = () => {
      if (listeners.signal.aborted) return;
      listeners.abort();
      if (result) Atomics.store(result, 2, 1);
      if (source && meter) {
        row.peak = Atomics.load(result, 0) / 1e6;
        row.firstSignalFrame = Atomics.load(result, 1) - 1;
        source.disconnect(meter);
        meter.disconnect();
      }
    };
    for (const type of ['playing','pause','ended','error']) this.addEventListener(type, () => {
      row[type] = Date.now();
      if (type === 'ended') Object.assign(row, {time:this.currentTime, duration:this.duration});
      if (type === 'ended' || type === 'error' || (type === 'pause' && !this.ended)) stop();
    }, {signal:listeners.signal, once:true});
    const promise = play.call(this);
    promise.catch(error => { row.error = error.name; stop(); });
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
  return page.evaluate(async () => {
    await window.receiverProbeReady;
    return window.beginDelivery();
  });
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
    assert.ok(!a.error && !a.probeError && !a.muted && a.volume > 0 && a.request <= a.playing && a.playing <= a.ended &&
      a.firstSignalFrame >= a.requestFrame &&
      a.peak > 0.001 && a.time > 0 && Math.abs(a.time - a.duration) < 0.02, JSON.stringify(a));
  }
  // Distinguish the application's independent confirmed-start and stop pulses.
  assert.deepEqual(result.vibrations.map(v => v.pattern), recorded ? [70,50] : [], JSON.stringify(result));
  return result;
}

module.exports = {installReceiverProbe, beginDelivery, checkDelivery};
