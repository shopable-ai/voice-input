'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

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
