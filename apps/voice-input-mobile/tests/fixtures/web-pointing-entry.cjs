const assert = require('node:assert/strict');
const {execFile} = require('node:child_process');
const {createServer} = require('node:http');
const {mkdir, mkdtemp, readFile, readdir, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {extname, join, resolve, sep} = require('node:path');
const {promisify} = require('node:util');
const {chromium} = require('playwright');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./focused-web-receiver.cjs');
const {writeMicrophoneTone} = require('./microphone-tone.cjs');

const project = resolve(__dirname, '../..');
const loopback = '127.0.0.1';
const contentType = {'.html':'text/html', '.js':'application/javascript', '.wasm':'application/wasm',
  '.json':'application/json', '.png':'image/png', '.wav':'audio/wav', '.mp3':'audio/mpeg'};
const fixtureNames = ['A', 'B'];
const code = '123456'; // Fixture-only code accepted by the isolated bridge.

async function manifest(directory, prefix = '') {
  const files = {};
  for (const entry of await readdir(join(directory, prefix), {withFileTypes:true})) {
    const name = join(prefix, entry.name);
    if (entry.isDirectory()) Object.assign(files, await manifest(directory, name));
    else files[name] = sha256(await readFile(join(directory, name)));
  }
  return files;
}

// Each build owns a disk-backed export, Metro cache and loopback origin.
// sourceOverlay maps project-relative paths to absolute replacement files.
async function buildPointingApp({sourceOverlay = {}, signal} = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'voice-pointing-entry-'));
  const dist = join(dir, 'dist');
  let server;
  async function close() {
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
    await rm(dir, {recursive:true, force:true});
  }
  try {
    const cache = join(dir, 'metro-cache');
    await mkdir(cache);
    // Read overlays up front so a bad path fails before starting Metro.
    const overlayHashes = {};
    for (const [file, replacement] of Object.entries(sourceOverlay)) {
      assert.ok(file.startsWith('src/') && !file.split('/').includes('..'), file);
      assert.ok(replacement.startsWith(sep), 'Use an absolute overlay path');
      overlayHashes[file] = sha256(await readFile(replacement));
    }
    try {
      await promisify(execFile)(process.execPath, [require.resolve('expo/bin/cli'), 'export', '--platform', 'web',
        '--output-dir', dist, '--no-minify', '--max-workers', '2'], {
        cwd:project, signal, timeout:120_000, maxBuffer:4 * 1024 * 1024,
        env:{...process.env, CI:'1', EXPO_OFFLINE:'1', EXPO_NO_DOTENV:'1', EXPO_NO_TELEMETRY:'1',
          EXPO_OVERRIDE_METRO_CONFIG:join(__dirname, 'pointing-entry.metro.cjs'), POINTING_ENTRY_CACHE:cache,
          POINTING_ENTRY_OVERLAY:Object.keys(sourceOverlay).length ? JSON.stringify(sourceOverlay) : ''},
      });
    } catch (error) {
      throw new Error([error.message, error.stdout, error.stderr].filter(Boolean).join('\n'), {cause:error});
    }
    const files = await manifest(dist);
    const sources = {};
    for (const file of ['index.ts', 'src/App.tsx', 'src/PointingSetup.tsx', 'src/ComputerChoices.tsx',
      'src/useReceiverConnection.ts', 'src/pointingCommand.ts', 'src/receiverProfiles.ts', 'src/voiceRuntime.web.ts']) {
      sources[file] = overlayHashes[file] ?? sha256(await readFile(join(project, file)));
    }
    server = createServer(async (req, res) => {
      try {
        const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        const path = resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
        if (req.method !== 'GET' || !path.startsWith(dist + sep)) { res.writeHead(404).end(); return; }
        const file = await readFile(path);
        res.writeHead(200, {'Content-Type':contentType[extname(path)] ?? 'application/octet-stream',
          'Cross-Origin-Opener-Policy':'same-origin', 'Cross-Origin-Embedder-Policy':'require-corp'}).end(file);
      } catch { res.writeHead(404).end(); }
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, loopback, resolve));
    const wav = join(dir, 'microphone.wav');
    writeMicrophoneTone(wav);
    return {origin:'http://' + loopback + ':' + server.address().port, files, sources, overlayHashes, close,
      launch: options => chromium.launch({channel:process.env.VOICE_BROWSER_CHANNEL,
        ...options, args:['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + wav, ...(options?.args ?? [])]})};
  } catch (error) {
    await close();
    throw error;
  }
}

function installBridge({catalogue, paired, origin, code}) {
  const audit = {bridge:[], checkResponses:[], directions:[], command:[], writes:[], microphone:0};
  const fixture = window.pointingEntry = {audit, bindings:paired.map(key => catalogue[key]),
    selected:paired[0] ?? null, points:[], result:'', deferDecode:false, checks:{}};
  const log = (action, row) => audit.bridge.push({action, ...(row && {address:row.address,
    targetDeviceId:row.targetDeviceId, pairingEpoch:row.pairingEpoch, deviceName:row.deviceName})});
  const find = (id, epoch) => fixture.bindings.find(row => row.targetDeviceId === id && row.pairingEpoch === epoch);
  const copy = row => row ? structuredClone(row) : null;
  const keyFor = row => Object.keys(catalogue).find(key => catalogue[key].targetDeviceId === row?.targetDeviceId);
  const receiver = {
    async getBinding() { return copy(fixture.bindings.find(row => keyFor(row) === fixture.selected)); },
    async getStoredPairingEpoch() { return (await receiver.getBinding())?.pairingEpoch ?? null; },
    async listBindings() { return structuredClone(fixture.bindings); },
    async checkBinding(id, epoch) {
      const row = find(id, epoch);
      if (!row) { log('unpaired', {targetDeviceId:id, pairingEpoch:epoch}); return null; }
      log('check', row);
      const override = fixture.checks[keyFor(row)];
      if (override === 'delay') {
        await new Promise(resolve => { fixture.finishCheck = resolve; });
      }
      const response = override === 'offline' ? {...row, online:false, receiveReady:false, applyReady:false} :
        override === 'generation' ? {...row, pairingEpoch:'00000000-0000-4000-8000-000000000001'} : row;
      audit.checkResponses.push({targetDeviceId:id, requestedEpoch:epoch, returnedEpoch:response.pairingEpoch,
        address:response.address, online:response.online});
      return copy(response);
    },
    async selectBinding(id, epoch) {
      const row = find(id, epoch);
      if (!row) return null;
      log('select', row);
      fixture.selected = keyFor(row);
      return copy(row);
    },
    async discover() { log('discover'); return []; },
    async reuseBinding(address) {
      log('inspect', {address});
      return copy(fixture.bindings.find(row => row.address === address));
    },
    async pair(address, enteredCode) {
      const key = Object.keys(catalogue).find(key => catalogue[key].address === address);
      log('pair', key && catalogue[key]);
      if (!key || enteredCode !== code || fixture.bindings.some(row => keyFor(row) === key)) {
        throw Object.assign(Error('Fixture pairing refused'), {code:'incorrect-code'});
      }
      fixture.bindings.push(catalogue[key]);
      fixture.selected = key;
      return copy(catalogue[key]);
    },
    cancelPairing() { return false; },
    async revokeBinding(id, epoch) {
      log('revoke', find(id, epoch));
      throw Error('Unexpected revoke');
    },
    async sampleDirection() {
      const direction = fixture.points.shift();
      audit.directions.push(direction ?? null);
      if (!direction) throw Error('No fixture direction queued');
      return direction;
    },
    async exchangeOnce(json) {
      const request = JSON.parse(json);
      const row = find(request.targetDeviceId, request.pairingEpoch);
      if (!row) throw Error('Exchange for unknown pairing');
      log('exchange', row);
      const controller = new AbortController();
      exchanges.set(request.attemptId, controller);
      try {
        const response = await fetch(origin + '/__receiver/' + keyFor(row) + '/voice-input/receiver/exchange', {
          method:'POST', headers:{'Content-Type':'application/json'}, body:json, signal:controller.signal,
        });
        if (!response.ok) throw Error('Fixture receiver: ' + response.status);
        return await response.json();
      } finally { exchanges.delete(request.attemptId); }
    },
    cancelExchange(id) { exchanges.get(id)?.abort(); return exchanges.has(id); },
  };
  const exchanges = new Map();
  fixture.modules = {VoiceReceiverNative:receiver, VoiceOfflineNative:{
    async prepare() { audit.command.push('prepare'); },
    async recognize(bytes) {
      if (!(bytes instanceof Uint8Array) || bytes.length !== 4 || !bytes.some(Boolean)) throw Error('Missing command PCM');
      audit.command.push('decode');
      const value = fixture.result;
      if (fixture.deferDecode) await new Promise(resolve => { fixture.finishDecode = resolve; });
      return value;
    },
    async cancel() { audit.command.push('cancel'); },
  }};
  fixture.CommandAudioStream = class {
    handlers = {};
    addListener(name, callback) {
      this.handlers[name] = callback;
      return {remove:() => delete this.handlers[name]};
    }
    async start() {
      this.isStreaming = true;
      audit.command.push('start');
      this.handlers.audioStreamBuffer({data:Uint8Array.of(1, 2, 3, 4).buffer, channels:1, sampleRate:16000});
    }
    stop() { this.isStreaming = false; audit.command.push('stop'); }
    release() { audit.command.push('release'); }
  };
  if (navigator.mediaDevices?.getUserMedia) {
    const microphone = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = function (...args) {
      audit.microphone++;
      return microphone.apply(this, args);
    };
  }
  // Observe the real SQLite worker settings writes without modifying arguments or results.
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (message, ...args) {
    const data = message?.data;
    if (message?.type === 'run') for (const value of Object.values(data?.bindParams ?? {})) {
      if (typeof value === 'string' && value.startsWith('{') && value.includes('"asrGrant"')) {
        audit.writes.push(JSON.parse(value));
      }
    }
    return post.call(this, message, ...args);
  };
}

// Layout callers can pre-enroll IDs with paired: [], ['A'], or ['B', 'A'].
// Passing [] also permits real App pairing form interactions against the fake bridge.
async function openPointingApp(browser, app, {paired = [], viewport = {width:390, height:844},
  deviceNames = {}, readback = false, prepare} = {}) {
  const {origin} = app;
  const context = await browser.newContext({viewport, locale:'zh-CN', hasTouch:true, serviceWorkers:'block'});
  const errors = [], blocked = [], timeline = [], receivers = {};
  try {
    await context.grantPermissions(['microphone'], {origin});
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && route.request().method() === 'GET' && !url.pathname.startsWith('/__receiver/')) return route.continue();
      blocked.push({method:route.request().method(), url:url.href});
      return route.abort();
    });
    await context.routeWebSocket('**/*', socket => { blocked.push({method:'WebSocket', url:socket.url()}); socket.close(); });
    for (const [directory, field] of [['asr', 'services'], ['receiver', 'candidates']]) {
      await context.route(origin + '/voice-input/' + directory + '-discovery.json', route =>
        route.fulfill({json:{version:1, [field]:[]}}));
    }
    const catalogue = {};
    for (const [i, key] of fixtureNames.entries()) {
      const receiver = receivers[key] = await installFocusedReceiver(context, origin + '/__receiver/' + key, timeline, errors);
      Object.assign(receiver.binding, {address:'192.0.2.' + (11 + i) + ':8088', deviceName:deviceNames[key] ?? '电脑 ' + key});
      catalogue[key] = receiver.binding;
      if (readback) {
        receiver.target.text = '前' + key + '旧后';
        receiver.target.start = 2;
        receiver.target.end = 3;
        receiver.control.text = '独立对照 ' + key;
        await installBrowserFields(await context.newPage(), receiver);
      }
    }
    await context.addInitScript(installBridge, {catalogue, paired, origin, code});
    await prepare?.(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error));
    await page.goto(origin, {timeout:30_000});
    await page.getByTestId('app-toolbar').waitFor();
    await page.getByTestId('cloud-local').and(page.locator(':not([aria-disabled="true"])')).waitFor();
    assert.ok(await page.evaluate(() => crossOriginIsolated));
    return {context, page, receivers, catalogue, errors, blocked, timeline, code,
      audit: () => page.evaluate(() => pointingEntry.audit), close: () => context.close()};
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function openConnection(page, entry) {
  const button = (parent, name) => parent.getByRole('button', {name, exact:true});
  const settings = entry === 'settings';
  await button(page.getByTestId('app-toolbar'), settings ? '打开设置' : '更多操作').click();
  const parent = page.getByRole('dialog', {name:settings ? '设置' : '更多操作', exact:true});
  await button(parent, '电脑连接').click();
  const sheet = settings ? parent : page.getByRole('dialog', {name:'电脑连接', exact:true});
  await button(sheet, '手动添加').waitFor();
  return sheet;
}

module.exports = {buildPointingApp, openPointingApp, openConnection};
