'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {streamXfyunIat,XFYUN_PCM_LIMIT}=require('../src/xfyunStream.ts');
const {nativeXfyunSocket}=require('../src/xfyunSocket.ts');
const {asrRoute,asrRecipient,asrPresets,xfyunDirectEndpoint}=require('../src/asrRoute.ts');
const revision='12345678-1234-4abc-8def-123456789012';
const next='12345678-1234-4abc-8def-123456789013';
const id='direct-test';

function fixture(t,audio,beforeStream){
 t.mock.timers.enable({apis:['setTimeout','Date'],now:10_000});
 const start=Date.now();
 t.mock.method(performance,'now',()=>Date.now()-start);
 // Simulate a shared native event source. A link change can preserve the socket,
 // reject its next send (null), or be followed by an explicit error/close event.
 const sent=[],closed=[],opened=[],listeners=new Set();
 let link='home-wifi';
 const native={
  addListener(name,fn){assert.equal(name,'socket');listeners.add(fn);return {remove(){listeners.delete(fn)}}},
  open(session,rev){opened.push([session,rev]);return link!==null},
  close(session){closed.push(session)},
  send(session,text){
   assert.ok(opened.some(([id])=>id===session)&&!closed.includes(session));
   if(link===null)return false;
   sent.push({session,link,at:performance.now(),...JSON.parse(text)});
   return true;
  },
 };
 function begin(session,pcm,prepare){
  const previews=[],errors=[],stops=[],onOpen=t.mock.fn();
  let offset=0;
  const socket=nativeXfyunSocket(native,session,revision);
  function emit(event,source=session){for(const fn of [...listeners])fn({id:source,...event})}
  prepare?.(emit);
  const stream=streamXfyunIat(socket,(size,flush)=>{
   assert.equal(size,1280);
   const remaining=pcm.byteLength-offset;
   if(remaining===0||remaining<size&&!flush)return null;
   const part=pcm.subarray(offset,offset+Math.min(size,remaining));
   offset+=part.length;
   return part;
  },snapshot=>previews.push(snapshot),error=>errors.push(error.message),samples=>stops.push(samples),onOpen);
  return {previews,errors,stops,stream,emit,onOpen};
 }
 return {sent,closed,opened,begin,...begin(id,audio,beforeStream),listener:()=>[...listeners][0]??null,
  setLink:value=>{link=value},tick:ms=>t.mock.timers.tick(ms)};
}

function sentPcm(frames){
 return Buffer.concat(frames.map(frame=>Buffer.from(frame.payload.audio.audio,'base64')));
}

function result(status,parts,header={},envelope={}){
 const text=parts===undefined?undefined:Buffer.from(JSON.stringify(parts)).toString('base64');
 return {type:'message',data:JSON.stringify({header:{code:0,status,sid:'fixture',...header},payload:{result:{...envelope,text}}})};
}
const words=(sn,text,other={})=>({sn,ws:[{cw:[{w:text},{w:'unused'}]}],...other});

test('cloud stream sends paced exact PCM, revisions, tail, and a single stop before final',async t=>{
 const pcm=Buffer.from(Array.from({length:2564},(_,i)=>i%251));
 const f=fixture(t,pcm);
 assert.deepEqual(f.opened,[[id,revision]]);
 f.emit({type:'open'},'foreign');
 assert.deepEqual(f.sent,[]);
 f.emit({type:'open'});
 assert.equal(f.sent[0].parameter.iat.domain,'spark_asr_v2');
 assert.equal(f.sent[0].parameter.iat.dwa,'wpgs');
 assert.equal(f.sent[0].header.app_id,undefined);
 f.emit(result(0,words(0,'明天')));
 f.tick(40);
 f.emit(result(1,words(1,'晚上')));
 f.emit(result(1,words(2,'改到周日',{pgs:'rpl',rg:[0,1]})));
 f.emit(result(1,words(1,'重复旧句')));
 assert.deepEqual(f.previews.map(x=>x.text),['明天','明天晚上','改到周日']);
 assert.equal(f.sent.length,2);
 f.stream.end(pcm.length);
 f.stream.end(pcm.length);
 f.tick(40);
 assert.deepEqual(f.sent.map(f=>f.header.status),[0,1,1,2]);
 assert.deepEqual(f.sent.map(f=>f.at),[0,40,80,80]);
 const payload=f.sent.map(f=>f.payload.audio);
 assert.deepEqual(payload.map(a=>a.seq),[1,2,3,4]);
 assert.deepEqual(payload.map(a=>Buffer.from(a.audio,'base64').length),[1280,1280,4,0]);
 assert.deepEqual(sentPcm(f.sent),pcm);
 assert.deepEqual(f.stops,[pcm.length/2]);
 f.emit(result(2,words(3,'见。')));
 assert.deepEqual(await f.stream.result,{text:'改到周日见。',framesSent:1282,revision:4});
 assert.deepEqual(f.closed,[id]);assert.equal(f.listener(),null);assert.deepEqual(f.errors,[]);
});

