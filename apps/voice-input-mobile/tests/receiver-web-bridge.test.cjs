'use strict';

const assert = require('node:assert/strict');
const { execFile, spawn } = require('node:child_process');
const { createHash, randomUUID, X509Certificate } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { tmpdir } = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { test } = require('node:test');
const tls = require('node:tls');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const vm = require('node:vm');
const { bindingView, createReceiverWebBridge, isReceiverBridgeRoute } = require('../scripts/receiver-web-bridge.cjs');

const run = promisify(execFile);
const base = '/voice-input/receiver/';
const segments = '/v1/voice-input/segments';
const receiverDir = path.resolve(__dirname, '../../desktop-receiver');

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections?.();
    return new Promise(resolve => server.close(resolve));
  });
  return '127.0.0.1:' + server.address().port;
}

async function bridgeServer(t, fixtureEndpoint) {
  const bridge = createReceiverWebBridge({ fixtureEndpoint });
  t.after(() => bridge.close());
  const address = await listen(t, http.createServer((request, response) => {
    assert.equal(isReceiverBridgeRoute(request.url), true);
    void bridge.handle(request, response);
  }));
  const origin = 'http://' + address;
  return (op, body = {}, opts = {}) => new Promise((resolve, reject) => {
    const headers = { Origin: origin, 'Content-Type': 'application/json', ...opts.headers };
    if (opts.cookie) headers.Cookie = opts.cookie;
    const bytes = opts.raw ?? JSON.stringify(body);
    const req = http.request(origin + base + op, { method: opts.method ?? 'POST', headers, signal: opts.signal }, res => {
      res.setEncoding('utf8');
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(bytes);
  });
}

async function realReceiver(t, dir, openDesk = false) {
  const executable = path.join(dir, process.platform === 'win32' ? 'receiver.exe' : 'receiver');
  await run('go', ['build', '-mod=readonly', '-o', executable, './cmd/desktop-receiver'], {
    cwd: receiverDir, timeout: 60000, env: { ...process.env, CGO_ENABLED: '0' },
  });
  const flags = ['-dev-loopback', '-no-bonjour', '-name', 'Bridge fixture · 测试电脑'];
  if (openDesk) flags.push('-enable-opendesk-external');
  const child = spawn(executable, flags);
  t.after(async () => {
    if (child.exitCode === null) {
      const exit = once(child, 'exit');
      child.kill('SIGTERM');
      await exit;
    }
  });
  const lines = readline.createInterface({ input: child.stdout });
  const [endpointLine, launchLine] = await (async () => {
    const first = [];
    for await (const line of lines) {
      first.push(line);
      if (first.length === 2) return first;
    }
    throw Error('receiver did not start');
  })();
  const endpoint = endpointLine.split('https://')[1];
  const adapterFile = openDesk && launchLine.split('OpenDesk adapter file: ')[1];
  const management = openDesk ? await readFile(path.join(path.dirname(adapterFile), '.management-url'), 'utf8')
    : launchLine.slice(launchLine.indexOf('http://'));
  const [adminOrigin, adminToken] = management.split('/#');
  const admin = async (route, body) => {
    const response = await fetch(adminOrigin + route, {
      method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + adminToken, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  return { endpoint, admin, adapterFile };
}

async function fingerprintFor(endpoint) {
  const socket = tls.connect({ host: '127.0.0.1', port: Number(endpoint.split(':')[1]), rejectUnauthorized: false, minVersion: 'TLSv1.3' });
  try {
    await once(socket, 'secureConnect');
    const publicKey = new X509Certificate(socket.getPeerCertificate().raw).publicKey;
    return createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
  } finally { socket.destroy(); }
}

async function relay(t, initialEndpoint) {
  const sockets = new Set();
  let target = initialEndpoint;
  let nextConnection;
  const server = net.createServer(socket => {
    const callback = nextConnection;
    nextConnection = undefined;
    callback?.();
    const upstream = net.connect(Number(target.split(':')[1]), '127.0.0.1');
    for (const stream of [socket, upstream]) {
      sockets.add(stream);
      stream.on('error', () => {});
      stream.on('close', () => {
        sockets.delete(stream);
        socket.destroy();
        upstream.destroy();
      });
    }
    upstream.pipe(socket).pipe(upstream);
  });
  const address = await listen(t, server);
  t.after(() => { for (const socket of sockets) socket.destroy(); });
  return {
    address,
    pointAt: endpoint => { target = endpoint; },
    onNextConnection: callback => { nextConnection = callback; },
  };
}

test('web automatic pairing finishes immediately with the request ID and delays only recovery retries', async () => {
  const ts = require('typescript');
  const source = await readFile(path.join(__dirname, '../src/receiverWeb.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const requestId = randomUUID();
  const receiver = { address: '192.168.28.244:48448', pin: 'a'.repeat(64), deviceId: randomUUID() };
  const binding = { state: 'ACTIVE', pairingEpoch: randomUUID() };
  const calls = [], events = [];
  let finishCount = 0;
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, AbortSignal, setTimeout: callback => { events.push('delay'); queueMicrotask(callback); },
    fetch: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body), signal: options.signal });
      assert.equal(options.credentials, 'same-origin');
      options.signal.throwIfAborted();
      events.push(url.slice(base.length));
      const body = url.endsWith('/auto-start') ? { requestId }
        : ++finishCount === 1 ? { state: 'PENDING' } : { binding };
      return Response.json(body);
    },
  });
  const abort = new AbortController();
  const result = await exports.pairDiscoveredReceiver(receiver, abort.signal);
  assert.deepEqual(result, binding);
  assert.deepEqual(events, ['auto-start', 'auto-finish', 'delay', 'auto-finish']);
  assert.deepEqual(calls.map(({ url, body }) => [url, body]), [
    [base + 'auto-start', receiver], [base + 'auto-finish', { requestId }], [base + 'auto-finish', { requestId }],
  ]);
  calls.length = 0;
  abort.abort();
  await assert.rejects(exports.pairDiscoveredReceiver(receiver, abort.signal), { name: 'AbortError' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, true);
});

async function autoPairingReceiver(t, dir) {
  const deviceId = randomUUID(), requestId = randomUUID(), epoch = randomUUID();
  const scopes = ['receive', 'query', 'cancel', 'self_revoke'];
  let open = true, action = 'allow', started, proof, committed = false, starts = 0, finishes = 0, healthChecks = 0;
  const fixture = await alternateTLS(t, dir, null, async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.url === '/v1/device/info') {
      assert.equal(req.headers.authorization, undefined);
      return send(200, { version: 1, deviceId, name: 'Auto fixture', pairingOpen: true, autoPairingOpen: open });
    }
    if (req.url === '/v1/health') {
      healthChecks++;
      if (typeof action === 'function') await action();
      if (action === 'lost-and-offline') return send(503, {});
      const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
      if (!committed || !token) return send(401, {});
      assert.equal(createHash('sha256').update(token, 'utf8').digest('hex'), started.tokenDigest);
      if (action === 'revoked') return send(403, {});
      return send(200, { version: 1, deviceId, senderId: started.senderId, pairingEpoch: epoch,
        receiveReady: true, applyReady: false, ...(typeof action === 'object' ? action : {}) });
    }
    assert.equal(req.headers.authorization, undefined);
    let json = '';
    for await (const chunk of req) json += chunk;
    const body = JSON.parse(json);
    if (req.url === '/v1/pairing/auto/start') {
      starts++;
      if (!open) return send(410, {});
      assert.deepEqual(Object.keys(body).sort(), ['name', 'nonce', 'senderId', 'targetDeviceId', 'tokenDigest', 'version']);
      assert.equal(body.version, 1);
      assert.equal(body.name, 'Yulian Web');
      assert.equal(body.targetDeviceId, deviceId);
      assert.match(body.senderId, /^[a-f0-9-]{36}$/);
      assert.match(body.tokenDigest, /^[a-f0-9]{64}$/);
      const nonce = Buffer.from(body.nonce, 'base64url');
      assert.equal(nonce.length, 32);
      assert.equal(nonce.toString('base64url'), body.nonce);
      proof = req.socket.exportKeyingMaterial(32, 'EXPORTER-OpenDesk-Auto-Pairing-v1', nonce);
      started = body;
      return send(200, { version: 1, requestId: action === 'bad-request-id' ? 'invalid' : requestId });
    }
    assert.equal(req.url, '/v1/pairing/auto/finish');
    finishes++;
    assert.deepEqual(body, { version: 1, requestId, proof: proof.toString('base64url') });
    if (typeof action === 'number') return send(action, {});
    if (action === 'pending') return send(202, { state: 'PENDING' });
    if (action === 'lost' || action === 'lost-and-offline') {
      committed = true;
      req.socket.destroy();
      return;
    }
    committed = action === 'allow';
    return send(200, { version: 1, state: 'ACTIVE', senderId: started.senderId,
      targetDeviceId: deviceId, pairingEpoch: epoch, scopes: committed ? scopes : ['receive'] });
  });
  return { ...fixture, deviceId, requestId, epoch, starts: () => starts, finishes: () => finishes, healthChecks: () => healthChecks,
    setOpen: value => { open = value; }, setAction: value => { action = value; } };
}

