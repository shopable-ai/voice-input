// Optional loopback integration with the actual mobile adapter. No browser or microphone.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {test} from 'node:test';
import {streamAsr} from '../../apps/voice-input-mobile/src/streamingAsr.ts';

async function startFixture(t, flags) {
  const child = spawn(process.env.PYTHON || 'python3', ['-B', 'fixture.py', '--port', '0', ...flags], {
    cwd: new URL('.', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  t.after(async () => {
    child.kill('SIGTERM');
    await exited;
  });
  for await (const line of createInterface({input: child.stdout})) {
    assert.match(line, /^fixture ws:\/\/127\.0\.0\.1:\d+\/(compare)?$/);
    return line.slice('fixture '.length);
  }
  throw Error('loopback fixture did not start');
}

for (const scenario of ['normal', 'cancel', 'failed', 'early', 'empty', 'unfinished', 'compare-only']) {
  test('streamAsr / ' + scenario, {timeout: 6000}, async t => {
    const endpoint = await startFixture(t, scenario === 'compare-only' ? ['--compare-only'] :
      ['--scenario', scenario === 'cancel' ? 'normal' : scenario]);
    const pcm = new Uint8Array(1922);
    const previews = [], stops = [], failures = [];
    let offset = 0;
    const stream = streamAsr(endpoint, 'test-05', (size, flush) => {
      if (offset === pcm.length || (!flush && offset + size > pcm.length)) return null;
      const chunk = pcm.subarray(offset, offset + size);
      offset += chunk.length;
      return chunk;
    }, snapshot => {
      previews.push(snapshot.text);
      if (scenario === 'cancel') stream.cancel();
      else if (snapshot.text === '百炼') stream.end(pcm.length);
    }, error => failures.push(error.message), false, samples => stops.push(samples));
    t.after(() => stream.cancel());
    if (scenario === 'normal') {
      assert.deepEqual(await stream.result, {revision: 4, framesSent: 961, text: '百炼，嗯，实时测试。'});
      assert.deepEqual(previews, ['白练', '百炼', '百炼，嗯，实时测试。']);
      assert.deepEqual(stops, [961]);
      assert.deepEqual(failures, []);
    } else {
      await assert.rejects(stream.result, scenario === 'cancel' ? /stream-cancelled/ : /stream-closed-before-final/);
      assert.equal(failures.length, 1);
      assert.deepEqual(stops, ['failed', 'empty', 'unfinished'].includes(scenario) ? [961] : []);
      if (scenario === 'compare-only') assert.deepEqual(previews, []);
    }
  });
}
