'use strict';

const { spawn } = require('node:child_process');

const ASR_DISCOVERY_PATH = '/voice-input/asr-discovery.json';
const DNS_SD = '/usr/bin/dns-sd';
const SERVICE_TYPE = '_voice-asr._tcp';
const DOMAIN = 'local.';
const MAX_LOOKUPS = 16;
const PARALLEL_LOOKUPS = 8;
const MAX_OUTPUT = 64 * 1024;
const BROWSE_LINE = /^\d{2}:\d{2}:\d{2}\.\d{3} {2}(Add|Rmv) +[\dA-F]+ +(\d+) local\. +_voice-asr\._tcp\. {5}(.+)$/i;
const RESOLVE_LINE = /^\d{2}:\d{2}:\d{2}\.\d{3} {2}.*\._voice-asr\._tcp\.local\. can be reached at \S+:\d+ \(interface (\d+)\)(?: Flags: [\dA-F]+)?$/i;

function runDnsSd(spawnProcess, args, timeout, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawnProcess(DNS_SD, args, { env: { LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe'] });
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
      if (failed || code !== 0) reject(new Error('dns-sd failed'));
      else resolve(Buffer.concat(chunks, size).toString('utf8'));
    });
  });
}

function browsedInstances(output) {
  const lines = output.split('\n');
  if (!lines.some(line => /^\d{2}:\d{2}:\d{2}\.\d{3} {2}\.\.\.STARTING\.\.\.$/.test(line)) ||
      lines.some(line => /^\d{2}:\d{2}:\d{2}\.\d{3} {2}Error code /.test(line))) {
    throw new Error('Bonjour browse unavailable');
  }
  const instances = new Map();
  for (const line of lines) {
    // dns-sd pads the service type to 20 columns, then prints one space and the raw instance name.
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

function endpointFromTxt(line) {
  if (!line?.startsWith(' ') || line.includes('<< invalid data >>')) return null;
  // Apple dns-sd separates entries with spaces and backslash-escapes shell metacharacters within each entry.
  const fields = line.match(/(?:\\.|[^ \\])+/g) ?? [];
  const endpoints = fields.filter(field => /^endpoint=/i.test(field));
  if (endpoints.length !== 1) return null;
  const value = endpoints[0].slice('endpoint='.length).replace(/\\([&;'*~()[\]$])/g, '$1');
  // Match the TLS authority and paths accepted by the ASR settings.
  const match = /^(https|wss):\/\/(\[[a-f\d:.]+\]|[a-z\d.-]+)(?::(\d{1,5}))?(\/[a-z\d._~!$&'()*+,;=:@/%-]*)?$/i.exec(value);
  if (!match || /%(?![a-f\d]{2})/i.test(value)) return null;
  const url = URL.parse(value);
  if (!url || url.port === '0' || (url.protocol === 'https:' && match[4] !== '/recognize')) return null;
  if (!url.hostname.startsWith('[') && !url.hostname.replace(/\.$/, '').split('.').every(label =>
    /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label))) return null;
  return url.href;
}

async function browseServices(spawnProcess, signal) {
  const output = await runDnsSd(spawnProcess, ['-t', '2', '-B', SERVICE_TYPE, DOMAIN], 2500, signal);
  const instances = browsedInstances(output);
  const services = new Map();
  let completedLookups = 0;
  for (let offset = 0; offset < instances.length; offset += PARALLEL_LOOKUPS) {
    signal.throwIfAborted();
    const lookups = instances.slice(offset, offset + PARALLEL_LOOKUPS).map(async ({ networkInterface, name }) => {
      const args = ['-i', networkInterface, '-t', '1', '-m', '-L', name, SERVICE_TYPE, DOMAIN];
      const lines = (await runDnsSd(spawnProcess, args, 1250, signal)).split('\n');
      const index = lines.findIndex(line => RESOLVE_LINE.exec(line)?.[1] === networkInterface);
      return { name, endpoint: index === -1 ? null : endpointFromTxt(lines[index + 1]) };
    });
    for (const result of await Promise.allSettled(lookups)) {
      if (result.status !== 'fulfilled') continue;
      completedLookups++;
      const { endpoint } = result.value;
      if (endpoint && !services.has(endpoint)) services.set(endpoint, result.value);
    }
  }
  signal.throwIfAborted();
  if (instances.length && !completedLookups) throw new Error('Bonjour resolve unavailable');
  return [...services.values()];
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

function createAsrDiscoveryWeb({ platform = process.platform, spawnProcess = spawn } = {}) {
  const shutdown = new AbortController();
  let inFlight;
  return {
    async handle(request, response) {
      if (!isLocalRequest(request)) return send(response, 403, { error: 'origin-rejected' });
      if (request.method !== 'GET') return send(response, 405, { error: 'method-not-allowed' }, { allow: 'GET' });
      const unavailable = () => send(response, 503, { error: 'asr-discovery-unavailable' });
      if (platform !== 'darwin' || shutdown.signal.aborted) return unavailable();
      inFlight ??= browseServices(spawnProcess, shutdown.signal).finally(() => { inFlight = undefined; });
      try {
        send(response, 200, { version: 1, services: await inFlight });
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

module.exports = { ASR_DISCOVERY_PATH, createAsrDiscoveryWeb };
