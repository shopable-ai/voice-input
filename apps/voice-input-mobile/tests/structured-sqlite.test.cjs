'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {LocalDraftJournal}=require('../../../packages/voice-input-core/localDraftJournal');
const {renderAppend}=require('../../../packages/voice-input-core/gesture');
const sha=s=>createHash('sha256').update(s).digest('hex');
const folder=mkdtempSync(join(tmpdir(),'vi-structured-'));
let db;
try{
 const open=()=>{db=new DatabaseSync(join(folder,'draft.sqlite'));return new LocalDraftJournal(db,sha,{render:renderAppend});};
 let j=open();j.createDocument('doc');
 const add=(id,format,text)=>{const r=j.reserve('doc',id,sha(id));const input={operationId:id,documentId:'doc',documentGeneration:r.generation,identityHash:r.identity_hash,formatIntent:format,text,finalRevision:1};assert.equal(j.append(input).status,'committed');assert.equal(j.append(input).status,'duplicate');return input;};
 const a=add('a','h1','目标');add('b','list','同文');add('c','list','同文');assert.equal(j.document('doc').body,'# 目标\n- 同文\n- 同文\n');
 assert.throws(()=>j.append({...a,text:'冲突'}),/operation-replay-conflict/);
 assert.equal(db.prepare("SELECT count(*) n FROM vi_voice_snapshot").get().n,3);
 assert.equal(db.prepare("SELECT raw_text FROM vi_voice_snapshot WHERE operation_id='a'").get().raw_text,'目标');
 db.close();j=open();const d=j.document('doc');assert.equal(d.body,'# 目标\n- 同文\n- 同文\n');
 const r=j.reserve('doc','d',sha('d'));db.exec("CREATE TRIGGER fail_snapshot BEFORE INSERT ON vi_voice_snapshot BEGIN SELECT RAISE(ABORT,'injected'); END");
 assert.throws(()=>j.append({operationId:'d',documentId:'doc',documentGeneration:r.generation,identityHash:r.identity_hash,formatIntent:'bold',text:'失败',finalRevision:1}));
 assert.equal(j.document('doc').body,d.body);assert.equal(j.operation('d').status,'PENDING');
 db.exec('DROP TRIGGER fail_snapshot');j.clear('doc',d.generation,d.revision);
 assert.equal(db.prepare("SELECT count(*) n FROM vi_voice_snapshot").get().n,0);assert.equal(j.document('doc').body,'');
 console.log('structured SQLite replay, same text, reopen, rollback, clear PASS');
}finally{db?.close();rmSync(folder,{recursive:true,force:true});}
