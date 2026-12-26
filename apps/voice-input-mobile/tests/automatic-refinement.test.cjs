'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { setImmediate: settle } = require('node:timers/promises');
const ts = require('typescript');
const { CONTRACT, createTextModelRuntime } = require('../src/refinement/textModel');

const filename = require.resolve('../src/refinement/automaticRefinement.ts');
const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const loaded = new Module(filename, module);
loaded.require = Module.createRequire(filename);
loaded._compile(outputText, filename);
const { AUTOMATIC_REFINEMENT_WAIT_MS, AutomaticRefinement, grantForDeployment,
  readAutomaticRefinementGrant } = loaded.exports;

// Exercise the same Store methods as the settings Save button in an isolated SQLite database.
// The journal, recorder and receiver are outside this storage boundary.
const storeFile = require.resolve('../src/storage.ts');
const storage = new Module(storeFile, module);
storage.require = name => name === './refinement/automaticRefinement' ? loaded.exports : {};
storage._compile(ts.transpileModule(readFileSync(storeFile, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText, storeFile);
function settingsStore(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('CREATE TABLE vi_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const db = {
    runSync: (query, ...args) => sql.prepare(query).run(...args),
    getFirstSync: (query, ...args) => sql.prepare(query).get(...args),
    withTransactionSync(work) {
      sql.exec('BEGIN');
      try { work(); sql.exec('COMMIT'); } catch (error) { sql.exec('ROLLBACK'); throw error; }
    },
  };
  const store = Object.create(storage.exports.Store.prototype);
  store.db = db;
  return {store, sql};
}

const deployment = {
  id: 'fixture-deployment', revision: 'revision-1', credentialRevision: 'credential-1',
  evidenceRef: 'mock transport', dataPolicy: 'ephemeral fixture',
  service: { location: 'local', endpoint: 'https://model.example.test/v1/chat/completions',
    modelId: 'fixture-model', contractId: CONTRACT, auth: 'bearer' },
};
const token = 'fixture-only-bearer';
const rawText = '📌 不要修改 API v2；Kubernetis 的 Helmv。用 `run()` 查看 /tmp/notes。';
const corrected = rawText.replace('Kubernetis', 'Kubernetes');

function segment(sequence = 1) {
  return Object.freeze({
    id: 'segment-' + sequence,
    rawText,
    payload: '## ' + rawText,
    identity: Object.freeze({ attemptId: 'attempt-' + sequence, documentId: 'private-document',
      documentGeneration: 42, documentVersion: 71, sequence, formatIntent: 'h2' }),
  });
}

function span(query, text) {
  const start = query.data.inputText.indexOf(text);
  assert.ok(start >= 0, 'fixture span missing: ' + text);
  return { start, end: start + text.length };
}

function edit(query, from = 'Kubernetis', to = 'Kubernetes') {
  return { ...span(query, from), from, to, kind: 'recognition', reason: 'fixture correction' };
}

function reply(query, { edits = [edit(query)], uncertain = [], identity = query.identity } = {}) {
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ model: deployment.service.modelId, choices: [{
      finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({
        schema: query.schema, identity, edits, uncertain,
      }) },
    }] }),
  };
}

function fixture({ descriptor = deployment, respond = reply, load = registration => registration } = {}) {
  const requests = [];
  const loads = [];
  const credentialReads = [];
  const runtime = createTextModelRuntime({
    deployments: [descriptor],
    credentials: { async read(binding) { credentialReads.push(binding); return token; } },
    transport: { async request(request) {
      const body = JSON.parse(request.body);
      const query = JSON.parse(body.messages[1].content);
      requests.push({ ...request, body, query });
      return respond(query);
    } },
  });
  const registration = { descriptor: runtime.describe(descriptor.service), runtime };
  const refinement = new AutomaticRefinement(async signal => {
    loads.push(signal);
    return load(registration);
  });
  return { refinement, registration, loads, credentialReads, requests };
}

function run(refinement, grant, input = segment()) {
  return refinement.run(grant, input, () => assert.fail('matching grant revoked'));
}

function clock(t) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return ms => { now += ms; t.mock.timers.tick(ms); };
}

test('equivalent saves and discarded edits keep authorization A for exactly one next request', async t => {
  const {store} = settingsStore(t);
  const {refinement, requests} = fixture();
  const savedA = {modelMode: 'mac96', service: deployment.service};
  store.saveRefinementDraft(JSON.stringify(savedA));
  const grant = grantForDeployment(deployment);
  store.saveAutomaticRefinement(grant);
  store.saveRefinementDraft(JSON.stringify({...savedA, modelMode: 'custom', profile: {version: 'updated'}}));
  for (const action of ['equivalent save', 'discard B edit']) {
    const draft = JSON.parse(store.refinementDraft());
    if (action === 'discard B edit') draft.service.modelId = 'uncommitted B';
    const restored = store.automaticRefinement();
    assert.deepEqual(restored, grant);
    refinement.setGrant(restored);
    const before = requests.length;
    assert.equal(await run(refinement, restored, segment(before + 1)), corrected);
    assert.deepEqual(requests.slice(before).map(r => r.endpoint), [deployment.service.endpoint]);
  }
});

