'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {LocalDraftJournal}=require('../../src/services/localDraftJournal.js');
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
const input=(row,extra={})=>({operationId:row.id,documentId:row.doc_id,documentGeneration:row.generation,identityHash:row.identity_hash,...extra});
const append=(j,row,text='同一句')=>j.append(input(row,{text,formatIntent:'plain',finalRevision:1}));
function fixture(file=':memory:'){const db=new DatabaseSync(file);return {db,j:new LocalDraftJournal(db,sha)};}
function test(id,fn){fn();console.log(id+' PASS [real SQLite, platform-neutral production journal]');}
function use(fn){const f=fixture();try{fn(f.j,f.db);}finally{f.db.close();}}
use((_j,db)=>console.log('Node '+process.version+'; SQLite '+db.prepare('SELECT sqlite_version() AS v').get().v));
test('T04/T05 duplicate ID once, equal text distinct IDs twice',()=>use(j=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a')),b=j.reserve('d','b',sha('b'));
 assert.equal(append(j,a).status,'committed');assert.equal(append(j,a).status,'duplicate');assert.equal(append(j,b).status,'committed');assert.equal(j.document('d').body,'同一句\n\n同一句');assert.equal(j.document('d').revision,2);
}));
test('T06/T23 durable head ordering, independent documents',()=>use(j=>{
 j.createDocument('d');j.createDocument('e');const a=j.reserve('d','a',sha('a')),b=j.reserve('d','b',sha('b')),c=j.reserve('e','c',sha('c'));
 assert.throws(()=>append(j,b),/sequence-blocked/);assert.equal(append(j,c,'other').status,'committed');j.skip(input(a));append(j,b,'B');assert.equal(j.document('d').body,'B');assert.equal(j.document('e').body,'other');
}));
test('T21 local analogue: same operation changed payload or identity rejected',()=>use(j=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a'));append(j,a,'A');assert.throws(()=>append(j,a,'B'),/replay-conflict/);assert.throws(()=>j.reserve('d','a',sha('changed')),/id-conflict/);assert.equal(j.document('d').body,'A');
}));
test('T22/P03 manual edit protects undo anchor even when suffix is unchanged',()=>use(j=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a'));append(j,a,'A');const u=j.reserve('d','u',sha('u'));const d=j.document('d');j.edit('d',d.generation,d.revision,'manualA');assert.throws(()=>j.undo(input(u,{verifiedSilence:true,silenceProofHash:sha('fixture-proof')})),/anchor-conflict/);assert.equal(j.document('d').body,'manualA');
}));
test('T52 clear invalidates pending old generation and preserves tombstone',()=>use(j=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a'));const d=j.document('d');j.clear('d',d.generation,d.revision);assert.equal(j.operation('a').status,'INVALIDATED');assert.throws(()=>append(j,a),/replay-conflict/);assert.throws(()=>j.reserve('d','a',sha('a')),/id-conflict/);const b=j.reserve('d','b',sha('b'));assert.equal(b.generation,2);append(j,b,'B');assert.equal(j.document('d').body,'B');
}));
test('T54 explicit skip then new operation; old skipped ID cannot append',()=>use(j=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a')),b=j.reserve('d','b',sha('b'));j.skip(input(a));append(j,b,'B');assert.throws(()=>append(j,a,'A'),/replay-conflict/);const recovered=j.reserve('d','recovered-a',sha('new-a'));append(j,recovered,'A');assert.equal(j.document('d').body,'B\n\nA');
}));
test('T56 missing silence proof rejected; anchored undo exactly once',()=>use(j=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a')),b=j.reserve('d','b',sha('b'));append(j,a,'A');append(j,b,'B');const u=j.reserve('d','u',sha('u'));assert.throws(()=>j.undo(input(u)),/silence-proof-required/);const proof={verifiedSilence:true,silenceProofHash:sha('fixture-proof')};assert.equal(j.undo(input(u,proof)).status,'committed');assert.equal(j.undo(input(u,proof)).status,'duplicate');assert.equal(j.document('d').body,'A');assert.equal(j.operation('b').status,'UNDONE');assert.equal(append(j,b,'B').status,'duplicate');assert.equal(j.document('d').body,'A');
}));
test('T30 local DB rollback after document update before journal update',()=>use((j,db)=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a'));db.exec("CREATE TRIGGER fail_op BEFORE UPDATE ON vi_operation WHEN NEW.status='COMMITTED' BEGIN SELECT RAISE(ABORT,'fixture crash window'); END");assert.throws(()=>append(j,a,'A'),/fixture crash window/);assert.equal(j.document('d').body,'');assert.equal(j.document('d').revision,0);assert.equal(j.operation('a').status,'PENDING');db.exec('DROP TRIGGER fail_op');append(j,a,'A');assert.equal(j.document('d').body,'A');
}));
test('T25/T36 local analogue: file DB reopen preserves pending and applied records',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vi-journal-'));const file=path.join(dir,'draft.sqlite');let db;
 try{let f=fixture(file);db=f.db;f.j.createDocument('d');const a=f.j.reserve('d','a',sha('a')),b=f.j.reserve('d','b',sha('b'));append(f.j,a,'A');db.close();db=null;f=fixture(file);db=f.db;assert.equal(f.j.document('d').body,'A');assert.equal(f.j.operation('b').status,'PENDING');assert.equal(append(f.j,a,'A').status,'duplicate');append(f.j,b,'B');assert.equal(f.j.document('d').body,'A\n\nB');}finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('T55 local analogue: pending backpressure does not evict applied IDs',()=>use(j=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a'));append(j,a,'A');for(let i=0;i<32;i++)j.reserve('d','pending-'+i,sha('pending-'+i));assert.throws(()=>j.reserve('d','overflow',sha('overflow')),/pending-capacity/);assert.equal(append(j,a,'A').status,'duplicate');assert.equal(j.document('d').body,'A');
}));
test('T12/T54 review candidate persists separately and clears on invalidation',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vi-review-'));const file=path.join(dir,'draft.sqlite');let db;
 try{let f=fixture(file);db=f.db;f.j.createDocument('d');const a=f.j.reserve('d','a',sha('a'));f.j.saveReview(input(a,{text:'review',revision:2,reason:'final-deadline'}));assert.equal(f.j.document('d').body,'');assert.throws(()=>f.j.saveReview(input(a,{text:'conflict',revision:2,reason:'final-deadline'})),/revision-conflict/);db.close();db=null;f=fixture(file);db=f.db;assert.equal(f.j.operation('a').review_text,'review');const d=f.j.document('d');f.j.clear('d',d.generation,d.revision);assert.equal(f.j.operation('a').review_text,null);assert.equal(f.j.operation('a').status,'INVALIDATED');}finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('T54 reviewed operation cannot commit; skip/new ID only; clear purges review text',()=>use(j=>{
 j.createDocument('d');const a=j.reserve('d','a',sha('a'));j.saveReview(input(a,{text:'review',revision:1,reason:'deadline'}));assert.throws(()=>append(j,a,'review'),/review-requires-new-operation/);assert.throws(()=>j.undo(input(a,{verifiedSilence:true,silenceProofHash:sha('fixture')})),/review-requires-new-operation/);j.skip(input(a));const b=j.reserve('d','b',sha('b'));append(j,b,'review');const d=j.document('d');j.clear('d',d.generation,d.revision);assert.equal(j.operation('a').review_text,null);assert.equal(j.operation('a').status,'SKIPPED');assert.equal(j.document('d').body,'');
}));
console.log('12/12 real SQLite journal scenarios passed. No native RN adapter, mic, provider or OS effects verified.');
