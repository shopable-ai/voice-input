// Start npm run web on loopback. Run with Playwright on NODE_PATH and
// VOICE_WEB_ORIGIN=http://127.0.0.1:8082 node --test tests/web-focused-delivery.acceptance.cjs
// Select installed Chrome with VOICE_BROWSER_CHANNEL=chrome if the bundled shell lacks microphone support.
const assert = require('node:assert/strict');
const {mkdir, mkdtemp, rm, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {before, after, test} = require('node:test');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');
const {installFocusedReceiver, installBrowserFields, sha256} = require('./fixtures/focused-web-receiver.cjs');
const {writeMicrophoneTone} = require('./fixtures/microphone-tone.cjs');

const origin = new URL(process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8082').origin;
const evidence = process.env.VOICE_FOCUSED_EVIDENCE;
const streamUrl = 'wss://focused-asr.example.test/online';
const legacyUrl = 'https://focused-asr.example.test/recognize';
const legacyBlocked = '此地址只支持录音后转写，请在语音服务中配置 WSS 实时识别地址';
const initialText = '前A旧B\n后';
const controlText = '对照字段 🟣\n';
const transcript = '中文 + English 🚀';
const sending = '正在向电脑发送…';
const written = '电脑已完成写入';
const offlineReason = '无法连接已配对电脑。请确认接收器正在运行且手机与电脑连接同一局域网，再刷新状态。';
const caption = page => page.getByTestId('voice-transcript-caption');
const button = (scope, name) => scope.getByRole('button', {name, exact: true});
async function reopenDeviceRail(page) {
  const rail=page.getByTestId('device-rail');
  await rail.waitFor({state:'hidden'});
  const toggle=button(page.getByTestId('app-toolbar'),'展开右侧设备');
  if(!await toggle.isVisible())await button(page,'更多操作').click();
  await button(page,'展开右侧设备').click();
  await rail.getByRole('button').first().waitFor();
}

const status = (page, text) => caption(page).or(page.getByTestId('cloud-outcome')).and(page.getByText(text, {exact: true})).waitFor();
let browser, microphoneDirectory;

before(async () => {
  microphoneDirectory = await mkdtemp(join(tmpdir(), 'voice-focused-mic-'));
  const wav = join(microphoneDirectory, 'tone.wav');
  writeMicrophoneTone(wav);
  browser = await chromium.launch({channel: process.env.VOICE_BROWSER_CHANNEL, executablePath: process.env.VOICE_BROWSER_EXECUTABLE,
    args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + wav]});
});
after(async () => {
  try { await browser?.close(); }
  finally { if (microphoneDirectory) await rm(microphoneDirectory, {recursive:true, force:true}); }
});

async function until(predicate, description, errors = []) {
  const deadline = performance.now() + 8000;
  while (!predicate()) {
    if (errors.length) throw new AggregateError(errors, description);
    if (performance.now() > deadline) assert.fail('Timed out waiting for ' + description);
    await delay(20);
  }
}

async function recordEvidence(name, page, receiver, timeline, layout) {
  if (!evidence) return;
  await mkdir(evidence, {recursive: true});
  await page.screenshot({path: join(evidence, name + '.png')});
  const redact = id => sha256(id).slice(0, 12);
  const receiptSummary = ({deliveryId, receiptId, state, applyStatus, revision}) => ({
    delivery: redact(deliveryId), receipt: redact(receiptId), state, applyStatus, revision,
  });
  const snapshot = {
    viewport: page.viewportSize(), target: receiver.target, control: receiver.control,
    timeline, captures: receiver.captureCount,
    requests: receiver.posts.map(({deliveryId, kind, payload}) => ({delivery: redact(deliveryId), kind, payload})),
    queries: receiver.queries.map(redact), writes: receiver.writes.map(({receipt}) => receiptSummary(receipt)),
    rejections: receiver.rejections.map(receipt => ({...receiptSummary(receipt), reason:receipt.reason})),
    undoWrites: receiver.undoWrites.map(({receipt, body}) => ({...receiptSummary(receipt), operation: redact(body.operationId)})),
    ui: await audit(page), layout,
  };
  await writeFile(join(evidence, name + '.json'), JSON.stringify(snapshot, null, 2) + '\n');
}

async function withApp(t, run, prepare, {locale = 'zh-CN', viewport = {width: 390, height: 844}, grantMic = true, recording} = {}) {
  if(process.env.CLOUD_RECORD_STREAM==='1'&&t.name.startsWith('normal touch release automatically'))recording='cloud-stream';
  const recordVideo = evidence && recording ? {dir:evidence, size:viewport} : undefined;
  const context = await browser.newContext({locale, viewport,
    hasTouch: true, serviceWorkers: 'block', recordVideo});
  const errors = [];
  const timeline = [];
  const network = {audioPosts: [], unexpectedSockets: []};
  let page;
  try {
    if (grantMic) await context.grantPermissions(['microphone'], {origin});
    context.on('request', request => {
      if (request.method() === 'POST' && (request.url() === legacyUrl ||
          /^(audio\/|multipart\/form-data)/i.test(request.headers()['content-type'] ?? ''))) {
        network.audioPosts.push(new URL(request.url()).pathname);
        errors.push(Error('Unexpected audio POST: ' + network.audioPosts.at(-1)));
      }
    });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.route(origin + '/voice-input/receiver/*', route => {
      errors.push(Error('Unexpected receiver bridge call: ' + new URL(route.request().url()).pathname));
      return route.abort();
    });
    await context.routeWebSocket(url => url.origin !== origin.replace(/^http/, 'ws'), socket => {
      network.unexpectedSockets.push(new URL(socket.url()).pathname);
      errors.push(Error('Unexpected WebSocket: ' + socket.url()));
      socket.close();
    });
    for (const [directory, field] of [['asr', 'services'], ['receiver', 'candidates']]) {
      await context.route(origin + '/voice-input/' + directory + '-discovery.json', route =>
        route.fulfill({json: {version: 1, [field]: []}}));
    }
    await context.addInitScript(() => {
      const audit = window.focusedDeliveryAudit = {inputs: [], captions: [], microphones: 0, pcm: [], sounds: [], haptics: []};
      const microphone = navigator.mediaDevices.getUserMedia;
      navigator.mediaDevices.getUserMedia = function (...args) {
        audit.microphones++;
        return microphone.apply(this, args);
      };
      // Observe the production worklet without supplying frames or changing its stop behavior.
      if (window.AudioWorkletNode) window.AudioWorkletNode = class extends AudioWorkletNode {
        constructor(context, name, options) {
          super(context, name, options);
          if (name !== 'voice-input-pcm') return;
          const capture = {chunks: [], stopped: false};
          audit.pcm.push(capture);
          this.port.addEventListener('message', ({data}) => {
            if (data instanceof ArrayBuffer) capture.chunks.push(data.byteLength);
            if (data === 'stopped') capture.stopped = true;
          });
        }
      };
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const url = new URL(this.src, document.baseURI);
        const asset = url.searchParams.get('unstable_path') ?? url.pathname;
        const name = asset.match(/((?:gesture|voice)-[a-z0-9-]+)(?:[.][a-z0-9]+)*[.](?:wav|mp3)$/)?.[1];
        if (name) audit.sounds.push(name);
        return play.call(this);
      };
      Object.defineProperty(navigator, 'vibrate', {configurable: true, value(pattern) {
        audit.haptics.push(pattern);
        return true;
      }});
      for (const type of ['pointerdown', 'pointerup', 'keydown']) {
        document.addEventListener(type, event => {
          const element = event.target.closest('[data-testid], [role="button"]');
          const id = element?.getAttribute('data-testid');
          const label = element?.getAttribute('aria-label') ?? element?.textContent;
          audit.inputs.push({type, control: id ?? label, trusted: event.isTrusted, pointer: event.pointerType});
        }, true);
      }
      new MutationObserver(() => {
        const text = document.querySelector('[data-testid="voice-transcript-caption"]')?.textContent;
        if (text && text !== audit.captions.at(-1)) audit.captions.push(text);
      }).observe(document, {subtree: true, childList: true, characterData: true});
    });
    const receiver = await installFocusedReceiver(context, origin, timeline, errors);
    page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error));
    await prepare?.(context, page, receiver, errors);
    await page.goto(origin, {timeout: 90000});
    await run({context, page, receiver, timeline, errors, network});
    assert.deepEqual(errors, []);
  } catch (error) {
    const browserAudit = await (page && audit(page).catch(() => undefined));
    t.diagnostic(JSON.stringify({timeline, network, errors: errors.map(error => error.message), browserAudit}));
    throw error;
  } finally {
    await context.close();
    if (recordVideo && page?.video()) {
      await page.video().saveAs(join(evidence, recording + '.webm'));
      await page.video().delete();
    }
  }
}

async function configureAsr(page, endpoint = streamUrl, {authorize = true} = {}) {
  await button(page.getByTestId('app-toolbar'), '打开设置').click();
  const settings = page.getByRole('dialog', {name: '设置', exact: true});
  await settings.waitFor();
  const change = button(settings, '更改地址');
  await change.click();
  await settings.getByRole('textbox', {name: '识别服务地址', exact: true}).fill(endpoint);
  await button(settings, '应用地址').click();
  if (authorize) {
    const authorized = settings.getByRole('switch', {name: '授权此识别服务', exact: true});
    if (!await authorized.isChecked()) await authorized.click();
    await authorized.and(settings.locator('[aria-checked="true"]')).waitFor();
  }
  await button(settings, '关闭').click();
  await settings.waitFor({state: 'hidden'});
}

// Model an upgrade using the previous settings row format and the build's own
// grant revision. Only this fixture's settings write is changed.
async function seedLegacyGrant(page) {
  await page.evaluate(({streamUrl, legacyUrl}) => {
    let grant;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      const data = message?.data;
      if (message?.type === 'run') {
        for (const [key, value] of Object.entries(data.bindParams ?? {})) {
          if (typeof value !== 'string' || !value.startsWith('{') || !value.includes('"asrGrant"')) continue;
          const settings = JSON.parse(value);
          if (settings.endpoint === streamUrl && settings.authorized) grant = JSON.parse(settings.asrGrant);
          if (settings.endpoint === legacyUrl && grant?.[0] === streamUrl && grant[1] === 'manual') {
            settings.authorized = true;
            settings.asrGrant = JSON.stringify([legacyUrl, ...grant.slice(1)]);
            data.bindParams[key] = JSON.stringify(settings);
            Worker.prototype.postMessage = post;
            window.legacyAsrGrantSeeded = true;
          }
        }
      }
      return post.call(this, message, ...args);
    };
  }, {streamUrl, legacyUrl});
  await configureAsr(page);
  await configureAsr(page, legacyUrl, {authorize: false});
  assert.equal(await page.evaluate(() => window.legacyAsrGrantSeeded), true);
}

async function streamAsr(context, timeline, errors, maxAttempts = 1) {
  const attempts = [];
  const first = {frames: 0, bytes: 0, chunks: [], stopped: false, id: null};
  await context.routeWebSocket(streamUrl, socket => {
    try {
      assert.ok(attempts.length < maxAttempts, 'unexpected recognition connection');
    } catch (error) {
      errors.push(error);
      socket.close();
      return;
    }
    const stream = attempts.length === 0 ? first : {frames: 0, bytes: 0, chunks: [], stopped: false, id: null};
    attempts.push(stream);
    socket.onMessage(message => {
      try {
        if (typeof message !== 'string') {
          assert.ok(stream.id && !stream.stopped, 'PCM must arrive between init and stop');
          assert.ok(message.byteLength > 0 && message.byteLength <= 1920 && message.byteLength % 2 === 0);
          assert.notEqual(message.toString('ascii', 0, 4), 'RIFF', 'expected raw PCM');
          assert.equal(stream.chunks.at(-1) ?? 1920, 1920, 'only the last PCM frame may be short');
          stream.chunks.push(message.byteLength);
          stream.frames++;
          stream.bytes += message.byteLength;
          stream.nonSilent ||= message.some(byte => byte !== 0);
          if (stream.frames === 1) timeline.push('first-pcm');
          return;
        }
        const control = JSON.parse(message);
        if (control.is_speaking === true) {
          assert.equal(stream.id, null);
          assert.equal(typeof control.wav_name, 'string');
          assert.ok(control.wav_name && !attempts.some(other => other !== stream && other.id === control.wav_name),
            'each recognition attempt gets one unique ID');
          assert.deepEqual(control, {mode: 'online', wav_name: control.wav_name, is_speaking: true,
            wav_format: 'pcm', audio_fs: 16000, chunk_size: [5, 10, 5], chunk_interval: 10, text_mode: 'snapshot'});
          stream.id = control.wav_name;
        } else {
          assert.deepEqual(control, {is_speaking: false});
          assert.ok(stream.id && !stream.stopped && stream.bytes > 640);
          stream.stoppedAt = performance.now();
          stream.stopped = true;
          timeline.push('asr-stop');
        }
      } catch (error) {
        errors.push(error);
        socket.close({code: 1011});
      }
    });
    Object.assign(stream, {
      reply(text, final = false, snapshot = false) {
        assert.ok(stream.id, 'reply to an initialized attempt');
        timeline.push(final ? (stream.stopped ? 'asr-final' : 'asr-early-final') : 'asr-partial');
        const result = JSON.stringify({mode: 'online', wav_name: stream.id, text, is_final: final,
          ...(snapshot ? {text_mode:'snapshot', ...(final ? {through_samples:stream.bytes / 2} : {})} : {})});
        socket.send(result);
        if (final) socket.send(result); // A duplicate terminal message must not create another delivery.
      },
      finish(text = transcript) {
        assert.equal(stream.stopped, true);
        stream.reply(text, true, true);
      },
      disconnect() {
        timeline.push('asr-disconnected');
        socket.close({code: 1011});
      },
    });
  });
  Object.defineProperty(first, 'attempts', {value: attempts});
  return first;
}

async function liveCaption(page, stream, errors, {text = '实时草稿', revised} = {}) {
  await until(() => stream.frames >= 2 && stream.nonSilent, 'non-silent production PCM during recording', errors);
  assert.equal(stream.stopped, false);
  // The delivery fixture runs production browser capture. It must never use the
  // UI-only controlled voice hook from the visual gesture tests.
  assert.equal(await page.evaluate(()=>typeof window.__voiceInputUiTest),'undefined');
  await page.getByTestId('cloud-clock').waitFor();
  assert.equal(await page.getByTestId('cloud-mic').count(),0);
  const firstBytes = stream.bytes;
  stream.reply(text, false, true);
  await status(page, text);
  const partials = [{text, afterPcmBytes: firstBytes}];
  if (revised) {
    // Give the second provider revision at least another second of captured speech.
    await until(() => stream.bytes >= firstBytes + 32000, 'more PCM in the same attempt after the first caption', errors);
    assert.equal(stream.stopped, false);
    partials.push({text: revised, afterPcmBytes: stream.bytes});
    stream.reply(revised, false, true);
    await status(page, revised);
  }
  assert.equal(stream.stopped, false, 'partial must be visible before the end marker');
  return {attempt: sha256(stream.id).slice(0, 12), partials, beforeStopBytes: stream.bytes};
}

async function finishStream(page, stream, errors, pcmIndex) {
  await until(() => stream.stopped, 'end marker on the original audio socket', errors);
  await page.getByTestId('cloud-clock').waitFor({state:'detached'});
  const capture = (await audit(page)).pcm[pcmIndex];
  assert.equal(capture?.stopped, true, 'production worklet acknowledged its stop');
  assert.deepEqual(stream.chunks, capture.chunks, 'all captured PCM, including any tail, must precede the end marker');
  return {receivedBytes: stream.bytes, tailBytes: stream.bytes % 1920, end: true};
}

async function touchHold(context, page, pane = page.getByTestId('voice-pane')) {
  await pane.waitFor();
  const box = await pane.boundingBox();
  assert.ok(box);
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
  return {
    move: (dy, dx = 0) => cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: x + dx, y: y + dy}]}),
    second: () => cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y, id:1}]}),
    end: () => cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}),
    cancel: () => cdp.send('Input.dispatchTouchEvent', {type: 'touchCancel', touchPoints: []}),
  };
}

async function audit(page) {
  return page.evaluate(() => window.focusedDeliveryAudit);
}

async function resetAudit(page) {
  await page.evaluate(() => { window.focusedDeliveryAudit.inputs.length = 0; window.focusedDeliveryAudit.captions.length = 0; });
}

function checkApplied(receiver, payload, expectedText) {
  const {wire, receipt} = receiver.writes.at(-1);
  assert.equal(wire.payload, payload);
  assert.equal(receiver.target.text, expectedText);
  assert.equal(receiver.control.text, controlText);
  assert.equal(receipt.deliveryId, wire.deliveryId);
  assert.equal(receipt.state, 'APPLIED');
  assert.equal(receipt.applyStatus, 'PROVED');
  assert.equal(receipt.appliedAnchor.documentId, wire.invocationId);
  const {rangeStart, rangeEnd, rangeHash} = receipt.appliedAnchor;
  const proof = Buffer.from(receiver.target.text).subarray(rangeStart, rangeEnd);
  assert.equal(proof.toString(), payload);
  assert.equal(sha256(proof), rangeHash);
}

async function checkUnassistedSuccess(page, finishingControl, pointer) {
  const {inputs, captions} = await audit(page);
  assert.deepEqual(inputs, ['pointerdown', 'pointerup'].map(type => ({type, control: finishingControl, trusted: true, pointer})));
  assert.equal(captions.filter(text => text === written).length, 1);
  assert.ok(captions.indexOf(sending) < captions.indexOf(written) && captions.includes(sending), captions.join(' → '));
  assert.equal(await page.getByTestId('receiver-preview-body').count(), 0);
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await page.getByTestId('sheet-backdrop').count(), 0);
}

