'use strict';
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const Module = require('node:module');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { ReceiverOutbox } = require('../../../packages/voice-input-core/receiverOutbox');
const { createReceiverDispatcher } = require('../../../packages/voice-input-core/receiverDispatch');
const ts = require('typescript');
const id = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const pin = '1'.repeat(64);
const hash = text => createHash('sha256').update(text).digest('hex');

function loadDeliveryStore() {
  const filename = join(__dirname, '../src/receiverDelivery.ts');
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const loaded = new Module(filename, module);
  const localRequire = Module.createRequire(filename);
  loaded.require = name => name === './core' ? {hash, uuid: randomUUID} : localRequire(name);
  loaded._compile(outputText, filename);
  return loaded.exports;
}

const {ReceiverDeliveryStore, isAppliedReceipt} = loadDeliveryStore();
function testLane(t, invocationId) {
  const dir = mkdtempSync(join(tmpdir(),'vi-receiver-dispatch-'));
  const db = new DatabaseSync(join(dir,'receiver.sqlite'));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
  const outbox = new ReceiverOutbox(db, v=>createHash('sha256').update(v,'utf8').digest('hex'));
  const input = {deliveryId:id(1),segmentId:id(2),senderId:id(3),targetDeviceId:id(4),pairingEpoch:id(5),pin,kind:'segment',payload:'## 样本\r\n日本語 🚀'};
  if (invocationId) input.invocationId = invocationId;
  const {wire} = outbox.enqueue(input);
  const receipt = Object.fromEntries(['version','deliveryId','segmentId','senderId','targetDeviceId','pairingEpoch','sequence','payloadHash'].map(k=>[k,wire[k]]));
  if (invocationId) receipt.invocationId = invocationId;
  return {outbox,input,wire,receipt:{...receipt,receiptId:id(6),revision:1,state:'RECEIVED',applyStatus:'NOT_REQUESTED'}};
}
test('frozen exact UTF-8 text routed via one POST; refresh is bodyless GET, never claims APPLIED from HTTP',async t=>{
  const {outbox,wire,receipt} = testLane(t);
  const calls = [];
  const send = createReceiverDispatcher(outbox, {async exchangeOnce(r) {
    calls.push(r);
    return {attemptId:r.attemptId,verifiedPin:pin,status:r.method==='POST'?202:200,receipt};
  }});
  assert.equal((await send(id(1),id(9),'send')).receipt.state,'RECEIVED');
  const first = calls[0];
  assert.equal(first.route,'/v1/voice-input/segments');
  assert.deepEqual(first.body,wire);
  assert.equal(first.expectedPin,pin);
  assert.equal(first.pairingEpoch,id(5));
  assert.ok(Object.isFrozen(first.body));
  assert.equal(Object.hasOwn(first,'token'),false);
  assert.equal(Object.hasOwn(first,'endpoint'),false);
  await send(id(1),id(10),'query');
  assert.equal(calls[1].route,'/v1/voice-input/segments/'+id(1));
  assert.equal(calls[1].method,'GET');
  assert.equal(Object.hasOwn(calls[1],'body'),false);
  assert.equal(calls.length,2);
});
test('lost ACK, wrong TLS pin, or changed response identity cannot advance the same lane',async t=>{
  for (const variant of ['loss','pin','identity','wire','404','fake-applied']) {
    const {outbox,input,receipt} = testLane(t);
    outbox.enqueue({...input,deliveryId:id(8),segmentId:id(18)});
    let calls=0;
    const send = createReceiverDispatcher(outbox,{async exchangeOnce(r){
      ++calls;
      if(variant==='loss') throw Error('socket disconnected');
      return {attemptId:variant==='identity'?id(70):r.attemptId,verifiedPin:variant==='pin'?'2'.repeat(64):pin,
        status:variant==='404'?404:200,
        receipt:variant==='wire'?{...receipt,pairingEpoch:id(55)}:variant==='fake-applied'?{...receipt,state:'APPLIED',applyStatus:'PROVED'}:receipt};
    }});
    assert.equal((await send(id(1),id(9),'send')).status,'UNCONFIRMED',variant);
    await assert.rejects(send(id(8),id(10),'send'),/sequence-blocked/);
    assert.equal(calls,1);
    assert.equal(outbox.inspect(id(8)).status,'PENDING');
  }
});
test('abort cannot adopt a late valid receipt or cause a background retry',async t=>{
  const {outbox,receipt} = testLane(t);
  const ac = new AbortController();
  let calls=0, release;
  const send = createReceiverDispatcher(outbox, {exchangeOnce(r, signal) {
    ++calls; assert.equal(signal,ac.signal);
    return new Promise(resolve=>{release=()=>resolve({attemptId:r.attemptId,verifiedPin:pin,status:202,receipt})});
  }});
  const work=send(id(1),id(9),'send',ac.signal);
  ac.abort(); release();
  assert.equal((await work).status,'UNCONFIRMED');
  await assert.rejects(send(id(1),id(10),'retry',ac.signal),/receiver-dispatch-cancelled/);
  assert.equal(calls,1);
});
test('explicit same-ID retry keeps original wire; query 404 does not prove no prior effect',async t=>{
  const {outbox,wire,receipt} = testLane(t);
  let idx=0;
  const send=createReceiverDispatcher(outbox,{async exchangeOnce(r){
    if(++idx===1) throw Error('uncertain');
    if(idx===2){assert.equal(r.method,'GET');return {attemptId:r.attemptId,verifiedPin:pin,status:404};}
    assert.deepEqual(r.body,wire);
    return {attemptId:r.attemptId,verifiedPin:pin,status:200,receipt};
  }});
  assert.equal((await send(id(1),id(9),'send')).status,'UNCONFIRMED');
  assert.equal((await send(id(1),id(10),'query')).status,'UNCONFIRMED');
  assert.equal((await send(id(1),id(11),'retry')).status,'ACKED');
  assert.equal(idx,3);
});

