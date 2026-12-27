// Isolated sender regressions and deployment diagnostics.
// Run from the repository root with Node 22. No device, socket or real audio.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const {test} = require('node:test');
const ts = require('typescript');

const controllerTest = path.resolve(__dirname, '../android-recovery/controller.cjs');
const helper = readFileSync(controllerTest, 'utf8').split("\nfor (const action of ['cancel', 'revoke'])")[0];
assert.ok(helper.includes('async function harness(') && helper.trimEnd().endsWith('}'));
const controllerFixture = new Module(controllerTest, module);
controllerFixture.filename = controllerTest;
controllerFixture.paths = Module._nodeModulePaths(path.dirname(controllerTest));
controllerFixture._compile(helper + '\nmodule.exports = {harness, settle};', controllerTest);
const {harness, settle} = controllerFixture.exports;

test('release at 60,010 ms cannot bypass the delayed Android limit callback', async (t) => {
  const app = await harness(t);
  const delivered = [];
  const byteCount = 960160 * 2;
  let available = 1920;
  app.pcm.openLive = () => {
    let offset = 0;
    return {close() {}, frame(size, flush) {
      if (available - offset < size && !flush) return null;
      const count = Math.min(available - offset, size);
      offset += count;
      return count ? new Uint8Array(count) : null;
    }};
  };
  const stop = app.pcm.stop;
  app.pcm.stop = async (id) => {
    available = byteCount;
    return {...await stop(id), bytes: byteCount};
  };
  const socket = await app.start((segment) => delivered.push(segment));
  assert.equal(socket.bytes, 1920);
  socket.snapshot('隔离临时字幕');
  t.mock.timers.setTime(63010); // Clock advances from 3000 ms. The callback remains queued.
  await app.controller.finish('plain');
  socket.snapshot('隔离终稿。', true);
  await settle();
  const observed = {elapsedMs: performance.now(), samples: socket.bytes / 2, stopSent: socket.stopSent,
    body: app.store.document().body, deliveryCallbacks: delivered.length};
  t.diagnostic(JSON.stringify(observed));
  assert.equal(observed.elapsedMs,60010);
  assert.equal(observed.stopSent,false);
  assert.equal(observed.body,'');
  assert.equal(observed.deliveryCallbacks,0);
  assert.ok(observed.samples<=960000);
});

test('0.5 s of quiet coverage cannot authorize decoding all voiced audio after stop', async (t) => {
  const source = readFileSync(path.resolve(__dirname, '../../src/offlinePreview.ts'), 'utf8');
  const {outputText} = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}});
  const exports = {};
  Function('exports', 'require', outputText)(exports, (name) => {
    if (name === './offlinePolicy') return {mandarinText: (text) => text.trim()};
    if (name === './dictationText') return {hasDictationText: (text) => /[\p{L}\p{N}]/u.test(text)};
    if (name === './offlineMandarin') return {};
    throw Error(name);
  });
  const signal = new AbortController().signal;
  const pcm = new Uint8Array(15 * 32000);
  new Int16Array(pcm.buffer).fill(1000, 8000); // Nonquiet fixture values. No actual voice or playback.
  let phase = 'live';
  const calls = [];
  const final = new exports.OfflineFinal(async (audio) => {
    calls.push({phase, samples: audio.length / 2});
    if (phase === 'live') throw Error('fixture model unavailable during capture');
    return '隔离终稿。';
  });
  final.rememberInitial(pcm.subarray(0, 16000), '');
  await final.advance({offset: 0, readBytesSync(size) {return pcm.slice(this.offset - 44, this.offset - 44 + size);}}, 44 + pcm.length, signal);
  phase = 'after stop';
  await assert.rejects(final.finish(pcm, signal, false), /offline-no-live-speech/);
  t.diagnostic(JSON.stringify({calls, acceptedFinal:false}));
  assert.equal(calls[0].phase, 'live');
  assert.equal(calls.length,1);
});

test('diagnostic: a manual WSS route can return its first text after stop', async (t) => {
  const app = await harness(t);
  const delivered = [];
  const socket = await app.start((segment) => delivered.push(segment));
  assert.ok(!app.views.some((view) => view.text));
  await app.controller.finish('plain');
  assert.equal(socket.stopSent, true);
  socket.reply('隔离终稿。');
  await settle();
  t.diagnostic(JSON.stringify({liveCaptions: 0, realtimeP0Passed: false, final: app.store.document().body,
    deliveryCallbacks: delivered.length, samples: socket.bytes / 2}));
  assert.deepEqual(delivered.map((segment) => segment.rawText), ['隔离终稿。']);
});

test('diagnostic: an identical uncovered WSS terminal can be ignored after stop', async (t) => {
  const app = await harness(t);
  const delivered = [];
  const socket = await app.start((segment) => delivered.push(segment));
  socket.reply('隔离终稿。');
  assert.equal(app.views.at(-1).text, '隔离终稿。');
  await app.controller.finish('plain');
  socket.reply('隔离终稿。');
  t.mock.timers.tick(8000);
  await settle();
  const observed = {body: app.store.document().body, deliveryCallbacks: delivered.length,
    recovery: app.controller.recovery().map((row) => row.reason)};
  t.diagnostic(JSON.stringify(observed));
  assert.deepEqual(observed, {body: '', deliveryCallbacks: 0, recovery: ['timeout']});
});
