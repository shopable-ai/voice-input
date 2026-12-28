'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),{readFileSync}=require('node:fs'),Module=require('node:module'),ts=require('typescript');
const {setImmediate:settle}=require('node:timers/promises');
function harness(t){
 const preloaded=[],log=[],modes=[],levels=[],playback=new Map(),seeks=new Map();
 let supportsHaptics=true,audioBlock,captureRoute='captureRoute',ringerMode='normal',expoPlaysInSilentMode=true;
 const load=Module._load,compile=Module._extensions['.ts'],wav=Module._extensions['.wav'],mp3=Module._extensions['.mp3'];
 const RN={AppState:{currentState:'active'},Platform:{OS:'android'},Vibration:{vibrate:p=>log.push(['vibrate',p]),cancel:()=>log.push(['vibrate-cancel'])}};
 const audio={setAudioModeAsync:mode=>new Promise(resolve=>{
  log.push(['mode']);modes.push(()=>{expoPlaysInSilentMode=mode.playsInSilentMode;resolve()});
 }),useAudioPlayer:path=>{
  if(path)preloaded.push(path);
  let listener,timer;
  const status=update=>{
   if(update.playing)log.push([update.isBuffering?'buffering':'started',path]);
   if(update.didJustFinish)log.push(['ended',path]);
   listener?.(update);
  };
  const p={volume:1,get currentStatus(){return audio.readStatus?.(path)},
   duration:.1,replace:source=>{path=source;log.push(['replace',path]);audio.onReplace?.()},seekTo:async()=>{log.push(['seek',path]);await seeks.get(path)?.()},
   addListener:(name,next)=>{assert.equal(name,'playbackStatusUpdate');listener=next;return {remove:()=>{listener=undefined}}},
   play:()=>{
    // ExpoAudio silently declines playback in both non-ring modes when the option is off.
    if(!expoPlaysInSilentMode&&ringerMode!=='normal')return;
    levels.push([path,p.volume]);
    log.push(['play',path]);
    const control=playback.get(path);if(control){control(status);return}
    status({playing:true,isBuffering:false,currentTime:.01});
    timer=setTimeout(()=>status({playing:false,didJustFinish:true,currentTime:.1}),100);
   },
   pause:()=>{clearTimeout(timer);log.push(['pause',path])}};
  return p;
 }};
 const react={useRef:current=>({current}),useCallback:f=>f,useEffect:()=>{}};
 const haptics={playGestureHaptic(kind,farDouble,valid){
  if(!supportsHaptics||!valid())return;
  log.push(['gesture-haptic',kind,farDouble]);
  return {durationMs:65,cancel:()=>log.push(['gesture-cancel'])};
 }};
 Module._load=function(request,...args){if(request==='react-native')return RN;if(request==='expo-audio')return audio;if(request==='expo-haptics')return {};if(request==='react')return react;if(request==='./gestureHaptics')return haptics;if(request==='expo-modules-core')return {requireOptionalNativeModule:()=>({
  feedbackAudioBlock:()=>audioBlock??(ringerMode==='silent'?'ringerSilent':null),
  captureFeedbackAudioBlock:()=>audioBlock??(ringerMode==='silent'?'ringerSilent':captureRoute),
 })};return load.call(this,request,...args)};
 Module._extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule('const __DEV__=false;\n'+readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
 Module._extensions['.wav']=Module._extensions['.mp3']=(mod,file)=>{mod.exports=file.split('/').at(-1)};
 const prefs={current:{voiceSound:true,haptic:true,farDouble:false}};
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 let q,feedbackEvent,createBoundary,ringTier;
 try{
  delete require.cache[require.resolve('../src/voiceFeedback.ts')];
  const use=require('../src/voiceFeedback.ts').useVoiceFeedback;
  feedbackEvent=require('../src/feedbackEvents.ts').feedbackEvent;
  createBoundary=require('../src/gestureBoundaryFeedback.ts').createGestureBoundaryFeedback;
  ringTier=require('../src/gestureRings.ts').ringTier;
  q=use(prefs);
 }
 finally{Module._load=load;if(compile)Module._extensions['.ts']=compile;else delete Module._extensions['.ts'];if(wav)Module._extensions['.wav']=wav;else delete Module._extensions['.wav'];if(mp3)Module._extensions['.mp3']=mp3;else delete Module._extensions['.mp3']}
 t.after(()=>q.clear());
 return {q,prefs,log,modes,levels,playback,seeks,audio,preloaded,event:feedbackEvent,createBoundary,ringTier,appState:RN.AppState,
  unsupported:()=>{supportsHaptics=false},blockAudio:block=>{audioBlock=block},captureRoute:block=>{captureRoute=block},
  setRingerMode:mode=>{ringerMode=mode},
  gesture:(kind,practice=false,current=()=>true)=>q.prepareGesture(practice)(kind,current),
  play:()=>log.filter(x=>x[0]==='play').map(x=>x[1]),vibrations:()=>log.filter(x=>x[0]==='vibrate'),
  gear:()=>log.filter(x=>x[0]==='gesture-haptic').map(x=>x[1])};
}
test('Android vibrate mode plays Settings preview and real feedback at media volume',async t=>{
 const h=harness(t),{q,event}=h;
 h.setRingerMode('vibrate');h.prefs.current.haptic=false;
 q.preview('failed',assert.fail);await settle();h.modes.shift()();await settle();
 t.mock.timers.tick(100);await settle();
 await q.holdCapture();q.emit(event('start','mic','captureStarted','CAPTURE_CONFIRMED'));
 h.gesture('near');await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);assert.equal(h.modes.length,0);
 h.captureRoute(null);h.gesture('far');await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3','gesture-far.wav']);assert.equal(h.modes.length,0);
 q.releaseCapture();
 const result=event('computer','mic','receiverApplied');
 q.emitDelivery(result,assert.fail);q.emitDelivery(result,assert.fail);
 await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3','gesture-far.wav','voice-computer.wav']);
});
test('switching to Silent stops a playing Android cue and does not replay it',async t=>{
 const h=harness(t),{q,event}=h,hints=[];
 h.setRingerMode('vibrate');
 q.preview('failed',block=>hints.push(block));await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);
 h.setRingerMode('silent');t.mock.timers.tick(30);await settle();
 assert.deepEqual(hints,['ringerSilent']);
 assert.ok(h.log.some(([action,path])=>action==='pause'&&path==='voice-failure.mp3'));
 q.emitDelivery(event('computer','muted','receiverApplied'),block=>hints.push(block));
 assert.deepEqual(hints,['ringerSilent','ringerSilent']);
 h.setRingerMode('vibrate');t.mock.timers.tick(500);await settle();
 assert.equal(h.modes.length,0);assert.deepEqual(h.play(),['voice-failure.mp3']);
});
test('receiver action plays the failure cue once, even when capture interrupts playback',async t=>{
 const h=harness(t),{q}=h;
 q.emitReceiverFailure(assert.fail);await settle();
 assert.deepEqual(h.vibrations(),[['vibrate',[0,120,65,120]]]);
 h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);
 await q.holdCapture();q.releaseCapture();t.mock.timers.tick(500);await settle();
 assert.equal(h.modes.length,0);
 assert.deepEqual(h.play(),['voice-failure.mp3']);
});
test('receiver failure explains Android sound policy, respects independent switches and never replays muted actions',async t=>{
 const h=harness(t),hints=[],fail=()=>h.q.emitReceiverFailure(hint=>hints.push(hint));
 for(const [block,expected] of [['ringerVibrate',/振动模式/],['ringerSilent',/静音模式/],['mediaMuted',/媒体音量/],['noOutput',/声音输出/]]){
  h.blockAudio(block);fail();assert.match(hints.pop(),expected);
  h.blockAudio(null);t.mock.timers.tick(500);await settle();
 }
 assert.equal(h.vibrations().length,4);assert.equal(h.modes.length,0);
 h.prefs.current.voiceSound=false;fail();assert.match(hints.pop(),/提示音已关闭/);
 t.mock.timers.tick(500);h.prefs.current.haptic=false;fail();assert.match(hints.pop(),/均已关闭/);
 h.prefs.current.voiceSound=true;fail();await settle();
 assert.equal(h.modes.length,1);h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);assert.equal(h.vibrations().length,5);
});
test('receiver failure rechecks route before playback and never queues sound during capture',async t=>{
 const h=harness(t),hints=[];
 h.q.emitReceiverFailure(hint=>hints.push(hint));await settle();
 h.blockAudio('ringerSilent');h.modes.shift()();await settle();
 assert.match(hints.pop(),/静音模式/);
 h.blockAudio(null);await h.q.holdCapture();h.q.emitReceiverFailure(assert.fail);
 h.q.releaseCapture();await settle();assert.equal(h.modes.length,0);assert.deepEqual(h.play(),[]);
});
test('delivery outcomes wait for release, survive a blocked press and deduplicate',async t=>{
 const h=harness(t),{q,event}=h;
 await q.holdCapture();
 const pending=event('pending','one','receiverUnconfirmed');
 const failed=event('failed','two','receiverRejected');
 const applied=event('computer','one','receiverApplied');
 q.emitDelivery(pending,assert.fail);q.emitDelivery(pending,assert.fail);
 q.emitDelivery(failed,assert.fail);q.emitDelivery(applied,assert.fail);
 await settle();assert.deepEqual(h.play(),[]);assert.equal(h.modes.length,0);assert.deepEqual(h.vibrations(),[]);
 q.releaseCapture();q.emitCaptureBlocked();
 for(let i=0;i<3;i++){
  await settle();h.modes.shift()();await settle();t.mock.timers.tick(120);
 }
 assert.deepEqual(h.play(),['voice-failure.mp3','voice-computer.wav','voice-failure.mp3']);
 q.emitDelivery(applied,assert.fail);await settle();assert.equal(h.modes.length,0);
});
test('SF04 results and their previews stay vibration-free through natural playback',async t=>{
 const h=harness(t),{q,event}=h;
 for(const [kind,path] of [['computer','voice-computer.wav'],['failed','voice-failure.mp3'],['pending','voice-pending.wav'],['delivery','voice-computer.wav']]){
  let report;
  h.playback.set(path,status=>{report=status});
  const before=h.vibrations().length;
  if(kind==='delivery')q.emitDelivery(event('computer','proof','receiverApplied'),assert.fail);
  else q.preview(kind,assert.fail);
  await settle();h.modes.shift()();await settle();
  assert.equal(h.play().at(-1),path);assert.equal(h.vibrations().length,before,'during play request');
  report({playing:true,isBuffering:true,currentTime:0});
  report({playing:true,isBuffering:false,currentTime:.02});
  assert.equal(h.vibrations().length,before,'while playing');
  report({playing:false,didJustFinish:true,currentTime:.1});
  assert.equal(h.vibrations().length,before,'after natural end');
  t.mock.timers.tick(500);await settle();
 }
});
test('SF04 a play request that is still buffering can move past a real capture release',async t=>{
 const h=harness(t),{q,event}=h;
 h.playback.set('voice-computer.wav',report=>report({playing:true,isBuffering:true,currentTime:0}));
 q.emitDelivery(event('computer','A','receiverApplied'),assert.fail);
 await settle();h.modes.shift()();await settle();
 let opened=false;const capture=q.holdCapture().then(()=>{opened=true});
 await settle();assert.equal(opened,true);await capture;
 assert.deepEqual(h.vibrations(),[]);
 h.playback.delete('voice-computer.wav');q.releaseCapture();
 await settle();h.modes.shift()();await settle();t.mock.timers.tick(100);
 assert.deepEqual(h.log.filter(x=>x[0]==='started'),[['started','voice-computer.wav']]);
 assert.deepEqual(h.log.filter(x=>x[0]==='ended'),[['ended','voice-computer.wav']]);
 assert.equal(h.vibrations().length,0);
});
test('SF04 confirmed and unconfirmed results keep separate timing only when pending actually played',async t=>{
 const h=harness(t),{q,event}=h;
 for(const started of [false,true]){
  let report;h.playback.set('voice-pending.wav',status=>{report=status});
  const id=String(started),before=h.vibrations().length;
  q.emitDelivery(event('pending',id,'receiverUnconfirmed'),assert.fail);
  await settle();h.modes.shift()();await settle();
  if(started)report({playing:true,isBuffering:false,currentTime:.02});
  const applied=event('computer',id,'receiverApplied');
  q.emitDelivery(applied,assert.fail);q.emitDelivery(applied,assert.fail);
  q.emitDelivery(event('pending',id,'receiverUnconfirmed','OBSERVED',1),assert.fail);
  await settle();assert.equal(h.modes.length,started?0:1);
  report({playing:false,didJustFinish:true,currentTime:.1});
  assert.equal(h.vibrations().length,before);
  await settle();h.modes.shift()();await settle();t.mock.timers.tick(100);
  t.mock.timers.tick(250);await settle();
  assert.equal(h.vibrations().length,before);
 }
 assert.deepEqual(h.play(),['voice-pending.wav','voice-computer.wav','voice-pending.wav','voice-computer.wav']);
});
test('SF04 playback error and startup, prepare or completion stalls never cause fallback vibration',async t=>{
 const h=harness(t),{q,event}=h,hints=[];
 for(const failure of ['error','start','prepare','end']){
  const before=h.vibrations().length;
  h.playback.set('voice-failure.mp3',report=>{
   if(failure==='error')report({error:'test'});
   if(failure==='end')report({playing:true,isBuffering:false,currentTime:.02});
  });
  q.emitDelivery(event('failed',failure,'receiverRejected'),reason=>hints.push(reason));
  await settle();const prepared=h.modes.shift();
  if(failure!=='prepare')prepared();
  await settle();t.mock.timers.tick(700);
  if(failure==='prepare')prepared();
  await settle();
  assert.equal(hints.length,1);assert.equal(hints.pop(),'unavailable');
  assert.equal(h.vibrations().length,before);
  t.mock.timers.tick(200);
 }
 assert.equal(h.play().length,3);
});
test('SF04 stalled started audio reaches the handoff limit and never plays into or after capture',async t=>{
 const h=harness(t),{q,event}=h;
 h.playback.set('voice-computer.wav',report=>report({playing:true,isBuffering:false,currentTime:.02}));
 q.emitDelivery(event('computer','A','receiverApplied'),assert.fail);
 await settle();h.modes.shift()();await settle();
 let opened=false;const capture=q.holdCapture().then(()=>{opened=true});
 t.mock.timers.tick(449);await settle();assert.equal(opened,false);
 t.mock.timers.tick(1);await capture;assert.equal(opened,true);
 assert.deepEqual(h.vibrations(),[]);
 q.releaseCapture();assert.equal(h.vibrations().length,0);
 assert.deepEqual(h.play(),['voice-computer.wav']);
});
test('SF04 transient Android mute or loss of output drops waiting audio without a fallback pulse',async t=>{
 const h=harness(t),{q,event}=h,hints=[];
 for(const block of ['ringerSilent','mediaMuted','noOutput']){
  const before=h.vibrations().length;
  await q.holdCapture();q.emitDelivery(event('computer',block,'receiverApplied'),reason=>hints.push(reason));
  h.blockAudio(block);t.mock.timers.tick(30);h.blockAudio(null);
  assert.deepEqual(hints.splice(0),[block]);assert.equal(h.vibrations().length,before);
  q.releaseCapture();await settle();assert.equal(h.vibrations().length,before);
  t.mock.timers.tick(200);
 }
 assert.deepEqual(h.play(),[]);assert.equal(h.modes.length,0);
});
test('SF04 sound and haptic preference changes never revive discarded feedback',async t=>{
 const h=harness(t),{q,event,prefs}=h;
 await q.holdCapture();q.emitDelivery(event('computer','old','receiverApplied'),assert.fail);
 prefs.current.voiceSound=false;q.clearSound();
 prefs.current.voiceSound=true;q.releaseCapture();await settle();
 assert.deepEqual(h.play(),[]);assert.equal(h.vibrations().length,0);
 t.mock.timers.tick(200);
 q.emitDelivery(event('pending','no returned vibration','receiverUnconfirmed'),assert.fail);
 await settle();h.modes.shift()();await settle();
 prefs.current.haptic=false;q.clearHaptic();prefs.current.haptic=true;
 t.mock.timers.tick(200);assert.equal(h.vibrations().length,0);
 prefs.current.voiceSound=false;
 q.preview('computer',assert.fail);assert.equal(h.vibrations().length,0);
 t.mock.timers.tick(200);prefs.current.haptic=false;
 q.preview('failed',assert.fail);assert.equal(h.vibrations().length,0);
 assert.deepEqual(h.play(),['voice-pending.wav']);
});
test('SF04 leaving preferences or foreground cancels pending audio without vibration',async t=>{
 const h=harness(t),{q,event}=h;
 q.preview('failed',assert.fail);await settle();h.modes.shift()();await settle();
 q.cancelPreview();t.mock.timers.tick(200);assert.deepEqual(h.vibrations(),[]);
 await q.holdCapture();q.emitDelivery(event('computer','old','receiverApplied'),assert.fail);
 h.appState.currentState='background';q.clear();
 h.appState.currentState='active';q.releaseCapture();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);assert.deepEqual(h.vibrations(),[]);
});
test('delivery audio blocked at receipt or playback is explained once and never replays',async t=>{
 const h=harness(t),{q,event}=h,hints=[];
 const hint=block=>hints.push(block);
 await q.holdCapture();
 h.blockAudio('ringerVibrate');
 const old=event('computer','old','receiverApplied');
 q.emitDelivery(old,hint);q.emitDelivery(old,hint);
 assert.deepEqual(hints,['ringerVibrate']);
 h.blockAudio(null);q.releaseCapture();q.emitDelivery(old,hint);
 q.emitDelivery(event('computer','next','receiverApplied'),hint);await settle();
 h.blockAudio('mediaMuted');h.modes.shift()();await settle();
 assert.deepEqual(hints,['ringerVibrate','mediaMuted']);assert.deepEqual(h.play(),[]);
 h.blockAudio(null);q.emitDelivery(event('computer','new','receiverApplied'),hint);
 await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-computer.wav']);
});
test('the next Android capture waits for a started result to finish without replay',async t=>{
 const h=harness(t),{q,event}=h;
 q.emitDelivery(event('computer','one','receiverApplied'),assert.fail);
 await settle();h.modes.shift()();await settle();
 let held=false;
 const acquisition=q.holdCapture().then(()=>{held=true});
 t.mock.timers.tick(99);await settle();assert.equal(held,false);
 t.mock.timers.tick(1);await acquisition;assert.equal(held,true);
 q.releaseCapture();await settle();assert.deepEqual(h.play(),['voice-computer.wav']);
});
test('a preparing delivery sound is deferred across the next capture',async t=>{
 const h=harness(t),{q,event}=h;
 q.emitDelivery(event('failed','one','receiverRejected'),assert.fail);
 await settle();assert.equal(h.modes.length,1);
 const acquisition=q.holdCapture();h.modes.shift()();await acquisition;
 assert.deepEqual(h.play(),[]);
 q.releaseCapture();await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);
});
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
test('independent blocked starts each finish their failure cue in order',async t=>{
 const h=harness(t),{q}=h;
 q.emitCaptureBlocked();
 q.emitCaptureBlocked();
 await settle();
 assert.equal(h.modes.length,1);
 assert.equal(h.vibrations().length,1);
 h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);
 t.mock.timers.tick(400);await settle();
 assert.equal(h.modes.length,1);
 h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3','voice-failure.mp3']);
 assert.equal(h.vibrations().length,2);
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
test('practice gear sounds respect the independent settings and do not carry over into recording',async t=>{
 const h=harness(t);const {q,prefs}=h;
 prefs.current.haptic=false;
 h.gesture('near',true);await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['gesture-near.wav']);assert.deepEqual(h.vibrations(),[]);
 h.gesture('far',true);h.gesture('return',true);
 t.mock.timers.tick(150);await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['gesture-near.wav','gesture-return.wav']);

 h.gesture('cancelCandidate',true);
 await q.holdCapture();
 prefs.current.haptic=true;
 h.gesture('near');h.gesture('far',true);
 assert.deepEqual(h.gear(),['near']);
 q.clearGesture();q.releaseCapture();t.mock.timers.tick(300);await settle();
 assert.equal(h.modes.length,0);
 assert.deepEqual(h.play(),['gesture-near.wav','gesture-return.wav']);

 prefs.current.voiceSound=false;
 h.gesture('return',true);await settle();
 assert.deepEqual(h.gear(),['near','return']);assert.equal(h.modes.length,0);
});

