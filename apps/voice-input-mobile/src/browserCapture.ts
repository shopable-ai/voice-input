import { recognizeAudio, type AsrConfig } from './asr';
import { BrowserPcmActivity } from './browserPcmActivity';
import type { VoiceCapture } from './capture';

const MAX_BYTES = 16000 * 2 * 65;
const CAPTURE = 'browser-pcm';
// Only ask for microphone input. Browser DSP is optional, even when requested.
const constraints = {audio: {
 channelCount:{ideal:1}, echoCancellation:{ideal:true}, noiseSuppression:{ideal:true},
 // Prefer cancellation of local system playback as well as remote call audio.
 // An unsupported advanced constraint set is ignored, preserving the basic request.
 advanced:[{echoCancellation:'all'}],
}, video:false};

// The OS may expose a virtual mix as an input. Keep the last actual label in this
// page only, so the user can check it without another recording or device scan.
let lastInput:{name:string; echo:boolean}|null=null;
export const lastMicrophoneInput=()=>lastInput;
function checkMicrophone(stream:MediaStream){
 const tracks=stream.getAudioTracks();
 if(tracks.length!==1||tracks[0].readyState!=='live')throw Error('browser-mic-not-live');
 const track=tracks[0], echo=track.getSettings?.().echoCancellation;
 lastInput={name:track.label?.trim() || '',echo:echo===true||echo==='all'};
}

function waitForSpeakerTail(context:AudioContext,signal:AbortSignal){
 if(signal.aborted)return;
 // Media can still be leaving the system buffer or ringing in the room after ended.
 const quietMs=Math.max(100,((context.baseLatency||0)+(context.outputLatency||0))*1000+40);
 return new Promise<void>(resolve=>{
  const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve()};
  const timer=setTimeout(done,quietMs);
  signal.addEventListener('abort',done,{once:true});
 });
}

export function browserCaptureAvailable() {
 return typeof window !== 'undefined' && window.isSecureContext &&
  typeof AudioContext !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
}

export async function requestBrowserMicrophone() {
 if (!browserCaptureAvailable()) return false;
 const stream = await navigator.mediaDevices.getUserMedia(constraints);
 try{checkMicrophone(stream)}finally{stream.getTracks().forEach(track => track.stop())}
 return true;
}

export class BrowserPcmCapture implements VoiceCapture {
 private context:AudioContext|null=null;
 private media:MediaStream|null=null;
 private node:AudioWorkletNode|null=null;
 private source:MediaStreamAudioSourceNode|null=null;
 private abortSignal:AbortSignal|null=null;
 private pcm=new Uint8Array(MAX_BYTES);
 private activity=new BrowserPcmActivity();
 private readOffset=0;
 private written=0;
 private bytes=0;
 private available:(()=>void)|null=null;
 private interrupted:(()=>void)|null=null;
 private drain:((success:boolean)=>void)|null=null;

 constructor(private playStart?:(signal:AbortSignal)=>Promise<boolean>){}

 get finalizedBytes(){return this.bytes}

 isQuiet(){return this.activity.isQuiet}

 async prepare(signal:AbortSignal){
  if (!browserCaptureAvailable()||signal.aborted) return false;
  const context=new AudioContext();
  this.context=context;
  this.abortSignal=signal;
  const media=navigator.mediaDevices.getUserMedia(constraints).then(stream=>{
   if(signal.aborted||this.context!==context){
    stream.getTracks().forEach(track=>track.stop());
    return null;
   }
   this.media=stream;
   checkMicrophone(stream);
   return stream;
  });
  let aborted!:()=>void;
  const cancelled=new Promise<false>(resolve=>{aborted=()=>resolve(false)});
  signal.addEventListener('abort',aborted,{once:true});
  try{
   const moduleUrl=new URL('voice-input-pcm-worklet.js',document.baseURI);
   const initialized=Promise.all([media,context.resume(),context.audioWorklet.addModule(moduleUrl.href)]).then(([stream])=>Boolean(stream));
   const ready=await Promise.race([initialized,cancelled]);
   if(!ready)this.cleanup();
   return ready;
  }catch(error){
   this.cleanup();
   if(error instanceof DOMException&&['NotAllowedError','SecurityError'].includes(error.name))return false;
   throw error;
  }finally{signal.removeEventListener('abort',aborted)}
 }

