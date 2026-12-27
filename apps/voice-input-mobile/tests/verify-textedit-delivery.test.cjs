'use strict';

const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { verifyTextEditDelivery } = require('./verify-textedit-delivery.cjs');

function fixture({ first = '周五下午三点，讨论新版计划。', separator = 'prefix' } = {}) {
  const before = { field: 'TextEdit target', text: '会议记录\n\n下次讨论', start: 5, end: 5 };
  const control = { field: 'TextEdit control', text: '对照文稿', start: 1, end: 2 };
  const receiver = 'lab-receiver';
  let previous = before;
  const deliveries = [first, '记得带上产品原型。'].map((asrFinal, index) => {
    const prefix = previous.text.slice(0, previous.start);
    const payload = (index === 1 && separator === 'prefix' ? '\n' : '') + asrFinal +
      (index === 0 && separator === 'suffix' ? '\n' : '');
    const { length } = payload;
    const nextCaret = previous.start + length;
    const payloadHash = createHash('sha256').update(payload).digest('hex');
    const request = { version: 1, formatVersion: 1, kind: 'segment', payload, payloadHash, sequence: index + 3,
      deliveryId: 'delivery-' + index, segmentId: 'segment-' + index, invocationId: 'capture-' + index,
      targetDeviceId: receiver, senderId: 'phone', pairingEpoch: 'epoch' };
    const receipt = { ...request, revision: 3, state: 'APPLIED', applyStatus: 'PROVED', receiptId: 'receipt-' + index,
      appliedAnchor: { documentId: request.invocationId, documentGeneration: 1, revision: 2,
        targetRef: 'macos_ax', rangeUnit: 'utf8_bytes',
        rangeStart: Buffer.byteLength(prefix), rangeEnd: Buffer.byteLength(prefix + payload), rangeHash: payloadHash } };
    delete receipt.kind;
    delete receipt.payload;
    const after = { ...before, text: prefix + payload + previous.text.slice(previous.end), start: nextCaret, end: nextCaret };
    const capture = { ...previous };
    previous = after;
    return { asrFinal, request, receipt, capture, after, controlAfter: { ...control }, postCount: 1 };
  });
  return { before, control, receiver, deliveries, settled: { target: { ...previous }, control: { ...control } } };
}

for (const separator of ['prefix', 'suffix']) {
  test('matches the two readbacks with the separator as a ' + separator, () => {
    assert.deepEqual(verifyTextEditDelivery(fixture({ separator })), {
      deliveryReadbackMatches: true, speechMatches: [true, true], exactExpectedDocument: true,
    });
  });
}

test('reports recognition differences separately and handles UTF-16 caret versus UTF-8 proof', () => {
  assert.deepEqual(verifyTextEditDelivery(fixture({ first: '周五三点🐚' })), {
    deliveryReadbackMatches: true, speechMatches: [false, true], exactExpectedDocument: false,
  });
});

const reject = (name, change, expected) => test(name, () => {
  const data = fixture();
  change(data, data.deliveries[0], data.deliveries[1]);
  assert.throws(() => verifyTextEditDelivery(data), expected);
});

reject('rejects a panel proof even with matching text', (_, first) => {
  first.receipt.appliedAnchor.targetRef = 'opendesk-panel';
}, /range proof/);
reject('rejects an UNKNOWN receipt', (_, first) => {
  first.receipt.state = 'UNKNOWN';
  first.receipt.applyStatus = 'UNCERTAIN';
}, /APPLIED \/ PROVED/);
reject('rejects proof from a different invocation', (_, first) => {
  first.receipt.invocationId = 'other-capture';
}, /APPLIED \/ PROVED/);
reject('rejects a receipt range measured in UTF-16 units', (data, first) => {
  first.receipt.appliedAnchor.rangeStart = data.before.start;
}, /range proof/);
reject('rejects a moved editor caret even with matching proof', (_, first) => {
  first.after.start--;
}, /UTF-16 caret/);
reject('rejects a changed control document', (_, first) => {
  first.controlAfter.text += '改动';
}, /control document/);
reject('rejects a different pairing generation', (_, _first, second) => {
  second.request.pairingEpoch = second.receipt.pairingEpoch = 'other-epoch';
}, /pairing identity/);
reject('rejects a reused delivery ID', (_, first, second) => {
  second.request.deliveryId = second.receipt.deliveryId = first.request.deliveryId;
}, /reused/);
reject('rejects an extra automatic POST', (_, first) => {
  first.postCount = 2;
}, /one POST/);
reject('rejects late duplicate text after the initial successful readback', (data) => {
  data.settled.target.text += '记得带上产品原型。';
}, /delayed editor/);
test('rejects two correct transcripts when there is no separator', () => {
  assert.throws(() => verifyTextEditDelivery(fixture({ separator: 'none' })), /separate lines/);
});
