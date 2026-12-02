'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');
const { renderAppend } = require('../../../../packages/voice-input-core/gesture');

const button = (page, name) => page.getByRole('button', { name, exact: true });
const sha256 = data => createHash('sha256').update(data).digest('hex');
const sampleRevision = 'df8d3d0:apps/gamejoypad-preview/sample.wav';
const sampleHash = '4fa75add61563c4b52b74a51f352cb066dc12c5e5a07c447cda3ae2f89ed1ad7';
const fixtureText = process.env.VOICE_EXPECTED_ASR || '你好今天我们测试中文语音识别';
const formatGestures = [
  ['plain', 0, 0], ['h2', -42, 0], ['h3', 42, 0],
  ['bold', 32, 32], ['list', -32, -32], ['todo', 32, -32],
];

async function eventually(check, message, timeoutMs = 12_000) {
  const deadline = Date.now() + timeoutMs;
  do {
    const result = check();
    if (result) return result;
    await delay(25);
  } while (Date.now() < deadline);
  assert.fail(message);
}

function padFixture(directory) {
  const externalFixture = process.env.VOICE_FIXTURE_WAV;
  const data = externalFixture ? readFileSync(externalFixture) :
    execFileSync('git', ['show', sampleRevision], { cwd: __dirname });
  const hash = sha256(data);
  if (!externalFixture) assert.equal(hash, sampleHash);
  const source = join(directory, 'source.wav');
  const padded = join(directory, 'padded.wav');
  writeFileSync(source, data);
  const durationMs = Math.ceil(1_000 * Number(execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', source,
  ], { encoding: 'utf8' })));
  assert.ok(Number.isFinite(durationMs) && durationMs > 0 && durationMs <= 30_000, 'Expected a fixed WAV of at most 30 seconds');
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', source, '-af', 'apad=pad_dur=3',
    '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', padded]);
  return { padded, durationMs, fixture: {
    source: externalFixture ? 'operator-supplied' : sampleRevision,
    sha256: hash, paddedSha256: sha256(readFileSync(padded)), durationMs, expected: fixtureText,
  } };
}

function observeAsr(page, target, sessions) {
  page.on('websocket', socket => {
    if (socket.url() !== target.href) return;
    const session = { openedAt: Date.now(), chunks: 0, bytes: 0, pcmPeak: 0, partials: 0, finals: 0, raw: '', previews: [] };
    sessions.push(session);
    socket.on('framesent', ({ payload }) => {
      if (Buffer.isBuffer(payload)) {
        session.firstPcmAt ??= Date.now();
        session.chunks++;
        session.bytes += payload.length;
        for (let offset = 0; offset + 1 < payload.length; offset += 2) {
          session.pcmPeak = Math.max(session.pcmPeak, Math.abs(payload.readInt16LE(offset)));
        }
      } else {
        const frame = JSON.parse(payload);
        if (frame.is_speaking === true) session.id = frame.wav_name;
        if (frame.is_speaking === false) session.markerAt = Date.now();
      }
    });
    socket.on('framereceived', ({ payload }) => {
      try {
        const frame = JSON.parse(String(payload));
        assert.ok(frame.wav_name === session.id && typeof frame.text === 'string' && !frame.error);
        session.raw += frame.text;
        if (frame.is_final) {
          session.finals++;
          session.finalAt = Date.now();
        } else if (frame.text) {
          session.partials++;
          session.firstPartialAt ??= Date.now();
          session.previews.push(session.raw);
        }
      } catch { session.contractError = true; }
    });
    socket.on('close', () => { session.closedAt = Date.now(); });
    socket.on('socketerror', () => { session.socketError = true; });
  });
}

