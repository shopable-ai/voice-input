// Future extension contract; no model invocation is enabled in R1.
export type TextSnapshot=Readonly<{raw:string;processed:string;pipelineVersion:string;appliedStages:readonly string[]}>;
export type TextStage=Readonly<{id:string;version:string;apply:(text:string,signal:AbortSignal)=>Promise<string>}>;
export const identitySnapshot=(raw:string):TextSnapshot=>Object.freeze({raw,processed:raw,pipelineVersion:'identity-v1',appliedStages:Object.freeze([])});
// R2.1 canonical adapter for formal segments. IdentitySnapshot is retained only for compatibility; the controller now confirms original ASR and uses the gated adapter.
export {makeContext,prepareReview,capturePlan,NATIVE_REFINEMENT_GATE} from './refinement/segmentStore';
export type {Plan,SegmentContext,SegmentSnapshot,Choice} from './refinement/segmentStore';
