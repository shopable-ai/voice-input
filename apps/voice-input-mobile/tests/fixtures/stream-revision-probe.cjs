'use strict';

// Drive the current adapter with synthetic wire messages without opening a connection.
const {streamAsr} = require('../../src/streamingAsr.ts');

class ProbeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static latest;

  constructor() {
    this.readyState = ProbeSocket.CONNECTING;
    this.sent = [];
    ProbeSocket.latest = this;
  }

  open() {
    this.readyState = ProbeSocket.OPEN;
    this.onopen();
  }

  send(value) { this.sent.push(value); }
  close() { this.readyState = 3; }
}

global.WebSocket = ProbeSocket;
const draft = '请把马克笔文档放首页';
const corrected = '请把 Markdown 文档放到首页。';
const delta = (text, is_final = false) => ({text, is_final});
// These fields are intentionally outside the repository's online delta contract.
const snapshot = (revision, text, is_final = false) => ({kind: 'snapshot', revision, text, is_final,
  through_samples: is_final ? 960 : undefined});

async function probe(name, beforeStop, afterStop, expected) {
  const previews = [];
  let pcm = new Uint8Array(1920);
  const stream = streamAsr('wss://probe.invalid/online', 'probe', () => {
    const frame = pcm;
    pcm = null;
    return frame;
  }, preview => previews.push(preview.text), () => {});
  const socket = ProbeSocket.latest;
  socket.open();
  const handleMessage = socket.onmessage;
  const emit = message => handleMessage({data: JSON.stringify({mode: 'online', wav_name: 'probe', ...message})});
  let resolved = false;
  const outcome = stream.result.then(final => {
    resolved = true;
    return final;
  }, error => ({error: error.message}));
  beforeStop.forEach(emit);
  await Promise.resolve();
  const resolvedBeforeStop = resolved;
  stream.end(1920);
  afterStop.forEach(emit);
  if (socket.readyState === ProbeSocket.OPEN) stream.cancel();
  const final = await outcome;
  const previewCount = previews.length;
  emit(snapshot(99, '封存后的修订', true));
  const latePreviewChanges = previews.length - previewCount;
  console.log(JSON.stringify({name, previews, resolvedBeforeStop, final, expected, latePreviewChanges,
    matches: !resolvedBeforeStop && latePreviewChanges === 0 && final.text === expected}));
}

async function main() {
  await probe('ordered delta and late duplicate terminal',
    [delta('请把 Markdown 文档'), delta('放到首页')], [delta('。', true), delta('。', true)], corrected);
  await probe('full snapshot revision',
    [snapshot(1, draft), snapshot(2, '请把马克笔文档')], [snapshot(3, corrected, true)], corrected);
  await probe('replayed snapshot',
    [snapshot(1, corrected), snapshot(1, corrected)], [snapshot(2, corrected, true)], corrected);
  await probe('stale snapshot after a newer revision',
    [snapshot(2, corrected), snapshot(1, draft)], [snapshot(3, corrected, true)], corrected);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
