'use strict';

const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readFileSync} = require('node:fs');
const Module = require('node:module');
const {DatabaseSync} = require('node:sqlite');
const {setImmediate: settle} = require('node:timers/promises');
const {test} = require('node:test');
const ts = require('typescript');

function load() {
  const originalLoad = Module._load;
  const originalTs = Module._extensions['.ts'];
  const modules = {'react-native': {Platform: {OS: 'android'}}, 'expo-crypto': {randomUUID},
    'expo/fetch': {}, 'expo-file-system': {}, 'expo-sqlite': {}, './xfyunNative': {xfyunNative: {}}};
  Module._load = function (name, ...args) {
    return Object.hasOwn(modules, name) ? modules[name] : originalLoad.call(this, name, ...args);
  };
  Module._extensions['.ts'] = (module, path) => {
    const source = 'const __DEV__ = false;\n' + readFileSync(path, 'utf8');
    const {outputText} = ts.transpileModule(source, {fileName: path,
      compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}});
    module._compile(outputText, path);
  };
  try {
    return {...require('../../src/storage.ts'), ...require('../../src/asrRoute.ts'), ...require('../../src/offlinePolicy.ts'), ...require('../../src/androidRecoveryController.ts'), ...require('../../src/androidRecordingStore.ts'),
      ...require('../../src/refinement/automaticRefinement.ts'), ...require('../../src/core.ts'),
      xfyunSocket: require('../../src/xfyunSocket.ts')};
  } finally {
    Module._load = originalLoad;
    if (originalTs) Module._extensions['.ts'] = originalTs;
    else delete Module._extensions['.ts'];
  }
}

const {Store, asrRecipient, captureSettings, xfyunDirectEndpoint, AndroidRecoveryController, AndroidRecordingStore, AUDIO_TTL, LocalDraftJournal, hash, renderAppend,
  AutomaticRefinement, AUTOMATIC_REFINEMENT_WAIT_MS, xfyunSocket} = load();
const endpoint = 'wss://original.example.test/';
const directRevision = '12345678-1234-4abc-8def-123456789012';

function directSocket(id, revision) {
  return {id, revision, directIat: true, readyState: 1, sent: [],
    send(value) {this.sent.push(JSON.parse(value));}, close() {this.readyState = 3;}};
}

function packet(status, text, {sn = status, ...revision} = {}) {
  return {data: JSON.stringify({header: {code: 0, status, sid: 'fixture'}, payload: {result: {
    text: Buffer.from(JSON.stringify({sn, ...revision, ws: [{cw: [{w: text}]}]})).toString('base64'),
  }}})};
}

async function harness(t) {
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: 3000});
  const timeOrigin = Date.now();
  t.mock.method(performance, 'now', () => Date.now() - timeOrigin);
  const sql = new DatabaseSync(':memory:');
  const db = {execSync: query => sql.exec(query), runSync: (query,...args) => sql.prepare(query).run(...args),
    getFirstSync: (query,...args) => sql.prepare(query).get(...args) ?? null,
    getAllSync: (query,...args) => sql.prepare(query).all(...args)};
  const journal = new LocalDraftJournal(sql, hash, {render: renderAppend});
  journal.createDocument('draft');
  const recordings = new AndroidRecordingStore(db, journal);
  const settings = {endpoint, lang: 'zh', authorized: true};
  const store = {journal, androidRecordings: recordings, settings: () => ({...settings}),
    document: () => journal.document('draft'), blockingPending: () => [],
    pending: () => db.getAllSync("SELECT * FROM vi_operation WHERE status='PENDING' ORDER BY seq")};
  const audio = new Map(), sockets = [], cues = [], views = [], rows = () => recordings.rows(store.document());
  const directSockets = [];
  t.mock.method(xfyunSocket, 'nativeXfyunSocket', (_native, id, revision) => {
    const socket = directSocket(id, revision);
    directSockets.push(socket);
    return socket;
  });
  const reader = () => {
    let offset = 0;
    return {frame(size) {
      const count = Math.min(size, 1920 - offset);
      offset += count;
      return count ? new Uint8Array(count) : null;
    }, close() {}};
  };
  const pcm = {low: false, muted: false, ids: async () => [...audio.keys()], checkSpace: async () => !pcm.low,
    async start(id, onPcm, stop) {
      if (pcm.muted) throw Error('microphone-permission');
      pcm.notify = onPcm;
      pcm.interrupt = stop;
      audio.set(id, {bytes: 1920, complete: true, hash: hash('controlled sample')});
    }, stop: async (id) => audio.get(id), inspect: async (id) => audio.get(id) ?? null,
    remove: async (id) => {audio.delete(id);}, read: reader, openLive: reader};
  const originalSocket = globalThis.WebSocket;
  globalThis.WebSocket = class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    readyState = 0;
    bytes = 0;
    stopSent = false;
    constructor(url) {this.url = url;sockets.push(this);}
    send(data) {
      if (typeof data !== 'string') {this.bytes += data.byteLength;return;}
      const control = JSON.parse(data);
      this.attempt ??= control.wav_name;
      if (control.is_speaking === false) this.stopSent = true;
    }
    open() {this.readyState = 1;this.receive = this.onmessage;this.onopen();}
    close() {this.readyState = 3;}
    reply(text, final = true, fields = {}) {
      this.receive({data: JSON.stringify({mode:'online', wav_name:this.attempt, text, is_final:final, ...fields})});
    }
    snapshot(text, final = false, samples = this.bytes / 2) {
      this.reply(text, final, {text_mode:'snapshot', through_samples:final ? samples : undefined});
    }
  };
  let controller;
  const open = async () => {
    controller = new AndroidRecoveryController(store, pcm, view => views.push(view), () => {}, {
      emit(event) {
        if (event.kind === 'local') assert.equal(journal.operation(event.segmentId)?.status, 'COMMITTED');
        cues.push(event);
      }, holdCapture: async () => {}, releaseCapture() {},
    });
    await settle();
    return controller;
  };
  await open();
  t.after(async () => {await controller.dispose();globalThis.WebSocket = originalSocket;sql.close();});
  async function start(onFinal) {
    assert.equal(controller.begin(settings, onFinal), true);
    await settle();
    const socket = sockets.at(-1);
    socket.open();
    return socket;
  }
  return {store,db,rows,recordings,settings,pcm,audio,sockets,directSockets,cues,views,start,open,get controller(){return controller;}};
}

for (const action of ['cancel', 'revoke']) test(action + ' after a live prefix blocks all later PCM and replies', async t => {
  const app = await harness(t);
  let offset = 0, available = 0;
  app.pcm.openLive = () => ({close() {}, frame(size) {
    if (available - offset < size) return null;
    offset += size;
    return new Uint8Array(size);
  }});
  const deliveries = [];
  const socket = await app.start(segment => deliveries.push(segment));
  const notify = app.pcm.notify;
  available = 1920;
  notify();
  assert.equal(socket.bytes, 1920);
  socket.reply('临时', false);
  assert.equal(app.views.at(-1).text, '临时');
  if (action === 'revoke') {
    app.settings.authorized = false;
    app.controller.authorizationChanged(app.settings);
  } else await app.controller.finish('cancel');
  available = 3840;
  notify();
  socket.reply('已失效');
  await app.controller.finish('plain');
  await settle();
  assert.deepEqual([socket.bytes, socket.stopSent, socket.readyState], [1920, false, 3]);
  assert.equal(app.store.document().body, '');
  assert.deepEqual(deliveries, []);
  assert.equal(app.sockets.length, 1);
});

for (const computer of [false, true]) test('60 s limit interrupts ' + (computer ? 'computer' : 'local') + ' capture without a final', async t => {
  const app = await harness(t);
  const delivered = [];
  const socket = await app.start(computer ? segment => delivered.push(segment) : undefined);
  socket.snapshot('仅临时');
  t.mock.timers.tick(59999);
  assert.equal(app.controller.busy, true);
  t.mock.timers.tick(1);
  await settle();
  await app.controller.finish('plain');
  socket.snapshot('迟到的文字', true);
  await settle();

  assert.equal(socket.stopSent, false);
  assert.equal(app.controller.busy, false);
  assert.deepEqual(delivered, []);
  assert.equal(app.store.document().body, '');
  const [saved] = app.controller.recovery();
  assert.equal(saved.computerIntent, computer);
  assert.equal(saved.audio, 'partial');
  assert.equal(saved.reason, 'interrupted');
});

