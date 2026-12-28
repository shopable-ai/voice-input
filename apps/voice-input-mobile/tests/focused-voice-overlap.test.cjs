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
const {asrRoute} = load('asrRoute.ts', {});
const ASR_ENDPOINT = 'wss://example.test/asr';
const touch = {identifier: 1, pageX: 80, pageY: 600};

test('F4.1/PC06 toolbar, pointing and connection radios identify the computer without exposing where it writes', () => {
  const {translate} = require('../src/i18n');
  const mocks = {'react/jsx-runtime':require('react/jsx-runtime'),
    react:{useState:v=>[v,()=>{}], useRef:current=>({current}), useEffect(){}},
    'react-native':{Platform:{OS:'android'},StyleSheet:{create:v=>v},useWindowDimensions:()=>({width:393,fontScale:1})},
    './receiverDiscovery':load('receiverDiscovery.ts',{}),'./webPointer':{useWebPointer:()=>null}};
  const {DraftToolbar} = load('DraftToolbar.tsx',mocks);
  mocks['./ComputerChoices'] = load('ComputerChoices.tsx',mocks);
  mocks['./InputDestination'] = load('InputDestination.tsx',mocks);
  const {computerDestination} = mocks['./ComputerChoices'];
  const {InputDestination} = mocks['./InputDestination'];
  const {ComputerSettings} = load('ComputerSettings.tsx',mocks);
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node?.props) return [];
    if (node.type===InputDestination) return nodes(InputDestination(node.props));
    return [node.props,...nodes(node.props.children)];
  }
  const name='办公电脑 $&', address='192.0.2.8:48448';
  for (const locale of ['zh','en','ja']) {
    const t=key=>translate(locale,key);
    const toolbar=props=>nodes(DraftToolbar({t,...props}));
    const heading=props=>toolbar(props).find(p=>p.accessibilityRole==='header');
    assert.equal(heading({}).accessibilityLabel,t('本地文稿'));
    assert.equal(heading({}).children,null);
    assert.equal(heading({receiverName:name,receiverMode:'offline'}).children,name);
    assert.ok(toolbar({receiverName:name,receiverMode:'offline'}).some(p=>p.children===t('电脑离线')));
    for (const mode of ['panel','focused']) {
      assert.equal(t(computerDestination({mode})),t('已确认电脑'));
      for (const pointing of [false,true]) {
        const props={receiverName:name,receiverMode:mode,pointing,receiverSelected:true,ready:true};
        assert.equal(heading(props).children,pointing?name:null);
        assert.equal(toolbar(props).find(p=>p.testID==='cloud-computer').accessibilityLabel,name);
        assert.equal(heading(props).accessibilityLabel,name);
        assert.deepEqual(toolbar(props).filter(p=>typeof p.children==='string').map(p=>p.children),pointing?[name,t('指向选机')]:[]);
      }
      const target={name,address,deviceId:'one',status:'online',panelDraft:mode==='panel'};
      const rows=nodes(ComputerSettings({t,native:{target},destination:{mode,paired:true,local:false,disabled:false}}));
      const selected=rows.find(p=>p.testID==='destination-computer');
      assert.equal(selected.accessibilityState.checked,true);
      assert.equal(selected.accessibilityLabel,[name,address,t('在线'),t('松手或点「停止」后，终稿自动发送到这台电脑。')].join(' · '));
      assert.equal(rows.find(p=>p.testID==='destination-local').accessibilityState.checked,false);
      const unavailable = nodes(ComputerSettings({t,native:{target:{...target,reason:'请检查原输入框与光标。'}},
        destination:{mode,paired:true,local:false,disabled:false}}));
      assert.equal(unavailable.find(p=>p.testID==='destination-computer').accessibilityLabel,
        [name,address,t('在线'),t('请检查电脑连接。')].join(' · '));
    }
  }
});

test('F5.5 only proved receipts announce a computer write and a changed binding still requires lookup', () => {
  const receipt={state:'APPLIED',applyStatus:'PROVED',appliedAnchor:{rangeStart:0,rangeEnd:4}};
  const status=entry=>actions.receiverDeliveryStatus({entry:{status:'ACKED',receipt,...entry},segment:null},false,false);
  const panel={target:{kind:'opendesk-panel',label:'private window'}};
  const direct={directFocusedInput:true};
  assert.equal(status(panel),'已写入电脑');
  assert.equal(status(direct),'电脑已完成写入');
  assert.equal(status({...direct,purpose:'newline'}),'已在电脑换行');
  for (const entry of [panel,direct,{}]) {
    assert.match(status({...entry,receipt:{...receipt,appliedAnchor:undefined}}),/待查/);
    assert.match(status({...entry,receipt:{state:'RECEIVED'}}),/等待/);
    assert.match(status({...entry,receipt:{state:'RECEIVED',copyOnly:true}}),/仅供复制/);
  }
  const changed={...panel,receipt:null,panelChanged:true,status:'UNCONFIRMED'};
  assert.equal(status(changed),'电脑接收设置已更改。结果待查，请查询原投递。');
  assert.deepEqual(actions.receiverDeliveryActions({entry:changed,segment:null}),['query']);
});