 configure(available:(()=>void)|null,interrupted:()=>void){
  this.bytes=this.readOffset=this.written=0;
  this.activity=new BrowserPcmActivity();
  this.available=available;
  this.interrupted=interrupted;
 }

 async start(){
  const context=this.context,media=this.media,signal=this.abortSignal;
  if(!context||!media||!signal)throw Error('browser-mic-not-prepared');
  const track=media.getAudioTracks()[0];
  if(!track||track.readyState!=='live')throw Error('browser-mic-not-live');
  const source=context.createMediaStreamSource(media);
  this.source=source;
  const node=new AudioWorkletNode(context,'voice-input-pcm',{channelCount:1,channelCountMode:'explicit'});
  this.node=node;
  node.port.onmessage=({data})=>{
   if(this.node!==node)return;
   if(data==='stopped'){this.drain?.(true);return}
   if(!(data instanceof ArrayBuffer)||data.byteLength%2||this.written+data.byteLength>this.pcm.length){
    this.interrupted?.();return;
   }
   this.pcm.set(new Uint8Array(data),this.written);
   this.written+=data.byteLength;
   this.activity.observe(data);
   this.available?.();
  };
  track.onended=()=>this.interrupted?.();
  node.onprocessorerror=()=>this.interrupted?.();
  // The microphone and worklet are ready. Keep them disconnected from each
  // other until the cue ends so neither streaming nor batch ASR receives it.
  if(await this.playStart?.(signal).catch(()=>false))await waitForSpeakerTail(context,signal);
  if(track.readyState!=='live')this.interrupted?.();
  if(signal.aborted)return CAPTURE;
  source.connect(node);
  node.connect(context.destination);
  if(__DEV__)console.info('[voice-mic]',JSON.stringify({trackHz:track.getSettings().sampleRate??null,contextHz:context.sampleRate,pcmHz:16000}));
  return CAPTURE;
 }

 readPcmFrame(frameBytes:number,flush:boolean){
  const available=this.written-this.readOffset;
  if(!available||(!flush&&available<frameBytes))return null;
  const end=this.readOffset+Math.min(available,frameBytes);
  const frame=this.pcm.subarray(this.readOffset,end);
  this.readOffset=end;
  return frame;
 }

 async stop(){
  const node=this.node;
  if(!node)throw Error('browser-mic-not-started');
  const flushed=!this.abortSignal?.aborted&&await new Promise<boolean>(resolve=>{
   const timer=setTimeout(()=>this.drain?.(false),500);
   this.drain=success=>{clearTimeout(timer);this.drain=null;resolve(success)};
   try{node.port.postMessage('stop')}catch{this.drain(false)}
  });
  this.bytes=flushed?this.written:0;
  if(!flushed&&!this.abortSignal?.aborted)this.interrupted?.();
  this.releaseGraph();
  return CAPTURE;
 }

 async batchFrames(){return this.bytes/2}

 recognizeBatch(config:AsrConfig,_uri:string,signal:AbortSignal){
  const header=new ArrayBuffer(44),view=new DataView(header);
  view.setUint32(0,0x52494646); // RIFF
  view.setUint32(4,36+this.bytes,true);
  view.setUint32(8,0x57415645); // WAVE
  view.setUint32(12,0x666d7420); // fmt
  view.setUint32(16,16,true);
  view.setUint16(20,1,true);
  view.setUint16(22,1,true);
  view.setUint32(24,16000,true);
  view.setUint32(28,32000,true);
  view.setUint16(32,2,true);
  view.setUint16(34,16,true);
  view.setUint32(36,0x64617461); // data
  view.setUint32(40,this.bytes,true);
  const audio=new Blob([header,this.pcm.subarray(0,this.bytes)],{type:'audio/wav'});
  return recognizeAudio(config,audio,signal);
 }

 listen(){}
 unlisten(){}

 private releaseGraph(){
  this.drain?.(false);
  this.available=null;
  this.interrupted=null;
  this.media?.getTracks().forEach(track=>{track.onended=null;track.stop()});
  this.media=null;
  this.source?.disconnect();
  this.source=null;
  if(this.node){this.node.onprocessorerror=null;this.node.port.onmessage=null;this.node.port.close();this.node.disconnect()}
  this.node=null;
  if(this.context)void this.context.close().catch(()=>{});
  this.context=null;
  this.abortSignal=null;
 }

 cleanup(){this.releaseGraph();this.pcm.fill(0,0,this.written);this.written=0}
}
