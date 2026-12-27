import type {StreamFinal} from './streamingAsr';
import type {XfyunSocket} from './xfyunSocket';

const FRAME_BYTES=1280; // 40 ms of 16 kHz mono PCM16.
const CONNECT_TIMEOUT_MS=5000;
export const XFYUN_PCM_LIMIT=16000*2*60;
const TEXT_LIMIT=100000;
const REPLY_LIMIT=512000;
const FIELD=/^[A-Za-z0-9_.~+/=-]{1,256}$/;
export const xfyunCredentialField=(value:string)=>FIELD.test(value);

function object(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error();
 return value as Record<string,unknown>;
}
function integer(value:unknown,min:number,max:number):number{
 if(typeof value!=='number'||!Number.isInteger(value)||value<min||value>max)throw Error();
 return value;
}

const BASE64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(bytes:Uint8Array){
 let encoded='';
 for(let i=0;i<bytes.length;i+=3){
  const a=bytes[i],b=bytes[i+1]??0,c=bytes[i+2]??0;
  encoded+=BASE64[a>>2]+BASE64[(a&3)<<4|b>>4]+(i+1<bytes.length?BASE64[(b&15)<<2|c>>6]:'=')+
   (i+2<bytes.length?BASE64[c&63]:'=');
 }
 return encoded;
}
function decode(payload:string){
 if(payload.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(payload))throw Error();
 const size=payload.length/4*3-(payload.endsWith('==')?2:payload.endsWith('=')?1:0);
 const bytes=new Uint8Array(size);
 for(let i=0,j=0;i<payload.length;i+=4){
  const a=BASE64.indexOf(payload[i]),b=BASE64.indexOf(payload[i+1]),
   c=BASE64.indexOf(payload[i+2]),d=BASE64.indexOf(payload[i+3]);
  bytes[j++]=a<<2|b>>4;
  if(j<size)bytes[j++]=b<<4|c>>2;
  if(j<size)bytes[j++]=c<<6|d;
 }
 if(base64(bytes)!==payload)throw Error();
 return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}

class Transcript {
 private parts=new Map<number,string>();
 private seen=new Set<number>();
 private latest:{sequence:number;text:string;range:[number,number]|null}|undefined;
 private sid:string|undefined;
 accept(raw:string){
  if(raw.length>REPLY_LIMIT)throw Error();
  const event=object(JSON.parse(raw)),header=object(event.header);
  if(header.code!==0)throw Error();
  const status=integer(header.status,0,2);
  if(header.sid!==undefined){
   if(typeof header.sid!=='string'||!header.sid||this.sid!==undefined&&header.sid!==this.sid)throw Error();
   this.sid=header.sid;
  }
  const envelope=event.payload==null?null:object(event.payload).result;
  if(envelope!=null){
   const result=object(envelope);
   if(result.text!==undefined&&typeof result.text!=='string')throw Error();
   if(typeof result.text==='string'&&result.text){
    const words=object(JSON.parse(decode(result.text)));
    if(words.ret!==undefined&&words.ret!==0)throw Error();
    const sequence=integer(words.sn??result.seq,0,999999),mode=words.pgs??result.pgs??'apd';
    const latest=this.latest;
    // A stale result must not contribute either text or its terminal status.
    if(latest&&sequence<latest.sequence)return null;
    if(mode!=='apd'&&mode!=='rpl')throw Error();
    if(!Array.isArray(words.ws))throw Error();
    const text=words.ws.map(token=>{
     const choices=object(token).cw;
     if(!Array.isArray(choices))throw Error();
     const best=object(choices[0]).w;
     if(typeof best!=='string')throw Error();
     return best;
    }).join('');
    let range:[number,number]|null=null;
    if(mode==='rpl'){
     const rg=words.rg??result.rg;
     if(!Array.isArray(rg)||rg.length!==2)throw Error();
     const start=integer(rg[0],0,sequence-1),end=integer(rg[1],start,sequence-1);
     range=[start,end];
    }
    if(latest?.sequence===sequence){
     if(text!==latest.text||range?.[0]!==latest.range?.[0]||range?.[1]!==latest.range?.[1])throw Error();
    }else{
     if(range){
      const [start,end]=range;
      // A previous replacement can remove parts without erasing their history.
      if(end-start+1>this.seen.size)throw Error();
      for(let key=start;key<=end;key++)if(!this.seen.has(key))throw Error();
      const replaced=[...this.parts.keys()].filter(key=>key>=start&&key<=end);
      if(!replaced.length)throw Error();
      for(const key of replaced)this.parts.delete(key);
     }
     this.parts.set(sequence,text);
     this.seen.add(sequence);
     this.latest={sequence,text,range};
    }
   }else if(result.seq!==undefined&&integer(result.seq,0,999999)<(this.latest?.sequence??-1))return null;
  }
  if(this.parts.size>4096)throw Error();
  const text=[...this.parts.values()].join('');
  if(text.length>TEXT_LIMIT)throw Error();
  return {text,final:status===2};
 }
}

