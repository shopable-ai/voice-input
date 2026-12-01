'use strict';
const {createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const bytes=s=>Buffer.byteLength(s,'utf8');
function snapshot(text,revision){return {hash:hash(text),length:bytes(text),revision};}
function same(a,b){return !!a&&!!b&&a.hash===b.hash&&a.length===b.length&&a.revision===b.revision;}
// The adapter must supply a live, explicitly bound editor, not the current foreground by name.
async function append(target, expected, delivery, stillAuthorized){
  const before=target.read();
  if(!stillAuthorized()||!before||!same(snapshot(before.text,before.revision),expected)||
      typeof delivery.payload!=='string'||!delivery.payload||delivery.payload.includes('\r')||
      hash(delivery.payload)!==delivery.payloadHash||bytes(delivery.payload)>65536){return {state:'NOT_APPLIED'};}
  try{
    if(!stillAuthorized()||!target.valid(before))return {state:'NOT_APPLIED'};
    const ok=await target.insert(before,delivery.payload);
    // Even false/rejected from a platform API is not assumed to prove absence of effects.
    const after=target.readProof();
    if(ok!==true||!after||after.text!==before.text+delivery.payload||after.revision!==before.revision+1)return {state:'UNKNOWN'};
    return {state:'APPLIED',...snapshot(after.text,after.revision)};
  }catch{return {state:'UNKNOWN'};}
}
module.exports={hash,bytes,snapshot,same,append};
