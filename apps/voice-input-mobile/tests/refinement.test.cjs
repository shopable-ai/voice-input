'use strict';
const assert=require('node:assert/strict');
const E=require('../src/refinement/engine.js');
const {renderAppend}=require('../../../packages/voice-input-core/gesture.js');
async function runSuite(E,assert,makeAbort,render) {
 let count=0;
 const ok=(v,m)=>{assert(v,m);count++};
 const eq=(a,b,m)=>ok(JSON.stringify(a)===JSON.stringify(b),m||JSON.stringify([a,b]));
 const throws=(fn,m)=>{let hit=false;try{fn()}catch{hit=true}ok(hit,m)};
 const base={id:'dev',version:'v1',preset:'raw',terms:[]};
 const ident={segmentId:'s1',attemptId:'a1',documentId:'d1',documentGeneration:1,documentVersion:4,sequence:3,profileVersion:'v1',formatIntent:'h2',locale:'mixed',targetId:null,projectId:'p',sceneId:'dev'};
 const term=(id,alias,standard,more={})=>({id,aliases:[alias],standard,version:'1',source:'user',confirmed:true,enabled:true,scope:'project',scopeId:'p',language:'any',match:'word',priority:50,...more});
 const terms=[term('md','马克当','Markdown',{match:'context',hints:['文档']}),term('kube','Kubernetis','Kubernetes'),term('cm','config map','ConfigMap',{match:'context',hints:['deployment']})];
 const local={...base,preset:'dictionary',terms};
 const service={location:'company',endpoint:'https://model.example.test/v1/refine',modelId:'tested-stub',contractId:'fixture-v1',auth:'bearer'};
 const grant={...service,purpose:'text-refinement-trial',profileId:'dev',profileVersion:'v1',approved:true};
 let requests=0;
 const response=(r,edits=[],uncertain=[])=>({schema:r.schema,identity:r.identity,edits,uncertain});
 const edit=(r,from,to,kind='recognition')=>{const start=r.data.inputText.indexOf(from);return {start,end:start+from.length,from,to,kind,reason:'fixture'}};
 const go=(text,p=base,opt={})=>E.refine({identity:ident,rawText:text},p,{makeAbortController:makeAbort,...opt,grant:opt.grant===grant?{...grant,profileBinding:E.profileBinding(p)}:opt.grant});
 const ai={...base,preset:'context'}, clean={...base,preset:'clean'};
 const withAI=(provider,more={})=>({service,grant,provider:async(r,s)=>{requests++;return provider(r,s)},...more});
 let r=await go('正常文字，不要修改 API v2。');
 eq(r.rawText,r.localText);eq(r.modelCalls,0);ok(Object.isFrozen(r)&&Object.isFrozen(r.identity),'frozen raw');
 r=await go('把 Kubernetis 的 deployment 和 config map 写到马克当文档里。',local);
 // CamelCase inserted by a user-confirmed dictionary is allowed only if it is
 // not classified as a protected lexeme by the guard; ConfigMap is not lowerCamel.
 eq(r.localText,'把 Kubernetes 的 deployment 和 ConfigMap 写到Markdown文档里。');
 eq(r.localChanges.length,3);eq(r.modelCalls,0);
 r=await go('马克当三峡；KubernetisExtra；https://example.com/Kubernetis；/apps/Kubernetis/App.tsx；`Kubernetis`；Kubernetis。',local);
 eq(r.localText,'马克当三峡；KubernetisExtra；https://example.com/Kubernetis；/apps/Kubernetis/App.tsx；`Kubernetis`；Kubernetes。');
 r=await go('不要改 API v2 的 timeout=30s，路径 /apps/voice-input-mobile/src/App.tsx；Kubernetis。',local);
 ok(r.localText.endsWith('Kubernetes。'),'repair beside protection');
 ok(r.localText.includes('不要改 API v2 的 timeout=30s'),'protected intact');
 r=await go('Kubernetis',{...local,terms:[...terms,term('collision','Kubernetis','OtherWord')]});
 eq(r.localText,'Kubernetis');eq(r.uncertain[0].reason,'term-conflict');eq(r.status,'needs-review');
 r=await go('Kubernetis',{...local,terms:[...terms,term('chain','Kubernetes','AnotherWord')]});
 eq(r.localText,'Kubernetes');
 r=await go('Kubernetis',{...local,terms:[term('wrong','Kubernetis','OtherWord',{scopeId:'other'}),...terms]});
 eq(r.localText,'Kubernetes');
 throws(()=>E.normalizeProfile({...local,terms:[term('short','AI','Other')]}),'short rule rejected');
 throws(()=>E.normalizeProfile({...local,terms:[term('han','马克当','Markdown')]}),'CJK context required');
 throws(()=>E.normalizeProfile({...local,terms:[term('unknown','wrong','right',{confirmed:false})]}),'requires confirmation');
 for(const endpoint of ['http://remote.test/v1','https://a:b@host/v1','https://host/v1?token=x','https://host/v1#secret','https://host:99999/v1'])throws(()=>E.validateService({...service,endpoint}),'invalid endpoint');
 r=await go('Kubernetis',ai,withAI(q=>response(q,[edit(q,'Kubernetis','Kubernetes')]),{grant:undefined}));
 eq(r.modelCalls,0);eq(r.status,'blocked');eq(requests,0);
 r=await go('Kubernetis',ai,withAI(q=>response(q),{grant:{...grant,profileVersion:'old'}}));
 eq(r.modelCalls,0);eq(requests,0);
 r=await go('Kubernetis',ai,withAI(q=>response(q,[edit(q,'Kubernetis','Kubernetes')])));
 eq(r.status,'suggestion-ready');eq(r.suggestionText,'Kubernetes');eq(r.finalText,null);eq(r.modelCalls,1);
 const picked=E.choose(r,'suggestion',render);eq(picked.finalText,'Kubernetes');eq(picked.renderedText,'## Kubernetes\n');eq(E.choose(r,'raw',render).finalText,'Kubernetis');ok(Object.isFrozen(picked),'frozen choice');
 r=await go('嗯，Kubernetis。',clean,withAI(q=>response(q,[edit(q,'嗯，','','filler'),edit(q,'Kubernetis','Kubernetes')])));
 eq(r.modelCalls,1);eq(r.suggestionText,'Kubernetes。');
 r=await go('嗯，内容。',{...base,preset:'custom',s2:false,s3:false,s4:true},withAI(q=>response(q,[edit(q,'嗯，','','filler')])));
 eq(r.modelCalls,1);eq(r.suggestionText,'内容。');
 r=await go('先把它放在首页，不对，放到设置里面。',clean,withAI(q=>response(q,[edit(q,q.data.inputText,'把它放到设置里面。','self-correction')])));
 eq(r.suggestionText,'把它放到设置里面。');
 for(const [raw,from,to] of [['不要修改','不',''],['金额 30 元','30','50'],['路径 /apps/a.ts','a.ts','b.ts'],['API v2','v2','v3'],['if enabled','if','when'],['内容','内容','不要内容'],['内容','内容','## 内容'],['timeout=30s','timeout','delay']]){
  r=await go(raw,ai,withAI(q=>response(q,[edit(q,from,to)])));
  eq(r.suggestionText,null,'blocked '+raw);ok(r.status==='needs-review','review '+raw);
 }
 r=await go('三峡',ai,withAI(q=>response(q,[],[{start:0,end:2,text:'三峡',reason:'ambiguous'}])));
 eq(r.status,'needs-review');eq(r.suggestionText,'三峡');throws(()=>E.choose(r,'suggestion',render),'uncertain cannot be selected');
 r=await go('Kubernetis',ai,withAI(q=>({...response(q),identity:{...q.identity,segmentId:'wrong'}})));eq(r.error,'response-schema');
 r=await go('Kubernetis',ai,withAI(()=>'{bad'));eq(r.error,'response-json');
 r=await go('Kubernetis',ai,withAI(q=>response(q,[edit(q,'Kubernetis','Kubernetes','filler')])));eq(r.error,'invalid-edit');
 r=await go('Kubernetis',{...ai,failure:'local'},withAI(()=>{throw Error('secret-key')}));eq(r.status,'local-fallback');eq(r.error,'provider-failed');
 r=await go('Kubernetis',{...ai,timeoutMs:100},withAI(()=>new Promise(()=>{})));eq(r.error,'timeout');eq(r.modelCalls,1);
 const a=makeAbort();a.abort();r=await go('Kubernetis',ai,withAI(q=>response(q),{signal:a.signal}));eq(r.status,'cancelled');eq(r.modelCalls,0);
 const b=makeAbort();let late;
 const pending=go('Kubernetis',ai,withAI(q=>new Promise(resolve=>{late=()=>resolve(response(q,[edit(q,'Kubernetis','Kubernetes')]))}),{signal:b.signal}));
 await Promise.resolve();await Promise.resolve();b.abort();r=await pending;eq(r.status,'cancelled');if(late)late();await Promise.resolve();eq(r.suggestionText,null);throws(()=>E.choose(r,'raw',render),'cancelled cannot freeze');
 eq((await go('正常文字',ai,withAI(q=>response(q)))).suggestionText,'正常文字');
 r=await go('Kubernetis',{...ai,context:'changed context'},withAI(q=>response(q),{grant:{...grant,profileBinding:E.profileBinding(ai)}}));eq(r.modelCalls,0);
 r=await go('Kubernetis',ai,withAI(q=>response(q,[edit(q,'Kubernetis','Kubernetes')])));throws(()=>E.choose({...r},'suggestion',render),'fabricated review denied');
 for(const [raw,from,to,kind] of [['那个页面','那个','','filler'],['重要重要','重要重要','其他','repetition'],['打开页面','打开','关闭','punctuation'],['原来是首页','原来是首页','设置','self-correction']]){
  r=await go(raw,clean,withAI(q=>response(q,[edit(q,from,to,kind)])));eq(r.error,'invalid-edit');
 }
 r=await go('不要修改 API v2；Kubernetis。',ai,withAI(q=>response(q,[edit(q,'Kubernetis','Kubernetes')])));eq(r.suggestionText,'不要修改 API v2；Kubernetes。');
 r=await go('Kubernetis', {...ai,terms:[...terms,term('private','privateWord','SecretTerm',{scopeId:'other'})]},withAI(q=>{ok(!JSON.stringify(q.data.terms).includes('SecretTerm'),'other project not sent');return response(q)}));eq(r.modelCalls,1);
 r=await go('路径 /用户/Kubernetis；路径 "C:\\Program Files\\Kubernetis"；Kubernetis。',local);eq(r.localText,'路径 /用户/Kubernetis；路径 "C:\\Program Files\\Kubernetis"；Kubernetes。');
 // R2 adversarial delta: previous implementation accepted these unsafe edits.
 for(const [raw,from,to,kind] of [
  ['不要打开页面','打开','关闭','recognition'],
  ['金额 １２３ 元','１２３','９９９','recognition'],
  ['金额 ١٢٣ 元','١٢٣','٩٩٩','recognition'],
  ['保留草稿','保留草稿','删除文稿','recognition'],
  ['这是重要信息','重要信息','','recognition'],
  ['Please keep the draft','keep','delete','recognition'],
  ['金額は１２３円','１２３','９９９','recognition'],
  ['不要修改版本三','版本三','版本四','recognition'],
  ['Please don’t change this','don’t','do','recognition'],
  ['重要重要内容','重要重要','重要','repetition'],
  ['人人有责','人人','人','repetition'],
  ['very very important','very very','very','repetition'],
  ['那个嗯字','嗯','','filler'],
  ['这是惊讶啊','啊','','filler'],
  ['内容','内容','新增。另一个需求','recognition']
 ]){
  r=await go(raw,clean,withAI(q=>response(q,[edit(q,from,to,kind)])));
  eq(r.suggestionText,null,'adversarial rejected: '+raw);
  eq(r.rawText,raw);eq(r.localText,raw);
  eq(r.status,'needs-review');eq(r.modelCalls,1);
 }
 r=await go('嗯，先先把 Kubernetis 写到文档里。',clean,withAI(q=>response(q,[edit(q,'嗯，','','filler'),edit(q,'先先','先','repetition'),edit(q,'Kubernetis','Kubernetes')])));
 eq(r.suggestionText,'先把 Kubernetes 写到文档里。');eq(r.modelCalls,1);
 r=await go('I I prefer Kubernetis.',clean,withAI(q=>response(q,[edit(q,'I I','I','repetition'),edit(q,'Kubernetis','Kubernetes')])));
 eq(r.suggestionText,'I prefer Kubernetes.');
 r=await go('不要打开页面；金额 １２３ 元；Kubernetis。',ai,withAI(q=>response(q,[edit(q,'Kubernetis','Kubernetes')])));
 eq(r.suggestionText,'不要打开页面；金额 １２３ 元；Kubernetes。');
 r=await go('把马克当文档归档。',ai,withAI(q=>response(q,[edit(q,'马克当','Markdown')])));
 eq(r.suggestionText,'把Markdown文档归档。');
 r=await go('打开 Kubernetis，保留原稿。',local);
 eq(r.localText,'打开 Kubernetes，保留原稿。');eq(r.modelCalls,0);
 return count;
}
runSuite(E,(v,m)=>assert.ok(v,m),()=>new AbortController(),renderAppend).then(n=>console.log('R2 refinement controlled assertions: '+n)).catch(e=>{console.error(e);process.exitCode=1});