test('automatic pairing uses pinned TLS, keeps credentials out of the browser and preserves an active binding on failure', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'voice-auto-bridge-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const first = await autoPairingReceiver(t, dir);
  const second = await autoPairingReceiver(t, dir);
  const call = await bridgeServer(t, [first.endpoint, second.endpoint]);
  const preview = await call('inspect', { address: first.endpoint, deviceId: first.deviceId });
  const opts = { cookie: preview.headers['set-cookie'][0].split(';')[0] };
  const start = fixture => ({ address: fixture.endpoint, pin: preview.body.pin, deviceId: fixture.deviceId });
  assert.equal(preview.body.autoPairingOpen, true);
  const wrong = await call('auto-start', { ...start(first), deviceId: second.deviceId }, opts);
  assert.equal(wrong.status, 403);
  assert.equal(first.starts(), 0);
  const started = await call('auto-start', start(first), opts);
  assert.equal(started.status, 200);
  assert.deepEqual(started.body, { requestId: first.requestId });
  assert.deepEqual((await call('auto-start', start(first), opts)).body, started.body);
  assert.equal(first.starts(), 1);
  assert.equal((await call('auto-finish', { requestId: randomUUID() }, opts)).status, 410);
  assert.equal((await call('auto-finish', { requestId: first.requestId, proof: 'x'.repeat(43) }, opts)).status, 400);
  assert.equal((await call('binding', {}, opts)).body, null);
  const accepted = (await call('auto-finish', { requestId: first.requestId }, opts)).body;
  assert.deepEqual(Object.keys(accepted), ['binding']);
  assert.equal(accepted.binding.state, 'ACTIVE');
  assert.equal(accepted.binding.pairingEpoch, first.epoch);
  assert.equal(accepted.binding.online, true);
  assert.equal(accepted.binding.token, undefined);
  assert.deepEqual((await call('binding', {}, opts)).body, accepted.binding);
  const reused = await call('inspect', { address: first.endpoint }, opts);
  assert.equal(reused.body.binding.pairingEpoch, first.epoch);
  assert.deepEqual((await call('auto-start', start(first), opts)).body, accepted);
  assert.equal(first.starts(), 1);

  second.setOpen(false);
  const closedPreview = await call('inspect', { address: second.endpoint }, opts);
  assert.equal(closedPreview.body.autoPairingOpen, false);
  assert.equal(closedPreview.body.pairingOpen, true);
  const secondStart = { ...start(second), pin: closedPreview.body.pin };
  assert.equal((await call('auto-start', secondStart, opts)).status, 410);
  assert.equal(second.starts(), 0);
  second.setOpen(true);
  await call('inspect', { address: second.endpoint }, opts);
  second.setAction('bad-request-id');
  assert.equal((await call('auto-start', secondStart, opts)).status, 502);
  second.setAction('allow');
  for (const [action, status] of [['pending', 502], [410, 410], [403, 403], [409, 409], [429, 429], ['bad-scopes', 502]]) {
    assert.equal((await call('auto-start', secondStart, opts)).status, 200);
    second.setAction(action);
    assert.equal((await call('auto-finish', { requestId: second.requestId }, opts)).status, status);
    assert.equal((await call('binding', {}, opts)).body.pairingEpoch, first.epoch);
  }
  assert.equal(second.healthChecks(), 0);
  assert.equal((await call('auto-start', secondStart, opts)).status, 200);
  const previousFinishes = second.finishes(), starts = second.starts();
  second.setAction('lost-and-offline');
  for (let attempt = 0; attempt < 2; attempt++) {
    const pending = await call('auto-finish', { requestId: second.requestId }, opts);
    assert.deepEqual(pending.body, { state: 'PENDING' });
    assert.equal((await call('binding', {}, opts)).body.pairingEpoch, first.epoch);
  }
  second.setAction('allow');
  const recovered = (await call('auto-finish', { requestId: second.requestId }, opts)).body.binding;
  assert.equal(recovered?.state, 'ACTIVE');
  assert.equal(recovered.pairingEpoch, second.epoch);
  assert.equal(recovered.online, true);
  assert.equal(second.healthChecks(), 3);
  assert.equal(second.starts(), starts);
  assert.equal(second.finishes(), previousFinishes + 1);
  assert.deepEqual((await call('binding', {}, opts)).body, recovered);
});

