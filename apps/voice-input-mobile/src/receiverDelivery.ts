import {hash, uuid} from './core';

declare function require(path: string): unknown;

export type ReceiverLane = {senderId: string; targetDeviceId: string; pairingEpoch: string; pin: string};
export type ReceiverTarget = {id: string; kind: string; label: string; bindingId?: string; targetBindingId?: string; invocationId?: string; issue?: string; directFocusedInput?: boolean};
export type DeliveryAction = 'send' | 'query' | 'retry';
export type DeliveryPurpose = 'voice' | 'draft' | 'newline';
type DispatchAction = DeliveryAction | 'send-direct';
type Wire = Omit<ReceiverLane, 'pin'> & {
  version: 1; deliveryId: string; segmentId: string; sequence: number; kind: 'segment' | 'draft' | 'newline';
  formatVersion: 1; payload: string; payloadHash: string; invocationId?: string; bindingId?: string; targetBindingId?: string;
};
export type AppliedAnchor = {
  documentId: string; documentGeneration: number; revision: number; rangeStart: number;
  rangeEnd: number; rangeUnit: 'utf8_bytes'; rangeHash: string; targetRef: string;
};
export type Receipt = {
  receiptId: string;
  revision: number;
  invocationId?: string;
  reason?: string;
  copyOnly?: true;
  errorCode?: 'TARGET_BINDING_CHANGED';
  applyStatus: 'NOT_REQUESTED' | 'HELD' | 'IN_PROGRESS' | 'PROVED' | 'REJECTED' | 'UNCERTAIN' | 'CANCELLED' | 'UNDONE';
  state: 'RECEIVED' | 'APPLYING' | 'APPLIED' | 'NOT_APPLIED' | 'UNKNOWN' | 'CANCELLED' | 'UNDONE';
  appliedAnchor?: AppliedAnchor;
};
export type Delivery = {
  wire: Wire; pin: string; status: 'PENDING' | 'DISPATCHING' | 'UNCONFIRMED' | 'BLOCKED' | 'ACKED';
  attemptId: string | null; receipt: Receipt | null;
  target?: ReceiverTarget;
  directFocusedInput?: boolean;
  purpose?: DeliveryPurpose;
  newlyProved?: true;
  panelChanged?: true; // Transient diagnostic only. Never substitutes for a receipt.
};
export type ReceiverPreview = {id: string; payload: string; lane: ReceiverLane; target?: ReceiverTarget; directFocusedInput?: boolean; purpose?: DeliveryPurpose};
type UndoRequest = {
  version: 1; operationId: string; deliveryId: string; targetDeviceId: string; pairingEpoch: string;
  expectedReceiptRevision: number; payloadHash: string; appliedAnchor: AppliedAnchor;
};
export type UndoResult =
  | {status: 'undone'; delivery: Delivery; operationId: string}
  | {status: 'pending'; delivery: Delivery; operationId: string}
  | {status: 'rejected'; delivery: Delivery; operationId: string; reason: string}
  | {status: 'unavailable'; reason: 'no-proved-voice' | 'voice-result-pending'; delivery?: Delivery};
