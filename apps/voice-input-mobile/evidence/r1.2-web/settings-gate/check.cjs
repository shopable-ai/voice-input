const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');
const { renderAppend } = require('../../../../../packages/voice-input-core/gesture');

const origin = process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:8096';
const endpoint = 'ws://127.0.0.1:18767';
const screenshots = process.env.VOICE_EVIDENCE_DIR || __dirname;
const sizes = [[1280, 800], [320, 568], [360, 640], [390, 844], [844, 390]];
const seed = '# R1.2 自动验收\n固定正文。';
const preview = 'R1.2 自动验收\n固定正文。';
const recovery = '无法使用麦克风。请在浏览器的网站权限中允许麦克风，确认设备可用后再点授权。';

async function runViewport(browser, [width, height], run, touch = width < 900) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'zh-CN', hasTouch: touch });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const cdp = await context.newCDPSession(page);
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    const button = name => page.getByRole('button', { name, exact: true });
    const draft = page.getByTestId('draft-pane');
    const ui = {
      button, draft, edit: button('编辑文稿'), write: button('采用原文并写入'),
      address: page.getByRole('textbox', { name: '语音识别服务' }),
      authorize: page.getByRole('switch', { name: '授权此识别服务' }),
      save: button('关闭并保存'), source: page.getByRole('textbox', { name: 'Markdown 源文' }),
    };
    const pageErrors = [], externalHttp = [], sockets = [], metrics = [], socketTrace = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    context.on('request', request => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) externalHttp.push(request.url());
    });
    page.on('websocket', socket => {
      if (new URL(socket.url()).host === new URL(origin).host) return;
      sockets.push(socket.url());
      const session = { opened: Math.round(performance.now()), chunks: 0, marker: null, first: null, final: null, closed: null };
      socketTrace.push(session);
      const now = () => Math.round(performance.now() - session.opened);
      socket.on('framesent', ({ payload }) => {
        if (Buffer.isBuffer(payload)) session.chunks++;
        else if (JSON.parse(payload).is_speaking === false) session.marker = now();
      });
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload !== 'string') return;
        try {
          if (JSON.parse(payload).is_final) session.final = now();
          else session.first ??= now();
        } catch {}
      });
      socket.on('close', () => { session.closed = now(); });
    });
    page.on('console', message => {
      const match = /^\[(voice-mic|voice-asr)\] (\{.*\})$/.exec(message.text());
      if (match) metrics.push([match[1], JSON.parse(match[2])]);
    });
    await page.addInitScript(() => {
      window.micRequests = 0;
      window.captureTrace = [];
      const trace = (step, callback) => async function (...args) {
        window.captureTrace.push([step, 'begin', Math.round(performance.now())]);
        try {
          const result = await callback.apply(this, args);
          window.captureTrace.push([step, 'ready', Math.round(performance.now())]);
          return result;
        } catch (error) {
          window.captureTrace.push([step, error.name, Math.round(performance.now())]);
          throw error;
        }
      };
      const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = trace('getUserMedia', constraints => {
        window.micRequests++;
        return getUserMedia(constraints);
      });
      AudioContext.prototype.resume = trace('resume', AudioContext.prototype.resume);
      AudioContext.prototype.close = trace('close', AudioContext.prototype.close);
      Object.getPrototypeOf(AudioWorklet.prototype).addModule = trace('worklet', AudioWorklet.prototype.addModule);
      Object.defineProperty(navigator.clipboard, 'writeText', {
        value: async text => { window.fixtureClipboard = text; },
      });
    });
    const openSettings = async (english = false) => {
      const settings = button(english ? 'Settings' : '设置');
      const menu = button(english ? 'More actions' : '更多操作');
      await menu.or(settings).first().waitFor();
      if (await menu.isVisible()) await menu.click();
      await settings.click();
    };
    const microphone = setting => cdp.send('Browser.setPermission', {
      permission: { name: 'microphone' }, setting, origin, browserContextId: targetInfo.browserContextId,
    });
    const draw = async name => {
      await page.locator('.__expo_fast_refresh_show').waitFor({ state: 'hidden' });
      await page.screenshot({ path: path.join(screenshots, width + 'x' + height + '-' + name + '.png'), animations: 'disabled' });
    };
    const ready = async () => {
      await ui.edit.click({ trial: true });
      if (await button('更多操作').isVisible()) {
        await page.waitForFunction(() => {
          const images = [...document.querySelectorAll('[data-testid=app-toolbar] img')];
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 24;
          const context = canvas.getContext('2d');
          return images.length >= 5 && images.every(image => {
            if (!image.complete || !image.naturalWidth) return false;
            context.clearRect(0, 0, 24, 24);
            context.drawImage(image, 0, 0, 24, 24);
            return context.getImageData(0, 0, 24, 24).data.some((value, index) => index % 4 === 3 && value > 128);
          });
        });
      }
      assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, crossOriginIsolated]), [width, height, true]);
      assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), height);
      const box = await page.getByTestId('voice-pane').boundingBox();
      assert.ok(Math.abs(box.y + box.height - height) < 2, 'Voice area reaches the bottom');
    };
    const gesture = async () => {
      const box = await page.getByTestId('voice-pane').boundingBox();
      const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height * .58);
      if (touch) {
        const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
        await send('touchStart', [{ x, y, id: 1 }]);
        return { move: (dx, dy) => send('touchMove', [{ x: x + dx, y: y + dy, id: 1 }]), release: () => send('touchEnd', []) };
      }
      await page.mouse.move(x, y);
      await page.mouse.down();
      return { move: (dx, dy) => page.mouse.move(x + dx, y + dy), release: () => page.mouse.up() };
    };
    const subtitle = pattern => page.getByTestId('voice-transcript').getByText(pattern).waitFor();
    const candidate = text => page.getByTestId('gesture-candidate').getByText(text).waitFor();
    const clipboard = async expected => {
      await page.evaluate(() => { window.fixtureClipboard = null; });
      await ui.button('复制全文').click();
      await page.waitForFunction(value => window.fixtureClipboard === value, expected);
    };
    const seedDraft = async () => {
      await ui.edit.click();
      await ui.source.fill(seed);
      await ui.button('保存文稿').click();
      assert.equal(await draft.innerText(), preview);
    };
    try {
      await run({ page, ui, width, height, ready, draw, metrics, sockets, socketTrace, openSettings, microphone, gesture, subtitle, candidate, clipboard, seedDraft });
    } catch (error) {
      console.error(JSON.stringify({ size: width + 'x' + height, suite: run.name, metrics, sockets, socketTrace, pageErrors,
        subtitle: await page.getByTestId('voice-transcript').allTextContents().catch(() => null),
        capture: await page.evaluate(() => window.captureTrace).catch(() => null) }));
      throw error;
    }
    assert.deepEqual(externalHttp, [], 'No HTTP requests to other origins');
    assert.deepEqual(sockets.filter(url => url !== endpoint + '/'), [], 'No unexpected audio or delivery sockets');
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
}

