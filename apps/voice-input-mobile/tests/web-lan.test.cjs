const assert = require('node:assert/strict');
const { test } = require('node:test');
const { webLanConfig } = require('../scripts/web-lan.cjs');

const env = {
  VOICE_INPUT_WEB_LAN_HOST: '192.168.50.8',
  VOICE_INPUT_WEB_LAN_CLIENT: '192.168.50.9',
  VOICE_INPUT_WEB_TLS_HOSTNAME: 'voice-test.local',
  VOICE_INPUT_WEB_TLS_CERT: '/test/cert.pem',
  VOICE_INPUT_WEB_TLS_KEY: '/test/key.pem',
};

test('LAN mode requires an explicit private listener and TLS materials', () => {
  assert.equal(webLanConfig({}, 8082), undefined);
  assert.throws(() => webLanConfig({ ...env, VOICE_INPUT_WEB_LAN_HOST: '0.0.0.0' }, 8082));
  assert.throws(() => webLanConfig({ ...env, VOICE_INPUT_WEB_TLS_KEY: '' }, 8082));
  assert.throws(() => webLanConfig({ ...env, VOICE_INPUT_WEB_TLS_HOSTNAME: 'voice-test.local/x' }, 8082));
});

test('HTTPS receiver APIs accept only the configured host and same-origin traffic', () => {
  const config = webLanConfig(env, 8082);
  const request = {
    method: 'POST',
    socket: { encrypted: true, remoteAddress: '192.168.50.9' },
    headers: { host: 'voice-test.local:8082', origin: config.origin, 'sec-fetch-site': 'same-origin' },
  };
  assert.equal(config.apiOrigin(request), config.origin);
  assert.equal(config.apiOrigin({ ...request, headers: { ...request.headers, origin: 'https://other.local' } }), null);
  assert.equal(config.apiOrigin({ ...request, headers: { ...request.headers, host: 'other.local:8082' } }), null);
  assert.equal(config.apiOrigin({ ...request, headers: { ...request.headers, 'sec-fetch-site': 'cross-site' } }), null);
  assert.equal(config.apiOrigin({ ...request, socket: { ...request.socket, encrypted: false } }), null);
  assert.equal(config.apiOrigin({ ...request, socket: { ...request.socket, remoteAddress: '192.168.50.10' } }), null);
  const withoutOrigin = { ...request, headers: { host: request.headers.host } };
  assert.equal(config.apiOrigin(withoutOrigin), null);
  assert.equal(config.acceptsApi({ ...withoutOrigin, method: 'GET' }), true);
});