test('Mac invocation is immutable in the outbox, retry and proof', async t=>{
  const invocationId = id(40), other = id(41);
  const {outbox,input,wire,receipt} = testLane(t, invocationId);
  assert.throws(() => outbox.enqueue({...input, invocationId:other}), /delivery-conflict/);
  assert.throws(() => outbox.enqueue({...input, invocationId:undefined}), /delivery-conflict/);
  assert.throws(() => outbox.enqueue({...input, invocationId:'invalid'}), /invalid-invocation/);
  const anchor = {documentId:invocationId, documentGeneration:1, revision:1, rangeStart:3,
    rangeEnd:3+Buffer.byteLength(wire.payload), rangeUnit:'utf8_bytes', rangeHash:wire.payloadHash, targetRef:'macos_ax'};
  const applied = {...receipt, state:'APPLIED', applyStatus:'PROVED', appliedAnchor:anchor};
  let reply;
  const requests = [];
  const dispatch = createReceiverDispatcher(outbox, {async exchangeOnce(request) {
    requests.push(request);
    if (!reply) throw Error('connection lost');
    return {attemptId:request.attemptId, verifiedPin:pin, status:200, receipt:reply};
  }});
  assert.equal((await dispatch(id(1),id(10),'send')).status,'UNCONFIRMED');
  reply = {...receipt, invocationId:undefined};
  assert.equal((await dispatch(id(1),id(11),'query')).status,'UNCONFIRMED');
  reply = {...receipt, invocationId:other};
  assert.equal((await dispatch(id(1),id(12),'query')).status,'UNCONFIRMED');
  reply = {...applied, appliedAnchor:{...anchor,documentId:other}};
  assert.equal((await dispatch(id(1),id(13),'query')).status,'UNCONFIRMED');
  reply = {...applied, appliedAnchor:{...anchor,targetRef:'opendesk-panel'}};
  assert.equal((await dispatch(id(1),id(14),'query')).status,'UNCONFIRMED');
  reply = applied;
  const original = await dispatch(id(1),id(15),'retry');
  assert.equal(original.receipt.state,'APPLIED');
  assert.equal(outbox.inspect(id(1)).receipt.invocationId,invocationId);
  assert.deepEqual(requests.at(-1).body,requests[0].body);
  assert.equal(requests[0].body.invocationId,invocationId);
  for (const request of requests.slice(1,-1)) {
    assert.equal(request.method,'GET');
    assert.ok(request.route.endsWith('/'+wire.deliveryId));
    assert.equal(request.body,undefined);
  }
});

function focusedStore(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vi-focused-receipts-'));
  const file = join(dir, 'outbox.sqlite');
  let db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });
  const lane = {senderId: id(70), targetDeviceId: id(71), pairingEpoch: id(72), pin};
  return {lane, db: () => db, store: new ReceiverDeliveryStore(db), reopen() {
    db.close(); db = new DatabaseSync(file);
    return new ReceiverDeliveryStore(db);
  }};
}

