'use strict';
// Run via services/funasr/funasr-latency.py --ego. No network ASR or real microphone.
const assert = require('node:assert/strict');
const {readFile, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const {installFixture, STREAM_URL, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');

const raw = '请把马克当文档放到首页';
const corrected = '请把Markdown文档放到首页';
const address = 'wss://route-01.example.test/asr';
const root = process.env.VOICE_ROUTE_EVIDENCE;
const origin = new URL(process.env.VOICE_WEB_ORIGIN).origin;
const port = Number(process.env.VOICE_TEST_FUNASR_PORT);

// The existing fixture supplies Web Audio and redirects only the test URL.
// Observe its real socket. Fault cases selectively withhold a reply from the app.
function observe(wav) {
  const audit = window.textRefinementAudit;
  audit.sample = wav;
  Object.defineProperty(audit, 'finished', {
    get: () => !!audit.endedAt,
    set: value => { audit.endedAt = value ? Date.now() : null; },
  });
  const getAudio = navigator.mediaDevices.getUserMedia;
  navigator.mediaDevices.getUserMedia = (...args) => {
    audit.micAt = Date.now();
    return getAudio(...args);
  };
  const Peer = window.WebSocket;
  window.WebSocket = class extends Peer {
    constructor(url, protocols) {
      const count = audit.recordings.length;
      const socket = new Peer(url, protocols);
      if (count === audit.recordings.length) return socket;
      const row = audit.recordings.at(-1);
      const send = socket.send.bind(socket);
      const fault = audit.fault;
      audit.peer = socket;
      socket.send = frame => {
        if (typeof frame === 'string') {
          if (JSON.parse(frame).is_speaking) row.start = Date.now();
          else row.stop = Date.now();
        } else row.firstPcm ??= Date.now();
        send(frame);
      };
      socket.addEventListener('message', event => {
        const reply = row.replies.at(-1);
        reply.at = Date.now();
        if (row.injected) event.stopImmediatePropagation();
        if (reply.is_final && ['timeout', 'missing'].includes(fault)) {
          event.stopImmediatePropagation();
          reply.withheld = true;
          if (fault === 'timeout') {
            const handler = socket.onmessage;
            audit.releaseLate = () => {
              row.lateAt = Date.now();
              handler.call(socket, event);
              audit.releaseLate = null;
            };
          }
        }
      });
      socket.addEventListener('close', event => {
        row.closed = Date.now();
        if (fault === 'timeout') event.stopImmediatePropagation();
      });
      return socket;
    }
  };
}

function receiptOf({deliveryId, receiptId, state, applyStatus, reason, revision, appliedAnchor}) {
  return {deliveryId, receiptId, state, applyStatus, reason, revision, appliedAnchor};
}

test('S7 via EGO, local Paraformer and focused browser fields', {timeout: 240000}, async t => {
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const sample = await readFile(join(__dirname, '../evidence/web-voice-quality-latency-2026-12-04/samples/S7.wav'));
  assert.equal(sha256(sample), '7e7460c1fa2fab6aad370269719d7965fc40c3e6ae1a28ba62fd0e6aa13036fd');
  const browser = await chromium.launch({executablePath: process.env.VOICE_BROWSER_EXECUTABLE});
  t.after(async () => {
    try {
      await Promise.all(browser.contexts().map(context => context.close()));
    } finally {
      await browser.close();
    }
  });
  const errors = [], timeline = [], cases = [], appTiming = [], unexpectedTimeouts = [];
  const context = await browser.newContext({locale: 'zh-CN', hasTouch: true, viewport: {width: 390, height: 844},
    permissions: ['microphone'], serviceWorkers: 'block'});
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.route(origin + MODEL_ROUTE, route => {
    if (route.request().method() !== 'GET') errors.push('unexpected model request');
    return route.fulfill({status: 404});
  });
  await context.addInitScript(installFixture, {streamUrl: STREAM_URL, modelRoute: MODEL_ROUTE, focusedReceiver: true,
    loopbackRoutes: {[address]: 'ws://127.0.0.1:' + port + '/'}});
  const receiver = await installFocusedReceiver(context, origin, timeline, errors);
  const fields = await context.newPage();
  await installBrowserFields(fields, receiver);
  const initial = await receiver.fields.read();
  const page = await context.newPage();
  page.setDefaultTimeout(14000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    const timing = msg.text().match(/\[voice-asr\] (\{.*\})/);
    if (timing) appTiming.push(JSON.parse(timing[1]));
  });
  const bundle = page.waitForResponse(r => new URL(r.url()).pathname === '/index.ts.bundle', {timeout: 90000});
  await page.goto(origin, {timeout: 90000});
  const build = sha256(await (await bundle).body());
  await page.evaluate(observe, sample.toString('base64'));
  const caption = page.getByTestId('voice-transcript-caption');
  const click = name => page.getByRole('button', {name, exact: true}).click();
  const draft = () => page.getByTestId('draft-content').innerText();
  async function shot(id, target = page) {
    if (target === fields) await fields.locator('#original').evaluate(el => {
      if (el.scrollHeight > el.clientHeight) el.style.height = (el.scrollHeight + 12) + 'px';
      el.scrollTop = 0;
    });
    await target.screenshot({path: join(root, id + '.png'), fullPage: target === fields});
  }
  const save = async () => {
    const modelPosts = await page.evaluate(() => window.textRefinementAudit.model.length);
    await writeFile(join(root, 'ego.json'), JSON.stringify({build, browser: browser.version(), origin,
      cases, appTiming, modelPosts, timeline, errors, unexpectedTimeouts}, null, 2) + '\n');
    assert.equal(modelPosts, 0);
    assert.deepEqual(errors, []);
  };
  async function finish(row) {
    row.caption = await caption.innerText();
    row.draft = await draft();
    const {original, alternate, control, focus, changes} = await receiver.fields.read();
    Object.assign(row, {original, alternate, control, focus, changes: changes.slice(row.changeStart)});
    cases.push(row);
    await shot(row.name);
    await shot(row.name + '-fields', fields);
    await save();
    assert.deepEqual(alternate, initial.alternate);
    assert.deepEqual(control, initial.control);
  }

  async function record(name, {hold = false, dictionary = false, legacy = false, fault = null} = {}) {
    const before = await receiver.fields.read();
    const n = await page.evaluate(fault => {
      const audit = window.textRefinementAudit;
      audit.fault = fault;
      return audit.recordings.length;
    }, fault);
    const posts = receiver.posts.length, writes = receiver.writes.length, captures = receiver.captureCount;
    const row = {name, hold, dictionary, legacy, fault, before: before.original, changeStart: before.changes.length,
      draftBefore: await draft()};
    // A later standalone newline takes its own capture and receipt. Keep the
    // completed voice record independent of those callbacks.
    let captured, receiptAt;
    receiver.beforeCapture = async () => { captured = Date.now(); };
    receiver.postReceipt = entry => { receiptAt = Date.now(); return entry.receipt; };
    let touch, cdp;
    if (hold) {
      const box = await page.getByTestId('gesture-handle').boundingBox();
      cdp = await context.newCDPSession(page);
      const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
      touch = (type, dy = 0) => cdp.send('Input.dispatchTouchEvent', {type,
        touchPoints: type === 'touchEnd' ? [] : [{x, y: y + dy}]});
      await touch('touchStart');
    } else await page.getByTestId('voice-pane').press('Enter');
    await page.waitForFunction(n => window.textRefinementAudit.recordings[n]?.bytes >= 57600, n);
    if (name === 'recovery') await page.evaluate(() => window.textRefinementAudit.releaseLate());
    if (legacy) await page.waitForFunction(n => window.textRefinementAudit.finished &&
      window.textRefinementAudit.recordings[n].replies.some(r => r.text && !r.is_final), n);
    row.liveCaption = await caption.innerText();
    row.liveAt = Date.now();
    await shot(name + '-live');
    assert.equal(receiver.captureCount, captures + 1);
    const capture = receiver.captureLog.at(-1);
    row.invocationId = capture.id;
    const {text, start, end} = before.original;
    assert.deepEqual(capture.field, {text, start, end});
    assert.deepEqual(await receiver.fields.read(), before);
    assert.equal(receiver.posts.length, posts);
    row.livePosts = receiver.posts.length - posts;
    if (fault === 'focus') await fields.locator('#alternate').focus();
    if (fault === 'cancel') {
      // Online Paraformer sends deltas. Exercise replacement separately, before
      // cancelling, with two explicitly controlled snapshots on this attempt.
      for (const [suffix, text] of [['preview', '请把马克档'], ['revised', '请把马克当文档']]) {
        await page.evaluate(text => {
          const {peer, recordings} = window.textRefinementAudit;
          const stream = recordings.at(-1);
          const frame = {mode: 'online', wav_name: stream.id, text_mode: 'snapshot', text, is_final: false};
          (stream.injected ??= []).push(frame);
          peer.onmessage({data: JSON.stringify(frame)});
        }, text);
        await caption.and(page.getByText(text, {exact: true})).waitFor();
        await shot(name + '-' + suffix);
        assert.equal(receiver.posts.length, posts);
        assert.deepEqual(await receiver.fields.read(), before);
      }
      await touch('touchMove', -110);
      await page.getByTestId('gesture-candidate').getByLabel(/松手取消/).waitFor();
    }
    if (!legacy && !['disconnect', 'cancel'].includes(fault)) {
      await page.waitForFunction(() => window.textRefinementAudit.finished);
    }
    row.release = Date.now();
    if (fault === 'disconnect') await page.evaluate(() => window.textRefinementAudit.peer.close());
    else if (hold) {
      await touch('touchEnd');
      await cdp.detach();
    } else await click('停止');
    await caption.filter({hasText: /已写入电脑输入框|已取消本段|识别超时|识别未完成|流式识别连接已中断|未识别到内容|原输入框、内容或选区已变化/}).waitFor();
    row.feedbackAt = Date.now();
    const audit = await page.evaluate(n => {
      const {recordings, micAt, endedAt, errors} = window.textRefinementAudit;
      return {recording: recordings[n], count: recordings.length, micAt, endedAt, errors};
    }, n);
    Object.assign(row, {captured, receiptAt, recording: audit.recording, micAt: audit.micAt, sampleEnded: audit.endedAt,
      posts: receiver.posts.length - posts, writes: receiver.writes.length - writes});
    if (row.posts) row.receipt = receiptOf(row.writes ? receiver.writes.at(-1).receipt : receiver.rejections.at(-1));
    if (row.receiptAt) row.observedMs = row.receiptAt - row.release;
    const stream = row.recording;
    const first = stream.replies.find(r => !r.is_final && r.text);
    if (first) row.firstPartialMs = first.at - stream.start;
    if (stream.stop && stream.replies.at(-1)?.is_final) row.stopToFinalMs = stream.replies.at(-1).at - stream.stop;
    const naturalTimeout = !fault && await caption.innerText() === '识别超时，请重说';
    if (naturalTimeout) unexpectedTimeouts.push(name);
    await finish(row);
    assert.equal(audit.count, n + 1);
    assert.deepEqual(audit.errors, []);
    assert.ok(row.captured <= row.micAt, 'capture before microphone');
    assert.ok(stream.replies.every(r => r.wav_name === stream.id && r.mode === 'online'));
    if (naturalTimeout || ['cancel', 'timeout', 'missing', 'disconnect'].includes(fault)) {
      assert.deepEqual([row.posts, row.writes, row.changes.length], [0, 0, 0]);
      assert.deepEqual(row.original, before.original);
      assert.equal(row.draft, row.draftBefore);
      if (fault === 'cancel') assert.equal(row.caption, '已取消本段');
      if (fault === 'disconnect') assert.match(row.caption, /连接已中断/);
      if (fault === 'missing') assert.match(row.caption, /连接已中断|识别未完成/);
      if (naturalTimeout || fault === 'timeout') {
        assert.equal(row.caption, '识别超时，请重说');
        assert.ok(row.feedbackAt - stream.stop >= 7990);
      }
      if (['timeout', 'missing'].includes(fault)) assert.equal(stream.replies.at(-1)?.withheld, true);
      return;
    }
    const terminal = stream.replies.at(-1);
    assert.equal(stream.replies.filter(r => r.is_final).length, 1);
    assert.ok(terminal.is_final && terminal.afterStop && row.stopToFinalMs < 8000 && terminal.at - row.release < 8000);
    assert.equal(stream.replies.map(r => r.text).join(''), raw);
    assert.equal(row.draft, row.draftBefore === '文稿为空' ? raw : row.draftBefore + ' ' + raw);
    const post = receiver.posts.at(-1);
    assert.equal(post.invocationId, capture.id);
    assert.equal(row.receipt.deliveryId, post.deliveryId);
    assert.equal(row.posts, 1);
    if (fault === 'focus') {
      assert.deepEqual(row.original, before.original);
      assert.deepEqual([row.focus, row.writes, row.changes.length], ['alternate', 0, 0]);
      assert.equal(row.receipt.reason, 'FOCUS_CHANGED');
      assert.equal(row.receipt.state, 'NOT_APPLIED');
      await fields.locator('#original').focus();
      return;
    }
    const expected = dictionary ? corrected : raw;
    assert.equal(post.payload, expected);
    assert.deepEqual(row.original, {...before.original, text: text.slice(0, start) + expected + text.slice(end),
      start: start + expected.length, end: start + expected.length});
    assert.deepEqual([row.writes, row.changes.length, row.receipt.state, row.receipt.applyStatus], [1, 1, 'APPLIED', 'PROVED']);
    assert.equal(row.changes[0].deliveryId, post.deliveryId);
    assert.equal(row.caption, '已写入电脑输入框');
  }

  async function action(name, label, feedback, expected, caret, voice) {
    const before = await receiver.fields.read();
    const row = {name, before: before.original, changeStart: before.changes.length, draftBefore: await draft()};
    const mic = () => page.evaluate(() => window.textRefinementAudit.microphone);
    const count = await mic();
    const undo = name === 'undo';
    const posted = undo ? receiver.undoPosts : receiver.posts;
    const n = posted.length;
    await click('更多操作'); await click(label);
    await caption.filter({hasText: feedback}).waitFor();
    const {receipt} = (undo ? receiver.undoWrites : receiver.writes).at(-1);
    row.receipt = receiptOf(receipt);
    await finish(row);
    assert.equal(await mic(), count);
    assert.equal(posted.length, n + 1);
    assert.equal(row.draft, row.draftBefore);
    assert.equal(row.changes.length, 1);
    assert.equal(row.changes[0].deliveryId, receipt.deliveryId);
    assert.deepEqual(row.original, {text: expected, start: caret, end: caret, readOnly: false});
    assert.deepEqual([receipt.state, receipt.applyStatus], undo ? ['UNDONE', 'UNDONE'] : ['APPLIED', 'PROVED']);
    if (undo) {
      assert.equal(receipt.deliveryId, voice.deliveryId);
      assert.equal(receipt.receiptId, voice.receiptId);
    } else assert.equal(row.changes[0].value, '\n');
  }

  try {
    await click('打开设置'); await click('更改地址');
    await page.getByLabel('识别服务地址', {exact: true}).fill(address);
    await click('应用地址');
    const permission = page.getByRole('switch', {name: '授权此识别服务', exact: true});
    assert.equal(await permission.isChecked(), false);
    await permission.click(); await click('关闭');
    await record('original', {legacy: true});
    const brief = process.env.VOICE_LATENCY_SMOKE === '1';
    if (brief) await record('fixed-stop');
    if (!brief) {
      await record('cancel', {hold: true, fault: 'cancel'});
      await record('disconnect', {fault: 'disconnect'});
      await record('missing', {fault: 'missing'});
      await record('timeout', {fault: 'timeout'});
      await click('打开设置'); await shot('voice-settings'); await click('关闭');
      await record('recovery', {hold: true});
      const late = await page.evaluate(() => window.textRefinementAudit.recordings.at(-2).lateAt);
      assert.ok(late > cases.at(-2).feedbackAt);
      cases.at(-2).recording.lateAt = late;
    }
    await click('打开设置'); await click('文字整理');
    await page.getByLabel('快速方案', {exact: true}).selectOption('dictionary');
    const toggle = page.getByTestId('focused-dictionary-switch');
    await toggle.click();
    await click('个人词库'); await click('新增词条');
    for (const [name, value] of [['误识别别名（每行一个）', '马克当'], ['标准写法', 'Markdown'], ['语境关键词（每行一个）', '文档']]) {
      await page.getByLabel(name, {exact: true}).fill(value);
    }
    await click('确认词条'); await click('保存整理设置');
    await page.getByText('已保存整理设置。', {exact: true}).waitFor();
    await toggle.scrollIntoViewIfNeeded(); await shot('dictionary-settings'); await click('关闭');
    if (!brief) await record('corrected-stop', {dictionary: true});
    await record('corrected-release', {dictionary: true, hold: true});
    if (!brief) {
      const voice = cases.at(-1);
      const {text, start} = voice.original;
      await action('newline', '换行', '已在电脑输入框换行', text.slice(0, start) + '\n' + text.slice(start), start + 1);
      await action('undo', '撤销上一句', '已撤销电脑上的上一句',
        text.slice(0, voice.before.start) + '\n' + text.slice(start), voice.before.start, voice.receipt);
      await record('focus', {dictionary: true, fault: 'focus'});
    }
    assert.deepEqual(await page.evaluate(() => window.textRefinementAudit.errors), []);
    await save();
    for (const row of cases.filter(c => c.recording)) {
      assert.ok(row.captured <= row.micAt);
      if (row.posts) assert.equal(row.receiptAt - row.release, row.observedMs);
    }
    assert.deepEqual(unexpectedTimeouts, [], 'natural timeouts still fail even after a successful fresh take');
  } catch (error) {
    t.diagnostic(await page.locator('body').innerText().catch(() => 'unavailable'));
    await shot('failed').catch(() => {});
    await save();
    throw error;
  }
});
