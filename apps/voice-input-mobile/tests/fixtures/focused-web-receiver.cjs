const assert = require('node:assert/strict');
const {createHash, randomUUID} = require('node:crypto');

const captureRoute = '/v1/focused-input/invocations';
const segmentsRoute = '/v1/voice-input/segments';
const operationsRoute = '/v1/voice-input/operations';
const sha256 = value => createHash('sha256').update(value).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const kind = 'macos_ax';

async function installFocusedReceiver(context, origin, timeline, errors) {
  const lane = {senderId: randomUUID(), targetDeviceId: randomUUID(), pairingEpoch: randomUUID()};
  const pin = sha256('isolated Playwright receiver');
  const binding = {...lane, pin, state: 'ACTIVE', online: true, receiveReady: true, applyReady: true,
    address: 'focused-receiver.example.test:8088', deviceName: 'Focused receiver fixture', target: null, reason: null,
    capabilities: {directFocusedInput: true, focusedInputCaptureV1: true, focusedInputNewlineV1: true, focusedInputUndoV1: true}};

  const target = {text: '前A旧B\n后', start: '前A'.length, end: '前A旧'.length};
  const control = {text: '对照字段 🟣\n'};
  const attempts = new Set();
  const entries = new Map();
  const captures = new Map();
  const receiptEvents = [];
  const writes = [];
  const posts = [];
  const queries = [];
  const operations = new Map();
  const undoPosts = [];
  const undoWrites = [];
  let priorVoice;
  const receiver = {
    binding, target, control, writes, posts, queries, undoPosts, undoWrites, receiptEvents, rejections:[], captureCount: 0, multiline: true,
    captureLog: [], fields: null, offline: false, expireCaptures: () => captures.clear(),
    writeRejection: undefined,
    beforeCapture: async () => undefined,
    // Tests can hold the request or return a receipt that differs from the write.
    beforeWrite: async () => {},
    beforeQuery: async () => {},
    postReceipt: entry => entry.receipt,
    queryReceipt: entry => entry.undoneReceipt ?? entry.receipt,
  };

  async function acceptSegment(request) {
    const wire = request.body;
    assert.equal(wire.version, 1);
    assert.equal(wire.formatVersion, 1);
    assert.ok(['segment', 'newline', 'draft'].includes(wire.kind));
    if (wire.kind === 'newline') assert.equal(wire.payload, '\n');
    assert.match(wire.deliveryId, uuid);
    assert.match(wire.segmentId, uuid);
    for (const key of Object.keys(lane)) assert.equal(wire[key], lane[key], key);
    assert.equal(wire.payloadHash, sha256(wire.payload));
    const prior = entries.get(wire.deliveryId);
    if (prior) {
      assert.deepEqual(wire, prior.wire);
      return prior;
    }

    assert.equal(wire.sequence, entries.size + 1);
    assert.ok(receiver.captureLog.some(capture => capture.id === wire.invocationId), 'use a lease issued at recording start');
    const captured = captures.get(wire.invocationId);
    const {kind: _kind, formatVersion: _format, payload: _payload, ...identity} = wire;
    const receipt = {...identity, receiptId: randomUUID(), revision: 2};
    const entry = {wire, receipt, before: captured?.field};
    captures.delete(wire.invocationId);
    entries.set(wire.deliveryId, entry);
    let rejection = receiver.writeRejection;
    if (!captured) rejection = 'FOCUS_CHANGED';
    if (receiver.fields && captured) {
      const fields = await receiver.fields.read();
      const field = fields.original;
      if (fields.focus !== 'original' || field.readOnly || field.text !== captured.field.text ||
          field.start !== captured.field.start || field.end !== captured.field.end) rejection = 'FOCUS_CHANGED';
    }
    if (rejection) {
      Object.assign(receipt, {state:'NOT_APPLIED', applyStatus:'REJECTED', reason:rejection});
      receiver.rejections.push(receipt);
      return entry;
    }
    const {text, start, end} = captured.field;
    assert.deepEqual(target, entry.before, 'the original field and selection should still match');
    if (wire.kind === 'newline' && (!receiver.multiline || start !== end)) {
      Object.assign(receipt, {state: 'NOT_APPLIED', applyStatus: 'REJECTED',
        reason: receiver.multiline ? 'SELECTION_NOT_COLLAPSED' : 'NEWLINE_UNSUPPORTED'});
      return entry;
    }
    const next = text.slice(0, start) + wire.payload + text.slice(end);
    if (receiver.fields) await receiver.fields.replace(start, end, wire.payload, next, wire.deliveryId, wire.kind);
    Object.assign(target, {text: next, start: start + wire.payload.length, end: start + wire.payload.length});
    const rangeStart = Buffer.byteLength(text.slice(0, start));
    Object.assign(receipt, {state: 'APPLIED', applyStatus: 'PROVED',
      appliedAnchor: {documentId: wire.invocationId, documentGeneration: 1, revision: wire.sequence,
        rangeStart, rangeEnd: rangeStart + Buffer.byteLength(wire.payload), rangeUnit: 'utf8_bytes',
        rangeHash: wire.payloadHash, targetRef: kind}});
    if (wire.kind === 'segment') priorVoice = {entry, start, expected: next};
    else if (wire.kind === 'draft') priorVoice = undefined;
    else if (priorVoice?.expected === text) {
      const endOfVoice = priorVoice.start + priorVoice.entry.wire.payload.length;
      // A fixture newline before or after the voice range can be preserved.
      if (start <= priorVoice.start) priorVoice.start++;
      else if (start < endOfVoice) priorVoice = undefined;
      if (priorVoice) priorVoice.expected = next;
    }
    writes.push(entry);
    timeline.push('receiver-write');
    return entry;
  }

  async function acceptUndo(request) {
    const body = request.body;
    assert.match(body.operationId, uuid);
    const duplicate = operations.get(body.operationId);
    if (duplicate) {
      assert.deepEqual(body, duplicate.body);
      return duplicate.receipt;
    }
    const entry = entries.get(body.deliveryId);
    assert.ok(entry, 'undo must reference a real delivery');
    assert.equal(entry.wire.kind, 'segment', 'undo must target voice, including after an independent newline');
    assert.equal(request.route, segmentsRoute + '/' + entry.wire.deliveryId + '/undo');
    assert.deepEqual(body, {version: 1, operationId: body.operationId, deliveryId: entry.wire.deliveryId,
      targetDeviceId: lane.targetDeviceId, pairingEpoch: lane.pairingEpoch, expectedReceiptRevision: entry.receipt.revision,
      appliedAnchor: entry.receipt.appliedAnchor, payloadHash: entry.wire.payloadHash});
    assert.equal(priorVoice?.entry, entry, 'undo must target the most recent voice proof');
    const {start, expected} = priorVoice;
    if (receiver.fields) {
      const fields = await receiver.fields.read();
      const reason = fields.focus !== 'original' || fields.original.readOnly ? 'FOCUS_CHANGED'
        : fields.original.text !== expected ? 'ANCHOR_CONFLICT' : undefined;
      if (reason) {
        const {appliedAnchor: _anchor, ...original} = entry.receipt;
        const receipt = {...original, state: 'NOT_APPLIED', applyStatus: 'REJECTED', reason,
          revision: entry.receipt.revision + 1};
        operations.set(body.operationId, {body, receipt});
        return receipt;
      }
    }
    assert.equal(target.text, expected);
    const end = start + entry.wire.payload.length;
    assert.equal(target.text.slice(start, end), entry.wire.payload);
    const replaced = entry.before.text.slice(entry.before.start, entry.before.end);
    const text = target.text.slice(0, start) + replaced + target.text.slice(end);
    if (receiver.fields) await receiver.fields.replace(start, end, replaced, text, entry.wire.deliveryId, 'undo');
    Object.assign(target, {text, start, end: start + replaced.length});
    priorVoice = undefined;
    const receipt = {...entry.receipt, state: 'UNDONE', applyStatus: 'UNDONE', revision: entry.receipt.revision + 2};
    entry.undoneReceipt = receipt;
    const operation = {body, receipt};
    operations.set(body.operationId, operation);
    undoWrites.push(operation);
    timeline.push('receiver-undo');
    return receipt;
  }

  await context.route(origin + '/voice-input/receiver/binding', route => route.fulfill({json: binding}));
  await context.route(origin + '/voice-input/receiver/exchange', async route => {
    try {
      assert.equal(route.request().method(), 'POST');
      const request = route.request().postDataJSON();
      for (const key of Object.keys(lane)) assert.equal(request[key], lane[key], key);
      assert.equal(request.expectedPin, pin);
      assert.match(request.attemptId, uuid);
      assert.ok(!attempts.has(request.attemptId), 'exchange attempt reused');
      attempts.add(request.attemptId);
      const reply = (status, data) => {
        if (request.route !== captureRoute) receiptEvents.push({method: request.method, path: request.route, status,
          deliveryId: request.body?.deliveryId ?? data.receipt?.deliveryId ?? request.route.split('/').at(-1),
          exchangeId: request.attemptId, receipt: data.receipt ?? null});
        return route.fulfill({json: {attemptId: request.attemptId, verifiedPin: pin, status, ...data}});
      };
      if (request.method === 'POST' && request.route === captureRoute) {
        assert.deepEqual(request.body, {});
        receiver.captureCount++;
        const fields = receiver.fields && await receiver.fields.read();
        const reason = await receiver.beforeCapture() || (fields && (fields.focus !== 'original' || fields.original.readOnly) && 'NO_EDITABLE_FOCUS');
        if (reason) {
          await reply(200, {invocation: {applyReady: false, applyBlockReason: reason}});
          return;
        }
        timeline.push('focus-captured');
        if (fields) Object.assign(target, {text: fields.original.text, start: fields.original.start, end: fields.original.end});
        const captured = {id: randomUUID(), field: {...target}};
        captures.set(captured.id, captured);
        receiver.captureLog.push(captured);
        const {id} = captured;
        await reply(200, {invocation: {applyReady: true, target: {id, kind, label: 'Fixture text field', invocationId: id}}});
      } else if (request.method === 'POST' && request.route === segmentsRoute) {
        posts.push(request.body);
        timeline.push('segment-post');
        await receiver.beforeWrite();
        if (receiver.offline) {
          receiptEvents.push({method: 'POST', path: request.route, status: null, deliveryId: request.body.deliveryId,
            exchangeId: request.attemptId, receipt: null, error: 'injected-connection-reset'});
          await route.abort('connectionreset');
          return;
        }
        await reply(202, {receipt: receiver.postReceipt(await acceptSegment(request))});
      } else if (request.method === 'POST' && request.route.endsWith('/undo')) {
        undoPosts.push(request.body);
        await reply(200, {receipt: await acceptUndo(request)});
      } else if (request.method === 'GET' && request.route.startsWith(operationsRoute + '/')) {
        assert.equal(request.body, undefined);
        const operation = operations.get(request.route.slice(operationsRoute.length + 1));
        await reply(operation ? 200 : 404, operation ? {receipt: operation.receipt} : {reason: 'NOT_FOUND'});
      } else if (request.method === 'GET' && request.route.startsWith(segmentsRoute + '/')) {
        const id = request.route.slice(segmentsRoute.length + 1);
        assert.equal(request.body, undefined);
        queries.push(id);
        timeline.push('receipt-query');
        const entry = entries.get(id);
        await receiver.beforeQuery();
        if (receiver.offline) {
          receiptEvents.push({method: 'GET', path: request.route, status: null, deliveryId: id,
            exchangeId: request.attemptId, receipt: null, error: 'injected-connection-reset'});
          await route.abort('connectionreset');
          return;
        }
        await reply(entry ? 200 : 404, entry ? {receipt: receiver.queryReceipt(entry)} : {error: 'NOT_FOUND'});
      } else {
        assert.fail('Unexpected receiver exchange: ' + request.method + ' ' + request.route);
      }
    } catch (error) {
      errors.push(error);
      await route.abort().catch(() => {});
    }
  });
  return receiver;
}

