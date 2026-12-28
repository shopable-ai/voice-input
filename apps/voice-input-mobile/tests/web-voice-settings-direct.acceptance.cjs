// Run from apps/voice-input-mobile with the loopback Expo Web server on 19160 or 19162.
// node tests/web-voice-settings-direct.acceptance.cjs <new-run-name> [group-regexp]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const {setTimeout: wait} = require('node:timers/promises');
const {chromium} = require('playwright');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const {writeMicrophoneTone} = require('./fixtures/microphone-tone.cjs');
const origin = process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:19162';
assert.ok(['http://127.0.0.1:19162','http://127.0.0.1:19160'].includes(origin));
const expectedBundle = process.env.VOICE_WEB_SHA256;
const endpoint = 'wss://focused-asr.example.test/online';
const funasr = 'wss://route-01.example.test/asr';
const cloud = 'wss://route-04.example.test/asr';
const ego = '/Applications/ego lite.app/Contents/MacOS/ego lite';
const run = process.argv[2] || new Date().toISOString().replace(/[:.]/g, '-');
assert.match(run, /^[a-z0-9_-]+$/i);
const filter = new RegExp(process.argv[3] || '.');
const root = join(__dirname, '../evidence/settings-ui-2026-12-24/direct');
const out = join(root, run);
fs.mkdirSync(root, {recursive:true});
fs.mkdirSync(out);
fs.mkdirSync(join(out, 'png'));
const id = value => value && sha256(value).slice(0, 12);
const save = (name, obj) => fs.writeFileSync(join(out, name+'.json'), JSON.stringify(obj, (k,v)=>k==='deliveryId'?id(v):v, 2)+'\n');
const report = {started:new Date().toISOString(), origin, viewport:{width:390,height:844},
  node:process.version, playwright:require('playwright/package.json').version, ego,
  runner:sha256(fs.readFileSync(__filename)), fixture:sha256(fs.readFileSync(require.resolve('./fixtures/focused-web-receiver.cjs'))),
  expectedBundle, bundles:[], groups:[], results:[]};
const written='已写入电脑输入框', newline='已在电脑输入框换行', undone='已撤销电脑上的上一句';
const blocked='请先配对电脑，或选择本地文稿。', noFocus='请在 Mac 上聚焦要写入的可编辑输入框。';
const changed='Mac 的原输入框、内容或选区已变化。原文已保留。';
const idle='按住说话，拖动选格式', pending='电脑结果待查，已保留原投递。';
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true});
const dialog=(p,name)=>p.getByRole('dialog',{name,exact:true});
const exact=(scope,text)=>scope.getByText(text,{exact:true});
const caption=p=>p.getByTestId('voice-transcript-caption');
const status=(p,text)=>caption(p).and(exact(p,text)).waitFor({timeout:11000});
const field=(text='AB',start=1,end=start,readOnly=false)=>({text,start,end,readOnly});
const receipt=r=>r&&({delivery:id(r.deliveryId),segment:id(r.segmentId),receipt:id(r.receiptId),state:r.state,
  applyStatus:r.applyStatus,reason:r.reason,revision:r.revision,range:r.appliedAnchor && {
    start:r.appliedAnchor.rangeStart,end:r.appliedAnchor.rangeEnd,unit:r.appliedAnchor.rangeUnit,hash:r.appliedAnchor.rangeHash}});