type CurrentDelivery = {
  entry: Delivery | null;
  segment: ReceiverPreview | null;
  waitingPreview?: ReceiverPreview;
};
type Adapter = {
  exec: (sql: string) => void;
  prepare: (sql: string) => {
    get: (...args: (string | number | null)[]) => unknown;
    run: (...args: (string | number | null)[]) => unknown;
  };
};
type Outbox = {
  enqueue: (input: ReceiverLane & {deliveryId: string; segmentId: string; kind: Wire['kind']; payload: string; invocationId?: string; targetBindingId?: string; directFocusedInput?: boolean; purpose?: DeliveryPurpose}) => Delivery;
  inspect: (id: string) => Delivery;
  uncertain: (id: string, attemptId: string) => Delivery;
  directLookup: (lane: ReceiverLane, afterSequence: number, purpose?: DeliveryPurpose) => {id: string; seq: number} | null;
  undoCandidate: (lane: ReceiverLane) => Delivery | null;
  pendingUndo: (lane: ReceiverLane) => {id: string; delivery: string} | null;
  prepareUndo: (id: string, operationId: string, action: 'start' | 'query') => {request: UndoRequest; pin: string; method: 'GET' | 'POST'};
  settleUndo: (id: string, operationId: string, pin: string, receipt: unknown) => {state: 'UNDONE' | 'NOT_APPLIED' | 'UNKNOWN'; reason?: string};
  rejectUndo: (id: string, operationId: string, pin: string) => void;
};
export type Exchange = {
  attemptId: string; senderId: string; targetDeviceId: string; pairingEpoch: string;
  expectedPin: string; method: 'GET' | 'POST'; route: string; body?: Wire | UndoRequest | import('./receiverCues').FeedbackBody | Record<string, never>;
};
export type ReceiverTransport = {
  exchangeOnce: (request: Exchange, signal?: AbortSignal) => Promise<unknown>;
};
const {ReceiverOutbox} = require('../../../packages/voice-input-core/receiverOutbox.js') as {
  ReceiverOutbox: new (db: Adapter, sha256: typeof hash) => Outbox;
};
const {createReceiverDispatcher} = require('../../../packages/voice-input-core/receiverDispatch.js') as {
  createReceiverDispatcher: (outbox: Outbox, transport: ReceiverTransport) =>
    (deliveryId: string, attemptId: string, action: DispatchAction, signal?: AbortSignal) => Promise<Delivery>;
};

// The application has one dispatcher. A store reopened during an active
// exchange must not recover that attempt until the exchange has settled.
let activeAttempt: string | null = null;
const SEGMENTS = '/v1/voice-input/segments/';
const OPERATIONS = '/v1/voice-input/operations/';
const knownUndoRejections = new Set(['ANCHOR_CONFLICT', 'FOCUS_CHANGED', 'NO_EDITABLE_FOCUS', 'ACCESSIBILITY_PERMISSION',
  'RECEIVER_PAUSED', 'UNSUPPORTED_TEXT', 'UNSAFE_FOCUSED_TARGET', 'UNDO_NOT_LATEST', 'UNDO_PROOF_UNAVAILABLE']);
const undoReasonAliases = new Map([
  ['paused', 'RECEIVER_PAUSED'], ['receiver-paused', 'RECEIVER_PAUSED'],
  ['permission-required', 'ACCESSIBILITY_PERMISSION'], ['accessibility-permission', 'ACCESSIBILITY_PERMISSION'],
]);

export function isAppliedReceipt(receipt: Receipt | null | undefined): boolean {
  return receipt?.state === 'APPLIED' && receipt.applyStatus === 'PROVED' && !!receipt.appliedAnchor;
}

export function isObsoletePendingPanelSegment(entry: Delivery | null, target: ReceiverTarget | undefined): entry is Delivery {
  return !!entry && entry.status === 'PENDING' && !entry.attemptId && !entry.receipt && !entry.directFocusedInput &&
    entry.wire.kind === 'segment' && entry.target?.kind === 'opendesk-panel' && target?.kind === 'opendesk-panel' &&
    entry.target.bindingId === entry.target.id && target.bindingId === target.id && !sameReceiverTarget(entry.target, target);
}

export function awaitsReceiverReceipt(entry: Delivery): boolean {
  return !entry.receipt || (entry.receipt.copyOnly !== true && ['RECEIVED', 'APPLYING', 'UNKNOWN'].includes(entry.receipt.state));
}

export class ReceiverDeliveryStore {
  private outbox: Outbox;
  private directSend?: {id: string; result: Promise<Delivery>};

