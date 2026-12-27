import { getRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { File, FileMode, type FileHandle } from 'expo-file-system';
import type { Driver } from './core';
import { recognizeWav, validateWav, type AsrConfig } from './asr';
import { OfflineFinal, OfflinePreview } from './offlinePreview';
export type NativeStream=ReturnType<typeof useAudioStream>['stream'];
export interface VoiceCapture extends Driver {
 prepare(signal:AbortSignal):Promise<boolean>;
 configure(pcmAvailable:(()=>void)|null,interrupted:()=>void,offlineCaption?:(text:string)=>void):void;
 readPcmFrame(frameBytes:number,flush:boolean):Uint8Array<ArrayBuffer>|null;
 isQuiet?():boolean;
 readonly finalizedBytes:number;
 batchFrames?(uri:string):Promise<number>;
 recognizeBatch?(config:AsrConfig,uri:string,signal:AbortSignal):Promise<string>;
 cleanup():void;
}
// Adapter owns the native stream for one capture lease. No meter-as-audio,
// no fake final/stop proof. Native interruption and release must be device-tested.
export class WavDriver implements VoiceCapture {
 private uri:string|null=null;
 private pcm:FileHandle|null=null;
 private removeBufferListener:(()=>void)|null=null;
 private removeStatusListener:(()=>void)|null=null;
 private format:'pcm'|'wav'='wav';
 private pcmAvailable:(()=>void)|null=null;
 private offlineCaption?: (text:string)=>void;
 private preview:OfflinePreview|null=null;
 private offlineFinal:OfflineFinal|null=null;
 private interrupted:(()=>void)|null=null;
 private signal:AbortSignal|null=null;
 finalizedBytes=0;

 constructor(private stream:NativeStream){}

 async prepare(signal:AbortSignal){
  this.signal=signal;
  return (await getRecordingPermissionsAsync()).granted;
 }

 configure(pcmAvailable:(()=>void)|null,interrupted:()=>void,offlineCaption?:(text:string)=>void){
  this.pcmAvailable=pcmAvailable;
  this.offlineCaption=offlineCaption;
  this.interrupted=interrupted;
  this.format=pcmAvailable?'pcm':'wav';
  this.finalizedBytes=0;
 }

 async start(){
  if(this.uri||this.stream.isStreaming)throw Error('native-capture-busy');
  try{
   await this.stream.start();
   if(!this.stream.isStreaming||this.stream.sampleRate!==16000||this.stream.channels!==1)throw Error('unsupported-native-pcm');
   const result=await this.stream.startFileRecordingAsync({format:this.format,directory:'cache'});
   this.uri=result.uri;
   if(!this.uri||!this.stream.isStreaming)throw Error('native-recording-not-started');
   if(this.pcmAvailable){
    // The native recorder appends before publishing its buffer event. Reading
    // from one file cursor keeps the live prefix and the finalized tail contiguous.
    this.pcm=new File(this.uri).open(FileMode.ReadOnly);
    const subscription=this.stream.addListener('audioStreamBuffer',this.pcmAvailable);
    this.removeBufferListener=()=>subscription.remove();
   }else if(this.offlineCaption&&this.signal){
    this.pcm=new File(this.uri).open(FileMode.ReadOnly);
    this.offlineFinal=new OfflineFinal();
    const preview=this.preview=new OfflinePreview(this.pcm,this.signal,this.offlineCaption,undefined,this.offlineFinal);
    const subscription=this.stream.addListener('audioStreamBuffer',()=>preview.pump());
    this.removeBufferListener=()=>subscription.remove();
   }
   const status=this.stream.addListener('audioStreamStatus',({isStreaming})=>{
    if(!isStreaming)this.interrupted?.();
   });
   this.removeStatusListener=()=>status.remove();
   return this.uri;
  }catch(error){
   try{this.stream.stop()}catch{}
   throw error;
  }
 }

 readPcmFrame(frameBytes:number,flush:boolean){
  if(!this.pcm)throw Error('pcm-capture-not-open');
  const position=this.pcm.offset;
  const size=flush?this.finalizedBytes:this.pcm.size;
  if(position===null||size===null||position>size)throw Error('invalid-pcm-offset');
  const available=size-position;
  const count=flush?Math.min(frameBytes,available):available>=frameBytes?frameBytes:0;
  if(!count)return null;
  const bytes=this.pcm.readBytesSync(count);
  if(bytes.byteLength!==count)throw Error('pcm-read-incomplete');
  return bytes;
 }

 async stop(){
  this.preview?.close();
  this.removeStatusListener?.();
  this.removeStatusListener=null;
  if(!this.uri||!this.stream.isStreaming)throw Error('native-stop-unconfirmed');
  this.removeBufferListener?.();
  this.removeBufferListener=null;
  const uri=this.uri;
  const file=new File(uri);
  let drained=false;
  try{
   // Let the read in progress at release reach the file. Native stop then
   // stops the recorder and finalizes the file with its writer still attached.
   if(!this.signal?.aborted)drained=await this.waitForTail(file);
  }
  finally{this.stream.stop()}
  if(this.stream.isStreaming)throw Error('native-stop-unconfirmed');
  if(!drained){this.interrupted?.();return uri}
  if(!file.exists||file.size===null)throw Error('native-file-incomplete');
  this.finalizedBytes=file.size;
  return uri;
 }

 private waitForTail(file:File){
  const previous=file.size??0;
  const signal=this.signal;
  return new Promise<boolean>(resolve=>{
   const finish=(drained:boolean)=>{
    clearTimeout(timer);subscription.remove();signal?.removeEventListener('abort',abort);resolve(drained);
   };
   const abort=()=>finish(false);
   const subscription=this.stream.addListener('audioStreamBuffer',()=>{
    if((file.size??0)>previous)finish(true);
   });
   const timer=setTimeout(abort,350);
   signal?.addEventListener('abort',abort,{once:true});
  });
 }
 listen(_fn:(v:{currentPosition:number;currentMetering?:number})=>void){}
 unlisten(){}
 async batchFrames(uri:string){return this.finalizedBytes<684?0:validateWav(await new File(uri).bytes())}
 async recognizeBatch(config:AsrConfig,uri:string,signal:AbortSignal){
  // OfflineWorker accepts one decode at a time. Drain only the in-flight
  // window after stopping the mic, inside the controller's final deadline.
  const preview=this.preview;
  if(preview)await preview.close();
  if(signal.aborted)throw Error('cancelled');
  const final=this.offlineFinal;
  if(!final)throw Error('offline-model-unavailable');
  return recognizeWav(config,uri,signal,(pcm,abort)=>final.finish(pcm,abort,preview?.hadLiveCaption===true));
 }
 // Only after lease stop was verified or its failure is quarantined.
 cleanup(){
  this.preview?.close();
  this.preview=null;
  this.offlineFinal?.clear();
  this.offlineFinal=null;
  this.offlineCaption=undefined;
  this.removeStatusListener?.();
  this.removeStatusListener=null;
  this.removeBufferListener?.();
  this.removeBufferListener=null;
  try{this.pcm?.close()}catch{}
  this.pcm=null;
  this.signal=null;
  if(this.stream.isStreaming)return;
  if(this.uri){try{const f=new File(this.uri);if(f.exists)f.delete()}catch{}}
  this.uri=null;
 }
}
