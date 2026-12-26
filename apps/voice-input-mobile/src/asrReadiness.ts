import { checkLanIat, probeBatchAsr } from './asrDiscovery';
import { lanIat, xfyunDirectRevision, type AsrRoute } from './asrRoute';

import { openXfyunDirect } from './onlineAsr';
import type { PreparedAsrSocket } from './xfyunSocket';

export const ASR_CHECK_LIMIT_MS = 3000;

function openVoiceStream(endpoint: string, signal: AbortSignal, android: boolean): Promise<WebSocket> {
 return new Promise((resolve, reject) => {
  if (signal.aborted) { reject(Error('asr-check-aborted')); return; }
  const socket = new WebSocket(endpoint);
  function clear() {
   signal.removeEventListener('abort', fail);
   socket.onopen = socket.onerror = socket.onclose = null;
  }
  function fail() {
   clear();
   const close = () => { try { socket.close(); } catch {} };
   // Android registers the native socket after the upgrade.
   if (android && socket.readyState === WebSocket.CONNECTING) socket.onopen = close;
   else close();
   reject(Error('asr-unreachable'));
  }
  signal.addEventListener('abort', fail, { once:true });
  socket.onerror = socket.onclose = fail;
  socket.onopen = () => { clear(); resolve(socket); };
 });
}

export async function prepareVoiceAsr(route: AsrRoute, signal: AbortSignal, platform: string): Promise<PreparedAsrSocket | undefined> {
 const revision=xfyunDirectRevision(route.endpoint);
 if(revision){
  if(platform!=='android'||signal.aborted)throw Error('xfyun-direct-not-ready');
  const socket=openXfyunDirect(revision);
  return new Promise((resolve,reject)=>{
   const clear=()=>{
    signal.removeEventListener('abort',fail);
    socket.onopen=socket.onclose=socket.onerror=null;
   };
   const rejectConnection=(reason='asr-unreachable')=>{clear();socket.close();reject(Error(reason))};
   const fail=()=>rejectConnection();
   signal.addEventListener('abort',fail,{once:true});
   socket.onclose=fail;
   socket.onerror=rejectConnection;
   socket.onopen=()=>{clear();resolve(socket)};
  });
 }
 if (lanIat && route.endpoint === lanIat.endpoint && await checkLanIat(signal) === 'disabled') throw Error('asr-disabled');
 if (route.kind === 'stream') return openVoiceStream(route.endpoint, signal, platform === 'android');
 if (!await probeBatchAsr(route.endpoint, signal, platform === 'web')) throw Error('asr-unreachable');
}
