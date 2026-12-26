// Exercise the mobile client against a running normal fixture, without a browser or microphone.
import assert from 'node:assert/strict';
import {get} from 'node:http';
import {streamAsr} from '../../apps/voice-input-mobile/src/streamingAsr.ts';

const port = Number(process.argv[2] ?? 18777);
assert(Number.isInteger(port) && port > 0 && port <= 65535);
const health = await new Promise((resolve, reject) => {
  const request = get({host: '127.0.0.1', port, path: '/health'}, response => {
    let body = '';
    response.on('data', chunk => { body += chunk; });
    response.on('end', () => resolve(body));
    response.on('error', reject);
  });
  request.setTimeout(2000, () => request.destroy(Error('fixture health timeout')));
  request.on('error', reject);
});
assert.equal(JSON.parse(health).status, 'fixture');
const endpoint = 'ws://127.0.0.1:' + port + '/asr';

async function check(cancel) {
  const frames = Array.from({length: 10}, () => new Uint8Array(1920));
  const previews = [];
  let stopped;
  const stream = streamAsr(endpoint, cancel ? 'cancel-07' : 'normal-07', () => frames.shift() ?? null,
    snapshot => {
      previews.push(snapshot);
      if (cancel) stream.cancel();
      else if (previews.length === 2) {
        frames.push(new Uint8Array(14));
        stream.end(19214);
      }
    }, () => {}, false, samples => { stopped = samples; });
  const timer = setTimeout(() => stream.cancel(), 5000);
  try {
    if (cancel) {
      await assert.rejects(stream.result, /stream-cancelled/);
      assert.equal(stopped, undefined);
      assert.deepEqual(previews, [{revision: 1, text: '豆包留式'}]);
      console.log('cancelled after first preview, no final');
      return;
    }
    const result = await stream.result;
    assert.deepEqual(previews, [{revision: 1, text: '豆包留式'}, {revision: 2, text: '豆包流式。'}]);
    assert.equal(stopped, 9607);
    assert.deepEqual(result, {revision: 3, text: '豆包流式。二遍识别完成。', framesSent: 9607});
    console.log({previews, stopped, result});
  } finally {
    clearTimeout(timer);
  }
}

await check(true);
await check(false);
