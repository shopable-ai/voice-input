'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {protectedSpans} = require('../../apps/voice-input-mobile/src/refinement/engine');
const fixtures = require('./holdout-fixtures.cjs');
const {cases:development} = require('./matrix.cjs');

function distance(a,b) {
  const right = [...b];
  let previous = [0,...right.map((_,i)=>i+1)];
  for (const left of a) {
    const current = [previous[0]+1];
    for (const [i,char] of right.entries()) current.push(Math.min(previous[i+1]+1,current[i]+1,previous[i]+(left!==char)));
    previous = current;
  }
  return previous.at(-1);
}

function percentile(rows) {
  const durations = rows.map(r=>r.ms).sort((a,b)=>a-b);
  const at = q => durations.length ? Math.round(durations[Math.ceil(q*durations.length)-1]*1000)/1000 : null;
  return {n:durations.length,p50:at(0.5),p95:at(0.95)};
}

const rawSignature = text => protectedSpans(text).map(({kind,text})=>[kind,text]);
const countBy = values => Object.fromEntries([...new Set(values)].sort().map(v=>[v,values.filter(x=>x===v).length]));
function score(rows,select) {
  const fixed = [], missed = [], falseEdits = [], wrongRepairs = [], protectedChanged = [];
  let numerator = 0, refLength = 0, errors = 0, rawErrors = 0;
  for (const row of rows) {
    const text = select(row);
    if (row.raw!==row.reference) {
      (text===row.reference ? fixed : missed).push(row.id);
      if (text!==row.reference && text!==row.raw) wrongRepairs.push(row.id);
    } else if (text!==row.raw) falseEdits.push(row.id);
    if (row.target && text.includes(row.target)) numerator++;
    if (JSON.stringify(rawSignature(row.raw))!==JSON.stringify(rawSignature(text))) protectedChanged.push(row.id);
    refLength += [...row.reference].length;
    errors += distance(row.reference,text);
    rawErrors += distance(row.reference,row.raw);
  }
  return {fixed,missed,falseEdits,wrongRepairs,protectedChanged,net:fixed.length-falseEdits.length,
    terms:[numerator,rows.filter(row=>row.target).length],cer:errors/refLength,relativeCerGain:rawErrors?(rawErrors-errors)/rawErrors:null};
}

function summarize(file) {
  assert.ok(file,'usage: node holdout-metrics.cjs holdout-shopme.jsonl');
  const rows = fs.readFileSync(file,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(rows.map(({id,category,raw,context,reference,target})=>({id,category,raw,context,reference,target})),fixtures);
  const prior = new Set([...development.map(row=>row.raw),...['shortlist','hard_negatives','topic_shift','ambiguity']
    .flatMap(name=>require('./'+name+'.cjs').map(([raw])=>raw))]);
  assert.ok(rows.every(row=>!prior.has(row.raw)),'development/holdout overlap');
  assert.ok(rows.every(row=>row.original.text===row.raw && row.manual.text===row.raw));
  assert.ok(rows.every(row=>!row.model?.review || row.model.review.rawText===row.raw));
  const manualOffers = rows.filter(row=>row.manual.offer);
  const eligibleFixes = manualOffers.filter(row=>row.manual.offer.text===row.reference && row.raw!==row.reference);
  const modelCalls = values => ({requests:values.filter(v=>v.review?.modelCalls===1).length,
    upstream:values.filter(v=>v.trace?.startedMs).length,cold:percentile(values.filter(v=>v.trace?.resident===false)),
    warm:percentile(values.filter(v=>v.trace?.resident===true)),
    errors:countBy(values.map(v=>v.review?.error).filter(Boolean))});
  const withModel = rows.every(row=>row.model);
  const pairs = rows.filter(row=>row.noHistory);
  const stats = {
    rows:rows.length, rawRetained:rows.length, correct:rows.filter(row=>row.raw===row.reference).length,
    paths:Object.fromEntries(['original','dictionary','manual',...(withModel?['model']:[])].map(name=>[name,{
      ...score(rows,row=>row[name].text),duration:percentile(rows.map(row=>row[name])),
    }])),
    manualCandidates:{...score(rows,row=>row.manual.offer?.text ?? row.raw),offers:manualOffers.length,
      perfectSelection:score(rows,row=>eligibleFixes.includes(row)?row.manual.offer.text:row.raw)},
    blocks:{manual:countBy(rows.map(row=>row.manual.error).filter(Boolean)),
      dictionary:countBy(rows.flatMap(row=>row.dictionary.uncertain.map(item=>item.reason)))},
  };
  if (withModel) {
    const values = rows.map(row=>row.model);
    stats.calls = modelCalls(values);
    stats.skipped = countBy(values.map(row=>row.skipped).filter(Boolean));
    stats.history = {rows:pairs.length,with:score(pairs,row=>row.model.text),
      without:score(pairs,row=>row.noHistory.text),extraCalls:modelCalls(pairs.map(row=>row.noHistory))};
  }
  console.log(JSON.stringify(stats,null,2));
}

if (require.main===module) summarize(process.argv[2]);
module.exports = {distance};
