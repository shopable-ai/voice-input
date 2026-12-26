'use strict';
// Started by iat-loopback.py. Substitute the hardware and route only to its loopback TLS listener.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {once} = require('node:events');
const {readFileSync} = require('node:fs');
const Module = require('node:module');
const {DatabaseSync} = require('node:sqlite');
const {setImmediate: settle, setTimeout: delay} = require('node:timers/promises');
const ts = require('typescript');
const port = Number(process.argv[2]);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const origin = process.env.EXPO_PUBLIC_VOICE_IAT_ORIGIN = 'https://fixture.local:18769';
const endpoint = 'wss://fixture.local:18769/asr/04/xfyun-iat-v2/r1';
const db = new DatabaseSync(':memory:');
const long = process.argv[3] === 'long';
const chunks = long ? 1325 : 310; // 53 s or 12.4 s plus a partial frame on release.
const capture = new Uint8Array(chunks * 1280 + 274);
const events = new Map();
let id, start, available = 0, offset = 0;
const elapsed = () => Math.round(performance.now() - start);
const audit = {frames: [], stops: 0, receivedMs: [], previewsMs: [], commits: 0};
const pcm = {
  ids: async () => [], checkSpace: async () => true, remove: async () => {},
  addListener(name, fn) {events.set(name, fn); return {remove: () => events.delete(name)};},
  async start(value) {id = value; start = performance.now();},
  openReader(key, limit) {
    assert.equal(key, id); assert.equal(limit, null);
    return {close() {}, frame(size, flush) {
      const count = Math.min(size, available - offset);
      if (!count || (!flush && count < size)) return null;
      offset += count;
      return capture.slice(offset - count, offset).buffer;
    }};
  },
  async stop(key) {
    assert.equal(key, id);
    capture.fill(90, available);
    available = capture.length;
    return {bytes: available, hash: '0'.repeat(64), complete: true};
  },
};
const modules = {'react-native': {Platform:{OS:'android'}}, 'expo-crypto': {randomUUID},
  'expo-network': {}, 'expo-audio': {}, 'expo-file-system': {},
  'expo-modules-core': {requireOptionalNativeModule: name => name === 'VoiceRecordingNative' ? pcm : null},
  'expo-sqlite': {openDatabaseSync: () => ({execSync:q=>db.exec(q), closeSync:()=>db.close(),
    runSync:(q,...args)=>db.prepare(q).run(...args), getFirstSync:(q,...args)=>db.prepare(q).get(...args) ?? null,
    getAllSync:(q,...args)=>db.prepare(q).all(...args)})},
  'expo/fetch': {fetch(url, options) {
    assert.equal(url, origin + '/voice-input/asr-health.json'); assert.equal(options.body, undefined);
    return fetch(url.replace(origin, 'https://127.0.0.1:' + port), options);
  }},
};
const load = Module._load;
Module._load = function(name, ...args) {return modules[name] ?? load.call(this, name, ...args);};
Module._extensions['.ts'] = (module, path) => {
  const source = 'const __DEV__ = false;\n' + readFileSync(path, 'utf8');
  module._compile(ts.transpileModule(source, {fileName:path,
    compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}}).outputText, path);
};
const {createVoiceController, openStore} = require('../../src/voiceRuntime.ts');
const {prepareVoiceAsr} = require('../../src/asrReadiness.ts');
const {asrRoute, lanIat} = require('../../src/asrRoute.ts');
Module._load = load;
global.WebSocket = class extends WebSocket {
  constructor(url) {
    assert.equal(url, endpoint);
    super('wss://127.0.0.1:' + port + new URL(url).pathname);
    this.addEventListener('message', ({data}) => {
      const msg = JSON.parse(data);
      assert.equal(msg.wav_name, audit.attempt);
      assert.equal(msg.text_mode, 'snapshot');
      if (msg.is_final) {audit.finalMs = elapsed(); audit.coverage = msg.through_samples;}
      else if (msg.text.trim()) audit.receivedMs.push(elapsed());
    });
  }
  send(data) {
    if (typeof data !== 'string') audit.frames.push([elapsed(), data.byteLength / 2]);
    else {
      const msg = JSON.parse(data);
      if (msg.is_speaking) {audit.attempt = msg.wav_name; audit.headerMs = elapsed();}
      else {audit.stops++; audit.markerMs = elapsed();}
    }
    super.send(data);
  }
};
async function run() {
  const store = await openStore();
  const previews = [];
  const controller = createVoiceController(store, null, view => {
    if (view.phase === 'recording' && view.text) {previews.push(view.text); audit.previewsMs.push(elapsed());}
    if (view.phase === 'committed') {audit.commits++; audit.committedMs = elapsed();}
  }, () => {});
  try {
    await settle();
    assert.equal(lanIat.endpoint, endpoint);
    store.saveSettings({...store.settings(), endpoint, authorized:true, offlineMandarin:false, localInputUnpaired:true});
    const config = store.settings();
    const requested = performance.now();
    const socket = await prepareVoiceAsr(asrRoute(config.endpoint), new AbortController().signal, 'android');
    audit.preflightMs = Math.round(performance.now() - requested);
    assert.ok(controller.begin(config, undefined, false, undefined, undefined, socket));
    await settle();
    assert.ok(id && events.has('pcmAvailable'));
    audit.captureStartMs = Math.round(start - requested);
    for (let i = 0; i < chunks; ++i) {
      await delay(Math.max(0, (i + 1) * 40 - elapsed()));
      capture.fill(!long && i >= 125 && i < 150 ? 0 : i % 251 + 1, available, available + 1280);
      available += 1280;
      audit.firstPcmMs ??= elapsed();
      events.get('pcmAvailable')({id, bytes: available});
      if (i % 25 === 0) assert.equal(store.document().body, '');
      if ((i + 1) % 250 === 125 || i + 1 === chunks || (!long && i + 1 === 150)) {
        const sent = audit.frames.reduce((sum, [, samples]) => sum + samples, 0);
        assert.equal(sent, Math.floor(available / 1920) * 960);
        console.log(JSON.stringify({checkpoint:{ms:elapsed(), captured:available/2, sent,
          received:audit.receivedMs.length, accepted:previews.length, text:previews.at(-1) ?? ''}}));
      }
    }
    audit.previews = previews;
    assert.equal(store.document().body, '');
    assert.equal(audit.commits + audit.stops, 0);
    audit.beforeStop = {samplesSent: offset/2, frames:audit.frames.length, commits:audit.commits};
    console.log(JSON.stringify({beforeStop:true}));
    await once(process.stdin, 'data'); process.stdin.pause();
    audit.releaseMs = elapsed();
    await controller.finish('plain');
    for (let i = 0; i < 400 && !audit.commits; ++i) await delay(20);
    assert.deepEqual([audit.commits, audit.stops, audit.coverage], [1, 1, capture.length / 2]);
    audit.readbackText = store.document().body.trim();
    assert.equal(store.document().last_voice_op, id);
    assert.equal(store.journal.operation(id).status, 'COMMITTED');
    assert.equal(events.size, 0);
    audit.recording = id;
    audit.readback = true;
    console.log(JSON.stringify(audit));
  } finally {await controller.dispose(); store.close();}
}
run().catch(error => {console.error(error); process.exitCode = 1;});