const {classify,renderAppend}=require('../../../packages/voice-input-core/gesture');
function trace(t,practice=false){
 const h=harness(t),events=[];
 let now=0,format='plain';
 const clock={now:()=>now,schedule(delay,callback){const timer=setTimeout(callback,delay);return ()=>clearTimeout(timer)}};
 const gate=h.createBoundary(()=>{
  const deliver=h.q.prepareGesture(practice);
  return (kind,current)=>{events.push([now,kind]);deliver(kind,current)};
 },clock);
 const advance=ms=>{now+=ms;t.mock.timers.tick(ms)};
 return {...h,events,advance,
  move(x,y){
   format=classify(x,y,format);
   gate.update(h.ringTier(format,true));
   return format;
  },
  release(x,y){gate.end();h.q.clearGesture();return classify(x,y,format)},
 };
}

test('70 ms stable tiers follow the board, including silent H4 hysteresis and same-tier direction',t=>{
 const h=trace(t);h.prefs.current.voiceSound=false;
 const candidates=[45,80,69,60,-45,0,-50].map(x=>{const f=h.move(x,0);h.advance(170);return f});
 assert.deepEqual(candidates,['h3','h4','h4','h3','h2','plain','h2']);
 assert.deepEqual(h.events.map(x=>x[1]),['near','far','return','return','near']);
 assert.deepEqual(h.gear(),['near','far','return','return','near']);
 assert.equal(renderAppend('',h.release(-50,0),'本段'),'## 本段\n');
 h.advance(1000);assert.equal(h.gear().length,5);
});

