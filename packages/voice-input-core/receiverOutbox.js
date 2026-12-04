'use strict';
// Durable v1 sender core. Native pinned HTTPS, secure credentials and an
// exclusive dispatcher are required separately. Never store tokens here.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const isId = v => typeof v === 'string' && UUID.test(v);
const isHash = v => typeof v === 'string' && HASH.test(v);
const fields = ['deliveryId','segmentId','senderId','targetDeviceId','pairingEpoch','sequence','payloadHash'];
const combinations = {RECEIVED:['NOT_REQUESTED','HELD'], APPLYING:['IN_PROGRESS'], APPLIED:['PROVED'], NOT_APPLIED:['REJECTED'], UNKNOWN:['UNCERTAIN'], CANCELLED:['CANCELLED'], UNDONE:['UNDONE']};
const transitions = {RECEIVED:['RECEIVED','APPLYING','APPLIED','NOT_APPLIED','UNKNOWN','CANCELLED','UNDONE'], APPLYING:['APPLYING','APPLIED','NOT_APPLIED','UNKNOWN','UNDONE'], APPLIED:['APPLIED','UNDONE','UNKNOWN'], UNKNOWN:['UNKNOWN','APPLIED','NOT_APPLIED','UNDONE'], NOT_APPLIED:['NOT_APPLIED','APPLYING','APPLIED','UNKNOWN','UNDONE'], CANCELLED:['CANCELLED'], UNDONE:['UNDONE']};
const fail = reason => { throw Error(reason); };
const heldForApplication = "(json_extract(receipt,'$.state')='RECEIVED' AND coalesce(json_extract(receipt,'$.copyOnly'),0)!=1 " +
  "AND (?=1 OR json_extract(wire,'$.targetBindingId') IS NOT NULL))";
