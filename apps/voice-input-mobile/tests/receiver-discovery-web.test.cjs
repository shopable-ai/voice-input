'use strict';

const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const { RECEIVER_DISCOVERY_PATH, createReceiverDiscoveryWeb } = require('../scripts/receiver-discovery-web.cjs');
const { candidateAddress, discoverReceivers, isReceiverAddress, normalizeReceiverAddressInput,
  receiverAddresses, receiverAddressForForm, receiverAddressForNative, receiverEndpoints, visibleReceiverCandidates } = require('../src/receiverDiscovery.ts');

test('manual address accepts an HTTPS clipboard value and common Chinese keyboard punctuation', () => {
  for (const [input, expected] of [
    ['https://192.168.1.101:8081', '192.168.1.101:8081'],
    ['192。168。1。101：8081', '192.168.1.101:8081'],
    ['［fd00::a］：8081', '[fd00::a]:8081'],
  ]) {
    assert.equal(normalizeReceiverAddressInput(input), expected);
    assert.equal(isReceiverAddress(expected), true);
  }
  assert.equal(isReceiverAddress(normalizeReceiverAddressInput('https://receiver.local:8081/path')), false);
});

test('a discovered or saved scoped IPv6 address uses the original interface when sent to Android', () => {
  for (const zone of ['4', '254', 'wlan0']) {
    const host = 'fe80::1%' + zone;
    const native = '[' + host + ']:8081';
    const form = candidateAddress({ name: 'Mac', host, port: 8081 });
    assert.equal(form, '[fe80::1%25' + zone + ']:8081');
    assert.equal(form, receiverAddressForForm(native));
    assert.equal(isReceiverAddress(form), true);
    assert.equal(receiverAddressForNative(form), native);
  }
  for (const address of ['192.168.1.101:8081', 'receiver.local:8081', '[fd00::a]:8081']) {
    assert.equal(receiverAddressForForm(address), address);
    assert.equal(receiverAddressForNative(address), address);
  }
});

const service = '_voice-input._tcp';
const browse = ['-m', '-t', '2', '-B', service, 'local.'];
const start = 'Browsing for ' + service + '.local.\n18:00:00.000  ...STARTING...\n';
const row = (name, network = '4', action = 'Add') =>
  '18:00:00.100  ' + action + '        2   ' + network + ' local.               ' + service + '.   ' + name + '\n';
const resolution = (network, target = 'receiver.local.:8443') =>
  '18:00:02.000  instance.' + service + '.local. can be reached at ' + target + ' (interface ' + network + ') Flags: 2\n';
const addressRecord = (network, host, ip = '192.168.1.50', action = 'Add', ttl = 120) =>
  '18:00:02.111  ' + action + '  40000003  ' + network + '  ' + host + '  ' + ip + '  ' + ttl + '\n';

function stubDnsSd(reply) {
  const calls = [];
  let active = 0;
  let peak = 0;
  const spawnProcess = (file, args) => {
    assert.equal(file, '/usr/bin/dns-sd');
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    active++;
    peak = Math.max(peak, active);
    const call = {
      args,
      write(stdout) { child.stdout.write(stdout); },
      finish(stdout = '', code = 0) {
        active--;
        child.stdout.end(stdout);
        child.stderr.end();
        child.emit('close', code);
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
  const discovery = createReceiverDiscoveryWeb({ platform: 'darwin', ...options });
  const server = http.createServer(discovery.handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await discovery.close();
    await new Promise(resolve => server.close(resolve));
  });
  const port = server.address().port;
  const request = options => new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path: RECEIVER_DISCOVERY_PATH, ...options }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: JSON.parse(body) }));
      response.on('error', reject);
    }).on('error', reject).end();
  });
  return { request, port, server, close: discovery.close };
}

