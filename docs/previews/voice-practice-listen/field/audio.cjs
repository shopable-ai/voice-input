'use strict';
// node audio.cjs checks the delivered files. --build also needs macOS Tingting.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { join } = require('node:path');

const title = '周六去听鸟';
const appointment = '周六早上七点，咱们在公园东门的蓝色邮筒旁见。';
// say -r, minimum trailing pause (ms), exact spoken text. One call per paragraph.
const script = [
  [175, 400, '上回我蹲在树底下，跟一只鸟对着吹了半天口哨。'],
  [175, 740, '结果那只鸟咳嗽了两声，推着自行车从树后面出来了。'],
  [180, 380, '你第一次来听鸟，咱俩就绕个小圈。沿着湖边的石子路，慢慢走到小木桥。'],
  [175, 480, '到了桥头，往左一拐，竹林边上有条长椅。那一带人少，树还特别密。'],
  [175, 740, '坐下来，先闭上眼睛听半分钟。你猜，我当时最先听见的是什么？'],
  [175, 560, '是公交车报站。等车开走了，我才发现头顶上有只鸟，翻来覆去就唱三个音。'],
  [180, 350, '咱俩可以玩个小游戏。先挑一种好认的鸟叫，等它再响起来，就往声音传来的方向指。'],
  [175, 390, '先别睁眼啊。等我数到三，咱俩一起看，指的是不是同一棵树。'],
  [175, 550, '要是你指左边，我指右边，那就再听听。说不定有两只鸟，正在一问一答呢。'],
  [175, 780, '回去就顺着那排柳树走，又能绕回湖边。连走带坐，差不多四十分钟。'],
  [150, 700, appointment],
  [175, 590, '要是那天早上下雨，咱们就改天。我会在你出门前给你发消息。'],
  [175, 500, '对了，再听见口哨，记得先帮我看看，树后面有没有自行车。'],
];
const key = script.findIndex(([, , text]) => text === appointment);
const hz = 16000;
const bytesPerSecond = hz * 2; // mono s16le
const windowBytes = bytesPerSecond / 10;
const leadBytes = bytesPerSecond / 20; // start 50 ms before speech for seeking
const prefix = 'window.walkSample = ';
const ffmpeg = (args, input) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', ...args],
  { input, maxBuffer: 5_000_000 });

function waveform(pcm) {
  assert.equal(pcm.length % windowBytes, 0);
  const peaks = [];
  for (let start = 0; start < pcm.length; start += windowBytes) {
    let peak = 0;
    for (let i = start; i < start + windowBytes; i += 2) {
      peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
    }
    peaks.push(Math.round(100 * peak / 32768));
  }
  return peaks;
}

function render(dir, name, clips) {
  const pcm = Buffer.concat(clips.map(c => c.pcm));
  ffmpeg(['-n', '-f', 's16le', '-ar', String(hz), '-ac', '1', '-i', 'pipe:0', '-c:a', 'flac',
    '-bitexact', '-metadata', 'title=' + title, join(dir, name)], pcm);
  let offset = 0;
  const lines = clips.map(clip => {
    const start = offset;
    offset += clip.pcm.length;
    return [start / bytesPerSecond, offset / bytesPerSecond, clip.text];
  });
  return { duration: pcm.length / bytesPerSecond, lines, peaks: waveform(pcm) };
}

function build(dir) {
  const clips = script.map(([rate, pause, text], i) => {
    const aiff = join(dir, i + '.aiff');
    execFileSync('/usr/bin/say', ['-v', 'Tingting', '-r', String(rate), '-o', aiff, text]);
    const speech = ffmpeg(['-i', aiff, '-ar', String(hz), '-ac', '1', '-f', 's16le', 'pipe:1']);
    const bytes = leadBytes + speech.length + pause * bytesPerSecond / 1000;
    const pcm = Buffer.alloc(Math.ceil(bytes / windowBytes) * windowBytes);
    speech.copy(pcm, leadBytes);
    return { text, pcm };
  });
  const { duration, lines, peaks } = render(dir, 'walk.flac', clips);
  const [moved] = clips.splice(key, 1);
  const again = render(dir, 'again.flac', [moved, ...clips]);
  const data = { duration, key, lines, peaks, againLines: again.lines, againPeaks: again.peaks };
  // Keep the transcript readable without expanding the waveform to thousands of lines.
  const fields = Object.entries(data).map(([name, value]) => {
    const json = /lines$/i.test(name) ? '[\n    ' + value.map(row => JSON.stringify(row)).join(',\n    ') + '\n  ]'
      : JSON.stringify(value);
    return '  ' + JSON.stringify(name) + ': ' + json;
  });
  fs.writeFileSync(join(dir, 'walk.js'), prefix + '{\n' + fields.join(',\n') + '\n};\n');
}

