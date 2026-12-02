import type {DocumentRow, FinalCandidate, Format, Identity, Journal} from '../core';
import type {Profile, Review, TrialIdentity, TextLocale, Service, Grant, ProviderRequest} from './engine';
export const NATIVE_REFINEMENT_GATE:boolean;
export type Choice='raw'|'local'|'suggestion';
export type Plan=Readonly<{profile:Profile;binding:string;sceneId:string;projectId:string;locale:TextLocale;localEnabled:boolean;aiEnabled:boolean}>;
export type SegmentContext=Readonly<{schema:'voice-input.segment-refinement.v1';identityHash:string;configVersion:string;profileId:string;identity:TrialIdentity;localEnabled:boolean;aiEnabled:boolean}>;
export type Prepared=Readonly<{review:Review;allowed:readonly Choice[]}>;
export type Frozen=Readonly<{schema:string;segmentId:string;attemptId:string;documentId:string;documentGeneration:number;sequence:number;documentVersion:number;appliedRevision:number;configVersion:string;profileVersion:string;identityHash:string;targetId:string|null;formatIntent:Exclude<Format,'cancel'>;finalRevision:number;choice:Choice;rawText:string;localText:string|null;suggestionText:string|null;finalText:string;renderedText:string}>;
export type SegmentSnapshot=Readonly<{context:SegmentContext;rawText:string;rawHash:string;finalRevision:number;state:'RAW_SAVED'|'ASR_CONFIRMED'|'FROZEN';review:Prepared|null;reviewHash:string|null;final:Frozen|null;finalHash:string|null}>;
type Render=(base:string,format:Exclude<Format,'cancel'>,text:string)=>string;
export function capturePlan(draft:string|null,options:{localOptIn?:boolean;nativeGate?:boolean;aiGate?:boolean;locale?:TextLocale},sha:(s:string)=>string):Plan;
export function makeContext(identity:Identity,documentVersion:number,formatIntent:Exclude<Format,'cancel'>,plan:Plan):SegmentContext;
export function prepareReview(context:SegmentContext,raw:string,plan:Plan,render:Render,options?:{signal?:AbortSignal;service?:Service;grant?:Grant;provider?:(request:ProviderRequest,signal:AbortSignal)=>Promise<unknown>}):Promise<Prepared|null>;
export class SegmentRefinementStore{
 constructor(journal:Journal,sha:(s:string)=>string,render:Render);
 read(id:string):SegmentSnapshot|null;
 saveRaw(input:FinalCandidate,context:SegmentContext):SegmentSnapshot;
 attachReview(id:string,rawHash:string,prepared:Prepared|null):SegmentSnapshot|null;
 acknowledge(id:string,rawHash:string,reviewHash:string|null):SegmentSnapshot;
 confirm(id:string,rawHash:string,reviewHash:string|null,choice:Choice):DocumentRow;
 frozen(id:string):Readonly<{snapshot:Frozen;hash:string}>|null;
}
