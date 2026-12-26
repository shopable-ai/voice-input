'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {transpile, ModuleKind}=require('typescript');

const worklet=fs.readFileSync(path.join(__dirname,'../public/voice-input-pcm-worklet.js'),'utf8');
for(const inputRate of [16000,44100,48000]){
 const messages=[];
 let Processor;
 class AudioWorkletProcessor {
  port={postMessage(data){messages.push(data==='stopped'?data:Buffer.from(data));}};
 }
 vm.runInNewContext(worklet,{AudioWorkletProcessor,sampleRate:inputRate,registerProcessor(name,processor){
  assert.equal(name,'voice-input-pcm');
  Processor=processor;
 }});
 const processor=new Processor();
 const sourceFrames=Math.floor(inputRate*.095);
 const audio=new Float32Array(sourceFrames).fill(-.5);
 for(let i=0;i<sourceFrames;i+=128)processor.process([[audio.subarray(i,i+128)]]);
 assert.equal(messages.length,1);
 assert.equal(messages[0].length,1920);
 processor.port.onmessage({data:'stop'});
 assert.equal(messages.length,3);
 assert.equal(messages[2],'stopped');
 assert.equal(messages[0].length+messages[1].length,2*Math.floor(sourceFrames*16000/inputRate));
 for(const chunk of messages.slice(0,-1))for(let offset=0;offset<chunk.length;offset+=2){
  assert.equal(chunk.readInt16LE(offset),-16384);
 }
 processor.process([[audio]]);
 processor.port.onmessage({data:'stop'});
 assert.equal(messages.length,3);
}
console.log('browser PCM conversion at 16/44.1/48 kHz, short tail and stop: PASS');

const activitySource=fs.readFileSync(path.join(__dirname,'../src/browserPcmActivity.ts'),'utf8');
const activityModule={exports:{}};
vm.runInNewContext(transpile(activitySource,{module:ModuleKind.CommonJS}),{exports:activityModule.exports});
const {BrowserPcmActivity}=activityModule.exports;
function signal(detector, amplitudes){
 const wave=new ArrayBuffer(amplitudes.length*320*2), view=new DataView(wave);
 for(let i=0;i<amplitudes.length*320;i++){
  view.setInt16(i*2,400+Math.round(amplitudes[Math.floor(i/320)]*Math.sin(2*Math.PI*i/40)),true);
 }
 // Do not align transport chunks to the activity windows.
 for(let offset=0;offset<wave.byteLength;offset+=558)detector.observe(wave.slice(offset,offset+558));
 return detector.isQuiet;
}
assert.equal(signal(new BrowserPcmActivity(),Array(60).fill(0)),true,'DC-only capture');
assert.equal(signal(new BrowserPcmActivity(),[...Array(9).fill(1300),...Array(51).fill(10)]),true,'short loud burst');
assert.equal(signal(new BrowserPcmActivity(),[10,10, ...Array(10).fill(100), ...Array(48).fill(10)]),false,'quiet sustained signal');
assert.equal(signal(new BrowserPcmActivity(),[0,100,100]),false,'very short audible interjection');
console.log('browser PCM quiet floor, short bursts, quiet signal and split windows: PASS');