for(const {name,start,band,wide,expected} of [
 {name:'centre',start:[0,0],band:[[23,0],[27,0]],wide:[[29,0],[22,0]],expected:['near','return']},
 {name:'right far',start:[80,0],band:[[67,0],[74,0]],wide:[[66,0],[76,0]],expected:['return','far']},
 {name:'left far',start:[-80,0],band:[[-67,0],[-74,0]],wide:[[-66,0],[-76,0]],expected:['return','far']},
 {name:'down far',start:[0,105],band:[[0,92],[0,99]],wide:[[0,91],[0,101]],expected:['return','far']},
 {name:'cancel radius',start:[0,-45],band:[[0,-23],[0,-27]],wide:[[0,-22],[0,-29]],expected:['return','cancelCandidate']},
 {name:'cancel angle',start:[0,-50],band:[[15,-45],[22,-45]],wide:[[28,-40],[0,-50]],expected:['near','cancelCandidate']},
 {name:'same-tier angular boundary',start:[50,0],band:[[46,19],[46,23]],wide:[[40,30],[50,0]],expected:[]},
])test(name+' has zero repeated output for 50+50 jitter samples and a one-second hold',t=>{
 const h=trace(t);h.prefs.current.voiceSound=false;
 h.move(...start);h.advance(200);
 const baseline=h.gear().length;
 for(let i=0;i<50;i++){h.move(...band[i%2]);h.advance(20)}
 h.advance(1000);
 for(let i=0;i<50;i++){h.move(...wide[i%2]);h.advance(20)}
 h.move(...start);h.advance(1000);
 assert.equal(h.gear().length,baseline);
 assert.equal(h.events.length,baseline);
 for(const point of wide){h.move(...point);h.advance(170)}
 assert.deepEqual(h.gear().slice(baseline),expected);
});

