// node --test tests/cloud-memo.test.cjs. No device, native runtime, files of
// recorded speech or network. Run the real preview/final algorithms on synthetic PCM.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {Script} = require('node:vm');
const {setImmediate: settle} = require('node:timers/promises');
const ts = require('typescript');

const scripts = new Map();
function load(name, deps = {}, globals = {}) {
  if (!scripts.has(name)) {
    const filename = join(__dirname, '../src', name + '.ts');
    const js = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
    }).outputText;
    scripts.set(name, new Script(js, {filename}));
  }
  const exports = {};
  scripts.get(name).runInNewContext({
    exports, Uint8Array, AbortController, ...globals,
    require(id) {
      assert.ok(Object.hasOwn(deps, id), 'Unexpected runtime dependency ' + id);
      return deps[id];
    },
  });
  return exports;
}

const words = load('dictationText');
// offlinePolicy also exports route selection. Only its text normalizer is allowed.
const forbidden = new Proxy({}, {get(_, key) { throw Error('Forbidden dependency ' + String(key)); }});
const {mandarinText} = load('offlinePolicy', {'./asrRoute': forbidden});
const offline = load('offlinePreview', {
  './dictationText': words, './offlinePolicy': {mandarinText}, './offlineMandarin': forbidden,
});

function pcm(ms, level = 900) {
  const data = new Uint8Array(ms * 32);
  const view = new DataView(data.buffer);
  for (let i = 0; i < data.length; i += 2) view.setInt16(i, i % 64 < 32 ? level : -level, true);
  return data;
}

function fixture(t, decode) {
  const timers = new Map();
  let now = 0;
  const calls = [], captions = [];
  const {createCloudMemo} = load('cloudMemo', {'./dictationText': words}, {
    performance: {now: () => now},
    setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  });
  const host = {
    offline,
    access: () => 'locked-hold',
    caption: text => captions.push(text),
    async decode(bytes, signal) {
      calls.push({bytes, signal, input: bytes.slice()});
      return decode(calls.length);
    },
  };
  const memo = createCloudMemo(host);
  t.after(() => {
    memo.dispose();
    assert.equal(timers.size, 0);
    for (const {bytes} of calls) assert.ok(bytes.every(v => v === 0), 'decoder buffer cleared');
  });
  return {
    memo, host, calls, captions, timers,
    gate(value) { host.access = () => value; },
    resume() { this.gate('owner-unlocked'); return memo.resumeByOwner(); },
    advance(ms, run = true) {
      now += ms;
      if (run) for (const [fn, at] of timers) if (now >= at) { timers.delete(fn); fn(); }
    },
  };
}

async function withPrefix(h) {
  const session = h.memo.begin('hold');
  assert.equal(session.push(0, pcm(500)), true);
  await settle();
  return session;
}

test('blocked, unlocked, missing offline decoder and unapproved tap cannot start', t => {
  const h = fixture(t, () => '无');
  assert.equal(h.memo.begin('tap'), null);
  for (const gate of ['owner-unlocked', 'blocked', undefined, 'unknown']) {
    h.gate(gate);
    assert.equal(h.memo.begin('hold'), null);
    assert.equal(h.memo.begin('tap'), null);
  }
  h.host.access = () => { throw Error('unknown lock state'); };
  assert.equal(h.memo.begin('hold'), null);
  h.gate('locked-hold');
  h.host.decode = undefined;
  assert.equal(h.memo.begin('hold'), null);
  assert.equal(h.calls.length, 0);
  assert.equal(h.timers.size, 0);
});