test('only resolves active local voice-input advertisements and returns their advertised addresses', async t => {
  const name = ' Mac 文稿; & dev';
  const rows = row(name) + row(name, '7') + row('Wrong host') + row('Wrong interface') + row('Wrong port') +
    row('Removed') + row('Removed', '4', 'Rmv') + row('Invalid interface', '0') +
    row('Other service').replace(service, '_voice-echo._tcp') + row('Other domain').replace('local.', 'test.');
  const dns = stubDnsSd(call => {
    if (call.args.includes('-B')) return call.finish(start + rows);
    const network = call.args[1];
    if (call.args.includes('-G')) {
      const host = call.args.at(-1);
      return call.finish(addressRecord('99', host, '192.168.1.98') + addressRecord(network, 'wrong.local.', '192.168.1.99') +
        addressRecord(network, host, '8.8.8.8') + addressRecord(network, host, '192.168.1.51') +
        addressRecord(network, host, '192.168.1.51', 'Rmv', 0) + addressRecord(network, host, 'fd00::50%<0>') +
        addressRecord(network, host));
    }
    switch (call.args[6]) {
      case 'Wrong host': return call.finish(resolution(network, 'example.org.:8443'));
      case 'Wrong interface': return call.finish(resolution('99'));
      case 'Wrong port': return call.finish(resolution(network, 'receiver.local.:65536'));
      default: return call.finish(resolution(network, 'Receiver.LOCAL.:8443') + ' endpoint=https://decoy.example\n');
    }
  });
  const route = await openRoute(t, dns);
  const response = await route.request({ headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { version: 1, candidates: [{ name: name.trim(), host: '192.168.1.50', port: 8443 }] });
  assert.equal(response.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['access-control-allow-origin'], undefined);
  assert.deepEqual(dns.calls.filter(call => !call.args.includes('-G')).map(call => call.args), [browse,
    ...[[name, '4'], [name, '7'], ['Wrong host', '4'], ['Wrong interface', '4'], ['Wrong port', '4']]
      .map(([label, network]) => ['-i', network, '-t', '1', '-m', '-L', label, service, 'local.']),
  ]);
  assert.deepEqual(dns.calls.filter(call => call.args.includes('-G')).map(call => call.args), ['4', '7'].map(network =>
    ['-i', network, '-fmc', '-t', '1', '-G', 'v4v6', 'receiver.local.']));
});

test('bounds concurrent lookups, coalesces scans, and allows a fresh empty search', async t => {
  let beginBrowse;
  const started = new Promise(resolve => { beginBrowse = resolve; });
  const dns = stubDnsSd(call => {
    if (call === dns.calls[0]) return beginBrowse(call);
    if (call.args.includes('-B')) return call.finish(start);
    if (call.args.includes('-G')) return call.finish(addressRecord(call.args[1], call.args.at(-1)));
    call.finish(resolution(call.args[1]));
  });
  const route = await openRoute(t, dns);
  const first = route.request();
  const pendingBrowse = await started;
  const secondAccepted = once(route.server, 'request');
  const second = route.request();
  await secondAccepted;
  pendingBrowse.finish(start + Array.from({ length: 25 }, (_, i) => row('Receiver ' + i)).join(''));
  const [firstResponse, secondResponse] = await Promise.all([first, second]);
  assert.equal(firstResponse.status, 200);
  assert.equal(firstResponse.body.candidates.length, 16);
  assert.deepEqual(firstResponse.body, secondResponse.body);
  assert.equal(dns.calls.length, 33);
  assert.equal(dns.peak, 4);
  assert.deepEqual((await route.request()).body, { version: 1, candidates: [] });
  assert.equal(dns.calls.length, 34);
});

test('accepts the space-padded hour emitted by macOS dns-sd before 10 AM', async t => {
  const morning = output => output.replaceAll('18:00:', ' 2:00:');
  const dns = stubDnsSd(call => {
    const reply = call.args.includes('-B') ? start + row('Receiver') : call.args.includes('-G')
      ? addressRecord(call.args[1], call.args.at(-1)) : resolution(call.args[1]);
    call.finish(morning(reply));
  });
  const route = await openRoute(t, dns);
  const response = await route.request();
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.candidates, [{ name: 'Receiver', host: '192.168.1.50', port: 8443 }]);
});

