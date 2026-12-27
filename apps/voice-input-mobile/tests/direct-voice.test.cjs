'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const Module = require('node:module');
const { setImmediate: settle } = require('node:timers/promises');
const { test } = require('node:test');
const ts = require('typescript');

const http = { fetch: () => assert.fail('unexpected HTTP in direct voice tests') };

function loadController() {
  const load = Module._load;
  const compileTs = Module._extensions['.ts'];
  const native = {
    'react-native': { Platform: { OS: 'android' } },
    'expo-crypto': { randomUUID },
    'expo-modules-core': {},
    'expo/fetch': http,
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
    return { ...require('../src/controller.ts'), ...require('../src/core.ts'), ...require('../src/receiverDelivery.ts'),
      ...require('../src/receiverDeliveryActions.ts'), ...require('../src/useReceiverConnection.ts') };
  } finally {
    Module._load = load;
    if (compileTs) Module._extensions['.ts'] = compileTs;
    else delete Module._extensions['.ts'];
  }
}

const { LocalVoiceController, ReceiverDeliveryStore, matchesReceiverLane, hash, renderAppend,
  canRecoverDeliveryText, receiverDeliveryActions,
  inputTargetChoice, isLocalInputSelected, reconcilePanelChoice, receiverBindingProblem, receiverSendBlock, OPEN_FOCUSED_INPUT_INSTRUCTION } = loadController();
const { translate } = require('../src/i18n');
const { capturePlan } = require('../src/refinement/segmentStore');
const INITIAL_DRAFT = '# 已有文稿';
const WAV_URI = 'file:///fake-wav';
const STREAM_ENDPOINT = 'wss://asr.example.test/stream';
const LEGACY_ENDPOINT = 'https://asr.example.test/recognize';

test('only settled zero-write text is copyable, with no replay on panel or focused recovery', () => {
  const rejected = {state:'NOT_APPLIED', applyStatus:'REJECTED'};
  for (const directFocusedInput of [false, true]) {
    const base = {directFocusedInput, target:{kind:directFocusedInput?'macos_ax':'opendesk-panel'},
      status:'ACKED', receipt:rejected, wire:{kind:'segment', payload:'## 原文 🚀\n'}};
    const actions = entry => receiverDeliveryActions({entry, segment:null});
    assert.equal(canRecoverDeliveryText(base), true);
    assert.deepEqual(actions(base), []);
    for (const change of [{purpose:'newline'}, {wire:{kind:'newline'}}, {receipt:null},
      {receipt:{state:'NOT_APPLIED', applyStatus:'UNCERTAIN'}}, {receipt:{state:'APPLIED', applyStatus:'PROVED'}},
      {receipt:{state:'CANCELLED'}}, {receipt:{state:'UNDONE'}}, {status:'DISPATCHING'}]) {
      assert.equal(canRecoverDeliveryText({...base, ...change}), false);
    }
    for (const change of [{status:'UNCONFIRMED', receipt:null}, {status:'BLOCKED'},
      {receipt:{state:'RECEIVED'}}, {status:'BLOCKED', receipt:{state:'APPLYING'}},
      {status:'BLOCKED', receipt:{state:'UNKNOWN'}}]) {
      const pending = {...base, ...change};
      assert.equal(canRecoverDeliveryText(pending), false);
      assert.deepEqual(actions(pending), ['query']);
    }
  }
});

test('an authenticated panel keeps the local default after cold start with no capabilities', () => {
  const binding = {pairingEpoch:'mac'};
  const panel = {binding, health:{status:'online',panelDraftV1:true}};
  const offline = {binding, health:{status:'offline'}};
  const local = reconcilePanelChoice(panel, {});
  assert.deepEqual(local, {localInputPairingEpoch:'mac'});
  assert.equal(isLocalInputSelected(offline,local),true);
  assert.equal(isLocalInputSelected({...offline,binding:{pairingEpoch:'other'}},local),false);
  assert.equal(reconcilePanelChoice(panel,local),undefined);
  assert.equal(reconcilePanelChoice(panel,{receiverAutoSendEpoch:'mac'}),undefined);
  assert.equal(reconcilePanelChoice(offline,{}),undefined);
  assert.equal(reconcilePanelChoice({binding,health:{...panel.health,directFocusedInput:true}},{}),undefined);
});

