'use strict';
function run({FORMATS,downThreshold,classify,clampKnob,renderAppend},check,emit){
 const test=(name,fn)=>{fn();emit(name+' PASS');};
 test('12 gesture outcomes',()=>{
  const vectors=[[0,0,'plain'],[-80,0,'h1'],[-40,0,'h2'],[40,0,'h3'],[80,0,'h4'],[0,40,'nl'],[0,100,'nn'],[-40,-40,'list'],[40,-40,'todo'],[-40,40,'quote'],[40,40,'bold'],[0,-40,'cancel']];
  check(FORMATS.length===12);
  for(const [x,y,f] of vectors)check(classify(x,y)===f,f);
 });
 test('entry, exit and distance hysteresis',()=>{
  check(classify(27,0)==='plain');check(classify(28,0)==='h3');check(classify(23,0,'h3')==='h3');check(classify(22,0,'h3')==='plain');
  check(classify(74,0)==='h3');check(classify(75,0)==='h4');check(classify(67,0,'h4')==='h4');check(classify(66,0,'h4')==='h3');
  check(classify(0,99)==='nl');check(classify(0,100)==='nn');check(classify(0,92,'nn')==='nn');check(classify(0,91,'nn')==='nl');
 });
 test('short screen, far LF, hysteresis, release frame and return to center',()=>{
  check(downThreshold(500)===100&&downThreshold(48)===56&&downThreshold(NaN)===100);
  const threshold=downThreshold(76.8);
  check(threshold===68);
  let f='plain';
  for(const [dx,dy,expected] of [[0,66,'nl'],[0,68,'nn'],[0,60,'nn'],[0,59,'nl'],[0,68,'nn'],[70,0,'h3'],[0,15,'plain'],[0,-50,'cancel']]){
   f=classify(dx,dy,f,threshold);check(f===expected,expected);
  }
 });
 test('direction hysteresis and knob bounds',()=>{
  const at=a=>[50*Math.cos(a*Math.PI/180),50*Math.sin(a*Math.PI/180)];
  check(classify(...at(25),'h3')==='h3');check(classify(...at(28),'h3')==='bold');
  const p=clampKnob(200,150,80);check(Math.abs(Math.hypot(p.x,p.y)-80)<1e-8);check(classify(200,150)==='bold');
 });
 test('all 11 write formats, syntax escaping and separators',()=>{
  const outputs={plain:' 文',h1:'\n\n# 文\n',h2:'\n\n## 文\n',h3:'\n\n### 文\n',h4:'\n\n#### 文\n',nl:'文\n',nn:'文\n\n',list:'\n- 文\n',todo:'\n- [ ] 文\n',quote:'\n> 文\n',bold:' **文**'};
  for(const [k,v] of Object.entries(outputs))check(renderAppend('A',k,'文')===v,k);
  check(renderAppend('','h2','*内容*')==='## \\*内容\\*\n');check(renderAppend('A\n','list','文')==='- 文\n');
  let rejected=false;try{renderAppend('A','cancel','文')}catch{rejected=true}check(rejected);
 });
}
module.exports={run};
if(require.main===module){const assert=require('node:assert/strict');run(require('../../../packages/voice-input-core/gesture'),(v,m)=>assert.ok(v,m),console.log);}
