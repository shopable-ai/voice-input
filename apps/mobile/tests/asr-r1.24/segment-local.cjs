'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const {LocalDraftJournal}=require('../../src/services/localDraftJournal.js');
const {SegmentLifecycle}=require('../../src/services/segmentLifecycle.js');
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
function use(fn){const db=new DatabaseSync(':memory:');try{const j=new LocalDraftJournal(db,sha);j.createDocument('doc');fn(j);}finally{db.close();}}
function fixture(j,id,opts={}){
 const row=j.reserve('doc',id,sha(id));const identity={sessionId:'s',segmentId:id,attemptId:id+'-attempt',generation:1,connectionGeneration:row.seq,captureLeaseId:row.seq,documentId:'doc',documentGeneration:row.generation,sequence:row.seq,configVersion:'v1',identityHash:row.identity_hash};
 const seg=new SegmentLifecycle(identity,{hardWaitMs:100,...opts});let now=0;
 const send=(type,extra={},t=++now)=>{now=t;return seg.dispatch({type,identity,now,...extra});};
 const snap=(text,revision=1,kind='utteranceFinal',throughFrame=10,extra={},t)=>send('snapshot',{text,revision,kind,throughFrame,fullSnapshot:true,...extra},t);
 const stop=(speechEvidence='speech',lastFrame=10,extra={})=>send('captureStopped',{speechEvidence,lastFrame,frameCount:lastFrame,complete:true,...extra});
 const ready=(text='A')=>{send('captureStarted');send('release',{intent:'plain'});stop();snap(text);};
 return {seg,send,snap,stop,ready,identity,row};
}
function test(id,fn){use(fn);console.log(id+' PASS [normalized adapter fixture + production segment/real SQLite]');}
console.log('Node '+process.version+'; normalized fixtures, real SQLite; no provider or native capture');
test('T01/T04 release then final; duplicate commit',j=>{
 const a=fixture(j,'a');a.send('captureStarted');a.send('release',{intent:'plain'});a.stop();assert.equal(a.seg.commitTo(j).status,'not-ready');a.snap('A');assert.equal(a.seg.state,'READY');a.snap('A');a.send('release',{intent:'plain'});assert.equal(a.seg.commitTo(j).status,'committed');a.seg.commitTo(j);assert.equal(j.document('doc').body,'A');assert.equal(j.document('doc').revision,1);
});
test('T02/T28 early final and release before start ack',j=>{
 const a=fixture(j,'a');a.snap('early');a.send('release',{intent:'plain'});a.stop();assert.equal(a.seg.commitTo(j).status,'not-ready');a.send('captureStarted');assert.equal(a.seg.state,'READY');a.seg.commitTo(j);assert.equal(j.document('doc').body,'early');
});
test('T03/T07 normalized full revisions only; stale revision ignored',j=>{
 const a=fixture(j,'a');a.send('captureStarted');a.snap('错误',1,'partial',5);a.snap('修正',2,'partial',8);a.snap('旧',1,'partial',5);a.send('release',{intent:'plain'});a.stop();a.snap('最终',3);a.seg.commitTo(j);assert.equal(j.document('doc').body,'最终');
});
test('T05/T06/T24 independent identity and order; same text twice',j=>{
 const a=fixture(j,'a'),b=fixture(j,'b');a.send('captureStarted');a.send('release',{intent:'plain'});a.stop();b.ready('相同');assert.equal(b.seg.commitTo(j).status,'sequence-blocked');assert.equal(b.send('snapshot',{identity:a.identity,text:'wrong',revision:5,kind:'utteranceFinal',fullSnapshot:true,throughFrame:10}),'IGNORED_IDENTITY_OR_TIME');a.snap('相同');a.seg.commitTo(j);b.seg.commitTo(j);assert.equal(j.document('doc').body,'相同\n\n相同');
});
test('T08/T10/T11/T13/T14 cancellation, empty and error cannot delete',j=>{
 const a=fixture(j,'a');a.ready('keep');a.seg.commitTo(j);
 for(const [id,kind] of [['b','spoken'],['c','empty'],['d','error'],['e','cancel'],['f','spoken-empty']]){
  const s=fixture(j,id);s.send('captureStarted');s.send('release',{intent:'up'});
  if(kind==='spoken'){s.snap('cancel');s.stop();assert.equal(s.seg.state,'CANCELLED');}
  if(kind==='empty'){s.stop('unknown');s.snap('');assert.equal(s.seg.state,'NEEDS_REVIEW');}
  if(kind==='error'){s.send('error');assert.equal(s.seg.state,'FAILED');}
  if(kind==='cancel'){s.send('cancel');assert.equal(s.seg.state,'CANCELLED');}
  if(kind==='spoken-empty'){s.stop('speech');s.snap('');assert.equal(s.seg.state,'CANCELLED');}
  assert.equal(s.seg.commitTo(j).status,'not-ready');assert.equal(j.document('doc').body,'keep');
 }
});
test('T12/T51 exact hard deadline, late candidate only; ready wins before deadline',j=>{
 const a=fixture(j,'a');a.send('captureStarted');a.send('release',{intent:'plain'},10);a.stop();a.snap('late',1,'utteranceFinal',10,{},110);assert.equal(a.seg.state,'NEEDS_REVIEW');assert.equal(a.seg.lateSnapshot.text,'late');assert.equal(a.seg.persistReviewTo(j).status,'review-saved');assert.equal(j.operation('a').review_text,'late');assert.equal(a.seg.commitTo(j).status,'not-ready');
 j.skip({operationId:'a',documentId:'doc',documentGeneration:a.row.generation,identityHash:a.row.identity_hash});const b=fixture(j,'b');b.send('captureStarted');b.send('release',{intent:'plain'},10);b.stop();b.snap('on-time',1,'utteranceFinal',10,{},109);b.send('deadline',{},111);assert.equal(b.seg.state,'READY');b.seg.commitTo(j);assert.equal(j.document('doc').body,'on-time');
});
test('T49 chunk and early final cannot truncate later frames',j=>{
 const a=fixture(j,'a');a.send('captureStarted');a.snap('clause',1,'chunkFinal',4);a.snap('early final',2,'utteranceFinal',5);a.send('release',{intent:'plain'});a.stop('speech',10);assert.equal(a.seg.commitTo(j).status,'not-ready');a.snap('whole',3,'utteranceFinal',10);a.seg.commitTo(j);assert.equal(j.document('doc').body,'whole');
});
test('T50 conflicting revision and unverified raw delta fail closed',j=>{
 const a=fixture(j,'a');a.send('captureStarted');a.snap('A',1,'partial',2);a.snap('B',1,'partial',2);assert.equal(a.seg.state,'NEEDS_REVIEW');const b=fixture(j,'b');b.send('snapshot',{text:'raw delta',revision:1,kind:'partial',throughFrame:2,fullSnapshot:false});assert.equal(b.seg.state,'NEEDS_REVIEW');assert.equal(j.document('doc').body,'');
});
test('T56 missing frames/silence proof; undo disabled by default',j=>{
 const a=fixture(j,'a');a.ready('keep');a.seg.commitTo(j);
 const b=fixture(j,'b');b.send('captureStarted');b.send('release',{intent:'up'});b.stop('silence',10,{frameCount:9});b.snap('',1,'verifiedSilence',10,{silenceProofHash:sha('fixture')});assert.equal(b.seg.state,'NEEDS_REVIEW');
 const c=fixture(j,'c');c.send('captureStarted');c.send('release',{intent:'up'});c.stop('silence');c.snap('',1,'verifiedSilence',10,{silenceProofHash:sha('fixture')});assert.equal(c.seg.state,'NEEDS_REVIEW');assert.equal(c.seg.reason,'silence-undo-disabled');assert.equal(j.document('doc').body,'keep');
});
test('T09/T56 trusted fixture only: anchored undo with database journal',j=>{
 const a=fixture(j,'a');a.ready('A');a.seg.commitTo(j);const b=fixture(j,'b',{allowVerifiedSilenceUndo:true});b.send('captureStarted');b.send('release',{intent:'up'});b.stop('silence');b.snap('',1,'verifiedSilence',10,{silenceProofHash:sha('fixture-proof-not-mic')});assert.equal(b.seg.state,'UNDO_READY');b.seg.commitTo(j);assert.equal(j.document('doc').body,'');assert.equal(j.operation('a').status,'UNDONE');
});
test('T52 old generation READY cannot append after clear; cancel wins before commit',j=>{
 const a=fixture(j,'a');a.ready('A');const d=j.document('doc');j.clear('doc',d.generation,d.revision);assert.equal(a.seg.commitTo(j).status,'needs-review');const b=fixture(j,'b');b.ready('B');b.send('cancel');assert.equal(b.seg.commitTo(j).status,'not-ready');assert.equal(j.document('doc').body,'');
});
test('T56 stale speech evidence cancels pending undo, even older revision',j=>{
 const a=fixture(j,'a');a.ready('keep');a.seg.commitTo(j);const b=fixture(j,'b',{allowVerifiedSilenceUndo:true});b.send('captureStarted');b.send('release',{intent:'up'});b.stop('silence');b.snap('',3,'verifiedSilence',10,{silenceProofHash:sha('fixture')});assert.equal(b.seg.state,'UNDO_READY');b.snap('speech',1,'partial',5);assert.equal(b.seg.state,'CANCELLED');assert.equal(b.seg.commitTo(j).status,'not-ready');assert.equal(j.document('doc').body,'keep');
});
test('T50 coverage regression rejected; review retained separately',j=>{
 const a=fixture(j,'a');a.send('captureStarted');a.snap('first',1,'partial',8);a.snap('bad',2,'partial',4);assert.equal(a.seg.reason,'coverage-regression');assert.equal(a.seg.persistReviewTo(j).status,'review-saved');assert.equal(j.operation('a').review_text,'first');assert.equal(j.document('doc').body,'');
});
console.log('13/13 normalized segment + SQLite scenarios passed; real ASR/PCM/RN and gesture mapping remain unverified.');