test('offline panel reselection needs a prior choice and the same authenticated writable binding', () => {
  const binding = {senderId:randomUUID(), targetDeviceId:randomUUID(), pairingEpoch:randomUUID(), pin:'a'.repeat(64)};
  const id = randomUUID(), target = {id, bindingId:id, kind:'opendesk-panel'};
  const health = {status:'online', receiveReady:true, applyReady:true, panelDraftV1:true, target};
  const online = {binding, health};
  const offline = {binding, health:{status:'offline'}};
  const chosen = inputTargetChoice(online, {}, true);
  assert.equal(chosen.receiverAutoSendEpoch, binding.pairingEpoch);
  assert.deepEqual(reconcilePanelChoice(online, {receiverAutoSendEpoch:binding.pairingEpoch}),
    {panelSelection:chosen.panelSelection}, 'an existing explicit choice can upgrade while authenticated');
  const local = inputTargetChoice(offline, chosen, false);
  assert.equal(local.receiverAutoSendEpoch, null);
  assert.equal(reconcilePanelChoice(online, local), undefined);
  const pending = inputTargetChoice(offline, local, true);
  assert.equal(pending.receiverAutoSendEpoch, null);
  assert.equal(isLocalInputSelected(offline, pending), false);
  assert.equal(reconcilePanelChoice(offline, pending), undefined);
  const restored = {...pending, ...reconcilePanelChoice(online, pending)};
  assert.deepEqual(restored, chosen);
  assert.equal(reconcilePanelChoice(online, restored), undefined);
  assert.deepEqual(inputTargetChoice(offline, pending, false), local);
  const unknown = inputTargetChoice(offline, {}, true);
  assert.equal(unknown.receiverAutoSendEpoch, null);
  assert.equal(isLocalInputSelected(online, unknown), true);
  assert.deepEqual(reconcilePanelChoice(online, unknown), {localInputPairingEpoch:binding.pairingEpoch});
  const newID = randomUUID();
  for (const changed of [
    ...['senderId', 'targetDeviceId', 'pairingEpoch', 'pin'].map(field => ({binding:{...binding,[field]:newID}, health})),
    ...[{target:{...target,id:newID,bindingId:newID}}, {target:{...target,bindingId:newID}}, {target:null},
      {status:'reauthorize'}, {panelDraftV1:false}, {directFocusedInput:true}].map(patch => ({binding, health:{...health,...patch}})),
  ]) {
    const refused = {...pending, ...reconcilePanelChoice(changed, pending)};
    assert.equal(isLocalInputSelected(changed, refused), true);
    assert.equal(refused.receiverAutoSendEpoch, null);
    assert.equal(refused.panelSelection, undefined);
    assert.equal(isLocalInputSelected(online, refused), true, 'a later health reply cannot resurrect the offline tap');
  }
  for (const patch of [{applyReady:false}, {receiveReady:false}, {problem:'blocked'},
    {receiveReady:false,applyReady:false,target:null}]) {
    const paused = {binding,health:{...health,...patch}};
    assert.equal(reconcilePanelChoice(paused,pending),undefined);
    assert.equal(isLocalInputSelected(paused,pending),false);
    assert.equal(pending.receiverAutoSendEpoch,null);
    assert.deepEqual({...pending,...reconcilePanelChoice(online,pending)},chosen);
  }
  const replacement = {binding,health:{...health,target:{...target,id:newID,bindingId:newID}}};
  assert.equal(isLocalInputSelected(replacement,chosen),true);
  assert.equal(reconcilePanelChoice(replacement,chosen).receiverAutoSendEpoch,null);
});

test('unpaired recording requires explicit Local Draft selection and preserves saved receiver choices', () => {
  const fresh = { localInputUnpaired:false, localInputPairingEpoch:null, receiverAutoSendEpoch:null };
  const empty = { binding:null, target:null, bindingLoading:false };
  assert.equal(isLocalInputSelected(empty, fresh), false);
  const local = {...fresh, localInputUnpaired:true};
  assert.equal(isLocalInputSelected(empty, local), true);
  assert.equal(isLocalInputSelected({...empty, bindingLoading:true}, local), false);
  assert.equal(isLocalInputSelected({...empty, bindingLoading:true}, fresh), false);
  assert.equal(isLocalInputSelected({...empty, target:{status:'pending'}}, fresh), false);
  assert.equal(isLocalInputSelected({...empty, settings:{bindingReadFailed:true}}, fresh), false);
  const selected = {...fresh, receiverAutoSendEpoch:'mac'};
  const paired = {...empty, binding:{pairingEpoch:'mac'}, health:{panelDraftV1:true}};
  assert.equal(isLocalInputSelected(empty, selected), false);
  assert.equal(isLocalInputSelected(paired, selected), false);
  assert.equal(isLocalInputSelected(paired, {...selected, receiverAutoSendEpoch:'older'}), true);
  assert.equal(isLocalInputSelected({...paired, health:{directFocusedInput:true}}, fresh), false);
  assert.equal(isLocalInputSelected(paired, {...selected, localInputPairingEpoch:'mac'}), true);
});