  constructor(private db: Adapter) {
    this.outbox = new ReceiverOutbox(db, hash);
    db.exec('CREATE TABLE IF NOT EXISTS vi_receiver_delivery_target (id TEXT PRIMARY KEY, target TEXT NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS vi_receiver_review (slot INTEGER PRIMARY KEY CHECK(slot=1), id TEXT NOT NULL, preview TEXT NOT NULL)');
    const interrupted = db.prepare("SELECT id, attempt FROM vi_receiver_outbox WHERE status='DISPATCHING' AND attempt!=? LIMIT 1");
    let row: {id: string; attempt: string} | null;
    while (row = interrupted.get(activeAttempt ?? '') as typeof row) this.outbox.uncertain(row.id, row.attempt);
  }

  private inspect(id: string): Delivery {
    const entry = this.outbox.inspect(id);
    const row = this.db.prepare('SELECT target FROM vi_receiver_delivery_target WHERE id=?').get(id) as {target: string} | null;
    return row ? {...entry, target: JSON.parse(row.target) as ReceiverTarget} : entry;
  }

  review(): ReceiverPreview | null {
    const row = this.db.prepare('SELECT preview FROM vi_receiver_review WHERE NOT EXISTS (SELECT 1 FROM vi_receiver_outbox WHERE id=vi_receiver_review.id)')
      .get() as {preview: string} | null;
    return row ? JSON.parse(row.preview) as ReceiverPreview : null;
  }

  saveReview(segment: ReceiverPreview): void {
    // A submitted review can remain after a reload between enqueue and cleanup.
    const saved = this.db.prepare(
      'INSERT INTO vi_receiver_review VALUES (1, ?, ?) ON CONFLICT(slot) DO UPDATE SET id=excluded.id, preview=excluded.preview ' +
      'WHERE EXISTS (SELECT 1 FROM vi_receiver_outbox WHERE id=vi_receiver_review.id)')
      .run(segment.id, JSON.stringify(segment)) as {changes: number};
    if (saved.changes !== 1) throw Error('receiver-review-pending');
  }

  discardReview(id: string): void {
    this.db.prepare('DELETE FROM vi_receiver_review WHERE id=?').run(id);
  }