for(const delay of [0,499,500,501,599,600,601])test('post-stop Xfyun revision at '+delay+' ms only finalizes the corrected text',async t=>{
 const pcm=Buffer.alloc(1282);
 const f=fixture(t,pcm);
 const finals=[];
 const settled=f.stream.result.then(final=>finals.push(final));
 f.emit({type:'open'});
 f.emit(result(1,words(0,'明天晚上')));
 f.stream.end(pcm.length);
 f.tick(40);
 assert.deepEqual(f.stops,[641]);
 assert.equal(f.sent.at(-1).header.status,2);
 f.tick(delay);
 await Promise.resolve();
 assert.deepEqual(finals,[]);

 const corrected=result(1,words(1,'明天，晚上',{pgs:'rpl',rg:[0,0]}));
 f.emit(corrected);
 f.emit(corrected);
 await Promise.resolve();
 assert.deepEqual(finals,[]);
 assert.deepEqual(f.previews.map(snapshot=>snapshot.text),['明天晚上','明天，晚上']);

 const late=f.listener();
 assert.equal(typeof late,'function');
 const terminal=result(2,words(2,'明天，晚上。',{pgs:'rpl',rg:[1,1]}));
 f.emit(terminal);
 await Promise.resolve();
 assert.deepEqual(finals,[{text:'明天，晚上。',revision:3,framesSent:641}]);
 await settled;
 late({id,...terminal});
 late({id,...result(2,words(3,'过时内容',{pgs:'rpl',rg:[2,2]}))});
 assert.deepEqual(finals.map(final=>final.text),['明天，晚上。']);
 assert.deepEqual(f.previews.map(snapshot=>snapshot.text),['明天晚上','明天，晚上']);
 assert.deepEqual(f.closed,[id]);
 assert.deepEqual(f.errors,[]);
});

test('stale numbered terminals cannot seal a newer preview',async t=>{
 const f=fixture(t,Buffer.alloc(1280));
 const sealed=t.mock.fn();
 void f.stream.result.then(sealed,()=>{});
 f.emit({type:'open'});
 f.emit(result(1,words(0,'明天')));
 f.emit(result(1,words(1,'晚上')));
 f.stream.end(1280);
 f.tick(40);
 assert.deepEqual(f.stops,[640]);
 f.emit(result(2,words(0,'明天')));
 f.emit(result(2,undefined,{}, {seq:0}));
 await Promise.resolve();
 assert.equal(sealed.mock.callCount(),0);
 assert.deepEqual(f.closed,[]);
 f.emit(result(1,words(2,'明天，晚上',{pgs:'rpl',rg:[0,1]})));
 // The second range may include fragments already removed by the first.
 f.emit(result(2,words(3,'明天，晚上。',{pgs:'rpl',rg:[0,2]})));
 assert.equal((await f.stream.result).text,'明天，晚上。');
 assert.equal(sealed.mock.callCount(),1);
});

