'use strict';

const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {createRequire} = require('node:module');
const {join} = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {test} = require('node:test');
const {setImmediate: settle} = require('node:timers/promises');
const ts = require('typescript');
const {capturePlan} = require('../src/refinement/segmentStore');

const COMPUTER = 'voice-computer.wav';
const STOP = 'voice-stop.wav';
const ENDPOINT = 'wss://sf04.example.test/asr';
const URI = 'file:///sf04-fixture.wav';
const FRAMES = 962;
const noop = () => {};

// Load the production controller and queue with local dependency overrides only.
function load(file, modules) {
  const name = join(__dirname, '../src', file);
  const fromSource = createRequire(name);
  const {outputText} = ts.transpileModule(readFileSync(name, 'utf8'), {fileName: name,
    compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}});
  const exports = {};
  new Function('exports', 'require', '__DEV__', outputText)(exports, request => {
    if (Object.hasOwn(modules, request)) return modules[request];
    if (request.startsWith('../assets/sounds/')) return request.split('/').at(-1);
    if (request === './dictationText') return fromSource('./dictationText.ts');
    return fromSource(request);
  }, false);
  return exports;
}

function harness(t) {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 0});
  t.mock.method(performance, 'now', () => Date.now());

  const timeline = [], vibrations = [], views = [], finals = [], sessions = [];
  const players = new Map();
  const releaseB = Promise.withResolvers();
  let captureCount = 0, capturing = false;
  const mark = (event, subject) => timeline.push({event, subject, at: Date.now(), capturing});
  const audio = {
    async setAudioModeAsync() { mark('audio-mode'); },
    useAudioPlayer(path) {
      let listener, active = false, currentStatus;
      const player = {
        duration: .1,
        get currentStatus() { return currentStatus; },
        get listener() { return listener; },
        async seekTo() { currentStatus = undefined; },
        replace(source) { path = source; players.set(path, player); },
        addListener(event, fn) {
          assert.equal(event, 'playbackStatusUpdate');
          listener = fn;
          return {remove() { if (listener === fn) listener = undefined; }};
        },
        play() {
          active = true;
          mark('play', path);
          currentStatus = {playing: true, isBuffering: false, currentTime: .02};
          listener?.(currentStatus);
        },
        end() {
          assert.equal(active, true, path);
          active = false;
          mark('end', path);
          currentStatus = {playing: false, didJustFinish: true, currentTime: .1};
          listener?.(currentStatus);
        },
        pause() {
          if (active) mark('pause', path);
          active = false;
          currentStatus = {playing: false, currentTime: 0};
        },
      };
      if (path) players.set(path, player);
      return player;
    },
  };
  const modules = {
    react: {useRef: current => ({current}), useCallback: fn => fn, useEffect: noop},
    'react-native': {Platform: {OS: 'android'}, AppState: {currentState: 'active'},
      Vibration: {vibrate: pattern => vibrations.push(pattern), cancel: noop}},
    'expo-audio': audio,
    'expo-crypto': {randomUUID},
    'expo-modules-core': {requireOptionalNativeModule: () => ({feedbackAudioBlock: () => null})},
    'expo-file-system': {},
    './gestureHaptics': {playGestureHaptic: () => assert.fail('unexpected gesture')},
    './offlineMandarin': {transcribeOffline: () => assert.fail('unexpected offline ASR')},
    './onlineAsr': {
      streamVoiceAsr(endpoint, _id, _read, preview) {
        assert.equal(endpoint, ENDPOINT);
        const terminal = Promise.withResolvers();
        const ended = [];
        const stream = {ended, result: terminal.promise, pump: noop, cancel: noop,
          end: bytes => ended.push(bytes),
          partial: text => preview({text, revision: 1}),
          final: text => terminal.resolve({text, revision: 2, framesSent: FRAMES})};
        sessions.push(stream);
        return stream;
      },
    },
  };
  for (const name of ['core', 'asrRoute', 'offlinePolicy', 'asr', 'feedbackEvents', 'gestureBoundaryFeedback', 'xfyunSocket']) {
    modules['./' + name] = load(name + '.ts', modules);
  }
  const {LocalVoiceController} = load('controller.ts', modules);
  const {useVoiceFeedback} = load('voiceFeedback.ts', modules);
  const feedback = useVoiceFeedback({current: {voiceSound: true, haptic: true, farDouble: false}});
  const {LocalDraftJournal, hash, renderAppend, reservation} = modules['./core'];
  const db = new DatabaseSync(':memory:');
  const journal = new LocalDraftJournal(db, hash, {render: renderAppend});
  const doc = journal.createDocument('sf04');
  const store = {journal, document: () => journal.document(doc.id), pending: () => [],
    captureRefinement: () => capturePlan(null, {locale: 'zh'}, hash),
    commitOriginal: candidate => journal.append(candidate),
    discardHead: id => journal.skip(reservation(journal.operation(id)))};
  const driver = {
    finalizedBytes: 0,
    async prepare() { mark('prepare', captureCount + 1); return true; },
    async start() { capturing = true; mark('capture', ++captureCount); return URI; },
    async stop() {
      mark('stop-request', captureCount);
      if (captureCount === 2) await releaseB.promise;
      capturing = false;
      this.finalizedBytes = FRAMES * 2;
      mark('release', captureCount);
      return URI;
    },
    configure: noop, listen: noop, unlisten: noop, cleanup: noop,
  };
  const controller = new LocalVoiceController(store, driver, view => views.push(view), noop, undefined, feedback);
  t.after(async () => {
    releaseB.resolve();
    feedback.clear();
    try { await controller.dispose(); } finally { feedback.clear(); db.close(); }
  });

  // The App-level overlap suite covers receipt validation and event emission.
  // Here the normalized prior delivery event is fed into the real audio queue.
  const reportA = () => {
    const {feedbackEvent} = modules['./feedbackEvents'];
    feedback.emitDelivery(feedbackEvent('computer', finals[0].id, 'receiverApplied'), assert.fail);
  };
  const begin = () => assert.equal(controller.begin({endpoint: ENDPOINT, authorized: true, lang: 'zh'},
    undefined, false, final => finals.push(final)), true);
  const playEvents = () => timeline.filter(entry => entry.event === 'play');
  async function finishFirst() {
    begin();
    await settle();
    sessions[0].partial('第一段');
    const finished = controller.finish('plain');
    await settle();
    assert.deepEqual(sessions[0].ended, [FRAMES * 2]);
    sessions[0].final('第一段。');
    await finished;
    assert.equal(store.document().body, '第一段。');
    assert.equal(finals.length, 1);
    players.get(STOP).end();
    t.mock.timers.tick(200);
    await settle();
  }
  return {controller, begin, finishFirst, reportA, timeline, playEvents, players, sessions, finals, views,
    vibrations, releaseB, body: () => store.document().body};
}