function observeModel(page, endpoint, requests) {
  if (!endpoint) return;
  const observed = new Map();
  const warmPath = new URL('./warm', endpoint).pathname;
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() !== 'POST' || url.origin !== endpoint.origin || ![endpoint.pathname, warmPath].includes(url.pathname)) return;
    const info = { kind: url.pathname === warmPath ? 'warm' : 'choose', startedAt: Date.now() };
    requests.push(info);
    observed.set(request, info);
  });
  page.on('response', response => {
    const info = observed.get(response.request());
    if (info) Object.assign(info, { respondedAt: Date.now(), status: response.status() });
  });
  page.on('requestfailed', request => {
    const info = observed.get(request);
    if (info) info.failedAt = Date.now();
  });
}

async function configureAsr(page, target) {
  await button(page, '打开语音设置').click();
  const address = page.getByRole('textbox', { name: '识别服务地址' });
  await address.or(button(page, '更改地址')).waitFor();
  if (!await address.isVisible()) await button(page, '更改地址').click();
  await address.fill(target.href);
  await button(page, '应用地址').click();
  const grant = page.getByRole('switch', { name: '授权此识别服务' });
  if (!await grant.isChecked()) await grant.click();
  await page.getByRole('switch', { name: '授权此识别服务', checked: true }).waitFor();
  if (await button(page, '授权').isVisible()) await button(page, '授权').click();
  await button(page, '检查麦克风').waitFor();
  await button(page, '关闭').click();
  await button(page, '打开语音设置').waitFor({ state: 'hidden' });
}

async function configureTrial(page, mode) {
  await button(page, '更多操作').click();
  await button(page, '语音段').click();
  const grant = button(page, '授权本次网页试用');
  await grant.waitFor();
  if (mode === 'enabled') {
    await grant.click();
    await grant.waitFor({ state: 'hidden' });
    await page.getByTestId('trial-warm-status').filter({ hasText: /^模型已预热$/ }).waitFor({ timeout: 25_000 });
  }
  await button(page, '关闭').click();
}