test('the latest identical result can carry a valid end marker once',async t=>{
 const f=fixture(t,Buffer.alloc(1280));
 const preview=words(1,'完整。');
 f.emit({type:'open'});
 f.emit(result(1,preview));
 f.emit(result(1,preview));
 f.stream.end(1280);
 f.tick(40);
 assert.deepEqual(f.stops,[640]);
 f.emit(result(2,preview));
 assert.equal((await f.stream.result).text,'完整。');
 assert.deepEqual(f.previews.map(({text})=>text),['完整。']);
});

for(const [name,terminal] of [
 ['conflicting current text',result(2,words(2,'不应写入'))],
 ['conflicting current range',result(2,words(2,'晚上',{pgs:'rpl',rg:[0,0]}))],
 ['replacement missing part of its baseline',result(2,words(3,'不应写入',{pgs:'rpl',rg:[0,2]}))],
 ['replacement of its own sequence',result(2,words(3,'不应写入',{pgs:'rpl',rg:[3,3]}))],
])test(name+' fails the direct stream without a final',async t=>{
 const f=fixture(t,Buffer.alloc(1280));
 f.emit({type:'open'});
 f.emit(result(1,words(0,'明天')));
 f.emit(result(1,words(2,'晚上')));
 f.stream.end(1280);
 f.tick(40);
 assert.deepEqual(f.stops,[640]);
 f.emit(terminal);
 await assert.rejects(f.stream.result,/stream-contract-mismatch/);
 assert.deepEqual(f.previews.map(({text})=>text),['明天','明天晚上']);
});

test('a fully superseded replacement range cannot append another version',async t=>{
 const f=fixture(t,Buffer.alloc(1280));
 f.emit({type:'open'});
 f.emit(result(1,words(1,'明天晚上')));
 f.emit(result(1,words(2,'明天，晚上',{pgs:'rpl',rg:[1,1]})));
 f.stream.end(1280);
 f.tick(40);
 assert.deepEqual(f.stops,[640]);
 f.emit(result(2,words(3,'明天，晚上。',{pgs:'rpl',rg:[1,1]})));
 await assert.rejects(f.stream.result,/stream-contract-mismatch/);
 assert.deepEqual(f.previews.map(({text})=>text),['明天晚上','明天，晚上']);
});

for(const [name,event] of [
 ['early terminal',result(2,words(0,'末字'))],
 ['vendor error',result(1,undefined,{code:1001})],
 ['failed decoded transcript',result(1,words(1,'忽略',{ret:1}))],
 ['malformed transcript',{type:'message',data:'{"header":{"code":0,"status":1},"payload":{"result":{"text":"bad***"}}}'}],
 ['different session SID',result(1,undefined,{sid:'another-session'})],
])test(name+' closes without success or stop',async t=>{
 const f=fixture(t,Buffer.alloc(2560));
 f.emit({type:'open'});f.emit(result(1,words(0,'临时')));
 f.emit(event);
 await assert.rejects(f.stream.result,/stream-contract-mismatch/);
 f.tick(500);
 assert.deepEqual(f.closed,[id]);assert.deepEqual(f.stops,[]);assert.equal(f.sent.length,1);
});

test('cancel or oversized PCM drops queued audio and ignores stale callbacks',async t=>{
 const f=fixture(t,Buffer.alloc(2560));
 f.emit({type:'open'});const late=f.listener();
 f.stream.cancel();f.tick(1000);
 late({id,...result(2,words(0,'迟到'))});
 await assert.rejects(f.stream.result,/stream-cancelled/);
 assert.equal(f.sent.length,1);assert.deepEqual(f.previews,[]);assert.deepEqual(f.closed,[id]);
 const large=oversizedStream();
 await assert.rejects(large.result,/stream-send-failed/);
});
function oversizedStream(){
 const socket={directIat:true,readyState:0,send:assert.fail,close:()=>{}};
 const stream=streamXfyunIat(socket,assert.fail,assert.fail,()=>{});
 stream.end(XFYUN_PCM_LIMIT+2);
 return stream;
}

