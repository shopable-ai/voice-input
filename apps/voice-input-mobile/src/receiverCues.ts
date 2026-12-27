import {uuid} from './core';
import {isAppliedReceipt, type Delivery, type ReceiverLane, type ReceiverTransport} from './receiverDelivery';
import type {ComputerCue} from './receiverProfiles';

export type FeedbackBody = ({kind:'identify'; operationId:string} |
  {kind:'applied'; deliveryId:string; receiptId:string; revision:number; payloadHash:string}) &
  ({mode:'tone'; tone:1|2|3} | {mode:'name'});

// Never send a transcript or a user-supplied phrase to a speech synthesizer.
export async function requestComputerCue(transport: ReceiverTransport, lane: ReceiverLane, cue: ComputerCue,
  signal: AbortSignal, result?: Delivery): Promise<boolean> {
  if (signal.aborted || cue === 'silent' || cue === 'phone') return false;
  const {pin:expectedPin, senderId, targetDeviceId, pairingEpoch} = lane;
  const attemptId = uuid();
  const mode = cue === 'name' ? {mode:'name' as const} : {mode:'tone' as const, tone:cue};
  let body: FeedbackBody;
  if (result) {
    const {wire,receipt,target} = result;
    if (!receipt || !result.newlyProved || result.status !== 'ACKED' || !isAppliedReceipt(receipt) || !target ||
        wire.senderId !== senderId || wire.targetDeviceId !== targetDeviceId || wire.pairingEpoch !== pairingEpoch ||
        result.pin !== expectedPin || receipt.appliedAnchor?.documentId !== target.id ||
        receipt.appliedAnchor.rangeHash !== wire.payloadHash || receipt.appliedAnchor.targetRef !== target.kind || result.purpose === 'newline') return false;
    body = {...mode, kind:'applied', deliveryId:wire.deliveryId, receiptId:receipt.receiptId,
      revision:receipt.revision, payloadHash:wire.payloadHash};
  } else body = {...mode, kind:'identify', operationId:uuid()};
  try {
    const response = await transport.exchangeOnce({senderId, targetDeviceId, pairingEpoch, expectedPin, attemptId,
      route:'/v1/voice-input/feedback', method:'POST', body}, signal) as
      {status:number;attemptId:string;verifiedPin:string;feedback?:{played:boolean}};
    return !signal.aborted && response?.status === 200 && response.attemptId === attemptId &&
      response.verifiedPin === expectedPin && response.feedback?.played === true;
  } catch { return false; }
}