for (const [elapsed, samples, outcome] of [
  [59999, 960000, 'normal final'],
  [59999, 960001, 'interrupted'],
  [60000, 959999, 'interrupted'],
  [60010, 960160, 'interrupted'],
  [60010, 960160, 'cancelled'],
]) test(`P8/P10/AR05: ${elapsed} ms and ${samples} sealed samples gives ${outcome}`, async t => {
  const app = await harness(t);
  let monotonicMs = 5000;
  const startedAt = monotonicMs;
  t.mock.method(performance, 'now', () => monotonicMs);
  let available = 1920;
  const delivered = [], byteCount = samples * 2;
  const reader = bytesAvailable => {
    let offset = 0;
    return {close() {}, frame(size, flush) {
      const remaining = bytesAvailable() - offset;
      if (!flush && remaining < size) return null;
      const count = Math.min(remaining, size);
      offset += count;
      return count ? new Uint8Array(count) : null;
    }};
  };
  app.pcm.openLive = () => reader(() => available);
  app.pcm.read = audio => reader(() => audio.bytes);
  const stop = app.pcm.stop;
  t.mock.method(app.pcm, 'stop', async id => {
    available = byteCount;
    const audio = {...await stop(id), bytes: byteCount};
    app.audio.set(id, audio);
    if (outcome === 'normal final') monotonicMs += 200;
    return audio;
  });

  const socket = await app.start(segment => delivered.push(segment));
  socket.snapshot('临时字幕');
  assert.equal(app.views.at(-1).text, '临时字幕');
  // Advance only the monotonic clock. The 60 s timer callback remains queued.
  monotonicMs = startedAt + elapsed;
  assert.equal(app.controller.busy, true);
  await app.controller.finish(outcome === 'cancelled' ? 'cancel' : 'plain');
  socket.snapshot('正常终稿。', true, samples);
  socket.snapshot('重复终稿', true, samples);
  await settle();

  const normal = outcome === 'normal final';
  assert.equal(socket.stopSent, normal);
  assert.equal(socket.bytes, normal ? byteCount : 1920);
  assert.equal(socket.readyState, 3);
  assert.deepEqual(delivered.map(segment => segment.rawText), normal ? ['正常终稿。'] : []);
  assert.equal(app.store.document().body, normal ? '正常终稿。' : '');
  assert.equal(app.sockets.length, 1);
  if (outcome !== 'interrupted') {
    assert.deepEqual(app.controller.recovery(), []);
    if (outcome === 'cancelled') assert.equal(app.audio.size, 0);
    return;
  }

  const [saved] = app.controller.recovery();
  assert.deepEqual([saved.state, saved.reason, saved.audio, saved.bytes], ['failed', 'interrupted', 'partial', byteCount]);
  assert.equal(app.views.at(-1).phase, 'failed');
  if (elapsed !== 60010) return;
  app.controller.retryRecording(saved.id, app.settings);
  await settle();
  assert.equal(app.sockets.length, 2);
  const retry = app.sockets.at(-1);
  retry.open();
  assert.deepEqual([retry.bytes, retry.stopSent], [byteCount, true]);
  retry.snapshot('主动恢复终稿。', true, samples);
  await settle();
  assert.equal(app.store.document().body, '主动恢复终稿。');
  assert.deepEqual(delivered, []);
});

for (const elapsed of [7999, 8000, 8001]) test('snapshot final processed at ' + elapsed + ' ms after stop', async t => {
  const app = await harness(t);
  const delivered = [];
  const socket = await app.start(segment => delivered.push(segment));
  socket.snapshot('周三开会');
  t.mock.timers.tick(3000);
  socket.snapshot('周四开会');
  assert.equal(app.views.at(-1).text, '周四开会');
  assert.deepEqual([app.store.document().revision, delivered.length, socket.stopSent], [0, 0, false]);
  await app.controller.finish('plain');
  t.mock.timers.tick(elapsed);
  socket.snapshot('周四开会。', true);
  socket.snapshot('重复终稿', true);
  await settle();
  const accepted = elapsed < 8000;
  assert.deepEqual(delivered.map(s => s.rawText), accepted ? ['周四开会。'] : []);
  assert.equal(app.store.document().body, accepted ? '周四开会。' : '');
  assert.deepEqual(app.controller.recovery().map(s => s.reason), accepted ? [] : ['timeout']);
  assert.equal(app.sockets.length, 1);
});

test('retry deadline includes reading the saved audio and rejects a late snapshot', async t => {
  const app = await harness(t);
  const silent = await app.start();
  silent.snapshot('不会被采用');
  await app.controller.finish('h2');
  silent.snapshot('', true);
  await settle();
  const [saved] = app.controller.recovery();
  assert.equal(saved.reason, 'no-speech');
  const inspect = app.pcm.inspect;
  t.mock.method(app.pcm, 'inspect', async id => { t.mock.timers.tick(1000); return inspect(id); });
  app.controller.retryRecording(saved.id, app.settings);
  await settle();
  const retry = app.sockets.at(-1);
  retry.open();
  assert.notEqual(retry.attempt, silent.attempt);
  t.mock.timers.tick(7000);
  retry.snapshot('超时重试', true);
  await settle();
  assert.equal(app.store.document().body, '');
  assert.deepEqual(app.controller.recovery().map(s => s.reason), ['timeout']);
  assert.equal(app.sockets.length, 2);
});

test('an expired inspection cannot open a new stream, even when the audio arrives later', async t => {
  const app = await harness(t);
  const socket = await app.start();
  socket.onerror();
  await app.controller.finish('plain');
  const [saved] = app.controller.recovery();
  let resolve;
  t.mock.method(app.pcm, 'inspect', () => new Promise(done => { resolve = done; }));
  app.controller.retryRecording(saved.id, app.settings);
  t.mock.timers.tick(8000);
  await settle();
  const state = app.controller.recovery()[0];
  resolve(app.audio.get(saved.id));
  await settle();
  assert.equal(state.reason, 'timeout');
  assert.equal(app.sockets.length, 1);
  assert.equal(app.store.document().body, '');
});

test('sealing the stopped PCM cannot extend the final deadline', async t => {
  const app = await harness(t);
  const socket = await app.start();
  const stop = app.pcm.stop;
  t.mock.method(app.pcm, 'stop', async id => {
    const audio = await stop(id);
    t.mock.timers.tick(500);
    return audio;
  });
  await app.controller.finish('plain');
  t.mock.timers.tick(7500);
  socket.snapshot('超时终稿', true);
  await settle();
  assert.equal(app.store.document().body, '');
  assert.deepEqual(app.controller.recovery().map(s => s.reason), ['timeout']);
});

for (const fault of ['disconnect', 'timeout', 'incomplete']) test(fault + ' never promotes a snapshot or affects the next live attempt', async t => {
  const app = await harness(t);
  const delivered = [];
  const accept = segment => delivered.push(segment.rawText);
  const old = await app.start(accept);
  old.snapshot('上一段未完成');
  await app.controller.finish('plain');
  if (fault === 'disconnect') old.onclose({code:1011});
  if (fault === 'timeout') t.mock.timers.tick(8000);
  if (fault === 'incomplete') old.snapshot('缺尾音', true, old.bytes / 2 - 1);
  await settle();
  const [failed] = app.controller.recovery();
  assert.equal(failed.reason, {disconnect:'disconnected', timeout:'timeout', incomplete:'recognition'}[fault]);
  assert.equal(failed.audio, 'saved');
  assert.equal(app.sockets.length, 1);
  const next = await app.start(accept);
  next.snapshot('重新开始');
  old.snapshot('迟到的临时字');
  old.snapshot('迟到的终稿', true);
  await settle();
  assert.equal(app.views.at(-1).text, '重新开始');
  assert.deepEqual([app.store.document().body, delivered.length], ['', 0]);
  await app.controller.finish('plain');
  next.snapshot('下一段完成。', true);
  await settle();
  assert.deepEqual(delivered, ['下一段完成。']);
  assert.equal(app.store.document().body, '下一段完成。');
  assert.equal(app.sockets.length, 2);
  assert.deepEqual(app.controller.recovery(), [failed]);
});

test('background after release keeps the computer recording without applying a late final', async t => {
  const app = await harness(t);
  const delivered = [];
  const socket = await app.start(segment => delivered.push(segment));
  await app.controller.finish('h2');
  await app.controller.suspendCapture();
  socket.reply('陈旧终稿');
  await settle();
  assert.deepEqual(delivered, []);
  assert.equal(app.store.document().body, '');
  const [saved] = app.controller.recovery();
  assert.equal(saved.computerIntent, true);
  assert.equal(saved.audio, 'saved');
  assert.equal(saved.reason, 'interrupted');

  await app.controller.dispose();
  await app.open();
  assert.deepEqual(app.controller.recovery(), [saved]);
  app.controller.retryRecording(saved.id, app.settings);
  app.controller.retryRecording(saved.id, app.settings);
  await settle();
  assert.equal(app.sockets.length, 2);
  const retry = app.sockets.at(-1);
  retry.open();
  retry.reply('明确恢复');
  await settle();
  assert.equal(app.store.document().body, renderAppend('', 'h2', '明确恢复'));
  assert.deepEqual(delivered, []);
});