test('direct far and centre, cross-direction inward, re-entry, and release-frame format or cancel',t=>{
 const h=trace(t);h.prefs.current.voiceSound=false;
 h.move(80,0);h.advance(69);assert.deepEqual(h.events,[]);
 h.advance(1);assert.deepEqual(h.events,[[70,'far']]);
 h.move(-80,0);h.advance(150);
 h.move(0,0);h.advance(70);
 h.move(80,0);h.advance(149);assert.deepEqual(h.gear(),['far','return']);
 h.advance(1);h.move(0,50);h.advance(150);
 h.move(0,110);h.advance(150);
 assert.deepEqual(h.gear(),['far','return','far','return','far']);
 h.move(-45,0);h.advance(20);
 assert.equal(renderAppend('',h.release(-80,0),'本段'),'# 本段\n');
 h.advance(1000);assert.equal(h.gear().length,5);
});

test('an up release frame may cancel without any confirmed candidate cue',t=>{
 const quick=trace(t);
 assert.equal(quick.release(0,-42),'cancel');assert.deepEqual(quick.events,[]);
});

test('practice and real up cues confirm entry and announce the tier after leaving cancel',t=>{
 const h=trace(t,true);h.prefs.current.voiceSound=false;
 assert.equal(h.move(0,-55),'cancel');h.advance(1000);assert.deepEqual(h.gear(),['cancelCandidate']);
 h.move(50,0);h.advance(160);assert.deepEqual(h.gear(),['cancelCandidate','near']);
});

