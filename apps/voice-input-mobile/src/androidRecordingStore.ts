import type {SQLiteDatabase} from 'expo-sqlite';
import {hash, reservation, type DocumentRow, type FinalCandidate, type Journal, type OpRow} from './core';
import type {RecoveryReason, RecoveryRecording} from './androidRecoveryTypes';

export const AUDIO_TTL = 24 * 60 * 60 * 1000;
type State = RecoveryRecording['state']|'discarded';
export type RecordingRow = {
 operation_id:string;
 audio_id:string;
 seq:number;
 state:State;
 reason:RecoveryReason|null;
 format_intent:RecoveryRecording['format'];
 route_binding:string;
 attempt_id:string|null;
 bytes:number;
 audio_hash:string|null;
 audio_complete:number;
 expires_at:number;
 sealed_at:number|null;
 document_revision:number;
 final_text:string|null;
 final_revision:number|null;
 computer_intent:number;
};
type Audio = {bytes:number;hash:string;complete:boolean};

export class AndroidRecordingStore {
 constructor(private db:SQLiteDatabase, private journal:Journal) {
  journal.tx(()=>{
   db.execSync(`CREATE TABLE IF NOT EXISTS vi_android_recording (
   operation_id TEXT PRIMARY KEY, state TEXT NOT NULL, reason TEXT, format_intent TEXT NOT NULL,
   route_binding TEXT NOT NULL, attempt_id TEXT, bytes INTEGER NOT NULL DEFAULT 0, audio_hash TEXT,
   audio_complete INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, sealed_at INTEGER,
   document_revision INTEGER NOT NULL, final_text TEXT, final_revision INTEGER, source_id TEXT,
   computer_intent INTEGER NOT NULL DEFAULT 0
   );`);
   const columns=db.getAllSync<{name:string}>('PRAGMA table_info(vi_android_recording)');
   if(!columns.some(column=>column.name==='source_id')){
    db.execSync('ALTER TABLE vi_android_recording ADD COLUMN source_id TEXT');
   }
   if(!columns.some(column=>column.name==='computer_intent')){
    db.execSync('ALTER TABLE vi_android_recording ADD COLUMN computer_intent INTEGER NOT NULL DEFAULT 0');
   }
  });
 }

 reserve(document:DocumentRow, id:string, binding:string, attempt:string, computerIntent=false) {
  return this.journal.reserve(document.id,id,hash(JSON.stringify([id,document.generation,document.next_seq,binding])),() => {
   this.db.runSync(`INSERT INTO vi_android_recording
    (operation_id,state,format_intent,route_binding,attempt_id,expires_at,document_revision,computer_intent)
    VALUES (?,'recording','plain',?,?,?,?,?)`,id,binding,attempt,Date.now()+AUDIO_TTL,document.revision,Number(computerIntent));
  });
 }

 rows(document:DocumentRow):RecordingRow[] {
  return this.db.getAllSync<RecordingRow>(`SELECT r.*,o.seq,COALESCE(r.source_id,o.id) AS audio_id
   FROM vi_android_recording r JOIN vi_operation o ON o.id=r.operation_id
   WHERE o.doc_id=? AND o.generation=? ORDER BY o.seq`,document.id,document.generation);
 }

 row(id:string) {
  return this.db.getFirstSync<RecordingRow>(`SELECT r.*,o.seq,COALESCE(r.source_id,o.id) AS audio_id FROM vi_android_recording r JOIN vi_operation o
   ON o.id=r.operation_id WHERE r.operation_id=?`,id);
 }

  cleared(document:DocumentRow) {
  return this.db.getAllSync<{operation_id:string;audio_id:string}>(`SELECT o.id AS operation_id,COALESCE(r.source_id,o.id) AS audio_id
   FROM vi_android_recording r JOIN vi_operation o ON o.id=r.operation_id
   WHERE o.doc_id=? AND o.generation<>?`,document.id,document.generation);
 }

 freezeFormat(id:string, format:RecordingRow['format_intent']) {
  this.db.runSync("UPDATE vi_android_recording SET format_intent=? WHERE operation_id=? AND state='recording'",format,id);
 }

 seal(id:string, audio:Audio, format:RecordingRow['format_intent'], state:'recognizing'|'failed', reason:RecoveryReason|null, now=Date.now()) {
  this.db.runSync(`UPDATE vi_android_recording SET state=?,reason=?,format_intent=?,bytes=?,audio_hash=?,audio_complete=?,sealed_at=?,expires_at=?
   WHERE operation_id=? AND state='recording'`,state,reason,format,audio.bytes,audio.hash,Number(audio.complete),now,now+AUDIO_TTL,id);
 }

