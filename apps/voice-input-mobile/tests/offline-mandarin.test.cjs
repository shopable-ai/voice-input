// Run from the mobile project. No network or real audio input.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createRequire}=require('node:module');
const {setImmediate:settle}=require('node:timers/promises');
const local=createRequire(join(process.cwd(),'package.json'));
const ts=local('typescript');
function load(name,deps={}){
 const exports={};
 const src=readFileSync(join(process.cwd(),'src',name+'.ts'),'utf8');
 const js=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 new Function('exports','require','__DEV__','process',js)(exports,k=>{assert.ok(Object.hasOwn(deps,k),k);return deps[k]},false,{env:{}});
 return exports;
}
const policy=load('offlinePolicy',{'./asrRoute':load('asrRoute')});
const settings={endpoint:'',lang:'zh',authorized:false};
test('Fresh startup requires an affirmative local choice',()=>{
 assert.equal(policy.offlineChoice(settings,false,true),'offer');
 assert.equal(policy.offlineChoice(settings,true,true),'offer');
 assert.equal(policy.offlineChoice({...settings,offlineMandarin:true},true,true),'active');
});
test('No implicit activation for an existing, unreachable or unknown receiver',()=>{
 assert.equal(policy.offlineChoice(settings,false,false),'hidden');
 for(const key of ['receiverAutoSendEpoch','localInputPairingEpoch'])
  assert.equal(policy.offlineChoice({...settings,[key]:'paired'},false,true),'hidden');
 for(const config of [{endpoint:'wss://a.example.test/'},{endpoint:'malformed'},{authorized:true},{lang:'en'},{offlineMandarin:false}])
  assert.equal(policy.offlineChoice({...settings,...config},true,true),'hidden');
});
test('An explicit offline choice preserves the paired target and dormant remote settings',()=>{
 const original={endpoint:'https://demo.example.test/recognize',authorized:true,lang:'en',receiverAutoSendEpoch:'paired',offlineMandarin:true};
 for(const local of [true,false]) assert.equal(policy.offlineChoice(original,local,false),'active');
 const snapshot=policy.captureSettings(original,true);
 assert.deepEqual(snapshot,{...original,endpoint:'',authorized:false,lang:'zh'});
 assert.deepEqual(policy.captureSettings(original,false),{...original,offlineMandarin:false});
 assert.equal(original.authorized,true);
});
test('The same recipient, route ID and revision are required for a saved grant',()=>{
 const source=readFileSync('src/asrRoute.ts','utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const endpoint='wss://voice.example.test/service';
 const recipient=(id,revision)=>{const exp={};new Function('exports','process',code)(exp,{env:{EXPO_PUBLIC_VOICE_ASR_GATEWAYS:JSON.stringify({[id]:endpoint}),EXPO_PUBLIC_VOICE_ASR_GATEWAY_REVISION:revision}});return exp.asrRecipient(endpoint)};
 assert.equal(recipient('01','1'),recipient('01','1'));
 assert.notEqual(recipient('01','1'),recipient('08','1'));
 assert.notEqual(recipient('01','1'),recipient('01','2'));
});
test('Only Chinese word separators are joined',()=>{
 assert.equal(policy.mandarinText('  请 让 李明 记录 会议纪要  '),'请让李明记录会议纪要');
 assert.equal(policy.mandarinText('请 说 Hello world 12 34'),'请说 Hello world 12 34');
 assert.equal(policy.mandarinText('   '),'');
 assert.throws(()=>policy.mandarinText(null));
});
function capture(recognize){
 const engine=load('offlineMandarin',{'expo-modules-core':{requireOptionalNativeModule:()=>recognize}});
 return load('asr',{'./offlinePolicy':policy,'./offlineMandarin':engine,'./asrRoute':load('asrRoute'),'expo/fetch':{fetch:()=>assert.fail('No upload')},'expo-file-system':{},'react-native':{Platform:{OS:'android'}}});
}
const sample=readFileSync(join(__dirname,'../evidence/web-voice-quality-latency-2026-12-04/samples/S3.wav'));
const config={...settings,offlineMandarin:true};
test('Android adapter forwards just the verified PCM from the original WAV',async()=>{
 let bytes;
 const api=capture({recognize:async pcm=>{bytes=Buffer.from(pcm);return '中 文'}});
 const frames=api.validateWav(sample);
 assert.equal(await api.recognizeAudio(config,new Blob([sample]),new AbortController().signal),'中文');
 assert.equal(bytes.length,frames*2);assert.ok(bytes.equals(sample.subarray(sample.indexOf('data')+8,sample.indexOf('data')+8+bytes.length)));
});
test('Invalid WAV, mixed configuration and missing native engine fail closed',async()=>{
 const api=capture(null),signal=new AbortController().signal;
 await assert.rejects(api.recognizeAudio(config,new Blob([sample]),signal),/offline-model-unavailable/);
 await assert.rejects(api.recognizeAudio(config,new Blob([sample.subarray(0,512)]),signal),/invalid-wave-header/);
 await assert.rejects(api.recognizeAudio({...config,endpoint:'https://demo.example.test/recognize',authorized:true},new Blob([sample]),signal),/invalid-offline-config/);
});
test('Cancellation reaches native engine and discards late results',async()=>{
 const ctl=new AbortController();let calls=0;
 const api=capture({cancel:async()=>{calls++},recognize:async()=>{ctl.abort();return '晚到终稿'}});
 await assert.rejects(api.recognizeAudio(config,new Blob([sample]),ctl.signal),/cancelled/);assert.equal(calls,1);
});

function previewModule(engine={}){
 return load('offlinePreview',{'./offlinePolicy':policy,'./offlineMandarin':engine});
}

test('offline captions follow the newest PCM for 55 seconds, with one decode at a time and no queue',async()=>{
 const {OfflinePreview}=previewModule();
 const read=[],shown=[],wait=[];
 const file={size:44,offset:0,readBytesSync(n){
  assert.equal(this.offset,Math.max(44,this.size-96000));
  assert.equal(this.offset+n,this.size);
  assert.ok(n<=96000);
  read.push((this.size-44)/32);
  return new Uint8Array(n);
 }};
 const live=new OfflinePreview(file,new AbortController().signal,text=>shown.push(text),()=>new Promise(resolve=>wait.push(resolve)));
 for(let ms=100;ms<=55000;ms+=100){
  file.size+=3200;
  live.pump();
  assert.ok(wait.length<=1);
  if(ms<500)assert.equal(wait.length,0);
  if(ms>2000&&ms<4000)continue; // decode spanning several windows
  if(wait.length){
   wait.shift()(ms===500?'周 三 开 会':ms===1000?'周 四 开 会':ms===1500?'':String(ms));
   await settle();
  }
  if(ms===1500)assert.deepEqual(shown,['周三开会','周四开会']);
  if([5000,15000,25000,35000,45000,55000].includes(ms))assert.ok(ms-Number(shown.at(-1))<500);
 }
 assert.deepEqual(read.slice(0,6),[500,1000,1500,2000,2500,4100]);
 await live.close();
});

async function previewSequence(windows){
 const {OfflinePreview}=previewModule();
 const file={size:44,offset:0,readBytesSync:n=>new Uint8Array(n)};
 const shown=[];
 let result;
 const live=new OfflinePreview(file,new AbortController().signal,text=>shown.push(text),async()=>result);
 for(const [ms,text] of windows){
  file.size=44+ms*32;result=text;live.pump();await settle();
 }
 await live.close();
 return shown;
}

test('offline captions replace same-start revisions and carry aligned speech across rolling windows',async()=>{
 const shown=await previewSequence([
  [2500,'下周二早上我们在东门集合！'],[3000,'周二早上，我们在东门集合。'],
  [3500,'早上我们在东门集合，然后开会。'],[4000,'我们在西门集合，然后开会，记得带上材料。'],
  [4500,'，然后开会，记得带上材料。'],[5000,'开会记得带上材料和文件。'],
 ]);
 assert.deepEqual(shown,[
  '下周二早上我们在东门集合！','周二早上，我们在东门集合。',
  '周二早上我们在东门集合，然后开会。','周二早上我们在西门集合，然后开会，记得带上材料。',
  '周二早上我们在西门集合，然后开会记得带上材料和文件。',
 ]);
});

test('short, repetitive or stale overlaps cannot promote old words into the next caption',async()=>{
 const shown=await previewSequence([
  [3000,'今天我们要通知大家'],[3500,'大家一起开个会'],[4000,'一起开个会，再确认时间。'],
  [4500,'看到新的日期'],[5000,''],[7500,'新的日期，明天公布。'],
  [8000,'明天公布，哈哈哈。'],[8500,'哈哈哈，我们出发'],
 ]);
 assert.deepEqual(shown,['今天我们要通知大家','大家一起开个会','大家一起开个会，再确认时间。',
  '看到新的日期','新的日期，明天公布。','新的日期，明天公布，哈哈哈。','哈哈哈，我们出发']);
});

test('a long offline utterance retains two lines of recent context without duplicating shared audio',async()=>{
 const speech='今天我们一起讨论下周的工作安排，请大家带上资料，周三开会。我们先去东门集合，再去一号楼的会议室核对清单，记住带上蓝色的文件夹。接下来安排交通，早班车先到南站，午餐在楼下餐厅，下午走访展厅，沿途看看新海报，返回时经过西桥。第二天做演练，先做设备检查，打开灯光，再检查投影，记得拉开窗帘。';
 const windows=[];
 for(let end=12;end<=speech.length;end+=3)windows.push([1000+end*500/3,speech.slice(end-12,end)]);
 const shown=await previewSequence(windows);
 const caption=shown.at(-1);
 assert.ok(caption.length>=48&&caption.length<speech.length);
 assert.ok(speech.slice(0,12+3*(windows.length-1)).endsWith(caption));
});

test('preview error, silence, cancellation and late decode cannot reuse or promote text',async()=>{
 const {OfflinePreview}=previewModule();
 const abort=new AbortController();
 const file={size:44,offset:0,readBytesSync:n=>new Uint8Array(n)};
 const shown=[];let calls=0,resolve;
 const live=new OfflinePreview(file,abort.signal,text=>shown.push(text),async()=>{
  calls++;
  if(calls===1)throw Error('decode');
  if(calls===2)return '';
  if(calls===3)return '恢复';
  return new Promise(r=>resolve=r);
 });
 for(let i=0;i<4;i++){file.size+=16000;live.pump();await settle()}
 abort.abort();resolve('迟到');await settle();file.size+=16000;live.pump();
 assert.equal(calls,4);assert.deepEqual(shown,['恢复']);
});

test('Android WAV preview reads real file slices before stop and drains before the one full decode',async()=>{
 const pcm=sample.subarray(sample.indexOf('data')+8);
 assert.ok(pcm.length>35200);
 let size=44,finishWindow,active=0,closed=0;
 const callbacks=new Map(),shown=[],sizes=[];
 const stream={sampleRate:16000,channels:1,isStreaming:false,
  async start(){this.isStreaming=true},stop(){this.isStreaming=false},
  async startFileRecordingAsync({format}){assert.equal(format,'wav');return {uri:'file:///sample.wav'}},
  addListener(name,callback){callbacks.set(name,callback);return {remove:()=>callbacks.delete(name)}},
 };
 class File {
  exists=true;
  get size(){return size}
  open(){return {get size(){return size},offset:0,close(){closed++},
   readBytesSync(n){return new Uint8Array(pcm.subarray(this.offset-44,this.offset-44+n))}}}
  bytes(){return Promise.resolve(sample)}
  arrayBuffer(){return new Uint8Array(sample).buffer}
  delete(){}
 }
 const engine=load('offlineMandarin',{'expo-modules-core':{requireOptionalNativeModule:()=>({
  async recognize(bytes){
   assert.equal(++active,1);sizes.push(bytes.length);
   assert.ok(Buffer.from(bytes).equals(pcm.subarray(0,bytes.length)));
   if(sizes.length===2)await new Promise(resolve=>finishWindow=resolve);
   active--;return ['周 三','迟到字幕','周 四 开 会'][sizes.length-1];
  }
 })}});
 const files={File,FileMode:{ReadOnly:'r'}};
 const asr=load('asr',{'./offlinePolicy':policy,'./offlineMandarin':engine,'./asrRoute':load('asrRoute'),
  'expo/fetch':{fetch:()=>assert.fail('No upload')},'expo-file-system':files,'react-native':{Platform:{OS:'android'}}});
 const {WavDriver}=load('capture',{'./offlinePreview':previewModule(engine),'./asr':asr,'expo-file-system':files,
  'expo-audio':{getRecordingPermissionsAsync:async()=>({granted:true})}});
 const driver=new WavDriver(stream),signal=new AbortController().signal;
 await driver.prepare(signal);driver.configure(null,()=>assert.fail('interrupted'),text=>shown.push(text));
 const uri=await driver.start();
 for(let i=1;i<=10;i++){size+=3200;callbacks.get('audioStreamBuffer')();await settle()}
 assert.deepEqual(shown,['周三']);assert.deepEqual(sizes,[16000,32000]);
 const stopped=driver.stop();size=sample.length;callbacks.get('audioStreamBuffer')();await stopped;
 assert.equal(stream.isStreaming,false);
 const frames=await driver.batchFrames(uri);
 const final=driver.recognizeBatch(config,uri,signal);
 await settle();assert.equal(sizes.length,2);finishWindow();
 assert.equal(await final,'周四开会');assert.deepEqual(sizes,[16000,32000,frames*2]);
 assert.deepEqual(shown,['周三']);driver.cleanup();assert.equal(closed,1);assert.equal(callbacks.size,0);
});

function longOffline(decode){
 const {OfflineFinal}=previewModule(),final=new OfflineFinal(decode);
 const pcm=Uint8Array.from({length:53500*32},(_,i)=>i%251);
 const file={offset:0,readBytesSync(n){return pcm.slice(this.offset-44,this.offset-44+n)}};
 const ctl=new AbortController();
 return {final,pcm,ctl,advance:ms=>final.advance(file,ms*32+44,ctl.signal),finish:(bytes=pcm)=>final.finish(bytes,ctl.signal)};
}

test('53.5 s offline final decodes contiguous audio once, separately from live windows',async()=>{
 const decoded=[],chunks=[];
 const h=longOffline(async bytes=>{chunks.push(bytes);decoded.push(Buffer.from(bytes));return '块'+decoded.length});
 for(let ms=500;ms<=53500;ms+=500)await h.advance(ms);
 const blocks=decoded.length;assert.ok(blocks>=4);
 assert.equal(await h.finish(),Array.from({length:blocks+1},(_,i)=>'块'+(i+1)).join(''));
 assert.ok(Buffer.concat(decoded).equals(h.pcm));
 h.final.clear();assert.ok(chunks.slice(0,-1).every(bytes=>bytes.every(b=>!b)));
});

test('missing tail, changed prefix and cancellation cannot emit a partial offline final',async()=>{
 for(const fault of ['truncated','changed','cancelled']){
  let calls=0;const h=longOffline(async()=>{calls++;return '前段'});
  await h.advance(15000);
  if(fault==='changed')h.pcm[1]^=1;
  if(fault==='cancelled')h.ctl.abort();
  await assert.rejects(h.finish(fault==='truncated'?h.pcm.slice(0,32000):h.pcm),/offline-incomplete-audio|offline-audio-mismatch|cancelled/);
  assert.equal(calls,1);
 }
});

test('an empty range or failed precomputation needs a fresh full recognition',async()=>{
 for(const fault of ['prefix','tail','failure']){
  let calls=0;const h=longOffline(async bytes=>{
   calls++;if(bytes.length===h.pcm.length)return '完整稿';
   if(fault==='failure')throw Error('offline-busy');
   return fault==='tail'&&calls===1?'前段':'';
  });
  await h.advance(16000);
  assert.equal(await h.finish(),'完整稿');assert.equal(calls,fault==='tail'?3:2);
 }
});