async function home(t, workstation, recognitionFailures = [], host) {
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
  async function exchangeOnce(request, signal) {
    const reply = {attemptId: request.attemptId, verifiedPin: request.expectedPin, status: 200};
    if (workstation) return workstation.exchange(request, reply, signal);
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

  const settings = {endpoint: ASR_ENDPOINT, authorized: true, lang: 'zh', uiLocale: 'zh', split: .4};
  if (workstation) Object.assign(settings, workstation.settings);
  const store = {saveSettings:next=>Object.assign(settings,next), document: () => ({id: 'doc', body: '文稿'}), blockingPending: () => [], pendingFinal: () => null,
    settings: () => settings, automaticRefinement: () => null, trialSegments: () => [], receiver: () => saved};
  const prepared = new Set();
  let partial;
  function createVoiceController(_store, _stream, update) {
    partial = text => update({phase:'recording', message:'录音中', text});
    return {
      busy: false,
      begin(config, _preview, _invocation, onFinal, gate, socket) {
        if (this.busy || gate?.check()) return false;
        assert.equal(config.endpoint, ASR_ENDPOINT);
        assert.equal(socket?.readyState, WebSocket.OPEN);
        assert.ok(prepared.delete(socket), 'capture starts with its own prepared WSS connection');
        starts.push(onFinal);
        this.busy = true;
        update({phase: 'recording', message: '', text: '字幕' + starts.length});
        return true;
      },
      cancel() { if (this.busy) this.finish("cancel"); },
      finish(format) {
        this.busy = false;
        if(format==='cancel'){update({phase:'cancelled',text:'',message:''});return;}
        const failure = recognitionFailures.shift();
        if (failure) { update({phase:'failed',text:'',message:failure}); return; }
        const segment = {id: randomUUID(), payload: '语音' + starts.length};
        update({phase: 'committed', message: '', text: segment.payload});
        starts.at(-1)?.(segment);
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
    './AppOverlays': {AppOverlay: 'overlay', OverlayPanel: 'overlay-panel'},
    './VoiceSettings': {speechRoute: asrRoute, speechProtocol: noop},
    './asrReadiness': {ASR_CHECK_LIMIT_MS: 3000, prepareVoiceAsr: async (route, signal) => {
      assert.deepEqual(route, {kind: 'stream', endpoint: ASR_ENDPOINT});
      assert.equal(signal.aborted, false);
      const socket = {readyState: WebSocket.OPEN, close() { prepared.delete(this); }};
      prepared.add(socket);
      return socket;
    }},
    './xfyunSocket': {xfyunFailureMessages: {}}, './DraftToolbar': {DraftToolbar: 'toolbar', DraftToolbarMenu: 'menu'},
    './voiceRuntime': {isBrowser: false, useVoiceStream: noop, isControlledVoice: () => false, isCandidateTrialFixture: () => false,
      isCandidateTrialAvailable: () => false, getPermission: async () => true, openStore: async () => store, createVoiceController},
    './voiceFeedback': {readFeedbackAudioBlock:()=>null, useVoiceFeedback: () => ({emit: noop, emitDelivery: (event,_,sound=true) => sound && cues.push(event), emitCaptureBlocked: noop, clear: noop, clearGesture: noop})},
    './feedbackEvents': load('feedbackEvents.ts', {}), './CloudHome':{CloudBoard:'board'},
    './gestureRings': {...load('gestureRings.ts', {}),useGestureRings: () => ({reset: noop,play:noop})},
    './webPointer': {useWebPointer: noop}, './gestureBoundaryFeedback': {createGestureBoundaryFeedback: () => ({end: noop,update:noop})},
    './refinement/useNativeSegmentReview': {useNativeSegmentReview: noop},
    './refinement/automaticRefinement': {AutomaticRefinement: class {cancelPending() {} setGrant() {} getSnapshot() {return {};}}, captureFocusedDictionary: () => null},
  };
  if (workstation) {
    modules['./receiverProfiles'] = profiles;
    modules['./receiverCues'] = load('receiverCues.ts', modules);
    modules['./DraftToolbar'].DeviceRail = 'rail';
    modules['./ReceiverDeliveryPanel'] = {ReceiverDeliveryPanel:'lookup'};
    modules['./ComputerChoices'] = {ComputerChoices:'choices'};
    Object.assign(receiver, workstation.receiver);
  }
  modules['./useReceiverConnection'] = {...load('useReceiverConnection.ts', modules),
    receiverTransport: {exchangeOnce}, useReceiverConnection: () => receiver, sampleDirection:workstation?.sample};
  host?.install(modules, load);
  const Main = load('App.tsx', modules, host?.asset).default().props.children.type;
  function render() {
    cursor = 0; nodes.clear();
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props) return;
      nodes.set(node.props.testID ?? node.type, node.props);
      visit(node.props.children);
      if(node.type==='menu') visit(node.props.recovery);
    }
    const tree=Main();
    if(host)host.tree=tree;
    visit(tree); mounted = true;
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
  async function release(point = touch) {
    render().onResponderRelease({nativeEvent: {touches: [], changedTouches: [point]}});
    await settle();
  }
  return {press, release, render, partial, nodes, receiver, settings, saved, captures, posts, queries, undos, starts, cues,
    receiptA, captureB, lookup, undo};
}

test('Android computer caption accepts a new tap after empty or incomplete speech, never after a second finger', async t => {
  const h = await home(t, undefined, ['未识别到内容，可重说','识别未完成，请重说']);
  const down = {nativeEvent:{touches:[touch]}};
  const up = {nativeEvent:{touches:[],changedTouches:[touch]}};
  const surface = () => { h.render(); return h.nodes.get('voice-transcript'); };
  const initial = surface();
  initial.onResponderGrant(down);
  initial.onTouchStart?.({nativeEvent:{touches:[touch,{...touch,identifier:2}]}});
  initial.onResponderRelease(up);
  await settle();
  assert.equal(h.starts.length,0);
  h.captureB.resolve();
  for (let i=1; i<=3; i++) {
    const caption = surface();
    caption.onResponderGrant(down);
    caption.onResponderRelease(up);
    await settle(); h.render();
    assert.equal(h.starts.length,i);
    assert.match(h.nodes.get('voice-transcript-caption').accessibilityLabel,/录音中/);
    h.nodes.get('hands-free').onPress();
    await settle(); h.render();
    assert.doesNotMatch(h.nodes.get('voice-transcript-caption').accessibilityLabel,/录音中/);
    assert.equal(h.posts.length,i===3 ? 1 : 0);
  }
});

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
  assert.equal(h.posts.length, 1, 'the live caption for B cannot be sent before its final');
  assert.equal(h.render().onStartShouldSetResponder(), false);
  h.receiptA.resolve(); await settle(); h.render();
  assert.equal(h.nodes.get('voice-transcript-caption').text, '字幕2');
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

const profiles = load('receiverProfiles.ts', {'./core':core, './pointing':load('pointing.ts',{})});
const {authenticatedPanelKey,connectionFor} = load('useReceiverConnection.ts', {'./core':core,'react-native':{Platform:{OS:'ios'}}});

// Real home actions, direction algorithm and SQLite dispatch. Sensors, microphone and peers are fixtures.
function threeComputers(modes = ['panel','focused','panel']) {
  const senderId = randomUUID(), rows = [], checks = [], calls = [], fields = ['A:','B:','C:'];
  const devices = modes.map((mode,i) => {
    const id = randomUUID(), name = '电脑'+'ABC'[i];
    const lane = {senderId, targetDeviceId:randomUUID(), pairingEpoch:randomUUID(), pin:'abc'[i].repeat(64)};
    const target = mode==='panel' ? {kind:'opendesk-panel',label:name,id,bindingId:id} : null;
    const capabilities = {panelDraftV1:!!target, directFocusedInput:!target, focusedInputCaptureV1:!target};
    rows.push({...lane, state:'ACTIVE', address:name+'.test:8443',deviceName:name, online:true, receiveReady:true, applyReady:true, capabilities, target});
    const panelKey=target && authenticatedPanelKey({binding:lane,health:{status:'online',target,...capabilities}});
    return {lane,key:profiles.profileKey(lane),mode,panelKey,cue:i+1,
      range:{yaw:[-20,0,24][i],pitch:0,halfWidth:[13,15,16][i],halfHeight:[9,7,10][i]}};
  });
  const index = lane=>devices.findIndex(d=>delivery.sameReceiverLane(d.lane,lane));
  const computers = devices.map(({lane},i)=>({binding:lane,target:{name:rows[i].deviceName,address:rows[i].address},health:{status:'online'}}));
  const receiver = {multi:true,computers,cancelSelectionCheck(){},async selectComputer(lane){
    const selected=connectionFor(rows[index(lane)]);
    Object.assign(this,selected);
    return selected;
  },authenticate:async lane=>{
    const i=index(lane);checks.push(i);return rows[i];
  }};
  const settings = {voiceSound:true, pointingEnabled:profiles.pointingSet(devices),
    receiverProfiles:profiles.readProfiles(Object.fromEntries(devices.map(d=>[d.key,d])))};
  const w = {receiver, settings, checks, calls, fields, rows, devices, yaw:-14, samples:0,
    sample:async()=>{w.samples++;return {yaw:w.yaw,pitch:0};},
    exchange:async(req,reply,signal)=>{
      const i=index({...req,pin:req.expectedPin});
      calls.push({i,...req,signal});
      if(req.route==='/v1/voice-input/feedback')return {...reply,feedback:{played:true}};
      if(req.route==='/v1/focused-input/invocations'){
        const id=randomUUID();
        return {...reply,invocation:{applyReady:!w.noFocus,target:{kind:'macos_ax',id,invocationId:id,label:'original'}}};
      }
      if(req.method==='GET')return w.allowLookup?{...reply,receipt:w.previous}:{...reply,status:404};
      const {kind,payload,formatVersion,bindingId,...identity}=req.body;
      const rangeStart=Buffer.byteLength(fields[i]);fields[i]+=payload;
      const receipt={...identity,receiptId:randomUUID(),revision:2,state:'APPLIED',applyStatus:'PROVED',
        appliedAnchor:{documentId:bindingId||identity.invocationId,documentGeneration:1,revision:identity.sequence,
          rangeStart,rangeEnd:Buffer.byteLength(fields[i]),rangeUnit:'utf8_bytes',rangeHash:identity.payloadHash,
          targetRef:bindingId?'opendesk-panel':'macos_ax'}};
      if(w.lose){w.previous=receipt;w.lose=false;throw Error('lost');}
      if(w.delay)await w.delay.promise;
      return {...reply,status:202,receipt};
    }};
  return w;
}

test('SE19 A C B A locks one panel or invocation per press, preserves payload and emits one addressed cue',async t=>{
  const w=threeComputers(), h=await home(t,w);
  for(const [i,yaw] of [[0,-14],[2,14],[1,9],[0,-30]]){
    w.yaw=yaw;
    await h.press();h.render();
    assert.equal(h.nodes.get('toolbar').receiverName,w.rows[i].deviceName);
    w.yaw=24-yaw;
    await h.release();
    h.starts.at(-1)({id:randomUUID(),payload:'重复'});await settle();
  }
  const posts=w.calls.filter(c=>c.route==='/v1/voice-input/segments');
  const cues=w.calls.filter(c=>c.body?.kind==='applied');
  assert.deepEqual(w.fields,['A:语音1\n语音4\n','B:语音3','C:语音2\n']);
  assert.deepEqual(posts.map(c=>c.i),[0,2,1,0]);
  assert.deepEqual(cues.map(c=>c.body.tone),[1,3,2,1]);
  assert.deepEqual(cues.map(c=>c.body.deliveryId),posts.map(c=>c.body.deliveryId));
  assert.ok(cues.every(c=>!('payload' in c.body)));
  assert.equal(new Set(posts.map(c=>c.body.deliveryId)).size,4);
  assert.deepEqual(h.cues,[]);assert.equal(w.samples,4);
  assert.deepEqual(posts.map(c=>c.body.sequence),[1,1,1,2]);
  assert.ok(posts.every(c=>delivery.isAppliedReceipt(h.saved.current(null,w.devices[c.i].lane).entry.receipt)));
});

test('SE15/18 offline C, tied headings, stale panel and missing focus never open the microphone or promote B',async t=>{
  const w=threeComputers(),h=await home(t,w);
  for(const yaw of [-10,12,13,13.5,50,NaN]){w.yaw=yaw;await h.press();}
  assert.deepEqual(w.checks,[]);
  w.yaw=14;w.rows[2].online=false;await h.press();h.render();
  assert.match(h.nodes.get('voice-transcript-caption').children,/电脑C 离线/);
  w.yaw=-20;w.rows[0].target.id=randomUUID();await h.press();
  w.yaw=0;w.noFocus=true;await h.press();
  assert.deepEqual(w.checks,[2,0,1]);assert.equal(h.starts.length,0);
  assert.deepEqual(w.calls.map(c=>c.route),['/v1/focused-input/invocations']);
  assert.deepEqual(w.fields,['A:','B:','C:']);
});

test('SE14 cancel, tap and stop, then explicit local all leave other fields untouched',async t=>{
  const w=threeComputers(),h=await home(t,w);
  await h.press();await h.release({...touch,pageY:350});
  assert.deepEqual(w.fields,['A:','B:','C:']);
  w.yaw=24;h.render().onAccessibilityAction({nativeEvent:{actionName:'activate'}});await settle();
  w.yaw=0;h.render().onAccessibilityAction({nativeEvent:{actionName:'activate'}});await settle();
  assert.deepEqual(w.fields,['A:','B:','C:语音2\n']);
  h.render();h.nodes.get('rail').onLocal();h.render();
  assert.equal(h.settings.pointingEnabled,undefined);
  await h.press();await h.release();assert.equal(w.samples,2);
  assert.deepEqual(w.fields,['A:','B:','C:语音2\n']);
});

test('SE16 an old receipt does not interrupt the next microphone or play on either device',async t=>{
  const w=threeComputers(['focused','focused','focused']), h=await home(t,w);
  w.delay=Promise.withResolvers();await h.press();await h.release();
  w.yaw=24;await h.press();w.delay.resolve();await settle();h.render();
  assert.equal(h.nodes.get('voice-transcript-caption').text,'字幕2');
  assert.equal(w.calls.filter(c=>c.body?.kind==='applied').length,0);
  await h.release();assert.deepEqual(w.fields,['A:语音1','B:','C:语音2']);
  assert.deepEqual(w.calls.filter(c=>c.body?.kind==='applied').map(c=>c.i),[2]);assert.deepEqual(h.cues,[]);
});


function openLookup(h) {
  h.render();
  assert.equal(h.nodes.get('toolbar').menuOpen,false);
  h.nodes.get('toolbar').onMore();h.render();
  const recovery=h.nodes.get('menu').computerActions.find(a=>a.name==='delivery');
  assert.equal(recovery?.label,'查看投递');
  recovery.onPress();h.render();
  return h.nodes.get('lookup');
}

test('SE16/19 A loses its receipt, B succeeds, lookup only proves A by its original identity without replacing B',async t=>{
  const w=threeComputers(),h=await home(t,w);
  w.lose=true;await h.press();await h.release();
  w.yaw=0;await h.press();await h.release();h.render();
  const caption=()=>h.nodes.get('voice-transcript-caption').children;
  assert.equal(caption(),'电脑已完成写入');
  const panel=openLookup(h);
  assert.deepEqual(panel.receiver,w.devices[0].lane);
  assert.equal(panel.entry.wire.deliveryId,w.previous.deliveryId);
  assert.deepEqual(actions.receiverDeliveryActions(panel),['query']);
  const before=w.calls.length, checks=w.checks.slice();
  w.allowLookup=true;w.yaw=24;await panel.onAction('query');await settle();h.render();
  assert.deepEqual(w.checks,checks,'looking up A must not probe the current computer B');
  assert.deepEqual(w.calls.slice(before).map(c=>[c.i,c.method,c.route.split('/').at(-1)]),[[0,'GET',w.previous.deliveryId]]);
  assert.equal(h.nodes.get('toolbar').menuOpen,false);
  assert.equal(h.nodes.has('lookup'),false);
  assert.deepEqual(w.fields,['A:语音1\n','B:语音2','C:']);
  assert.equal(h.saved.current(null,w.devices[0].lane).entry.receipt.state,'APPLIED');
  assert.deepEqual(w.calls.filter(c=>c.body?.kind==='applied').map(c=>c.i),[1]);
  assert.deepEqual(h.cues.map(e=>e.kind),['pending']);
  assert.equal(caption(),'电脑已完成写入');
});

test('SE19 saved opt-in only survives the same paired destinations and calibration, independent of order and sound',()=>{
  const w=threeComputers();
  const saved=JSON.parse(JSON.stringify(w.settings));
  const read=profiles.readProfiles(saved.receiverProfiles);
  const list=w.devices.map(({key,lane})=>({key,lane,...read[key]}));
  const select=devices=>profiles.pointedDevice({yaw:14,pitch:0},devices,saved.pointingEnabled);
  assert.equal(select(list.slice().reverse().map(d=>({...d,cue:'name'}))).key,list[2].key);
  for(const patch of [{key:randomUUID()},{mode:undefined},{range:undefined},{panelKey:'d'.repeat(64)},
    {range:{...list[2].range,halfHeight:8}}])assert.throws(()=>select([...list.slice(0,2),{...list[2],...patch}]));
  assert.throws(()=>select(list.slice(0,2)));
  assert.throws(()=>select([...list,{key:randomUUID()}]));
});

test('SE15/19 re-pairing cannot redirect an unconfirmed lookup or promote another direction',async t=>{
  const w=threeComputers(),h=await home(t,w);
  w.lose=true;await h.press();await h.release();
  const before=w.calls.length;
  const row=w.receiver.computers[0];
  row.binding={...row.binding,pairingEpoch:randomUUID()};
  await h.press();
  const panel=openLookup(h);
  assert.equal(panel.receiver,null);
  await panel.onAction('query');await settle();
  assert.equal(h.starts.length,1);assert.equal(w.calls.length,before);
  assert.equal(panel.entry.wire.deliveryId,w.previous.deliveryId);
});

test('SE16 the current original-ID lookup closes and cues exactly once, without another write',async t=>{
  const w=threeComputers(),h=await home(t,w);
  w.lose=true;await h.press();await h.release();
  const panel=openLookup(h);
  w.allowLookup=true;await panel.onAction('query');await settle();h.render();
  assert.equal(h.nodes.get('toolbar').menuOpen,false);
  assert.deepEqual(w.calls.filter(c=>c.body?.kind==='applied').map(c=>[c.i,c.body.deliveryId]),[[0,w.previous.deliveryId]]);
  assert.deepEqual(w.fields,['A:语音1\n','B:','C:']);
});

test('SE16 starting a new segment aborts an in-flight playback request before auth or capture',async t=>{
  const w=threeComputers(),h=await home(t,w),exchange=w.exchange;
  let pending;
  w.exchange=async(req,reply,signal)=>{
    if(req.body?.kind!=='applied')return exchange(req,reply,signal);
    pending=signal;
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    throw Error('cancelled');
  };
  await h.press();await h.release();assert.equal(pending.aborted,false);
  w.yaw=0;await h.press();h.render();assert.equal(pending.aborted,true);
  assert.equal(h.starts.length,2);assert.equal(h.nodes.get('voice-transcript-caption').text,'字幕2');
  await h.release({...touch,pageY:350});assert.deepEqual(h.cues,[]);
});

test('SE16 muted and failed computer cues never retry, play the phone or undo proven text',async t=>{
  const w=threeComputers(),h=await home(t,w),exchange=w.exchange;
  const failures=[{status:404},{status:403},{status:200,feedback:{played:false}},null];
  const plays=[];
  w.exchange=async(req,reply,signal)=>{
    if(req.body?.kind!=='applied')return exchange(req,reply,signal);
    plays.push(req);const response=failures.shift();
    if(!response)throw Error('timeout');
    return {...reply,...response};
  };
  const profile=h.settings.receiverProfiles[w.devices[0].key];
  for(const cue of ['silent','name',1,1,1]){
    profile.cue=cue;await h.press();await h.release();h.render();
    assert.equal(h.nodes.get('toolbar').menuOpen,false);
  }
  assert.equal(w.calls.filter(c=>c.body?.payload).length,5);
  assert.deepEqual(plays.map(p=>p.body.mode),['name','tone','tone','tone']);
  assert.equal('tone' in plays[0].body,false);assert.equal(new Set(plays.map(p=>p.attemptId)).size,4);
  assert.deepEqual(h.cues,[]);
});

test('SE16 RECEIVED, wrong field or wrong payload proof never plays a success cue',async t=>{
  for(const fault of ['received','field','payload']){
    const w=threeComputers(),h=await home(t,w),exchange=w.exchange;
    w.exchange=async(...args)=>{
      const res=await exchange(...args);
      if(res.receipt){
        if(fault==='received'){
          delete res.receipt.appliedAnchor;
          Object.assign(res.receipt,{state:'RECEIVED',applyStatus:'NOT_REQUESTED'});
        }else if(fault==='field')res.receipt.appliedAnchor.documentId=randomUUID();
        else res.receipt.appliedAnchor.rangeHash='0'.repeat(64);
      }
      return res;
    };
    await h.press();await h.release();h.render();
    assert.equal(w.calls.filter(c=>c.body?.kind==='applied').length,0);
    assert.ok(!h.cues.some(c=>c.kind==='computer'));
    assert.equal(h.nodes.get('toolbar').menuOpen,false);
    const result=h.saved.current(null,w.devices[0].lane).entry;
    assert.ok(!delivery.isAppliedReceipt(result.receipt));
    if(fault==='received')assert.equal(result.receipt?.state,'RECEIVED');
  }
});

for (const failure of ['unbound', 'lost on selection']) {
  test('Cloudsea full voice rail keeps the phone and its recording controls when the panel is ' + failure, async t => {
    const w = threeComputers(['panel']);
    const row = w.rows[0];
    const unbind = () => Object.assign(row, {
      reason: 'panel-draft-unbound', target: null, receiveReady: false, applyReady: false,
    });
    if (failure === 'unbound') unbind();
    const current = connectionFor(row);
    Object.assign(w.receiver, current, {computers: [current]});
    w.settings = {localInputPairingEpoch: row.pairingEpoch, devicesExpanded: false};
    const select = w.receiver.selectComputer;
    let selections = 0;
    w.receiver.selectComputer = async function (lane) {
      selections++;
      if (failure === 'lost on selection') unbind();
      return select.call(this, lane);
    };
    const h = await home(t, w);
    h.nodes.get('toolbar').onFull(); h.render();
    h.nodes.get('toolbar').onMore(); h.render();
    h.nodes.get('menu').computerActions.find(a => a.name === 'deviceRail').onPress(); h.render();
    assert.equal(h.nodes.get('rail').expanded, true);
    assert.equal(h.nodes.get('toolbar').full, true);
    assert.equal(h.nodes.get('toolbar').localSelected, true);
    h.nodes.get('rail').devices[0].onPress();
    await settle(); h.render();

    const afterSelection = {
      checks: [...w.checks], selections, phone: h.nodes.get('toolbar').localSelected,
      keptChoice: h.settings.localInputPairingEpoch === row.pairingEpoch,
      modal: h.nodes.get('overlay').visible, extraIcon: h.nodes.has('voice-computer-action'),
      tap: h.nodes.get('voice-tap')?.accessibilityLabel, starts: h.starts.length,
    };
    assert.ok(!h.settings.receiverAutoSendEpoch && !h.settings.panelSelection?.pending);
    // Dispatch directly to the pane to distinguish admission from native hit testing.
    await h.press(); h.render();
    assert.equal(h.starts.length, 1);
    assert.equal(h.nodes.has('hands-free'), false);
    await h.release(); h.render();
    assert.equal(h.nodes.get('rail').expanded, false);
    assert.equal(h.nodes.get('voice-pane').onStartShouldSetResponder(), true);
    assert.deepEqual(w.calls, []);
    assert.deepEqual(afterSelection, {
      checks: [0], selections: failure === 'unbound' ? 0 : 1, phone: true,
      keptChoice: true, modal: false, extraIcon: false, tap: '轻点录音', starts: 0,
    });
  });
}

test('SE14/19 explicit selection exits pointing, keeps calibrated peers and invalidates only a changed panel',async t=>{
  const w=threeComputers(),h=await home(t,w);
  const select=async i=>{h.render();h.nodes.get('rail').devices[i].onPress();await settle();h.render();};
  w.yaw=24;
  for(const i of [0,1,0]){
    await select(i);assert.equal(h.settings.pointingEnabled,undefined);
    await h.press();await h.release();
  }
  assert.deepEqual(w.fields,['A:语音1\n语音3\n','B:语音2','C:']);assert.equal(w.samples,0);
  assert.deepEqual(w.calls.filter(c=>c.body?.kind==='applied').map(c=>c.i),[0,1,0]);
  w.rows[0].target.id=w.rows[0].target.bindingId=randomUUID();await select(0);
  assert.deepEqual(w.devices.map(d=>!!h.settings.receiverProfiles[d.key].range),[false,true,true]);
});

test('SE15 revocation during focus capture or before finalization cannot write using a stale locked connection',async t=>{
  const w=threeComputers(),h=await home(t,w);
  w.yaw=0;await h.press();
  w.receiver.computers[1].health.status='reauthorize';
  await h.release();
  assert.equal(h.starts.length,1);
  assert.deepEqual(w.fields,['A:','B:','C:']);
  assert.deepEqual(w.calls.map(c=>c.route),['/v1/focused-input/invocations']);
});

test('PC06 upgraded single-panel sound settings stay in the settings tab without auto-enrollment',async t=>{
  const w=threeComputers(['panel']);
  Object.assign(w.receiver,connectionFor(w.rows[0]));
  delete w.settings.receiverProfiles;
  Object.assign(w.settings,{receiverAutoSendEpoch:w.rows[0].pairingEpoch,panelSelection:{key:w.devices[0].panelKey,pending:false}});
  const h=await home(t,w);
  h.nodes.get('rail').onDevices();h.render();
  assert.equal(h.nodes.get('choices'),undefined);
  h.nodes.get('toolbar').onSettings();h.render();
  const tabs=h.nodes.get('overlay-panel').navigation.props.children;
  tabs.find(tab=>tab.props.accessibilityLabel==='电脑连接').props.onPress();h.render();
  const choices=h.nodes.get('choices');assert.equal(choices.single,true);
  assert.equal(choices.devices[0].mode,'panel');assert.equal(choices.selected,w.devices[0].key);
  assert.equal(h.settings.receiverProfiles,undefined);assert.equal(h.settings.pointingEnabled,undefined);
  assert.equal(w.calls.length,0);assert.equal(w.samples,0);
});

test('SE16 playback acknowledgment must match the attempt, pairing pin and explicit player result',async()=>{
  const {requestComputerCue}=load('receiverCues.ts',{'./core':core,'./receiverDelivery':delivery});
  const w=threeComputers(), lane=w.devices[0].lane;
  const ids=new Set();
  for(const override of [{attemptId:randomUUID()},{verifiedPin:'0'.repeat(64)},{status:404},{feedback:{played:false}},{}]){
    const result=await requestComputerCue({exchangeOnce:async req=>{
      assert.equal(req.method,'POST');assert.equal(req.body.kind,'identify');
      assert.deepEqual(Object.keys(req.body).sort(),['kind','mode','operationId']);
      ids.add(req.body.operationId);
      return {status:200,attemptId:req.attemptId,verifiedPin:req.expectedPin,feedback:{played:true},...override};
    }},lane,'name',new AbortController().signal);
    assert.equal(result,Object.keys(override).length===0);
  }
  assert.equal(ids.size,5);
});

test('SE14/16 only voice capture samples direction; LF, verified undo and full draft use the locked computer',async t=>{
  const w=threeComputers();
  Object.assign(w.rows[1].capabilities,{focusedInputNewlineV1:true,focusedInputUndoV1:true});
  const h=await home(t,w),exchange=w.exchange;
  w.yaw=0;await h.press();await h.release();
  const original=h.saved.current(null,w.devices[1].lane).entry;
  assert.equal(original.receipt.state,'APPLIED');
  w.yaw=24;
  h.render().onAccessibilityAction({nativeEvent:{actionName:'newline'}});await settle();
  assert.deepEqual(w.fields,['A:','B:语音1\n','C:']);
  let undos=0;
  w.exchange=async(req,reply,signal)=>{
    if(!req.route.endsWith('/undo'))return exchange(req,reply,signal);
    assert.equal(req.targetDeviceId,w.devices[1].lane.targetDeviceId);
    assert.equal(req.body.deliveryId,original.wire.deliveryId);
    assert.deepEqual(req.body.appliedAnchor,original.receipt.appliedAnchor);
    const {rangeStart,rangeEnd}=req.body.appliedAnchor;
    const bytes=Buffer.from(w.fields[1]);
    assert.equal(bytes.subarray(rangeStart,rangeEnd).toString(),original.wire.payload);
    w.fields[1]=Buffer.concat([bytes.subarray(0,rangeStart),bytes.subarray(rangeEnd)]).toString();undos++;
    return {...reply,receipt:{...original.receipt,revision:3,state:'UNDONE',applyStatus:'UNDONE'}};
  };
  w.yaw=-20;h.render().onAccessibilityAction({nativeEvent:{actionName:'undo'}});await settle();
  assert.equal(undos,1);assert.deepEqual(w.fields,['A:','B:\n','C:']);
  h.render();h.nodes.get('toolbar').onMore();h.render();h.nodes.get('menu').onSend();await settle();h.render();
  assert.equal(h.nodes.get('toolbar').menuOpen,false);
  assert.deepEqual(w.fields,['A:','B:\n文稿','C:']);
  assert.equal(h.starts.length,1);assert.equal(w.samples,1);
  assert.ok(w.calls.every(c=>c.i===1));
  assert.deepEqual(w.calls.filter(c=>c.body?.kind==='applied').map(c=>c.i),[1,1]);
});

test('F4.1 T2c held directions and tiers preserve live text through return, cancel and restart', async t=>{
  const h=await home(t);
  h.captureB.resolve();
  const point=(dx,dy)=>({...touch,pageX:touch.pageX+dx,pageY:touch.pageY+dy});
  const caption=()=>h.nodes.get('voice-transcript-caption');
  for(const full of [false,true]){
    h.render();
    if(h.nodes.get('toolbar').full!==full)h.nodes.get('toolbar').onFull();
    h.render().onLayout({nativeEvent:{layout:{width:393,height:full?682:406}}});
    await h.press();
    h.partial('');h.render();
    assert.equal(caption().children,'','no placeholder before first partial');
    let words='测试字幕';
    h.partial(words);
    for(const [x,y,f] of [[50,0,'h3'],[90,0,'h4'],[69,0,'h4'],[58,0,'h3'],[44,44,'bold'],
      [0,50,'nl'],[0,102,'nn'],[0,94,'nn'],[0,68,'nl'],[-44,44,'quote'],[-50,0,'h2'],[-90,0,'h1'],
      [-64,0,'h2'],[-44,-44,'list'],[0,-55,'cancel'],[0,0,'plain'],[44,-44,'todo'],[0,-55,'cancel']]){
      h.render().onResponderMove({nativeEvent:{touches:[point(x,y)]}});
      if(f==='bold'){words='测试字幕更新';h.partial(words);}
      h.render();
      const board=h.nodes.get('board');
      assert.equal(board.full,full);
      assert.equal(board.candidate,f);
      assert.equal(board.active,true);
      assert.equal(board.handsFree,false);
      assert.ok(h.nodes.has('gesture-candidate'));
      assert.equal(caption().text,words);
    }
    await h.release(point(0,-55));h.render();
    assert.ok(!h.nodes.has('gesture-candidate'));
    assert.notEqual(caption()?.text,words);
    assert.equal(h.posts.length,0);
    await h.press(); h.partial('新一段');h.render();
    assert.equal(h.nodes.get('board').candidate,'plain');
    assert.equal(caption().text,'新一段');
    await h.release(point(0,-55));
  }
  assert.equal(h.starts.length,4);
  assert.equal(h.posts.length,0);
});

test('Cloudsea delayed rail validation cannot displace a new phone hold or a collapsed list', async t => {
  for (const action of ['hold','collapse','phone']) {
    const w = threeComputers(['panel']), row=w.rows[0];
    const check = Promise.withResolvers();
    const current=connectionFor(row);
    let selected=0;
    Object.assign(w.receiver, current, {computers:[current], authenticate:()=>check.promise, selectComputer:()=>{selected++}});
    w.settings={localInputPairingEpoch:row.pairingEpoch, devicesExpanded:true};
    const h=await home(t,w);
    h.nodes.get('toolbar').onToggleDevices();h.render();
    assert.equal(h.nodes.get('rail').expanded,true);
    h.nodes.get('rail').devices[0].onPress();
    h.render();
    if(action==='hold')await h.press();
    else if(action==='collapse')h.nodes.get('toolbar').onToggleDevices();
    else h.nodes.get('toolbar').onLocal();
    check.resolve(row);
    await settle(); h.render();
    assert.equal(selected,0);
    assert.equal(h.nodes.get('toolbar').localSelected,true);
    assert.equal(h.starts.length,action==='hold'?1:0);
    if(action==='hold')await h.release();
    assert.deepEqual(w.calls,[]);
  }
});

if (process.env.CLOUDSEA_OVERLAY_PROOF) {
  test('Cloudsea isolated Chromium geometry', t => require('./cloudsea-overlay-render.cjs')({
    t, home, threeComputers, connectionFor, out:process.env.CLOUDSEA_OVERLAY_PROOF,
  }));
}

test('Cloudsea selected blocked computer exposes one recovery route and never silently records locally',async t=>{
  const w=threeComputers(['panel']),row=w.rows[0];
  Object.assign(row,{reason:'panel-draft-unbound',target:null,receiveReady:false,applyReady:false});
  const current=connectionFor(row);
  Object.assign(w.receiver,current,{computers:[current]});
  w.settings={devicesExpanded:true,receiverAutoSendEpoch:row.pairingEpoch};
  const h=await home(t,w);
  const toolbar=()=>h.nodes.get('toolbar');
  assert.equal(toolbar().localSelected,false);
  assert.equal(toolbar().recoveryLabel,'检查电脑');
  assert.equal(h.nodes.has('voice-computer-action'),false);
  assert.equal(h.nodes.get('voice-transcript').pointerEvents,'box-none');
  assert.equal(h.nodes.get('voice-transcript-caption').children,current.health.problem);
  await h.press();await h.release();h.render();
  assert.equal(h.starts.length,0);
  assert.equal(h.nodes.has('voice-tap'),false);
  await toolbar().onComputer();h.render();
  assert.equal(h.nodes.get('overlay').visible,true);
  assert.equal(h.nodes.get('overlay').title,'电脑连接');
  h.nodes.get('overlay').onClose();h.render();
  toolbar().onLocal();h.render();
  assert.equal(toolbar().localSelected,true);
  assert.equal(toolbar().recoveryLabel,undefined);
  assert.equal(h.nodes.get('voice-tap').accessibilityLabel,'轻点录音');
  await h.press();await h.release();
  assert.equal(h.starts.length,1);
  assert.deepEqual(w.calls,[]);
});

test('Cloudsea caption scrolls updates to the tail and keeps passive touch out of the way',()=>{
  let overflow=false,position='';
  const scroll={current:{scrollToEnd:()=>position='end',scrollTo:({y})=>position=y}};
  const react={useRef:()=>scroll,useLayoutEffect:fn=>fn(),useCallback:fn=>fn,
    useState:()=>[overflow,value=>{overflow=value}]};
  const {CaptionWindow}=load('TranscriptText.tsx',{
    react,'react/jsx-runtime':require('react/jsx-runtime'),
    'react-native':{Platform:{OS:'android'},ScrollView:'scroll',StyleSheet:{create:v=>v}},
  });
  for(const fontScale of [1,1.3,2]){
    const height=2*Math.ceil(20*fontScale);
    const render=(followTail,interactive)=>CaptionWindow({height,followTail,interactive,revision:'测试'}).props;
    const live=render(true,false);
    live.onContentSizeChange(320,height*4);
    assert.equal(position,'end');
    assert.equal(live.style.height,height);
    assert.equal(render(true,false).pointerEvents,'none');
    const blocked=render(false,true);
    assert.equal(position,0);
    assert.equal(blocked.scrollEnabled,true);
    assert.equal(blocked.pointerEvents,'auto');
    blocked.onContentSizeChange(320,height);
    assert.equal(render(false,true).pointerEvents,'none');
    assert.equal(render(false,true).scrollEnabled,false);
  }
});

test('Cloudsea device popover stays dismissed through hold, release, cancel and re-entry without changing the selected peer', async t=>{
  const w=threeComputers();
  // A version that persisted this option must not open the new popover at startup.
  w.settings.devicesExpanded=true;
  let change;
  const h=await home(t,w,[],{install(modules){
    modules['react-native'].AppState.addEventListener=(name,fn)=>{
      if(name==='change')change=fn;
      return {remove(){}};
    };
  }});
  const rail=()=>h.nodes.get('rail');
  const toolbar=()=>h.nodes.get('toolbar');
  function expectOpen(value){
    h.render();
    assert.equal(rail().expanded,value);
    assert.equal(toolbar().devicesExpanded,value);
  }
  function open(){
    toolbar().onMore();h.render();
    const item=h.nodes.get('menu').computerActions.find(a=>a.name==='deviceRail');
    assert.equal(item.label,'展开右侧设备');
    item.onPress();expectOpen(true);
  }
  expectOpen(false);
  open();
  rail().devices[1].onPress();await settle();
  expectOpen(false);
  const selected=h.receiver.binding;
  assert.equal(selected.targetDeviceId,w.rows[1].targetDeviceId);
  const trust=structuredClone(h.settings.receiverProfiles);
  function kept(){
    assert.deepEqual(h.receiver.binding,selected);
    assert.equal(h.receiver.health.status,'online');
    assert.equal(rail().devices[1].selected,true);
    assert.deepEqual(h.settings.receiverProfiles,trust);
  }
  for(const cancel of [true,false]){
    open();kept();
    await h.press();expectOpen(false);
    assert.equal(rail().busy,true);
    assert.equal(rail().dismissed,true);
    h.partial('两行字幕。'.repeat(26));expectOpen(false);
    await h.release(cancel?{...touch,pageY:touch.pageY-60}:touch);expectOpen(false);
    assert.equal(rail().busy,false);
    assert.equal(rail().dismissed,true);
    kept();
  }
  assert.equal(h.starts.length,2);
  assert.equal(w.fields[1],'B:语音2');
  open();
  change('background');change('active');await settle();
  expectOpen(false);kept();
  open();kept();
  toolbar().onToggleDevices();expectOpen(false);
  assert.equal(rail().dismissed,false,'manual close keeps its transition');
});

test('Cloudsea practice and tap capture both dismiss the device popover until explicitly reopened', async t=>{
  for(const blocked of [false,true]){
    const w=threeComputers(['panel']),row=w.rows[0];
    if(blocked)Object.assign(row,{reason:'panel-draft-unbound',target:null,receiveReady:false,applyReady:false});
    const current=connectionFor(row);
    Object.assign(w.receiver,current,{computers:[current]});
    w.settings=blocked?{receiverAutoSendEpoch:row.pairingEpoch}:{localInputPairingEpoch:row.pairingEpoch};
    const h=await home(t,w);
    const rail=()=>h.nodes.get('rail');
    h.nodes.get('toolbar').onToggleDevices();h.render();
    assert.equal(rail().expanded,true);
    if(blocked){
      await h.press();
      h.render().onResponderMove({nativeEvent:{touches:[{...touch,pageY:touch.pageY-60}]}});
    }else h.nodes.get('voice-tap').onPress();
    await settle();h.render();
    assert.equal(rail().expanded,false);
    assert.equal(rail().dismissed,true);
    assert.equal(h.starts.length,blocked?0:1);
    if(blocked)await h.release();
    else h.nodes.get('cloud-center-stop').onPress();
    await settle();h.render();
    assert.equal(rail().expanded,false);
    assert.equal(rail().busy,false);
    assert.equal(h.nodes.get('toolbar').localSelected,!blocked);
    h.nodes.get('toolbar').onToggleDevices();h.render();
    assert.equal(rail().expanded,true);
    assert.deepEqual(w.calls,[]);
  }
});
