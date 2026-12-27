'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {hash,snapshot,append,inverse}=require('./core.cjs');
test('Yulian display names keep the existing extension and command IDs',()=>{
  const manifest=require('./package.json');
  assert.equal(manifest.publisher+'.'+manifest.name,'shopable-ai.voice-input-editor-adapter');
  assert.equal(manifest.displayName,'Yulian Editor Adapter');
  assert.equal(manifest.description,'Explicit local document binding for Yulian Receiver');
  assert.deepEqual(manifest.contributes.commands,[
    {command:'voiceInput.bind',title:'Yulian: Bind Current Editor'},
    {command:'voiceInput.unbind',title:'Yulian: Unbind Editor'}
  ]);
});
function target(initial=''){let text=initial,revision=1,valid=true,calls=0;return {read:()=>valid?{text,revision}:null,readProof:()=>({text,revision}),valid:()=>valid,insert:async(b,p)=>{calls++;text+=p;revision++;return true;},remove:async(b,start)=>{calls++;text=text.slice(0,start);revision++;return true;},invalidate:()=>{valid=false},calls:()=>calls};}
function d(payload){return {payload,payloadHash:hash(payload)};}
test('three distinct append operations preserve exact Unicode Markdown and same text',async()=>{const t=target('prefix\n');let s=snapshot('prefix\n',1);for(const p of ['# 中文 🕊\n','- English **bold**\n','- English **bold**\n']){const r=await append(t,s,d(p),()=>true);assert.equal(r.state,'APPLIED');s=r;}assert.equal(t.readProof().text,'prefix\n# 中文 🕊\n- English **bold**\n- English **bold**\n');assert.equal(t.calls(),3);});
test('changed revision, lost authorization, invalid hash and CRLF fail before effect',async()=>{const t=target('a');for(const [s,p,a] of [[snapshot('a',2),d('b'),true],[snapshot('a',1),d('b'),false],[snapshot('a',1),{payload:'b',payloadHash:'bad'},true],[snapshot('a',1),d('b\r\n'),true]])assert.equal((await append(t,s,p,()=>a)).state,'NOT_APPLIED');t.invalidate();assert.equal((await append(t,snapshot('a',1),d('b'),()=>true)).state,'NOT_APPLIED');assert.equal(t.calls(),0);});
test('unproven, false, thrown or changed post-edit is UNKNOWN',async()=>{for(const insert of [async()=>false,async()=>{throw Error('lost')},async()=>true]){const t=target('a');t.insert=insert;assert.equal((await append(t,snapshot('a',1),d('b'),()=>true)).state,'UNKNOWN');}});
test('inverse deletes only the proved exact suffix and checks prefix',async()=>{const t=target('用户内容🕊\n');const before=t.readProof(),p='语音 **段**\n';const a=await append(t,snapshot(before.text,before.revision),d(p),()=>true);assert.equal(a.state,'APPLIED');assert.equal((await inverse(t,a,d(p),hash('wrong'),()=>true)).state,'NOT_APPLIED');assert.equal(t.calls(),1);const r=await inverse(t,a,d(p),hash(before.text),()=>true);assert.equal(r.state,'APPLIED');assert.equal(t.readProof().text,before.text);assert.equal(t.calls(),2);assert.equal((await inverse(t,a,d(p),hash(before.text),()=>true)).state,'NOT_APPLIED');});