test('live dictionary is an explicit personal-only choice with raw fallback and no model step', async () => {
  const {captureFocusedDictionary, applyFocusedDictionary} = loaded.exports;
  const term = {id: 'markdown', version: 'v1', standard: 'Markdown', aliases: ['马克当'], hints: ['格式'],
    source: 'user-confirmed', confirmed: true, enabled: true, scope: 'personal', scopeId: '',
    match: 'context', language: 'any', priority: 50};
  const draft = {profile: {id: 'personal', version: 'v1', preset: 'dictionary', terms: [term]},
    projectId: 'trial', sceneId: 'trial', textLocale: 'mixed'};
  const capture = value => captureFocusedDictionary(() => JSON.stringify(value));
  assert.equal(capture(draft), null);
  assert.equal(captureFocusedDictionary(() => { throw Error('store unavailable'); }), null);
  draft.focusedDictionary = true;
  for (const preset of ['raw', 'context', 'clean']) assert.equal(capture({...draft, profile: {...draft.profile, preset}}), null);
  const plan = capture(draft);
  const raw = '不要改 12.5%，请用马克当格式。';
  const repair = (plan, text = raw, start = performance.now()) => applyFocusedDictionary(plan,
    {...segment(), rawText: text}, 'zh', start);
  assert.equal(await repair(plan), raw.replace('马克当', 'Markdown'));
  assert.equal(await repair(plan, raw, performance.now() - 2401), raw);
  for (const text of ['找马克当。', '请保留“马克当格式”。', '请用 /tmp/马克当 格式', '马克当'.repeat(4100)+'格式']) {
    assert.equal(await repair(plan, text), text);
  }
  for (const update of [{enabled: false}, {scope: 'project', scopeId: 'trial'}, {language: 'ja'}, {standard: '删除'}]) {
    draft.profile.terms = [{...term, ...update}];
    assert.equal(await repair(capture(draft)), raw);
  }
  draft.profile.terms = [term, {...term, id: 'conflict', standard: 'Mark Down'}];
  assert.equal(await repair(capture(draft)), raw);
});

test('changed and legacy mismatched selections retire persisted grants across relaunch and switch-back', t => {
  const {store, sql} = settingsStore(t);
  const grant = grantForDeployment(deployment);
  const a = {modelMode: 'mac96', service: deployment.service};
  for (const selection of [{modelMode: 'none', service: deployment.service}, {...a, focusedDictionary: true},
    ...Object.keys(deployment.service).map(key => ({modelMode: 'custom', service: {...deployment.service, [key]: 'different'}}))]) {
    store.saveRefinementDraft(JSON.stringify(a));
    store.saveAutomaticRefinement(grant);
    store.saveRefinementDraft(JSON.stringify(selection));
    assert.equal(store.automaticRefinement(), null);
    assert.throws(() => store.saveAutomaticRefinement(grant), /deployment-changed/);
    // Reproduce the two rows left behind by older builds, then open without visiting settings.
    sql.prepare("INSERT INTO vi_settings VALUES ('automatic-focused-refinement-v1',?)").run(JSON.stringify(grant));
    assert.equal(store.automaticRefinement(), null);
    store.saveRefinementDraft(JSON.stringify(a));
    assert.equal(store.automaticRefinement(), null);
  }
});

test('failed grant deletion rolls the model selection back in the same transaction', t => {
  const {store, sql} = settingsStore(t);
  const grant = grantForDeployment(deployment);
  const savedA = JSON.stringify({modelMode: 'custom', service: deployment.service});
  store.saveRefinementDraft(savedA);
  store.saveAutomaticRefinement(grant);
  sql.exec("CREATE TRIGGER reject_revoke BEFORE DELETE ON vi_settings BEGIN SELECT RAISE(ABORT, 'injected'); END");
  assert.throws(() => store.saveRefinementDraft(JSON.stringify({modelMode: 'none'})), /injected/);
  assert.equal(store.refinementDraft(), savedA);
  assert.deepEqual(store.automaticRefinement(), grant);
});

test('closed settings do not even load the deployment for a captured grant', async () => {
  const { refinement, loads, credentialReads, requests } = fixture();
  const captured = grantForDeployment(deployment);
  assert.equal(await run(refinement, captured), rawText);
  refinement.setGrant(captured);
  refinement.setGrant(null);
  assert.equal(await run(refinement, captured), rawText);
  assert.deepEqual(refinement.getSnapshot(), { grant: null, result: null });
  assert.deepEqual([loads.length, credentialReads.length, requests.length], [0, 0, 0]);
});

