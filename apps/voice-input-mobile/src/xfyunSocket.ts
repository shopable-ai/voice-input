// Only stable, local categories cross into UI state and the recovery journal.
// A rejected handshake cannot establish which account or IP policy failed.
export const xfyunFailureMessages={
 'xfyun-direct-not-ready':'讯飞直连未就绪，请在语音服务中核对凭据和授权',
 'xfyun-auth':'讯飞鉴权失败，请核对凭据和手机时间',
 'xfyun-access':'讯飞拒绝连接，请检查手机时间和 IP 白名单',
 'xfyun-permission':'请检查讯飞听写 V2.0 的权限、有效期和总额度',
 'xfyun-quota':'请检查讯飞听写的剩余额度和每日上限',
 'xfyun-rate':'请检查讯飞请求频率，稍后重试',
 'xfyun-service':'讯飞未完成识别，请检查服务权限和额度',
};
export type XfyunFailure=keyof typeof xfyunFailureMessages;
export function isXfyunFailure(reason:string):reason is XfyunFailure {
 return Object.prototype.hasOwnProperty.call(xfyunFailureMessages,reason);
}
export function xfyunFailureMessage(error:unknown){
 return error instanceof Error&&isXfyunFailure(error.message)?xfyunFailureMessages[error.message]:undefined;
}
function failureReason(opened:boolean,code?:number):XfyunFailure|undefined {
 if(!Number.isInteger(code))return;
 if(!opened){
  if(code===401)return 'xfyun-auth';
  if(code===403)return 'xfyun-access';
  if(code===429)return 'xfyun-rate';
  return;
 }
 // Vendor header codes apply only after the WebSocket upgrade.
 if(code===11200)return 'xfyun-permission';
 if(code===11201)return 'xfyun-quota';
 if(code===11202)return 'xfyun-rate';
 return 'xfyun-service';
}

export type XfyunSocket = {
 directIat: true;
 readonly readyState: number;
 readonly failure?:XfyunFailure;
 onopen: (()=>void)|null;
 onmessage: ((event:{data:string})=>void)|null;
 onerror: ((reason?:XfyunFailure)=>void)|null;
 onclose: ((event:{code:number})=>void)|null;
 send(text:string):void;
 close():void;
};
export type PreparedAsrSocket = WebSocket | XfyunSocket;

type SocketEvent = {id:string;type:'open'|'message'|'error'|'close';data?:string;code?:number};
export type XfyunBridge = {
 status():Promise<string|null>;
 save(appId:string, apiKey:string, apiSecret:string):Promise<string>;
 remove():Promise<void>;
 open(id:string, revision:string):boolean;
 send(id:string, text:string):boolean;
 close(id:string):void;
 addListener(event:'socket', listener:(event:SocketEvent)=>void):{remove():void};
};

export function nativeXfyunSocket(native:XfyunBridge, id:string, revision:string):XfyunSocket {
 let state=0;
 // Preflight may have detached its handlers before the recorder takes over.
 let failure:XfyunFailure|undefined;
 let subscription:{remove():void}|undefined;
 const socket:XfyunSocket={
  directIat:true,
  get readyState(){return state},
  get failure(){return failure},
  onopen:null,onmessage:null,onerror:null,onclose:null,
  send(text){if(state!==1||!native.send(id,text))throw Error('stream-send-failed')},
  close(){
   if(state===3)return;
   state=3;
   subscription?.remove();
   try{native.close(id)}catch{}
  },
 };
 subscription=native.addListener('socket',event=>{
  if(event.id!==id||state===3)return;
  if(event.type==='open'&&state===0){state=1;socket.onopen?.()}
  else if(event.type==='message'&&state===1&&typeof event.data==='string')socket.onmessage?.({data:event.data});
  else if(event.type==='error'||event.type==='close'){
   if(event.type==='error')failure=failureReason(state===1,event.code);
   socket.close();
   if(event.type==='error')socket.onerror?.(failure);
   else socket.onclose?.({code:event.code??1006});
  }
 });
 try{if(!native.open(id,revision))throw Error()}
 catch{socket.close();throw Error('xfyun-direct-not-ready')}
 return socket;
}
