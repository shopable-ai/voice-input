// Explicit business facts; feedback never changes document or capture state.
export type FeedbackKind='start'|'stop'|'local'|'computer'|'failed'|'pending'|'cancelled'|'near'|'far'|'return'|'cancelCandidate';
export type FeedbackEvidence='CAPTURE_CONFIRMED'|'LOCAL_COMMITTED'|'OBSERVED';
export type FeedbackEvent=Readonly<{eventId:string;segmentId:string|null;targetId:string;stage:string;kind:FeedbackKind;outcome:FeedbackKind;attempt:number;revision:number;timestamp:number;reasonCode:string;evidenceLevel:FeedbackEvidence;expiresOnCapture?:boolean}>;
export type FeedbackHooks={emit:(event:FeedbackEvent)=>void;holdCapture:()=>Promise<void>;releaseCapture:()=>void;playWebCaptureStart?:(signal:AbortSignal)=>Promise<boolean>};
let serial=0;
export function feedbackEvent(kind:FeedbackKind,segmentId:string|null,stage:string,evidenceLevel:FeedbackEvidence='OBSERVED',revision=0,reasonCode=stage):FeedbackEvent{
 return {eventId:segmentId?segmentId+':'+stage+':'+revision:'interaction:'+ ++serial,segmentId,targetId:'local',stage,kind,outcome:kind,attempt:0,revision,timestamp:performance.now(),reasonCode,evidenceLevel};
}
