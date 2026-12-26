'use strict';
// Formal Expo UI + local test receiver. Only --cloud uses a separately started
// one-shot, sample-locked server. No service credentials belong in this process.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdir, readFile, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const {installFixture, until, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');
const mode = process.argv[2] || '--fixture';
assert.ok(['--fixture', '--rehearse', '--cloud'].includes(mode));
const pinned = mode !== '--fixture';
const longHold = !pinned && process.env.VOICE_IAT_LONG_HOLD === '1';
const origin = 'http://127.0.0.1:19140';
const changed = 'http://127.0.0.1:19144';
const service = 'wss://route-04.example.test/asr';
const fallback = 'wss://route-01.example.test/asr';
const loopback = 'ws://127.0.0.1:19142/asr';
const evidence = process.env.VOICE_ROUTE_EVIDENCE;
assert.ok(evidence, 'provide a new VOICE_ROUTE_EVIDENCE directory');
const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('XFYUN_')));
const serviceDir = join(__dirname, '../../../services/xfyun-iat-v2');
const plan = ['duplicate', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal',
  'reject', 'disconnect', 'early', 'silence', 'timeout', 'normal', 'normal', 'normal'];
const raw = '请用马克当格式。';
const fixed = '请用Markdown格式。';
const report = {mode, date: new Date().toISOString(), cloudAttempts: mode === '--cloud' ? null : 0,
  cases: [], peer: [], timeline: []};
const errors = [];
const save = () => writeFile(join(evidence, 'results.json'), JSON.stringify(report, null, 2) + '\n');
const tag = id => id && sha256(id).slice(0, 12);
const proof = ({deliveryId, receiptId, state, applyStatus, reason}) => ({
  delivery: tag(deliveryId), receipt: tag(receiptId), state, applyStatus, reason,
});
let child, browser, page;
async function startPeer() {
  const python = process.env.VOICE_ROUTE_PYTHON || 'python3';
  const args = pinned ? ['ego_gateway.py', process.argv[3], '--rehearse'] :
    ['fixture.py', '--port', '19142', '--allow-origin', origin, '--plan', ...plan];
  let ready = false, pending = '';
  child = spawn(python, ['-B', ...args], {cwd: serviceDir, stdio: ['ignore', 'pipe', 'pipe'], env: safeEnv});
  child.stdout.on('data', chunk => {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (line === 'fixture ' + loopback) ready = true;
      else if (line.startsWith('{')) report.peer.push(JSON.parse(line));
    }
  });
  child.stderr.resume();
  child.on('error', () => errors.push('fixture start'));
  await until(() => { assert.equal(child.exitCode, null, 'fixture failed to start'); return ready; }, Boolean, 'fixture ready');
}

// Supply only the reviewed bytes at the AudioWorklet output boundary. The
// cloud gateway also verifies every byte independently before forwarding it.
async function pinnedPcm(context) {
  const wav = await readFile(join(process.argv[3], 'mandarin.wav'));
  report.sample = sha256(wav);
  assert.equal(report.sample, '698f169d21dbe36fb8046fe5a9ce7a7e3bb13047f60545817156b0f538d548d1');
  const pcm = wav.subarray(44);
  assert.equal(pcm.length, 61714);
  await context.addInitScript(code => {
    const add = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = async function (url, options) {
      if (!url.endsWith('/voice-input-pcm-worklet.js')) return add.call(this, url, options);
      const source = URL.createObjectURL(new Blob([code], {type: 'text/javascript'}));
      try { await add.call(this, source, options); } finally { URL.revokeObjectURL(source); }
    };
  },
    'const pcm = Uint8Array.from(' + JSON.stringify([...pcm]) + ');' +
    'registerProcessor("voice-input-pcm",class extends AudioWorkletProcessor {' +
    'constructor(){super();this.pos=0;this.next=0;this.port.onmessage=()=>{this.port.postMessage(pcm.slice(this.pos).buffer);this.port.postMessage("stopped");this.pos=pcm.length;}}' +
    'process(inputs){ if(inputs[0]?.length && currentTime>=this.next && this.pos+1920<=pcm.length){' +
    'this.port.postMessage(pcm.slice(this.pos,this.pos+1920).buffer);this.pos+=1920;this.next=currentTime+0.06;} return true;}});');
}

