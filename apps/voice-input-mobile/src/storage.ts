import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { LocalDraftJournal, hash, renderAppend, reservation, type OpRow, type Journal, type DocumentRow, type FinalCandidate } from './core';
import {normalizePreference,type LocalePreference} from './i18n';
import {SegmentRefinementStore,capturePlan,NATIVE_REFINEMENT_GATE,type SegmentContext,type SegmentSnapshot,type Prepared,type Choice} from './refinement/segmentStore';
export type Settings={endpoint:string;lang:'zh'|'en';uiLocale:LocalePreference;authorized:boolean;haptic:boolean;guide:boolean;farDouble:boolean;split:number;localRefinement:boolean};
const defaults:Settings={endpoint:'',lang:'zh',uiLocale:'system',authorized:false,haptic:true,guide:true,farDouble:false,split:0.40,localRefinement:false};
type Bind=string|number|null|Uint8Array;
export type PendingFinal={operation_id:string;text:string;format_intent:FinalCandidate['formatIntent'];final_revision:number;refinement:SegmentSnapshot|null};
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
 }
 document():DocumentRow{return this.journal.document(this.docId)}
 pending():OpRow[]{
  const d=this.document();
  return this.db.getAllSync<OpRow>("SELECT * FROM vi_operation WHERE doc_id=? AND generation=? AND status='PENDING' ORDER BY seq",d.id,d.generation);
 }
 pendingFinal():PendingFinal|null{
  const head=this.pending()[0];if(!head)return null;
  const row=this.db.getFirstSync<Omit<PendingFinal,'refinement'>>('SELECT * FROM vi_confirmation WHERE operation_id=?',head.id);
  const refinement=this.refinement.read(head.id);
  if(refinement&&(!row||row.text!==refinement.rawText||row.format_intent!==refinement.context.identity.formatIntent||row.final_revision!==refinement.finalRevision||refinement.state==='FROZEN'))throw Error('confirmation-snapshot-conflict');
  return row?{...row,refinement}:null;
 }
 captureRefinement(settings:Settings){
  return capturePlan(this.refinementDraft(),{localOptIn:settings.localRefinement,nativeGate:NATIVE_REFINEMENT_GATE,aiGate:false,locale:settings.lang},hash);
 }
 saveConfirmation(input:FinalCandidate,context:SegmentContext){
  return this.journal.tx(()=>{
   const row=this.pending()[0];
   if(!row||row.id!==input.operationId||row.doc_id!==input.documentId||row.generation!==input.documentGeneration||row.identity_hash!==input.identityHash||row.review_revision!==null)throw Error('confirmation-identity-conflict');
   if(!input.text.trim()||input.text.length>100000)throw Error('invalid-confirmation');
   const saved=this.refinement.saveRaw(input,context);
   this.db.runSync('INSERT INTO vi_confirmation VALUES (?,?,?,?) ON CONFLICT(operation_id) DO NOTHING',row.id,input.text,input.formatIntent,input.finalRevision);
   const pending=this.pendingFinal();
   if(!pending||pending.text!==input.text||pending.format_intent!==input.formatIntent||pending.final_revision!==input.finalRevision)throw Error('confirmation-replay-conflict');
   return saved;
  });
 }
 attachRefinement(id:string,rawHash:string,prepared:Prepared|null){return this.refinement.attachReview(id,rawHash,prepared)}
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
   return this.refinement.confirm(id,rawHash,reviewHash,choice);
  }
  // Legacy pending confirmation migration: original text only, never infer AI.
  if(choice!=='raw'||rawHash!==undefined)throw Error('legacy-confirmation-only');
  const result=this.journal.append({...reservation(row),text:snapshot.text,formatIntent:snapshot.format_intent,finalRevision:snapshot.final_revision});
  if(!['committed','duplicate'].includes(result.status))throw Error('confirmation-not-committed');
  return this.document();
 }
 discardHead(id:string){
  const row=this.pending()[0];if(!row||row.id!==id)throw Error('pending-order-conflict');
  return this.journal.skip(reservation(row));
 }
 settings():Settings{
  const row=this.db.getFirstSync<{value:string}>("SELECT value FROM vi_settings WHERE key='ui'");
  if(!row)return {...defaults};
  let v:Partial<Settings>;try{v=JSON.parse(row.value)}catch{return {...defaults}}
  return {endpoint:typeof v.endpoint==='string'?v.endpoint:'',lang:v.lang==='en'?'en':'zh',uiLocale:normalizePreference(v.uiLocale),authorized:v.authorized===true,haptic:v.haptic!==false,guide:v.guide!==false,farDouble:v.farDouble===true,localRefinement:v.localRefinement===true,split:typeof v.split==='number'&&Number.isFinite(v.split)?Math.max(.25,Math.min(.60,v.split)):.40};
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
