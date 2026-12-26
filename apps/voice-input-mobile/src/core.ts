// Strongly typed boundary around the single canonical, platform-neutral JS core.
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { randomUUID } from 'expo-crypto';
export type Format='plain'|'h1'|'h2'|'h3'|'h4'|'nl'|'nn'|'list'|'todo'|'quote'|'bold'|'cancel';
export type DocumentRow={id:string; generation:number; revision:number; body:string; next_seq:number; resolved_seq:number; last_voice_op:string|null};
export type OpRow={id:string; doc_id:string; generation:number; seq:number; identity_hash:string; status:string; review_text:string|null; review_revision:number|null; review_reason:string|null};
export type Identity={sessionId:string; segmentId:string; attemptId:string; generation:number; connectionGeneration:number; captureLeaseId:number; documentId:string; documentGeneration:number; sequence:number; configVersion:string; identityHash:string};
export type Reservation={operationId:string; documentId:string; documentGeneration:number; identityHash:string};
declare function require(path:string):unknown;
export type FinalCandidate=Reservation&{formatIntent:Exclude<Format,'cancel'>;text:string;finalRevision:number};
export interface Journal {
 createDocument(id:string):DocumentRow; document(id:string):DocumentRow; operation(id:string):OpRow|null;
 reserve(docId:string,id:string,hash:string,initialize?:(row:OpRow)=>void):OpRow;
 tx<T>(fn:()=>T):T;
 append(input:FinalCandidate&{refinement?:{rawText:string;documentVersion:number;binding:string}},finalize?:(v:Readonly<{inserted:string;revision:number}>)=>void):{status:string};
 skip(input:Reservation):{status:string};
 edit(id:string,generation:number,revision:number,body:string):DocumentRow;
 clear(id:string,generation:number,revision:number):DocumentRow;
 saveReview(input:Reservation&{text:string;revision:number;reason:string}):{status:string};
}
export interface Segment {
 state:string; reason:string|null;
 candidate():FinalCandidate|null;
 dispatch(e:{type:string;identity:Identity;now:number;[key:string]:unknown}):string;
 commitTo(journal:Journal):{status:string}; persistReviewTo(journal:Journal):{status:string};
}
export interface Driver {start():Promise<string>; stop():Promise<string>; listen(fn:(v:{currentPosition:number;currentMetering?:number})=>void):void; unlisten():void}
export interface Lease {sequence:number;state:{resourceState:string;isRecording:boolean};start():Promise<void>;stop():Promise<string>;dispose():Promise<void>}
export const {FORMATS,LABELS,downThreshold,classify,clampKnob,renderAppend}=require('../../../packages/voice-input-core/gesture.js') as {
 FORMATS:Format[];LABELS:Record<Format,string>;downThreshold(available:number):number;classify(dx:number,dy:number,previous:Format,downFar?:number):Format;clampKnob(dx:number,dy:number,radius:number):{x:number;y:number};renderAppend(base:string,intent:Format,raw:string):string
};
export const formatFocusedFinal=(format:FinalCandidate['formatIntent'],text:string)=>format==='plain'?text:renderAppend('',format,text);
export const {LocalDraftJournal}=require('../../../packages/voice-input-core/localDraftJournal.js') as {
 LocalDraftJournal:new(db:unknown,sha:(s:string)=>string,options:{render:typeof renderAppend})=>Journal
};
export const {SegmentLifecycle}=require('../../../packages/voice-input-core/segmentLifecycle.js') as {
 SegmentLifecycle:new(identity:Identity,options:{hardWaitMs:number;structuredFormats:Format[];allowVerifiedSilenceUndo:false})=>Segment
};
export const {CaptureLease}=require('../../../packages/voice-input-core/resourceLifecycle.js') as {
 CaptureLease:new(driver:Driver,registry:{owner:unknown})=>Lease
};
export const hash=(s:string)=>bytesToHex(sha256(utf8ToBytes(s)));
export const uuid=()=>randomUUID();
export const reservation=(r:OpRow):Reservation=>({operationId:r.id,documentId:r.doc_id,documentGeneration:r.generation,identityHash:r.identity_hash});
