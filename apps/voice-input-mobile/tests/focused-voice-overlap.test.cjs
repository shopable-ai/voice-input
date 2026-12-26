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

// Exercise the home screen handlers and the real SQLite outbox without a device or network.
function load(file, modules, fallback = () => ({})) {
  const fileName = join(__dirname, '../src', file);
  const {outputText} = ts.transpileModule(readFileSync(fileName, 'utf8'), {fileName,
    compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true}});
  const result = {};
  new Function('exports', 'require', '__DEV__', outputText)(result, name => modules[name] ?? fallback(name), false);
  return result;
}

const fromSource = createRequire(join(__dirname, '../src/App.tsx'));
const core = load('core.ts', {'expo-crypto': {randomUUID}}, fromSource);
const delivery = load('receiverDelivery.ts', {'./core': core}, fromSource);
const actions = load('receiverDeliveryActions.ts', {'./receiverDelivery': delivery});
const touch = {identifier: 1, pageX: 80, pageY: 600};

async function home(t) {
  const db = new DatabaseSync(':memory:');
  const saved = new delivery.ReceiverDeliveryStore(db);
  const binding = {senderId: randomUUID(), targetDeviceId: randomUUID(), pairingEpoch: randomUUID(), pin: 'a'.repeat(64)};
  const health = {status: 'online', receiveReady: true, applyReady: true, directFocusedInput: true,
    focusedInputCaptureV1: true, focusedInputNewlineV1: true, focusedInputUndoV1: true};
  const receiver = {binding, health, refresh: async () => ({...binding, state: 'ACTIVE', online: true,
    receiveReady: true, applyReady: true, capabilities: health})};
  const receiptA = Promise.withResolvers(), captureB = Promise.withResolvers();
  const lookup = Promise.withResolvers(), undo = Promise.withResolvers();
  const captures = [], posts = [], queries = [], undos = [], starts = [], cues = [];
  t.after(async () => {
    captureB.resolve(); receiptA.resolve(); lookup.resolve(); undo.resolve(); await settle(); db.close();
  });
  async function exchangeOnce(request) {
    const reply = {attemptId: request.attemptId, verifiedPin: binding.pin, status: 200};
    if (request.route === '/v1/focused-input/invocations') {
      const id = randomUUID();
      captures.push(id);
      const override = captures.length === 2 ? await captureB.promise : undefined;
      return {...reply, invocation: {applyReady: true, target: {kind: 'macos_ax', id, invocationId: id, label: 'Test'}}, ...override};
    }
    if (request.method === 'GET') {
      queries.push(request.route);
      await lookup.promise;
      return {...reply, status: 404};
    }
    if (request.route.endsWith('/undo')) {
      undos.push(request.route);
      await undo.promise;
      return {...reply, status: 409, reason: 'FOCUS_CHANGED'};
    }
    posts.push(request.body);
    const {kind, payload, formatVersion, ...identity} = request.body;
    if (posts.length === 1 && await receiptA.promise === 'lost') throw Error('lost receipt');
    return {...reply, status: 202, receipt: {...identity, receiptId: randomUUID(), revision: 2,
      state: 'APPLIED', applyStatus: 'PROVED', appliedAnchor: {documentId: identity.invocationId,
        documentGeneration: 1, revision: identity.sequence, rangeStart: 0, rangeEnd: Buffer.byteLength(payload),
        rangeUnit: 'utf8_bytes', rangeHash: identity.payloadHash, targetRef: 'macos_ax'}}};
  }

  const settings = {endpoint: 'https://example.test/asr', authorized: true, lang: 'zh', uiLocale: 'zh', split: .4};
  const store = {document: () => ({id: 'doc', body: '文稿'}), blockingPending: () => [], pendingFinal: () => null,
    settings: () => settings, automaticRefinement: () => null, trialSegments: () => [], receiver: () => saved};
  function createVoiceController(_store, _stream, update) {
    return {
      busy: false,
      begin(_config, _preview, _invocation, onFinal, gate) {
        if (this.busy || gate?.check()) return false;
        starts.push(onFinal);
        this.busy = true;
        update({phase: 'recording', message: '', text: '字幕' + starts.length});
        return true;
      },
      finish() {
        this.busy = false;
        const segment = {id: randomUUID(), payload: '语音' + starts.length};
        update({phase: 'committed', message: '', text: segment.payload});
        starts.at(-1)(segment);
      },
    };
  }

  const slots = [], effects = [], nodes = new Map();
  let cursor = 0, mounted = false;
  const noop = () => {};
  const react = {useCallback: f => f, useRef: current => slots[cursor++] ??= {current},
    useState(initial) {
      const i = cursor++;
      if (!mounted) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
    }, useEffect(fn) { if (!mounted) effects.push(fn); }, useLayoutEffect(fn) { if (!mounted) effects.push(fn); }};
  const modules = {react, 'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': {Platform: {OS: 'android'}, StyleSheet: {create: v => v},
      useWindowDimensions: () => ({width: 393, height: 820, fontScale: 1}),
      AppState: {currentState: 'active', addEventListener: () => ({remove: noop})}},
    'expo-localization': {useLocales: () => [{languageTag: 'zh'}]}, 'react-native-safe-area-context': {useSafeAreaInsets: () => ({bottom: 0})},
    './core': core, './i18n': require('../src/i18n'), './receiverDelivery': delivery, './receiverDeliveryActions': actions,
    './storage': {DEFAULT_SETTINGS: settings}, './offlinePolicy': load('offlinePolicy.ts', {}),
    './VoiceSettings': {speechRoute: () => ({kind: 'batch'}), speechProtocol: noop},
    './asrReadiness': {ASR_CHECK_LIMIT_MS: 3000, prepareVoiceAsr: async () => undefined},
    './xfyunSocket': {xfyunFailureMessages: {}}, './DraftToolbar': {DraftToolbar: 'toolbar', DraftToolbarMenu: 'menu'},
    './voiceRuntime': {isBrowser: false, useVoiceStream: noop, isControlledVoice: () => false, isCandidateTrialFixture: () => false,
      isCandidateTrialAvailable: () => false, getPermission: async () => true, openStore: async () => store, createVoiceController},
    './voiceFeedback': {useVoiceFeedback: () => ({emit: noop, emitDelivery: event => cues.push(event), emitCaptureBlocked: noop, clearGesture: noop})},
    './feedbackEvents': load('feedbackEvents.ts', {}), './gestureRings': {useGestureRings: () => ({reset: noop})},
    './webPointer': {useWebPointer: noop}, './gestureBoundaryFeedback': {createGestureBoundaryFeedback: () => ({end: noop})},
    './refinement/useNativeSegmentReview': {useNativeSegmentReview: noop},
    './refinement/automaticRefinement': {AutomaticRefinement: class {setGrant() {} getSnapshot() {return {};}}, captureFocusedDictionary: () => null},
  };
  modules['./useReceiverConnection'] = {...load('useReceiverConnection.ts', modules),
    receiverTransport: {exchangeOnce}, useReceiverConnection: () => receiver};
  const Main = load('App.tsx', modules).default().props.children.type;
  function render() {
    cursor = 0; nodes.clear();
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props) return;
      nodes.set(node.props.testID ?? node.type, node.props);
      visit(node.props.children);
    }
    visit(Main()); mounted = true;
    for (const effect of effects.splice(0)) effect();
    return nodes.get('voice-pane');
  }
  render(); await settle(); render();
  async function press() {
    const pane = render();
    assert.equal(pane.onStartShouldSetResponder(), true, 'a new press must be admitted for independent focus capture');
    pane.onResponderGrant({nativeEvent: {touches: [touch]}});
    await settle();
  }
  async function release() {
    render().onResponderRelease({nativeEvent: {touches: [], changedTouches: [touch]}});
    await settle();
  }
  return {press, release, render, nodes, receiver, settings, saved, captures, posts, queries, undos, starts, cues,
    receiptA, captureB, lookup, undo};
}

