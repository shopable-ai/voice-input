// Exercise the actual mobile transport against a running loopback fixture.
import assert from 'node:assert/strict';
import {streamAsr} from '../../apps/voice-input-mobile/src/streamingAsr.ts';

const port = Number(process.argv[2] ?? 18808);
assert(Number.isInteger(port) && port > 0 && port <= 65535);
const host = '127.0.0.1:' + port;
const health = await fetch('http://' + host + '/health', {
  redirect: 'error', signal: AbortSignal.timeout(3000),
}).then(response => response.json());
assert(health.status === 'ok' && health.mode === '2pass' && health.fixture === true);
assert(['revise', 'silence', 'short', 'fail'].includes(health.scenario));

async function attempt(cancel) {
  const chunk = 19200;
  const pcm = new Uint8Array(2 * chunk + 2).fill(7);
  let offset = 0, available = chunk, stoppedAt;
  const drafts = [];
  const stream = streamAsr('ws://' + host + '/asr', cancel ? 'cancel' : 'finish',
    (size, flush) => {
      const end = Math.min(offset + size, flush ? pcm.length : available);
      if (end <= offset) return null;
      const frame = pcm.subarray(offset, end);
      offset = end;
      return frame;
    },
    snapshot => {
      drafts.push(snapshot);
      if (cancel) stream.cancel();
      else if (drafts.length === 1) {
        available = 2 * chunk;
        stream.pump();
      } else stream.end(pcm.length);
    },
    () => {}, false, samples => { stoppedAt = samples; });
  const timer = setTimeout(() => stream.cancel(), 5000);
  try {
    if (cancel) await assert.rejects(stream.result, /stream-cancelled/);
    else if (['short', 'fail'].includes(health.scenario)) {
      await assert.rejects(stream.result, /stream-closed-before-final/);
    } else {
      const text = health.scenario === 'silence' ? '' : '今天测试语后输入法二遍识别。';
      assert.deepEqual(await stream.result, {revision: 3, text, framesSent: 19201});
    }
    assert.deepEqual(drafts, [
      {revision: 1, text: '今天测试语候'},
      {revision: 2, text: '今天测试语后输入法'},
    ].slice(0, cancel ? 1 : 2));
    assert.equal(stoppedAt, cancel ? undefined : 19201);
  } finally {
    clearTimeout(timer);
    stream.cancel();
  }
}

await attempt(true);
await attempt(false);
console.log('PASS streamAsr.ts', health.scenario, 'cancel + snapshots + one-sample tail');
