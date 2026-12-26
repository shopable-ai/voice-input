const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { ASR_DISCOVERY_PATH, createAsrDiscoveryWeb } = require('./asr-discovery-web.cjs');
const { createCandidateModelWeb, isCandidateModelRoute } = require('./candidate-model-web.cjs');
const { WEB_TEXT_REFINEMENT_ROUTE, createWebTextRefinementBridge } = require('./web-text-refinement.cjs');
const { RECEIVER_DISCOVERY_PATH, createReceiverDiscoveryWeb } = require('./receiver-discovery-web.cjs');
const { createReceiverWebBridge, isReceiverBridgeRoute } = require('./receiver-web-bridge.cjs');
const { webLanConfig } = require('./web-lan.cjs');

const port = Number(process.argv[2] ?? 8082);
const metroPort = Number(process.argv[3] ?? port + 1);
const host = '127.0.0.1';
const lan = webLanConfig(process.env, port);
const asrDiscovery = createAsrDiscoveryWeb();
const receiverDiscovery = createReceiverDiscoveryWeb({ acceptsRequest: lan?.acceptsApi });
const receiverBridge = createReceiverWebBridge({ requestOrigin: lan?.apiOrigin });
// In a separate terminal: ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:11434:127.0.0.1:11434 mac96
// EXPO_PUBLIC_VOICE_REFINEMENT_TRIAL=1 VOICE_INPUT_OLLAMA_URL=http://127.0.0.1:11434 npm run web
const candidateModel = createCandidateModelWeb({
  enabled: process.env.EXPO_PUBLIC_VOICE_REFINEMENT_TRIAL === '1',
  ollamaUrl: process.env.VOICE_INPUT_OLLAMA_URL,
});
const textRefinement = createWebTextRefinementBridge({ caFile: lan ? undefined : process.env.VOICE_INPUT_MAC96_TEXT_CA });
const isolationHeaders = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
};

// Expo serves the HTML before Metro middleware. Supply the headers needed
// for SQLite's synchronous web worker on the development origin.
function handle(incoming, outgoing) {
  if (lan && !lan.acceptsConnection(incoming)) {
    outgoing.writeHead(403).end();
    return;
  }
  if (incoming.url === ASR_DISCOVERY_PATH) {
    void asrDiscovery.handle(incoming, outgoing);
    return;
  }
  if (incoming.url === RECEIVER_DISCOVERY_PATH) {
    void receiverDiscovery.handle(incoming, outgoing);
    return;
  }
  if (isReceiverBridgeRoute(incoming.url)) {
    void receiverBridge.handle(incoming, outgoing);
    return;
  }
  if (incoming.url === WEB_TEXT_REFINEMENT_ROUTE) {
    void textRefinement(incoming, outgoing);
    return;
  }
  if (isCandidateModelRoute(incoming.url)) {
    void candidateModel(incoming, outgoing);
    return;
  }
  const upstream = http.request({
    hostname: host, port: metroPort, path: incoming.url, method: incoming.method, headers: incoming.headers,
  }, response => {
    outgoing.writeHead(response.statusCode, { ...response.headers, ...isolationHeaders });
    response.pipe(outgoing);
  });
  upstream.on('error', () => {
    outgoing.writeHead(503, isolationHeaders);
    outgoing.end('Waiting for Expo Metro');
  });
  incoming.pipe(upstream);
}

const server = lan ? https.createServer({
  cert: readFileSync(lan.cert), key: readFileSync(lan.key),
}, handle) : http.createServer(handle);

server.on('upgrade', (request, socket, head) => {
  if ((lan && !lan.acceptsConnection(request)) || request.url === ASR_DISCOVERY_PATH || request.url === RECEIVER_DISCOVERY_PATH ||
      isReceiverBridgeRoute(request.url) || isCandidateModelRoute(request.url)) return socket.destroy();
  const upstream = net.connect(metroPort, host, () => {
    const headers = Object.entries(request.headers).map(([key, value]) => key + ': ' + value);
    upstream.write([request.method + ' ' + request.url + ' HTTP/' + request.httpVersion, ...headers, '', ''].join('\r\n'));
    if (head.length) upstream.write(head);
    upstream.pipe(socket).pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
});

const expo = spawn(process.execPath, [require.resolve('expo/bin/cli'), 'start', '--web', '--localhost', '--port', String(metroPort)], {
  env: { ...process.env, BROWSER: 'none' }, stdio: 'inherit',
});
server.listen(port, lan?.address ?? host, () => console.log('Huajiuxu Web: ' + (lan?.origin ?? 'http://' + host + ':' + port)));
server.on('error', error => {
  console.error(error.message);
  void asrDiscovery.close();
  void receiverDiscovery.close();
  void receiverBridge.close();
  expo.kill();
  process.exitCode = 1;
});
expo.on('exit', async code => {
  server.closeAllConnections();
  server.close();
  await Promise.all([asrDiscovery.close(), receiverDiscovery.close(), receiverBridge.close()]);
  process.exit(code ?? process.exitCode ?? 0);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  void asrDiscovery.close();
  void receiverDiscovery.close();
  void receiverBridge.close();
  expo.kill(signal);
});
