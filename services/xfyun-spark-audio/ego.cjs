'use strict';
// Run the real Expo Web entry with synthetic presets and an isolated EGO profile.
const assert = require('node:assert/strict');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {mkdir, writeFile} = require('node:fs/promises');
const {createServer} = require('node:net');
const {join, resolve} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');
const app = resolve(__dirname, '../../apps/voice-input-mobile');
const {installFocusedReceiver, installBrowserFields, sha256} = require(join(app, 'tests/fixtures/focused-web-receiver.cjs'));
const {installFixture, STREAM_URL, MODEL_ROUTE} = require(join(app, 'tests/fixtures/text-refinement-web.cjs'));
const host = '127.0.0.1', port = 19170, origin = 'http://' + host + ':' + port;
const ids = ['01', '04', '05', '07', '08'];
const presets = Object.fromEntries(ids.map(id => [id, id === '01' ? STREAM_URL : 'wss://asr-' + id + '.example.test/asr']));
presets['spark-audio'] = 'wss://spark-audio.example.test/asr';
presets['Spark-Audio-1.0'] = 'wss://spark-audio-version.example.test/asr';
const executablePath = process.env.VOICE_BROWSER_EXECUTABLE || '/Applications/ego lite.app/Contents/MacOS/ego lite';
const python = process.env.VOICE_ROUTE_PYTHON || 'python3';
const env = Object.fromEntries(['HOME', 'PATH', 'TMPDIR', 'LANG', 'NODE_PATH'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
const evidence = process.argv[2];
let web, browser;

async function start() {
  assert.ok(evidence, 'Supply a new evidence directory');
  const version = execFileSync(python, ['-B', '-c', 'import sys; print(int(sys.version_info >= (3, 11)))'], {env, encoding: 'utf8'});
  assert.equal(version.trim(), '1', 'Set VOICE_ROUTE_PYTHON to Python 3.11 or newer');
  await mkdir(evidence);
  for (const p of [port, port + 1]) {
    const check = createServer().listen(p, host);
    await once(check, 'listening');
    await new Promise(resolve => check.close(resolve));
  }
  web = spawn(process.execPath, ['scripts/web.cjs', String(port), String(port + 1)], {
    cwd: app, stdio: 'ignore', env: {...env, EXPO_OFFLINE: '1', EXPO_NO_DOTENV: '1', CI: '1',
      EXPO_NO_TELEMETRY: '1', EXPO_PUBLIC_VOICE_ASR_GATEWAYS: JSON.stringify(presets)},
  });
  for (let n = 0; n < 100; ++n) {
    assert.equal(web.exitCode, null, 'Web process stopped');
    const res = await fetch(origin, {redirect: 'error', signal: AbortSignal.timeout(2000)}).catch(() => null);
    await res?.body?.cancel();
    if (res?.ok) return;
    await delay(300);
  }
  throw Error('Expo did not start');
}

async function verify() {
  browser = await chromium.launch({executablePath, env});
  const context = await browser.newContext({locale: 'zh-CN', hasTouch: true, viewport: {width: 390, height: 844},
    permissions: ['microphone'], serviceWorkers: 'block'});
  const errors = [];
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.route(origin + MODEL_ROUTE, route => {
    if (route.request().method() !== 'GET') errors.push('model request');
    return route.fulfill({status: 404});
  });
  await context.routeWebSocket(/^wss?:\/\/(?!127\.0\.0\.1:1917[01]\/)/, socket => {
    errors.push('external socket');
    return socket.close();
  });
  await context.addInitScript(installFixture, {streamUrl: STREAM_URL, modelRoute: MODEL_ROUTE, focusedReceiver: true});
  const receiver = await installFocusedReceiver(context, origin, [], errors);
  const fields = await context.newPage();
  await installBrowserFields(fields, receiver);
  const initial = await receiver.fields.read();
  const page = await context.newPage();
  page.on('pageerror', () => errors.push('page error'));
  page.setDefaultTimeout(15000);
  const bundle = page.waitForResponse(r => new URL(r.url()).pathname === '/index.ts.bundle', {timeout: 90000});
  await page.goto(origin, {timeout: 90000});
  const build = sha256(await (await bundle).body());
  const click = name => page.getByRole('button', {name, exact: true}).click();
  const shot = (name, view = page) => view.screenshot({path: join(evidence, name + '.png'), animations: 'disabled'});
  const draft = () => page.getByTestId('draft-content').innerText();
  const read = async () => ({draft: await draft(), fields: await receiver.fields.read(), captures: receiver.captureCount,
    posts: receiver.posts.length, writes: receiver.writes.length, undoPosts: receiver.undoPosts.length,
    receipts: receiver.writes.map(({receipt}) => ({id: receipt.receiptId, deliveryId: receipt.deliveryId,
      state: receipt.state, applyStatus: receipt.applyStatus})),
    audit: await page.evaluate(() => {
      const a = window.textRefinementAudit;
      return {microphone: a.microphone, recordings: a.recordings.length, model: a.model.length,
        clipboard: a.clipboardWrites.length, errors: a.errors.length};
    })});

  await click('打开设置');
  await click('更改地址');
  const choices = await page.locator('[data-testid^="asr-gateway-"]').evaluateAll(nodes =>
    nodes.map(node => ({id: node.dataset.testid.slice('asr-gateway-'.length), label: node.innerText})));
  assert.deepEqual(choices.map(e => e.id).sort(), ids);
  assert.doesNotMatch(await page.locator('body').innerText(), /spark.audio|星火/i);
  assert.equal(receiver.posts.length, 0);
  await page.getByTestId('asr-gateway-01').click();
  assert.equal(await page.getByLabel('识别服务地址', {exact: true}).inputValue(), STREAM_URL);
  await shot('presets');
  await click('应用地址');
  const permission = page.getByRole('switch', {name: '授权此识别服务', exact: true});
  assert.equal(await permission.isChecked(), false);
  await permission.click();
  await page.getByRole('switch', {name: '授权此识别服务', exact: true, checked: true}).waitFor();
  await click('关闭');
  await page.getByRole('button', {name: '关闭', exact: true}).waitFor({state: 'hidden'});
  const caption = page.getByTestId('voice-transcript-caption');
  await caption.and(page.getByText('按住说话，拖动选格式', {exact: true})).waitFor();
  const raw = '原稿保留，明天不提交。';
  await page.evaluate(t => window.textRefinementAudit.queued.push(t), raw);
  await page.getByTestId('voice-pane').press('Enter');
  try {
    await page.waitForFunction(() => window.textRefinementAudit.recordings[0]?.bytes > 960);
  } catch (error) {
    await shot('recording-failure');
    console.error({captures: receiver.captureCount, errors: errors.length, audit: (await read()).audit});
    throw error;
  }
  const recording = {fields: await receiver.fields.read(), captures: receiver.captureCount, posts: receiver.posts.length};
  assert.deepEqual(recording, {fields: initial, captures: 1, posts: 0});
  await shot('control-recording');
  await click('停止');
  await caption.and(page.getByText('已写入电脑输入框', {exact: true})).waitFor();
  const before = await read();
  assert.ok(before.draft.includes(raw));
  assert.deepEqual([before.captures, before.posts, before.writes, before.undoPosts], [1, 1, 1, 0]);
  assert.deepEqual(before.audit, {microphone: 1, recordings: 1, model: 0, clipboard: 0, errors: 0});
  assert.equal(before.fields.original.text, '前A' + raw + 'B\n后');
  assert.deepEqual([before.fields.original.start, before.fields.original.end], [2 + raw.length, 2 + raw.length]);
  for (const id of ['alternate', 'control']) assert.deepEqual(before.fields[id], initial[id]);
  const {wire, receipt} = receiver.writes[0];
  assert.deepEqual([wire.payload, wire.deliveryId, receipt.state, receipt.applyStatus], [raw, receipt.deliveryId, 'APPLIED', 'PROVED']);
  await shot('control-draft');
  await shot('control-fields', fields);

  // Exercise the CLI in another process with a stub transport. No bridge to the app.
  const mock = JSON.parse(execFileSync(python, ['-B', 'test_spark_audio.py', '--fixture'], {
    cwd: __dirname, env, timeout: 5000, encoding: 'utf8'}));
  assert.deepEqual([mock.source, mock.status, mock.original, mock.direct_write], ['mock', 'review_only', null, false]);
  assert.ok(mock.generated_text && !before.draft.includes(mock.generated_text));
  await click('打开设置');
  await click('更改地址');
  assert.equal(await page.getByLabel('识别服务地址', {exact: true}).inputValue(), STREAM_URL);
  await click('取消');
  await click('关闭');
  const after = await read();
  assert.deepEqual(after, before);
  assert.equal(errors.length, 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /录音历史|历史转写|spark.audio|星火/i);
  await shot('after-draft');
  await shot('after-fields', fields);
  const report = {completedUtc: new Date().toISOString(), node: process.version, chromium: browser.version(),
    playwright: require('playwright/package.json').version, build, presets, choices, initial, raw,
    controlSource: '01 browser fixture', recording, before, mock, after, sparkAdditionalWrites: after.writes - before.writes,
    sparkAdditionalReceipts: after.receipts.length - before.receipts.length, errors};
  await writeFile(join(evidence, 'results.json'), JSON.stringify(report, null, 2) + '\n', {flag: 'wx'});
  console.log('Passed: presets, control delivery and mock CLI isolation');
}

let stopping;
function stop() {
  return stopping ??= (async () => {
    try { await browser?.close(); } finally {
      if (web && web.exitCode === null && !web.signalCode) {
        const exit = once(web, 'exit');
        web.kill('SIGTERM');
        await exit;
      }
    }
  })();
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => stop().finally(() => process.exit(130)));
start().then(verify).finally(stop).catch(error => { console.error(error); process.exitCode = 1; });