function focusedPreview(number, lane, purpose = 'voice') {
  const invocationId = id(200 + number);
  return {id: id(number), lane, payload: purpose === 'newline' ? '\n' : '中文 English 🚀\n', purpose,
    target: {id: invocationId, invocationId, kind: 'macos_ax', label: 'Synthetic target'}, directFocusedInput: true};
}

function proof(wire) {
  const {kind, payload, formatVersion, ...identity} = wire;
  return {...identity, receiptId: randomUUID(), revision: 2, state: 'APPLIED', applyStatus: 'PROVED',
    appliedAnchor: {documentId: wire.invocationId, documentGeneration: 1, revision: wire.sequence,
      rangeStart: 3, rangeEnd: 3 + Buffer.byteLength(payload), rangeUnit: 'utf8_bytes', rangeHash: wire.payloadHash, targetRef: 'macos_ax'}};
}

const reply = (request, status, receipt, reason) => ({attemptId: request.attemptId, verifiedPin: request.expectedPin, status, receipt, reason});

test('a lost direct POST receipt reconciles once, duplicate finals share results, equal recordings still write twice', async t => {
  const {store, lane} = focusedStore(t);
  const calls = [], receipts = new Map();
  const transport = {async exchangeOnce(r) {
    calls.push(r);
    if (r.method === 'POST') {
      assert.ok(!receipts.has(r.body.deliveryId));
      receipts.set(r.body.deliveryId, proof(r.body));
      throw Error('response lost after synthetic readback');
    }
    assert.ok(!Object.hasOwn(r, 'body'));
    return reply(r, 200, receipts.get(r.route.split('/').at(-1)));
  }};
  const preview = focusedPreview(1, lane);
  const entry = store.enqueue(preview);
  const [first, duplicate] = await Promise.all([store.dispatch(entry, 'send-direct', transport),
    store.dispatch(store.enqueue(preview), 'send-direct', transport)]);
  assert.equal(isAppliedReceipt(first.receipt), true);
  assert.equal(first.newlyProved, true);
  assert.deepEqual(duplicate.receipt, first.receipt);
  assert.equal(duplicate.newlyProved, undefined);
  assert.equal((await store.dispatch(entry, 'send-direct', transport)).newlyProved, undefined);
  assert.equal((await store.dispatch(entry, 'query', transport)).newlyProved, undefined);
  assert.equal((await store.dispatch(store.enqueue(focusedPreview(2, lane)), 'send-direct', transport)).newlyProved, true);
  assert.deepEqual(calls.map(r => r.method), ['POST', 'GET', 'GET', 'POST', 'GET']);
  assert.equal(receipts.size, 2);
});

test('reopen reconciles only the exact lane and keeps RECEIVED and invalid proof pending', async t => {
  const h = focusedStore(t);
  const staleLane = {...h.lane, pairingEpoch: id(99)};
  const stale = h.store.enqueue(focusedPreview(3, staleLane));
  h.store.enqueue({id: id(6), lane: h.lane, payload: 'legacy waiting'});
  const live = h.store.enqueue(focusedPreview(4, h.lane));
  const interrupted = new ReceiverOutbox(h.db(), hash);
  interrupted.begin(live.wire.deliveryId, id(93), 'send-direct');
  const reopened = h.reopen();
  assert.equal(reopened.current(null).entry.wire.deliveryId, stale.wire.deliveryId);
  assert.equal(reopened.current(null, h.lane, true).entry.wire.deliveryId, live.wire.deliveryId);
  assert.equal(reopened.current(null, h.lane, true).entry.status, 'UNCONFIRMED');
  const applied = proof(live.wire);
  const {appliedAnchor, ...identity} = applied;
  let receipt = {...identity, revision: 1, state: 'RECEIVED', applyStatus: 'NOT_REQUESTED'};
  const transport = {async exchangeOnce(r) {
    assert.equal(r.pairingEpoch, h.lane.pairingEpoch);
    assert.equal(r.method, 'GET');
    assert.ok(r.route.endsWith(live.wire.deliveryId));
    return reply(r, 200, receipt);
  }};
  assert.equal(isAppliedReceipt((await reopened.reconcileDirect(h.lane, transport))[0].receipt), false);
  receipt = {...applied, appliedAnchor: {...appliedAnchor, rangeEnd: appliedAnchor.rangeEnd + 1}};
  assert.equal((await reopened.reconcileDirect(h.lane, transport))[0].receipt.state, 'RECEIVED');
  receipt = applied;
  assert.equal((await reopened.reconcileDirect(h.lane, transport))[0].newlyProved, true);
  assert.deepEqual(await reopened.reconcileDirect(h.lane, transport), []);
});