async function capture(page, dispatch, sequence, durationMs, asrSessions, observed, options) {
  const { cancel = false, partialState } = options;
  const [format, dx, dy] = cancel ? ['cancel', 0, -65] : formatGestures[(sequence - 1) % formatGestures.length];
  const box = await page.getByTestId('voice-pane').boundingBox();
  assert.ok(box && box.height > 112, 'Expected a visible and usable voice pane');
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height * 0.58);
  await page.evaluate(checkPartialState => {
    window.__voiceAudioAB?.observer.disconnect();
    const transcript = document.querySelector('[data-testid="voice-transcript"]');
    const trace = {};
    const observe = () => {
      const live = transcript.querySelector('[aria-label^="录音中"]');
      if (!live) return;
      const now = performance.timeOrigin + performance.now();
      trace.recordingAt ??= now;
      const text = live.textContent.trim();
      if (!text || text === '录音中' || trace.subtitle) return;
      Object.assign(trace, { subtitle: text, subtitleAt: now });
      if (checkPartialState) {
        const { document, rows } = window.__voiceCandidateAudit();
        trace.duringSubtitle = { markdown: document.body, trialRows: rows.length };
      }
    };
    const observer = new MutationObserver(observe);
    observer.observe(transcript, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label'] });
    window.__voiceAudioAB = { observer, trace };
  }, Boolean(partialState));
  observed.format = format;
  observed.pressAt = Date.now();
  await dispatch.down(x, y);
  try {
    const session = await eventually(() => asrSessions[sequence - 1]?.firstPcmAt && asrSessions[sequence - 1], 'No PCM for pressed segment ' + sequence);
    if (cancel) {
      await page.waitForFunction(() => window.__voiceAudioAB.trace.subtitleAt, null, { timeout: durationMs + 2000 });
    } else {
      const mediaRemaining = session.firstPcmAt + durationMs + 750 - Date.now();
      if (mediaRemaining > 0) await delay(mediaRemaining);
      // Permit one delayed live render while the WAV is still in its silence tail.
      await page.waitForFunction(() => window.__voiceAudioAB.trace.subtitleAt, null, { timeout: 1000 }).catch(() => {});
    }
    if (dx || dy) await dispatch.move(x + dx, y + dy);
    if (cancel) {
      const candidate = page.getByTestId('gesture-candidate').getByText('取消 · 近档 · 松手取消', { exact: true });
      await candidate.waitFor({ timeout: 3000 });
      observed.gestureLabel = await candidate.innerText();
    }
    const trace = await page.evaluate(() => window.__voiceAudioAB.trace);
    Object.assign(observed, trace);
    observed.releaseAt = Date.now();
  } finally {
    await dispatch.up();
  }
  const endEvent = cancel ? 'closedAt' : 'finalAt';
  const endMessage = cancel ? 'Cancel did not close its ASR socket' : 'No real ASR final for segment ' + sequence;
  const session = await eventually(() => asrSessions[sequence - 1]?.[endEvent] && asrSessions[sequence - 1], endMessage);
  assert.ok(session.id && session.bytes > 0 && session.pcmPeak > 0 && session.partials && !session.contractError && !session.socketError);
  observed.liveSubtitlePassed = Boolean(observed.recordingAt && observed.subtitleAt &&
    observed.subtitleAt < observed.releaseAt && session.firstPartialAt < observed.releaseAt && session.previews.includes(observed.subtitle));
  if (partialState) {
    assert.deepEqual(observed.duringSubtitle, partialState, 'Live subtitle changed the document or refinement rows for segment ' + sequence);
    observed.partialNoWritePassed = true;
  }
  if (cancel) {
    assert.ok(observed.liveSubtitlePassed, 'Expected an actual ASR subtitle before swiping up');
    await page.getByTestId('voice-transcript').getByText('已取消本段', { exact: true }).waitFor();
    observed.resultLabel = '已取消本段';
    assert.ok(session.closedAt >= observed.releaseAt, 'The ASR socket closed before release');
    assert.equal(session.markerAt, undefined, 'Cancel sent a normal end-of-utterance marker');
    assert.equal(session.finals, 0, 'Cancel returned an ASR final');
    return;
  }
  assert.ok(session.markerAt, 'Expected a normal end-of-utterance marker');
  assert.equal(session.raw, fixtureText, 'Full ASR text for segment ' + sequence);
  assert.equal(session.finals, 1);
  await button(page, '取消本段').waitFor({ state: 'hidden' });
  return session.raw;
}

async function assertMarkdown(page, expected) {
  if (!expected) {
    await page.getByTestId('draft-pane').getByText('文稿为空', { exact: true }).waitFor();
    return;
  }
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await button(page, '复制全文').click();
  await page.waitForFunction(async text => (await navigator.clipboard.readText()) === text, expected, { timeout: 10_000 });
}

async function reviewOriginals(page, captures) {
  const queue = page.getByTestId('trial-status');
  for (let i = 0; i < captures.length; i++) {
    const item = page.getByTestId('trial-segment-' + (i + 1));
    if (!await item.isVisible()) await queue.click();
    await item.click();
    await page.getByTestId('trial-review').getByText(captures[i], { exact: true }).first().waitFor();
    await page.getByTestId('trial-choice-raw').click();
    const back = button(page, '返回语音段');
    if (await back.isVisible()) await back.click();
  }
  const close = button(page, '关闭');
  if (await close.isVisible()) await close.click();
}

