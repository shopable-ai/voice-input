'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),{readFileSync}=require('node:fs'),Module=require('node:module'),ts=require('typescript');
const {setImmediate:settle}=require('node:timers/promises');
function harness(t){
 const log=[],modes=[],players=new Map();
 const load=Module._load,compile=Module._extensions['.ts'],wav=Module._extensions['.wav'],mp3=Module._extensions['.mp3'];
 const RN={AppState:{currentState:'active'},Platform:{OS:'android'},Vibration:{vibrate:p=>log.push(['vibrate',p]),cancel:()=>log.push(['vibrate-cancel'])}};
 const audio={setAudioModeAsync:()=>new Promise(resolve=>{log.push(['mode']);modes.push(resolve)}),useAudioPlayer:path=>{const p={duration:.1,seekTo:async()=>log.push(['seek',path]),play:()=>log.push(['play',path]),pause:()=>log.push(['pause',path])};players.set(path,p);return p}};
 const react={useRef:current=>({current}),useCallback:f=>f,useEffect:()=>{}};
 Module._load=function(request,...args){if(request==='react-native')return RN;if(request==='expo-audio')return audio;if(request==='react')return react;return load.call(this,request,...args)};
 Module._extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule('const __DEV__=false;\n'+readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
 Module._extensions['.wav']=Module._extensions['.mp3']=(mod,file)=>{mod.exports=file.split('/').at(-1)};
 const prefs={current:{voiceSound:true,haptic:true,farDouble:false}};
 t.mock.timers.enable({apis:['setTimeout']});
 let q,feedbackEvent;
 try{delete require.cache[require.resolve('../src/voiceFeedback.ts')];const use=require('../src/voiceFeedback.ts').useVoiceFeedback;feedbackEvent=require('../src/feedbackEvents.ts').feedbackEvent;q=use(prefs)}
 finally{Module._load=load;if(compile)Module._extensions['.ts']=compile;else delete Module._extensions['.ts'];if(wav)Module._extensions['.wav']=wav;else delete Module._extensions['.wav'];if(mp3)Module._extensions['.mp3']=mp3;else delete Module._extensions['.mp3']}
 t.after(()=>q.clear());
 return {q,prefs,log,modes,event:feedbackEvent,play:()=>log.filter(x=>x[0]==='play').map(x=>x[1]),vibrations:()=>log.filter(x=>x[0]==='vibrate')};
}
test('R2.5 in-flight audio mode settles before capture; old failure is retained until release',async t=>{
 const h=harness(t);const {q,event}=h;
 q.emit(event('local','s1','localCommitted','LOCAL_COMMITTED'));await settle();
 assert.equal(h.modes.length,1);
 let held=false;const barrier=q.holdCapture().then(()=>{held=true});await settle();assert.equal(held,false);
 h.modes.shift()();await barrier;assert.deepEqual(h.play(),[]);
 q.emit(event('start','s2','captureStarted','CAPTURE_CONFIRMED'));
 q.emit(event('failed','s0','failed'));await settle();assert.equal(h.modes.length,0);
 q.releaseCapture();await settle();assert.equal(h.modes.length,1);h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-success.mp3']);
 t.mock.timers.tick(500);await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-success.mp3','voice-failure.mp3']);
});
test('R2.5 a completion that started playing cannot be replayed after the next recording',async t=>{
 const h=harness(t);const {q,event}=h;
 q.emit(event('local','saved','localCommitted','LOCAL_COMMITTED'));await settle();
 h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-success.mp3']);
 await q.holdCapture();
 q.emit(event('start','next','captureStarted','CAPTURE_CONFIRMED'));
 q.emit(event('failed','next','asrEmpty'));
 q.releaseCapture();await settle();
 h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-success.mp3','voice-failure.mp3']);
 t.mock.timers.tick(500);await settle();
 assert.equal(h.modes.length,0);
});
test('R2.5 duplicate events are suppressed and sound/gesture toggles are independent',async t=>{
 const h=harness(t);const {q,event,prefs}=h;prefs.current.voiceSound=false;
 const a=event('failed','a','failed');q.emit(a);q.emit(a);q.emit(event('failed','b','failed'));
 assert.equal(h.vibrations().length,1);
 t.mock.timers.tick(500);assert.equal(h.vibrations().length,2);await settle();assert.equal(h.modes.length,0);
 prefs.current.haptic=false;q.clearHaptic();prefs.current.voiceSound=true;
 q.emit(event('pending','c','review'));await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-pending.wav']);assert.equal(h.vibrations().length,2);
});
