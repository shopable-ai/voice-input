'use strict';
// Read existing reference and published evidence in place. Only --replay writes files,
// always to an unused directory under verification/. No model, microphone or app calls.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'), version='aurora-gesture-v45', V=path.join(root,version);
const read=f=>fs.readFileSync(f,'utf8'),json=f=>JSON.parse(read(f)),sha=b=>crypto.createHash('sha256').update(b).digest('hex'),hash=f=>sha(fs.readFileSync(f));
const pathOf=(dir,n)=>{const f=path.resolve(dir,n);assert.ok(f.startsWith(dir+path.sep));return f};
function inspect(){
 const result={checkedAt:new Date().toISOString(),source:'local design evidence',reference:0,manifests:{},library:[],audits:[],historical:{},differences:[]};
 function check(f,d){if(!fs.existsSync(f)||hash(f)!==d)result.differences.push(path.relative(root,f))}
 const cloud=path.join(root,'reference-archive-cloudsea-20261227/actual-preview-v2'),m=json(path.join(cloud,'reference-manifest.json'));
 for(const [f,d]of [...Object.entries(m.source_files).map(([k,v])=>[pathOf(root,k),v]),...m.frames.map(t=>[pathOf(cloud,t.name),t.sha256]),[path.join(cloud,'云海-全半屏五态真实参考图.jpg'),m.board_sha256],[path.join(cloud,'极光-实际全半屏参考提示词.txt'),m.prompt_sha256]]){check(f,d);result.reference++}
 for(const n of ['aurora-star-trails-v3','aurora-veo-v3-motion-01','aurora-fixed-ui-v4','aurora-gesture-v42','aurora-gesture-v43','aurora-gesture-v44',version]){
  const base=path.join(root,n),list=path.join(base,'SHA256SUMS.txt'),lines=read(list).trim().split('\n');
  for(const l of lines){const [,d,name]=l.match(/^([a-f0-9]{64}) [ *](.*)$/);check(pathOf(base,name),d)}
  result.manifests[n]={entries:lines.length,sha256:hash(list)}
 }
 for(const n of ['aurora-ice-lake-v1','aurora-star-trails-v2']){const base=path.join(root,n);for (const file of fs.readdirSync(base))if(/\.(md|png|txt)$/.test(file))result.historical[n+'/'+file]=hash(pathOf(base,file))}
 for(const row of json(path.join(V,'proof/library.json'))){const file=pathOf(V,row.file);check(file,row.sha256);assert.equal(fs.statSync(file).size,row.size);assert.equal(new URL(row.url).searchParams.get('file_id'),row.id);result.library.push({file:row.file,sha256:row.sha256,id:row.id,url:row.url})}
 for(const folder of ['proof','proof/375']){
  const r=json(path.join(V,folder,'ui-audit.json'));result.audits.push({viewport:r.viewport,passed:r.runs.polar.gestures.passed,fixedBoxes:r.v44Comparison.boxes,deltaVsCloud:r.cloudComparison.maxAbsDelta,deltaVsV44:r.v44Comparison.maxAbsDelta,guideRows:r.v44Comparison.guideChanges.rows,ok:r.ok})
 }
 const get=f=>json(path.join(V,'proof',f+'.json'));
 result.other={rapid:get('priority').tests.length,rapidErrors:get('priority').errors,copy:get('prompts').rows.length,copyErrors:get('prompts').errors,contrast:get('contrast').samples.length,dimensions:get('metrics').final.map(r=>({name:r.tag,minimumBoxGap:r.minBox[0],minimumPadGap:r.minPad[0],footerClearance:r.footerClearance,check:r.check})),movie:get('movie').streams,playback:get('playback')};
 result.ok=result.differences.length===0&&result.library.length===8&&result.audits.every(q=>q.ok&&q.passed===42&&q.fixedBoxes===105&&q.deltaVsCloud===0&&q.deltaVsV44===0)&&result.other.rapidErrors.length===0&&result.other.copyErrors.length===0&&result.other.dimensions.every(r=>r.check);
 return result
}
const baseline=inspect();console.log(JSON.stringify(baseline,null,2));if(!baseline.ok)process.exit(1);
if(process.argv[2]==='--replay'){
 const base=path.join(__dirname,'verification');fs.mkdirSync(base,{recursive:true});const target=fs.mkdtempSync(path.join(base,'replay-'));console.error('New replay folder',target);
 const work=path.join(V,'work'),results=[];let playwright;
 try{playwright=require.resolve('playwright')}catch{playwright=require.resolve(path.join(require('os').homedir(),'.nvm/versions/node/v24.14.0/lib/node_modules/playwright'))}
 for(const script of ['verify.cjs','verify-small.cjs']){
  const original=read(path.join(work,script)),standard=read(path.join(work,'verify.cjs'));
  const out=path.join(target,script==='verify.cjs'?'390':'375');fs.mkdirSync(out);
  // Use the same post-comma, nontransitioning waveform phase in the private copy.
  const phase=standard.slice(standard.indexOf('      // Sample after'),standard.indexOf('      await frame(i);'));
  assert(phase.includes("transitionProperty==='scale'"));
  let code=original.replace(/^const here = .*;$/m,'const here = p => path.resolve('+JSON.stringify(work)+',p);')
   .replace(/^const out = .*;$/m,'const out = '+JSON.stringify(out)+';')
   .replace(/^const \{ chromium \} = require\(.*;$/m,'const { chromium } = require('+JSON.stringify(playwright)+');');
  if(script==='verify-small.cjs')code=code.replace(/      const n=i===2\?8:9;[\s\S]*?(?=      await frame\(i\);)/,phase);
  assert(code.includes(phase)&&code.includes('const out = '+JSON.stringify(out))&&code.includes('offline:true')&&code.includes('headless:true'));
  const runner=path.join(target,script);fs.writeFileSync(runner,code,{flag:'wx'});
  const r=cp.spawnSync(process.execPath,[runner],{cwd:target,encoding:'utf8',timeout:230000});
  fs.writeFileSync(path.join(out,'run.log'),[r.stdout,r.stderr,r.error?.message].filter(Boolean).join('\n'));
  const item={script,originalHash:sha(original),copyHash:sha(code),status:r.status,ok:false};
  const file=path.join(out,'ui-audit.json');if(fs.existsSync(file)){const a=json(file);Object.assign(item,{ok:a.ok&&r.status===0,gestures:a.runs.polar?.gestures,boxes:a.v44Comparison?.boxes,delta:a.v44Comparison?.maxAbsDelta,deltaCloud:a.cloudComparison?.maxAbsDelta,failures:a.failures,differences:a.differences.map(d=>d.where)})}
  results.push(item);fs.writeFileSync(path.join(target,'results.json'),JSON.stringify(results,null,2));console.error(JSON.stringify(item))
 }
 if(!results.every(t=>t.ok)||!inspect().ok)process.exitCode=1;
}