async function realService({ page, ui, width, height, ready, draw, metrics, sockets, openSettings, microphone, gesture, subtitle, candidate, clipboard, seedDraft }) {
  const checkBlockedRecording = async message => {
    const hasPractice = await ui.button('打开语音设置').isVisible();
    const hold = await gesture();
    await subtitle(hasPractice ? '手势练习 · 未录音' : message);
    await hold.release();
  };
  await page.goto(origin);
  await ready();
  await draw('idle');
  await ui.button('电脑连接').click();
  await page.getByRole('dialog').getByText('本地文稿', { exact: true }).waitFor();
  await ui.button('关闭').click();
  await seedDraft();
  await checkBlockedRecording(/配置并授权/);
  assert.equal(await page.evaluate(() => window.micRequests), 0);
  assert.equal(sockets.length, 0);

  await openSettings();
  assert.equal(await ui.address.inputValue(), '');
  assert.equal(await ui.authorize.isChecked(), false);
  await ui.address.fill('http://127.0.0.1:18767');
  await ui.save.click();
  await page.getByRole('alert').filter({ hasText: '请填写有效的 WSS 或 HTTPS /recognize 地址。' }).waitFor();
  await draw('address-error');
  await ui.address.fill('wss://r12-example.invalid/asr');
  await ui.authorize.click();
  await ui.save.click();

  await openSettings();
  assert.equal(await ui.authorize.isChecked(), true);
  await ui.address.fill(endpoint);
  assert.equal(await ui.authorize.isChecked(), false);
  await ui.save.click();
  await page.reload();
  await ready();
  await checkBlockedRecording(/配置并授权/);
  assert.equal(await page.evaluate(() => window.micRequests), 0);
  assert.equal(sockets.length, 0);
  await openSettings();
  assert.equal(await ui.address.inputValue(), endpoint);
  assert.equal(await ui.authorize.isChecked(), false);
  await ui.authorize.click();

  await microphone('denied');
  await ui.button('授权').click();
  await page.getByRole('alert').filter({ hasText: recovery }).waitFor();
  assert.equal(await page.evaluate(async () => (await navigator.permissions.query({ name: 'microphone' })).state), 'denied');
  await draw('mic-denied');
  await ui.save.click();
  await checkBlockedRecording(/先在设置中授权麦克风/);
  assert.equal(sockets.length, 0);
  await clipboard(seed);

  await openSettings();
  await microphone('granted');
  await ui.button('授权').click();
  await ui.button('已授权').waitFor();
  await page.getByText(recovery, { exact: true }).waitFor({ state: 'hidden' });
  await draw('settings');
  await ui.save.click();

  const start = await gesture();
  await page.getByTestId('voice-transcript').locator('[aria-label^="录音中"]').waitFor();
  // Play enough of the 3.38 s fixture to include its tail without waiting for a full second loop.
  const releaseAt = performance.now() + 4200;
  await subtitle(/今天|测试/);
  await start.move(-60, 0);
  await candidate('H2 · 近档 · 松手识别');
  assert.equal(await ui.draft.innerText(), preview);
  assert.equal(await ui.write.count(), 0);
  // Taking a screenshot may be slow on a busy host. Keep the hold duration
  // independent of the screenshot so the sample does not loop a second time.
  await Promise.all([
    draw('real-live'),
    delay(Math.max(0, releaseAt - performance.now())).then(() => start.release()),
  ]);
  const dialog = page.getByRole('dialog');
  await ui.write.waitFor();
  const final = (await dialog.innerText()).match(/原始转写\n([^\n]+)/)?.[1];
  assert.match(final, /你好.*测试.*中文.*识别/);
  assert.equal(await ui.draft.innerText(), preview);
  await draw('real-confirm');
  await ui.button('关闭').click();
  await clipboard(seed);
  if (width === 390) {
    await page.reload();
    await ui.button('查看并确认终稿').waitFor();
    await clipboard(seed);
  }
  await ui.button('查看并确认终稿').click();
  await ui.write.click();
  const expected = seed + renderAppend(seed, 'h2', final);
  await page.getByText('已保存到本地文稿', { exact: true }).waitFor();
  await draw('real-committed');
  await clipboard(expected);
  await ui.edit.click();
  assert.equal(await ui.source.inputValue(), expected);
  await draw('real-markdown-source');
  await ui.button('保存文稿').click();
  assert.equal(await ui.write.count(), 0);
  assert.equal(sockets.length, 1);
  assert.ok(metrics.some(([event, detail]) => event === 'voice-asr' && detail.firstPreviewMs !== null && detail.frames > 0));

  const cancel = await gesture();
  await subtitle(/你好/);
  await cancel.move(0, -65);
  await candidate('取消 · 近档 · 松手取消');
  await draw('real-cancel-gesture');
  await cancel.release();
  await subtitle(/已取消本段/);
  await clipboard(expected);
  assert.equal(await ui.write.count(), 0);
  assert.equal(sockets.length, 2);

  await openSettings();
  await ui.button('中文').click();
  await page.getByRole('radio', { name: 'English', exact: true }).click();
  await ui.save.click();
  await page.reload();
  await openSettings(true);
  assert.equal(await page.getByRole('textbox', { name: 'Speech recognition service' }).inputValue(), endpoint);
  assert.equal(await page.getByRole('switch', { name: 'Authorize this speech recognition service' }).isChecked(), true);
  await ui.button('English').scrollIntoViewIfNeeded();
  const uiEnglish = page.getByRole('radio', { name: 'English', exact: true });
  assert.equal(await uiEnglish.getAttribute('aria-checked'), 'true');
  await draw('reloaded-english');
  await ui.button('Close and save').click();
  await (await gesture()).release();
  await subtitle(/Select Chinese in settings/);
  assert.equal(sockets.length, 2, 'English setting is retained and blocks the Chinese streaming route');
  await ui.button('Edit draft').click();
  assert.equal(await ui.draft.getByRole('textbox').inputValue(), expected);
  console.log(JSON.stringify({ size: width + 'x' + height, suite: 'real', final, metrics }));
}