test('a receiver loss observed during microphone acquisition releases the audio before ASR or any start cue', async t => {
  const app = await harness(t);
  let available = true;
  const blocked = [], delivered = [];
  const start = app.pcm.start;
  t.mock.method(app.pcm, 'start', async (...args) => { await start(...args); available = false; });
  assert.equal(app.controller.begin(app.settings, segment => delivered.push(segment), {
    check: () => available ? undefined : 'fixture lost connection',
    blocked: reason => blocked.push(reason),
  }), true);
  await settle();
  assert.equal(app.controller.busy, false);
  assert.equal(app.sockets.length, 0);
  assert.deepEqual(app.cues, []);
  assert.deepEqual(blocked, ['fixture lost connection']);
  assert.deepEqual(delivered, []);
  assert.equal(app.audio.size, 0);
  assert.equal(app.store.document().body, '');
});

test('local recording waits can be cancelled explicitly or interrupted without writing a late final', async t => {
  const app = await harness(t);
  const cancelled = await app.start();
  await app.controller.finish('plain');
  app.controller.cancelWaiting();
  cancelled.reply('已取消的终稿');
  await settle();
  assert.deepEqual(app.controller.recovery(), []);
  assert.equal(app.views.at(-1).phase, 'cancelled');
  const interrupted = await app.start();
  await app.controller.finish('plain');
  await app.controller.suspendCapture();
  interrupted.reply('已中断的终稿');
  await settle();
  assert.equal(app.store.document().body, '');
  const [saved] = app.controller.recovery();
  assert.equal(saved.computerIntent, false);
  assert.equal(saved.reason, 'interrupted');
  assert.equal(saved.audio, 'saved');
});

test('rejected recording starts explain which recovery or service state blocked capture', async t => {
  const app = await harness(t);
  const rejectStart = (settings, message) => {
    assert.equal(app.controller.begin(settings), false);
    assert.deepEqual(app.views.at(-1), {phase: 'failed', message, text: ''});
    assert.deepEqual(app.rows(), []);
    assert.equal(app.sockets.length, 0);
  };
  rejectStart({...app.settings, endpoint: ''}, '识别服务尚未配置');
  rejectStart({...app.settings, authorized: false}, '识别服务未授权');
  rejectStart({...app.settings, lang: 'en'}, '当前流式服务使用中文识别，请在设置中选择中文');
  rejectStart({...app.settings, endpoint: 'wss://other.example.test/'}, '识别服务地址或语言已更改');
  const stale = {...app.settings};
  app.settings.authorized = false;
  rejectStart(stale, '识别服务未授权');
  app.settings.authorized = true;

  await app.controller.dispose();
  let finishRestore;
  t.mock.method(app.pcm, 'ids', () => new Promise(resolve => {finishRestore = resolve;}));
  const reopening = app.open();
  rejectStart(app.settings, '正在检查待处理录音，请稍后重试');
  finishRestore([]);
  await reopening;
  await app.start();
  await app.controller.cancel();
});

test('failed restoration remains explicit on subsequent recording attempts', async t => {
  const app = await harness(t);
  await app.controller.dispose();
  t.mock.method(app.pcm, 'ids', async () => {throw Error('storage unavailable');});
  await app.open();
  app.views.length = 0;
  assert.equal(app.controller.begin(app.settings), false);
  assert.deepEqual(app.views, [{phase: 'failed', message: '无法读取待处理录音，请重启应用', text: ''}]);
  assert.deepEqual(app.rows(), []);
  assert.equal(app.sockets.length, 0);
});

test('disconnect during recording preserves the complete audio and frozen format for one retry', async t => {
  const app = await harness(t);
  const old = await app.start();
  old.onerror();
  assert.equal(app.controller.busy, true);
  assert.deepEqual(app.views.at(-1), {phase:'recording', message:'流式识别中断，仍在本机录音', text:''});
  assert.equal(app.sockets.length, 1, 'a disconnected live recording is never sent again automatically');
  await app.controller.finish('h4');
  const [failed] = app.controller.recovery();
  assert.equal(failed.reason, 'disconnected');
  assert.equal(failed.audio, 'saved');
  assert.equal(app.store.document().body, '');

  app.controller.retryRecording(failed.id, app.settings);
  await settle();
  const retry = app.sockets.at(-1);
  retry.open();
  old.reply('失效回调');
  retry.reply('可恢复录音');
  retry.reply('重复终稿');
  await settle();
  assert.equal(app.store.document().body, renderAppend('', 'h4', '可恢复录音'));
  assert.equal(app.cues.filter(event => event.kind === 'local').length, 1);
});

test('an initial streaming connection timeout stops and reports failure while the handle is held', async t => {
  const app = await harness(t);
  assert.equal(app.controller.begin(app.settings), true);
  await settle();
  assert.equal(app.controller.busy, true);
  t.mock.timers.tick(5000);
  await settle();
  assert.equal(app.controller.busy, false);
  assert.equal(app.views.at(-1).phase, 'failed');
  assert.equal(app.controller.recovery()[0].reason, 'disconnected');
  assert.equal(app.store.document().body, '');
  assert.deepEqual(app.cues.map(event => event.kind), ['start', 'failed']);
  await app.controller.finish('plain');
  assert.deepEqual(app.cues.map(event => event.kind), ['start', 'failed']);
});

test('an earlier segment cannot replace the active subtitle or receive the later segment final', async t => {
  const app = await harness(t);
  const first = await app.start();
  await app.controller.finish('h2');
  const second = await app.start();
  second.reply('第二段', false);
  const subtitle = app.views.at(-1);
  assert.equal(subtitle.phase, 'recording');
  assert.equal(subtitle.text, '第二段');
  first.reply('第一段', false);
  assert.equal(app.views.at(-1), subtitle);

  await app.controller.finish('plain');
  second.reply('终稿');
  await settle();
  assert.deepEqual(app.rows().map(row => row.state), ['recognizing', 'ready']);
  assert.equal(app.store.document().body, '');
  first.reply('终稿');
  await settle();
  const heading = renderAppend('', 'h2', '第一段终稿');
  assert.equal(app.store.document().body, heading + renderAppend(heading, 'plain', '第二段终稿'));
  assert.equal(app.views.at(-1).text, '第二段终稿');
  assert.ok(!app.views.some(view => view.phase === 'committed' && view.text === '第一段终稿'));
  assert.equal(app.cues.filter(event => event.kind === 'local').length, 2);
});

test('queued direct finals keep their original refinement deadlines', async t => {
  const app = await harness(t);
  const delivered = [];
  const onFinal = (segment, readyAt) => delivered.push({segment, readyAt});
  const first = await app.start(onFinal);
  await app.controller.finish('plain');
  const second = await app.start(onFinal);
  await app.controller.finish('plain');

  t.mock.timers.tick(40);
  const secondReadyAt = performance.now();
  second.reply('第二段原文');
  await settle();
  assert.deepEqual(app.rows().map(row => row.state), ['recognizing', 'ready']);
  assert.deepEqual(delivered, []);

  t.mock.timers.tick(AUTOMATIC_REFINEMENT_WAIT_MS + 1);
  const firstReadyAt = performance.now();
  first.reply('第一段原文');
  await settle();
  assert.equal(app.views.at(-1).text, '第二段原文', 'show the latest committed transcript when the queue drains');
  assert.deepEqual(delivered.map(({segment, readyAt}) => [segment.identity.attemptId, segment.rawText, readyAt]), [
    [first.attempt, '第一段原文', firstReadyAt], [second.attempt, '第二段原文', secondReadyAt],
  ]);

  const loadDeployment = t.mock.fn(async () => null);
  const refinement = new AutomaticRefinement(loadDeployment);
  const grant = {version: 1, deploymentBinding: 'fixture'};
  refinement.setGrant(grant);
  const [head, queued] = delivered;
  await refinement.run(grant, head.segment, () => {}, head.readyAt);
  assert.equal(loadDeployment.mock.callCount(), 1, 'the newly ready head still has its own budget');
  assert.equal(await refinement.run(grant, queued.segment, () => {}, queued.readyAt), '第二段原文');
  assert.equal(loadDeployment.mock.callCount(), 1, 'the expired second final falls back before deployment loading');
});