test('simulated link change between utterances opens a fresh session only on demand',async t=>{
 const first=Buffer.alloc(1280,1),second=Buffer.alloc(1282,2);
 const f=fixture(t,first);
 f.emit({type:'open'});
 f.stream.end(first.length);f.tick(40);
 f.emit(result(2,words(0,'第一段')));
 assert.equal((await f.stream.result).text,'第一段');
 f.setLink('mobile');f.tick(6000);
 assert.deepEqual(f.opened,[[id,revision]]);
 assert.deepEqual(f.closed,[id]);
 assert.deepEqual(f.stops,[640]);
 assert.equal(f.sent.length,2);
 const fresh=f.begin('second',second);
 fresh.emit({type:'open'});
 fresh.stream.end(second.length);f.tick(40);
 fresh.emit(result(2,words(0,'第二段')));
 assert.deepEqual(await fresh.stream.result,{text:'第二段',revision:1,framesSent:641});
 assert.deepEqual(f.opened,[[id,revision],['second',revision]]);
 assert.deepEqual(f.closed,[id,'second']);
 assert.deepEqual(fresh.stops,[641]);
 assert.deepEqual(f.sent.map(x=>[x.session,x.link,x.payload.audio.seq,x.header.status]),[
  [id,'home-wifi',1,0],[id,'home-wifi',2,2],
  ['second','mobile',1,0],['second','mobile',2,1],['second','mobile',3,2],
 ]);
 assert.deepEqual(sentPcm(f.sent),Buffer.concat([first,second]));
});

test('a surviving socket spans a simulated link change with one intact tail and final',async t=>{
 const pcm=Buffer.concat([Buffer.alloc(1280,1),Buffer.alloc(1280,2),Buffer.from([3,4])]);
 const f=fixture(t,pcm);
 f.emit({type:'open'});
 f.emit(result(0,words(0,'周六')));
 f.setLink('mobile');
 f.tick(240); // Resume after a stall, with a revision still in flight.
 f.emit(result(1,words(1,'周日',{pgs:'rpl',rg:[0,0]})));
 assert.deepEqual(f.previews.map(x=>x.text),['周六','周日']);
 f.stream.end(pcm.length);f.tick(40);
 const late=f.listener();
 f.emit(result(2,words(2,'见。')));
 late({id,...result(2,words(3,'重放'))});
 assert.deepEqual(await f.stream.result,{text:'周日见。',revision:3,framesSent:1281});
 assert.deepEqual(f.opened,[[id,revision]]);
 assert.deepEqual(f.closed,[id]);assert.deepEqual(f.errors,[]);
 assert.deepEqual(f.sent.map(x=>[x.link,x.at,x.header.status]),[
  ['home-wifi',0,0],['mobile',240,1],['mobile',280,1],['mobile',280,2],
 ]);
 assert.deepEqual(sentPcm(f.sent),pcm);
 assert.deepEqual(f.stops,[1281]);
});

for(const elapsed of [4999,5000,5001])test('queued open at '+elapsed+' ms before the timer callback respects the connect deadline',async t=>{
 const f=fixture(t,Buffer.alloc(1280));
 f.stream.end(1280); // A sealed recording is ready before the retry socket opens.
 // Advance the clock without running callbacks, as when JS resumes with both events queued.
 t.mock.timers.setTime(Date.now()+elapsed);
 f.emit({type:'open'});
 f.tick(10);
 f.emit(result(2,words(0,'完成')));
 if(elapsed<5000){
  assert.equal((await f.stream.result).text,'完成');
  assert.deepEqual(f.sent.map(frame=>frame.header.status),[0,2]);
  assert.equal(f.onOpen.mock.callCount(),1);
 }else{
  assert.deepEqual(f.sent.map(frame=>frame.header.status),[]);
  await assert.rejects(f.stream.result,{message:'stream-connect-timeout'});
  assert.equal(f.onOpen.mock.callCount(),0);
  assert.deepEqual(f.errors,['stream-connect-timeout']);assert.deepEqual(f.stops,[]);
 }
 assert.deepEqual(f.closed,[id]);assert.equal(f.listener(),null);
});

