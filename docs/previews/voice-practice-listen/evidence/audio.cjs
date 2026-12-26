'use strict';
// Read-only by default. Optional rebuild uses an isolated, already installed local synthesizer.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const dir = resolve(__dirname, '..');
const rate = 16000;
const bytes = rate * 2;
const sha = data => createHash('sha256').update(data).digest('hex');
const cut = (buf, a, b) => buf.subarray(a * bytes, b * bytes);
const line = '下周五，我会带来八家门店的记录，分清哪些反复使用，哪些只试过一次，再决定是否扩大试点。您愿意那天花二十分钟一起看吗？';
const newSpeechHash = 'e61c465136fd43d8668d8ba3fffd004dc7bfe2fc24fd4e34d796700c4fe4e5d9';
const ffmpeg = (args, input) => execFileSync('ffmpeg', ['-v', 'error', '-xerror', ...args],
  { input, maxBuffer: 6e6 });

function read(file) {
  const { streams } = JSON.parse(execFileSync('ffprobe',
    ['-v', 'error', '-show_streams', '-of', 'json', file]));
  assert.equal(streams.length, 1);
  const s = streams[0];
  assert.deepEqual([s.codec_name, s.sample_fmt, s.sample_rate, s.channels, s.bits_per_raw_sample,
    s.time_base, s.duration_ts], ['flac', 's16', '16000', 1, '16', '1/16000', 2464000]);
  const pcm = ffmpeg(['-i', file, '-f', 's16le', 'pipe:1']);
  assert.equal(pcm.length, 154 * bytes);
  console.log('%s: FLAC 154s 16000Hz mono s16 2464000 samples 4928000 bytes PCM\n  SHA256 file %s\n  SHA256 PCM  %s',
    file.split('/').pop(), sha(readFileSync(file)), sha(pcm));
  return pcm;
}

function rebuild(base, dest) {
  const py = `import ctypes as c, sys
from pathlib import Path
import espeakng_loader as loader
def check(result, expected=0):
    if result != expected:
        raise RuntimeError("unexpected eSpeak result: %s" % result)
lib = loader.load_library()
check(lib.espeak_Initialize(2, 0, str(Path(loader.get_data_path()).parent).encode(), 0), 22050)
check(lib.espeak_SetVoiceByName(b"cmn"))
check(lib.espeak_SetParameter(1, 169, 0)) # rate
check(lib.espeak_SetParameter(2, 75, 0))  # volume
@c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_int, c.c_void_p)
def collect(p, n, _):
    if p and n: sys.stdout.buffer.write(c.string_at(p, 2*n))
    return 0
lib.espeak_SetSynthCallback(collect)
msg = sys.stdin.buffer.read()
check(lib.espeak_Synth(msg, c.c_size_t(len(msg)+1), 0, 1, 0, 1 | 0x1000, None, None))
lib.espeak_Terminate()`;
  const voice = execFileSync('python3', ['-B', '-c', py], { input: line });
  assert.equal(voice.length, 330122 * 2);
  const tail = ffmpeg(['-f', 's16le', '-ar', '22050', '-ac', '1', '-i', 'pipe:0',
    '-af', 'aresample=16000:osf=flt,volume=1.05', '-f', 's16le', 'pipe:1'], voice);
  assert.equal(tail.length, 239545 * 2);
  assert.equal(sha(tail), newSpeechHash, 'different synthesized PCM; inspect toolchain before use');
  const encode = (file, parts) => ffmpeg(['-n', '-f', 's16le', '-ar', '16000', '-ac', '1',
    '-i', 'pipe:0', '-c:a', 'flac', resolve(dest, file)], Buffer.concat(parts));
  encode('manager.flac', [cut(base, 114, 126), cut(base, 0, 114), cut(base, 126, 154)]);
  encode('adjacent.flac', [cut(base, 114, 126), cut(base, 86, 101), cut(base, 0, 86),
    cut(base, 101, 114), cut(base, 126, 154)]);
  encode('investor.flac', [cut(base, 0, 139), tail, Buffer.alloc(455 * 2)]);
}

function same(name, a, b, expected) {
  assert.ok(a.equals(b), name + ': unexpected PCM');
  assert.equal(a.length, expected * 2);
  console.log('  %s: %d identical samples', name, expected);
}

