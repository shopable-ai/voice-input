'use strict';
// Run with node --test tests/web-baidu.acceptance.cjs against a loopback Expo Web app.
// Real Baidu adapter + simulated upstream, synthetic input, isolated browser receiver.
// VOICE_TEST_FUNASR_PORT optionally replaces only the FunASR peer with local S7 inference.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdir, readFile, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {createInterface} = require('node:readline');
const {test} = require('node:test');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const {installFixture, STREAM_URL, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');

const origin = new URL(process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:8082').origin;
const evidence = process.env.VOICE_ROUTE_EVIDENCE;
const executablePath = process.env.VOICE_BROWSER_EXECUTABLE || '/Applications/ego lite.app/Contents/MacOS/ego lite';
const baidu = 'wss://baidu.example.test/asr';
const previews = ['请用马克档', '请用马克当', '请用马克当格式。', '请用马克当格式。第二具', '请用马克当格式。第二句'];
const finalText = '请用马克当格式。第二句。';
const failures = ['early', 'timeout', 'disconnect', 'error', 'missing', 'short'];
const written = '已写入电脑输入框';
const rejected = 'Mac 的原输入框、内容或选区已变化。原文已保留。';
const redact = id => sha256(id).slice(0, 12);

async function launchFixture(t, scenario) {
  const child = spawn(process.env.VOICE_ROUTE_PYTHON || 'python3', ['-B', '-u',
    join(__dirname, '../../../services/baidu-asr/fixture.py'), '--port', '0', '--allow-origin', origin, '--scenario', scenario], {
    env: {PATH: process.env.PATH, PYTHONPATH: process.env.PYTHONPATH, PYTHONUTF8: '1'},
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  t.after(async () => {
    if (!child.pid || child.exitCode !== null || child.signalCode) return;
    child.kill('SIGTERM');
    const kill = setTimeout(() => child.kill('SIGKILL'), 2000);
    try { await closed; } finally { clearTimeout(kill); }
  });
  const lines = createInterface({input: child.stdout});
  try {
    const [url] = await Promise.race([
      once(lines, 'line', {signal: AbortSignal.timeout(15000)}),
      once(child, 'error').then(([error]) => { throw error; }),
      closed.then(() => { throw Error('Baidu fixture exited during startup: ' + scenario); }),
    ]);
    assert.ok(/^ws:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/asr$/.test(url) && new URL(url).port, 'invalid fixture endpoint');
    return url;
  } finally { lines.close(); }
}

async function localFunAsr(routes) {
  const port = Number(process.env.VOICE_TEST_FUNASR_PORT || 0);
  if (port === 0) return;
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const health = await fetch('http://127.0.0.1:' + port + '/health', {redirect: 'error', signal: AbortSignal.timeout(2000)});
  assert.ok(health.ok);
  assert.deepEqual(await health.json(), {status: 'ok', mode: 'online', model: 'paraformer-zh-streaming', model_revision: 'v2.0.4'});
  const wav = await readFile(join(__dirname, '../evidence/web-voice-quality-latency-2026-12-04/samples/S7.wav'));
  assert.equal(sha256(wav), '7e7460c1fa2fab6aad370269719d7965fc40c3e6ae1a28ba62fd0e6aa13036fd');
  routes[STREAM_URL] = 'ws://127.0.0.1:' + port + '/';
  return wav;
}

// Keep the applied address and grant unchanged across faults. Only the test socket
// dispatcher sees the scenario keys consumed by installFixture's loopback map.
function observeApp(endpoint) {
  const audit = window.textRefinementAudit;
  audit.scenario = 'normal';
  audit.captions = [];
  let lastCaption;
  new MutationObserver(() => {
    const caption = document.querySelector('[data-testid="voice-transcript-caption"]')?.textContent;
    if (caption && caption !== lastCaption) audit.captions.push(caption);
    lastCaption = caption;
  }).observe(document, {childList: true, characterData: true, subtree: true});
  const FixtureSocket = window.WebSocket;
  window.WebSocket = class extends FixtureSocket {
    constructor(url, protocols) {
      const isBaidu = String(url) === endpoint;
      super(isBaidu ? 'baidu-' + audit.scenario : url, protocols);
      if (!isBaidu) return;
      const row = audit.recordings.at(-1);
      this.addEventListener('close', e => { row.closeCode = e.code; });
      const send = this.send.bind(this);
      row.starts = row.stops = 0;
      this.send = data => {
        if (typeof data === 'string') {
          const control = JSON.parse(data);
          if (control.is_speaking === true) {
            row.starts++;
            if (control.audio_fs !== 16000 || control.wav_format !== 'pcm' || control.mode !== 'online' ||
                !control.wav_name || control.text_mode !== 'snapshot') audit.errors.push('invalid Baidu start');
          } else if (control.is_speaking === false) row.stops++;
          else audit.errors.push('invalid Baidu control');
        } else if (!row.id || row.stopped || !data.byteLength || data.byteLength % 2 || data.byteLength > 1920) {
          audit.errors.push('invalid PCM or frame order');
        }
        send(data);
      };
    }
  };
}

async function holdHandle(page, run) {
  const handle = page.getByTestId('gesture-handle');
  await handle.waitFor();
  const box = await handle.boundingBox();
  assert.ok(box);
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  const session = await page.context().newCDPSession(page);
  const touch = (type, touchPoints = []) => session.send('Input.dispatchTouchEvent', {type, touchPoints});
  let held = false;
  try {
    await touch('touchStart', [{x, y}]);
    held = true;
    await run({up: () => touch('touchMove', [{x, y: y - 110}]), end: async () => {
      await touch('touchEnd');
      held = false;
    }});
  } finally {
    if (held) await touch('touchCancel').catch(() => {});
    await session.detach().catch(() => {});
  }
}

function checkBaidu(row, scenario, cancelled) {
  const stopped = !cancelled && scenario !== 'early';
  assert.equal(row.url, 'baidu-' + scenario);
  assert.deepEqual([row.starts, row.stops, row.stopped], [1, Number(stopped), stopped]);
  assert.ok(row.bytes > 960 && row.bytes % 2 === 0);
  assert.ok(row.replies.every(r => r.mode === 'online' && r.text_mode === 'snapshot' && r.wav_name === row.id));
  const live = row.replies.filter(r => r.is_final === false);
  assert.ok(live.every(r => !r.afterStop));
  assert.deepEqual(live.map(r => r.text).filter((text, i, all) => !i || text !== all[i - 1]), previews);
  const finals = row.replies.filter(r => r.is_final);
  if (scenario === 'normal' && !cancelled) {
    assert.equal(finals.length, 1);
    assert.equal(finals[0], row.replies.at(-1));
    assert.deepEqual([finals[0].text, finals[0].afterStop, finals[0].through_samples], [finalText, true, row.bytes / 2]);
  } else {
    assert.deepEqual(finals, []);
    if (stopped) assert.equal(row.closeCode, 1011);
  }
}

test('Baidu Web focused input, service failures and explicit FunASR rerecording', {timeout: 240000}, async t => {
  assert.match(origin, /^https?:\/\/127\.0\.0\.1(?::\d+)?$/);
  const routes = {};
  for (const scenario of ['normal', ...failures]) routes['baidu-' + scenario] = await launchFixture(t, scenario);
  const sample = await localFunAsr(routes);
  if (evidence) await mkdir(evidence, {recursive: true});
  const browser = await chromium.launch({executablePath});
  const errors = [], cases = [];
  let page, context, current;
  try {
    context = await browser.newContext({locale: 'zh-CN', viewport: {width: 390, height: 844}, hasTouch: true, serviceWorkers: 'block'});
    await context.grantPermissions(['microphone'], {origin});
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.route(origin + '/voice-input/receiver/**', route => {
      errors.push('unexpected receiver request');
      return route.abort();
    });
    await context.route(origin + MODEL_ROUTE, route => {
      if (route.request().method() !== 'GET') errors.push('unexpected model request');
      return route.fulfill({status: 404});
    });
    const peers = new Set(Object.values(routes));
    await context.routeWebSocket(url => url.origin !== origin.replace(/^http/, 'ws') && !peers.has(url.href), socket => {
      errors.push('unexpected WebSocket');
      return socket.close();
    });
    const timeline = [];
    const receiver = await installFocusedReceiver(context, origin, timeline, errors);
    const fields = await context.newPage();
    await installBrowserFields(fields, receiver);
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(installFixture, {streamUrl: STREAM_URL, modelRoute: MODEL_ROUTE, focusedReceiver: true, loopbackRoutes: routes});
    const [bundle] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/index.ts.bundle', {timeout: 90000}),
      page.goto(origin, {timeout: 90000}),
    ]);
    const build = sha256(await bundle.body());
    await page.evaluate(observeApp, baidu);
    await page.exposeFunction('trackBaiduCapture', () => { timeline.push('mic-request'); });
    await page.evaluate(() => {
      const media = navigator.mediaDevices;
      const get = media.getUserMedia.bind(media);
      media.getUserMedia = async options => {
        await window.trackBaiduCapture();
        return get(options);
      };
    });
    const caption = page.getByTestId('voice-transcript-caption');
    const status = value => caption.and(page.getByText(value, {exact: true})).waitFor();
    const draft = page.getByTestId('draft-content');
    const settings = page.getByRole('dialog', {name: '设置', exact: true});
    const permission = settings.getByRole('switch', {name: '授权此识别服务', exact: true});
    const button = (name, scope = page) => scope.getByRole('button', {name, exact: true});
    const open = async (section = '语音服务') => {
      await button('打开设置', page.getByTestId('app-toolbar')).click();
      const tab = button(section, settings);
      await tab.waitFor();
      if (await tab.getAttribute('aria-pressed') !== 'true') await tab.click();
      await settings.getByRole('button', {name: section, exact: true, pressed: true}).waitFor();
    };
    const close = async () => {
      await button('关闭', settings).click();
      await settings.waitFor({state: 'hidden'});
    };
    async function shot(suffix = '', target = page) {
      if (!evidence) return;
      const file = current.name + suffix + '.png';
      if (target === fields) await fields.locator('textarea').evaluateAll(inputs => {
        for (const el of inputs) el.style.height = Math.max(el.scrollHeight, 96) + 'px';
      });
      await writeFile(join(evidence, file), await target.screenshot({fullPage: target === fields}), {flag: 'wx'});
      current.images.push(file);
    }
    async function snapshot() {
      const {focus, original, alternate, control, changes} = await receiver.fields.read();
      const audio = await page.evaluate(() => {
        const a = window.textRefinementAudit;
        return {microphone: a.microphone, connections: a.recordings.length, modelPosts: a.model.length,
          clipboard: a.clipboardWrites.length, errors: a.errors};
      });
      assert.deepEqual([audio.errors, audio.modelPosts, audio.clipboard, errors], [[], 0, 0, []]);
      return {focus, original, alternate, control, changes: changes.length, draft: await draft.innerText(),
        ...audio, captures: receiver.captureCount, posts: receiver.posts.length, writes: receiver.writes.length,
        undoPosts: receiver.undoPosts.length, undoWrites: receiver.undoWrites.length, rejections: receiver.rejections.length};
    }
    async function begin(name, expected) {
      current = {name, expected, images: [], before: await snapshot()};
      assert.equal(current.before.focus, 'original');
      await page.evaluate(() => { window.textRefinementAudit.captions.length = 0; });
      return current.before;
    }
    async function finish(expected) {
      await shot();
      await shot('-fields', fields);
      current.caption = await caption.innerText();
      current.captions = await page.evaluate(() => window.textRefinementAudit.captions);
      current.after = await snapshot();
      assert.deepEqual(current.after, expected, current.name + ' readback and counters');
      assert.equal(await page.getByTestId('receiver-preview-body').count(), 0);
      assert.equal(await page.getByTestId('voice-settings-pending-recordings').count(), 0);
      assert.equal(await page.getByText(/录音历史|历史转写|待处理录音|失败录音/).count(), 0);
      assert.equal(await page.getByRole('button', {name: /录音历史|历史转写|待处理录音|失败录音/}).count(), 0);
      cases.push(current);
    }
    async function applyAddress(address, label) {
      await open();
      await button('更改地址', settings).click();
      const input = settings.getByLabel('识别服务地址', {exact: true});
      if (address === baidu && process.env.VOICE_TEST_PRESETS === '1') {
        const preset = settings.getByTestId('asr-gateway-baidu');
        assert.match(await preset.innerText(), /百度语音识别/);
        await preset.click();
        assert.equal(await input.inputValue(), baidu);
        assert.equal(await settings.getByTestId('active-asr-address').innerText(), STREAM_URL);
        await shot('-baidu-preset');
        await input.fill('');
      }
      await input.fill(address);
      assert.equal(await input.inputValue(), address);
      await button('应用地址', settings).click();
      await button('更改地址', settings).waitFor();
      assert.equal(await settings.getByTestId('active-asr-address').innerText(), address);
      assert.equal(await settings.getByTestId('asr-protocol').innerText(), 'WSS · 实时转写');
      assert.equal(await permission.isChecked(), false, 'a changed address must clear the previous grant');
      if (address === baidu && process.env.VOICE_TEST_PRESETS === '1') {
        await settings.getByText('此网关会把本段录音转交云端识别。', {exact: true}).waitFor();
      }
      await permission.scrollIntoViewIfNeeded();
      await shot('-' + label + '-ungranted');
    }
    async function authorize(address, label) {
      assert.equal(await settings.getByTestId('active-asr-address').innerText(), address);
      assert.equal(await permission.isChecked(), false);
      await permission.click();
      assert.equal(await permission.isChecked(), true);
      await shot('-' + label + '-granted');
      await close();
    }
    async function dictionary(enable, addTerm = false) {
      const before = await snapshot();
      await open('文字整理');
      const preset = settings.getByLabel('快速方案', {exact: true});
      if (addTerm) await preset.selectOption('dictionary');
      const toggle = settings.getByRole('switch', {name: '电脑直写时使用个人词库', exact: true});
      assert.equal(await toggle.isChecked(), !enable);
      await toggle.click();
      if (addTerm) {
        await button('个人词库', settings).click();
        await button('新增词条', settings).click();
        for (const [name, value] of [['误识别别名（每行一个）', '马克当'], ['标准写法', 'Markdown'], ['语境关键词（每行一个）', '格式\n文档']]) {
          await settings.getByLabel(name, {exact: true}).fill(value);
        }
        await button('确认词条', settings).click();
      }
      await button('保存整理设置', settings).click();
      await settings.getByText('已保存整理设置。', {exact: true}).waitFor();
      await close();
      await open('文字整理');
      assert.equal(await preset.inputValue(), 'dictionary');
      assert.equal(await toggle.isChecked(), enable);
      await toggle.scrollIntoViewIfNeeded();
      if (addTerm) await shot('-saved');
      await close();
      assert.deepEqual(await snapshot(), before);
    }

    // Compare the actual response to the captured invocation and one specific field edit.
    function proof(base, payload, kind = 'segment', lost = false) {
      const wire = receiver.posts[base.posts];
      const event = receiver.receiptEvents.find(e => e.method === 'POST' && e.deliveryId === wire.deliveryId);
      assert.equal(event.status, 202);
      const {receipt} = event;
      const capture = receiver.captureLog.at(-1);
      const {text, start, end} = base.original;
      assert.deepEqual(capture.field, {text, start, end});
      assert.deepEqual([wire.kind, wire.invocationId, wire.payload, wire.payloadHash], [kind, capture.id, payload, sha256(payload)]);
      for (const key of ['deliveryId', 'segmentId', 'invocationId', 'sequence', 'payloadHash']) assert.equal(receipt[key], wire[key]);
      assert.ok(receipt.receiptId);
      current.receipt = {deliveryId: redact(wire.deliveryId), invocationId: redact(wire.invocationId), receiptId: redact(receipt.receiptId),
        state: receipt.state, applyStatus: receipt.applyStatus, reason: receipt.reason, revision: receipt.revision};
      if (lost) {
        assert.deepEqual([receipt.state, receipt.applyStatus, receipt.reason], ['NOT_APPLIED', 'REJECTED', 'FOCUS_CHANGED']);
        return {...base, posts: base.posts + 1, rejections: base.rejections + 1};
      }
      assert.deepEqual(receiver.writes[base.writes].receipt, receipt);
      assert.deepEqual([receipt.state, receipt.applyStatus], ['APPLIED', 'PROVED']);
      const anchor = receipt.appliedAnchor;
      const offset = Buffer.byteLength(text.slice(0, start));
      assert.deepEqual([anchor.documentId, anchor.rangeUnit, anchor.rangeStart, anchor.rangeEnd, anchor.rangeHash],
        [capture.id, 'utf8_bytes', offset, offset + Buffer.byteLength(payload), sha256(payload)]);
      const next = text.slice(0, start) + payload + text.slice(end);
      current.receipt.range = [anchor.rangeStart, anchor.rangeEnd];
      return {...base, posts: base.posts + 1, writes: base.writes + 1, changes: base.changes + 1,
        original: {...base.original, text: next, start: start + payload.length, end: start + payload.length}};
    }
    async function checkEdit(kind, deliveryId, value) {
      const {changes} = await receiver.fields.read();
      const edit = changes.at(-1);
      assert.deepEqual([edit.kind, edit.field, edit.deliveryId, edit.value], [kind, 'original', deliveryId, value]);
    }
    async function shortcut(name, action, message) {
      const before = await begin(name, message);
      await button('更多操作', page.getByTestId('app-toolbar')).tap();
      const menu = page.getByRole('dialog', {name: '更多操作', exact: true});
      await button(action, menu).tap();
      await menu.waitFor({state: 'hidden'});
      await status(message);
      return before;
    }
    async function newlineAndUndo() {
      const voice = receiver.writes.at(-1);
      const before = await shortcut('newline', '换行', '已在电脑输入框换行');
      assert.equal(before.original.start, before.original.end);
      const line = proof({...before, captures: before.captures + 1}, '\n', 'newline');
      await checkEdit('newline', receiver.posts.at(-1).deliveryId, '\n');
      await finish(line);
      const prev = await shortcut('undo', '撤销上一句', '已撤销电脑上的上一句');
      const {body, receipt} = receiver.undoWrites.at(-1);
      assert.deepEqual(body, receiver.undoPosts.at(-1));
      assert.equal(body.deliveryId, voice.wire.deliveryId);
      assert.deepEqual(body.appliedAnchor, voice.receipt.appliedAnchor);
      assert.deepEqual([receipt.deliveryId, receipt.receiptId, receipt.state, receipt.applyStatus],
        [voice.wire.deliveryId, voice.receipt.receiptId, 'UNDONE', 'UNDONE']);
      assert.ok(receipt.revision > voice.receipt.revision);
      current.receipt = {operationId: redact(body.operationId), deliveryId: redact(body.deliveryId), receiptId: redact(receipt.receiptId),
        state: receipt.state, applyStatus: receipt.applyStatus, revision: receipt.revision};
      await checkEdit('undo', voice.wire.deliveryId, '');
      const {text, start, end} = voice.before;
      assert.equal(start, end);
      await finish({...prev, changes: prev.changes + 1, undoPosts: prev.undoPosts + 1, undoWrites: prev.undoWrites + 1,
        original: {...prev.original, text: text.slice(0, end) + '\n' + text.slice(end), start, end}});
    }
    async function failureSettings(message) {
      await open();
      const problem = settings.getByRole('alert').and(settings.getByText(message, {exact: true}));
      await problem.scrollIntoViewIfNeeded();
      assert.equal(await settings.getByTestId('active-asr-address').innerText(), baidu);
      assert.equal(await permission.isChecked(), true);
      // Web discards failed audio. Only Android exposes recovery rows for retained audio.
      assert.equal(await settings.getByTestId('voice-settings-pending-recordings').count(), 0);
      current.serviceError = await problem.innerText();
      await shot('-voice-settings');
      await close();
    }

    async function record(name, {scenario = 'normal', hold = false, cancel = false, lost = false, fun = false, dictionary = false} = {}) {
      const failed = failures.includes(scenario);
      const raw = fun ? (sample ? '请把马克当文档放到首页' : '切回本机，主动重录。') : finalText;
      const payload = dictionary ? raw.replace('马克当', 'Markdown') : raw;
      const expected = failed || cancel ? '零投递，原稿及三框保持' : lost ? rejected : payload;
      const before = await begin(name, expected);
      const eventIndex = timeline.length;
      current.scenario = fun ? (sample ? 'local-paraformer-S7' : 'simulated-FunASR') : scenario;
      current.action = cancel ? '上滑取消' : hold ? '按住松手' : scenario === 'early' ? '停录前断开' : '点停止';
      const live = {...before, microphone: before.microphone + 1, connections: before.connections + 1, captures: before.captures + 1};
      await page.evaluate(({scenario, mock}) => {
        const a = window.textRefinementAudit;
        a.scenario = scenario;
        if (mock) a.queued.push(mock);
      }, {scenario, mock: fun && !sample ? raw : null});
      const n = before.connections;
      const take = async touch => {
        if (!touch) await page.getByTestId('voice-pane').press('Enter');
        await page.waitForFunction(n => window.textRefinementAudit.recordings[n]?.bytes > 960, n);
        if (!fun) await status(previews.at(-1));
        else if (sample) await page.waitForFunction(n => window.textRefinementAudit.finished &&
          window.textRefinementAudit.recordings[n].replies.some(r => r.text && !r.is_final), n);
        else await status('录音中');
        current.liveCaption = await caption.innerText();
        if (scenario !== 'early') assert.equal(await button('停止').count(), touch ? 0 : 1);
        await shot('-live');
        current.live = await snapshot();
        current.order = timeline.slice(eventIndex);
        assert.deepEqual(current.order, ['focus-captured', 'mic-request']);
        assert.deepEqual(current.live, live, 'no draft change or delivery before stop');
        const capture = receiver.captureLog.at(-1);
        const {text, start, end} = before.original;
        assert.deepEqual(capture.field, {text, start, end});
        current.capture = redact(capture.id);
        if (lost) {
          await fields.locator('#alternate').focus();
          assert.deepEqual(await snapshot(), {...live, focus: 'alternate'});
          await shot('-focus-moved', fields);
        }
        if (cancel) {
          await touch.up();
          await page.getByTestId('gesture-candidate').getByLabel(/取消本段.*松手取消/).waitFor();
          await shot('-cancel');
        }
        const started = performance.now();
        if (touch) await touch.end();
        else if (scenario !== 'early') await button('停止').click();
        if (failed) await status(scenario === 'early' ? '流式识别连接已中断，请重说' : /^(识别未完成|识别超时)，请重说$/);
        else await status(cancel ? '已取消本段' : lost ? rejected : written);
        current.observedMs = Math.round(performance.now() - started);
      };
      if (hold) await holdHandle(page, take);
      else await take();
      if (!fun) await page.waitForFunction(n => window.textRefinementAudit.recordings[n].closeCode !== undefined, n);
      const row = await page.evaluate(n => window.textRefinementAudit.recordings[n], n);
      assert.ok(row.id);
      if (!fun) checkBaidu(row, scenario, cancel);
      else if (sample) {
        assert.equal(row.url, STREAM_URL);
        assert.ok(row.stopped && row.replies.every(msg => msg.wav_name === row.id));
        assert.equal(row.replies.filter(msg => msg.is_final).length, 1);
        assert.ok(row.replies.at(-1).is_final && row.replies.at(-1).afterStop);
        assert.equal(row.replies.map(msg => msg.text).join(''), raw);
      } else assert.deepEqual([row.stopped, row.final], [true, raw]);
      current.recording = {attempt: redact(row.id), bytes: row.bytes, stopped: row.stopped, closeCode: row.closeCode,
        replies: row.replies?.map(({text, is_final, afterStop, through_samples}) => ({text, is_final, afterStop, through_samples})),
        mockFinal: row.final};
      await delay(350);
      if (failed || cancel) {
        if (failed) await failureSettings(await caption.innerText());
        await finish(live);
      } else {
        const nextDraft = before.draft === '文稿为空' ? raw : before.draft + ' ' + raw;
        const after = proof({...live, draft: nextDraft}, payload, 'segment', lost);
        if (!lost) await checkEdit('segment', receiver.posts.at(-1).deliveryId, payload);
        await finish(lost ? {...after, focus: 'alternate'} : after);
        if (lost) {
          await fields.locator('#original').focus();
          await delay(500);
          assert.deepEqual(await snapshot(), after, 'restoring focus must not resend a rejected final');
        }
      }
      assert.equal(current.captions.filter(text => text === written).length, failed || cancel || lost ? 0 : 1);
      if (name === 'baidu-original') {
        assert.ok(current.captions.some(text => text === previews[0] || text === previews[3]), 'a provisional error should be visible before correction');
        assert.ok(current.captions.includes(previews.at(-1)));
      }
    }

    await status('识别服务尚未配置');
    const initial = await begin('authorization', '换址清除授权，未授权按住不捕获、不采集、不连接、不写入');
    assert.deepEqual(initial.original, {text: '前A旧B\n后', start: 2, end: 3, readOnly: false});
    assert.equal(initial.draft, '文稿为空');
    assert.deepEqual([initial.captures, initial.microphone, initial.connections, initial.posts, initial.changes], [0, 0, 0, 0, 0]);
    await shot('-initial-fields', fields);
    await applyAddress(STREAM_URL, 'funasr');
    await authorize(STREAM_URL, 'funasr');
    await applyAddress(baidu, 'baidu');
    await close();
    await status('识别服务未授权');
    await holdHandle(page, async touch => {
      await status('未开始录音 · 识别服务未授权');
      await shot('-blocked');
      assert.deepEqual(await snapshot(), initial);
      await touch.end();
    });
    await finish(initial);
    const ungranted = await begin('reauthorize', '单独授权百度，等待主动起录');
    await open();
    await authorize(baidu, 'baidu');
    await finish(ungranted);
    await record('baidu-original');
    const original = await begin('dictionary', '保存个人词库并重开核对，零投递');
    await dictionary(true, true);
    await finish(original);
    await record('baidu-dictionary', {hold: true, dictionary: true});
    await newlineAndUndo();
    await dictionary(false);
    await record('baidu-cancel', {hold: true, cancel: true});
    await record('baidu-focus-lost', {lost: true});
    for (const scenario of failures) await record('baidu-' + scenario, {scenario});

    const prior = await begin('funasr-switch', '切回 FunASR 并重新授权，失败段不重传');
    await applyAddress(STREAM_URL, 'funasr');
    await authorize(STREAM_URL, 'funasr');
    await delay(600);
    await finish(prior);
    if (sample) await page.evaluate(wav => { window.textRefinementAudit.sample = wav; }, sample.toString('base64'));
    await record(sample ? 'S7-original' : 'funasr-rerecord', {fun: true});
    if (sample) {
      await dictionary(true);
      await record('S7-dictionary', {fun: true, dictionary: true, hold: true});
    }
    const attempts = cases.filter(c => c.recording).map(c => c.recording.attempt);
    assert.equal(new Set(attempts).size, attempts.length, 'each take must use a fresh attempt');
    assert.equal((await snapshot()).connections, attempts.length);
    assert.deepEqual([receiver.posts.length, receiver.writes.length, receiver.rejections.length, receiver.undoWrites.length],
      [sample ? 6 : 5, sample ? 5 : 4, 1, 1]);
    const results = {recordedAt: new Date().toISOString(), build, browser: browser.version(), origin,
      baidu: 'loopback fixture, simulated upstream', receiver: 'isolated browser fields',
      funasr: sample ? {model: 'paraformer-zh-streaming v2.0.4', sample: 'S7', sha256: sha256(sample)} : 'STREAM_URL mock',
      modelPosts: 0, cases};
    if (evidence) await writeFile(join(evidence, 'results.json'), JSON.stringify(results, null, 2) + '\n', {flag: 'wx'});
    t.diagnostic(cases.length + ' Web cases, simulated Baidu upstream, browser receiver');
  } catch (error) {
    if (page && !page.isClosed()) {
      const caption = await page.getByTestId('voice-transcript-caption').textContent({timeout: 1000}).catch(() => null);
      t.diagnostic(JSON.stringify({completed: cases.map(c => c.name), active: current?.name, caption}));
      if (evidence) await page.screenshot().then(bytes => writeFile(join(evidence, 'failed.png'), bytes, {flag: 'wx'})).catch(() => {});
    }
    throw error;
  } finally {
    try { await context?.close(); } finally { await browser.close(); }
  }
});