for (const [name, descriptor] of [
  ['credential revision', { ...deployment, credentialRevision: 'credential-2' }],
  ['endpoint', { ...deployment, service: { ...deployment.service,
    endpoint: 'https://other.example.test/v1/chat/completions' } }],
]) {
  test('changed ' + name + ' revokes the stored grant before any model request', async () => {
    const { refinement, loads, credentialReads, requests } = fixture({ descriptor });
    const captured = grantForDeployment(deployment);
    let revocations = 0;
    refinement.setGrant(captured);

    assert.equal(await refinement.run(captured, segment(), () => { revocations++; }), rawText);
    assert.deepEqual(refinement.getSnapshot(), { grant: null, result: null });
    assert.equal(await run(refinement, captured), rawText);
    assert.deepEqual([loads.length, credentialReads.length, requests.length, revocations], [1, 0, 0, 1]);
  });
}

for (const status of [401, 403]) {
  test('HTTP ' + status + ' clears the saved grant and cancels its other pending segment', async t => {
    const {store} = settingsStore(t);
    const grant = grantForDeployment(deployment);
    store.saveRefinementDraft(JSON.stringify({modelMode: 'mac96', service: deployment.service}));
    store.saveAutomaticRefinement(grant);
    const late = Promise.withResolvers();
    const {refinement, requests} = fixture({respond: query =>
      query.identity.segmentId === 'segment-1' ? late.promise : {status}});
    refinement.setGrant(grant);
    const pending = run(refinement, grant, segment(1));
    await settle();

    assert.equal(await refinement.run(grant, segment(2), () => store.saveAutomaticRefinement(null)), rawText);
    assert.deepEqual(refinement.getSnapshot(), {grant: null, result: 'auth-rejected'});
    assert.equal(store.automaticRefinement(), null);
    assert.equal(await pending, rawText);
    late.resolve(reply(requests[0].query));
    await settle();
    assert.equal(await run(refinement, grant, segment(3)), rawText);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].signal.aborted, true);
    assert.deepEqual(refinement.getSnapshot(), {grant: null, result: 'auth-rejected'});
  });
}

test('late rejection from an older grant preserves fresh authorization for the same deployment', async () => {
  const late = Promise.withResolvers();
  const {refinement, requests} = fixture({respond: query =>
    query.identity.segmentId === 'segment-1' ? late.promise : reply(query)});
  const original = grantForDeployment(deployment);
  refinement.setGrant(original);
  const pending = run(refinement, original);
  await settle();
  refinement.setGrant(null);
  const fresh = grantForDeployment(deployment);
  refinement.setGrant(fresh);
  late.resolve({status: 401});
  assert.equal(await pending, rawText);
  assert.equal(await run(refinement, fresh, segment(2)), corrected);
  assert.equal(requests.length, 2);
  assert.deepEqual(refinement.getSnapshot(), {grant: fresh, result: 'succeeded'});
});

test('restored grant accepts a valid edit and sends only allowlisted text and metadata', async () => {
  const { refinement, requests } = fixture({ descriptor: structuredClone(deployment) });
  const saved = grantForDeployment(deployment);
  const restored = readAutomaticRefinementGrant(JSON.stringify(saved));
  assert.deepEqual(restored, saved);
  assert.notStrictEqual(restored, saved);
  refinement.setGrant(restored);
  assert.deepEqual(refinement.getSnapshot(), { grant: restored, result: null });

  const input = segment();
  assert.equal(await run(refinement, restored, input), corrected);
  assert.equal(input.rawText, rawText);
  assert.deepEqual(refinement.getSnapshot(), { grant: restored, result: 'succeeded' });
  assert.equal(requests.length, 1);
  const [{ endpoint, headers, body, query }] = requests;
  assert.equal(endpoint, deployment.service.endpoint);
  assert.deepEqual(headers, {
    'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + token,
  });
  const [system, user] = body.messages;
  assert.ok(typeof system.content === 'string' && system.content.length > 0);
  for (const value of [rawText, input.payload, input.identity.documentId, token]) {
    assert.ok(!system.content.includes(value));
  }
  assert.deepEqual(body, {
    model: deployment.service.modelId,
    messages: [{ role: 'system', content: system.content }, { role: 'user', content: user.content }],
    response_format: { type: 'json_object' }, temperature: 0, max_tokens: 4096, stream: false,
  });
  assert.deepEqual(query, {
    schema: 'voice-input.refinement.edits.v1',
    identity: { segmentId: input.id, attemptId: input.identity.attemptId, profileVersion: deployment.revision },
    data: { rawText, inputText: rawText, locale: 'mixed', formatIntent: 'h2',
      allowed: ['recognition', 'filler', 'repetition', 'self-correction', 'punctuation'],
      context: '', userHint: '', terms: [] },
  });
});