test('legacy per-process announcements stay out of discovery while stable identities keep their display names', async t => {
  const labels = ['Same Mac [1234567890ab4def]', 'Same Mac [fedcba0987654321]'];
  const deviceId = '12345678-90ab-4def-8123-123456789abc';
  const host = 'voice-input-' + deviceId.replaceAll('-', '') + '.local';
  const dns = stubDnsSd(call => {
    if (call.args.includes('-B')) return call.finish(start + labels.map(label => row(label)).join(''));
    if (call.args.includes('-G')) return call.finish(addressRecord('4', host + '.', 'fe80:0:0:0:0:0:0:1%<4>'));
    if (call.args[6] === labels[0]) return call.finish(resolution('4', host + '.:8443') + ' major=1 id=' + deviceId + '\n');
    return call.finish(resolution('4', 'voice-input-fedcba0987654321.local.:8444') + ' major=1\n');
  });
  const route = await openRoute(t, dns);
  const candidate = { name: 'Same Mac', host: 'fe80::1%4', port: 8443, deviceId };
  assert.deepEqual((await route.request()).body, { version: 1, candidates: [candidate] });
  assert.equal(candidateAddress(candidate), '[fe80::1%254]:8443');
  assert.equal(isReceiverAddress(candidateAddress(candidate)), true);
});

test('Bonjour SRV preserves 48448, distinct 48449 and the legacy fallback through the Web directory', async t => {
  const a = {name:'电脑 A', host:'192.168.1.40', port:48448, deviceId:'44444444-4444-4444-8444-444444444444'};
  const b = {...a, port:48449, deviceId:'22222222-2222-4222-8222-222222222222'};
  const legacy = {name:a.name, host:a.host, port:a.port};
  const moved = {...b, host:'192.168.1.41'};
  const records = [legacy,a,b,moved,{...b,port:49999}].map((pc,i) => ({
    pc, iface:String(i+1), major:i===4?'2':'1',
    label:pc.deviceId ? pc.name+' ['+pc.deviceId.replaceAll('-','').slice(0,16)+']' : pc.name,
  }));
  const dns = stubDnsSd(call => {
    if (call.args.includes('-B')) return call.finish(start+records.map(r=>row(r.label,r.iface)).join(''));
    const {pc,iface,major} = records[Number(call.args[1])-1];
    if (call.args.includes('-G')) return call.finish(addressRecord(iface,call.args.at(-1),pc.host));
    call.finish(resolution(iface,'receiver.local.:'+pc.port)+(pc.deviceId?' major='+major+' id='+pc.deviceId+'\n':''));
  });
  const route = await openRoute(t,dns);
  const {body} = await route.request();
  t.mock.method(globalThis,'fetch',async()=>Response.json(body));
  const directory = await discoverReceivers(new AbortController().signal);
  assert.deepEqual(directory,[legacy,a,b,moved]);
  assert.deepEqual(visibleReceiverCandidates(directory),[a,b]);
  assert.deepEqual(visibleReceiverCandidates(directory,[{address:candidateAddress(a),deviceId:a.deviceId}]),[b]);
  assert.deepEqual(visibleReceiverCandidates([{...legacy,port:48449},legacy]),[{...legacy,port:48449},legacy]);
  console.info('synthetic DNS-SD',JSON.stringify({records,directory,rows:visibleReceiverCandidates(directory).map(candidateAddress)}));
});