test('PC05/09 reuses an automatic pairing with the switch closed and never silently repairs denied credentials', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'voice-auto-relocate-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const receiver = await autoPairingReceiver(t, dir);
  const original = await relay(t, receiver.endpoint);
  const call = await bridgeServer(t, [original.address, receiver.endpoint]);
  const deviceId = receiver.deviceId;
  const preview = await call('inspect', { address: original.address, deviceId });
  const session = { cookie: preview.headers['set-cookie'][0].split(';')[0] };
  const pin = preview.body.pin;
  const { requestId } = (await call('auto-start', { address: original.address, deviceId, pin }, session)).body;
  const { binding } = (await call('auto-finish', { requestId }, session)).body;
  assert.equal(binding.online, true);
  original.pointAt('127.0.0.1:0');
  receiver.setOpen(false);
  const address = receiver.endpoint;
  const tap = () => call('inspect', { address, deviceId }, session);
  const refresh = () => call('binding', { addresses: [original.address, address, address] }, session);
  for (const field of ['senderId', 'deviceId', 'pairingEpoch']) {
    receiver.setAction({ [field]: randomUUID() });
    const failed = (await refresh()).body;
    assert.equal(failed.online, false);
    assert.equal(failed.address, original.address);
    assert.equal(failed.pairingEpoch, binding.pairingEpoch);
    assert.deepEqual((await tap()).body, { error: 'identity-mismatch' });
    assert.equal((await call('binding', {}, session)).body.address, original.address);
  }
  receiver.setAction('allow');
  const moved = { ...binding, address };
  assert.deepEqual((await tap()).body.binding, moved);
  assert.deepEqual((await call('binding', {}, session)).body, moved);
  const start = () => call('auto-start', { address, deviceId, pin }, session);
  assert.deepEqual((await start()).body, { binding: moved });
  receiver.setOpen(true);
  receiver.setAction('revoked');
  const denied = (await tap()).body;
  assert.equal(denied.autoPairingOpen, false);
  assert.equal(denied.binding, undefined);
  assert.equal((await start()).status, 403);
  receiver.setAction('allow');
  original.pointAt(receiver.endpoint);
  assert.equal((await refresh()).body.reason, 'authorization-revoked');
  assert.equal((await call('binding', {}, session)).body.reason, 'authorization-revoked');
  assert.equal(receiver.starts(), 1);
  assert.equal(receiver.finishes(), 1);
});

test('PC05 ignores late health from an old address and PC07 rejects a replacement at that address', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'voice-web-late-health-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const receiver = await autoPairingReceiver(t, dir);
  const other = await autoPairingReceiver(t, dir);
  const original = await relay(t, receiver.endpoint);
  const call = await bridgeServer(t, [original.address, receiver.endpoint]);
  const address = original.address, deviceId = receiver.deviceId;
  const preview = await call('inspect', { address, deviceId });
  const session = { cookie: preview.headers['set-cookie'][0].split(';')[0] };
  const started = await call('auto-start', { address, deviceId, pin: preview.body.pin }, session);
  const { binding } = (await call('auto-finish', started.body, session)).body;
  assert.equal(binding.online, true);

  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  receiver.setAction(() => {
    receiver.setAction('allow');
    entered.resolve();
    return release.promise;
  });
  const oldRead = call('binding', {}, session);
  assert.equal(await Promise.race([entered.promise.then(() => true), oldRead.then(() => false)]), true);
  const moved = { ...binding, address: receiver.endpoint };
  try {
    original.pointAt(other.endpoint);
    const changed = { address, deviceId: other.deviceId };
    assert.deepEqual((await call('inspect', changed, session)).body, { error: 'identity-mismatch' });
    const checked = await call('inspect', { address }, session);
    assert.equal(checked.body.binding, undefined);
    const start = await call('auto-start', { ...changed, pin: checked.body.pin }, session);
    assert.deepEqual(start.body, { error: 'identity-mismatch' });
    assert.equal(other.starts(), 0);
    assert.deepEqual((await call('binding', { addresses: [receiver.endpoint] }, session)).body, moved);
  } finally {
    release.resolve();
  }
  assert.deepEqual((await oldRead).body, moved);
  assert.deepEqual((await call('binding', {}, session)).body, moved);
});

async function alternateTLS(t, dir, deviceInfo, handle) {
  const cert = path.join(dir, 'alternate.crt'), key = path.join(dir, 'alternate.key');
  const config = path.join(dir, 'test-openssl.cnf');
  await writeFile(config, '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=Receiver bridge fixture\n[ext]\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\n');
  await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-config', config, '-keyout', key, '-out', cert]);
  let calls = 0;
  const endpoint = await listen(t, https.createServer({ key: await readFile(key), cert: await readFile(cert), minVersion: 'TLSv1.3' }, (req, res) => {
    calls++;
    if (handle) {
      void handle(req, res).catch(error => {
        res.destroy();
        t.assert.fail(error.message);
      });
      return;
    }
    if (deviceInfo && req.url === '/v1/device/info') {
      assert.equal(req.headers.authorization, undefined);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(deviceInfo));
      return;
    }
    res.writeHead(302, { Location: 'https://127.0.0.1:1/v1/device/info' });
    res.end();
  }));
  return { endpoint, calls: () => calls };
}

async function afterDisconnect(callAgain) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await callAgain();
    if (result.body?.error !== 'receiver-busy') return result;
    await delay(20);
  }
  throw Error('receiver bridge did not settle after disconnect');
}

test('binding forwards only checked OpenDesk invocation metadata', () => {
  const binding = { senderId: randomUUID(), targetDeviceId: randomUUID(), pairingEpoch: randomUUID() };
  const target = { id: randomUUID(), kind: 'macos_ax', label: 'TextEdit · QA' };
  const health = { version: 1, deviceId: binding.targetDeviceId, senderId: binding.senderId,
    pairingEpoch: binding.pairingEpoch, receiveReady: true, applyReady: false,
    capabilities: { openDeskInvocation: true, ignored: true },
    target: { ...target, issue: 'focus-required', ignored: 'internal details' } };
  const view = body => bindingView({ ...binding }, { status: 200, body });
  const active = view(health);
  assert.deepEqual(active.capabilities, { openDeskInvocation: true, directFocusedInput: false });
  assert.deepEqual(active.target, { ...target, issue: 'focus-required' });
  assert.equal(active.reason, 'target-not-ready');
  const suspended = view({ ...health, target, applyBlockReason: 'TARGET_NOT_FOUND' });
  assert.deepEqual(suspended.target, { ...target, issue: 'focus-required' });
  for (const [applyBlockReason, issue] of [
    ['CARET_AT_END_REQUIRED', 'caret-at-end-required'], ['STATE_UNKNOWN', 'editable-body-required'],
    ['ELEMENT_DISABLED', 'editable-body-required'], ['ACTION_NOT_SUPPORTED', 'editable-body-required'],
  ]) {
    assert.deepEqual(view({ ...health, target, applyBlockReason }).target, { ...target, issue });
  }
  for (const issue of ['Focus required', 'focus-required' + String.fromCharCode(10), 'a'.repeat(41), { code: 'focus-required' }]) {
    assert.deepEqual(view({ ...health, target: { ...target, issue } }).target, target);
  }
  for (const capabilities of [['openDeskInvocation'], { openDeskInvocation: 'true' }]) {
    const legacy = view({ ...health, capabilities });
    assert.deepEqual(legacy.capabilities, { openDeskInvocation: false, directFocusedInput: false });
    assert.deepEqual(legacy.target, target);
  }
  const mismatched = view({ ...health, pairingEpoch: randomUUID() });
  assert.equal(mismatched.reason, 'identity-mismatch');
  assert.deepEqual(mismatched.capabilities, { openDeskInvocation: false, directFocusedInput: false });
  assert.equal(mismatched.target, null);
});

