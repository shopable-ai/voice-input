import type {Service,Profile,Grant,ProviderRequest,TrialIdentity,TextModelPurpose} from './engine';
export const CONTRACT:'chat-completions-json-edits-v1';
export type Deployment=Readonly<{id:string;revision:string;credentialRevision:string;evidenceRef:string;dataPolicy:string;service:Service}>;
export type Diagnostics=Readonly<{phase:'authorized'|'requesting'|'response-received'|'failed';code:string|null;attempts:number}>;
export type SecureVault={read(binding:{deploymentId:string;deploymentRevision:string;credentialRevision:string;service:Service},signal:AbortSignal):Promise<string>};
export type StrictTransport={request(input:{endpoint:string;purpose:TextModelPurpose;headers:Record<string,string>;body:string;signal:AbortSignal;timeoutMs:number;maxResponseBytes:number}):Promise<{status:number;contentType:string;body:string}>};
export type TrialTicket=Readonly<{options:Readonly<{service:Service;grant:Grant;provider:(request:ProviderRequest,signal:AbortSignal)=>Promise<unknown>}>;diagnostics:()=>Diagnostics;cancel:()=>void}>;
export type TextModelRuntime=Readonly<{describe:(service:Service)=>Deployment;authorize:(input:{service:Service;profile:Profile;identity:TrialIdentity;rawText:string;approved:true;purpose:TextModelPurpose;independent?:boolean})=>TrialTicket;revoke:()=>void}>;
export function createTextModelRuntime(options:{deployments:readonly Deployment[]}&(
 {transport:StrictTransport;credentials?:SecureVault;managedBearerTransport?:never}|
 {managedBearerTransport:StrictTransport;transport?:never;credentials?:never})):TextModelRuntime;
