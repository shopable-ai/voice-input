import { fetch } from 'expo/fetch';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { transcribeOffline } from './offlineMandarin';
import { mandarinText } from './offlinePolicy';
import { asrRoute, xfyunDirectRevision } from './asrRoute';
const recoveryTestEndpoint=__DEV__&&Platform.OS==='android'&&process.env.EXPO_PUBLIC_R25A_TEST_PORT==='28767'
 ?'ws://127.0.0.1:28767/':null;
export const allowLocalAsr = __DEV__ && (
 (Platform.OS==='android' && process.env.EXPO_PUBLIC_VOICE_INPUT_USB_ASR==='1') ||
 (Platform.OS==='web' && typeof location!=='undefined' && location.protocol==='http:' &&
  (location.hostname==='localhost'||location.hostname==='127.0.0.1'))
);
export const localAsrDebugEndpoint=recoveryTestEndpoint??(allowLocalAsr?'ws://127.0.0.1:18767':null);
export function resolveAsrRoute(value:string) {
 if(Platform.OS==='android'&&xfyunDirectRevision(value))return {kind:'stream' as const,endpoint:value};
 if(recoveryTestEndpoint&&value.trim().replace(/[/]$/,'')===recoveryTestEndpoint.slice(0,-1)){
  return {kind:'stream' as const,endpoint:recoveryTestEndpoint};
 }
 return asrRoute(value,allowLocalAsr);
}
export const validateEndpoint = (value:string) => resolveAsrRoute(value).endpoint;
export type AsrConfig={offlineMandarin?:boolean;endpoint:string;lang:'zh'|'en';authorized:boolean};
export async function recognizeWav(config:AsrConfig,uri:string,signal:AbortSignal,decode?:typeof transcribeOffline):Promise<string>{
 const audio=new File(uri);
 if(!audio.exists||audio.size<100||audio.size>4_000_000)throw Error('invalid-audio-file');
 return recognizeAudio(config,audio,signal,decode);
}
export async function recognizeAudio(config:AsrConfig,audio:Blob,signal:AbortSignal,decode=transcribeOffline):Promise<string>{
 if(config.offlineMandarin){
  if(config.endpoint||config.authorized||config.lang!=='zh'||signal.aborted)throw Error('invalid-offline-config');
  const bytes=new Uint8Array(await audio.arrayBuffer());
  validateWav(bytes);
  const view=new DataView(bytes.buffer);
  for(let pos=12;pos+8<=bytes.length;){
   const size=view.getUint32(pos+4,true);
   if(view.getUint32(pos)===0x64617461){
    const pcm=bytes.slice(pos+8,pos+8+size);
    return mandarinText(await decode(pcm,signal));
   }
   pos+=8+size+size%2;
  }
  throw Error('missing-pcm');
 }
 if(!config.authorized)throw Error('asr-not-authorized');
 const {kind,endpoint}=asrRoute(config.endpoint);
 if(kind!=='http')throw Error('requires-authorized-https-recognize');
 const body=new FormData();
 body.append('lang',config.lang);
 if(Platform.OS==='web')body.append('audio',audio,'voice.wav');else body.append('audio',audio);
 // Native fetch must respect redirect:error; verify this on real devices before release.
 const response=await fetch(endpoint,{method:'POST',body,signal,redirect:'error'});
 if(!response.ok||response.redirected||response.url!==endpoint)throw Error('asr-http-failed');
 const result=await response.text();
 if(result.length>200000)throw Error('asr-response-too-large');
 const data=JSON.parse(result);
 if(!data||data.error!=null||data.is_final!==true||data.lang!==config.lang||typeof data.text!=='string'||data.text.length>100000)throw Error('asr-contract-mismatch');
 return data.text;
}
export function validateWav(bytes:Uint8Array):number{
 // Count PCM sample frames in the finalized RIFF/WAVE, not meter callbacks.
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const ascii=(p:number,n:number)=>String.fromCharCode(...bytes.subarray(p,p+n));
 if(bytes.length<100||ascii(0,4)!=='RIFF'||ascii(8,4)!=='WAVE'||d.getUint32(4,true)+8!==bytes.length)throw Error('invalid-wave-header');
 let validFormat=false,frames=0;
 for(let p=12;p+8<=bytes.length;){
  const tag=ascii(p,4),n=d.getUint32(p+4,true),start=p+8,end=start+n;
  if(end>bytes.length)throw Error('truncated-wave');
  if(tag==='fmt '){
   if(n<16||d.getUint16(start,true)!==1||d.getUint16(start+2,true)!==1||d.getUint32(start+4,true)!==16000||d.getUint16(start+12,true)!==2||d.getUint16(start+14,true)!==16)throw Error('unsupported-pcm');
   validFormat=true;
  }else if(tag==='data'){
   if(frames||!n||n%2)throw Error('invalid-pcm-data');frames=n/2;
  }
  p=end+(n%2);
 }
 if(!validFormat||frames<320||frames>16000*65)throw Error('incomplete-pcm');
 return frames;
}