test('lost undo receipt survives reopening and resolves the original operation without another mutation', async t => {
  const h = focusedStore(t);
  const writes = [], undoCalls = [];
  const write = {async exchangeOnce(r) { writes.push(r.body); return reply(r, 202, proof(r.body)); }};
  const voice = await h.store.dispatch(h.store.enqueue(focusedPreview(5, h.lane)), 'send-direct', write);
  await h.store.dispatch(h.store.enqueue(focusedPreview(6, h.lane, 'newline')), 'send-direct', write);
  await h.store.dispatch(h.store.enqueue(focusedPreview(7, h.lane, 'draft')), 'send-direct', write);
  assert.deepEqual(writes.map(r => r.kind), ['segment', 'newline', 'draft']);
  assert.equal(writes[1].payload, '\n');
  let resultReceipt;
  const offline = {async exchangeOnce(r) {
    undoCalls.push(r);
    if (r.method === 'POST') {
      assert.equal(r.body.deliveryId, voice.wire.deliveryId);
      assert.deepEqual(r.body.appliedAnchor, voice.receipt.appliedAnchor);
      resultReceipt = {...voice.receipt, revision: 4, state: 'UNDONE', applyStatus: 'UNDONE'};
    }
    throw Error('network loss');
  }};
  const pending = await h.store.undoLastVoice(h.lane, offline);
  assert.equal(pending.status, 'pending');
  const reopened = h.reopen();
  const recovery = {async exchangeOnce(r) {
    undoCalls.push(r);
    assert.equal(r.method, 'GET');
    assert.equal(r.route, '/v1/voice-input/operations/' + pending.operationId);
    return reply(r, 200, resultReceipt);
  }};
  assert.equal((await reopened.undoLastVoice(h.lane, recovery)).status, 'undone');
  assert.deepEqual(undoCalls.map(r => r.method), ['POST', 'GET', 'GET']);
  assert.equal(await reopened.reconcileUndo(h.lane, recovery), null);
  assert.deepEqual(await reopened.undoLastVoice(h.lane, recovery), {status: 'unavailable', reason: 'no-proved-voice'});
});

test('undo timeout, UNKNOWN and authenticated 404 keep the original operation query-only across reopening', async t => {
  const h = focusedStore(t);
  const voice = await h.store.dispatch(h.store.enqueue(focusedPreview(8, h.lane)), 'send-direct',
    {async exchangeOnce(r) { return reply(r, 202, proof(r.body)); }});
  const attempts = [];
  const unknown = {...voice.receipt, revision: 3, state: 'UNKNOWN', applyStatus: 'UNCERTAIN'};
  const timeout = {async exchangeOnce(r) {
    attempts.push(r);
    if (r.method === 'POST') throw Error('undo request timed out');
    return reply(r, 200, unknown);
  }};
  const pending = await h.store.undoLastVoice(h.lane, timeout);
  assert.equal(pending.status, 'pending');
  const missing = {async exchangeOnce(r) { attempts.push(r); return reply(r, 404, undefined, 'NOT_FOUND'); }};
  assert.deepEqual(await h.store.undoLastVoice(h.lane, missing), pending);

  // An older app could persist RETRYABLE after this same authenticated miss.
  h.db().prepare("UPDATE vi_receiver_undo SET status='RETRYABLE' WHERE id=?").run(pending.operationId);
  const reopened = h.reopen();
  assert.equal(await reopened.reconcileUndo({...h.lane, pairingEpoch: id(99)}, missing), null);
  assert.deepEqual(await reopened.reconcileUndo(h.lane, missing), pending);
  assert.deepEqual(await reopened.undoLastVoice(h.lane, missing), pending);

  const {appliedAnchor, ...receipt} = voice.receipt;
  const rejected = await reopened.reconcileUndo(h.lane, {async exchangeOnce(r) {
    attempts.push(r);
    return reply(r, 200, {...receipt, revision: 4, state: 'NOT_APPLIED', applyStatus: 'REJECTED', reason: 'FOCUS_CHANGED'});
  }});
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.operationId, pending.operationId);
  assert.equal(rejected.reason, 'FOCUS_CHANGED');
  assert.deepEqual(rejected.delivery.receipt, voice.receipt);
  assert.equal(await reopened.reconcileUndo(h.lane, missing), null);

  assert.deepEqual(attempts.map(r => r.method), ['POST', 'GET', 'GET', 'GET', 'GET', 'GET']);
  assert.equal(attempts[0].route, '/v1/voice-input/segments/' + voice.wire.deliveryId + '/undo');
  assert.equal(attempts[0].body.operationId, pending.operationId);
  for (const request of attempts.slice(1)) {
    assert.equal(request.route, '/v1/voice-input/operations/' + pending.operationId);
    assert.equal(Object.hasOwn(request, 'body'), false);
    assert.equal(request.senderId, h.lane.senderId);
    assert.equal(request.targetDeviceId, h.lane.targetDeviceId);
    assert.equal(request.pairingEpoch, h.lane.pairingEpoch);
    assert.equal(request.expectedPin, h.lane.pin);
  }
});

