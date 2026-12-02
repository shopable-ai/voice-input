'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const { setImmediate: settle } = require('node:timers/promises');
const { test } = require('node:test');
const ts = require('typescript');

function loadController() {
  const load = Module._load;
  const compileTs = Module._extensions['.ts'];
  const native = {
    'react-native': { Platform: { OS: 'android' } },
    'expo-crypto': { randomUUID },
    'expo/fetch': { fetch: () => assert.fail('HTTP belongs to the fake WAV driver') },
    'expo-file-system': {},
  };
  Module._load = function (request, ...args) {
    if (Object.hasOwn(native, request)) return native[request];
    return load.call(this, request, ...args);
  };
  Module._extensions['.ts'] = (mod, filename) => {
    // Metro supplies __DEV__ to mobile modules, including later async callbacks.
    const source = 'const __DEV__ = false;\n' + readFileSync(filename, 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    mod._compile(outputText, filename);
  };
  try {
    return { ...require('../src/controller.ts'), ...require('../src/core.ts') };
  } finally {
    Module._load = load;
    if (compileTs) Module._extensions['.ts'] = compileTs;
    else delete Module._extensions['.ts'];
  }
}

const { LocalVoiceController, hash, renderAppend } = loadController();
const { capturePlan } = require('../src/refinement/segmentStore');
const INITIAL_DRAFT = '# 已有文稿';
const WAV_URI = 'file:///fake-wav';
const ENDPOINTS = { stream: 'wss://asr.example.test', wav: 'https://asr.example.test/recognize' };

function fakeStore() {
  const doc = { id: 'local-draft', generation: 3, revision: 7, next_seq: 1, body: INITIAL_DRAFT };
  const rows = new Map();
  const commits = [];
  return {
    commits,
    document: () => ({ ...doc }),
    pending: () => [...rows.values()].filter(row => row.status === 'PENDING'),
    pendingFinal: () => null,
    captureRefinement: settings => capturePlan(null, { locale: settings.lang }, hash),
    journal: {
      reserve(docId, id, identityHash) {
        const row = { id, doc_id: docId, generation: doc.generation, seq: doc.next_seq++,
          identity_hash: identityHash, status: 'PENDING' };
        rows.set(id, row);
        return row;
      },
      operation: id => rows.get(id) ?? null,
    },
    discardHead(id) {
      rows.get(id).status = 'SKIPPED';
      return { status: 'skipped' };
    },
    commitOriginal(candidate, context) {
      commits.push({ candidate, context });
      rows.get(candidate.operationId).status = 'COMMITTED';
      doc.body += renderAppend(doc.body, candidate.formatIntent, candidate.text);
      doc.revision++;
      return this.document();
    },
  };
}

function fakeWavDriver(samples) {
  const pcm = new Uint8Array(samples * 2);
  let offset = 0;
  return {
    finalizedBytes: 0,
    stops: 0,
    requests: [],
    async prepare(signal) {
      this.captureSignal = signal;
      return true;
    },
    configure() {
      offset = 0;
      this.finalizedBytes = 0;
    },
    start: async () => WAV_URI,
    async stop() {
      this.stops++;
      this.finalizedBytes = pcm.byteLength;
      return WAV_URI;
    },
    listen() {},
    unlisten() {},
    cleanup() {},
    readPcmFrame(size, flush) {
      const available = pcm.byteLength - offset;
      if (!available || (!flush && available < size)) return null;
      const frame = pcm.subarray(offset, offset + Math.min(size, available));
      offset += frame.byteLength;
      return frame;
    },
    async batchFrames(uri) {
      assert.equal(uri, WAV_URI);
      return samples;
    },
    recognizeBatch(settings, uri, signal) {
      assert.equal(uri, WAV_URI);
      assert.equal(settings.endpoint, ENDPOINTS.wav);
      // Keep the transport pending across abort so a late HTTP reply can be injected.
      return new Promise((answer, fail) => this.requests.push({ answer, fail, signal }));
    },
  };
}

function harness(t, route, { samples = 962, feedback = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  t.mock.method(performance, 'now', () => Date.now());
  const sockets = [];
  const webSocket = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
  globalThis.WebSocket = class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    readyState = Socket.CONNECTING;
    control = [];

    constructor() { sockets.push(this); }

    open() {
      this.readyState = Socket.OPEN;
      this.receive = this.onmessage;
      this.onopen();
    }

    send(payload) {
      if (typeof payload === 'string') this.control.push(JSON.parse(payload));
    }

    close() { this.readyState = 3; }

    reply(text, isFinal = true) {
      // Exercise a callback already queued when the socket handlers were detached.
      this.receive({ data: JSON.stringify({ mode: 'online', wav_name: this.control[0].wav_name,
        text, is_final: isFinal }) });
    }
  };

  const driver = fakeWavDriver(samples);
  const store = fakeStore();
  const views = [], cues = [], barriers = [];
  const controller = new LocalVoiceController(store, driver, view => views.push(view), () => {},undefined,feedback?{emit:e=>cues.push(e),holdCapture:async()=>{barriers.push('held')},releaseCapture:()=>barriers.push('released')}:undefined);
  t.after(async () => {
    try {
      await controller.dispose();
    } finally {
      Object.defineProperty(globalThis, 'WebSocket', webSocket);
    }
  });
  const view = () => views.at(-1);
  const settings = { endpoint: ENDPOINTS[route], lang: 'zh', authorized: true, uiLocale: 'system',
    haptic: true, guide: true, farDouble: false, split: 0.4, localRefinement: false };

  async function record(partial) {
    assert.equal(controller.begin(settings), true);
    await settle();
    assert.equal(view().phase, 'recording', view().message);
    const socket = sockets.at(-1);
    if (route === 'stream') {
      socket.open();
      if (partial !== undefined) {
        socket.reply(partial, false);
        assert.equal(view().phase, 'recording');
        assert.equal(view().text, partial);
      }
    }
    return socket;
  }

  function waiting(socket) {
    assert.equal(view().phase, 'finalizing');
    assert.equal(controller.busy, true);
    if (route === 'wav') {
      const request = driver.requests.at(-1);
      assert.ok(request, 'WAV recognition starts after capture stops');
      return request;
    }
    assert.deepEqual(socket.control.filter(frame => frame.is_speaking === false), [{ is_speaking: false }]);
    return { answer: text => socket.reply(text), fail: () => socket.onerror() };
  }

  function untouched() {
    assert.equal(store.commits.length, 0);
    assert.equal(store.document().body, INITIAL_DRAFT);
  }

  function ended(...phases) {
    assert.ok(phases.includes(view().phase), 'Unexpected voice state: ' + JSON.stringify(view()));
    assert.equal(controller.busy, false);
    assert.deepEqual(store.pending(), []);
  }

  return { controller, driver, store, views, record, waiting, untouched, ended, view, cues, barriers, settings };
}

for (const route of Object.keys(ENDPOINTS)) {
  test(route + ' commits only the final, locks format, and keeps equal recordings distinct', async t => {
    const h = harness(t, route);
    const preview = '语音字幕';
    const finalDelta = '，完整终稿。';
    const raw = route === 'stream' ? preview + finalDelta : '  完整终稿。  ';
    const reply = route === 'stream' ? finalDelta : raw;
    for (let index = 0; index < 2; index++) {
      const socket = await h.record(preview);
      assert.equal(h.store.commits.length, index);
      h.controller.setFormat('bold');
      const finished = h.controller.finish('h2');
      h.controller.setFormat('list');
      const duplicateFinish = h.controller.finish('quote');
      await settle();
      const result = h.waiting(socket);
      assert.equal(h.store.commits.length, index, 'preview and release cannot commit alone');
      assert.equal(h.driver.stops, index + 1);
      if (route === 'wav') assert.equal(h.driver.requests.length, index + 1);
      result.answer(reply);
      result.answer('重复终稿');
      await Promise.all([finished, duplicateFinish]);
      await h.controller.finish('h1');
      h.ended('committed');
      assert.equal(h.store.commits.length, index + 1);
      const { candidate, context } = h.store.commits[index];
      assert.equal(candidate.text, raw);
      assert.equal(candidate.formatIntent, 'h2');
      assert.equal(context.identity.formatIntent, 'h2');
      assert.equal(context.identity.segmentId, candidate.operationId);
      assert.equal(context.identity.sequence, index + 1);
      assert.equal(context.identity.documentVersion, 7 + index);
    }
    const [first, second] = h.store.commits;
    assert.notEqual(first.candidate.operationId, second.candidate.operationId);
    assert.notEqual(first.context.identity.attemptId, second.context.identity.attemptId);
    assert.equal(h.views.filter(v => v.phase === 'committed').length, 2);
    assert.equal(h.views.some(v => v.phase === 'awaiting_confirmation'), false);
    assert.equal(h.store.document().body, INITIAL_DRAFT + ('\n\n## ' + raw.trim()).repeat(2) + '\n');
  });

  test(route + ' can cancel while waiting and ignores the old final during the next recording', async t => {
    const h = harness(t, route);
    const socket = await h.record('仅供预览');
    const finished = h.controller.finish('h2');
    await settle();
    const result = h.waiting(socket);
    await h.controller.finish('cancel');
    await finished;
    h.ended('cancelled');
    if (route === 'wav') assert.equal(result.signal.aborted, true);
    else assert.equal(socket.readyState, 3);
    await h.record();
    result.answer('已取消段的旧终稿');
    await settle();
    assert.equal(h.view().phase, 'recording');
    h.untouched();
    await h.controller.cancel();
    h.ended('cancelled');
  });

  test(route + ' rejects an ASR failure without committing', async t => {
    const h = harness(t, route);
    const socket = await h.record('识别中断前的字幕');
    const finished = h.controller.finish('h2');
    await settle();
    h.waiting(socket).fail(Error('fake ASR failure'));
    await finished;
    h.ended('failed');
    h.untouched();
  });

  test(route + ' times out waiting for the final and ignores a late reply', async t => {
    const h = harness(t, route);
    const socket = await h.record('超时前的字幕');
    const finished = h.controller.finish('h2');
    await settle();
    const result = h.waiting(socket);
    t.mock.timers.tick(7999);
    await settle();
    assert.equal(h.view().phase, 'finalizing');
    h.untouched();
    t.mock.timers.tick(2);
    await finished;
    h.ended('failed');
    if (route === 'wav') assert.equal(result.signal.aborted, true);
    else assert.equal(socket.readyState, 3);
    result.answer('超时后送达的终稿');
    await settle();
    h.ended('failed');
    h.untouched();
  });

  for (const value of ['', ' \t\n']) {
    test(route + ' ignores a ' + (value ? 'whitespace-only' : 'zero-length') + ' final', async t => {
      const h = harness(t, route);
      const socket = await h.record();
      const finished = h.controller.finish('h2');
      await settle();
      h.waiting(socket).answer(value);
      await finished;
      h.ended('failed');
      h.untouched();
    });
  }

  test(route + ' ignores silence without usable captured frames', async t => {
    const h = harness(t, route, { samples: 0 });
    const socket = await h.record();
    await h.controller.finish('h2');
    if (route === 'stream') assert.ok(socket.control.every(frame => frame.is_speaking !== false));
    else assert.deepEqual(h.driver.requests, []);
    h.ended('failed');
    h.untouched();
  });

  test(route + ' cancels at the 60-second recording watchdog without requesting a final', async t => {
    const h = harness(t, route);
    const socket = await h.record('仍在录音的字幕');
    h.controller.setFormat('h2');
    t.mock.timers.tick(59999);
    assert.equal(h.view().phase, 'recording');
    assert.equal(h.driver.stops, 0);
    t.mock.timers.tick(2);
    await settle();
    h.ended('cancelled', 'failed');
    assert.equal(h.driver.captureSignal.aborted, true);
    if (route === 'stream') {
      assert.ok(socket.control.every(frame => frame.is_speaking !== false));
      socket.reply('看门狗取消后的终稿');
    } else assert.deepEqual(h.driver.requests, []);
    await h.controller.finish('h2');
    assert.equal(h.driver.stops, 1);
    h.untouched();
  });
}

test('R2.5 start/stop/local commit are separate proved events, duplicate final has no cue', async t=>{
  const h=harness(t,'wav',{feedback:true});
  const socket=await h.record();
  assert.deepEqual(h.cues.map(e=>e.kind),['start']);
  assert.equal(h.cues[0].evidenceLevel,'CAPTURE_CONFIRMED');
  const finished=h.controller.finish('plain');await settle();
  assert.deepEqual(h.cues.map(e=>e.kind),['start','stop']);
  assert.equal(h.store.commits.length,0);
  const result=h.waiting(socket);result.answer('test');result.answer('duplicate');await finished;
  assert.deepEqual(h.cues.map(e=>e.kind),['start','stop','local']);
  assert.equal(h.cues[2].evidenceLevel,'LOCAL_COMMITTED');
  assert.equal(new Set(h.cues.map(e=>e.segmentId)).size,1);
  assert.equal(new Set(h.cues.map(e=>e.eventId)).size,3);
});
test('R2.5 late failed ASR cannot claim local completion; a new segment owns its own events', async t=>{
  const h=harness(t,'wav',{feedback:true});
  let socket=await h.record();let finished=h.controller.finish('plain');await settle();
  h.waiting(socket).fail(Error('fixture failure'));await finished;
  assert.deepEqual(h.cues.map(e=>e.kind),['start','stop','failed']);
  assert.equal(h.store.commits.length,0);
  const first=h.cues[0].segmentId;
  socket=await h.record();assert.notEqual(h.cues.at(-1).segmentId,first);
  await h.controller.cancel();
  assert.equal(h.cues.at(-1).kind,'failed');
  assert.equal(h.cues.at(-1).stage,'captureInterrupted');
  assert.ok(!h.cues.some(e=>e.kind==='local'));
});

test('R2.5 denied microphone does not emit start or local completion',async t=>{
 const h=harness(t,'wav',{feedback:true});h.driver.prepare=async()=>false;
 assert.equal(h.controller.begin(h.settings),true);await settle();await settle();
 h.ended('failed');h.untouched();
 assert.deepEqual(h.cues.map(e=>e.kind),['failed']);
 assert.equal(h.cues[0].stage,'captureFailed');
});
test('R2.5 failed local write cannot emit completion',async t=>{
 const h=harness(t,'wav',{feedback:true});h.store.commitOriginal=()=>{throw Error('injected transaction failure')};
 let retry;
 h.store.saveOriginalForRetry=(candidate,context)=>{retry={candidate,context}};
 const socket=await h.record();const finished=h.controller.finish('h2');await settle();
 h.waiting(socket).answer('not committed');await finished;
 assert.equal(retry.candidate.text,'not committed');
 assert.equal(retry.context.identity.formatIntent,'h2');
 assert.equal(h.view().phase,'failed');assert.equal(h.store.commits.length,0);
 assert.deepEqual(h.cues.map(e=>e.kind),['start','stop','failed']);
 assert.equal(h.cues.at(-1).stage,'localSaveFailed');
});