test('binding preserves the direct capability even before a Mac input invocation exists', () => {
  const binding = { senderId: randomUUID(), targetDeviceId: randomUUID(), pairingEpoch: randomUUID() };
  const health = { version: 1, deviceId: binding.targetDeviceId, senderId: binding.senderId,
    pairingEpoch: binding.pairingEpoch, receiveReady: true, applyReady: false, applyBlockReason: 'unbound' };
  const view = (capabilities, status = 200) => bindingView({ ...binding }, { status, body: { ...health, capabilities } });
  const direct = view({ openDeskInvocation: true, directFocusedInput: true });
  assert.equal(direct.capabilities.directFocusedInput, true);
  assert.equal(direct.target, null);
  assert.equal(direct.applyReady, false);
  assert.equal(direct.reason, 'unbound');
  const features = view({directFocusedInput: true, focusedInputCaptureV1: true, focusedInputNewlineV1: true, focusedInputUndoV1: true});
  assert.equal(features.capabilities.focusedInputCaptureV1, true);
  assert.equal(features.capabilities.focusedInputNewlineV1, true);
  assert.equal(features.capabilities.focusedInputUndoV1, true);
  assert.equal(view({ openDeskInvocation: true, directFocusedInput: 'true' }).capabilities.directFocusedInput, false);
  assert.equal(view({ openDeskInvocation: true, directFocusedInput: true }, 401).capabilities.directFocusedInput, false);
  bindingView(binding, { status: 200, body: { ...health, capabilities: {directFocusedInput: true} } });
  assert.equal(bindingView(binding, { error: 'offline' }).capabilities.directFocusedInput, true);
  assert.equal(bindingView(binding, { status: 401 }).capabilities.directFocusedInput, false);
});

test('binding passes focused-input blockers even without a target', () => {
  const binding = { senderId: randomUUID(), targetDeviceId: randomUUID(), pairingEpoch: randomUUID() };
  const health = { version: 1, deviceId: binding.targetDeviceId, senderId: binding.senderId,
    pairingEpoch: binding.pairingEpoch, receiveReady: true, applyReady: false, capabilities: { openDeskInvocation: true } };
  const view = body => bindingView({ ...binding }, { status: 200, body: { ...health, ...body } });
  for (const reason of ['permission-required', 'shortcut-permission-required', 'unavailable', 'focus-required', 'unbound']) {
    const status = view({ applyBlockReason: reason });
    assert.equal(status.reason, reason);
    assert.equal(status.target, null);
  }
  const unsafe = view({capabilities: {directFocusedInput:true, focusedInputCaptureV1:true}, applyBlockReason:'unsafe-focused-target'});
  assert.equal(unsafe.reason, 'unsafe-focused-target');
  assert.equal(unsafe.target, null);
  assert.equal(unsafe.applyReady, false);
  const target = { id: randomUUID(), kind: 'macos_ax', label: 'Browser · Draft', issue: 'unavailable' };
  const blocked = view({ target, applyBlockReason: 'unavailable' });
  assert.equal(blocked.reason, 'unavailable');
  assert.deepEqual(blocked.target, target);
  assert.equal(view({ applyBlockReason: 'permission-required', receiveReady: false }).reason, 'receiver-paused');
  assert.equal(view({ applyBlockReason: 'unavailable', applyReady: true }).reason, null);
  assert.equal(view({ applyBlockReason: 'permission-required', capabilities: {} }).reason, 'target-not-ready');
  assert.equal(view({ applyBlockReason: 'unknown-reason' }).reason, 'target-not-ready');
});

