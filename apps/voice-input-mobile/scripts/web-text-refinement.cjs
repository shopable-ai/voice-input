'use strict';

const { readFileSync } = require('node:fs');
const { TextDecoder } = require('node:util');
const { readCredential } = require('../../../services/voice-input-text-gateway/credential.cjs');
const { CONTRACT } = require('../src/refinement/textModel');
const { createHttpsTransport } = require('./text-model-https.cjs');
const { isLocalRequest, isJson, readBody, send } = require('./candidate-model-web.cjs');

// Keep the URL for this deployment compatible with older Web bundles.
const WEB_TEXT_REFINEMENT_ROUTE = '/__voice_refinement/mac96';
const SERVICE = {
  location: 'local', endpoint: 'https://192.168.28.244:19443/v1/chat/completions',
  modelId: 'qwen2.5:1.5b', contractId: CONTRACT, auth: 'bearer',
};
const DEPLOYMENT = {
  id: 'mac96-lan-text', revision: 'r22-lan-qwen-1', credentialRevision: 'keychain-r22-test',
  evidenceRef: 'services/voice-input-text-gateway/README.zh-CN.md',
  dataPolicy: 'Mac96 本地 Ollama 推理。网关内存仅保留脱敏计数和耗时，不记录文本。',
  service: SERVICE,
};
const DEPLOYMENT_VERSION = encodeURIComponent(JSON.stringify([DEPLOYMENT.id, DEPLOYMENT.revision, DEPLOYMENT.credentialRevision]));
const FAILURES = new Set(['network-tls', 'network-failed', 'timeout', 'response-type', 'response-json', 'response-limit']);

function createWebTextRefinementBridge({ caFile }) {
  // Explicitly scoped test CA and existing login Keychain item. The browser
  // receives neither and cannot pick a destination or supply upstream headers.
  const transport = caFile ? createHttpsTransport({ ca: readFileSync(caFile) }) : null;
  const token = transport ? readCredential() : null;
  return async (request, response) => {
    if (!transport) return send(response, 404, { error: 'not-found' });
    if (!isLocalRequest(request)) return send(response, 403, { error: 'origin-rejected' });
    if (request.method === 'GET') return send(response, 200, DEPLOYMENT);
    if (request.method !== 'POST') return send(response, 405, { error: 'method-not-allowed' }, { allow: 'GET, POST' });
    if (!isJson(request)) return send(response, 415, { error: 'request-type' }, { connection: 'close' });
    if (request.headers['x-voice-deployment'] !== DEPLOYMENT_VERSION) {
      return send(response, 409, { error: 'deployment-changed' }, { connection: 'close' });
    }

    const controller = new AbortController();
    const disconnect = () => controller.abort();
    const deadline = setTimeout(disconnect, 12_000);
    response.once('close', disconnect);
    try {
      const bytes = await readBody(request, 256 * 1024, controller.signal);
      const body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (JSON.parse(body)?.model !== SERVICE.modelId) return send(response, 400, { error: 'request-model' });
      if (controller.signal.aborted) return;
      if (!token) return send(response, 503, { error: 'credential-unavailable' });
      const focusedVoice = request.headers['x-voice-refinement-purpose'] === 'focused-voice-refinement';
      const reply = await transport.request({
        endpoint: SERVICE.endpoint, headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Authorization': 'Bearer ' + token,
          ...(focusedVoice ? { 'X-Voice-Refinement-Purpose': 'focused-voice-refinement' } : {}) },
        body, signal: controller.signal, timeoutMs: 10_000, maxResponseBytes: 128 * 1024,
      });
      if (controller.signal.aborted) return;
      if (reply.body.includes(token)) return send(response, 502, { error: 'credential-echo' });
      send(response, 200, reply);
    } catch (error) {
      if (controller.signal.aborted) return send(response, 504, { error: 'timeout' });
      if (FAILURES.has(error.message)) return send(response, 502, { error: error.message });
      send(response, error.status ?? 400, { error: 'request-invalid' }, { connection: 'close' });
    } finally {
      clearTimeout(deadline);
      response.off('close', disconnect);
    }
  };
}

module.exports = { WEB_TEXT_REFINEMENT_ROUTE, createWebTextRefinementBridge };
