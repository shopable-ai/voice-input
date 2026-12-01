// Baseline defect reproduction only. Real TS source, fake sockets/timers/recorder.
// Run at repo root: NODE_PATH="$(npm root -g)" node apps/prototype-preview/tests/asr-r1.23/probe_mobile_source.cjs
// Or install the mobile package's TypeScript dependency. No mic, network, or OS injection.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../../../..');
const mobileRequire = createRequire(path.join(root, 'apps/mobile/package.json'));
const ts = mobileRequire('typescript');
const quiet = { log(){}, warn(){}, error(){} };
function load(name, expected, globals, requireMock) {
  const source = fs.readFileSync(path.join(root, 'apps/mobile/src/services', name + '.ts'));
  const blob = crypto.createHash('sha1').update(`blob ${source.length}\0`).update(source).digest('hex');
  assert.equal(blob, expected, 'This is a baseline probe; use the pinned source, not modified code');
  const output = ts.transpileModule(source.toString('utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const exports = {};
  vm.runInNewContext(output, {exports, require:requireMock, console:quiet, ...globals});
  return exports[name];
}
const wsBlob = '903ac976b64b7dac7540423388a06d8a67859960';
const audioBlob = 'caac39cd9247af13ec6349f0bfe3938c89888dac';
function wsFixture() {
  const sockets=[], timeouts=new Map(), intervals=new Map(); let next=0;
  class Socket {
    static OPEN=1;
    constructor(){this.readyState=0;this.sent=[];sockets.push(this)}
    send(x){assert.equal(this.readyState,1);this.sent.push(x)}
    open(){this.readyState=1;this.onopen?.()}
    close(){this.readyState=3} // onclose is delivered asynchronously by the fixture
    closed(){this.readyState=3;this.onclose?.()}
    message(x){this.onmessage?.({data:JSON.stringify(x)})}
  }
  const add=(map,fn)=>{const id=++next;map.set(id,fn);return id};
  const Service=load('WebSocketService',wsBlob,{WebSocket:Socket,setTimeout:f=>add(timeouts,f),clearTimeout:i=>timeouts.delete(i),setInterval:f=>add(intervals,f),clearInterval:i=>intervals.delete(i)},()=>{throw Error('unexpected require')});
  const service=new Service({url:'ws://fixture.invalid',mode:'online',chunkSize:[5,10,5],chunkInterval:10,audioFs:16000});
  return {service,sockets,timeouts,intervals,runTimers(){for(const [id,fn] of [...timeouts]){timeouts.delete(id);fn()}}};
}
function audioFixture() {
  const starts=[]; let stopCalls=0, listener; let failStop=false;
  class Recorder {
    startRecorder(){return new Promise(resolve=>starts.push(resolve))}
    async stopRecorder(){stopCalls++;if(failStop)throw Error('fixture stop failure');return 'fixture.wav'}
    addRecordBackListener(cb){listener=cb}
    removeRecordBackListener(){listener=undefined}
  }
  const Service=load('AudioService',audioBlob,{},name=>{
    if(name==='react-native')return {Platform:{OS:'android'}};
    if(name==='react-native-audio-recorder-player')return {__esModule:true,default:Recorder,AudioEncoderAndroidType:{AAC:1},AudioSourceAndroidType:{MIC:1}};
    throw Error('unexpected require '+name);
  });
  const service=new Service({sampleRate:16000,channels:1,encoding:16});
  return {service,starts,get stopCalls(){return stopCalls},emit(){listener?.({currentPosition:100,currentMetering:-20})},failStop(){failStop=true}};
}
const tests=[];
function probe(id,label,fn){tests.push([id,label,fn])}
probe('S01','empty terminal dropped',async()=>{const f=wsFixture();let received=0;f.service.onResult(()=>received++);const p=f.service.connect();f.sockets[0].open();await p;f.sockets[0].message({text:'',is_final:true});return received===0});
probe('S02','concurrent connect creates two sockets',async()=>{const f=wsFixture();const a=f.service.connect(),b=f.service.connect();f.sockets[0].open();f.sockets[1].open();await Promise.all([a,b]);return f.sockets.length===2&&f.sockets[0].sent.length===0&&f.sockets[1].sent.length===1});
probe('S03','stale socket result reaches current callback',async()=>{const f=wsFixture(),seen=[];f.service.onResult(x=>seen.push(x.text));const a=f.service.connect(),b=f.service.connect();f.sockets[1].open();f.sockets[0].open();await Promise.all([a,b]);f.sockets[0].message({text:'old',is_final:true});return seen.join()==='old'});
probe('S04','explicit close schedules reconnect',async()=>{const f=wsFixture();const p=f.service.connect();f.sockets[0].open();await p;f.service.close();f.sockets[0].closed();f.runTimers();return f.sockets.length===2});
probe('S05','old close invalidates newer open socket state',async()=>{const f=wsFixture();const a=f.service.connect(),b=f.service.connect();f.sockets[0].open();f.sockets[1].open();await Promise.all([a,b]);f.sockets[0].closed();return f.sockets[1].readyState===1&&!f.service.getState().connected});
probe('S06','concurrent open leaks heartbeat after close',async()=>{const f=wsFixture();const a=f.service.connect(),b=f.service.connect();f.sockets[0].open();f.sockets[1].open();await Promise.all([a,b]);f.service.close();return f.intervals.size===1});
probe('S07','disconnected audio/end silently return undefined',()=>{const f=wsFixture();return f.service.sendAudioData(new ArrayBuffer(2))===undefined&&f.service.sendEndSignal()===undefined&&f.sockets.length===0});
probe('S08','stop before start completion leaves recording active',async()=>{const f=audioFixture();const p=f.service.startRecording();await f.service.stopRecording();f.starts[0]('fixture.wav');await p;return f.stopCalls===0&&f.service.getState().isRecording});
probe('S09','dispose before start completion leaves recording active',async()=>{const f=audioFixture();const p=f.service.startRecording();f.service.dispose();f.starts[0]('fixture.wav');await p;return f.stopCalls===0&&f.service.getState().isRecording});
probe('S10','concurrent starts call native recorder twice',async()=>{const f=audioFixture();const a=f.service.startRecording(),b=f.service.startRecording();f.starts.forEach(resolve=>resolve('fixture.wav'));await Promise.all([a,b]);return f.starts.length===2});
probe('S11','recording callback emits no PCM',async()=>{const f=audioFixture();let chunks=0;f.service.onAudioData(()=>chunks++);const p=f.service.startRecording();f.starts[0]('fixture.wav');await p;f.emit();return chunks===0&&f.service.getState().currentTime===100});
probe('S12','stop failure leaves capture state active',async()=>{const f=audioFixture();const p=f.service.startRecording();f.starts[0]('fixture.wav');await p;f.failStop();await assert.rejects(f.service.stopRecording());return f.service.getState().isRecording&&f.stopCalls===1});
(async()=>{console.log(`Node ${process.version}; TypeScript ${ts.version}`);console.log(`WebSocketService blob ${wsBlob}\nAudioService blob ${audioBlob}`);let n=0;for(const [id,label,fn] of tests){const observed=await fn();console.log(`${id} ${observed?'REPRODUCED':'NOT_REPRODUCED'} ${label}`);if(observed)n++}console.log(`${n}/${tests.length} baseline defects reproduced; 0 production acceptance claims`);if(n!==tests.length)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=1});
