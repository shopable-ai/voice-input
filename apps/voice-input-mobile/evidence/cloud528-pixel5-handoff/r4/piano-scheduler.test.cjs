'use strict';
// Run from the workspace with the matching isolated native source directory.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const mobile=path.resolve(process.argv[2]);
const ts=require(path.join(mobile,'node_modules/typescript'));
const src=fs.readFileSync(path.join(mobile,'src/cloud528/piano.ts'),'utf8');
const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
let now=0,id=0,enabled=true;
const timers=new Map(), played=[];
function step(target){
 for(;;){const due=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0];if(!due||due[1].at>target)break;
  now=due[1].at;timers.delete(due[0]);due[1].fn();}
 now=target;
}
const app={currentState:'active'};
const bridge={prepareCloudPiano:async()=>{played.push(['prepare',now]);return true},
 playCloudPiano:async()=>{played.push(['play',now]);return true},silenceCloudPiano:()=>played.push(['silence',now])};
const exportsObject={};
vm.runInNewContext(js,{exports:exportsObject,performance:{now:()=>now},
 setTimeout:(fn,ms)=>{timers.set(++id,{fn,at:now+ms});return id},clearTimeout:key=>timers.delete(key),
 require:name=>name==='react-native'?{AppState:app,Platform:{OS:'android'}}:{requireOptionalNativeModule:()=>bridge}});
const tune=exportsObject.createCloudPiano(()=>enabled);
const confirm=()=>tune.event({kind:'start',evidenceLevel:'CAPTURE_CONFIRMED'});
const attacks=()=>played.filter(e=>e[0]==='play').map(e=>e[1]);
tune.arm(true);step(50);tune.end(false);step(75);assert.equal(confirm(),true);assert.deepEqual(attacks(),[]);
tune.arm(true);step(100);confirm();assert.deepEqual(attacks(),[100]);
step(110);tune.move('h3');step(249);assert.deepEqual(attacks(),[100]);step(250);assert.deepEqual(attacks(),[100,250]);
tune.move('h3');step(390);assert.deepEqual(attacks(),[100,250]);
tune.move('h2');step(500);assert.deepEqual(attacks(),[100,250,460]);
tune.move('plain');step(620);assert.deepEqual(attacks(),[100,250,460,610]);
tune.move('todo');step(650);tune.move('cancel');assert.deepEqual(played.at(-1),['silence',650]);step(790);assert.deepEqual(attacks(),[100,250,460,610]);
tune.end(true);tune.arm(true);confirm();step(801);tune.move('h3');tune.end(false);step(1020);assert.deepEqual(attacks(),[100,250,460,610,790]);
assert.equal(tune.event({kind:'stop'}),true);assert.equal(tune.event({kind:'local'}),true);assert.equal(tune.event({kind:'computer'}),false);
enabled=false;tune.arm(true);confirm();step(2000);assert.deepEqual(attacks(),[100,250,460,610,790]);
console.log('Passed native controller timing, release, cancellation, sound preference, and delivery separation.');

