'use strict';
// Local Expo development build. Change only Expo's public gateway map across
// page launches so every deployment sees the same origin and SQLite database.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdir, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {chromium} = require('playwright');
const {installFixture, STREAM_URL, MODEL_ROUTE, until} = require('./fixtures/text-refinement-web.cjs');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const origin = new URL(process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:19160').origin;
const output = process.env.VOICE_SETTINGS_EVIDENCE;
const addresses = Object.fromEntries(['01','04','05','07','baidu'].map(id => [id,'wss://route-' + id + '.example.test/asr']));

test('F05: address, approved recipient and retry boundaries at the speech settings entry', {timeout: 180000}, async t => {
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  if (output) await mkdir(output, {recursive: true});
  const browser = await chromium.launch({executablePath: process.env.VOICE_BROWSER_EXECUTABLE});
  t.after(() => browser.close());
  const ctx = await browser.newContext({locale: 'zh-CN', viewport: {width:390,height:844}, hasTouch:true,
    permissions:['microphone'], serviceWorkers:'block'});
  const builds = [], cases = [], errors = [];
  const audit = {started:new Date().toISOString(), browser:browser.version(), builds, cases, errors};
  let page, replacement;
  await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await ctx.route(origin + MODEL_ROUTE, r => { if (r.request().method() !== 'GET') errors.push('model POST'); return r.fulfill({status:404}); });
  await ctx.route(origin + '/index.ts.bundle*', async route => {
    const response = await route.fetch({timeout:60000});
    const source = await response.text();
    const token = JSON.stringify(JSON.stringify(addresses));
    assert.equal(source.split(token).length, 2, 'start Expo with the six test addresses');
    const body = replacement === undefined ? source : source.replace(token, JSON.stringify(replacement));
    builds.push({source:sha256(source), exposed:sha256(body), gateways:replacement ?? JSON.stringify(addresses)});
    await route.fulfill({response,body});
  });
  // Substitute the audio source and reply peer. Account separately by requested
  // WSS destination. Never connect the browser to an external speech endpoint.
  await ctx.addInitScript({content: '(' + installFixture.toString() + ')(' + JSON.stringify({
    streamUrl:STREAM_URL, modelRoute:MODEL_ROUTE, focusedReceiver:true}) + ');(' + function(offline) {
    const Fake = window.WebSocket;
    window.WebSocket = class extends Fake {
      constructor(url, protocols) {
        if (String(url).startsWith('ws://127.0.0.1:')) return super(url, protocols);
        const socket = new Fake(offline);
        socket.recording.url = String(url);
        return socket;
      }
    };
  }.toString() + ')(' + JSON.stringify(STREAM_URL) + ');'});
  const receiver = await installFocusedReceiver(ctx, origin, [], errors);
  const fields = await ctx.newPage();
  await installBrowserFields(fields, receiver);
  const initial = await receiver.fields.read();
  const click = name => page.getByRole('button', {name,exact:true}).click();
  const grant = () => page.getByRole('switch', {name:'授权此识别服务',exact:true});
  const address = () => page.getByLabel('识别服务地址',{exact:true});
  const active = () => page.getByTestId('active-asr-address').innerText();
  const start = () => page.getByTestId('voice-pane').press('Enter');
  const draft = () => page.getByTestId('draft-content').innerText();
  const status = value => page.getByTestId('voice-transcript-caption').and(page.getByText(value,{exact:true})).waitFor();
  const counters = () => page.evaluate(() => {
    const {microphone, recordings, model, errors} = window.textRefinementAudit;
    return {microphone, recordings, modelCalls:model.length, errors};
  });
  const shot = async (name, target=page) => {
    if (output) await target.screenshot({path:join(output,name+'.png')});
  };
  async function launch(map) {
    if (page) await page.close();
    replacement = typeof map === 'object' ? JSON.stringify(map) : map;
    page = await ctx.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(12000);
    await page.goto(origin,{timeout:65000});
    await page.getByRole('button',{name:'编辑文稿',exact:true}).waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes('正在打开本地文稿'));
    await click('打开设置');
    await page.getByRole('button',{name:'更改地址',exact:true}).waitFor();
    assert.deepEqual(await counters(),{microphone:0,recordings:[],modelCalls:0,errors:[]});
  }
  async function read(name, expected) {
    await grant().scrollIntoViewIfNeeded();
    const checked = await grant().isChecked();
    await shot(name);
    cases.push({name,build:builds.length,endpoint:await active(),expected,checked,...await counters()});
    return checked;
  }
  async function check(name, expected) { assert.equal(await read(name,expected),expected,name); }
  async function blocked(name) {
    await click('关闭');
    const before = await receiver.fields.read(), original = await draft(), posts = receiver.posts.length;
    await start();
    await status('未开始录音 · 识别服务未授权');
    await shot(name);
    const counts = await counters();
    assert.deepEqual(counts,{microphone:0,recordings:[],modelCalls:0,errors:[]});
    assert.equal(receiver.posts.length,posts);
    assert.deepEqual(await receiver.fields.read(),before);
    assert.equal(await draft(),original);
    cases.push({name,build:builds.length,...counts,fields:before,draft:original,posts:0});
    await click('打开设置');
  }
  try {
    await launch();
    await click('更改地址');
    await page.getByTestId('asr-gateway-04').click();
    await click('应用地址');
    await check('04-new',false);
    await blocked('04-denied');
    await grant().click();
    await check('04-authorized',true);
    await launch();
    await check('04-reopened',true);
    await launch({'05':addresses['04']});
    await page.getByText('百炼语音消息（原样）',{exact:true}).waitFor();
    if (await read('05-same-address',false)) {
      // Preserve evidence of a regression even on a failing build.
      await click('关闭'); await start();
      await page.waitForFunction(() => window.textRefinementAudit.recordings[0]?.bytes > 0);
      await shot('unexpected-audio');
      cases.push({name:'unexpected-audio',...await counters(),posts:receiver.posts.length,fields:await receiver.fields.read()});
      assert.fail('old permission sent audio to a different provider');
    }
    await blocked('05-blocked');
    assert.deepEqual(await receiver.fields.read(),initial);
    await launch();
    await check('04-rollback',false);
    await grant().click();
    await click('更改地址');
    for (const [id,endpoint] of Object.entries(addresses)) {
      await page.getByTestId('asr-gateway-' + id).click();
      assert.equal(await address().inputValue(),endpoint);
      assert.equal(await active(),addresses['04']);
      assert.equal(await grant().isChecked(),true);
      cases.push({name:'prefill-'+id,endpoint,active:await active(),checked:true});
    }
    await shot('presets');
    await click('取消');
    await check('04-cancel',true);
    for (const [name,config] of [
      ['missing',''],['broken','{'],['non-tls',{baidu:'ws://example.test/asr'}],
      ['duplicate',{baidu:addresses.baidu,'01':'wss://ROUTE-BAIDU.example.test:443/asr/'}],
      ['comparison',{'06':addresses.baidu,'08':addresses.baidu,'13':addresses['01'],'14':addresses['07'],'15':'wss://route-15.example.test/asr',baidu:addresses.baidu}],
    ]) {
      await launch(config);
      await check(name+'-grant',false);
      await click('更改地址');
      assert.equal(await page.locator('[data-testid^="asr-gateway-"]').count(),0);
      if (name==='comparison'||name==='duplicate') {
        await address().fill(addresses.baidu);
        await click('应用地址');
        await page.getByText('请填写有效的 WSS 或 HTTPS /recognize 地址。',{exact:true}).waitFor();
        assert.equal(await active(),addresses['04']);
      }
      await shot(name);
      cases.push({name,build:builds.length,choices:0,active:await active(),...await counters()});
      await click('取消');
    }
    await grant().click(); // explicitly approve an unlisted manual address
    await launch();
    await check('manual-to-04',false);
    for (const id of ['05','07','01','baidu']) {
      await click('更改地址');
      if (id==='baidu') await address().fill('wss://ROUTE-BAIDU.example.test:443/asr');
      else await page.getByTestId('asr-gateway-'+id).click();
      await click('应用地址');
      assert.equal(await active(),addresses[id]);
      assert.equal(await page.getByText('此网关会把本段录音转交云端识别。',{exact:true}).count(),id==='01'?0:1);
      await check(id+'-changed',false);
      await grant().click();
    }
    await launch();
    await check('baidu-cold',true);
    await grant().click();
    await launch();
    await check('baidu-withdrawn',false);
    await blocked('baidu-blocked');
    await grant().click(); await click('关闭');
    await start();
    await page.waitForFunction(() => window.textRefinementAudit.recordings[0]?.bytes > 0);
    await click('撤回识别服务授权'); await shot('live-confirm');
    await click('取消');
    const interim = await counters();
    await page.waitForFunction(n => window.textRefinementAudit.recordings[0].bytes > n,interim.recordings[0].bytes);
    await click('撤回识别服务授权');
    await page.evaluate(() => document.addEventListener('click',()=>{
      window.cutoff = window.textRefinementAudit.recordings[0].bytes;
    },{capture:true,once:true}));
    await click('取消本段并撤回授权');
    await page.getByRole('button',{name:'打开语音设置',exact:true}).waitFor();
    const cutoff = await page.evaluate(() => window.cutoff);
    await shot('live-revoked');
    await click('打开语音设置');
    await check('live-off',false);
    const stopped = await counters();
    assert.equal(stopped.recordings.length,1);
    assert.equal(stopped.recordings[0].url,addresses.baidu);
    assert.ok(cutoff > 0);
    assert.equal(stopped.recordings[0].bytes,cutoff);
    assert.equal(receiver.posts.length,0);
    assert.deepEqual(await receiver.fields.read(),initial);
    cases.push({name:'live-cutoff',cutoff,...stopped,posts:0,fields:initial});
    await launch();
    await blocked('live-cold');
    await click('更改地址'); await page.getByTestId('asr-gateway-01').click(); await click('应用地址');
    await check('01-return',false);
    await grant().click(); await click('关闭');
    await status('按住说话，拖动选格式');
    await shot('01-idle');
    assert.equal((await counters()).microphone,0);
    const raw = '主动切回。';
    await page.evaluate(text => window.textRefinementAudit.queued.push(text),raw);
    await start();
    await page.waitForFunction(() => window.textRefinementAudit.recordings[0]?.bytes >= 1920);
    await shot('01-live');
    assert.equal(receiver.posts.length,0);
    assert.deepEqual(await receiver.fields.read(),initial);
    const barrier = Promise.withResolvers();
    receiver.beforeWrite = () => barrier.promise;
    try {
      await click('停止');
      await until(() => receiver.posts.length,count => count === 1,'one focused write');
      await shot('01-waiting');
    } finally { barrier.resolve(); }
    await status('已写入电脑输入框');
    await shot('01-written'); await shot('01-fields',fields);
    const after = await receiver.fields.read(), {wire,receipt} = receiver.writes[0];
    assert.deepEqual([wire.payload,receipt.deliveryId,receipt.state,receipt.applyStatus],[raw,wire.deliveryId,'APPLIED','PROVED']);
    assert.deepEqual(after.original,{...initial.original,text:initial.original.text.replace('旧',raw),start:2+raw.length,end:2+raw.length});
    assert.deepEqual(after.control,initial.control); assert.deepEqual(after.alternate,initial.alternate);
    assert.equal(receiver.posts.length,1); assert.equal(receiver.writes.length,1);
    const counts = await counters();
    assert.deepEqual(counts.recordings.map(item => item.url),[addresses['01']]);
    assert.equal(counts.modelCalls,0); assert.deepEqual(counts.errors,[]);
    assert.ok((await draft()).includes(raw));
    cases.push({name:'01-written',...counts,initial,after,draft:await draft(),deliveryId:wire.deliveryId,
      receiptId:receipt.receiptId,state:receipt.state,applyStatus:receipt.applyStatus});
    assert.deepEqual(errors,[]);
    audit.completed = new Date().toISOString();
  } catch (error) {
    if (page && !page.isClosed()) await shot('interrupted');
    throw error;
  } finally {
    if (output) await writeFile(join(output,"results.json"),JSON.stringify(audit,null,2));
  }
});