test('undo blocks on newer unresolved voice and preserves the original APPLIED proof on immediate rejection', async t => {
  const h = focusedStore(t);
  const voice = await h.store.dispatch(h.store.enqueue(focusedPreview(8, h.lane)), 'send-direct',
    {async exchangeOnce(r) { return reply(r, 202, proof(r.body)); }});
  const unresolved = h.store.enqueue(focusedPreview(9, h.lane));
  const noExchange = {async exchangeOnce() { assert.fail('newer unresolved voice blocks undo'); }};
  assert.equal((await h.store.undoLastVoice(h.lane, noExchange)).reason, 'voice-result-pending');
  await h.store.dispatch(unresolved, 'send-direct', {async exchangeOnce(r) {
    const {appliedAnchor, ...receipt} = proof(r.body);
    return reply(r, 202, {...receipt, state: 'NOT_APPLIED', applyStatus: 'REJECTED', reason: 'FOCUS_CHANGED'});
  }});
  for (const [received, expected] of [['UNDO_NOT_LATEST', 'UNDO_NOT_LATEST'], ['UNDO_PROOF_UNAVAILABLE', 'UNDO_PROOF_UNAVAILABLE'],
    ['receiver-paused', 'RECEIVER_PAUSED'], ['permission-required', 'ACCESSIBILITY_PERMISSION'],
    ['UNSAFE_FOCUSED_TARGET', 'UNSAFE_FOCUSED_TARGET']]) {
    const blocked = await h.store.undoLastVoice(h.lane, {async exchangeOnce(r) {
      assert.equal(r.method, 'POST');
      return reply(r, 409, undefined, received);
    }});
    assert.equal(blocked.status, 'rejected');
    assert.equal(blocked.reason, expected);
    assert.deepEqual(blocked.delivery.receipt, voice.receipt);
  }
});

function panelAutoFixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = new ReceiverDeliveryStore(db);
  const lane = { senderId: id(33), targetDeviceId: id(34), pairingEpoch: id(35), pin };
  const panel = { id: id(36), bindingId: id(36), kind: 'opendesk-panel', label: 'Panel' };
  const segment = { id: id(31), payload: '示例。\n', lane, target: panel };
  const ready = { ...lane, state: 'ACTIVE', target: panel, online: true, receiveReady: true, applyReady: true,
    capabilities: { panelDraftV1: true } };
  return { store, segment, ready };
}