test('中文直写设置、原字段连续输入和切焦拒写', async t => {
  const fieldsPage = await browser.newPage({viewport:{width:500,height:460}, locale:'zh-CN'});
  t.after(() => fieldsPage.close());
  const report = {steps:[]};
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const shot = async (name, source = page) => {
      if (evidence) await source.screenshot({path:join(evidence, name+'.png')});
    };
    const fixture = await streamAsr(context, timeline, errors, 3);
    await page.addStyleTag({content:'[data-testid="active-asr-address"],textarea[aria-label="识别服务地址"] {color:transparent!important;background:#546b64!important}'});
    await configureAsr(page);
    await button(page,'打开设置').click();
    await button(page.getByTestId('settings-navigation'), '电脑连接').click();
    const selected = page.getByTestId('destination-computer');
    assert.equal(await selected.getAttribute('aria-checked'), 'true');
    const destinationLabel = await selected.getAttribute('aria-label');
    assert.match(destinationLabel, /松手或点「停止」后，终稿自动发送到这台电脑。$/);
    assert.doesNotMatch(destinationLabel, /核对|面板|光标|写入位置|电脑文稿/);
    assert.match(await page.getByTestId('input-checks').innerText(), /WSS.*实时/);
    await shot('focused');
    await button(page, '关闭').click();
    assert.equal(receiver.captureCount, 0);
    assert.equal((await audit(page)).microphones, 0);
    await page.evaluate(() => {
      window.unexpectedDialogs = 0;
      new MutationObserver(records => {
        const selector = '[role="dialog"],[data-testid="sheet-backdrop"],[data-testid="receiver-delivery-preview"]';
        for (const record of records) for (const el of record.addedNodes) {
          if (el.nodeType === 1 && (el.matches(selector) || el.querySelector(selector))) window.unexpectedDialogs++;
        }
      }).observe(document,{subtree:true,childList:true});
    });
    report.before = await receiver.fields.read();
    const lines = ['明天见。','改到周日。','切焦后保留。'];
    const failure = 'Mac 的原输入框、内容或选区已变化。原文已保留。';
    for (const [index,line] of lines.entries()) {
      const before = await receiver.fields.read();
      const hold = index !== 1 && await touchHold(context,page,page.getByTestId('gesture-handle'));
      if (!hold) await page.getByTestId('voice-transcript').tap();
      await until(() => fixture.attempts.length === index+1, 'original streaming attempt', errors);
      const stream = fixture.attempts[index];
      const live = await liveCaption(page, stream, errors);
      assert.equal(receiver.captureCount, index+1);
      assert.equal((await audit(page)).microphones, index+1);
      assert.equal(receiver.posts.length,index);
      assert.deepEqual(await receiver.fields.read(), before);
      await shot(['release-live','stop-live','refused-live'][index]);
      if (index === 2) await fieldsPage.locator('#alternate').focus();
      timeline.push(hold ? 'touch-release' : 'tap-stop');
      if (hold) await hold.end(); else await button(page,'停止').tap();
      const ended = await finishStream(page, stream, errors, index);
      assert.equal(receiver.posts.length,index);
      stream.finish(line);
      await status(page,index === 2 ? failure : written);
      await shot(['release','stop','refused'][index]);
      assert.equal(await page.getByRole('dialog').count(), 0);
      assert.equal(receiver.posts.length,index+1);
      const after = await receiver.fields.read();
      const proof = receiver.receiptEvents.at(-1).receipt;
      assert.equal(proof.deliveryId, receiver.posts[index].deliveryId);
      assert.equal(proof.invocationId, receiver.captureLog[index].id);
      assert.equal(receiver.posts[index].payload,line);
      if (index < 2) {
        const expected = '甲'+lines.slice(0,index+1).join('')+'乙';
        checkApplied(receiver,line,expected);
        assert.deepEqual(after.original,{text:expected,start:expected.length-1,end:expected.length-1,readOnly:false});
        assert.equal(after.changes.length,index+1);
        assert.equal(after.changes.at(-1).deliveryId, proof.deliveryId);
        assert.deepEqual(after.alternate,before.alternate);
      } else {
        assert.deepEqual(after.original,before.original);
        assert.deepEqual(after.changes,before.changes);
        assert.deepEqual([proof.state,proof.applyStatus,proof.reason],['NOT_APPLIED','REJECTED','FOCUS_CHANGED']);
        await page.getByTestId('draft-content').getByText(lines.join(' '), {exact:true}).waitFor();
      }
      assert.deepEqual(after.control, before.control);
      assert.equal(after.alternate.text, before.alternate.text);
      report.steps.push({line,before,after,receipt:proof,asr:{...live,...ended}});
      await page.waitForFunction(n => window.focusedDeliveryAudit.sounds.filter(s => ['voice-computer','voice-failure'].includes(s)).length >= n,index+1);
    }
    report.feedback = (await audit(page)).sounds.filter(s => ['voice-computer','voice-success','voice-pending','voice-failure'].includes(s));
    assert.deepEqual(report.feedback, ['voice-computer','voice-computer','voice-failure']);
    report.dialogs = await page.evaluate(() => window.unexpectedDialogs);
    assert.equal(report.dialogs,0);
    report.submits = await fieldsPage.evaluate(() => window.submits);
    assert.equal(report.submits,0);
    assert.equal(receiver.writes.length,2);
    assert.equal(receiver.queries.length,0);
    assert.equal(fixture.attempts.length, lines.length);
    assert.equal(new Set(report.steps.map(s => s.receipt.receiptId)).size,3);
    report.timeline = timeline;
    await shot('fields', fieldsPage);
    if (evidence) await writeFile(join(evidence,'focused.json'),JSON.stringify(report,null,2)+'\n');
  }, async (context,page,receiver) => {
    receiver.binding.deviceName = '隔离电脑';
    receiver.binding.address = '（测试地址已隐藏）';
    Object.assign(receiver.target,{text:'甲乙',start:1,end:1});
    await installBrowserFields(fieldsPage, receiver);
    await fieldsPage.evaluate(() => {
      window.submits = 0;
      document.addEventListener('submit', e => {e.preventDefault();window.submits++;});
      document.addEventListener('keydown', e => {if (e.key === 'Enter') window.submits++;});
    });
    page.on('response',async response => {
      if (new URL(response.url()).pathname === '/index.ts.bundle') report.bundle = sha256(await response.body());
    });
  }, {recording:'focused'});
});

test('normal touch release automatically delivers one proved streaming final and sends no partial', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page, streamUrl);
    await resetAudit(page);
    const hold = await touchHold(context, page, page.getByTestId('gesture-handle'));
    const live = await liveCaption(page, stream, errors, {text: '中文草稿', revised: '中文 + English'});
    assert.equal(receiver.captureCount, 1);
    assert.equal((await audit(page)).microphones, 1);
    assert.equal(await page.getByTestId('hands-free').count(), 0);
    assert.equal(await button(page, '停止').count(), 0);
    assert.equal(receiver.posts.length, 0);
    assert.equal(receiver.target.text, initialText);
    assert.equal(await page.getByTestId('cloud-recording-mic').count(),1);
    await recordEvidence('web-stream-partial', page, receiver, timeline, {asr: live});

    timeline.push('touch-release');
    await hold.end();
    const ended = await finishStream(page, stream, errors, 0);
    assert.equal(receiver.posts.length, 0);
    const write = Promise.withResolvers();
    receiver.beforeWrite = () => write.promise;
    try {
      stream.finish();
      await status(page, sending);
      await until(() => receiver.posts.length === 1, 'automatic segment POST', errors);
      assert.equal(receiver.target.text, initialText);
      assert.ok(!(await audit(page)).captions.includes(written));
      await recordEvidence('web-stream-waiting', page, receiver, timeline);
    } finally {
      write.resolve();
    }
    await status(page, written);
    checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
    await checkUnassistedSuccess(page, 'voice-pane', 'touch');
    assert.equal(receiver.captureCount, 1);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    assert.deepEqual(receiver.queries, []);
    assert.deepEqual(timeline, ['focus-captured', 'first-pcm', 'asr-partial', 'asr-partial',
      'touch-release', 'asr-stop', 'asr-final', 'segment-post', 'receiver-write']);
    await recordEvidence('web-stream-proved', page, receiver, timeline, {asr: {...live, ...ended}});
  });
});

test('touch cancellation after a live caption sends no segment', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page, streamUrl);
    const hold = await touchHold(context, page, page.getByTestId('gesture-handle'));
    await until(() => stream.frames >= 2, 'live PCM before cancel', errors);
    stream.reply('临时字幕');
    await status(page, '临时字幕');
    await hold.cancel();
    await status(page, '录音已中断');
    assert.equal(stream.stopped, false);
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(receiver.writes, []);
    assert.equal(receiver.target.text, initialText);
    assert.equal(receiver.control.text, controlText);
  });
});

for (const stop of ['hold-release', 'tap-stop']) {
  test('C11.4 XFYUN ' + stop + ' waits for the late corrected full final', async t => {
    await withApp(t, async ({context, page, receiver, timeline, errors}) => {
      const stream = await streamAsr(context, timeline, errors);
      await configureAsr(page, streamUrl);
      const proof = 'xfyun-web-' + stop;
      const baseline = {...receiver.target};
      await page.evaluate(() => {
        const selector = '[role="dialog"],[data-testid="sheet-backdrop"],[data-testid="receiver-delivery-preview"]';
        const inspect = records => {
          for (const record of records) for (const node of record.addedNodes) {
            if (node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))) window.xfyunOverlayMounts++;
          }
        };
        window.xfyunOverlayMounts = document.querySelectorAll(selector).length;
        new MutationObserver(inspect).observe(document, {subtree: true, childList: true});
      });
      const checkpoints = [];
      const checkProvisional = async phase => {
        const success = (await audit(page)).captions.filter(text => text === written).length;
        const checkpoint = {phase, posts: receiver.posts.length, writes: receiver.writes.length, success};
        assert.deepEqual(checkpoint, {phase, posts: 0, writes: 0, success: 0});
        assert.deepEqual(receiver.target, baseline);
        assert.equal(receiver.control.text, controlText);
        checkpoints.push(checkpoint);
      };

      const tap = stop === 'tap-stop';
      await resetAudit(page);
      const hold = tap ? null : await touchHold(context, page, page.getByTestId('gesture-handle'));
      if (tap) await page.getByTestId('voice-transcript').tap();
      const live = await liveCaption(page, stream, errors, {text: '迅飞', revised: '讯飞'});
      assert.equal(receiver.captureCount, 1);
      assert.equal((await audit(page)).microphones, 1);
      await checkProvisional('recording');
      await recordEvidence(proof + '-preview', page, receiver, timeline, {asr: live, checkpoints});

      if (tap) {
        await resetAudit(page);
        timeline.push('tap-stop');
        await button(page, '停止').tap();
      } else {
        timeline.push('touch-release');
        await hold.end();
      }
      const ended = await finishStream(page, stream, errors, 0);
      const elapsed = () => performance.now() - stream.stoppedAt;
      // Cross the legacy 600 ms window with no provider result after the end marker.
      await delay(700);
      await checkProvisional('before-late-revision');
      const revision = '讯飞实时测验';
      const revisionAfterEndMs = elapsed();
      assert.ok(revisionAfterEndMs > 600);
      stream.reply(revision, false, true);
      await delay(150);
      await checkProvisional('after-late-revision');
      const asr = {...live, ...ended, revision, revisionAfterEndMs};
      await recordEvidence(proof + '-awaiting-final', page, receiver, timeline, {asr, checkpoints});

      const final = '讯飞实时测试。';
      const finalAfterEndMs = elapsed();
      assert.ok(finalAfterEndMs > revisionAfterEndMs && finalAfterEndMs > 600);
      stream.finish(final);
      await status(page, written);
      checkApplied(receiver, final, initialText.replace('旧', final));
      await checkUnassistedSuccess(page, tap ? 'hands-free' : 'voice-pane', 'touch');
      assert.equal(receiver.writes.length, 1);
      assert.deepEqual(receiver.posts.map(({kind, payload}) => ({kind, payload})), [{kind:'segment', payload:final}]);
      assert.deepEqual(receiver.queries, []);
      assert.equal(stream.attempts.length, 1);
      const overlayMounts = await page.evaluate(() => window.xfyunOverlayMounts);
      assert.equal(overlayMounts, 0, 'no automatic delivery window or backdrop even transiently');
      assert.deepEqual(timeline, ['focus-captured', 'first-pcm', 'asr-partial', 'asr-partial',
        tap ? 'tap-stop' : 'touch-release', 'asr-stop', 'asr-partial', 'asr-final', 'segment-post', 'receiver-write']);
      await recordEvidence(proof + '-proved', page, receiver, timeline,
        {asr: {...asr, final, finalAfterEndMs}, checkpoints, overlayMounts});
    });
  });
}

test('G08 and G09 reject a punctuation-only final then deliver the next short utterance once', async t => {
  await withApp(t, async app => {
    const {context, page, receiver, timeline, errors, network} = app;
    const fixture = await streamAsr(context, timeline, errors, 2);
    await configureAsr(page);
    const hold = await touchHold(context, page, page.getByTestId('gesture-handle'));
    const live = await liveCaption(page, fixture, errors);
    await hold.end();
    const ended = await finishStream(page, fixture, errors, 0);
    fixture.finish('。'); // Exact terminal from the retained background-only recheck.
    await status(page, '未识别到内容，可重说');
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(receiver.writes, []);
    assert.equal(receiver.target.text, initialText);
    assert.equal(receiver.control.text, controlText);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await recordEvidence('g08-focused-punctuation', page, receiver, timeline, {asr: {...live, ...ended, final:'。'}});

    // The previous failure caption is a status surface. Start with the voice pane's keyboard action.
    const next = await stopStreaming(app, {fixture, expectedCaptures:2, revised:'嗯'});
    next.stream.finish('嗯。');
    await status(page, written);
    checkApplied(receiver, '嗯。', '前A嗯。B\n后');
    await checkUnassistedSuccess(page, 'hands-free', 'mouse');
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    assert.deepEqual(network, {audioPosts:[], unexpectedSockets:[]});
    await recordEvidence('g09-focused-short-next', page, receiver, timeline, {asr: {...next.evidence, final:'嗯。'}});
  });
});

test('G09 local draft survives a punctuation-only streaming final and reload', async t => {
  await withApp(t, async app => {
    const {context, page, receiver, timeline, errors, network} = app;
    const fixture = await streamAsr(context, timeline, errors, 2);
    await configureAsr(page);
    const rail = page.getByTestId('device-rail');
    await button(page, '展开右侧设备').click();
    await button(rail, '本地文稿').click();
    const draft = page.getByTestId('draft-content');
    const valid = '第七项是23，林晓没有去。';
    const first = await stopStreaming(app, {fixture, expectedCaptures:0});
    first.stream.finish(valid);
    await draft.getByText(valid, {exact:true}).waitFor();
    assert.equal(await draft.textContent(), valid);

    const invalid = await stopStreaming(app, {fixture, expectedCaptures:0});
    invalid.stream.finish('。');
    await status(page, '未识别到内容，可重说');
    const beforeReload = await draft.textContent();
    assert.equal(beforeReload, valid);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await recordEvidence('g09-local-punctuation', page, receiver, timeline, {beforeReload, asr: {...invalid.evidence, final:'。'}});
    await page.reload();
    await draft.getByText(valid, {exact:true}).waitFor();
    const afterReload = await draft.textContent();
    assert.equal(afterReload, beforeReload);
    assert.equal(receiver.captureCount, 0);
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(receiver.writes, []);
    assert.equal(receiver.target.text, initialText);
    assert.equal(receiver.control.text, controlText);
    assert.deepEqual(network, {audioPosts:[], unexpectedSockets:[]});
    await recordEvidence('g09-local-reload', page, receiver, timeline, {beforeReload, afterReload});
  });
});

test('an early streaming final stays provisional until normal release and full recognition', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page, streamUrl);
    await resetAudit(page);
    const hold = await touchHold(context, page);
    await until(() => stream.frames >= 2 && receiver.captureCount === 1, 'live PCM and focus capture', errors);
    stream.reply('中文 + ', true);
    await status(page, '中文 +');
    assert.equal(receiver.posts.length, 0);
    assert.equal(receiver.target.text, initialText);
    await recordEvidence('web-early-final-provisional', page, receiver, timeline);
    timeline.push('touch-release');
    await hold.end();
    await until(() => stream.stopped, 'normal stop before complete final', errors);
    assert.equal(receiver.posts.length, 0);
    stream.reply('English 🚀', true);
    await status(page, written);
    checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    await checkUnassistedSuccess(page, 'voice-pane', 'touch');
    await recordEvidence('web-early-final-proved', page, receiver, timeline);
  });
});

test('cold start holds recording while the saved computer binding is loading', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page, streamUrl);
    const binding = Promise.withResolvers();
    await context.route(origin + '/voice-input/receiver/binding', async route => {
      await binding.promise;
      await route.fallback();
    });
    try {
      await page.reload();
      await status(page, '正在检查电脑连接…');
      const hold = await touchHold(context, page);
      await hold.end();
      assert.equal(stream.id, null);
      assert.equal(receiver.captureCount, 0);
      assert.equal(receiver.posts.length, 0);
      await recordEvidence('web-cold-binding-loading', page, receiver, timeline);
    } finally {
      binding.resolve();
    }
    await page.getByTestId('app-toolbar').getByRole('heading', {name:'Focused receiver fixture', exact:true}).waitFor();
    await status(page, '按住说话，拖动选格式');
    const hold = await touchHold(context, page);
    await until(() => stream.frames >= 2 && receiver.captureCount === 1, 'first recording with original binding', errors);
    await hold.end();
    await until(() => stream.stopped, 'stop after loading binding', errors);
    stream.reply(transcript, true);
    await status(page, written);
    checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    await recordEvidence('web-cold-binding-proved', page, receiver, timeline);
  });
});

async function stopStreaming({context, page, receiver, timeline, errors}, {
  fixture, expectedCaptures = 1, tap = false, revised, captureEvidence = false,
} = {}) {
  if (!fixture) {
    fixture = await streamAsr(context, timeline, errors);
    await configureAsr(page);
  }
  const attemptIndex = fixture.attempts.length;
  const previous = await audit(page);
  const pane = page.getByTestId('voice-pane');
  if (tap) await page.getByTestId('voice-tap').tap();
  else await pane.press('Enter');
  const stop = button(page, '停止');
  await stop.waitFor();
  await until(() => fixture.attempts.length === attemptIndex + 1, 'recording socket while Stop is visible', errors);
  const stream = fixture.attempts[attemptIndex];
  const live = await liveCaption(page, stream, errors, {revised});
  assert.equal((await audit(page)).microphones, previous.microphones + 1);
  assert.equal(await page.getByTestId('voice-computer-action').count(), 0);
  assert.equal(receiver.captureCount, expectedCaptures);
  assert.deepEqual(receiver.posts, []);
  if (captureEvidence) await recordEvidence('web-stream-tap-partial', page, receiver, timeline, {asr: live});
  await resetAudit(page);
  timeline.push(tap ? 'tap-stop' : 'click-stop');
  if (tap) await stop.tap(); else await stop.click();
  const ended = await finishStream(page, stream, errors, previous.pcm.length);
  assert.deepEqual(receiver.posts, []);
  return {stream, evidence: {...live, ...ended}};
}

test('tap Stop automatically delivers one proved streaming final after two visible partials', async t => {
  await withApp(t, async app => {
    const {context, page, receiver, timeline, errors} = app;
    const fixture = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    const more = button(page, '更多操作');
    const extraRecording = page.getByText(/^(点击录音|免长按录音|开始录音)$/);
    assert.equal(await extraRecording.count(), 0);
    await more.press('Enter');
    const menu = moreMenu(page);
    await menu.waitFor();
    assert.equal(await extraRecording.count(), 0);
    await page.keyboard.press('Escape');
    await menu.waitFor({state: 'hidden'});
    assert.ok(await more.evaluate(node => document.activeElement === node), 'menu released its trigger');
    assert.equal((await audit(page)).microphones, 0);
    const {stream, evidence: asr} = await stopStreaming(app, {
      fixture, tap: true, revised: '中文 + English', captureEvidence: true,
    });
    const write = Promise.withResolvers();
    receiver.beforeWrite = () => write.promise;
    try {
      stream.finish();
      await status(page, sending);
      await until(() => receiver.posts.length === 1, 'automatic segment POST', errors);
      assert.equal(receiver.target.text, initialText);
    } finally {
      write.resolve();
    }
    await status(page, written);
    checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
    await checkUnassistedSuccess(page, 'hands-free', 'touch');
    await recordEvidence('web-stream-tap-proved', page, receiver, timeline, {asr});
    assert.equal(receiver.captureCount, 1);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    assert.deepEqual(receiver.queries, []);
    assert.deepEqual(timeline, ['focus-captured', 'first-pcm', 'asr-partial', 'asr-partial',
      'tap-stop', 'asr-stop', 'asr-final', 'segment-post', 'receiver-write']);
  });
});