for (const [name, respond, result] of [
  ['keep', q => reply(q, { edits: [] }), 'succeeded'],
  ['uncertainty alongside a valid edit', q => reply(q, { uncertain: [
    { ...span(q, 'Helmv'), text: 'Helmv', reason: 'ambiguous term' },
  ] }), 'succeeded'],
  ['protected version', q => reply(q, { edits: [edit(q, 'v2', 'v3')] }), 'failed'],
  ['protected negation', q => reply(q, { edits: [edit(q, '不要', '需要')] }), 'failed'],
  ['protected acronym', q => reply(q, { edits: [edit(q, 'API', 'SDK')] }), 'failed'],
  ['protected code', q => reply(q, { edits: [edit(q, 'run', 'walk')] }), 'failed'],
  ['protected path', q => reply(q, { edits: [edit(q, 'notes', 'drafts')] }), 'failed'],
  ['invalid source span', q => reply(q, { edits: [{ ...edit(q), from: 'wrong source' }] }), 'failed'],
  ['wrong response identity', q => reply(q, { identity: { ...q.identity, attemptId: 'previous-attempt' } }), 'failed'],
  ['malformed response JSON', () => ({ status: 200, contentType: 'application/json', body: '{' }), 'failed'],
  ['offline transport', () => { throw Error('network-failed'); }, 'failed'],
]) {
  test(name + ' falls back to the original with no retry', async () => {
    const { refinement, requests } = fixture({ respond });
    const grant = grantForDeployment(deployment);
    refinement.setGrant(grant);

    assert.equal(await run(refinement, grant), rawText);
    assert.deepEqual(refinement.getSnapshot(), { grant, result });
    assert.equal(requests.length, 1);
  });
}

test('one deadline includes deployment loading and transport, and ignores a late edit', async t => {
  const advance = clock(t);
  const loading = Promise.withResolvers();
  const late = Promise.withResolvers();
  const { refinement, requests } = fixture({ load: async registration => {
    await loading.promise;
    return registration;
  }, respond: () => late.promise });
  const grant = grantForDeployment(deployment);
  refinement.setGrant(grant);
  let settled = false;
  const pending = run(refinement, grant).finally(() => { settled = true; });

  advance(250);
  assert.equal(requests.length, 0);
  loading.resolve();
  await settle();
  assert.equal(requests.length, 1);
  const [{ query, signal }] = requests;
  advance(AUTOMATIC_REFINEMENT_WAIT_MS - 251);
  await settle();
  assert.equal(settled, false);
  assert.equal(signal.aborted, false);

  advance(1);
  assert.equal(await pending, rawText);
  assert.equal(signal.aborted, true);
  const snapshot = refinement.getSnapshot();
  assert.deepEqual(snapshot, { grant, result: 'failed' });
  late.resolve(reply(query));
  await settle();
  assert.strictEqual(refinement.getSnapshot(), snapshot);
  assert.equal(requests.length, 1);
});

test('revoking and re-enabling the same binding discards the old reply', async () => {
  const oldReply = Promise.withResolvers();
  const newReply = Promise.withResolvers();
  const first = segment(1);
  const second = segment(2);
  const { refinement, requests } = fixture({ respond: q =>
    (q.identity.segmentId === first.id ? oldReply : newReply).promise });
  const original = grantForDeployment(deployment);
  refinement.setGrant(original);
  const stale = run(refinement, original, first);
  await settle();
  assert.equal(requests.length, 1);

  refinement.setGrant(null);
  assert.equal(requests[0].signal.aborted, true);
  const renewed = readAutomaticRefinementGrant(JSON.stringify(original));
  refinement.setGrant(renewed);
  assert.equal(await stale, rawText);
  assert.equal(await run(refinement, original, first), rawText);
  assert.equal(requests.length, 1);

  const fresh = run(refinement, renewed, second);
  await settle();
  assert.deepEqual(requests.map(({ query }) => query.identity), [first, second].map(input => ({
    segmentId: input.id, attemptId: input.identity.attemptId, profileVersion: deployment.revision,
  })));
  assert.deepEqual(requests.map(({ query }) => query.data.rawText), [rawText, rawText]);
  oldReply.resolve(reply(requests[0].query));
  await settle();
  assert.deepEqual(refinement.getSnapshot(), { grant: renewed, result: null });

  const query = requests[1].query;
  newReply.resolve(reply(query, { edits: [edit(query, 'Helmv', 'Helm')] }));
  assert.equal(await fresh, rawText.replace('Helmv', 'Helm'));
  assert.deepEqual(refinement.getSnapshot(), { grant: renewed, result: 'succeeded' });
  assert.equal(requests.length, 2);
});