async function run() {
  await mkdir(evidence); // Never overwrite an earlier run.
  for (const url of pinned ? [origin] : [origin, changed]) {
    const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(5000)});
    assert.equal(response.status, 200, 'Expo not ready at ' + url);
  }
  if (mode !== '--cloud') await startPeer();
  if (pinned) {
    const guard = await fetch('http://127.0.0.1:19142/probe-mode', {redirect: 'error', signal: AbortSignal.timeout(3000)});
    assert.equal(await guard.text(), mode === '--cloud' ? 'cloud' : 'rehearsal');
  }
  browser = await chromium.launch({executablePath: process.env.VOICE_BROWSER_EXECUTABLE || '/Applications/ego lite.app/Contents/MacOS/ego lite',
    args: ['--use-fake-device-for-media-stream', '--disk-cache-size=1048576'], env: safeEnv});
  report.browser = browser.version();
  report.gateway = sha256(await readFile(join(serviceDir, 'gateway.py')));
  const context = await browser.newContext({locale: 'zh-CN', hasTouch: true, viewport: {width: 390, height: 844},
    ...(longHold && {recordVideo: {dir: evidence, size: {width:390, height:844}}}),
    permissions: ['microphone'], serviceWorkers: 'block'});
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.route(origin + MODEL_ROUTE, route => {
    if (route.request().method() !== 'GET') errors.push('unexpected model request');
    return route.fulfill({status: 404});
  });
  if (pinned) await pinnedPcm(context);
  await context.addInitScript(installFixture, {streamUrl: fallback, modelRoute: MODEL_ROUTE, focusedReceiver: true,
    loopbackRoutes: {[service]: loopback, [service + '/late']: loopback.replace('/asr', '/late'),
      [service + '/refuse']: loopback.replace('/asr', '/refuse')}});
  const receiver = await installFocusedReceiver(context, origin, report.timeline, errors);
  const fields = await context.newPage();
  await installBrowserFields(fields, receiver);
  await fields.evaluate(() => {
    window.submits = 0;
    document.addEventListener('submit', () => window.submits++);
    document.addEventListener('keydown', e => { if (e.key === 'Enter') window.submits++; });
  });
  const read = async () => {
    const {changes, ...state} = await receiver.fields.read();
    return {...state, changes: changes.length, submits: await fields.evaluate(() => window.submits)};
  };
  const initial = await read();
  page = await context.newPage();
  await page.exposeFunction('traceMic', () => { report.timeline.push('microphone'); });
  await page.addInitScript(url => {
    const Socket = window.WebSocket;
    window.WebSocket = class extends Socket {
      constructor(endpoint, protocols) {
        super(endpoint === url && window.gate ? url + '/' + window.gate : endpoint, protocols);
      }
    };
    const original = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async (...args) => {
      await window.traceMic();
      if (window.denyMic) throw new DOMException('Denied', 'NotAllowedError');
      return original(...args);
    };
  }, service);
  page.on('pageerror', () => errors.push('page error'));
  page.setDefaultTimeout(30000);
  const b = name => page.getByRole('button', {name, exact: true});
  const click = name => b(name).click();
  const gear = () => click('打开设置');
  const close = () => click('关闭');
  const perm = page.getByRole('switch', {name: '授权此识别服务', exact: true});
  const caption = page.getByTestId('voice-transcript-caption');
  const status = text => caption.and(page.getByText(text, {exact: true})).waitFor();
  const pane = page.getByTestId('voice-pane');
  const draft = () => page.getByTestId('draft-pane').innerText();
  const counts = () => page.evaluate(() => {
    const a = window.textRefinementAudit;
    return {mic: a.microphone, sockets: a.recordings.length, model: a.model.length, errors: a.errors.length};
  });
  async function shot(name, target = page) {
    await target.screenshot({path: join(evidence, name + '.png'), animations: 'disabled'});
  }
  async function mark(name, data = {}) {
    const actual = await read();
    assert.deepEqual(actual.control, initial.control);
    assert.deepEqual(actual.alternate, initial.alternate);
    assert.equal(actual.submits, 0);
    assert.equal(await page.getByText(/录音历史|历史转写|重试这一段|放弃这一段/).count(), 0);
    const counters = await counts();
    assert.equal(counters.model + counters.errors, 0);
    await shot(name);
    report.cases.push({name, ...data, actual, counters, caption: await caption.textContent(), draft: await draft(),
      posts: receiver.posts.length, writes: receiver.writes.length, undos: receiver.undoWrites.length});
    await save();
    console.log('checked', name);
  }
  async function setup(id, url) {
    await gear(); await click('更改地址');
    await page.getByTestId('asr-gateway-' + id).click();
    assert.equal(await page.getByLabel('识别服务地址', {exact: true}).inputValue(), url);
    await click('应用地址');
    await perm.waitFor();
    assert.equal(await perm.isChecked(), false);
    if (id === '04') {
      await page.getByText('此网关会把本段录音转交云端识别。', {exact: true}).waitFor();
      await perm.scrollIntoViewIfNeeded(); await shot('notice');
    }
  }
  async function denied(name, message) {
    const before = await read(), counters = await counts(), posts = receiver.posts.length, text = await draft();
    await pane.press('Enter'); await caption.filter({hasText: message}).waitFor(); await delay(150);
    assert.equal(await pane.getByText('正在向电脑发送…', {exact: true}).count(), 0, 'stale delivery status');
    assert.deepEqual(await counts(), counters);
    assert.deepEqual(await read(), before);
    assert.equal(receiver.posts.length, posts);
    assert.equal(await draft(), text);
    await mark(name, {before});
  }
  async function touch() {
    const box = await page.getByTestId('gesture-handle').boundingBox();
    const cdp = await context.newCDPSession(page);
    const send = (type, dy = 0) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [
      {x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2 + dy)}]});
    await send('touchStart');
    return {cancel: () => send('touchMove', -105), end: async () => { await send('touchEnd'); await cdp.detach(); }};
  }
  async function take(name, kind, hold = false) {
    const before = await read(), counter = await counts(), previousDraft = await draft();
    const post = receiver.posts.length, writes = receiver.writes.length, capture = receiver.captureLog.length;
    const start = report.timeline.length;
    const local = kind === 'fallback';
    const conflict = ['focus', 'return', 'edit', 'selection'].includes(kind);
    const pending = kind === 'pending';
    if (local) await page.evaluate(() => window.textRefinementAudit.queued.push('主动切回。'));
    const auditLive = longHold && name === 'hold';
    if (auditLive) await page.evaluate(() => { window.textRefinementAudit.pause = true; });
    const gesture = hold ? await touch() : null;
    if (!hold) await pane.press('Enter');
    await page.waitForFunction(({n, min}) => window.textRefinementAudit.recordings[n]?.bytes >= min,
      {n: counter.sockets, min: pinned ? 61440 : 1920});
    assert.deepEqual(report.timeline.slice(start, start + 2), ['focus-captured', 'microphone']);
    assert.equal(receiver.captureLog.length, capture + 1);
    const lease = receiver.captureLog[capture];
    const {text, start: from, end} = before.original;
    assert.deepEqual(lease.field, {text, start: from, end});
    if (auditLive) {
      report.live = [];
      for (const [label, expected, min] of [['first', '请用马克档', 0], ['corrected', '请用马克当', 0],
        ['pause', '请用马克当', 88000], ['continued', '请用马克当', 201600]]) {
        if (min) await page.waitForFunction(n => window.textRefinementAudit.recordings.at(-1).bytes >= n * 2, min);
        await status(expected);
        const checkpoint = await page.evaluate(() => {
          const r = window.textRefinementAudit.recordings.at(-1);
          return {ms: Math.round(performance.now() - r.startMs), samples: r.bytes / 2, frames:r.frames,
            firstMs:r.firstMs, lastMs:r.lastMs, ends:r.ends, id:r.id};
        });
        assert.equal(checkpoint.ends, 0);
        assert.equal(receiver.posts.length, post);
        assert.equal(await draft(), previousDraft);
        assert.deepEqual(await read(), before);
        report.live.push({label, ...checkpoint, id: tag(checkpoint.id), writes: 0, draftUnchanged: true});
        await shot(name + '-' + label);
      }
      await page.evaluate(() => { window.textRefinementAudit.pause = false; });
    }
    if (!pinned && !local && kind !== 'silence') await status('请用马克当');
    if (kind === 'cancel') { await gesture.cancel(); await page.getByTestId('gesture-candidate').getByLabel(/松手取消/).waitFor(); }
    if (['raw', 'fixed', 'cancel', 'focus', 'pinned', 'timeout', 'pending'].includes(kind)) await shot(name + '-live');
    assert.equal(receiver.posts.length, post);
    assert.deepEqual(await read(), before);
    if (kind === 'focus' || kind === 'return') await fields.locator('#alternate').focus();
    if (kind === 'return') {
      // Simulate a receiver that observed focus loss even after focus returns.
      receiver.expireCaptures();
      await fields.locator('#original').focus();
    }
    if (kind === 'edit') await fields.locator('#original').evaluate(el => {
      const p = el.selectionStart; el.value += '改'; el.setSelectionRange(p, p);
    });
    if (kind === 'selection') await fields.locator('#original').evaluate(el => el.setSelectionRange(0, 1));
    if (pending) {
      receiver.postReceipt = entry => {
        const {appliedAnchor, ...receipt} = entry.receipt;
        return {...receipt, state: 'RECEIVED', applyStatus: 'NOT_REQUESTED', revision: 1};
      };
      receiver.beforeQuery = async () => { receiver.offline = true; };
    }
    const baseline = await read();
    const release = performance.now();
    const interrupted = ['reject', 'early', 'disconnect'].includes(kind);
    if (!interrupted) {
      if (hold) await gesture.end(); else await click('停止');
      if (['raw', 'fixed', 'wait-cancel', 'timeout', 'pending'].includes(kind)) {
        await b('取消本段').waitFor();
        await shot(name + '-waiting');
        assert.equal(receiver.posts.length, post);
        if (kind === 'wait-cancel') await click('取消本段');
      }
    }
    let expected = {raw, fixed, pending: raw, fallback: '主动切回。'}[kind];
    const cancelled = kind === 'cancel' || kind === 'wait-cancel';
    if (kind === 'pinned') {
      await page.waitForFunction(() => window.textRefinementAudit.recordings[0].replies.some(m => m.is_final));
      expected = await page.evaluate(() => window.textRefinementAudit.recordings[0].replies.find(m => m.is_final).text.trim());
      assert.ok(expected);
    }
    if (pending) await status('电脑结果待查，已保留原投递。');
    else if (expected) await status('已写入电脑输入框');
    else if (conflict) await status('Mac 的原输入框、内容或选区已变化。原文已保留。');
    else if (cancelled) await status('已取消本段');
    else if (kind === 'silence') await status('未识别到内容，可重说');
    else await page.getByText(/流式识别连接已中断，请重说|识别未完成，请重说|识别超时/).first().waitFor();
    const elapsed = Math.round(performance.now() - release);
    if (!expected) await delay(300);
    const row = await page.evaluate(n => window.textRefinementAudit.recordings[n], counter.sockets);
    if (auditLive) {
      assert.equal(row.ends, 1);
      assert.ok(report.live.every(check => check.id === tag(row.id)));
      assert.ok(report.live.at(-1).samples > 0.95 * row.bytes / 2);
      report.holdVideo = require('node:path').basename(await page.video().path());
    }
    const after = await read();
    assert.equal((await counts()).sockets, counter.sockets + 1);
    assert.equal((await counts()).mic, counter.mic + 1);
    if (!local) {
      assert.equal(row.url, service);
      assert.ok(row.replies.every(r => r.wav_name === row.id && r.text_mode === 'snapshot'));
      if (!pinned && kind !== 'silence') assert.deepEqual(row.replies.slice(0, 2).map(r => [r.text, r.afterStop]),
        [['请用马克档', false], ['请用马克当', false]]);
      const finals = row.replies.filter(r => r.is_final);
      assert.equal(finals.length, expected || conflict || kind === 'silence' ? 1 : 0);
      if (finals.length) {
        assert.deepEqual([finals[0].afterStop, finals[0].through_samples], [true, row.bytes / 2]);
        if (!pinned) assert.equal(finals[0].text.trim(), kind === 'silence' ? '' : raw);
      }
      if (pinned) assert.equal(row.bytes, 61714);
    }
    const data = {before, kind, hold, expected, releaseToFeedbackMs: interrupted ? null : elapsed, livePosts: 0,
      capture: tag(lease.id), recording: tag(row.id), bytes: row.bytes, stopped: row.stopped,
      replies: row.replies?.map(({text, is_final, afterStop, through_samples}) => ({text, is_final, afterStop, through_samples}))};
    if (expected) {
      assert.equal(receiver.posts.length, post + 1);
      assert.equal(receiver.writes.length, writes + 1);
      const {wire, receipt} = receiver.writes[writes];
      assert.deepEqual([wire.payload, wire.invocationId, wire.deliveryId, receipt.state, receipt.applyStatus],
        [expected, lease.id, receipt.deliveryId, 'APPLIED', 'PROVED']);
      const {documentId, rangeStart, rangeEnd, rangeHash} = receipt.appliedAnchor;
      assert.equal(documentId, lease.id);
      assert.equal(Buffer.from(after.original.text).subarray(rangeStart, rangeEnd).toString(), expected);
      assert.equal(sha256(expected), rangeHash);
      assert.deepEqual(after.original, {text: text.slice(0, from) + expected + text.slice(end), start: from + expected.length,
        end: from + expected.length, readOnly: false});
      assert.equal(after.changes, before.changes + 1);
      assert.ok((await draft()).includes(local || pinned ? expected : raw));
      if (kind === 'fixed') assert.ok(!(await draft()).includes('Markdown'));
      if (pending) {
        data.receiverProof = proof(receipt);
        data.phoneReceipt = proof(receiver.receiptEvents.at(-2).receipt);
        assert.equal(data.phoneReceipt.state, 'RECEIVED');
        assert.deepEqual(receiver.queries, [wire.deliveryId]);
      } else data.proof = proof(receipt);
    } else {
      assert.equal(receiver.writes.length, writes);
      assert.deepEqual(after, baseline);
      assert.equal(receiver.posts.length, post + (conflict ? 1 : 0));
      if (conflict) {
        data.afterInjection = baseline;
        const receipt = receiver.rejections.at(-1);
        assert.equal(receipt.deliveryId, receiver.posts.at(-1).deliveryId);
        assert.equal(receipt.reason, 'FOCUS_CHANGED');
        data.proof = proof(receipt);
      } else assert.equal(await draft(), previousDraft);
    }
    await mark(name, data);
    if (expected || conflict) await shot(name + '-fields', fields);
    if (conflict) await fields.locator('#original').evaluate((el, original) => {
      el.focus(); el.value = original.text; el.setSelectionRange(original.start, original.end);
    }, before.original);
    if (pending) {
      receiver.offline = false;
      receiver.beforeQuery = async () => {};
      receiver.postReceipt = entry => entry.receipt;
      const {deliveryId} = receiver.posts.at(-1);
      await page.reload(); await page.getByTestId('draft-content').filter({hasText: raw}).waitFor();
      await click('更多操作'); await click('查看投递');
      const dialog = page.getByRole('dialog', {name: '发送到电脑', exact: true});
      await dialog.getByRole('button', {name: '查询原投递'}).click();
      await dialog.waitFor({state: 'hidden'});
      await status('已写入电脑输入框');
      assert.deepEqual(receiver.queries, [deliveryId, deliveryId]);
      assert.deepEqual(await read(), after);
      assert.equal(receiver.writes.length, writes + 1);
      assert.equal(receiver.posts.length, post + 1);
      const receipt = receiver.receiptEvents.at(-1).receipt;
      assert.equal(receipt.deliveryId, deliveryId);
      assert.deepEqual(proof(receipt), data.receiverProof);
      await mark('queried', {proof: proof(receipt), queries: receiver.queries.map(tag)});
      await page.reload(); await status('按住说话，拖动选格式');
    }
  }

  const bundle = () => page.waitForResponse(r => new URL(r.url()).pathname === '/index.ts.bundle', {timeout: 70000});
  const source = bundle();
  await page.goto(origin, {timeout: 70000});
  const base = await (await source).body();
  assert.ok(!base.includes('changed-destination'));
  report.build = sha256(base);
  await setup('04', service);
  await close();
  await denied('denied', '识别服务未授权');
  await gear(); await perm.click(); await close();
  await page.reload(); await status('按住说话，拖动选格式');
  assert.equal(receiver.posts.length, 0);
  assert.deepEqual(await counts(), {mic: 0, sockets: 0, model: 0, errors: 0});
  await mark('ready'); await shot('initial-fields', fields);
  if (pinned) {
    await take('mandarin', 'pinned', true);
    if (mode === '--rehearse') {
      await until(() => report.peer, rows => rows.some(row => row.complete), 'sample integrity');
      assert.equal(report.peer.find(row => row.complete).cloud_attempts, 0);
    }
    assert.deepEqual(errors, []);
    report.completed = true;
    await save(); return;
  }
  Object.assign(receiver.binding, {online: false, receiveReady: false, applyReady: false});
  await page.reload(); await page.getByText('电脑待检查', {exact: true}).waitFor();
  await page.getByTestId('draft-pane').getByText('文稿为空', {exact: true}).waitFor();
  await gear(); await perm.waitFor(); await close();
  await status('按住说话，拖动选格式');
  const offline = await touch();
  await caption.filter({hasText: '无法连接已配对电脑'}).waitFor();
  await offline.end();
  assert.deepEqual(await counts(), {mic: 0, sockets: 0, model: 0, errors: 0});
  assert.equal(receiver.posts.length, 0);
  assert.deepEqual(await read(), initial);
  await mark('offline');
  assert.equal(receiver.captureCount, 0);
  Object.assign(receiver.binding, {online: true, receiveReady: true, applyReady: true});
  await page.reload(); await status('按住说话，拖动选格式');
  receiver.beforeCapture = async () => 'NO_EDITABLE_FOCUS';
  await denied('no-focus', '请在 Mac 上聚焦要写入的可编辑输入框。');
  receiver.beforeCapture = async () => {};
  await page.evaluate(() => { window.gate = 'late'; });
  const quick = await touch();
  await status('正在连接语音服务…');
  await shot('quick-check');
  await quick.end();
  await delay(3800);
  assert.equal((await counts()).mic, 0);
  assert.equal(await page.evaluate(() => window.textRefinementAudit.recordings.at(-1).bytes), 0);
  assert.equal(receiver.posts.length, 0);
  assert.deepEqual(await read(), initial);
  await mark('quick-release', {audioBytes: 0});
  for (const fault of ['refuse', 'late', 'permission']) {
    const before = await read(), counter = await counts(), text = await draft();
    await page.evaluate(f => { window.gate = f === 'permission' ? null : f; window.denyMic = f === 'permission'; }, fault);
    const t = performance.now();
    await pane.press('Enter');
    await caption.filter({hasText: fault === 'permission' ? /授权麦克风|麦克风未授权/ : '语音服务无法连接'}).waitFor();
    const elapsed = Math.round(performance.now() - t);
    if (fault === 'late') await delay(1000);
    assert.deepEqual(await counts(), {...counter, sockets: counter.sockets + 1});
    assert.equal(await page.evaluate(() => window.textRefinementAudit.recordings.at(-1).bytes), 0);
    assert.equal(receiver.posts.length, 0);
    assert.deepEqual(await read(), before);
    assert.equal(await draft(), text);
    await mark(fault, {before, elapsed, audioBytes: 0});
  }
  await page.reload(); await status('按住说话，拖动选格式');
  await take('hold', 'raw', true);
  await gear(); await click('文字整理');
  await page.getByLabel('快速方案', {exact: true}).selectOption('dictionary');
  const toggle = page.getByTestId('focused-dictionary-switch');
  await toggle.click(); await click('个人词库'); await click('新增词条');
  for (const [name, value] of [['误识别别名（每行一个）', '马克当'], ['标准写法', 'Markdown'], ['语境关键词（每行一个）', '格式\n文档']]) {
    await page.getByLabel(name, {exact: true}).fill(value);
  }
  await click('确认词条'); await click('保存整理设置');
  await page.getByText('已保存整理设置。', {exact: true}).waitFor();
  await close(); await page.reload(); await status('按住说话，拖动选格式');
  await gear(); await click('文字整理'); await toggle.scrollIntoViewIfNeeded(); await shot('dictionary'); await close();
  await take('stop', 'fixed');
  const voice = receiver.writes.at(-1).wire.deliveryId;
  for (const [name, action, message, payload] of [
    ['newline', '换行', '已在电脑输入框换行', raw + fixed + '\n'], ['undo', '撤销上一句', '已撤销电脑上的上一句', raw + '\n'],
  ]) {
    const counter = await counts(), before = await read();
    await click('更多操作'); await click(action); await status(message);
    const after = await read();
    assert.equal(after.original.text, '前A' + payload + 'B\n后');
    assert.equal(after.changes, before.changes + 1);
    assert.deepEqual(await counts(), counter);
    const {receipt} = name === 'undo' ? receiver.undoWrites.at(-1) : receiver.writes.at(-1);
    if (name === 'undo') {
      assert.equal(receipt.deliveryId, voice);
      assert.equal(receiver.undoPosts.at(-1).deliveryId, voice);
      assert.equal(receiver.undoPosts.length, 1);
    } else {
      assert.equal(receiver.writes.at(-1).wire.payload, '\n');
      assert.equal(receiver.writes.at(-1).wire.deliveryId, receipt.deliveryId);
    }
    assert.deepEqual([receipt.state, receipt.applyStatus], name === 'undo' ? ['UNDONE', 'UNDONE'] : ['APPLIED', 'PROVED']);
    await mark(name, {before, proof: proof(receipt)}); await shot(name + '-fields', fields);
  }
  await gear(); await click('文字整理'); await toggle.click(); await click('保存整理设置');
  await page.getByText('已保存整理设置。', {exact: true}).waitFor(); await close();
  for (const kind of ['focus', 'return', 'edit', 'selection']) await take(kind, kind);
  await take('cancel', 'cancel', true);
  await take('wait-cancel', 'wait-cancel');
  for (const kind of ['reject', 'disconnect', 'early', 'silence', 'timeout']) await take(kind, kind);
  await gear(); await shot('recovery-settings'); await close();
  await take('recover', 'raw');
  await gear(); await perm.click(); await close();
  await denied('revoked', '识别服务未授权');
  await gear(); await perm.click(); await close();
  await page.route('**/index.ts.bundle?*', async route => {
    try {
      const response = await route.fetch({url: route.request().url().replace(origin, changed), timeout: 70000});
      await route.fulfill({response});
    } catch { await route.abort().catch(() => {}); }
  });
  const replacement = bundle();
  await page.reload({timeout: 70000});
  const updated = await (await replacement).body();
  assert.ok(updated.includes('changed-destination'));
  report.changedBuild = sha256(updated);
  assert.notEqual(report.build, report.changedBuild);
  await page.getByTestId('draft-content').filter({hasText: raw}).waitFor();
  await status('识别服务未授权');
  await denied('changed', '识别服务未授权');
  await gear(); assert.equal(await perm.isChecked(), false); await shot('changed-settings'); await perm.click(); await close();
  await take('reauthorized', 'raw');
  await take('pending', 'pending');
  await setup('01', fallback); await perm.click(); await close();
  await take('fallback', 'fallback');
  assert.deepEqual(errors, []);
  assert.deepEqual(report.peer.map(row => row.scenario), plan);
  const recordings = report.cases.filter(c => c.bytes && c.kind !== 'fallback');
  assert.equal(new Set(recordings.map(c => c.recording)).size, recordings.length);
  assert.equal(new Set(receiver.posts.map(p => p.deliveryId)).size, receiver.posts.length);
  for (const [i, row] of report.peer.entries()) {
    const c = recordings[i];
    assert.ok(row.bytes > 0 && row.bytes <= c.bytes);
    if (c.stopped && !['reject', 'disconnect', 'early', 'wait-cancel'].includes(c.kind)) {
      assert.equal(row.ends, 1); assert.equal(row.bytes, c.bytes); assert.equal(row.tail, c.bytes % 1280 || 1280);
    }
    if (c.kind === 'cancel') assert.equal(row.ends, 0);
  }
  report.completed = true;
  await save();
}

async function cleanup() {
  if (child?.pid && child.exitCode === null && !child.signalCode) {
    const exit = once(child, 'exit'); child.kill(); await exit;
  }
  if (longHold) await page?.context().close().catch(() => {});
  await browser?.close();
}
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, async () => { await cleanup(); process.exit(1); });
run().catch(async error => {
  if (mode !== '--cloud') {
    console.error(error);
    console.error(report.timeline, report.peer, errors.length);
    if (page) console.error(await page.locator('body').innerText().catch(() => 'no page'));
  } else console.error('Cloud UI run incomplete. Check the server report. Do not retry automatically.');
  process.exitCode = 1;
}).finally(cleanup);
