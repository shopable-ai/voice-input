'use strict';

const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const { ASR_DISCOVERY_PATH, createAsrDiscoveryWeb } = require('../scripts/asr-discovery-web.cjs');

const BROWSE = ['-t', '2', '-B', '_voice-asr._tcp', 'local.'];
const START = 'Browsing for _voice-asr._tcp.local.\n17:00:01.000  ...STARTING...\n';
const row = (name, index = '4', action = 'Add') =>
  '17:00:01.100  ' + action + '        2   ' + index + ' local.               _voice-asr._tcp.     ' + name + '\n';
const resolved = (index, txt) => '17:00:02.001  instance._voice-asr._tcp.local. can be reached at ignored.local.:443 (interface ' +
  index + ')\n' + txt + '\n';

function stubDnsSd(reply) {
  const calls = [];
  let active = 0;
  let peak = 0;
  const spawnProcess = (file, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    active++;
    peak = Math.max(peak, active);
    let closed = false;
    const call = {
      file,
      args,
      finish(stdout, code = 0) {
        if (closed) return;
        closed = true;
        active--;
        child.stdout.end(stdout);
        child.stderr.end();
        child.emit('close', code);
      },
      error(error) {
        child.emit('error', error);
        call.finish('', null);
      },
    };
    child.kill = signal => {
      call.signal = signal;
      queueMicrotask(() => call.finish('', null));
    };
    calls.push(call);
    queueMicrotask(() => reply(call));
    return child;
  };
  return { spawnProcess, calls, get peak() { return peak; }, get active() { return active; } };
}

async function openRoute(t, options) {
  const discovery = createAsrDiscoveryWeb({ platform: 'darwin', ...options });
  const server = http.createServer(discovery.handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await discovery.close();
    await new Promise(resolve => server.close(resolve));
  });
  const port = server.address().port;
  const request = options => new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path: ASR_DISCOVERY_PATH, ...options }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: JSON.parse(body) }));
      response.on('error', reject);
    }).on('error', reject).end();
  });
  return { close: discovery.close, port, request, server };
}

test('resolves only active local ASR advertisements and validates and dedupes TXT endpoints', async t => {
  const name = ' -ASR 麦克风.v1';
  const instanceNames = [name, 'Secure HTTP', 'Plain WS', 'Malformed', 'Spoofed TXT field', 'Duplicate TXT key', 'Missing TXT'];
  const records = [
    ' note=hello\\ endpoint=wss://decoy.example/asr EndPoint=wss://VOICE-IT.company.example:443/asr\\&live',
    ' endpoint=https://voice-it.company.example/recognize',
    ' endpoint=ws://voice-it.company.example/asr',
    ' endpoint=wss://voice-it.company.example/asr%ZZ',
    ' note=prefix\\ endpoint=wss://spoofed.example/asr',
    ' endpoint=wss://voice-it.company.example/asr endpoint=wss://other.example/asr',
    '',
  ];
  const rows = instanceNames.map(label => row(label)).join('') + row(name, '7') + row('Gone') + row('Gone', '4', 'Rmv') +
    row('Other service').replace('_voice-asr._tcp.', '_voice-foo._tcp.') + row('Other domain').replace('local.', 'example.');
  const dns = stubDnsSd(call => {
    if (call.args.includes('-B')) return call.finish(START + rows);
    const index = instanceNames.indexOf(call.args[6]);
    call.finish(resolved(call.args[1], records[index]));
  });
  const route = await openRoute(t, dns);
  const response = await route.request({ headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    version: 1,
    services: [
      { name, endpoint: 'wss://voice-it.company.example/asr&live' },
      { name: 'Secure HTTP', endpoint: 'https://voice-it.company.example/recognize' },
    ],
  });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(response.headers['access-control-allow-origin'], undefined);
  assert.ok(dns.calls.every(call => call.file === '/usr/bin/dns-sd'));
  assert.deepEqual(dns.calls.map(call => call.args), [BROWSE,
    ...instanceNames.map(label => ['-i', '4', '-t', '1', '-m', '-L', label, '_voice-asr._tcp', 'local.']),
    ['-i', '7', '-t', '1', '-m', '-L', name, '_voice-asr._tcp', 'local.'],
  ]);
});