for (const mode of ['hold', 'tap']) {
  test(mode + ' revises while live, hides immediately and gives only the owner one explicit read', async t => {
    const h = fixture(t, n => ['周 三', '周 三 开 会', '周 四 开 会'][n - 1]);
    if (mode === 'tap') h.gate('locked-hold-and-tap');
    const session = h.memo.begin(mode);
    assert.equal(h.memo.begin('hold'), null);
    session.push(0, pcm(400));
    assert.equal(h.calls.length, 0);
    session.push(400 * 32, pcm(100));
    await settle();
    session.push(500 * 32, pcm(500));
    await settle();
    session.push(1000 * 32, pcm(200));
    await settle();
    assert.deepEqual(h.captions, ['周三', '周三开会', '周四开会']);
    const done = session.finish(1300 * 32, pcm(100, 0));
    assert.equal(h.captions.at(-1), '');
    assert.equal(session.finish(0), done);
    assert.equal(session.push(1300 * 32, pcm(500)), false);
    assert.equal(await done, 'saved');
    assert.deepEqual(h.calls.map(c => c.input.length / 32), [500, 1000, 1200]);
    assert.equal(h.memo.resumeByOwner(), null);
    assert.equal(h.memo.begin('hold'), null); // A second lock user cannot overwrite this memo.
    h.gate('owner-unlocked');
    h.gate('blocked'); // Unlock then relock without requesting continuation.
    assert.equal(h.memo.resumeByOwner(), null);
    assert.equal(h.resume(), '周四开会');
    assert.equal(h.memo.resumeByOwner(), null);
    assert.deepEqual(h.captions, ['周三', '周三开会', '周四开会', '']);
  });
}

test('stop drains one live revision and decodes only the uncovered bytes, including the last samples', async t => {
  let release;
  const h = fixture(t, n => n === 2 ? new Promise(r => { release = r; }) : n === 1 ? '周三' : '开 会');
  const s = await withPrefix(h);
  s.push(16000, pcm(500, 600));
  const last = pcm(100, 350);
  s.push(32000, last);
  const drain = pcm(200, 1100);
  const done = s.finish(41600, drain);
  last.fill(0);
  drain.fill(0);
  assert.deepEqual(h.captions, ['周三', '']);
  assert.equal(s.finish(41600), done);
  await settle();
  assert.equal(h.calls.length, 2);
  release('周 四');
  assert.equal(await done, 'saved');
  assert.deepEqual(h.calls.map(c => c.input.length), [16000, 32000, 9600]);
  assert.deepEqual(h.calls[2].input.slice(0, 3200), pcm(100, 350));
  assert.deepEqual(h.calls[2].input.slice(3200), pcm(200, 1100));
  assert.equal(new Set(h.calls.map(c => c.signal)).size, 1);
  assert.deepEqual(h.captions, ['周三', '']);
  assert.equal(h.resume(), '周四开会');
});

test('overlapping 3 s display window never duplicates text in the verified final', async t => {
  const h = fixture(t, n => n <= 10 ? '明天我们去码头' : n === 11 ? '我们去码头集合' : '集合');
  const s = h.memo.begin('hold');
  for (let i = 0; i < 11; i++) { s.push(i * 16000, pcm(500, 400 + i)); await settle(); }
  assert.deepEqual(h.captions, ['明天我们去码头', '明天我们去码头集合']);
  assert.equal(await s.finish(5500 * 32), 'saved');
  assert.deepEqual(h.calls.slice(-3).map(c => c.input.length / 32), [5000, 3000, 500]);
  assert.deepEqual(h.calls.at(-1).input, pcm(500, 410));
  assert.equal(h.resume(), '明天我们去码头集合');
});

test('no stop-time rescue for short PCM, silence, punctuation, or first caption arriving late', async t => {
  for (const [ms, level, text] of [[400, 900, '短'], [500, 0, '静音误识别'], [500, 900, ' 。？！ ']]) {
    const h = fixture(t, () => text);
    const s = h.memo.begin('hold');
    s.push(0, pcm(ms, level));
    await settle();
    assert.equal(await s.finish((ms + 200) * 32, pcm(200)), 'no-live-speech');
    assert.deepEqual(h.captions, ['']);
    assert.equal(h.calls.length, ms < 500 || level === 0 ? 0 : 1);
    assert.equal(h.resume(), null);
  }
  let release;
  const h = fixture(t, () => new Promise(r => { release = r; }));
  const s = h.memo.begin('hold');
  s.push(0, pcm(500));
  assert.equal(await s.finish(16000), 'no-live-speech');
  assert.equal(h.calls[0].signal.aborted, true);
  release('来晚了');
  await settle();
  assert.deepEqual(h.captions, ['']);
  assert.equal(h.calls.length, 1);
  assert.equal(h.resume(), null);
});

