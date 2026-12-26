'use strict';
// Durable v1 sender core. Pinned HTTPS, secure credentials and an
// exclusive dispatcher are required separately. Never store tokens here.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INVOCATION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const isId = v => typeof v === 'string' && UUID.test(v);
const isHash = v => typeof v === 'string' && HASH.test(v);
const fields = ['deliveryId','segmentId','senderId','targetDeviceId','pairingEpoch','sequence','payloadHash'];
const combinations = {RECEIVED:['NOT_REQUESTED','HELD'], APPLYING:['IN_PROGRESS'], APPLIED:['PROVED'], NOT_APPLIED:['REJECTED'], UNKNOWN:['UNCERTAIN'], CANCELLED:['CANCELLED'], UNDONE:['UNDONE']};
const transitions = {RECEIVED:['RECEIVED','APPLYING','APPLIED','NOT_APPLIED','UNKNOWN','CANCELLED','UNDONE'], APPLYING:['APPLYING','APPLIED','NOT_APPLIED','UNKNOWN','UNDONE'], APPLIED:['APPLIED','UNDONE','UNKNOWN'], UNKNOWN:['UNKNOWN','APPLIED','NOT_APPLIED','UNDONE'], NOT_APPLIED:['NOT_APPLIED','APPLYING','APPLIED','UNKNOWN','UNDONE'], CANCELLED:['CANCELLED'], UNDONE:['UNDONE']};
const fail = reason => { throw Error(reason); };
const receiptState = "json_extract(receipt, '$.state')";
const provedAppliedReceipt = receiptState + " = 'APPLIED' AND json_extract(receipt, '$.applyStatus') = 'PROVED'";
const copyOnlyReceipt = "coalesce(json_extract(receipt,'$.copyOnly'),0)=1";
const unresolvedReceipt = "(receipt IS NULL OR (" + receiptState + " IN ('RECEIVED','APPLYING','UNKNOWN') AND NOT " + copyOnlyReceipt + "))";
const heldForApplication = "(" + receiptState + "='RECEIVED' AND NOT " + copyOnlyReceipt +
  " AND (?=1 OR json_extract(wire,'$.targetBindingId') IS NOT NULL))";
