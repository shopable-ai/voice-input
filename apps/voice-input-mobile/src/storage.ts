import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { LocalDraftJournal, hash, renderAppend, reservation, type OpRow, type Journal, type DocumentRow, type FinalCandidate } from './core';
import {normalizePreference,type LocalePreference} from './i18n';
import {SegmentRefinementStore,capturePlan,NATIVE_REFINEMENT_GATE,type SegmentContext,type SegmentSnapshot,type Choice} from './refinement/segmentStore';
export type Settings={endpoint:string;lang:'zh'|'en';uiLocale:LocalePreference;authorized:boolean;haptic:boolean;voiceSound:boolean;guide:boolean;farDouble:boolean;split:number;localRefinement:boolean};
export const DEFAULT_SETTINGS:Settings={endpoint:'',lang:'zh',uiLocale:'system',authorized:false,haptic:true,voiceSound:true,guide:true,farDouble:false,split:0.40,localRefinement:false};
type Bind=string|number|null|Uint8Array;
export type PendingFinal={operation_id:string;text:string;format_intent:FinalCandidate['formatIntent'];final_revision:number;refinement:SegmentSnapshot|null};
export type TrialSegment={id:string;sequence:number;snapshot:SegmentSnapshot;choice:Choice|null;status:'PENDING'|'COMMITTED'};
export class Store {
 private db:SQLiteDatabase;
 readonly journal:Journal;
 readonly refinement:SegmentRefinementStore;
 readonly docId='local-draft';
 constructor(){
  this.db=openDatabaseSync('voice-input-mobile-r1.sqlite');
  try {
   this.db.execSync('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2000; PRAGMA secure_delete=ON;');
   const db=this.db;
   // Each call is synchronous; BEGIN/COMMIT cannot interleave with another JS task.
   const adapter={exec:(sql:string)=>db.execSync(sql),prepare:(sql:string)=>({
    get:(...args:Bind[])=>db.getFirstSync(sql,...args),
    run:(...args:Bind[])=>db.runSync(sql,...args)
   })};
   this.journal=new LocalDraftJournal(adapter,hash,{render:renderAppend});
   this.journal.createDocument(this.docId);
   db.execSync("CREATE TABLE IF NOT EXISTS vi_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS vi_confirmation (operation_id TEXT PRIMARY KEY,text TEXT NOT NULL,format_intent TEXT NOT NULL,final_revision INTEGER NOT NULL); CREATE TRIGGER IF NOT EXISTS vi_confirmation_resolved AFTER UPDATE OF status ON vi_operation WHEN NEW.status <> 'PENDING' BEGIN DELETE FROM vi_confirmation WHERE operation_id=NEW.id; UPDATE vi_operation SET review_text=NULL,review_revision=NULL,review_reason=NULL WHERE id=NEW.id AND NEW.status='SKIPPED'; END;");
   this.refinement=new SegmentRefinementStore(this.journal,hash,renderAppend);
  }catch(error){this.db.closeSync();throw error;}
  // A resolved choice can outlive a failed append. Keep the store available for recovery.
  try{this.resumeTrial()}catch{}
 }
 document():DocumentRow{return this.journal.document(this.docId)}
 pending():OpRow[]{
  const d=this.document();
  return this.db.getAllSync<OpRow>("SELECT * FROM vi_operation WHERE doc_id=? AND generation=? AND status='PENDING' ORDER BY seq",d.id,d.generation);
 }
 blockingPending():OpRow[]{
  const rows=this.pending(),first=rows.findIndex(row=>!this.refinement.queuedTrial(row.id));
  return first===-1?[]:rows.slice(first);
 }
 trialSegments():TrialSegment[]{
  const d=this.document();
  const rows=this.db.getAllSync<{id:string;seq:number;status:TrialSegment['status']}>(
   "SELECT o.id,o.seq,o.status FROM vi_operation o JOIN vi_trial_segment t ON t.operation_id=o.id WHERE o.doc_id=? AND o.generation=? AND o.status IN ('PENDING','COMMITTED') AND t.choice IS NOT 'skip' ORDER BY o.seq",d.id,d.generation);
  return rows.map(({id,seq,status})=>{
   const snapshot=this.refinement.read(id);
   if(!snapshot||(status==='COMMITTED')!==(snapshot.state==='FROZEN'))throw Error('trial-snapshot-conflict');
   return {id,sequence:seq,snapshot,choice:this.refinement.trialChoice(id,snapshot),status};
  });
 }
 pendingFinal():PendingFinal|null{
  const head=this.pending()[0];if(!head)return null;
  if(this.refinement.queuedTrial(head.id))return null;
  const row=this.db.getFirstSync<Omit<PendingFinal,'refinement'>>('SELECT * FROM vi_confirmation WHERE operation_id=?',head.id);
  const refinement=this.refinement.read(head.id);
  if(refinement&&(!row||row.text!==refinement.rawText||row.format_intent!==refinement.context.identity.formatIntent||row.final_revision!==refinement.finalRevision||refinement.state==='FROZEN'))throw Error('confirmation-snapshot-conflict');
  return row?{...row,refinement}:null;
 }
 captureRefinement(settings:Settings,trial=false){
  return capturePlan(this.refinementDraft(),{localOptIn:settings.localRefinement,nativeGate:NATIVE_REFINEMENT_GATE,aiGate:false,locale:settings.lang,trial},hash);
 }
 saveTrialFinal(input:FinalCandidate,context:SegmentContext){
  if(input.documentId!==this.docId||this.hasConfirmation(input.operationId))throw Error('confirmation-identity-conflict');
  return this.refinement.saveTrialFinal(input,context);
 }
 chooseTrial(id:string,choice:Choice,rawHash:string,reviewHash:string|null){
  return this.refinement.chooseTrial(id,choice,rawHash,reviewHash,this.docId);
 }
 resumeTrial(){return this.refinement.flushTrial(this.docId)}
 restoreTrial(id:string){return this.refinement.restoreTrial(id,this.docId)}
 discardCapture(id:string){
  if(this.hasConfirmation(id))throw Error('trial-discard-conflict');
  return this.refinement.discardCapture(id,this.docId);
 }
 private hasConfirmation(id:string){
  return !!this.db.getFirstSync('SELECT 1 FROM vi_confirmation WHERE operation_id=?',id);
 }
 commitOriginal(input:FinalCandidate,context:SegmentContext){
  const d=this.refinement.commitOriginal(input,context);
  return d.next_seq===d.resolved_seq+1?d:this.resumeTrial();
 }
 saveOriginalForRetry(input:FinalCandidate,context:SegmentContext){
  this.journal.tx(()=>{
   this.refinement.saveRaw(input,context);
   this.db.runSync('INSERT INTO vi_confirmation VALUES (?,?,?,?) ON CONFLICT(operation_id) DO NOTHING',
    input.operationId,input.text,input.formatIntent,input.finalRevision);
   if(this.pendingFinal()?.operation_id!==input.operationId)throw Error('confirmation-missing');
  });
 }
 acknowledgeHead(id:string,rawHash:string,reviewHash:string|null){
  const snapshot=this.pendingFinal();
  if(!snapshot||snapshot.operation_id!==id||snapshot.refinement?.rawHash!==rawHash)throw Error('confirmation-missing');
  return this.refinement.acknowledge(id,rawHash,reviewHash);
 }
 confirmHead(id:string,choice:Choice='raw',rawHash?:string,reviewHash:string|null=null){
  const row=this.pending()[0],snapshot=this.pendingFinal();
  if(!row||row.id!==id||!snapshot||snapshot.operation_id!==id)throw Error('confirmation-missing');
  if(snapshot.refinement){
   if(!rawHash)throw Error('raw-confirmation-required');
   this.refinement.confirm(id,rawHash,reviewHash,choice);
   return this.resumeTrial();
  }
  // Legacy pending confirmation migration: original text only, never infer AI.
  if(choice!=='raw'||rawHash!==undefined)throw Error('legacy-confirmation-only');
  const result=this.journal.append({...reservation(row),text:snapshot.text,formatIntent:snapshot.format_intent,finalRevision:snapshot.final_revision});
  if(!['committed','duplicate'].includes(result.status))throw Error('confirmation-not-committed');
  return this.resumeTrial();
 }
 discardHead(id:string){
  const row=this.pending()[0];if(!row||row.id!==id)throw Error('pending-order-conflict');
  const result=this.journal.skip(reservation(row));
  this.resumeTrial();
  return result;
 }
 settings():Settings{
  const row=this.db.getFirstSync<{value:string}>("SELECT value FROM vi_settings WHERE key='ui'");
  if(!row)return {...DEFAULT_SETTINGS};
  let v:Partial<Settings>;try{const value=JSON.parse(row.value);v=value&&typeof value==='object'?value:{}}catch{return {...DEFAULT_SETTINGS}}
  return {endpoint:typeof v.endpoint==='string'?v.endpoint:'',lang:v.lang==='en'?'en':'zh',uiLocale:normalizePreference(v.uiLocale),authorized:v.authorized===true,haptic:v.haptic!==false,voiceSound:v.voiceSound!==false,guide:v.guide!==false,farDouble:v.farDouble===true,localRefinement:v.localRefinement===true,split:typeof v.split==='number'&&Number.isFinite(v.split)?Math.max(.25,Math.min(.60,v.split)):.40};
 }
 saveSettings(v:Settings){
  this.db.runSync("INSERT INTO vi_settings VALUES ('ui',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(v));
 }
 // Independent, configuration-only trial draft. Never store text-model credentials, grants or trial transcripts here.
 refinementDraft():string|null{
  return this.db.getFirstSync<{value:string}>("SELECT value FROM vi_settings WHERE key='refinement-trial-v1'")?.value??null;
 }
 saveRefinementDraft(value:string){
  if(typeof value!=='string'||value.length>1000000)throw Error('refinement-draft-limit');
  this.db.runSync("INSERT INTO vi_settings VALUES ('refinement-trial-v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",value);
 }
 edit(d:DocumentRow,body:string){return this.journal.edit(d.id,d.generation,d.revision,body)}
 clear(d:DocumentRow){return this.journal.clear(d.id,d.generation,d.revision)}
 close(){this.db.closeSync()}
}
