'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

const baseline = '会议记录\n\n下次讨论';
const expectedSpeech = ['周五下午三点，讨论新版计划。', '记得带上产品原型。'];
const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest('hex');
const nonempty = (value) => typeof value === 'string' && value.length > 0;
const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
const laneKeys = ['senderId', 'targetDeviceId', 'pairingEpoch'];
const requestIds = ['deliveryId', 'segmentId', 'invocationId'];
const proofKeys = [...requestIds, ...laneKeys, 'sequence', 'payloadHash'];

function sameSnapshot(actual, expected, label) {
  assert(actual?.field === expected.field && actual.text === expected.text &&
    actual.start === expected.start && actual.end === expected.end, label);
}

function verifyTextEditDelivery({ before, control, receiver, deliveries, settled }) {
  assert(nonempty(receiver), 'Missing selected receiver identity');
  assert(nonempty(before?.field) && before.text === baseline && before.start === 5 && before.end === 5,
    'The TextEdit baseline or initial caret is incorrect');
  assert(nonempty(control?.field) && control.field !== before.field && nonempty(control.text) &&
    control.text !== before.text && Number.isInteger(control.start) && Number.isInteger(control.end) &&
    control.start >= 0 && control.end >= control.start && control.end <= control.text.length,
    'Missing a separate control document and selection');
  assert(Array.isArray(deliveries) && deliveries.length === 2, 'Expected two sequential voice deliveries');
  const finals = deliveries.map((item) => item.asrFinal);
  assert(finals.every((value) => nonempty(value) && !/[\r\n\0]/.test(value)), 'Missing a single-line ASR final');

  let previous = before;
  for (const [index, step] of deliveries.entries()) {
    const label = 'Delivery ' + (index + 1);
    const { request, receipt, after, controlAfter, capture } = step;
    sameSnapshot(capture, previous, label + ' was not captured at the previous caret');
    assert(request?.version === 1 && request.formatVersion === 1 && request.kind === 'segment' &&
      request.targetDeviceId === receiver && [...requestIds, ...laneKeys].every((key) => nonempty(request[key])) &&
      positiveInteger(request.sequence),
      label + ' is missing a voice request on the selected receiver');
    assert(receipt?.version === 1 && nonempty(receipt.receiptId) && positiveInteger(receipt.revision) &&
      receipt.state === 'APPLIED' && receipt.applyStatus === 'PROVED' &&
      proofKeys.every((key) => request[key] === receipt[key]), label + ' lacks its own APPLIED / PROVED receipt');
    if (index > 0) {
      const first = deliveries[0];
      assert(laneKeys.every((key) => first.request[key] === request[key]) && request.sequence === first.request.sequence + 1,
        label + ' changed pairing identity or sequence');
      assert(requestIds.every((key) => first.request[key] !== request[key]) && first.receipt.receiptId !== receipt.receiptId,
        label + ' reused a delivery, segment, invocation or receipt ID');
    }

    const payload = request.payload;
    const final = finals[index];
    // The single separator can be a suffix of the first payload or a prefix of the second.
    const allowed = index === 0 ? [final, final + '\n'] : [final, '\n' + final];
    assert(allowed.includes(payload), label + ' changed the recognized text or added unexpected line breaks');
    assert(step.postCount === 1, label + ' did not use exactly one POST');
    const prefix = previous.text.slice(0, previous.start);
    const anchor = receipt.appliedAnchor;
    const offset = Buffer.byteLength(prefix);
    assert(request.payloadHash === sha256(payload) && anchor?.documentId === request.invocationId &&
      positiveInteger(anchor.documentGeneration) && positiveInteger(anchor.revision) &&
      anchor.targetRef === 'macos_ax' && anchor.rangeUnit === 'utf8_bytes' && anchor.rangeStart === offset &&
      anchor.rangeEnd === offset + Buffer.byteLength(payload) && anchor.rangeHash === request.payloadHash,
      label + ' has no matching editor range proof');
    const caret = previous.start + payload.length;
    const expected = { field: previous.field, text: prefix + payload + previous.text.slice(previous.end), start: caret, end: caret };
    sameSnapshot(after, expected, label + ' editor text or UTF-16 caret is incorrect');
    sameSnapshot(controlAfter, control, label + ' changed the control document');
    previous = after;
  }

  const formatted = ['会议记录', ...finals, '下次讨论'].join('\n');
  assert(previous.text === formatted, 'The two final transcripts are not on separate lines');
  sameSnapshot(settled?.target, previous, 'The delayed editor readback differs');
  sameSnapshot(settled?.control, control, 'The delayed control readback differs');
  const speechMatches = finals.map((final, index) => final === expectedSpeech[index]);
  return { deliveryReadbackMatches: true, speechMatches, exactExpectedDocument: speechMatches.every(Boolean) };
}

if (require.main === module) {
  try {
    const file = process.argv[2];
    assert(file && process.argv.length === 3, 'Usage: node verify-textedit-delivery.cjs evidence.json');
    const result = verifyTextEditDelivery(JSON.parse(readFileSync(file, 'utf8')));
    console.log(JSON.stringify(result));
    if (!result.exactExpectedDocument) process.exitCode = 1;
  } catch (error) {
    console.error(error.code === 'ERR_ASSERTION' ? error.message : 'Cannot read or parse the evidence file');
    process.exitCode = 1;
  }
}

module.exports = { verifyTextEditDelivery };
