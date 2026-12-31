'use strict';
// Reproduces a possible cause of the observed native finalization failure.
// The real microphone run did not retain its PCM, so this is a controlled case.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {setImmediate}=require('node:timers/promises');
const project=path.resolve(process.argv[2]);
const ts=require(path.join(project,'node_modules/typescript'));
const exportsObject={};
const script=ts.transpileModule(fs.readFileSync(path.join(project,'src/offlinePreview.ts'),'utf8'),
 {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
new Function('exports','require',script)(exportsObject,k=>({
 './offlineMandarin':{},'./offlinePolicy':{mandarinText:text=>text},'./dictationText':{hasDictationText:text=>Boolean(text.trim())},
})[k]);
(async()=>{
 const {OfflinePreview,OfflineFinal}=exportsObject;
 const signal=new AbortController().signal, pcm=new Uint8Array(9800*32), shown=[];
 pcm.fill(35,3900*32,5300*32); pcm.fill(45,6500*32,8100*32);
 const file={size:44,offset:0,readBytesSync(n){return pcm.slice(this.offset-44,this.offset-44+n)}};
 const final=new OfflineFinal(async()=>assert.fail('Never recognize the utterance again after release'));
 const live=new OfflinePreview(file,signal,text=>shown.push(text),async chunk=>{
  if(chunk.includes(45)) return '第二句。';
  if(chunk.includes(35)) return '第一句。';
  return '';
 },final);
 for(const ms of [500,1000,2000,3000,3500,4500,5500,6500,7500,8800,9500]){
  file.size=44+ms*32;live.pump();await setImmediate();
 }
 await live.close();assert.deepEqual(shown,['第一句。','第二句。']);
 await assert.rejects(final.finish(pcm,signal,live.hadLiveCaption),/offline-no-live-speech/);
 console.log('Observed two rolling captions and zero final when no start-aligned voiced range was retained.');
})().catch(err=>{console.error(err);process.exitCode=1});

