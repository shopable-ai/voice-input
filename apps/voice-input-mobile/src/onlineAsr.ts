import { randomUUID } from 'expo-crypto';
import { xfyunDirectRevision } from './asrRoute';
import { streamAsr } from './streamingAsr';
import { xfyunNative } from './xfyunNative';
import { nativeXfyunSocket, type PreparedAsrSocket } from './xfyunSocket';
import { streamXfyunIat } from './xfyunStream';

export function openXfyunDirect(revision:string){
 if(!xfyunNative)throw Error('xfyun-direct-not-ready');
 return nativeXfyunSocket(xfyunNative,randomUUID(),revision);
}

type Args=Parameters<typeof streamAsr>;
export function streamVoiceAsr(endpoint:Args[0], id:Args[1], read:Args[2], preview:Args[3], failed:Args[4],
 deferClose?:Args[5], onStop?:Args[6], onOpen?:Args[7], prepared?:PreparedAsrSocket, iatGateway?:Args[9]):ReturnType<typeof streamAsr>{
 const revision=xfyunDirectRevision(endpoint);
 if(revision){
  if(prepared&&!('directIat' in prepared))throw Error('stream-init-failed');
  return streamXfyunIat(prepared??openXfyunDirect(revision),read,preview,failed,onStop,onOpen);
 }
 if(prepared&&'directIat' in prepared)throw Error('stream-init-failed');
 return streamAsr(endpoint,id,read,preview,failed,deferClose,onStop,onOpen,prepared,iatGateway);
}