test('P0 counts a first result after stop as a realtime failure even if the final writes once', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    const hold = await touchHold(context, page, page.getByTestId('gesture-handle'));
    await until(() => stream.bytes >= 32000 && stream.nonSilent, 'one second of PCM without live text', errors);
    assert.equal(stream.stopped, false);
    assert.equal(receiver.posts.length, 0);
    assert.ok(!(await audit(page)).captions.includes(transcript));
    const realtime = {realtimePassed: false, visiblePartials: 0, pcmBeforeStop: stream.bytes};
    await recordEvidence('web-stream-final-only-live-failed', page, receiver, timeline, realtime);

    timeline.push('touch-release');
    await hold.end();
    const ended = await finishStream(page, stream, errors, 0);
    stream.finish();
    await status(page, written);
    checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
    assert.equal(stream.attempts.length, 1);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    assert.deepEqual(timeline, ['focus-captured', 'first-pcm', 'touch-release', 'asr-stop', 'asr-final', 'segment-post', 'receiver-write']);
    await recordEvidence('web-stream-final-only-proved', page, receiver, timeline, {...realtime, ...ended});
  });
});

for (const oldGrant of [false, true]) {
  test('legacy HTTPS blocks recording before capture ' + (oldGrant ? 'with a saved old grant' : 'without authorization'), async t => {
    await withApp(t, async ({context, page, receiver, timeline, network}) => {
      await page.getByTestId('app-toolbar').getByRole('heading', {name:'Focused receiver fixture', exact:true}).waitFor();
      if (oldGrant) await seedLegacyGrant(page);
      else await configureAsr(page, legacyUrl, {authorize: false});
      await page.reload();
      await page.getByTestId('app-toolbar').getByRole('heading', {name:'Focused receiver fixture', exact:true}).waitFor();
      await status(page, legacyBlocked);

      const blocked = '未开始录音 · ' + legacyBlocked;
      const pane = page.getByTestId('voice-pane');
      const hold = await touchHold(context, page, page.getByTestId('gesture-handle'));
      try {
        await status(page, blocked);
        await recordEvidence('web-legacy-https-held-' + (oldGrant ? 'old-grant' : 'no-grant'), page, receiver, timeline, {network});
      } finally {
        await hold.end();
      }
      await pane.press('Enter');
      await status(page, blocked);
      assert.equal(await page.getByTestId('hands-free').count(), 0);
      assert.equal(await page.getByRole('dialog').count(), 0);

      const settings = page.getByRole('dialog', {name: '设置', exact: true});
      await page.getByTestId('cloud-settings').and(button(page, '打开设置')).tap();
      await settings.getByRole('button', {name: '语音服务', exact: true, pressed: true}).waitFor();
      await settings.getByTestId('active-asr-address').and(settings.getByText(legacyUrl, {exact: true})).waitFor();
      await settings.getByText(legacyBlocked, {exact: true}).waitFor();
      const grant = settings.getByRole('switch', {name: '授权此识别服务', exact: true});
      assert.equal(await grant.isChecked(), oldGrant);
      if (oldGrant) await grant.click(); // Migration must still allow revoking an existing grant.
      await grant.and(settings.locator('[aria-checked="false"]')).waitFor();
      assert.equal(await grant.isEnabled(), false, 'legacy address cannot receive a new grant');
      await button(settings, '更改地址').click();
      await settings.getByRole('textbox', {name: '识别服务地址', exact: true}).waitFor();

      const observed = await audit(page);
      assertNoRecoverySideEffects(receiver, observed);
      assert.deepEqual(observed.pcm, []);
      assert.deepEqual(receiver.queries, []);
      assert.deepEqual(network, {audioPosts: [], unexpectedSockets: []});
      assert.deepEqual(timeline, []);
      await recordEvidence('web-legacy-https-repair-' + (oldGrant ? 'old-grant' : 'no-grant'), page, receiver, timeline, {network});
    });
  });
}

test('short pointer input stays momentary and pointerless activation can still stop by keyboard', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    const focus = Promise.withResolvers();
    receiver.beforeCapture = () => focus.promise;
    const pane = page.getByTestId('voice-pane');
    const handsFree = page.getByTestId('hands-free');
    const idle = '按住说话，拖动选格式';
    try {
      await status(page, idle);
      const box = await page.getByTestId('gesture-handle').boundingBox();
      assert.ok(box);
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.touchscreen.tap(x, y);
      await status(page, idle);
      assert.equal(await handsFree.count(), 0);
      await page.mouse.click(x, y);
      await status(page, idle);
      assert.equal(await handsFree.count(), 0);

      // Exercise a pointer-origin click with no click count after a short press.
      const captures = receiver.captureCount;
      await pane.evaluate(node => {
        node.dispatchEvent(new PointerEvent('click', {bubbles:true, pointerType:'mouse', detail:0}));
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      assert.equal(await handsFree.count(), 0);
      assert.equal(receiver.captureCount, captures);
      assert.equal((await audit(page)).microphones, 0);
      assert.deepEqual(receiver.posts, []);
    } finally {
      focus.resolve();
    }

    await pane.evaluate(node => node.click());
    const stop = handsFree.and(button(page, '停止'));
    await stop.waitFor();
    await liveCaption(page, stream, errors);
    await stop.press('Enter');
    await finishStream(page, stream, errors, 0);
    assert.deepEqual(receiver.posts, []);
    stream.finish();
    await status(page, written);
    checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
  });
});

test('touch handoff uses the release position and only finalizes normally released audio', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    await configureAsr(page);
    const releaseFromCenter = async hold => {
      await hold.move(0);
      await page.getByTestId('gesture-candidate').getByLabel(/普通文字.*松手完成/).waitFor();
      await hold.end();
    };
    const cases = [
      {name: 'above-release', end: hold => hold.end(), cancelled: true},
      {name: 'pointer-cancel', end: hold => hold.cancel(), cancelled: true},
      {name: 'center-release-empty', end: releaseFromCenter, empty: true},
      {name: 'center-release-failed', end: releaseFromCenter, failed: true},
      {name: 'center-release-final', end: releaseFromCenter},
    ];
    for (const [index, scenario] of cases.entries()) {
      const stream = await streamAsr(context, timeline, errors);
      const hold = await touchHold(context, page);
      await until(() => receiver.captureCount === index + 1, 'focus capture ' + scenario.name, errors);
      await hold.move(-120);
      await page.getByTestId('gesture-candidate').getByLabel(/取消本段.*松手取消/).waitFor();
      // Do not send a partial in the empty/failed fixtures. The remaining paths
      // already assert the visible partial and revision requirements.
      await until(() => stream.frames >= 2 && stream.nonSilent, 'live microphone ' + scenario.name, errors);
      assert.equal(stream.stopped, false);
      assert.equal(receiver.posts.length, 0);
      timeline.push(scenario.name);
      await scenario.end(hold);
      if (scenario.cancelled) {
        await status(page, scenario.name === 'pointer-cancel' ? '录音已中断' : '已取消本段');
      } else {
        await finishStream(page, stream, errors, index);
        assert.equal(receiver.posts.length, 0);
        if (scenario.failed) stream.disconnect();
        else stream.finish(scenario.empty ? '' : transcript);
        await status(page, scenario.failed ? '识别未完成，请重说' : scenario.empty ? '未识别到内容，可重说' : written);
      }
      assert.equal(stream.stopped, !scenario.cancelled);
      if (index < cases.length - 1) {
        assert.equal(receiver.target.text, initialText);
        assert.equal(receiver.posts.length, 0);
      }
      assert.equal(receiver.control.text, controlText);
      await recordEvidence('web-' + scenario.name, page, receiver, timeline);
    }
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
  });
});

test('selecting local draft keeps one recording local and selecting the computer directs the next recording', async t => {
  await withApp(t, async app => {
    const {context, page, receiver, timeline, errors} = app;
    const fixture = await streamAsr(context, timeline, errors, 2);
    await configureAsr(page);
    const rail = page.getByTestId('device-rail');
    const draft = page.getByTestId('draft-content');
    const local = button(rail, '本地文稿');
    const computerName = 'Focused receiver fixture';
    const computer = button(rail, computerName);
    const localTranscript = '只写入本地文稿 📝';

    await button(page, '展开右侧设备').click();
    await rail.getByRole('button', {name: computerName, exact: true, pressed: true}).waitFor();
    await local.click();
    await reopenDeviceRail(page);
    await rail.getByRole('button', {name: '本地文稿', exact: true, pressed: true}).waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.deepEqual(timeline, []);

    const localTake = await stopStreaming(app, {fixture, expectedCaptures: 0});
    localTake.stream.finish(localTranscript);
    await draft.getByText(localTranscript, {exact: true}).waitFor();
    assert.equal(await draft.textContent(), localTranscript);
    assert.equal(receiver.target.text, initialText);
    assert.equal(receiver.control.text, controlText);
    assert.equal(receiver.captureCount, 0);
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(receiver.writes, []);
    await recordEvidence('web-target-local-draft', page, receiver, timeline);

    await reopenDeviceRail(page);
    await computer.click();
    await reopenDeviceRail(page);
    await rail.getByRole('button', {name: computerName, exact: true, pressed: true}).waitFor();
    await button(page, '显示文稿').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(receiver.captureCount, 0);
    assert.deepEqual(receiver.posts, []);

    const computerTake = await stopStreaming(app, {fixture});
    computerTake.stream.finish();
    await status(page, written);
    checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
    await checkUnassistedSuccess(page, 'hands-free', 'mouse');
    await button(page, '显示文稿').click();
    assert.equal(await draft.textContent(), localTranscript + ' ' + transcript);
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(receiver.captureCount, 1);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    await recordEvidence('web-target-computer-proved', page, receiver, timeline);
  });
});

for (const variant of [
  {name: 'RECEIVED', receipt(entry) {
    const {appliedAnchor: _anchor, ...received} = entry.receipt;
    return {...received, state: 'RECEIVED', applyStatus: 'NOT_REQUESTED', revision: 1};
  }},
  {name: 'APPLIED without an anchor', receipt(entry) {
    const {appliedAnchor: _anchor, ...unproved} = entry.receipt;
    return unproved;
  }},
]) {
  test(variant.name + ' does not show success before the automatic original-ID lookup returns proof', async t => {
    await withApp(t, async app => {
      const {page, receiver, errors} = app;
      receiver.postReceipt = variant.receipt;
      const {stream} = await stopStreaming(app);
      const proof = Promise.withResolvers();
      receiver.beforeQuery = () => proof.promise;
      try {
        stream.finish();
        await until(() => receiver.queries.length === 1, 'automatic receipt query', errors);
        await status(page, sending);
        assert.ok(!(await audit(page)).captions.includes(written));
        assert.equal(receiver.writes.length, 1);
        checkApplied(receiver, transcript, '前A' + transcript + 'B\n后');
        assert.deepEqual(receiver.queries, [receiver.posts[0].deliveryId]);
      } finally {
        proof.resolve();
      }
      await status(page, written);
      assert.deepEqual(receiver.queries, [receiver.posts[0].deliveryId]);
      assert.equal(receiver.posts.length, 1);
      assert.equal(receiver.writes.length, 1);
      await checkUnassistedSuccess(page, 'hands-free', 'mouse');
    });
  });
}

test('the direct computer sheet has no delivery footer and More actions opens the original pending receipt', async t => {
  await withApp(t, async app => {
    const {page, receiver, errors} = app;
    const received = entry => {
      const {appliedAnchor: _anchor, ...receipt} = entry.receipt;
      return {...receipt, state:'RECEIVED', applyStatus:'NOT_REQUESTED', revision:1};
    };
    receiver.postReceipt = received;
    receiver.queryReceipt = received;
    const {stream} = await stopStreaming(app);
    stream.finish();
    await until(() => receiver.queries.length === 1, 'automatic query of the original delivery', errors);
    await status(page, '电脑已接收，等待应用证明。');

    await openMore(page);
    await button(moreMenu(page), '电脑连接').click();
    const computers = page.getByRole('dialog', {name:'电脑连接', exact:true});
    await computers.waitFor();
    assert.equal(await computers.getByTestId('open-receiver-delivery').count(), 0);
    await button(computers, '关闭').click();

    await openMore(page);
    await button(moreMenu(page), '查看投递').click();
    const delivery = moreMenu(page);
    const query = button(delivery, '查询原投递');
    await query.waitFor();
    assert.equal(await button(delivery, '复制待确认文字').count(), 0);
    receiver.queryReceipt = entry => entry.receipt;
    await query.click();
    await delivery.waitFor({state:'hidden'});
    await status(page, written);
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await button(delivery, '发送到电脑').count(), 0);
    assert.equal(await button(delivery, '复制待确认文字').count(), 0);
    assert.deepEqual(receiver.queries, [receiver.posts[0].deliveryId, receiver.posts[0].deliveryId]);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    await openMore(page);
    assert.equal(await button(moreMenu(page), '发送到电脑').isEnabled(), true);
    assert.equal(await button(moreMenu(page), '查看投递').count(), 0);
    await button(moreMenu(page), '电脑连接').click();
    await computers.waitFor();
    assert.equal(await computers.getByTestId('open-receiver-delivery').count(), 0);
    await button(computers, '关闭').click();

    await button(await openMore(page), '编辑文稿').click();
    const manualDraft = '从菜单发送的文稿';
    await page.getByRole('textbox', {name: 'Markdown 源文', exact: true}).fill(manualDraft);
    await openMore(page);
    receiver.postReceipt = entry => entry.receipt;
    const before = {...receiver.target};
    await button(moreMenu(page), '发送到电脑').click();
    await until(() => receiver.writes.length === 2, 'manual draft write', errors);
    await status(page, written);
    assert.equal(await page.getByRole('dialog').count(), 0);
    const sent = receiver.posts[1];
    assert.equal(receiver.posts.length, 2);
    assert.equal(sent.kind, 'draft');
    assert.equal(sent.payload, manualDraft);
    assert.equal(receiver.target.text, before.text.slice(0, before.start) + manualDraft + before.text.slice(before.end));
    assert.equal(receiver.control.text, controlText);
    assert.equal(receiver.writes[1].receipt.state, 'APPLIED');
    assert.equal(receiver.writes[1].receipt.applyStatus, 'PROVED');
  });
});

const undone = '已撤销电脑上的上一句';
const newlineDone = '已在电脑换行';
const newlineCandidate = '松手换行';
const undoCandidate = '松手撤销上一句';
const rejectedNewline = '换行需要多行输入框。';
const shortcutSurface = page => page.getByTestId('voice-transcript');
const moreMenu = page => page.getByRole('dialog', {name: '更多操作', exact: true});
const shortcutCaption = (page, text) => caption(page).or(page.getByTestId('cloud-outcome')).and(page.getByText(text, {exact: true}));

async function openMore(page) {
  await button(page.getByTestId('app-toolbar'), '更多操作').tap();
  const menu = moreMenu(page);
  await menu.waitFor();
  return menu;
}

async function assertNoShortcutRow(page) {
  assert.equal(await page.locator('[data-testid="focused-undo-swipe"], [data-testid="focused-newline"], [data-testid="focused-undo"]').count(), 0);
  assert.equal(await page.getByRole('button', {name: /^(独立)?换行$|^撤销上一句$/}).count(), 0);
  const shortcutText = page.getByText(/^(?:独立)?换行$|^撤销上一句$|上滑撤销|下滑换行/)
    .and(page.locator(':not([data-testid="gesture-board"] *)')).filter({visible: true});
  assert.deepEqual(await shortcutText.allTextContents(), [], 'home has no standalone shortcut copy');
}

async function tabTo(page, control) {
  await control.waitFor();
  for (let tab = 0; tab < 12 && !await control.evaluate(node => node === document.activeElement); tab++) {
    await page.keyboard.press('Tab');
  }
  assert.ok(await control.evaluate(node => node === document.activeElement), 'control is reachable with Tab');
}

function assertShortcutUnchanged(receiver) {
  assert.equal(receiver.captureCount, 0);
  assert.deepEqual(receiver.posts, []);
  assert.deepEqual(receiver.undoPosts, []);
  assert.deepEqual(receiver.target, {text: 'AB', start: 1, end: 1});
  assert.equal(receiver.control.text, controlText);
}