test('panel auto-send uses the frozen binding and one POST even for duplicate finals', async t => {
  const {store, segment, ready} = panelAutoFixture(t);
  const methods = [];
  const transport = { async exchangeOnce(request) {
    methods.push(request.method);
    const {bindingId, kind, formatVersion, payload, ...identity} = request.body;
    assert.equal(bindingId, segment.target.bindingId);
    assert.equal(payload, segment.payload);
    assert.equal(kind, 'segment');
    assert.equal(formatVersion, 1);
    return { attemptId: request.attemptId, verifiedPin: pin, status: 200, receipt: {
      ...identity, receiptId: id(37), revision: 1, state: 'APPLIED', applyStatus: 'PROVED',
      appliedAnchor: { documentId: bindingId, documentGeneration: 1, revision: 1, rangeStart: 0,
        rangeEnd: Buffer.byteLength(payload), rangeUnit: 'utf8_bytes', rangeHash: hash(payload), targetRef: 'opendesk-panel' },
    }};
  }};
  const legacyPreview = {...segment, id: id(30), payload: '仍保留的旧文稿'};
  store.saveReview(legacyPreview);
  store.enqueue(segment);
  assert.equal(await store.sendPanelSegment({...segment,payload:'changed'}, ready, transport), null);
  assert.equal(await store.sendPanelSegment(segment, {...ready,online:false}, transport), null);
  assert.deepEqual(store.review(), legacyPreview);
  assert.deepEqual(methods, []);
  const [result, duplicate] = await Promise.all([
    store.sendPanelSegment(segment, ready, transport), store.sendPanelSegment(segment, ready, transport),
  ]);
  assert.deepEqual(store.review(), legacyPreview);
  assert.equal(isAppliedReceipt(result.receipt), true);
  assert.equal(duplicate, null);
  assert.equal(await store.sendPanelSegment(segment, ready, transport), null);
  assert.deepEqual(methods, ['POST']);
});

test('an explicitly sent panel draft uses the draft kind without focused-input metadata', async t => {
  const {store, segment} = panelAutoFixture(t);
  const draft = {...segment, payload:'# 标题\n\n- **第二段**\n', purpose:'draft'};
  const entry = store.enqueue(draft);
  assert.equal(entry.wire.kind, 'draft');
  assert.equal(entry.directFocusedInput, undefined);
  assert.equal(entry.wire.payload, draft.payload);
  let writes = 0;
  const sent = await store.dispatch(entry, 'send', {async exchangeOnce(request) {
    writes++;
    const {bindingId, kind, formatVersion, payload, ...identity} = request.body;
    assert.equal(request.method, 'POST');
    assert.equal(kind, 'draft');
    assert.equal(bindingId, draft.target.id);
    assert.equal(payload, draft.payload);
    return {attemptId:request.attemptId, verifiedPin:pin, status:200, receipt:{...identity,
      receiptId:id(37), revision:1, state:'APPLIED', applyStatus:'PROVED',
      appliedAnchor:{documentId:bindingId, documentGeneration:1, revision:1, rangeStart:0,
        rangeEnd:Buffer.byteLength(payload), rangeUnit:'utf8_bytes', rangeHash:hash(payload), targetRef:'opendesk-panel'}}};
  }});
  assert.equal(writes, 1);
  assert.equal(isAppliedReceipt(sent.receipt), true);
});

test('a replaced panel can release only its never-dispatched segment without rewinding the lane', async t => {
  const {store, segment, ready} = panelAutoFixture(t);
  const newTarget = {...ready.target, id:id(57), bindingId:id(57)};
  const later = {...segment, id:id(58), target:newTarget};
  const transport = {async exchangeOnce() { throw Error('connection lost'); }};
  store.enqueue(segment);
  store.enqueue(later);
  assert.equal(store.cancelObsoletePanelSegment(later.id, segment.lane, ready.target), false);
  assert.equal(store.cancelObsoletePanelSegment(segment.id, segment.lane, ready.target), false);
  assert.equal(store.cancelObsoletePanelSegment(segment.id, {...segment.lane, pairingEpoch:id(59)}, newTarget), false);
  assert.equal(await store.sendPanelSegment(later, {...ready, target:newTarget}, transport), null);
  assert.equal(store.cancelObsoletePanelSegment(segment.id, segment.lane, newTarget), true);
  assert.equal(store.cancelObsoletePanelSegment(segment.id, segment.lane, newTarget), false);
  assert.equal(store.current(null, segment.lane).entry.wire.deliveryId, later.id);
  assert.equal(store.current(null, segment.lane).entry.wire.sequence, 2);
  assert.equal((await store.sendPanelSegment(later, {...ready, target:newTarget}, transport)).status, 'UNCONFIRMED');
  const newerTarget = {...newTarget, id:id(60), bindingId:id(60)};
  assert.equal(store.cancelObsoletePanelSegment(later.id, segment.lane, newerTarget), false);
});

