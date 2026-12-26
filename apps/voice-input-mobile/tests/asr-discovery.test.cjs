const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function compile(file) {
  const source = readFileSync(join(__dirname, '..', 'src', file), 'utf8');
  return ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
}

const asrRoute = {};
new Function('exports', compile('asrRoute.ts'))(asrRoute);
const loadDiscovery = new Function('exports', 'require', 'process', compile('asrDiscovery.ts'));
const directoryUrl = 'https://directory.example/asr';
const directory = services => ({ version: 1, services });
const healthy = endpoint => ({ version: 1, service: 'voice-input-asr', ready: true, endpoint });
const probe = address => 'https://' + address + '/voice-input/asr-health.json';

function setup({ replies = {}, env = {}, announced = [], wifi = true } = {}) {
  const seen = [];
  let announcements = 0;
  const modules = {
    './asrRoute': asrRoute,
    './asrBonjour': { asrBonjourAvailable: true, discoverAsrBonjour: async () => { announcements++; return directory(announced); } },
    'expo-network': {
      NetworkStateType: { WIFI: 'WIFI' },
      getNetworkStateAsync: async () => ({ isConnected: true, type: wifi ? 'WIFI' : 'CELLULAR' }),
    },
    'expo/fetch': { fetch: async (url, options) => {
      seen.push(url);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.equal(options.body, undefined);
      assert.equal(options.signal.aborted, false);
      const reply = replies[url];
      if (reply instanceof Error) throw reply;
      if (typeof reply === 'function') return reply(options.signal);
      return Response.json(reply ?? {}, { status: reply ? 200 : 404 });
    } },
  };
  const api = {};
  loadDiscovery(api, name => modules[name], { env });
  return {
    seen, announcements: () => announcements,
    search: (signal = new AbortController().signal) => api.discoverAsrServices(false, signal),
  };
}

test('fixed-port discovery checks only explicit hosts and rejects mismatched and unrelated services', async () => {
  const primary = 'wss://192.168.2.6:19467/asr';
  const harness = setup({
    env: { EXPO_PUBLIC_VOICE_ASR_LAN_HOSTS: '192.168.2.6, 192.168.2.7, 192.168.2.8, 192.168.2.9, 127.0.0.1, example.com:333', EXPO_PUBLIC_VOICE_ASR_LAN_PORT: '19467' },
    replies: {
      [probe('192.168.2.6:19467')]: healthy(primary),
      [probe('192.168.2.7:19467')]: { ...healthy('wss://192.168.2.7:19467/asr'), service: 'voice-receiver' },
      [probe('192.168.2.8:19467')]: healthy('https://192.168.2.8:19467/incorrect'),
      [probe('192.168.2.9:19467')]: healthy(primary),
    },
  });
  assert.deepEqual(await harness.search(), { services: [{ name: '192.168.2.6', endpoint: primary }] });
  assert.deepEqual(harness.seen, [6, 7, 8, 9].map(last => probe('192.168.2.' + last + ':19467')));
});

test('directory, Bonjour and fixed-port results share verification and preserve published ordering', async () => {
  const primary = 'wss://voice.lab.example:19467/asr';
  const backup = 'https://backup.lab.example/recognize';
  const harness = setup({
    env: { EXPO_PUBLIC_VOICE_ASR_DISCOVERY_URL: directoryUrl, EXPO_PUBLIC_VOICE_ASR_LAN_HOSTS: 'voice.lab.example', EXPO_PUBLIC_VOICE_ASR_LAN_PORT: '19467' },
    announced: [{ name: 'Bonjour main', endpoint: primary }, { name: 'Bonjour backup', endpoint: backup }],
    replies: {
      [directoryUrl]: directory([{ name: 'Published', endpoint: primary }, { endpoint: 'wss://voice.lab.example:19467/wrong' }]),
      [probe('voice.lab.example:19467')]: healthy(primary),
      [probe('backup.lab.example')]: healthy(backup),
    },
  });
  assert.deepEqual((await harness.search()).services, [{ name: 'Published', endpoint: primary }, { name: 'Bonjour backup', endpoint: backup }]);
  assert.deepEqual(harness.seen, [directoryUrl, probe('voice.lab.example:19467'), probe('backup.lab.example')]);
});

test('distinguishes missing Wi-Fi, directory failure, and a completed empty search', async () => {
  const lan = { EXPO_PUBLIC_VOICE_ASR_LAN_HOSTS: 'voice.lab.example', EXPO_PUBLIC_VOICE_ASR_LAN_PORT: '19467' };
  const cellular = setup({ wifi: false, env: lan });
  assert.equal((await cellular.search()).issue, 'network');
  assert.equal(cellular.announcements(), 0);
  assert.deepEqual(cellular.seen, []);
  assert.equal((await setup({ env: { EXPO_PUBLIC_VOICE_ASR_DISCOVERY_URL: directoryUrl } }).search()).issue, 'directory');
  assert.deepEqual((await setup({ env: lan }).search()).services, []);
  assert.equal((await setup({ env: lan }).search()).issue, undefined);
});

test('a cancelled fixed-port lookup never returns a late result', async () => {
  const endpoint = 'wss://voice.lab.example:19467/asr';
  const controller = new AbortController();
  let indicateStart;
  const started = new Promise(resolve => { indicateStart = resolve; });
  let deliver;
  const harness = setup({
    env: { EXPO_PUBLIC_VOICE_ASR_LAN_HOSTS: 'voice.lab.example', EXPO_PUBLIC_VOICE_ASR_LAN_PORT: '19467' },
    replies: { [probe('voice.lab.example:19467')]: signal => {
      indicateStart(signal);
      return new Promise(resolve => { deliver = () => resolve(Response.json(healthy(endpoint))); });
    } },
  });
  const result = harness.search(controller.signal);
  const probeSignal = await started;
  controller.abort();
  deliver();
  assert.equal(probeSignal.aborted, true);
  assert.deepEqual((await result).services, []);
});

test('an oversized health response stops reading the network body', async () => {
  let cancelled = false;
  const harness = setup({
    env: { EXPO_PUBLIC_VOICE_ASR_LAN_HOSTS: 'voice.lab.example', EXPO_PUBLIC_VOICE_ASR_LAN_PORT: '19467' },
    replies: { [probe('voice.lab.example:19467')]: () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(16_385)); },
      cancel() { cancelled = true; },
    }), { headers: { 'content-type': 'application/json' } }) },
  });
  assert.deepEqual((await harness.search()).services, []);
  assert.equal(cancelled, true);
});
