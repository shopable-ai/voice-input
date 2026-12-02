'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {run} = require('./holdout-run.cjs');
const {distance} = require('./holdout-metrics.cjs');
const manifest = require('./natural-speech-ascend.json');

const read = file => fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
const [mode, file] = process.argv.slice(2);
assert.ok(['--run','--verify'].includes(mode) && file,'usage: node holdout-speech.cjs (--run ASR.jsonl | --verify PATHS.jsonl)');
const rows = read(file);
assert.deepEqual(rows.map(r=>r.id),manifest.samples.map(r=>r.id));
for (const [i,row] of rows.entries()) assert.equal(row.reference,manifest.samples[i].reference);

if (mode==='--run') {
  const cases = rows.map((row,i)=>{
    assert.equal(row.audio_sha256,manifest.samples[i].sha256);
    assert.ok(row.raw?.trim(), 'retain empty ASR in raw evidence; four-path script expects nonempty final');
    return {id:row.id,category:'ASCEND technology',raw:row.raw,context:'',reference:row.reference,target:null};
  });
  run({withModel:true,cases}).catch(error=>{console.error(error.message);process.exitCode=1;});
} else {
  const counts = {};
  for (const path of ['original','dictionary','manual','model']) {
    let matched = 0, terms = 0, changed = 0, repaired = 0, editDistance = 0, referenceChars = 0;
    for (const [i,row] of rows.entries()) {
      const text = row[path].text;
      const isWord = char=>!!char && /[a-z0-9_]/iu.test(char);
      for (const term of manifest.samples[i].technical_terms) {
        terms++;
        if ([...text.matchAll(new RegExp(term,'gu'))].some(m=>!isWord(text[m.index-1])&&!isWord(text[m.index+term.length]))) matched++;
      }
      if (text!==row.raw) changed++;
      if (text===row.reference && row.raw!==row.reference) repaired++;
      editDistance += distance(text,row.reference);
      referenceChars += [...row.reference].length;
    }
    counts[path] = {matched,terms,changed,repaired,editDistance,referenceChars,cer:editDistance/referenceChars};
  }
  console.log(JSON.stringify({samples:rows.length,rawRetained:rows.filter(r=>r.original.text===r.raw).length,
    exactOriginal:rows.filter(r=>r.raw===r.reference).length,
    modelCalls:rows.filter(r=>r.model.review?.modelCalls===1).length,
    manualOffers:rows.filter(r=>r.manual.offer).length,paths:counts},null,2));
}