test('direct dictation can use a confirmed local choice while the paired computer is still being checked',()=>{
  const direct={xfyunDirect:{authorized:true,revision:randomUUID()}};
  for(const epoch of [null,'paired']){
    const saved=inputTargetChoice({binding:epoch?{pairingEpoch:epoch}:null},direct,false);
    const checking={bindingLoading:true,storedPairingEpoch:epoch};
    assert.equal(isLocalInputSelected(checking,{...direct,...saved}),true);
    for(const other of [undefined,'pending-other',''])
      assert.equal(isLocalInputSelected({...checking,storedPairingEpoch:other},{...direct,...saved}),false);
    assert.equal(isLocalInputSelected(checking,{...direct,...saved,receiverAutoSendEpoch:'paired'}),false);
    assert.equal(isLocalInputSelected(checking,{...direct,...saved,panelSelection:{key:'old',pending:true}}),false);
    assert.equal(isLocalInputSelected(checking,saved),false);
  }
});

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

function fakeCaptureDriver(samples) {
  const pcm = new Uint8Array(samples * 2);
  let offset = 0;
  return {
    finalizedBytes: 0,
    stops: 0,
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
  };
}

function harness(t, { samples = 962, feedback = false, offline = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  t.mock.method(performance, 'now', () => Date.now());
  const rejectHttp = () => assert.fail('speech must not fall back to HTTP');
  const nativeFetch = t.mock.method(http, 'fetch', rejectHttp);
  const webFetch = t.mock.method(globalThis, 'fetch', rejectHttp);
  const sockets = [];
  const webSocket = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
  globalThis.WebSocket = class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    readyState = Socket.CONNECTING;
    control = [];
    pcmBytes = 0;

    constructor(endpoint) {
      assert.equal(endpoint, STREAM_ENDPOINT);
      sockets.push(this);
    }

    open() {
      this.readyState = Socket.OPEN;
      this.receive = this.onmessage;
      this.onopen();
    }

    send(payload) {
      if (typeof payload === 'string') this.control.push(JSON.parse(payload));
      else this.pcmBytes += payload.byteLength;
    }

    close() { this.readyState = 3; }

    reply(text, isFinal = true, fields = {}) {
      // Exercise a callback already queued when the socket handlers were detached.
      this.receive({ data: JSON.stringify({ mode: 'online', wav_name: this.control[0].wav_name,
        text, is_final: isFinal, ...fields }) });
    }
  };

  const driver = fakeCaptureDriver(samples);
  if (offline) {
    driver.batchFrames = async uri => {
      assert.equal(uri, WAV_URI);
      return samples;
    };
  }
  const store = fakeStore();
  const views = [], cues = [], barriers = [];
  const controller = new LocalVoiceController(store, driver, view => views.push(view), () => {},undefined,feedback?{emit:e=>cues.push(e),holdCapture:async()=>{barriers.push('held')},releaseCapture:()=>barriers.push('released')}:undefined);
  t.after(async () => {
    try {
      await controller.dispose();
    } finally {
      Object.defineProperty(globalThis, 'WebSocket', webSocket);
    }
    assert.equal(nativeFetch.mock.callCount(), 0);
    assert.equal(webFetch.mock.callCount(), 0);
    if (offline) assert.deepEqual(sockets, []);
  });
  const view = () => views.at(-1);
  const settings = { endpoint: offline ? '' : STREAM_ENDPOINT, lang: 'zh', authorized: !offline, uiLocale: 'system',
    ...(offline ? { offlineMandarin: true } : {}),
    haptic: true, guide: true, farDouble: false, split: 0.4, localRefinement: false };

  async function record(partial, onPreview, invocation, onFinal) {
    const before = sockets.length;
    const gate = onFinal ? { check: () => undefined, blocked: () => assert.fail('unexpected receiver block') } : undefined;
    assert.equal(controller.begin(settings, onPreview, invocation, onFinal, gate), true);
    await settle();
    assert.equal(view().phase, 'recording', view().message);
    assert.equal(sockets.length, before + 1);
    const socket = sockets.at(-1);
    socket.open();
    assert.equal(socket.control[0].is_speaking, true);
    assert.equal(socket.pcmBytes, Math.floor(samples * 2 / 1920) * 1920, 'complete PCM frames are sent while held');
    if (partial !== undefined) {
      socket.reply(partial, false);
      assert.equal(view().phase, 'recording');
      assert.equal(view().text, partial);
    }
    return socket;
  }

  function waiting(socket) {
    assert.equal(view().phase, 'finalizing');
    assert.equal(controller.busy, true);
    assert.equal(sockets.at(-1), socket, 'release keeps the recording socket');
    assert.equal(socket.pcmBytes, samples * 2, 'release flushes the remaining PCM on that socket');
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

  return { controller, driver, store, views, record, waiting, untouched, ended, view, cues, barriers, settings, sockets };
}

test('focused input gives localized recovery instructions when the Mac has no writable target', () => {
  const binding = { state:'ACTIVE', online:true, receiveReady:true, applyReady:false, target:null,
    capabilities:{openDeskInvocation:true} };
  for (const [reason, copy] of [
    ['unbound', /可编辑输入框.*⌃⇧V/],
    ['focus-required', /可编辑输入框.*⌃⇧V/],
    ['permission-required', /辅助功能/],
    ['shortcut-permission-required', /输入监控.*⌃⇧V/],
    ['unavailable', /密码框和只读内容/],
  ]) {
    const message = receiverBindingProblem({...binding, reason});
    assert.match(message, copy, reason);
    for (const locale of ['en', 'ja']) assert.notEqual(translate(locale, message), message, reason);
  }
  assert.equal(receiverBindingProblem({...binding, reason:'unbound'}), OPEN_FOCUSED_INPUT_INSTRUCTION);
  assert.equal(receiverBindingProblem({...binding, capabilities:{}, reason:'target-not-ready'}), '请在电脑上绑定或聚焦接收文稿。');
});

test('focused input blocks a lost, ended, or replaced invocation and keeps legacy refocus guidance', () => {
  const id = randomUUID();
  const original = {id, invocationId:id, kind:'macos_ax', label:'Browser · Draft'};
  const current = {...original, issue:'focus-required'};
  const blocked = {state:'ACTIVE', online:true, receiveReady:true, applyReady:false, target:current,
    capabilities:{openDeskInvocation:true} };
  const lostFocus = receiverBindingProblem({...blocked, reason:'focus-required'});
  assert.match(lostFocus, /原文已保留.*⌃⇧V.*重新发起/);
  for (const locale of ['en', 'ja']) assert.notEqual(translate(locale, lostFocus), lostFocus);
  assert.equal(receiverSendBlock(original, current, false, false, lostFocus), lostFocus);
  assert.match(receiverSendBlock(original, undefined, false, false, OPEN_FOCUSED_INPUT_INSTRUCTION), /原调用已结束.*原文已保留/);
  const replacementId = randomUUID();
  assert.match(receiverSendBlock(original, {...original, id:replacementId, invocationId:replacementId}, true), /另一轮.*原文/);
  assert.equal(receiverSendBlock(original, original, true), undefined);
  assert.equal(receiverBindingProblem({...blocked, reason:'target-not-ready'}), '请在 Mac 上回到本次语音输入的原输入框。');
});

test('direct Mac input keeps the reviewed UUID and gives recovery guidance in all locales', () => {
  const id = randomUUID();
  const newId = randomUUID();
  const original = {id, invocationId:id, kind:'macos_ax', label:'TextEdit', directFocusedInput:true};
  const next = {...original, id:newId, invocationId:newId};
  const binding = {state:'ACTIVE', online:true, receiveReady:true, applyReady:false, target:null,
    capabilities:{openDeskInvocation:true, directFocusedInput:true}};
  assert.equal(receiverSendBlock(original, original, true), undefined);
  assert.equal(receiverSendBlock(next, next, true), undefined);
  const focus = receiverBindingProblem({...binding, reason:'unbound'});
  const unavailable = receiverBindingProblem({...binding, reason:'unavailable'});
  const changed = receiverSendBlock(original, next, true);
  assert.match(focus, /聚焦要写入的可编辑输入框/);
  assert.doesNotMatch(focus, /发送/);
  assert.match(unavailable, /密码框和只读内容/);
  assert.match(changed, /原文已保留.*重新核对/);
  assert.equal(receiverSendBlock(original, undefined, false, false, focus), changed);
  for (const message of [focus, unavailable, changed]) {
    assert.equal(translate('zh', message), message);
    for (const locale of ['zh', 'en', 'ja']) {
      const translated = translate(locale, message);
      if (locale !== 'zh') assert.notEqual(translated, message);
      assert.doesNotMatch(translated, /⌃⇧V|Input Monitoring|输入监控|入力監視/);
    }
  }
});

test('computer input previews only final text without a journal reservation', async t => {
  const h = harness(t);
  const previews = [];
  const collect = segment => previews.push(segment);
  for (let index = 0; index < 2; index++) {
    const socket = await h.record('白云', collect);
    assert.equal(previews.length, index);
    const done = h.controller.finish('h2');
    await settle();
    h.waiting(socket).answer('飘过山顶');
    await done;
    h.ended('preview');
    assert.equal(previews[index].payload, '## 白云飘过山顶\n');
  }
  assert.notEqual(previews[0].id, previews[1].id);

  for (const terminate of ['cancel', 'error']) {
    const socket = await h.record('只有临时字幕', collect);
    const done = h.controller.finish('plain');
    await settle();
    const final = h.waiting(socket);
    if (terminate === 'cancel') void h.controller.cancel();
    else final.fail();
    final.answer('迟到终稿');
    await done;
    h.ended(terminate === 'cancel' ? 'cancelled' : 'failed');
    assert.equal(previews.length, 2);
  }
  assert.equal(h.store.document().next_seq, 1);
  h.untouched();
});

test('a focused single-line preview has no added newline and an explicit newline format keeps it', async t => {
  const h = harness(t);
  const payloads = [];
  const collect = segment => payloads.push(segment.payload);
  for (const [format, invocation] of [['plain', true], ['nl', true], ['plain', false]]) {
    const socket = await h.record(undefined, collect, invocation);
    const done = h.controller.finish(format);
    await settle();
    h.waiting(socket).answer('合成 English ✅');
    await done;
    h.ended('preview');
  }
  assert.deepEqual(payloads, ['合成 English ✅', '合成 English ✅\n', '合成 English ✅\n']);
  h.untouched();
});

test('only an explicitly queued preview survives restart and retains its lane after a lost receipt', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'voice-input-preview-'));
  const path = join(dir, 'outbox.sqlite');
  let db = new DatabaseSync(path);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const lane = { senderId: randomUUID(), targetDeviceId: randomUUID(), pairingEpoch: randomUUID(), pin: 'a'.repeat(64) };
  const segment = { id: randomUUID(), payload: '## 白云飘过山顶\n', lane };
  const unsent = { ...segment, id: randomUUID() };
  const remoteFile = [];
  let receipt;
  const transport = { async exchangeOnce(request) {
    assert.equal(request.targetDeviceId, lane.targetDeviceId);
    assert.equal(request.pairingEpoch, lane.pairingEpoch);
    assert.equal(request.expectedPin, lane.pin);
    if (request.method === 'POST') {
      const { version, deliveryId, segmentId, senderId, targetDeviceId, pairingEpoch, sequence, payload, payloadHash } = request.body;
      assert.equal(payload, segment.payload);
      if (!receipt) {
        remoteFile.push(payload);
        receipt = { version, deliveryId, segmentId, senderId, targetDeviceId, pairingEpoch, sequence, payloadHash,
          receiptId: randomUUID(), state: 'APPLIED', revision: 1, applyStatus: 'PROVED', appliedAnchor: {
            documentId: randomUUID(), documentGeneration: 1, revision: 1, rangeStart: 0, rangeEnd: Buffer.byteLength(payload),
            rangeUnit: 'utf8_bytes', rangeHash: payloadHash, targetRef: 'isolated-editor',
          } };
      }
      throw Error('simulated lost response after write');
    }
    assert.ok(request.route.endsWith('/' + segment.id));
    assert.equal(Object.hasOwn(request, 'body'), false);
    return { attemptId: request.attemptId, verifiedPin: lane.pin, status: 200, receipt };
  } };
  let store = new ReceiverDeliveryStore(db);
  assert.deepEqual(store.current(unsent), { entry: null, segment: unsent });
  assert.deepEqual(store.current(null), { entry: null, segment: null });
  const queued = store.enqueue(segment);
  assert.equal((await store.dispatch(queued, 'send', transport)).status, 'UNCONFIRMED');
  db.close();
  db = new DatabaseSync(path);
  store = new ReceiverDeliveryStore(db);
  const recovered = store.current(null).entry;
  assert.deepEqual(recovered.wire, queued.wire);
  assert.throws(() => store.enqueue({...segment, target: {id: randomUUID(), kind: 'macos_ax', label: 'TextEdit'}}),
    /receiver-target-conflict/);
  assert.equal(store.current(null).entry.target, undefined);
  assert.equal(matchesReceiverLane(recovered, { ...lane, pairingEpoch: randomUUID() }), false);
  assert.deepEqual(remoteFile, [segment.payload]);
  assert.equal((await store.dispatch(recovered, 'query', transport)).receipt.state, 'APPLIED');
  assert.equal(store.current(null).entry.wire.deliveryId, segment.id);
  assert.deepEqual(remoteFile, [segment.payload]);
});