test('the tail stays on the original decoder even if the host changes and a live timer fires late', async t => {
  const h = fixture(t, n => n === 1 ? '今天' : '下雨');
  const s = await withPrefix(h);
  const [liveTimer] = h.timers.keys();
  h.advance(9990);
  h.host.decode = async () => '不允许切换';
  const done = s.finish(32000, pcm(500));
  h.advance(10);
  liveTimer();
  assert.equal(await done, 'saved');
  assert.equal(h.calls.length, 2);
  assert.equal(h.resume(), '今天下雨');
});

test('a changed live prefix fails the byte check without decoding a replacement', async t => {
  const h = fixture(t, () => {
    h.calls[0].bytes[1] ^= 1;
    return '无法核实';
  });
  const s = await withPrefix(h);
  assert.equal(await s.finish(22400, pcm(200)), 'incomplete');
  assert.equal(h.calls.length, 1);
  assert.equal(h.resume(), null);
});

test('a blank or failed voiced tail cannot promote the displayed prefix or leak an error', async t => {
  for (const tail of ['', '？！', null, '字'.repeat(513), Error('sensitive decoder detail')]) {
    const h = fixture(t, n => {
      if (n === 1) return '前半句';
      if (tail instanceof Error) throw tail;
      return tail;
    });
    const s = await withPrefix(h);
    assert.equal(await s.finish(22400, pcm(200)), typeof tail === 'string' && tail.length < 512 ? 'incomplete' : 'unavailable');
    assert.deepEqual(h.captions, ['前半句', '']);
    assert.deepEqual(h.calls.map(c => c.input.length), [16000, 6400]);
    assert.equal(h.resume(), null);
  }
});

test('gate changes prevent both a late live caption and a normal finish, with no automatic restart', async t => {
  let release;
  const h = fixture(t, () => new Promise(r => { release = r; }));
  h.gate('locked-hold-and-tap');
  const s = h.memo.begin('tap');
  s.push(0, pcm(500));
  h.gate('locked-hold');
  release('不应显示');
  await settle();
  h.gate('locked-hold-and-tap');
  assert.equal(s.push(16000, pcm(500)), false);
  assert.equal(await s.finish(16000), 'blocked');
  assert.deepEqual(h.captions, ['']);
  assert.equal(h.resume(), null);

  const second = fixture(t, () => '不能暂存');
  const active = await withPrefix(second);
  second.gate('blocked');
  assert.equal(await active.finish(16000), 'blocked');
  assert.deepEqual(second.captions, ['不能暂存', '']);
  assert.equal(second.resume(), null);
});

test('a stalled live session is cancelled at the deadline even if the timer is late', async t => {
  for (const run of [true, false]) {
    const h = fixture(t, () => '到时');
    const s = await withPrefix(h);
    h.advance(10000, run);
    assert.equal(await s.finish(16000), 'timeout');
    assert.deepEqual(h.captions, ['到时', '']);
    assert.equal(h.resume(), null);
  }
});

test('unclaimed memo expires even with a suspended timer and never crosses owners', async t => {
  for (const run of [true, false]) {
    const h = fixture(t, () => '暂存');
    const s = await withPrefix(h);
    assert.equal(await s.finish(16000), 'saved');
    assert.equal(h.timers.size, 1);
    const other = fixture(t, () => '别的');
    assert.equal(other.resume(), null);
    h.advance(59999);
    assert.equal(h.memo.begin('hold'), null);
    h.advance(1, run);
    if (run) assert.equal(h.timers.size, 0);
    assert.equal(h.resume(), null);
    assert.equal(h.timers.size, 0);
    h.gate('locked-hold');
    assert.ok(h.memo.begin('hold'));
  }
});

test('stale cleanup cannot delete a newer memo and disposal revokes pending access', async t => {
  const h = fixture(t, n => ['一', '二', '三'][n - 1]);
  const first = await withPrefix(h);
  assert.equal(await first.finish(16000), 'saved');
  const [oldExpiry] = h.timers.keys();
  h.advance(59000);
  assert.equal(h.resume(), '一');
  h.gate('locked-hold');
  const second = await withPrefix(h);
  assert.equal(await second.finish(16000), 'saved');
  h.advance(1000);
  oldExpiry();
  assert.equal(h.resume(), '二');
  h.gate('locked-hold');
  const third = await withPrefix(h);
  assert.equal(await third.finish(16000), 'saved');
  h.memo.dispose();
  assert.equal(h.memo.begin('hold'), null);
  assert.equal(h.resume(), null);
});