const SCHEMA = `CREATE TABLE IF NOT EXISTS vi_receiver_lane (sender TEXT NOT NULL,target TEXT NOT NULL,epoch TEXT NOT NULL,pin TEXT NOT NULL,next_seq INTEGER NOT NULL,PRIMARY KEY(sender,target,epoch));
CREATE TABLE IF NOT EXISTS vi_receiver_outbox (id TEXT PRIMARY KEY,sender TEXT NOT NULL,target TEXT NOT NULL,epoch TEXT NOT NULL,pin TEXT NOT NULL,seq INTEGER NOT NULL,wire TEXT NOT NULL,status TEXT NOT NULL,attempt TEXT UNIQUE,receipt TEXT,UNIQUE(sender,target,epoch,seq));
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
function normalizedReceipt(r, d) {
  if (!r || r.version !== 1 || !fields.every(k => r[k] === d[k]) || !isId(r.receiptId) || !Number.isSafeInteger(r.revision) || r.revision < 1 || !Object.prototype.hasOwnProperty.call(combinations,r.state) || !combinations[r.state].includes(r.applyStatus)) fail('invalid-receipt');
  const out = {version:1};
  for (const k of fields) out[k] = r[k];
  Object.assign(out,{receiptId:r.receiptId,revision:r.revision,state:r.state,applyStatus:r.applyStatus});
  if (r.copyOnly !== undefined) {
    if (r.copyOnly !== true || r.state !== 'RECEIVED' || r.applyStatus !== 'NOT_REQUESTED' ||
        d.targetBindingId !== undefined || r.appliedAnchor !== undefined) fail('invalid-copy-only-receipt');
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
    if ((d.targetBindingId !== undefined || ['controlled-editor','vscode'].includes(a.targetRef)) &&
        (a.rangeHash!==d.payloadHash||a.rangeEnd-a.rangeStart!==payloadSize(d.payload))) fail('anchor-payload-conflict');
    out.appliedAnchor = Object.fromEntries(['documentId','documentGeneration','revision','rangeStart','rangeEnd','rangeUnit','rangeHash','targetRef'].map(k=>[k,a[k]]));
  }
  if (['APPLIED','UNDONE'].includes(r.state) && !out.appliedAnchor) fail('missing-applied-anchor');
  return out;
}
class ReceiverOutbox {
  constructor(db, sha256) {
    if (!db || typeof db.exec !== 'function' || typeof db.prepare !== 'function' || typeof sha256 !== 'function') fail('sqlite-and-sha256-required');
    this.db = db; this.sha256 = sha256;
    this.tx(()=>db.exec(SCHEMA));
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value=fn(); this.db.exec('COMMIT'); return value; }
    catch(e) { try { this.db.exec('ROLLBACK'); } catch(_) {} throw e; }
  }
  get(sql,...args) { return this.db.prepare(sql).get(...args); }
  run(sql,...args) { if (Number(this.db.prepare(sql).run(...args).changes)!==1) fail('cas-failed'); }
  row(id) { const r=this.get('SELECT * FROM vi_receiver_outbox WHERE id=?',id); if(!r)fail('delivery-missing'); return r; }
  inspect(id) { const r=this.row(id); return {wire:JSON.parse(r.wire),pin:r.pin,status:r.status,attemptId:r.attempt,receipt:r.receipt?JSON.parse(r.receipt):null}; }
  enqueue(input) {
    if (!input || !fields.slice(0,5).every(k=>isId(input[k])) || !isHash(input.pin) || !['segment','draft'].includes(input.kind)) fail('invalid-delivery');
    const {deliveryId,segmentId,senderId,targetDeviceId,pairingEpoch,pin,kind,payload,targetBindingId}=input;
    if(targetBindingId!==undefined&&!isId(targetBindingId))fail('invalid-target-binding');
    payloadSize(payload);
    const payloadHash=this.sha256(payload); if(!isHash(payloadHash))fail('invalid-hash');
    return this.tx(()=>{
      const old=this.get('SELECT * FROM vi_receiver_outbox WHERE id=?',deliveryId);
      const wire=sequence=>({version:1,deliveryId,segmentId,senderId,targetDeviceId,pairingEpoch,sequence,kind,formatVersion:1,payload,payloadHash,targetBindingId});
      if(old){if(old.pin!==pin||old.wire!==JSON.stringify(wire(old.seq)))fail('delivery-conflict');return this.inspect(deliveryId);}
      const lane=[senderId,targetDeviceId,pairingEpoch];
      let l=this.get('SELECT * FROM vi_receiver_lane WHERE sender=? AND target=? AND epoch=?',...lane);
      if(!l){this.run('INSERT INTO vi_receiver_lane VALUES (?,?,?,?,1)',...lane,pin);l={pin,next_seq:1};}
      if(l.pin!==pin||!Number.isSafeInteger(l.next_seq)||l.next_seq>=Number.MAX_SAFE_INTEGER)fail('lane-identity-or-capacity');
      const usage=this.get('SELECT count(*) AS n,coalesce(sum(length(cast(wire AS blob))),0) AS bytes FROM vi_receiver_outbox');
      const body=JSON.stringify(wire(l.next_seq));
      if(usage.n>=10000||usage.bytes+payloadSize(payload)*6+2048>64*1024*1024)fail('outbox-capacity');
      this.run('INSERT INTO vi_receiver_outbox VALUES (?,?,?,?,?,?,?,\'PENDING\',NULL,NULL)',deliveryId,...lane,pin,l.next_seq,body);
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
  // No implicit retry. Query also refreshes durable RECEIVED/APPLIED receipts
  // because an external adapter applies asynchronously. Never POST on refresh.
  begin(id,attemptId,action) {
    if(!isId(attemptId))fail('invalid-attempt');
    return this.tx(()=>{
      const r=this.row(id);
      const refreshable=r.status==='ACKED'&&r.receipt&&['RECEIVED','APPLIED','NOT_APPLIED'].includes(JSON.parse(r.receipt).state);
      if(!((action==='send'&&r.status==='PENDING')||(action==='query'&&(['UNCONFIRMED','BLOCKED'].includes(r.status)||refreshable))||(action==='retry'&&r.status==='UNCONFIRMED'&&!r.receipt)))fail('action-not-allowed');
      if(action!=='query'){
        // A bound delivery needs proof of the preceding result. Keep the
        // original asynchronous RECEIVED behavior between two legacy rows.
        const bound=JSON.parse(r.wire).targetBindingId===undefined?0:1;
        const head=this.get("SELECT id FROM vi_receiver_outbox WHERE sender=? AND target=? AND epoch=? AND seq<? " +
          "AND (status!='ACKED' OR " + heldForApplication + ") LIMIT 1",r.sender,r.target,r.epoch,r.seq,bound);
        if(head)fail('sequence-blocked');
        const other=this.get("SELECT id FROM vi_receiver_outbox WHERE target=? AND (sender!=? OR epoch!=?) " +
          "AND (status IN ('DISPATCHING','UNCONFIRMED','BLOCKED') OR " + heldForApplication + ") LIMIT 1",r.target,r.sender,r.epoch,bound);
        if(other)fail('target-unresolved');
      }
      // Refreshing an earlier ACKED row must not race a later send on this lane.
      if(this.get("SELECT id FROM vi_receiver_outbox WHERE sender=? AND target=? AND epoch=? AND status='DISPATCHING' LIMIT 1",r.sender,r.target,r.epoch))fail('lane-dispatching');
      if(this.get('SELECT count(*) AS n FROM vi_receiver_attempt').n>=30000)fail('attempt-capacity');
      this.run('INSERT INTO vi_receiver_attempt VALUES (?)',attemptId);
      this.run("UPDATE vi_receiver_outbox SET status='DISPATCHING',attempt=? WHERE id=? AND status=?",attemptId,id,r.status);
      return {...this.inspect(id),method:action==='query'?'GET':'POST'};
    });
  }
  // For timeout, invalid ACK or process recovery. Recovery caller must first
  // prove that the previous exclusive dispatcher is no longer alive.
  uncertain(id,attemptId) {
    return this.tx(()=>{
      this.run("UPDATE vi_receiver_outbox SET status=CASE WHEN receipt IS NULL THEN 'UNCONFIRMED' " +
        "WHEN json_extract(receipt,'$.copyOnly')=1 THEN 'ACKED' ELSE 'BLOCKED' END,attempt=NULL WHERE id=? AND status='DISPATCHING' AND attempt=?",id,attemptId);
      return this.inspect(id);
    });
  }
  // verifiedPin must come from the native TLS adapter, not HTTP JSON, discovery
  // or UI. This core does not establish transport trust by itself.
  accept(id,attemptId,verifiedPin,receipt) {
    return this.tx(()=>{
      const r=this.row(id);
      if(r.status!=='DISPATCHING'||r.attempt!==attemptId||r.pin!==verifiedPin)fail('attempt-or-pin-conflict');
      const next=normalizedReceipt(receipt,JSON.parse(r.wire));
      if(r.receipt){
        const prev=JSON.parse(r.receipt);
        const comparable={...next};
        // An upgraded receiver may classify an existing inbox receipt when queried.
        if(prev.copyOnly===undefined)delete comparable.copyOnly;
        if(next.receiptId!==prev.receiptId||next.revision<prev.revision||
          (next.revision===prev.revision&&JSON.stringify(comparable)!==r.receipt)||
          !transitions[prev.state].includes(next.state))fail('receipt-regression-or-conflict');
      }
      const status=['APPLYING','UNKNOWN'].includes(next.state)?'BLOCKED':'ACKED';
      this.run('UPDATE vi_receiver_outbox SET status=?,attempt=NULL,receipt=? WHERE id=? AND attempt=?',status,JSON.stringify(next),id,attemptId);
      return this.inspect(id);
    });
  }
}
module.exports={ReceiverOutbox};