async function controlledFailures({ page, ui, width, height, ready, draw, openSettings, microphone, gesture, subtitle, clipboard, seedDraft }) {
  let mode = 'disconnect', starts = 0, stops = 0, late;
  await page.routeWebSocket(endpoint + '/', socket => {
    const scenario = mode;
    let id, frames = 0;
    const reply = (text, isFinal = false) => socket.send(JSON.stringify({ mode: 'online', wav_name: id, text, is_final: isFinal }));
    socket.onMessage(message => {
      if (typeof message !== 'string') {
        if (++frames === 2) {
          reply('受控字幕');
          if (scenario === 'disconnect') socket.close({ code: 1011, reason: 'fixture failure' });
        }
        return;
      }
      const control = JSON.parse(message);
      if (control.is_speaking) { id = control.wav_name; starts++; return; }
      stops++;
      if (scenario === 'normal') reply('结束', true);
      else late = () => { try { reply('迟到文字', true); } catch {} };
    });
  });
  await microphone('granted');
  await page.goto(origin);
  await ready();
  await seedDraft();
  await openSettings();
  await ui.address.fill(endpoint);
  await ui.authorize.click();
  await ui.save.click();
  await ui.save.waitFor({ state: 'hidden' });

  const broken = await gesture();
  await subtitle(/流式识别连接已中断/);
  await broken.release();
  await draw('controlled-disconnect');
  await clipboard(seed);
  assert.equal(stops, 0);

  async function missingFinal(scenario, abandon) {
    mode = scenario;
    late = undefined;
    const hold = await gesture();
    await subtitle('受控字幕');
    await hold.release();
    if (abandon) {
      await ui.button('取消本段').click();
      await subtitle(/录音已中断/);
    } else {
      await subtitle(/识别超时/);
      assert.equal(typeof late, 'function');
    }
    late?.();
    await clipboard(seed);
    assert.equal(await ui.write.count(), 0);
    assert.equal(await ui.button('查看并确认终稿').count(), 0);
  }
  await missingFinal('wait', true);
  if (width === 390) await missingFinal('timeout', false);

  mode = 'normal';
  const retry = await gesture();
  await subtitle('受控字幕');
  await retry.release();
  await ui.write.waitFor();
  await draw('controlled-recovered');
  await ui.button('取消本段').click();
  await ui.button('放弃').click();
  await subtitle('未确认段已放弃');
  await draw('controlled-discarded');
  await clipboard(seed);
  assert.equal(await ui.write.count(), 0);
  if (width === 390) {
    const finalText = '受控字幕结束';
    let expected = seed;
    for (let segment = 0; segment < 2; segment++) {
      const hold = await gesture();
      await subtitle('受控字幕');
      await hold.release();
      await ui.write.waitFor();
      await page.getByRole('dialog').getByText(finalText, { exact: true }).waitFor();
      await ui.button('关闭').click();
      await clipboard(expected);
      await ui.button('查看并确认终稿').click();
      await ui.write.evaluate(button => {
        button.click();
        button.click();
      });
      await page.getByText('已保存到本地文稿', { exact: true }).waitFor();
      assert.equal(await page.getByText('确认失败，文稿状态待核验', { exact: true }).count(), 0);
      expected += renderAppend(expected, 'plain', finalText);
      await clipboard(expected);
    }
    await page.reload();
    await ready();
    await clipboard(expected);
    console.log('PASS: two equal segments, two rapid confirmation clicks each, two saved appends after reload');
  }
  console.log(JSON.stringify({ size: width + 'x' + height, suite: 'controlled', starts, stops, timeout: width === 390 }));
}

async function launchWithSample() {
  const sample = process.env.VOICE_FIXTURE_WAV;
  assert.ok(sample && fs.statSync(sample).isFile(), 'Set VOICE_FIXTURE_WAV to the recorded Chinese test WAV');
  fs.mkdirSync(screenshots, { recursive: true });
  return chromium.launch({ channel: 'chrome', headless: process.env.VOICE_HEADED !== '1', args: [
    '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + path.resolve(sample),
  ] });
}

module.exports = { origin, endpoint, seed, preview, runViewport, launchWithSample };

if (require.main === module) (async () => {
  const browser = await launchWithSample();
  try {
    for (const size of sizes) await runViewport(browser, size, realService);
    for (const size of sizes) await runViewport(browser, size, controlledFailures);
    console.log('PASS: desktop/mouse, three portrait/touch sizes, and landscape/touch');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
