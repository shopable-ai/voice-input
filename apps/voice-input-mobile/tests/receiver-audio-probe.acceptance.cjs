// Run with a local Playwright installation. The server and Chrome profile are temporary.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');
const {installReceiverProbe, beginDelivery, checkDelivery} = require('./fixtures/receiver-feedback.cjs');

const cue = readFileSync(join(__dirname, '../assets/sounds/voice-computer.wav'));
const silence = Buffer.from(cue);
for (let offset = 12; offset + 8 <= silence.length;) {
  const size = silence.readUInt32LE(offset + 4);
  if (silence.toString('ascii', offset, offset + 4) === 'data') {
    silence.fill(0, offset + 8, offset + 8 + size);
    break;
  }
  offset += 8 + size + (size % 2);
}
assert.notDeepEqual(silence, cue);

test('Chrome samples each receiver cue even when the page misses its entire playback', {timeout:30000}, async t => {
  const server = createServer((req, res) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/voice-computer.wav') {
      res.writeHead(200, {'Content-Type':'audio/wav'}).end(url.searchParams.has('silence') ? silence : cue);
    } else res.writeHead(200, {'Content-Type':'text/html'}).end('<button>Play</button>');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await chromium.launch({channel:process.env.VOICE_BROWSER_CHANNEL ?? 'chrome'});
  t.after(() => browser.close());
  t.diagnostic('Chrome ' + browser.version());
  const page = await browser.newPage();
  await page.addInitScript(installReceiverProbe);
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.evaluate(async () => {
    if (!crossOriginIsolated) throw new Error('Expected a cross-origin isolated page');
    const load = async url => {
      const audio = new Audio(url);
      await new Promise((resolve, reject) => {
        audio.addEventListener('canplaythrough', resolve, {once:true});
        audio.addEventListener('error', reject, {once:true});
      });
      return audio;
    };
    window.probeCue = await load('/voice-computer.wav');
    window.probeSilence = await load('/voice-computer.wav?silence');
  });

  for (const {name, audible, ...options} of [
    {name:'ordinary playback', audible:true},
    {name:'same player, 500 ms stall', audible:true, stall:500},
    {name:'same player, 1000 ms stall', audible:true, stall:1000},
    {name:'true silent PCM', audible:false, silent:true, expectedZero:true},
    {name:'same player below peak threshold', audible:false, volume:0.002},
    {name:'same player muted', audible:false, muted:true, expectedZero:true},
    {name:'same player volume zero', audible:false, volume:0, expectedZero:true},
    {name:'same player unmuted again', audible:true},
  ]) await t.test(name, async t => {
    const mark = await beginDelivery(page);
    await page.evaluate(({stall=0, silent=false, muted=false, volume=1}) => {
      const audio = silent ? window.probeSilence : window.probeCue;
      document.querySelector('button').onclick = () => {
        audio.currentTime = 0;
        audio.muted = muted;
        audio.volume = volume;
        if (stall) audio.addEventListener('play', () => {
          const start = performance.now();
          while (performance.now() - start < stall) {} // Let audio render while DOM events wait.
        }, {once:true});
        void audio.play();
      };
    }, options);
    await page.getByRole('button', {name:'Play'}).click();
    await page.waitForFunction(index => window.receiverEvents.audio[index]?.ended, mark.audio, {timeout:5000});
    const row = await page.evaluate(index => window.receiverEvents.audio[index], mark.audio);
    t.diagnostic(JSON.stringify(row));
    assert.equal(row.probeError, undefined);
    if (audible) {
      await checkDelivery(page, mark, 'computer');
      if (options.stall) {
        assert.ok(row.playing - row.request >= options.stall - 20, 'Expected the playing event to wait');
        assert.ok(row.ended - row.playing < 100, 'Expected playing and ended to arrive together');
      }
    } else {
      // The expected cue really ended. The only rejection should be the audio evidence.
      await assert.rejects(checkDelivery(page, mark, 'computer'), {code:'ERR_ASSERTION', message:JSON.stringify(row)});
      assert.ok(row.peak <= 0.001);
      if (options.expectedZero) assert.equal(row.peak, 0);
      if (options.volume) assert.ok(row.peak > 0, 'Expected some signal below the threshold');
    }
  });
});