test('loopback origin, exact HTTP routes and bounded requests', async t => {
  const call = await bridgeServer(t);
  const reject = async (op, body, opts, status, error) => {
    const result = await call(op, body, opts);
    assert.equal(result.status, status);
    assert.deepEqual(result.body, { error });
  };
  for (const headers of [{ Origin: 'https://cross-origin.example' }, { Host: 'example.local' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    await reject('binding', {}, { headers }, 403, 'origin-rejected');
  }
  await reject('binding?origin=bypass', {}, {}, 404, 'receiver-route');
  await reject('binding', {}, { method: 'GET' }, 405, 'method-not-allowed');
  await reject('binding', {}, { headers: { 'Content-Type': 'text/plain' } }, 415, 'content-type');
  await reject('inspect', { address: 'a'.repeat(5000) }, {}, 413, 'request-limit');
  await reject('inspect', {}, { raw: Buffer.from([0xc0, 0xaf]) }, 400, 'invalid-request');
  for (const address of ['127.0.0.1:1234', 'localhost:1234', '8.8.8.8:443', '::1:443', '[::1]:443', '[::ffff:192.168.1.1]:443',
    '169.254.169.254:80', 'https://example.com:443', 'https://10.0.0.1:443/?x=y', 'http://10.0.0.1:443', 'https://x@10.0.0.1:443']) {
    await reject('inspect', { address }, {}, 400, 'invalid-address');
  }
  assert.equal((await call('binding')).body, null);
  for (const body of [{ addresses: '10.0.0.1:443' }, { addresses: [1] }, { addresses: [], extra: true },
    { addresses: Array(17).fill('10.0.0.1:443') }]) {
    await reject('binding', body, {}, 400, 'invalid-request');
  }
  assert.equal((await call('binding', { addresses: [] })).body, null);
  const longLocal = ['a'.repeat(63), 'b'.repeat(63), 'c'.repeat(63), 'd'.repeat(49), 'local:65535'].join('.');
  assert.equal((await call('binding', { addresses: Array(16).fill(longLocal) })).body, null);
});

test('CPace, pin, session recovery, delivery states and same-ID deduplication through the real receiver', { timeout: 90000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'receiver-web-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const receiver = await realReceiver(t, dir);
  const proxy = await relay(t, receiver.endpoint);
  const alternate = await alternateTLS(t, dir);
  const call = await bridgeServer(t, proxy.address);
  const observedPin = await fingerprintFor(receiver.endpoint);
  const pairArgs = { address: proxy.address, pin: observedPin, code: '123456' };
  assert.deepEqual((await call('pair', pairArgs)).body, { error: 'inspection-required' });

  await receiver.admin('/pairing-code', {});
  const code = (await receiver.admin('/state')).pairingCode;
  const inspection = await call('inspect', { address: 'https://' + proxy.address + '/' });
  assert.equal(inspection.status, 200);
  assert.equal(inspection.body.pin, observedPin);
  assert.equal(inspection.body.address, proxy.address);
  assert.equal(inspection.body.deviceName, 'Bridge fixture · 测试电脑');
  assert.equal(inspection.body.pairingOpen, true);
  const [setCookie] = inspection.headers['set-cookie'];
  assert.match(setCookie, /; Path=\/voice-input\/receiver\/; HttpOnly; SameSite=Strict$/);
  const session = { cookie: setCookie.split(';')[0] };
  assert.deepEqual((await call('pair', { ...pairArgs, code, pin: 'a'.repeat(64) }, session)).body, { error: 'inspection-required' });
  const wrong = code === '123456' ? '123457' : '123456';
  const incorrect = await call('pair', { ...pairArgs, code: wrong }, session);
  assert.equal(incorrect.status, 403);
  assert.deepEqual(incorrect.body, { error: 'incorrect-code' });
  assert.equal((await call('binding', {}, session)).body, null);
  assert.deepEqual((await receiver.admin('/state')).peers, []);
  await receiver.admin('/cancel-code', {});
  assert.deepEqual((await call('pair', { ...pairArgs, code }, session)).body, { error: 'code-unavailable' });

  await receiver.admin('/pairing-code', {});
  const currentCode = (await receiver.admin('/state')).pairingCode;
  proxy.pointAt(alternate.endpoint);
  assert.deepEqual((await call('pair', { ...pairArgs, code: currentCode }, session)).body, { error: 'identity-mismatch' });
  assert.equal(alternate.calls(), 0);
  proxy.pointAt(receiver.endpoint);
  const paired = await call('pair', { ...pairArgs, code: currentCode }, session);
  assert.equal(paired.status, 200, JSON.stringify(paired.body));
  const { senderId, targetDeviceId, pairingEpoch, pin } = paired.body;
  assert.equal(targetDeviceId, inspection.body.deviceId);
  assert.equal((await receiver.admin('/state')).peers.find(peer => peer.senderId === senderId).name, 'Yulian Web');
  assert.equal(paired.body.state, 'ACTIVE');
  assert.equal(paired.body.online, true);
  assert.equal(paired.body.reason, 'receiver-paused');
  assert.ok(!Object.hasOwn(paired.body, 'clientToken'));
  assert.equal((await call('binding')).body, null);
  assert.deepEqual((await call('binding', {}, session)).body, paired.body);

  const secondBridge = await bridgeServer(t, proxy.address);
  const secondInspection = await secondBridge('inspect', { address: proxy.address }, session);
  assert.equal(secondInspection.status, 200);
  const browserCookies = new Map();
  for (const header of [setCookie, ...secondInspection.headers['set-cookie']]) {
    const cookie = header.split(';')[0];
    browserCookies.set(cookie.split('=')[0], cookie);
  }
  const sharedHost = { cookie: [...browserCookies.values()].join('; ') };
  assert.deepEqual((await call('binding', {}, sharedHost)).body, paired.body);
  assert.equal((await secondBridge('binding', {}, sharedHost)).body, null);

  const payload = '# 中文\n\n- Hello 🕊\r\n';
  const deliveryId = randomUUID();
  const wire = { version: 1, deliveryId, segmentId: deliveryId, senderId, targetDeviceId, pairingEpoch, sequence: 1,
    kind: 'segment', formatVersion: 1, payload, payloadHash: createHash('sha256').update(payload).digest('hex') };
  const lane = { senderId, targetDeviceId, pairingEpoch, expectedPin: pin };
  const send = { ...lane, attemptId: randomUUID(), method: 'POST', route: segments, body: wire };
  const query = { ...lane, attemptId: randomUUID(), method: 'GET', route: segments + '/' + deliveryId };
  assert.deepEqual((await call('exchange', { ...send, route: '/v1/pairing/revoke' }, session)).body, { error: 'request-mismatch' });
  assert.deepEqual((await call('exchange', { ...query, route: query.route + '?raw=1' }, session)).body, { error: 'request-mismatch' });
  assert.deepEqual((await call('exchange', { ...send, expectedPin: '0'.repeat(64) }, session)).body, { error: 'request-mismatch' });
  assert.deepEqual((await call('exchange', send)).body, { error: 'request-mismatch' });
  assert.equal((await call('exchange', send, session)).body.status, 503);
  assert.equal((await receiver.admin('/state')).document.text, '');
  await receiver.admin('/resume', {});
  const doc = (await receiver.admin('/state')).document;
  await receiver.admin('/bind', { epoch: pairingEpoch, revision: doc.revision });
  assert.equal((await call('binding', {}, session)).body.applyReady, true);
  assert.equal((await receiver.admin('/state')).document.text, '');

  const sent = (await call('exchange', send, session)).body;
  assert.equal(sent.attemptId, send.attemptId);
  assert.equal(sent.verifiedPin, pin);
  assert.equal(sent.status, 202);
  assert.equal(sent.receipt.state, 'APPLIED');
  assert.equal(sent.receipt.applyStatus, 'PROVED');
  assert.equal(sent.receipt.deliveryId, deliveryId);
  assert.equal(sent.receipt.payloadHash, wire.payloadHash);
  const readback = (await receiver.admin('/state')).document;
  assert.equal(readback.text, payload);
  assert.equal(readback.revision, doc.revision + 1);
  assert.deepEqual((await call('exchange', query, session)).body.receipt, sent.receipt);
  assert.deepEqual((await call('exchange', { ...send, attemptId: randomUUID() }, session)).body.receipt, sent.receipt);
  assert.deepEqual((await receiver.admin('/state')).document, readback);

  const operationId = randomUUID();
  const undo = { ...lane, attemptId: randomUUID(), method: 'POST', route: query.route + '/undo', body: {
    version: 1, operationId, deliveryId, targetDeviceId, pairingEpoch, expectedReceiptRevision: sent.receipt.revision,
    payloadHash: wire.payloadHash, appliedAnchor: sent.receipt.appliedAnchor,
  } };
  const undoQuery = { ...lane, attemptId: randomUUID(), method: 'GET', route: '/v1/voice-input/operations/' + operationId };
  assert.deepEqual((await call('exchange', {...undo, body: {...undo.body, deliveryId: randomUUID()}}, session)).body, {error: 'request-mismatch'});
  assert.deepEqual((await call('exchange', undoQuery, session)).body, {
    attemptId: undoQuery.attemptId, verifiedPin: pin, status: 404, reason: 'NOT_FOUND',
  });
  const staleUndo = { ...undo, body: {...undo.body, expectedReceiptRevision: 0} };
  assert.equal((await call('exchange', staleUndo, session)).body.reason, 'ANCHOR_CONFLICT');
  const undone = (await call('exchange', undo, session)).body;
  assert.equal(undone.receipt.state, 'UNDONE');
  assert.equal(undone.receipt.receiptId, sent.receipt.receiptId);
  assert.deepEqual((await call('exchange', undoQuery, session)).body.receipt, undone.receipt);
  assert.deepEqual((await call('exchange', { ...undo, attemptId: randomUUID() }, session)).body.receipt, undone.receipt);
  const undoneDoc = (await receiver.admin('/state')).document;
  assert.equal(undoneDoc.text, '');
  assert.equal(undoneDoc.revision, readback.revision + 1);

  proxy.pointAt(alternate.endpoint);
  assert.equal((await call('binding', {}, session)).body.reason, 'identity-mismatch');
  assert.deepEqual((await call('exchange', query, session)).body, { error: 'identity-mismatch' });
  assert.equal(alternate.calls(), 0);
  assert.deepEqual((await call('inspect', { address: proxy.address }, session)).body, { error: 'receiver-redirect' });
  assert.equal(alternate.calls(), 1);
  proxy.pointAt(receiver.endpoint);
  assert.deepEqual((await call('revoke', {}, session)).body, { localRevoked: true, remoteRevoked: true });
  assert.equal((await call('binding', {}, session)).body, null);
  assert.deepEqual((await call('exchange', send, session)).body, { error: 'request-mismatch' });
  assert.deepEqual((await receiver.admin('/state')).document, undoneDoc);

  // Aborting the browser response after the approved pairing reaches the LAN
  // can lose its acknowledgement. The same cookie can recover the binding.
  await receiver.admin('/pairing-code', {});
  const lastCode = (await receiver.admin('/state')).pairingCode;
  const preview = await call('inspect', { address: proxy.address });
  const resumed = { cookie: preview.headers['set-cookie'][0].split(';')[0] };
  const disconnect = new AbortController();
  proxy.onNextConnection(() => disconnect.abort());
  await assert.rejects(call('pair', { ...pairArgs, code: lastCode }, { ...resumed, signal: disconnect.signal }), { name: 'AbortError' });
  const recovered = (await afterDisconnect(() => call('binding', {}, resumed))).body;
  assert.equal(recovered.state, 'ACTIVE');
  assert.equal(recovered.pin, pin);
  assert.equal(recovered.targetDeviceId, targetDeviceId);
  assert.notEqual(recovered.pairingEpoch, pairingEpoch);
  assert.deepEqual((await receiver.admin('/state')).document, undoneDoc);

  // Lose the browser's response for a real POST. The old lane stays rejected
  // and the new lane can query the same ID without a second write.
  const nextId = randomUUID();
  const nextLane = { senderId: recovered.senderId, targetDeviceId, pairingEpoch: recovered.pairingEpoch };
  await receiver.admin('/bind', { epoch: nextLane.pairingEpoch, revision: undoneDoc.revision });
  const nextWire = { ...wire, ...nextLane, deliveryId: nextId, segmentId: nextId };
  const nextSend = { ...send, ...nextLane, attemptId: randomUUID(), body: nextWire };
  const nextQuery = { ...query, ...nextLane, attemptId: randomUUID(), route: segments + '/' + nextId };
  assert.deepEqual((await call('exchange', send, resumed)).body, { error: 'request-mismatch' });
  const lostAck = new AbortController();
  proxy.onNextConnection(() => lostAck.abort());
  await assert.rejects(call('exchange', nextSend, { ...resumed, signal: lostAck.signal }), { name: 'AbortError' });
  const queried = (await afterDisconnect(() => call('exchange', nextQuery, resumed))).body;
  assert.equal(queried.receipt.state, 'APPLIED');
  assert.equal(queried.receipt.deliveryId, nextId);
  assert.deepEqual((await call('exchange', { ...nextSend, attemptId: randomUUID() }, resumed)).body.receipt, queried.receipt);
  const finalDoc = (await receiver.admin('/state')).document;
  assert.equal(finalDoc.revision, undoneDoc.revision + 1);
  assert.equal(finalDoc.text, payload);
});

test('PC05/07 recovers past a reassigned old endpoint and writes once on the original authenticated lane',
  { timeout: 90000 }, async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'voice-web-reassigned-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const receiver = await realReceiver(t, dir);
    const original = await relay(t, receiver.endpoint);
    const other = await alternateTLS(t, dir);
    const call = await bridgeServer(t, [original.address, other.endpoint, receiver.endpoint]);
    const preview = await call('inspect', { address: original.address });
    const session = { cookie: preview.headers['set-cookie'][0].split(';')[0] };
    await receiver.admin('/pairing-code', {});
    const paired = (await call('pair', { address: original.address, pin: preview.body.pin,
      code: (await receiver.admin('/state')).pairingCode }, session)).body;
    assert.equal(paired.online, true);
    const { senderId, targetDeviceId, pairingEpoch, pin } = paired;
    await receiver.admin('/resume', {});
    const before = await receiver.admin('/state');
    await receiver.admin('/bind', { epoch: pairingEpoch, revision: before.document.revision });
    original.pointAt(other.endpoint);
    assert.equal((await call('binding', {}, session)).body.reason, 'identity-mismatch');
    const refresh = () => call('binding', { addresses: [original.address, other.endpoint, receiver.endpoint] }, session);
    const moved = (await refresh()).body;
    assert.equal(moved.address, receiver.endpoint);
    assert.equal(moved.applyReady, true);
    assert.equal(moved.pairingEpoch, pairingEpoch);
    assert.equal(other.calls(), 0);
    original.pointAt(receiver.endpoint);
    assert.deepEqual((await refresh()).body, moved);
    assert.deepEqual((await call('binding', {}, session)).body, moved);
    const after = await receiver.admin('/state');
    assert.equal(after.peers.length, 1);
    assert.deepEqual(after.document, before.document);
    original.pointAt(other.endpoint);
    const payload = 'PC05 第一笔', deliveryId = randomUUID();
    const lane = { senderId, targetDeviceId, pairingEpoch };
    const body = { ...lane, version: 1, deliveryId, segmentId: deliveryId, sequence: 1, kind: 'segment', formatVersion: 1,
      payload, payloadHash: createHash('sha256').update(payload).digest('hex') };
    const sent = (await call('exchange', { ...lane, expectedPin: pin, attemptId: randomUUID(), method: 'POST', route: segments, body }, session)).body;
    assert.equal(sent.receipt.deliveryId, deliveryId);
    assert.equal(sent.receipt.state, 'APPLIED');
    assert.equal(sent.receipt.applyStatus, 'PROVED');
    const readback = (await receiver.admin('/state')).document;
    assert.equal(readback.revision, before.document.revision + 1);
    assert.equal(readback.text, payload);
    assert.equal(other.calls(), 0);
  });

test('manual inspection and explicit rediscovery reuse the authenticated receiver and its original epoch',
  { timeout: 90000 }, async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'receiver-web-relocation-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const receiver = await realReceiver(t, dir);
    const original = await relay(t, receiver.endpoint);
    const moved = await relay(t, receiver.endpoint);
    const unapproved = await relay(t, receiver.endpoint);
    const deviceId = (await receiver.admin('/state')).deviceId;
    const alternate = await alternateTLS(t, dir, { version: 1, deviceId, name: 'Bridge fixture · 测试电脑', pairingOpen: true, autoPairingOpen: true });
    const call = await bridgeServer(t, [original.address, moved.address, alternate.endpoint]);
    const openCode = async () => {
      await receiver.admin('/pairing-code', {});
      return (await receiver.admin('/state')).pairingCode;
    };
    const code = await openCode();
    const preview = await call('inspect', { address: original.address });
    assert.equal(preview.status, 200);
    assert.equal(Object.hasOwn(preview.body, 'binding'), false);
    const session = { cookie: preview.headers['set-cookie'][0].split(';')[0] };
    const { pin } = preview.body;
    const pairAt = (address, code) => call('pair', { address, pin, code }, session);
    const paired = await pairAt(original.address, code);
    assert.equal(paired.status, 200);
    assert.equal(paired.body.online, true);
    const { pairingEpoch, senderId, targetDeviceId } = paired.body;
    assert.equal(targetDeviceId, deviceId);

    const same = await call('inspect', { address: original.address }, session);
    assert.deepEqual(same.body, { ...preview.body, pairingOpen: false, binding: paired.body });
    assert.equal(same.headers['set-cookie'], undefined);
    const stillOpenCode = await openCode();
    assert.deepEqual((await pairAt(original.address, stillOpenCode)).body, paired.body);
    assert.equal((await receiver.admin('/state')).pairingCode, stillOpenCode);

    let movedConnections = 0;
    moved.onNextConnection(() => movedConnections++);
    assert.deepEqual((await call('binding', { addresses: [moved.address] }, session)).body, paired.body);
    assert.equal(movedConnections, 0);
    const stale = await call('inspect', { address: moved.address, deviceId: randomUUID() }, session);
    assert.equal(stale.status, 403);
    assert.equal(stale.body.error, 'identity-mismatch');
    assert.equal(movedConnections, 1);
    assert.deepEqual((await call('binding', {}, session)).body, paired.body);
    const changedKey = await call('inspect', { address: alternate.endpoint, deviceId }, session);
    assert.equal(changedKey.status, 403);
    assert.equal(changedKey.body.error, 'identity-mismatch');
    assert.deepEqual((await call('binding', {}, session)).body, paired.body);
    const other = await call('inspect', { address: alternate.endpoint }, session);
    assert.equal(other.status, 200);
    assert.equal(other.body.deviceId, targetDeviceId);
    assert.notEqual(other.body.pin, pin);
    assert.equal(Object.hasOwn(other.body, 'binding'), false);
    const refused = await call('auto-start', { address: alternate.endpoint, pin: other.body.pin, deviceId }, session);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error, 'identity-mismatch');
    assert.equal(alternate.calls(), 2);

    const manual = await call('inspect', { address: moved.address }, session);
    assert.deepEqual(manual.body.binding, { ...paired.body, address: moved.address });
    assert.equal(movedConnections, 1);
    assert.equal((await call('binding', {}, session)).body.address, moved.address);
    assert.equal((await receiver.admin('/state')).pairingCode, stillOpenCode);

    moved.pointAt('127.0.0.1:0');
    const offline = (await call('binding', {}, session)).body;
    assert.equal(offline.online, false);
    assert.equal(offline.reason, 'offline');
    assert.equal(offline.address, moved.address);
    let unapprovedConnections = 0;
    unapproved.onNextConnection(() => unapprovedConnections++);
    const noMatch = await call('binding', { addresses: [moved.address, unapproved.address, alternate.endpoint] }, session);
    assert.deepEqual(noMatch.body, offline);
    assert.equal(unapprovedConnections, 0);
    assert.equal(alternate.calls(), 2);

    const relocated = await call('binding', { addresses: [alternate.endpoint, original.address, original.address] }, session);
    assert.equal(relocated.status, 200);
    assert.equal(relocated.headers['set-cookie'], undefined);
    assert.deepEqual(relocated.body, paired.body);
    assert.deepEqual((await call('binding', {}, session)).body, paired.body);
    const query = await call('exchange', { senderId, targetDeviceId, pairingEpoch, expectedPin: pin,
      attemptId: randomUUID(), method: 'GET', route: segments + '/' + randomUUID() }, session);
    assert.equal(query.status, 200);
    assert.equal(query.body.status, 404);

    await receiver.admin('/revoke', { epoch: pairingEpoch });
    const rejected = await call('inspect', { address: original.address }, session);
    assert.equal(rejected.status, 200);
    assert.equal(Object.hasOwn(rejected.body, 'binding'), false);
    assert.equal((await call('binding', {}, session)).body.reason, 'authorization-revoked');
    original.pointAt('127.0.0.1:0');
    moved.pointAt(receiver.endpoint);
    const revoked = await call('binding', { addresses: [moved.address] }, session);
    assert.equal(revoked.body.online, false);
    assert.equal(revoked.body.address, original.address);
    assert.equal(revoked.body.pairingEpoch, pairingEpoch);

    const newCode = await openCode();
    const newPreview = await call('inspect', { address: moved.address }, session);
    assert.equal(newPreview.status, 200);
    assert.equal(Object.hasOwn(newPreview.body, 'binding'), false);
    const repaired = await pairAt(moved.address, newCode);
    assert.equal(repaired.status, 200);
    assert.equal(repaired.body.online, true);
    assert.equal(repaired.body.senderId, senderId);
    assert.notEqual(repaired.body.pairingEpoch, pairingEpoch);
  });