async function doubleHomeText(page) {
  await page.evaluate(() => {
    // Match the Web typography suite: double text and explicit line height at a fixed viewport.
    const text = [...document.querySelectorAll('body *')].filter(node => node instanceof HTMLElement &&
      !node.dataset.fixtureTextExpanded && !node.matches('style, script') &&
      [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim()));
    const sizes = text.map(node => {
      const {fontSize, lineHeight} = getComputedStyle(node);
      return [parseFloat(fontSize), parseFloat(lineHeight)];
    });
    for (const [index, node] of text.entries()) {
      const [fontSize, lineHeight] = sizes[index];
      node.dataset.fixtureTextExpanded = 'true';
      node.style.fontSize = 2 * fontSize + 'px';
      if (Number.isFinite(lineHeight)) node.style.lineHeight = 2 * lineHeight + 'px';
    }
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function homeLayout(page) {
  await assertNoShortcutRow(page);
  assert.equal(await page.getByText(/^(点击录音|免长按录音)$/).count(), 0);
  return page.evaluate(() => {
    const find = id => document.querySelector('[data-testid="' + id + '"]');
    const rect = ({x, y, width, height}) => ({x, y, width, height});
    const box = id => rect(find(id).getBoundingClientRect());
    const layout = Object.fromEntries(['draft-pane', 'draft-content', 'draft-splitter-line', 'voice-pane',
      'gesture-board', 'gesture-handle'].map(id => [id, box(id)]));
    const surface = find('voice-transcript');
    const caption = find('voice-transcript-caption');
    const bounds = rect(surface.getBoundingClientRect());
    const statusBox = rect([...surface.children].find(child => child.contains(caption)).getBoundingClientRect());
    const captionHits = [-21.5, 0, 21.5].flatMap(dx => [-21.5, 0, 21.5].map(dy =>
      document.elementFromPoint(bounds.x + bounds.width / 2 + dx, bounds.y + bounds.height / 2 + dy)));
    const handle = layout['gesture-handle'];
    const center = {x: handle.x + handle.width / 2, y: handle.y + handle.height / 2};
    const recordingHitArea = {x: center.x - 22, y: center.y - 22, width: 44, height: 44};
    const handleHits = [-21.5, 0, 21.5].flatMap(dy => [-21.5, 0, 21.5].map(dx => {
      const x = center.x + dx;
      const y = center.y + dy;
      const target = document.elementFromPoint(x, y);
      const hit = surface.contains(target) ? 'voice-transcript' : find('voice-pane').contains(target) ? 'voice-pane' : 'outside';
      return {x, y, hit};
    }));
    const overlap = (first, second) => ({
      width: Math.max(0, Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x)),
      height: Math.max(0, Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y)),
    });
    const range = document.createRange();
    range.selectNodeContents(caption);
    const captionLines = [...range.getClientRects()].map(rect);
    return {layout, bounds, statusBox, recordingHitArea, handleHits, caption: caption.textContent,
      captionFont: parseFloat(getComputedStyle(caption).fontSize),
      captionLines, statusOverlapWithHandle: overlap(statusBox, handle),
      statusOverlapWithRecordingHitArea: overlap(statusBox, recordingHitArea),
      textOverlapWithHandle: captionLines.map(line => overlap(line, handle)),
      viewportWidth: innerWidth, scrollWidth: document.documentElement.scrollWidth,
      captionHas44pxHitArea: captionHits.every(node => surface.contains(node))};
  });
}

for (const {label, viewport, doubleText} of [
  {label: '390-default', viewport: {width: 390, height: 844}},
  {label: '320-200-percent', viewport: {width: 320, height: 568}, doubleText: true},
]) {
  test('home shortcut states reuse the existing layout and accessibility surface at ' + label, async t => {
    let paired = false;
    await withApp(t, async ({context, page, receiver, timeline, errors}) => {
      const stream = await streamAsr(context, timeline, errors);
      const stages = {};
      const surface = shortcutSurface(page);
      const pane = page.getByRole('button', {name: '语音操作区', exact: true});
      const draft = page.getByTestId('draft-content');
      const capture = async (name, text) => {
        if (text) await status(page, text);
        if (doubleText) await doubleHomeText(page);
        const layout = await homeLayout(page);
        const accessibility = await surface.ariaSnapshot();
        await recordEvidence('web-home-' + label + '-' + name, page, receiver, timeline, {...layout, accessibility});
        stages[name] = layout;
      };

      await page.getByText('电脑未配对', {exact: true}).waitFor();
      assert.equal(await draft.innerText(), '');
      await pane.waitFor();
      await capture('default');
      let menu = await openMore(page);
      assert.equal(await button(menu, '换行').count(), 0);
      assert.equal(await button(menu, '撤销上一句').count(), 0);
      await page.keyboard.press('Escape');
      await menu.waitFor({state: 'hidden'});

      paired = true;
      await page.reload();
      await page.getByTestId('app-toolbar').getByRole('heading', {name:'Focused receiver fixture', exact:true}).waitFor();
      await configureAsr(page);
      await capture('paired', '按住说话，拖动选格式');
      Object.assign(receiver.target, {text: 'AB', start: 1, end: 1});
      const idle = await touchHold(context, page, surface);
      await idle.move(80);
      await capture('idle-candidate', newlineCandidate);
      await idle.move(0);
      await capture('idle-back', '按住说话，拖动选格式');
      await idle.end();
      assertShortcutUnchanged(receiver);
      await resetAudit(page);

      const take = await touchHold(context, page, page.getByTestId('gesture-handle'));
      await capture('recording', '录音中');
      await liveCaption(page, stream, errors);
      await take.end();
      await finishStream(page, stream, errors, 0);
      try {
        await button(page, '取消本段').waitFor();
        await capture('recognizing');
      } finally {
        stream.finish();
      }
      await status(page, written);
      const [voice] = receiver.posts;
      checkApplied(receiver, transcript, 'A' + transcript + 'B');
      await capture('voice-proved', written);
      await page.waitForFunction(() => window.focusedDeliveryAudit.sounds.includes('voice-computer'));
      const beforeShortcuts = await audit(page);
      assert.equal(beforeShortcuts.microphones, 1);
      assert.ok(beforeShortcuts.inputs.some(input => input.type === 'pointerdown' && input.control === 'voice-pane'));

      const down = await touchHold(context, page, surface);
      await down.move(80);
      await capture('down-candidate', newlineCandidate);
      assert.equal(await caption(page).getAttribute('aria-live'), 'off');
      assert.equal(receiver.captureCount, 1);
      assert.equal(receiver.posts.length, 1);
      checkApplied(receiver, transcript, 'A' + transcript + 'B');
      await down.move(0);
      await capture('back', written);
      await down.end();

      receiver.multiline = false;
      const rejected = await touchHold(context, page, surface);
      await rejected.move(80);
      await rejected.end();
      await capture('rejected', rejectedNewline);
      assert.equal(receiver.posts.length, 2);
      assert.equal(receiver.writes.length, 1);
      checkApplied(receiver, transcript, 'A' + transcript + 'B');
      assert.equal(await caption(page).getAttribute('role'), 'status');
      assert.equal(await caption(page).getAttribute('aria-live'), 'polite');

      const up = await touchHold(context, page, surface);
      await up.move(-80);
      await capture('up-candidate', undoCandidate);
      assert.equal(receiver.undoPosts.length, 0);
      await up.end();
      await capture('undone', undone);
      checkUndo(receiver, voice, 'AB');
      assert.equal(await caption(page).getAttribute('role'), 'status');
      assert.equal(await caption(page).getAttribute('aria-live'), 'polite');

      const afterShortcuts = await audit(page);
      for (const key of ['microphones', 'sounds', 'haptics']) {
        assert.deepEqual(afterShortcuts[key], beforeShortcuts[key], key);
      }
      assert.equal(afterShortcuts.captions.filter(value => value === rejectedNewline).length, 1);
      assert.equal(afterShortcuts.captions.filter(value => value === undone).length, 1);
      assert.equal(stream.attempts.filter(take => take.stopped).length, 1);

      const more = button(page.getByTestId('app-toolbar'), '更多操作');
      await tabTo(page, more);
      await page.keyboard.press('Enter');
      menu = moreMenu(page);
      await menu.waitFor();
      const newline = button(menu, '换行');
      const undo = button(menu, '撤销上一句');
      await tabTo(page, newline);
      await page.keyboard.press('Tab');
      assert.ok(await undo.evaluate(node => node === document.activeElement));
      await page.keyboard.press('Shift+Tab');
      assert.ok(await newline.evaluate(node => node === document.activeElement));
      if (doubleText) await doubleHomeText(page);
      const menuAccessibility = await menu.ariaSnapshot();
      const menuGeometry = await Promise.all([newline.boundingBox(), undo.boundingBox()]);
      await recordEvidence('web-home-' + label + '-menu-keyboard', page, receiver, timeline,
        {menuAccessibility, menuGeometry, focused: await page.evaluate(() => document.activeElement.textContent)});
      assert.match(menuAccessibility, /button "换行"[\s\S]*button "撤销上一句"/);
      for (const bounds of menuGeometry) {
        assert.ok(bounds.width >= 44 && bounds.height >= 44 && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width);
      }
      await page.keyboard.press('Escape');
      await menu.waitFor({state: 'hidden'});
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '更多操作');

      receiver.multiline = true;
      await page.keyboard.press('Enter');
      await tabTo(page, newline);
      await page.keyboard.down('Enter');
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await status(page, newlineDone);
      const menuReopened = await menu.isVisible();
      if (menuReopened) {
        await recordEvidence('web-home-' + label + '-menu-reopened-on-repeat', page, receiver, timeline);
        await page.keyboard.press('Escape');
        await menu.waitFor({state: 'hidden'});
      }
      await capture('newline-proved', newlineDone);
      assert.equal(receiver.posts.length, 3);
      assert.equal(receiver.captureCount, 3);
      assert.equal(receiver.undoPosts.length, 1);
      assert.equal(receiver.writes.length, 2);
      checkApplied(receiver, '\n', 'A\nB');
      assert.equal(await draft.textContent(), transcript);

      for (const name of ['default', 'idle-candidate', 'idle-back']) {
        assert.deepEqual(stages[name].layout, stages.paired.layout, name + ' keeps the paired idle layout');
      }
      for (const name of ['down-candidate', 'back', 'rejected', 'up-candidate', 'undone', 'newline-proved']) {
        assert.deepEqual(stages[name].layout, stages['voice-proved'].layout, name + ' keeps the post-recording idle layout');
      }

      const problems = [];
      if (menuReopened) problems.push('repeated Enter reopened More actions after applying newline once');
      for (const [name, stage] of Object.entries(stages)) {
        for (const id of ['draft-pane', 'draft-content', 'draft-splitter-line', 'voice-pane']) {
          assert.deepEqual(stage.layout[id], stages.paired.layout[id], name + ' keeps the ' + id + ' layout');
        }
        assert.equal(stage.viewportWidth, viewport.width);
        assert.equal(stage.scrollWidth, viewport.width);
        assert.equal(stage.captionFont, doubleText ? 28 : 14, name + ' caption font size');
        const box = stage.statusBox;
        if (stage.captionLines.some(line => line.x < box.x || line.y < box.y || line.x + line.width > box.x + box.width ||
            line.y + line.height > box.y + box.height)) {
          problems.push(name + ' caption extends outside the status box');
        }
        const {width, height} = stage.statusOverlapWithRecordingHitArea;
        const blocked = stage.handleHits.filter(({hit}) => hit !== 'voice-pane');
        if (width * height > 0 || blocked.length) {
          problems.push(name + ' status overlap with the recording hit area is ' + width + '×' + height +
            ' CSS px with ' + blocked.length + '/9 recording probes blocked: ' + JSON.stringify(blocked));
        }
      }
      for (const name of ['paired', 'idle-candidate', 'idle-back', 'down-candidate', 'back', 'rejected', 'up-candidate', 'undone', 'newline-proved']) {
        const {captionHas44pxHitArea, bounds} = stages[name];
        if (!captionHas44pxHitArea || bounds.width < 44 || bounds.height < 44) {
          problems.push(name + ' shortcut hit area is below 44×44 CSS px: ' + JSON.stringify(bounds));
        }
      }
      assert.deepEqual(problems, []);

      await button(await openMore(page), '全屏语音').click();
      await page.getByTestId('draft-pane').waitFor({state: 'hidden'});
      assert.equal(await page.getByText(/^(点击录音|免长按录音)$/).count(), 0);
      await recordEvidence('web-home-' + label + '-voice-only', page, receiver, timeline);
      const actionMenu = await openMore(page);
      assert.equal(await actionMenu.getByText(/^(点击录音|免长按录音|开始录音)$/).count(), 0);
      await recordEvidence('web-home-' + label + '-voice-only-menu', page, receiver, timeline);
      await page.keyboard.press('Escape');
      await actionMenu.waitFor({state: 'hidden'});
      assert.equal(receiver.posts.length, 3);
      assert.equal((await audit(page)).microphones, beforeShortcuts.microphones);
    }, async (context, page, receiver) => {
      await page.emulateMedia({reducedMotion: 'reduce'});
      await context.route(origin + '/voice-input/receiver/binding', route =>
        route.fulfill({json: paired ? receiver.binding : null}));
    }, {viewport});
  });
}

function checkUndo(receiver, voice, text) {
  assert.equal(receiver.undoPosts.length, 1);
  assert.equal(receiver.undoWrites.length, 1);
  const [{body, receipt}] = receiver.undoWrites;
  assert.equal(body.operationId, receiver.undoPosts[0].operationId);
  assert.equal(body.deliveryId, voice.deliveryId);
  assert.equal(receipt.deliveryId, voice.deliveryId);
  assert.equal(receipt.state, 'UNDONE');
  assert.equal(receipt.applyStatus, 'UNDONE');
  assert.equal(receiver.target.text, text);
  assert.equal(receiver.control.text, controlText);
}

test('More actions exposes touch and keyboard alternatives that preserve one independent LF', async t => {
  await withApp(t, async app => {
    const {page, receiver, timeline} = app;
    await button(await openMore(page), '编辑文稿').click();
    await page.getByRole('textbox', {name: 'Markdown 源文'}).fill('本机测试文稿');
    await button(await openMore(page), '保存文稿').click();
    const {stream} = await stopStreaming(app);
    stream.finish();
    await status(page, written);
    const [voice] = receiver.posts;
    await resetAudit(page);
    await assertNoShortcutRow(page);
    const menu = await openMore(page);
    await button(menu, '换行').tap();
    await menu.waitFor({state: 'hidden'});
    await status(page, newlineDone);
    assert.equal(receiver.posts.length, 2);
    assert.equal(receiver.posts[1].kind, 'newline');
    assert.equal(receiver.captureCount, 2);
    checkApplied(receiver, '\n', '前A' + transcript + '\nB\n后');
    assert.equal(stream.attempts.filter(take => take.stopped).length, 1, 'a standalone newline must not record again');
    await recordEvidence('web-newline-proved', page, receiver, timeline);

    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '更多操作');
    await page.keyboard.press('Enter');
    await menu.waitFor();
    await tabTo(page, button(menu, '撤销上一句'));
    await page.keyboard.press('Enter');
    await status(page, undone);
    checkUndo(receiver, voice, '前A旧\nB\n后');
    assert.equal(receiver.posts.length, 2);
    assert.equal(receiver.captureCount, 2, 'undo must not recapture a new target');
    await recordEvidence('web-undo-proved', page, receiver, timeline);
  });
});

test('a single-line rejection explains the independent newline and leaves both fields unchanged', async t => {
  const sqliteRequested = Promise.withResolvers();
  const resumeSqlite = Promise.withResolvers();
  let bindingResponse;
  await withApp(t, async ({page, receiver, timeline}) => {
    try {
      await bindingResponse;
      await sqliteRequested.promise;
      await page.getByText('正在打开本地文稿…', {exact: true}).first().waitFor();
      await assertNoShortcutRow(page);
      const menu = await openMore(page);
      assert.equal(await button(menu, '换行').count(), 0, 'newline must wait for the local journal');
      assert.equal(await button(menu, '撤销上一句').count(), 0, 'undo must wait for the local journal');
      await page.keyboard.press('Escape');
      await menu.waitFor({state: 'hidden'});
    } finally {
      resumeSqlite.resolve();
    }
    receiver.multiline = false;
    Object.assign(receiver.target, {text: 'AB', start: 1, end: 1});
    assert.equal(await page.getByTestId('draft-content').innerText(), '');
    await button(await openMore(page), '换行').tap();
    await status(page, rejectedNewline);
    assert.equal(receiver.captureCount, 1);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.posts[0].kind, 'newline');
    assert.equal(receiver.posts[0].payload, '\n');
    assert.equal(receiver.writes.length, 0);
    assert.equal(receiver.target.text, 'AB');
    assert.equal(receiver.control.text, controlText);
    assert.ok(!(await audit(page)).captions.includes(written));
    await recordEvidence('web-newline-single-line-rejected', page, receiver, timeline);
  }, async (context, page) => {
    bindingResponse = page.waitForResponse(origin + '/voice-input/receiver/binding');
    await context.route('**/wa-sqlite*.wasm', async route => {
      sqliteRequested.resolve();
      await resumeSqlite.promise;
      await route.continue();
    });
  });
});

test('the existing voice caption uses the shared threshold and cancels interrupted touches without ASR or mic', async t => {
  await withApp(t, async app => {
    const {context, page, receiver, errors, timeline} = app;
    const fixture = await streamAsr(context, timeline, errors, 2);
    await configureAsr(page);
    const {stream} = await stopStreaming(app, {fixture});
    stream.finish();
    await status(page, written);
    const [voice] = receiver.posts;
    const surface = shortcutSurface(page);
    const armed = shortcutCaption(page, undoCandidate);
    await assertNoShortcutRow(page);

    // Up while recording cancels this take and leaves the previous proof usable.
    const nextTake = await touchHold(context, page);
    await until(() => receiver.captureCount === 2, 'second capture before cancel', errors);
    const candidate = page.getByTestId('gesture-candidate');
    await candidate.getByText(/松手完成/).waitFor();
    await nextTake.move(-82);
    await candidate.getByText(/松手取消/).waitFor();
    await nextTake.end();
    await candidate.waitFor({state: 'hidden'});
    assert.equal(receiver.undoPosts.length, 0);
    assert.equal(receiver.posts.length, 1);
    assert.equal(stream.attempts.filter(take => take.stopped).length, 1);

    const asrSettings = page.getByRole('dialog', {name: '设置', exact: true});
    await button(page.getByTestId('app-toolbar'), '打开设置').click();
    const authorization = asrSettings.getByRole('switch', {name: '授权此识别服务', exact: true});
    await authorization.click();
    assert.equal(await authorization.isChecked(), false);
    await button(asrSettings, '关闭').click();
    await context.clearPermissions();
    await page.addInitScript(() => {
      const query = navigator.permissions.query.bind(navigator.permissions);
      navigator.permissions.query = descriptor => descriptor.name === 'microphone' ? Promise.resolve({state:'denied'}) : query(descriptor);
      navigator.mediaDevices.getUserMedia = async () => {
        window.focusedDeliveryAudit.microphones++;
        throw new DOMException('Microphone permission denied', 'NotAllowedError');
      };
    });
    await page.reload();
    const idle = shortcutCaption(page, '识别服务未授权');
    await idle.waitFor();
    const steer = shortcutCaption(page, newlineCandidate);
    let touch = await touchHold(context, page, surface);
    await touch.move(-59);
    await idle.waitFor();
    await touch.end();
    assert.equal(receiver.undoPosts.length, 0);

    touch = await touchHold(context, page, surface);
    await touch.move(60, 39);
    await steer.waitFor();
    await touch.move(60, 40);
    await steer.waitFor({state:'hidden'});
    await touch.end();
    assert.equal(receiver.posts.length, 1);

    touch = await touchHold(context, page, surface);
    await touch.move(76);
    await steer.waitFor();
    await touch.move(8);
    await steer.waitFor({state:'hidden'});
    await touch.end();
    assert.equal(receiver.posts.length, 1);

    touch = await touchHold(context, page, surface);
    await touch.move(76);
    await steer.waitFor();
    await touch.second();
    await steer.waitFor({state:'hidden'});
    await touch.end();
    assert.equal(receiver.posts.length, 1);

    touch = await touchHold(context, page, surface);
    await touch.move(-82);
    await armed.waitFor();
    await touch.cancel();
    await idle.waitFor();
    assert.equal(receiver.undoPosts.length, 0);
    assert.equal(receiver.target.text, '前A' + transcript + 'B\n后');

    touch = await touchHold(context, page, surface);
    await touch.move(76);
    await steer.waitFor();
    assert.equal(receiver.posts.length, 1, 'candidate must not write');
    await recordEvidence('web-idle-down-candidate', page, receiver, timeline);
    await touch.end();
    await status(page, newlineDone);
    assert.equal(receiver.posts.length, 2);
    checkApplied(receiver, '\n', '前A' + transcript + '\nB\n后');
    assert.equal(receiver.target.start, receiver.target.end);
    assert.equal(receiver.target.text[receiver.target.start], 'B');
    await recordEvidence('web-idle-down-proved', page, receiver, timeline);

    touch = await touchHold(context, page, surface);
    await touch.move(-82);
    await armed.waitFor();
    assert.equal(receiver.undoPosts.length, 0, 'candidate must not undo');
    await touch.end();
    await status(page, undone);
    checkUndo(receiver, voice, '前A旧\nB\n后');
    await recordEvidence('web-idle-up-proved', page, receiver, timeline);
    await button(await openMore(page), '撤销上一句').tap();
    await status(page, '没有可撤销的电脑语音写入。');
    assert.equal(receiver.undoPosts.length, 1, 'do not fall back to another voice write');
    assert.equal(receiver.posts.length, 2);
    assert.equal(receiver.captureCount, 3, 'capture only for both takes and the intentional newline');
    const {microphones, sounds, haptics, captions} = await audit(page);
    assert.deepEqual({microphones, sounds, haptics}, {microphones:0, sounds:[], haptics:[]});
    assert.equal(stream.attempts.filter(take => take.stopped).length, 1);
    assert.equal(captions.filter(text => text === newlineDone).length, 1);
    assert.equal(captions.filter(text => text === undone).length, 1);
  });
});