test('Android capture plays a current cue only after mic start and on an allowed media route',async t=>{
 const h=harness(t),{q,event}=h;
 await q.holdCapture();
 h.captureRoute(null);
 h.gesture('near');await settle();assert.deepEqual(h.play(),[]);
 q.emit(event('start','mic','captureStarted','CAPTURE_CONFIRMED'));
 q.emit(event('failed','prior','failure'));
 h.captureRoute('captureRoute');h.gesture('near');await settle();assert.deepEqual(h.play(),[]);
 h.captureRoute(null);h.blockAudio('ringerMuted');h.gesture('far');await settle();assert.deepEqual(h.play(),[]);
 h.blockAudio('mediaMuted');h.gesture('return');await settle();assert.deepEqual(h.play(),[]);
 h.blockAudio(null);h.gesture('cancelCandidate');await settle();
 assert.deepEqual(h.play(),['gesture-cancel.wav']);assert.equal(h.modes.length,0);
 h.gesture('far');q.releaseCapture();await settle();
 assert.ok(h.log.some(([action,sample])=>action==='pause'&&sample==='gesture-cancel.wav'));
 h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['gesture-cancel.wav','voice-failure.mp3']);
});

test('only live headset gestures are attenuated, including after preview reuses the same player',async t=>{
 const h=harness(t),{q,event}=h;
 const cues=['near','far','return','cancelCandidate'];
 const samples=['near','far','return','cancel'].map(name=>'gesture-'+name+'.wav');
 h.captureRoute(null);
 for(const [index,stage] of ['live','preview','practice','live'].entries()){
  if(stage==='live'){
   await q.holdCapture();q.emit(event('start','mic-'+index,'captureStarted','CAPTURE_CONFIRMED'));
   await settle();t.mock.timers.tick(200);await settle();
   assert.deepEqual(h.levels.splice(0),[['voice-start.wav',.25]]);
  }
  for(const cue of cues){
   if(stage==='preview')q.preview(cue,assert.fail);
   else h.gesture(cue,stage==='practice');
   await settle();
   if(stage!=='live'){h.modes.shift()();await settle()}
   t.mock.timers.tick(200);await settle();
  }
  assert.deepEqual(h.levels.splice(0),samples.map(name=>[name,stage==='live' ? .25 : 1]));
  if(stage==='live')q.releaseCapture();
 }
 q.emitDelivery(event('computer','mic','receiverApplied'),assert.fail);
 await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.levels,[['voice-computer.wav',1]]);
});