test('explicit send after a pre-dispatch pause retains the queued segment ID, text and target', async t => {
  const {store, segment, ready} = panelAutoFixture(t);
  const original = store.enqueue(segment);
  const calls = [];
  const transport = {async exchangeOnce(request) {
    calls.push(request);
    const {bindingId, kind, formatVersion, payload, ...identity} = request.body;
    return {attemptId:request.attemptId, verifiedPin:pin, status:200, receipt:{...identity,
      receiptId:id(61), revision:1, state:'APPLIED', applyStatus:'PROVED',
      appliedAnchor:{documentId:bindingId, documentGeneration:1, revision:1, rangeStart:0,
        rangeEnd:Buffer.byteLength(payload), rangeUnit:'utf8_bytes', rangeHash:hash(payload), targetRef:'opendesk-panel'}}};
  }};
  const paused = {...ready,receiveReady:false,applyReady:false,target:null};
  assert.equal(await store.sendPanelSegment(segment,paused,transport),null);
  assert.deepEqual(calls,[]);
  const retained = store.current(null,segment.lane,false).entry;
  assert.equal(retained.status,'PENDING');
  assert.deepEqual(retained.wire,original.wire);
  const sent = await store.dispatch(retained,'send',transport);
  assert.deepEqual(calls.map(r => r.method),['POST']);
  assert.equal(calls[0].body.deliveryId,segment.id);
  assert.equal(calls[0].body.bindingId,segment.target.id);
  assert.equal(calls[0].body.payload,segment.payload);
  assert.equal(sent.receipt.deliveryId,original.wire.deliveryId);
  assert.ok(isAppliedReceipt(sent.receipt));
});

test('panel auto-send queues locally while unready and queries an uncertain POST by its original ID', async t => {
  const {store, segment, ready} = panelAutoFixture(t);
  const methods = [];
  const transport = { async exchangeOnce(request) {
    methods.push(request.method);
    if (request.method === 'GET') assert.equal(request.route, '/v1/voice-input/segments/' + segment.id);
    throw Error('connection lost');
  }};
  assert.equal(await store.sendPanelSegment(segment, ready, transport), null);
  store.enqueue(segment);
  for (const changed of [null, {...ready, state:'PENDING'}, {...ready, pairingEpoch:id(77)},
    {...ready, online:false}, {...ready, receiveReady:false}, {...ready, applyReady:false},
    {...ready, capabilities:{}}, {...ready, target:{...ready.target,id:id(78),bindingId:id(78)}}]) {
    assert.equal(await store.sendPanelSegment(segment, changed, transport), null);
    assert.equal(store.current(null, segment.lane).entry.status, 'PENDING');
    assert.equal(store.current(null, segment.lane).entry.wire.payload, segment.payload);
  }
  assert.deepEqual(methods, []);
  store.enqueue({...segment,id:id(92),lane:{...segment.lane,targetDeviceId:id(93),pairingEpoch:id(94)}});
  assert.equal((await store.sendPanelSegment(segment, ready, transport)).status, 'UNCONFIRMED');
  assert.equal(store.current(null, segment.lane).entry.wire.deliveryId, segment.id);
  await assert.rejects(store.dispatch(store.current(null, segment.lane).entry, 'retry', transport), /action-not-allowed/);
  const next = {...segment, id:id(91), payload:'下一段。\n'};
  store.enqueue(next);
  assert.equal(await store.sendPanelSegment(next, ready, transport), null);
  assert.equal(store.current(null, segment.lane).entry.wire.deliveryId, segment.id);
  assert.deepEqual(methods, ['POST', 'GET']);
});