test('unconfirmed newline survives reload and the next shortcut only queries the original ID', async t => {
  await withApp(t, async ({context, page, receiver, timeline}) => {
    const pending = '换行结果待查。再次使用「换行」可查询原操作。';
    Object.assign(receiver.target, {text:'AB', start:1, end:1});
    receiver.postReceipt = () => undefined;
    receiver.queryReceipt = () => undefined;
    const surface = shortcutSurface(page);
    await status(page, '识别服务尚未配置');
    const down = await touchHold(context, page, surface);
    await down.move(80);
    await down.end();
    await status(page, pending);
    const [wire] = receiver.posts;
    checkApplied(receiver, '\n', 'A\nB');
    assert.deepEqual(receiver.queries, [wire.deliveryId]);
    await recordEvidence('web-newline-original-id-pending', page, receiver, timeline);

    await page.reload();
    await status(page, '识别服务尚未配置');
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.target.text, 'A\nB');
    receiver.queryReceipt = entry => entry.receipt;
    await tabTo(page, button(await openMore(page), '换行'));
    await page.keyboard.press('Enter');
    await status(page, newlineDone);
    assert.deepEqual(receiver.queries, [wire.deliveryId, wire.deliveryId]);
    assert.equal(receiver.captureCount, 1);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    assert.equal((await audit(page)).microphones, 0);
    checkApplied(receiver, '\n', 'A\nB');
    await recordEvidence('web-newline-original-id-proved', page, receiver, timeline);
  });
});

test('switching the selected target or leaving the foreground invalidates a pending shortcut', async t => {
  await withApp(t, async ({context, page, receiver, timeline}) => {
    Object.assign(receiver.target, {text:'AB', start:1, end:1});
    const surface = shortcutSurface(page);
    const armed = shortcutCaption(page, newlineCandidate);
    await status(page, '识别服务尚未配置');
    await button(page, '展开右侧设备').click();
    const rail = page.getByTestId('device-rail');
    const local = button(rail, '本地文稿');
    const computer = button(rail, 'Focused receiver fixture');
    let touch = await touchHold(context, page, surface);
    await touch.move(80);
    await armed.waitFor();
    await local.focus();
    await page.keyboard.press('Enter');
    await reopenDeviceRail(page);
    await rail.getByRole('button', {name:'本地文稿', exact:true, pressed:true}).waitFor();
    await armed.waitFor({state:'hidden'});
    await touch.end();
    assertShortcutUnchanged(receiver);
    await recordEvidence('web-shortcut-cancel-target-switch', page, receiver, timeline);
    await computer.click();
    await reopenDeviceRail(page);
    await rail.getByRole('button', {name:'Focused receiver fixture', exact:true, pressed:true}).waitFor();

    touch = await touchHold(context, page, surface);
    await touch.move(80);
    await armed.waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await armed.waitFor({state:'hidden'});
    await touch.end();
    assertShortcutUnchanged(receiver);
    await recordEvidence('web-shortcut-cancel-pagehide', page, receiver, timeline);

    const box = await surface.boundingBox();
    const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchMouseEvent', {type:'mousePressed', x, y, button:'left', buttons:1, clickCount:1});
    await cdp.send('Input.dispatchMouseEvent', {type:'mouseReleased', x, y:y+80, button:'left', buttons:0, clickCount:1});
    await status(page, newlineDone);
    assert.equal(receiver.posts.length, 1);
    checkApplied(receiver, '\n', 'A\nB');
    assert.equal((await audit(page)).microphones, 0);
    await recordEvidence('web-shortcut-release-frame', page, receiver, timeline);
  });
});

test('unpaired touch and keyboard fail once per attempt; explicit Local Draft records', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    const pane = page.getByTestId('voice-pane');
    const draft = page.getByTestId('draft-pane');
    const originalDraft = await draft.textContent();
    const blocked = '请先配对电脑，或选择本地文稿。';
    await page.getByText('电脑未配对', {exact:true}).waitFor();
    const hold = await touchHold(context, page);
    await status(page, blocked);
    const recovery = headerRecovery(page, '配对电脑');
    await recovery.waitFor();
    assert.equal(await page.getByTestId('voice-computer-action').count(), 0);
    await hold.move(-95);
    await recordEvidence('web-unpaired-press', page, receiver, timeline);
    await hold.end();
    await delay(450);
    let observed = await audit(page);
    assert.deepEqual(observed.sounds, ['voice-failure']);
    assert.deepEqual(observed.haptics, [[0, 120, 65, 120]]);
    assert.equal(observed.microphones, 0);
    assert.equal(await page.getByTestId('gesture-candidate').count(), 0);
    await pane.press('Enter');
    await delay(450);
    await button(page, '更多操作').click();
    const menu = page.getByRole('dialog', {name: '更多操作', exact: true});
    await menu.waitFor();
    assert.equal(await button(menu, '免长按录音').count(), 0);
    await page.keyboard.press('Escape');
    await menu.waitFor({state: 'hidden'});
    await status(page, blocked);
    observed = await audit(page);
    assert.deepEqual(observed.sounds, Array(2).fill('voice-failure'));
    assert.equal(observed.microphones, 0);
    assert.equal(stream.attempts.length, 0);
    const connection = page.getByRole('dialog', {name:'电脑连接', exact:true});
    await recovery.tap();
    await connection.waitFor();
    await recordEvidence('web-unpaired-computer-sheet', page, receiver, timeline);
    const add = button(connection, '手动添加');
    await add.click();
    await connection.getByRole('textbox', {name: '地址', exact: true}).fill('candidate.example.test:8088');
    await button(connection, '取消').click();
    await add.waitFor();
    await button(connection, '关闭').click();
    await connection.waitFor({state:'hidden'});
    await status(page, blocked);
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'cloud-computer');
    const afterRecovery = await audit(page);
    assert.deepEqual(afterRecovery.sounds, observed.sounds);
    assert.deepEqual(afterRecovery.haptics, observed.haptics);
    assertNoRecoverySideEffects(receiver, afterRecovery, stream);
    assert.equal(await draft.textContent(), originalDraft);
    await button(page.getByTestId('app-toolbar'), '展开右侧设备').click();
    const local = button(page.getByTestId('device-rail'), '本地文稿');
    await local.waitFor();
    assert.equal(await local.getAttribute('aria-pressed'), 'false');
    await local.click();
    await page.getByTestId('app-toolbar').getByRole('heading', {name:'本地文稿', exact:true}).waitFor();
    assert.equal(await recovery.count(), 0);
    await headerRecovery(page, '选择或配对电脑').waitFor();
    assert.equal((await audit(page)).microphones, 0);
    await page.reload();
    await page.getByTestId('app-toolbar').getByRole('heading', {name:'本地文稿', exact:true}).waitFor();
    await reopenDeviceRail(page);
    await local.waitFor();
    assert.equal(await local.getAttribute('aria-pressed'), 'true');
    assert.equal(await button(page, '免长按录音').count(), 0);
    const recording = await touchHold(context, page);
    await liveCaption(page, stream, errors);
    await recording.end();
    await finishStream(page, stream, errors, 0);
    stream.finish();
    await page.getByTestId('draft-pane').getByText(transcript, {exact:true}).waitFor();
    assert.equal(receiver.captureCount, 0);
    assert.deepEqual(receiver.posts, []);
    await recordEvidence('web-explicit-local', page, receiver, timeline);
  }, context => context.route(origin + '/voice-input/receiver/binding', route =>
    route.fulfill({body: 'null', contentType:'application/json'})));
});

function assertNoRecoverySideEffects(receiver, observed, stream) {
  assert.equal(observed.microphones, 0);
  assert.equal(receiver.captureCount, 0);
  assert.equal(stream?.attempts.length ?? 0, 0);
  assert.deepEqual(receiver.posts, []);
  assert.deepEqual(receiver.writes, []);
  assert.equal(receiver.target.text, initialText);
  assert.equal(receiver.control.text, controlText);
}

const headerRecovery = (page, name) => page.getByTestId('app-toolbar').getByTestId('cloud-computer')
  .and(button(page, name));

async function recoveryLayout(recovery) {
  const page = recovery.page();
  await recovery.locator('img').first().waitFor({state:'attached'});
  await page.getByTestId('gesture-board').waitFor();
  await page.getByTestId('voice-caption-window').waitFor();
  assert.equal(await page.getByTestId('cloud-computer').count(), 1);
  assert.equal(await page.getByTestId('voice-computer-action').count(), 0);
  const layout = await recovery.evaluate(async node => {
    const images = [...node.querySelectorAll('img')];
    await Promise.all(images.map(image => image.decode()));
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const find = id => document.querySelector('[data-testid="' + id + '"]');
    const rect = ({left, top, right, bottom, width, height}) => ({left, top, right, bottom, width, height});
    const box = el => el?.getClientRects().length ? rect(el.getBoundingClientRect()) : null;
    const text = find('voice-transcript-caption');
    const transcript = text.closest('[data-testid="voice-transcript"]');
    const pane = find('voice-pane');
    const viewport = box(find('voice-caption-window'));
    const range = document.createRange();
    range.selectNodeContents(text);
    // Ignore clipped lines and group mixed-script glyph runs by their visible row.
    const lines = [...range.getClientRects()].map(rect).filter(line => {
      const center = (line.top + line.bottom) / 2;
      return line.width && center >= viewport.top && center < viewport.bottom;
    });
    const action = box(node);
    const board = box(find('gesture-board'));
    const center = {x:board.left + board.width / 2, y:board.top + board.height / 2};
    const voiceHits = [-21.5, 0, 21.5].flatMap(dx => [-21.5, 0, 21.5].map(dy => {
      const hit = document.elementFromPoint(center.x + dx, center.y + dy);
      return hit?.closest('[role="button"]') === pane && !transcript.contains(hit);
    }));
    const rail = find('device-rail');
    return {action, toolbar: box(find('app-toolbar')), transcript: box(transcript), pane: box(pane),
      draft:box(find('draft-pane')), splitter:box(find('draft-splitter-line')), viewport, center, board,
      lines, lineHeight:parseFloat(getComputedStyle(text).lineHeight), image: rect(images[0].getBoundingClientRect()),
      actionHit: node.contains(document.elementFromPoint(action.right - 2, action.top + action.height / 2)),
      voiceHits, icons:images.map(image => {
        const url = new URL(image.currentSrc);
        return (url.searchParams.get('unstable_path') || url.pathname).split('/').at(-1);
      }),
      inlineControls:transcript.querySelectorAll('img,button,[role="button"]').length,
      visibleLabel:node.textContent, rail:box(rail), railPosition:rail && getComputedStyle(rail).position,
      caption:text.textContent};
  });
  const {action, image, lines, transcript, pane, toolbar, viewport} = layout;
  assert.deepEqual([action.width, action.height], [44, 44]);
  assert.ok(image.width >= 18 && image.height >= 18);
  assert.equal(layout.icons.length, 1);
  assert.match(layout.icons[0], /^top-screen(?:[.-][a-f0-9]{32})?[.]png$/);
  assert.ok(action.top >= toolbar.top && action.bottom <= toolbar.bottom && action.right <= toolbar.right);
  assert.ok(action.left > toolbar.left + toolbar.width / 2 && action.bottom <= pane.top);
  assert.equal(layout.visibleLabel, '');
  assert.equal(layout.inlineControls, 0);
  assert.ok(viewport.top >= transcript.top && viewport.bottom <= transcript.bottom);
  const rows = new Set(lines.map(line => Math.floor(((line.top + line.bottom) / 2 - viewport.top) / layout.lineHeight)));
  assert.ok(viewport.height <= 2 * layout.lineHeight + 1 && rows.size >= 1 && rows.size <= 2, JSON.stringify(layout));
  assert.ok(lines.every(line => line.left >= viewport.left - 1 && line.right <= viewport.right + 1));
  assert.ok(layout.actionHit && layout.voiceHits.every(Boolean), JSON.stringify(layout));
  if (layout.rail) {
    assert.equal(layout.railPosition, 'absolute');
    assert.ok(layout.rail.right <= toolbar.right && layout.rail.top >= toolbar.bottom);
    // Expanded cards can cover the right edge. The text must keep its original wrap.
    assert.ok(layout.rail.left > layout.center.x + 22, JSON.stringify(layout));
  } else {
    assert.ok(viewport.left >= pane.left && viewport.right <= pane.right && viewport.bottom <= layout.board.top + 1,
      JSON.stringify(layout));
  }
  return layout;
}

function assertRailDoesNotReflow(before, after) {
  for (const id of ['toolbar','action','draft','splitter','pane','transcript','viewport','lines','board']) {
    assert.deepEqual(after[id], before[id], id + ' must stay fixed when the rail toggles');
  }
}

for (const scenario of [
  {locale: 'en-US', viewport:{width:320, height:568}, label:'Pair a computer', name:'320-en',
    unpaired:'Computer not paired', full:'Full-screen voice',
    blocked:'Pair a computer or choose Local Draft.', connection:'Computers',
    check:'Check computer', offlineTitle:'Computer offline'},
  {locale: 'ja-JP', viewport:{width:844, height:390}, label:'PC をペアリング', name:'844-ja',
    unpaired:'PC 未ペアリング', full:'全画面音声入力',
    blocked:'PC をペアリングするか、ローカル原稿を選んでください。', connection:'PC 接続',
    check:'PC を確認', offlineTitle:'PC オフライン'},
]) {
  test('recovery layout, hit testing and keyboard in ' + scenario.name, async t => {
    let paired = false;
    await withApp(t, async ({context, page, receiver, timeline}) => {
      const toolbar = page.getByTestId('app-toolbar');
      await toolbar.getByText(scenario.unpaired, {exact:true}).waitFor();
      const enterFull = async () => {
        await toolbar.getByTestId('cloud-more').click();
        await button(page.getByRole('dialog'), scenario.full).click();
        await toolbar.getByTestId('cloud-layout').waitFor();
      };
      await page.getByTestId('draft-content').waitFor();
      assert.equal(await page.getByTestId('draft-content').innerText(), '');
      const pane = page.getByTestId('voice-pane');
      await pane.press('Enter');
      await status(page, scenario.blocked);
      const recovery = headerRecovery(page, scenario.label);
      const split = await recoveryLayout(recovery);
      assert.equal(await recovery.count(), 1);
      await recordEvidence('web-recovery-split-' + scenario.name, page, receiver, timeline, split);
      await tabTo(page, recovery);
      await page.keyboard.press('Enter');
      const connection = page.getByRole('dialog', {name:scenario.connection, exact:true});
      await connection.waitFor();
      await page.keyboard.press('Escape');
      await connection.waitFor({state:'hidden'});
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'cloud-computer');
      await status(page, scenario.blocked);
      await toolbar.locator('[aria-controls="device-rail"]').click();
      await page.getByTestId('device-rail').getByRole('button').first().waitFor();
      const expandedSplit = await recoveryLayout(recovery);
      assert.ok(expandedSplit.rail);
      assertRailDoesNotReflow(split, expandedSplit);
      await recordEvidence('web-recovery-split-rail-' + scenario.name, page, receiver, timeline, expandedSplit);
      await enterFull();
      const full = await recoveryLayout(recovery);
      assert.ok(full.rail);
      await recordEvidence('web-recovery-full-rail-' + scenario.name, page, receiver, timeline, full);
      const toggle = toolbar.locator('[aria-controls="device-rail"]');
      await toggle.click();
      await page.getByTestId('device-rail').waitFor({state:'hidden'});
      assertRailDoesNotReflow(full, await recoveryLayout(recovery));
      await toggle.click();
      await page.getByTestId('device-rail').getByRole('button').first().waitFor();
      assertRailDoesNotReflow(full, await recoveryLayout(recovery));
      await page.touchscreen.tap(full.center.x, full.center.y);
      assert.equal(await connection.count(), 0);
      await status(page, scenario.blocked);
      await recovery.tap();
      await connection.waitFor();
      const observed = await audit(page);
      assert.deepEqual(observed.sounds, ['voice-failure', 'voice-failure']);
      assertNoRecoverySideEffects(receiver, observed);
      assert.equal(await page.evaluate(async () => (await navigator.permissions.query({name:'microphone'})).state), 'prompt');
      paired = true;
      await page.reload();
      await toolbar.getByText(scenario.offlineTitle, {exact:true}).waitFor();
      await toolbar.getByText(receiver.binding.deviceName, {exact:true}).waitFor();
      await toolbar.locator('[aria-controls="device-rail"]').click({trial:true});
      await pane.press('Enter');
      const check = headerRecovery(page, scenario.check);
      await check.waitFor();
      const offline = await recoveryLayout(check);
      await recordEvidence('web-recovery-offline-' + scenario.name, page, receiver, timeline, offline);
      await enterFull();
      await page.getByTestId('device-rail').getByRole('button').first().waitFor();
      const offlineFull = await recoveryLayout(check);
      assert.ok(offlineFull.rail);
      await recordEvidence('web-recovery-offline-full-rail-' + scenario.name, page, receiver, timeline, offlineFull);
      await toggle.click();
      await page.getByTestId('device-rail').waitFor({state:'hidden'});
      assertRailDoesNotReflow(offlineFull, await recoveryLayout(check));
      if (scenario.viewport.width === 320) {
        const scroll = page.getByTestId('voice-caption-window');
        assert.ok(await scroll.evaluate(node => node.scrollHeight > node.clientHeight && node.scrollTop === 0));
        const before = await audit(page);
        const drag = await touchHold(context, page, scroll);
        await drag.move(-22);
        await drag.move(-60);
        await drag.move(-90);
        await drag.end();
        await page.waitForFunction(() => {
          const node = document.querySelector('[data-testid="voice-caption-window"]');
          return node && node.scrollTop > 0 && node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
        });
        const scrolled = await recoveryLayout(check);
        assert.deepEqual(scrolled.board, offlineFull.board);
        assert.equal(scrolled.caption, offlineFull.caption);
        assert.deepEqual((await audit(page)).sounds, before.sounds);
        await recordEvidence('web-recovery-offline-tail-' + scenario.name, page, receiver, timeline, scrolled);
      }
      assertNoRecoverySideEffects(receiver, await audit(page));
    }, (context, _page, receiver) => context.route(origin + '/voice-input/receiver/binding', route =>
      route.fulfill({json: paired ? {...receiver.binding, online:false, receiveReady:false, applyReady:false} : null})),
    {...scenario, grantMic:false});
  });
}

test('known offline fails on down and honors disabled sound and haptic preferences', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    await button(page.getByTestId('app-toolbar'), '打开设置').click();
    const settings = page.getByRole('dialog', {name:'设置', exact:true});
    await button(settings, '偏好设置').click();
    await settings.getByRole('switch', {name:'识别提示音', exact:true}).click();
    await settings.getByRole('switch', {name:'震动反馈', exact:true}).click();
    await button(settings, '关闭').click();
    await settings.waitFor({state:'hidden'});
    const hold = await touchHold(context, page);
    await status(page, offlineReason);
    await hold.end();
    const observed = await audit(page);
    assert.deepEqual(observed.sounds, []);
    assert.deepEqual(observed.haptics, []);
    assert.equal(observed.microphones, 0);
    assert.equal(receiver.captureCount, 0);
    assert.equal(stream.attempts.length, 0);
    assert.deepEqual(receiver.posts, []);
    const recovery = headerRecovery(page, '检查电脑');
    await recordEvidence('web-offline-silent', page, receiver, timeline, await recoveryLayout(recovery));
    await recovery.tap();
    const connection = page.getByRole('dialog', {name:'电脑连接', exact:true});
    await connection.waitFor();
    const computer = connection.getByTestId('configured-computer');
    const expectComputer = async status => {
      const label = [receiver.binding.deviceName, receiver.binding.address, status].join(' · ');
      await computer.getByRole('radio', {name:label, checked:true}).waitFor();
      assert.equal(await computer.getByTestId('computer-row-name').innerText(), receiver.binding.deviceName);
      assert.equal(await computer.getByTestId('computer-row-address').innerText(), receiver.binding.address);
      assert.equal(await computer.getByTestId('computer-selected-marker').count(), 0);
    };
    await expectComputer('离线');
    await recordEvidence('web-offline-computer-sheet', page, receiver, timeline);
    await button(connection, '关闭').click();
    await connection.waitFor({state:'hidden'});
    await status(page, offlineReason);
    Object.assign(receiver.binding, {online:true, receiveReady:true, applyReady:true});
    await recovery.tap();
    await button(connection, '刷新状态').click();
    await computer.getByTestId('configured-computer-icon').and(computer.locator('[data-status="online"]')).waitFor();
    await expectComputer('在线');
    await button(connection, '关闭').click();
    await connection.waitFor({state:'hidden'});
    await recovery.waitFor({state:'detached'});
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'cloud-computer');
    await headerRecovery(page, receiver.binding.deviceName).waitFor();
    assert.equal(await page.getByTestId('voice-computer-action').count(), 0);
    assertNoRecoverySideEffects(receiver, await audit(page), stream);
    await recordEvidence('web-recovery-online', page, receiver, timeline);
  }, (_context, _page, receiver) => Object.assign(receiver.binding, {online:false, receiveReady:false, applyReady:false}));
});