test('cancelling a ready direct final drops its callback before the head commits', async t => {
  const app = await harness(t);
  const headFinal = t.mock.fn(), cancelledFinal = t.mock.fn();
  const head = await app.start(headFinal);
  await app.controller.finish('plain');
  const next = await app.start(cancelledFinal);
  await app.controller.finish('plain');
  next.reply('待取消');
  await settle();
  assert.deepEqual(app.rows().map(row => row.state), ['recognizing', 'ready']);

  app.controller.cancelWaiting();
  next.reply('旧终稿');
  t.mock.timers.tick(100);
  head.reply('保留');
  await settle();
  assert.equal(cancelledFinal.mock.callCount(), 0);
  assert.equal(headFinal.mock.callCount(), 1);
  const [segment, readyAt] = headFinal.mock.calls[0].arguments;
  assert.equal(segment.identity.attemptId, head.attempt);
  assert.equal(readyAt, performance.now());
  assert.equal(app.store.document().body, '保留');
  assert.equal(app.audio.size, 0);
});

test('a stored ready computer final survives cold start for explicit local recovery', async t => {
  const app = await harness(t);
  await app.controller.dispose();
  const id = randomUUID(), attempt = randomUUID();
  const audio = {bytes: 1920, complete: true, hash: hash('stored audio')};
  app.audio.set(id, audio);
  app.recordings.reserve(app.store.document(), id, hash(JSON.stringify([asrRecipient(endpoint), app.settings.lang])), attempt, true);
  app.recordings.seal(id, audio, 'h2', 'recognizing', null);
  assert.equal(app.recordings.ready(id, attempt, '历史终稿', 1), true);

  await app.open();
  const [saved] = app.controller.recovery();
  assert.equal(saved.id, id);
  assert.equal(saved.reason, 'restarted');
  assert.equal(saved.computerIntent, true);
  assert.equal(app.store.document().body, '');
  assert.equal(app.sockets.length, 0);

  app.controller.retryRecording(id, app.settings);
  await settle();
  const [retry] = app.sockets;
  retry.open();
  assert.notEqual(retry.attempt, attempt);
  retry.reply('手动恢复');
  await settle();
  assert.equal(app.store.document().body, renderAppend('', 'h2', '手动恢复'));
  assert.equal(app.cues.filter(event => event.kind === 'local').length, 1);
  assert.equal(app.audio.size, 0);
});

test('empty terminal text preserves the audio and permits a single explicit retry', async t => {
  const app = await harness(t);
  const socket = await app.start();
  await app.controller.finish('h2');
  socket.reply('');
  await settle();
  const [failed] = app.controller.recovery();
  assert.equal(failed.reason, 'no-speech');
  assert.deepEqual(app.views.at(-1), {phase:'failed', message:'未识别到内容，可重说', text:''});
  assert.equal(failed.audio, 'saved');
  assert.equal(app.store.document().body, '');
  assert.equal(app.cues.filter(event => event.kind === 'local').length, 0);

  app.controller.retryRecording(failed.id, app.settings);
  await settle();
  const retry = app.sockets.at(-1);
  assert.notEqual(retry, socket);
  retry.open();
  retry.reply('恢复的终稿');
  await settle();
  assert.equal(app.store.document().body, renderAppend('', 'h2', '恢复的终稿'));
  assert.equal(app.cues.filter(event => event.kind === 'local').length, 1);
});

test('G08 Android drops punctuation-only live and explicitly retried finals', async t => {
  const app = await harness(t);
  const deliver = t.mock.fn();
  const socket = await app.start(deliver);
  socket.snapshot('临时字幕');
  await app.controller.finish('plain');
  socket.snapshot('。', true);
  await settle();
  const [failed] = app.controller.recovery();
  assert.equal(failed?.reason, 'no-speech');
  assert.equal(failed.audio, 'saved');
  assert.equal(app.store.document().body, '');
  assert.equal(deliver.mock.callCount(), 0);
  assert.equal(app.sockets.length, 1, 'no automatic retry');

  app.controller.retryRecording(failed.id, app.settings);
  await settle();
  const retry = app.sockets.at(-1);
  assert.notEqual(retry, socket);
  retry.open();
  retry.snapshot('…！', true);
  await settle();
  assert.equal(app.controller.recovery().filter(row => row.state === 'failed').at(-1)?.reason, 'no-speech');
  assert.equal(app.store.document().body, '');
  assert.equal(deliver.mock.callCount(), 0);

  const next = await app.start(deliver);
  socket.snapshot('旧终稿', true);
  await app.controller.finish('plain');
  next.snapshot('嗯。', true);
  next.snapshot('嗯。', true);
  await settle();
  assert.equal(app.store.document().body, '嗯。');
  assert.equal(deliver.mock.callCount(), 1);
  assert.equal(deliver.mock.calls[0].arguments[0].rawText, '嗯。');
});

test('reopen skips the failed write and explicit retry keeps the same audio and format', async t => {
  const app = await harness(t);
  const old = await app.start();
  await app.controller.finish('h2');
  const held = app.rows()[0];
  assert.equal(held.state, 'recognizing');
  assert.equal(app.controller.busy, false);
  const next = await app.start();
  assert.equal(next.bytes, 1920);
  await app.controller.finish('plain');
  next.reply('同文');
  await settle();
  assert.equal(app.rows()[1].state, 'ready');
  assert.equal(app.store.document().body, '');
  await app.controller.dispose();
  await app.open();
  assert.equal(app.rows()[0].reason, 'restarted');
  assert.equal(app.store.journal.operation(held.operation_id).status, 'SKIPPED');
  const later = renderAppend('', 'plain', '同文');
  assert.equal(app.store.document().body, later);
  assert.equal(app.views.at(-1).text, '', 'a restored recording is not a live caption');
  assert.equal(app.cues.filter(event => event.kind === 'failed').length, 0);
  app.controller.retryRecording(held.operation_id, app.settings);
  app.controller.retryRecording(held.operation_id, app.settings);
  await settle();
  assert.equal(app.sockets.length, 3);
  const retry = app.sockets.at(-1);
  retry.open();
  assert.notEqual(retry.attempt, old.attempt);
  const replay = app.rows().find(row => row.state === 'recognizing');
  assert.equal(replay.audio_id, held.operation_id);
  assert.notEqual(replay.operation_id, held.operation_id);
  old.reply('失效回调');
  retry.reply('同文');
  await settle();
  assert.equal(app.store.document().body, later + renderAppend(later, 'h2', '同文'));
  assert.equal(app.views.at(-1).text, '', 'do not replay a past recording in the caption');
  assert.equal(app.cues.filter(event => event.kind === 'local').length, 2);
  assert.equal(app.audio.size, 0);
});

test('the failed segment sends nothing and a fresh direct final passes without recovery', async t => {
  const app = await harness(t);
  const delivered = [], begin = async () => {
    assert.equal(app.controller.begin(app.settings, segment => delivered.push(segment)), true);
    await settle();
    const socket = app.sockets.at(-1);
    socket.open();
    return socket;
  };
  const failed = await begin();
  await app.controller.finish('plain');
  failed.reply('');
  await settle();
  assert.equal(app.store.document().body, '');
  assert.equal(app.store.document().revision, 0);
  assert.deepEqual(delivered, []);
  assert.equal(app.views.at(-1).phase, 'failed');
  const failures = app.cues.filter(event => event.kind === 'failed');
  assert.equal(failures.length, 1);
  assert.equal(failures[0].expiresOnCapture, true);
  const old = await begin();
  await app.controller.finish('h2');
  const next = await begin();
  old.reply('');
  await settle();
  assert.equal(app.views.at(-1).phase, 'recording');
  assert.equal(app.cues.filter(event => event.kind === 'failed').length, 1);
  await app.controller.finish('plain');
  next.reply('正常输入');
  next.reply('重复终稿');
  await settle();
  assert.equal(app.store.document().body, '正常输入');
  assert.equal(app.store.document().revision, 1);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].payload, '正常输入');
  assert.equal(app.controller.recovery().filter(row => row.state === 'failed').length, 2);
});

test('legacy grants and a changed recipient revision stay revoked across storage reads and rollback', t => {
  const env = 'EXPO_PUBLIC_VOICE_ASR_GATEWAY_REVISION';
  const previous = process.env[env];
  const sql = new DatabaseSync(':memory:');
  t.after(() => {
    sql.close();
    if (previous === undefined) delete process.env[env]; else process.env[env] = previous;
  });
  sql.exec('CREATE TABLE vi_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const reopen = () => Object.assign(Object.create(Store.prototype), {db: {
    runSync: (query, ...args) => sql.prepare(query).run(...args),
    getFirstSync: (query, ...args) => sql.prepare(query).get(...args),
  }});
  const saved = () => JSON.parse(sql.prepare("SELECT value FROM vi_settings WHERE key='ui'").get().value);
  process.env[env] = 'recipient-a';
  const legacy = {endpoint, authorized:true, lang:'zh', haptic:false, localInputPairingEpoch:'keep-pairing'};
  sql.prepare("INSERT INTO vi_settings VALUES ('ui',?)").run(JSON.stringify(legacy));
  assert.equal(reopen().settings().authorized, false);
  assert.deepEqual(saved(), {...legacy, authorized:false, asrGrant:null});
  reopen().saveSettings({...reopen().settings(), authorized:true});
  assert.equal(reopen().settings().authorized, true);
  process.env[env] = 'recipient-b';
  assert.equal(reopen().settings().authorized, false);
  assert.equal(saved().asrGrant, null);
  process.env[env] = 'recipient-a';
  const after = reopen().settings();
  assert.deepEqual([after.authorized, after.endpoint, after.haptic, after.localInputPairingEpoch],
    [false, endpoint, false, 'keep-pairing']);
});