test('PC05 keeps all live addresses and port updates for the same Bonjour identity before row deduplication', async t => {
  const deviceId = '12345678-90ab-4def-8123-123456789abc';
  const dns = stubDnsSd(call => {
    if (call.args.includes('-B')) return call.finish(start + row('Mac'));
    if (call.args.includes('-G')) {
      const record = (ip, action) => addressRecord('4', call.args.at(-1), ip, action);
      return call.finish(record('fd00::9') + record('192.168.1.50') + record('192.168.1.51') +
        record('192.168.1.52') + record('192.168.1.52', 'Rmv') + record('192.168.1.51') + record('8.8.8.8'));
    }
    const srv = port => resolution('4', 'receiver.local.:' + port) + ' major=1 id=' + deviceId + '\n';
    call.finish(srv(48448) + srv(48449) + srv(48449));
  });
  const route = await openRoute(t, dns);
  const { body } = await route.request();
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const directory = await discoverReceivers(new AbortController().signal);
  assert.deepEqual(directory.map(candidateAddress).sort(), [
    '192.168.1.50:48448', '192.168.1.50:48449', '192.168.1.51:48448', '192.168.1.51:48449',
    '[fd00::9]:48448', '[fd00::9]:48449',
  ]);
  assert.ok(directory.every(pc => pc.deviceId === deviceId && pc.name === 'Mac'));
  assert.deepEqual(receiverAddresses(receiverEndpoints(directory).endpoints, deviceId), directory.map(candidateAddress));
  assert.equal(visibleReceiverCandidates(directory).length, 1);
  assert.deepEqual(visibleReceiverCandidates(directory, [{ deviceId, address: '192.168.1.50:48448' }]), []);
  assert.equal(dns.calls.length, 3);
});

test('PC04 bounds address fan-out without hiding another instance or exposing a disputed address', async t => {
  const ids = ['12345678-90ab-4def-8123-123456789abc', 'fedcba98-7654-4321-8123-123456789abc'];
  const dns = stubDnsSd(call => {
    if (call.args.includes('-B')) return call.finish(start + row('Mac', '4') + row('Mac', '5'));
    const network = call.args[1];
    if (call.args.includes('-G')) {
      const record = n => addressRecord(network, call.args.at(-1), '192.168.1.' + n);
      return call.finish(network === '4' ? Array.from({ length: 24 }, (_, i) => record(i + 1)).join('') : record(100) + record(20));
    }
    call.finish(resolution(network) + ' major=1 id=' + ids[Number(network) - 4] + '\n');
  });
  const route = await openRoute(t, dns);
  const { body } = await route.request();
  t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const directory = await discoverReceivers(new AbortController().signal);
  assert.equal(directory.length, 16);
  assert.equal(visibleReceiverCandidates(directory).length, 2);
  assert.ok(directory.some(pc => pc.host === '192.168.1.100' && pc.deviceId === ids[1]));
  // The first instance's 20th address is the second instance's second address.
  assert.deepEqual(directory.filter(pc => pc.host === '192.168.1.20').map(pc => pc.deviceId).sort(), ids);
  const { endpoints, identityConflict } = receiverEndpoints(directory);
  assert.equal(identityConflict, true);
  assert.ok(endpoints.every(pc => pc.host !== '192.168.1.20'));
});

test('one candidate per device and no second row for the current pairing, including across addresses', () => {
  const a = { name: 'Same Mac', host: 'a.local', port: 8443, deviceId: '12345678-90ab-4def-8123-123456789abc' };
  const b = { ...a, host: 'b.local', deviceId: 'fedcba98-7654-4321-8123-123456789abc' };
  const moved = { ...a, host: 'new-a.local', port: 8444 };
  assert.deepEqual(visibleReceiverCandidates([a, moved, b]), [a, b]);
  assert.deepEqual(visibleReceiverCandidates([moved, b], [{ deviceId: a.deviceId, address: 'a.local:8443' }]), [b]);
  const legacy = { name: 'Other Mac', host: 'A.local', port: 8443 };
  assert.deepEqual(visibleReceiverCandidates([legacy, b], [{ deviceId: a.deviceId, address: 'a.local:8443' }]), [b]);
  assert.deepEqual(visibleReceiverCandidates([legacy, a, moved, b]), [a, b]);
  assert.deepEqual(visibleReceiverCandidates([a, legacy, b]), [a, b]);
  const alternateId = { ...b, host: a.host };
  for (const conflict of [[alternateId, a], [a, alternateId, legacy, a]]) {
    assert.deepEqual(visibleReceiverCandidates(conflict), []);
    assert.deepEqual(visibleReceiverCandidates([...conflict, b]), [b]);
  }
  const target = { deviceId: a.deviceId, address: 'a.local:8443' };
  assert.deepEqual(visibleReceiverCandidates([alternateId, a, b], [target]), [b]);
  assert.deepEqual(visibleReceiverCandidates([alternateId], [target]), []);
});

