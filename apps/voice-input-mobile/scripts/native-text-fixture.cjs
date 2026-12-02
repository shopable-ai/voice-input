'use strict';
// Owned, controlled HTTPS server for device acceptance only. Not an AI model.
// Usage: node scripts/native-text-fixture.cjs <cert.pem> <key.pem> <bind-IP> <port> [owned-redirect-origin]
// Install an appropriate platform-trusted TEST CA/cert separately; never bypass TLS.
const https=require('node:https');
const {readFileSync}=require('node:fs');
const [cert,key,host,portText,redirectOrigin]=process.argv.slice(2);
const port=Number(portText);
if(!cert||!key||!host||!Number.isInteger(port)||port<1||port>65535)throw Error('explicit TLS fixture arguments required');
let target='/redirect-target';
if(redirectOrigin){
 const u=new URL(redirectOrigin);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('owned HTTPS redirect origin required');
 target=u.origin+'/redirect-target';
}
const counts={requests:0,redirectTargets:0,byMode:{}};
const token='voice-text-native-test-only';
const reply=(res,status,body='',headers={})=>{if(!res.destroyed){res.writeHead(status,{'Content-Type':'application/json',...headers});res.end(body)}};
const server=https.createServer({cert:readFileSync(cert),key:readFileSync(key)},(req,res)=>{
 if(req.url==='/redirect-target'){counts.redirectTargets++;reply(res,204);return}
 if(req.method!=='POST'||!['/chat/completions','/v1/chat/completions'].includes(req.url)){reply(res,404);return}
 counts.requests++;
 let size=0;const chunks=[];
 req.on('error',()=>{});
 req.on('data',b=>{size+=b.length;if(size>262144){req.destroy();return}chunks.push(b)});
 req.on('end',()=>{
  try{
   const body=JSON.parse(Buffer.concat(chunks).toString('utf8')),model=body.model;
   const modes=['fixture-ok','fixture-none','fixture-301','fixture-302','fixture-307','fixture-308','fixture-401','fixture-403','fixture-408','fixture-503','fixture-late','fixture-invalid','fixture-utf8','fixture-large','fixture-protected'];
   if(!modes.includes(model)){reply(res,400);return}
   counts.byMode[model]=(counts.byMode[model]||0)+1;
   if(model==='fixture-none'?req.headers.authorization!==undefined:req.headers.authorization!=='Bearer '+token){reply(res,401);return}
   if(['fixture-301','fixture-302','fixture-307','fixture-308'].includes(model)){reply(res,Number(model.slice(-3)),'',{Location:target});return}
   if(['fixture-401','fixture-403','fixture-408','fixture-503'].includes(model)){reply(res,Number(model.slice(-3)),'',{'Retry-After':'0'});return}
   if(model==='fixture-invalid'){reply(res,200,'not-json');return}
   if(model==='fixture-utf8'){reply(res,200,Buffer.from([0xc3,0x28]));return}
   if(model==='fixture-large'){reply(res,200,'x'.repeat(140*1024));return}
   const q=JSON.parse(body.messages[1].content),input=q.data.inputText;
   const from=model==='fixture-protected'?'v2':'Kubernetis',to=model==='fixture-protected'?'v9':'Kubernetes',start=input.indexOf(from);
   const edits=start<0?[]:[{start,end:start+from.length,from,to,kind:'recognition',reason:'controlled-fixture'}];
   const response=JSON.stringify({model,choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({schema:q.schema,identity:q.identity,edits,uncertain:[]})}}]});
   if(model==='fixture-late')setTimeout(()=>reply(res,200,response),12000).unref();else reply(res,200,response);
  }catch{reply(res,400)}
 });
});
server.on('tlsClientError',()=>{});
server.listen(port,host,()=>console.log('Controlled HTTPS fixture listening; type stats or reset; Ctrl+C exits. No transcript/token logging.'));
process.stdin.setEncoding('utf8');
process.stdin.on('data',value=>{for(const command of value.trim().split(/\s+/)){if(command==='stats')console.log(JSON.stringify(counts));if(command==='reset'){counts.requests=0;counts.redirectTargets=0;counts.byMode={};console.log('reset')}}});