async function auditTrial(page, expectedStatus, captures, expectedMarkdown) {
  await page.waitForFunction(() => typeof window.__voiceCandidateAudit === 'function');
  const saved = await page.evaluate(() => {
    const { document, rows } = window.__voiceCandidateAudit();
    return { markdown: document.body, rows: rows.map(({ id, sequence, status, choice, snapshot }) => ({
      id, sequence, status, choice, raw: snapshot.rawText, finalText: snapshot.final?.finalText ?? null,
      rendered: snapshot.final?.renderedText ?? null,
    })) };
  });
  assert.equal(saved.markdown, expectedMarkdown);
  assert.equal(saved.rows.length, captures.length);
  let markdown = '';
  for (const [i, row] of saved.rows.entries()) {
    assert.equal(row.sequence, i + 1);
    assert.equal(row.status, expectedStatus);
    assert.equal(row.raw, captures[i].raw);
    if (expectedStatus === 'COMMITTED') {
      assert.equal(row.choice, 'raw');
      assert.equal(row.finalText, row.raw);
      assert.equal(row.rendered, renderAppend(markdown, captures[i].format, row.raw));
      markdown += row.rendered;
    } else assert.equal(row.finalText, null);
  }
  if (captures.length) assert.equal(markdown, expectedMarkdown);
  return saved;
}

async function collectRefinement(page, result) {
  const { captures } = result;
  await page.waitForFunction(count => window.__voiceAudioABMetrics.measurements.length === count &&
    window.__voiceAudioABMetrics.reviews.length === count, captures.length);
  result.refinementMetrics = await page.evaluate(() => ({ ...window.__voiceAudioABMetrics, timeOrigin: performance.timeOrigin }));
  const { measurements, reviews, timeOrigin } = result.refinementMetrics;
  const requests = result.modelRequests.filter(request => request.kind === 'choose');
  assert.equal(requests.length, captures.length);
  for (const data of captures) {
    const measured = measurements.find(item => item.sequence === data.sequence);
    const review = reviews.find(item => item.id === measured.id);
    const request = requests[data.sequence - 1];
    assert.equal(request.status, 200);
    assert.equal(measured.calls, 1, 'Each fixed-audio segment should make one model decision request');
    data.finalToReviewableMs = Math.round((review.renderedAt - measured.confirmedAt) * 1000) / 1000;
    data.refinementOutcome = measured.outcome;
    data.refinementError = measured.error;
    const next = captures[data.sequence];
    const reviewAt = timeOrigin + review.renderedAt;
    data.overlappedNextRecording = Boolean(next?.recordingAt && next.recordingAt < reviewAt && next.releaseAt > reviewAt);
    data.nextRecordingStartedBeforeModelResponseMs = next?.recordingAt ? Math.round(request.respondedAt - next.recordingAt) : null;
    const nextPcmAt = result.asrSessions[data.sequence]?.firstPcmAt;
    data.nextPcmBeforeModelResponseMs = nextPcmAt ? request.respondedAt - nextPcmAt : null;
  }
}