async function dispatchA(t) {
  const h = await home(t);
  await h.press(); await h.release();
  assert.equal(h.posts.length, 1);
  assert.equal(h.saved.current(null, h.receiver.binding, true).entry.status, 'DISPATCHING');
  return h;
}

test('focused voice B captures its own field and starts while A awaits its receipt', async t => {
  const h = await dispatchA(t);
  await h.press();
  assert.equal(h.captures.length, 2);
  assert.equal(h.starts.length, 1, 'B cannot borrow the capture from A');
  h.captureB.resolve(); await settle();
  assert.equal(h.starts.length, 2);
  assert.equal(h.render().onStartShouldSetResponder(), false);
  h.receiptA.resolve(); await settle(); h.render();
  assert.equal(h.nodes.get('voice-transcript-caption').children, '字幕2');
  assert.deepEqual(h.cues.map(event => [event.kind, event.segmentId]), [['computer', h.posts[0].deliveryId]]);
  await h.release();
  assert.deepEqual(h.posts.map(post => post.invocationId), h.captures);
  assert.deepEqual(h.posts.map(post => post.sequence), [1, 2]);
});

test('B can finish before A settles but never overtakes A or dispatches a duplicate final', async t => {
  const h = await dispatchA(t);
  h.captureB.resolve();
  await h.press(); await h.release();
  assert.equal(h.starts.length, 2);
  h.starts[1]({id: randomUUID(), payload: '重复终稿'});
  await settle();
  assert.equal(h.posts.length, 1);
  h.receiptA.resolve(); await settle();
  assert.deepEqual(h.posts.map(p => [p.payload, p.invocationId]), [['语音1', h.captures[0]], ['语音2', h.captures[1]]]);
  assert.notEqual(h.posts[0].deliveryId, h.posts[1].deliveryId);
  assert.deepEqual(h.cues.map(event => event.kind), ['computer', 'computer']);
});

