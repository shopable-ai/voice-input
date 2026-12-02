import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const hostname = '127.0.0.1';
const port = Number(process.env.GAMEJOYPAD_PREVIEW_PORT || 18766);
const asr = process.env.GAMEJOYPAD_ASR_URL || 'http://127.0.0.1:18765';
const maxBytes = 12 * 1024 * 1024;
const execute = promisify(execFile);
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/sample.wav', ['sample.wav', 'audio/wav']],
  ['/v2/', ['v2/index.html', 'text/html; charset=utf-8']],
  ['/v2/index.html', ['v2/index.html', 'text/html; charset=utf-8']],
  ['/v2/styles.css', ['v2/styles.css', 'text/css; charset=utf-8']],
  ['/v2/markdown.js', ['v2/markdown.js', 'text/javascript; charset=utf-8']],
  ['/v2/app.js', ['v2/app.js', 'text/javascript; charset=utf-8']],
]);

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

function audioFormat(input) {
  if (input.length < 12) throw new Error('empty');
  if (input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (input.toString('ascii', 4, 8) === 'ftyp') return 'mov';
  if (input.readUInt32BE(0) === 0x1a45dfa3) return 'matroska';
  if (input.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  throw new Error('unsupported');
}

async function wav(input) {
  const format = audioFormat(input);
  const folder = await mkdtemp(join(tmpdir(), 'gamejoypad-'));
  try {
    const source = join(folder, 'recording');
    const output = join(folder, 'recording.wav');
    await writeFile(source, input, { mode: 0o600 });
    // A seekable file also supports MP4 containers whose metadata follows the audio.
    await execute('ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file',
      '-f', format, '-i', source, '-vn', '-t', '61', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', output,
    ], { timeout: 10_000 });
    return await readFile(output);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function health(response) {
  try {
    const upstream = await fetch(new URL('/health', asr), { signal: AbortSignal.timeout(3000) });
    const result = await upstream.json();
    if (!upstream.ok || result.status !== 'ok' || !result.models?.includes('zh')) throw new Error('unavailable');
    json(response, 200, { status: 'ok', language: 'zh' });
  } catch {
    json(response, 503, { status: 'offline', error: 'Mac96 未连接。页面可使用示例模式。' });
  }
}

async function recognize(request, response) {
  const origin = request.headers.origin;
  if (origin && origin !== 'http://' + request.headers.host) {
    return json(response, 403, { error: '请从本机预览页面提交录音。' });
  }
  if (request.headers['sec-fetch-site'] === 'cross-site') {
    return json(response, 403, { error: '请从本机预览页面提交录音。' });
  }
  if (Number(request.headers['content-length']) > maxBytes) {
    request.resume();
    return json(response, 413, { error: '录音太大，请缩短后重试。' });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      request.resume();
      return json(response, 413, { error: '录音太大，请缩短后重试。' });
    }
    chunks.push(chunk);
  }
  let audio;
  try {
    if (!size) throw new Error('empty');
    audio = await wav(Buffer.concat(chunks, size));
    if (audio.length < 1000) throw new Error('empty');
  } catch (error) {
    const missing = error.code === 'ENOENT';
    return json(response, missing ? 503 : 422, { error: missing ? '本机找不到 FFmpeg。' : '无法读取这段录音，请重试。' });
  }
  try {
    const form = new FormData();
    form.set('lang', 'zh');
    form.set('audio', new Blob([audio], { type: 'audio/wav' }), 'recording.wav');
    const upstream = await fetch(new URL('/recognize', asr), { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
    if (!upstream.ok) throw new Error('recognize');
    const result = await upstream.json();
    if (typeof result.text !== 'string') throw new Error('invalid');
    json(response, 200, { text: result.text });
  } catch {
    json(response, 502, { error: 'Mac96 未返回转写，请检查连接后再试。' });
  }
}

const server = createServer(async (request, response) => {
  try {
    const path = request.url?.split('?', 1)[0];
    if (request.method === 'GET' && path === '/api/health') return await health(response);
    if (request.method === 'POST' && path === '/api/recognize') return await recognize(request, response);
    const asset = files.get(path);
    if ((request.method === 'GET' || request.method === 'HEAD') && asset) {
      const file = await readFile(new URL(asset[0], import.meta.url));
      const body = asset[0] === 'index.html'
        ? Buffer.from(file.toString().replace('data-recognition="demo"', 'data-recognition="live"'))
        : file;
      response.writeHead(200, { 'Content-Type': asset[1], 'Content-Length': body.length, 'Cache-Control': 'no-cache' });
      return response.end(request.method === 'HEAD' ? undefined : body);
    }
    json(response, 404, { error: '页面不存在。' });
  } catch {
    if (!response.headersSent) json(response, 500, { error: '预览服务遇到错误，请重试。' });
    else response.end();
  }
});
server.listen(port, hostname, () => console.log('GameJoyPad · http://' + hostname + ':' + port));
