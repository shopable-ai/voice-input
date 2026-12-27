'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const ts = require('typescript');

// Exercise the settings handlers without a device, microphone, saved data or network.
function source(fileName) {
  const code = readFileSync(join(__dirname, '../src', fileName), 'utf8');
  return new Function('exports', 'require', 'process', ts.transpileModule(code, {fileName,
    compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX},
  }).outputText);
}
const routes = source('asrRoute.ts'), settings = source('VoiceSettings.tsx');
const first = 'wss://one.example.test/asr', second = 'wss://two.example.test/asr';
function setup(initial, presets = {}, privateOrigin, directBridge = null) {
  const env = {EXPO_PUBLIC_VOICE_ASR_GATEWAYS: JSON.stringify(presets)};
  if (privateOrigin) env.EXPO_PUBLIC_VOICE_IAT_ORIGIN = privateOrigin;
  const api = {}, ui = {}, state = [], writes = [];
  let index, nodes, form, saved = {...initial};
  routes(api, assert.fail, {env});
  const modules = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {useCallback: fn => fn, useEffect() {}, useRef: current => ({current}), useState(value) {
      const i = index++;
      if (!(i in state)) state[i] = value;
      return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    }},
    'react-native': {Platform: {OS: 'android'}, StyleSheet: {create: styles => styles},
      View:'View', Pressable:'Pressable', Text:'Text', TextInput:'TextInput', Switch:'Switch', Image:'Image'},
    './xfyunNative': {xfyunNative:directBridge}, './XfyunDirectSettings': {XfyunDirectSettings:'XfyunDirectSettings'},
    './asrRoute': api, './asr': {resolveAsrRoute: api.asrRoute}, './i18n': require('../src/i18n'),
    './asrDiscovery': {discoverAsrServices: assert.fail, checkLanIat: async () => '04'}, './voiceRuntime': {isBrowser:false},
  };
  settings(ui, key => modules[key] || {}, {env});
  const props = {section:'voice', locale:'zh', canSave:true, microphoneRequest:'idle',
    saveSettings(patch) { writes.push(patch); Object.assign(saved, patch); return true; }};
  function render() {
    index = 0;
    nodes = [];
    let showingForm = false;
    function visit(node) {
      if (Array.isArray(node)) return node.map(visit).join('');
      if (!node?.props) return typeof node === 'string' ? node : '';
      if (node.type === 'XfyunDirectSettings' && directBridge?.status) {
        showingForm = true;
        form ??= mountDirectForm(modules);
        return visit(form.render(node.props));
      }
      const text = visit(node.props.children);
      nodes.push({...node.props, text, type:node.type});
      return text;
    }
    const text = visit(ui.VoiceSettings({...props, settings: {lang:'zh', ...saved}, offlineStatus:saved.offlineMandarin ? '本机普通话' : undefined}));
    if (!showingForm && form) { form.unmount(); form = undefined; }
    return text;
  }
  const find = key => nodes.find(n => n.testID === key || n.accessibilityLabel === key || (n.onPress && n.text === key));
  function tap(key) {
    const node = find(key);
    assert.ok(node?.onPress && !node.disabled, key);
    node.onPress();
    return render();
  }
  render();
  return {find, tap, render, saved, writes, props, api, background: () => form.background()};
}

