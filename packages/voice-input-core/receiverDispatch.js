'use strict';

// Boundary for an already-paired transport. Does not establish trust,
// discover a receiver, expose credentials, enqueue a draft or start a retry.
const SEGMENTS = '/v1/voice-input/segments';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PIN = /^[0-9a-f]{64}$/;
const matches = (re, value) => typeof value === 'string' && re.test(value);

function createReceiverDispatcher(outbox, transport) {
  if (!outbox || !['begin', 'accept', 'uncertain'].every(k=>typeof outbox[k] === 'function') ||
      !transport || typeof transport.exchangeOnce !== 'function') throw Error('receiver-dispatch-dependency');
  return async function execute(deliveryId, attemptId, action, signal) {
    if (!matches(UUID, deliveryId) || !matches(UUID, attemptId) ||
        !['send', 'send-direct', 'query', 'retry'].includes(action)) throw Error('receiver-dispatch-input');
    if (signal?.aborted) throw Error('receiver-dispatch-cancelled');
    const entry = outbox.begin(deliveryId, attemptId, action);
    const {wire, pin, method} = entry;
    try {
      // The transport resolves the active endpoint and token from its pairing,
      // matches the frozen lane and verifies the TLS pin before sending.
      const query = action === 'query' || (action === 'retry' && entry.directFocusedInput);
      if (!matches(PIN, pin) || wire.deliveryId !== deliveryId ||
          method !== (query ? 'GET' : 'POST')) throw Error('receiver-dispatch-lane-integrity');
      const result = await transport.exchangeOnce(Object.freeze({
        attemptId,
        senderId: wire.senderId,
        targetDeviceId: wire.targetDeviceId,
        pairingEpoch: wire.pairingEpoch,
        expectedPin: pin,
        method,
        route: method === 'GET' ? SEGMENTS + '/' + deliveryId : SEGMENTS,
        ...(method === 'POST' ? {body: Object.freeze({...wire})} : {}),
      }), signal);
      if (signal?.aborted || !result || result.attemptId !== attemptId ||
          result.verifiedPin !== pin ||
          (result.status !== 200 && !(method === 'POST' && result.status === 202))) {
        throw Error('receiver-dispatch-unverified-result');
      }
      // Receipt identity, monotonic revision and content proof are checked in
      // ReceiverOutbox. Never translate HTTP success into APPLIED/PROVED.
      return outbox.accept(deliveryId, attemptId, result.verifiedPin, result.receipt);
    } catch {
      // Dispatch might already have crossed the receiver's durable boundary.
      // Do not retry or declare not-applied, even on HTTP 404 or transport loss.
      return outbox.uncertain(deliveryId, attemptId);
    }
  };
}

module.exports = {createReceiverDispatcher};