async function run(browser, options, result) {
  const { origin, asr, model, durationMs, count, touch, baselineOnly } = options;
  const { mode } = result;
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, hasTouch: touch });
  try {
    await context.grantPermissions(['microphone', 'clipboard-read', 'clipboard-write'], { origin: origin.origin });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const cdp = touch ? await context.newCDPSession(page) : null;
    const sendTouch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const dispatch = touch ? {
      down: (x, y) => sendTouch('touchStart', [{ x, y, id: 1 }]),
      move: (x, y) => sendTouch('touchMove', [{ x, y, id: 1 }]),
      up: () => sendTouch('touchEnd', []),
    } : {
      down: async (x, y) => { await page.mouse.move(x, y); await page.mouse.down(); },
      move: (x, y) => page.mouse.move(x, y),
      up: () => page.mouse.up(),
    };
    page.on('pageerror', error => result.pageErrors.push(error.message));
    page.on('console', message => {
      const match = /^\[voice-asr\] (\{.*\})$/.exec(message.text());
      if (match) result.appAsr.push(JSON.parse(match[1]));
    });
    observeAsr(page, asr, result.asrSessions);
    observeModel(page, model, result.modelRequests);
    const audit = !baselineOnly && origin.searchParams.get('refinement-fixture') === '1';
    if (audit) await page.addInitScript(() => {
      const measurements = [];
      const reviews = [];
      const warm = [];
      window.__voiceAudioABMetrics = { measurements, reviews, warm };
      window.addEventListener('voice-candidate-measurement', ({ detail }) => measurements.push(detail));
      window.addEventListener('voice-candidate-reviewable', ({ detail }) => reviews.push(detail));
      window.addEventListener('voice-candidate-warm', ({ detail }) => warm.push(detail));
    });
    await page.goto(origin.href);
    assert.deepEqual(await page.evaluate(() => [isSecureContext, crossOriginIsolated, Boolean(window.__voiceInputUiTest)]), [true, true, false]);
    await configureAsr(page, asr);
    if (!baselineOnly) await configureTrial(page, mode);
    if (audit) await page.waitForFunction(() => typeof window.__voiceCandidateAudit === 'function');

    const raw = [];
    let expected = '';
    const partialState = () => audit ? { markdown: mode === 'enabled' ? '' : expected, trialRows: mode === 'enabled' ? raw.length : 0 } : undefined;
    for (let sequence = 1; sequence <= count; sequence++) {
      const data = { sequence, pendingAtNextPress: sequence > 1 && await page.getByTestId('trial-status').isVisible() };
      result.captures.push(data);
      if (mode === 'enabled' && sequence > 1) assert.ok(data.pendingAtNextPress, 'Earlier segment remains queued during the next recording');
      raw.push(await capture(page, dispatch, sequence, durationMs, result.asrSessions, data, { partialState: partialState() }));
      data.raw = raw.at(-1);
      expected += renderAppend(expected, data.format, raw.at(-1));
      if (mode === 'enabled') await page.getByTestId('trial-status').waitFor();
    }
    if (mode === 'enabled') {
      await assertMarkdown(page, '');
      if (audit) result.beforeChoice = await auditTrial(page, 'PENDING', result.captures, '');
      if (audit) await collectRefinement(page, result);
      await reviewOriginals(page, raw);
    } else {
      assert.equal(await page.getByTestId('trial-status').count(), 0);
      if (model) assert.deepEqual(result.modelRequests, []);
    }
    await assertMarkdown(page, expected);
    if (!baselineOnly) {
      const cancelled = result.cancellation = { sequence: count + 1 };
      const modelRequestsBefore = result.modelRequests.length;
      const trialRows = mode === 'enabled' ? count : 0;
      await capture(page, dispatch, cancelled.sequence, durationMs, result.asrSessions, cancelled, {
        cancel: true, partialState: audit ? { markdown: expected, trialRows } : undefined,
      });
      await assertMarkdown(page, expected);
      if (audit) cancelled.savedAfterCancel = await auditTrial(page, 'COMMITTED', mode === 'enabled' ? result.captures : [], expected);
      cancelled.markdownUnchanged = true;
      cancelled.modelRequestsAdded = result.modelRequests.length - modelRequestsBefore;
      assert.equal(cancelled.modelRequestsAdded, 0, 'Up-swipe cancellation sent a model request');
    }
    await page.reload();
    await assertMarkdown(page, expected);
    if (audit) result.afterReload = await auditTrial(page, 'COMMITTED', mode === 'enabled' ? result.captures : [], expected);
    if (result.cancellation) {
      if (audit) assert.deepEqual(result.afterReload, result.cancellation.savedAfterCancel);
      assert.equal(result.modelRequests.filter(({ kind }) => kind === 'choose').length, mode === 'enabled' ? count : 0);
      result.cancellation.reloadPassed = true;
    }
    const asrCount = count + Number(!baselineOnly);
    assert.equal(result.asrSessions.length, asrCount);
    assert.equal(new Set(result.asrSessions.map(session => session.id)).size, asrCount);
    assert.deepEqual(result.pageErrors, []);
    result.markdown = expected;
    assert.ok(result.captures.every(data => data.liveSubtitlePassed), 'At least one segment had no matching live subtitle before release');
    result.status = 'passed';
  } finally {
    await context.close();
  }
}