test('panel recovery keeps the last proved rejection after a later success without changing lane order', async t => {
  const {store, segment, ready} = panelAutoFixture(t);
  const failed = {...segment, payload:'## 原段 🚀\n'};
  const newer = {...segment, id:id(57)};
  const methods = [];
  const transport = {async exchangeOnce(request) {
    methods.push(request.method);
    const {bindingId, kind, formatVersion, payload, ...identity} = request.body;
    const base = {attemptId:request.attemptId, verifiedPin:pin, status:200};
    const shared = {...identity, receiptId:id(61), revision:1};
    if (identity.deliveryId === failed.id) return {...base,
      receipt:{...shared, state:'NOT_APPLIED', applyStatus:'REJECTED'}};
    return {...base, receipt:{...shared, state:'APPLIED', applyStatus:'PROVED', appliedAnchor:{documentId:bindingId,
      documentGeneration:1, revision:1, rangeStart:0, rangeEnd:Buffer.byteLength(payload), rangeUnit:'utf8_bytes',
      rangeHash:hash(payload), targetRef:'opendesk-panel'}}};
  }};
  store.enqueue(failed);
  assert.equal((await store.sendPanelSegment(failed, ready, transport)).receipt.state, 'NOT_APPLIED');
  store.enqueue(newer);
  assert.equal(store.current(null, segment.lane, false, true).entry.wire.deliveryId, newer.id);
  assert.ok(isAppliedReceipt((await store.sendPanelSegment(newer, ready, transport)).receipt));
  assert.equal(store.current(null, segment.lane, false).entry.wire.deliveryId, newer.id);
  const recovered = store.current(null, segment.lane, false, true).entry;
  assert.equal(recovered.wire.deliveryId, failed.id);
  assert.equal(recovered.wire.payload, failed.payload);
  assert.deepEqual(recovered.target, segment.target);
  assert.equal(store.current(null, {...segment.lane, pairingEpoch:id(62)}, false, true).entry, null);
  await assert.rejects(store.dispatch(recovered, 'retry', transport), /action-not-allowed/);
  assert.deepEqual(methods, ['POST', 'POST']);
});

test('a panel conflict is a diagnostic only, never proof, retry or a new delivery', async t => {
  for (const verified of [true,false]) {
    const {store, segment, ready} = panelAutoFixture(t);
    store.enqueue(segment);
    const methods=[];
    const result=await store.sendPanelSegment(segment,ready,{async exchangeOnce(request){
      methods.push(request.method);
      if(request.method==='GET') {
        assert.equal(request.route,'/v1/voice-input/segments/'+segment.id);
        throw Error('receipt not found');
      }
      return {attemptId:request.attemptId,verifiedPin:verified?request.expectedPin:'wrong',status:409,reason:'TARGET_BINDING_CHANGED'};
    }});
    assert.deepEqual(methods,['POST','GET']);
    assert.equal(!!result.panelChanged,verified);
    assert.equal(result.receipt,null);
    assert.equal(result.wire.deliveryId,segment.id);
    assert.notEqual(result.status,'ACKED');
  }
});

test('a copy-only receipt ends the wait and lets the next delivery use the same lane', async t => {
  const {store, segment} = panelAutoFixture(t);
  const first = store.enqueue({...segment, target: undefined});
  const send = await store.dispatch(first, 'send', {async exchangeOnce(request) {
    const {kind, payload, formatVersion, ...identity} = request.body;
    return {attemptId: request.attemptId, verifiedPin: pin, status: 202,
      receipt: {...identity, receiptId: id(39), revision: 1, state: 'RECEIVED', applyStatus: 'NOT_REQUESTED', copyOnly: true}};
  }});
  assert.equal(send.receipt.copyOnly, true);
  assert.equal(isAppliedReceipt(send.receipt), false);
  const next = {...segment, id: id(38)};
  assert.deepEqual(store.current(next, segment.lane), {entry: null, segment: next});
  const queued = store.enqueue(next);
  assert.equal(queued.wire.sequence, first.wire.sequence + 1);
  assert.equal(store.current(null, segment.lane).entry.wire.deliveryId, next.id);
});

test('a fixed AX compatibility target keeps its binding in the immutable wire', async t => {
  const {store, segment} = panelAutoFixture(t);
  const target = {id: id(40), targetBindingId: id(40), kind: 'macos_ax', label: 'Mac'};
  const entry = store.enqueue({...segment, target});
  assert.equal(entry.wire.targetBindingId, target.id);
  assert.equal(entry.wire.invocationId, undefined);
  const result = await store.dispatch(entry, 'send', {async exchangeOnce(request) {
    const {kind, payload, formatVersion, targetBindingId, ...identity} = request.body;
    assert.equal(targetBindingId, target.id);
    assert.equal(request.body.bindingId, undefined);
    return {attemptId: request.attemptId, verifiedPin: pin, status: 202,
      receipt: {...identity, receiptId: id(41), revision: 1, state: 'NOT_APPLIED', applyStatus: 'REJECTED', errorCode: 'TARGET_BINDING_CHANGED'}};
  }});
  assert.equal(result.receipt.errorCode, 'TARGET_BINDING_CHANGED');
  assert.equal(result.receipt.appliedAnchor, undefined);
  assert.equal(result.wire.payload, segment.payload);
});
