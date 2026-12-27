const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('../../voice-input-mobile/node_modules/typescript');

// Replay fixed Git objects. The VM is supplied with simulated gestures, callbacks and Axios.
// No Vue renderer, native SDK, audio playback, network transport or desktop writer is used.
const sourceRepo = path.resolve(__dirname, '../../../../todo-user-vue');
const page = 'src/modules/todo/views/document-ai.vue';
const revisions = ['991681b4', 'e0c354e6', '25a6b724'];
const functions = [
  'initSpeech', 'handleVoiceDown', 'handleVoiceUp', 'checkTouchMoveBtn', 'transParams',
  'sendText', 'delaySend', 'add2Md', 'push2ScreenApp', 'sendGroup', 'delLastAword',
  'clearMd', 'reSendMd', 'sendVibrate', 'sendEvent', 'launchHandleToast', 'autoCheckAlive', 'initUseage',
];
const address = (host) => 'http://' + host + ':8088/text/input';
const a = '192.0.2.1', b = '192.0.2.2', c = '192.0.2.3';
const old = '请把马可笔文档放首页', final = '请把 Markdown 文档，放到首页。';
const frame = (data, rest) => ({ return_code: 0, data, ...rest });
const canonicalFinal = () => frame(final, { is_last: true });

function replaySource(rev) {
  const vue = execFileSync('git', ['-C', sourceRepo, 'show', rev + ':' + page], { encoding: 'utf8' });
  const script = vue.match(/<script\b[^>]*>([\s\S]*?)<\/script>/)[1];
  const ast = ts.createSourceFile('page.ts', script, ts.ScriptTarget.ESNext, true);
  const optionsApi = rev === revisions[0];
  let methods = ast.statements;
  if (optionsApi) {
    const options = methods.find(ts.isExportAssignment).expression.arguments[0];
    methods = options.properties.find((prop) => prop.name?.text === 'methods').initializer.properties;
  }
  const pick = (nodes, name) => {
    const found = nodes.filter((node) => node.name?.text === name);
    assert.equal(found.length, 1, rev + ' ' + name);
    return found[0];
  };
  const bodies = functions.map((name) => pick(methods, name).getText(ast));
  const input = pick(methods, 'initInputAI');
  let gestures;
  function visit(node) {
    if (ts.isNewExpression(node) && node.expression.getText(ast) === 'GameJoyPad') {
      gestures = node.arguments[1].properties;
    }
    ts.forEachChild(node, visit);
  }
  visit(input);
  const start = pick(gestures, 'onJoyStickStart').getText(ast);
  const end = pick(gestures, 'onJoyStickEnd').getText(ast);
  const setup = optionsApi
    ? 'Object.assign(state, {' + bodies.join(',\n') + '});'
    : bodies.join('\n') + '\nObject.assign(state, {' + functions.join(',') + '});';
  return ts.transpile(setup + '\nObject.assign(state, (function () { return {' + start + ',' + end + '}; }).call(state));');
}

function harness(source) {
  let at = 0, nextTimer = 0;
  const timers = new Map(), listeners = new Map(), calls = [], trace = [];
  const record = (event, data = {}) => trace.push({ ms: at, event, ...data });
  function setTimer(fn, ms) {
    timers.set(++nextTimer, { fn, at: at + ms });
    return nextTimer;
  }
  function clearTimer(id) { timers.delete(id); }
  const state = {
    type: 1, showTxt: '', showMd: '', isAndroidApp: true, url: address(a), baseUrl: a + ':8088',
    $q: { notify: (msg) => record('notice', { msg }) },
    $socket: { io: { emit: (name, payload) => record('socket', { name, payload }) } },
    saveDataToApp: () => record('save-address'),
  };
  const plugin = {
    addListener: (name, fn) => listeners.set(name, fn),
    startVoice: async () => { record('startVoice'); return { return_code: 0 }; },
    stopVoice: async () => record('stopVoice'),
  };
  const ctx = vm.createContext({
    state, $q: state.$q, localStorage: {}, saveDataToApp: state.saveDataToApp,
    i18n: { global: { t: (key) => key } },
    lastText: undefined, ext: undefined, isTouchEnd: false, lastBtn: null, delayArr: [],
    setTimeoutId: null, soundDic: {}, currSoundId: null, DefaultUrl: '192.168.1.101:8088',
    SpeechXunfei: plugin, SpeechXunfeiPlugin: plugin,
    siriWave: { start() {}, stop() {} }, window: {},
    Date: class extends Date { constructor() { super(at); } },
    alert: (msg) => record('alert', { msg }),
    $: () => ({ 0: { scrollHeight: 0 }, hide() {}, show() {}, click() {}, scrollTop() {} }),
    Howl: function ({ src }) { this.play = () => record('audio', { file: path.basename(src[0]) }); },
    Haptics: { vibrate: ({ duration }) => record('pulse', { duration }) },
    console: { log() {}, info() {}, warn(message, ...args) {
      if (message === 'delaySend push:') record('candidate', { params: args[0] });
    }, error() {} },
    setTimeout: setTimer, clearTimeout: clearTimer,
    axios: { get(url, { params, timeout }) {
      const request = { url, params: params && JSON.parse(JSON.stringify(params)), timeout, at };
      if (params) record('http', request);
      calls.push(request);
      return new Promise((resolve, reject) => {
        const timer = setTimer(() => { record('timeout', { url, params: request.params }); reject(new Error('fixture timeout')); }, timeout);
        request.reply = (data) => { clearTimer(timer); record('reply', { url, sentMs: request.at, data }); resolve({ data }); };
        request.drop = () => { clearTimer(timer); record('offline', { url, sentMs: request.at }); reject(new Error('fixture offline')); };
      });
    } },
  });
  vm.runInContext(source, ctx, { timeout: 1000 });
  state.initSpeech();
  const flush = () => new Promise(setImmediate);
  async function advance(ms) {
    assert.ok(ms >= at);
    for (;;) {
      const next = [...timers.entries()].sort((x, y) => x[1].at - y[1].at)[0];
      if (!next || next[1].at > ms) break;
      at = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
      await flush();
    }
    at = ms;
  }
  function emit(name, packet) {
    record('asr', { name, packet });
    listeners.get(name)?.(packet);
  }
  function snapshot(label) {
    record('state', { label, caption: state.showTxt, preview: state.showMd, lastText: ctx.lastText, candidates: ctx.delayArr.length });
  }
  return {
    state, ctx, trace, calls, snapshot, advance, setTimer, flush, emit,
    sendRequests: () => calls.filter((call) => call.params),
    texts: () => calls.filter((call) => call.params).map((call) => call.params.text),
    result: (payload) => emit('voiceResult', { data: JSON.stringify(payload) }),
    down() { record('down'); ctx.isTouchEnd = false; state.onJoyStickStart({}); },
    up(angle = 0, distance = 0) { record('up', { angle, distance }); ctx.isTouchEnd = true; state.onJoyStickEnd(angle, distance); },
  };
}