test('changing to speaker during source loading blocks the pending live cue',async t=>{
 const h=harness(t),{q,event}=h;
 await q.holdCapture();q.emit(event('start','mic','captureStarted','CAPTURE_CONFIRMED'));
 h.captureRoute(null);h.audio.onReplace=()=>h.captureRoute('captureRoute');h.gesture('near');await settle();
 assert.ok(h.log.some(([action,sample])=>action==='replace'&&sample==='gesture-near.wav'));
 assert.deepEqual(h.play(),[]);assert.deepEqual(h.gear(),['near']);
});

test('a live cue stops when the media route changes and does not resume on reconnect',async t=>{
 const h=harness(t),{q,event}=h;
 await q.holdCapture();q.emit(event('start','mic','captureStarted','CAPTURE_CONFIRMED'));
 h.captureRoute(null);h.gesture('far');await settle();
 assert.deepEqual(h.play(),['gesture-far.wav']);
 h.captureRoute('captureRoute');t.mock.timers.tick(30);
 assert.ok(h.log.some(([type,sample])=>type==='pause'&&sample==='gesture-far.wav'));
 h.captureRoute(null);t.mock.timers.tick(500);await settle();
 assert.deepEqual(h.play(),['gesture-far.wav']);
});

test('a recording failure never resumes or waits for the next release',async t=>{
 const h=harness(t),{q,event}=h;
 const failure={...event('failed','old','asrEmpty'),expiresOnCapture:true};
 q.emit(failure);await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);
 await q.holdCapture();assert.ok(h.log.some(([type,sample])=>type==='pause'&&sample==='voice-failure.mp3'));
 assert.ok(h.log.some(([type])=>type==='vibrate-cancel'));
 q.releaseCapture();t.mock.timers.tick(500);await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);assert.equal(h.modes.length,0);
});

test('release invalidates held results competition, active gear and next-gesture handoff',async t=>{
 const h=harness(t),{q,event}=h;
 q.emit(event('failed','old','failure'));
 let current=true;h.gesture('far',true,()=>current);
 current=false;q.clearGesture();
 h.gesture('near');
 await settle();h.modes.shift()();await settle();
 t.mock.timers.tick(345);await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3']);
 assert.deepEqual(h.gear(),['near']);
 q.clearGesture();
 assert.deepEqual(h.log.filter(([type])=>type==='gesture-cancel'),[['gesture-cancel']]);
});

test('async playback, background and preference epochs cannot revive a gesture',async t=>{
 const h=harness(t),{q,prefs}=h;
 prefs.current.haptic=false;
 let live=true;h.gesture('near',true,()=>live);
 await settle();assert.equal(h.modes.length,1);
 live=false;q.clearGesture();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),[]);

 prefs.current.haptic=true;
 const pending=q.prepareGesture(true);
 prefs.current.haptic=false;q.clearHaptic();prefs.current.haptic=true;
 pending('far',()=>true);
 await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.gear(),[]);assert.deepEqual(h.play(),['gesture-far.wav']);
 q.clearGesture();

 h.appState.currentState='background';h.gesture('return',true);q.clear();
 h.appState.currentState='active';t.mock.timers.tick(500);await settle();
 assert.deepEqual(h.gear(),[]);assert.deepEqual(h.play(),['gesture-far.wav']);
});

