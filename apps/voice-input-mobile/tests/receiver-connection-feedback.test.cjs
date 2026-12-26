'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {setImmediate: settle} = require('node:timers/promises');
const {readFileSync} = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
const {translate} = require('../src/i18n');

const ready = {state:'ACTIVE', pairingEpoch:'one', targetDeviceId:'test', address:'receiver.test:8088',
  online:true, receiveReady:true, applyReady:true, target:null, reason:null};
const offline = {...ready, online:false, receiveReady:false, applyReady:false, reason:'timeout'};

// Keep hook state across renders while driving only the public UI callbacks.
function harness(overrides = {}, webBridge) {
  const slots = [], effects = [], cues = [];
  let cursor = 0, mounted = false, change;
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!mounted) slots[i] = initial;
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
    },
    useRef(current) { return slots[cursor++] ??= {current}; },
    useCallback(fn) { return fn; },
    useEffect(fn) { if (!mounted) effects.push(fn); },
  };
  const native = {getBinding:async () => offline, cancelPairing:() => false, ...overrides};
  const AppState = {currentState:'active', addEventListener(_, handler) { change = handler; return {remove(){}}; }};
  const mocks = {react, 'react-native':{Platform:{OS:webBridge ? 'web' : 'android', Version:33}, AppState},
    'expo-modules-core':{requireOptionalNativeModule:() => native}, 'expo-crypto':{}};
  if (webBridge) mocks['./receiverWeb'] = webBridge;
  const load = Module._load, compile = Module._extensions['.ts'];
  let useReceiverConnection;
  try {
    Module._load = function (request, ...args) {
      return Object.hasOwn(mocks,request) ? mocks[request] : load.call(this,request,...args);
    };
    Module._extensions['.ts'] = (mod,file) => mod._compile(ts.transpileModule(readFileSync(file,'utf8'),
      {fileName:file, compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
    delete require.cache[require.resolve('../src/useReceiverConnection.ts')];
    ({useReceiverConnection} = require('../src/useReceiverConnection.ts'));
  } finally {
    Module._load = load;
    if (compile) Module._extensions['.ts'] = compile;
    else delete Module._extensions['.ts'];
  }
  function render() {
    cursor = 0;
    const api = useReceiverConnection(true, hint => { cues.push(hint); hint('muted'); });
    mounted = true;
    for (const effect of effects.splice(0)) effect();
    return api;
  }
  render();
  return {native, cues, render, appState(state) { AppState.currentState = state; change(state); }};
}

test('local vault identity resolves independently of a delayed computer check, with no discovery or delivery from JS', async () => {
  const health = Promise.withResolvers(), calls = [];
  const h = harness({getStoredPairingEpoch:async()=>{calls.push('vault');return 'one'},
    getBinding:()=>{calls.push('health');return health.promise},discover:assert.fail,exchangeOnce:assert.fail});
  await settle();
  assert.equal(h.render().bindingLoading,true);
  assert.equal(h.render().storedPairingEpoch,'one');
  health.resolve(offline);await settle();
  assert.equal(h.render().binding.pairingEpoch,'one');
  assert.equal(h.render().bindingLoading,false);
  assert.deepEqual(calls,['vault','health']);assert.deepEqual(h.cues,[]);
});

test('initial, resumed and delivery refreshes stay silent, explicit offline checks fail once and recover', async () => {
  const h = harness(); await settle();
  h.appState('background'); h.appState('active'); await settle();
  await h.render().refresh(true);
  assert.equal(h.cues.length,0);
  assert.equal(await h.render().settings.onRefreshTarget(),false);
  assert.equal(h.cues.length,1);
  assert.equal(h.render().settings.actionError,'muted');
  let reason;
  await h.render().checkSelection(value => { reason = value; });
  assert.match(reason,/无法连接已配对电脑/);
  assert.equal(h.cues.length,2);
  h.native.getBinding = async () => ready;
  assert.equal(await h.render().refreshByUser(),true);
  h.cues[0]('late');
  assert.equal(h.render().feedbackHint,undefined);
  assert.equal(h.cues.length,2);
});

test('read errors, missing targets and online but unusable targets report once per explicit check', async () => {
  const h = harness(); await settle();
  h.native.getBinding = async () => { throw Error('timeout'); };
  await h.render().refresh(); assert.equal(h.cues.length,0);
  assert.equal(await h.render().refreshByUser(),false);
  h.native.getBinding = async () => ({...ready, applyReady:false});
  assert.equal(await h.render().settings.onRefreshTarget(),false);
  h.native.getBinding = async () => null;
  assert.equal(await h.render().checkSelection(message => assert.match(message,/重新配对/)),false);
  assert.equal(await h.render().refreshByUser(),true);
  assert.equal(h.cues.length,3);
});

test('pending taps coalesce and cancellation or backgrounding suppresses stale responses', async () => {
  const h = harness(); await settle();
  for (const mode of ['local','background','double']) {
    const deferred = Promise.withResolvers();
    h.native.getBinding = () => deferred.promise;
    const check = h.render().checkSelection(mode === 'double' ? assert.ok : assert.fail);
    if (mode === 'local') h.render().cancelSelectionCheck();
    if (mode === 'background') { h.appState('background'); h.appState('active'); }
    if (mode === 'double') await h.render().checkSelection(assert.fail);
    deferred.resolve(offline); await check;
    assert.equal(h.cues.length,mode === 'double' ? 1 : 0);
  }
});

function checkSharedMessage(message, expected) {
  assert.match(message, expected);
  for (const locale of ['zh','en','ja']) {
    const text = translate(locale, message);
    assert.doesNotMatch(text, /Mac|Windows|Wi-Fi/i);
    if (locale !== 'zh') assert.notEqual(text, message);
  }
}

test('automatic pairing points to the computer code, address or LAN without assuming a desktop OS', async () => {
  const candidate = {name:'Office', host:'192.168.1.20', port:48448, deviceId:'office'};
  let reason;
  const reject = () => { throw Object.assign(Error(), {code:reason}); };
  const h = harness({}, {
    receiverWebRequest:async (action, {address}) => {
      if (action === 'binding') return null;
      assert.equal(action, 'inspect');
      if (reason !== 'auto-pairing-closed') reject();
      return {address, deviceId:candidate.deviceId, pin:'a'.repeat(64), autoPairingOpen:true};
    },
    pairDiscoveredReceiver:reject,
  });
  await settle();
  for (const [code, expected] of [
    ['identity-mismatch', /重新查找.*「连接手机」.*地址/],
    ['auto-pairing-closed', /自动配对.*「连接手机」.*六位码/],
    ['offline', /同一局域网.*OpenDesk.*开启接收/],
    ['timeout', /同一局域网.*OpenDesk.*开启接收/],
  ]) {
    reason = code;
    h.render().settings.onStartPairing(candidate);
    await settle();
    checkSharedMessage(h.render().settings.pairing.error, expected);
  }
});

test('panel recovery distinguishes paused phone reception from an unbound draft in settings and voice status', async () => {
  const h = harness(); await settle();
  for (const [reason, expected] of [
    ['receiver-paused', /手机接收已暂停.*恢复手机接收/],
    ['panel-draft-unbound', /未绑定.*测试与缓存 → 恢复面板文稿接收/],
  ]) {
    h.native.getBinding = async () => ({...ready, capabilities:{panelDraftV1:true}, reason,
      receiveReady:reason !== 'receiver-paused', applyReady:false});
    await h.render().refresh();
    const {settings, health} = h.render();
    assert.equal(settings.target.status, 'blocked');
    assert.equal(settings.target.reason, health.problem);
    checkSharedMessage(health.problem, expected);
  }
});

test('pair rejection and explicit discovery failure each cue once, cancelled discovery and post-pair refresh stay silent', async () => {
  const h = harness(); await settle();
  h.native.pair = async () => { throw Object.assign(Error(),{code:'incorrect-code'}); };
  await h.render().settings.onPair({address:ready.address,code:'123456'}); await settle();
  assert.match(h.render().settings.pairing.error,/六位码不匹配/);
  assert.equal(h.cues.length,1);
  h.render().settings.onCancelPairing();
  h.native.discover = async () => { throw Error('timeout'); };
  const cancelled = h.render().discover(); h.render().cancelDiscovery(); await cancelled;
  assert.equal(h.cues.length,1);
  await h.render().discover(); assert.equal(h.cues.length,2);
  h.native.discover = async () => [];
  await h.render().discover(); await settle(); assert.equal(h.cues.length,2);
});

test('successful new pairing without editor focus is quiet, explicit reconnect to the blocked target cues once', async () => {
  const h = harness(); await settle();
  const waiting = {...ready, pairingEpoch:'new', applyReady:false, reason:'focus-required',
    capabilities:{directFocusedInput:true,focusedInputCaptureV1:true}};
  h.native.pair = h.native.getBinding = async () => waiting;
  const submit = () => h.render().settings.onPair({address:ready.address, code:'123456'});
  await submit(); await settle();
  assert.equal(h.cues.length,0);
  await submit(); await settle();
  assert.equal(h.cues.length,1);
  h.native.reuseBinding = async () => offline;
  await h.render().settings.onInspectIdentity(ready.address);
  assert.equal(h.cues.length,2);
});

test('a cancelled pairing and a discovery error arriving after foreground restoration are silent', async () => {
  const h = harness(); await settle();
  const pair = Promise.withResolvers();
  h.native.pair = () => pair.promise;
  h.native.cancelPairing = () => true;
  const pairing = h.render().settings.onPair({address:ready.address, code:'123456'});
  await settle(); assert.equal(h.render().settings.onCancelPairing(),true);
  pair.reject(Error('cancelled')); await pairing;
  const discovery = Promise.withResolvers();
  h.native.discover = () => discovery.promise;
  const search = h.render().discover();
  h.appState('background'); h.appState('active');
  discovery.reject(Error('timeout')); await search;
  assert.equal(h.cues.length,0);
});
