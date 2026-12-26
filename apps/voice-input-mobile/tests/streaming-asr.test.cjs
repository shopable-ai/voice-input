'use strict';

const assert = require('node:assert/strict');
const {asrRoute, asrPresets} = require('../src/asrRoute.ts');
const {streamAsr} = require('../src/streamingAsr.ts');

class Socket {
 static CONNECTING = 0;
 static OPEN = 1;
 static last;

 constructor(url) {
  this.url = url;
  this.readyState = 0;
  this.sent = [];
  Socket.last = this;
 }

 open() { this.readyState = Socket.OPEN; this.onopen(); }
 send(payload) { this.sent.push(payload); }
 close() { this.readyState = 3; }
 reply(text, isFinal = false, id = 'attempt', throughSamples, textMode) {
  this.onmessage?.({data: JSON.stringify({mode:'online', wav_name:id, text, is_final:isFinal, through_samples:throughSamples, text_mode:textMode})});
 }
}

global.WebSocket = Socket;
const endpoint = 'wss://example.test/asr';
const init = {mode:'online', is_speaking:true, wav_name:'attempt', wav_format:'pcm', audio_fs:16000,
 chunk_size:[5,10,5], chunk_interval:10, text_mode:'snapshot'};

function session(data = new Uint8Array(), requireSnapshots = false) {
 let offset = 0;
 const previews = [];
 const errors = [];
 const stops = [];
 const stream = streamAsr(endpoint, 'attempt', (frameBytes, flush) => {
  const available = data.length - offset;
  if (!available || (!flush && available < frameBytes)) return null;
  const frame = data.subarray(offset, offset + Math.min(frameBytes, available));
  offset += frame.length;
  return frame;
 }, preview => previews.push(preview), error => errors.push(error.message), false, samples => {
  stops.push({samples, lastSent: JSON.parse(Socket.last.sent.at(-1))});
 }, undefined, undefined, requireSnapshots);
 return {stream, socket: Socket.last, previews, errors, stops};
}

