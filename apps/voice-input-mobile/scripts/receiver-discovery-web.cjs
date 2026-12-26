'use strict';

const { spawn } = require('node:child_process');
const { isIPv4, isIPv6 } = require('node:net');
const { isReceiverLanIP } = require('./web-lan.cjs');

const RECEIVER_DISCOVERY_PATH = '/voice-input/receiver-discovery.json';
const SERVICE_TYPE = '_voice-input._tcp';
const DOMAIN = 'local.';
const MAX_LOOKUPS = 16;
const PARALLEL_LOOKUPS = 4;
const MAX_OUTPUT = 64 * 1024;
// macOS dns-sd pads a single-digit hour with a space.
const BROWSE_LINE = /^[ \d]\d:\d{2}:\d{2}\.\d{3} {2}(Add|Rmv) +[\dA-F]+ +(\d+) local\. +_voice-input\._tcp\. {3}(.+)$/i;
const RESOLVE_LINE = /^[ \d]\d:\d{2}:\d{2}\.\d{3} {2}.*\._voice-input\._tcp\.local\. can be reached at ([a-z\d.-]+\.local\.):(\d{1,5}) \(interface (\d+)\)(?: Flags: [\dA-F]+)?$/i;
const ADDRESS_LINE = /^[ \d]\d:\d{2}:\d{2}\.\d{3} {2}(Add|Rmv) +[\dA-F]+ +(?:[A-Z?] +)?(\d+) +([a-z\d.-]+) +([^ ]+) +(\d+) *$/i;
const RECEIVER_ID = /^id=([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/;

function runDnsSd(spawnProcess, args, timeout, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawnProcess('/usr/bin/dns-sd', args, { env: { LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let size = 0;
    let failed = false;
    const stop = () => {
      if (failed) return;
      failed = true;
      child.kill('SIGKILL');
    };
    const timer = setTimeout(stop, timeout);
    signal.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', chunk => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_OUTPUT) stop();
      else chunks.push(chunk);
    });
    child.stderr.on('data', stop);
    child.once('error', () => { failed = true; });
    child.once('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (failed || code !== 0) reject(new Error('Bonjour unavailable'));
      else resolve(Buffer.concat(chunks, size).toString('utf8'));
    });
  });
}

function activeInstances(output) {
  const lines = output.split('\n');
  if (!lines.some(line => /^[ \d]\d:\d{2}:\d{2}\.\d{3} {2}\.\.\.STARTING\.\.\.$/.test(line)) ||
      lines.some(line => /^[ \d]\d:\d{2}:\d{2}\.\d{3} {2}Error code /.test(line))) {
    throw new Error('Bonjour browse unavailable');
  }
  const instances = new Map();
  for (const line of lines) {
    // dns-sd pads the type to 20 columns and adds a space before the raw instance name.
    const match = BROWSE_LINE.exec(line);
    if (!match) continue;
    const [, action, networkInterface, name] = match;
    if (Number(networkInterface) < 1 || Number(networkInterface) > 2147483647 ||
        !name.trim() || Buffer.byteLength(name) > 63 || /[\p{Cc}\uFFFD]/u.test(name)) continue;
    const key = networkInterface + ':' + name.toLowerCase();
    if (action === 'Add') instances.set(key, { networkInterface, name });
    else instances.delete(key);
  }
  return [...instances.values()].slice(0, MAX_LOOKUPS);
}

async function resolveInstance(spawnProcess, { networkInterface, name }, signal) {
  const args = ['-i', networkInterface, '-t', '1', '-m', '-L', name, SERVICE_TYPE, DOMAIN];
  const output = await runDnsSd(spawnProcess, args, 1250, signal);
  const lines = output.split('\n');
  for (const [index, line] of lines.entries()) {
    const match = RESOLVE_LINE.exec(line);
    if (!match || match[3] !== networkInterface) continue;
    const host = match[1].slice(0, -1).toLowerCase();
    const port = Number(match[2]);
    if (port < 1 || port > 65535 || host.length > 253 || !host.split('.').every(label =>
      /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label))) continue;
    const attributes = lines[index + 1]?.trim().split(/\s+/) ?? [];
    const deviceId = attributes.map(value => RECEIVER_ID.exec(value)?.[1]).find(Boolean);
    const legacyId = / \[([a-f0-9]{16})\]$/.exec(name)?.[1];
    if (!deviceId && legacyId && host === 'voice-input-' + legacyId + '.local') return null;
    let label = name.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim();
    if (deviceId && legacyId && deviceId.replaceAll('-', '').startsWith(legacyId)) label = label.slice(0, -19).trimEnd();
    const address = await resolveReceiverIp(spawnProcess, host, networkInterface, signal);
    return { name: label || address, host: address, port, ...(deviceId && { deviceId }) };
  }
  throw new Error('Bonjour advertisement could not be resolved');
}

