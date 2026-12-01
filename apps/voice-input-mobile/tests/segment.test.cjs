'use strict';
function run({SegmentLifecycle},check,emit){
 const test=(name,fn)=>{fn();emit(name+' PASS');};
 const id={sessionId:'s',segmentId:'seg',attemptId:'a',generation:1,connectionGeneration:1,captureLeaseId:1,documentId:'doc',documentGeneration:1,sequence:1,configVersion:'v1',identityHash:'a'.repeat(64)};
 const fixture=()=>{let time=0;const s=new SegmentLifecycle(id,{structuredFormats:['h1','h2','bold'],hardWaitMs:100});return {s,send:(type,fields={})=>s.dispatch({type,identity:id,now:++time,...fields})};};
 const snap={revision:1,throughFrame:10,text:'标题',kind:'utteranceFinal',fullSnapshot:true,speechEvidence:true};
 test('structured final waits for native stop and freeze',()=>{
  const {s,send}=fixture();send('captureStarted');send('release',{intent:'h1'});send('snapshot',snap);check(s.candidate()===null);send('captureStopped',{complete:true,lastFrame:10,frameCount:10,speechEvidence:'speech'});check(s.candidate().formatIntent==='h1');check(s.candidate().text==='标题');send('snapshot',snap);check(s.state==='READY');
 });
 test('cancel and late callbacks never become writable',()=>{
  const {s,send}=fixture();send('captureStarted');send('cancel');send('release',{intent:'h2'});send('snapshot',snap);check(s.state==='CANCELLED'&&s.candidate()===null);
 });
 test('unknown stop and foreign callbacks fail closed',()=>{
  const {s,send}=fixture();send('captureStarted');send('release',{intent:'bold'});check(s.dispatch({type:'snapshot',identity:{...id,attemptId:'foreign'},now:3,...snap})==='IGNORED_IDENTITY_OR_TIME');send('captureStopped',{complete:false,lastFrame:10,frameCount:10,speechEvidence:'unknown'});check(s.state==='NEEDS_REVIEW'&&s.candidate()===null);
 });
 test('legacy reducer still rejects new format by default',()=>{
  const s=new SegmentLifecycle(id);s.dispatch({type:'release',identity:id,now:1,intent:'h1'});check(s.state==='NEEDS_REVIEW');
 });
}
module.exports={run};
if(require.main===module){const assert=require('node:assert/strict');run(require('../../../packages/voice-input-core/segmentLifecycle'),(v,m)=>assert.ok(v,m),console.log);}