test('a healthy computer target with missing ASR refuses on touch down before checking focus', async t => {
  await withApp(t, async ({context, page, receiver, timeline}) => {
    await status(page, '识别服务尚未配置');
    const draft = page.getByTestId('draft-pane');
    const originalDraft = await draft.textContent();
    const hold = await touchHold(context, page);
    await status(page, '未开始录音 · 识别服务尚未配置');
    await page.waitForFunction(() => window.focusedDeliveryAudit.sounds.length === 1);
    const blocked = await audit(page);
    assert.deepEqual(blocked.sounds, ['voice-failure']);
    assert.deepEqual(blocked.haptics, [[0, 120, 65, 120]]);
    assertNoRecoverySideEffects(receiver, blocked);
    await recordEvidence('web-paired-asr-unconfigured-held', page, receiver, timeline);
    await hold.end();
    assert.deepEqual((await audit(page)).sounds, blocked.sounds);
    assert.equal(await draft.textContent(), originalDraft);
    assert.equal(await page.getByRole('dialog', {name:'设置', exact:true}).count(), 0);
  });
});

test('practice and voice setup keep their controls, and finalizing keeps the text cancel action', async t => {
  await withApp(t, async app => {
    const {page, context, receiver, timeline} = app;
    await status(page, '识别服务尚未配置');
    const gear = page.getByTestId('cloud-settings').and(button(page, '打开设置'));
    const recovery = page.getByTestId('voice-computer-action');
    await gear.waitFor();
    assert.equal(await recovery.count(), 0);
    await recordEvidence('web-recovery-voice-settings', page, receiver, timeline);
    const practice = await touchHold(context, page);
    await practice.move(95);
    await status(page, '手势练习 · 未录音');
    assert.equal(await recovery.count(), 0);
    assert.equal(await gear.count(), 0);
    await recordEvidence('web-recovery-practice', page, receiver, timeline);
    await practice.end();
    await gear.tap();
    const settings = page.getByRole('dialog', {name:'设置', exact:true});
    await settings.getByRole('button', {name:'语音服务', exact:true, pressed:true}).waitFor();
    assertNoRecoverySideEffects(receiver, await audit(page));
    await button(settings, '关闭').click();
    await settings.waitFor({state:'hidden'});
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'voice-settings');
    const {stream} = await stopStreaming(app);
    try {
      const cancel = button(page, '取消本段');
      await cancel.waitFor();
      assert.equal(await cancel.textContent(), '取消本段');
      assert.equal(await recovery.count(), 0);
      await recordEvidence('web-recovery-waiting-final', page, receiver, timeline);
      await cancel.click();
      await status(page, '已取消本段');
    } finally {
      stream.finish();
    }
    assert.deepEqual(receiver.posts, []);
  });
});

test('a later pairing consumes the old unpaired local choice before that pairing disappears', async t => {
  let active = false;
  await withApp(t, async ({page, context, receiver, timeline, errors}) => {
    await streamAsr(context, timeline, errors);
    await configureAsr(page);
    await button(page.getByTestId('app-toolbar'), '展开右侧设备').click();
    await button(page.getByTestId('device-rail'), '本地文稿').click();
    await page.getByTestId('app-toolbar').getByRole('heading', {name:'本地文稿', exact:true}).waitFor();
    active = true;
    await page.reload();
    await page.getByTestId('app-toolbar').getByRole('heading', {name:'Focused receiver fixture', exact:true}).waitFor();
    await page.getByTestId('device-rail').waitFor({state:'hidden'});
    active = false;
    await page.reload();
    await page.getByText('电脑未配对', {exact:true}).waitFor();
    assert.equal(await page.getByTestId('draft-pane').innerText(), '');
    await button(page.getByTestId('app-toolbar'), '更多操作').click({trial:true});
    await page.getByTestId('voice-pane').press('Enter');
    await status(page, '请先配对电脑，或选择本地文稿。');
    assert.equal((await audit(page)).microphones, 0);
    assert.equal(receiver.captureCount, 0);
  }, (context, _page, receiver) => context.route(origin + '/voice-input/receiver/binding', route => active
    ? route.fulfill({json:receiver.binding}) : route.fulfill({body:'null', contentType:'application/json'})));
});

test('unsafe focused health blocks before capture without recording or redirecting a segment', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    const baseline = {...receiver.target};
    const held = await touchHold(context, page);
    try {
      await status(page, '电脑接收器当前无法安全直写。可选择「本地文稿」录音，再手动粘贴到电脑。');
    } finally {
      await held.end();
    }
    await delay(450);
    assert.equal(receiver.captureCount, 0);
    assert.equal((await audit(page)).microphones, 0);
    assert.equal(stream.attempts.length, 0);
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(receiver.target, baseline);
    assert.equal(receiver.control.text, controlText);
    await recordEvidence('web-unsafe-health', page, receiver, timeline);
  }, (_context, _page, receiver) => {
    Object.assign(receiver.binding, {applyReady:false, reason:'unsafe-focused-target'});
  });
});

test('focus rejection and late proof never acquire the mic; the next valid hold delivers once', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    receiver.beforeCapture = async () => 'NO_EDITABLE_FOCUS';
    const failed = await touchHold(context, page);
    await status(page, '请在 Mac 上聚焦要写入的可编辑输入框。');
    await failed.end();
    await delay(450);
    assert.deepEqual((await audit(page)).sounds, ['voice-failure']);
    await recordEvidence('web-missing-focus', page, receiver, timeline);
    const late = Promise.withResolvers();
    receiver.beforeCapture = () => late.promise;
    const early = await touchHold(context, page);
    await status(page, '正在检查原接收目标…');
    await until(() => receiver.captureCount === 2, 'delayed focus', errors);
    await early.end();
    late.resolve();
    await delay(150);
    const cancelled = await touchHold(context, page);
    await cancelled.cancel();
    const observed = await audit(page);
    assert.equal(observed.microphones, 0);
    assert.deepEqual(observed.sounds, ['voice-failure']);
    assert.equal(stream.attempts.length, 0);
    assert.deepEqual(receiver.posts, []);
    receiver.beforeCapture = async () => undefined;
    const next = await touchHold(context, page);
    await liveCaption(page, stream, errors);
    await next.end();
    await finishStream(page, stream, errors, 0);
    stream.finish();
    await status(page, written);
    checkApplied(receiver, transcript, '前A' + transcript + 'B' + String.fromCharCode(10) + '后');
    assert.equal(receiver.posts.length, 1);
    assert.equal((await audit(page)).microphones, 1);
    await recordEvidence('web-recovered-focus', page, receiver, timeline);
  });
});

test('a focus check held beyond six seconds fails once and ignores the transport reply', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    const late = Promise.withResolvers();
    receiver.beforeCapture = () => late.promise;
    const hold = await touchHold(context, page);
    try {
      await status(page, '正在检查原接收目标…');
      await status(page, offlineReason);
      await recordEvidence('web-focus-check-timeout', page, receiver, timeline);
    } finally {
      late.resolve();
      await hold.end();
    }
    await delay(450);
    const observed = await audit(page);
    assert.deepEqual(observed.sounds, ['voice-failure']);
    assert.equal(observed.microphones, 0);
    assert.equal(stream.attempts.length, 0);
    assert.deepEqual(receiver.posts, []);
  });
});

test('focus lost after microphone start keeps the final available locally without writing to any computer field', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    await configureAsr(page);
    const hold = await touchHold(context, page);
    await liveCaption(page, stream, errors);
    receiver.writeRejection = 'FOCUS_CHANGED';
    await hold.end();
    await finishStream(page, stream, errors, 0);
    stream.finish();
    await status(page, 'Mac 的原输入框、内容或选区已变化。原文已保留。');
    await page.getByTestId('draft-pane').getByText(transcript, {exact:true}).waitFor();
    assert.equal(receiver.captureCount, 1);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 0);
    assert.equal(receiver.target.text, initialText);
    assert.equal(receiver.control.text, controlText);
    assert.ok(!(await audit(page)).captions.includes(written));
    await page.waitForFunction(() => window.focusedDeliveryAudit.sounds.includes('voice-failure'));
    assert.deepEqual((await audit(page)).sounds.filter(x => ['voice-computer','voice-success','voice-failure'].includes(x)), ['voice-failure']);
    await recordEvidence('web-focus-lost-after-capture', page, receiver, timeline);
  });
});

const modelRoute = '/__voice_refinement/mac96';
const fixtureDeployment = {
  id: 'isolated-focused-recovery', revision: 'fixture-v1', credentialRevision: 'fixture-host-v1',
  evidenceRef: 'Browser acceptance fixture', dataPolicy: '隔离浏览器合成测试。',
  service: {location: 'local', endpoint: 'https://model.example.test/v1/chat/completions', modelId: 'fixture-edits',
    contractId: 'chat-completions-json-edits-v1', auth: 'bearer'},
};
const termRaw = '请用马克当格式';
const termFixed = '请用Markdown格式';
const alternateText = '另一个输入框 🟢';

function modelEdit(query, from = '马克当', to = 'Markdown', kind = 'recognition') {
  const start = query.data.inputText.indexOf(from);
  assert.notEqual(start, -1, 'injected edit must reference the test input');
  return {start, end: start + from.length, from, to, kind, reason: 'isolated acceptance input'};
}

function modelEnvelope(query, edits = [], override = {}) {
  return {status: 200, contentType: 'application/json', body: JSON.stringify({model: fixtureDeployment.service.modelId,
    choices: [{finish_reason: 'stop', message: {role: 'assistant', content: JSON.stringify({
      schema: query.schema, identity: query.identity, edits, uncertain: [], ...override,
    })}}]})};
}

// All probe times share a browser performance clock. The gate can deliver an
// already received transport response even after the app has cancelled it.
function installRecoveryProbe({modelRoute, streamUrl}) {
  const probe = window.recoveryProbe = {events: [], held: false, release: null, clipboard: []};
  const log = (event, fields = {}) => probe.events.push({event, ms: performance.now(), ...fields});
  let previousCaption;
  new MutationObserver(() => {
    const text = document.querySelector('[data-testid="voice-transcript-caption"]')?.textContent;
    if (text && text !== previousCaption) log('caption', {text});
    previousCaption = text;
  }).observe(document, {subtree: true, childList: true, characterData: true});
  for (const name of ['pagehide', 'pageshow', 'blur', 'focus', 'visibilitychange']) {
    const target = name === 'visibilitychange' ? document : window;
    target.addEventListener(name, event => {
      if (event.target === target) log(name, {visibility: document.visibilityState});
    });
  }
  navigator.clipboard.writeText = async text => { probe.clipboard.push(text); };
  for (const type of ['pointerup', 'click', 'keydown']) document.addEventListener(type, evt => {
    const el = evt.target.closest('[role="button"], [data-testid="voice-pane"]');
    const name = el?.getAttribute('aria-label') ?? el?.textContent?.trim();
    if (type === 'click' && name === '停止' || type === 'pointerup' && evt.pointerType === 'touch' ||
        type === 'keydown' && evt.key === 'Enter') log(type, {name, pointer: evt.pointerType});
  }, true);
  const info = console.info;
  console.info = (...args) => {
    if (args[0] === '[voice-asr]' && typeof args[1] === 'string') {
      const event = JSON.parse(args[1]);
      if (Number.isFinite(event.releaseToFinalMs)) log('client-final-ready', event);
    }
    return info.apply(console, args);
  };
  const WebSocketImpl = window.WebSocket;
  window.WebSocket = class extends WebSocketImpl {
    constructor(...args) {
      super(...args);
      if (String(args[0]) === streamUrl) this.addEventListener('message', evt => {
        const frame = JSON.parse(evt.data);
        log(frame.is_final ? 'asr-final' : 'asr-partial', {attemptId: frame.wav_name, text: frame.text});
        if (frame.is_final && probe.replayFinal && this.onmessage) {
          const onmessage = this.onmessage;
          setTimeout(() => {
            log('asr-final-handler-replay', {attemptId: frame.wav_name, text: frame.text, readyState: this.readyState});
            onmessage.call(this, new MessageEvent('message', {data: evt.data}));
          }, 0);
        }
      });
    }
  };
  const fetchImpl = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== location.origin || ![modelRoute, '/voice-input/receiver/exchange'].includes(url.pathname)) {
      return fetchImpl(input, init);
    }
    const body = init?.body && JSON.parse(init.body);
    const model = url.pathname === modelRoute;
    const type = model ? body ? 'model-post' : 'deployment-get' : 'exchange';
    const ref = model ? body ? JSON.parse(body.messages[1].content).identity : {} : {
      exchangeId: body?.attemptId, method: body?.method, path: body?.route, deliveryId: body?.body?.deliveryId};
    log(type + '-start', ref);
    if (type === 'model-post') init.signal.addEventListener('abort', () => log('model-abort', ref), {once: true});
    try {
      const response = await fetchImpl(input, init);
      const receipt = !model && (await response.clone().json()).receipt;
      log(type + '-response', {...ref, status: response.status, state: receipt?.state, applyStatus: receipt?.applyStatus});
      if (type === 'model-post' && probe.held) {
        probe.held = false;
        await new Promise(resolve => { probe.release = resolve; });
        probe.release = null;
        log('model-late-release', ref);
      }
      return response;
    } catch (error) {
      log(type + '-error', {...ref, error: error.name});
      throw error;
    }
  };
}

async function openAutomatic(page, {selectDeployment = false} = {}) {
  await button(page.getByTestId('app-toolbar'), '打开设置').click();
  const settings = page.getByRole('dialog', {name: '设置', exact: true});
  await settings.getByLabel('文字整理', {exact: true}).click();
  if (selectDeployment) {
    await button(settings, '独立文本模型服务').click();
    await settings.getByLabel('模型服务', {exact: true}).selectOption('mac96');
    await button(settings, '保存整理设置').click();
    await settings.getByText('已保存整理设置。', {exact: true}).waitFor();
  }
  await button(settings, '电脑直写时自动修复').click();
  return {settings, toggle: settings.getByTestId('refinement-automatic-switch')};
}

async function withRecovery(t, run, {enabled = true} = {}) {
  const model = {calls: [], reply: query => modelEnvelope(query, [modelEdit(query)])};
  let bundle;
  const fieldsPage = await browser.newPage({viewport: {width: 590, height: 440}});
  try {
    await withApp(t, async app => {
      await configureAsr(app.page, streamUrl);
      if (enabled) {
        const {settings, toggle} = await openAutomatic(app.page, {selectDeployment: true});
        await toggle.click();
        await button(settings, '授权并启用自动修复').click();
        assert.equal(await toggle.isChecked(), true);
        await button(settings, '关闭').click();
      }
      assert.equal(model.calls.length, 0, 'no model POST during setup');
      if (bundle) model.bundle = await bundle;
      await run({...app, model});
    }, async (context, page, receiver, errors) => {
      await installBrowserFields(fieldsPage, receiver);
      await context.addInitScript(installRecoveryProbe, {modelRoute, streamUrl});
      if (evidence) bundle = page.waitForResponse(response => {
        const path = new URL(response.url()).pathname;
        return path.endsWith('.bundle') || (path.startsWith('/_expo/static/js/web/index-') && path.endsWith('.js'));
      })
        .then(async response => {
          const bytes = await response.body();
          return {url: response.url(), sha256: sha256(bytes), bytes: bytes.length};
        });
      async function handleModel(route) {
        if (route.request().method() === 'GET') return route.fulfill({json: fixtureDeployment});
        const request = route.request();
        assert.equal(request.method(), 'POST');
        assert.equal(request.headers()['x-voice-refinement-purpose'], 'focused-voice-refinement');
        assert.equal(request.headers().authorization, undefined);
        const body = request.postDataJSON();
        assert.equal(body.model, fixtureDeployment.service.modelId);
        assert.deepEqual(body.messages.map(msg => msg.role), ['system', 'user']);
        const query = JSON.parse(body.messages[1].content);
        assert.deepEqual(Object.keys(query).sort(), ['data', 'identity', 'schema']);
        assert.deepEqual(Object.keys(query.identity).sort(), ['attemptId', 'profileVersion', 'segmentId']);
        assert.equal(query.identity.profileVersion, fixtureDeployment.revision);
        const {rawText, formatIntent} = query.data;
        assert.deepEqual(query.data, {rawText, inputText: rawText, locale: 'mixed', formatIntent,
          allowed: ['recognition', 'filler', 'repetition', 'self-correction', 'punctuation'], context: '', userHint: '', terms: []});
        const row = {query};
        model.calls.push(row);
        const result = await model.reply(query);
        row.reply = result;
        if (result === 'disconnect') return route.abort('connectionreset');
        await route.fulfill({json: result});
      }
      await context.route(origin + modelRoute, route => handleModel(route).catch(async error => {
        errors.push(error);
        await route.abort().catch(() => {});
      }));
    });
  } finally { await fieldsPage.close(); }
}

async function startRecoveryTake(app, raw, {mode = 'hold', format = 'plain', pendingSegmentId} = {}) {
  const {page, context, receiver, model, timeline, errors} = app;
  const prefix = raw.slice(0, 2);
  const before = {model: model.calls.length, posts: receiver.posts.length, fields: await receiver.fields.read()};
  const stream = await streamAsr(context, timeline, errors);
  const hold = mode === 'hold' ? await touchHold(context, page, page.getByTestId('gesture-handle')) : null;
  if (!hold) await page.getByTestId('voice-pane').press('Enter');
  await until(() => stream.frames >= 2, 'PCM after original focus capture', errors);
  stream.reply(prefix);
  await status(page, prefix.trim());
  if (format === 'h2') {
    await hold.move(0, -48);
    await page.getByTestId('gesture-candidate').getByText(/^H2/).waitFor();
  }
  assert.equal(model.calls.length, before.model);
  const concurrentPosts = receiver.posts.slice(before.posts);
  if (pendingSegmentId && concurrentPosts.length) {
    assert.deepEqual(concurrentPosts.map(wire => wire.segmentId), [pendingSegmentId]);
  } else {
    assert.deepEqual(concurrentPosts, []);
  }
  assert.deepEqual(await receiver.fields.read(), before.fields);
  return {raw, mode, format, hold, before, attemptId: stream.id, async finish() {
    if (hold) await hold.end(); else await button(page, '停止').click();
    await until(() => stream.stopped, 'ASR stop marker', errors);
    stream.reply(raw.slice(2), true); // The helper sends the identical terminal frame twice.
  }};
}