test('a different upstream at the same URL cannot receive live or retained PCM', async t => {
  const env = 'EXPO_PUBLIC_VOICE_ASR_GATEWAY_REVISION';
  const previous = process.env[env];
  t.after(() => { if (previous === undefined) delete process.env[env]; else process.env[env] = previous; });
  process.env[env] = 'receiver-A';
  const app = await harness(t);
  const socket = await app.start();
  const sent = socket.bytes;
  assert.ok(sent > 0);
  process.env[env] = 'receiver-B';
  app.controller.authorizationChanged(app.settings);
  assert.equal(socket.readyState, 3);
  await app.controller.finish('plain');
  const [saved] = app.controller.recovery();
  assert.equal(saved.retryBlockedBy, 'route-changed');
  app.controller.retryRecording(saved.id, app.settings);
  await settle();
  assert.equal(app.sockets.length, 1);
  assert.equal(socket.bytes, sent);
  assert.equal(app.store.document().body, '');
  process.env[env] = 'receiver-A';
  assert.equal(app.controller.recovery()[0].retryBlockedBy, null);
  assert.equal(app.sockets.length, 1);
  app.controller.retryRecording(saved.id, app.settings);
  await settle();
  assert.equal(app.sockets.length, 2);
});

test('space, microphone, revoke, route change, expiry and explicit discard', async t => {
  const app = await harness(t);
  const socket = await app.start();
  Object.assign(app.settings, {authorized: false});
  app.controller.authorizationChanged(app.settings);
  assert.equal(socket.readyState, 3);
  assert.equal(app.controller.busy, true);
  await app.controller.finish('h2');
  const row = app.rows()[0];
  assert.equal(row.reason, 'authorization');
  assert.equal(row.bytes, 1920);
  assert.equal(app.controller.recovery()[0].retryBlockedBy, 'authorization');
  Object.assign(app.settings, {endpoint: 'wss://replacement.example.test/'});
  app.controller.authorizationChanged(app.settings);
  assert.equal(app.controller.recovery()[0].retryBlockedBy, 'route-changed');
  Object.assign(app.settings, {authorized: true, endpoint: 'wss://replacement.example.test/'});
  app.controller.authorizationChanged(app.settings);
  assert.equal(app.controller.recovery()[0].reason, 'route-changed');
  app.controller.retryRecording(row.operation_id, app.settings);
  assert.equal(app.rows()[0].reason, 'route-changed');
  assert.equal(app.sockets.length, 1);
  Object.assign(app.settings, {endpoint});
  app.controller.authorizationChanged(app.settings);
  assert.equal(app.controller.recovery()[0].retryBlockedBy, null);
  assert.equal(app.controller.recovery()[0].reason, 'recognition');
  assert.equal(app.sockets.length, 1);
  app.pcm.low = true;
  assert.equal(app.controller.begin(app.settings), true);
  await settle();
  assert.equal(app.rows()[1].reason, 'low-storage');
  assert.equal(app.controller.recovery()[1].audio, 'missing');
  app.pcm.low = false;
  app.pcm.muted = true;
  assert.equal(app.controller.begin(app.settings), true);
  await settle();
  assert.equal(app.rows()[2].reason, 'microphone');
  assert.equal(app.sockets.length, 1);
  t.mock.timers.tick(AUDIO_TTL + 1);
  await settle();
  assert.equal(app.rows()[0].reason, 'expired');
  assert.equal(app.rows()[0].state, 'missing');
  assert.equal(app.store.journal.operation(row.operation_id).status, 'SKIPPED');
  assert.equal(app.audio.size, 0);
  app.controller.discardRecording(row.operation_id);
  await settle();
  assert.equal(app.recordings.row(row.operation_id), null);
});

test('a transient format write failure preserves the gesture in the sealed row', async t => {
  const app = await harness(t);
  await app.start();
  t.mock.method(app.recordings, 'freezeFormat', () => {throw Error('disk temporarily full');});
  await app.controller.finish('h2');
  const row = app.rows()[0];
  assert.equal(row.format_intent, 'h2');
  assert.equal(row.reason, 'low-storage');
  assert.equal(row.bytes, 1920);
  assert.equal(app.store.document().body, '');
});

test('transient PCM inspection failures keep the recording on disk across retry and startup', async t => {
  const app = await harness(t);
  const socket = await app.start();
  await app.controller.finish('h2');
  socket.reply('');
  await settle();
  const source = app.rows()[0];
  const inspect = t.mock.method(app.pcm, 'inspect', async () => {throw Error('temporary read error');});
  app.controller.retryRecording(source.operation_id, app.settings);
  await settle();
  assert.equal(app.rows()[0].state, 'failed');
  assert.equal(app.audio.has(source.audio_id), true);
  await app.controller.dispose();
  await app.open();
  assert.equal(app.rows()[0].state, 'failed');
  assert.equal(app.audio.has(source.audio_id), true);
  assert.equal(app.views.at(-1).phase, 'failed');
  inspect.mock.restore();
});

test('a temporary seal failure retains the raw capture and drains the next successful write', async t => {
  const app = await harness(t);
  await app.start();
  const write = t.mock.method(app.recordings, 'seal', () => {throw Error('temporary SQLite write error');});
  await app.controller.finish('h2');
  write.mock.restore();
  app.controller.wake();
  await settle();
  const [failed] = app.controller.recovery();
  assert.equal(failed.audio, 'saved');
  assert.equal(failed.format, 'h2');
  const later = await app.start();
  await app.controller.finish('plain');
  later.reply('继续写入');
  await settle();
  assert.equal(app.store.document().body, '继续写入');
});

test('authorization changes settle a failed head before a previously verified final writes', async t => {
  const app = await harness(t);
  await app.start();
  await app.controller.finish('plain');
  const later = await app.start();
  await app.controller.finish('plain');
  later.reply('已取得终稿');
  await settle();
  assert.deepEqual(app.rows().map(row => row.state), ['recognizing', 'ready']);
  app.settings.authorized = false;
  app.controller.authorizationChanged(app.settings);
  await settle();
  assert.equal(app.store.document().body, '已取得终稿');
  assert.deepEqual(app.controller.recovery().map(row => row.reason), ['authorization']);
});

test('a partial capture and a failed document write keep independent recoverable audio', async t => {
  const app = await harness(t);
  const socket = await app.start();
  await app.controller.finish('h2');
  const write = t.mock.method(app.store.journal, 'append', () => {throw Error('disk temporarily full');});
  socket.reply('待写入');
  await settle();
  const [failed] = app.controller.recovery();
  assert.equal(failed.reason, 'write-failed');
  assert.equal(failed.audio, 'saved');
  assert.equal(failed.retryBlockedBy, null);

  await app.start();
  await app.controller.suspendCapture();
  const [, interrupted] = app.controller.recovery();
  assert.equal(interrupted.reason, 'interrupted');
  assert.equal(interrupted.audio, 'partial');
  assert.equal(interrupted.retryBlockedBy, null);
  assert.notEqual(interrupted.id, failed.id);
  assert.equal(app.store.document().body, '');

  write.mock.restore();
  app.controller.retryRecording(failed.id, app.settings);
  await settle();
  const retry = app.sockets.at(-1);
  retry.open();
  retry.reply('待写入');
  await settle();
  assert.equal(app.store.document().body, renderAppend('', 'h2', '待写入'));
  assert.deepEqual(app.controller.recovery().map(row => row.id), [interrupted.id]);
});

