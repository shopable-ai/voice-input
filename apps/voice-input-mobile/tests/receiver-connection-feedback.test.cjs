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
function harness(overrides = {}, webBridge, visible = true) {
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
  let useReceiverConnection, isLocalInputSelected, inputTargetChoice, reconcilePanelChoice;
  try {
    Module._load = function (request, ...args) {
      return Object.hasOwn(mocks,request) ? mocks[request] : load.call(this,request,...args);
    };
    Module._extensions['.ts'] = (mod,file) => mod._compile(ts.transpileModule(readFileSync(file,'utf8'),
      {fileName:file, compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
    delete require.cache[require.resolve('../src/useReceiverConnection.ts')];
    ({useReceiverConnection, isLocalInputSelected, inputTargetChoice, reconcilePanelChoice} = require('../src/useReceiverConnection.ts'));
  } finally {
    Module._load = load;
    if (compile) Module._extensions['.ts'] = compile;
    else delete Module._extensions['.ts'];
  }
  function render() {
    cursor = 0;
    const api = useReceiverConnection(visible, hint => { cues.push(hint); hint('muted'); });
    mounted = true;
    for (const effect of effects.splice(0)) effect();
    return api;
  }
  render();
  return {native, cues, render, isLocalInputSelected, inputTargetChoice, reconcilePanelChoice,
    appState(state) { AppState.currentState = state; change(state); }};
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

const foundMac = {name:'Test Mac',host:'192.168.1.20',port:48448,deviceId:'ba535c66-945e-4b14-9c7c-08a243a06656'};
const newMac = {...ready, address:'192.168.1.20:48448',targetDeviceId:foundMac.deviceId,pairingEpoch:'two'};

test('Android resolves conflicting addresses before filtering an already paired ID', async () => {
  const previous = {...ready,targetDeviceId:'44444444-4444-4444-8444-444444444444'};
  const other = {...foundMac,port:48449};
  const h = harness({getBinding:async()=>previous,listBindings:async()=>[previous],pairDiscovered:assert.fail,
    discover:async()=>[foundMac,{...foundMac,deviceId:previous.targetDeviceId},other]});
  await settle();
  await h.render().discover();
  const {discovery,target} = h.render();
  assert.deepEqual(discovery,{status:'found',candidates:[other],identityConflict:true});
  assert.equal(target.deviceId,previous.targetDeviceId);
});

test('Android only pairs the tapped identity, coalesces taps, and leaves the selected computer unchanged when adding another', async () => {
  const calls = [], pending = Promise.withResolvers();
  const h = harness({getBinding:async()=>ready, discover:async()=>[foundMac], pair:assert.fail, exchangeOnce:assert.fail,
    listBindings:async()=>calls.length ? [ready,newMac] : [ready], checkBinding:async()=>newMac,
    pairDiscovered:(...args)=>{ calls.push(args); return pending.promise; }});
  await settle();
  await h.render().discover(); await settle();
  await h.render().discover(); await settle();
  assert.deepEqual(calls,[]);
  const candidate = h.render().discovery.candidates[0];
  h.render().settings.onStartPairing(candidate);
  h.render().settings.onStartPairing(candidate);
  await settle();
  assert.equal(h.render().settings.pairing.automatic,true);
  assert.equal(h.render().settings.pairing.status,'pairing');
  assert.deepEqual(calls,[[newMac.address,foundMac.deviceId]]);
  pending.resolve(newMac); await settle();
  assert.equal(h.render().settings.pairing,null);
  assert.equal(h.render().target.deviceId,ready.targetDeviceId);
  assert.deepEqual(h.render().settings.targets.map(t=>t.deviceId),[ready.targetDeviceId,foundMac.deviceId]);
  assert.deepEqual(h.cues,[]);
});

test('first automatic direct-input pairing carries only an explicit local choice into its own epoch', async () => {
  const direct = {...newMac,capabilities:{directFocusedInput:true}};
  let active = null;
  const h = harness({getBinding:async()=>active, listBindings:async()=>active?[active]:[],
    pairDiscovered:async()=>active=direct, pair:assert.fail, exchangeOnce:assert.fail});
  await settle();
  const local = h.inputTargetChoice(h.render(),{},false);
  h.render().settings.onStartPairing(foundMac); await settle();
  const paired = h.render();
  assert.equal(h.isLocalInputSelected(paired,local),true);
  assert.equal(h.isLocalInputSelected(paired,{}),false);
  const saved = h.reconcilePanelChoice(paired,local);
  assert.equal(saved.localInputUnpaired,false);
  assert.equal(saved.localInputPairingEpoch,direct.pairingEpoch);
  assert.equal(h.isLocalInputSelected(paired,saved),true);
  assert.equal(h.isLocalInputSelected({...paired,binding:ready},saved),false);
  assert.equal(h.reconcilePanelChoice(paired,{...local,receiverAutoSendEpoch:'prior'}),undefined);
});

test('Android closed scan, legacy announcement and manual address keep the explicit six-digit path', async () => {
  const calls = [];
  const h = harness({getBinding:async()=>null, pairDiscovered:async()=>{calls.push('inspect');return null;},
    pair:async (address,code)=>{calls.push([address,code]);return newMac;}, exchangeOnce:assert.fail});
  await settle();
  for (const source of [undefined, 'discovery', {...foundMac,deviceId:null}]) {
    h.render().settings.onStartPairing(source); await settle();
    assert.equal(h.render().settings.pairing.status,'editing');
    h.render().settings.onCancelPairing();
  }
  assert.deepEqual(calls,[]);
  h.render().settings.onStartPairing(foundMac); await settle();
  const form = h.render().settings.pairing;
  assert.equal(form.status,'editing'); assert.equal(form.code,''); assert.equal(form.address,newMac.address);
  await h.render().settings.onPair({address:form.address,code:'001234'});
  assert.deepEqual(calls,['inspect',[newMac.address,'001234']]);
  assert.deepEqual(h.cues,[]);
});

test('Android pairing errors, mismatched identity and late responses cannot supersede the old target', async () => {
  const pending = Promise.withResolvers();
  let outcome, cancels = 0;
  const h = harness({getBinding:async()=>ready, pair:assert.fail, exchangeOnce:assert.fail,
    cancelPairing:()=>{cancels++;return true;}, pairDiscovered:async()=>{
      if (typeof outcome === 'string') throw Object.assign(Error(),{code:outcome});
      return outcome;
    }});
  await settle();
  for (const [failure, text] of [['auto-pairing-closed',/六位码/],['auto-pairing-busy',/另一项/],
    ['auto-pairing-rate-limited',/过多/],['identity-mismatch',/核验/],[ready,/核验/]]) {
    outcome = failure;
    h.render().settings.onStartPairing(foundMac); await settle();
    const form = h.render().settings.pairing;
    assert.match(form.error,text); assert.equal(form.address,newMac.address);
    assert.equal(form.automatic,failure !== 'auto-pairing-closed');
    assert.equal(h.render().target.deviceId,ready.targetDeviceId);
    h.render().settings.onCancelPairing();
  }
  const before = cancels;
  outcome = pending.promise;
  h.render().settings.onStartPairing(foundMac); await settle();
  assert.equal(h.render().settings.onCancelPairing(),true);
  pending.resolve(newMac); await settle();
  assert.equal(cancels,before+1);
  assert.equal(h.render().settings.pairing,null);
  assert.equal(h.render().target.deviceId,ready.targetDeviceId);
  assert.equal(h.cues.length,5);
});

test('Android reconciles a saved result after cancel without reopening the form or changing A', async () => {
  for (const saved of [newMac, {...newMac,state:'PENDING',pairingEpoch:null,online:false}]) {
    const finish = Promise.withResolvers(), calls = [];
    let rows = [ready];
    const h = harness({getBinding:async()=>ready, listBindings:async()=>rows,
      pairDiscovered:()=>{calls.push('start');return finish.promise;},
      cancelPairing:()=>false, pair:assert.fail, exchangeOnce:assert.fail,
      checkBinding:async (deviceId, epoch)=>{
        assert.equal(deviceId,foundMac.deviceId);
        calls.push(epoch ? 'active' : 'pending');
        rows = [ready,newMac];
        return newMac;
      }});
    await settle();
    h.render().settings.onStartPairing(foundMac); await settle();
    assert.equal(h.render().settings.onCancelPairing(),true);
    assert.equal(h.render().settings.pairing,null);
    rows = [ready,saved];
    finish.resolve(saved); await settle();
    const state = h.render();
    assert.equal(state.target.deviceId,ready.targetDeviceId);
    assert.deepEqual(state.settings.targets.map(row=>row.deviceId),[ready.targetDeviceId,foundMac.deviceId]);
    assert.equal(state.settings.pairing,null);
    assert.equal(state.working,false);
    assert.deepEqual(calls,saved === newMac ? ['start','active'] : ['start','pending','active']);
    assert.deepEqual(h.cues,[]);
  }
});

test('panel recovery distinguishes paused phone reception from an unbound draft in settings and voice status', async () => {
  const h = harness(); await settle();
  for (const [reason, expected] of [
    ['receiver-paused', /手机接收已暂停.*恢复手机接收/],
    ['panel-draft-unbound', /未绑定.*待查.*查询原投递.*不要重发.*连接手机.*恢复接收.*旧版.*托盘菜单.*恢复面板接收.*手机.*刷新状态.*接收设置已变.*重新选择电脑/],
  ]) {
    h.native.getBinding = async () => ({...ready, capabilities:{panelDraftV1:true}, reason,
      receiveReady:reason !== 'receiver-paused', applyReady:false});
    await h.render().refresh();
    const {settings, health} = h.render();
    assert.equal(settings.target.status, 'blocked');
    assert.equal(settings.target.reason, health.problem);
    checkSharedMessage(health.problem, expected);
    if (reason === 'panel-draft-unbound') {
      for (const locale of ['zh','en','ja']) {
        const text = translate(locale, health.problem);
        assert.doesNotMatch(text, /文稿与缓存|测试与缓存|重试|Draft and Buffer|Testing and Buffer|try again|バッファ|再試行/i);
        assert.ok(text.includes(translate(locale,'查询原投递')));
        assert.ok(text.includes(translate(locale,'刷新状态')));
      }
      assert.match(translate('en',health.problem), /Check original delivery.*Do not resend.*Resume receiving.*Connect Phone.*older versions.*Resume panel receiving.*tray menu.*Refresh status.*changed.*select it again/);
      assert.match(translate('ja',health.problem), /元の送信を照会.*再送しない.*スマートフォンを接続.*受信を再開.*旧版.*トレイメニュー.*パネル受信を再開.*状態を更新.*送信先.*選び直し/);
    }
  }
});

test('refresh after unbound panel recovery sends nothing and a changed panel needs a new choice', async () => {
  const h = multi([A],A); await settle();
  const chosen = h.inputTargetChoice(h.render(),{},true);
  h.vault.selected = {...A,target:null,applyReady:false,reason:'panel-draft-unbound'};
  await h.render().settings.onRefreshTarget();
  assert.match(h.render().settings.target.reason,/恢复面板接收/);
  h.vault.selected = {...A,target:C.target};
  await h.render().settings.onRefreshTarget();
  assert.equal(h.render().settings.target.status,'online');
  const changed = h.reconcilePanelChoice(h.render(),chosen);
  assert.equal(changed.receiverAutoSendEpoch,null);
  assert.equal(h.isLocalInputSelected(h.render(),{...chosen,...changed}),true);
  assert.deepEqual(h.exchanges,[]);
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

// Android lists the stored identities without probing them. Only getBinding,
// selectBinding and checkBinding carry live health and an authenticated target.
function computer(id, index) {
  const panel = '12345678-1234-4123-8123-00000000000' + index;
  return {...ready, senderId:'phone', targetDeviceId:id, deviceName:'Office', pin:id.toLowerCase().repeat(64),
    pairingEpoch:id+'1', address:'192.168.1.'+index+':48448',
    capabilities:id === 'B' ? {directFocusedInput:true,focusedInputCaptureV1:true} : {panelDraftV1:true},
    target:id === 'B' ? null : {kind:'opendesk-panel', id:panel, bindingId:panel, label:'Draft '+id}};
}
const A = computer('A',1), B = computer('B',2), C = computer('C',3);
const pendingA = {...A, state:'PENDING', pairingEpoch:null, target:null, online:false,
  receiveReady:false, applyReady:false, reason:'pairing-pending'};
const laneOf = ({senderId,targetDeviceId,pairingEpoch,pin}) => ({senderId,targetDeviceId,pairingEpoch,pin});
const unavailable = (row, reason = 'timeout') => ({...row, online:false, receiveReady:false, applyReady:false, target:null, reason});

function multi(rows = [A,B,C], selected = A, visible = true) {
  const vault = {rows,selected};
  const checks = [], selections = [], exchanges = [];
  function lookup(id, epoch) {
    const row = vault.rows.find(item => item.targetDeviceId === id && item.pairingEpoch === epoch);
    if (!row) throw Error('binding-unavailable');
    return row;
  }
  const h = harness({
    getStoredPairingEpoch:async () => vault.selected?.pairingEpoch ?? (vault.rows.some(row=>!row.pairingEpoch) ? '' : null),
    getBinding:async () => vault.selected,
    listBindings:async () => vault.rows.map(row=>unavailable(row,row.pairingEpoch ? 'unchecked' : 'pairing-pending')),
    checkBinding:async (id,epoch) => { checks.push([id,epoch]); return lookup(id,epoch); },
    selectBinding:async (id,epoch) => { selections.push([id,epoch]); return vault.selected = lookup(id,epoch); },
    exchangeOnce:async request => { exchanges.push(request); },
  },undefined,visible);
  return {...h,vault,checks,selections,exchanges};
}

test('three same-name computers retain their own health, address and destination through pairing, manual switches and cold start', async () => {
  const h = multi([],null); await settle();
  const pairs = [];
  h.native.pair = async (address,code) => {
    pairs.push([address,code]);
    const row = [A,B,C].find(item=>item.address === address);
    h.vault.rows.push(row);
    h.vault.selected ??= row;
    return row;
  };
  for (const row of [A,B,C]) {
    await h.render().settings.onPair({address:row.address,code:'001234'}); await settle();
    assert.deepEqual(h.render().binding,laneOf(A));
  }
  assert.deepEqual(pairs,[A,B,C].map(row=>[row.address,'001234']));
  assert.deepEqual(h.selections,[]);
  assert.deepEqual(h.render().settings.targets.map(t=>[t.name,t.address]),[A,B,C].map(row=>[row.deviceName,row.address]));
  for (const row of [C,B,A,C]) {
    const choice = await h.render().selectComputer(laneOf(row));
    assert.deepEqual(choice.binding,laneOf(row));
    assert.equal(choice.health.directFocusedInput,row === B);
    assert.deepEqual(h.render().health.target,row.target ?? undefined);
    assert.equal(h.render().storedPairingEpoch,row.pairingEpoch);
    assert.deepEqual(h.render().settings.targets.map(t=>t.status),['online','online','online']);
  }
  assert.deepEqual(h.selections,[['C','C1'],['B','B1'],['A','A1'],['C','C1']]);
  const moved = {...C,address:'192.168.1.33:49999'};
  h.vault.rows = [A,B,moved]; h.vault.selected = moved;
  await h.render().refresh(true); await settle();
  assert.deepEqual(h.render().settings.targets.map(t=>t.address),[A.address,B.address,moved.address]);
  assert.deepEqual(h.render().binding,laneOf(C));
  const cold = multi(h.vault.rows,h.vault.selected,false); await settle();
  assert.deepEqual(cold.render().binding,laneOf(C));
  assert.equal(cold.render().target.address,moved.address);
  assert.deepEqual(cold.render().computers.map(c=>c.binding),[A,B,C].map(laneOf));
  assert.deepEqual([...cold.checks,...cold.selections,...cold.exchanges,...h.exchanges,...h.cues],[]);
});

test('an unresolved re-pair stays separate from the active computer and can only be checked with a null epoch', async () => {
  const h = multi([A,pendingA,B],A,false); await settle();
  assert.deepEqual(h.checks,[]);
  assert.deepEqual(h.render().computers.map(c=>c.binding),[laneOf(A),null,laneOf(B)]);
  const pending = h.render().settings.targets[1];
  assert.deepEqual([pending.deviceId,pending.epoch,pending.status],['A','','pending']);
  h.render().settings.onStartPairing('edit',pending);
  assert.equal(h.render().settings.pairing.address,pendingA.address);
  h.render().settings.onCancelPairing();
  const invalid = {...laneOf(A),pairingEpoch:''};
  assert.equal(await h.render().authenticate(invalid),undefined);
  assert.equal(await h.render().selectComputer(invalid),undefined);
  assert.deepEqual([...h.selections,...h.checks],[]);
  await h.render().refreshByUser();
  assert.deepEqual(h.checks,[['A',null]]);
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.equal(h.render().settings.targets[1].status,'pending');
  assert.deepEqual(h.exchanges,[]);
});

test('a resolved re-pair invalidates the old epoch, its delayed authentication and its selection without choosing a neighbor', async () => {
  const h = multi([A,pendingA,B],A,false); await settle();
  const before = h.render(), late = Promise.withResolvers();
  const next = {...A,pairingEpoch:'A2',pin:'d'.repeat(64)};
  h.native.checkBinding = async (id,epoch) => {
    h.checks.push([id,epoch]);
    if (epoch !== null) return late.promise;
    h.vault.rows = [B,next]; h.vault.selected = null;
    return next;
  };
  const check = before.authenticate(laneOf(A));
  assert.equal(await h.render().refreshByUser(),false);
  assert.deepEqual(h.checks,[['A','A1'],['A',null]]);
  late.resolve(A);
  assert.equal(await check,undefined);
  assert.equal(h.render().binding,null);
  assert.equal(h.render().storedPairingEpoch,null);
  assert.deepEqual(h.render().computers.map(c=>c.binding),[laneOf(B),laneOf(next)]);
  assert.equal(await before.selectComputer(laneOf(A)),undefined);
  assert.deepEqual(h.selections,[]);
  assert.deepEqual((await h.render().selectComputer(laneOf(next))).binding,laneOf(next));
  assert.deepEqual(h.exchanges,[]);
});

test('forgetting only the pending row preserves the active epoch, forgetting the selected row clears it even on a cold start', async () => {
  const h = multi([A,pendingA,B,C]); await settle();
  const removals = [];
  h.native.revokeBinding = async (id,epoch) => {
    removals.push([id,epoch]);
    h.vault.rows = h.vault.rows.filter(row=>row.targetDeviceId !== id || (row.pairingEpoch ?? '') !== epoch);
    if (h.vault.selected?.pairingEpoch === epoch) h.vault.selected = null;
    return {remoteRevoked:!!epoch};
  };
  await h.render().settings.onRevoke('A',''); await settle();
  assert.match(h.render().settings.actionError,/原电脑撤销/);
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.deepEqual(h.render().computers.map(c=>c.binding),[A,B,C].map(laneOf));
  await h.render().settings.onRevoke('B','B1'); await settle();
  assert.deepEqual(h.render().binding,laneOf(A));
  await h.render().settings.onRevoke('A','A1'); await settle();
  assert.equal(h.render().binding,null);
  assert.deepEqual(removals,[['A',''],['B','B1'],['A','A1']]);
  const cold = multi(h.vault.rows,h.vault.selected,false); await settle();
  assert.equal(cold.render().target,null);
  assert.deepEqual(cold.render().computers.map(c=>c.binding),[laneOf(C)]);
  assert.deepEqual([...h.selections,...cold.selections,...h.exchanges,...cold.exchanges],[]);
  assert.deepEqual((await cold.render().selectComputer(laneOf(C))).binding,laneOf(C));
});

test('frozen A authenticates independently before, during and after a manual switch to B', async () => {
  const h = multi([A,B,C],A,false); await settle();
  const frozen = h.render(), lane = frozen.binding;
  const choosing = Promise.withResolvers(), checking = Promise.withResolvers();
  const check = h.native.checkBinding, select = h.native.selectBinding;
  h.native.checkBinding = async (...args) => { const row = await check(...args); await checking.promise; return row; };
  h.native.selectBinding = async (...args) => { await choosing.promise; return select(...args); };
  const original = frozen.authenticate(lane);
  const switching = h.render().selectComputer(laneOf(B));
  await settle();
  assert.equal(h.render().working,true);
  assert.equal(await h.render().selectComputer(laneOf(C)),undefined);
  choosing.resolve(); await switching;
  checking.resolve();
  assert.deepEqual((await original).target,A.target);
  assert.deepEqual((await frozen.authenticate(lane)).target,A.target);
  const toC = Promise.withResolvers();
  h.native.selectBinding = async (...args) => { await toC.promise; return select(...args); };
  const pending = h.render().selectComputer(laneOf(C));
  assert.deepEqual((await frozen.authenticate(lane)).target,A.target);
  toC.resolve(); await pending;
  assert.deepEqual(h.render().binding,laneOf(C));
  assert.deepEqual(h.render().health.target,C.target);
  assert.deepEqual(h.checks,[['A','A1'],['A','A1'],['A','A1']]);
  assert.deepEqual(h.selections,[['B','B1'],['C','C1']]);
  assert.deepEqual([...h.cues,...h.exchanges],[]);
});

test('same host retains the old pairing, isolates new ports and blocks a changed identity before delivery', async () => {
  const neighbor = {...B, address:'192.168.1.1:48449'};
  const h = multi([A], A, false); await settle();
  const legacy = {name:A.deviceName,host:'192.168.1.1',port:48448};
  const next = {...legacy,port:48449,deviceId:B.targetDeviceId};
  h.native.discover = async () => [{...legacy,deviceId:'conflict'},legacy,next,{...next,host:'192.168.1.7'}];
  await h.render().discover();
  assert.deepEqual(h.render().discovery,{status:'found',identityConflict:true,candidates:[next]});
  assert.deepEqual(h.vault.rows,[A]);
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.deepEqual(h.selections,[]);
  h.vault.rows = [A,neighbor]; await h.render().refresh(true); await settle();
  assert.deepEqual((await h.render().selectComputer(laneOf(neighbor))).binding,laneOf(neighbor));
  h.native.checkBinding = async () => ({...A,address:neighbor.address});
  assert.equal(await h.render().authenticate(laneOf(neighbor)),undefined);
  assert.deepEqual(h.render().binding,laneOf(neighbor));
  assert.deepEqual(h.exchanges,[]);
});

test('the full lane must match for selection, health and delayed identity checks, even at the same address', async () => {
  const h = multi([A,B,C],A,false); await settle();
  const lane = laneOf(A);
  for (const field of ['senderId','targetDeviceId','pin','pairingEpoch']) {
    const mismatch = {...lane,[field]:'other'};
    assert.equal(await h.render().authenticate(mismatch),undefined);
    assert.equal(await h.render().selectComputer(mismatch),undefined);
    h.native.checkBinding = async () => ({...A,...mismatch});
    assert.equal(await h.render().authenticate(lane),undefined);
    assert.deepEqual(h.render().binding,lane);
  }
  assert.deepEqual([...h.selections,...h.checks,...h.cues],[]);
  const replaced = {...A,pin:'e'.repeat(64)};
  h.vault.rows = [replaced,B,C]; h.vault.selected = replaced;
  let problem;
  assert.equal(await h.render().checkSelection(value=>{ problem=value; }),false);
  assert.match(problem,/重新配对/);
  assert.equal(h.cues.length,1);
  assert.deepEqual(h.exchanges,[]);
});

test('a late online result cannot overwrite a newer offline check for the same pairing or affect another computer', async () => {
  const h = multi([A,B,C],A,false); await settle();
  const first = Promise.withResolvers();
  h.native.checkBinding = () => first.promise;
  const late = h.render().authenticate(laneOf(A));
  h.native.checkBinding = async id => id === 'A' ? unavailable(A) : B;
  assert.equal((await h.render().authenticate(laneOf(B))).targetDeviceId,'B');
  assert.equal((await h.render().authenticate(laneOf(A))).online,false);
  first.resolve(A);
  assert.equal(await late,undefined);
  assert.equal(h.render().target.status,'offline');
  assert.equal(h.render().health.target,undefined);
  assert.equal(h.render().computers[1].target.status,'online');
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.deepEqual([...h.cues,...h.exchanges],[]);
});

test('remote revocation during a switch blocks delayed successes while preserving a pending re-pair and other computers', async () => {
  const h = multi([A,pendingA,B,C],A,false); await settle();
  const late = Promise.withResolvers();
  h.native.checkBinding = () => late.promise;
  const checking = h.render().authenticate(laneOf(A));
  await h.render().selectComputer(laneOf(B));
  late.resolve(unavailable(A,'authorization-revoked'));
  assert.equal(await checking,undefined);
  assert.deepEqual(h.render().binding,laneOf(B));
  assert.deepEqual(h.render().settings.targets.map(t=>t.epoch),['','B1','C1']);
  const stale = Promise.withResolvers();
  h.native.checkBinding = () => stale.promise;
  const old = h.render().authenticate(laneOf(B));
  h.native.checkBinding = async () => unavailable(B,'authorization-revoked');
  assert.equal(await h.render().authenticate(laneOf(B)),undefined);
  stale.resolve(B);
  assert.equal(await old,undefined);
  assert.equal(h.render().target,null);
  assert.equal(h.render().storedPairingEpoch,'');
  assert.deepEqual(h.render().settings.targets.map(t=>t.epoch),['','C1']);
  assert.deepEqual([...h.cues,...h.exchanges],[]);
});

test('offline panel intent and explicit Local Draft survive cold start and recover only on the original authenticated panel', async () => {
  const h = multi([A,B,C],A,false); await settle();
  const chosen = h.inputTargetChoice(h.render(),{},true);
  const local = h.inputTargetChoice(h.render(),chosen,false);
  const cold = multi([unavailable(A),B,C],unavailable(A),false); await settle();
  assert.equal(cold.isLocalInputSelected(cold.render(),local),true);
  const waiting = cold.inputTargetChoice(cold.render(),local,true);
  assert.deepEqual(waiting.panelSelection,{key:chosen.panelSelection.key,pending:true});
  assert.equal(cold.reconcilePanelChoice(cold.render(),waiting),undefined);
  cold.vault.selected = A; cold.vault.rows = [A,B,C];
  cold.appState('background'); cold.appState('active'); await settle();
  assert.deepEqual({...waiting,...cold.reconcilePanelChoice(cold.render(),waiting)},chosen);
  assert.equal(cold.isLocalInputSelected(cold.render(),local),true);
  cold.vault.selected = {...A,target:C.target};
  await cold.render().refresh(true);
  const changed = cold.reconcilePanelChoice(cold.render(),waiting);
  assert.equal(changed.receiverAutoSendEpoch,null);
  assert.equal(changed.panelSelection,undefined);
  assert.deepEqual([...cold.checks,...cold.cues,...cold.exchanges],[]);
});

test('a manual switch remembers the selected input mode offline and never lends it to a replacement', async () => {
  const h = multi([A,B,C],A,false); await settle();
  await h.render().selectComputer(laneOf(B));
  const lost = {...unavailable(B),capabilities:undefined};
  h.vault.selected = lost; h.vault.rows = [A,lost,C];
  await h.render().refresh();
  assert.equal(h.render().health.status,'offline');
  assert.equal(h.render().health.directFocusedInput,true);
  assert.equal(h.render().health.applyReady,false);
  const replacement = {...lost,pairingEpoch:'B2'};
  h.vault.selected = replacement; h.vault.rows = [A,replacement,C];
  await h.render().refresh();
  assert.equal(h.render().health.directFocusedInput,false);
  assert.equal(h.render().health.target,undefined);
  assert.deepEqual([...h.cues,...h.exchanges],[]);
});

test('a settings refresh probes other computers without superseding the frozen original pairing check', async () => {
  const h = multi([A,B,C],B); await settle();
  const pending = Promise.withResolvers();
  h.checks.length = 0;
  h.native.checkBinding = async (id,epoch) => {
    h.checks.push([id,epoch]);
    return id === 'A' ? pending.promise : C;
  };
  const original = h.render().authenticate(laneOf(A));
  assert.equal(await h.render().settings.onRefreshTarget(),true);
  pending.resolve(A); await settle();
  assert.deepEqual(h.checks,[['A','A1'],['C','C1']]);
  assert.deepEqual((await original).target,A.target);
  assert.deepEqual(h.render().binding,laneOf(B));
  assert.deepEqual(h.render().settings.targets.map(t=>t.status),['online','online','online']);
  assert.deepEqual([...h.cues,...h.exchanges],[]);
});

test('a local revocation takes effect before a delayed vault reread and a failed reload never restores the record', async () => {
  const h = multi([A,B,C],A,false); await settle();
  const before = h.render(), delayed = Promise.withResolvers();
  const read = h.native.getBinding;
  h.native.revokeBinding = async () => { h.vault.rows = [A,C]; return {remoteRevoked:true}; };
  h.native.getBinding = () => delayed.promise;
  await before.settings.onRevoke('B','B1');
  assert.equal(await before.authenticate(laneOf(B)),undefined);
  assert.deepEqual(h.render().computers.map(c=>c.binding),[laneOf(A),laneOf(C)]);
  delayed.reject(Error('vault-unavailable')); await settle();
  assert.equal(h.render().settings.bindingReadFailed,true);
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.equal(await before.selectComputer(laneOf(B)),undefined);
  h.native.getBinding = read;
  await h.render().refresh();
  assert.equal(h.render().settings.bindingReadFailed,false);
  assert.deepEqual(h.render().computers.map(c=>c.binding),[laneOf(A),laneOf(C)]);
  assert.deepEqual([...h.selections,...h.checks,...h.cues,...h.exchanges],[]);
});

test('PC05 scan refreshes the paired row even without a selected lane and waits for its proof', async () => {
  for (const selected of [null, A, B]) {
    const h = multi([A,unavailable(B)],selected); await settle();
    const move = {...B,address:'192.168.1.88:48449'};
    const proof = Promise.withResolvers();
    h.native.discover = async () => [B,move,move].map(row=>({name:'Office',deviceId:'B',
      host:row.address.split(':')[0],port:Number(row.address.split(':')[1])}));
    h.native.pair = h.native.pairDiscovered = assert.fail;
    h.native.checkBinding = async (id,epoch) => {
      assert.equal(epoch,id+'1');
      if (id === 'A') return A;
      await proof.promise;
      h.vault.rows = [A,move];
      if (selected === B) h.vault.selected = move;
      return move;
    };
    const scan = h.render().discover(); await settle();
    assert.equal(h.render().discovery.status,'searching');
    proof.resolve(); await scan;
    for (let i=0;i<2;i++) {
      const api = h.render();
      assert.equal(api.discovery.refreshed,1);
      assert.deepEqual(api.discovery.candidates,[]);
      assert.deepEqual(api.settings.targets.map(t=>t.address),[A.address,move.address]);
      assert.equal(api.settings.targets[1].status,'online');
      assert.deepEqual(api.binding,selected && laneOf(selected));
      await api.discover();
    }
    const cold = multi(h.vault.rows,h.vault.selected); await settle();
    assert.equal(cold.render().settings.targets[1].address,move.address);
    assert.deepEqual(cold.render().binding,selected && laneOf(selected));
    assert.deepEqual([...h.exchanges,...h.selections,...h.cues],[]);
  }
});

test('PC05 editing an unselected computer authenticates only its original lane and never pairs a different machine', async () => {
  const h = multi([A,B],A); await settle();
  const move = {...B,address:'192.168.1.88:48449'};
  h.native.reuseBinding = h.native.pair = h.native.pairDiscovered = assert.fail;
  const attempts = [];
  h.native.reuseKnownBinding = async (address,id,epoch) => {
    attempts.push([address,id,epoch]);
    if (address !== move.address) throw Object.assign(Error(),{code:'identity-mismatch'});
    h.vault.rows=[A,move]; return move;
  };
  const settings = h.render().settings;
  settings.onStartPairing('edit',settings.targets[1]);
  await h.render().settings.onInspectIdentity(A.address); await settle();
  assert.equal(h.render().settings.pairing.status,'error');
  assert.equal(h.render().settings.targets[1].address,B.address);
  await h.render().settings.onInspectIdentity(move.address); await settle();
  assert.deepEqual(attempts,[[A.address,'B','B1'],[move.address,'B','B1']]);
  assert.equal(h.render().settings.pairing,null);
  assert.deepEqual(h.render().settings.targets.map(t=>t.address),[A.address,move.address]);
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.deepEqual([...h.exchanges,...h.selections],[]);
});

test('Cloud skin upgrade reopens synthetic metadata only in its own application sandbox without resetting an offline selection', async () => {
  // The map models Android storage isolation. The JVM suite separately
  // exercises ReceiverVaultState.parse and the actual native selection.
  const daily='release', qa='cloudseaqa';
  const storage=new Map([[daily,{rows:[A],selected:A}]]);
  const launch=async key=>{
    const {rows,selected}=structuredClone(storage.get(key)??{rows:[],selected:null});
    const h=multi(rows,selected,false);await settle();
    assert.deepEqual(h.exchanges,[]);assert.deepEqual(h.selections,[]);
    return h;
  };
  const first=await launch(qa);
  assert.equal(first.render().computers.length,0);
  assert.deepEqual((await launch(daily)).render().binding,laneOf(A));
  storage.set(qa,{rows:[A,B],selected:B});
  for(const version of [21,22,23]){
    const resumed=await launch(qa);
    assert.equal(resumed.render().computers.length,2,String(version));
    assert.deepEqual(resumed.render().binding,laneOf(B));
    const unreachable=unavailable(B);
    storage.set(qa,{rows:[A,unreachable],selected:unreachable});
  }
  storage.set(qa,{rows:[A,B],selected:B});
  const restored=await launch(qa);
  assert.deepEqual(restored.render().binding,laneOf(B));
  assert.deepEqual((await launch(daily)).render().binding,laneOf(A));
});

test('PC07–09 recovery is explicit, bound to the edited computer and never auto-selects or saves the code',async()=>{
  const h=multi([A,unavailable(B)],A,false);await settle();
  const calls=[];
  h.native.pairForDevice=async (address,id,code)=>{
    calls.push(id);
    assert.equal(id,B.targetDeviceId);
    assert.equal(code.length,6);
    throw Object.assign(Error('unavailable'),{code:'code-unavailable'});
  };
  h.native.pair=assert.fail;
  h.native.reuseKnownBinding=async()=>{throw Object.assign(Error('offline'),{code:'offline'})};
  const entry=()=>h.render().settings;
  const original=structuredClone(h.vault.rows);
  entry().onStartPairing('edit',entry().targets[1]);
  await entry().onInspectIdentity(B.address);
  assert.equal(entry().pairing.status,'error');
  await entry().onPair({address:B.address,code:'000123'});
  assert.equal(calls.length,0);
  entry().onCodeChange('000123');
  assert.equal(entry().pairing.retryDeviceId,B.targetDeviceId);
  await entry().onPair({address:B.address,code:entry().pairing.code});await settle();
  assert.deepEqual(calls,[B.targetDeviceId]);
  assert.equal(entry().pairing.code,'');
  assert.match(entry().pairing.error,/已失效/);
  entry().onCodeChange('000555');
  entry().onAddressChange(A.address);
  assert.equal(entry().pairing.code,'');
  assert.ok(entry().onCancelPairing());
  assert.equal(entry().pairing,null);
  assert.deepEqual(h.vault.rows,original);
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.deepEqual([...h.exchanges,...h.selections],[]);
});

test('RP04a Edit B leaves A selected and reports reuse only for B’s verified original epoch',async()=>{
  const blocked={...B,online:true,receiveReady:false,applyReady:false,reason:'receiver-paused'};
  const h=multi([A,blocked],A);
  await settle();
  const entry=()=>h.render().settings;
  const original=structuredClone(h.vault.rows);
  const calls=[];
  h.native.pair=assert.fail;
  h.native.reuseKnownBinding=assert.fail;
  h.native.pairForDevice=async (address,id,code)=>{
    assert.equal(id,B.targetDeviceId);
    assert.equal(code.length,6);
    calls.push(id);
    return blocked;
  };
  function editB() {
    const row=entry().targets.find(t=>t.deviceId===B.targetDeviceId);
    assert.equal(row.status,'blocked');
    entry().onStartPairing('edit',row);
    assert.equal(entry().reusedPairingEpoch,undefined);
    assert.equal(entry().pairing.retryDeviceId,undefined);
    assert.equal(entry().pairing.code,'');
  }
  editB();
  entry().onCodeChange('001234');
  assert.equal(entry().pairing.retryDeviceId,B.targetDeviceId);
  assert.ok(entry().onCancelPairing());
  assert.deepEqual(calls,[]);
  editB();
  entry().onCodeChange('000222');
  await entry().onPair({address:B.address,code:'000222'});
  await settle();
  assert.equal(entry().pairing,null);
  assert.equal(entry().pairedDeviceId,B.targetDeviceId);
  assert.equal(entry().reusedPairingEpoch,B.pairingEpoch);
  assert.deepEqual(calls,[B.targetDeviceId]);
  assert.deepEqual(h.vault.rows,original);
  await entry().onRefreshTarget();
  await settle();
  assert.equal(entry().reusedPairingEpoch,undefined);
  // A confirmed new epoch must not inherit a previous reuse receipt.
  editB();
  const next={...B,pairingEpoch:'B2'};
  h.native.pairForDevice=async()=>{ h.vault.rows[1]=next; return next; };
  entry().onCodeChange('000234');
  await entry().onPair({address:B.address,code:'000234'});
  await settle();
  assert.equal(entry().pairedDeviceId,B.targetDeviceId);
  assert.equal(entry().reusedPairingEpoch,undefined);
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.deepEqual([...h.selections,...h.exchanges],[]);
});

test('RP04a scoped edit rejects another identity and ignores late completion after cancellation',async()=>{
  const h=multi([A,B],A);
  await settle();
  const entry=()=>h.render().settings;
  const edit=()=>entry().onStartPairing('edit',entry().targets[1]);
  h.native.pair=assert.fail;
  const initial=structuredClone(h.vault.rows);
  h.native.pairForDevice=async()=>C;
  edit();
  entry().onAddressChange(C.address);
  entry().onCodeChange('001234');
  await entry().onPair({address:C.address,code:'001234'}); await settle();
  assert.equal(entry().pairing.status,'error');
  assert.equal(entry().pairing.code,'');
  assert.equal(entry().reusedPairingEpoch,undefined);
  assert.ok(entry().onCancelPairing());
  edit();
  const gate=Promise.withResolvers();
  let calls=0;
  h.native.pairForDevice=()=>{calls++;return gate.promise};
  h.native.cancelPairing=()=>true;
  entry().onCodeChange('000234');
  const pending=entry().onPair({address:B.address,code:'000234'});
  await settle();
  assert.equal(entry().pairing.status,'pairing');
  assert.equal(entry().pairing.code,'');
  entry().onAddressChange(A.address);
  entry().onCodeChange('000235');
  assert.equal(entry().pairing.address,B.address);
  assert.equal(entry().pairing.code,'');
  assert.equal(entry().pairing.status,'pairing');
  await entry().onPair({address:B.address,code:'000235'});
  assert.equal(calls,1);
  assert.ok(entry().onCancelPairing());
  gate.resolve(B);await pending;await settle();
  assert.equal(entry().pairing,null);
  assert.equal(entry().pairedDeviceId,undefined);
  assert.equal(entry().reusedPairingEpoch,undefined);
  assert.deepEqual(h.vault.rows,initial);
  assert.deepEqual(h.render().binding,laneOf(A));
  assert.deepEqual([...h.exchanges,...h.selections],[]);
});

test('RP04a an active renewal carries explicit phone selection only into that edited lane',async()=>{
  const h=multi([A,B],B);
  await settle();
  const before=h.render();
  const phone=h.inputTargetChoice(before,{},false);
  const next={...B,pairingEpoch:'renewed'};
  h.native.pairForDevice=async()=>{ h.vault.rows[1]=next;h.vault.selected=next;return next; };
  before.settings.onStartPairing('edit',before.settings.targets[1]);
  h.render().settings.onCodeChange('000222');
  await h.render().settings.onPair({address:B.address,code:'000222'});
  await settle();
  const after=h.render();
  assert.equal(after.renewedFromEpoch,B.pairingEpoch);
  assert.equal(h.isLocalInputSelected(after,phone),true);
  const saved=h.reconcilePanelChoice(after,phone);
  assert.equal(saved.localInputPairingEpoch,next.pairingEpoch);
  assert.equal(saved.receiverAutoSendEpoch,null);
  assert.equal(h.reconcilePanelChoice(after,{...phone,localInputPairingEpoch:'other'}),undefined);
  assert.equal(h.reconcilePanelChoice(after,{...phone,receiverAutoSendEpoch:'other'}),undefined);
  await after.selectComputer(laneOf(A));
  assert.equal(h.render().renewedFromEpoch,undefined);
  assert.deepEqual(h.exchanges,[]);
});

// RP04b: open the real row, rather than priming a recovery state by hand.
// Keep the component's refs across renders. The bridge below is synthetic.
function editPanel(h, width) {
  const refs=[];
  let index;
  const mocks={'react/jsx-runtime':require('react/jsx-runtime'),
    react:{useState:v=>[v,()=>{}],useRef:current=>refs[index++]??={current},useEffect(){}},
    'react-native':{Platform:{OS:'android'},StyleSheet:{create:v=>v},Keyboard:{dismiss(){}},
      useWindowDimensions:()=>({width,fontScale:1}),TextInput:'TextInput',Pressable:'Pressable',View:'View',Text:'Text',Image:'Image'}};
  function load(file) {
    const source=readFileSync(require.resolve('../src/'+file),'utf8');
    const js=ts.transpileModule(source,{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,
      jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
    const out={};
    new Function('exports','require',js)(out,n=>mocks[n]??{});
    return out;
  }
  mocks['./receiverDiscovery']=load('receiverDiscovery.ts');
  const {ComputerSettings}=load('ComputerSettings.tsx');
  function walk(n) {
    if(Array.isArray(n)) return n.flatMap(walk);
    if(!n?.props) return [];
    if(typeof n.type==='function') return walk(n.type(n.props));
    if(n.props.style?.display==='none') return [];
    return [n.props,...walk(n.props.children)];
  }
  return label=>{
    index=0;
    const tree=walk(ComputerSettings({t:key=>key,native:h.render().settings,findButton:{current:null}}));
    return tree.find(p=>p.accessibilityLabel===label);
  };
}

for(const [width,state] of [[320,'online'],[375,'offline'],[390,'blocked'],[393,'reauthorize']]) {
  test('RP04b pencil immediately exposes the optional numeric field · '+state+' '+width,async()=>{
    const row=state==='offline'?unavailable(B):state==='reauthorize'?unavailable(B,'authorization-revoked'):state==='blocked'?{...B,receiveReady:false,applyReady:false,reason:'receiver-paused'}:B;
    const h=multi([row],row);
    await settle();
    const original=structuredClone(h.vault.rows);
    const actions=[];
    h.native.pair=assert.fail;
    h.native.pairForDevice=async(address,id,code)=>{
      assert.equal(id,row.targetDeviceId);
      assert.equal(address,row.address);
      assert.equal(code.length,6);
      actions.push('scoped');
      throw Object.assign(Error('expired'),{code:'code-unavailable'});
    };
    h.native.reuseKnownBinding=async(address,id,epoch)=>{
      assert.equal(id,row.targetDeviceId);
      assert.equal(epoch,row.pairingEpoch);
      actions.push('check');
      if(!row.online) throw Error('offline');
      return row;
    };
    const ui=editPanel(h,width);
    assert.equal(h.render().settings.targets[0].status,state);
    ui('编辑电脑').onPress();
    const code=()=>ui('配对码');
    assert.ok(code(),'Missing code field on first edit render');
    assert.ok(code().editable);
    assert.equal(code().inputMode,'numeric');
    assert.equal(code().value,'');
    assert.equal(code().autoFocus,false);
    assert.equal(code().autoComplete,'off');
    assert.equal(ui('用新码配对'),undefined);
    assert.equal(ui('检查连接').disabled,false);
    assert.deepEqual(actions,[]);
    code().onChangeText('0');
    assert.equal(code().value.length,1,'first character survives');
    assert.ok(ui('配对').disabled);
    code().onChangeText('00123');
    assert.ok(ui('配对').disabled);
    code().onChangeText('001234');
    assert.ok(!ui('配对').disabled);
    code().onChangeText('');
    assert.ok(!ui('检查连接').disabled);
    code().onChangeText('001234');
    ui('地址').onChangeText(A.address);
    assert.equal(code().value,'');
    assert.ok(!ui('检查连接').disabled);
    ui('取消').onPress();
    assert.deepEqual(actions,[]);
    ui('编辑电脑').onPress();
    assert.equal(code().value,'');
    ui('检查连接').onPress();await settle();
    assert.deepEqual(actions,['check']);
    if(!row.online) assert.ok(code().editable);
    else {assert.equal(code(),undefined);ui('编辑电脑').onPress();}
    code().onChangeText('000234');
    ui('配对').onPress();await settle();
    assert.deepEqual(actions,['check','scoped']);
    assert.equal(code().value,'');
    assert.ok(code().editable);
    assert.match(h.render().settings.pairing.error,/已失效/);
    assert.ok(!ui('检查连接').disabled);
    code().onChangeText('000235');
    assert.equal(ui('配对').disabled,false);
    ui('取消').onPress();
    assert.deepEqual(h.vault.rows,original);
    assert.deepEqual([...h.exchanges,...h.selections],[]);
  });
}


test('RP04b pending, unsupported and unreadable records never enable an unscoped re-pair',async()=>{
  for(const row of [pendingA,B]) {
    const h=multi([row],row===B?B:null,false);
    await settle();
    h.native.pair=assert.fail;
    h.native.reuseKnownBinding=assert.fail;
    if(row===pendingA) h.native.pairForDevice=assert.fail;
    const ui=editPanel(h,375);
    ui('编辑电脑').onPress();
    assert.equal(ui('配对码'),undefined);
    const entry=()=>h.render().settings;
    entry().onCodeChange('001234');
    assert.equal(entry().pairing.code,'');
    assert.equal(entry().pairing.retryDeviceId,undefined);
    ui('取消').onPress();
    assert.deepEqual([...h.exchanges,...h.selections],[]);
    if(row===B) {
      h.native.pairForDevice=assert.fail;
      h.native.getBinding=async()=>{throw Error('unavailable')};
      await h.render().refresh();
      assert.equal(entry().bindingReadFailed,true);
      entry().onStartPairing('edit',entry().target||{deviceId:B.targetDeviceId,epoch:B.pairingEpoch,address:B.address,status:'offline'});
      entry().onCodeChange('001234');
      assert.equal(entry().pairing.code,'');
      assert.equal(entry().pairing.retryDeviceId,undefined);
    }
  }
});

test('RP04b an old six-digit submit must not act after cancellation or an epoch change',async()=>{
  for (const cancel of [true,false]) {
    const h=multi([B],B);
    await settle();
    let attempts=0;
    h.native.pairForDevice=h.native.pair=async()=>{attempts++;return B};
    const entry=()=>h.render().settings;
    entry().onStartPairing('edit',entry().target);
    entry().onCodeChange('000123');
    const stale=entry().onPair;
    if(cancel) assert.equal(entry().onCancelPairing(),true);
    else {
      const next={...B,pairingEpoch:'updated'};
      h.vault.rows=[next];h.vault.selected=next;
      await h.render().refresh();await settle();
    }
    await stale({address:B.address,code:'000123'});await settle();
    assert.equal(attempts,0);
    assert.deepEqual([...h.exchanges,...h.selections],[]);
  }
});