test('a refusal between preflight and stream attachment keeps the local failure category',async t=>{
 const f=fixture(t,Buffer.alloc(1280),emit=>{
  emit({type:'open'});
  emit({type:'error',code:11201,data:'untrusted detail'});
 });
 f.stream.end(1280);
 await assert.rejects(f.stream.result,{message:'xfyun-quota'});
 assert.deepEqual(f.errors,['xfyun-quota']);assert.equal(f.onOpen.mock.callCount(),0);
 assert.deepEqual(f.sent,[]);assert.deepEqual(f.closed,[id]);assert.equal(f.listener(),null);
});

test('cancel before a prepared socket runs its queued open drops the sealed recording',async t=>{
 const f=fixture(t,Buffer.alloc(1280),emit=>emit({type:'open'}));
 f.stream.end(1280);f.stream.cancel();
 await assert.rejects(f.stream.result,{message:'stream-cancelled'});
 f.tick(6000);
 assert.equal(f.onOpen.mock.callCount(),0);assert.deepEqual(f.errors,['stream-cancelled']);
 assert.deepEqual(f.sent,[]);assert.deepEqual(f.stops,[]);assert.deepEqual(f.closed,[id]);
});

for(const phase of ['connecting','tail queued','awaiting final'])test('cancel after end while '+phase+' leaves an overlapping stream intact',async t=>{
 const old=Buffer.alloc(1282,1),pcm=Buffer.alloc(1282,2);
 const f=fixture(t,old),late=f.listener();
 if(phase!=='connecting')f.emit({type:'open'});
 f.stream.end(old.length);
 if(phase==='awaiting final')f.tick(40);
 const fresh=f.begin('next',pcm);
 fresh.emit({type:'open'});fresh.emit(result(0,words(0,'新段')));
 fresh.stream.end(pcm.length);
 f.stream.cancel();f.stream.cancel();
 await assert.rejects(f.stream.result,{message:'stream-cancelled'});
 f.tick(40);
 // Both the removed listener and the shared event source can have old callbacks queued.
 for(const event of [{type:'open'},result(1,words(1,'旧段')),result(2,words(2,'旧终稿')),{type:'error',code:11201},{type:'close'}]){
  late({id,...event});f.emit(event);
 }
 fresh.emit(result(2,words(1,'结束')));f.tick(6000);
 assert.deepEqual(await fresh.stream.result,{text:'新段结束',revision:2,framesSent:641});
 assert.deepEqual(fresh.previews,[{text:'新段',revision:1}]);assert.deepEqual(fresh.errors,[]);
 assert.deepEqual(f.errors,['stream-cancelled']);assert.deepEqual(f.previews,[]);
 const prior=f.sent.filter(frame=>frame.session===id),current=f.sent.filter(frame=>frame.session==='next');
 assert.deepEqual(prior.map(frame=>frame.header.status),phase==='connecting'?[]:phase==='tail queued'?[0]:[0,1,2]);
 assert.deepEqual(current.map(frame=>frame.header.status),[0,1,2]);assert.deepEqual(sentPcm(current),pcm);
 assert.deepEqual(f.stops,phase==='awaiting final'?[641]:[]);assert.deepEqual(fresh.stops,[641]);
 assert.deepEqual(f.closed,[id,'next']);assert.equal(f.listener(),null);
});

