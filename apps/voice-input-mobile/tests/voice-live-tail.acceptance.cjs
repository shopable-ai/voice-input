'use strict';
// From voice-input-mobile, export the Expo Web app to a temporary directory with
// EXPO_PUBLIC_VOICE_ASR_GATEWAYS='{"04":"wss://route-04.example.test/asr"}'.
// node tests/voice-live-tail.acceptance.cjs <web-export> <new-output> [--baseline|--density]
// Only the isolated pre-fix build should use --baseline. The same input and
// assertions run for both builds, except that baseline must reproduce clipping.
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {once} = require('node:events');
const {mkdir, readFile, writeFile, readdir, rename} = require('node:fs/promises');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');
const {PNG} = require('pngjs');
const serveStatic = require('serve-static');
const WS = require('ws');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const {installFixture, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');
const [build, output, mode] = process.argv.slice(2);
assert.ok(build && output && (!mode || mode === '--baseline' || mode === '--density'));
const baseline = mode === '--baseline';
const density = mode === '--density';
const service = 'wss://route-04.example.test/asr';
const viewport = density ? {width: 320, height: 568} : {width: 390, height: 844};
const hundred = '第一组今天先检查设备第二组明天确认流程第三组周五提交结果'.repeat(4).slice(0, 94) + '最后北站集合';
const snapshots = [
  [360, '北站集合'], [1250, hundred.slice(0, 21)], [2200, hundred],
  [3150, hundred.slice(0, -14) + '，' + hundred.slice(-13)],
  [4100, hundred + '，核对 Project 42 的时间，明早出发'],
  [5050, '改到西门'], [6000, hundred + '\n\n下一站见'], [7000, hundred],
];
const script = [
  [360, '今天'], [1150, '讨论项目安排'], [1940, '初步定在'], [2700, '周三开会'],
  [3650, '周四开会'], [4500, '请大家带上资料'], [6400, '先核对清单'], [7550, '再整理附件'],
  [8850, '标注关键时间'], [10050, '并把变动写进日历'], [11300, '请小林记录'], [12500, '散会后发简报'],
  [14200, '接下来安排交通'], [16000, '早班车先到东门'], [18000, '午餐预定在南楼'],
  [20000, '下午走访展厅'], [22000, '沿途看看新海报'], [24100, '返回时经过西桥'],
  [26000, '第二天做演练'], [28000, '先做设备检查'], [30000, '确认灯光正常'], [32000, '再检查投影'],
  [34100, '记得拉开窗帘'], [36000, '随后进入讨论'], [38000, '讨论结束再提问'], [40000, '请按顺序发言'],
  [42000, '一人讲一分钟'], [44100, '意见汇总给组长'], [46000, '周末前完成核对'],
  [48000, '最后清点物品'], [49500, '钥匙留在前台'], [51000, '明天北站见'],
];
const report = {baseline, viewport, input: density ? 'Web Audio oscillator, scripted revisions' : 'Web Audio oscillator, 5–6 s pause on short and stop only',
  timing: 'Browser performance.now relative to input. Peer performance.now relative to socket connection. Align by frame count and samples.',
  script: density ? snapshots : script, timeline: [], cases: []};
const errors = [];
const save = () => writeFile(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
let server, sockets, browser, context, page, current, videos;

// The only server is a fresh ephemeral loopback listener. Replies are driven by
// received PCM, never a wall-clock UI timer. No audio is saved.
async function serve() {
  const files = serveStatic(build);
  server = createServer((req, res) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    files(req, res, () => res.writeHead(404).end());
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  sockets = new WS.Server({server, path: '/asr', verifyClient: info => info.origin === origin});
  sockets.on('connection', socket => {
    const start = performance.now();
    const elapsed = () => Math.round(performance.now() - start);
    const take = current;
    if (!take || take.peer) { errors.push('unexpected connection'); return socket.terminate(); }
    const peer = take.peer = {samples: 0, frames: 0, ends: 0, sent: []};
    let id, text = '', index = 0;
    function reply(final) {
      peer.sent.push({ms: elapsed(), samples: peer.samples, frame: peer.frames, tail: text.slice(-6), final});
      socket.send(JSON.stringify({mode: 'online', wav_name: id, text_mode: 'snapshot', is_final: final,
        text, through_samples: peer.samples}));
    }
    socket.on('error', () => errors.push('fixture socket error'));
    socket.on('message', (data, isBinary) => {
      if (typeof data === 'string' || isBinary === false) {
        const ctl = JSON.parse(data);
        if (ctl.is_speaking === true) {
          if (id || ctl.text_mode !== 'snapshot' || ctl.audio_fs !== 16000 || ctl.wav_format !== 'pcm') errors.push('invalid start');
          id = ctl.wav_name;
          peer.attempt = sha256(id).slice(0, 12);
          peer.startMs = elapsed();
        } else {
          peer.ends++;
          if (ctl.is_speaking !== false || !id || peer.ends !== 1) errors.push('invalid end');
          peer.endMs = elapsed();
          text += '。';
          take.final = text;
          setTimeout(() => { if (socket.readyState === WS.OPEN) reply(true); }, 240);
        }
        return;
      }
      if (!id || peer.ends || !data.length || data.length % 2 || data.length > 1920) errors.push('invalid audio');
      peer.frames++;
      peer.samples += data.length / 2;
      peer.firstMs ??= elapsed();
      peer.lastMs = elapsed();
      peer.lastFrameSamples = data.length / 2;
      if (peer.samples >= 5300 * 16 && peer.samples < 5700 * 16 && data.every(byte => byte === 0)) peer.pause = true;
      if (peer.samples >= 6400 * 16 && data.some(byte => byte !== 0)) peer.resumed = true;
      const steps = density ? snapshots : script;
      while (index < steps.length && peer.samples >= steps[index][0] * 16) {
        const [at, word] = steps[index++];
        text = density ? word : at === 3650 ? text.replace('周三开会', word) : text + word;
        if (take.kind !== 'late') reply(false);
      }
    });
  });
  return origin;
}

async function setup() {
  await mkdir(output);
  const dir = join(build, '_expo/static/js/web');
  const bundle = (await readdir(dir)).find(s => /^index-.*.js$/.test(s));
  report.bundleSha256 = sha256(await readFile(join(dir, bundle)));
  const origin = await serve();
  browser = await chromium.launch({executablePath: process.env.VOICE_BROWSER_EXECUTABLE,
    args: ['--use-fake-device-for-media-stream', '--disable-background-networking', '--mute-audio']});
  report.browser = browser.version();
  context = await browser.newContext({locale: 'zh-CN', viewport, hasTouch: true,
    permissions: ['microphone'], serviceWorkers: 'block', recordVideo: {dir: output, size: viewport}});
  await context.route('**/*', route => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
    errors.push('unexpected request');
    return route.abort();
  });
  const receiver = await installFocusedReceiver(context, origin, report.timeline, errors);
  const fields = await context.newPage();
  await installBrowserFields(fields, receiver);
  page = await context.newPage();
  videos = [[page.video(), 'app.webm'], [fields.video(), 'fields.webm']];
  receiver.beforeWrite = async () => {
    current.writeRequestMs = await page.evaluate(() => Math.round(performance.now() - window.take.at));
  };
  page.on('pageerror', err => { errors.push(err.name); console.error(err.message.slice(0, 120)); });
  page.setDefaultTimeout(8000);
  const loopback = origin.replace('http:', 'ws:') + '/asr';
  // Install both parts together. Playwright does not promise init script order.
  function guard(url) {
    const Socket = window.WebSocket;
    window.WebSocket = class extends Socket {
      constructor(endpoint, protocols) {
        if (endpoint !== url) throw Error('non-fixture socket');
        super(endpoint, protocols);
      }
    };
  }
  const options = {modelRoute: MODEL_ROUTE, focusedReceiver: true, loopbackRoutes: {[service]: loopback}};
  await page.addInitScript({content: '(' + guard + ')(' + JSON.stringify(loopback) + ');(' + installFixture + ')(' + JSON.stringify(options) + ');'});
  await page.goto(origin);
  const button = name => page.getByRole('button', {name, exact: true});
  await button('打开设置').click();
  await button('更改地址').click();
  await page.getByTestId('asr-gateway-04').click();
  assert.equal(await page.getByLabel('识别服务地址', {exact: true}).inputValue(), service);
  await button('应用地址').click();
  const auth = page.getByRole('switch', {name: '授权此识别服务', exact: true});
  assert.equal(await auth.isChecked(), false);
  await auth.click(); await button('关闭').click();
  await page.reload();
  await page.getByTestId('voice-transcript-caption').filter({hasText: '按住说话，拖动选格式'}).waitFor();
  await button('展开右侧设备').click();
  await button('本地文稿').click();
  await button('收起右侧设备').click();
  return {receiver, fields, button};
}

// Run only in the test page. A line-clamped node can still expose every word
// to textContent, accessibility APIs and Range. Intersect each character with
// the viewport and all padding boxes that actually constrain its drawing.
function monitor() {
  const select = id => document.querySelector('[data-testid="' + id + '"]');
  const draft = () => select('draft-content')?.textContent ?? null;
  const ms = () => Math.round(performance.now() - window.take.at);
  const bounds = r => [r.left, r.top, r.right, r.bottom];
  window.measure = expected => {
    const caption = select('voice-transcript-caption');
    const clip = [0, 0, innerWidth, innerHeight];
    const clips = [];
    let shown = true;
    for (let el = caption; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.visibility !== 'visible' || Number(style.opacity) === 0) shown = false;
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const box = el.getBoundingClientRect();
      const x = box.left + el.clientLeft, y = box.top + el.clientTop;
      const edges = [x, y, x + el.clientWidth, y + el.clientHeight];
      clips.push({id: el.dataset.testid ?? el.tagName, edges});
      for (const axis of [0, 1]) {
        if ((axis ? style.overflowY : style.overflowX) === 'visible') continue;
        clip[axis] = Math.max(clip[axis], edges[axis]);
        clip[axis + 2] = Math.min(clip[axis + 2], edges[axis + 2]);
      }
    }
    const text = caption.textContent;
    const range = document.createRange();
    const boxes = [];
    const walker = document.createTreeWalker(caption, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      for (let i = 0; i < node.length; i++) {
        range.setStart(node, i); range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        const visible = shown && r.width > 0 && r.height > 0 && r.left >= clip[0] && r.top >= clip[1] &&
          r.right <= clip[2] && r.bottom <= clip[3];
        boxes.push({char: node.data[i], rect: bounds(r), visible});
      }
    }
    const expectedDisplay = expected.replace(/\n+/g, ' ');
    const tail = boxes.slice(-Math.min(4, expectedDisplay.length));
    const visible = boxes.filter(b => b.visible);
    const rows = [...new Set(visible.map(b => b.rect[1]))].map(y => visible.filter(b => b.rect[1] === y).map(b => b.char).join(''));
    return {ms: ms(), received: text === expectedDisplay, rows, caption: bounds(caption.getBoundingClientRect()), clips, clip,
      text, visibleRange: visible.map(b => b.char).join(''), first: visible.slice(0, 4).map(b => b.rect), tail: tail.map(b => b.rect),
      inBounds: text === expectedDisplay && tail.length > 0 && tail.every(b => b.visible),
      gesture: select('gesture-candidate')?.innerText ?? null};
  };
  window.beginCheck = () => {
    const take = window.take = {at: performance.now(), draft: draft(), updates: [], draftChanges: []};
    const observer = new MutationObserver(() => {
      const now = draft();
      if (now !== (take.draftChanges.at(-1)?.text ?? take.draft)) take.draftChanges.push({ms: ms(), text: now});
    });
    observer.observe(document.body, {childList: true, characterData: true, subtree: true});
    window.endCheck = () => observer.disconnect();
  };
  const getStream = navigator.mediaDevices.getUserMedia;
  navigator.mediaDevices.getUserMedia = async (...args) => {
    window.take.micMs = ms();
    const stream = await getStream(...args);
    window.take.syntheticStartMs = ms();
    return stream;
  };
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(...args) {
      const socket = super(...args);
      const take = window.take;
      take.connectMs = ms();
      const send = socket.send.bind(socket);
      socket.send = data => {
        if (typeof data === 'string') {
          if (JSON.parse(data).is_speaking) take.streamMs = ms();
          else take.endMarkerMs = ms();
        } else take.firstAudioMs ??= ms();
        return send(data);
      };
      socket.addEventListener('message', event => {
        const msg = JSON.parse(event.data);
        if (msg.is_final) { take.finalMs = ms(); return; }
        const row = {ms: ms(), samples: msg.through_samples, tail: msg.text.slice(-4)};
        take.updates.push(row);
        const check = () => {
          if (take !== window.take || take.stopMs) return;
          const result = window.measure(msg.text);
          if (result.received) {
            row.layoutMs = result.ms;
            row.inBounds = result.inBounds;
          } else if (ms() - row.ms < 600) requestAnimationFrame(check);
        };
        requestAnimationFrame(() => requestAnimationFrame(check));
      });
    }
  };
}