test('older failure, unknown, completion and cancel retain their own routes during live capture',async t=>{
 const h=harness(t),{q,event}=h;
 await q.holdCapture();
 h.gesture('far');
 q.emit(event('failed','old-fail','failure'));
 q.emit(event('pending','old-unknown','deliveryUnknown'));
 q.emit(event('local','old-result','localCommitted'));
 q.emit(event('cancelled','new','captureCancelled'));
 q.clearGesture();
 await settle();assert.deepEqual(h.play(),[]);assert.equal(h.modes.length,0);
 for(let i=0;i<4;i++)t.mock.timers.tick(500);
 assert.deepEqual(h.vibrations(),[
  ['vibrate',[0,120,65,120]],['vibrate',[0,60,90,60,90,60]],['vibrate',[0,45,55,45]],['vibrate',[0,120,50,30]],
 ]);
 q.releaseCapture();
 for(let i=0;i<4;i++){
  await settle();h.modes.shift()();await settle();t.mock.timers.tick(500);
 }
 assert.deepEqual(h.play(),['voice-failure.mp3','voice-pending.wav','voice-success.mp3','voice-cancel.wav']);
});

test('disabled and unsupported haptics stay quiet, and practice can use sound alone',async t=>{
 const h=harness(t),{q,prefs}=h;
 prefs.current.haptic=false;prefs.current.voiceSound=false;
 h.gesture('near',true);await settle();assert.deepEqual(h.gear(),[]);assert.equal(h.modes.length,0);
 prefs.current.haptic=true;h.unsupported();h.gesture('near');assert.deepEqual(h.gear(),[]);
 prefs.current.voiceSound=true;h.gesture('return',true);await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['gesture-return.wav']);assert.deepEqual(h.gear(),[]);
});

test('Android practice reports the current system block without starting a player or suppressing haptics',async t=>{
 const h=harness(t),statuses=[];
 const practice=h.q.prepareGesture(true,status=>statuses.push(status));
 for(const block of ['ringerMuted','mediaMuted']){
  h.blockAudio(block);practice('far',()=>true);await settle();t.mock.timers.tick(300);
 }
 assert.deepEqual(statuses,['ringerMuted','mediaMuted']);
 assert.deepEqual(h.play(),[]);assert.deepEqual(h.gear(),['far','far']);assert.equal(h.modes.length,0);
 h.blockAudio(null);practice('near',()=>true);await settle();h.modes.shift()();await settle();
 t.mock.timers.tick(100);
 assert.deepEqual(h.play(),['gesture-near.wav']);assert.deepEqual(statuses,['ringerMuted','mediaMuted']);
});

test('failure preview reports the playback gate and uses the same sound as a blocked recording',async t=>{
 const h=harness(t),statuses=[];
 for(const block of ['ringerVibrate','ringerSilent','mediaMuted','noOutput']){
  h.blockAudio(block);h.q.preview('failed',status=>statuses.push(status));await settle();
 }
 assert.deepEqual(statuses,['ringerVibrate','ringerSilent','mediaMuted','noOutput']);
 assert.deepEqual(h.vibrations(),[]);
 assert.deepEqual(h.play(),[]);

 h.blockAudio(null);h.q.preview('failed',status=>statuses.push(status));await settle();
 h.blockAudio('mediaMuted');h.modes.shift()();await settle();
 assert.equal(statuses.at(-1),'mediaMuted');
 assert.deepEqual(h.play(),[]);

 h.blockAudio(null);h.q.preview('failed',status=>statuses.push(status));await settle();
 h.modes.shift()();await settle();
 t.mock.timers.tick(400);
 h.q.emitCaptureBlocked();await settle();h.modes.shift()();await settle();
 assert.deepEqual(h.play(),['voice-failure.mp3','voice-failure.mp3']);
 assert.deepEqual(h.vibrations(),[['vibrate',[0,120,65,120]]]);
});

test('normal practice release lets a started two-note cue finish and drops queued cues',async t=>{
 const h=harness(t);h.prefs.current.haptic=false;
 let held=true;
 h.gesture('far',true,()=>held);await settle();h.modes.shift()();await settle();
 h.gesture('return',true,()=>held);
 held=false;h.q.clearGesture(true);t.mock.timers.tick(300);await settle();
 assert.deepEqual(h.play(),['gesture-far.wav']);assert.equal(h.modes.length,0);
 assert.deepEqual(h.log.filter(([type])=>type==='pause'),[]);
});

