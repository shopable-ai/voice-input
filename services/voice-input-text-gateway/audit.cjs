'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const { performance } = require('node:perf_hooks');
const { checkServerIdentity } = require('node:tls');
const { setTimeout: sleep } = require('node:timers/promises');
const { readCredential } = require('./credential.cjs');
const E = require('../../apps/voice-input-mobile/src/refinement/engine.js');
const { CONTRACT, createTextModelRuntime } = require('../../apps/voice-input-mobile/src/refinement/textModel.js');

const ENDPOINT = 'https://192.168.28.244:19443/v1/chat/completions';
const MODEL = 'qwen2.5:1.5b';
const CA = fs.readFileSync(process.argv[2]);
const TOKEN = readCredential();
if (!TOKEN) throw new Error('Acceptance bearer unavailable in login Keychain');
const TEXTS = [
  '把 Kubernetis 的 deployment 和 config map 写到马克当文档里。',
  'Please document the Kubernets deployment process.',
  '在马克当文档里记下接口说明。',
  '先先记录评审结果。',
  '嗯，写下会议纪要。',
  'The server runs version 2.5. Do not restart it.',
  '不要删除 3 个旧文件。命令为 git status。',
  'Alice will review the Kubernetes deployment tomorrow.',
  '保留路径 /srv/voice/config.yaml 和标记 HTTP 503。',
  '重要重要，这个检测必须重复。',
];
const service = { location: 'local', endpoint: ENDPOINT, modelId: MODEL, auth: 'bearer', contractId: CONTRACT };
const deployments = [{ id: 'gateway-audit', revision: '1', credentialRevision: '1', service,
  evidenceRef: 'mac96-native-lan-gateway', dataPolicy: 'Synthetic gateway verification' }];
let peer;

function control(path, method = 'GET') {
  assert.match(path, /^\/(?:stats|disarm|arm\/(?:busy|rate-limited|bad-json|bad-schema|timeout|late))$/);
  const args = 'cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" && ' +
    'curl -fsS --unix-socket control.sock -X ' + method + ' http://localhost' + path;
  return JSON.parse(execFileSync('ssh', ['-T', '-o', 'BatchMode=yes', 'mac96', args], { timeout: 7000 }));
}

function post(endpoint, headers, body, options = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(endpoint, { method: 'POST', agent: false, ca: options.ca ?? CA,
      signal: options.signal, checkServerIdentity: options.checkServerIdentity ?? checkServerIdentity,
      headers: { ...headers, 'content-length': Buffer.byteLength(body) } }, async response => {
      try {
        peer = { address: response.socket.remoteAddress, protocol: response.socket.getProtocol() };
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        resolve({ status: response.statusCode, contentType: response.headers['content-type'], body: Buffer.concat(chunks).toString() });
      } catch (error) {
        reject(error);
      }
    });
    request.setTimeout(23000, () => request.destroy(new Error('request-timeout')));
    request.on('error', reject);
    request.end(body);
  });
}

let nextId = 0;
async function review(text, { timeoutMs = 5000, cancel = false } = {}) {
  const sequence = ++nextId;
  let httpStatus;
  const transport = { request: async ({ endpoint, headers, body, signal }) => {
    const response = await post(endpoint, headers, body, { signal });
    httpStatus = response.status;
    return response;
  } };
  const runtime = createTextModelRuntime({ deployments, transport, credentials: { read: async () => TOKEN } });
  const profile = { id: 'gateway-audit', version: '1', preset: 'clean', timeoutMs };
  const identity = { segmentId: 'audit-segment-' + sequence, attemptId: 'audit-attempt-' + sequence,
    profileVersion: profile.version, documentId: 'synthetic-gateway-audit', documentVersion: 1,
    documentGeneration: 1, sequence, formatIntent: 'h2', targetId: null, locale: 'mixed' };
  const ticket = runtime.authorize({ service, profile, identity, rawText: text, approved: true, purpose: 'text-refinement-trial' });
  if (cancel) ticket.cancel();
  const started = performance.now();
  const result = await E.refine({ rawText: text, identity }, profile, ticket.options);
  const spans = value => E.protectedSpans(value).map(({ kind, text }) => [kind, text]);
  assert.equal(result.rawText, text);
  assert.equal(result.identity.segmentId, identity.segmentId);
  assert.equal(result.productionEnabled, false);
  if (result.suggestionText !== null) assert.deepEqual(spans(text), spans(result.suggestionText));
  return { sequence, elapsedMs: Math.round(performance.now() - started),
    status: result.status, error: result.error, diagnostic: ticket.diagnostics().code,
    httpStatus: httpStatus ?? null, edits: result.aiChanges.length };
}

