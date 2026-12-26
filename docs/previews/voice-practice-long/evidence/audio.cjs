
'use strict';
// Offline counterexample fixture. No production recognizer or microphone involved.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const file = require('node:path').resolve(__dirname, '..', 'sample.flac');
const [stream]=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file])).streams;
assert.deepEqual([stream.channels, stream.sample_rate, stream.duration_ts],[1,'16000',2464000]);
const pcm = execFileSync('ffmpeg',['-v','error','-i',file,'-f','s16le','pipe:1'],{maxBuffer:6e6});
const perSec=32000;
const clip=(a,b)=>pcm.subarray(perSec*a,perSec*b);
assert.equal(pcm.length,154*perSec);
assert.ok(clip(110,114).every(x=>x===0));
for (const [a,b] of [[48,49],[59,60],[114,115],[152,153]]) assert.ok(clip(a,b).some(x=>x!==0));
const plan=[[0,45],[43,88],[86,131],[129,154]];
const attempts=[1,1,1,1];
const accepted=new Map();
let processed=0;
function send(w) {
  const [start,end]=plan[w];
  assert.ok(end-start<=60);
  processed+=end-start;
  return {w,start,end,attempt:attempts[w],data:clip(start,end)};
}
function receive({w,start,end,attempt,data}) {
  if(attempts[w]!==attempt || accepted.has(w) || start!==plan[w][0] || end!==plan[w][1] || data.length!==(end-start)*perSec)return false;
  accepted.set(w,{start,end,data});return true;
}
const [first,late,third,last]=plan.map((_,i)=>send(i));
assert.equal(processed,160);
assert.ok(receive(last) && receive(first) && receive(third));
assert.ok(!receive({...late,data:late.data.subarray(2)}));
assert.equal(accepted.has(1),false);
assert.equal(processed,160); // no implicit retry after the incomplete response
attempts[1]++; // explicit retry
const retry=send(1);
assert.ok(receive(retry) && !receive(late) && !receive(retry));
assert.equal(processed,205);
let through=0;
const parts=plan.map((_,n)=>{
  const {start,end,data}=accepted.get(n);
  assert.ok(start<=through && end>through);
  const part=data.subarray((through-start)*perSec);
  through=end;return part;
});
assert.deepEqual(Buffer.concat(parts),pcm);
const manual=[clip(0,48),clip(48,101),clip(101,154)];
assert.deepEqual(Buffer.concat(manual),pcm);
assert.equal(manual.reduce((secs,p)=>secs+p.length/perSec,0)+3+3,160);
console.log('PASS 154 s FLAC, 2,464,000 samples, [110,114) zero, 160 s requested + 45 s retry, byte-identical, missing/late/duplicate rejected, manual clock 160 s');
