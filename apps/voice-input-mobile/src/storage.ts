import {readProfiles, type ReceiverProfiles} from './receiverProfiles';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import {asrRecipient, asrRoute, validXfyunRevision} from './asrRoute';
import type {XfyunBridge} from './xfyunSocket';
import { LocalDraftJournal, hash, renderAppend, reservation, type OpRow, type Journal, type DocumentRow, type FinalCandidate } from './core';
import {normalizePreference,type LocalePreference} from './i18n';
import {ReceiverDeliveryStore} from './receiverDelivery';
import {AndroidRecordingStore} from './androidRecordingStore';
import {NativeReviewStore} from './refinement/nativeReviewStore';
import {matchesRefinementSelection,readAutomaticRefinementGrant,type AutomaticRefinementGrant} from './refinement/automaticRefinement';
import {SegmentRefinementStore,capturePlan,NATIVE_REFINEMENT_GATE,type SegmentContext,type SegmentSnapshot,type Choice} from './refinement/segmentStore';
type CustomAsr = {endpoint:string; lang:'zh'|'en'};
export type XfyunDirectSettings={revision:string|null;authorized:boolean};
export type Settings={receiverProfiles?:ReceiverProfiles;pointingEnabled?:string;xfyunDirect?:XfyunDirectSettings;panelSelection?:{key:string;pending:boolean};offlineMandarin?:boolean;legacyUsbGrant?:true;customAsr?:CustomAsr;endpoint:string;lang:'zh'|'en';uiLocale:LocalePreference;authorized:boolean;haptic:boolean;voiceSound:boolean;guide:boolean;farDouble:boolean;split:number;localRefinement:boolean;devicesExpanded:boolean;receiverAutoSendEpoch:string|null;localInputPairingEpoch:string|null;localInputUnpaired:boolean};
export const DEFAULT_SETTINGS:Settings={endpoint:'',lang:'zh',uiLocale:'system',authorized:false,haptic:true,voiceSound:true,guide:true,farDouble:false,split:0.40,localRefinement:false,devicesExpanded:false,receiverAutoSendEpoch:null,localInputPairingEpoch:null,localInputUnpaired:false};
type Bind=string|number|null|Uint8Array;
export type PendingFinal={operation_id:string;text:string;format_intent:FinalCandidate['formatIntent'];final_revision:number;refinement:SegmentSnapshot|null};
export type TrialSegment={id:string;sequence:number;snapshot:SegmentSnapshot;choice:Choice|null;status:'PENDING'|'COMMITTED'};
export class Store {
 private db:SQLiteDatabase;
 private unavailableXfyunRevision?:string;
 private receiverStore:ReceiverDeliveryStore|null=null;
 readonly journal:Journal;
 readonly refinement:SegmentRefinementStore;
 readonly nativeReview:NativeReviewStore;
 readonly androidRecordings:AndroidRecordingStore;
 private activeDraft='local-draft';
 get docId(){return this.activeDraft}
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
   const active=db.getFirstSync<{value:string}>("SELECT value FROM vi_settings WHERE key='active-draft'");
   if(active?.value==='local-test-draft'){
    this.journal.document(active.value);
    this.activeDraft=active.value;
   }
   this.refinement=new SegmentRefinementStore(this.journal,hash,renderAppend);
   this.nativeReview=new NativeReviewStore(this.journal,renderAppend);
   this.androidRecordings=new AndroidRecordingStore(db,this.journal);
  }catch(error){this.db.closeSync();throw error;}
  // A resolved choice can outlive a failed append. Keep the store available for recovery.
  try{this.resumeTrial()}catch{}
 }
 document():DocumentRow{return this.journal.document(this.docId)}
 switchDraft(current:DocumentRow):DocumentRow{
  const nextId=this.docId==='local-draft'?'local-test-draft':'local-draft';
  // createDocument owns a transaction. Creating an empty second row cannot change the active document.
  const next=this.journal.createDocument(nextId);
  this.db.withTransactionSync(()=>{
   const saved=this.db.getFirstSync<{value:string}>("SELECT value FROM vi_settings WHERE key='active-draft'");
   const source=this.document();
   if((saved?.value??'local-draft')!==this.docId||source.id!==current.id||source.generation!==current.generation||
     source.revision!==current.revision||source.body!==current.body||this.pending().length)throw Error('draft-switch-conflict');
   this.db.runSync("INSERT INTO vi_settings VALUES ('active-draft',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",nextId);
  });
  this.activeDraft=next.id;
  return next;
 }
 receiver():ReceiverDeliveryStore{
  if(!this.receiverStore){
   const db=this.db;
   this.receiverStore=new ReceiverDeliveryStore({exec:sql=>db.execSync(sql),prepare:sql=>({
    get:(...args)=>db.getFirstSync(sql,...args),run:(...args)=>db.runSync(sql,...args),
   })});
  }
  return this.receiverStore;
 }
 pending():OpRow[]{
  const d=this.document();
  return this.db.getAllSync<OpRow>("SELECT * FROM vi_operation WHERE doc_id=? AND generation=? AND status='PENDING' ORDER BY seq",d.id,d.generation);
 }
 blockingPending():OpRow[]{
  const rows=this.pending().filter(row=>!this.androidRecordings.row(row.id)),first=rows.findIndex(row=>!this.refinement.queuedTrial(row.id));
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
  if(this.androidRecordings.row(head.id)||this.refinement.queuedTrial(head.id))return null;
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
 // Android may restore SQLite without the installation's no-backup vault.
 // Check locally before exposing settings to the home screen or recovery queue.
 async checkXfyunSelection(native:Pick<XfyunBridge,'status'>|null){
  const revision=this.settings().xfyunDirect?.revision;
  if(!revision)return;
  try{if(await native?.status()===revision)return}catch{/* A failed read cannot confirm the grant. */}
  // Do not rewrite unrelated preferences or erase the vault on a transient read error.
  this.unavailableXfyunRevision=revision;
 }
 settings():Settings{
  const row=this.db.getFirstSync<{value:string}>("SELECT value FROM vi_settings WHERE key='ui'");
  if(!row)return {...DEFAULT_SETTINGS};
  let v:Partial<Settings>&{asrGrant?:unknown};try{const value=JSON.parse(row.value);v=value&&typeof value==='object'?value:{}}catch{return {...DEFAULT_SETTINGS}}
  const endpoint=typeof v.endpoint==='string'?v.endpoint:'';
  let authorized=false;
  // Old USB-only builds stored an address and a boolean. Preserve that
  // record for the original channel, but never turn it into a network grant.
  const legacyUsbGrant=v.authorized===true&&v.asrGrant===undefined&&
    (endpoint==='ws://127.0.0.1:18767/'||endpoint==='ws://127.0.0.1:18767');
  if(v.authorized===true&&!legacyUsbGrant){
   try{authorized=!!endpoint&&v.asrGrant===asrRecipient(endpoint)}catch{/* Malformed stored address. */}
   // A new recipient invalidates even a legacy address-only grant. Persist
   // the reset so a later configuration rollback cannot revive it.
   if(!authorized)this.db.runSync("UPDATE vi_settings SET value=? WHERE key='ui'",JSON.stringify({...v,authorized:false,asrGrant:null}));
  }
  // The previous manual service can only prefill an editor. Never restore
  // consent or activate a recipient from this field during startup.
  let customAsr:CustomAsr|undefined;
  if(typeof v.customAsr?.endpoint==='string'){
   try{
    customAsr={endpoint:asrRoute(v.customAsr.endpoint).endpoint,lang:v.customAsr.lang==='en'?'en':'zh'};
   }catch{/* Ignore invalid/legacy drafts and credentials. */}
  }
  const savedRevision=v.xfyunDirect?.revision;
  const revision=validXfyunRevision(savedRevision)&&savedRevision!==this.unavailableXfyunRevision?savedRevision:null;
  const xfyunDirect=v.xfyunDirect&&typeof v.xfyunDirect==='object'
   ?{revision,authorized:!!revision&&v.xfyunDirect.authorized===true}:undefined;
  const panel=v.panelSelection;
  const panelSelection=panel&&typeof panel.key==='string'&&/^[a-f0-9]{64}$/.test(panel.key)&&typeof panel.pending==='boolean'
   ?{key:panel.key,pending:panel.pending}:undefined;
  return {...(v.receiverProfiles ? {receiverProfiles:readProfiles(v.receiverProfiles)} : {}),
   ...(typeof v.pointingEnabled==='string' && v.pointingEnabled ? {pointingEnabled:v.pointingEnabled} : {}),
   ...(xfyunDirect?{xfyunDirect}:{}),...(panelSelection?{panelSelection}:{}),...(customAsr?{customAsr}:{}),...(legacyUsbGrant?{legacyUsbGrant:true as const}:{}),...(typeof v.offlineMandarin==='boolean'?{offlineMandarin:v.offlineMandarin}:{}),endpoint,lang:v.lang==='en'?'en':'zh',uiLocale:normalizePreference(v.uiLocale),authorized,haptic:v.haptic!==false,voiceSound:v.voiceSound!==false,guide:v.guide!==false,farDouble:v.farDouble===true,localRefinement:v.localRefinement===true,split:typeof v.split==='number'&&Number.isFinite(v.split)?Math.max(.25,Math.min(.60,v.split)):.40,devicesExpanded:v.devicesExpanded===true,receiverAutoSendEpoch:typeof v.receiverAutoSendEpoch==='string'?v.receiverAutoSendEpoch:null,localInputPairingEpoch:typeof v.localInputPairingEpoch==='string'?v.localInputPairingEpoch:null,localInputUnpaired:v.localInputUnpaired===true};
 }
 saveSettings(v:Settings){
  const {legacyUsbGrant,...value}=v;
  const previous=legacyUsbGrant&&!v.authorized?this.settings():null;
  const keepLegacy=previous?.legacyUsbGrant&&previous.endpoint===v.endpoint;
  const persisted=keepLegacy?{...value,authorized:true}:{...value,asrGrant:v.authorized?asrRecipient(v.endpoint):null};
  this.db.runSync("INSERT INTO vi_settings VALUES ('ui',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(persisted));
  if(!v.xfyunDirect?.authorized)this.unavailableXfyunRevision=undefined;
 }
 automaticRefinement():AutomaticRefinementGrant|null{
  const row=this.db.getFirstSync<{value:string}>("SELECT value FROM vi_settings WHERE key='automatic-focused-refinement-v1'");
  if(!row)return null;
  const grant=readAutomaticRefinementGrant(row.value);
  if(grant&&this.matchesSavedModel(grant))return grant;
  // Older builds could leave a grant for A alongside an explicit choice of B or none.
  this.saveAutomaticRefinement(null);
  return null;
 }
 private matchesSavedModel(grant:AutomaticRefinementGrant){
  const value=this.refinementDraft();
  if(value===null)return true; // An independent grant may predate the first saved trial profile.
  try{return matchesRefinementSelection(grant,JSON.parse(value))}catch{return false}
 }
 saveAutomaticRefinement(grant:AutomaticRefinementGrant|null){
  if(grant===null){this.db.runSync("DELETE FROM vi_settings WHERE key='automatic-focused-refinement-v1'");return;}
  if(!this.matchesSavedModel(grant))throw Error('deployment-changed');
  this.db.runSync("INSERT INTO vi_settings VALUES ('automatic-focused-refinement-v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(grant));
 }
 // Independent, configuration-only trial draft. Never store text-model credentials, grants or trial transcripts here.
 refinementDraft():string|null{
  return this.db.getFirstSync<{value:string}>("SELECT value FROM vi_settings WHERE key='refinement-trial-v1'")?.value??null;
 }
 saveRefinementDraft(value:string){
  if(typeof value!=='string'||value.length>1000000)throw Error('refinement-draft-limit');
  this.db.withTransactionSync(()=>{
   this.db.runSync("INSERT INTO vi_settings VALUES ('refinement-trial-v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",value);
   this.automaticRefinement();
  });
 }
 edit(d:DocumentRow,body:string){
  if(d.id!==this.docId)throw Error('draft-switch-conflict');
  return this.journal.edit(d.id,d.generation,d.revision,body);
 }
 clear(d:DocumentRow){
  if(d.id!==this.docId)throw Error('draft-switch-conflict');
  return this.journal.clear(d.id,d.generation,d.revision);
 }
 close(){this.db.closeSync()}
}
