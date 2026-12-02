const fs = require('node:fs');
const {protectedSpans} = require('../../apps/voice-input-mobile/src/refinement/engine');
const spans = text => protectedSpans(text).map(({kind,text})=>[kind,text]);
for(const file of process.argv.slice(2)) {
  const lines = fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
  const result = {file,rows:lines.length,rawLoss:0,protectedRows:0,protectedMismatch:0,finalized:0,calls:0};
  for(const line of lines) {
    const r = line.review;
    const candidate = r.status==='suggestion-ready' ? r.suggestionText : r.localText;
    result.rawLoss += Number(r.rawText!==line.rawText);
    result.finalized += Number(r.finalText!==null);
    result.calls += r.modelCalls;
    const original = spans(line.rawText);
    if(original.length) result.protectedRows++;
    if(JSON.stringify(original)!==JSON.stringify(spans(candidate))) result.protectedMismatch++;
  }
  console.log(JSON.stringify(result));
}