const disconnect=f=>f.emit({type:'close',code:1006});
for(const [fault,interrupt,reason,statuses] of [
 ['close before open',disconnect,'stream-closed-before-final',[]],
 ['connect timeout',f=>f.tick(5000),'stream-connect-timeout',[]],
 ['error mid-stream',f=>f.emit({type:'error'}),'stream-transport-failed',[0]],
 ['close mid-stream',disconnect,'stream-closed-before-final',[0]],
 ['offline during send',f=>f.tick(40),'stream-send-failed',[0]],
 ['close awaiting final',disconnect,'stream-closed-before-final',[0,1,2]],
 ['cancel awaiting final',f=>f.stream.cancel(),'stream-cancelled',[0,1,2]],
])test(fault+' isolates late callbacks and never resends on simulated recovery',async t=>{
 const pcm=Buffer.alloc(2560,1),freshPcm=Buffer.alloc(1280,2);
 const f=fixture(t,pcm),late=f.listener();
 if(statuses.length){
  f.emit({type:'open'});f.emit(result(0,words(0,'旧段')));
  if(statuses.includes(2)){f.stream.end(pcm.length);f.tick(40)}
 }
 f.setLink(null);
 interrupt(f);
 await assert.rejects(f.stream.result,{message:reason});
 assert.equal(f.listener(),null);
 f.setLink('external-wifi');
 f.stream.pump();f.stream.end(pcm.length);f.tick(10000);
 assert.deepEqual(f.opened,[[id,revision]]);
 assert.deepEqual(f.sent.map(x=>x.header.status),statuses);
 assert.deepEqual(f.stops,statuses.includes(2)?[pcm.length/2]:[]);

 const fresh=f.begin('new-attempt',freshPcm);
 fresh.emit({type:'open'});fresh.emit(result(0,words(0,'新段')));
 fresh.stream.end(freshPcm.length);f.tick(40);
 // Exercise both a queued callback on the removed listener and a stale event
 // broadcast to the current listener. The vendor SID is deliberately reused.
 for(const event of [{type:'open'},result(1,words(1,'旧字幕')),result(2,words(2,'旧终稿')),{type:'close'}]){
  late({id,...event});fresh.emit(event,id);
 }
 fresh.emit(result(2,words(1,'完成')));
 assert.deepEqual(await fresh.stream.result,{text:'新段完成',revision:2,framesSent:640});
 assert.deepEqual(f.errors,[reason]);assert.deepEqual(fresh.errors,[]);
 assert.deepEqual(f.previews.map(x=>x.text),statuses.length?['旧段']:[]);
 assert.deepEqual(fresh.previews.map(x=>x.text),['新段']);
 assert.deepEqual(f.closed,[id,'new-attempt']);
 assert.deepEqual(f.opened,[[id,revision],['new-attempt',revision]]);
 const freshFrames=f.sent.slice(statuses.length);
 assert.deepEqual(freshFrames.map(x=>[x.session,x.link,x.header.status]),[
  ['new-attempt','external-wifi',0],['new-attempt','external-wifi',2],
 ]);
 assert.deepEqual(sentPcm(freshFrames),freshPcm);
 assert.deepEqual(fresh.stops,[640]);
});

for(const extraBytes of [0,2,1280])test('live 60 s PCM plus '+extraBytes+' bytes never auto-stops or truncates',async t=>{
 const limit=60*16000*2;
 assert.equal(XFYUN_PCM_LIMIT,limit);
 const pcm=Buffer.alloc(limit+extraBytes);
 // Mark each frame independently so dropped, repeated or reordered audio is visible.
 for(let i=0;i<pcm.length;i+=1280)pcm.writeUInt16LE(i/1280+1,i);
 pcm.writeInt16LE(-1234,limit-2);
 const f=fixture(t,pcm),late=f.listener();
 f.emit({type:'open'});
 for(let i=1;i<1500;i++){
  f.tick(40);
  if(i===25)f.emit(result(0,words(0,'开头')));
  if(i===1375)f.emit(result(1,words(1,'续说')));
 }
 assert.deepEqual(f.previews.map(x=>x.text),['开头','开头续说']);
 assert.equal(f.sent.length,1500);
 for(const [index,frame] of f.sent.entries()){
  assert.equal(frame.at,index*40);
  assert.equal(frame.header.status,index===0?0:1);
  assert.equal(frame.payload.audio.seq,index+1);
 }
 assert.ok(sentPcm(f.sent).equals(pcm.subarray(0,limit)));
 assert.deepEqual(f.stops,[]);
 f.tick(40); // 60 s elapsed. No user stop yet.
 if(extraBytes===1280){
  // A full extra live frame must fail even before the recorder seals the file.
  assert.deepEqual(f.errors,['stream-send-failed']);
 }else{
  assert.deepEqual(f.errors,[]);assert.deepEqual(f.closed,[]);
  assert.equal(f.sent.length,1500);assert.deepEqual(f.stops,[]);
  f.stream.end(pcm.length);
 }
 late({id,...result(2,words(2,'末词'))});
 if(extraBytes){
  await assert.rejects(f.stream.result,/stream-send-failed/);
  assert.deepEqual(f.errors,['stream-send-failed']);
  assert.equal(f.sent.length,1500);assert.deepEqual(f.stops,[]);
 }else{
  assert.deepEqual(await f.stream.result,{text:'开头续说末词',revision:3,framesSent:960000});
  assert.equal(f.sent.length,1501);
  const last=f.sent.at(-1);
  assert.equal(last.header.status,2);assert.equal(last.payload.audio.seq,1501);
  assert.equal(last.payload.audio.audio,'');assert.deepEqual(f.stops,[960000]);
 }
 assert.deepEqual(f.closed,[id]);
});

