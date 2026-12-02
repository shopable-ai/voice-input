'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomBytes} = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const {refine, choose, protectedSpans} = require('../../apps/voice-input-mobile/src/refinement/engine');
const {CONTRACT, createTextModelRuntime} = require('../../apps/voice-input-mobile/src/refinement/textModel');
const {createHttpsTransport} = require('../../apps/voice-input-mobile/scripts/text-model-https.cjs');
const {renderAppend} = require('../../packages/voice-input-core/gesture');
const {prepare} = require('./candidate_choice.cjs');
const {terms: catalog} = require('./matrix.cjs');
const fixtures = require('./holdout-fixtures.cjs');

const modelId = 'voice-input-minicpm5:2b-q4';
const upstream = 'http://127.0.0.1:11434';
const terms = catalog.map(([standard, alias], i) => ({id:'term'+i,version:'1',source:'development matrix',
  enabled:true,confirmed:true,scope:'personal',language:'any',match:'context',priority:1,standard,aliases:[alias],
  hints:['文档','测试','配置','报告','文稿','日志','example','README','例','変更']}));
const profile = {id:'holdout',version:'1',preset:'custom',s2:false,s3:true,s4:true,terms,timeoutMs:6000};
const serviceAt = (port, model, auth) => ({location:'local',endpoint:'https://127.0.0.1:'+port+'/v1/chat/completions',
  modelId:model,contractId:CONTRACT,auth});

function candidate(raw) {
  const matches = [];
  for (const [to, from] of catalog) {
    for (let start = raw.indexOf(from); start >= 0; start = raw.indexOf(from, start+from.length)) {
      matches.push({start,end:start+from.length,from,to,kind:'recognition',reason:'registered candidate'});
    }
  }
  const repeat = raw.match(/^(我|先|就)\1/u);
  if (repeat) matches.push({start:0,end:2,from:repeat[0],to:repeat[1],kind:'repetition',reason:'clause-start candidate'});
  return matches.length === 1 ? matches[0] : null;
}

function veto(raw, edit) {
  const before = raw[edit.start-1];
  const after = raw[edit.end];
  if (before && after && '「『“‘"\''.includes(before) && '」』”’"\''.includes(after)) return 'quoted';
  if (/昵称|外号|笔名|叫作|名叫|真名|原手稿|照录|原样|有意|字谜/u.test(raw)) return 'explicit-label-or-verbatim';
  if (/不确定|也可能|没辨认|听着像|没听清|[？?]/u.test(raw)) return 'explicit-uncertainty';
  return null;
}

function runtimeFor(service, transport, token) {
  return createTextModelRuntime({deployments:[{id:'holdout',revision:'1',credentialRevision:'ephemeral',
    evidenceRef:'holdout-run.cjs',dataPolicy:'Authored public text or explicitly licensed public test corpus only',service}],
    transport,credentials:{read:async()=>token}});
}

async function reviewWith(which, input, p) {
  const ticket = which.runtime.authorize({service:which.service,profile:p,identity:input.identity,
    rawText:input.rawText,approved:true,purpose:'text-refinement-trial'});
  return {review:await refine(input,p,ticket.options),diagnostics:ticket.diagnostics()};
}

function preview(review, choice) {
  const selected = choose(review, choice, renderAppend);
  return {text:selected.finalText,markdown:selected.renderedText};
}

function localTransport(edit) {
  return {async request(request) {
    const body = JSON.parse(request.body);
    const {schema, identity} = JSON.parse(body.messages[1].content);
    const content = JSON.stringify({schema,identity,edits:[edit],uncertain:[]});
    return {status:200,contentType:'application/json',body:JSON.stringify({model:body.model,
      choices:[{finish_reason:'stop',message:{role:'assistant',content}}]})};
  }};
}