// Require real ink at the first and last four visible glyphs.
// This also catches an opaque overlay when the underlying DOM still lays out.
function ink(image, rect) {
  if (!rect) return 0;
  const [left, top, right, bottom] = rect.map(Math.round);
  let count = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const offset = 4 * (y * image.width + x);
    const [r, g, b] = image.data.subarray(offset, offset + 3);
    if (r < 165 && g - r >= 12 && g > b) count++;
  }
  return count;
}

const shortChecks = [[740, 'first'], [1550, 'change'], [3100, 'wed'], [4100, 'thu'], [5400, 'pause'],
  [6900, 'resume'], [10700, 'drag'], [11900, 'drag-update'], [13000, 'tail']];
const longChecks = [[740, 'first'], [5000, '05'], [15000, '15'], [25000, '25'], [35000, '35'],
  [45000, '45'], [48500, 'drag'], [50100, 'drag-update'], [51800, 'tail']];
async function runTake({receiver, fields, button}, target, kind) {
  const prefix = target + '-' + kind;
  const remote = target === 'computer';
  const cancelled = kind === 'cancel', late = kind === 'late', tap = kind === 'stop';
  const checks = density ? [[850, 'short'], [1800, 'wrap'], [2750, 'hundred'], [3700, 'punctuation'],
    [4650, 'mixed'], [5600, 'revised'], [6550, 'break'], [7550, 'tail']] :
    kind === 'long' ? longChecks : cancelled ? [[4150, 'cancel']] : late ? [[2900, 'late']] : shortChecks;
  const read = async () => {
    const {changes, ...state} = await receiver.fields.read();
    return {...state, changes: changes.length};
  };
  const take = current = {target, kind, checks: [], before: await read()};
  report.cases.push(take);
  const writes = receiver.writes.length, posts = receiver.posts.length, captures = receiver.captureCount;
  const caption = page.getByTestId('voice-transcript-caption');
  const shot = (name, p = page) => p.screenshot({path: join(output, prefix + '-' + name + '.png')});
  const box = await page.getByTestId('gesture-handle').boundingBox();
  const cdp = await context.newCDPSession(page);
  const touch = (type, dx = 0, dy = 0) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{
    x: Math.round(box.x + box.width / 2 + dx), y: Math.round(box.y + box.height / 2 + dy)}]});
  const n = await page.evaluate(pause => {
    window.textRefinementAudit.pause = pause;
    window.beginCheck();
    return window.textRefinementAudit.recordings.length;
  }, !density && (kind === 'short' || tap));
  if (tap) await page.getByTestId('voice-pane').press('Enter');
  else await touch('touchStart');
  const waitAudio = async at => page.waitForFunction(({n, at}) => window.textRefinementAudit.recordings[n]?.bytes >= at * 32,
    {n, at}, {timeout: 16000});
  for (const [at, key] of checks) {
    const label = tap ? key.replace('drag', 'narrow') : key;
    await waitAudio(at);
    if (!tap && (label === 'drag' || cancelled)) {
      await touch('touchMove', cancelled ? 0 : 52, cancelled ? -105 : 0);
      await page.getByTestId('gesture-candidate').getByLabel(cancelled ? /松手取消/ : /H3/).waitFor();
    }
    if (!tap && label === 'tail') {
      await touch('touchMove');
      await page.getByTestId('gesture-candidate').getByLabel(/普通文字/).waitFor();
    }
    const snapshot = await page.evaluate(n => {
      const r = window.textRefinementAudit.recordings[n];
      const expected = r.replies.at(-1)?.text ?? '';
      return {...window.measure(expected), frames: r.frames, samples: r.bytes / 2,
        changed: window.take.draftChanges.length, stopped: r.stopped, model: window.textRefinementAudit.model.length};
    }, n);
    assert.equal(snapshot.stopped, false);
    assert.equal(snapshot.changed + snapshot.model, 0);
    assert.equal(receiver.posts.length, posts);
    assert.deepEqual(await read(), take.before);
    const png = PNG.sync.read(await shot(label));
    snapshot.topInk = snapshot.first.map(r => ink(png, r));
    snapshot.tailInk = snapshot.inBounds ? snapshot.tail.map(r => ink(png, r)) : [];
    const visible = snapshot.inBounds && snapshot.topInk.every(count => count > 5) && snapshot.tailInk.every(count => count > 5);
    const result = late ? 'no-interim' : visible ? 'visible' : snapshot.received ? 'clipped' : 'stale';
    take.checks.push({label, result, ...snapshot});
    console.log(prefix, label, snapshot.ms, snapshot.samples, result, snapshot.text.slice(-6));
    if (label === 'wed') assert.ok(snapshot.text.endsWith('周三开会'));
    if (label === 'thu') assert.ok(snapshot.text.endsWith('周四开会') && !snapshot.text.includes('周三'));
    if (late) assert.ok(!snapshot.text.includes('今天'));
  }
  assert.equal(receiver.captureCount, captures + Number(remote));
  await page.evaluate(() => { window.take.stopMs = Math.round(performance.now() - window.take.at); });
  if (tap) await button('停止').click(); else await touch('touchEnd');
  await cdp.detach();
  if (cancelled) await caption.filter({hasText: '已取消本段'}).waitFor();
  else if (remote) await caption.filter({hasText: '已写入电脑输入框'}).waitFor();
  else await page.waitForFunction(() => window.take.draftChanges.length);
  take.resultMs = await page.evaluate(() => Math.round(performance.now() - window.take.at));
  await delay(320);
  await shot('result');
  if (!remote && !cancelled && !baseline) take.savedCaption = await page.evaluate(text => window.measure(text), take.final);
  assert.equal(await page.getByRole('dialog').count(), 0);
  take.after = await read();
  take.client = await page.evaluate(n => {
    window.endCheck();
    const a = window.textRefinementAudit, r = a.recordings[n];
    const {at, ...data} = window.take;
    return {...data, frames: r.frames, samples: r.bytes / 2, ends: r.ends,
      model: a.model.length, errors: a.errors.length, mic: a.microphone, recordings: a.recordings.length,
      final: r.replies.find(m => m.is_final)?.text, afterStop: r.replies.find(m => m.is_final)?.afterStop};
  }, n);
  await save();
  const {peer, client} = take;
  if (kind === 'long') assert.ok(client.stopMs >= 50000 && client.stopMs <= 55000);
  if (!density && (kind === 'short' || tap)) assert.ok(client.stopMs >= 12000 && client.stopMs <= 15000);
  assert.equal(client.model + client.errors, 0);
  assert.equal(client.mic, n + 1);
  assert.equal(client.recordings, n + 1);
  assert.equal(client.ends, Number(!cancelled));
  assert.equal(peer.ends, client.ends);
  assert.equal(peer.samples, client.samples);
  assert.equal(peer.frames, client.frames);
  assert.equal(client.updates.length, peer.sent.filter(m => !m.final).length);
  assert.deepEqual(errors, []);
  if (late) assert.equal(client.updates.length, 0);
  else assert.ok(client.updates[0].layoutMs - client.syntheticStartMs <= 1500);
  if (!density && (kind === 'short' || tap)) assert.ok(peer.pause && peer.resumed);
  if (!cancelled) {
    assert.equal(client.afterStop, true);
    assert.equal(client.final, take.final);
    assert.ok(client.finalMs > client.stopMs && take.resultMs - client.stopMs < 3000);
    assert.ok(take.checks.at(-1).samples / client.samples > 0.95);
  }
  const applied = remote && !cancelled;
  assert.equal(receiver.posts.length, posts + Number(applied));
  assert.equal(receiver.writes.length, writes + Number(applied));
  assert.deepEqual(take.after.control, take.before.control);
  assert.deepEqual(take.after.alternate, take.before.alternate);
  if (applied) {
    assert.ok(take.writeRequestMs >= client.finalMs);
    const {wire, receipt} = receiver.writes.at(-1);
    const {text, start, end} = take.before.original;
    assert.deepEqual([wire.payload, wire.invocationId, wire.deliveryId, receipt.state, receipt.applyStatus],
      [take.final, receiver.captureLog.at(-1).id, receipt.deliveryId, 'APPLIED', 'PROVED']);
    assert.equal(take.after.original.text, text.slice(0, start) + take.final + text.slice(end));
    assert.equal(take.after.changes, take.before.changes + 1);
    take.proof = {delivery: sha256(wire.deliveryId).slice(0, 12), receipt: sha256(receipt.receiptId).slice(0, 12),
      state: receipt.state, applyStatus: receipt.applyStatus};
    await shot('fields', fields);
  } else assert.deepEqual(take.after, take.before);
  if (!remote && !cancelled) {
    const previous = client.draft === '文稿为空' ? '' : client.draft + ' ';
    assert.equal(client.draftChanges.length, 1);
    assert.equal(client.draftChanges[0].text, previous + take.final);
    assert.ok(client.draftChanges[0].ms >= client.finalMs);
  } else assert.equal(client.draftChanges.length, 0);
  await save();
}