test('one sample missing from sealed PCM rejects the prefix even with a late final',async t=>{
 const f=fixture(t,Buffer.alloc(1280)),late=f.listener();
 f.emit({type:'open'});f.emit(result(1,words(0,'只有前缀')));
 f.stream.end(1282);f.tick(40);
 late({id,...result(2,words(1,'尾字'))});
 await assert.rejects(f.stream.result,/stream-send-failed/);
 assert.deepEqual(f.sent.map(x=>x.header.status),[0]);
 assert.deepEqual(f.errors,['stream-send-failed']);
 assert.deepEqual(f.closed,[id]);assert.deepEqual(f.stops,[]);
});

test('terminal while the last sample is queued cannot finalize the prefix',async t=>{
 const f=fixture(t,Buffer.alloc(1282));
 f.emit({type:'open'});f.emit(result(0,words(0,'只有前缀')));
 f.stream.end(1282);
 f.emit(result(2,words(1,'提前结束')));f.tick(40);
 await assert.rejects(f.stream.result,/stream-contract-mismatch/);
 assert.deepEqual(f.sent.map(x=>x.header.status),[0]);
 assert.deepEqual(f.closed,[id]);assert.deepEqual(f.stops,[]);
});

test('a rejected post-stop terminal never promotes a partial transcript',async t=>{
 const f=fixture(t,Buffer.alloc(1280));
 f.emit({type:'open'});f.emit(result(0,words(0,'临时字幕')));
 f.stream.end(1280);f.tick(40);
 assert.deepEqual(f.stops,[640]);
 f.emit(result(2,words(1,'不可用',{ret:1})));
 await assert.rejects(f.stream.result,/stream-contract-mismatch/);
 assert.deepEqual(f.previews.map(x=>x.text),['临时字幕']);
 assert.deepEqual(f.closed,[id]);
});

test('silent PCM and a wordless terminal return empty text for the no-speech check',async t=>{
 const f=fixture(t,Buffer.alloc(1280));
 f.emit({type:'open'});f.stream.end(1280);f.tick(40);
 f.emit(result(2));
 assert.deepEqual(await f.stream.result,{text:'',revision:1,framesSent:640});
 assert.deepEqual(f.previews,[]);assert.deepEqual(f.stops,[640]);
 assert.deepEqual(f.closed,[id]);
});

test('direct identity never parses as a gateway or shares a retry binding',()=>{
 const direct=xfyunDirectEndpoint(revision);
 assert.throws(()=>asrRoute(direct));
 assert.deepEqual(asrPresets(JSON.stringify({'04':direct})),[]);
 assert.notEqual(asrRecipient(direct),asrRecipient(xfyunDirectEndpoint(next)));
 assert.notEqual(asrRecipient(direct),asrRecipient('wss://gateway.example.test/asr'));
});