function delta(before, after) {
  assert.equal(after.run, before.run);
  return Object.fromEntries(Object.keys(before).filter(key => Number.isInteger(before[key]) && key !== 'inFlight')
    .map(key => [key, after[key] - before[key]]));
}

function proof(before, after) {
  return { run: after.run, startedAt: after.startedAt, from: before.requests, to: after.requests,
    delta: delta(before, after), events: after.recent.filter(event => event.seq > before.requests) };
}

function statistic(values) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return { p50: sorted[Math.ceil(sorted.length * 0.5) - 1], p95: sorted[Math.ceil(sorted.length * 0.95) - 1], max: sorted.at(-1) };
}

async function benchmark() {
  const before = control('/stats');
  const cold = await review(TEXTS[0]);
  const rows = [];
  for (let index = 0; index < 30; index++) rows.push(await review(TEXTS[index % TEXTS.length]));
  const eligible = rows.filter(row => row.status === 'suggestion-ready');
  return { path: peer, cold, warm: { rows, successes: eligible.length, failures: rows.length - eligible.length,
    within5000: eligible.filter(row => row.elapsedMs <= 5000).length, timingMs: statistic(eligible.map(row => row.elapsedMs)),
    withEdits: eligible.filter(row => row.edits > 0).length }, ...proof(before, control('/stats')) };
}

async function faults() {
  const before = control('/stats');
  const headers = { 'content-type': 'application/json' };
  assert.equal((await post(ENDPOINT, headers, '{}')).status, 401);
  assert.equal((await post(ENDPOINT, { ...headers, authorization: 'Bearer ' + 'A'.repeat(43) }, '{}')).status, 401);
  assert.equal((await post(ENDPOINT, { ...headers, authorization: 'Bearer ' + TOKEN }, '{"model":"other"}')).status, 400);
  const tlsTrust = await post(ENDPOINT.replace(':19443', ':19444'), headers, '{}').then(() => 'unexpected-http', error => error.code);
  assert.equal(tlsTrust, 'DEPTH_ZERO_SELF_SIGNED_CERT');
  const tlsHost = await post(ENDPOINT, headers, '{}', { checkServerIdentity: (_host, cert) => checkServerIdentity('wrong-name.invalid', cert) })
    .then(() => 'unexpected-http', error => error.code);
  assert.equal(tlsHost, 'ERR_TLS_CERT_ALTNAME_INVALID');
  const cancelled = await review(TEXTS[0], { cancel: true });
  assert.equal(cancelled.status, 'cancelled');
  const beforeFaults = control('/stats');
  assert.deepEqual(delta(before, beforeFaults), { tlsErrors: 1, untrustedTlsErrors: 1, untrustedHttp: 0,
    requests: 3, accepted: 0, modelDispatched: 0, modelCompleted: 0, modelEdits: 0, modelKept: 0, modelRejected: 0, disconnected: 0, replied: 3 });
  const tests = [];
  for (const [kind, status, diagnostic] of [
    ['busy', 503, 'http-failed'], ['rate-limited', 429, 'rate-limited'], ['bad-json', 200, 'response-json'],
    ['bad-schema', 200, 'response-schema'], ['timeout', null, 'timeout'], ['late', null, 'timeout'],
  ]) {
    control('/arm/' + kind, 'POST');
    try {
      const result = await review(TEXTS[1], { timeoutMs: kind === 'timeout' ? 800 : 5000 });
      assert.equal(result.httpStatus, status, kind);
      if (diagnostic === 'timeout') {
        assert.equal(result.error, 'timeout', kind);
        assert.ok(['cancelled', 'timeout'].includes(result.diagnostic), kind);
      } else {
        assert.equal(result.diagnostic, diagnostic, kind);
      }
      assert.equal(result.edits, 0, kind);
      tests.push({ kind, ...result });
    } finally {
      control('/disarm', 'POST');
    }
  }
  // Let the cancelled connection settle and check the next request is real and healthy.
  await sleep(250);
  const recovery = await review(TEXTS[1]);
  assert.equal(recovery.status, 'suggestion-ready');
  const after = control('/stats');
  const result = proof(before, after);
  const late = result.events.find(event => event.fault === 'late');
  assert.equal(late?.disconnected, true);
  assert.ok(Number.isInteger(late.modelMs));
  assert.equal(result.delta.modelDispatched, 2);
  assert.equal(result.delta.modelCompleted, 2);
  return { tlsTrust, tlsHost, cancelled, tests, recovery, ...result };
}

const mode = process.argv[3];
const action = mode === 'faults' ? faults : mode === 'benchmark' ? benchmark : null;
if (!action) throw new Error('Usage: node audit.cjs <CA PEM> <benchmark|faults>');
action().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