for (const handoff of ['natural end', '450 ms timeout']) {
  test('SF04 next capture waits for the started prior result through ' + handoff, {timeout: 5000}, async t => {
    const h = harness(t);
    await h.finishFirst();
    h.reportA();
    await settle();
    const computer = h.players.get(COMPUTER);
    const lateStatus = computer.listener;
    assert.ok(computer.currentStatus.currentTime > 0, 'A has started in the player fixture');
    const requestedAt = Date.now();
    h.begin();
    await settle();
    assert.equal(h.views.at(-1).phase, 'starting');
    assert.equal(h.timeline.some(entry => entry.event === 'prepare' && entry.subject === 2), false);

    const timeout = handoff === '450 ms timeout';
    t.mock.timers.tick(timeout ? 449 : 80);
    await settle();
    assert.equal(h.sessions.length, 1);
    if (timeout) t.mock.timers.tick(1);
    else computer.end();
    await settle();

    const handoffTrace = h.timeline.filter(entry => entry.subject === COMPUTER || entry.subject === 2);
    assert.deepEqual(handoffTrace.map(entry => entry.event), ['play', timeout ? 'pause' : 'end', 'prepare', 'capture']);
    assert.equal(handoffTrace.at(-1).at - requestedAt, timeout ? 450 : 80);
    h.sessions[1].partial('第二段字幕');
    lateStatus({playing: true, currentTime: .09});
    lateStatus({playing: false, didJustFinish: true, currentTime: .1});
    assert.equal(h.views.at(-1).text, '第二段字幕');
    const finished = h.controller.finish('plain');
    h.releaseB.resolve();
    await settle();
    h.sessions[1].final('第二段。');
    await finished;
    h.players.get(STOP).end();
    t.mock.timers.tick(700);
    await settle();
    assert.deepEqual(h.finals.map(final => final.payload), ['第一段。', '第二段。']);
    assert.equal(h.playEvents().filter(entry => entry.subject === COMPUTER).length, 1);
    assert.equal(h.playEvents().some(entry => entry.capturing), false);
  });
}

test('SF04 A result arriving during B capture plays once after the driver releases B', {timeout: 5000}, async t => {
  const h = harness(t);
  await h.finishFirst();
  h.begin();
  await settle();
  h.sessions[1].partial('第二段字幕');
  const liveView = h.views.at(-1);
  assert.equal(liveView.phase, 'recording');
  assert.equal(liveView.text, '第二段字幕');
  const vibrationsBeforeReceipt = h.vibrations.slice();
  h.reportA();
  h.reportA();
  t.mock.timers.tick(500);
  await settle();
  assert.equal(h.views.at(-1), liveView);
  assert.equal(h.body(), '第一段。');
  assert.deepEqual(h.vibrations, vibrationsBeforeReceipt);
  assert.deepEqual(h.playEvents().map(entry => entry.subject), [STOP]);

  const finished = h.controller.finish('plain');
  await settle();
  assert.equal(h.timeline.at(-1).event, 'stop-request');
  t.mock.timers.tick(500);
  await settle();
  assert.equal(h.timeline.at(-1).event, 'stop-request', 'no audio preparation while release is pending');
  assert.deepEqual(h.sessions[1].ended, []);
  h.releaseB.resolve();
  await settle();
  const releaseIndex = h.timeline.findIndex(entry => entry.event === 'release' && entry.subject === 2);
  const playIndex = h.timeline.findIndex(entry => entry.event === 'play' && entry.subject === COMPUTER);
  assert.ok(releaseIndex >= 0 && releaseIndex < playIndex);
  assert.deepEqual(h.sessions[1].ended, [FRAMES * 2]);
  assert.equal(h.finals.length, 1, 'A can play while the released B still awaits its final');
  h.players.get(COMPUTER).end();
  h.sessions[1].final('第二段。');
  await finished;
  await settle();
  h.players.get(STOP).end();
  h.reportA();
  t.mock.timers.tick(700);
  await settle();
  assert.equal(h.body(), '第一段。 第二段。');
  assert.deepEqual(h.finals.map(final => final.payload), ['第一段。', '第二段。']);
  assert.notEqual(h.finals[0].id, h.finals[1].id);
  assert.deepEqual(h.playEvents().map(entry => entry.subject), [STOP, COMPUTER, STOP]);
  assert.equal(h.playEvents().some(entry => entry.capturing), false);
  assert.deepEqual(h.vibrations, [70, 50, 70, 50], 'only A/B recording start and stop vibrate');
});