  cancelObsoletePanelSegment(id: string, lane: ReceiverLane, target: ReceiverTarget): boolean {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const {entry} = this.current(null, lane, false);
      const cancellable = isObsoletePendingPanelSegment(entry, target) && entry.wire.deliveryId === id;
      if (cancellable) {
        this.db.prepare("DELETE FROM vi_receiver_outbox WHERE id=? AND status='PENDING' AND attempt IS NULL AND receipt IS NULL").run(id);
        this.db.prepare('DELETE FROM vi_receiver_delivery_target WHERE id=?').run(id);
        this.discardReview(id);
      }
      this.db.exec('COMMIT');
      return cancellable;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  current(segment: ReceiverPreview | null, lane?: ReceiverLane | null, directFocusedInput?: boolean,
    recoverRejectedPanelVoice = false): CurrentDelivery {
    if (lane === null) return {entry: null, segment};
    const modeScope = directFocusedInput === undefined ? '1=1'
      : 'id ' + (directFocusedInput ? 'IN' : 'NOT IN') + ' (SELECT id FROM vi_receiver_direct_input)';
    const scope = (lane ? 'sender=? AND target=? AND epoch=? AND pin=?' : '1=1') + ' AND ' + modeScope;
    const laneArgs = lane ? [lane.senderId, lane.targetDeviceId, lane.pairingEpoch, lane.pin] : [];
    if (segment && lane && !sameReceiverLane(segment.lane, lane)) segment = null;
    const outstanding = this.db.prepare(
      "SELECT id FROM vi_receiver_outbox WHERE " + scope + " AND (status!='ACKED' OR (json_extract(receipt,'$.state')='RECEIVED' AND coalesce(json_extract(receipt,'$.copyOnly'),0)!=1)) ORDER BY rowid LIMIT 1"
    ).get(...laneArgs) as {id: string} | null;
    const existing = segment && this.db.prepare('SELECT id FROM vi_receiver_outbox WHERE id=? AND ' + scope).get(segment.id, ...laneArgs);
    if (outstanding) {
      const entry = this.inspect(outstanding.id);
      // Keep dispatch on the outstanding delivery while an unsent preview is available for review.
      return segment && !existing ? {entry, segment: null, waitingPreview: segment} : {entry, segment: null};
    }

    if (segment) {
      return existing ? {entry: this.inspect(segment.id), segment: null} : {entry: null, segment};
    }
    const latest = this.db.prepare('SELECT id FROM vi_receiver_outbox WHERE ' + scope + ' ORDER BY rowid DESC LIMIT 1')
      .get(...laneArgs) as {id: string} | null;
    const entry = latest ? this.inspect(latest.id) : null;
    // Recovery can still find the previous failed segment after a later success.
    // This preference is only for the menu on the original pairing, after outstanding work.
    if (recoverRejectedPanelVoice && lane && entry && entry.receipt?.state !== 'NOT_APPLIED') {
      const rejected = this.db.prepare(
        "SELECT id FROM vi_receiver_outbox WHERE " + scope + " AND status='ACKED'" +
        " AND json_extract(wire,'$.kind')='segment' AND json_extract(receipt,'$.state')='NOT_APPLIED'" +
        " AND json_extract(receipt,'$.applyStatus')='REJECTED' AND id IN" +
        " (SELECT id FROM vi_receiver_delivery_target WHERE json_extract(target,'$.kind')='opendesk-panel') ORDER BY rowid DESC LIMIT 1"
      ).get(...laneArgs) as {id: string} | null;
      if (rejected) return {entry: this.inspect(rejected.id), segment: null};
    }
    return {entry, segment: null};
  }

  enqueue(segment: ReceiverPreview): Delivery {
    const {senderId, targetDeviceId, pairingEpoch, pin} = segment.lane;
    if (segment.directFocusedInput && (!segment.target?.invocationId || segment.target.kind !== 'macos_ax')) {
      throw Error('receiver-target-conflict');
    }
    // Save the immutable target before a delivery can become dispatchable.
    // A failed enqueue can leave a target for this ID but cannot dispatch it.
    if (segment.target) {
      this.db.prepare('INSERT INTO vi_receiver_delivery_target SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM vi_receiver_outbox WHERE id=?) ON CONFLICT(id) DO NOTHING')
        .run(segment.id, JSON.stringify(segment.target), segment.id);
      const row = this.db.prepare('SELECT target FROM vi_receiver_delivery_target WHERE id=?').get(segment.id) as {target: string} | null;
      if (!row || !sameReceiverTarget(segment.target, JSON.parse(row.target) as ReceiverTarget)) throw Error('receiver-target-conflict');
    }
    const kind = segment.purpose === 'draft' ? 'draft' : segment.purpose === 'newline' ? 'newline' : 'segment';
    this.outbox.enqueue({senderId, targetDeviceId, pairingEpoch, pin, deliveryId: segment.id,
      segmentId: segment.id, kind, payload: segment.payload, invocationId: segment.target?.invocationId,
      targetBindingId: segment.target?.targetBindingId, directFocusedInput: segment.directFocusedInput, purpose: segment.directFocusedInput ? segment.purpose : undefined});
    return this.inspect(segment.id);
  }

  async sendPanelSegment(segment: ReceiverPreview & {target: ReceiverTarget}, fresh: (Omit<ReceiverLane, 'pairingEpoch'> & {
    state: string; pairingEpoch: string | null; online: boolean; receiveReady: boolean; applyReady: boolean;
    target: ReceiverTarget | null; capabilities?: {panelDraftV1?: boolean; directFocusedInput?: boolean};
  }) | null | undefined, transport: ReceiverTransport): Promise<Delivery | null> {
    const {lane, target} = segment;
    if (!fresh?.pairingEpoch || fresh.state !== 'ACTIVE' || !sameReceiverLane(lane, {...fresh, pairingEpoch: fresh.pairingEpoch}) ||
        !fresh.online || !fresh.receiveReady || !fresh.applyReady || fresh.capabilities?.panelDraftV1 !== true ||
        fresh.capabilities.directFocusedInput || target.kind !== 'opendesk-panel' || target.bindingId !== target.id ||
        !sameReceiverTarget(target, fresh.target ?? undefined)) return null;
    const queued = this.current(null, lane, false).entry;
    // Keep the lane ordered. The original pending entry remains in the delivery UI if it needs recovery.
    if (queued?.wire.deliveryId !== segment.id || queued.status !== 'PENDING' || queued.wire.payload !== segment.payload ||
        !sameReceiverTarget(target, queued.target)) return null;
    let entry = await this.dispatch(queued, 'send', transport);
    if (entry.status === 'UNCONFIRMED' || entry.status === 'BLOCKED' || awaitsReceiverReceipt(entry)) {
      const changed = entry.panelChanged;
      entry = await this.dispatch(entry, 'query', transport);
      if (changed && !entry.receipt) entry = {...entry, panelChanged:true};
    }
    return entry;
  }

  async dispatch(entry: Delivery, action: DispatchAction, transport: ReceiverTransport, signal?: AbortSignal): Promise<Delivery> {
    if (action !== 'send-direct') return this.exchangeDelivery(entry.wire.deliveryId, action, transport, signal);
    const id = entry.wire.deliveryId;
    if (this.directSend?.id === id) {
      const {newlyProved: _, ...result} = await this.directSend.result;
      return result;
    }
    const result = this.sendDirect(id, transport, signal);
    this.directSend = {id, result};
    try { return await result; }
    finally { if (this.directSend?.result === result) this.directSend = undefined; }
  }

  private async sendDirect(id: string, transport: ReceiverTransport, signal?: AbortSignal): Promise<Delivery> {
    let entry = this.inspect(id);
    if (!entry.directFocusedInput) throw Error('receiver-target-conflict');
    if (entry.status === 'PENDING') entry = await this.exchangeDelivery(id, 'send-direct', transport, signal);
    // An ambiguous POST may already have changed the target. Check the original ID once.
    if (!signal?.aborted && awaitsReceiverReceipt(entry)) entry = await this.exchangeDelivery(id, 'query', transport, signal);
    return entry;
  }

  pendingNewline(lane: ReceiverLane): Delivery | null {
    const pending = this.outbox.directLookup(lane, 0, 'newline');
    return pending ? this.inspect(pending.id) : null;
  }

  async reconcileDirect(lane: ReceiverLane, transport: ReceiverTransport, signal?: AbortSignal): Promise<Delivery[]> {
    const results: Delivery[] = [];
    let sequence = 0;
    while (!activeAttempt && !signal?.aborted) {
      const next = this.outbox.directLookup(lane, sequence);
      if (!next) break;
      sequence = next.seq;
      results.push(await this.exchangeDelivery(next.id, 'query', transport, signal));
    }
    return results;
  }

  private async exchangeDelivery(deliveryId: string, action: DispatchAction, transport: ReceiverTransport, signal?: AbortSignal): Promise<Delivery> {
    if (activeAttempt) throw Error('receiver-dispatch-in-progress');
    const attempt = uuid();
    activeAttempt = attempt;
    try {
      const {target, receipt: prior} = this.inspect(deliveryId);
      if (target?.kind === 'opendesk-panel' && action === 'retry') throw Error('action-not-allowed');
      let panelChanged = false;
      const verifiedTransport: ReceiverTransport = target ? {
        async exchangeOnce(request, signal) {
          const body = request.body;
          const result = await transport.exchangeOnce(target.bindingId && body && 'payloadHash' in body && 'segmentId' in body
            ? {...request, body: {...(body as Wire), bindingId: target.bindingId}} : request, signal);
          const response = result as {status?:number; verifiedPin?:string; attemptId?:string; reason?:string} | null;
          if (target.kind === 'opendesk-panel' && request.method === 'POST' && response?.status === 409 &&
              response.attemptId === request.attemptId && response.verifiedPin === request.expectedPin &&
              response.reason === 'TARGET_BINDING_CHANGED') panelChanged = true;
          const receipt = (result as {receipt?: {state?: string; appliedAnchor?: {documentId?: string; targetRef?: string}}} | null)?.receipt;
          if (receipt?.state === 'APPLIED' || receipt?.state === 'UNDONE') {
            if (receipt.appliedAnchor?.documentId !== target.id || receipt.appliedAnchor.targetRef !== target.kind) {
              throw Error('receiver-proof-target-mismatch');
            }
          }
          return result;
        },
      } : transport;
      const result = await createReceiverDispatcher(this.outbox, verifiedTransport)(deliveryId, attempt, action, signal);
      const panelProof = target?.kind === 'opendesk-panel' && !isAppliedReceipt(prior) &&
        result.status === 'ACKED' && isAppliedReceipt(result.receipt);
      return target ? {...result, target, ...(panelProof ? {newlyProved:true as const} : {}),
        ...(panelChanged ? {panelChanged:true as const} : {})} : result;
    } finally {
      activeAttempt = null;
    }
  }

  async undoLastVoice(lane: ReceiverLane, transport: ReceiverTransport, signal?: AbortSignal): Promise<UndoResult> {
    const pending = this.outbox.pendingUndo(lane);
    if (pending) return this.exchangeUndo(pending.delivery, pending.id, 'query', transport, signal);
    const candidate = this.outbox.undoCandidate(lane);
    if (!candidate || candidate.receipt?.state === 'UNDONE') return {status: 'unavailable', reason: 'no-proved-voice'};
    if (candidate.status !== 'ACKED' || !isAppliedReceipt(candidate.receipt)) {
      return {status: 'unavailable', reason: 'voice-result-pending', delivery: candidate};
    }
    return this.exchangeUndo(candidate.wire.deliveryId, uuid(), 'start', transport, signal);
  }

  async reconcileUndo(lane: ReceiverLane, transport: ReceiverTransport, signal?: AbortSignal): Promise<UndoResult | null> {
    const pending = this.outbox.pendingUndo(lane);
    return pending ? this.exchangeUndo(pending.delivery, pending.id, 'query', transport, signal) : null;
  }

  private async exchangeUndo(id: string, requestedOperationId: string, action: 'start' | 'query', transport: ReceiverTransport, signal?: AbortSignal): Promise<UndoResult> {
    if (activeAttempt) throw Error('receiver-dispatch-in-progress');
    if (signal?.aborted) throw Error('receiver-dispatch-cancelled');
    const {wire, pin: expectedPin} = this.inspect(id);
    const {request, method} = this.outbox.prepareUndo(id, requestedOperationId, action);
    const {operationId} = request;
    if (action === 'query' && operationId !== requestedOperationId) throw Error('undo-operation-conflict');
    const {senderId, pairingEpoch, targetDeviceId} = wire;
    activeAttempt = uuid();
    const exchange = async (send: boolean): Promise<UndoResult> => {
      const pending = {status: 'pending', delivery: this.inspect(id), operationId} as const;
      const attemptId = uuid();
      try {
        const result = await transport.exchangeOnce({attemptId, senderId, targetDeviceId, pairingEpoch, expectedPin,
          ...(send ? {method: 'POST', route: SEGMENTS + id + '/undo', body: request}
            : {method: 'GET', route: OPERATIONS + operationId})}, signal) as
          {attemptId?: string; verifiedPin?: string; status?: number; receipt?: unknown; reason?: string} | null;
        if (signal?.aborted || result?.attemptId !== attemptId || result.verifiedPin !== expectedPin) return pending;
        if (result.status === 200 || (send && result.status === 202)) {
          const outcome = this.outbox.settleUndo(id, operationId, result.verifiedPin, result.receipt);
          if (outcome.state === 'UNDONE') return {status: 'undone', delivery: this.inspect(id), operationId};
          if (outcome.state === 'NOT_APPLIED') return {status: 'rejected', delivery: this.inspect(id), operationId,
            reason: outcome.reason ?? 'ANCHOR_CONFLICT'};
          return pending;
        }
        const reason = result.reason && (undoReasonAliases.get(result.reason) ?? result.reason);
        if (send && result.status === 409 && reason && knownUndoRejections.has(reason)) {
          this.outbox.rejectUndo(id, operationId, result.verifiedPin);
          return {status: 'rejected', delivery: this.inspect(id), operationId, reason};
        }
      } catch {
        // Only an authenticated, correlated result can settle the durable operation.
      }
      // An operation lookup miss leaves the original undo pending.
      return pending;
    };
    try {
      const send = action === 'start' && method === 'POST';
      const result = await exchange(send);
      return send && result.status === 'pending' && !signal?.aborted ? await exchange(false) : result;
    } finally {
      activeAttempt = null;
    }
  }
}

export async function captureFocusedTarget(lane: ReceiverLane, transport: ReceiverTransport, signal?: AbortSignal): Promise<{target?: ReceiverTarget; reason?: string}> {
  const {pin: expectedPin, ...identity} = lane;
  const attemptId = uuid();
  try {
    const response = await transport.exchangeOnce({...identity, expectedPin, attemptId,
      method: 'POST', route: '/v1/focused-input/invocations', body: {}}, signal) as {
        attemptId: string; verifiedPin: string; status: number;
        invocation?: {applyReady?: boolean; applyBlockReason?: string; target?: Partial<ReceiverTarget>};
      } | null;
    if (response?.attemptId !== attemptId || response.verifiedPin !== expectedPin) {
      return {reason: 'capture-unavailable'};
    }
    if (response.status === 401 || response.status === 403) return {reason: 'authorization-revoked'};
    if (response.status === 404) return {reason: 'upgrade-required'};
    if (response.status !== 200) return {reason: 'receiver-not-ready'};
    const invocation = response.invocation;
    const target = invocation?.target;
    if (invocation?.applyReady === true && target?.kind === 'macos_ax' && typeof target.id === 'string' && target.id === target.invocationId &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(target.id) &&
        typeof target.label === 'string') {
      return {target: {id: target.id, kind: target.kind, label: target.label, invocationId: target.id, directFocusedInput: true}};
    }
    return {reason: invocation?.applyBlockReason ?? 'capture-unavailable'};
  } catch (error) {
    const code = (error as {code?: string} | null)?.code;
    return {reason: code ?? 'capture-unavailable'};
  }
}

export function matchesReceiverLane(entry: Delivery, lane: ReceiverLane | null | undefined): boolean {
  return sameReceiverLane({...entry.wire, pin: entry.pin}, lane);
}

export function sameReceiverLane(frozen: ReceiverLane, lane: ReceiverLane | null | undefined): boolean {
  return !!lane && frozen.senderId === lane.senderId && frozen.targetDeviceId === lane.targetDeviceId &&
    frozen.pairingEpoch === lane.pairingEpoch && frozen.pin === lane.pin;
}

export function sameReceiverTarget(frozen: ReceiverTarget, target: ReceiverTarget | undefined): boolean {
  return !!target && frozen.id === target.id && frozen.kind === target.kind && frozen.invocationId === target.invocationId && frozen.bindingId === target.bindingId && frozen.targetBindingId === target.targetBindingId;
}