function frame(pcm:Uint8Array,seq:number,status:number){
 return JSON.stringify({header:{status},payload:{audio:{encoding:'raw',sample_rate:16000,channels:1,bit_depth:16,seq,status,
  audio:base64(pcm)}},...(status===0?{parameter:{iat:{domain:'spark_asr_v2',language:'zh_cn',accent:'mandarin',
    bos:60000,eos:60000,dwa:'wpgs',result:{encoding:'utf8',compress:'raw',format:'json'}}}}:{})});
}

export function streamXfyunIat(socket:XfyunSocket,
 readPcm:(frameBytes:number,flush:boolean)=>Uint8Array|null,
 preview:(snapshot:{text:string;revision:number})=>void,failed:(error:Error)=>void,
 onStopSent?:(samples:number)=>void,onOpen?:()=>void){
 const transcript=new Transcript();
 let live=true,opened=false,stopped=false,sent=0,seq=0,revision=0,text='';
 let total:number|null=null,slot=0,earliest=0;
 let paceTimer:ReturnType<typeof setTimeout>|undefined;
 let resolve!:(final:StreamFinal)=>void,reject!:(error:Error)=>void;
 const result=new Promise<StreamFinal>((yes,no)=>{resolve=yes;reject=no});
 void result.catch(()=>{});
 const connectDeadline=performance.now()+CONNECT_TIMEOUT_MS;
 const connectTimer=setTimeout(()=>fail('stream-connect-timeout'),CONNECT_TIMEOUT_MS);
 function close(){
  live=false;
  clearTimeout(connectTimer);clearTimeout(paceTimer);
  socket.onopen=socket.onmessage=socket.onerror=socket.onclose=null;
  socket.close();
 }
 function fail(reason:string){
  if(!live)return;
  close();
  const error=Error(reason);
  reject(error);failed(error);
 }
 function pump(){
  if(!live||!opened||stopped||paceTimer!==undefined)return;
  try{
   if(total===sent){
    if(!seq)throw Error();
    socket.send(frame(new Uint8Array(),++seq,2));
    stopped=true;
    try{onStopSent?.(sent/2)}catch{}
    return;
   }
   const now=performance.now(),due=Math.max(slot,earliest);
   if(due>now){
    paceTimer=setTimeout(()=>{paceTimer=undefined;pump()},Math.ceil(due-now));
    return;
   }
   const pcm=readPcm(FRAME_BYTES,total!==null);
   if(!pcm){if(total!==null)throw Error();return}
   if(!pcm.byteLength||pcm.byteLength%2||pcm.byteLength>FRAME_BYTES||sent+pcm.byteLength>(total??XFYUN_PCM_LIMIT))throw Error();
   ++seq;
   socket.send(frame(pcm,seq,seq===1?0:1));
   sent+=pcm.byteLength;
   if(total===sent){pump();return}
   // Keep near real-time pacing for microphone bursts and explicit retries.
   // A long idle rebases the schedule and never triggers a burst of frames.
   slot=now-slot>40?now+40:slot+40;
   earliest=now+36;
   pump();
  }catch{fail('stream-send-failed')}
 }
 function connected(){
  if(!live||opened)return;
  if(socket.readyState!==1){fail(socket.failure??'stream-closed-before-final');return}
  // A delayed native open can run before an already-due JS timer.
  if(performance.now()>=connectDeadline){fail('stream-connect-timeout');return}
  clearTimeout(connectTimer);opened=true;
  try{onOpen?.()}catch{}
  pump();
 }
 socket.onopen=connected;
 socket.onerror=reason=>fail(reason??'stream-transport-failed');
 socket.onclose=()=>fail('stream-closed-before-final');
 socket.onmessage=event=>{
  if(!live)return;
  try{
   const snapshot=transcript.accept(event.data);
   if(!snapshot)return;
   if(snapshot.final){
    if(!stopped||total!==sent)throw Error();
    close();resolve({text:snapshot.text,revision:++revision,framesSent:sent/2});return;
   }
   if(snapshot.text!==text){text=snapshot.text;preview({text,revision:++revision})}
  }catch{fail('stream-contract-mismatch')}
 };
 if(socket.readyState!==0)queueMicrotask(connected);
 return {result,pump,end(bytes:number){
  if(!live||total!==null)return;
  if(!Number.isInteger(bytes)||bytes%2||bytes<sent||bytes>XFYUN_PCM_LIMIT){fail('stream-send-failed');return}
  total=bytes;pump();
 },cancel(){fail('stream-cancelled')}};
}
