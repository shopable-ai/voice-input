'use strict';

const { execFile } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { lookup } = require('node:dns').promises;
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { isIP } = require('node:net');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { isReceiverLanIP } = require('./web-lan.cjs');

const BASE = '/voice-input/receiver';
const SEGMENTS = '/v1/voice-input/segments';
const OPERATIONS = '/v1/voice-input/operations';
const FOCUSED_INPUT_INVOCATIONS = '/v1/focused-input/invocations';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const TARGET_ISSUE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const OPEN_DESK_TARGET_ISSUE = new Map([
  ['TARGET_NOT_FOUND', 'focus-required'],
  ['CARET_AT_END_REQUIRED', 'caret-at-end-required'],
  ['STATE_UNKNOWN', 'editable-body-required'],
  ['ELEMENT_DISABLED', 'editable-body-required'],
  ['ACTION_NOT_SUPPORTED', 'editable-body-required'],
]);
const FOCUSED_INPUT_BLOCK_REASONS = new Set([
  'permission-required', 'shortcut-permission-required', 'unavailable', 'focus-required', 'unbound', 'unsafe-focused-target',
]);
const PIN = /^[a-f0-9]{64}$/;
const MAX_WIRE = 256 * 1024;
const MAX_ADDRESS_LENGTH = 350;
const AUTO_PAIRING_TTL = 2 * 60 * 1000;
const AUTO_PROOF = /^[A-Za-z0-9_-]{43}$/;
const PAIRING_SCOPES = ['receive', 'query', 'cancel', 'self_revoke'];
const INSPECTION_TTL = 5 * 60 * 1000;
const MAX_DISCOVERY_ADDRESSES = 16;
const DISCOVERY_PARALLEL_PROBES = 4;
const DISCOVERY_PROBE_TIMEOUT = 1500;
const DISCOVERY_TIMEOUT = 8000;
const routes = new Map(['inspect', 'pair', 'auto-start', 'auto-finish', 'binding', 'exchange', 'revoke'].map(op => [BASE + '/' + op, op]));
const runFile = promisify(execFile);

class BridgeError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function isReceiverBridgeRoute(url) {
  return url === BASE || url?.startsWith(BASE + '/') || url?.startsWith(BASE + '?');
}

function localOrigin(request) {
  const { host, origin, 'sec-fetch-site': fetchSite } = request.headers;
  const port = request.socket.localPort;
  const suffix = port === 80 ? '' : ':' + port;
  return request.socket.remoteAddress === '127.0.0.1' &&
    (host === '127.0.0.1' + suffix || host === 'localhost' + suffix) &&
    origin === 'http://' + host && (fetchSite === undefined || fetchSite === 'same-origin') ? origin : null;
}

function sessionCookieName(origin) {
  const { protocol, port } = new URL(origin);
  const secure = protocol === 'https:';
  // Cookies share a host and path across ports. Each bridge keeps its own sessions.
  return 'voice_input_receiver_session_' + (secure ? 'https_' : 'http_') + (port || (secure ? '443' : '80'));
}

function send(response, status, data, extra) {
  if (!response.destroyed) {
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'cross-origin-resource-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
      ...extra,
    });
    response.end(JSON.stringify(data));
  }
}

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    let length = 0;
    const chunks = [];
    const timeout = setTimeout(() => stop(new BridgeError(408, 'request-timeout')), 5000);
    function done() {
      clearTimeout(timeout);
      request.off('data', data).off('end', end).off('close', closed);
    }
    function stop(error) {
      done();
      request.pause();
      reject(error);
    }
    function data(chunk) {
      length += chunk.length;
      if (length > limit) stop(new BridgeError(413, 'request-limit'));
      else chunks.push(chunk);
    }
    function end() {
      done();
      try {
        resolve(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length))));
      } catch {
        reject(new BridgeError(400, 'invalid-request'));
      }
    }
    function closed() { stop(new BridgeError(400, 'invalid-request')); }
    if (Number(request.headers['content-length']) > limit) return stop(new BridgeError(413, 'request-limit'));
    request.on('data', data).once('end', end).once('close', closed);
  });
}

function hasKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
const matches = (re, value) => typeof value === 'string' && re.test(value);