// An isolated page owns the editable fields. The receiver reads them before issuing
// a lease and after each write. The acceptance test can also read them independently.
async function installBrowserFields(page, receiver) {
  await page.setContent('<html lang="zh-CN"><meta charset="utf-8"><title>聚焦接收器夹具</title>' +
    '<style>body{font:16px system-ui;margin:16px}h1{font-size:20px}label,textarea{display:block}textarea{width:100%;' +
    'box-sizing:border-box;height:76px;margin:4px 0 12px;font:17px system-ui}#original{height:108px}textarea:focus{outline:2px solid teal}</style>' +
    '<h1>隔离浏览器接收器</h1><label>原目标字段<textarea id="original"></textarea></label>' +
    '<label>可切换的焦点字段<textarea id="alternate"></textarea></label><label>独立对照字段<textarea id="control"></textarea></label></html>');
  await page.evaluate(({target, control}) => {
    const original = document.getElementById('original');
    original.value = target.text;
    original.focus();
    original.setSelectionRange(target.start, target.end);
    document.getElementById('alternate').value = '另一个输入框 🟢';
    document.getElementById('control').value = control.text;
    window.fieldChanges = [];
  }, {target: receiver.target, control: receiver.control});
  receiver.fields = {
    page,
    read: () => page.evaluate(() => ({focus: document.activeElement.id, changes: window.fieldChanges.slice(),
      ...Object.fromEntries(Array.from(document.querySelectorAll('textarea'), el => [el.id, {
        text: el.value, start: el.selectionStart, end: el.selectionEnd, readOnly: el.readOnly,
      }]))})),
    async replace(start, end, value, expected, deliveryId, kind) {
      const text = await page.evaluate(({start, end, value, deliveryId, kind}) => {
        const field = document.activeElement;
        if (field.id !== 'original' || field.readOnly) throw Error('Fixture refused the wrong focus or a read-only field');
        const before = field.value;
        field.setRangeText(value, start, end, kind === 'undo' ? 'select' : 'end');
        window.fieldChanges.push({field: field.id, deliveryId, kind, start, end, value, before, after: field.value});
        return field.value;
      }, {start, end, value, deliveryId, kind});
      assert.equal(text, expected, 'browser target readback before issuing proof');
    },
  };
}

module.exports = {installFocusedReceiver, installBrowserFields, sha256};
