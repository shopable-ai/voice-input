'use strict';
// Platform-neutral synchronous SQLite transaction core. The RN SQLite adapter is
// not supplied by this migration starter. Never use an in-memory fallback.
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS vi_document (id TEXT PRIMARY KEY, generation INTEGER NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, next_seq INTEGER NOT NULL, resolved_seq INTEGER NOT NULL, last_voice_op TEXT)',
  'CREATE TABLE IF NOT EXISTS vi_operation (id TEXT PRIMARY KEY, doc_id TEXT NOT NULL, generation INTEGER NOT NULL, seq INTEGER NOT NULL, identity_hash TEXT NOT NULL, status TEXT NOT NULL, kind TEXT, payload_hash TEXT, anchor_op TEXT, anchor_revision INTEGER NOT NULL, applied_revision INTEGER, range_start INTEGER, range_end INTEGER, inserted_hash TEXT, review_text TEXT, review_revision INTEGER, review_reason TEXT, UNIQUE(doc_id,generation,seq))'
].join(';');
const fail = reason => { throw new Error(reason); };
const validId = v => typeof v === 'string' && v.length > 0 && v.length <= 128;
const validHash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
class LocalDraftJournal {
  constructor(db, sha256, {render=null}={}) {
    if (!db || typeof db.exec !== 'function' || typeof db.prepare !== 'function' || typeof sha256 !== 'function') fail('sqlite-and-sha256-required');
    this.db = db; this.sha256 = sha256; this.render=render;
    this.tx(() => {
      db.exec(SCHEMA);
      db.exec('CREATE TABLE IF NOT EXISTS vi_voice_snapshot (operation_id TEXT PRIMARY KEY, raw_text TEXT NOT NULL, inserted_text TEXT NOT NULL, format_intent TEXT NOT NULL, final_revision INTEGER NOT NULL)');
    });
  }
  hash(value) { const h = this.sha256(value); if (!validHash(h)) fail('invalid-sha256'); return h; }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { try { this.db.exec('ROLLBACK'); } catch (_) {} throw error; }
  }
  get(sql,...args) { return this.db.prepare(sql).get(...args); }
  run(sql,...args) { const r=this.db.prepare(sql).run(...args); if (Number(r.changes)!==1) fail('transaction-cas-failed'); }
  document(id) { const row=this.get('SELECT * FROM vi_document WHERE id=?',id); if(!row)fail('document-missing'); return {...row}; }
  operation(id) { const row=this.get('SELECT * FROM vi_operation WHERE id=?',id); return row?{...row}:null; }
  createDocument(id) {
    if(!validId(id))fail('invalid-document-id');
    return this.tx(()=>{ if(!this.get('SELECT id FROM vi_document WHERE id=?',id)) this.run('INSERT INTO vi_document VALUES (?,1,0,\'\',1,0,NULL)',id); return this.document(id); });
  }
  // Reserve the durable sequence and the undo anchor at capture start. A caller
  // supplies globally unique ids and a hash of the immutable segment identity.
  reserve(docId,operationId,identityHash,initialize) {
    if(!validId(docId)||!validId(operationId)||!validHash(identityHash))fail('invalid-reservation');
    return this.tx(()=>{
      const d=this.document(docId),old=this.operation(operationId);
      if(old) { if(old.doc_id!==docId||old.identity_hash!==identityHash||old.generation!==d.generation)fail('operation-id-conflict'); return old; }
      if(d.next_seq-d.resolved_seq>32)fail('pending-capacity');
      this.run('INSERT INTO vi_operation (id,doc_id,generation,seq,identity_hash,status,anchor_op,anchor_revision) VALUES (?,?,?,?,?,\'PENDING\',?,?)',operationId,docId,d.generation,d.next_seq,identityHash,d.last_voice_op,d.revision);
      this.run('UPDATE vi_document SET next_seq=next_seq+1 WHERE id=? AND generation=? AND next_seq=?',docId,d.generation,d.next_seq);
      const row=this.operation(operationId);
      initialize?.(row);
      return row;
    });
  }
  checked(input) {
    if(!input||!validId(input.operationId)||!validId(input.documentId)||!validHash(input.identityHash)||!Number.isSafeInteger(input.documentGeneration))fail('invalid-operation');
    const o=this.operation(input.operationId);
    if(!o||o.doc_id!==input.documentId||o.identity_hash!==input.identityHash||o.generation!==input.documentGeneration)fail('operation-identity-conflict');
    return o;
  }
  head(o) {
    const d=this.document(o.doc_id);
    if(o.status!=='PENDING'||d.generation!==o.generation)fail('operation-inactive');
    if(o.seq!==d.resolved_seq+1)fail('sequence-blocked');
    return d;
  }
  replay(o,kind,hash) {
    if(o.status==='PENDING')return null;
    if(o.kind===kind&&o.payload_hash===hash&&(o.status==='COMMITTED'||o.status==='UNDONE'||o.status==='SKIPPED'))return {status:'duplicate',operation:o};
    fail('operation-replay-conflict');
  }
  // Initial path is intentionally raw plain paragraphs only. No inferred R1.22
  // gesture map or old destructive Markdown sentinel is accepted here.
  // Optional R2.1 refinement metadata is bound into the replay hash. The
  // synchronous finalizer writes the supplemental snapshot inside this same
  // transaction; legacy callers and payload hashes are unchanged.
  append(input, finalize) {
    if(!input||(this.render ? !['plain','h1','h2','h3','h4','nl','nn','list','todo','quote','bold'].includes(input.formatIntent) : input.formatIntent!=='plain')||typeof input.text!=='string'||!input.text.trim()||input.text.length>100000||!Number.isSafeInteger(input.finalRevision)||input.finalRevision<0)fail('invalid-final-snapshot');
    const refined=input.refinement!==undefined;
    const r=input.refinement;
    if(refined&&(!this.render||!r||typeof r.rawText!=='string'||!r.rawText.trim()||r.rawText.length>100000||!Number.isSafeInteger(r.documentVersion)||r.documentVersion<0||!validHash(r.binding)||typeof finalize!=='function'))fail('invalid-refinement-snapshot');
    if(!refined&&finalize!==undefined)fail('unexpected-finalizer');
    return this.tx(()=>{
      const o=this.checked(input);
      const payload=[this.render?'APPEND-STRUCTURED-v1':'APPEND',o.identity_hash,input.finalRevision,input.formatIntent,input.text];
      if(refined)payload.push('REFINEMENT-v1',r.rawText,r.documentVersion,r.binding);
      const hash=this.hash(JSON.stringify(payload));
      const old=this.replay(o,'APPEND',hash);if(old)return old;
      if(o.review_revision!==null)fail('review-requires-new-operation');
      const d=this.head(o);
      if(refined&&d.revision!==r.documentVersion)fail('document-version-conflict');
      const prefix=!d.body||d.body.endsWith('\n\n')?'':'\n\n';
      const inserted=this.render?this.render(d.body,input.formatIntent,input.text):prefix+input.text;
      if(typeof inserted!=='string'||!inserted.trim())fail('invalid-rendered-snapshot');
      if(d.body.length+inserted.length>1000000)fail('document-capacity');
      const revision=d.revision+1,start=d.body.length,end=start+inserted.length;
      if(refined)finalize(Object.freeze({inserted,revision}));
      this.run('UPDATE vi_document SET body=?,revision=?,resolved_seq=?,last_voice_op=? WHERE id=? AND generation=? AND revision=? AND resolved_seq=?',d.body+inserted,revision,o.seq,o.id,d.id,d.generation,d.revision,d.resolved_seq);
      this.run('UPDATE vi_operation SET status=\'COMMITTED\',kind=\'APPEND\',review_text=NULL,review_revision=NULL,review_reason=NULL,payload_hash=?,applied_revision=?,range_start=?,range_end=?,inserted_hash=? WHERE id=? AND status=\'PENDING\'',hash,revision,start,end,this.hash(inserted),o.id);
      if(this.render)this.run('INSERT INTO vi_voice_snapshot VALUES (?,?,?,?,?)',o.id,refined?r.rawText:input.text,inserted,input.formatIntent,input.finalRevision);
      return {status:'committed',operation:this.operation(o.id)};
    });
  }
  // A pending review draft is local user data, not a diagnostic log. It never
  // resolves the sequence or mutates the document. Recovery must reserve a new ID.
  saveReview(input) {
    if(!input||typeof input.text!=='string'||!input.text.trim()||input.text.length>100000||!Number.isSafeInteger(input.revision)||input.revision<0||typeof input.reason!=='string'||!input.reason||input.reason.length>128)fail('invalid-review');
    return this.tx(()=>{
      const o=this.checked(input),d=this.document(o.doc_id);
      if(o.status!=='PENDING'||d.generation!==o.generation)fail('operation-inactive');
      if(o.review_revision!==null&&input.revision<o.review_revision)return {status:'stale-review',operation:o};
      if(o.review_revision===input.revision&&o.review_text!==input.text)fail('review-revision-conflict');
      this.run('UPDATE vi_operation SET review_text=?,review_revision=?,review_reason=? WHERE id=? AND status=\'PENDING\'',input.text,input.revision,input.reason,o.id);
      return {status:'review-saved',operation:this.operation(o.id)};
    });
  }
  skip(input) {
    return this.tx(()=>{
      const o=this.checked(input),hash=this.hash(JSON.stringify(['SKIP',o.identity_hash]));
      const old=this.replay(o,'SKIP',hash);if(old)return old;
      const d=this.head(o);
      this.run('UPDATE vi_document SET resolved_seq=? WHERE id=? AND generation=? AND resolved_seq=?',o.seq,d.id,d.generation,d.resolved_seq);
      this.run('UPDATE vi_operation SET status=\'SKIPPED\',kind=\'SKIP\',payload_hash=? WHERE id=? AND status=\'PENDING\'',hash,o.id);
      return {status:'skipped',operation:this.operation(o.id)};
    });
  }
  edit(id,generation,revision,body) {
    if(typeof body!=='string'||body.length>1000000)fail('invalid-document-body');
    return this.tx(()=>{
      const d=this.document(id);if(d.generation!==generation||d.revision!==revision)fail('document-version-conflict');
      this.run('UPDATE vi_document SET body=?,revision=revision+1 WHERE id=? AND generation=? AND revision=?',body,id,generation,revision);
      return this.document(id);
    });
  }
  clear(id,generation,revision) {
    return this.tx(()=>{
      const d=this.document(id);if(d.generation!==generation||d.revision!==revision)fail('document-version-conflict');
      this.db.prepare('DELETE FROM vi_voice_snapshot WHERE operation_id IN (SELECT id FROM vi_operation WHERE doc_id=? AND generation=?)').run(id,generation);
      this.db.prepare('UPDATE vi_operation SET review_text=NULL,review_revision=NULL,review_reason=NULL WHERE doc_id=? AND generation=?').run(id,generation);
      this.db.prepare('UPDATE vi_operation SET status=\'INVALIDATED\' WHERE doc_id=? AND generation=? AND status=\'PENDING\'').run(id,generation);
      this.run('UPDATE vi_document SET generation=generation+1,revision=revision+1,body=\'\',next_seq=1,resolved_seq=0,last_voice_op=NULL WHERE id=? AND generation=? AND revision=?',id,generation,revision);
      return this.document(id);
    });
  }
  // This DB operation accepts a proof identifier from a verified reducer. It
  // does NOT infer silence. The caller must not enable it without real proof.
  undo(input) {
    if(!input||input.verifiedSilence!==true||!validHash(input.silenceProofHash))fail('silence-proof-required');
    return this.tx(()=>{
      const o=this.checked(input),hash=this.hash(JSON.stringify(['UNDO',o.identity_hash,input.silenceProofHash]));
      const old=this.replay(o,'UNDO',hash);if(old)return old;
      if(o.review_revision!==null)fail('review-requires-new-operation');
      const d=this.head(o),anchor=o.anchor_op&&this.operation(o.anchor_op);
      if(!anchor||anchor.doc_id!==d.id||anchor.generation!==d.generation||anchor.status!=='COMMITTED'||anchor.kind!=='APPEND'||d.last_voice_op!==anchor.id||d.revision!==o.anchor_revision||d.revision!==anchor.applied_revision||anchor.range_end!==d.body.length||!Number.isSafeInteger(anchor.range_start)||anchor.range_start<0||anchor.range_start>=anchor.range_end)fail('undo-anchor-conflict');
      const inserted=d.body.slice(anchor.range_start,anchor.range_end);
      if(this.hash(inserted)!==anchor.inserted_hash)fail('undo-content-conflict');
      this.run('UPDATE vi_document SET body=?,revision=revision+1,resolved_seq=?,last_voice_op=NULL WHERE id=? AND generation=? AND revision=? AND resolved_seq=?',d.body.slice(0,anchor.range_start),o.seq,d.id,d.generation,d.revision,d.resolved_seq);
      this.run('UPDATE vi_operation SET status=\'UNDONE\' WHERE id=? AND status=\'COMMITTED\'',anchor.id);
      this.run('UPDATE vi_operation SET status=\'COMMITTED\',kind=\'UNDO\',payload_hash=?,applied_revision=? WHERE id=? AND status=\'PENDING\'',hash,d.revision+1,o.id);
      return {status:'committed',operation:this.operation(o.id)};
    });
  }
}
module.exports={LocalDraftJournal};