for (const rev of revisions) {
  const source = replaySource(rev);
  const check = (name, run) => test(rev + ' ' + name, async (t) => {
    const h = harness(source);
    try { await run(h); } finally {
      if (['1', rev].includes(process.env.LEGACY_SEND_TRACE)) {
        t.diagnostic(JSON.stringify({ rev, scenario: name, events: h.trace }));
      }
    }
  });
  for (const [ms, first, expected] of [[599, false, 1], [600, true, 1], [600, false, 2], [601, false, 2]]) {
    check('release and final at ' + ms + ' ms' + (first ? ', final callback first' : ''), async (h) => {
      h.down(); h.result(frame(old)); h.snapshot('held');
      assert.equal(h.state.showTxt, old);
      assert.deepEqual(h.texts(), []);
      const end = () => h.result(canonicalFinal());
      if (first) h.setTimer(end, ms);
      h.up();
      if (!first) h.setTimer(end, ms);
      await h.advance(ms);
      assert.deepEqual(h.texts(), expected === 1 ? [final] : [old, final]);
      assert.deepEqual(h.sendRequests().map((r) => r.at), expected === 1 ? [ms] : [600, ms]);
      assert.equal(h.ctx.delayArr.length, 0);
      assert.equal(h.state.showMd, '');
      h.snapshot('after callback before HTTP replies');
    });
  }

  check('multiple candidates share the first timer; held terminal and duplicate terminal are not deduped', async (h) => {
    h.ctx.lastText = old;
    h.down(); h.result(frame(old));
    h.result(frame('请把文档放到首页。', { is_last: true }));
    assert.deepEqual(h.texts(), []);
    h.up();
    await h.advance(400);
    h.result(frame(final, { origin: old, pgs: 'rpl' }));
    assert.equal(h.ctx.delayArr.length, 2);
    await h.advance(600);
    assert.deepEqual(h.texts(), [final]);
    assert.equal(h.sendRequests()[0].params.action, 'replace');
    h.result(canonicalFinal()); h.result(canonicalFinal());
    assert.deepEqual(h.texts(), [final, final, final]);
  });

  check('qualified empty terminal suppresses provisional content and voiceEnd only feeds back', async (h) => {
    h.down(); h.result(frame(old)); h.up();
    h.emit('voiceEnd', { data: JSON.stringify({ data: '结束说话' }) });
    assert.equal(h.ctx.delayArr.length, 1);
    assert.ok(h.trace.some((e) => e.event === 'audio' && e.file === 'end.mp3'));
    h.result(frame('', { is_last: true }));
    await h.advance(850);
    assert.deepEqual(h.texts(), []);
    assert.equal(h.state.showTxt, old);
    h.snapshot('empty final');
    assert.equal(h.trace.filter((e) => e.event === 'socket').length, rev === revisions[0] ? 1 : 0);
  });

  check('up with caption clears locally; up without caption schedules desktop delete', async (h) => {
    h.down(); h.result(frame(old)); h.up(90, 100);
    await h.advance(600);
    assert.equal(h.state.showTxt, '');
    assert.deepEqual(h.texts(), []);
    h.down(); h.up(90, 100);
    await h.advance(1200);
    assert.equal(h.sendRequests().length, 1);
    assert.equal(h.sendRequests()[0].params.doDelete, 1);
    h.snapshot('up branches');
  });

  check('early nonempty terminal suppresses queued empty up delete; late empty terminal can repeat delete', async (h) => {
    h.down(); h.up(90, 100); h.result(canonicalFinal());
    await h.advance(600);
    assert.deepEqual(h.texts(), []);
    h.down(); h.up(90, 100);
    await h.advance(1200);
    h.result(frame('', { is_last: true }));
    assert.deepEqual(h.sendRequests().map((r) => r.params.doDelete), [1, 1]);
  });

  check('late terminal from A enters B caption and can displace A release candidate', async (h) => {
    h.down(); h.result(frame('甲临时')); h.up();
    await h.advance(100);
    h.down(); h.snapshot('B start clears A subtitle, keeps A candidate');
    assert.equal(h.state.showTxt, '');
    assert.equal(h.ctx.delayArr.length, 1);
    h.result(frame('乙临时'));
    h.result(frame('甲终稿。', { is_last: true }));
    assert.equal(h.state.showTxt, '甲终稿。');
    assert.equal(h.ctx.currSoundId, null);
    h.snapshot('A terminal received during B');
    h.up();
    await h.advance(600);
    assert.deepEqual(h.texts(), ['甲终稿。']);
  });

  check('two normal releases within one window share the queue even without any late callback', async (h) => {
    h.down(); h.result(frame('甲临时')); h.up();
    await h.advance(100);
    h.down(); h.result(frame('乙临时')); h.up();
    assert.equal(h.ctx.delayArr.length, 2);
    await h.advance(600);
    assert.deepEqual(h.texts(), ['乙临时']);
    assert.equal(h.sendRequests()[0].at, 600);
  });

  check('a 1s timeout updates local preview in response order and does not retry', async (h) => {
    h.down(); h.result(frame(old)); h.up();
    await h.advance(600);
    h.result(canonicalFinal());
    h.sendRequests()[1].reply({ errno: 0 }); await h.flush();
    h.snapshot('later request resolves first');
    assert.equal(h.state.showMd, final);
    assert.equal(h.ctx.lastText, final);
    await h.advance(1600);
    h.snapshot('older request times out last');
    assert.equal(h.ctx.lastText, old);
    assert.equal(h.state.showMd, final + old);
    assert.equal(h.sendRequests().length, 2);
    assert.ok(h.sendRequests().every((r) => r.timeout === 1000));
    assert.deepEqual(h.trace.filter((e) => e.event === 'audio').map((e) => e.file), ['fail.mp3']);
  });

  check('truthy errno response, offline muted terminal, explicit whole draft and local clear', async (h) => {
    h.down(); h.result(frame(old)); h.up();
    await h.advance(600);
    h.sendRequests()[0].reply({ errno: 1000 }); await h.flush();
    assert.equal(h.state.showMd, old);
    assert.ok(h.trace.some((e) => e.event === 'audio' && e.file === 'done.mp3'));
    h.result(canonicalFinal());
    h.sendRequests()[1].drop(); await h.flush();
    assert.equal(h.state.showMd, old + final);
    assert.ok(!h.trace.some((e) => e.event === 'audio' && e.file === 'fail.mp3'));
    h.state.reSendMd();
    assert.equal(h.sendRequests()[2].params.reSend, 1);
    assert.equal(h.sendRequests()[2].params.text, old + final);
    h.sendRequests()[2].reply({ errno: 0 }); await h.flush();
    assert.equal(h.state.showMd, old + final);
    h.state.clearMd();
    assert.equal(h.state.showMd, '');
    assert.equal(h.sendRequests().length, 3);
  });

  check('successful connection probes can redirect queued and subsequent sends', async (h) => {
    h.down(); h.result(frame(old)); h.up();
    await h.state.autoCheckAlive(false);
    assert.equal(h.calls.length, 255);
    assert.equal(h.sendRequests().length, 0);
    h.calls.find((call) => call.url === address(b)).reply({ errno: 1000 }); await h.flush();
    assert.equal(h.state.url, address(b));
    h.snapshot('probe B completed before timer');
    await h.advance(600);
    h.calls.find((call) => call.url === address(c)).reply({ errno: 0 }); await h.flush();
    h.result(canonicalFinal());
    assert.deepEqual(h.sendRequests().map((r) => r.url), [address(b), address(c)]);
    assert.deepEqual(h.texts(), [old, final]);
  });

  if (rev === '25a6b724') check('literal direct bridge event fields differ from the Vue JSON wrapper', async (h) => {
    h.down();
    assert.throws(() => h.emit('voiceResult', frame(old)), { name: 'SyntaxError' });
    assert.equal(h.state.showTxt, '');
    assert.throws(() => h.emit('voiceEnd', frame('结束说话')), { name: 'SyntaxError' });
    h.emit('voiceError', frame('模拟失败', { return_code: 1 }));
    assert.ok(!h.trace.some((e) => e.event === 'notice' || e.event === 'audio'));
    h.result(frame(old)); h.up(); h.result(canonicalFinal());
    assert.deepEqual(h.texts(), [final]);
  });
}