async function main() {
 assert.deepEqual(asrRoute('https://example.test/recognize'), {kind:'http',endpoint:'https://example.test/recognize'});
 assert.deepEqual(asrRoute(endpoint), {kind:'stream',endpoint});
 for (const url of ['ws://127.0.0.1:18767/', 'ws://example.test/asr', 'http://example.test/recognize',
  'wss://user@example.test/asr', 'wss://example.test/asr?token=x', 'wss://example.test/#x',
  'https://example.test/wrong', 'wss:///asr', 'wss://example.test:0/asr']) {
  assert.throws(() => asrRoute(url), /requires-authorized-tls-asr/);
 }
 assert.equal(asrRoute('ws://127.0.0.1:18767', true).endpoint, 'ws://127.0.0.1:18767/');
 assert.throws(() => asrRoute('ws://127.0.0.1:18766', true));
 assert.deepEqual(asrPresets(), []);
 assert.deepEqual(asrPresets('{bad'), []);
 const dedicated = 'wss://baidu.example.test/asr';
 assert.deepEqual(asrPresets(JSON.stringify({baidu:dedicated})),
  [{id:'baidu',label:'百度语音识别',endpoint:dedicated}]);
 for (const duplicate of ['01','04','05','06','07','08','13','14','15']) {
  assert.deepEqual(asrPresets(JSON.stringify({baidu:dedicated,[duplicate]:'wss://BAIDU.example.test:443/%61sr/'})), []);
 }
 for (const bad of ['wss://bad..test/asr','wss://example.test/compare/', 'wss://example.test/%63ompare',
  'wss://-bad.example/asr','wss://example.test/asr/../compare','wss://example.test/compare/sub',
  'wss://example.test:99999/asr','wss://example.test/asr?key=invalid','https://example.test/recognize']) {
  assert.deepEqual(asrPresets(JSON.stringify({baidu:bad})), []);
  if (!bad.startsWith('https')) assert.throws(() => asrRoute(bad));
 }
 for (const malformed of ['[]','null','{"baidu":"wss://one.test/","baidu":"wss://two.test/"}',
  '{"baidu":true}',JSON.stringify({baidu:dedicated}).padEnd(4097)]) assert.deepEqual(asrPresets(malformed),[]);
 assert.deepEqual(asrPresets(JSON.stringify({'01':'wss://ASR.example:443/asr','04':'wss://asr.example/asr',
  '05':'wss://host.example/compare','06':'wss://polish.example/asr','07':'wss://secret@host.example/',
  '08':'wss://local.example:443/asr'})), [{id:'08',label:'FunASR 二遍识别',endpoint:'wss://local.example/asr'}]);
 assert.deepEqual(asrPresets(JSON.stringify({'01':'ws://127.0.0.1:18767/', '04':'wss://example.test/?token=value',
  '05':'https://host.example/recognize'})), []);

 const data = Uint8Array.from({length: 1924}, (_, index) => index % 251);
 const {stream, socket, previews, stops} = session(data);
 socket.open();
 assert.deepEqual(JSON.parse(socket.sent[0]), init);
 assert.equal(socket.sent.length, 2);
 assert.deepEqual(socket.sent[1], data.subarray(0, 1920));
 socket.reply('你好');
 socket.reply('你好');
 assert.deepEqual(previews, [{revision:1,text:'你好'}, {revision:2,text:'你好你好'}]);
 stream.end(data.length);
 stream.end(data.length);
 assert.deepEqual(socket.sent[2], data.subarray(1920));
 assert.deepEqual(JSON.parse(socket.sent[3]), {is_speaking:false});
 assert.equal(socket.sent.length, 4);
 assert.deepEqual(stops, [{samples:962,lastSent:{is_speaking:false}}]);
 socket.reply('尾', true);
 assert.deepEqual(await stream.result, {revision:3,text:'你好你好尾',framesSent:962});
 assert.equal(socket.readyState, 3);

 const corrected = session(data);
 corrected.socket.open();
 corrected.socket.reply('迅飞', false, 'attempt', undefined, 'snapshot');
 corrected.socket.reply('讯飞', false, 'attempt', undefined, 'snapshot');
 corrected.socket.reply('讯飞', false, 'attempt', undefined, 'snapshot');
 assert.deepEqual(corrected.previews, [{revision:1,text:'迅飞'}, {revision:2,text:'讯飞'}]);
 corrected.stream.end(data.length);
 corrected.socket.reply('讯飞测试。', true, 'attempt', 962, 'snapshot');
 assert.deepEqual(await corrected.stream.result, {revision:3,text:'讯飞测试。',framesSent:962});

 for (const pinned of [false, true]) {
  const mixed = session(data, pinned);
  mixed.socket.open();
  if (!pinned) mixed.socket.reply('临时', false, 'attempt', undefined, 'snapshot');
  mixed.stream.end(data.length);
  mixed.socket.reply('没有覆盖的终稿', true);
  await assert.rejects(mixed.stream.result, /stream-contract-mismatch/);
  assert.deepEqual(mixed.errors, ['stream-contract-mismatch']);
 }
 const truncated = session(data, true);
 truncated.socket.open();
 truncated.stream.end(data.length);
 truncated.socket.reply('少了尾音', true, 'attempt', 960, 'snapshot');
 await assert.rejects(truncated.stream.result, /stream-contract-mismatch/);

 // An upgraded socket can receive PCM or stop before the queued opening callback.
 const ready = new Socket(endpoint);
 ready.readyState = Socket.OPEN;
 let frame = data.subarray(0, 1920);
 const preflight = streamAsr(endpoint, 'attempt', () => {
  const next = frame;
  frame = null;
  return next;
 }, () => {}, () => {}, true, undefined, undefined, ready, true);
 preflight.pump();
 preflight.end(1920);
 await Promise.resolve();
 assert.deepEqual(ready.sent, [JSON.stringify(init), data.subarray(0, 1920), JSON.stringify({is_speaking:false})]);
 ready.reply('完成', true, 'attempt', 960, 'snapshot');
 assert.equal((await preflight.result).framesSent, 960);

 const limit = 60 * 16000 * 2;
 for (const extra of [0, 2, 1920]) {
  const clip = session(new Uint8Array(limit + extra), true);
  clip.socket.open();
  clip.stream.end(limit + extra);
  clip.socket.reply('完整终稿', true, 'attempt', (limit + extra) / 2, 'snapshot');
  if (extra) {
   await assert.rejects(clip.stream.result, /stream-send-failed/);
   assert.deepEqual(clip.stops, []);
  } else {
   assert.equal((await clip.stream.result).framesSent, 960000);
   assert.equal(clip.stops.length, 1);
  }
  assert.equal(clip.socket.sent.filter(value => typeof value !== 'string')
   .reduce((sum, value) => sum + value.byteLength, 0), limit);
 }

 const surplus = session(data, true);
 surplus.socket.open();
 surplus.stream.end(1920);
 await assert.rejects(surplus.stream.result, /stream-send-failed/);
 assert.deepEqual(surplus.socket.sent, [JSON.stringify(init), data.subarray(0, 1920)]);
 assert.deepEqual(surplus.stops, []);

 const delayed = session(data);
 delayed.stream.end(data.length);
 assert.deepEqual(delayed.stops, []);
 delayed.socket.open();
 assert.deepEqual(delayed.stops, [{samples:962,lastSent:{is_speaking:false}}]);
 delayed.socket.reply('', true);
 assert.equal((await delayed.stream.result).framesSent, 962);

 const early = session(data.subarray(0, 1920));
 early.socket.open();
 early.socket.reply('先到终稿', true, 'attempt', 960);
 early.socket.reply('先到终稿', true, 'attempt', 960);
 assert.equal(early.socket.readyState, Socket.OPEN);
 assert.deepEqual(early.stops, []);
 assert.deepEqual(early.previews, [{revision:1, text:'先到终稿'}]);
 early.stream.end(1920);
 assert.deepEqual(await early.stream.result, {revision:1, text:'先到终稿', framesSent:960});

 const moreAudio = session(data);
 moreAudio.socket.open();
 moreAudio.socket.reply('前段', true, 'attempt', 960);
 moreAudio.stream.end(data.length);
 moreAudio.socket.reply('前段', true, 'attempt', 960);
 assert.equal(moreAudio.socket.readyState, Socket.OPEN);
 moreAudio.socket.reply('尾段', true);
 assert.deepEqual(await moreAudio.stream.result, {revision:2, text:'前段尾段', framesSent:962});

 const replayAfterPartial = session(data);
 replayAfterPartial.socket.open();
 replayAfterPartial.socket.reply('前段', true, 'attempt', 960);
 replayAfterPartial.socket.reply('继续');
 replayAfterPartial.socket.reply('前段', true, 'attempt', 960);
 replayAfterPartial.stream.end(data.length);
 assert.equal(replayAfterPartial.socket.readyState, Socket.OPEN);
 replayAfterPartial.socket.reply('尾段', true, 'attempt', 962);
 assert.deepEqual(await replayAfterPartial.stream.result, {revision:3, text:'前段继续尾段', framesSent:962});

 const noCoverage = session(data.subarray(0, 1920));
 noCoverage.socket.open();
 noCoverage.socket.reply('未声明范围', true);
 noCoverage.stream.end(1920);
 assert.equal(noCoverage.socket.readyState, Socket.OPEN);
 noCoverage.socket.reply('', true);
 assert.deepEqual(await noCoverage.stream.result, {revision:2, text:'未声明范围', framesSent:960});

 for (const [send, expected] of [
  [s => s.socket.reply('overstated coverage', true, 'attempt', 1), 'stream-contract-mismatch'],
  [s => s.socket.reply('early snapshot', true, 'attempt', 0, 'snapshot'), 'stream-contract-mismatch'],
  [s => s.socket.reply('other attempt', false, 'other'), 'stream-contract-mismatch'],
  [s => s.stream.end(6), 'stream-send-failed'],
  [s => s.socket.onclose(), 'stream-closed-before-final'],
  [s => s.socket.onclose({code:1013}), 'stream-overloaded'],
  [s => {
   s.socket.send = () => { throw Error('send failed'); };
   s.stream.end(0);
  }, 'stream-send-failed'],
  [s => s.stream.cancel(), 'stream-cancelled'],
 ]) {
  const attempt = session();
  attempt.socket.open();
  const staleMessage = attempt.socket.onmessage;
  send(attempt);
  staleMessage({data:'{"mode":"online","wav_name":"attempt","text":"late","is_final":true}'});
  await assert.rejects(attempt.stream.result, new RegExp(expected));
  assert.deepEqual(attempt.previews, []);
  assert.deepEqual(attempt.errors, [expected]);
  assert.deepEqual(attempt.stops, []);
 }
 const uncoveredSnapshot = session();
 uncoveredSnapshot.socket.open();
 uncoveredSnapshot.stream.end(0);
 uncoveredSnapshot.socket.reply('uncovered snapshot', true, 'attempt', undefined, 'snapshot');
 await assert.rejects(uncoveredSnapshot.stream.result, /stream-contract-mismatch/);
 assert.deepEqual(uncoveredSnapshot.errors, ['stream-contract-mismatch']);
 const pending = streamAsr(endpoint,'attempt',()=>null,()=>assert.fail('late preview'),()=>{},true);
 const pendingSocket = Socket.last;
 pending.cancel();
 await assert.rejects(pending.result,/stream-cancelled/);
 assert.equal(pendingSocket.readyState,Socket.CONNECTING);
 pendingSocket.open();
 assert.equal(pendingSocket.readyState,3);
 assert.deepEqual(pendingSocket.sent,[]);
 console.log('streaming ASR endpoint, snapshots, PCM tail, final barrier and cancel: PASS');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
