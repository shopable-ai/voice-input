'use strict';
// Baidu adapter, simulated upstream and loopback TLS. The temporary certificate
// is trusted only by this test's Node WSS client. Never modify the system store.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {mkdir, mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const tls = require('node:tls');
const net = require('node:net');
const WebSocket = require('ws');
const {chromium} = require('playwright');
const {installFixture, STREAM_URL, MODEL_ROUTE, until} = require('./fixtures/text-refinement-web.cjs');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const origin = new URL(process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:19162').origin;
const output = process.env.VOICE_SETTINGS_EVIDENCE;
const host = 'route-baidu.example.test';
const url = 'wss://' + host + '/asr';
const raw = '请用马克当格式。第二句。';

async function listener(t, run) {
  const child = spawn(process.env.VOICE_ROUTE_PYTHON || 'python3', ['-B','-u',
    join(__dirname,'../../../services/baidu-asr/fixture.py'),'--port','0','--allow-origin',origin],
    {env:{PATH:process.env.PATH, PYTHONUTF8:'1'},stdio:['ignore','pipe','inherit']});
  const stopped = once(child,'close');
  t.after(async () => { if (child.exitCode===null && !child.signalCode) child.kill(); await stopped; });
  const lines = createInterface({input:child.stdout});
  const [endpoint] = await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(12000)}),
    stopped.then(() => { throw Error('Baidu fixture unavailable'); })]);
  lines.close();
  assert.match(endpoint,/^ws:\/\/127\.0\.0\.1:\d+\/asr$/);
  const dir = await mkdtemp(join(tmpdir(),'settings-wss-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  execFileSync(process.env.OPENSSL || 'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN='+host,'-addext','subjectAltName=DNS:'+host,'-out','test.crt','-keyout','test.key'],{cwd:dir,stdio:'ignore'});
  const cert = await readFile(join(dir,'test.crt')), key = await readFile(join(dir,'test.key'));
  const sockets = new Set();
  const server = tls.createServer({key,cert}, socket => {
    const adapter = net.connect(Number(new URL(endpoint).port),'127.0.0.1');
    for (const s of [socket,adapter]) {
      sockets.add(s); s.on('error',()=>s.destroy());
      s.on('close',()=>{ sockets.delete(s); (s===adapter?socket:adapter).destroy(); });
    }
    socket.pipe(adapter).pipe(socket);
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  const port = server.address().port;
  const dial = ca => new WebSocket('wss://127.0.0.1:'+port+'/asr', {ca,servername:host,origin,handshakeTimeout:4000});
  const negative = dial();
  const [error] = await once(negative,'error');
  assert.equal(error.code,'DEPTH_ZERO_SELF_SIGNED_CERT');
  run.untrusted = error.code;
  return {port,connect:()=>dial(cert)};
}

test('Baidu preset sends only to an independent adapter over verified test TLS', {timeout:90000}, async t => {
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  if (output) await mkdir(output,{recursive:true});
  const run = {started:new Date().toISOString(),upstream:'simulated',endpoint:url,requests:0,bytes:0,replies:[],errors:[]};
  const {port,connect} = await listener(t,run);
  const browser = await chromium.launch({executablePath:process.env.VOICE_BROWSER_EXECUTABLE,
    args:['--no-proxy-server','--host-resolver-rules=MAP '+host+':443 127.0.0.1:'+port]});
  t.after(()=>browser.close());
  const ctx = await browser.newContext({locale:'zh-CN',viewport:{width:390,height:844},permissions:['microphone'],serviceWorkers:'block'});
  await ctx.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await ctx.route(origin+MODEL_ROUTE, route => route.fulfill({status:404}));
  await ctx.addInitScript(installFixture,{streamUrl:STREAM_URL,modelRoute:MODEL_ROUTE,focusedReceiver:true});
  const receiver = await installFocusedReceiver(ctx,origin,[],run.errors);
  const fields = await ctx.newPage(); await installBrowserFields(fields,receiver);
  const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const shot = async (name,target=page)=>{if (output) await target.screenshot({path:join(output,name+'.png')});};
  const click = name => page.getByRole('button',{name,exact:true}).click();
  const start = () => page.getByTestId('voice-pane').press('Enter');
  const status = value => page.getByTestId('voice-transcript-caption').and(page.getByText(value,{exact:true})).waitFor();
  const counters = () => page.evaluate(()=>({microphone:window.textRefinementAudit.microphone,models:window.textRefinementAudit.model.length}));
  const bundle = page.waitForResponse(r=>new URL(r.url()).pathname==='/index.ts.bundle');
  try {
    await page.goto(origin); run.build=sha256(await (await bundle).body());run.browser=browser.version();
    run.before=await receiver.fields.read();
    await click('打开设置'); await click('更改地址'); await page.getByTestId('asr-gateway-baidu').click();
    assert.equal(await page.getByLabel('识别服务地址',{exact:true}).inputValue(),url);
    await click('应用地址'); await page.getByText('百度语音识别',{exact:true}).waitFor();
    const grant=page.getByRole('switch',{name:'授权此识别服务'});
    assert.equal(await grant.isChecked(),false); await grant.click(); await shot('approved'); await click('关闭');
    // EGO itself must reject an untrusted local gateway before recording.
    const debug=await ctx.newCDPSession(page);
    await debug.send('Network.enable');
    debug.on('Network.webSocketFrameError',event=>{run.handshakeError=event.errorMessage;});
    await start(); await status('未开始录音 · 语音服务无法连接，请检查设置'); await shot('untrusted');
    await debug.detach();
    assert.match(run.handshakeError,/ERR_CERT_AUTHORITY_INVALID/);
    run.denied=await counters();assert.equal(run.denied.microphone,0);assert.equal(receiver.posts.length,0);
    // Only this exact preset uses the test trust store. Forward the real frames
    // unchanged. Browser origin, URL and deployed protocol are checked separately.
    await page.routeWebSocket(url,async client=>{
      run.requests++;
      const remote=connect();remote.on('error',e=>run.errors.push(e.code));
      await once(remote,'open');
      run.tls={authorized:remote._socket.authorized,protocol:remote._socket.getProtocol(),name:remote._socket.getPeerCertificate().subject.CN};
      remote.on('message',message=>{run.replies.push(JSON.parse(message));client.send(message.toString());});
      remote.on('close',()=>client.close()); client.onClose(()=>remote.close());
      client.onMessage(frame=>{
        if (typeof frame==='string') {
          const c=JSON.parse(frame);
          if (c.is_speaking) run.init=c; else run.stop=c;
        } else run.bytes+=frame.length;
        remote.send(frame);
      });
    });
    await page.reload(); await status('按住说话，拖动选格式'); await shot('idle');
    await start(); await status('请用马克当格式。第二句'); await shot('live');
    assert.deepEqual(run.replies.map(r=>r.text),['请用马克档','请用马克当','请用马克当格式。','请用马克当格式。第二具','请用马克当格式。第二句']);
    assert.ok(run.replies.every(r=>!r.is_final && r.text_mode==='snapshot'));
    assert.equal(await page.getByTestId('draft-content').innerText(),'文稿为空');
    run.livePosts=receiver.posts.length;assert.equal(run.livePosts,0);assert.deepEqual(await receiver.fields.read(),run.before);
    await click('停止'); await shot('stop');
    await until(()=>receiver.writes.length,n=>n===1,'proved write'); await status('已写入电脑输入框');
    await shot('written'); await shot('fields',fields);
    run.after=await receiver.fields.read();run.draft=await page.getByTestId('draft-content').innerText();
    run.allowed=await counters();run.posts=receiver.posts.length;
    const {wire,receipt}=receiver.writes[0];
    run.proof={deliveryId:wire.deliveryId,receiptId:receipt.receiptId,state:receipt.state,status:receipt.applyStatus};
    assert.deepEqual([run.tls.authorized,run.tls.name,run.requests,run.posts,run.allowed.microphone,run.allowed.models],[true,host,1,1,1,0]);
    assert.deepEqual(run.stop,{is_speaking:false});assert.ok(run.bytes>0);
    const finals=run.replies.filter(r=>r.is_final);assert.equal(finals.length,1);
    assert.deepEqual([finals[0].wav_name,finals[0].text,finals[0].through_samples],[run.init.wav_name,raw,run.bytes/2]);
    assert.deepEqual([receipt.deliveryId,receipt.state,receipt.applyStatus,wire.payload],[wire.deliveryId,'APPLIED','PROVED',raw]);
    assert.deepEqual(run.after.original,{...run.before.original,text:run.before.original.text.replace('旧',raw),start:2+raw.length,end:2+raw.length});
    assert.deepEqual(run.after.control,run.before.control);assert.deepEqual(run.after.alternate,run.before.alternate);
    assert.equal(run.draft,raw);assert.deepEqual(run.errors,[]);run.finished=new Date().toISOString();
  } finally {
    if (output) await writeFile(join(output,'results.json'),JSON.stringify(run,null,2));
  }
});