async function modelGateway() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'voice-input-holdout-'));
  const token = randomBytes(32).toString('hex');
  let server, trace;
  const close = () => {server?.close();fs.rmSync(tmp,{recursive:true,force:true});};
  try {
    const key = path.join(tmp,'key.pem'), cert = path.join(tmp,'cert.pem');
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',key,'-out',cert,
      '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
    const ca = fs.readFileSync(cert);
    server = https.createServer({key:fs.readFileSync(key),cert:ca},async(req,res)=>{
      if(req.method!=='POST'||req.url!=='/v1/chat/completions'||req.headers.authorization!=='Bearer '+token) {
        res.writeHead(403).end(); return;
      }
      const controller = new AbortController();
      res.once('close',()=>controller.abort());
      const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(profile.timeoutMs)]);
      try {
        const chunks = []; let bytes = 0;
        for await(const chunk of req) {
          bytes += chunk.length;
          if(bytes > 256*1024) {res.writeHead(413).end();return;}
          chunks.push(chunk);
        }
        const body = JSON.parse(Buffer.concat(chunks));
        assert.equal(body.model,modelId);
        const selector = prepare(body);
        const ps = await fetch(upstream+'/api/ps',{signal,redirect:'error'});
        if (!ps.ok) throw Error('residency check');
        const resident = (await ps.json()).models ?? [];
        if (resident.some(item=>item.name!==modelId)) {
          trace = {blocked:'other-model-resident',resident:resident.map(item=>item.name)};
          throw Error('shared Ollama busy');
        }
        trace = {resident:resident.some(item=>item.name===modelId),startedMs:Date.now()};
        const response = await fetch(upstream+'/v1/chat/completions',{method:'POST',redirect:'error',signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify(selector.body)});
        trace.upstreamStatus = response.status;
        trace.response = await response.text();
        trace.finishedMs = Date.now();
        if (!response.ok) {res.writeHead(response.status).end();return;}
        const mapped = selector.map(JSON.parse(trace.response));
        res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(mapped));
      } catch (error) {
        if (trace?.startedMs && !trace.finishedMs) trace.finishedMs = Date.now();
        if (trace) trace.gatewayError = error.name;
        if (!res.destroyed) res.writeHead(502).end();
      }
    });
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const service = serviceAt(server.address().port,modelId,'bearer');
    return {service,runtime:runtimeFor(service,createHttpsTransport({ca}),token),close,
      resetTrace:()=>{trace=null;}, trace:()=>trace};
  } catch (error) {close();throw error;}
}

async function runModel(gateway,input,context) {
  gateway.resetTrace();
  const start = performance.now();
  const {review,diagnostics} = await reviewWith(gateway,input,{...profile,context});
  const selected = preview(review,review.status==='suggestion-ready'?'suggestion':'raw');
  return {...selected,review,diagnostics,trace:gateway.trace(),ms:performance.now()-start};
}

async function run({withModel, cases}) {
  const gateway = withModel ? await modelGateway() : null;
  try {
    for (const [index, item] of cases.entries()) {
      const {id,raw,context} = item;
      const input = {rawText:raw,identity:{segmentId:id,attemptId:id+'-with-history',documentId:'holdout',
        documentVersion:0,documentGeneration:1,sequence:index+1,profileVersion:'1',formatIntent:'h2',
        locale:'mixed',targetId:null,sceneId:'',projectId:''}};
      const startRaw = performance.now();
      const rawReview = await refine(input,{...profile,preset:'raw',terms:[]});
      const original = {...preview(rawReview,'raw'),ms:performance.now()-startRaw};
      const startDictionary = performance.now();
      const dictReview = await refine(input,{...profile,preset:'dictionary'});
      const dictionary = {...preview(dictReview,'local'),ms:performance.now()-startDictionary,
        changes:dictReview.localChanges,uncertain:dictReview.uncertain};
      const startManual = performance.now();
      const edit = candidate(raw);
      let manual = {text:raw,offer:null,error:null};
      if (edit) {
        const service = serviceAt(444,'controlled-manual-preview','none');
        const checker = {service,runtime:runtimeFor(service,localTransport(edit))};
        const {review} = await reviewWith(checker,input,profile);
        manual = {text:review.rawText,offer:review.status==='suggestion-ready'?preview(review,'suggestion'):null,
          error:review.error};
      }
      manual.ms = performance.now()-startManual;
      const reason = !edit?'no-unique-candidate':manual.error ?? veto(raw,edit);
      let model = null, noHistory = null;
      if (gateway) {
        model = reason ? {text:original.text,markdown:original.markdown,ms:manual.ms,review:null,trace:null,skipped:reason}
          : await runModel(gateway,input,context);
        if (!reason) model.ms += manual.ms;
        if (!reason && context && cases.some(other=>other.id!==id && other.raw===raw)) {
          const isolated = {...input,identity:{...input.identity,attemptId:id+'-no-history'}};
          noHistory = await runModel(gateway,isolated,'');
        }
      }
      const signature = s=>protectedSpans(s).map(({kind,text})=>[kind,text]);
      for (const result of [original,dictionary,manual,manual.offer,model,noHistory].filter(Boolean)) {
        assert.deepEqual(signature(result.text),signature(raw),id);
      }
      if (model?.review) assert.equal(model.review.rawText,raw);
      assert.equal(rawReview.rawText,raw);
      assert.equal(dictReview.rawText,raw);
      console.log(JSON.stringify({...item,candidate:edit,original,dictionary,manual,model,noHistory}));
      if (model?.trace?.blocked || noHistory?.trace?.blocked) throw Error('another Ollama model is resident');
    }
  } finally {gateway?.close();}
}

if (require.main===module) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 1 && ['--model','--offline'].includes(args[0]),'use --model or --offline');
  run({withModel:args[0]==='--model',cases:fixtures}).catch(error=>{console.error(error.message);process.exitCode=1;});
}

module.exports = {run};