test('a cold restart keeps service identity, pairing, target and preferences when switching offline', t => {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('CREATE TABLE vi_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const reopen = () => Object.assign(Object.create(Store.prototype), {db: {
    runSync: (query, ...args) => sql.prepare(query).run(...args),
    getFirstSync: (query, ...args) => sql.prepare(query).get(...args),
  }});
  const saved = () => JSON.parse(sql.prepare("SELECT value FROM vi_settings WHERE key='ui'").get().value);
  const initial = {...reopen().settings(), endpoint, authorized:true, lang:'en', haptic:false, localInputPairingEpoch:'paired'};
  reopen().saveSettings(initial);
  const grant=saved().asrGrant;
  reopen().saveSettings({...reopen().settings(),offlineMandarin:true});
  assert.deepEqual(reopen().settings(), {...initial,offlineMandarin:true});
  assert.equal(saved().asrGrant,grant);
  reopen().saveSettings({...reopen().settings(),offlineMandarin:false});
  assert.deepEqual(reopen().settings(), {...initial,offlineMandarin:false});
  assert.equal(saved().asrGrant,grant);

  const old = {...initial,endpoint:'ws://127.0.0.1:18767/'};
  sql.prepare("UPDATE vi_settings SET value=? WHERE key='ui'").run(JSON.stringify(old));
  const before=reopen().settings();
  assert.equal(before.authorized,false);
  assert.equal(before.legacyUsbGrant,true);
  reopen().saveSettings({...before,offlineMandarin:true});
  assert.deepEqual(saved(),{...old,offlineMandarin:true});
  assert.equal(reopen().settings().authorized,false);
  reopen().saveSettings({...reopen().settings(),endpoint});
  assert.equal(saved().authorized,false);
  assert.equal(saved().asrGrant,null);
  assert.equal(reopen().settings().legacyUsbGrant,undefined);
});

for(const mode of ['same','missing','different','read failure','no module','not selected'])
test('direct iFLYTEK cold SQLite restore checks the local vault: '+mode, async t=>{
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec('CREATE TABLE vi_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const store=Object.assign(Object.create(Store.prototype),{db:{
    runSync:(q,...args)=>sql.prepare(q).run(...args),getFirstSync:(q,...args)=>sql.prepare(q).get(...args),
  }});
  const initial={...store.settings(),endpoint,authorized:true,localInputUnpaired:true,haptic:false};
  if(mode!=='not selected')initial.xfyunDirect={revision:directRevision,authorized:true};
  store.saveSettings(initial);
  const snapshot=()=>sql.prepare('SELECT value FROM vi_settings').get().value;
  const before=snapshot();
  let reads=0;
  await store.checkXfyunSelection(mode==='no module'?null:{status:async()=>{
    reads++;
    if(mode==='read failure')throw Error('unavailable');
    return mode==='same'?directRevision:mode==='different'?randomUUID():null;
  }});
  assert.equal(snapshot(),before);
  assert.equal(reads,['not selected','no module'].includes(mode)?0:1);
  if(['same','not selected'].includes(mode))return assert.deepEqual(store.settings(),initial);
  const current=store.settings();
  assert.deepEqual(current,{...initial,xfyunDirect:{revision:null,authorized:false}});
  assert.equal(captureSettings(current,false).endpoint,'');
  assert.equal(captureSettings(current,false).authorized,false);
  store.saveSettings({...current,xfyunDirect:{revision:directRevision,authorized:false}});
  assert.deepEqual(store.settings().xfyunDirect,{revision:directRevision,authorized:false});
  store.saveSettings(initial);
  assert.deepEqual(store.settings(),initial);
});

for(const action of ['final','revoke','rotate']) test('direct iFLYTEK recovery uses the selected credential binding: '+action,async t=>{
  const app=await harness(t);
  const revision=directRevision;
  app.settings.xfyunDirect={revision,authorized:true};
  app.settings.lang='en'; // The parked gateway preferences do not govern the direct route.
  const config=captureSettings(app.settings,false);
  const socket=directSocket(randomUUID(),revision);
  const {sent}=socket;
  assert.equal(app.controller.begin(config,undefined,undefined,socket),true);
  await settle();
  socket.onmessage(packet(0,'周日'));
  assert.equal(app.views.at(-1).text,'周日');
  assert.equal(app.store.document().body,'');
  assert.equal(app.sockets.length,0);
  const callback=socket.onmessage;
  if(action!=='final'){
    app.settings.xfyunDirect=action==='rotate'?{revision:randomUUID(),authorized:true}:{revision,authorized:false};
    app.controller.authorizationChanged(app.settings);
  }
  await app.controller.finish('plain');
  t.mock.timers.tick(40);
  callback(packet(2,'见。'));
  await settle();
  assert.equal(socket.readyState,3);
  if(action==='final'){
    assert.deepEqual(sent.map(frame=>frame.header.status),[0,1,2]);
    assert.equal(app.store.document().body,'周日见。');
    assert.equal(app.views.at(-1).text,'周日见。');
  }else{
    assert.deepEqual(sent.map(frame=>frame.header.status),[0]);
    assert.equal(app.store.document().body,'');
    const [failed]=app.controller.recovery();
    assert.equal(failed.retryBlockedBy,action==='rotate'?'route-changed':'authorization');
    app.controller.retryRecording(failed.id,app.settings);
    await settle();
    assert.equal(app.sockets.length,0);
    assert.equal(app.directSockets.length,0);
  }
});

async function disconnectedDirect(t) {
  const app = await harness(t);
  app.settings.xfyunDirect = {revision: directRevision, authorized: true};
  assert.equal(app.controller.begin(captureSettings(app.settings, false)), true);
  await settle();
  const [live] = app.directSockets;
  assert.equal(live.revision, directRevision);
  const late = live.onmessage;
  late(packet(0, '临时'));
  assert.equal(app.views.at(-1).text, '临时');
  live.onerror();
  assert.equal(app.views.at(-1).message,'讯飞识别中断，仍在本机录音');
  assert.equal(app.views.at(-1).text,'');
  await app.controller.finish('h2');
  await settle();
  const [saved] = app.controller.recovery();
  assert.equal(saved.state, 'failed');
  assert.equal(saved.audio, 'saved');
  assert.equal(saved.retryBlockedBy, null);
  assert.equal(live.readyState, 3);
  assert.equal(app.store.document().body, '');
  return {app, saved, late};
}

test('direct iFLYTEK rejection replaces the preview with a local hint and keeps the diagnostic for explicit retry',async t=>{
  const app=await harness(t);
  app.settings.xfyunDirect={revision:directRevision,authorized:true};
  assert.ok(app.controller.begin(captureSettings(app.settings,false)));
  await settle();
  const [live]=app.directSockets;
  live.onmessage(packet(0,'临时'));
  live.onerror('xfyun-quota');
  await app.controller.finish('plain');
  await settle();
  assert.equal(app.views.at(-1).phase,'failed');
  assert.match(app.views.at(-1).message,/讯飞.*额度/);
  assert.equal(app.controller.recovery()[0].reason,'xfyun-quota');
  assert.equal(app.controller.recovery()[0].audio,'saved');
  assert.equal(app.cues.filter(item=>item.kind==='failed').length,1);
  assert.equal(app.store.document().body,'');
  assert.equal(app.directSockets.length,1);
  assert.equal(app.sockets.length,0);
});

