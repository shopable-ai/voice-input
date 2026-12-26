'use strict';

// Start the official app with VOICE_INPUT_MAC96_TEXT_CA=<CA> npm run web -- 18584 18585.
// Playwright: NODE_PATH=$(npm root -g) VOICE_WEB_ORIGIN=http://127.0.0.1:18584 \
//   node tests/web-text-refinement.acceptance.cjs
// EGO: require this module by absolute path in ego-browser nodejs, then call
//   await runAcceptance(egoPage(task.page('p1')), {origin, evidence, allowFaults}).
// Use VOICE_TEXT_PREFLIGHT=1 for zero-model-request preflight. Coordinate an
// exclusive Mac96 window for a full run. Set VOICE_TEXT_GATEWAY_FAULTS=1 to
// exercise one-shot gateway faults, or allowFaults: true in EGO.

const assert = require('node:assert/strict');
const {mkdir, writeFile} = require('node:fs/promises');
const {resolve, join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {installFixture, gatewayReader, until, STREAM_URL, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');

const MODEL = 'qwen2.5:1.5b';
const CONTRACT = 'chat-completions-json-edits-v1';
const SERVICE = 'https://192.168.28.244:19443/v1/chat/completions';
const TERM = '请检查 Kubernetis deployment，不要改 12.5%，保留 /tmp/item.md。';
const FIXED_TERM = '请检查 Kubernetes deployment，不要改 12.5%，保留 /tmp/item.md。';
const CONTROL = '对照段故意说两次，真的、真的要保存。';
const CORRECTION = '先把它放在首页，不对，放到设置。';
const FIXED_CORRECTION = '把它放到设置。';
const PRESET = 'select[aria-label="快速方案"]';
const MODEL_MODE = 'select[aria-label="模型服务"]';
const FIELD = '[aria-label="待修复文字"]';
const id = name => '[data-testid=' + JSON.stringify(name) + ']';
const label = name => '[aria-label=' + JSON.stringify(name) + ']';
const review = id('native-segment-review');
const close = '[role="dialog"] ' + label('关闭');
const textSelector = text => 'text=' + JSON.stringify(text);
const counters = ['requests', 'accepted', 'modelDispatched', 'modelCompleted', 'modelEdits',
  'modelKept', 'modelRejected', 'disconnected', 'replied', 'tlsErrors', 'untrustedTlsErrors'];

function playwrightPage(page, context, browserVersion) {
  return {
    name: 'Playwright Chromium ' + browserVersion,
    init: data => context.addInitScript(installFixture, data),
    navigate: url => page.goto(url, {timeout: 90000}),
    reload: () => page.reload({timeout: 90000}),
    eval: (fn, arg) => arg === undefined ? page.evaluate(fn) : page.evaluate(fn, arg),
    click: selector => page.locator(selector).click(),
    fill: (selector, value) => page.locator(selector).fill(value),
    select: (selector, value) => page.locator(selector).selectOption(value),
    press: (selector, key) => page.locator(selector).press(key),
    offline: value => context.setOffline(value),
    screenshot: path => page.screenshot({path}),
  };
}

function egoPage(page) {
  return {
    name: 'EGO Lite Chromium',
    init: async data => {
      await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
        source: '(' + installFixture.toString() + ')(' + JSON.stringify(data) + ')',
      });
    },
    navigate: url => page.goto(url, {timeout: 90000}),
    reload: () => page.reload({timeout: 90000}),
    eval: (fn, arg) => arg === undefined ? page.evaluate(fn) : page.evaluate(fn, arg),
    click: selector => page.click(selector, {label: 'Activate acceptance test control'}),
    fill: (selector, value) => page.fill(selector, value),
    select: (selector, value) => page.selectOption(selector, {value}),
    press: (selector, key) => page.press(selector, key),
    offline: offline => page.cdp('Network.emulateNetworkConditions', {
      offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    }),
    screenshot: path => page.screenshot({path}),
  };
}