async function recoveryEvidence(name, app, details = {}) {
  if (!evidence) return;
  const {receiver, page, model} = app;
  await mkdir(evidence, {recursive: true});
  const [fields, probe, draft, ui] = await Promise.all([receiver.fields.read(),
    page.evaluate(() => ({events: window.recoveryProbe.events, clipboard: window.recoveryProbe.clipboard})),
    page.getByTestId('draft-pane').innerText(), audit(page)]);
  const record = {name, origin, browser: browser.version(), build: model.bundle, inferenceCount: 0, modelCalls: model.calls,
    originalField: initialText, alternateField: alternateText, controlField: controlText, fields, draft, ui, ...probe,
    captures: receiver.captureLog, posts: receiver.posts, receipts: receiver.receiptEvents,
    writes: receiver.writes.map(({wire, receipt}) => ({wire, receipt})), undo: receiver.undoWrites,
    queries: receiver.queries, ...details};
  await Promise.all([page.screenshot({path: join(evidence, name + '-app.png')}),
    receiver.fields.page.screenshot({path: join(evidence, name + '-fields.png')}),
    writeFile(join(evidence, name + '.json'), JSON.stringify(record, null, 2) + '\n')]);
}

async function checkRecoveryWrite(app, take, payload, calls = 1) {
  const {before} = take;
  await status(app.page, written);
  const original = before.fields.original;
  const expected = original.text.slice(0, original.start) + payload + original.text.slice(original.end);
  checkApplied(app.receiver, payload, expected);
  const fields = await app.receiver.fields.read();
  assert.equal(fields.original.text, expected);
  assert.equal(fields.alternate.text, alternateText);
  assert.equal(fields.control.text, controlText);
  assert.equal(fields.changes.length, before.fields.changes.length + 1);
  assert.equal(app.receiver.posts.length, before.posts + 1);
  assert.equal(app.model.calls.length, before.model + calls);
  const wire = app.receiver.posts.at(-1);
  if (calls) {
    const {query} = app.model.calls.at(-1);
    assert.equal(query.data.rawText, take.raw);
    assert.equal(query.data.formatIntent, take.format);
    assert.equal(query.identity.attemptId, take.attemptId);
    assert.equal(query.identity.segmentId, wire.segmentId);
  }
  assert.equal(fields.changes.at(-1).deliveryId, wire.deliveryId);
  return wire;
}

test('AR06 corrected heading, independent LF and same-ID undo preserve the selection and the independent fields', async t => {
  await withRecovery(t, async app => {
    const {page, receiver} = app;
    const take = await startRecoveryTake(app, termRaw, {format: 'h2'});
    await recoveryEvidence('ar06-recording', app, {raw: take.raw, mode: take.mode});
    await take.finish();
    const payload = '## ' + termFixed + '\n';
    const wire = await checkRecoveryWrite(app, take, payload);
    await recoveryEvidence('ar06-corrected', app);
    await button(await openMore(page), '换行').tap();
    await status(page, newlineDone);
    checkApplied(receiver, '\n', '前A' + payload + '\nB\n后');
    assert.equal(receiver.posts[1].kind, 'newline');
    await recoveryEvidence('ar06-lf', app);
    await button(await openMore(page), '撤销上一句').press('Enter');
    await status(page, undone);
    checkUndo(receiver, wire, '前A旧\nB\n后');
    const fields = await receiver.fields.read();
    assert.equal(fields.original.text, '前A旧\nB\n后');
    assert.equal(fields.control.text, controlText);
    assert.equal(fields.alternate.text, alternateText);
    assert.deepEqual(fields.changes.map(x => x.kind), ['segment', 'newline', 'undo']);
    assert.equal(receiver.captureCount, 2);
    assert.equal(receiver.posts.length, 2);
    assert.equal(app.model.calls.length, 1);
    await recoveryEvidence('ar06-undo', app);
  });
});

const protectedSentence = '🚀 请用马克当格式，不要改 12.5%，保留 `git status` 和 /tmp/item.md 及 **标题**。';
const ambiguous = '同事马可当今天请假，他说「原文件」，确实说了 ts，真的、真的。';
const protectionCases = [
  {id: 'mixed', raw: protectedSentence, edits: q => [modelEdit(q)], expected: protectedSentence.replace('马克当', 'Markdown')},
  {id: 'keep', raw: ambiguous, edits: () => [], expected: ambiguous},
  {id: 'missing', raw: '把部署说明放到ts文档里先别覆盖源文件', edits: () => [], expected: '把部署说明放到ts文档里先别覆盖源文件'},
  {id: 'stutter', raw: '先先把文档打开。', edits: q => [modelEdit(q, '先先', '先', 'repetition')], expected: '先把文档打开。'},
  {id: 'self-correction', raw: '先把它放在首页，不对，放到设置。', edits: q => [modelEdit(q, q.data.rawText, '把它放到设置。', 'self-correction')], expected: '把它放到设置。'},
  ...[['number', '12.5', '10.5'], ['negation', '不要', '需要'], ['code', 'status', 'reset'],
      ['path', 'item', 'note'], ['markdown', '**', '__']].map(([id, from, to]) => ({
    id, raw: protectedSentence, edits: q => [modelEdit(q), modelEdit(q, from, to)], expected: protectedSentence,
  })),
  {id: 'offset', raw: protectedSentence, edits: q => [{...modelEdit(q), end: q.data.inputText.length + 1}], expected: protectedSentence},
];
for (const c of protectionCases) {
  test('AR03 guarded edits ' + c.id, async t => {
    await withRecovery(t, async app => {
      app.model.reply = q => modelEnvelope(q, c.edits(q));
      const take = await startRecoveryTake(app, c.raw, {mode: 'stop'});
      await take.finish();
      await checkRecoveryWrite(app, take, c.expected);
      const {settings} = await openAutomatic(app.page);
      const recent = await settings.getByText(/最近自动修复请求 ·/).innerText();
      const valid = ['mixed', 'keep', 'missing', 'stutter', 'self-correction'].includes(c.id);
      assert.ok(recent.includes(valid ? '已完成自动修复检查' : '未能取得有效模型响应'), recent);
      await button(settings, '关闭').click();
      await recoveryEvidence('ar03-' + c.id, app, {raw: c.raw, expectedPayload: c.expected, clientCheck: recent, mode: take.mode});
    });
  });
}

for (const [name, reply] of [
  ['off', null], ['unavailable', () => ({status: 503, contentType: 'application/json', body: '{}'})],
  ['network', () => 'disconnect'], ['schema', () => ({status: 200, contentType: 'application/json', body: '{'})],
]) {
  test('AR04 original fallback ' + name, async t => {
    await withRecovery(t, async app => {
      app.model.reply = reply;
      const take = await startRecoveryTake(app, termRaw, {mode: 'stop'});
      await take.finish();
      await checkRecoveryWrite(app, take, termRaw, reply ? 1 : 0);
      await recoveryEvidence('ar04-' + name, app, {mode: take.mode, raw: termRaw});
    }, {enabled: !!reply});
  });
}

test('AR04 401 revokes the original grant before the next recording', async t => {
  await withRecovery(t, async app => {
    app.model.reply = () => ({status: 401, contentType: 'application/json', body: '{}'});
    const first = await startRecoveryTake(app, termRaw);
    await first.finish();
    await checkRecoveryWrite(app, first, termRaw);
    const {settings, toggle} = await openAutomatic(app.page);
    const checked = await toggle.isChecked();
    await recoveryEvidence('ar04-auth-first', app, {checkedAfter401: checked});
    await button(settings, '关闭').click();
    await app.page.reload();
    await app.page.getByTestId('draft-pane').getByText(termRaw, {exact: true}).waitFor();
    await status(app.page, '按住说话，拖动选格式');
    const reopened = await openAutomatic(app.page);
    const checkedOnReload = await reopened.toggle.isChecked();
    await button(reopened.settings, '关闭').click();
    await reopened.settings.waitFor({state: 'hidden'});
    const second = await startRecoveryTake(app, termRaw, {mode: 'stop'});
    await second.finish();
    await status(app.page, written);
    await recoveryEvidence('ar04-auth', app, {checkedAfter401: checked, checkedOnReload, secondPostCount: app.model.calls.length - 1});
    assert.equal(checked, false, '401 requires fresh deployment authorization');
    assert.equal(checkedOnReload, false, 'reopening the saved document must keep the grant revoked');
    await checkRecoveryWrite(app, second, termRaw, 0);
  });
});

test('AR04 timeout and AR05 stale model envelope during deliberate same-content repetitions', async t => {
  await withRecovery(t, async app => {
    const {page, model, receiver} = app;
    await page.evaluate(() => { window.recoveryProbe.held = true; window.recoveryProbe.replayFinal = true; });
    const slow = await startRecoveryTake(app, termRaw);
    await slow.finish();
    await page.waitForFunction(() => typeof window.recoveryProbe.release === 'function');
    const w1 = await checkRecoveryWrite(app, slow, termRaw);
    const lateEnvelope = model.calls[0].reply;
    // The second HTTP request gets the exact envelope of the first, with the old identity.
    // An ordinary HTTP request resolves only once; the transport gate exercises the other
    // possible race, an ignored old request completing during the next live caption.
    model.reply = () => lateEnvelope;
    const next = await startRecoveryTake(app, termRaw, {mode: 'stop'});
    await page.evaluate(() => window.recoveryProbe.release());
    await page.waitForFunction(() => window.recoveryProbe.events.some(e => e.event === 'model-late-release'));
    assert.equal(receiver.posts.length, 1);
    await status(page, termRaw.slice(0, 2));
    await recoveryEvidence('ar05-late-during-new-caption', app);
    await next.finish();
    const w2 = await checkRecoveryWrite(app, next, termRaw);
    model.reply = q => modelEnvelope(q, [modelEdit(q)]);
    const repeated = await startRecoveryTake(app, termRaw);
    await repeated.finish();
    const w3 = await checkRecoveryWrite(app, repeated, termFixed);
    assert.deepEqual(receiver.posts.map(w => w.sequence), [1, 2, 3]);
    for (const key of ['deliveryId', 'segmentId', 'invocationId']) assert.equal(new Set([w1[key], w2[key], w3[key]]).size, 3);
    assert.equal(new Set(model.calls.map(c => c.query.identity.attemptId)).size, 3);
    const replayIds = await page.evaluate(() => window.recoveryProbe.events.filter(e => e.event === 'asr-final-handler-replay').map(e => e.attemptId));
    assert.deepEqual([...new Set(replayIds)], [slow.attemptId, next.attemptId, repeated.attemptId]);
    await recoveryEvidence('ar05-replay', app);
  });
});

async function interruptModelInBackground(page, trigger, segmentId) {
  await status(page, '正在修复');
  const start = await page.evaluate(trigger => {
    const index = window.recoveryProbe.events.length;
    if (trigger === 'visibilitychange') {
      Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'hidden'});
      Object.defineProperty(document, 'hidden', {configurable: true, value: true});
      document.dispatchEvent(new Event('visibilitychange'));
    } else if (trigger === 'pagehide') window.dispatchEvent(new PageTransitionEvent('pagehide'));
    else window.dispatchEvent(new FocusEvent('blur'));
    return index;
  }, trigger);
  await page.waitForFunction(id => window.recoveryProbe.events.some(e => e.event === 'model-abort' && e.segmentId === id), segmentId);
  await page.evaluate(trigger => {
    if (trigger === 'visibilitychange') {
      delete document.visibilityState;
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    } else if (trigger === 'pagehide') window.dispatchEvent(new PageTransitionEvent('pageshow'));
    else window.dispatchEvent(new FocusEvent('focus'));
  }, trigger);
  await nextRecoveryPaint(page);
  const lifecycle = await page.evaluate(index => window.recoveryProbe.events.slice(index)
    .filter(e => ['visibilitychange', 'pagehide', 'pageshow', 'blur', 'focus'].includes(e.event))
    .map(e => [e.event, e.visibility]), start);
  const resumed = {visibilitychange: 'visibilitychange', pagehide: 'pageshow', blur: 'focus'};
  assert.deepEqual(lifecycle, [[trigger, trigger === 'visibilitychange' ? 'hidden' : 'visible'], [resumed[trigger], 'visible']]);
}

// Allow React and mutation observers to publish any change before inspecting
// the visible caption. No new recording or other UI action advances the state.
function nextRecoveryPaint(page) {
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test('AR05 swipe cancel and background during model wait, followed by a fresh proved recording', async t => {
  await withRecovery(t, async app => {
    const {page, model, receiver} = app;
    const cancelled = await startRecoveryTake(app, '取消本次');
    await cancelled.hold.move(-110);
    await page.getByTestId('gesture-candidate').getByLabel(/松手取消/).waitFor();
    await cancelled.hold.end();
    await status(page, '已取消本段');
    assert.equal(model.calls.length, 0);
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(await receiver.fields.read(), cancelled.before.fields);
    await recoveryEvidence('ar05-swipe-cancel', app);

    await page.evaluate(() => { window.recoveryProbe.held = true; });
    const interrupted = await startRecoveryTake(app, termRaw, {mode: 'stop'});
    await interrupted.finish();
    await page.waitForFunction(() => typeof window.recoveryProbe.release === 'function');
    const interruptedId = model.calls[0].query.identity.segmentId;
    await interruptModelInBackground(page, 'visibilitychange', interruptedId);
    await page.getByTestId('draft-pane').getByText(termRaw, {exact: true}).waitFor();
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(await receiver.fields.read(), interrupted.before.fields);
    const restoredCaption = await caption(page).innerText();
    await recoveryEvidence('ar05-background', app, {restoredCaption, interruptedId});
    const fresh = await startRecoveryTake(app, '下一段请用马克当格式');
    const beforeLateReply = await page.evaluate(() => window.recoveryProbe.events.length);
    await page.evaluate(() => window.recoveryProbe.release());
    await page.waitForFunction(() => window.recoveryProbe.events.some(e => e.event === 'model-late-release'));
    await nextRecoveryPaint(page);
    const afterLateReply = await caption(page).innerText();
    const changesAfterLateReply = await page.evaluate(start => window.recoveryProbe.events.slice(start)
      .filter(e => e.event === 'caption').map(e => e.text), beforeLateReply);
    assert.equal(afterLateReply, '下一');
    assert.deepEqual(changesAfterLateReply, []);
    assert.equal(model.calls.length, 1, 'the new partial produced no model request');
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(await receiver.fields.read(), interrupted.before.fields);
    await recoveryEvidence('ar05-resumed-caption', app, {afterLateReply, changesAfterLateReply, interruptedId, freshAttemptId: fresh.attemptId});
    await fresh.finish();
    const wire = await checkRecoveryWrite(app, fresh, '下一段请用Markdown格式');
    assert.equal(model.calls.length, 2);
    assert.notEqual(interruptedId, wire.segmentId);
    assert.equal(wire.invocationId, receiver.captureLog.at(-1).id);
    assert.equal(await page.getByTestId('draft-pane').innerText(), termRaw + ' ' + fresh.raw);
    await recoveryEvidence('ar05-resumed', app, {restoredCaption, afterLateReply, interruptedId, freshAttemptId: fresh.attemptId});
    assert.equal(restoredCaption, '已保存到本地文稿');
  });
});

test('AR05 returning to the saved original clears the interrupted model status without starting another take', async t => {
  for (const trigger of ['pagehide', 'blur']) await withRecovery(t, async app => {
    const {page, receiver, model} = app;
    await page.evaluate(() => { window.recoveryProbe.held = true; });
    const take = await startRecoveryTake(app, termRaw, {mode: 'stop'});
    await take.finish();
    await page.waitForFunction(() => typeof window.recoveryProbe.release === 'function');
    await interruptModelInBackground(page, trigger, model.calls[0].query.identity.segmentId);
    const restoredCaption = await caption(page).innerText();
    await page.evaluate(() => window.recoveryProbe.release());
    await page.waitForFunction(() => {
      const release = window.recoveryProbe.events.find(e => e.event === 'model-late-release');
      return release && performance.now() - release.ms >= 2400;
    });
    const observedAtMs = await page.evaluate(() => performance.now());
    const idleCaption = await caption(page).innerText();
    assert.equal(await page.getByTestId('draft-pane').innerText(), take.raw);
    assert.equal(model.calls.length, 1);
    assert.deepEqual(receiver.posts, []);
    assert.deepEqual(await receiver.fields.read(), take.before.fields);
    const name = trigger === 'pagehide' ? 'ar05-background-idle' : 'ar05-background-idle-blur';
    await recoveryEvidence(name, app, {trigger, observedAtMs, restoredCaption, idleCaption});
    assert.equal(restoredCaption, '已保存到本地文稿');
    assert.equal(idleCaption, '已保存到本地文稿');
  });
});

for (const variant of ['focus', 'caret', 'readonly', 'restart']) {
  test('AR06 invalid recording lease ' + variant + ' keeps a copyable original then permits only a fresh write', async t => {
    await withRecovery(t, async app => {
      const {page, receiver, model} = app;
      const take = await startRecoveryTake(app, termRaw, {format: 'h2'});
      const fields = receiver.fields;
      if (variant === 'focus') await fields.page.locator('#alternate').focus();
      if (variant === 'caret') await fields.page.locator('#original').evaluate(el => el.setSelectionRange(0, 0));
      if (variant === 'readonly') await fields.page.locator('#original').evaluate(el => { el.readOnly = true; });
      if (variant === 'restart') receiver.expireCaptures();
      const afterFault = await fields.read();
      await take.finish();
      await status(page, 'Mac 的原输入框、内容或选区已变化。原文已保留。');
      assert.deepEqual(await fields.read(), afterFault);
      assert.equal(receiver.captureCount, 1);
      assert.equal(receiver.writes.length, 0);
      assert.equal(receiver.posts.length, 1);
      assert.equal(model.calls.length, 1);
      assert.equal(receiver.rejections[0].deliveryId, receiver.posts[0].deliveryId);
      assert.equal(receiver.rejections[0].applyStatus, 'REJECTED');
      assert.equal(receiver.rejections[0].state, 'NOT_APPLIED');
      assert.equal(receiver.posts[0].invocationId, receiver.captureLog[0].id);
      await button(await openMore(page), '复制全文').click();
      await page.waitForFunction(() => window.recoveryProbe.clipboard.length === 1);
      assert.equal(await page.evaluate(() => window.recoveryProbe.clipboard[0]), '## ' + termRaw + '\n');
      await recoveryEvidence('ar06-' + variant, app, {afterFault, mode: take.mode, format: take.format});
      await fields.page.locator('#original').evaluate((el, selection) => {
        el.readOnly = false;
        el.focus();
        el.setSelectionRange(selection.start, selection.end);
      }, take.before.fields.original);
      // Reopen SQLite from the same browser profile and keep the receiver's persistent ledger.
      await page.reload();
      await page.getByTestId('draft-pane').getByText(termRaw, {exact: true}).waitFor();
      assert.equal(receiver.posts.length, 1);
      assert.equal(model.calls.length, 1);
      const fresh = await startRecoveryTake(app, termRaw, {mode: 'stop'});
      await fresh.finish();
      const wire = await checkRecoveryWrite(app, fresh, termFixed);
      assert.notEqual(wire.deliveryId, receiver.rejections[0].deliveryId);
      assert.equal(receiver.writes.length, 1);
      await recoveryEvidence('ar06-' + variant + '-restored', app);
    });
  });
}

function receivedOnly(entry) {
  const {appliedAnchor: _anchor, ...receipt} = entry.receipt;
  return {...receipt, state: 'RECEIVED', applyStatus: 'NOT_REQUESTED', revision: 1};
}

test('AR06 lost proof, offline original-ID lookup and explicit reconciliation after reload', async t => {
  await withRecovery(t, async app => {
    const {page, receiver, errors} = app;
    const take = await startRecoveryTake(app, termRaw, {mode: 'stop'});
    receiver.postReceipt = receivedOnly;
    // Disconnect only the receiver's receipt lookup after its single proved write.
    receiver.beforeQuery = async () => { receiver.offline = true; };
    await take.finish();
    await until(() => receiver.queries.length === 1, 'automatic lookup after unproved POST', errors);
    await status(page, '电脑结果待查，已保留原投递。');
    assert.ok(!(await audit(page)).captions.includes(written));
    const [wire] = receiver.posts;
    checkApplied(receiver, termFixed, '前A' + termFixed + 'B\n后');
    assert.deepEqual(receiver.queries, [wire.deliveryId]);
    await recoveryEvidence('ar06-offline-pending', app);
    receiver.expireCaptures();
    receiver.offline = false;
    receiver.beforeQuery = async () => {};
    await receiver.fields.page.locator('#alternate').focus();
    const baseline = await receiver.fields.read();
    await page.reload();
    await page.getByTestId('draft-pane').getByText(termRaw, {exact: true}).waitFor();
    await button(await openMore(page), '查看投递').click();
    const delivery = moreMenu(page);
    await button(delivery, '查询原投递').click();
    await delivery.waitFor({state:'hidden'});
    await status(page, written);
    assert.deepEqual(receiver.queries, [wire.deliveryId, wire.deliveryId]);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 1);
    assert.equal(app.model.calls.length, 1);
    assert.deepEqual(await receiver.fields.read(), baseline);
    assert.deepEqual(receiver.receiptEvents.map(r => r.deliveryId), [wire.deliveryId, wire.deliveryId, wire.deliveryId]);
    await recoveryEvidence('ar06-offline-reconciled', app);
  });
});

