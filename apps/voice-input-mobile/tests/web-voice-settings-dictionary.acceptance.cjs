'use strict';

// Local Expo development origin only. No device, physical microphone, gateway or model required.
const assert = require('node:assert/strict');
const {mkdir, writeFile} = require('node:fs/promises');
const {join, dirname} = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const {installFixture, until, STREAM_URL, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');
const origin = new URL(process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:19160').origin;
assert.equal(new URL(origin).hostname, '127.0.0.1');
const other = 'wss://second-asr.example.test/online';
const executablePath = process.env.VOICE_BROWSER_EXECUTABLE || '/Applications/ego lite.app/Contents/MacOS/ego lite';
const evidence = process.env.VOICE_DICTIONARY_EVIDENCE;
// Optional separate Metro graph for source checks on an already running, non-watching dev server.
const review = process.env.VOICE_DICTIONARY_REVIEW;
const raw = '请用马克当格式。';
const corrected = '请用Markdown格式。';
const hints = '格式\n文档';
const model = id => ({id, revision: 'v1', credentialRevision: '1', evidenceRef: 'synthetic', dataPolicy: '隔离模拟，不外发',
  service: {location: 'local', endpoint: 'https://model-' + id + '.example.test/v1/chat/completions',
    modelId: 'fixture-' + id, contractId: 'chat-completions-json-edits-v1', auth: 'bearer'}});

// Exercise the shared PCM/duplicate-final fixture on two independent logical ASR addresses.
// Snapshot partials are injected one at a time so both revisions must be observed in the app.
function snapshots({streamUrl, other}) {
  const audit = window.textRefinementAudit;
  const Mock = window.WebSocket;
  window.WebSocket = class extends Mock {
    constructor(url, protocols) {
      if (String(url) !== streamUrl && String(url) !== other) {
        if (new URL(url).hostname !== '127.0.0.1') throw Error('unexpected WebSocket');
        return new Mock(url, protocols);
      }
      const socket = new Mock(streamUrl, protocols);
      const row = socket.recording;
      row.url = String(url);
      row.partials = [];
      audit.preview = text => {
        row.partials.push(text);
        socket.onmessage({data: JSON.stringify({mode: 'online', text_mode: 'snapshot', wav_name: row.id, is_final: false, text})});
      };
      const send = socket.send.bind(socket);
      socket.send = message => {
        if (typeof message === 'string' && JSON.parse(message).is_speaking === false) {
          const handle = socket.onmessage;
          socket.onmessage = e => handle({data: JSON.stringify({...JSON.parse(e.data), text_mode: 'snapshot'})});
        }
        send(message);
      };
      return socket;
    }
  };
}

// Observe the app's own SQLite rows. All mutations go through the visible app.
function readStore() {
  const mod = [...globalThis.__r.getModules().values()].find(m => m.verboseName === 'node_modules/expo-sqlite/build/index.js');
  const db = mod.publicModule.exports.openDatabaseSync('voice-input-mobile-r1.sqlite');
  try {
    const get = key => JSON.parse(db.getFirstSync('SELECT value FROM vi_settings WHERE key=?', key)?.value ?? 'null');
    const draft = get('refinement-trial-v1'), ui = get('ui');
    const grant = get('automatic-focused-refinement-v1');
    return {grant: grant && JSON.parse(grant.deploymentBinding)[0], dictionary: draft?.focusedDictionary === true,
      preset: draft?.profile.preset, terms: draft?.profile.terms, asr: ui?.endpoint, authorized: ui?.authorized,
      outbox: db.getFirstSync("SELECT count(*) AS n FROM vi_receiver_outbox").n,
      last: db.getFirstSync("SELECT id,status,proved,purpose,json_extract(receipt,'$.receiptId') AS receiptId," +
        "json_extract(receipt,'$.state') AS state,json_extract(receipt,'$.applyStatus') AS applyStatus " +
        "FROM vi_receiver_outbox JOIN vi_receiver_direct_input USING(id) ORDER BY seq DESC LIMIT 1"),
      document: db.getFirstSync("SELECT body,revision FROM vi_document WHERE id='local-draft'")};
  } finally { db.closeSync(); }
}

test('personal dictionary and deployment consent in the focused voice UI', async () => {
  if (evidence) {
    await mkdir(dirname(evidence), {recursive: true});
    await mkdir(evidence); // reject accidental reuse
  }
  const browser = await chromium.launch({executablePath});
  const cases = [], settings = [], builds = [], requests = [], errors = [], events = [];
  const result = {origin, review, executablePath, browser: browser.version(), node: process.version,
    playwright: require('playwright/package.json').version, started: new Date().toISOString(), builds, settings, cases, requests, errors};
  let context, page, offered = model('a'), endpoint = STREAM_URL, expectedBody = '', modelPosts = 0;
  const shot = async (name, target = page) => {
    if (evidence) await target.screenshot({path: join(evidence, name + '.png'), fullPage: target !== page});
  };
  try {
    context = await browser.newContext({locale: 'zh-CN', viewport: {width: 390, height: 844}, hasTouch: true,
      permissions: ['microphone'], serviceWorkers: 'block'});
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === origin && req.method() === 'GET') {
        if (review && url.pathname === '/index.ts.bundle') url.searchParams.set('transform.dictionaryReview', review);
        return route.continue({url: url.href});
      }
      errors.push('unexpected request ' + req.method() + ' ' + url.pathname);
      return route.abort();
    });
    await context.route(origin + MODEL_ROUTE, route => {
      const req = route.request();
      if (req.method() === 'GET') {
        requests.push({method: 'GET', id: offered.id});
        return route.fulfill({json: offered});
      }
      const body = req.postDataJSON(), query = JSON.parse(body.messages[1].content);
      const [id] = JSON.parse(decodeURIComponent(req.headers()['x-voice-deployment']));
      requests.push({method: req.method(), id, purpose: req.headers()['x-voice-refinement-purpose'],
        raw: query.data.rawText, input: query.data.inputText, segmentId: query.identity.segmentId});
      const edits = [{start: 2, end: 5, from: '马克当', to: 'Markdown', kind: 'recognition', reason: 'fixture'}];
      const content = JSON.stringify({schema: query.schema, identity: query.identity, edits, uncertain: []});
      return route.fulfill({json: {status: 200, contentType: 'application/json', body: JSON.stringify({model: body.model,
        choices: [{finish_reason: 'stop', message: {role: 'assistant', content}}]})}});
    });
    const receiver = await installFocusedReceiver(context, origin, events, errors);
    const fields = await context.newPage();
    await installBrowserFields(fields, receiver);
    await fields.evaluate(() => {
      window.submitCount = 0;
      document.addEventListener('submit', e => { e.preventDefault(); window.submitCount++; });
    });
    const initial = await receiver.fields.read();
    page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(10000);
    const options = {streamUrl: STREAM_URL, other, modelRoute: MODEL_ROUTE, focusedReceiver: true};
    await page.addInitScript({content: '(' + installFixture + ')(' + JSON.stringify(options) + ');(' + snapshots + ')(' + JSON.stringify(options) + ')'});
    const button = name => page.getByRole('button', {name, exact: true});
    const click = name => button(name).click();
    const label = name => page.getByLabel(name, {exact: true});
    const preset = label('快速方案'), dictionary = page.getByRole('switch', {name: '电脑直写时使用个人词库', exact: true});
    const automatic = page.getByTestId('refinement-automatic-switch');
    const close = () => click('关闭');
    const status = text => page.getByTestId('voice-transcript-caption').and(page.getByText(text, {exact: true})).waitFor();
    const open = async () => { await click('打开设置'); await click('文字整理'); };
    const save = async () => {
      await click('保存整理设置');
      await page.getByText('已保存整理设置。', {exact: true}).waitFor();
    };
    const posts = () => requests.filter(r => r.method === 'POST');
    async function load() {
      const [bundle] = await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === '/index.ts.bundle', {timeout: 70000}),
        page.goto(origin, {waitUntil: 'domcontentloaded', timeout: 70000})]);
      builds.push(sha256(await bundle.body()));
      if (builds.length > 1) await status('按住说话，拖动选格式');
      else await page.getByText('识别服务尚未配置', {exact: true}).waitFor();
      assert.equal((await page.evaluate(readStore)).document.body, expectedBody);
      assert.equal(receiver.posts.length, cases.length);
      assert.equal(posts().length, modelPosts);
    }
    async function setting(name, control, expected) {
      await control.evaluate(el => el.scrollIntoView({block: 'center'}));
      // Capture the switch at rest, including the thumb transition on its sibling element.
      if (control === dictionary) await control.evaluate(el => Promise.allSettled(
        el.parentElement.getAnimations({subtree: true}).map(animation => animation.finished)));
      const stored = await page.evaluate(readStore);
      const switches = {dictionary: await dictionary.count() ? await dictionary.isChecked() : null,
        model: await automatic.count() ? {checked: await automatic.isChecked(), disabled: await automatic.isDisabled()} : null};
      settings.push({name, expected, stored, switches, modelPosts: posts().length});
      await shot(name);
      for (const [key, value] of Object.entries(expected)) assert.deepEqual(stored[key], value, name + ' ' + key);
      assert.equal(stored.document.body, expectedBody);
      assert.equal(stored.outbox, cases.length);
      assert.equal(receiver.posts.length, cases.length);
      assert.equal(posts().length, modelPosts);
    }
    async function configure(url, name) {
      await click('打开设置'); await click('更改地址');
      await label('识别服务地址').fill(url); await click('应用地址');
      const permission = page.getByRole('switch', {name: '授权此识别服务', exact: true});
      assert.equal(await permission.isChecked(), false);
      if (name) {
        await setting(name, permission, {asr: url, authorized: false, dictionary: true, grant: null});
        const baseline = () => page.evaluate(() => {
          const audit = window.textRefinementAudit;
          return [audit.microphone, audit.recordings.length, audit.model.length];
        });
        const counts = await baseline(), unchanged = await receiver.fields.read(), stored = await page.evaluate(readStore);
        await close(); await page.getByTestId('voice-pane').press('Enter');
        await page.getByText('未开始录音 · 识别服务未授权', {exact: true}).waitFor();
        await Promise.all([shot('S08-blocked'), shot('S08-blocked-fields', fields)]);
        assert.deepEqual(await baseline(), counts);
        assert.deepEqual(await receiver.fields.read(), unchanged);
        result.denied = {before: counts, after: await baseline(), writes: receiver.writes.length - cases.length,
          staleSending: await page.getByText('正在向电脑发送…', {exact: true}).isVisible(), fields: unchanged.original,
          alternate: unchanged.alternate, control: unchanged.control, stored: await page.evaluate(readStore)};
        assert.deepEqual(result.denied.stored, stored);
        assert.equal(result.denied.writes, 0);
        assert.equal(receiver.posts.length, cases.length);
        assert.equal(posts().length, modelPosts);
        await click('打开设置');
      }
      await permission.click(); await close();
      endpoint = url;
    }
    async function add(standard) {
      await click('新增词条');
      await label('误识别别名（每行一个）').fill('马克当');
      await label('标准写法').fill(standard);
      await label('语境关键词（每行一个）').fill(hints);
      await click('确认词条');
      await page.getByText('马克当 → ' + standard, {exact: true}).waitFor();
    }
    async function segment(name, text, expected = text, {hold = false, modelId = null, liveShot = false} = {}) {
      const before = await receiver.fields.read(), index = cases.length, eventStart = events.length;
      const store = await page.evaluate(readStore);
      assert.deepEqual([store.asr, store.authorized, store.document.body], [endpoint, true, expectedBody]);
      assert.deepEqual([store.dictionary, store.grant], [name.startsWith('D'), modelId], name);
      const used = requests.length;
      const start = await page.evaluate(text => {
        const audit = window.textRefinementAudit;
        audit.queued.push(text);
        return {mic: audit.microphone, models: audit.model.length, recordings: audit.recordings.length};
      }, text);
      let release;
      if (hold) {
        const box = await page.getByTestId('gesture-handle').boundingBox(), cdp = await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [
          {x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2)}]});
        release = async () => {
          await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
          await cdp.detach();
        };
      } else {
        await page.getByTestId('voice-pane').press('Enter');
        release = () => click('停止');
      }
      await page.waitForFunction(n => window.textRefinementAudit.recordings[n]?.bytes > 960, start.recordings);
      for (const partial of ['马克档', '马克当']) {
        await page.evaluate(partial => window.textRefinementAudit.preview(partial), partial);
        await status(partial);
        assert.deepEqual(await receiver.fields.read(), before);
        assert.equal(receiver.posts.length, index);
        assert.equal(requests.length, used);
        const live = await page.evaluate(readStore);
        assert.equal(live.document.body, expectedBody);
        assert.equal(live.outbox, index);
        if (liveShot) await shot(name + '-' + partial);
      }
      const livePosts = receiver.posts.length - index;
      assert.deepEqual(events.slice(eventStart), ['focus-captured']);
      const stopped = performance.now();
      await release();
      await until(() => receiver.writes.length, n => n === index + 1, name);
      await status('已写入电脑输入框');
      const observedMs = Math.round(performance.now() - stopped);
      const after = await receiver.fields.read(), {wire, receipt} = receiver.writes[index];
      const {changes, ...fieldsAfter} = after;
      const {original, alternate, control} = before;
      const capture = receiver.captureLog[index];
      const audit = await page.evaluate(start => {
        const a = window.textRefinementAudit;
        return {microphone: a.microphone - start.mic, posts: a.model.length - start.models,
          recordings: a.recordings.slice(start.recordings), errors: a.errors};
      }, start);
      const submitCount = await fields.evaluate(() => window.submitCount);
      const {document: phone, outbox, last} = await page.evaluate(readStore);
      const draft = await page.getByTestId('draft-content').innerText();
      const sent = requests.slice(used);
      const row = {name, text, expected, hold, endpoint, modelId, grant: store.grant, dictionary: store.dictionary,
        audit, sent, livePosts, observedMs, capture, before: {original, alternate, control}, after: fieldsAfter,
        submitCount, phone, draft, outbox, last, payload: wire.payload, deliveryId: wire.deliveryId, segmentId: wire.segmentId,
        receipt, change: changes[index], events: events.slice(eventStart)};
      cases.push(row);
      await fields.locator('textarea').evaluateAll(inputs => inputs.forEach(el => {el.style.height = el.scrollHeight + 6 + 'px';}));
      await Promise.all([shot(name), shot(name + '-fields', fields)]);
      const {readOnly, ...selection} = original;
      assert.deepEqual(capture.field, selection);
      assert.equal(wire.invocationId, capture.id);
      assert.deepEqual([audit.microphone, audit.recordings.length, audit.errors], [1, 1, []]);
      const [recording] = audit.recordings;
      assert.deepEqual([recording.url, recording.stopped, recording.final], [endpoint, true, text]);
      assert.deepEqual([receiver.posts.length, receiver.writes.length, changes.length, submitCount], [index+1, index+1, index+1, 0]);
      assert.deepEqual([receipt.deliveryId, changes[index].deliveryId, receipt.state, receipt.applyStatus],
        [wire.deliveryId, wire.deliveryId, 'APPLIED', 'PROVED']);
      assert.deepEqual([receipt.segmentId, receipt.invocationId, receipt.payloadHash], [wire.segmentId, capture.id, sha256(expected)]);
      assert.deepEqual(row.events, ['focus-captured', 'segment-post', 'receiver-write']);
      assert.equal(outbox, index + 1);
      assert.deepEqual(last, {id: wire.deliveryId, status: 'ACKED', proved: 1, purpose: 'voice',
        receiptId: receipt.receiptId, state: 'APPLIED', applyStatus: 'PROVED'});
      assert.equal(after.focus, 'original');
      assert.deepEqual(after.control, initial.control);
      assert.deepEqual(after.alternate, initial.alternate);
      assert.equal(wire.payload, expected, name);
      assert.equal(after.original.text, original.text.slice(0, original.start) + expected + original.text.slice(original.end));
      assert.deepEqual([after.original.start, after.original.end], Array(2).fill(original.start + expected.length));
      expectedBody += (expectedBody ? ' ' : '') + text.replace(/`/g, '\\`');
      assert.deepEqual(phone, {body: expectedBody, revision: index + 1});
      assert.ok(draft.includes(text), draft);
      if (modelId) {
        assert.deepEqual(sent, [{method: 'GET', id: modelId}, {method: 'POST', id: modelId,
          raw: text, input: text, segmentId: wire.segmentId, purpose: 'focused-voice-refinement'}]);
        modelPosts++;
      } else assert.deepEqual(sent, []);
      assert.equal(audit.posts, modelId ? 1 : 0);
      assert.equal(posts().length, modelPosts);
      row.passed = true;
      console.log(name, 'APPLIED / PROVED');
    }
    const on = {grant: null, dictionary: true, authorized: true};
    const off = {...on, dictionary: false};
    const autoPanel = () => click('电脑直写时自动修复');
    const consent = async () => {
      await automatic.click(); await click('授权并启用自动修复');
      assert.equal(await automatic.isChecked(), true);
    };
    await load(); await configure(STREAM_URL);
    await open(); await preset.selectOption('dictionary');
    assert.equal(await dictionary.isChecked(), false);
    await click('个人词库'); await add('Markdown');
    await click('独立文本模型服务');
    await label('模型服务').selectOption('mac96'); await save();
    await autoPanel(); await automatic.click();
    await setting('S01-cancel', page.getByTestId('refinement-automatic-consent'), off);
    await click('取消');
    assert.ok(await automatic.evaluate(el => el === document.activeElement));
    await automatic.click();
    await page.getByTestId('refinement-automatic-consent').waitFor();
    await dictionary.click();
    assert.equal(await dictionary.isChecked(), true);
    await setting('S01a-unsaved', dictionary, off);
    await setting('S01b-pending-dictionary', automatic, off);
    result.pending = {disabled: await automatic.isDisabled(), buttons: await button('授权并启用自动修复').count()};
    await dictionary.click();
    assert.equal(await automatic.isDisabled(), false);
    result.pending.buttonsAfterOff = await button('授权并启用自动修复').count();
    await close();
    await segment('M01-no-consent', raw);
    await open(); await autoPanel(); await consent(); await close(); await load();
    await open(); await autoPanel();
    assert.equal(await automatic.isChecked(), true);
    await setting('S02-granted', automatic, {...off, grant: 'a'});
    await close(); await segment('M02-authorized', raw, corrected, {modelId: 'a'});
    await open(); await dictionary.click(); await save(); await autoPanel();
    assert.equal(await automatic.isDisabled(), true);
    assert.equal(await automatic.isChecked(), false);
    await setting('S03-revoked', automatic, on);
    await close(); await load(); await open();
    assert.equal(await preset.inputValue(), 'dictionary');
    assert.equal(await dictionary.isChecked(), true);
    await setting('S04-restored', dictionary, on);
    await click('个人词库'); await click('编辑');
    for (const [name, value] of [['误识别别名（每行一个）', '马克当'], ['标准写法', 'Markdown'], ['语境关键词（每行一个）', hints]]) {
      assert.equal(await label(name).inputValue(), value);
    }
    await setting('S05-term', label('标准写法'), on);
    const [restored] = settings.at(-1).stored.terms;
    assert.deepEqual([restored.confirmed, restored.enabled, restored.scope, restored.match], [true, true, 'personal', 'context']);
    await click('取消'); await autoPanel();
    assert.equal(await automatic.isDisabled(), true);
    assert.equal(await automatic.isChecked(), false);
    await close();
    await segment('D01-context', raw, corrected, {hold: true, liveShot: true});
    await segment('D02-single-quote', '引用‘马克当格式’。');
    await segment('D03-no-hint', '找马克当。');
    await segment('D04-protected', '不要改 12.5%，保留 `马克当` 和 /tmp/马克当 格式。');
    await segment('D05-mixed', "It's 马克当文档，勿改 12.5%。", "It's Markdown文档，勿改 12.5%。");
    await open(); await click('个人词库'); await add('Mark Down'); await save();
    await setting('S06-conflict', button('新增词条'), on); await close();
    await segment('D06-conflict', raw);
    await open(); await click('个人词库'); await button('停用').last().click();
    await save(); await close();
    await configure(other, 'S07-switched');
    await segment('D07-other-asr', raw, corrected, {hold: true});
    await open(); await click('个人词库'); await click('停用'); await save();
    await setting('S09-disabled', button('新增词条'), on); await close();
    await segment('D08-disabled', raw);
    await open(); await click('个人词库'); await button('启用').first().click();
    await dictionary.click(); await autoPanel();
    assert.equal(await automatic.isDisabled(), true, 'unsaved change cannot enable model');
    await save(); await close(); await load(); await open(); await autoPanel();
    assert.equal(await dictionary.isChecked(), false);
    assert.equal(await automatic.isChecked(), false);
    await setting('S10-both-off', automatic, off);
    await close(); await segment('M03-no-revival', raw);
    await open(); await autoPanel(); await consent(); await close();
    await segment('M04-reauthorized', raw, corrected, {modelId: 'a'});
    offered = model('b');
    await open(); await autoPanel();
    await page.getByText('模型登记已变更，旧授权已撤回。', {exact: true}).waitFor();
    await setting('S11-model-change', automatic, off); await close();
    await segment('M05-model-b', raw);
    offered = model('a'); await load();
    await segment('M06-model-a-again', raw);
    assert.deepEqual(errors, []);
    assert.equal(new Set(builds).size, 1, 'bundle changed between reloads');
    if (process.env.VOICE_BUNDLE_SHA256) assert.equal(builds[0], process.env.VOICE_BUNDLE_SHA256);
    assert.deepEqual(result.pending, {disabled: true, buttons: 0, buttonsAfterOff: 0}, 'dictionary draft must dismiss pending model consent');
    assert.equal(result.denied.staleSending, false, 'do not show sending after blocked capture');
    result.passed = true;
  } catch (error) {
    result.failure = error.message;
    if (page && !page.isClosed()) {
      console.error(await page.locator('body').innerText({timeout: 1000}).catch(() => 'No UI'));
      await shot('failure').catch(() => {});
    }
    throw error;
  } finally {
    try {
      result.ended = new Date().toISOString();
      if (evidence) await writeFile(join(evidence, 'results.json'), JSON.stringify(result, null, 2) + '\n');
    } finally { try { await context?.close(); } finally { await browser.close(); } }
  }
});