const SCHEMA = `CREATE TABLE IF NOT EXISTS vi_receiver_lane (sender TEXT NOT NULL,target TEXT NOT NULL,epoch TEXT NOT NULL,pin TEXT NOT NULL,next_seq INTEGER NOT NULL,PRIMARY KEY(sender,target,epoch));
CREATE TABLE IF NOT EXISTS vi_receiver_outbox (id TEXT PRIMARY KEY,sender TEXT NOT NULL,target TEXT NOT NULL,epoch TEXT NOT NULL,pin TEXT NOT NULL,seq INTEGER NOT NULL,wire TEXT NOT NULL,status TEXT NOT NULL,attempt TEXT UNIQUE,receipt TEXT,UNIQUE(sender,target,epoch,seq));
CREATE TABLE IF NOT EXISTS vi_receiver_direct_input (id TEXT PRIMARY KEY, purpose TEXT, proved INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS vi_receiver_undo (id TEXT PRIMARY KEY, delivery TEXT NOT NULL UNIQUE, request TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS vi_receiver_attempt (id TEXT PRIMARY KEY);`;
function payloadSize(s) {
  if (typeof s !== 'string' || !s.length || s.includes('\0')) fail('invalid-payload');
  let bytes = 0;
  for (const c of s) {
    const n = c.codePointAt(0);
    if (n >= 0xd800 && n <= 0xdfff) fail('invalid-unicode');
    bytes += n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
  }
  if (bytes > 65536) fail('payload-too-large');
  return bytes;
}
function normalizedReceipt(r, d, directFocusedInput) {
  if (!r || r.version !== 1 || !fields.every(k => r[k] === d[k]) || !isId(r.receiptId) || !Number.isSafeInteger(r.revision) || r.revision < 1 || !Object.prototype.hasOwnProperty.call(combinations,r.state) || !combinations[r.state].includes(r.applyStatus)) fail('invalid-receipt');
  if (r.invocationId !== d.invocationId) fail('receipt-invocation-conflict');
  const out = {version:1};
  for (const k of fields) out[k] = r[k];
  if (d.invocationId !== undefined) out.invocationId = d.invocationId;
  Object.assign(out,{receiptId:r.receiptId,revision:r.revision,state:r.state,applyStatus:r.applyStatus});
  if (typeof r.reason === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(r.reason)) out.reason = r.reason;
  if (r.copyOnly !== undefined) {
    if (r.copyOnly !== true || r.state !== 'RECEIVED' || r.applyStatus !== 'NOT_REQUESTED' ||
        d.targetBindingId !== undefined || d.invocationId !== undefined || r.appliedAnchor !== undefined) fail('invalid-copy-only-receipt');
    out.copyOnly = true;
  }
  if (r.errorCode === 'TARGET_BINDING_CHANGED') {
    if (d.targetBindingId === undefined || r.state !== 'NOT_APPLIED' || r.appliedAnchor !== undefined) fail('invalid-binding-rejection');
    out.errorCode = r.errorCode;
  }
  if (r.appliedAnchor !== undefined) {
    const a = r.appliedAnchor;
    if (!a || !isId(a.documentId) || !Number.isSafeInteger(a.documentGeneration) || a.documentGeneration < 1 || !Number.isSafeInteger(a.revision) || a.revision < 1 || !Number.isSafeInteger(a.rangeStart) || a.rangeStart < 0 || !Number.isSafeInteger(a.rangeEnd) || a.rangeEnd <= a.rangeStart || a.rangeUnit !== 'utf8_bytes' || !isHash(a.rangeHash) || typeof a.targetRef !== 'string' || !a.targetRef.length || a.targetRef.length > 512) fail('invalid-anchor');
    // Current v1 adapters insert the exact UTF-8 payload; a plausible-looking
    // anchor for different text or length is not application proof.
    if (d.targetBindingId !== undefined && (a.targetRef !== 'macos_ax' || a.documentId !== d.targetBindingId || a.documentGeneration !== 1)) fail('anchor-binding-conflict');
    if (['controlled-editor','vscode','macos_ax','opendesk-panel'].includes(a.targetRef) &&
        (a.rangeHash!==d.payloadHash||a.rangeEnd-a.rangeStart!==payloadSize(d.payload))) fail('anchor-payload-conflict');
    if (d.invocationId !== undefined && (a.documentId !== d.invocationId || a.targetRef !== 'macos_ax')) fail('anchor-invocation-conflict');
    if (directFocusedInput && a.targetRef !== 'macos_ax') fail('anchor-target-conflict');
    out.appliedAnchor = Object.fromEntries(['documentId','documentGeneration','revision','rangeStart','rangeEnd','rangeUnit','rangeHash','targetRef'].map(k=>[k,a[k]]));
  }
  if (['APPLIED','UNDONE'].includes(r.state) && !out.appliedAnchor) fail('missing-applied-anchor');
  return out;
}
class ReceiverOutbox {
  constructor(db, sha256) {
    if (!db || typeof db.exec !== 'function' || typeof db.prepare !== 'function' || typeof sha256 !== 'function') fail('sqlite-and-sha256-required');
    this.db = db; this.sha256 = sha256;
    this.tx(()=>{
      db.exec(SCHEMA);
      if (!this.get("SELECT name FROM pragma_table_info('vi_receiver_direct_input') WHERE name='purpose'")) {
        db.exec('ALTER TABLE vi_receiver_direct_input ADD COLUMN purpose TEXT');
      }
      if (!this.get("SELECT name FROM pragma_table_info('vi_receiver_direct_input') WHERE name='proved'")) {
        db.exec('ALTER TABLE vi_receiver_direct_input ADD COLUMN proved INTEGER NOT NULL DEFAULT 0');
        db.exec("UPDATE vi_receiver_direct_input SET proved=1 WHERE id IN (SELECT id FROM vi_receiver_outbox WHERE " + receiptState + " IN ('APPLIED','UNDONE'))");
      }
      // Recover proved writes that older versions blocked after a failed query.
      db.exec(`UPDATE vi_receiver_outbox SET status='ACKED' WHERE status='BLOCKED' AND attempt IS NULL AND ((${provedAppliedReceipt}) OR ${copyOnlyReceipt})`);
    });
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value=fn(); this.db.exec('COMMIT'); return value; }
    catch(e) { try { this.db.exec('ROLLBACK'); } catch(_) {} throw e; }
  }
  get(sql,...args) { return this.db.prepare(sql).get(...args); }
  run(sql,...args) { if (Number(this.db.prepare(sql).run(...args).changes)!==1) fail('cas-failed'); }
  row(id) { const r=this.get('SELECT * FROM vi_receiver_outbox WHERE id=?',id); if(!r)fail('delivery-missing'); return r; }
  directInput(id) { return this.get('SELECT purpose, proved FROM vi_receiver_direct_input WHERE id=?',id); }
  inspect(id) {
    const r=this.row(id);
    const direct=this.directInput(id);
    return {wire:JSON.parse(r.wire),pin:r.pin,status:r.status,attemptId:r.attempt,receipt:r.receipt?JSON.parse(r.receipt):null,
      ...(direct ? {directFocusedInput:true} : {}), ...(direct?.purpose ? {purpose:direct.purpose} : {})};
  }
  enqueue(input) {
    if (!input || !fields.slice(0,5).every(k=>isId(input[k])) || !isHash(input.pin) || !['segment','draft','newline'].includes(input.kind)) fail('invalid-delivery');
    const {deliveryId,segmentId,senderId,targetDeviceId,pairingEpoch,pin,kind,payload,invocationId,targetBindingId,directFocusedInput=false,purpose}=input;
    if (targetBindingId !== undefined && (!isId(targetBindingId) || invocationId !== undefined)) fail('invalid-target-binding');
    if (typeof directFocusedInput !== 'boolean' || (directFocusedInput && invocationId === undefined)) fail('invalid-direct-input');
    const purposeKind = {voice:'segment',draft:'draft',newline:'newline'};
    if (purpose !== undefined && (!directFocusedInput || !Object.hasOwn(purposeKind,purpose) || purposeKind[purpose]!==kind)) fail('invalid-delivery-purpose');
    if (kind === 'newline' && (purpose !== 'newline' || payload !== '\n')) fail('invalid-newline');
    if (invocationId !== undefined && (typeof invocationId !== 'string' || !INVOCATION_UUID.test(invocationId))) fail('invalid-invocation');
    payloadSize(payload);
    const payloadHash=this.sha256(payload); if(!isHash(payloadHash))fail('invalid-hash');
    return this.tx(()=>{
      const old=this.get('SELECT * FROM vi_receiver_outbox WHERE id=?',deliveryId);
      const wire=sequence=>({version:1,deliveryId,segmentId,senderId,targetDeviceId,pairingEpoch,sequence,kind,formatVersion:1,payload,payloadHash,
        ...(invocationId === undefined ? {} : {invocationId}), ...(targetBindingId === undefined ? {} : {targetBindingId})});
      if(old){
        const direct=this.directInput(deliveryId);
        if(old.pin!==pin||old.wire!==JSON.stringify(wire(old.seq))||!!direct!==directFocusedInput||(direct?.purpose??undefined)!==purpose)fail('delivery-conflict');
        return this.inspect(deliveryId);
      }
      const lane=[senderId,targetDeviceId,pairingEpoch];
      let l=this.get('SELECT * FROM vi_receiver_lane WHERE sender=? AND target=? AND epoch=?',...lane);
      if(!l){this.run('INSERT INTO vi_receiver_lane VALUES (?,?,?,?,1)',...lane,pin);l={pin,next_seq:1};}
      if(l.pin!==pin||!Number.isSafeInteger(l.next_seq)||l.next_seq>=Number.MAX_SAFE_INTEGER)fail('lane-identity-or-capacity');
      const usage=this.get('SELECT count(*) AS n,coalesce(sum(length(cast(wire AS blob))),0) AS bytes FROM vi_receiver_outbox');
      const body=JSON.stringify(wire(l.next_seq));
      if(usage.n>=10000||usage.bytes+payloadSize(payload)*6+2048>64*1024*1024)fail('outbox-capacity');
      this.run('INSERT INTO vi_receiver_outbox VALUES (?,?,?,?,?,?,?,\'PENDING\',NULL,NULL)',deliveryId,...lane,pin,l.next_seq,body);
      if(directFocusedInput)this.run('INSERT INTO vi_receiver_direct_input (id,purpose) VALUES (?,?)',deliveryId,purpose??null);
      this.run('UPDATE vi_receiver_lane SET next_seq=next_seq+1 WHERE sender=? AND target=? AND epoch=? AND next_seq=?',...lane,l.next_seq);
      return this.inspect(deliveryId);
    });
  }
  // List original identities after restart without exposing credentials.
  listLane(senderId,targetDeviceId,pairingEpoch) {
    if(![senderId,targetDeviceId,pairingEpoch].every(isId))fail('invalid-lane');
    return this.db.prepare('SELECT id,seq,status,attempt,receipt FROM vi_receiver_outbox WHERE sender=? AND target=? AND epoch=? ORDER BY seq')
      .all(senderId,targetDeviceId,pairingEpoch).map(r=>({deliveryId:r.id,sequence:r.seq,status:r.status,attemptId:r.attempt,receiptState:r.receipt?JSON.parse(r.receipt).state:null}));
  }
  directLookup(lane, afterSequence, purpose = null) {
    return this.get('SELECT o.id, o.seq FROM vi_receiver_outbox o JOIN vi_receiver_direct_input d ON d.id=o.id ' +
      "WHERE o.sender=? AND o.target=? AND o.epoch=? AND o.pin=? AND o.seq>? AND o.status!='DISPATCHING' AND " +
      unresolvedReceipt + ' AND (? IS NULL OR d.purpose=?) ORDER BY o.seq LIMIT 1',
      lane.senderId,lane.targetDeviceId,lane.pairingEpoch,lane.pin,afterSequence,purpose,purpose);
  }
  pendingUndo(lane) {
    return this.get('SELECT u.id, u.delivery, u.status FROM vi_receiver_undo u JOIN vi_receiver_outbox o ON o.id=u.delivery ' +
      "WHERE o.sender=? AND o.target=? AND o.epoch=? AND o.pin=? AND u.status IN ('PENDING','RETRYABLE') ORDER BY o.seq DESC LIMIT 1",
      lane.senderId,lane.targetDeviceId,lane.pairingEpoch,lane.pin);
  }
  undoCandidate(lane) {
    const row=this.get('SELECT o.id FROM vi_receiver_outbox o JOIN vi_receiver_direct_input d ON d.id=o.id ' +
      "WHERE o.sender=? AND o.target=? AND o.epoch=? AND o.pin=? AND d.purpose='voice' AND (" +
      unresolvedReceipt + ' OR (' + provedAppliedReceipt + ") OR " + receiptState + "='UNDONE') ORDER BY o.seq DESC LIMIT 1",
      lane.senderId,lane.targetDeviceId,lane.pairingEpoch,lane.pin);
    return row ? this.inspect(row.id) : null;
  }
  prepareUndo(id, operationId, action) {
    if (!isId(operationId) || !['start','query','retry'].includes(action)) fail('invalid-undo-operation');
    return this.tx(()=>{
      const {wire, pin, purpose, receipt, status}=this.inspect(id);
      const old=this.get('SELECT * FROM vi_receiver_undo WHERE delivery=?',id);
      if (old && ['PENDING','RETRYABLE'].includes(old.status)) {
        const request=JSON.parse(old.request);
        const retry=action==='retry'&&old.status==='RETRYABLE'&&status==='ACKED'&&receipt?.state==='APPLIED'&&
          receipt.revision===request.expectedReceiptRevision;
        if (retry) this.run("UPDATE vi_receiver_undo SET status='PENDING' WHERE id=? AND status='RETRYABLE'",old.id);
        return {request,pin,method:retry?'POST':'GET'};
      }
      if (action!=='start' || purpose!=='voice' || status!=='ACKED' || receipt?.state!=='APPLIED' || receipt.applyStatus!=='PROVED') fail('undo-proof-required');
      const request={version:1,operationId,deliveryId:id,targetDeviceId:wire.targetDeviceId,pairingEpoch:wire.pairingEpoch,
        expectedReceiptRevision:receipt.revision,payloadHash:wire.payloadHash,appliedAnchor:receipt.appliedAnchor};
      this.run("INSERT INTO vi_receiver_undo VALUES (?,?,?,'PENDING') ON CONFLICT(delivery) DO UPDATE SET id=excluded.id,request=excluded.request,status=excluded.status WHERE vi_receiver_undo.status='REJECTED'",
        operationId,id,JSON.stringify(request));
      return {request,pin,method:'POST'};
    });
  }
  settleUndo(id, operationId, verifiedPin, receipt) {
    return this.tx(()=>{
      const row=this.row(id);
      const pending=this.get("SELECT request FROM vi_receiver_undo WHERE id=? AND delivery=? AND status IN ('PENDING','RETRYABLE')",operationId,id);
      if (!pending || row.pin!==verifiedPin || row.status==='DISPATCHING') fail('undo-operation-conflict');
      const undo=JSON.parse(pending.request);
      const prev=JSON.parse(row.receipt);
      const next=normalizedReceipt(receipt,JSON.parse(row.wire),true);
      if (!['UNDONE','NOT_APPLIED','UNKNOWN'].includes(next.state)||next.receiptId!==prev.receiptId||
          next.revision<=undo.expectedReceiptRevision||next.revision<prev.revision||
          (next.revision===prev.revision&&JSON.stringify(next)!==row.receipt)) fail('undo-receipt-conflict');
      if (next.state==='NOT_APPLIED') {
        // The receiver rejected the undo. The original delivery proof remains valid.
        this.run("UPDATE vi_receiver_undo SET status='REJECTED' WHERE id=? AND status IN ('PENDING','RETRYABLE')",operationId);
        return {state:next.state,reason:next.reason};
      }
      if (JSON.stringify(next.appliedAnchor)!==JSON.stringify(undo.appliedAnchor)) fail('undo-receipt-conflict');
      if (next.state==='UNKNOWN') {
        this.run("UPDATE vi_receiver_undo SET status='PENDING' WHERE id=? AND status IN ('PENDING','RETRYABLE')",operationId);
        return {state:next.state,reason:next.reason};
      }
      this.run("UPDATE vi_receiver_outbox SET status='ACKED',receipt=? WHERE id=?",JSON.stringify(next),id);
      this.run("UPDATE vi_receiver_undo SET status='UNDONE' WHERE id=? AND status IN ('PENDING','RETRYABLE')",operationId);
      return {state:next.state};
    });
  }
  rejectUndo(id, operationId, verifiedPin) {
    return this.tx(()=>{
      if(this.row(id).pin!==verifiedPin)fail('undo-operation-conflict');
      this.run("UPDATE vi_receiver_undo SET status='REJECTED' WHERE id=? AND delivery=? AND status='PENDING'",operationId,id);
    });
  }
  allowUndoRetry(id, operationId, verifiedPin) {
    return this.tx(()=>{
      const row=this.row(id);
      if(row.pin!==verifiedPin)fail('undo-operation-conflict');
      const pending=this.get("SELECT request FROM vi_receiver_undo WHERE id=? AND delivery=? AND status IN ('PENDING','RETRYABLE')",operationId,id);
      const receipt=row.receipt&&JSON.parse(row.receipt);
      if(!pending || row.status!=='ACKED' || receipt?.state!=='APPLIED' || receipt.revision!==JSON.parse(pending.request).expectedReceiptRevision) return false;
      this.run("UPDATE vi_receiver_undo SET status='RETRYABLE' WHERE id=?",operationId);
      return true;
    });
  }
  // No implicit retry. Query also refreshes durable RECEIVED/APPLIED receipts
  // because an external adapter applies asynchronously. Never POST on refresh.
  begin(id,attemptId,action) {
    if(!isId(attemptId))fail('invalid-attempt');
    return this.tx(()=>{
      const r=this.row(id);
      const receiptState=r.receipt&&JSON.parse(r.receipt).state;
      const direct=!!this.directInput(id);
      const refreshable=r.status==='ACKED'&&['RECEIVED','APPLIED','NOT_APPLIED'].includes(receiptState);
      // A proved invocation can replay its exact original wire. The receiver
      // looks up existing IDs within the authenticated lane before checking the active call.
      const retryable=((r.status==='UNCONFIRMED'&&!r.receipt)||
        (r.status==='ACKED'&&receiptState==='APPLIED'&&JSON.parse(r.wire).invocationId!==undefined));
      const firstSend=action===(direct?'send-direct':'send')&&r.status==='PENDING';
      const lookup=action==='query'||(direct&&action==='retry');
      if(!(firstSend||(lookup&&(['UNCONFIRMED','BLOCKED'].includes(r.status)||refreshable||direct&&r.status==='PENDING'))||(!direct&&action==='retry'&&retryable)))fail('action-not-allowed');
      // Direct invocations and lookups keep their own dispatch rules. A fixed
      // binding waits for application proof from an earlier held delivery.
      const bound=JSON.parse(r.wire).targetBindingId===undefined?0:1;
      if(!direct&&!lookup){
        const head=this.get("SELECT id FROM vi_receiver_outbox WHERE sender=? AND target=? AND epoch=? AND seq<? " +
          "AND (status!='ACKED' OR " + heldForApplication + ") AND (?=1 OR id NOT IN (SELECT id FROM vi_receiver_direct_input)) LIMIT 1",
          r.sender,r.target,r.epoch,r.seq,bound,bound);
        if(head)fail('sequence-blocked');
      }
      // Refreshing an earlier ACKED row must not race a later send on this lane.
      if(this.get("SELECT id FROM vi_receiver_outbox WHERE sender=? AND target=? AND epoch=? AND status='DISPATCHING' LIMIT 1",r.sender,r.target,r.epoch))fail('lane-dispatching');
      if(!direct&&!lookup&&this.get("SELECT id FROM vi_receiver_outbox WHERE target=? AND (sender!=? OR epoch!=?) " +
        "AND (status IN ('DISPATCHING','UNCONFIRMED','BLOCKED') OR " + heldForApplication + ") LIMIT 1",
        r.target,r.sender,r.epoch,bound))fail('target-unresolved');
      if(this.get('SELECT count(*) AS n FROM vi_receiver_attempt').n>=30000)fail('attempt-capacity');
      this.run('INSERT INTO vi_receiver_attempt VALUES (?)',attemptId);
      this.run("UPDATE vi_receiver_outbox SET status='DISPATCHING',attempt=? WHERE id=? AND status=?",attemptId,id,r.status);
      return {...this.inspect(id),method:lookup?'GET':'POST'};
    });
  }
  // For timeout, invalid ACK or process recovery. Recovery caller must first
  // prove that the previous exclusive dispatcher is no longer alive.
  uncertain(id,attemptId) {
    return this.tx(()=>{
      // A failed receipt lookup or replay leaves the last proved write intact.
      this.run(`UPDATE vi_receiver_outbox SET status=CASE
        WHEN receipt IS NULL THEN 'UNCONFIRMED'
        WHEN (${provedAppliedReceipt}) OR ${copyOnlyReceipt} THEN 'ACKED'
        ELSE 'BLOCKED' END, attempt=NULL WHERE id=? AND status='DISPATCHING' AND attempt=?`,id,attemptId);
      return this.inspect(id);
    });
  }
  // verifiedPin must come from the pinned TLS adapter, not receiver HTTP JSON, discovery
  // or UI. This core does not establish transport trust by itself.
  accept(id,attemptId,verifiedPin,receipt) {
    return this.tx(()=>{
      const r=this.row(id);
      if(r.status!=='DISPATCHING'||r.attempt!==attemptId||r.pin!==verifiedPin)fail('attempt-or-pin-conflict');
      const direct=this.directInput(id);
      const next=normalizedReceipt(receipt,JSON.parse(r.wire),!!direct);
      if(r.receipt){
        const prev=JSON.parse(r.receipt);
        const comparable={...next};
        // A newer receiver can add a reason or classify an existing inbox receipt.
        if(prev.reason===undefined)delete comparable.reason;
        if(prev.copyOnly===undefined)delete comparable.copyOnly;
        if(next.receiptId!==prev.receiptId||next.revision<prev.revision||(next.revision===prev.revision&&JSON.stringify(comparable)!==r.receipt)||!transitions[prev.state].includes(next.state))fail('receipt-regression-or-conflict');
        if(direct&&prev.appliedAnchor&&next.appliedAnchor&&JSON.stringify(prev.appliedAnchor)!==JSON.stringify(next.appliedAnchor))fail('receipt-anchor-conflict');
      }
      const status=['APPLYING','UNKNOWN'].includes(next.state)?'BLOCKED':'ACKED';
      this.run('UPDATE vi_receiver_outbox SET status=?,attempt=NULL,receipt=? WHERE id=? AND attempt=?',status,JSON.stringify(next),id,attemptId);
      if (direct && !direct.proved && ['APPLIED','UNDONE'].includes(next.state)) {
        this.run('UPDATE vi_receiver_direct_input SET proved=1 WHERE id=? AND proved=0',id);
        if (next.state==='APPLIED') return {...this.inspect(id),newlyProved:true};
      }
      return this.inspect(id);
    });
  }
}
module.exports={ReceiverOutbox};
