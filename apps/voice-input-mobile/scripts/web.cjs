const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');

const port = Number(process.argv[2] ?? 8082);
const metroPort = Number(process.argv[3] ?? port + 1);
const host = '127.0.0.1';
const isolationHeaders = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
};

// Expo serves the HTML before Metro middleware. Supply the headers needed
// for SQLite's synchronous web worker on the loopback development origin.
const server = http.createServer((incoming, outgoing) => {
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
});

server.on('upgrade', (request, socket, head) => {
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
server.listen(port, host, () => console.log('Voice Input Web: http://' + host + ':' + port));
server.on('error', error => { console.error(error.message); expo.kill(); process.exitCode = 1; });
expo.on('exit', code => { server.closeAllConnections(); server.close(); process.exit(code ?? process.exitCode ?? 0); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => expo.kill(signal));