async function main() {
  const origin = new URL(process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:8104/?refinement-fixture=1');
  const asr = new URL(process.env.VOICE_ASR_URL || 'ws://127.0.0.1:18767');
  const model = new URL(process.env.VOICE_MODEL_URL || '/__voice_refinement/choose', origin);
  const count = Number(process.env.VOICE_SEGMENTS || 3);
  assert.ok(Number.isInteger(count) && count >= 2 && count <= 10, 'Set VOICE_SEGMENTS to 2–10');
  assert.ok(['ws:', 'wss:'].includes(asr.protocol) && !asr.username && !asr.password && !asr.search && !asr.hash);
  assert.ok(!model || (!model.username && !model.password && !model.search && !model.hash));
  const touch = process.env.VOICE_POINTER !== 'mouse';
  const selected = process.env.VOICE_AUDIO_MODE || 'compare';
  assert.ok(['baseline', 'disabled', 'enabled', 'compare'].includes(selected), 'Expected VOICE_AUDIO_MODE=baseline, disabled, enabled or compare');
  const modes = selected === 'compare' ? ['disabled', 'enabled'] : [selected === 'baseline' ? 'disabled' : selected];
  const baselineOnly = selected === 'baseline';
  const temporary = mkdtempSync(join(tmpdir(), 'voice-r22-audio-'));
  const evidence = { capturedAt: new Date().toISOString(), sourceHead: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: __dirname, encoding: 'utf8' }).trim(),
    scriptSha256: sha256(readFileSync(__filename)),
    playwright: require('playwright/package.json').version, pointer: touch ? 'touch' : 'mouse', page: origin.href, asr: asr.href,
    requestedSegmentsPerMode: count,
    modelRouteObserved: model ? model.origin + model.pathname : null, baselineOnly, runs: [] };
  try {
    const { padded, durationMs, fixture } = padFixture(temporary);
    evidence.fixture = fixture;
    const browser = await chromium.launch({
      channel: process.env.VOICE_CHROME_CHANNEL || 'chrome', headless: process.env.VOICE_HEADED !== '1',
      args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + padded],
    });
    try {
      evidence.browser = browser.version();
      const errors = [];
      for (const mode of modes) {
        const result = { mode, status: 'incomplete', captures: [], asrSessions: [], modelRequests: [], appAsr: [], pageErrors: [] };
        evidence.runs.push(result);
        try { await run(browser, { origin, asr, model, durationMs, count, touch, baselineOnly }, result); }
        catch (error) { result.error = error.message; errors.push(error); }
        finally {
          for (const [index, data] of result.captures.entries()) {
            const asrSession = result.asrSessions[index];
            data.pressToPcmMs = asrSession?.firstPcmAt ? asrSession.firstPcmAt - data.pressAt : null;
            data.pressToLiveSubtitleMs = data.subtitleAt ? Math.round(data.subtitleAt - data.pressAt) : null;
            data.releaseToAsrFinalMs = asrSession?.finalAt && data.releaseAt ? asrSession.finalAt - data.releaseAt : null;
            data.previousFinalToPressMs = result.asrSessions[index - 1]?.finalAt ? data.pressAt - result.asrSessions[index - 1].finalAt : null;
          }
        }
      }
      if (errors.length) throw new AggregateError(errors, 'Audio run had failed checks');
      if (selected === 'compare') assert.equal(evidence.runs[0].markdown, evidence.runs[1].markdown, 'A/B both use the same ASR originals and Markdown');
    } finally { await browser.close(); }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
    const json = JSON.stringify(evidence, null, 2) + '\n';
    if (process.env.VOICE_EVIDENCE_JSON) writeFileSync(process.env.VOICE_EVIDENCE_JSON, json, { flag: 'wx' });
    process.stdout.write(json);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
