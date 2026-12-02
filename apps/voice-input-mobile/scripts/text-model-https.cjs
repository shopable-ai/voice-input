'use strict';
// Node-only reference transport for integration tests / authorized CLI clients.
// NOT imported into React Native. No redirect following, insecure TLS or retry.
const https=require('node:https');
const {TextDecoder}=require('node:util');
function createHttpsTransport({ca}={}){
 return {request({endpoint,headers,body,signal,timeoutMs,maxResponseBytes}){
  return new Promise((resolve,reject)=>{
   let req,res,done=false,timer;
   const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);if(error)reject(Error(error));else resolve(value)};
   if(signal.aborted)return finish('cancelled');
   if(Buffer.byteLength(body)>256*1024)return finish('request-limit');
   try{
    req=https.request(endpoint,{method:'POST',headers:{...headers,'Content-Length':Buffer.byteLength(body)},agent:false,signal,ca,rejectUnauthorized:true},r=>{
     res=r;const status=r.statusCode,contentType=String(r.headers['content-type']||'');
     if(status!==200){finish(null,{status,contentType,body:''});r.destroy();return}
     if(!/^application\/json(?:\s*;|$)/i.test(contentType)||r.headers['content-encoding']&&r.headers['content-encoding']!=='identity'){finish('response-type');r.destroy();return}
     if(Number(r.headers['content-length'])>maxResponseBytes){finish('response-limit');r.destroy();return}
     const chunks=[];let size=0;
     r.on('data',chunk=>{size+=chunk.length;if(size>maxResponseBytes){finish('response-limit');r.destroy()}else chunks.push(chunk)});
     r.on('aborted',()=>finish(signal.aborted?'cancelled':'network-failed'));
     r.on('error',()=>finish(signal.aborted?'cancelled':'network-failed'));
     r.on('end',()=>{try{finish(null,{status,contentType,body:new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))})}catch{finish('response-json')}});
    });
    req.on('error',e=>finish(signal.aborted?'cancelled':/CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY/.test(e.code||'')?'network-tls':'network-failed'));
    timer=setTimeout(()=>{finish('timeout');req.destroy();res?.destroy()},timeoutMs);
    req.end(body);
   }catch{finish('network-failed')}
  });
 }};
}
module.exports={createHttpsTransport};