function reloadSettings(app) {
  app.db.execSync('CREATE TABLE vi_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const persisted = Object.assign(Object.create(Store.prototype), {db: app.db});
  persisted.saveSettings({...persisted.settings(), ...app.settings});
  app.store.settings = () => persisted.settings();
}

for (const [change, settings, blocked] of [
  ['revoked', {xfyunDirect: {revision: directRevision, authorized: false}}, 'authorization'],
  ['rotated', {xfyunDirect: {revision: randomUUID(), authorized: true}}, 'route-changed'],
  ['missing revision', {xfyunDirect: {revision: null, authorized: true}}, 'authorization'],
  ['gateway', {xfyunDirect: undefined}, 'route-changed'],
  ['offline', {xfyunDirect: undefined, offlineMandarin: true}, 'route-changed'],
  ['only a gateway grant for the same endpoint', {xfyunDirect: undefined, endpoint: xfyunDirectEndpoint(directRevision)}, 'authorization'],
]) test('direct iFLYTEK retry ignores stale authorization: ' + change, async t => {
  const {app, saved} = await disconnectedDirect(t);
  const stale = captureSettings(app.settings, false);
  const inspect = t.mock.method(app.pcm, 'inspect');
  Object.assign(app.settings, settings);
  reloadSettings(app);
  app.controller.authorizationChanged(app.store.settings());
  app.controller.retryRecording(saved.id, stale);
  await settle();
  assert.equal(app.directSockets.length, 1);
  assert.equal(app.sockets.length, 0);
  assert.equal(inspect.mock.callCount(), 0);
  const [held] = app.controller.recovery();
  assert.equal(held.id, saved.id);
  assert.equal(held.retryBlockedBy, blocked);
  assert.equal(held.audio, 'saved');
  assert.equal(app.store.document().body, '');
});

for (const change of ['revoke', 'rotate']) test('direct iFLYTEK replay stops after its first frame on ' + change, async t => {
  const {app, saved} = await disconnectedDirect(t);
  app.controller.retryRecording(saved.id, app.settings);
  await settle();
  const retry = app.directSockets[1];
  const late = retry.onmessage;
  assert.deepEqual(retry.sent.map(frame => frame.header.status), [0]);
  app.settings.xfyunDirect = change === 'revoke'
    ? {revision: directRevision, authorized: false} : {revision: randomUUID(), authorized: true};
  app.controller.authorizationChanged(app.settings);
  t.mock.timers.tick(60000);
  late(packet(2, '授权失效'));
  await settle();
  assert.equal(retry.readyState, 3);
  assert.deepEqual(retry.sent.map(frame => frame.header.status), [0]);
  assert.equal(app.directSockets.length, 2);
  assert.equal(app.sockets.length, 0);
  const [held] = app.controller.recovery();
  assert.equal(held.retryBlockedBy, change === 'revoke' ? 'authorization' : 'route-changed');
  assert.equal(held.audio, 'saved');
  assert.equal(app.store.document().body, '');
  assert.deepEqual(app.store.pending(), []);
});

test('direct iFLYTEK disconnect stays local across wake and reopen until one explicit retry', async t => {
  const {app, saved, late} = await disconnectedDirect(t);
  const [live] = app.directSockets;
  const read = t.mock.method(app.pcm, 'read');
  app.controller.wake();
  await app.controller.dispose();
  reloadSettings(app);
  await app.open();
  assert.deepEqual(app.store.settings().xfyunDirect, {revision: directRevision, authorized: true});
  app.controller.authorizationChanged(app.store.settings());
  app.controller.wake();
  t.mock.timers.tick(60000);
  late(packet(2, '失效回包'));
  await settle();
  assert.deepEqual(app.controller.recovery(), [saved]);
  assert.equal(app.directSockets.length, 1);
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(live.sent.map(frame => frame.header.status), [0]);
  assert.equal(app.store.document().body, '');

  app.controller.retryRecording(saved.id, app.settings);
  app.controller.retryRecording(saved.id, app.settings);
  await settle();
  assert.equal(app.directSockets.length, 2);
  const retry = app.directSockets[1];
  assert.notEqual(retry.id, live.id);
  assert.equal(retry.revision, directRevision);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(read.mock.calls[0].arguments[0], app.audio.get(saved.id));
  const receive = retry.onmessage;
  late(packet(2, '旧终稿'));
  t.mock.timers.tick(40);
  assert.deepEqual(retry.sent.map(frame => frame.header.status), [0, 1, 2]);
  assert.equal(app.store.document().body, '');
  receive(packet(2, '恢复尾词'));
  receive(packet(2, '重复终稿'));
  await settle();
  assert.equal(app.store.document().body, renderAppend('', 'h2', '恢复尾词'));
  assert.equal(app.cues.filter(cue => cue.kind === 'local').length, 1);
  assert.deepEqual(app.controller.recovery(), []);
  assert.equal(app.audio.size, 0);
  assert.equal(app.sockets.length, 0);
});

test('direct iFLYTEK retry rejects a final after credential rotation before notification', async t => {
  const {app, saved} = await disconnectedDirect(t);
  app.controller.retryRecording(saved.id, app.settings);
  await settle();
  t.mock.timers.tick(40);
  app.settings.xfyunDirect = {revision: randomUUID(), authorized: true};
  app.directSockets[1].onmessage(packet(2, '旧账号终稿'));
  await settle();
  app.controller.authorizationChanged(app.settings);
  const [held] = app.controller.recovery();
  assert.equal(held.retryBlockedBy, 'route-changed');
  assert.equal(held.audio, 'saved');
  assert.deepEqual(app.store.pending(), []);
  assert.equal(app.store.document().body, '');
});

test('direct iFLYTEK retry settles if authorization changes during inspection before notification', async t => {
  const {app, saved} = await disconnectedDirect(t);
  const pending = Promise.withResolvers();
  t.mock.method(app.pcm, 'inspect', () => pending.promise);
  app.controller.retryRecording(saved.id, app.settings);
  app.settings.xfyunDirect = {revision: directRevision, authorized: false};
  pending.resolve(app.audio.get(saved.id));
  await settle();
  app.controller.authorizationChanged(app.settings);
  const [held] = app.controller.recovery();
  assert.equal(app.directSockets.length, 1);
  assert.equal(app.sockets.length, 0);
  assert.equal(held.state, 'failed');
  assert.equal(held.retryBlockedBy, 'authorization');
  assert.equal(held.audio, 'saved');
  assert.deepEqual(app.store.pending(), []);
  assert.equal(app.store.document().body, '');

  app.settings.xfyunDirect = {revision: directRevision, authorized: true};
  app.controller.authorizationChanged(app.settings);
  app.controller.wake();
  await settle();
  assert.equal(app.controller.recovery()[0].retryBlockedBy, null);
  assert.equal(app.directSockets.length, 1);
});

for(const mode of ['unreadable','pending'])test('direct iFLYTEK saved unpaired choice when pairing is '+mode,async t=>{
  const app=await harness(t);
  app.settings.xfyunDirect={revision:directRevision,authorized:true};
  app.settings.localInputUnpaired=true;
  const socket=directSocket(randomUUID(),directRevision);
  const receiver={bindingLoading:true,storedPairingEpoch:mode==='pending'?'':undefined};
  const ui=await require('./phone.cjs').phone(app,receiver,socket);
  assert.equal(ui.get('voice-transcript').onPress,undefined);
  Object.assign(receiver,mode==='pending'?
    {bindingLoading:false,target:{status:'pending'},health:{status:'offline',problem:'配对结果待确认。恢复连接后请刷新原电脑的状态。'}}:
    {bindingLoading:false,settings:{bindingReadFailed:true}});
  ui.render();
  const reason=mode==='pending'?/配对结果待确认/:/无法读取手机上的电脑配对/;
  assert.match(ui.get('voice-transcript-caption').children,reason);
  ui.get('voice-pane').onAccessibilityAction({nativeEvent:{actionName:'activate'}});
  await settle();ui.render();
  assert.deepEqual(ui.opens,[]);
  assert.equal(ui.calls.length,0);
  assert.equal(ui.get('voice-transcript').onPress,undefined);
  assert.match(ui.get('voice-transcript-caption').children,reason);
  assert.equal(app.store.document().body,'');
  assert.equal(app.settings.localInputUnpaired,true);
  Object.assign(receiver,{target:null,health:null,settings:{bindingReadFailed:false}});
  ui.render();
  assert.equal(ui.get('DeviceRail').localSelected,true);
  assert.deepEqual(ui.opens,[]);
});

test('direct iFLYTEK rechecks the local destination after the socket opens',async t=>{
  const app=await harness(t);
  app.settings.xfyunDirect={revision:directRevision,authorized:true};
  app.settings.localInputUnpaired=true;
  const socket={...directSocket(randomUUID(),directRevision),deferred:true};
  const receiver={bindingLoading:true,storedPairingEpoch:null};
  const ui=await require('./phone.cjs').phone(app,receiver,socket);
  ui.get('voice-tap').onPress();
  assert.equal(ui.opens.length,1);
  Object.assign(receiver,{bindingLoading:false,binding:{pairingEpoch:'new'},health:{status:'offline'}});
  ui.render();
  socket.onopen();await settle();ui.render();
  assert.equal(ui.calls.length,0);
  assert.equal(socket.readyState,3);
  assert.equal(socket.sent.length,0);
  assert.equal(app.store.document().body,'');
  assert.equal(ui.get('hands-free'),undefined);
});

for(const mode of ['unpaired','offline panel','checking panel'])test('direct iFLYTEK phone to local draft: '+mode,async t=>{
  const app=await harness(t);
  const paired=mode!=='unpaired', checking=mode==='checking panel';
  const binding={pairingEpoch:'paired'};
  const receiver=paired&&!checking?{binding,health:{status:'offline'},target:{name:'test'}}:
    {bindingLoading:checking,storedPairingEpoch:checking?'paired':null};
  app.settings.xfyunDirect={revision:directRevision,authorized:true};
  if(paired&&!checking)app.settings.receiverAutoSendEpoch='paired';
  if(checking)app.settings.localInputPairingEpoch='paired';
  const socket=directSocket(randomUUID(),directRevision);
  const ui=await require('./phone.cjs').phone(app,receiver,socket);
  if(!checking){
    assert.equal(ui.get('voice-transcript').onPress,undefined);
    ui.get('voice-pane').onAccessibilityAction({nativeEvent:{actionName:'activate'}});
    ui.render();
    assert.match(ui.get('voice-transcript-caption').children,paired?/电脑离线.*本地文稿/:/配对电脑.*本地文稿/);
    assert.equal(ui.calls.length,0);
    ui.get('DeviceRail').onLocal();ui.render();
    assert.equal(app.settings.receiverAutoSendEpoch,null);
    assert.equal(ui.calls.length,0);
  }
  assert.equal(ui.get('DeviceRail').localSelected,true);
  if(paired)assert.equal(app.settings.localInputPairingEpoch,binding.pairingEpoch);
  else assert.equal(app.settings.localInputUnpaired,true);
  assert.equal(ui.get('voice-tap-label').children,'轻点录音');
  assert.match(ui.get('voice-tap').accessibilityHint,/按住麦克风说话/);
  ui.get('voice-tap').onPress();
  await settle();ui.render();
  assert.equal(ui.calls.length,1);
  const call=ui.calls[0];
  assert.equal(call.config.endpoint,xfyunDirectEndpoint(directRevision));
  assert.equal(call.prepared,socket);
  assert.deepEqual([call.preview,call.invocation,call.onFinal,call.gate],[undefined,false,undefined,undefined]);
  socket.onmessage(packet(0,'开头'));ui.render();
  assert.equal(ui.get('voice-transcript-caption').text,'开头');
  socket.onmessage(packet(1,'临时尾词'));ui.render();
  assert.equal(ui.get('voice-transcript-caption').text,'开头临时尾词');
  assert.equal(ui.get('voice-transcript-caption').accessibilityLabel,'录音中 开头临时尾词');
  assert.equal(app.store.document().body,'');
  const stop=ui.get('hands-free');assert.equal(stop.accessibilityLabel,'停止');
  stop.onPress();await settle();t.mock.timers.tick(40);
  assert.deepEqual(socket.sent.map(frame=>frame.header.status),[0,1,2]);
  socket.onmessage(packet(2,'开头',{sn:0}));await settle();
  t.mock.timers.tick(601);await settle();
  assert.equal(app.store.document().body,'');
  ui.render();
  assert.doesNotMatch(ui.get('voice-transcript-caption').accessibilityLabel??'',/^录音中/);
  socket.onmessage(packet(2,'尾词',{pgs:'rpl',rg:[1,1]}));await settle();
  if(paired)Object.assign(receiver,{bindingLoading:false,binding,health:{status:'online',panelDraftV1:true,applyReady:true,receiveReady:true}});
  ui.render();
  assert.equal(ui.get('DeviceRail').localSelected,true);
  assert.equal(app.store.document().body,'开头尾词');
  assert.equal(ui.get('voice-transcript-caption'),undefined);
  assert.equal(ui.get('cloud-outcome').children,'已保存到本地文稿');
  assert.equal(ui.get('voice-tap').accessibilityLabel,'轻点录音');
  assert.equal(app.sockets.length,0);assert.equal(app.directSockets.length,0);
  assert.equal(app.settings.endpoint,endpoint);
});

for (const action of ['release','cancel','missing grant','refused','empty final']) test('direct iFLYTEK phone hold: '+action,async t=>{
  const app=await harness(t);
  app.settings.xfyunDirect={revision:directRevision,authorized:action!=='missing grant'};
  app.settings.localInputUnpaired=true;
  const socket=directSocket(randomUUID(),directRevision);
  const ui=await require('./phone.cjs').phone(app,{bindingLoading:false},socket);
  const touch={pageX:150,pageY:400,identifier:3};
  const pane=ui.get('voice-pane');
  assert.equal(pane.onStartShouldSetResponder(),true);
  pane.onResponderGrant({nativeEvent:{touches:[touch]}});
  await settle();ui.render();
  if(action==='missing grant'){
    assert.equal(ui.calls.length,0);
    assert.equal(ui.get('voice-transcript').onPress,undefined);
    assert.match(ui.get('voice-transcript-caption').children,/允许录音直发讯飞/);
    assert.equal(app.audio.size,0);assert.equal(socket.sent.length,0);
    return;
  }
  assert.equal(ui.calls.length,1);
  assert.equal(ui.get('hands-free'),undefined);
  const late=socket.onmessage;
  if(action!=='empty final')late(packet(0,'周日'));
  if(action==='release')late(packet(1,'未定'));
  if(action==='refused')socket.onerror('xfyun-permission');
  ui.render();
  assert.equal(app.store.document().body,'');
  const pageY=action==='cancel'?280:400;
  ui.get('voice-pane').onResponderRelease({nativeEvent:{touches:[],changedTouches:[{...touch,pageY}]}});
  await settle();t.mock.timers.tick(40);
  if(action==='release'){
    late(packet(2,'周日',{sn:0}));await settle();
    t.mock.timers.tick(601);await settle();
    assert.equal(app.store.document().body,'');
    late(packet(2,'见。',{pgs:'rpl',rg:[1,1]}));
  }else late(packet(2,action==='empty final'?' ':'见。'));
  await settle();ui.render();
  assert.equal(app.store.document().body,action==='release'?'周日见。':'');
  if(action==='refused')assert.match(ui.get('voice-transcript-caption').children,/讯飞.*权限/);
  if(action==='empty final'){
    assert.match(ui.get('voice-transcript-caption').children,/未识别到内容/);
    assert.equal(typeof ui.get('voice-transcript').onPress,'function');
    assert.equal(ui.opens.length,1);
    assert.equal(app.controller.recovery().length,1);
  }
  if(action==='cancel')assert.equal(app.controller.recovery().length,0);
  assert.equal(socket.sent.filter(frame=>frame.header.status===2).length,['release','empty final'].includes(action)?1:0);
  assert.equal(app.sockets.length+app.directSockets.length,0);
});

test('direct iFLYTEK denial between handshake and capture retains the service check',async t=>{
  const app=await harness(t);
  app.settings.xfyunDirect={revision:directRevision,authorized:true};
  app.settings.localInputUnpaired=true;
  const socket={...directSocket(randomUUID(),directRevision),deferred:true};
  const ui=await require('./phone.cjs').phone(app,{bindingLoading:false},socket);
  ui.get('voice-tap').onPress();
  socket.onopen();socket.failure='xfyun-quota';socket.close();
  await settle();ui.render();
  assert.match(ui.get('voice-transcript-caption').children,/未开始录音.*剩余额度/);
  assert.equal(ui.calls.length,0);
  assert.equal(socket.sent.length,0);
  assert.equal(app.store.document().body,'');
});

test('direct iFLYTEK denied handshake reports checks without recording or attributing a specific IP block',async t=>{
  const app=await harness(t);
  app.settings.xfyunDirect={revision:directRevision,authorized:true};
  app.settings.localInputUnpaired=true;
  const socket=directSocket(randomUUID(),directRevision);
  socket.refusal='xfyun-access';
  const ui=await require('./phone.cjs').phone(app,{bindingLoading:false},socket);
  ui.get('voice-tap').onPress();await settle();ui.render();
  assert.match(ui.get('voice-transcript-caption').children,/未开始录音.*检查手机时间和 IP 白名单/);
  assert.equal(ui.get('voice-settings'),undefined);
  assert.equal(ui.get('DraftToolbar').settingsHint,'打开语音设置');
  assert.equal(typeof ui.get('DraftToolbar').onSettings,'function');
  assert.equal(ui.calls.length,0);assert.equal(app.audio.size,0);
  assert.equal(socket.readyState,3);assert.equal(app.store.document().body,'');
  assert.equal(app.sockets.length,0);
});

test('Cloud bottom cancels only the Android waiting segment, keeps the draft and restores the same entry',async t=>{
  const app=await harness(t);
  app.settings.localInputUnpaired=true;
  app.settings.xfyunDirect={revision:directRevision,authorized:true};
  const socket=directSocket(randomUUID(),directRevision);
  const ui=await require('./phone.cjs').phone(app,{bindingLoading:false},socket);
  ui.get('voice-tap').onPress();await settle();ui.render();
  socket.onmessage(packet(0,'云海测试'));ui.render();
  ui.get('hands-free').onPress();await settle();t.mock.timers.tick(40);await settle();ui.render();
  assert.equal(ui.get('voice-tap'),undefined);
  assert.equal(ui.get('cancel-final'),undefined);
  assert.equal(ui.get('cancel-waiting-final')?.accessibilityLabel,'取消本段');
  assert.equal(ui.get('voice-tap-label').children,'取消本段');
  ui.get('cancel-waiting-final').onPress();await settle();ui.render();
  assert.equal(ui.get('cancel-waiting-final'),undefined);
  assert.equal(ui.get('voice-tap').accessibilityLabel,'轻点录音');
  assert.equal(ui.calls.length,1);
  assert.equal(app.store.document().body,'');
  assert.equal(ui.get('cloud-outcome').children,'已取消本段');
});