for(const phase of ['mode','seek'])test('SF04 stalled '+phase+' cannot hold the mic or settle the next playback attempt',async t=>{
 const h=harness(t),{q,event}=h,path='voice-computer.wav';
 let failOld;
 if(phase==='seek')h.seeks.set(path,()=>new Promise((resolve,reject)=>{failOld=reject}));
 q.emitDelivery(event('computer','defer','receiverApplied'),assert.fail);
 await settle();const mode=h.modes.shift();
 if(phase==='seek'){mode();await settle();h.seeks.delete(path)}
 let held=false;const acquisition=q.holdCapture().then(()=>{held=true});
 t.mock.timers.tick(450);await settle();assert.equal(held,true);await acquisition;
 assert.deepEqual(h.play(),[]);
 q.releaseCapture();await settle();h.modes.shift()();await settle();
 if(phase==='seek')failOld(Error('late seek'));else mode();
 await settle();t.mock.timers.tick(100);
 assert.deepEqual(h.play(),[path]);assert.deepEqual(h.log.filter(x=>x[0]==='ended'),[['ended',path]]);
 assert.deepEqual(h.vibrations(),[]);
});
test('SF04 each result and corresponding preview is audio only in all preference combinations',async t=>{
 const h=harness(t),{q,event,prefs}=h;
 for(const haptic of [true,false])for(const voiceSound of [true,false]){
  Object.assign(prefs.current,{voiceSound,haptic});
  for(const [kind,file] of [['computer','voice-computer.wav'],['failed','voice-failure.mp3'],['pending','voice-pending.wav']]){
   for(const preview of [false,true]){
    const before=h.play().length;
    if(preview)q.preview(kind,assert.fail);
    else q.emitDelivery(event(kind,[kind,haptic,voiceSound].join('/'),'outcome'),assert.fail);
    await settle();if(voiceSound)h.modes.shift()();await settle();t.mock.timers.tick(800);
    assert.deepEqual(h.play().slice(before),voiceSound?[file]:[]);assert.deepEqual(h.vibrations(),[]);
   }
  }
 }
});

test('Android short sounds load at playback so their first preview reaches the output',async t=>{
 const h=harness(t);
 for(const [kind,file] of [['near','gesture-near.wav'],['far','gesture-far.wav'],['return','gesture-return.wav'],['cancelCandidate','gesture-cancel.wav'],['start','voice-start.wav'],['stop','voice-stop.wav']]){
  assert.ok(!h.preloaded.includes(file),'a short track can stop before its first play: '+file);
  for(let i=0;i<2;i++){
   const offset=h.log.length;
   h.q.preview(kind,assert.fail);await settle();h.modes.shift()();await settle();t.mock.timers.tick(150);
   assert.deepEqual(h.log.slice(offset).filter(([name])=>['replace','play','ended'].includes(name)),[['replace',file],['play',file],['ended',file]]);
  }
 }
});
test('SF04 a held mic explains why a preview is unavailable and never replays it',async t=>{
 const h=harness(t),hints=[];
 await h.q.holdCapture();h.q.preview('computer',reason=>hints.push(reason));h.q.releaseCapture();await settle();
 assert.deepEqual(hints,['captureBusy']);assert.deepEqual(h.vibrations(),[]);assert.equal(h.modes.length,0);
});
test('SF04 a stale terminal callback cannot contradict a proved result or repeat a cue',async t=>{
 const h=harness(t),{q,event}=h;
 for(const [kind,stage] of [['computer','receiverApplied'],['pending','receiverUnconfirmed'],['failed','receiverRejected'],['computer','duplicate']])q.emitDelivery(event(kind,'same-id',stage),assert.fail);
 await settle();h.modes.shift()();await settle();t.mock.timers.tick(500);await settle();
 assert.equal(h.modes.length,0);assert.deepEqual(h.play(),['voice-computer.wav']);assert.deepEqual(h.vibrations(),[]);
});
test('SF04 a blocked panel attempt leaves the original ID eligible for recovery feedback',async t=>{
 const h=harness(t),{q,event}=h;
 const send=async(kind,stage)=>{
  const cue=event(kind,'retained-id',stage);
  q.emitDelivery(cue,assert.fail);q.emitDelivery(cue,assert.fail);
  await settle();h.modes.shift()?.();await settle();t.mock.timers.tick(120);await settle();
 };
 await send('failed','panelBlocked');
 await send('pending','receiverUnconfirmed');
 await send('computer','receiverApplied');
 await send('failed','receiverRejected');
 assert.deepEqual(h.play(),['voice-failure.mp3','voice-pending.wav','voice-computer.wav']);
 assert.deepEqual(h.vibrations(),[]);
});
test('SF04 a finished Android track with a late end event is not replayed on release',async t=>{
 const h=harness(t),{q,event}=h;
 h.playback.set('voice-computer.wav',()=>{});
 q.emitDelivery(event('computer','A','receiverApplied'),assert.fail);
 await settle();h.modes.shift()();await settle();
 h.audio.readStatus=()=>({playbackState:'ended',currentTime:.265,duration:.265,playing:false,didJustFinish:false});
 await q.holdCapture();q.releaseCapture();await settle();
 h.modes.shift()?.();await settle();
 assert.deepEqual(h.play(),['voice-computer.wav']);assert.deepEqual(h.vibrations(),[]);
});
for(const source of ['preview','pending'])test('SF04 a stalled '+source+' cannot consume its replacement’s prepare budget',async t=>{
 const h=harness(t),{q,event}=h,hints=[];
 const cue=kind=>source==='preview'?q.preview(kind,reason=>hints.push(reason)):
  q.emitDelivery(event(kind,'A',kind==='pending'?'receiverUnconfirmed':'receiverApplied'),reason=>hints.push(reason));
 cue('pending');await settle();const resolveOld=h.modes.shift();
 t.mock.timers.tick(10);cue('computer');await settle();
 t.mock.timers.tick(590);await settle();
 t.mock.timers.tick(20);h.modes.shift()();await settle();
 resolveOld();await settle();t.mock.timers.tick(650);await settle();
 assert.deepEqual(h.play(),['voice-computer.wav']);assert.deepEqual(hints,[]);assert.deepEqual(h.vibrations(),[]);
});