async function resolveReceiverIp(spawnProcess, host, networkInterface, signal) {
  const args = ['-i', networkInterface, '-fmc', '-t', '1', '-G', 'v4v6', host + '.'];
  const output = await runDnsSd(spawnProcess, args, 1250, signal);
  const addresses = new Set();
  for (const line of output.split('\n')) {
    const match = ADDRESS_LINE.exec(line);
    if (!match) continue;
    const [, action, index, hostname, literal, ttl] = match;
    if (index !== networkInterface || hostname.toLowerCase().replace(/\.$/, '') !== host) continue;
    // macOS dns-sd prints an IPv6 scope as an interface name or as %<index>.
    const ip = literal.includes(':') ? literal.replace(/%<(\d+)>$/, (_, scope) => scope === '0' ? '' : '%' + scope) : literal;
    const [address, scope] = ip.split('%');
    if (!isReceiverLanIP(ip) || (scope && /^\d+$/.test(scope) && scope !== index)) continue;
    const normalizedIp = isIPv6(address)
      ? new URL('http://[' + address + ']/').hostname.slice(1, -1) + (scope ? '%' + scope : '') : ip;
    if (action === 'Add' && Number(ttl) > 0) addresses.add(normalizedIp);
    else addresses.delete(normalizedIp);
  }
  const address = [...addresses].find(isIPv4) ?? addresses.values().next().value;
  if (!address) throw new Error('Bonjour address could not be resolved');
  return address;
}

async function browseReceivers(spawnProcess, signal) {
  const output = await runDnsSd(spawnProcess, ['-m', '-t', '2', '-B', SERVICE_TYPE, DOMAIN], 2500, signal);
  const instances = activeInstances(output);
  const candidates = new Map();
  let resolved = false;
  for (let offset = 0; offset < instances.length; offset += PARALLEL_LOOKUPS) {
    signal.throwIfAborted();
    const lookups = instances.slice(offset, offset + PARALLEL_LOOKUPS)
      .map(instance => resolveInstance(spawnProcess, instance, signal));
    for (const result of await Promise.allSettled(lookups)) {
      if (result.status !== 'fulfilled') continue;
      resolved = true;
      if (!result.value) continue;
      const { name, host, port, deviceId } = result.value;
      candidates.set(JSON.stringify([name, host, port, deviceId]), result.value);
    }
  }
  signal.throwIfAborted();
  if (instances.length && !resolved) throw new Error('Bonjour resolve unavailable');
  return [...candidates.values()];
}

function isLocalRequest(request) {
  const { host, origin, 'sec-fetch-site': fetchSite } = request.headers;
  const suffix = request.socket.localPort === 80 ? '' : ':' + request.socket.localPort;
  return request.socket.remoteAddress === '127.0.0.1' &&
    (host === '127.0.0.1' + suffix || host === 'localhost' + suffix) &&
    (fetchSite === undefined || fetchSite === 'same-origin') &&
    (origin === undefined || origin === 'http://' + host);
}

function send(response, status, body, headers) {
  if (response.destroyed) return;
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'cross-origin-resource-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

function createReceiverDiscoveryWeb({ platform = process.platform, spawnProcess = spawn, acceptsRequest = isLocalRequest } = {}) {
  const shutdown = new AbortController();
  let inFlight;
  return {
    async handle(request, response) {
      if (!acceptsRequest(request)) return send(response, 403, { error: 'origin-rejected' });
      if (request.method !== 'GET') return send(response, 405, { error: 'method-not-allowed' }, { allow: 'GET' });
      const unavailable = () => send(response, 503, { error: 'receiver-discovery-unavailable' });
      if (platform !== 'darwin' || shutdown.signal.aborted) return unavailable();
      inFlight ??= browseReceivers(spawnProcess, shutdown.signal).finally(() => { inFlight = undefined; });
      try {
        send(response, 200, { version: 1, candidates: await inFlight });
      } catch {
        unavailable();
      }
    },
    async close() {
      shutdown.abort();
      await inFlight?.catch(() => {});
    },
  };
}

module.exports = { RECEIVER_DISCOVERY_PATH, createReceiverDiscoveryWeb };