function differences(name, base, result) {
  let first = -1, last = -1, count = 0;
  for (let i = 0; i < base.length; i += 2) {
    if (base.readInt16LE(i) === result.readInt16LE(i)) continue;
    if (first < 0) first = i / 2;
    last = i / 2;
    count++;
  }
  assert.ok(count > 0);
  console.log('%s differences: %d unequal samples (first %d, last %d, zero-based)', name, count, first, last);
}

function level(label, data) {
  let peak = 0, power = 0;
  for (let i = 0; i < data.length; i += 2) {
    const x = data.readInt16LE(i);
    peak = Math.max(peak, Math.abs(x));
    power += x * x;
  }
  const rms = 10 * Math.log10(power / (data.length / 2) / 32768 ** 2);
  assert.ok(peak < 32767 && rms > -40, label + ': full scale or weak signal');
  console.log('  %s: peak %d, RMS %s dBFS', label, peak, rms.toFixed(2));
}

const base = read(resolve(dir, '../voice-practice-long/sample.flac'));
assert.equal(sha(base), 'c306d85b9cf889dfb24aafb49cac137e92ba18f3472e3dcd721fd52da4cc2485');
const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--rebuild' && args[1]),
  'usage: node audio.cjs [--rebuild EMPTY_DIRECTORY]');
const dest = args[1] || dir;
if (args.length) rebuild(base, dest);
const manager = read(resolve(dest, 'manager.flac'));
const adjacent = read(resolve(dest, 'adjacent.flac'));
const investor = read(resolve(dest, 'investor.flac'));

// Match output spans directly to original, with a separate comparison between manager variants.
function checkMap(name, result, spans) {
  console.log(name + ' output <- original (PCM bytes, end exclusive)');
  for (const [a, b, from, to] of spans) {
    same(`[${a*bytes},${b*bytes}) <- [${from*bytes},${to*bytes})`,
      cut(result, a, b), cut(base, from, to), rate * (b-a));
  }
  differences(name + ' vs original', base, result);
}
checkMap('manager', manager, [[0,12,114,126], [12,126,0,114], [126,154,126,154]]);
checkMap('adjacent', adjacent, [[0,12,114,126], [12,27,86,101], [27,113,0,86],
  [113,126,101,114], [126,154,126,154]]);
same('manager/adjacent [0,12)', cut(manager,0,12), cut(adjacent,0,12), 192000);
same('manager/adjacent [113,154)', cut(manager,113,154), cut(adjacent,113,154), 656000);
differences('adjacent vs manager', manager, adjacent);
checkMap('investor', investor, [[0,139,0,139]]);
for (const [name, track, start] of [['original',base,110], ['manager',manager,122],
  ['adjacent',adjacent,122], ['investor',investor,110]]) {
  assert.ok(cut(track,start,start+4).every(x => !x));
  console.log('%s [%d,%d): 64000 zero samples', name, start, start+4);
}

function seams(name, data, points) {
  for (const t of points) {
    // Last 100 ms before each join must be digital silence. Do not fade the next word.
    const end = t * bytes;
    assert.ok(data.subarray(end - 3200, end).every(x => !x), name + ': nonzero at ' + t);
    if (t !== 154) assert.equal(data.readInt16LE(end), 0);
  }
  console.log('%s: 100ms zeros before joins/end at %s s', name, points.join(', '));
}
seams('manager', manager, [12,126,154]);
seams('adjacent', adjacent, [12,27,113,126,154]);
seams('investor', investor, [139,154]);
assert.equal(manager.readInt16LE(0), -34); // first sample of original cue 10
assert.equal(adjacent.readInt16LE(0), -34);

const tail = cut(investor, 139, 154);
assert.equal(sha(tail.subarray(0, 239545 * 2)), newSpeechHash);
assert.ok(tail.subarray(239545 * 2).every(x => !x));
let last = tail.length / 2;
while (last && tail.readInt16LE((last-1)*2) === 0) last--;
assert.equal(tail.length / 2 - last, 5542);
console.log('investor [4448000,4928000) bytes: 239545 synthesis samples + 455 zero samples');
console.log('  final silence including padding: 5542 zero samples (346.375 ms)');
console.log('  ' + line);
level('original [139,154)', cut(base,139,154));
level('replacement [139,154)', tail);
level('question [149.859,154)', cut(investor,149.859,154));
level('last syllable window [153.493,153.653)', cut(investor,153.493,153.653));
console.log('PASS: controlled PCM edits and signal checks only; no speech recognition or listener judgement.');