test('shares concurrent GETs, caps lookup count and concurrency, and runs a fresh scan on the next GET', async t => {
  const rows = Array.from({ length: 25 }, (_, index) => row('Service ' + index)).join('');
  let startBrowse;
  const started = new Promise(resolve => { startBrowse = resolve; });
  const dns = stubDnsSd(call => {
    if (call === dns.calls[0]) return startBrowse(call);
    if (call.args.includes('-B')) return call.finish(START);
    call.finish(resolved(call.args[1], ' endpoint=wss://voice-it.company.example/asr'));
  });
  const route = await openRoute(t, dns);
  const first = route.request();
  const browse = await started;
  const secondAccepted = once(route.server, 'request');
  const second = route.request();
  await secondAccepted;
  browse.finish(START + rows);
  const [firstResponse, secondResponse] = await Promise.all([first, second]);
  assert.equal(firstResponse.status, 200);
  assert.deepEqual(firstResponse.body, secondResponse.body);
  assert.equal(dns.calls.length, 17);
  assert.equal(dns.peak, 8);
  assert.deepEqual((await route.request()).body, { version: 1, services: [] });
  assert.equal(dns.calls.length, 18);
});

test('rejects cross-origin requests, unrecognized hosts and non-GET methods before launching Bonjour', async t => {
  const dns = stubDnsSd(call => call.finish(START));
  const route = await openRoute(t, dns);
  for (const headers of [
    { origin: 'http://localhost:' + route.port },
    { origin: 'null' },
    { host: 'attacker.example:' + route.port },
    { 'sec-fetch-site': 'same-site' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'none' },
  ]) {
    assert.equal((await route.request({ headers })).status, 403);
  }
  const preflight = await route.request({ method: 'OPTIONS' });
  assert.equal(preflight.status, 405);
  assert.equal(preflight.headers.allow, 'GET');
  assert.equal(dns.calls.length, 0);
  const localHost = 'localhost:' + route.port;
  assert.equal((await route.request({ headers: { host: localHost, origin: 'http://' + localHost } })).status, 200);
});

test('reports unsupported platforms, missing dns-sd and oversized output as unavailable', async t => {
  const unsupported = await openRoute(t, { platform: 'linux', spawnProcess: () => assert.fail('spawned dns-sd') });
  assert.equal((await unsupported.request()).status, 503);

  const missing = stubDnsSd(call => call.error(Object.assign(new Error('missing dns-sd'), { code: 'ENOENT' })));
  const missingRoute = await openRoute(t, missing);
  assert.equal((await missingRoute.request()).status, 503);

  const oversized = stubDnsSd(call => call.finish('x'.repeat(64 * 1024 + 1)));
  const oversizedRoute = await openRoute(t, oversized);
  assert.equal((await oversizedRoute.request()).status, 503);
  assert.equal(oversized.calls[0].signal, 'SIGKILL');
});

test('enforces the subprocess deadline when dns-sd hangs', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let startBrowse;
  const started = new Promise(resolve => { startBrowse = resolve; });
  const dns = stubDnsSd(startBrowse);
  const route = await openRoute(t, dns);
  const pending = route.request();
  const child = await started;
  t.mock.timers.tick(2500);
  assert.equal((await pending).status, 503);
  assert.equal(child.signal, 'SIGKILL');
  assert.equal(dns.active, 0);
});

test('shutdown terminates active lookups and rejects later scans', async t => {
  let startLookup;
  const started = new Promise(resolve => { startLookup = resolve; });
  const dns = stubDnsSd(call => {
    if (call.args.includes('-B')) return call.finish(START + row('ASR'));
    startLookup(call);
  });
  const route = await openRoute(t, dns);
  const pending = route.request();
  const lookup = await started;
  await route.close();
  assert.equal(lookup.signal, 'SIGKILL');
  assert.equal(dns.active, 0);
  assert.equal((await pending).status, 503);
  assert.equal((await route.request()).status, 503);
  assert.equal(dns.calls.length, 2);
});