for (const failure of ['no focus', 'wrong pin', 'early release', 'new pairing']) {
  test('B never starts with an invalid or cancelled capture during A dispatch: ' + failure, async t => {
    const h = await dispatchA(t);
    await h.press();
    assert.equal(h.captures.length, 2);
    if (failure === 'early release') await h.release();
    if (failure === 'new pairing') {
      h.receiver.binding = {...h.receiver.binding, pairingEpoch: randomUUID()};
      h.render();
    }
    h.captureB.resolve(failure === 'wrong pin' ? {verifiedPin: 'b'.repeat(64)} : failure === 'no focus'
      ? {invocation: {applyReady: false, applyBlockReason: 'NO_EDITABLE_FOCUS'}} : undefined);
    await settle();
    h.receiptA.resolve(); await settle();
    assert.equal(h.starts.length, 1);
    assert.equal(h.posts.length, 1);
  });
}

test('the overlap is limited to a writable focused lane and excludes shortcuts', async t => {
  const h = await dispatchA(t);
  const {binding, health} = h.receiver;
  const pane = h.render();
  assert.deepEqual(pane.accessibilityActions.map(action => action.name), ['activate']);
  for (const actionName of ['undo', 'newline']) pane.onAccessibilityAction({nativeEvent: {actionName}});
  for (const change of [{pin: 'b'.repeat(64)}, {pairingEpoch: randomUUID()}, {targetDeviceId: randomUUID()}, {senderId: randomUUID()}]) {
    h.receiver.binding = {...binding, ...change};
    assert.equal(h.render().onStartShouldSetResponder(), false);
  }
  h.receiver.binding = binding;
  for (const change of [{status: 'offline'}, {applyReady: false}, {focusedInputCaptureV1: false}, {directFocusedInput: false, panelDraftV1: true}]) {
    h.receiver.health = {...health, ...change};
    assert.equal(h.render().onStartShouldSetResponder(), false);
  }
  h.receiver.health = health;
  h.settings.localInputPairingEpoch = binding.pairingEpoch;
  assert.equal(h.render().onStartShouldSetResponder(), false);
  assert.equal(h.captures.length, 1);
  assert.equal(h.posts.length, 1);
});

test('a lost automatic voice POST switches back to exclusive original-ID lookup', async t => {
  const h = await dispatchA(t);
  h.receiptA.resolve('lost'); await settle();
  assert.deepEqual(h.queries, ['/v1/voice-input/segments/' + h.posts[0].deliveryId]);
  assert.equal(h.render().onStartShouldSetResponder(), false);
  h.lookup.resolve(); await settle();
  assert.equal(h.render().onStartShouldSetResponder(), true);
  assert.equal(h.posts.length, 1);
});

test('undo stays exclusive even on the same lane as the last proved voice', async t => {
  const h = await dispatchA(t);
  h.receiptA.resolve(); await settle();
  h.render().onAccessibilityAction({nativeEvent: {actionName: 'undo'}});
  await settle();
  assert.deepEqual(h.undos, ['/v1/voice-input/segments/' + h.posts[0].deliveryId + '/undo']);
  assert.equal(h.render().onStartShouldSetResponder(), false);
  h.undo.resolve(); await settle();
  assert.equal(h.render().onStartShouldSetResponder(), true);
});

for (const kind of ['draft', 'newline']) {
  test('manual focused ' + kind + ' keeps microphone capture locked until settlement', async t => {
    const h = await home(t);
    if (kind === 'draft') {
      h.nodes.get('toolbar').onMore(); h.render();
      h.nodes.get('menu').onSend();
    } else h.render().onAccessibilityAction({nativeEvent: {actionName: 'newline'}});
    await settle();
    assert.equal(h.posts[0].kind, kind);
    const pane = h.render();
    assert.equal(pane.onStartShouldSetResponder(), false);
    pane.onAccessibilityAction({nativeEvent: {actionName: 'activate'}});
    await settle();
    assert.equal(h.captures.length, 1);
    assert.equal(h.starts.length, 0);
    h.receiptA.resolve(); await settle();
    assert.equal(h.render().onStartShouldSetResponder(), true);
  });
}