test('one row per advertised identity, preserving different ports and anonymous endpoints', () => {
  const first = { name: 'Mac', host: '192.168.1.50', port: 8443, deviceId: '12345678-90ab-4def-8123-123456789abc' };
  const second = { ...first, name: 'Other Mac', port: 8444, deviceId: 'fedcba98-7654-4321-8123-123456789abc' };
  const otherHost = { ...first, host: '192.168.1.51', deviceId: '871462bd-9e81-42cb-be1e-3a2912da4583' };
  const duplicate = { ...first, port: 8445 };
  assert.deepEqual(visibleReceiverCandidates([first, {...first, name: 'Later name'}, otherHost, duplicate, second]), [first, otherHost, second]);
  assert.deepEqual(visibleReceiverCandidates([second, otherHost, first]), [second, otherHost, first]);
  assert.deepEqual(visibleReceiverCandidates([{...first, deviceId:undefined}, first, second]), [first, second]);
  const target = { deviceId: first.deviceId, address: candidateAddress(first) };
  assert.deepEqual(visibleReceiverCandidates([first, second, otherHost, duplicate], [target]), [second, otherHost]);
  assert.deepEqual(visibleReceiverCandidates([{...second, port:first.port}, otherHost], [target]), [otherHost]);
  const scoped = { name: 'IPv6', host: 'fe80::1%en0', port: 8443 };
  const scopedSecond = { ...scoped, host: 'FE80:0:0:0:0:0:0:1%en0', port: 8444 };
  const otherScope = { ...scoped, host: 'fe80::1%en1' };
  assert.deepEqual(visibleReceiverCandidates([scopedSecond, scoped, otherScope]), [scopedSecond, scoped, otherScope]);
  assert.deepEqual(visibleReceiverCandidates([scoped, {...scopedSecond, port:8443}, {...scoped, host:'fe80::1%EN0'}]),
    [scoped, {...scoped, host:'fe80::1%EN0'}]);
  assert.equal(candidateAddress(scopedSecond), '[FE80:0:0:0:0:0:0:1%25en0]:8444');
});

test('HTTPS endpoint comparison preserves port, identity conflicts and every original authentication hint', () => {
  const legacy = {name:'Office', host:'Desk.LOCAL.', port:8443};
  const alias = {...legacy, host:'desk.local'};
  const a = {...alias, deviceId:'A'}, b = {...legacy, deviceId:'B'};
  const second = {...b, port:8444};
  const known = [Object.freeze({deviceId:'A',address:'DESK.local:08443'})];
  assert.deepEqual(visibleReceiverCandidates([legacy,alias,{...legacy,port:8444}]),[legacy,{...legacy,port:8444}]);
  assert.deepEqual(visibleReceiverCandidates([legacy,second],known),[second]);
  for (const rows of [[a,b,legacy,a,second],[b,alias,second],[alias,b,second,b]]) {
    assert.deepEqual(receiverEndpoints(rows, known), {identityConflict:true,endpoints:[second]});
    assert.deepEqual(visibleReceiverCandidates(rows, known), [second]);
  }
  const moved = {...a, host:'192.0.2.5'}, alternate = {...moved, port:8444};
  const scan = receiverEndpoints([legacy,a,moved,alternate,second],known);
  assert.equal(scan.identityConflict,false);
  assert.deepEqual(receiverAddresses(scan.endpoints,'A'),['desk.local:8443','192.0.2.5:8443','192.0.2.5:8444']);
  assert.deepEqual(visibleReceiverCandidates(scan.endpoints,known),[second]);
  assert.equal(known[0].address,'DESK.local:08443');
});

