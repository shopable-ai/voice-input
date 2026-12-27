// Run with node --test tests/pointing-command.test.cjs. Synthetic PCM only.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { setImmediate: settle } = require('node:timers/promises');
const ts = require('typescript');

const devices = [
  { key: 'first', name: '电脑 A', alias: '左边' },
  { key: 'second', name: 'B', alias: '工作机' },
  { key: 'third', name: '书房 Mac' },
];
const command = '把这个方向设为电脑 A';
const source = readFileSync(join(__dirname, '../src/pointingCommand.ts'), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} }).outputText;

function fixture(options = {}) {
  const calls = [], listeners = new Map(), controller = new AbortController();
  let pcm, finish, timeout;
  class AudioStream {
    constructor(format) {
      calls.push('create');
      assert.deepEqual(format, { sampleRate: 16000, channels: 1, encoding: 'int16' });
    }
    addListener(key, fn) {
      listeners.set(key, fn);
      return { remove: () => listeners.delete(key) };
    }
    async start() {
      calls.push('start');
      await options.start?.();
      this.isStreaming = true;
    }
    stop() { calls.push('stop'); this.isStreaming = false; }
    release() { calls.push('release'); }
  }
  const modules = {
    'expo-audio': {
      AudioModule: { AudioStream },
      getRecordingPermissionsAsync: async () => ({ granted: !options.denied }),
    },
    './offlineMandarin': {
      async prepareOffline() { calls.push('prepare'); await options.prepare?.(); },
      async transcribeOffline(bytes, signal) {
        calls.push('decode');
        assert.equal(signal, controller.signal);
        pcm = bytes;
        return options.decode ? options.decode(bytes) : command;
      },
    },
  };
  const api = {};
  new Function('exports', 'require', 'setTimeout', 'clearTimeout', 'fetch', 'WebSocket', 'console', js)(
    api, name => { assert.ok(Object.hasOwn(modules, name), name); return modules[name]; },
    (fn, ms) => { assert.equal(ms, 8000); timeout = fn; return 1; }, () => { timeout = undefined; },
    assert.fail, assert.fail, new Proxy({}, { get: () => assert.fail }),
  );
  return {
    ...api, calls, controller, listeners,
    listen: () => api.listenForPointingCommand(devices, controller.signal, done => {
      calls.push('listening'); finish = done;
    }, () => calls.push('recognizing')),
    finish: () => finish(), expire: () => timeout(),
    buffer(overrides = {}) {
      const data = Uint8Array.of(1, 2, 3, 4);
      listeners.get('audioStreamBuffer')({ data: data.buffer, sampleRate: 16000, channels: 1, ...overrides });
      assert.ok(data.every(value => value === 0));
    },
    checkCleanup() {
      assert.equal(listeners.size, 0);
      assert.equal(timeout, undefined);
      if (pcm) assert.ok(pcm.every(value => value === 0));
      assert.equal(calls.filter(item => item === 'stop').length, 1);
      assert.equal(calls.filter(item => item === 'release').length, 1);
    },
  };
}

test('SE13 resolves only a complete calibration command to a paired key', () => {
  const { resolvePointingCommand: resolve, calls } = fixture();
  for (const [text, key] of [
    [command, 'first'], ['把这个方向，设为电脑ａ。', 'first'], ['把这个方向设为左边', 'first'],
    ['把这个方向设为电脑 B！', 'second'], ['把这个方向设为电脑工作机', 'second'],
    ['把这个方向设为 书房MAC。', 'third'],
  ]) assert.equal(resolve(text, devices), key);
  for (const text of ['', '电脑 A', '把这个方向设为', command + '2', '不要' + command,
    command + '还是电脑 B', '把这个方向设为电脑 C', '正文里说' + command + '。']) {
    assert.throws(() => resolve(text, devices), /没听清.*点选/);
  }
  assert.throws(() => resolve(command, []), /点选/);
  assert.deepEqual(calls, []);
});

test('SE13 never chooses by list order, duplicate name, alias collision or optional 电脑 prefix', () => {
  const { resolvePointingCommand: resolve } = fixture();
  for (const item of [{ name: '电脑a' }, { name: 'Ａ' }, { name: '电脑 A.' }, { name: '其他', alias: '电脑 A' }]) {
    const list = [...devices, { key: 'other', ...item }];
    assert.throws(() => resolve(command, list), /同名.*地址/);
    assert.throws(() => resolve(command, list.reverse()), /同名.*地址/);
    assert.equal(resolve('把这个方向设为左边', list), 'first');
  }
});

test('SE13 manual stop and time limit both stop the mic before local decode and erase PCM', async () => {
  for (const end of ['finish', 'expire']) {
    const h = fixture({ decode(bytes) {
      assert.deepEqual([...bytes], [1, 2, 3, 4, 1, 2, 3, 4]);
      return command;
    } });
    const result = h.listen();
    await settle();
    h.buffer(); h.buffer(); h[end]();
    assert.equal(await result, 'first');
    assert.deepEqual(h.calls, ['prepare', 'create', 'start', 'listening', 'stop', 'release', 'recognizing', 'decode']);
    h.checkCleanup();
  }
});

test('no permission, missing local model or early cancellation never open the microphone', async () => {
  for (const options of [{ denied: true }, { prepare: () => { throw Error('private'); } }, {}]) {
    const h = fixture(options);
    const result = h.listen();
    if (!Object.keys(options).length) h.controller.abort();
    await assert.rejects(result, /授权麦克风|本机普通话|取消/);
    assert.ok(!h.calls.includes('create'));
  }
});

test('cancellation during model preparation or microphone startup ignores late completion', async () => {
  for (const stage of ['prepare', 'start']) {
    const gate = Promise.withResolvers();
    const h = fixture({ [stage]: () => gate.promise });
    const result = h.listen();
    await settle();
    assert.equal(h.calls.at(-1), stage);
    h.controller.abort();
    gate.resolve();
    await assert.rejects(result, /已取消/);
    assert.ok(!h.calls.includes('listening'));
    assert.ok(!h.calls.includes('decode'));
    if (stage === 'start') h.checkCleanup();
    else assert.ok(!h.calls.includes('create'));
  }
});

test('empty, interrupted, wrong format, failed start and cancelled captures never decode a prefix', async () => {
  for (const failure of ['empty', 'interrupted', 'format', 'cancel', 'start']) {
    const h = fixture({ start() { if (failure === 'start') throw Error('private'); } });
    const result = assert.rejects(h.listen(), /麦克风暂不可用|取消|没听清/);
    await settle();
    if (failure !== 'start' && failure !== 'empty') h.buffer();
    if (failure === 'empty') h.finish();
    if (failure === 'interrupted') h.listeners.get('audioStreamStatus')({ isStreaming: false });
    if (failure === 'format') h.buffer({ sampleRate: 48000 });
    if (failure === 'cancel') h.controller.abort();
    await result;
    assert.ok(!h.calls.includes('decode'));
    h.checkCleanup();
  }
});

test('decoder failure and late recognition after cancellation expose no transcript or selection', async () => {
  for (const late of [false, true]) {
    const h = fixture({ decode() {
      if (!late) throw Error('private');
      h.controller.abort();
      return command;
    } });
    const result = h.listen();
    await settle();
    h.buffer(); h.finish();
    await assert.rejects(result, /本机普通话|取消/);
    h.checkCleanup();
  }
});