async function runAcceptance(page, {
  origin = 'http://127.0.0.1:18584', evidence, host = 'mac96', allowFaults = false, preflight = false,
} = {}) {
  const base = new URL(origin);
  assert.equal(base.origin, origin);
  assert.equal(base.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use the official loopback Expo server');
  const gateway = gatewayReader({host, allowFaults});
  const browserOnly = preflight === 'browser';
  const report = {browser: page.name, origin, model: MODEL, startedAt: new Date().toISOString(),
    asr: 'Injected Web Audio tone and synthetic WSS finals through the official recording controller',
    clipboard: 'Browser clipboard handoff captured in page fixture', cases: []};
  const screenshots = [];
  const tap = async selector => { await page.click(selector); };
  const click = text => tap(textSelector(text));
  const read = selector => page.eval(sel => document.querySelector(sel)?.innerText, selector);
  const exists = selector => page.eval(sel => !!document.querySelector(sel), selector);
  const wait = (selector, pattern) => until(() => read(selector),
    value => typeof value === 'string' && (!pattern || pattern.test(value)), selector + ' ' + (pattern ?? ''));
  const gone = selector => until(() => exists(selector), present => !present, selector + ' hidden');
  const audit = () => page.eval(() => {
    const {releaseResponse, ...state} = window.textRefinementAudit;
    return state;
  });
  const activeBody = () => read(id('draft-content'));
  const settings = async () => {
    await tap(label('打开设置'));
    await tap(label('文字整理'));
    await wait(id('refinement-panel'));
  };
  const closeSettings = async () => { await tap(close); await gone(close); };
  const disclosure = () => click('独立文本模型服务');
  const openRows = async () => {
    await settings();
    await tap(id('segment-review-open'));
    await wait(id('sheet-content'), /返回文字整理/);
  };
  const pick = async ({sequence, raw}) => {
    await click('第 ' + sequence + ' 段 · ' + raw);
    const value = await wait(review, /原始转写/);
    assert.ok(value.includes(raw));
  };
  const consent = async segment => {
    await openRows();
    await pick(segment);
    const text = await wait(review, /授权修复本段/);
    assert.ok(text.includes(SERVICE) && text.includes(MODEL) && text.includes(segment.raw));
    return text;
  };
  const copy = async button => {
    const prior = (await audit()).clipboardWrites.length;
    await tap(button);
    const after = await until(audit, state => state.clipboardWrites.length > prior, 'one clipboard handoff');
    assert.equal(after.clipboardWrites.length, prior + 1);
    return after.clipboardWrites.at(-1);
  };
  const exactDraft = expected => until(activeBody, body => body === expected, 'exact draft ' + expected);
  const sourceDraft = async expected => {
    assert.equal(await copy(label('复制全文')), expected, 'exact Markdown source');
    return expected;
  };
  function delta(before, after, expected) {
    assert.equal(after.run, before.run, 'Mac96 gateway restarted during the test');
    const actual = Object.fromEntries(counters.map(key => [key, after[key] - before[key]]));
    for (const [key, count] of Object.entries(expected)) assert.equal(actual[key], count, key + ' delta');
    return {before: before.requests, after: after.requests, counts: actual,
      events: after.recent.filter(event => event.seq > before.requests)};
  }
  const idle = () => until(gateway.read, stats => stats.inFlight === 0, 'gateway idle', 14000);
  const snap = async name => {
    if (!evidence) return;
    const filename = name + '.png';
    await page.screenshot(join(evidence, filename));
    screenshots.push(filename);
  };
  const checkpoint = async () => {
    if (evidence) await writeFile(join(evidence, 'results.json'), JSON.stringify({...report, screenshots}, null, 2) + String.fromCharCode(10));
  };
  const caseRun = async (name, expected, run) => {
    const row = {name, expected};
    report.cases.push(row);
    try {
      await run(row);
      row.status = 'pass';
    } catch (error) {
      row.status = 'fail';
      row.error = String(error);
      await snap(name + '-failure').catch(() => {});
      throw error;
    } finally { await checkpoint(); }
  };

  if (evidence) await mkdir(evidence, {recursive: true});
  let ownsFault;
  try {
    const start = browserOnly ? null : await idle();
    if (start) {
      assert.equal(start.model, MODEL);
      assert.equal(start.armed, null, 'Gateway has another pending fault');
      report.gatewayRun = start.run;
    } else report.gatewayStats = 'skipped in browser-only preflight';
    await page.init({streamUrl: STREAM_URL, modelRoute: MODEL_ROUTE});
    await page.navigate(origin);
    report.browserDetails = await page.eval(() => ({agent: navigator.userAgent,
      viewport: [innerWidth, innerHeight], pixelRatio: devicePixelRatio}));

    await caseRun('tx01', 'Save/reopen/reload dictionary and managed service, local exact preview, zero transfer before consent', async row => {
      await settings();
      assert.equal(await page.eval(sel => document.querySelector(sel).value, PRESET), 'raw');
      await page.select(PRESET, 'dictionary');
      await click('个人词库');
      await click('新增词条');
      await page.fill(label('误识别别名（每行一个）'), '库伯内提斯');
      await page.fill(label('标准写法'), 'Kubernetes');
      await click('语境匹配');
      await page.fill(label('语境关键词（每行一个）'), '容器');
      await click('确认词条');
      await click('保存整理设置');
      await wait(id('refinement-panel'), /已保存整理设置/);
      await tap(label('偏好设置'));
      await tap(label('文字整理'));
      await click('个人词库');
      await wait(id('refinement-panel'), /库伯内提斯 → Kubernetes/);
      assert.equal(await page.eval(sel => document.querySelector(sel).value, PRESET), 'dictionary');
      const raw = '容器使用库伯内提斯 2 次，不修改 /tmp/sample。';
      await page.fill(FIELD, raw);
      await click('本地试运行');
      row.localPreview = await wait(id('refinement-result'), /模型请求尝试:\s*0/);
      assert.ok(row.localPreview.includes(raw));
      assert.ok(row.localPreview.includes('容器使用Kubernetes 2 次，不修改 /tmp/sample。'));
      await snap('tx01-local');

      await page.select(PRESET, 'clean');
      await disclosure();
      const managed = id('refinement-managed-model');
      await page.select(MODEL_MODE, 'mac96');
      await wait(managed, /Bearer · 本机钥匙串托管/);
      await click('保存整理设置');
      await wait(id('refinement-panel'), /已保存整理设置/);
      await page.reload();
      await settings();
      await disclosure();
      row.managed = await wait(managed, /Bearer · 本机钥匙串托管/);
      for (const value of [MODEL, SERVICE, 'Bearer · 本机钥匙串托管']) assert.ok(row.managed.includes(value));
      await wait(id('refinement-model-settings'), new RegExp(CONTRACT));
      assert.equal(await page.eval(sel => document.querySelector(sel).value, PRESET), 'clean');
      await click('个人词库');
      await wait(id('refinement-panel'), /库伯内提斯 → Kubernetes/);
      await snap('tx01-managed-reload');
      await page.fill(FIELD, TERM);
      await page.press(FIELD, 'Tab');
      row.focus = await page.eval(() => document.activeElement?.textContent);
      assert.equal(row.focus, '本地试运行');
      await click('AI 试运行…');
      const consentCard = id('refinement-web-consent');
      row.consent = await wait(consentCard, /授权并试运行/);
      assert.ok(row.consent.includes(SERVICE));
      row.layout = await page.eval(({sheet, card}) => {
        const scroll = document.querySelector(sheet), managed = document.querySelector(card);
        return {width: innerWidth, height: innerHeight, scrollHeight: scroll.scrollHeight,
          clientHeight: scroll.clientHeight, scrollTop: scroll.scrollTop,
          scrollWidth: scroll.scrollWidth, clientWidth: scroll.clientWidth,
          managedScrollWidth: managed.scrollWidth, managedClientWidth: managed.clientWidth};
      }, {sheet: id('sheet-content'), card: managed});
      assert.ok(row.layout.scrollHeight > row.layout.clientHeight && row.layout.scrollTop > 0);
      assert.equal(row.layout.scrollWidth, row.layout.clientWidth);
      assert.equal(row.layout.managedScrollWidth, row.layout.managedClientWidth);
      await snap('tx01-consent');
      await click('取消');
      await gone(consentCard);
      await closeSettings();
      assert.equal(await activeBody(), '文稿为空');
      const work = await audit();
      assert.equal(work.microphone, 0);
      assert.deepEqual(work.model, []);
      assert.deepEqual(work.deliveries, []);
      if (start) row.gateway = delta(start, await idle(), {requests: 0, modelDispatched: 0});
    });

    const segments = [];
    let source = '';
    async function record(raw) {
      const sequence = segments.length + 1;
      await page.eval(text => window.textRefinementAudit.queued.push(text), raw);
      const count = (await audit()).recordings.length;
      await page.press(id('voice-pane'), 'Enter');
      await until(audit, state => state.recordings.length === count + 1 && state.recordings.at(-1).bytes > 640,
        'PCM from the app recorder', 15000);
      await click('停止');
      source = [source, raw].filter(Boolean).join(' ');
      const work = await until(audit, state => state.recordings.at(-1)?.final === raw, 'streaming final');
      assert.deepEqual(work.errors, []);
      assert.equal(work.recordings.at(-1).stopped, true);
      await exactDraft(source);
      segments.push({sequence, raw});
      return segments.at(-1);
    }
    let term, control;
    await caseRun('tx02-preflight', 'Consecutive official-controller finals, selected segment consent and dismiss with zero transfers', async row => {
      await tap(label('打开设置'));
      await tap(label('语音服务'));
      await wait(id('asr-protocol'));
      const recognitionAddress = label('识别服务地址');
      if (!await exists(recognitionAddress)) await tap(label('更改地址'));
      await page.fill(recognitionAddress, STREAM_URL);
      await click('应用地址');
      const toggle = label('授权此识别服务');
      if (await page.eval(sel => document.querySelector(sel)?.getAttribute('aria-checked'), toggle) !== 'true') await tap(toggle);
      await click('授权');
      await until(audit, state => state.microphone === 1, 'fixture microphone permission');
      await closeSettings();
      await tap(label('展开右侧设备'));
      await click('本地文稿');
      term = await record(TERM);
      control = await record(CONTROL);
      await openRows();
      row.segmentList = await read(id('sheet-content'));
      assert.ok(row.segmentList.indexOf(term.raw) < row.segmentList.indexOf(control.raw));
      await pick(term);
      row.consent = await wait(review, /授权修复本段/);
      assert.ok(row.consent.includes(SERVICE));
      assert.ok(!row.consent.includes(control.raw));
      await snap('tx02-segment-consent');
      await tap(id('native-review-dismiss-consent'));
      await gone(review);
      await closeSettings();
      row.fullDraft = await sourceDraft(source);
      const work = await audit();
      assert.deepEqual(work.model, []);
      assert.deepEqual(work.deliveries, []);
      assert.equal(work.microphone, 3, 'permission check plus two recordings');
      assert.equal(new Set(work.recordings.map(recording => recording.id)).size, 2);
      row.recordings = work.recordings.map(({id, ...recording}) => recording);
      if (start) row.gateway = delta(start, await idle(), {requests: 0, modelDispatched: 0});
    });
    if (preflight) return report;

    const duplicate = selector => page.eval(sel => {
      const target = document.querySelector(sel);
      target.click();
      target.click();
    }, selector);

    async function request(segment, {repeat = false, held = false} = {}) {
      const consentText = await consent(segment);
      const before = await idle();
      const count = (await audit()).model.length;
      if (held) await page.eval(() => { window.textRefinementAudit.holdResponse = true; });
      if (repeat) await duplicate(id('native-review-authorize'));
      else await tap(id('native-review-authorize'));
      const activity = await until(audit, state => state.model.length > count, 'one browser POST');
      assert.equal(activity.model.length, count + 1);
      const posted = activity.model[count];
      assert.equal(posted.model, MODEL);
      assert.equal(posted.schema, 'voice-input.refinement.edits.v1');
      assert.equal(posted.browserBearer, false);
      assert.deepEqual(Object.keys(posted.identity).sort(), ['attemptId', 'profileVersion', 'segmentId']);
      assert.deepEqual(Object.keys(posted.data).sort(), ['allowed', 'context', 'formatIntent', 'inputText', 'locale', 'rawText', 'terms', 'userHint']);
      assert.equal(posted.data.rawText, segment.raw);
      assert.equal(posted.data.inputText, segment.raw);
      assert.deepEqual(posted.data.terms, []);
      assert.equal(posted.data.context, '');
      assert.equal(posted.data.userHint, '');
      return {before, count, consentText, wallStart: Date.now()};
    }

    async function complete(test, {before, count, consentText}, gatewayExpected) {
      const work = await audit();
      assert.equal(work.model.length, count + 1);
      assert.deepEqual(work.deliveries, []);
      const {identity, started, ...posted} = work.model[count];
      test.browserPost = {...posted, sequence: test.sequence};
      test.consent = consentText;
      test.gateway = delta(before, await idle(), gatewayExpected);
      return posted;
    }

    async function decide(row, segment, expectedSuggestion, choice) {
      row.sequence = segment.sequence;
      row.fullDraftBefore = source;
      const token = await request(segment, {repeat: choice === 'duplicate'});
      row.review = await wait(review, /审阅建议/);
      const posted = await complete(row, token, {requests: 1, accepted: 1, modelDispatched: 1, modelCompleted: 1});
      assert.equal(posted.gatewayStatus, 200);
      assert.equal(posted.response?.model, MODEL);
      assert.ok(Array.isArray(posted.response?.candidate.edits));
      assert.ok(posted.response.candidate.edits.length === 0 || row.review.includes('AI 建议'));
      assert.ok(row.review.includes(segment.raw));
      assert.equal(await activeBody(), source, 'review must not rewrite the draft');
      row.expectedSuggestion = expectedSuggestion;
      row.suggestionMatches = expectedSuggestion === null ? /模型建议保留原文/.test(row.review)
        : row.review.split(String.fromCharCode(10)).includes(expectedSuggestion) && posted.response.candidate.edits.length > 0;
      await snap(row.name + '-review');
      if (row.suggestionMatches && expectedSuggestion !== null && (choice === 'adopt' || choice === 'duplicate')) {
        assert.equal(source.split(segment.raw).length, 2, 'unique source range in this fixture');
        if (choice === 'duplicate') await duplicate(id('native-review-adopt'));
        else await tap(id('native-review-adopt'));
        source = source.replace(segment.raw, expectedSuggestion);
      } else await tap(id('native-review-keep'));
      await gone(review);
      await closeSettings();
      row.fullDraftAfter = await sourceDraft(source);
      assert.ok(row.fullDraftAfter.includes(control.raw));
      assert.equal((await audit()).model.length, token.count + 1);
      if (!row.suggestionMatches) {
        row.quality = 'fail';
        report.qualityMismatches = [...(report.qualityMismatches ?? []), row.name];
      }
    }

    await caseRun('tx02-term-apply-once', 'Selected term correction preserves protected values and control; repeated activation makes one POST and one rewrite',
      row => decide(row, term, FIXED_TERM, 'duplicate'));
    await caseRun('tx02-correct-protected', 'Keep correct text, meaningful repetition, doubt, negation, numbers, code and path', async row => {
      await decide(row, control, null, 'keep');
      const protectedText = '也许先保持原样，不要更改 12.5%，保留 const x = 7 和 /tmp/preserve.md。';
      const protectedRow = await record(protectedText);
      row.protectedCase = {name: 'tx02-protected-fields'};
      await decide(row.protectedCase, protectedRow, null, 'keep');
    });
    await caseRun('tx02-self-correction', 'Offer the explicit final intent and use only the verified range', async row => {
      await decide(row, await record(CORRECTION), FIXED_CORRECTION, 'adopt');
    });
    await caseRun('tx02-hesitation-keep', 'See redundant speech suggestion and explicitly keep the original', async row => {
      await decide(row, await record('嗯，请把这份内容保存。'), '请把这份内容保存。', 'keep');
    });

    await caseRun('tx02-stale-late-reply', 'A genuine model reply delayed to the app cannot replace a segment after its range is edited', async row => {
      const segment = await record('先先保存这份复核文稿。');
      row.sequence = segment.sequence;
      const token = await request(segment, {held: true});
      await until(audit, state => state.model[token.count]?.held, 'genuine response held before returning to the app');
      await closeSettings();
      await tap(label('编辑文稿'));
      assert.equal(await page.eval(sel => document.querySelector(sel).value, label('Markdown 源文')), source);
      source = source.replace(segment.raw, '手工编辑这份复核文稿。');
      await page.fill(label('Markdown 源文'), source);
      await tap(label('保存文稿'));
      await sourceDraft(source);
      await page.eval(() => window.textRefinementAudit.releaseResponse());
      await until(audit, state => state.model[token.count]?.released, 'late genuine reply released');
      await openRows();
      await pick(segment);
      row.review = await wait(review, /文稿已变化，仍可复制原文/);
      assert.equal(await exists(id('native-review-adopt')), false);
      row.originalCopy = await copy(textSelector('复制原文'));
      assert.equal(row.originalCopy, segment.raw);
      await snap('tx02-stale-late-reply');
      await complete(row, token, {requests: 1, modelDispatched: 1, modelCompleted: 1});
      await closeSettings();
      row.fullDraftAfter = await sourceDraft(source);
    });

    async function faultCase(row, mode, pattern) {
      const segment = await record('先先保存故障复核文稿' + segmentSuffix(mode) + '。');
      row.sequence = segment.sequence;
      const consentText = await consent(segment);
      const before = await idle();
      const count = (await audit()).model.length;
      if (mode === 'offline') await page.offline(true);
      else { gateway.arm(mode === 'cancel' ? 'late' : mode); ownsFault = mode === 'cancel' ? 'late' : mode; }
      try {
        await tap(id('native-review-authorize'));
        if (mode === 'cancel') {
          await until(gateway.read, state => state.modelCompleted === before.modelCompleted + 1,
            'Mac96 completed the intentionally delayed reply');
          await tap(id('native-review-cancel'));
        }
        row.review = await wait(review, pattern);
      } finally {
        if (mode === 'offline') await page.offline(false);
        else { gateway.disarm(ownsFault); ownsFault = undefined; }
      }
      assert.ok(row.review.includes(segment.raw));
      assert.equal(await exists(id('native-review-adopt')), false);
      row.originalCopy = await copy(textSelector('复制原文'));
      assert.equal(row.originalCopy, segment.raw);
      await snap(row.name);
      const expected = mode === 'offline' ? {requests: 0, modelDispatched: 0}
        : ['busy', 'bad-schema'].includes(mode) ? {requests: 1, modelDispatched: 0, replied: 1}
          : {requests: 1, modelDispatched: 1, modelCompleted: 1, disconnected: 1, replied: 0};
      await complete(row, {before, count, consentText}, expected);
      await closeSettings();
      row.fullDraftAfter = await sourceDraft(source);
    }

    await caseRun('tx02-offline', 'Browser offline, one local attempt, zero Mac96 requests and original still copyable',
      row => faultCase(row, 'offline', /无法连接文本服务/));
    if (allowFaults) {
      for (const [mode, explanation, pattern] of [
        ['busy', '503 is terminal and there is no model dispatch or retry', /文本服务暂时不可用/],
        ['bad-schema', 'Invalid structured response is rejected', /文本修复结果无法使用/],
        ['cancel', 'Explicit in-flight cancellation aborts an already completed model reply', /本次文本授权已取消/],
        ['late', 'Five second deadline aborts the late Mac96 reply', /文本修复超时/],
      ]) await caseRun('tx02-' + mode, explanation, row => faultCase(row, mode, pattern));
    } else report.skipped = ['busy', 'bad-schema', 'cancel', 'late'];

    await caseRun('tx02-reload-next', 'Reload preserves exact draft and segment order without retries; next authorization is independent', async row => {
      const before = await idle();
      row.recordings = (await audit()).recordings.map(({id, ...recording}) => recording);
      await page.reload();
      row.fullDraftReloaded = await sourceDraft(source);
      await openRows();
      row.segmentList = await read(id('sheet-content'));
      let last = -1;
      for (const item of segments) {
        const location = row.segmentList.indexOf('第 ' + item.sequence + ' 段 · ' + item.raw);
        assert.ok(location > last, 'reloaded order for segment ' + item.sequence);
        last = location;
      }
      await closeSettings();
      await delay(1200);
      row.reloadGateway = delta(before, await idle(), {requests: 0, modelDispatched: 0});
      assert.deepEqual((await audit()).model, []);
      await tap(label('打开设置'));
      await tap(label('语音服务'));
      await click('授权');
      await until(audit, state => state.microphone === 1, 'fixture microphone permission after reload');
      await closeSettings();
      await decide(row, await record('这段正确，请正常保留。'), null, 'keep');
      await snap('tx02-full-draft');
    });
  } finally {
    if (ownsFault) gateway.disarm(ownsFault);
    report.finishedAt = new Date().toISOString();
    await checkpoint();
  }
  if (report.qualityMismatches?.length) assert.fail('Model quality mismatches: ' + report.qualityMismatches.join(', '));
  return report;
}

function segmentSuffix(mode) {
  return {offline: '甲', busy: '乙', 'bad-schema': '丙', cancel: '丁', late: '戊'}[mode];
}

async function main() {
  const {chromium} = require('playwright');
  const browser = await chromium.launch({channel: process.env.VOICE_BROWSER_CHANNEL});
  try {
    const context = await browser.newContext({locale: 'zh-CN', viewport: {width: 320, height: 568}, serviceWorkers: 'block'});
    const page = await context.newPage();
    page.setDefaultTimeout(8500);
    const report = await runAcceptance(playwrightPage(page, context, browser.version()), {
      origin: process.env.VOICE_WEB_ORIGIN,
      evidence: process.env.VOICE_TEXT_EVIDENCE && resolve(process.env.VOICE_TEXT_EVIDENCE),
      host: process.env.VOICE_TEXT_GATEWAY_HOST, allowFaults: process.env.VOICE_TEXT_GATEWAY_FAULTS === '1',
      preflight: ['1', 'browser'].includes(process.env.VOICE_TEXT_PREFLIGHT) && process.env.VOICE_TEXT_PREFLIGHT,
    });
    console.log(JSON.stringify(report, null, 2));
  } finally { await browser.close(); }
}

module.exports = {egoPage, runAcceptance};
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