test('rejects nonlocal browser origins and methods before launching discovery', async t => {
  const dns = stubDnsSd(() => assert.fail('Unexpected discovery'));
  const route = await openRoute(t, dns);
  for (const headers of [
    { origin: 'http://localhost:' + route.port },
    { origin: 'null' },
    { host: 'external.test:' + route.port },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
  ]) {
    assert.equal((await route.request({ headers })).status, 403);
  }
  const post = await route.request({ method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.allow, 'GET');
  assert.equal(dns.calls.length, 0);
});

test('distinguishes unavailable browsing and failed resolution from an empty result', async t => {
  const unsupported = await openRoute(t, { platform: 'linux', spawnProcess: () => assert.fail('Unexpected discovery') });
  assert.equal((await unsupported.request()).status, 503);
  const browseFailure = await openRoute(t, stubDnsSd(call => call.finish('DNSService call failed\n')));
  assert.equal((await browseFailure.request()).status, 503);
  const resolveFailure = await openRoute(t, stubDnsSd(call =>
    call.finish(call.args.includes('-B') ? start + row('Receiver') : 'Lookup timed out\n')));
  assert.equal((await resolveFailure.request()).status, 503);
  const missingIP = await openRoute(t, stubDnsSd(call => call.finish(call.args.includes('-B') ? start + row('Receiver') :
    call.args.includes('-G') ? addressRecord('4', 'receiver.local.', '127.0.0.1') : resolution('4'))));
  assert.equal((await missingIP.request()).status, 503);
});

test('bounds subprocess output and time and stops in-flight work on shutdown', async t => {
  const oversized = stubDnsSd(call => call.write('x'.repeat(64 * 1024 + 1)));
  const oversizedRoute = await openRoute(t, oversized);
  assert.equal((await oversizedRoute.request()).status, 503);
  assert.equal(oversized.calls[0].signal, 'SIGKILL');

  t.mock.timers.enable({ apis: ['setTimeout'] });
  let beginBrowse;
  const started = new Promise(resolve => { beginBrowse = resolve; });
  const dns = stubDnsSd(beginBrowse);
  const route = await openRoute(t, dns);
  const hung = route.request();
  const child = await started;
  t.mock.timers.tick(2500);
  assert.equal((await hung).status, 503);
  assert.equal(child.signal, 'SIGKILL');

  const secondAccepted = once(route.server, 'request');
  const shutdown = route.request();
  await secondAccepted;
  await route.close();
  assert.equal((await shutdown).status, 503);
  assert.equal(dns.calls[1].signal, 'SIGKILL');
  assert.equal(dns.active, 0);
});

test('web client requests only the same-origin route and rejects invalid, missing or unavailable results', async t => {
  const candidate = { name: 'Main Mac', host: '192.168.1.50', port: 8443 };
  let response;
  const fetch = t.mock.method(globalThis, 'fetch', async () => response);
  const { signal } = new AbortController();
  response = Response.json({ version: 1, candidates: [candidate] });
  assert.deepEqual(await discoverReceivers(signal), [candidate]);
  assert.deepEqual(fetch.mock.calls[0].arguments, [RECEIVER_DISCOVERY_PATH,
    { signal, cache: 'no-store', redirect: 'error', mode: 'same-origin', headers: { Accept: 'application/json' } },
  ]);
  response = Response.json({ version: 1, candidates: [] });
  assert.deepEqual(await discoverReceivers(signal), []);
  for (const invalid of [
    new Response('<html>Metro fallback</html>'),
    Response.json({ version: 1, candidates: [] }, { status: 503 }),
    Response.json({ version: 2, candidates: [] }),
    Response.json({ version: 1, candidates: [{ ...candidate, host: 'outside.example' }] }),
    Response.json({ version: 1, candidates: [{ ...candidate, host: 'receiver.local' }] }),
    Response.json({ version: 1, candidates: [{ ...candidate, name: '\u202efake' }] }),
    Response.json({ version: 1, candidates: [{ ...candidate, port: 0 }] }),
  ]) {
    response = invalid;
    await assert.rejects(discoverReceivers(signal));
  }
});