function parseAddress(value) {
  if (typeof value !== 'string' || value.length > MAX_ADDRESS_LENGTH) throw new BridgeError(400, 'invalid-address');
  const parsed = /^(?:https:\/\/)?(?:\[([a-f0-9:.]+(?:%[a-z0-9_.-]{1,34})?)\]|([a-z0-9.-]+)):(\d{1,5})(\/?)$/i.exec(value.trim());
  if (!parsed) throw new BridgeError(400, 'invalid-address');
  const port = Number(parsed[3]);
  const host = parsed[1]?.replace('%25', '%') ?? parsed[2].toLowerCase().replace(/\.$/, '');
  if (!port || port > 65535 || (!value.trim().toLowerCase().startsWith('https://') && parsed[4])) {
    throw new BridgeError(400, 'invalid-address');
  }
  if (parsed[1] && (isIP(host) !== 6 || !/^[a-f0-9:.]+(?:%[a-z0-9_.-]{1,32})?$/i.test(host))) {
    throw new BridgeError(400, 'invalid-address');
  }
  return { host, port, address: (parsed[1] ? '[' + host.replace('%', '%25') + ']' : host) + ':' + port };
}

async function resolveEndpoint({ host, port, address }, fixtures, timeout) {
  if (fixtures.has(address)) return [address];
  let addresses = [host];
  if (!isIP(host)) {
    if (!host.endsWith('.local') || host.length > 253 || !host.split('.').every(label =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw new BridgeError(400, 'invalid-address');
    let timer;
    try {
      // A qualified mDNS name must not fall back to a resolver search suffix.
      const resolved = lookup(host + '.', { all: true });
      const entries = timeout === undefined ? await resolved : await Promise.race([
        resolved, new Promise(resolve => { timer = setTimeout(resolve, timeout, []); }),
      ]);
      addresses = entries.map(entry => entry.address);
    } catch { throw new BridgeError(502, 'offline'); }
    finally { clearTimeout(timer); }
  }
  const approved = [...new Set(addresses.filter(isReceiverLanIP))].slice(0, 4);
  if (!approved.length) throw new BridgeError(400, 'invalid-address');
  return approved.map(ip => (isIP(ip) === 6 ? '[' + ip + ']' : ip) + ':' + port);
}

function safeLabel(value) {
  return typeof value === 'string' && value.trim() && value.length <= 253 &&
    !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value) ? value : null;
}

function bindingView(binding, reply) {
  const { address, pin, deviceName, senderId, targetDeviceId } = binding;
  const health = reply.body;
  let reason = reply.error;
  if (!reason) {
    if ([401, 403].includes(reply.status)) reason = binding.pairingEpoch ? 'authorization-revoked' : 'activation-unconfirmed';
    else if (reply.status !== 200) reason = 'receiver-unavailable';
    else if (health?.version !== 1 || health.deviceId !== targetDeviceId || health.senderId !== senderId ||
      !matches(UUID, health.pairingEpoch) || (binding.pairingEpoch && binding.pairingEpoch !== health.pairingEpoch) ||
      typeof health.receiveReady !== 'boolean' || typeof health.applyReady !== 'boolean') reason = 'identity-mismatch';
  }
  if (!reason) binding.pairingEpoch = health.pairingEpoch;
  const online = !reason;
  const receiveReady = online && health.receiveReady;
  let applyReady = receiveReady && health.applyReady;
  if (online) binding.directFocusedInput = health.capabilities?.directFocusedInput === true;
  const directFocusedInput = (online || ['offline', 'timeout', 'receiver-unavailable'].includes(reason)) && binding.directFocusedInput === true;
  const focusedInputCaptureV1 = online && directFocusedInput && health.capabilities.focusedInputCaptureV1 === true;
  const openDeskInvocation = online && !directFocusedInput && health.capabilities?.openDeskInvocation === true;
  const id = online && !directFocusedInput && safeLabel(health.target?.id);
  const kind = online && safeLabel(health.target?.kind);
  const label = online && safeLabel(health.target?.label);
  const issue = online && (OPEN_DESK_TARGET_ISSUE.get(health.applyBlockReason) ?? health.target?.issue);
  const panelDraft = online && health.capabilities?.panelDraftV1 === true;
  const fixedBinding = !directFocusedInput && !openDeskInvocation && !panelDraft && applyReady && matches(UUID, health.targetBindingId)
    ? health.targetBindingId : undefined;
  const target = id && kind && label ? { id, kind, label }
    : fixedBinding ? { id: fixedBinding, kind: 'macos_ax', label: 'Mac' } : null;
  if (fixedBinding && target?.kind === 'macos_ax' && target.id === fixedBinding) target.targetBindingId = fixedBinding;
  if (fixedBinding && target?.targetBindingId !== fixedBinding) applyReady = false;
  if (target && panelDraft && target.kind === 'opendesk-panel' && matches(UUID, target.id)) target.bindingId = target.id;
  const receiveBlockReason = panelDraft && !receiveReady &&
    ['receiver-paused', 'panel-draft-unbound'].includes(health.receiveBlockReason) ? health.receiveBlockReason : null;
  if (target && openDeskInvocation && kind === 'macos_ax' &&
      typeof issue === 'string' && issue.length <= 40 && TARGET_ISSUE.test(issue)) {
    target.issue = issue;
  }
  const applyBlockReason = (directFocusedInput || openDeskInvocation) && receiveReady && !applyReady &&
    (FOCUSED_INPUT_BLOCK_REASONS.has(health.applyBlockReason) || health.applyBlockReason === 'ACCESSIBILITY_PERMISSION')
    ? health.applyBlockReason : null;
  return { state: binding.pairingEpoch ? 'ACTIVE' : 'PENDING', pairingEpoch: binding.pairingEpoch,
    address, pin, deviceName, senderId, targetDeviceId, online, receiveReady, applyReady,
    capabilities: { openDeskInvocation, directFocusedInput,
      ...(panelDraft ? {panelDraftV1: true} : {}),
      ...(focusedInputCaptureV1 ? {focusedInputCaptureV1} : {}),
      ...(online && directFocusedInput && health.capabilities.focusedInputNewlineV1 === true ? {focusedInputNewlineV1: true} : {}),
      ...(online && directFocusedInput && health.capabilities.focusedInputUndoV1 === true ? {focusedInputUndoV1: true} : {}) }, target,
    reason: reason ?? receiveBlockReason ?? applyBlockReason ?? (!receiveReady ? 'receiver-paused' : !applyReady ? 'target-not-ready' : null) };
}

function bridgeStatus(code) {
  if (['identity-mismatch', 'tls-certificate-invalid', 'authorization-revoked', 'invalid-code', 'incorrect-code'].includes(code)) return 403;
  if (code === 'code-locked') return 429;
  if (code === 'code-unavailable') return 410;
  if (code === 'timeout') return 504;
  return code === 'bridge-unavailable' ? 503 : 502;
}

function autoPairingError({ status, error }) {
  if (error) return new BridgeError(bridgeStatus(error), error);
  if ([404, 405, 410].includes(status)) return new BridgeError(410, 'auto-pairing-closed');
  if (status === 403) return new BridgeError(403, 'auto-pairing-rejected');
  if (status === 409) return new BridgeError(409, 'auto-pairing-busy');
  if (status === 429) return new BridgeError(429, 'auto-pairing-rate-limited');
  return new BridgeError(502, 'invalid-response');
}

function conflictsWithBinding(binding, deviceId, pin, endpoint) {
  if (!binding) return false;
  return binding.targetDeviceId === deviceId ? binding.pin !== pin
    : binding.pin === pin || binding.endpoint === endpoint;
}

function createReceiverWebBridge({ fixtureEndpoint, requestOrigin = localOrigin } = {}) {
  // Integration tests may explicitly allow their exact loopback fixture addresses.
  const fixtures = new Set(fixtureEndpoint === undefined ? [] : [fixtureEndpoint].flat());
  if ([...fixtures].some(address => !matches(/^127\.0\.0\.1:[1-9]\d{0,4}$/, address))) throw Error('invalid receiver fixture');
  const sessions = new Map();
  const shutdown = new AbortController();
  let build, cache, inFlight = 0;

  async function buildHelper() {
    const receiverDir = path.resolve(__dirname, '../../desktop-receiver');
    cache = await mkdtemp(path.join(tmpdir(), 'voice-input-web-bridge-'));
    const executable = path.join(cache, 'receiver-web-bridge' + (process.platform === 'win32' ? '.exe' : ''));
    const overlay = path.join(cache, 'overlay.json');
    const source = 'cmd/desktop-receiver/voice_input_web_bridge_dev.go';
    // Build against the existing protocol Go module without editing the checkout.
    await writeFile(overlay, JSON.stringify({ Replace: {
      [path.join(receiverDir, source)]: path.join(__dirname, 'receiver-web-bridge.go'),
    } }));
    try {
      await runFile('go', ['build', '-mod=readonly', '-overlay', overlay, '-o', executable, './' + source], {
        cwd: receiverDir, signal: shutdown.signal, timeout: 60000, windowsHide: true,
      });
      return executable;
    } catch {
      await rm(cache, { recursive: true, force: true });
      throw new BridgeError(503, 'bridge-unavailable');
    }
  }

  async function transport(input, stage, timeout = 7500) {
    build ??= buildHelper().catch(error => { build = undefined; throw error; });
    const executable = await build;
    return new Promise(resolve => {
      // Codes, bearer credentials and document payloads travel only over pipes.
      const child = execFile(executable, fixtures.has(input.endpoint) ? [input.endpoint] : [], {
        signal: shutdown.signal, timeout, maxBuffer: MAX_WIRE + 8192, windowsHide: true,
      }, (error, stdout) => {
        try {
          const results = stdout.trim().split('\n').map(line => JSON.parse(line));
          if (stage && results[0]?.pending) stage(results.shift().pending);
          resolve(!error && results.length === 1 ? results[0] : { error: 'bridge-unavailable' });
        } catch { resolve({ error: 'bridge-unavailable' }); }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(input));
    });
  }

  function upstream(binding, method, route, body, { includeEpoch = true, timeout } = {}) {
    return transport({ operation: 'exchange', endpoint: binding.endpoint, pin: binding.pin,
      token: binding.token, epoch: includeEpoch ? binding.pairingEpoch : undefined, method, route, body }, undefined, timeout);
  }

  function revokedView(binding) {
    // A pinned receiver refused the saved bearer. Another announcement must
    // not revive this generation, even if an old instance still accepts it.
    binding.revoked = true;
    return bindingView(binding, { error: 'authorization-revoked' });
  }

  async function bindingStatus(binding, timeout) {
    if (binding.revoked) return revokedView(binding);
    const reply = await upstream(binding, 'GET', '/v1/health', undefined, { includeEpoch: false, timeout });
    if (binding.revoked || (binding.pairingEpoch && [401, 403].includes(reply.status))) return revokedView(binding);
    return bindingView(binding, reply);
  }

  async function readBinding(session) {
    // An unlocked health read can finish after a rescan, edit or revoke. Read
    // the replacement once instead of returning the old endpoint to the page.
    for (let attempt = 0; attempt < 2; attempt++) {
      const binding = session?.binding;
      if (!binding) return null;
      const view = await bindingStatus(binding);
      if (session.binding === binding) return view;
    }
    throw new BridgeError(409, 'receiver-busy');
  }

  async function reuseInspectedBinding(session, inspected) {
    const binding = session.binding;
    if (!binding?.pairingEpoch || binding.pin !== inspected.pin || binding.targetDeviceId !== inspected.deviceId) return;
    const candidate = { ...binding, address: inspected.address, endpoint: inspected.endpoint, deviceName: inspected.deviceName };
    const view = await bindingStatus(candidate);
    if (binding.revoked || candidate.revoked) return revokedView(binding);
    if (view.online) session.binding = candidate;
    return view;
  }

  async function rediscover(input, session) {
    if (!hasKeys(input, ['addresses']) || !Array.isArray(input.addresses) || input.addresses.length > MAX_DISCOVERY_ADDRESSES ||
        !input.addresses.every(address => typeof address === 'string' && address.length <= MAX_ADDRESS_LENGTH)) {
      throw new BridgeError(400, 'invalid-request');
    }
    const binding = session?.binding;
    if (!binding) return null;
    // DHCP can give the old address to a different TLS identity. Probe other
    // endpoints with the original pin and bearer even when that address answers.
    const hasAlternatives = input.addresses.some(value => value !== binding.address);
    const status = await bindingStatus(binding, hasAlternatives ? DISCOVERY_PROBE_TIMEOUT : undefined);
    if (!binding.pairingEpoch || status.online || binding.revoked) return status;

    const deadline = performance.now() + DISCOVERY_TIMEOUT;
    const resolved = await Promise.all([...new Set(input.addresses)].map(async value => {
      try {
        const address = parseAddress(value);
        return { address: address.address, endpoints: await resolveEndpoint(address, fixtures, DISCOVERY_PROBE_TIMEOUT) };
      } catch (error) {
        if (!(error instanceof BridgeError)) throw error;
        return null;
      }
    }));
    const candidates = new Map();
    for (const result of resolved) {
      if (!result) continue;
      for (const endpoint of result.endpoints) {
        if (endpoint !== binding.endpoint && !candidates.has(endpoint)) {
          candidates.set(endpoint, { ...binding, address: result.address, endpoint });
        }
      }
    }
    const queue = [...candidates.values()];
    for (let offset = 0; offset < queue.length; offset += DISCOVERY_PARALLEL_PROBES) {
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) break;
      const batch = queue.slice(offset, offset + DISCOVERY_PARALLEL_PROBES);
      const views = await Promise.all(batch.map(candidate => bindingStatus(candidate, Math.min(remaining, DISCOVERY_PROBE_TIMEOUT))));
      if (binding.revoked || batch.some(candidate => candidate.revoked)) return revokedView(binding);
      const match = views.findIndex(view => view.online);
      if (match !== -1) {
        session.binding = batch[match];
        return views[match];
      }
    }
    return status;
  }

  async function inspect(input, origin, cookieName, session) {
    const discovered = hasKeys(input, ['address', 'deviceId']) && matches(UUID, input.deviceId);
    if (!discovered && !hasKeys(input, ['address'])) throw new BridgeError(400, 'invalid-request');
    const address = parseAddress(input.address);
    const endpoints = await resolveEndpoint(address, fixtures);
    let reply, endpoint;
    for (endpoint of endpoints) {
      reply = await transport({ operation: 'inspect', endpoint });
      if (!reply.error || !['offline', 'timeout'].includes(reply.error)) break;
    }
    if (reply.error) throw new BridgeError(bridgeStatus(reply.error), reply.error);
    // Validate the tapped identity before a health check can relocate a saved binding.
    if (discovered && (reply.info.DeviceID !== input.deviceId ||
        conflictsWithBinding(session?.binding, input.deviceId, reply.pin, endpoint))) {
      throw new BridgeError(403, 'identity-mismatch');
    }
    let cookie;
    if (!session) {
      const sessionId = randomBytes(32).toString('base64url');
      session = { origin, senderId: randomUUID(), binding: null };
      if (sessions.size >= 32) throw new BridgeError(503, 'receiver-busy');
      sessions.set(sessionId, session);
      const secure = origin.startsWith('https:') ? '; Secure' : '';
      cookie = { 'set-cookie': cookieName + '=' + sessionId + '; Path=' + BASE + '/; HttpOnly; SameSite=Strict' + secure };
    }
    const preview = { address: address.address, pin: reply.pin, deviceId: reply.info.DeviceID,
      deviceName: safeLabel(reply.info.Name), pairingOpen: reply.info.PairingOpen, autoPairingOpen: reply.info.AutoPairingOpen === true };
    const inspected = { ...preview, endpoint, expires: Date.now() + INSPECTION_TTL };
    const binding = await reuseInspectedBinding(session, inspected);
    if (binding && !binding.online) {
      if (binding.reason !== 'authorization-revoked') throw new BridgeError(bridgeStatus(binding.reason), binding.reason);
      // Keep explicit code pairing available without offering an automatic grant.
      preview.autoPairingOpen = false;
    }
    session.inspection = inspected;
    return { value: binding?.online ? { ...preview, binding } : preview, headers: cookie };
  }

  async function autoStart(input, session) {
    if (!hasKeys(input, ['address', 'pin', 'deviceId']) || !matches(PIN, input.pin) || !matches(UUID, input.deviceId)) {
      throw new BridgeError(400, 'invalid-request');
    }
    const inspected = session?.inspection;
    if (!inspected || inspected.expires <= Date.now() || inspected.address !== input.address || inspected.pin !== input.pin) {
      throw new BridgeError(409, 'inspection-required');
    }
    if (inspected.deviceId !== input.deviceId ||
        conflictsWithBinding(session.binding, input.deviceId, inspected.pin, inspected.endpoint)) {
      throw new BridgeError(403, 'identity-mismatch');
    }
    const reusable = await reuseInspectedBinding(session, inspected);
    if (reusable?.online) return { binding: reusable };
    if (reusable) throw new BridgeError(bridgeStatus(reusable.reason), reusable.reason);
    if (session.binding?.targetDeviceId === input.deviceId) throw new BridgeError(409, 'activation-unconfirmed');
    if (!inspected.autoPairingOpen) throw new BridgeError(410, 'auto-pairing-closed');
    const { address, endpoint, pin, deviceId, deviceName } = inspected;
    const previous = session.autoPairing;
    if (previous?.expires > Date.now()) {
      if (previous.candidate.pin !== pin || previous.candidate.targetDeviceId !== deviceId || previous.candidate.endpoint !== endpoint) {
        throw new BridgeError(409, 'auto-pairing-busy');
      }
      return { requestId: previous.requestId };
    }
    const candidate = { address, endpoint, pin, deviceName, targetDeviceId: deviceId, senderId: session.senderId,
      token: randomBytes(32).toString('base64url'), pairingEpoch: null };
    const expires = Date.now() + AUTO_PAIRING_TTL;
    const reply = await transport({ operation: 'auto-start', endpoint, pin, deviceId, senderId: session.senderId, token: candidate.token });
    if (reply.status !== 200 || reply.error) throw autoPairingError(reply);
    const { requestId, proof } = reply;
    if (!matches(UUID, requestId) || !matches(AUTO_PROOF, proof)) {
      throw new BridgeError(502, 'invalid-response');
    }
    session.autoPairing = { requestId, proof, expires, candidate };
    return { requestId };
  }

  async function autoFinish(input, session) {
    if (!hasKeys(input, ['requestId']) || !matches(UUID, input.requestId)) {
      throw new BridgeError(400, 'invalid-request');
    }
    const attempt = session?.autoPairing;
    if (!attempt || attempt.requestId !== input.requestId) throw new BridgeError(410, 'auto-pairing-closed');
    const { candidate, requestId, proof, expires } = attempt;
    if (expires <= Date.now()) {
      session.autoPairing = undefined;
      throw new BridgeError(410, 'auto-pairing-closed');
    }
    // Consume the proof before sending. A repeated call from the browser can
    // only check this attempt's staged credential, even after a lost reply.
    if (proof) {
      attempt.proof = undefined;
      const reply = await transport({ operation: 'exchange', endpoint: candidate.endpoint, pin: candidate.pin,
        method: 'POST', route: '/v1/pairing/auto/finish', body: { version: 1, requestId, proof } });
      if (reply.status === 200 && !reply.error) {
        const credentials = reply.body;
        if (credentials?.version !== 1 || credentials.state !== 'ACTIVE' || credentials.senderId !== candidate.senderId ||
            credentials.targetDeviceId !== candidate.targetDeviceId || !matches(UUID, credentials.pairingEpoch) ||
            !Array.isArray(credentials.scopes) || credentials.scopes.length !== PAIRING_SCOPES.length ||
            !PAIRING_SCOPES.every(scope => credentials.scopes.includes(scope))) {
          session.autoPairing = undefined;
          throw new BridgeError(502, 'invalid-response');
        }
        candidate.pairingEpoch = credentials.pairingEpoch;
      } else if (!['offline', 'timeout', 'bridge-unavailable'].includes(reply.error)) {
        session.autoPairing = undefined;
        throw autoPairingError(reply);
      }
    }
    const view = await bindingStatus(candidate);
    if (!view.online) {
      if (['identity-mismatch', 'tls-certificate-invalid', 'authorization-revoked'].includes(view.reason)) {
        session.autoPairing = undefined;
        throw new BridgeError(bridgeStatus(view.reason), view.reason);
      }
      return { state: 'PENDING' };
    }
    session.binding = candidate;
    session.autoPairing = undefined;
    session.inspection = undefined;
    return { binding: view };
  }

  async function pair(input, session) {
    if (!hasKeys(input, ['address', 'pin', 'code']) || !matches(PIN, input.pin)) throw new BridgeError(400, 'invalid-request');
    if (!matches(/^\d{6}$/, input.code)) throw new BridgeError(400, 'invalid-code');
    const inspected = session?.inspection;
    if (!inspected || inspected.expires <= Date.now() || inspected.address !== input.address || inspected.pin !== input.pin) {
      throw new BridgeError(409, 'inspection-required');
    }
    const reusable = await reuseInspectedBinding(session, inspected);
    if (reusable?.online) return reusable;
    // A transient health failure cannot justify replacing the same receiver's authorization.
    if (reusable && reusable.reason !== 'authorization-revoked') {
      throw new BridgeError(bridgeStatus(reusable.reason), reusable.reason);
    }
    const { address, pin, endpoint, deviceId, deviceName } = inspected;
    let staged;
    const reply = await transport({ operation: 'pair', endpoint, pin, deviceId, senderId: session.senderId, code: input.code }, pending => {
      staged = { address, endpoint, pin, deviceName, targetDeviceId: deviceId, senderId: session.senderId,
        token: pending.clientToken, pairingEpoch: null };
      session.binding = staged;
      session.inspection = undefined;
    });
    if (!staged) throw new BridgeError(bridgeStatus(reply.error), reply.error ?? 'invalid-response');
    if (matches(UUID, reply.epoch)) staged.pairingEpoch = reply.epoch;
    return bindingStatus(staged);
  }

  async function exchange(input, binding) {
    const { attemptId, senderId, targetDeviceId, pairingEpoch, expectedPin, method, route, body } = input ?? {};
    const keys = ['attemptId', 'senderId', 'targetDeviceId', 'pairingEpoch', 'expectedPin', 'method', 'route'];
    const query = hasKeys(input, keys) && method === 'GET' && typeof route === 'string' &&
      route.startsWith(SEGMENTS + '/') && UUID.test(route.slice(SEGMENTS.length + 1));
    const queryUndo = hasKeys(input, keys) && method === 'GET' && typeof route === 'string' &&
      route.startsWith(OPERATIONS + '/') && UUID.test(route.slice(OPERATIONS.length + 1));
    const submit = hasKeys(input, [...keys, 'body']) && method === 'POST' && route === SEGMENTS &&
      matches(UUID, body?.deliveryId) && body.senderId === senderId && body.pairingEpoch === pairingEpoch &&
      body.targetDeviceId === targetDeviceId;
    const undo = hasKeys(input, [...keys, 'body']) && method === 'POST' &&
      hasKeys(body, ['version', 'operationId', 'deliveryId', 'targetDeviceId', 'pairingEpoch', 'expectedReceiptRevision', 'payloadHash', 'appliedAnchor']) &&
      matches(UUID, body.deliveryId) && matches(UUID, body.operationId) && route === SEGMENTS + '/' + body.deliveryId + '/undo' &&
      body.pairingEpoch === pairingEpoch && body.targetDeviceId === targetDeviceId;
    const capture = hasKeys(input, [...keys, 'body']) && method === 'POST' && route === FOCUSED_INPUT_INVOCATIONS && hasKeys(body, []);
    if (!binding?.pairingEpoch || binding.revoked || !matches(UUID, attemptId) || (!query && !submit && !capture && !undo && !queryUndo) || senderId !== binding.senderId ||
      pairingEpoch !== binding.pairingEpoch || targetDeviceId !== binding.targetDeviceId || expectedPin !== binding.pin) {
      throw new BridgeError(409, 'request-mismatch');
    }
    if ((submit || undo) && Buffer.byteLength(JSON.stringify(body)) > MAX_WIRE) throw new BridgeError(413, 'request-limit');
    const reply = await upstream(binding, method, route, body);
    if (reply.error) throw new BridgeError(bridgeStatus(reply.error), reply.error);
    if (capture) return { attemptId, verifiedPin: binding.pin, status: reply.status, invocation: reply.body ?? null };
    if ((undo || queryUndo) && [404, 409, 423].includes(reply.status)) {
      const code = reply.body?.version === 1 && reply.body.error?.code;
      return { attemptId, verifiedPin: binding.pin, status: reply.status,
        ...(matches(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/, code) ? {reason: code} : {}) };
    }
    return { attemptId, verifiedPin: binding.pin, status: reply.status, receipt: reply.body ?? null };
  }

  return {
    async handle(request, response) {
      const origin = requestOrigin(request);
      if (!origin) return send(response, 403, { error: 'origin-rejected' }, { connection: 'close' });
      const operation = routes.get(request.url);
      if (!operation) return send(response, 404, { error: 'receiver-route' }, { connection: 'close' });
      if (request.method !== 'POST') return send(response, 405, { error: 'method-not-allowed' }, { allow: 'POST', connection: 'close' });
      const { 'content-type': type, 'content-encoding': encoding, cookie } = request.headers;
      if (!/^application\/json(?:\s*;|$)/i.test(type ?? '') || (encoding && encoding !== 'identity')) {
        return send(response, 415, { error: 'content-type' }, { connection: 'close' });
      }
      if (inFlight >= 8 || shutdown.signal.aborted) return send(response, 503, { error: 'receiver-busy' }, { connection: 'close' });
      inFlight++;
      let locked;
      try {
        const bodyLimit = operation === 'binding' ? 8192 : 4096;
        const input = await readBody(request, operation === 'exchange' ? MAX_WIRE + 4096 : bodyLimit);
        for (const [id, item] of sessions) {
          if (!item.busy && item.autoPairing?.expires <= Date.now()) item.autoPairing = undefined;
          if (!item.busy && !item.binding && !(item.inspection?.expires > Date.now())) sessions.delete(id);
        }
        const cookieName = sessionCookieName(origin);
        const cookieIds = cookie?.split(/;\s*/).filter(value => value.startsWith(cookieName + '=')) ?? [];
        const session = cookieIds.length === 1 ? sessions.get(cookieIds[0].slice(cookieName.length + 1)) : undefined;
        if (session && session.origin !== origin) throw new BridgeError(403, 'origin-rejected');
        // Ordinary health checks must not block an exchange on the session lock.
        const readOnlyBinding = operation === 'binding' && hasKeys(input, []);
        const activeHealth = readOnlyBinding && session?.binding?.pairingEpoch && (!session.busy || ['exchange', 'auto-start', 'auto-finish'].includes(session.busy));
        if (session?.busy && !activeHealth) throw new BridgeError(409, 'receiver-busy');
        if (session && !activeHealth) { session.busy = operation; locked = session; }
        const binding = session?.binding;
        let value, headers;
        if (operation === 'inspect') ({ value, headers } = await inspect(input, origin, cookieName, session));
        if (operation === 'pair') {
          value = await pair(input, session);
          if (session) session.autoPairing = undefined;
        }
        if (operation === 'auto-start') value = await autoStart(input, session);
        if (operation === 'auto-finish') value = await autoFinish(input, session);
        if (operation === 'exchange') value = await exchange(input, binding);
        if (operation === 'binding') {
          value = readOnlyBinding ? await readBinding(session) : await rediscover(input, session);
        }
        if (operation === 'revoke') {
          if (!hasKeys(input, [])) throw new BridgeError(400, 'invalid-request');
          if (session) { session.binding = null; session.inspection = undefined; session.autoPairing = undefined; }
          let remoteRevoked = false;
          if (binding) {
            if (!binding.pairingEpoch) await bindingStatus(binding);
            if (binding.pairingEpoch) {
              const reply = await upstream(binding, 'POST', '/v1/pairing/revoke', {
                operationId: randomUUID(), pairingEpoch: binding.pairingEpoch,
              });
              remoteRevoked = reply.status === 200 && reply.body?.state === 'REVOKED' && reply.body.pairingEpoch === binding.pairingEpoch;
            }
          }
          value = { localRevoked: true, remoteRevoked };
        }
        send(response, 200, value, headers);
      } catch (error) {
        send(response, error instanceof BridgeError ? error.status : 503,
          { error: error instanceof BridgeError ? error.message : 'bridge-unavailable' }, { connection: 'close' });
      } finally {
        if (locked) locked.busy = false;
        inFlight--;
      }
    },
    async close() {
      shutdown.abort();
      sessions.clear();
      await build?.catch(() => {});
      if (cache) await rm(cache, { recursive: true, force: true });
    },
  };
}

module.exports = { bindingView, createReceiverWebBridge, isReceiverBridgeRoute };
