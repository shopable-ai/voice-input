const {cases} = require('./matrix.cjs');
const {protectedSpans} = require('../../apps/voice-input-mobile/src/refinement/engine');
const signature = text=>JSON.stringify(protectedSpans(text).map(({kind,text})=>[kind,text]));
const terms = cases.filter(c=>c.standard);
const counts = {};
for(const c of terms) {
  if(signature(c.raw)!==signature(c.reference)) counts[c.standard]=(counts[c.standard]||0)+1;
}
const blocked = Object.values(counts).reduce((sum,n)=>sum+n,0);
console.log(JSON.stringify({termRows:terms.length,blocked,counts,maximumExactTermRows:terms.length-blocked}));
