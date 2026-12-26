// Run from the staged app. No network or real audio input.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createRequire}=require('node:module');
const local=createRequire(join(process.cwd(),'package.json'));
const ts=local('typescript');
function load(name,deps={}){
 const exports={};
 const src=readFileSync(join(process.cwd(),'src',name+'.ts'),'utf8');
 const js=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 new Function('exports','require','__DEV__','process',js)(exports,k=>{assert.ok(Object.hasOwn(deps,k),k);return deps[k]},false,{env:{}});
 return exports;
}
const policy=load('offlinePolicy');
const settings={endpoint:'',lang:'zh',authorized:false};
test('Fresh startup requires an affirmative local choice',()=>{
 assert.equal(policy.offlineChoice(settings,false,true),'offer');
 assert.equal(policy.offlineChoice(settings,true,true),'offer');
 assert.equal(policy.offlineChoice({...settings,offlineMandarin:true},true,true),'active');
});
test('Unresolved or lost pairing does not activate independent mode',()=>{
 for(const offlineMandarin of [true,false]){
  assert.equal(policy.offlineChoice({...settings,offlineMandarin},false,false),'hidden');
  for(const key of ['receiverAutoSendEpoch','localInputPairingEpoch'])
   assert.equal(policy.offlineChoice({...settings,offlineMandarin,[key]:'paired'},false,true),'hidden');
 }
});
test('Saved services, revoked consent and English stay in their existing flow',()=>{
 for(const config of [{endpoint:'wss://a.example.test/'},{endpoint:'malformed'},{authorized:true},{lang:'en'}])
  assert.equal(policy.offlineChoice({...settings,offlineMandarin:true,...config},true,true),'hidden');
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
const sample=readFileSync(join(__dirname,'../../../apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/samples/S3.wav'));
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