 fail(id:string, reason:RecoveryReason, attempt?:string) {
  if(attempt) {
   this.db.runSync(`UPDATE vi_android_recording SET state='failed',reason=?,final_text=NULL,final_revision=NULL
    WHERE operation_id=? AND state IN ('recording','recognizing') AND attempt_id=?`,reason,id,attempt);
  } else {
   this.db.runSync(`UPDATE vi_android_recording SET state='failed',reason=?,final_text=NULL,final_revision=NULL
    WHERE operation_id=? AND state IN ('recognizing','ready','failed')`,reason,id);
  }
 }

 missing(id:string, reason:RecoveryReason) {
  this.db.runSync(`UPDATE vi_android_recording SET state='missing',reason=?,attempt_id=NULL,bytes=0,audio_hash=NULL,
   audio_complete=0,final_text=NULL,final_revision=NULL WHERE operation_id=? AND state<>'discarded'`,reason,id);
 }

 discard(id:string) {
  this.db.runSync(`UPDATE vi_android_recording SET state='discarded',reason=NULL,final_text=NULL,final_revision=NULL,
   attempt_id=NULL,bytes=0,audio_hash=NULL,audio_complete=0 WHERE operation_id=?`,id);
 }

 forget(id:string) {
  this.db.runSync('DELETE FROM vi_android_recording WHERE operation_id=?',id);
 }

 retry(row:RecordingRow, id:string, attempt:string, document:DocumentRow) {
  if(row.bytes<640||row.expires_at<=Date.now())return false;
  if(this.journal.operation(row.operation_id)?.status!=='SKIPPED')return false;
  // Preserve one audio file. The explicit retry reserves a new position at the end of the draft queue.
  this.journal.reserve(document.id,id,hash(JSON.stringify([id,row.audio_id,attempt])),operation=>{
   if(operation.generation!==document.generation)throw Error('retry-document-changed');
   const result=this.db.runSync(`UPDATE vi_android_recording SET operation_id=?,source_id=?,state='recognizing',
    reason=NULL,attempt_id=?,document_revision=? WHERE operation_id=? AND state='failed' AND expires_at>? AND EXISTS (
     SELECT 1 FROM vi_operation o WHERE o.id=operation_id AND o.doc_id=? AND o.generation=? AND o.status='SKIPPED'
   )`,id,row.audio_id,attempt,this.journal.document(document.id).revision,row.operation_id,Date.now(),document.id,document.generation);
   if(result.changes!==1)throw Error('retry-recording-changed');
  });
  return true;
 }

 ready(id:string, attempt:string, text:string, revision:number) {
  return this.db.runSync(`UPDATE vi_android_recording SET state='ready',reason=NULL,final_text=?,final_revision=?
   WHERE operation_id=? AND state='recognizing' AND attempt_id=? AND expires_at>?`,text,revision,id,attempt,Date.now()).changes===1;
 }

 canAdvanceRevision(row:RecordingRow, document:DocumentRow) {
  const result=this.db.getFirstSync<{count:number}>(`SELECT COUNT(*) AS count FROM vi_operation
   WHERE doc_id=? AND generation=? AND status='COMMITTED' AND kind='APPEND' AND seq<? AND applied_revision>?`,
  document.id,document.generation,row.seq,row.document_revision);
  return document.revision-row.document_revision===result?.count;
 }

 verifiedCommit(operation:OpRow, candidate?:FinalCandidate) {
  const proof = this.db.getFirstSync<{raw_text:string;inserted_text:string;format_intent:string;final_revision:number;
   inserted_hash:string;range_start:number;range_end:number;status:string}>(`SELECT s.*,o.status,o.inserted_hash,o.range_start,o.range_end
   FROM vi_voice_snapshot s JOIN vi_operation o ON o.id=s.operation_id WHERE o.id=?`,operation.id);
  if(!proof||proof.status!=='COMMITTED'||hash(proof.inserted_text)!==proof.inserted_hash)return false;
  if(!candidate)return true;
  const document=this.journal.document(operation.doc_id);
  return proof.raw_text===candidate.text&&proof.format_intent===candidate.formatIntent&&proof.final_revision===candidate.finalRevision
   && document.body.slice(proof.range_start,proof.range_end)===proof.inserted_text;
 }

 candidate(row:RecordingRow, operation:OpRow):FinalCandidate {
  if(row.state!=='ready'||!row.final_text||row.final_revision===null)throw Error('missing-recovery-final');
  return {...reservation(operation),formatIntent:row.format_intent,text:row.final_text,finalRevision:row.final_revision};
 }
}
