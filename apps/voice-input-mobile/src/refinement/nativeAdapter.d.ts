import type {Service} from './engine';
import type {Deployment,TextModelRuntime} from './textModel';
export type NativeBridge={
 load():Promise<string|null>;save(binding:string,secret:string):Promise<void>;remove():Promise<void>;read(binding:string):Promise<string>;
 reserve(id:string):boolean;reserveFocusedVoice?(id:string):boolean;cancel(id:string):void;
 request(id:string,binding:string,endpoint:string,authorization:string,body:string,timeoutMs:number,maxBytes:number):Promise<{status?:number;contentType?:string;body?:string;error?:string}>;
};
export type Registration=Readonly<{descriptor:Deployment;runtime:TextModelRuntime}>;
export type NativeModelManager=Readonly<{load():Promise<Registration|null>;save(input:{service:Service;evidenceRef:string;dataPolicy:string;secret:string;attested:true}):Promise<Registration>;remove():Promise<null>;revoke():void}>;
export function createNativeModelManager(native:NativeBridge,newId:()=>string):NativeModelManager;