async function run() {
  const app = await setup();
  await page.evaluate(monitor);
  if (density) {
    await runTake(app, 'draft', 'stop');
    const [take] = report.cases;
    for (const [i, check] of take.checks.entries()) {
      assert.equal(check.text, snapshots[i][1].replace(/\n+/g, ' '));
      assert.equal(check.result, 'visible', check.label);
      assert.equal(check.rows.length, check.text.length < 10 ? 1 : 2, check.label);
      assert.ok(check.text.endsWith(check.visibleRange));
      assert.ok(check.visibleRange.length >= Math.min(27, check.text.length), check.label);
    }
    assert.ok(take.savedCaption.inBounds && take.savedCaption.visibleRange.length >= 36);
    assert.equal(take.final, hundred + '。');
    await page.reload();
    await page.getByTestId('draft-content').getByText(take.final, {exact: true}).waitFor();
    report.reopenedDraft = await page.getByTestId('draft-content').textContent();
    assert.equal(report.reopenedDraft, take.final);
    await page.screenshot({path: join(output, 'reopened.png')});
    report.completed = true;
    return save();
  }
  await runTake(app, 'draft', 'short');
  await runTake(app, 'draft', 'late');
  await runTake(app, 'draft', 'cancel');
  await runTake(app, 'draft', 'stop');
  await runTake(app, 'draft', 'long');
  await app.button('展开右侧设备').click();
  await app.button('Focused receiver fixture').click();
  await app.button('收起右侧设备').click();
  await page.getByTestId('draft-pane').waitFor({state: 'hidden'});
  await runTake(app, 'computer', 'cancel');
  await runTake(app, 'computer', 'short');
  await runTake(app, 'computer', 'stop');
  await runTake(app, 'computer', 'long');
  await page.reload();
  await page.getByTestId('voice-transcript-caption').filter({hasText: '按住说话，拖动选格式'}).waitFor();
  const expectedDraft = report.cases.filter(t => t.final).map(t => t.final).join(' ');
  report.reopenedDraft = await page.getByTestId('draft-content').textContent();
  assert.equal(report.reopenedDraft, expectedDraft);
  await page.screenshot({path: join(output, 'reopened.png')});
  assert.deepEqual(await app.receiver.fields.read().then(state => state.original), report.cases.at(-1).after.original);
  assert.equal(app.receiver.writes.length, 3);
  assert.deepEqual(errors, []);
  for (const take of report.cases) {
    if (take.kind === 'late') continue;
    assert.ok(take.client.updates.every(update => update.layoutMs));
    if (baseline && take.kind !== 'cancel') {
      assert.equal(take.checks.at(-1).result, 'clipped');
      assert.equal(take.checks[0].result, 'visible');
    } else {
      assert.ok(take.checks.every(c => c.result === 'visible'));
      assert.ok(take.client.updates.every(update => update.inBounds));
    }
  }
  report.completed = true;
  await save();
}

async function close() {
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
  for (const client of sockets?.clients ?? []) client.terminate();
  sockets?.close();
  server?.closeAllConnections();
  server?.close();
  for (const [video, name] of videos ?? []) await rename(await video.path(), join(output, name));
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await close(); process.exit(1); });
run().catch(async error => {
  process.exitCode = 1;
  console.error(error);
  if (page && !page.isClosed()) {
    console.error(await page.locator('body').innerText().catch(() => 'no page'));
    await page.screenshot({path: join(output, 'failure.png')}).catch(() => {});
    await save();
  }
}).finally(close);