test('a decoder or display failure during live speech aborts without another attempt', async t => {
  for (const fault of ['decoder', 'display']) {
    const h = fixture(t, n => {
      if (n === 2 && fault === 'decoder') throw Error('busy');
      return n === 1 ? '开头' : '开头后面';
    });
    const s = await withPrefix(h);
    if (fault === 'display') h.host.caption = text => {
      if (text) throw Error('no display');
      h.captions.push(text);
    };
    s.push(16000, pcm(500));
    await settle();
    assert.equal(await s.finish(32000), 'unavailable');
    assert.deepEqual(h.captions, ['开头', '']);
    assert.equal(h.calls.length, 2);
    assert.equal(h.resume(), null);
  }
});

test('coverage rejects gaps, duplicates, odd bytes, overflow and an unverified end position', async t => {
  for (const [offset, bytes] of [[16002, pcm(20)], [0, pcm(500)], [16000, new Uint8Array(3)],
    [16000, pcm(9600)], [16000, new Uint8Array(0)]]) {
    const h = fixture(t, () => '开头');
    const s = await withPrefix(h);
    assert.equal(s.push(offset, bytes), false);
    assert.equal(await s.finish(16000), 'invalid-pcm');
    assert.deepEqual(h.captions, ['开头', '']);
    assert.equal(h.resume(), null);
  }
  for (const size of [15998, 16002, NaN]) {
    const h = fixture(t, () => '前缀');
    const s = await withPrefix(h);
    assert.equal(await s.finish(size), 'invalid-pcm');
    assert.equal(h.calls.length, 1);
    assert.equal(h.resume(), null);
  }
});

test('slide out clears live PCM immediately and an old callback cannot affect a new session', async t => {
  let release;
  const h = fixture(t, n => n === 2 ? new Promise(r => { release = r; }) : n === 1 ? '前句' : '新句');
  const old = await withPrefix(h);
  old.push(16000, pcm(500));
  old.cancel();
  assert.deepEqual(h.captions, ['前句', '']);
  assert.equal(h.calls[1].signal.aborted, true);
  assert.ok(h.calls[1].bytes.every(v => v === 0));
  const fresh = await withPrefix(h);
  assert.notEqual(h.calls[1].signal, h.calls[2].signal);
  release('迟到的旧句');
  await settle();
  old.cancel();
  assert.equal(old.push(0, pcm(500)), false);
  assert.equal(await old.finish(32000), 'cancelled');
  assert.deepEqual(h.captions, ['前句', '', '新句']);
  assert.equal(await fresh.finish(16000), 'saved');
  assert.equal(h.resume(), '新句');
});

test('cancel, lock change, teardown and timeout during final decode discard the late result', async t => {
  for (const cause of ['cancel', 'unlock', 'dispose', 'timer', 'delayed timer']) {
    let release;
    const h = fixture(t, n => n === 1 ? '周末' : new Promise(r => { release = r; }));
    const s = await withPrefix(h);
    const done = s.finish(32000, pcm(500));
    await settle();
    assert.equal(h.calls.length, 2);
    if (cause === 'cancel') s.cancel();
    if (cause === 'dispose') h.memo.dispose();
    if (cause === 'unlock') h.gate('owner-unlocked');
    if (cause.includes('timer')) h.advance(8000, cause === 'timer');
    if (['cancel', 'dispose', 'timer'].includes(cause)) {
      assert.equal(h.calls[1].signal.aborted, true);
      assert.ok(h.calls[1].bytes.every(v => v === 0));
    }
    release('明天');
    await settle();
    assert.equal(await done, cause === 'unlock' ? 'blocked' : cause.includes('timer') ? 'timeout' : 'cancelled');
    assert.deepEqual(h.captions, ['周末', '']);
    assert.equal(h.resume(), null);
  }
});
