'use strict';

// Use a loopback Expo development build. Both deployments, ASR and receiver are isolated fixtures.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {mkdir, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');
const {installFixture, until, STREAM_URL, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');
const {installFocusedReceiver, installBrowserFields} = require('./fixtures/focused-web-receiver.cjs');

const origin = new URL(process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:8082').origin;
const evidence = process.env.VOICE_DEPLOYMENT_EVIDENCE;
const raw = '请用马克当格式';
const corrected = '请用Markdown格式';
function deployment(id) {
  return {id, revision: 'fixture-1', credentialRevision: 'credential-1', evidenceRef: 'synthetic test', dataPolicy: 'fixture',
    service: {location: 'local', endpoint: 'https://' + id.toLowerCase() + '.example.test/v1/chat/completions',
      modelId: 'model-' + id, contractId: 'chat-completions-json-edits-v1', auth: 'bearer'}};
}
const A = deployment('A'), B = deployment('B');

// Inject a real SQLite write failure inside the transaction on the isolated origin.
// Nothing in the app is replaced. The trigger lives only for this connection.
async function failGrantDeletion(page, enabled) {
  await page.evaluate(enabled => {
    const module = [...globalThis.__r.getModules().values()].find(m => m.verboseName === 'node_modules/expo-sqlite/build/index.js');
    const db = module.publicModule.exports.openDatabaseSync('voice-input-mobile-r1.sqlite');
    try {
      db.execSync(enabled ? "CREATE TEMP TRIGGER reject_revoke BEFORE DELETE ON vi_settings WHEN OLD.key='automatic-focused-refinement-v1' BEGIN SELECT RAISE(ABORT,'injected-save-failure'); END" : 'DROP TRIGGER reject_revoke');
    } finally { db.closeSync(); }
  }, enabled);
}

test('the saved deployment binds consent, interrupted results and the next focused final', async () => {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname));
  const browser = await chromium.launch({channel: process.env.VOICE_BROWSER_CHANNEL || 'chrome', executablePath: process.env.VOICE_BROWSER_EXECUTABLE});
  const cases = [], saves = [], requests = [], errors = [], builds = [];
  let cancelPosts;
  let offered = A, context;
  try {
    context = await browser.newContext({locale: 'zh-CN', viewport: {width: 390, height: 844}, permissions: ['microphone']});
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.addInitScript(installFixture, {streamUrl: STREAM_URL, modelRoute: MODEL_ROUTE, focusedReceiver: true});
    const receiver = await installFocusedReceiver(context, origin, [], errors);
    const fields = await context.newPage();
    await installBrowserFields(fields, receiver);
    const initialFields = await receiver.fields.read();
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await context.route(origin + MODEL_ROUTE, async route => {
      const req = route.request();
      if (req.method() === 'GET') return route.fulfill({json: offered});
      const [id] = JSON.parse(decodeURIComponent(req.headers()['x-voice-deployment']));
      const body = req.postDataJSON(), query = JSON.parse(body.messages[1].content);
      requests.push({id, identity: query.identity, raw: query.data.rawText});
      assert.equal(id, offered.id);
      assert.equal(req.headers()['x-voice-refinement-purpose'], 'focused-voice-refinement');
      assert.equal(query.data.rawText, raw);
      const edits = [{start: 2, end: 5, from: '马克当', to: 'Markdown', kind: 'recognition', reason: 'synthetic edit'}];
      const content = JSON.stringify({schema: query.schema, identity: query.identity, edits, uncertain: []});
      return route.fulfill({json: {status: 200, contentType: 'application/json', body: JSON.stringify({model: body.model,
        choices: [{finish_reason: 'stop', message: {role: 'assistant', content}}]})}});
    });
    const button = name => page.getByRole('button', {name, exact: true});
    const mode = page.getByLabel('模型服务', {exact: true});
    const toggle = page.getByTestId('refinement-automatic-switch');
    const close = () => button('关闭').click();
    async function photographFields(name) {
      if (!evidence) return;
      // Fit the full fixture text in the evidence without changing its value, selection or focus.
      await fields.locator('textarea').evaluateAll(inputs => inputs.forEach(el => { el.style.height = (el.scrollHeight + 6) + 'px'; }));
      await fields.screenshot({path: join(evidence, name + '-fields.png'), fullPage: true});
      await page.screenshot({path: join(evidence, name + '-app.png')});
    }
    async function loadPage(navigate) {
      if (!evidence) return navigate();
      const [bundle] = await Promise.all([page.waitForResponse(response => new URL(response.url()).pathname === '/index.ts.bundle'), navigate()]);
      const bytes = await bundle.body();
      builds.push({url: bundle.url(), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')});
    }
    async function reload() {
      await loadPage(() => page.reload({waitUntil: 'domcontentloaded'}));
      await page.getByTestId('voice-transcript-caption').getByText('按住说话，拖动选格式', {exact: true}).waitFor();
    }
    async function open() {
      await button('打开设置').click(); await button('文字整理').click();
      await button('独立文本模型服务').click(); await button('电脑直写时自动修复').click();
    }
    async function selectCustom(d, endpoint = d.service.endpoint) {
      await mode.selectOption('custom');
      await page.getByLabel('模型接口地址', {exact: true}).fill(endpoint);
      await page.getByLabel('模型 ID', {exact: true}).fill(d.service.modelId);
      await page.getByLabel('认证方式', {exact: true}).selectOption('bearer');
    }
    async function save(failed = false) {
      const before = requests.length;
      await button('保存整理设置').click();
      await page.getByText(failed ? '修复配置保存失败' : '已保存整理设置。', {exact: true}).waitFor();
      assert.equal(requests.length, before, 'saving transmitted user text');
      saves.push({mode: await mode.inputValue(), failed, checked: await toggle.isChecked(), posts: requests.length - before});
    }
    async function consent() {
      await toggle.click(); await button('授权并启用自动修复').click();
      assert.equal(await toggle.isChecked(), true);
    }
    async function startSegment(hold) {
      const n = await page.evaluate(({raw, hold}) => {
        const audit = window.textRefinementAudit;
        audit.queued.push(raw); audit.holdResponse = hold;
        return audit.recordings.length;
      }, {raw, hold});
      const before = requests.length, writes = receiver.writes.length;
      await page.getByTestId('voice-pane').press('Enter');
      await page.waitForFunction(n => window.textRefinementAudit.recordings[n]?.bytes > 640, n).catch(async error => {
        throw Error((await page.locator('body').innerText()) + '\n' + error.message);
      });
      assert.deepEqual([requests.length, receiver.writes.length], [before, writes]);
      await button('停止').click();
    }
    async function segment(name, ids, final = ids.length ? corrected : raw) {
      const before = requests.length, writes = receiver.writes.length;
      await startSegment(false);
      await until(() => receiver.writes.length, n => n === writes + 1, name);
      const fields = await receiver.fields.read();
      const {wire, receipt} = receiver.writes[writes];
      const called = requests.slice(before).map(x => x.id);
      cases.push({name, posts: called, payload: wire.payload, deliveryId: wire.deliveryId, receiptId: receipt.receiptId,
        state: receipt.state, applyStatus: receipt.applyStatus, target: fields.original.text, alternate: fields.alternate.text, control: fields.control.text, writes: fields.changes.length});
      assert.deepEqual(fields.alternate, initialFields.alternate);
      assert.deepEqual(called, ids, name); assert.equal(wire.payload, final);
      assert.equal(fields.original.text, receiver.target.text); assert.equal(fields.control.text, receiver.control.text);
      assert.equal(fields.changes.length, writes + 1); assert.equal(receipt.deliveryId, wire.deliveryId);
      assert.deepEqual([receipt.state, receipt.applyStatus], ['APPLIED', 'PROVED']);
      await photographFields('segment-' + (writes + 1));
    }
    async function snapshot(name) {
      if (!evidence) return;
      await toggle.scrollIntoViewIfNeeded(); await page.screenshot({path: join(evidence, name + '.png')});
    }
    if (evidence) await mkdir(evidence, {recursive: true});
    await loadPage(() => page.goto(origin, {waitUntil: 'domcontentloaded'}));
    await button('打开设置').click(); await button('更改地址').click();
    await page.getByLabel('识别服务地址', {exact: true}).fill(STREAM_URL); await button('应用地址').click();
    await page.getByRole('switch', {name: '授权此识别服务', exact: true}).click(); await close();
    await open(); await mode.selectOption('mac96'); await save(); await consent(); await close();
    await segment('initial A', ['A']);
    await open(); await selectCustom(A, 'https://A.example.test:443/v1/chat/completions'); await save();
    assert.equal(await toggle.isChecked(), true); await close(); await segment('equivalent A save', ['A']);
    const beforeCancel = requests.length;
    await open(); await selectCustom(B); await close();
    cancelPosts = requests.length - beforeCancel;
    assert.equal(cancelPosts, 0, 'editing and cancelling transmitted user text');
    await segment('cancel B edit', ['A']);
    await open(); await selectCustom(B); await failGrantDeletion(page, true); await save(true); await snapshot('save-rolled-back');
    assert.equal(await toggle.isChecked(), true); await failGrantDeletion(page, false); await close();
    await reload(); await segment('failed B save then reload', ['A']);
    await open(); await mode.selectOption('none'); await save(); await snapshot('saved-none'); await close();
    await segment('saved none', []); await reload(); await segment('none after reload', []);
    await open(); await selectCustom(B); await save(); assert.equal(await toggle.isDisabled(), true); await close();
    await segment('unverified B', []);
    offered = B; await reload(); await segment('verified B before consent', []);
    await open(); await consent(); await close(); await segment('reauthorized B', ['B']);
    await open(); await mode.selectOption('none'); await save(); await selectCustom(B); await save();
    assert.equal(await toggle.isChecked(), false); await close(); await segment('B to none to B without reauthorization', []);
    offered = A; await open(); await mode.selectOption('mac96'); await save(); await consent(); await close();
    const before = requests.length, writes = receiver.writes.length;
    await startSegment(true);
    await page.waitForFunction(() => window.textRefinementAudit.model.at(-1)?.held);
    await open(); await selectCustom(B);
    await page.evaluate(() => {
      const row = window.textRefinementAudit.model.at(-1);
      document.addEventListener('click', () => { row.saveAt = performance.now(); }, {capture: true, once: true});
    });
    await save();
    const held = await page.evaluate(() => window.textRefinementAudit.model.at(-1));
    assert.ok(held.abortedAt >= held.saveAt && !held.released, 'in-flight abort must follow the save click while the response is still held');
    assert.ok(held.abortedAt - held.started < 2400, 'save must interrupt before the deadline');
    await page.evaluate(() => window.textRefinementAudit.releaseResponse());
    await until(() => receiver.writes.length, n => n === writes + 1, 'interrupted A');
    assert.deepEqual(requests.slice(before).map(r => r.id), ['A']);
    assert.equal(receiver.writes[writes].wire.payload, raw);
    const live = await receiver.fields.read(), entry = receiver.writes[writes];
    cases.push({name: 'A reply held during save B', posts: ['A'], payload: entry.wire.payload, deliveryId: entry.wire.deliveryId,
      receiptId: entry.receipt.receiptId, state: entry.receipt.state, applyStatus: entry.receipt.applyStatus,
      target: live.original.text, alternate: live.alternate.text, control: live.control.text, writes: live.changes.length,
      postStartMs: held.started, saveClickMs: held.saveAt, abortMs: held.abortedAt});
    assert.equal(entry.receipt.deliveryId, entry.wire.deliveryId); assert.equal(live.changes.length, writes + 1);
    assert.deepEqual(live.alternate, initialFields.alternate);
    assert.deepEqual(live.control, initialFields.control);
    assert.deepEqual([entry.receipt.state, entry.receipt.applyStatus], ['APPLIED', 'PROVED']);
    await photographFields('segment-' + (writes + 1));
    await snapshot('changed-with-reply-pending'); await close();
    await segment('saved B after stale A reply', []); await reload();
    await segment('saved B after reload', []);
    if (evidence) await fields.screenshot({path: join(evidence, 'receiver-after.png')});
    assert.deepEqual(errors, []);
  } finally {
    try { if (evidence) await writeFile(join(evidence, 'segments.json'), JSON.stringify({origin, browser: browser.version(), builds, cases, saves, cancelPosts, requests}, null, 2) + '\n'); }
    finally { try { await context?.close(); } finally { await browser.close(); } }
  }
});
