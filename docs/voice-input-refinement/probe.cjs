'use strict';
const https = require('node:https');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { createHttpsTransport } = require('../../apps/voice-input-mobile/scripts/text-model-https.cjs');
const { refine } = require('../../apps/voice-input-mobile/src/refinement/engine');
const { CONTRACT, createTextModelRuntime } = require('../../apps/voice-input-mobile/src/refinement/textModel');
const smoke = [
  ['请用马可当记录会议。','请用 Markdown 记录会议。','讨论 Markdown 文稿格式'],
  ['不要修改 API v2 或 /tmp/config.json。','不要修改 API v2 或 /tmp/config.json。',''],
  ['我我想测试语音输入。','我想测试语音输入。',''],
];
async function main() {
  const modelId = process.argv[2] || 'qwen2.5:1.5b';
  const mode = process.argv[3] || 'smoke';
  if(!['smoke','matrix','context','dictionary','cascade','speech','paired-single','paired-context','shortlist','fleurs','fleurs-offline','challenge','shift'].includes(mode)) throw Error('unknown run mode');
  const matrix = require('./matrix.cjs');
  const corroborated = process.argv.includes('--corroborated');
  const meaning = process.argv.includes('--meaning');
  const classify = meaning || process.argv.includes('--classify');
  const gated = classify || corroborated || process.argv.includes('--gated');
  const menu = gated || process.argv.includes('--menu');
  const disjoint = menu || process.argv.includes('--disjoint');
  const canonical = menu || process.argv.includes('--canonical');
  const anchored = canonical || process.argv.includes('--anchored');
  const indexed = disjoint || anchored || process.argv.includes('--indexed');
  const guided = indexed || process.argv.includes('--guided');
  const structured = guided || process.argv.includes('--structured');
  const fsdd = mode === 'speech' ? ['fsdd-baseline.jsonl','fsdd-paced.jsonl'].flatMap(name => fs.readFileSync(path.join(__dirname,name),'utf8').trim().split('\n').map(line=>JSON.parse(line))).filter(row=>row.raw.trim()).map(row=>[row.raw,row.reference,'','en']) : [];
  const paired = ['paired-single','paired-context'].includes(mode) ? require('./ambiguity.cjs').map(([raw,ref,context])=>[raw,ref,mode==='paired-context'?context:'']) : [];
  const isFleurs = mode==='fleurs' || mode==='fleurs-offline';
  const fleurs = isFleurs ? fs.readFileSync(path.join(__dirname,mode==='fleurs'?'fleurs-cmn-asr.jsonl':'fleurs-cmn-offline.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s)).filter(r=>r.raw.trim()).map(r=>[r.raw,r.reference,'','zh']) : [];
  const samples = mode==='shift' ? require('./topic_shift.cjs') : mode==='challenge' ? require('./hard_negatives.cjs') : isFleurs ? fleurs : mode==='shortlist' ? require('./shortlist.cjs') : paired.length ? paired : mode === 'speech' ? fsdd : mode === 'smoke' ? smoke : matrix.cases.map(c=>[c.raw,c.reference,['context','cascade'].includes(mode)?c.context:'',c.locale]);
  const offset = Number(process.env.SAMPLE_OFFSET || 0);
  const limit = Number(process.env.SAMPLE_LIMIT || samples.length);
  if(!Number.isSafeInteger(offset) || !Number.isSafeInteger(limit) || offset<0 || limit<1) throw Error('invalid sample range');
  const terms = matrix.terms.map(([standard,alias],i)=>({id:'term'+i,version:'1',source:'authored fixture',enabled:true,confirmed:true,scope:'personal',language:'any',match:'context',priority:1,standard,aliases:[alias],hints:['文档','测试','配置','报告','文稿','日志','example','README','例','変更']}));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'voice-input-probe-'));
  const token = crypto.randomBytes(32).toString('hex');
  const key = path.join(temp,'key.pem'), cert = path.join(temp,'cert.pem');
  let server, backendDecision;
  try {
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',key,'-out',cert,'-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
    const ca = fs.readFileSync(cert);
    server = https.createServer({key:fs.readFileSync(key),cert:ca},async(req,res)=>{
      if(req.method !== 'POST' || req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer '+token) { res.writeHead(403).end(); return; }
      const chunks = [];
      const aborted = new AbortController();
      res.once('close',()=>aborted.abort());
      try {
        let bytes = 0;
        for await(const chunk of req) {
          bytes += chunk.length;
          if(bytes > 256*1024) { res.writeHead(413).end(); return; }
          chunks.push(chunk);
        }
        let body = Buffer.concat(chunks);
        if(mode==='shortlist' && !structured) body=JSON.stringify({...JSON.parse(body),reasoning_effort:'none',seed:42});
        const selector = classify ? require('./candidate_choice.cjs').prepare(JSON.parse(body),meaning) : null;
        if(selector) body = JSON.stringify(selector.body);
        else if(structured) body = JSON.stringify(require('./structured.cjs').constrain(JSON.parse(body),{guided,indexed,anchored,canonical,disjoint,menu}));
        const response = await fetch('http://127.0.0.1:11434/v1/chat/completions',{method:'POST',redirect:'error',signal:AbortSignal.any([aborted.signal,AbortSignal.timeout(30000)]),headers:{'Content-Type':'application/json'},body});
        let payload = await response.text();
        if(selector && response.ok) {
          backendDecision = JSON.parse(payload);
          payload = JSON.stringify(selector.map(backendDecision));
        }
        res.writeHead(response.status,{'Content-Type':response.headers.get('content-type')}).end(payload);
      } catch { res.writeHead(502).end(); }
    });
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const service = {location:'local',endpoint:'https://127.0.0.1:'+server.address().port+'/v1/chat/completions',modelId,contractId:CONTRACT,auth:'bearer'};
    const httpsTransport = createHttpsTransport({ca});
    let envelope;
    const transport = {async request(request) {
      const startedMs = Date.now();
      const reply = await httpsTransport.request(request);
      envelope = {startedMs,finishedMs:Date.now(),status:reply.status,body:reply.body};
      return reply;
    }};
    const runtime = createTextModelRuntime({deployments:[{id:'loopback',revision:'1',credentialRevision:'ephemeral',evidenceRef:'probe.cjs',dataPolicy:'Local synthetic or licensed public benchmark only',service}],transport,credentials:{read:async()=>token}});
    for(const [i,[rawText,reference,context,locale='mixed']] of samples.entries()) {
      if(i < offset || i >= offset + limit) continue;
      envelope = null;
      backendDecision = null;
      let profile = {id:'probe',version:'1',preset:mode==='dictionary'?'dictionary':'clean',terms:menu || ['dictionary','cascade'].includes(mode)?terms:[],timeoutMs:30000,context};
      if(corroborated) profile={...profile,terms:terms.filter(term=>context.includes(term.standard))};
      const identity = {segmentId:'s'+i,attemptId:'a'+i,documentId:'probe',documentVersion:0,documentGeneration:1,sequence:i+1,profileVersion:'1',formatIntent:'h2',locale,targetId:null,sceneId:'',projectId:''};
      if(menu && !gated && mode==='shortlist') profile={...profile,preset:'custom',s2:false,s3:true,s4:true};
      let dictionary = null;
      if(mode==='cascade' || gated) {
        dictionary = await refine({identity,rawText},{...profile,preset:'dictionary'});
        const unresolved = matrix.terms.some(([,alias])=>dictionary.localText.includes(alias));
        const repetition = /^(我|先|就)[，, ]?\1/u.test(dictionary.localText);
        const hasCandidate = require('./structured.cjs').candidatesFor(dictionary.localText,profile.terms).some(c=>!corroborated || c.kind==='recognition');
        if(gated ? (!hasCandidate || dictionary.uncertain.length>0) : (!unresolved && !repetition)) profile = {...profile,preset:'dictionary'};
      }
      const ticket = profile.preset==='dictionary'?null:runtime.authorize({service,profile,identity,rawText,approved:true,purpose:'text-refinement-trial'});
      const review = await refine({identity,rawText},profile,ticket?.options);
      console.log(JSON.stringify({modelId,structured,guided,indexed,anchored,canonical,disjoint,menu,gated,corroborated,classify,meaning,backendDecision,mode,rawText,reference,context,envelope,review}));
    }
  } finally { server?.close(); fs.rmSync(temp,{recursive:true,force:true}); }
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