const invocationApp = process.env.OPENDESK_INVOCATION_APP;
test('OpenDesk app adapter and CPace bridge agree on an invocation and original receipt',
  { timeout: 90000, skip: !invocationApp }, async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'receiver-invocation-bridge-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const receiver = await realReceiver(t, dir, true);
    await receiver.admin('/pairing-code', {});
    const code = (await receiver.admin('/state')).pairingCode;
    const call = await bridgeServer(t, receiver.endpoint);
    const preview = await call('inspect', {address: receiver.endpoint});
    assert.equal(preview.status, 200);
    const session = {cookie: preview.headers['set-cookie'][0].split(';')[0]};
    const pair = {address: receiver.endpoint, pin: preview.body.pin, code};
    assert.equal((await call('pair', {...pair, code: code === '123456' ? '123457' : '123456'}, session)).status, 403);
    const {body: binding} = await call('pair', pair, session);
    assert.equal(binding.state, 'ACTIVE');
    assert.equal(binding.capabilities.openDeskInvocation, true);
    await receiver.admin('/resume', {});
    const status = async () => (await call('binding', {}, session)).body;
    const lane = {senderId: binding.senderId, targetDeviceId: binding.targetDeviceId,
      pairingEpoch: binding.pairingEpoch, expectedPin: binding.pin};
    const exchange = request => call('exchange', {...lane, attemptId: randomUUID(), ...request}, session);
    const sha = value => createHash('sha256').update(value).digest('hex');
    const first = {label: 'TextEdit · 合成 A', value: 'A 起始\n', writes: 0};
    const second = {label: 'TextEdit · 合成 B', value: 'B 起始\n', writes: 0};
    let focus = first, hotkey, dropAck = true, nativeWrites = 0;
    let beforeNativeCommit;
    const controls = new Map();
    const panel = {control(id) {
      if (!controls.has(id)) {
        const state = {};
        controls.set(id, {update: async patch => Object.assign(state, patch), getState: async () => state,
          on: (event, handler) => state[event] = handler});
      }
      return controls.get(id);
    }};
    const scheduled = [];
    const nativeShortcuts = {
      register: (chord, callback, options) => {
        assert.equal(chord, 'Control+Shift+V');
        assert.equal(options.captureTarget, 'textEdit');
        hotkey = callback;
      },
      matchesTextEditTarget: () => false,
      unregister: () => { hotkey = undefined; },
    };
    const ctx = vm.createContext({path, console, AbortController, globalShortcut: nativeShortcuts, setTimeout: callback => scheduled.push(callback),
      File: {join: path.join, readJSON: async file => JSON.parse(await readFile(file, 'utf8'))},
      ui: {toast: async () => ({close: async () => {}})},
      http: {request: async req => {
        const result = await fetch(req.url, {method: req.method, headers: req.headers, body: JSON.stringify(req.data)});
        const data = await result.json();
        if (dropAck && result.ok && req.url.endsWith('/external/ack')) {
          dropAck = false;
          throw Error('Discarded acknowledgement response after commit');
        }
        return {status: result.status, data};
      }},
    });
    vm.runInContext(await readFile(path.join(invocationApp, 'lan-external.js'), 'utf8'), ctx);
    const adapter = await ctx.VoiceReceiverLANExternal({panel, directory: path.dirname(receiver.adapterFile),
      core: {sha256: sha, utf8: text => Buffer.from(text)}, uuid: randomUUID, chooser: {
        async captureInvocation(mark) {
          const doc = mark?.window;
          if (!doc || doc.permissionDenied) throw Object.assign(Error(), {code: 'PERMISSION_DENIED'});
          function current() {
            if (doc.closed) throw Object.assign(Error(), {code: 'STALE_TARGET'});
            if (doc !== focus) throw Object.assign(Error(), {code: 'TARGET_NOT_FOUND'});
            return doc.value;
          }
          return {label: doc.label, readForAppend: async () => current(), release: async () => {},
            async insert(text, signal) {
              assert.ok(!signal.aborted);
              if (beforeNativeCommit) await beforeNativeCommit();
              if (signal.aborted) return {actionState: 'not_started', code: 'CANCELED'};
              const before = current();
              nativeWrites++;
              doc.writes++;
              doc.value = before + text;
              return {actionState: 'acknowledged', verified: true, verifiedText: doc.value};
            }};
        },
      }});
    t.after(() => adapter.stop());
    const tick = async () => scheduled.shift()();
    let count = 0;
    function makeDelivery(invocationId, payload) {
      return {version: 1, deliveryId: randomUUID(), segmentId: randomUUID(), senderId: lane.senderId,
        targetDeviceId: lane.targetDeviceId, pairingEpoch: lane.pairingEpoch, sequence: ++count,
        kind: 'draft', formatVersion: 1, payload, payloadHash: sha(payload), invocationId};
    }
    const send = body => exchange({method: 'POST', route: segments, body});
    const query = body => exchange({method: 'GET', route: segments + '/' + body.deliveryId});
    const open = async doc => { focus = doc; await hotkey({window: doc}); return status(); };
    const a = await open(first);
    assert.equal(a.target.label, first.label);
    assert.equal(a.applyReady, true);
    focus = second;
    await tick();
    const suspended = await status();
    assert.equal(suspended.target.id, a.target.id);
    assert.equal(suspended.target.issue, 'focus-required');
    assert.equal(suspended.applyReady, false);
    const one = makeDelivery(a.target.id, '验收 Hello 🚀\n');
    assert.equal((await send(one)).body.status, 503);
    assert.equal(nativeWrites, 0);
    focus = first;
    await tick();
    assert.equal((await status()).applyReady, true);
    assert.equal(nativeWrites, 0);
    assert.equal((await send(one)).body.status, 202);
    await tick();
    await tick();
    const firstReceipt = (await query(one)).body.receipt;
    assert.equal(firstReceipt.state, 'APPLIED');
    assert.equal(firstReceipt.appliedAnchor.documentId, a.target.id);
    assert.equal(firstReceipt.appliedAnchor.rangeHash, sha(one.payload));
    assert.equal(first.value, 'A 起始\n' + one.payload);
    assert.equal(second.writes, 0);
    assert.equal(first.writes, 1);

    const b = await open(second);
    assert.equal(b.target.label, second.label);
    assert.notEqual(b.target.id, a.target.id);
    assert.equal(b.pairingEpoch, a.pairingEpoch);
    assert.equal((await send(makeDelivery(a.target.id, '错窗，零写入'))).body.status, 409);
    assert.deepEqual((await send(one)).body.receipt, firstReceipt);
    assert.deepEqual((await query(one)).body.receipt, firstReceipt);
    const two = makeDelivery(b.target.id, '# Markdown\n\n- 原文 ✅\n');
    assert.equal((await send(two)).body.status, 202);
    await tick();
    assert.equal((await query(two)).body.receipt.state, 'APPLIED');
    assert.equal(second.value, 'B 起始\n' + two.payload);
    assert.deepEqual([first.writes, second.writes], [1, 1]);

    // Exercise a commit accepted just before the original input loses focus.
    await delay(1050);
    const interrupted = await open(first);
    const waiting = makeDelivery(interrupted.target.id, '切换焦点后零写入');
    assert.equal((await send(waiting)).body.status, 202);
    focus = second;
    await tick();
    focus = first;
    await tick();
    assert.equal((await query(waiting)).body.receipt.state, 'NOT_APPLIED');
    assert.equal(nativeWrites, 2);

    const closing = await open(first);
    first.closed = true;
    await tick();
    assert.equal((await status()).target, null);
    assert.equal((await send(makeDelivery(closing.target.id, '关闭后零写入'))).body.status, 503);
    first.closed = false;
    first.permissionDenied = true;
    assert.equal((await open(first)).target, null);
    first.permissionDenied = false;
    const canceled = await open(first);
    await (await panel.control('lan-cancel').getState()).click();
    assert.equal((await status()).target, null);
    assert.equal((await send(makeDelivery(canceled.target.id, '取消后零写入'))).body.status, 503);
    const paused = await open(first);
    await (await panel.control('lan-pause').getState()).click();
    assert.equal((await status()).receiveReady, false);
    assert.equal((await send(makeDelivery(paused.target.id, '暂停后零写入'))).body.status, 503);
    await (await panel.control('lan-pause').getState()).click();
    assert.equal((await status()).target, null);
    assert.equal(nativeWrites, 2);
    await delay(1050);
    const cancelAtCommit = await open(first);
    const guarded = makeDelivery(cancelAtCommit.target.id, '取消发生在原生提交前');
    assert.equal((await send(guarded)).body.status, 202);
    let reachedCommit, releaseCommit;
    const reached = new Promise(resolve => { reachedCommit = resolve; });
    const release = new Promise(resolve => { releaseCommit = resolve; });
    beforeNativeCommit = async () => { reachedCommit(); await release; };
    const polling = tick();
    await reached;
    const cancellation = (await panel.control('lan-cancel').getState()).click();
    releaseCommit();
    await Promise.all([polling, cancellation]);
    assert.equal((await query(guarded)).body.receipt.state, 'NOT_APPLIED');
    assert.equal(nativeWrites, 2);
    assert.match((await panel.control('lan-result').getState()).text, /^本次未写入/);
    // Let the receiver's one-second authenticated request window roll over
    // after the rapid status, submit and receipt checks above.
    await delay(1050);
    assert.deepEqual((await call('revoke', {}, session)).body, {localRevoked: true, remoteRevoked: true});
  });

test('health exposes a fixed AX binding only for the matching ready target', () => {
  const binding = {senderId: randomUUID(), targetDeviceId: randomUUID(), pairingEpoch: randomUUID()};
  const target = {id: randomUUID(), kind: 'macos_ax', label: 'Test editor'};
  const health = {version: 1, deviceId: binding.targetDeviceId, senderId: binding.senderId,
    pairingEpoch: binding.pairingEpoch, receiveReady: true, applyReady: true, target, targetBindingId: target.id};
  const view = body => bindingView({...binding}, {status: 200, body: {...health, ...body}});
  assert.deepEqual(view({}).target, {...target, targetBindingId: target.id});
  assert.equal(view({target: undefined}).target.targetBindingId, target.id);
  assert.equal(view({targetBindingId: randomUUID()}).applyReady, false);
  assert.equal(view({applyReady: false}).target.targetBindingId, undefined);
  assert.equal(view({capabilities: {openDeskInvocation: true}}).target.targetBindingId, undefined);
  assert.equal(view({capabilities: {directFocusedInput: true}}).target, null);
});
