import { getRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { File } from 'expo-file-system';
import type { Driver } from './core';
export type NativeStream=ReturnType<typeof useAudioStream>['stream'];
// Adapter owns the native stream for one capture lease. No meter-as-audio,
// no fake final/stop proof. Native interruption and release must be device-tested.
export class WavDriver implements Driver {
 private uri:string|null=null;
 constructor(private stream:NativeStream){}
 async start(){
  if(this.uri||this.stream.isStreaming)throw Error('native-capture-busy');
  const p=await getRecordingPermissionsAsync();
  if(!p.granted)throw Error('microphone-permission-required');
  try{
   await this.stream.start();
   if(!this.stream.isStreaming||this.stream.sampleRate!==16000||this.stream.channels!==1)throw Error('unsupported-native-pcm');
   const result=await this.stream.startFileRecordingAsync({format:'wav',directory:'cache'});
   this.uri=result.uri;
   if(!this.uri||!this.stream.isStreaming)throw Error('native-recording-not-started');
   return this.uri;
  }catch(error){
   try{this.stream.stop()}catch{}
   throw error;
  }
 }
 async stop(){
  if(!this.uri||!this.stream.isStreaming)throw Error('native-stop-unconfirmed');
  const uri=this.uri;
  let result:Awaited<ReturnType<NativeStream['stopFileRecordingAsync']>>;
  try{result=await this.stream.stopFileRecordingAsync()}
  finally{this.stream.stop()}
  if(this.stream.isStreaming||result.uri!==uri||result.sampleRate!==16000||result.channels!==1||result.encoding!=='int16'||result.size<100)throw Error('native-stop-unconfirmed');
  const file=new File(uri);
  if(!file.exists||file.size!==result.size)throw Error('native-file-incomplete');
  return uri;
 }
 listen(_fn:(v:{currentPosition:number;currentMetering?:number})=>void){}
 unlisten(){}
 // Only after lease stop was verified or its failure is quarantined.
 cleanup(){
  if(this.stream.isStreaming)return;
  if(this.uri){try{const f=new File(this.uri);if(f.exists)f.delete()}catch{}}
  this.uri=null;
 }
}