test('begin refuses authorized HTTPS /recognize before capture, reservation, or delivery', async t => {
  const h = harness(t, { feedback: true });
  const capture = ['prepare', 'configure', 'start', 'stop', 'cleanup'].map(name => t.mock.method(h.driver, name));
  const reserve = t.mock.method(h.store.journal, 'reserve');
  const gate = { check: t.mock.fn(), blocked: t.mock.fn() };
  const deliver = t.mock.fn();
  const settings = { ...h.settings, endpoint: LEGACY_ENDPOINT };
  assert.equal(h.controller.begin(settings), false);
  assert.equal(h.controller.begin(settings, undefined, false, deliver, gate), false);
  await settle();
  await h.controller.finish('plain');
  h.ended('failed');
  assert.match(h.view().message, /WSS/);
  assert.ok(h.views.every(view => view.phase === 'failed'));
  assert.ok(h.cues.every(cue => cue.kind === 'failed'));
  assert.deepEqual(h.barriers, []);
  assert.deepEqual(h.sockets, []);
  for (const spy of [...capture, reserve, gate.check, gate.blocked, deliver]) assert.equal(spy.mock.callCount(), 0);
  assert.equal(h.store.document().next_seq, 1);
  h.untouched();
});

test('WSS commits only the final, locks format, and keeps equal recordings distinct', async t => {
  const h = harness(t);
  const preview = '  语音字幕';
  const finalDelta = '，完整终稿。  ';
  const raw = preview + finalDelta;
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
    result.answer(finalDelta);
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

test('WSS can cancel while waiting and ignores the old final during the next recording', async t => {
  const h = harness(t);
  const socket = await h.record('仅供预览');
  const finished = h.controller.finish('h2');
  await settle();
  const result = h.waiting(socket);
  await h.controller.finish('cancel');
  await finished;
  h.ended('cancelled');
  assert.equal(socket.readyState, 3);
  await h.record();
  result.answer('已取消段的旧终稿');
  await settle();
  assert.equal(h.view().phase, 'recording');
  h.untouched();
  await h.controller.cancel();
  h.ended('cancelled');
});

test('WSS delivers the corrected snapshot from the recording socket only after its stop marker', async t => {
  const h = harness(t);
  const delivered = [];
  const socket = await h.record(undefined, undefined, true, segment => delivered.push(segment));
  const held = { text_mode: 'snapshot', through_samples: socket.pcmBytes / 2 };
  socket.reply('迅飞', false, held);
  socket.reply('讯飞', false, held);
  assert.equal(h.view().text, '讯飞');
  const finished = h.controller.finish('plain');
  await settle();
  h.waiting(socket);
  h.untouched();
  assert.deepEqual(delivered, []);
  const coverage = { text_mode: 'snapshot', through_samples: socket.pcmBytes / 2 };
  socket.reply('讯飞识别完成。', true, coverage);
  socket.reply('重复终稿', true, coverage);
  await finished;
  h.ended('committed');
  assert.deepEqual(delivered.map(segment => segment.payload), ['讯飞识别完成。']);
  assert.equal(h.store.commits.length, 1);
  assert.equal(h.store.commits[0].candidate.text, '讯飞识别完成。');
});

for (const fault of ['transport failure', 'early snapshot final', 'wrong utterance final']) {
  test('WSS ' + fault + ' cannot commit, deliver, or fall back to batch', async t => {
    const samples = fault === 'early snapshot final' ? 960 : 962;
    const h = harness(t, { samples });
    // Native still exposes a local batch API. A stream failure must never call it.
    h.driver.batchFrames = t.mock.fn(async () => samples);
    h.driver.recognizeBatch = t.mock.fn(async () => '意外的整段转写');
    const deliver = t.mock.fn();
    const socket = await h.record(undefined, undefined, false, deliver);
    const snapshot = (sampleCount, fields) => ({ text_mode: 'snapshot', through_samples: sampleCount, ...fields });
    socket.reply('识别中断前的字幕', false, snapshot(socket.pcmBytes / 2));
    assert.equal(h.view().text, '识别中断前的字幕');
    h.untouched();
    assert.equal(deliver.mock.callCount(), 0);
    if (fault === 'early snapshot final') {
      assert.ok(socket.control.every(frame => frame.is_speaking !== false));
      socket.reply('停录前的提前终稿', true, snapshot(socket.pcmBytes / 2));
      await h.controller.finish('h2');
      assert.ok(socket.control.every(frame => frame.is_speaking !== false));
    } else {
      const finished = h.controller.finish('h2');
      await settle();
      const result = h.waiting(socket);
      if (fault === 'transport failure') result.fail();
      else socket.reply('其他会话的终稿', true, snapshot(socket.pcmBytes / 2, { wav_name: randomUUID() }));
      await finished;
    }
    socket.reply('失败后的迟到终稿', true, snapshot(socket.pcmBytes / 2));
    await settle();
    h.ended('failed');
    h.untouched();
    assert.equal(h.sockets.length, 1);
    assert.equal(deliver.mock.callCount(), 0);
    assert.equal(h.driver.batchFrames.mock.callCount(), 0);
    assert.equal(h.driver.recognizeBatch.mock.callCount(), 0);
  });
}

test('WSS times out despite an uncovered early terminal and ignores a late reply', async t => {
  const h = harness(t);
  const deliver = t.mock.fn();
  const socket = await h.record('超时前的字幕', undefined, false, deliver);
  socket.reply('提前结尾');
  assert.equal(h.view().phase, 'recording');
  h.untouched();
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
  assert.equal(socket.readyState, 3);
  result.answer('超时后送达的终稿');
  await settle();
  h.ended('failed');
  h.untouched();
  assert.equal(deliver.mock.callCount(), 0);
});

for (const value of ['', ' \t\n']) {
  test('WSS ignores a ' + (value ? 'whitespace-only' : 'zero-length') + ' final', async t => {
    const h = harness(t);
    const socket = await h.record();
    const finished = h.controller.finish('h2');
    await settle();
    h.waiting(socket).answer(value);
    await finished;
    h.ended('failed');
    h.untouched();
  });
}

for (const [value, short] of [['。', '嗯。'], [' \u200b…！「」\n', '２。'], ['😀', '𠮷。']]) {
  test('G08 rejects a terminal with no spoken characters: ' + JSON.stringify(value), async t => {
    const h = harness(t, {feedback:true});
    const deliver = t.mock.fn();
    const socket = await h.record(undefined, undefined, false, deliver);
    socket.reply('此前的临时字幕', false, {text_mode:'snapshot'});
    assert.equal(h.view().text, '此前的临时字幕');
    const finished = h.controller.finish('h2');
    await settle();
    h.waiting(socket);
    socket.reply(value, true, {text_mode:'snapshot', through_samples:socket.pcmBytes / 2});
    await finished;
    h.ended('failed');
    h.untouched();
    assert.equal(deliver.mock.callCount(), 0);
    assert.deepEqual(h.cues.map(e => e.kind), ['start','stop','failed']);

    const next = await h.record(undefined, undefined, false, deliver);
    socket.reply('旧段迟到结果');
    const nextFinished = h.controller.finish('plain');
    await settle();
    const nextResult = h.waiting(next);
    nextResult.answer(short);
    nextResult.answer(short);
    await nextFinished;
    h.ended('committed');
    assert.equal(h.store.document().body, INITIAL_DRAFT + renderAppend(INITIAL_DRAFT, 'plain', short));
    assert.equal(h.store.commits.length, 1);
    assert.equal(deliver.mock.callCount(), 1);
    assert.equal(deliver.mock.calls[0].arguments[0].rawText, short);
  });
}

test('G08 preserves a punctuation delta after spoken text', async t => {
  const h = harness(t);
  const socket = await h.record('嗯');
  const finished = h.controller.finish('plain');
  await settle();
  h.waiting(socket).answer('。');
  await finished;
  h.ended('committed');
  assert.equal(h.store.document().body, INITIAL_DRAFT + ' 嗯。');
});

test('WSS ignores silence without usable captured frames', async t => {
  const h = harness(t, { samples: 0 });
  const socket = await h.record();
  await h.controller.finish('h2');
  assert.ok(socket.control.every(frame => frame.is_speaking !== false));
  h.ended('failed');
  h.untouched();
});

test('WSS cancels at the 60-second recording watchdog without requesting a final', async t => {
  const h = harness(t);
  const socket = await h.record('仍在录音的字幕');
  h.controller.setFormat('h2');
  t.mock.timers.tick(59999);
  assert.equal(h.view().phase, 'recording');
  assert.equal(h.driver.stops, 0);
  t.mock.timers.tick(2);
  await settle();
  h.ended('cancelled', 'failed');
  assert.equal(h.driver.captureSignal.aborted, true);
  assert.ok(socket.control.every(frame => frame.is_speaking !== false));
  socket.reply('看门狗取消后的终稿');
  await h.controller.finish('h2');
  assert.equal(h.driver.stops, 1);
  h.untouched();
});

test('R2.5 start/stop/local commit are separate proved events, duplicate final has no cue', async t=>{
  const h=harness(t,{feedback:true});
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
  const h=harness(t,{feedback:true});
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
 const h=harness(t,{feedback:true});h.driver.prepare=async()=>false;
 assert.equal(h.controller.begin(h.settings),true);await settle();await settle();
 h.ended('failed');h.untouched();
 assert.deepEqual(h.cues.map(e=>e.kind),['failed']);
 assert.equal(h.cues[0].stage,'captureFailed');
});
test('R2.5 failed local write cannot emit completion',async t=>{
 const h=harness(t,{feedback:true});h.store.commitOriginal=()=>{throw Error('injected transaction failure')};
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

for (const panel of [false,true]) test('on-device preview stays out of the draft and '+(panel?'paired target':'local commit')+' until final',async t=>{
  const h=harness(t,{offline:true}),captions=[],sent=[];
  const settings={...h.settings,localInputUnpaired:!panel};
  const begin=()=>h.controller.begin(settings,undefined,false,panel?segment=>sent.push(segment):undefined,
    panel?{check:()=>undefined,blocked:()=>assert.fail('blocked')}:undefined);
  h.driver.configure=(pcm,interrupt,caption)=>{assert.equal(pcm,null);captions.push(caption)};
  let finals=0;
  h.driver.recognizeBatch=async()=>{finals++;return '完整终稿'};
  assert.ok(begin());await settle();captions[0]('临时错字');
  assert.equal(h.view().text,'临时错字');await h.controller.cancel();
  assert.equal(h.view().text,'');assert.equal(finals,0);
  assert.ok(begin());await settle();
  captions[1]('周三开会');captions[1]('周四开会');captions[0]('上段迟到');
  assert.equal(h.view().text,'周四开会');assert.equal(h.view().phase,'recording');
  assert.equal(h.store.document().body,INITIAL_DRAFT);assert.equal(sent.length,0);assert.equal(finals,0);
  const done=h.controller.finish('bold');captions[1]('松手后迟到');
  await Promise.all([done,h.controller.finish('plain')]);
  assert.equal(finals,1);assert.equal(h.store.commits.length,1);
  assert.equal(h.store.document().body,INITIAL_DRAFT+renderAppend(INITIAL_DRAFT,'bold','完整终稿'));
  assert.deepEqual(sent.map(s=>s.rawText),panel?['完整终稿']:[]);
  assert.equal(h.view().text,'完整终稿');
});

test('on-device recognition uses the checked focused lane once and cannot inherit an online connection', async t => {
  const h = harness(t, {offline:true});
  const settings = h.settings;
  const finals=[];
  const onFinal=segment=>finals.push(segment);
  const gate={check:()=>undefined,blocked:()=>assert.fail('unexpected block')};
  assert.equal(h.controller.begin(settings,undefined,false,onFinal),false);
  assert.equal(h.controller.begin(settings,undefined,false,onFinal,gate,{}),false);
  assert.equal(h.controller.begin({...settings,endpoint:LEGACY_ENDPOINT},undefined,false,onFinal,gate),false);
  h.driver.recognizeBatch=async config=>{
    assert.equal(config.offlineMandarin,true);
    assert.equal(config.authorized,false);
    assert.equal(config.endpoint,'');
    return '会议纪要';
  };
  assert.equal(h.controller.begin(settings,undefined,false,onFinal,gate),true);
  await settle();
  await Promise.all([h.controller.finish('plain'),h.controller.finish('plain')]);
  h.ended('committed');
  assert.deepEqual(finals.map(x=>x.payload),['会议纪要']);
  assert.equal(h.store.commits.length,1);
});

for(const scenario of ['late-release','frame-overflow'])test('offline limit rejects '+scenario+' before final or delivery',async t=>{
 const h=harness(t,{offline:true,samples:scenario==='late-release'?960000:960001});
 const settings=h.settings;
 h.driver.recognizeBatch=()=>assert.fail('cannot recognize a clipped recording');
 assert.ok(h.controller.begin(settings,undefined,false,()=>assert.fail('no delivery'),{check:()=>undefined,blocked:()=>assert.fail('blocked')}));
 await settle();
 if(scenario==='late-release')t.mock.timers.setTime(60000);
 await h.controller.finish('plain');
 h.untouched();assert.equal(h.view().message,'录音超时，未保存本段');
});
