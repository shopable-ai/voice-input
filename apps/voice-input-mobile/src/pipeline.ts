// Future extension contract; no model invocation is enabled in R1.
export type TextSnapshot=Readonly<{raw:string;processed:string;pipelineVersion:string;appliedStages:readonly string[]}>;
export type TextStage=Readonly<{id:string;version:string;apply:(text:string,signal:AbortSignal)=>Promise<string>}>;
export const identitySnapshot=(raw:string):TextSnapshot=>Object.freeze({raw,processed:raw,pipelineVersion:'identity-v1',appliedStages:Object.freeze([])});
/*
 Future stage execution must retain raw, validate bounded nonempty output and
 protected terms, record stage version, and freeze the final payload before
 delivery. It must never reprocess a queued delivery. Do not enable AI until
 storage has a separate raw/processed snapshot contract and review UI.
*/