async function until(test, name, ms=9000) {
  const deadline=Date.now()+ms;
  while(!await test()) { if(Date.now()>deadline) throw Error('等待超时 '+name); await wait(25); }
}
async function more(p) {
  await btn(p.getByTestId('app-toolbar'),'更多操作').tap();
  const menu=dialog(p,'更多操作'); await menu.waitFor(); return menu;
}
async function hold(a, surface='gesture-handle') {
  const box=await a.p.getByTestId(surface).boundingBox(); assert.ok(box);
  const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
  const dispatch=(type,dy=0)=>a.cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y+dy}]});
  await dispatch('touchStart');
  return {move:dy=>dispatch('touchMove',dy), end:()=>dispatch('touchEnd')};
}
async function snap(a, stage, both=false) {
  const {p,r,d,c}=a;
  if(a.fillingCode) return;
  const frame={stage,ms:Date.now()-a.start,counts:counts(a),fields:await r.fields.read(),
    counters:await d.evaluate(()=>window.counters),ui:await ui(p)};
  for(const [name,page] of [['phone',p],['receiver',d]]) {
    if(name==='receiver'&&!both) continue;
    const png=await page.screenshot({timeout:7000});
    const file='png/'+sha256(png).slice(0,16)+'.png';
    if(!fs.existsSync(join(out,file))) fs.writeFileSync(join(out,file),png);
    frame[name]=file;
  }
  c.frames.push(frame);
  assert.equal(frame.counters.enter+frame.counters.submit,0);
  assert.equal(frame.fields.control.text,'对照字段 🟣\n');
  assert.equal(frame.fields.alternate.text,'另一个输入框 🟢');
  assert.doesNotMatch(frame.ui.home,/录音历史|历史录音|历史转写|待处理录音|失败录音|录音记录/);
  return frame;
}
function ui(p) {
  return p.evaluate(()=>{
    const get=id=>document.querySelector('[data-testid="'+id+'"]')?.textContent;
    const active=document.activeElement;
    return {caption:get('voice-transcript-caption'), draft:get('draft-content'),
      focus:active?.getAttribute('aria-label')||active?.getAttribute('data-testid')||active?.tagName,
      dialog:document.querySelector('[role="dialog"]')?.innerText,
      home:document.querySelector('[role="dialog"]')?'':document.body.innerText,
      actions:[...document.querySelectorAll('[role="button"]')].map(n=>n.getAttribute('aria-label')||n.textContent).filter(Boolean),
      ...window.probe,live:window.tracks.filter(t=>t.readyState==='live').length};
  });
}
function counts(a) {
  const {r}=a;
  return {captures:r.captureLog.length,checks:r.captureCount,connections:a.streams.length,
    pcm:a.streams.reduce((n,s)=>n+s.bytes,0),posts:r.posts.length,writes:r.writes.length,
    queries:r.queries.length,undo:r.undoPosts.length,undone:r.undoWrites.length};
}
async function scenario(a,key,expected,fn) {
  const {r,p}=a;
  const c=a.c={key,expected,frames:[],before:counts(a),start:a.events.length};
  const errors=a.errors.length;
  try {
    await fn();
    assert.deepEqual(a.errors.slice(errors),[]);
    c.verdict='通过';
  } catch(e) {
    c.verdict='失败'; c.error=e.message.slice(0,500);
    if(key!=='A07-CS07')await snap(a,'exception',true).catch(()=>{});
    console.error(key,e.stack.slice(0,620),c.frames.at(-1)?.ui.caption,a.errors.slice(errors));
    process.exitCode=1;
  }
  c.after=counts(a);
  c.events=a.events.slice(c.start);
  c.captures=r.captureLog.slice(c.before.captures).map(x=>({capture:id(x.id),field:x.field}));
  c.posts=r.posts.slice(c.before.posts).map(w=>({delivery:id(w.deliveryId),segment:id(w.segmentId),capture:id(w.invocationId),
    payload:w.payload,kind:w.kind,receiver:id(w.targetDeviceId),epoch:id(w.pairingEpoch)}));
  c.undo=r.undoPosts.slice(c.before.undo).map(w=>({delivery:id(w.deliveryId),operation:id(w.operationId)}));
  c.queries=r.queries.slice(c.before.queries).map(id);
  c.receipts=r.receiptEvents.slice(a.receipts).map(e=>({method:e.method,status:e.status,delivery:id(e.deliveryId),receipt:receipt(e.receipt)}));
  a.receipts=r.receiptEvents.length;
  c.writes=r.writes.slice(c.before.writes).map(e=>receipt(e.receipt));
  c.streams=a.streams.slice(c.before.connections).map(({socket,raw,...info})=>info);
  save(key,c);
  const last=c.frames.at(-1);
  report.results.push({key,expected,verdict:c.verdict,error:c.error,status:last?.ui.caption,actual:last?.fields.original,
    before:c.before,after:c.after,frames:c.frames.map(({stage,phone,receiver})=>({stage,phone,receiver}))});
  save('results',report);
  console.log(key,c.verdict,last?.ui.caption,JSON.stringify(last?.fields.original.text));
  if(c.verdict==='失败'&&!c.continue) throw Error(key);
}
function note(a,event,detail={}) { a.events.push({ms:Date.now()-a.start,event,...detail}); }
function installAudit(endpoint) {
  const probe=window.probe={calls:0,opened:0,inputs:[],captions:[],failures:0,handshakes:[]};
  window.tracks=[];
  // Keep synthetic copies inside this document, never touch the OS clipboard.
  probe.clipboard=[];
  Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async text=>{probe.clipboard.push(text)},readText:async()=>probe.clipboard.at(-1)
  }});
  const devices=navigator.mediaDevices;
  if(!devices) return;
  const gum=devices.getUserMedia.bind(devices);
  probe.order=[];
  const request=window.fetch.bind(window);
  window.fetch=async (url,opts)=>{
    const response=await request(url,opts);
    if(String(url).endsWith('/voice-input/receiver/exchange')&&opts?.body?.includes('/invocations')) probe.order.push('capture-response');
    return response;
  };
  devices.getUserMedia=async (...args)=>{
    probe.calls++;probe.order.push('mic');
    const stream=await gum(...args);probe.opened++;
    window.tracks.push(...stream.getTracks());return stream;
  };
  const play=HTMLMediaElement.prototype.play;
  probe.path=[];
  for(const type of ['pointerdown','pointermove','pointerup'])addEventListener(type,e=>{
    if(e.pointerType==='touch'&&e.target.closest?.('[data-testid="voice-transcript"]'))
      probe.path.push({type,x:e.clientX,y:e.clientY,ms:performance.now(),trusted:e.isTrusted});
  },true);
  HTMLMediaElement.prototype.play=function(...args){if(this.src.includes('voice-failure'))probe.failures++;return play.apply(this,args)};
  for(const type of ['pointerdown','pointerup','keydown','focusin']) addEventListener(type,e=>{
    const el=e.target.closest?.('[role="button"],[data-testid]');
    if(!el||e.target.matches('input,textarea')) return;
    probe.inputs.push({type,ms:Math.round(performance.now()),target:el.getAttribute('data-testid')||el.getAttribute('aria-label')||el.textContent.slice(0,24),
      trusted:e.isTrusted,pointer:e.pointerType,key:['Enter','Tab','Escape'].includes(e.key)?e.key:undefined});
  },true);
  new MutationObserver(()=>{
    const text=document.querySelector('[data-testid="voice-transcript-caption"]')?.textContent;
    if(text&&text!==probe.captions.at(-1))probe.captions.push(text);
  }).observe(document,{childList:true,characterData:true,subtree:true});
  const WS=window.WebSocket;
  window.WebSocket=new Proxy(WS,{construct(target,args){
    if(String(args[0])!==endpoint||!window.handshake)return Reflect.construct(target,args);
    const kind=window.handshake;
    const mock=new EventTarget();mock.readyState=0;
    const fire=type=>{probe.handshakes.push([type,performance.now()]);mock['on'+type]?.(new Event(type))};
    mock.close=()=>{mock.readyState=3;fire('close')};
    mock.send=()=>probe.handshakes.push(['unexpected-send',performance.now()]);
    probe.handshakes.push(['connecting',performance.now()]);
    if(kind==='reject')setTimeout(()=>fire('error'),30);
    else window.lateReady=()=>{mock.readyState=1;fire('open')};
    return mock;
  }});
}
async function group(browser,name,fn,{paired=true,mic=true}={}) {
  if(!filter.test(name))return;
  const ctx=await browser.newContext({locale:'zh-CN',viewport:report.viewport,hasTouch:true,serviceWorkers:'block'});
  const a={ctx,events:[],errors:[],streams:[],start:Date.now(),paired,receipts:0,management:[],bundleTasks:[]};
  const g={name}; report.groups.push(g);
  try {
    if(mic)await ctx.grantPermissions(['microphone'],{origin});
    else await ctx.grantPermissions([],{origin});
    await ctx.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin&&!url.pathname.startsWith('/voice-input/')&&!url.pathname.startsWith('/__voice_')&&route.request().method()==='GET')return route.continue();
      a.errors.push(Error('禁止未声明的网络请求 '+url.pathname));return route.abort();
    });
    for(const [key,field] of [['asr','services'],['receiver','candidates']])
      await ctx.route(origin+'/voice-input/'+key+'-discovery.json',route=>route.fulfill({json:{version:1,[field]:[]}}));
    const trace=[];
    trace.push=(event)=>note(a,event);
    const r=a.r=await installFocusedReceiver(ctx,origin,trace,a.errors);
    r.binding.deviceName='合成电脑';
    const base=origin+'/voice-input/receiver/';
    await ctx.route(base+'binding',route=>{
      note(a,'binding',{paired:a.paired,online:r.binding.online,epoch:a.paired?id(r.binding.pairingEpoch):null});
      return route.fulfill({body:JSON.stringify(a.paired?r.binding:null),contentType:'application/json'});
    });
    for(const kind of ['inspect','pair']) await ctx.route(base+kind,route=>{
      const req=route.request().postDataJSON();
      const ok=req.address===r.binding.address&&(kind==='inspect'||(req.pin===r.binding.pin&&req.code==='041234'));
      note(a,kind,{ok});a.management.push(kind);
      if(!ok)return route.fulfill({status:400,json:{reason:'invalid'}});
      if(kind==='pair')a.paired=true;
      return route.fulfill({json:kind==='inspect'?{address:req.address,pin:r.binding.pin,deviceName:r.binding.deviceName}:r.binding});
    });
    await ctx.routeWebSocket(/.*/,socket=>{
      if(socket.url()!==endpoint&&!(name==='consent'&&socket.url()===funasr)){
        socket.close();if(!socket.url().startsWith(origin.replace('http:','ws:')+'/'))a.errors.push(Error('未声明的套接字'));return;}
      const s={socket,url:socket.url(),frames:0,bytes:0,stop:0};a.streams.push(s);note(a,'open',{url:s.url});
      socket.onMessage(msg=>{
        try {
          if(typeof msg!=='string'){
            assert.ok(s.raw&&!s.stop&&msg.byteLength>0&&msg.byteLength<=1920&&msg.byteLength%2===0);
            if(!s.frames++)note(a,'first-pcm');s.bytes+=msg.byteLength;return;
          }
          const packet=JSON.parse(msg);
          if(packet.is_speaking){
            assert.ok(!s.raw&&packet.wav_name);
            assert.deepEqual(packet,{mode:'online',wav_name:packet.wav_name,is_speaking:true,wav_format:'pcm',audio_fs:16000,chunk_size:[5,10,5],chunk_interval:10,text_mode:'snapshot'});
            s.raw=packet.wav_name;s.attempt=id(s.raw);note(a,'init',{attempt:s.attempt});
          } else {
            assert.deepEqual(packet,{is_speaking:false});assert.equal(++s.stop,1);note(a,'stop',{pcm:s.bytes});
          }
        }catch(e){a.errors.push(e);socket.close()}
      });
    });
    Object.assign(r.target,{text:'AB',start:1,end:1});
    const d=a.d=await ctx.newPage();await installBrowserFields(d,r);
    await d.evaluate(()=>{
      window.counters={enter:0,submit:0};
      addEventListener('keydown',e=>{if(e.key==='Enter')window.counters.enter++},true);
      addEventListener('submit',e=>{e.preventDefault();window.counters.submit++},true);
    });
    const p=a.p=await ctx.newPage();p.setDefaultTimeout(6500);
    a.cdp=await ctx.newCDPSession(p);
    p.on('pageerror',e=>a.errors.push(e));
    p.on('response',res=>{
      const path=new URL(res.url()).pathname;
      if(!path.endsWith('.bundle')||!['script','document'].includes(res.request().resourceType()))return;
      a.bundleTasks.push(res.body().then(bytes=>{
        const hash=sha256(bytes);if(!report.bundles.includes(hash))report.bundles.push(hash);g.bundle=hash;
      }).catch(e=>a.errors.push(e)));
    });
    await p.addInitScript(installAudit,endpoint);
    await p.goto(origin,{timeout:90000});
    await p.getByTestId('draft-content').waitFor({timeout:30000});
    await Promise.all(a.bundleTasks);
    if(expectedBundle)assert.equal(g.bundle,expectedBundle,'主脚本有变更');
    await p.waitForFunction(()=>document.querySelector('[data-testid=draft-content]')?.textContent!=='正在打开本地文稿…');
    await exact(p,paired?'输入到 合成电脑':'电脑未配对').waitFor();
    await btn(p.getByTestId('app-toolbar'),'打开设置').click();
    const settings=dialog(p,'设置');await btn(settings,'更改地址').click();
    await settings.getByRole('textbox',{name:'识别服务地址',exact:true}).fill(endpoint);
    await btn(settings,'应用地址').click();
    const auth=settings.getByRole('switch',{name:'授权此识别服务',exact:true});
    if(!await auth.isChecked())await auth.click();
    await btn(settings,'关闭').click();await settings.waitFor({state:'hidden'});
    if(paired)await status(p,mic?idle:'麦克风未授权');
    await fn(a);
    await Promise.all(a.bundleTasks);
    assert.deepEqual(a.errors,[]); assert.ok(g.bundle,'实收 bundle');
  } catch(e) {
    g.failure=e.message.slice(0,400);process.exitCode=1;console.error(name,g.failure,a.errors);
  } finally {await ctx.close();save('results',report)}
}
async function resetField(a,value=field(),focus='original') {
  await a.d.evaluate(({value,focus})=>{
    const el=document.getElementById('original');el.value=value.text;el.readOnly=value.readOnly;
    el.focus();el.setSelectionRange(value.start,value.end);
    if(!focus)el.blur();else document.getElementById(focus).focus();
  },{value,focus});
}
function emit(a,s,text,final=false,mode='snapshot') {
  note(a,mode,{text,final,attempt:s.attempt});
  const packet={mode:'online',wav_name:s.raw,text,is_final:final};
  if(mode!=='early')packet.text_mode='snapshot';
  if(final&&mode!=='early')packet.through_samples=s.bytes/2;
  s.socket.send(JSON.stringify(packet));
}
async function begin(a,{start='hold',local=false,format=0,early=false}={}) {
  const {p,r}=a;
  const b=await snap(a,'before',true);
  const touch=start==='hold'?await hold(a):null;
  if(start==='key')await p.getByTestId('voice-pane').press('Enter');
  if(start==='tap'){
    assert.deepEqual(b.fields.original,field('A旧B',1,2));
    assert.equal(b.fields.focus,'original');
    await p.getByTestId('voice-transcript').tap();
    await btn(p,'停止').waitFor();
    const tapped=await snap(a,'tap',true);
    checkShortTouch(tapped.ui.path.slice(b.ui.path.length),0);
    assert.deepEqual(tapped.fields,b.fields);
    assert.equal(tapped.counts.posts,b.counts.posts);
  }
  await until(()=>a.streams[b.counts.connections]?.frames>=5,'真实浏览器采集的测试 PCM');
  const s=a.streams.at(-1);
  assert.equal(r.captureLog.length,b.counts.captures+(local?0:1));
  if(!local){
    const {readOnly,...expected}=b.fields.original;assert.deepEqual(r.captureLog.at(-1).field,expected);
    const events=a.events.slice(a.c.start).map(x=>x.event);
    assert.ok(events.indexOf('focus-captured')<events.indexOf('first-pcm'));
  }
  if(early){emit(a,s,'早到字幕',true,'early');await status(p,'早到字幕');await snap(a,'early')}
  emit(a,s,'识别初稿');await status(p,'识别初稿');await snap(a,'partial');
  emit(a,s,'修订字幕');await status(p,'修订字幕');
  if(format){await touch.move(format);await p.getByTestId('gesture-candidate').getByText(format<0?/取消本段/:format>95?/双换行/:/^换行/).waitFor()}
  const active=await snap(a,'recording',true);
  assert.equal(active.ui.opened,b.ui.opened+1);assert.equal(active.ui.live,1);
  assert.deepEqual(active.ui.order.slice(b.ui.order.length),local?['mic']:['capture-response','mic']);
  assert.equal(active.counts.posts,b.counts.posts);assert.deepEqual(active.fields,b.fields);
  assert.equal(active.ui.draft,b.ui.draft);
  return {s,touch,b,format,start};
}
async function stop(a,t) {
  note(a,t.touch?'release':'stop-tap');
  if(t.touch)await t.touch.end();else await btn(a.p,'停止').tap();
  await until(()=>t.s.stop===1,'停止帧');
  const frame=await snap(a,'stopped');
  assert.equal(frame.ui.live,0);assert.equal(frame.counts.posts,t.b.counts.posts);
  assert.equal(frame.ui.draft,t.b.ui.draft);
}
async function prove(a,t,payload,kind='segment') {
  const {r,p}=a;const {b}=t;
  await status(p,kind==='segment'?written:newline);
  const {text,start,end}=b.fields.original;
  const want=field(text.slice(0,start)+payload+text.slice(end),start+payload.length);
  const after=await snap(a,'proved',true);
  assert.deepEqual(after.fields.original,want);assert.equal(after.fields.focus,'original');
  assert.equal(r.posts.length,b.counts.posts+1);assert.equal(r.writes.length,b.counts.writes+1);
  const w=r.posts.at(-1),proof=r.writes.at(-1).receipt;
  assert.equal(w.kind,kind);assert.equal(w.payload,payload);assert.equal(w.invocationId,r.captureLog.at(-1).id);
  assert.equal(proof.deliveryId,w.deliveryId);assert.equal(proof.state,'APPLIED');assert.equal(proof.applyStatus,'PROVED');
  assert.equal(after.fields.changes.at(-1).deliveryId,w.deliveryId);
  const anchor=proof.appliedAnchor;const bytes=Buffer.from(want.text).subarray(anchor.rangeStart,anchor.rangeEnd);
  assert.equal(bytes.toString(),payload);assert.equal(sha256(bytes),anchor.rangeHash);
  assert.ok(r.receiptEvents.some(e=>e.deliveryId===w.deliveryId&&e.receipt?.state==='APPLIED'&&e.receipt.applyStatus==='PROVED'));
  assert.deepEqual(after.fields.control,b.fields.control);assert.deepEqual(after.fields.alternate,b.fields.alternate);
  assert.equal(after.fields.changes.length,b.fields.changes.length+1);
  assert.equal(after.ui.captions.slice(b.ui.captions.length).filter(x=>x===(kind==='segment'?written:newline)).length,1);
  if(kind==='segment'){
    const inputs=after.ui.inputs.slice(b.ui.inputs.length).filter(x=>x.type!=='focusin');
    if(t.start==='tap'){
      // The caption may receive pointerdown before the status surface captures pointerup.
      assert.deepEqual(inputs.map(e=>[e.type,e.pointer]),[
        ['pointerdown','touch'],['pointerup','touch'],['pointerdown','touch'],['pointerup','touch']]);
      assert.deepEqual(inputs.map(e=>e.target==='voice-transcript-caption'?'voice-transcript':e.target),
        ['voice-transcript','voice-transcript','hands-free','hands-free']);
    }else assert.deepEqual(inputs.map(e=>e.target),t.touch?['voice-pane','voice-pane']:['voice-pane','hands-free','hands-free']);
    assert.ok(inputs.every(e=>e.trusted));
    assert.ok(after.ui.draft.includes(t.raw));
  }
  assert.deepEqual(await r.fields.read(),after.fields);
  return w;
}
async function voice(a,text,opts={}) {
  const t=await begin(a,opts);await stop(a,t);t.raw=text;
  const gate=Promise.withResolvers();a.r.beforeWrite=()=>gate.promise;
  try {
    emit(a,t.s,text,true);emit(a,t.s,text,true);
    await until(()=>a.r.posts.length>t.b.counts.posts,'自动直写');
    const f=await snap(a,'sending');assert.deepEqual(f.fields,t.b.fields);assert.notEqual(f.ui.caption,written);
  }finally{gate.resolve();a.r.beforeWrite=async()=>{}}
  return prove(a,t,text+'\n'.repeat(opts.format>95?2:opts.format>0?1:0));
}
async function normal(a) {
  for(const [name,start,value,text] of [['zh','hold',field(),'中文测试。'],['en','key',field('A旧B',1,2),'Hello world.'],['mixed','hold',field(),'中英混说 EGO 🚀']]){
    await resetField(a,value);
    await scenario(a,'A02-'+name,(start==='key'?'键盘激活后触屏点停止，替换选区':'按住松手，行中插入')+'。修订录中零写，重复终帧只写一次，保留原稿',()=>voice(a,text,{start,early:name==='zh'}));
  }
}
function checkShortTouch(path,distance) {
  const start=path[0],end=path.at(-1);
  assert.equal(start.type,'pointerdown');assert.equal(end.type,'pointerup');
  assert.ok(path.every(e=>e.trusted));assert.ok(end.ms-start.ms<300,'本轮触摸必须短于 300 ms');
  assert.deepEqual([end.x,end.y],[start.x,start.y]);
  assert.equal(Math.max(...path.map(e=>Math.hypot(e.x-start.x,e.y-start.y))),distance);
}
async function tapGuard(a) {
  const {p,r}=a;
  await scenario(a,'A02-guard','语音状态框下滑再归中松手、手柄在焦点检查时快抬，均零开麦、零投递',async()=>{
    const b=await snap(a,'before',true);
    const edge=await hold(a,'voice-transcript');
    await edge.move(12);await edge.move(0);await edge.end();
    const quick=await snap(a,'threshold',true);
    checkShortTouch(quick.ui.path.slice(b.ui.path.length),12);
    quiet(b,quick);assert.deepEqual(quick.counts,b.counts);
    const swipe=await hold(a,'voice-transcript');
    await swipe.move(80);await status(p,'松手换行');await snap(a,'candidate');
    await swipe.move(0);await status(p,b.ui.caption);await snap(a,'center');await swipe.end();
    const centered=await snap(a,'released',true);
    quiet(b,centered);assert.deepEqual(centered.counts,b.counts);
    assert.equal(centered.ui.caption,b.ui.caption);assert.equal(centered.ui.failures,b.ui.failures);
    assert.equal(await p.getByTestId('hands-free').count(),0);

    // Release the handle during the receiver check, then let a valid capture arrive.
    const gate=Promise.withResolvers();
    r.beforeCapture=()=>gate.promise;
    try{
      const finger=await hold(a);
      await until(()=>r.captureCount===b.counts.checks+1,'手柄触发焦点检查');
      await status(p,'正在检查原接收目标…');
      await finger.end();note(a,'handle-released');
      await status(p,b.ui.caption);await snap(a,'quick-release',true);
    }finally{gate.resolve();r.beforeCapture=async()=>{}}
    await until(()=>r.captureLog.length===b.counts.captures+1,'快抬后迟到的捕获');
    await wait(260);
    const f=await snap(a,'late-capture',true);quiet(b,f,{valid:true});
    assert.deepEqual(f.counts,{...b.counts,checks:b.counts.checks+1,captures:b.counts.captures+1});
    assert.equal(f.ui.caption,b.ui.caption);assert.equal(f.ui.failures,b.ui.failures);
    assert.equal(await p.getByTestId('hands-free').count(),0);
  });
}
async function main() {
  const tmp=fs.mkdtempSync('/private/tmp/ego-direct-');let browser;
  try {
    const wav=join(tmp,'synthetic.wav');writeMicrophoneTone(wav);report.input=sha256(fs.readFileSync(wav));
    browser=await chromium.launch({executablePath:ego,args:['--disk-cache-size=1048576','--media-cache-size=1048576','--disable-background-networking','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+wav]});
    report.chromium=browser.version();
    await group(browser,'consent',consent);
    await group(browser,'normal',normal);
    await group(browser,'tap',a=>scenario(a,'A02-tap','单点语音状态框起录，再点停止，只替换 A旧B 的 [1,2) 一次',async()=>{
      await resetField(a,field('A旧B',1,2));
      await voice(a,'点启成功',{start:'tap'});
    }));
    await group(browser,'tap-guard',tapGuard);
    await group(browser,'pair',pairing,{paired:false});
    await group(browser,'gate',gates);
    await group(browser,'ready',readiness);
    await group(browser,'denied',denied,{mic:false});
    await group(browser,'fail',failures);
    await group(browser,'invalid',invalidation);
    await group(browser,'proof',unresolved);
    await group(browser,'copy',copyRejected);
    await group(browser,'line',lineCases);
    await group(browser,'undo',undoCases);
    assert.ok(report.groups.length);assert.equal(report.bundles.length,1,'本轮必须只有同一份实收主构建');
  } finally {
    try {await browser?.close()}finally{fs.rmSync(tmp,{recursive:true,force:true});}
    report.finished=new Date().toISOString();save('results',report);
    console.log(report.results.length,'checks',report.results.filter(x=>x.verdict==='失败').length,'failed',report.bundles);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
function quiet(b,f,{mic=false,valid=false}={}) {
  assert.deepEqual(f.fields,b.fields);assert.equal(f.ui.draft,b.ui.draft);
  assert.equal(f.ui.opened,b.ui.opened);assert.equal(f.ui.live,0);
  if(!mic)assert.equal(f.ui.calls,b.ui.calls);
  for(const key of ['pcm','posts','writes','undo','undone',...valid?[]:['captures']])assert.equal(f.counts[key],b.counts[key],key);
}
async function cold(a,label) {
  const b=await ui(a.p);const before=counts(a);
  await a.p.reload({timeout:30000});await exact(a.p,label).waitFor();await a.p.getByTestId('draft-content').waitFor();
  await a.p.waitForFunction(()=>{const draft=document.querySelector('[data-testid="draft-content"]')?.textContent;return draft&&draft!=='正在打开本地文稿…'});
  const f=await snap(a,'reload',true);assert.equal(f.ui.calls,0);assert.equal(f.ui.draft,b.draft);
  assert.deepEqual(f.counts,before);
}
async function block(a,reason) {
  const b=await snap(a,'before',true);const press=await hold(a);
  await status(a.p,reason);await snap(a,'blocked');await press.end();
  const f=await snap(a,'after',true);quiet(b,f);
  assert.equal(f.counts.connections,b.counts.connections);
  assert.equal(f.ui.failures,b.ui.failures+1);
}
async function select(a,name,label) {
  const p=a.p;const toggle=btn(p,'展开右侧设备');
  if(await toggle.isVisible())await toggle.tap();
  const item=btn(p.getByTestId('device-rail'),name);
  await item.tap();await exact(p,label).waitFor();
  assert.equal(await item.getAttribute('aria-pressed'),'true');
  await snap(a,'selected');
}
async function pairing(a) {
  const {p,r}=a;
  await scenario(a,'A00-unpaired','首次保持电脑意图，触摸和键盘都拒绝开麦，取消配对回到发起键',async()=>{
    await block(a,blocked);
    const b=await snap(a,'keyboard-before');await p.getByTestId('voice-pane').press('Enter');
    await until(async()=>(await ui(p)).failures===b.ui.failures+1,'键盘拒绝');
    const opener=p.getByTestId('app-toolbar').getByTestId('cloud-computer').and(btn(p,'配对电脑'));
    await opener.waitFor();
    assert.equal(await p.getByTestId('cloud-computer').count(),1);
    assert.equal(await p.getByTestId('voice-computer-action').count(),0);
    await opener.tap();const sheet=dialog(p,'电脑连接');
    await btn(sheet,'手动添加').click();await snap(a,'pair-form');
    await btn(sheet,'取消').click();await btn(sheet,'关闭').click();
    await sheet.waitFor({state:'hidden'});
    await p.waitForFunction(()=>document.activeElement?.getAttribute('data-testid')==='cloud-computer');
    assert.ok(await opener.evaluate(node=>node===document.activeElement));
    quiet(b,await snap(a,'refocus'));assert.equal(a.paired,false);
  });
  await scenario(a,'A00-local','主动选本地，重载仍为本地。录音只存手机，零电脑捕获',async()=>{
    await select(a,'本地文稿','本地写入');await cold(a,'本地写入');
    const t=await begin(a,{local:true});await stop(a,t);emit(a,t.s,'只保留在手机。',true);
    await exact(p.getByTestId('draft-pane'),'只保留在手机。').waitFor();
    const f=await snap(a,'saved',true);assert.deepEqual(f.fields,t.b.fields);assert.equal(r.captureCount+r.posts.length,0);
  });
  await scenario(a,'A00-pair','更多操作手填合成电脑，经身份检查与六位码配对。重载原配对和文稿保留，零投递',async()=>{
    const b=await snap(a,'before');await btn(await more(p),'电脑连接').tap();const sheet=dialog(p,'电脑连接');
    await btn(sheet,'手动添加').click();await sheet.getByRole('textbox',{name:'地址',exact:true}).fill(r.binding.address);
    await snap(a,'address');a.fillingCode=true;
    await sheet.getByRole('textbox',{name:'配对码',exact:true}).fill('041234');await btn(sheet,'配对').tap();
    await sheet.getByTestId('configured-computer').waitFor();a.fillingCode=false;
    assert.deepEqual(a.management,['inspect','pair']);await snap(a,'paired');
    await btn(sheet,'关闭').click();await exact(p,'输入到 合成电脑').waitFor();
    quiet(b,await snap(a,'bound'));await cold(a,'输入到 合成电脑');assert.equal(r.posts.length,0);
  });
  await scenario(a,'A00-switch','已配对选本地后重载保持本地，再选回电脑才可新录直写，之前的手机文稿保留',async()=>{
    await select(a,'本地文稿','本地写入');await cold(a,'本地写入');await select(a,r.binding.deviceName,'输入到 合成电脑');
    assert.equal(r.posts.length,0);await voice(a,'回到电脑');assert.ok((await ui(p)).draft.includes('只保留在手机。'));
  });
}
async function gates(a) {
  const {r}=a;
  await scenario(a,'A00-offline','原电脑离线，检查连接提示明确，恢复联网本身不补录',async()=>{
    Object.assign(r.binding,{online:false,receiveReady:false,applyReady:false});await a.p.reload();
    await exact(a.p,'文稿为空').waitFor();await exact(a.p,'电脑待检查').waitFor();await status(a.p,idle);
    await block(a,'无法连接已配对电脑。请确认接收器正在运行且手机与电脑连接同一局域网，再刷新状态。');
    Object.assign(r.binding,{online:true,receiveReady:true,applyReady:true});await cold(a,'输入到 合成电脑');
  });
  for(const [name,reason,message] of [['focus',null,noFocus],['readonly',null,noFocus],
    ['unsafe','UNSAFE_FOCUSED_TARGET','电脑接收器当前无法安全直写。可选择「本地文稿」录音，再手动粘贴到电脑。'],
    ['permission','ACCESSIBILITY_PERMISSION','请在 Mac 的「隐私与安全性 → 辅助功能」中授权接收器。']]){
    await scenario(a,'A00-'+name,message+' 本次不录、不投递，恢复后保持待机',async()=>{
      await resetField(a,field('AB',1,1,name==='readonly'),name==='focus'?'':'original');
      r.beforeCapture=async()=>reason;
      await block(a,message);r.beforeCapture=async()=>{};await resetField(a);
    });
  }
  await scenario(a,'A00-recover','恢复后主动新录，重新捕获并仅写一次',()=>voice(a,'恢复录音。'));
}
async function consent(a) {
  const {p}=a, settings=dialog(p,'设置');
  const auth=settings.getByRole('switch',{name:'授权此识别服务',exact:true});
  const open=async()=>{await btn(p.getByTestId('app-toolbar'),'打开设置').tap();await settings.waitFor()};
  const close=async()=>{await btn(settings,'关闭').tap();await settings.waitFor({state:'hidden'})};
  const choose=async (key,url)=>{
    await btn(settings,'更改地址').click();await settings.getByTestId('asr-gateway-'+key).click();
    await btn(settings,'应用地址').click();await exact(settings,url).waitFor();
    await auth.scrollIntoViewIfNeeded();assert.equal(await auth.isChecked(),false);
  };
  await scenario(a,'A01-consent','切至 04，读到云端处理说明，未授权起录只提示一次，不发音频',async()=>{
    const b=await snap(a,'before',true);await open();await choose('04',cloud);
    await exact(settings,'此网关会把本段录音转交云端识别。').waitFor();
    await snap(a,'cloud-off');await close();await block(a,'未开始录音 · 识别服务未授权');
    assert.deepEqual(counts(a),b.counts);
  });
  await scenario(a,'A07-return','选择 FunASR 01 并重新授权，重载后仅主动新段走 01，04 零连接',async()=>{
    await open();await choose('01',funasr);await auth.click();assert.ok(await auth.isChecked());
    await snap(a,'authorized');await close();await cold(a,'输入到 合成电脑');await status(p,idle);
    assert.equal(a.streams.length,0);await voice(a,'主动切回。');
    assert.deepEqual(a.streams.map(s=>s.url),[funasr]);
  });
}
async function readiness(a) {
  for(const mode of ['reject','timeout','quick']){
    await scenario(a,'A01-'+mode,mode==='quick'?'连接检查时快抬，迟到就绪仍不录音':(mode==='timeout'?'实际等满 3 秒':'握手拒绝')+'，一次故障提示，未开麦或投递',async()=>{
      const {p}=a;await p.evaluate(m=>{window.handshake=m},mode);
      const b=await snap(a,'before');const h=await hold(a);
      await p.waitForFunction(()=>window.probe.handshakes.length>0);
      if(mode==='quick')await h.end();
      else {
        if(mode==='timeout')await snap(a,'checking');
        await status(p,'未开始录音 · 语音服务无法连接，请检查设置');
        await snap(a,'blocked');await h.end();
      }
      if(mode!=='reject')await p.evaluate(()=>window.lateReady());
      await wait(260);const f=await snap(a,'after',true);quiet(b,f,{valid:true});
      assert.equal(f.ui.failures-b.ui.failures,mode==='quick'?0:1);
      assert.ok(!f.ui.handshakes.some(([e])=>e==='unexpected-send'));
      if(mode==='timeout')assert.ok(f.ui.handshakes[1][1]-f.ui.handshakes[0][1]>=2900);
      await p.evaluate(()=>{window.handshake=null;window.probe.handshakes=[]});
    });
  }
  await scenario(a,'A01-ready','恢复并重载不自启，主动新段才写入',async()=>{await cold(a,'输入到 合成电脑');await voice(a,'服务恢复。')});
}
async function denied(a) {
  await scenario(a,'A01-mic','浏览器拒绝麦克风，无成功音轨、PCM 或投递。恢复授权重载无补录',async()=>{
    const b=await snap(a,'before');const h=await hold(a);
    await status(a.p,'麦克风未授权');await h.end();await dialog(a.p,'设置').waitFor();
    const f=await snap(a,'denied',true);quiet(b,f,{mic:true,valid:true});assert.equal(f.ui.calls,0);
    await a.ctx.grantPermissions(['microphone'],{origin});await cold(a,'输入到 合成电脑');
  });
  await scenario(a,'A01-mic-ready','恢复浏览器麦克风后新段实写一次',()=>voice(a,'恢复权限。'));
}
async function failures(a) {
  const {p,r}=a;
  for(const [name,message,action] of [
    ['cancel','已取消本段','录音上滑取消'],['cancel-stop','已取消本段','停止等待中取消'],
    ['reject','流式识别连接已中断，请重说','录中服务拒绝 1013'],['disconnect','流式识别连接已中断，请重说','录中断线 1011'],
    ['empty','未识别到内容，可重说','空终稿'],['spaces','未识别到内容，可重说','空白终稿'],['timeout','识别超时，请重说','停录等待实际 8 秒超时']]){
    await scenario(a,'A03-'+name,action+'，原稿不变，零投递，迟到终稿无效',async()=>{
      const t=await begin(a,{format:name==='cancel'?-105:0});const {s}=t;
      if(name==='cancel')await t.touch.end();
      else if(['reject','disconnect'].includes(name)){
        const code=name==='reject'?1013:1011;note(a,'close',{code});s.socket.close({code});
        await status(p,message);await t.touch.end();
      } else {
        await stop(a,t);
        if(name==='cancel-stop')await btn(p,'取消本段').tap();
        if(name==='empty'||name==='spaces')emit(a,s,name==='empty'?'':'   ',true);
      }
      await status(p,message);const f=await snap(a,'terminal',true);
      if(name==='timeout')assert.ok(f.ms-a.events.findLast(x=>x.event==='release').ms>=7900);
      const bytes=s.bytes;
      emit(a,s,'迟到文字',true,'late');await wait(180);
      const after=await snap(a,'late');assert.equal(after.ui.live,0);assert.equal(s.bytes,bytes);
      assert.equal(after.ui.draft,t.b.ui.draft);assert.deepEqual(after.fields,t.b.fields);
      assert.equal(after.counts.posts,t.b.counts.posts);assert.equal(after.counts.connections,t.b.counts.connections+1);
      assert.ok(!after.ui.captions.slice(t.b.ui.captions.length).includes(written));
      if(name==='timeout'){
        await btn(p.getByTestId('app-toolbar'),'打开设置').tap();const settings=dialog(p,'设置');
        await btn(settings,'语音服务').waitFor();
        await settings.getByTestId('active-asr-address').waitFor();
        const screen=await snap(a,'recovery-settings');
        a.c.recoveryOffered=screen.ui.dialog.includes('待处理录音');
        await btn(settings,'关闭').tap();await settings.waitFor({state:'hidden'});
      }
    });
  }
  await scenario(a,'A07-recovery','主动新段中注入所有旧会话的迟到结果，只有新段写入',async()=>{
    const old=a.streams.slice();const t=await begin(a);for(const s of old)emit(a,s,'旧段',true,'late');
    await stop(a,t);t.raw='重新录入。';emit(a,t.s,t.raw,true);await prove(a,t,t.raw);
    assert.equal(r.posts.length,1);assert.equal(new Set(a.streams.map(s=>s.raw)).size,a.streams.length);
  });
}
async function invalidation(a) {
  const {d,p,r}=a;
  for(const [mode,why] of [['switch','切焦'],['back','切走再切回并由接收器作废捕获'],['edit','改动正文'],['selection','移动光标']]){
    await scenario(a,'A04-'+mode,why+'，有效终稿只在手机保留，原框与另两框无额外改动',async()=>{
      await resetField(a);const t=await begin(a);
      if(mode==='switch'||mode==='back')await d.locator('#alternate').focus();
      if(mode==='back'){
        await snap(a,'away',true);r.expireCaptures();note(a,'fixture-expired');await d.locator('#original').focus();
      } else if(mode==='edit')await resetField(a,field('A改B',2));
      else if(mode==='selection')await resetField(a,field('AB',2));
      const baseline=await snap(a,'invalidated',true);
      await stop(a,t);const text='原文保留 '+mode;emit(a,t.s,text,true);await status(p,changed);
      const f=await snap(a,'rejected',true);
      assert.ok(f.ui.draft.includes(text));assert.ok(await btn(p,'复制全文').isVisible());
      assert.deepEqual(f.fields,baseline.fields);assert.equal(f.counts.posts,t.b.counts.posts+1);
      assert.equal(f.counts.writes,t.b.counts.writes);const proof=r.rejections.at(-1);
      assert.equal(proof.deliveryId,r.posts.at(-1).deliveryId);assert.equal(proof.state,'NOT_APPLIED');
      assert.equal(proof.applyStatus,'REJECTED');assert.equal(proof.reason,'FOCUS_CHANGED');
    });
  }
  await scenario(a,'A04-restored','原目标重新聚焦后，仅主动新录生效',async()=>{await resetField(a);await voice(a,'恢复焦点。')});
}
async function copyRejected(a) {
  const {p,d,r}=a;
  await scenario(a,'A04-CS08','首段已写，第二段失焦拒写。查看投递仅复制第二段含尾部 LF，模拟粘贴前零补写',async()=>{
    const first=await voice(a,'首段已写。');
    const t=await begin(a,{format:51});await d.locator('#alternate').focus();
    const b=await snap(a,'invalidated',true);await stop(a,t);emit(a,t.s,'手动保留',true);await status(p,changed);
    assert.equal(r.posts.length,2);
    const second=r.posts[1];assert.notEqual(second.deliveryId,first.deliveryId);
    const rec=r.receiptEvents.at(-1).receipt;
    assert.deepEqual([rec.deliveryId,rec.state,rec.applyStatus,rec.reason],
      [second.deliveryId,'NOT_APPLIED','REJECTED','FOCUS_CHANGED']);
    const rejected=await snap(a,'rejected',true);
    assert.equal(rejected.counts.writes,1);assert.deepEqual(rejected.fields,b.fields);
    assert.ok(rejected.ui.draft.includes(first.payload)&&rejected.ui.draft.includes('手动保留'));
    const menu=await more(p);await btn(menu,'查看投递').waitFor();await snap(a,'menu');
    await btn(menu,'查看投递').tap();
    const panel=p.getByTestId('receiver-delivery'), copy=btn(panel,'复制待确认文字');
    await copy.waitFor();const review=await snap(a,'copy-review',true);
    assert.deepEqual(review.ui.clipboard,[]);assert.deepEqual(review.fields,b.fields);
    assert.deepEqual(review.counts,rejected.counts);
    await copy.tap();await p.waitForFunction(()=>window.probe.clipboard.length===1);
    const copied=await p.evaluate(()=>navigator.clipboard.readText());
    const f=await snap(a,'copied',true);assert.deepEqual(f.fields,b.fields);
    assert.deepEqual(f.counts,rejected.counts);assert.deepEqual(f.ui.clipboard,[second.payload]);
    assert.equal(copied,'手动保留\n');assert.equal(f.ui.draft,rejected.ui.draft);
    await d.locator('#original').focus();await d.keyboard.insertText(copied);
    const after=await snap(a,'manual-paste',true);
    assert.deepEqual(after.fields.original,field('A'+first.payload+copied+'B',1+first.payload.length+copied.length));
    assert.deepEqual(after.counts,f.counts);assert.equal(after.counts.writes,1);
  });
}
async function unresolved(a) {
  const {p,d,r}=a;
  let wire;
  await scenario(a,'A04-pending','原框已写，手机只收到 RECEIVED，阻断原 ID 查询，显示待查且不报成功',async()=>{
    const t=await begin(a,{start:'key'});await stop(a,t);
    r.postReceipt=entry=>{const {appliedAnchor,...partial}=entry.receipt;return {...partial,state:'RECEIVED',applyStatus:'NOT_REQUESTED',revision:1}};
    const gate=Promise.withResolvers();r.beforeQuery=async()=>{await gate.promise;r.offline=true};
    try{
      emit(a,t.s,'待查',true);await until(()=>r.queries.length===1,'原 ID 查证');
      const interim=await snap(a,'received',true);assert.ok(!interim.ui.captions.includes(written));
      assert.equal(interim.ui.caption,'正在向电脑发送…');assert.equal(r.receiptEvents[0].receipt.state,'RECEIVED');
      wire=r.posts[0];assert.deepEqual(interim.fields.original,field('A待查B',3));
      assert.equal(r.writes[0].receipt.applyStatus,'PROVED');assert.equal(r.writes[0].receipt.deliveryId,wire.deliveryId);
    }finally{gate.resolve()}
    await status(p,pending);const f=await snap(a,'pending',true);
    assert.deepEqual(r.queries,[wire.deliveryId]);assert.equal(f.counts.writes,1);assert.equal(f.counts.posts,1);
    assert.ok(!f.ui.captions.includes(written));assert.ok(f.ui.draft.includes('待查'));
  });
  await scenario(a,'A06-pending','前笔待查时上滑不撤销',async()=>{
    const b=await snap(a,'before');const touch=await hold(a,'voice-transcript');await touch.move(-80);
    await status(p,'松手撤销上一句');await snap(a,'candidate');await touch.end();
    await status(p,'上一句的写入结果待查，请先查询原投递。');const f=await snap(a,'blocked',true);quiet(b,f);assert.deepEqual(f.counts,b.counts);
  });
  const panel=p.getByTestId('receiver-delivery');
  await scenario(a,'A04-query','复网换焦重载，显式查询原电脑原 ID。查证成功后原面板无发送、复制或重试，零改投、零重发',async()=>{
    r.offline=false;r.beforeQuery=async()=>{};r.expireCaptures();await d.locator('#alternate').focus();
    const baseline=await r.fields.read();await cold(a,'输入到 合成电脑');
    const menu=await more(p);await btn(menu,'查看投递').tap();await btn(panel,'查询原投递').waitFor();
    const f=await snap(a,'review',true);a.pendingActions=f.ui.actions;
    await btn(panel,'查询原投递').tap();await panel.waitFor({state:'hidden'});await status(p,written);
    assert.equal(await p.getByRole('dialog').count(),0);await snap(a,'confirmed',true);
    const receipt=r.receiptEvents.at(-1).receipt;
    assert.deepEqual([receipt.deliveryId,receipt.state,receipt.applyStatus],[wire.deliveryId,'APPLIED','PROVED']);
    assert.deepEqual(r.queries,[wire.deliveryId,wire.deliveryId]);assert.equal(r.posts.length,1);assert.equal(r.writes.length,1);
    assert.deepEqual(await r.fields.read(),baseline);
    for(const label of ['复制待确认文字','明确重试原投递','发送到电脑','发送当前文稿','查询原投递'])
      assert.equal(await btn(panel,label).count(),0,'查证成功后查看投递面板不应提供'+label);
  });
  await scenario(a,'A07-CS07','待查时投递面板只允许查询，不能复制待确认文字、重发或发送',async()=>{
    a.c.frames.push(...JSON.parse(fs.readFileSync(join(out,'A04-query.json'))).frames.filter(f=>f.stage==='review'));
    assert.ok(a.pendingActions.includes('查询原投递'));
    assert.deepEqual(a.pendingActions.filter(x=>['复制待确认文字','明确重试原投递','发送到电脑'].includes(x)),[]);
  });
  await scenario(a,'A04-menu','查证成功自动收起，更多操作保留单击全文入口。只检查入口，零新增请求或写入',async()=>{
    const b=await snap(a,'confirmed',true);
    assert.equal(await panel.count(),0);
    const menu=await more(p);const send=btn(menu,'发送到电脑');await send.waitFor();
    assert.ok(await send.isEnabled());assert.equal(await btn(menu,'查看投递').count(),0);
    await snap(a,'send-menu');await p.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
    const f=await snap(a,'send-entry',true);quiet(b,f);assert.deepEqual(f.counts,b.counts);
    assert.deepEqual(f.ui.clipboard,[]);
  });
}
async function shortcut(a,kind,method='swipe') {
  const {p,r}=a;const b=await snap(a,'before',true);
  if(method==='swipe'){
    const finger=await hold(a,'voice-transcript');await finger.move(kind==='换行'?80:-80);
    await status(p,'松手'+kind);const f=await snap(a,'candidate');assert.deepEqual(f.counts,b.counts);
    assert.deepEqual(f.fields,b.fields);await finger.end();
  } else {
    let menu;
    if(method==='keyboard'){
      const trigger=btn(p.getByTestId('app-toolbar'),'更多操作');
      await trigger.focus();await p.keyboard.press('Enter');menu=dialog(p,'更多操作');await menu.waitFor();
      const item=btn(menu,kind);const focused=()=>item.evaluate(el=>el===document.activeElement);
      for(let i=0;i<15&&!await focused();i++)await p.keyboard.press('Tab');
      assert.ok(await focused(),'Tab 聚焦指定菜单项');await snap(a,'menu-keyboard');
      assert.ok(await focused(),'Enter 前仍聚焦同一项');await p.keyboard.press('Enter');
    } else {menu=await more(p);await snap(a,'menu');await btn(menu,kind).tap()}
    await menu.waitFor({state:'hidden'});
    await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='更多操作');
  }
  return b;
}
async function noAudio(a,b) {
  const f=await ui(a.p);assert.equal(f.calls,b.ui.calls);assert.equal(f.opened,b.ui.opened);assert.equal(f.failures,b.ui.failures);
  assert.equal(f.draft,b.ui.draft);assert.equal(counts(a).connections,b.counts.connections);
  assert.equal(counts(a).pcm,b.counts.pcm);
}
async function lf(a,method) {
  const b=await shortcut(a,'换行',method);await prove(a,{b},String.fromCharCode(10),'newline');await noAudio(a,b);
}
async function undo(a,expected,method,reason,delta=1) {
  const {r,p}=a;const b=await shortcut(a,'撤销上一句',method);
  await status(p,reason||undone);const f=await snap(a,reason?'blocked':'undone',true);await noAudio(a,b);
  assert.equal(f.counts.posts,b.counts.posts);assert.equal(f.counts.captures,b.counts.captures);
  assert.equal(f.counts.undo-b.counts.undo,delta);assert.equal(f.counts.undone-b.counts.undone,reason?0:1);
  if(delta){
    const wire=r.posts.findLast(w=>w.kind==='segment');const op=r.undoPosts.at(-1);const rec=r.receiptEvents.at(-1).receipt;
    assert.equal(op.deliveryId,wire.deliveryId);assert.equal(rec.deliveryId,wire.deliveryId);
    assert.deepEqual([rec.state,rec.applyStatus],reason?['NOT_APPLIED','REJECTED']:['UNDONE','UNDONE']);
    if(!reason)assert.equal(f.fields.changes.at(-1).deliveryId,wire.deliveryId);
  }
  if(reason)assert.deepEqual(f.fields,b.fields);else assert.deepEqual(f.fields.original,expected);
  assert.deepEqual(await r.fields.read(),f.fields);
}
async function lineCases(a) {
  const {r,p}=a;
  for(const [method,pos] of [['swipe',1],['tap',2],['keyboard',1]]){
    await scenario(a,'A05-'+method,method+'，AB 光标 '+pos+'，仅插一枚 LF，零录音和提交',async()=>{
      await resetField(a,field('AB',pos));await lf(a,method);
    });
  }
  for(const [mode,msg] of [['selection','请在电脑上放置光标后再换行。'],['readonly',noFocus],['blur',noFocus],['single','换行需要多行输入框。']]){
    await scenario(a,'A05-'+mode,msg+' 所有字段和手机文稿不变',async()=>{
      await resetField(a,mode==='selection'?field('ABC',1,2):field('AB',1,1,mode==='readonly'),mode==='blur'?'':'original');
      if(mode==='single'){
        r.multiline=false;
        await a.d.evaluate(()=>{
          const el=document.getElementById('original');const form=document.createElement('form');
          const input=document.createElement('input');input.id=el.id;input.value=el.value;form.append(input);
          el.replaceWith(form);input.focus();input.setSelectionRange(1,1);
        });
        const read=r.fields.read;
        r.fields.read=async()=>({...await read(),original:await a.d.locator('#original').evaluate(el=>({text:el.value,start:el.selectionStart,end:el.selectionEnd,readOnly:el.readOnly}))});
      }
      const b=await shortcut(a,'换行');await status(p,msg);const f=await snap(a,'rejected',true);
      await noAudio(a,b);assert.deepEqual(f.fields,b.fields);assert.equal(f.counts.writes,b.counts.writes);
      assert.equal(f.counts.posts-b.counts.posts,msg===noFocus?0:1);
      if(msg!==noFocus){const rec=r.receiptEvents.at(-1).receipt;assert.equal(rec.deliveryId,r.posts.at(-1).deliveryId);
        assert.deepEqual([rec.state,rec.applyStatus],['NOT_APPLIED','REJECTED'])}
    });
  }
}
async function undoCases(a) {
  const nl=String.fromCharCode(10);
  const empty='没有可撤销的电脑语音写入。';
  await scenario(a,'A06-empty','无可撤销记录，零撤销请求',()=>undo(a,null,'swipe',empty,0));
  await scenario(a,'A06-first','普通语音插入甲',()=>voice(a,'甲'));
  await scenario(a,'A06-near','第二笔语音附近档 LF，和正文同一笔',()=>voice(a,'乙，🚀',{format:51}));
  await scenario(a,'A06-lf','另插一枚独立 LF',()=>lf(a,'swipe'));
  await scenario(a,'A06-undo','上滑只删第二笔及其格式 LF，保留甲和独立 LF',()=>undo(a,field('A甲'+nl+'B',2),'swipe'));
  await scenario(a,'A06-repeat','再次撤销不能删第一笔或独立 LF',()=>undo(a,null,'swipe',empty,0));
  await resetField(a,field('A旧B',1,2));
  await scenario(a,'A06-replace','选中旧，点停止后只替换该范围',()=>voice(a,'新',{start:'key'}));
  await scenario(a,'A06-restore','菜单撤销恢复原文及原选区',()=>undo(a,field('A旧B',1,2),'tap'));
  await resetField(a);
  await scenario(a,'A04-same-1','第一段同文，重复终帧只写一次',()=>voice(a,'同文'));
  await scenario(a,'A04-same-2','主动另录同文，只新增一次且段号不同',async()=>{
    const before=a.r.posts.at(-1);const w=await voice(a,'同文');assert.notEqual(w.segmentId,before.segmentId);assert.notEqual(w.deliveryId,before.deliveryId);
  });
  await scenario(a,'A06-same','菜单键盘撤销只移除同文第二笔',()=>undo(a,field('A同文B',3),'keyboard'));
  await resetField(a);
  await scenario(a,'A06-far','远档格式附两个 LF 的单笔语音',()=>voice(a,'远档',{format:110}));
  await a.d.locator('#alternate').focus();
  await scenario(a,'A06-focus','切到其他框拒绝撤销，不改投',()=>undo(a,null,'swipe','请在 Mac 上回到上一句写入的原输入框。'));
  await resetField(a);
  await scenario(a,'A06-edit-base','插入将被手动改动的语音',()=>voice(a,'原句'));
  await resetField(a,field('A改句B',3));
  await scenario(a,'A06-conflict','手动改动原范围后拒绝撤销',()=>undo(a,null,'swipe','无法验证上一句的原输入框和写入范围。'));
}