test('AR05 the next touch can record and cancel before the previous model reply', async t => {
  await withRecovery(t, async app => {
    const {page, context, receiver, model, timeline, errors} = app;
    await page.evaluate(() => { window.recoveryProbe.held = true; });
    const first = await startRecoveryTake(app, termRaw);
    await first.finish();
    await page.waitForFunction(() => typeof window.recoveryProbe.release === 'function');
    const stream = await streamAsr(context, timeline, errors);
    const next = await touchHold(context, page, page.getByTestId('gesture-handle'));
    // Keep the original answer pending while attempting the next capture. Either
    // the second mic opens or the first request reaches its real timeout.
    await until(() => stream.frames >= 2 || receiver.posts.length > 0, 'second recording or timeout fallback', errors);
    const secondStarted = stream.frames >= 2 && receiver.posts.length === 0;
    if (secondStarted) {
      stream.reply('下一');
      await status(page, '下一');
      await next.move(-110);
      await page.getByTestId('gesture-candidate').getByLabel(/松手取消/).waitFor();
    }
    await next.end();
    // Release the old transport only after its deadline. The second recording
    // can be cancelled regardless of the first take's remaining model budget.
    await until(() => receiver.writes.length === 1, 'the only completed recording writes', errors);
    await page.evaluate(() => window.recoveryProbe.release());
    await page.waitForFunction(() => window.recoveryProbe.events.some(e => e.event === 'model-late-release'));
    const [wire] = receiver.posts;
    await page.waitForFunction(id => window.recoveryProbe.events.some(e => e.event === 'exchange-response' &&
      e.deliveryId === id && e.state === 'APPLIED' && e.applyStatus === 'PROVED'), wire.deliveryId);
    assert.equal(model.calls.length, 1);
    await recoveryEvidence('ar05-overlap', app, {secondStarted, secondFrames: stream.frames, secondAttemptId: stream.id});
    assert.equal(secondStarted, true, 'a pending model reply blocked the next recording attempt');
    assert.equal(receiver.captureCount, 2);
    assert.equal(receiver.posts.length, 1);
    assert.equal(wire.segmentId, model.calls[0].query.identity.segmentId);
    checkApplied(receiver, termRaw, '前A' + termRaw + 'B\n后');
  });
});

test('AR05 two normal stops queue in order and an expired second final never posts to the model', async t => {
  await withRecovery(t, async app => {
    const {page, model, receiver, errors} = app;
    const allowFirstWrite = Promise.withResolvers();
    receiver.beforeWrite = () => allowFirstWrite.promise;
    model.reply = query => modelEnvelope(query);
    try {
      await page.evaluate(() => { window.recoveryProbe.held = true; });
      const first = await startRecoveryTake(app, termRaw);
      await first.finish();
      await page.waitForFunction(() => typeof window.recoveryProbe.release === 'function');
      const firstId = model.calls[0].query.identity.segmentId;
      const second = await startRecoveryTake(app, '再用马克当格式', {mode: 'stop', pendingSegmentId: firstId});
      // Let the first take's real deadline expire during the second recording.
      // The receiver holds that POST before mutation until the second final also expires.
      await until(() => receiver.posts.length === 1, 'prior segment POST while the second take is recording', errors);
      assert.deepEqual(receiver.posts.map(wire => wire.segmentId), [firstId]);
      assert.equal(model.calls.length, 1);
      assert.deepEqual(await receiver.fields.read(), second.before.fields);
      await status(page, '再用');
      await recoveryEvidence('ar05-queue-prior-post', app, {firstAttemptId: first.attemptId, secondAttemptId: second.attemptId});
      await second.finish();
      await page.waitForFunction(() => window.recoveryProbe.events.filter(e => e.event === 'client-final-ready').length === 2);
      assert.equal(model.calls.length, 1);
      assert.deepEqual(receiver.posts.map(wire => wire.segmentId), [firstId]);
      await page.evaluate(() => window.recoveryProbe.release());
      // The first delivery owns the queue until its receiver returns. Both takes
      // captured the same original selection; only the first can still replace it.
      await page.waitForFunction(() => {
        const latest = window.recoveryProbe.events.filter(e => e.event === 'client-final-ready').at(-1);
        return performance.now() - latest.ms >= 2400;
      });
      allowFirstWrite.resolve();
      await status(page, 'Mac 的原输入框、内容或选区已变化。原文已保留。');
      assert.deepEqual(receiver.posts.map(w => w.sequence), [1, 2]);
      assert.deepEqual(receiver.posts.map(w => w.payload), [termRaw, second.raw]);
      assert.deepEqual(receiver.posts.map(w => w.invocationId), receiver.captureLog.map(c => c.id));
      assert.equal(model.calls.length, 1, 'queue time consumes the second final’s whole model budget');
      assert.equal(model.calls[0].query.identity.attemptId, first.attemptId);
      assert.notEqual(first.attemptId, second.attemptId);
      assert.notEqual(receiver.posts[0].deliveryId, receiver.posts[1].deliveryId);
      assert.equal(receiver.writes.length, 1);
      checkApplied(receiver, termRaw, '前A' + termRaw + 'B\n后');
      assert.equal(receiver.rejections.length, 1);
      assert.equal(receiver.rejections[0].deliveryId, receiver.posts[1].deliveryId);
      assert.equal(receiver.rejections[0].reason, 'FOCUS_CHANGED');
      assert.equal((await receiver.fields.read()).changes.length, 1);
      assert.equal(await page.getByTestId('draft-pane').innerText(), termRaw + ' ' + second.raw);
      await recoveryEvidence('ar05-queue-expired', app, {firstAttemptId: first.attemptId, secondAttemptId: second.attemptId});
    } finally { allowFirstWrite.resolve(); }
  });
});

test('AR04 unresponsive model network releases the only original write at the deadline', async t => {
  await withRecovery(t, async app => {
    const gate = Promise.withResolvers();
    app.model.reply = async q => { await gate.promise; return modelEnvelope(q, [modelEdit(q)]); };
    try {
      const take = await startRecoveryTake(app, termRaw, {mode: 'stop'});
      await take.finish();
      await checkRecoveryWrite(app, take, termRaw);
      assert.equal(app.model.calls[0].reply, undefined, 'no model reply before original write');
      gate.resolve();
      await until(() => !!app.model.calls[0].reply, 'the server eventually prepared the late edit', app.errors);
      await app.page.waitForFunction(() => window.recoveryProbe.events.some(e => e.event === 'model-post-error'));
      assert.equal((await app.receiver.fields.read()).changes.length, 1);
      await recoveryEvidence('ar04-no-response', app);
    } finally { gate.resolve(); }
  });
});

test('AR04 switch off in flight discards the held result and the next recording sends no model POST', async t => {
  await withRecovery(t, async app => {
    const {page, receiver} = app;
    await page.evaluate(() => { window.recoveryProbe.held = true; });
    const take = await startRecoveryTake(app, termRaw);
    await take.finish();
    await page.waitForFunction(() => typeof window.recoveryProbe.release === 'function');
    const {settings, toggle} = await openAutomatic(page);
    assert.equal(receiver.posts.length, 0, 'settings reached while the original response is still pending');
    await toggle.click();
    assert.equal(await toggle.isChecked(), false);
    await button(settings, '关闭').click();
    await checkRecoveryWrite(app, take, termRaw);
    await page.evaluate(() => window.recoveryProbe.release());
    await page.waitForFunction(() => window.recoveryProbe.events.some(e => e.event === 'model-late-release'));
    const next = await startRecoveryTake(app, termRaw, {mode: 'stop'});
    await next.finish();
    await checkRecoveryWrite(app, next, termRaw, 0);
    await recoveryEvidence('ar04-revoked', app);
  });
});

for (const variant of ['changed-focus', 'edited-range']) {
  test('AR06 unsafe undo ' + variant + ' preserves both fields and the proved voice write', async t => {
    await withRecovery(t, async app => {
      const {page, receiver} = app;
      const take = await startRecoveryTake(app, termRaw);
      await take.finish();
      const wire = await checkRecoveryWrite(app, take, termFixed);
      if (variant === 'changed-focus') await receiver.fields.page.locator('#alternate').focus();
      else await receiver.fields.page.locator('#original').fill('手工改写已证明的范围');
      const edited = await receiver.fields.read();
      await button(await openMore(page), '撤销上一句').click();
      await status(page, variant === 'changed-focus' ? '请在 Mac 上回到上一句写入的原输入框。' : '无法验证上一句的原输入框和写入范围。');
      assert.deepEqual(await receiver.fields.read(), edited);
      assert.equal(receiver.writes.length, 1);
      assert.equal(receiver.undoPosts.length, 1);
      assert.equal(receiver.undoWrites.length, 0);
      assert.equal(receiver.undoPosts[0].deliveryId, wire.deliveryId);
      assert.equal(receiver.receiptEvents.at(-1).receipt.state, 'NOT_APPLIED');
      await recoveryEvidence('ar06-undo-' + variant, app, {afterFault: edited});
    });
  });
}

test('AR06 disconnect before admission keeps both fields untouched through reconnect and original-ID lookup', async t => {
  await withRecovery(t, async app => {
    const {page, receiver, errors} = app;
    const take = await startRecoveryTake(app, termRaw, {format: 'h2'});
    receiver.offline = true;
    await take.finish();
    await until(() => receiver.queries.length === 1, 'same-ID lookup on lost admission', errors);
    await status(page, '电脑结果待查，已保留原投递。');
    assert.deepEqual(await receiver.fields.read(), take.before.fields);
    await button(await openMore(page), '复制全文').click();
    await page.waitForFunction(() => window.recoveryProbe.clipboard.length === 1);
    assert.equal(await page.evaluate(() => window.recoveryProbe.clipboard[0]), '## ' + termRaw + '\n');
    const [wire] = receiver.posts;
    await recoveryEvidence('ar06-offline-before-write', app);
    receiver.offline = false;
    receiver.expireCaptures();
    await receiver.fields.page.locator('#alternate').focus();
    const afterFocus = await receiver.fields.read();
    await page.reload();
    await page.getByTestId('draft-pane').getByText(termRaw, {exact: true}).waitFor();
    await button(await openMore(page), '查看投递').click();
    const delivery = moreMenu(page);
    await button(delivery, '查询原投递').click();
    await until(() => receiver.queries.length === 2, 'fresh proof of missing original receipt', errors);
    const query = receiver.queries.at(-1);
    await page.waitForFunction(id => window.recoveryProbe.events.some(e => e.event === 'exchange-response' &&
      e.method === 'GET' && e.path.endsWith('/' + id)), query);
    await delivery.getByText(/电脑结果待查，已保留原投递。|未能确认电脑回执。恢复连接后可查询原投递。/).waitFor();
    assert.deepEqual(receiver.queries, [wire.deliveryId, wire.deliveryId]);
    assert.equal(receiver.posts.length, 1);
    assert.equal(receiver.writes.length, 0);
    assert.equal(app.model.calls.length, 1);
    assert.equal(receiver.receiptEvents.at(-1).status, 404);
    assert.deepEqual(await receiver.fields.read(), afterFocus);
    await recoveryEvidence('ar06-offline-not-found', app, {deliveryDialog: await delivery.innerText()});
    await button(delivery, '关闭').click();
  });
});

test('cloud empty recording keeps its pane and shows the first partial without moving the controls', async t => {
  await withApp(t, async ({context, page, receiver, timeline, errors}) => {
    const stream = await streamAsr(context, timeline, errors);
    const id = name => page.getByTestId(name);
    await configureAsr(page);
    await id('draft-content').waitFor();
    assert.equal(await id('draft-content').innerText(),'');
    assert.equal(await id('voice-settings').count(),0);
    assert.equal(await page.evaluate(() => typeof window.__voiceInputUiTest), 'undefined');
    await delay(350);
    await page.evaluate(() => {
      const el = key => document.querySelector('[data-testid="' + key + '"]');
      const draft = el('draft-content');
      const rect = key => {
        const {x,y,width,height} = el(key).getBoundingClientRect();
        return [x,y,width,height];
      };
      const samples = window.cloudSamples = [];
      const tick = () => {
        const caption = el('voice-transcript-caption')||el('cloud-outcome');
        samples.push({ms: Math.round(performance.now()), recording: !!el('cloud-clock'),
          same: draft === el('draft-content'), draft: draft.innerText, caption: caption.innerText, spoken:caption.getAttribute('aria-label'),
          live: caption.getAttribute('aria-live'), color:getComputedStyle(caption).color,shadow:getComputedStyle(caption).textShadow,
          pane:rect('draft-pane'), split:rect('draft-splitter'), board:rect('gesture-board'), orb:rect('gesture-handle')});
        window.cloudFrame = requestAnimationFrame(tick);
      };
      tick();
    });
    const snap = async name => {
      await delay(evidence ? 650 : 180);
      if (evidence) await page.screenshot({path:join(evidence, name + '.png')});
    };
    const hold = await touchHold(context, page, id('gesture-handle'));
    await until(() => stream.frames >= 2 && stream.nonSilent, 'audio frames', errors);
    await id('cloud-clock').waitFor();
    await snap('empty');
    for (const [key,text] of [['first','春'], ['partial','春天来了，去海边走走。']]) {
      stream.reply(text, false, true);
      await status(page,text);
      await snap(key);
    }
    await hold.move(-62,62);
    await id('anchor-todo').waitFor();
    await snap('todo');
    await hold.move(-90);
    await id('anchor-cancel').waitFor();
    await snap('cancel');
    await hold.end();
    await status(page,'已取消本段');
    await snap('cancelled');
    const frames = await page.evaluate(() => {
      cancelAnimationFrame(window.cloudFrame);
      return window.cloudSamples;
    });
    if (evidence) await writeFile(join(evidence,'frames.json'),JSON.stringify(frames));
    const live = frames.filter(f => f.recording);
    assert.ok(live.some(f => f.caption === '' && f.spoken === '录音中' && f.live === 'polite'));
    assert.ok(live.some(f => f.caption === '春' && f.color === 'rgb(255, 255, 255)'));
    assert.ok(live.some(f => f.caption === '春天来了，去海边走走。'));
    assert.ok(live.every(f => f.draft === ''), 'recording showed empty placeholder');
    assert.ok(live.every(f => f.caption !== '录音中'));
    for (const f of frames) {
      assert.ok(f.same);
      for (const key of ['pane','split','board']) assert.deepEqual(f[key],frames[0][key],key);
    }
    assert.equal(frames.at(-1).draft,'');
    assert.equal(stream.stopped,false);
    assert.deepEqual(receiver.posts,[]);
    assert.deepEqual(receiver.writes,[]);
    assert.equal(receiver.target.text,initialText);
  }, undefined, {recording:'empty-recording'});
});

for(const [width,height,layout] of [[390,844,'split'],[320,640,'full']]){
 test('cloud bottom '+layout+' keeps tap, Stop, final cancellation and retry in the same capsule', async t=>{
  await withApp(t,async ({page,context,receiver,timeline,errors})=>{
   const fixture=await streamAsr(context,timeline,errors,2);
   await configureAsr(page);
   if(layout==='full'){await page.getByTestId('draft-splitter').tap();await page.getByTestId('cloud-layout').waitFor()}
   const controls=[];
   const sample=async(name,label)=>{
    const item=button(page,label);await item.waitFor();
    assert.equal(await item.count(),1);
    const metrics=await item.evaluate(e=>{
     const {x,y,width,height}=e.getBoundingClientRect(),s=getComputedStyle(e);
     return {x,y,width,height,background:s.backgroundColor,radius:s.borderRadius,border:s.borderColor,
      bars:e.querySelectorAll('[data-testid^="wave-bar-"]').length};
    });
    controls.push(metrics);
    if(process.env.CLOUD_UI_CAPTURE){
     const prefix=join(process.env.CLOUD_UI_CAPTURE,layout+'-'+name);
     await page.screenshot({path:prefix+'.png'});
     await writeFile(prefix+'.json',JSON.stringify(metrics));
    }
    return item;
   };
   await (await sample('idle','轻点录音')).tap();
   await until(()=>fixture.attempts.length===1,'sole ASR start',errors);
   const stream=fixture.attempts[0];
   await liveCaption(page,stream,errors,{revised:'今天天气晴朗'});
   await (await sample('live','停止')).tap();
   await until(()=>stream.stopped,'sole ASR stop',errors);
   await (await sample('pending','取消本段')).tap();
   await status(page,'已取消本段');
   await (await sample('restored','轻点录音')).tap();
   await until(()=>fixture.attempts.length===2,'explicit second attempt',errors);
   const retry=fixture.attempts[1];
   await until(()=>retry.frames>=2&&retry.nonSilent,'live retry',errors);
   await (await sample('retry','停止')).tap();
   await finishStream(page,retry,errors,1);
   retry.disconnect();
   await status(page,'识别未完成，请重说');
   await sample('failure','轻点录音');
   assert.deepEqual(receiver.posts,[]);assert.deepEqual(receiver.writes,[]);
   assert.equal((await audit(page)).microphones,2);
   for(const state of controls)assert.deepEqual(state,controls[0]);
   assert.equal(controls[0].bars,8);
   assert.ok(controls[0].height>=44&&controls[0].y+controls[0].height<=height);
  },undefined,{viewport:{width,height}});
 });
}
