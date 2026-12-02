'use strict';

const assert = require('node:assert/strict');
const {asrRoute} = require('../src/asrRoute.ts');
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
 reply(text, isFinal = false, id = 'attempt') {
  this.onmessage?.({data: JSON.stringify({mode:'online', wav_name:id, text, is_final:isFinal})});
 }
}

global.WebSocket = Socket;
const endpoint = 'wss://example.test/asr';
const init = {mode:'online', is_speaking:true, wav_name:'attempt', wav_format:'pcm', audio_fs:16000,
 chunk_size:[5,10,5], chunk_interval:10};

function session(data = new Uint8Array()) {
 let offset = 0;
 const previews = [];
 const errors = [];
 const stream = streamAsr(endpoint, 'attempt', (frameBytes, flush) => {
  const available = data.length - offset;
  if (!available || (!flush && available < frameBytes)) return null;
  const frame = data.subarray(offset, offset + Math.min(frameBytes, available));
  offset += frame.length;
  return frame;
 }, preview => previews.push(preview), error => errors.push(error.message));
 return {stream, socket: Socket.last, previews, errors};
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

 const data = Uint8Array.from({length: 1924}, (_, index) => index % 251);
 const {stream, socket, previews} = session(data);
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
 socket.reply('尾', true);
 assert.deepEqual(await stream.result, {revision:3,text:'你好你好尾',framesSent:962});
 assert.equal(socket.readyState, 3);

 const delayed = session(data);
 delayed.stream.end(data.length);
 delayed.socket.open();
 delayed.socket.reply('', true);
 assert.equal((await delayed.stream.result).framesSent, 962);

 for (const [send, expected] of [
  [s => s.socket.reply('too early', true), 'stream-contract-mismatch'],
  [s => s.socket.reply('other attempt', false, 'other'), 'stream-contract-mismatch'],
  [s => s.stream.end(6), 'stream-send-failed'],
  [s => s.socket.onclose(), 'stream-closed-before-final'],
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
 }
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