function checkTrack(dir, name, duration, lines, peaks, order) {
  const file = join(dir, name);
  const { streams, format } = JSON.parse(execFileSync('ffprobe',
    ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]));
  assert.equal(streams.length, 1);
  const s = streams[0];
  assert.deepEqual([format.format_name, format.tags.title, s.codec_name, s.sample_fmt, s.sample_rate,
    s.channels, s.bits_per_raw_sample, s.time_base, s.duration_ts],
    ['flac', title, 'flac', 's16', '16000', 1, '16', '1/16000', duration * hz]);
  const pcm = ffmpeg(['-i', file, '-f', 's16le', 'pipe:1']);
  assert.equal(pcm.length, duration * bytesPerSecond);
  assert.deepEqual(peaks, waveform(pcm), name + ' peaks');
  assert.equal(lines.length, order.length);
  let previous = 0;
  const parts = lines.map(([start, end, text], i) => {
    const [, pause, expected] = script[order[i]];
    assert.deepEqual(lines[i], [previous, end, expected]);
    assert.ok(end > start && Number.isInteger(end * 10) && end <= duration);
    previous = end;
    const part = pcm.subarray(start * bytesPerSecond, end * bytesPerSecond);
    assert.ok(part.subarray(0, leadBytes).every(v => !v), text + ' start');
    assert.ok(part.subarray(-pause * bytesPerSecond / 1000).every(v => !v), text + ' end');
    let energy = 0;
    for (let j = 0; j < part.length; j += 2) {
      const x = part.readInt16LE(j);
      assert.ok(Math.abs(x) < 32767, text + ' clipping');
      energy += x * x;
    }
    const rms = 10 * Math.log10(energy / (part.length / 2) / 32768 ** 2);
    assert.ok(rms > -35, text + ' weak/silent');
    return part;
  });
  assert.equal(previous, duration);
  console.log(name, duration + ' s,', pcm.length / 2, 'samples,', peaks.length, 'peaks, PCM SHA-256',
    createHash('sha256').update(pcm).digest('hex'));
  return parts;
}

function check(dir) {
  const js = fs.readFileSync(join(dir, 'walk.js'), 'utf8');
  assert.ok(js.startsWith(prefix) && js.endsWith(';\n'));
  const data = JSON.parse(js.slice(prefix.length, -2));
  assert.deepEqual(Object.keys(data), ['duration', 'key', 'lines', 'peaks', 'againLines', 'againPeaks']);
  const { duration, lines, peaks, againLines, againPeaks } = data;
  assert.ok(duration >= 85 && duration <= 110 && lines.length >= 10 && lines.length <= 14);
  assert.equal(data.key, key);
  assert.equal(lines.filter(line => line[2] === appointment).length, 1);
  assert.ok(lines[key][0] >= 0.75 * duration);
  assert.doesNotMatch(lines.slice(0, key).map(line => line[2]).join(''), /周六|早上|七点|东门|邮筒/);
  const order = script.map((_, i) => i);
  const moved = [key, ...order.filter(i => i !== key)];
  const walk = checkTrack(dir, 'walk.flac', duration, lines, peaks, order);
  const again = checkTrack(dir, 'again.flac', duration, againLines, againPeaks, moved);
  moved.forEach((source, i) => assert.ok(walk[source].equals(again[i]), 'PCM mismatch at ' + i));
  console.log('All %d paragraphs match sample for sample. Key %d moved from %s to %s.',
    lines.length, key, lines[key].slice(0, 2).join('–'), againLines[0].slice(0, 2).join('–'));
}

const args = process.argv.slice(2);
if (!args.length) {
  check(__dirname);
} else {
  assert.deepEqual(args, ['--build'], 'usage: node audio.cjs [--build]');
  const stage = fs.mkdtempSync(join(__dirname, '.render-'));
  try {
    process.env.TMPDIR = stage;
    build(stage);
    check(stage);
    for (const file of ['walk.flac', 'again.flac', 'walk.js']) {
      fs.renameSync(join(stage, file), join(__dirname, file));
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
