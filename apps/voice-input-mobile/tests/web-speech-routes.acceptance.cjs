'use strict';
// Run against the loopback Expo app. PCM stays on this host. VOICE_TEST_FUNASR_PORT
// adds a real local Paraformer run using the existing S7 sample.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdir, readFile, writeFile} = require('node:fs/promises');
const {createServer} = require('node:net');
const {join} = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const {installFixture, until, STREAM_URL, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');
const origin = new URL(process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:8082').origin;
const evidence = process.env.VOICE_ROUTE_EVIDENCE;
const routes = [
  ['04', 'xfyun-iat-v2/fixture.py', [], '请用马克档', '请用马克当', '请用马克当格式。'],
  ['05', 'bailian-asr/fixture.py', [], '白练', '百炼', '百炼，嗯，实时测试。'],
  ['07', 'doubao-asr/fixture.py', [], '豆包留式', '豆包流式。', '豆包流式。二遍识别完成。'],
];
const address = id => 'wss://route-' + id + '.example.test/asr';
const failures = [
  ['05-failed', 'bailian-asr/fixture.py', ['--scenario', 'failed'], '百炼'],
  ['07-short', 'doubao-asr/fixture.py', ['--scenario', 'short'], '豆包流式。'],
];

async function launchFixture(t, file, args) {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const url = 'ws://127.0.0.1:' + listener.address().port + '/asr';
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.env.VOICE_ROUTE_PYTHON || 'python3', ['-B', join(__dirname, '../../../services', file),
    ...args, '--port', new URL(url).port, '--allow-origin', origin], {stdio: ['ignore', 'pipe', 'pipe']});
  let log = '';
  for (const output of [child.stdout, child.stderr]) output.on('data', bytes => { log += bytes; });
  child.on('error', error => { log += error.message; });
  t.after(async () => {
    if (child.pid && child.exitCode === null && !child.signalCode) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
  });
  await until(() => {
    if (!child.pid || child.exitCode !== null) throw Error(log);
    return log;
  }, value => value.includes(new URL(url).origin + '/'), file);
  return url;
}

test('live dictionary and isolated ASR gateways on the focused voice path', {timeout: 150000}, async t => {
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  const loopbackRoutes = {};
  for (const [id, file, args] of [...routes, ...failures]) loopbackRoutes[address(id)] = await launchFixture(t, file, args);
  const localPort = Number(process.env.VOICE_TEST_FUNASR_PORT || 0);
  let sample;
  if (localPort) {
    assert.ok(Number.isInteger(localPort) && localPort > 0 && localPort <= 65535);
    const health = await fetch('http://127.0.0.1:' + localPort + '/health', {redirect: 'error', signal: AbortSignal.timeout(2000)});
    assert.deepEqual(await health.json(), {status: 'ok', mode: 'online', model: 'paraformer-zh-streaming', model_revision: 'v2.0.4'});
    sample = await readFile(join(__dirname, '../evidence/web-voice-quality-latency-2026-12-04/samples/S7.wav'));
    assert.equal(sha256(sample), '7e7460c1fa2fab6aad370269719d7965fc40c3e6ae1a28ba62fd0e6aa13036fd');
    loopbackRoutes[address('01')] = 'ws://127.0.0.1:' + localPort + '/';
  }
  const browser = await chromium.launch({executablePath: process.env.VOICE_BROWSER_EXECUTABLE});
  const cases = [], errors = [];
  let page;
  try {
    if (evidence) await mkdir(evidence, {recursive: true});
    const context = await browser.newContext({locale: 'zh-CN', hasTouch: true, viewport: {width: 390, height: 844},
      permissions: ['microphone'], serviceWorkers: 'block'});
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.route(origin + MODEL_ROUTE, route => {
      if (route.request().method() !== 'GET') errors.push('unexpected model request');
      return route.fulfill({status: 404});
    });
    await context.addInitScript(installFixture, {streamUrl: STREAM_URL, modelRoute: MODEL_ROUTE, focusedReceiver: true, loopbackRoutes});
    const receiver = await installFocusedReceiver(context, origin, [], errors);
    const fields = await context.newPage();
    await installBrowserFields(fields, receiver);
    const initial = await receiver.fields.read();
    page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(12000);
    const bundle = page.waitForResponse(r => {
      const path = new URL(r.url()).pathname;
      return path === '/index.ts.bundle' || /^\/_expo\/static\/js\/web\/index-[a-f0-9]+\.js$/.test(path);
    }, {timeout: 70000});
    await page.goto(origin, {timeout: 70000});
    const build = sha256(await (await bundle).body());
    const button = name => page.getByRole('button', {name, exact: true});
    const click = name => button(name).click();
    const caption = page.getByTestId('voice-transcript-caption');
    const status = value => caption.and(page.getByText(value, {exact: true})).waitFor();
    const shot = async (name, target = page) => {
      if (!evidence) return;
      if (target === fields) await fields.locator('textarea').evaluateAll(inputs => {
        for (const field of inputs) field.style.height = (field.scrollHeight + 8) + 'px';
      });
      await target.screenshot({path: join(evidence, name + '.png'), fullPage: target === fields});
    };
    async function configure(url) {
      await click('打开设置'); await click('更改地址');
      const addressInput = page.getByLabel('识别服务地址', {exact: true});
      const id = url === address('01') ? '01' : routes.find(([key]) => address(key) === url)?.[0];
      if (id && process.env.VOICE_TEST_PRESETS === '1') {
        await page.getByTestId('asr-gateway-' + id).click();
        assert.equal(await addressInput.inputValue(), url);
        if (id === '05') await shot('gateway-picker');
      } else await addressInput.fill(url);
      await click('应用地址');
      const permission = page.getByRole('switch', {name: '授权此识别服务', exact: true});
      assert.equal(await permission.isChecked(), false, 'new gateway requires its own permission');
      if (id && process.env.VOICE_TEST_PRESETS === '1') {
        assert.equal(await page.getByText('此网关会把本段录音转交云端识别。', {exact: true}).count(), id === '01' ? 0 : 1);
      }
      await permission.click(); await click('关闭');
    }
    async function record(name, expected, route, hold = false) {
      const before = await receiver.fields.read();
      const n = await page.evaluate(raw => {
        if (raw) window.textRefinementAudit.queued.push(raw);
        return window.textRefinementAudit.recordings.length;
      }, route ? null : '请用马克当格式。');
      const writes = receiver.writes.length, posts = receiver.posts.length;
      let release;
      if (hold) {
        const box = await page.getByTestId('gesture-handle').boundingBox();
        const cdp = await context.newCDPSession(page);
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
      await page.waitForFunction(n => window.textRefinementAudit.recordings[n]?.bytes > 960, n);
      const localModel = route?.[0] === '01';
      if (route) {
        if (localModel) {
          await page.waitForFunction(n => window.textRefinementAudit.finished &&
            window.textRefinementAudit.recordings[n].replies.some(r => r.text && !r.is_final), n);
          await caption.and(page.getByText('请把马克当', {exact:false})).waitFor();
        }
        else await status(route[4]);
        await shot(name + '-live');
      }
      assert.equal(receiver.posts.length, posts);
      assert.deepEqual(await receiver.fields.read(), before);
      const released = performance.now();
      await release();
      await until(() => receiver.writes.length, count => count === writes + 1, name);
      const observedMs = Math.round(performance.now() - released);
      await status('已写入电脑输入框');
      const recording = await page.evaluate(n => window.textRefinementAudit.recordings[n], n);
      if (localModel) {
        const messages = recording.replies;
        assert.equal(messages.filter(r => r.is_final).length, 1);
        assert.ok(messages.every(r => r.wav_name === recording.id));
        assert.ok(messages.at(-1).is_final && messages.at(-1).afterStop);
        assert.equal(messages.map(r => r.text).join(''), route[5]);
      } else if (route) {
        const finals = recording.replies.filter(msg => msg.is_final);
        assert.deepEqual(recording.replies.slice(0, 2).map(r => [r.text, r.afterStop]), [[route[3], false], [route[4], false]]);
        assert.equal(finals.length, 1);
        assert.deepEqual([finals[0].text, finals[0].afterStop, finals[0].through_samples, finals[0].wav_name],
          [route[5], true, recording.bytes / 2, recording.id]);
      }
      const raw = route ? route[5] : recording.final;
      const draft = await page.getByTestId('draft-content').innerText();
      assert.ok(draft.includes(raw) && !draft.includes('Markdown'), 'phone draft keeps ASR text');
      const {wire, receipt} = receiver.writes[writes];
      const after = await receiver.fields.read();
      assert.deepEqual([receiver.posts.length, after.changes.length], [posts + 1, before.changes.length + 1]);
      const {text, start, end} = before.original;
      assert.equal(after.original.text, text.slice(0, start) + expected + text.slice(end));
      assert.equal(wire.payload, expected);
      assert.deepEqual(after.alternate, initial.alternate); assert.deepEqual(after.control, initial.control);
      assert.deepEqual([receipt.deliveryId, receipt.state, receipt.applyStatus], [wire.deliveryId, 'APPLIED', 'PROVED']);
      await shot(name); await shot(name + '-fields', fields);
      cases.push({name, hold, raw, expected, recording, draft, observedMs, before: before.original, actual: after.original,
        alternate: after.alternate, control: after.control, deliveryId: wire.deliveryId, receiptId: receipt.receiptId,
        state: receipt.state, status: receipt.applyStatus, livePosts: 0, writes: 1});
    }

    await configure(STREAM_URL);
    await record('01-original', '请用马克当格式。');
    await click('打开设置'); await click('文字整理');
    await page.getByLabel('快速方案', {exact: true}).selectOption('dictionary');
    const toggle = page.getByTestId('focused-dictionary-switch');
    await toggle.click();
    await click('个人词库'); await click('新增词条');
    for (const [name, value] of [['误识别别名（每行一个）', '马克当'], ['标准写法', 'Markdown'], ['语境关键词（每行一个）', '格式\n文档']]) {
      await page.getByLabel(name, {exact: true}).fill(value);
    }
    await click('确认词条'); await click('保存整理设置');
    await page.getByText('已保存整理设置。', {exact: true}).waitFor();
    await click('关闭'); await page.reload();
    await status('按住说话，拖动选格式');
    await click('打开设置'); await click('文字整理');
    await toggle.scrollIntoViewIfNeeded(); await shot('dictionary-settings');
    await click('关闭');
    await record('18-dictionary', '请用Markdown格式。', null, true);
    const count = await page.evaluate(() => window.textRefinementAudit.microphone);
    for (const [name, action, message, text] of [
      ['newline', '换行', '已在电脑输入框换行', '前A请用马克当格式。请用Markdown格式。\nB\n后'],
      ['undo', '撤销上一句', '已撤销电脑上的上一句', '前A请用马克当格式。\nB\n后'],
    ]) {
      await click('更多操作'); await click(action); await status(message);
      const after = await receiver.fields.read();
      assert.equal(after.original.text, text); assert.deepEqual(after.control, initial.control);
      assert.deepEqual(after.alternate, initial.alternate);
      assert.equal(await page.evaluate(() => window.textRefinementAudit.microphone), count);
      const {receipt} = name === 'undo' ? receiver.undoWrites.at(-1) : receiver.writes.at(-1);
      assert.deepEqual([receipt.state, receipt.applyStatus], name === 'undo' ? ['UNDONE', 'UNDONE'] : ['APPLIED', 'PROVED']);
      cases.push({name, expected: text, actual: after.original, control: after.control, alternate: after.alternate, receipt});
      await shot(name); await shot(name + '-fields', fields);
    }
    for (const route of routes) {
      const id = route[0];
      await configure(address(id));
      if (id === '04') {
        await record('18-C-dictionary', '请用Markdown格式。', route);
        await click('打开设置'); await click('文字整理'); await toggle.click(); await click('保存整理设置');
        await page.getByText('已保存整理设置。', {exact: true}).waitFor(); await click('关闭');
      }
      await record(id, route[5], route, ['04', '07'].includes(id));
    }
    for (const [name, , , preview] of failures) {
      await configure(address(name));
      const before = await receiver.fields.read(), posts = receiver.posts.length;
      const draft = await page.getByTestId('draft-content').innerText();
      const n = await page.evaluate(() => window.textRefinementAudit.recordings.length);
      await page.getByTestId('voice-pane').press('Enter');
      await status(preview);
      await click('停止');
      await page.getByText(/流式识别连接已中断，请重说|识别未完成，请重说/).first().waitFor();
      const recordings = await page.evaluate(n => window.textRefinementAudit.recordings.slice(n), n);
      assert.equal(recordings.length, 1, 'no retry or provider switch');
      assert.equal(recordings[0].stopped, true);
      assert.ok(recordings[0].replies.every(msg => !msg.is_final));
      assert.equal(receiver.posts.length, posts);
      assert.deepEqual(await receiver.fields.read(), before);
      assert.equal(await page.getByTestId('draft-content').innerText(), draft);
      cases.push({name, recording: recordings[0], caption: await caption.innerText(), writes: 0,
        actual: before.original, alternate: before.alternate, control: before.control});
      await shot(name); await shot(name + '-fields', fields);
    }
    if (sample) {
      const s7 = ['01', null, null, null, null, '请把马克当文档放到首页'];
      await configure(address('01'));
      await page.evaluate(wav => { window.textRefinementAudit.sample = wav; }, sample.toString('base64'));
      await record('S7-original', s7[5], s7);
      await click('打开设置'); await click('文字整理'); await toggle.click(); await click('保存整理设置');
      await page.getByText('已保存整理设置。', {exact: true}).waitFor(); await click('关闭');
      await record('S7-dictionary', '请把Markdown文档放到首页', s7, true);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.textRefinementAudit.model), []);
    if (evidence) await writeFile(join(evidence, 'results.json'), JSON.stringify({build, browser: browser.version(),
      executable: process.env.VOICE_BROWSER_EXECUTABLE, origin, cases, modelPosts: 0}, null, 2) + '\n');
  } catch (error) {
    if (page) {
      t.diagnostic(await page.locator('body').innerText().catch(() => 'unavailable'));
      t.diagnostic(JSON.stringify(await page.evaluate(() => window.textRefinementAudit?.recordings.at(-1)).catch(() => null)));
      if (evidence) await page.screenshot({path: join(evidence, 'failed.png')}).catch(() => {});
    }
    throw error;
  } finally { await browser.close(); }
});