test('Single-phone IAT selection, persistent consent, offline switch and revocation need no admin page', async t => {
  const origin = 'https://voice.local:18769';
  const app = setup({offlineMandarin:true, endpoint:'', authorized:false}, {}, origin);
  const {DatabaseSync} = require('node:sqlite');
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('CREATE TABLE vi_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const storage = {};
  source('storage.ts')(storage, key => key === './asrRoute' ? app.api : key === './i18n' ? require('../src/i18n') : {}, {env:{}});
  function open() {
    const store = Object.create(storage.Store.prototype);
    store.db = {runSync:(q,...args) => sql.prepare(q).run(...args), getFirstSync:(q,...args) => sql.prepare(q).get(...args)};
    return store;
  }
  const save = app.props.saveSettings;
  app.props.saveSettings = patch => {
    save(patch);
    open().saveSettings({...storage.DEFAULT_SETTINGS, ...app.saved});
    return true;
  };
  app.tap('刷新服务');
  await new Promise(resolve => setImmediate(resolve));
  app.render();
  app.tap('选择讯飞'); app.tap('取消');
  assert.deepEqual(app.writes, []);
  app.tap('选择讯飞'); app.tap('应用并切换到讯飞');
  assert.equal(open().settings().endpoint, app.api.lanIat.endpoint);
  assert.equal(open().settings().offlineMandarin, false);
  assert.equal(open().settings().authorized, false);
  app.find('授权此识别服务').onValueChange(true);
  assert.equal(open().settings().authorized, true);
  app.render(); app.tap('本机普通话');
  const saved = open().settings();
  assert.equal(saved.offlineMandarin, true);
  assert.equal(saved.authorized, true);
  const restart = setup(saved, {}, origin);
  restart.tap('在线服务');
  assert.equal(restart.saved.endpoint, app.api.lanIat.endpoint);
  assert.equal(restart.find('授权此识别服务').value, true);
  restart.find('授权此识别服务').onValueChange(false);
  open().saveSettings(restart.saved);
  assert.equal(open().settings().authorized, false);
  assert.throws(() => app.api.asrRoute(app.api.lanIat.endpoint + '/other'));
});

test('restoring the IAT preset keeps the saved WSS route and pairing but cannot reuse a manual grant', t => {
  const {DatabaseSync} = require('node:sqlite');
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('CREATE TABLE vi_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const manual = setup({endpoint:''}).api;
  const pinned = setup({endpoint:''}, {}, 'https://voice.local:18769').api;
  const endpoint = pinned.lanIat.endpoint;
  const reopen = api => {
    const storage = {};
    source('storage.ts')(storage, key => key === './asrRoute' ? api : key === './i18n' ? require('../src/i18n') : {}, {env:{}});
    return Object.assign(Object.create(storage.Store.prototype), {db:{
      runSync:(q,...args) => sql.prepare(q).run(...args), getFirstSync:(q,...args) => sql.prepare(q).get(...args),
    }});
  };
  assert.equal(manual.lanIat, undefined);
  assert.equal(manual.gatewayFor(endpoint), undefined);
  assert.deepEqual(manual.asrRoute(endpoint), {kind:'stream', endpoint});
  assert.equal(pinned.gatewayFor(endpoint).processor, 'xfyun-iat-v2');
  const old = reopen(manual);
  old.saveSettings({...old.settings(), endpoint, offlineMandarin:true, authorized:true, receiverAutoSendEpoch:'paired'});
  const before = old.settings();
  assert.equal(before.authorized, true);
  const current = reopen(pinned);
  assert.deepEqual(current.settings(), {...before, authorized:false});
  assert.equal(reopen(manual).settings().authorized, false);
  current.saveSettings({...current.settings(), offlineMandarin:false, authorized:true});
  assert.equal(reopen(pinned).settings().authorized, true);
});

test('Browsing online choices offline never activates the saved recipient or grants a new one', () => {
  const app = setup({offlineMandarin:true, endpoint:first, authorized:true}, {'01':first, '04':second});
  assert.equal(app.find('active-asr-address'), undefined);
  app.tap('asr-online-options');
  const draft = app.tap('asr-gateway-04');
  assert.match(draft, /草稿.*讯飞听写/);
  assert.match(draft, /转交云端/);
  assert.equal(app.find('active-asr-address').text, first);
  assert.equal(app.find('识别服务地址').value, second);
  assert.equal(app.find('在线服务').disabled, true);
  app.tap('取消');
  assert.deepEqual(app.writes, []);
  app.tap('asr-gateway-04');
  app.tap('应用地址');
  assert.deepEqual(app.writes, [{endpoint:second, authorized:false}]);
  assert.equal(app.find('授权此识别服务').disabled, true);
  app.tap('在线服务');
  const grant = app.find('授权此识别服务');
  assert.equal(grant.disabled, false);
  grant.onValueChange(true);
  assert.match(app.render(), /在线录音将发送到当前地址/);
  app.find('授权此识别服务').onValueChange(false);
  app.tap('本机普通话');
  assert.deepEqual(app.saved, {offlineMandarin:true, endpoint:second, authorized:false});
});

test('No presets, invalid old settings and untrusted drafts never authorize or disclose saved credentials', () => {
  const app = setup({endpoint:'wss://user:secret@example.test/', authorized:false}, {'04':first, '06':first});
  assert.match(app.render(), /没有可选预设/);
  assert.doesNotMatch(app.render(), /secret|讯飞听写/);
  assert.ok(app.find('自动查找'));
  app.tap('更改地址');
  assert.equal(app.find('识别服务地址').value, '');
  app.find('识别服务地址').onChangeText(first);
  app.render();
  assert.match(app.tap('应用地址'), /请填写有效/);
  assert.deepEqual(app.writes, []);
  app.find('识别服务地址').onChangeText(second);
  app.props.saveSettings = () => false;
  app.render();
  assert.match(app.tap('应用地址'), /设置保存失败/);
  assert.equal(app.find('识别服务地址').value, second);
});

test('Only configured routes are listed and cloud processing is disclosed before applying', () => {
  const ids = ['01','04','05','07','baidu'];
  const presets = Object.fromEntries(ids.map(id => [id, first + '/' + id]));
  const app = setup({endpoint:'', authorized:false}, presets);
  assert.deepEqual(app.api.gatewayChoices.map(choice => choice.id), ids);
  for (const id of ids) {
    const text = app.tap('asr-gateway-' + id);
    assert.equal(app.find('识别服务地址').value, presets[id]);
    assert.equal(text.includes('转交云端'), id !== '01');
    assert.equal(app.find('授权此识别服务'), undefined);
    app.tap('取消');
  }
  assert.deepEqual(app.writes, []);
});

test('Declared FunASR two-pass service cannot be selected or applied by address', () => {
  const app = setup({endpoint:'', authorized:false}, {'08': second});
  assert.deepEqual(app.api.gatewayChoices, []);
  assert.throws(() => app.api.asrRoute(second.replace('/asr', ':443/asr/')), /ambiguous-asr-destination/);
});

test('A legacy batch address can be read or replaced but cannot receive a new grant', () => {
  const legacy = 'https://speech.example.test:9443/recognize';
  const app = setup({endpoint:legacy, authorized:false});
  assert.equal(app.find('asr-protocol').text, 'HTTPS /recognize · 无法用于实时听写');
  assert.equal(app.find('授权此识别服务').disabled, true);
  app.tap('更改地址'); app.find('识别服务地址').onChangeText(first); app.render(); app.tap('应用地址');
  assert.equal(app.find('授权此识别服务').disabled, false);
  assert.deepEqual(app.writes, [{endpoint:first, authorized:false}]);
  const existing = setup({endpoint:legacy, authorized:true});
  assert.equal(existing.find('授权此识别服务').disabled, false);
  existing.find('授权此识别服务').onValueChange(false); existing.render();
  assert.equal(existing.find('授权此识别服务').disabled, true);
});

test('Switching manual LAN → remote → iFLYTEK preserves the applied custom address, not drafts or grants', async t => {
  const {DatabaseSync} = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE vi_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const origin = 'https://voice.local:18769';
  const a = 'wss://192.168.10.20:19467/custom/asr', b = 'wss://speech.example.test:9443/live';
  const pairing = {receiverAutoSendEpoch:'paired-01', localInputPairingEpoch:null, localInputUnpaired:false};
  let app = setup({...pairing, offlineMandarin:false, endpoint:a, authorized:true}, {}, origin);
  const storage = {};
  source('storage.ts')(storage, key => key === './asrRoute' ? app.api : key === './i18n' ? require('../src/i18n') : {}, {env:{}});
  const open = () => Object.assign(Object.create(storage.Store.prototype), {db:{
    runSync:(q,...args) => db.prepare(q).run(...args), getFirstSync:(q,...args) => db.prepare(q).get(...args),
  }});
  function restart() {
    app = setup(open().settings(), {}, origin);
    const save = app.props.saveSettings;
    app.props.saveSettings = patch => { save(patch); open().saveSettings(app.saved); return true; };
    for (const [key, value] of Object.entries(pairing)) assert.equal(app.saved[key], value);
  }
  function edit(value) {
    app.tap('更改地址'); app.find('识别服务地址').onChangeText(value); app.render();
  }
  open().saveSettings({...storage.DEFAULT_SETTINGS, ...app.saved});
  restart(); edit(b); app.tap('取消'); restart();
  assert.equal(app.saved.endpoint, a); assert.equal(app.saved.authorized, true);
  edit(b); app.tap('应用地址'); restart();
  assert.equal(app.saved.endpoint, b); assert.equal(app.saved.authorized, false);
  app.find('授权此识别服务').onValueChange(true); app.render();
  app.tap('本机普通话'); restart(); app.tap('在线服务');
  assert.equal(app.saved.endpoint, b); assert.equal(app.saved.authorized, true);
  app.tap('刷新服务'); await new Promise(resolve => setImmediate(resolve)); app.render();
  app.tap('选择讯飞'); app.tap('取消'); assert.equal(app.saved.endpoint,b);
  app.tap('选择讯飞'); app.tap('应用并切换到讯飞'); restart();
  assert.equal(app.saved.endpoint,app.api.lanIat.endpoint); assert.equal(app.saved.authorized,false);
  assert.deepEqual(app.saved.customAsr, {endpoint:b,lang:'zh'});
  app.tap('更改地址'); assert.equal(app.find('识别服务地址').value, b);
  app.find('识别服务地址').onChangeText(a); app.render(); app.tap('刷新服务');
  await new Promise(resolve => setImmediate(resolve)); app.render();
  assert.equal(app.find('识别服务地址').value,a); app.tap('取消'); restart();
  app.tap('本机普通话'); app.tap('asr-online-options'); app.tap('更改地址');
  assert.equal(app.find('识别服务地址').value, b); app.tap('应用地址'); restart();
  assert.equal(app.saved.offlineMandarin,true); app.tap('在线服务');
  assert.equal(app.saved.endpoint,b); assert.equal(app.saved.authorized,false);
  assert.equal(app.saved.customAsr,undefined);
});

test('Manual endpoints require no private host, no discovery and no preset, even when iFLYTEK is unavailable', async () => {
  for (const origin of [undefined, 'https://voice.local:18769']) {
    const app = setup({offlineMandarin:true, endpoint:'', authorized:false}, {}, origin);
    app.tap('asr-online-options'); app.tap('更改地址');
    for (const value of ['wss://192.168.1.5:18769/office/asr','wss://voice.local:18769/other/asr','https://asr.example.test:8443/recognize']) {
      app.find('识别服务地址').onChangeText(value); app.render(); app.tap('应用地址');
      assert.equal(app.saved.endpoint,value); assert.equal(app.saved.authorized,false); app.tap('更改地址');
    }
    for (const invalid of ['ws://192.168.1.5:18769/asr','https://asr.example.test/other','wss://service.test:99999/asr']) {
      app.find('识别服务地址').onChangeText(invalid); app.render(); assert.match(app.tap('应用地址'),/请填写有效|格式有误/);
    }
    assert.equal(app.writes.length,3);
  }
});

test('Only the exact iFLYTEK preset checks processor and revision, other routes never contact the Mac or fall back', async () => {
  const origin = 'https://voice.local:18769';
  const {api} = setup({endpoint:''}, {}, origin);
  const seen = [], sockets = [], discovery = {}, readiness = {};
  let status = {version:1, service:'voice-input-asr', ready:true, ...api.lanIat};
  const b = 'https://speech.example.test:8443/recognize';
  const modules = {'./asrRoute':api, './asrDiscovery':discovery, 'expo/fetch':{fetch:async (url, options) => {
    assert.equal(options.body,undefined); assert.equal(options.redirect,'error'); seen.push(url);
    if (url.startsWith(origin)) return Response.json(status);
    return {status:404};
  }}};
  source('asrDiscovery.ts')(discovery, key => modules[key] || {}, {env:{}});
  const mockSocket = class {
    constructor(url) { sockets.push(url); queueMicrotask(() => url.includes('down.test') ? this.onerror() : this.onopen()); }
    close() {}
  };
  const load = new Function('exports','require','WebSocket', ts.transpileModule(readFileSync(join(__dirname, '../src/asrReadiness.ts'),'utf8'),
    {compilerOptions:{target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS}}).outputText);
  load(readiness, key => modules[key], mockSocket);
  const prepare = endpoint => readiness.prepareVoiceAsr(api.asrRoute(endpoint), new AbortController().signal, 'android');
  await prepare(first); await assert.rejects(prepare(b), /requires-live-stream/); await assert.rejects(prepare('wss://down.test/path'), /unreachable/);
  assert.deepEqual(seen, []);
  assert.deepEqual(sockets, [first,'wss://down.test/path']);
  const pinned = api.lanIat.endpoint;
  await prepare(pinned); assert.equal(seen.at(-1),origin + '/voice-input/asr-health.json');
  status.ready=false; await assert.rejects(prepare(pinned), /disabled/);
  status.ready=true; status.processor='changed'; await assert.rejects(prepare(pinned), /unreachable/);
  status.processor=api.lanIat.processor; status.revision='r2'; await assert.rejects(prepare(pinned), /unreachable/);
  assert.deepEqual(sockets,[first,'wss://down.test/path',pinned]);
});


test('Android direct route is opt-in and leaves the saved gateway and pairing intact',()=>{
  const app=setup({endpoint:first,authorized:true,lang:'en',receiverAutoSendEpoch:'paired'}, {}, undefined, {});
  assert.match(app.render(),/讯飞直连.*互联网.*边说边看/);
  app.tap('讯飞直连');
  assert.deepEqual(app.saved.xfyunDirect,{revision:null,authorized:false});
  assert.equal(app.find('在线服务').accessibilityState.checked,false);
  assert.equal(app.find('讯飞直连').accessibilityState.checked,true);
  assert.equal(app.find('active-asr-address'),undefined);
  app.tap('本机普通话');
  assert.equal(app.saved.xfyunDirect,undefined);
  assert.equal(app.saved.offlineMandarin,true);
  app.tap('在线服务');
  assert.equal(app.saved.endpoint,first);
  assert.equal(app.saved.authorized,true);
  assert.equal(app.saved.lang,'en');
  assert.equal(app.saved.receiverAutoSendEpoch,'paired');
});

test('direct preflight opens one vendor socket with no gateway, Wi-Fi or discovery dependency',async()=>{
  const {api}=setup({endpoint:first}, {}, 'https://voice.local:18769');
  const revision='12345678-1234-4abc-8def-123456789012';
  const route={kind:'stream',endpoint:api.xfyunDirectEndpoint(revision)};
  const readiness={},bridge={},opened=[];
  source('xfyunSocket.ts')(bridge,assert.fail,{env:{}});
  let emit,active,closes=0;
  const native={open(id,rev){opened.push(rev);return true},send:assert.fail,close(){closes++},
    addListener(_,fn){emit=event=>fn({id:'test',...event});return {remove(){}}}};
  const modules={'./asrRoute':api,'./asrDiscovery':{checkLanIat:assert.fail,probeBatchAsr:assert.fail},
    './onlineAsr':{openXfyunDirect:rev=>active=bridge.nativeXfyunSocket(native,'test',rev)}};
  source('asrReadiness.ts')(readiness,key=>modules[key],{env:{}});
  const prepare=()=>readiness.prepareVoiceAsr(route,new AbortController().signal,'android');
  const connected=prepare();emit({type:'open'});assert.equal(await connected,active);active.close();
  for(const [code,message] of [[401,'xfyun-auth'],[403,'xfyun-access'],[429,'xfyun-rate'],[503,'asr-unreachable'],[undefined,'asr-unreachable']]){
    const attempt=prepare();emit({type:'error',code,data:'private vendor details'});
    await assert.rejects(attempt,{message});
  }
  assert.deepEqual(opened,Array(6).fill(revision));assert.equal(closes,6);
});

test('direct vendor failures expose only known categories during speech',async()=>{
  const bridge={},stream={};
  source('xfyunSocket.ts')(bridge,assert.fail,{env:{}});
  source('xfyunStream.ts')(stream,assert.fail,{env:{}});
  for(const [code,message] of [[11200,'xfyun-permission'],[11201,'xfyun-quota'],[11202,'xfyun-rate'],[403,'xfyun-service'],[90000,'xfyun-service'],[undefined,'stream-transport-failed']]){
    let listener;
    const socket=bridge.nativeXfyunSocket({open:()=>true,send:assert.fail,close(){},
      addListener(_,fn){listener=fn;return {remove(){}}}},'controlled','revision');
    const attempt=stream.streamXfyunIat(socket,()=>null,assert.fail,()=>{});
    listener({id:'controlled',type:'open'});
    listener({id:'controlled',type:'error',code,data:'untrusted detail'});
    await assert.rejects(attempt.result,{message});
  }
});

// Keep the real parent save callback. Each visit to the direct route gets fresh
// child hooks and runs cleanup on exit, even if a vault operation is unresolved.
const directSettings = source('XfyunDirectSettings.tsx'), stream = {};
source('xfyunStream.ts')(stream, assert.fail, {env:{}});
function mountDirectForm(parent) {
  const ui = {}, slots = [], effects = [], cleanups = [];
  let index, mounted = false, background;
  function useState(initial) {
    const i = index++;
    if (!(i in slots)) slots[i] = initial;
    return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
  }
  function useEffect(fn) { if (!mounted) effects.push(fn); }
  const AppState = {addEventListener(_, fn) { background = fn; return {remove() { background = undefined; }}; }};
  const modules = {...parent, './xfyunStream':stream, 'react-native':{...parent['react-native'], AppState},
    react:{useState, useRef:current => useState({current})[0], useEffect, useLayoutEffect:useEffect}};
  directSettings(ui, key => modules[key], {env:{}});
  return {
    render(props) {
      index = 0;
      const tree = ui.XfyunDirectSettings(props);
      for (const effect of effects.splice(0)) cleanups.push(effect());
      mounted = true;
      return tree;
    },
    background: () => background('background'),
    unmount() { for (const cleanup of cleanups) cleanup?.(); },
  };
}

const revision = '12345678-1234-4abc-8def-123456789012';
const grant = '允许录音直发讯飞';
const settle = async app => { await new Promise(resolve => setImmediate(resolve)); return app.render(); };
function enterCredentials(app) {
  app.tap(app.find('更换讯飞凭据') ? '更换讯飞凭据' : app.api.XFYUN_DIRECT_SETUP);
  for(const [name,value] of [['AppID','sample-id'],['APIKey','sample-key'],['APISecret','sample-secret']]){
    const field=app.find(name);assert.equal(field.secureTextEntry,true);assert.equal(field.value,'');
    assert.equal(field.autoComplete,'off');field.onChangeText(value);
  }
  app.render();
  app.tap('保存讯飞凭据');
}

test('Android direct form masks fields and separates vault, consent and connection across service switches',async()=>{
  let stored = null;
  const native = {status:async()=>stored, save:async(...args)=>{
    assert.deepEqual(args,['sample-id','sample-key','sample-secret']);return stored=revision;
  },remove:async()=>{stored=null},open:assert.fail,send:assert.fail};
  const app = setup({endpoint:first, authorized:true}, {}, undefined, native);
  app.tap('讯飞直连');
  assert.match(await settle(app), /尚未配置/);
  app.tap(app.api.XFYUN_DIRECT_SETUP); app.find('AppID').onChangeText('discard');
  app.background(); app.render(); assert.equal(app.find('AppID'), undefined);
  enterCredentials(app);
  assert.match(await settle(app), /已保存.*尚未授权/);
  assert.deepEqual(app.writes.slice(1), [{xfyunDirect:{revision,authorized:false}}]);
  app.find(grant).onValueChange(true);
  const restart = setup(app.saved, {}, undefined, native);
  assert.match(await settle(restart), /已授权，录音时连接/);
  restart.tap('本机普通话'); restart.tap('讯飞直连');
  assert.match(await settle(restart), /已有.*重新授权/);
  restart.tap('使用已保存的讯飞凭据');
  assert.equal(restart.find(grant).value, false);
  restart.tap('移除讯飞凭据'); restart.tap('确认移除讯飞凭据');
  assert.match(await settle(restart), /尚未配置/); assert.equal(stored,null);
  assert.equal(JSON.stringify([app.writes, restart.writes]).includes('sample-'), false);
});

function directApp(native = {}, selected = revision) {
  return setup({endpoint:first, authorized:true, xfyunDirect:{revision:selected, authorized:!!selected}}, {}, undefined,
    {status:async()=>selected, open:assert.fail, send:assert.fail, ...native});
}

test('a late direct save cannot reselect direct after switching to the gateway', async () => {
  const pending = Promise.withResolvers();
  const app = directApp({save:()=>pending.promise}, null);
  await settle(app);
  enterCredentials(app);
  assert.equal(app.find('APISecret'), undefined);
  app.tap('在线服务');
  pending.resolve(revision);
  await settle(app);
  assert.deepEqual(app.writes, [{offlineMandarin:false, xfyunDirect:undefined}]);
  assert.equal(app.find('在线服务').accessibilityState.checked, true);
  assert.equal(app.find('授权此识别服务').value, true);
});

test('a late removal cannot write direct settings after switching to on-device recognition', async () => {
  const pending = Promise.withResolvers();
  const app = directApp({remove:()=>pending.promise});
  await settle(app);
  app.tap('移除讯飞凭据'); app.tap('确认移除讯飞凭据');
  app.tap('本机普通话');
  pending.resolve();
  await settle(app);
  assert.deepEqual(app.writes, [{offlineMandarin:true, xfyunDirect:undefined}]);
});

test('a delayed vault read cannot resurrect removed credentials', async () => {
  const pending = Promise.withResolvers();
  const app = directApp({status:()=>pending.promise, remove:async()=>{}});
  app.tap('移除讯飞凭据'); app.tap('确认移除讯飞凭据');
  await settle(app);
  pending.resolve(revision);
  await settle(app);
  assert.equal(app.find('使用已保存的讯飞凭据'), undefined);
  assert.match(app.find('xfyun-direct-status').text, /尚未配置/);
});

test('a failed removal during the initial read still lets the user revoke the existing grant', async () => {
  const pending = Promise.withResolvers();
  const app = directApp({status:()=>pending.promise, remove:async()=>{ throw Error(); }});
  app.tap('移除讯飞凭据'); app.tap('确认移除讯飞凭据');
  assert.match(await settle(app), /无法移除讯飞凭据/);
  pending.resolve(revision);
  await settle(app);
  assert.match(app.find('xfyun-direct-status').text, /已授权，录音时连接/);
  assert.equal(app.find(grant).disabled, false);
  app.find(grant).onValueChange(false);
  assert.deepEqual(app.writes, [{xfyunDirect:{revision, authorized:false}}]);
});

test('credential replacement drops the old grant and failed opt-in cannot enable the new account', async () => {
  const next = '22345678-1234-4abc-8def-123456789012';
  const app = directApp({save:async()=>next});
  await settle(app);
  enterCredentials(app);
  await settle(app);
  assert.deepEqual(app.writes, [{xfyunDirect:{revision:next, authorized:false}}]);
  app.props.saveSettings = () => false;
  app.render();
  app.find(grant).onValueChange(true);
  assert.match(app.render(), /设置保存失败/);
  assert.equal(app.find(grant).value, false);
  assert.equal(app.saved.authorized, true);
});

test('failed direct persistence after a vault save permits explicit reuse without retyping or consent', async () => {
  let saves = 0;
  const app = directApp({save:async()=>{ saves++; return revision; }}, null);
  const persist = app.props.saveSettings;
  app.props.saveSettings = () => false;
  await settle(app);
  enterCredentials(app);
  assert.match(await settle(app), /设置保存失败/);
  assert.equal(app.find(grant), undefined);
  assert.deepEqual(app.writes, []);
  app.props.saveSettings = persist;
  app.render();
  const text = app.tap('使用已保存的讯飞凭据');
  assert.equal(saves, 1);
  assert.deepEqual(app.saved.xfyunDirect, {revision, authorized:false});
  assert.doesNotMatch(text, /设置保存失败/);
});

test('failed revocation keeps the saved switch value until a successful retry', async () => {
  const app = directApp();
  const persist = app.props.saveSettings;
  app.props.saveSettings = () => false;
  await settle(app);
  app.find(grant).onValueChange(false);
  assert.match(app.render(), /设置保存失败/);
  assert.equal(app.find(grant).value, true);
  app.props.saveSettings = persist;
  app.render();
  app.find(grant).onValueChange(false);
  assert.doesNotMatch(app.render(), /设置保存失败/);
  assert.equal(app.find(grant).value, false);
  assert.equal(app.saved.authorized, true);
});

test('failed service switch keeps direct selected and a later successful revoke clears the failure', async () => {
  const app = directApp();
  const persist = app.props.saveSettings;
  app.props.saveSettings = () => false;
  await settle(app);
  assert.match(app.tap('本机普通话'), /设置保存失败/);
  assert.equal(app.find('讯飞直连').accessibilityState.checked, true);
  assert.equal(app.find(grant).value, true);
  app.props.saveSettings = persist;
  app.render();
  app.find(grant).onValueChange(false);
  assert.equal(app.saved.xfyunDirect.authorized, false);
  assert.doesNotMatch(app.render(), /设置保存失败/);
});

test('native vault failures expose no details and never commit an invalid revision', async () => {
  const reject = async () => { throw Error('sample-private-error'); };
  const app = directApp({status:reject, save:reject, remove:reject}, null);
  assert.match(await settle(app), /无法读取讯飞凭据/);
  enterCredentials(app);
  assert.match(await settle(app), /无法保存讯飞凭据/);
  assert.doesNotMatch(app.render(), /sample-/);
  app.tap('移除讯飞凭据'); app.tap('确认移除讯飞凭据');
  assert.match(await settle(app), /无法移除讯飞凭据/);
  assert.doesNotMatch(app.render(), /sample-/);
  assert.deepEqual(app.writes, []);
  const invalid = directApp({save:async()=>'sample-invalid'}, null);
  await settle(invalid);
  enterCredentials(invalid);
  assert.match(await settle(invalid), /无法保存讯飞凭据/);
  assert.deepEqual(invalid.writes, []);
});
