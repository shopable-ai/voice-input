// From apps/voice-input-mobile, with Playwright resolvable:
// VOICE_BROWSER_CHANNEL=chrome node --test tests/web-pointing-entry.acceptance.cjs
// Optional POINTING_ENTRY_RUN=<unique tag> saves PNGs and JSON under f52-connection-2026-12-27/flow.
const assert = require('node:assert/strict');
const {mkdir, readFile, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {before, after, test} = require('node:test');
const {setTimeout: delay} = require('node:timers/promises');
const {buildPointingApp, openPointingApp, openConnection} = require('./fixtures/web-pointing-entry.cjs');
const {sha256} = require('./fixtures/focused-web-receiver.cjs');

const spokenA = '把这个方向设为电脑 A';
const streamUrl = 'wss://pointing-asr.example.test/online';
const profiles = [
  {key:'A', yaw:-17, halfWidth:20, halfHeight:9},
  {key:'B', yaw:17, halfWidth:19, halfHeight:8},
];
const buttons = (scope, name) => scope.getByRole('button', {name, exact:true});
const text = (scope, value) => scope.getByText(value, {exact:true});
const caption = page => page.getByTestId('voice-transcript-caption');
const overlays = '[role="dialog"],[role="alertdialog"],[data-testid="sheet-backdrop"],[data-testid="receiver-delivery-preview"]';
const written = '电脑已完成写入';
let app, browser, evidence;
const records = {};

before(async ({signal}) => {
  const tag = process.env.POINTING_ENTRY_RUN;
  if (tag) {
    assert.match(tag, /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
    const base = join(__dirname, '../evidence/f52-connection-2026-12-27/flow');
    await mkdir(base, {recursive:true});
    evidence = join(base, tag);
    await mkdir(evidence);
  }
  app = await buildPointingApp({signal});
  browser = await app.launch();
});
after(async () => {
  try { await browser?.close(); }
  finally { await app?.close(); }
  if (evidence) await writeFile(join(evidence, 'audit.json'), JSON.stringify({
    browser:browser?.version(), browserClosed:!browser?.isConnected(), files:app?.files, sources:app?.sources,
    runnerSha256:sha256(await readFile(__filename)),
    substitutes:['Android gate and native bridge', 'pairing authorization and direction samples', 'offline command PCM and decoder',
      'browser microphone tone and streaming ASR responses', 'two isolated browser fields behind receiver fixtures'],
    cases:records,
  }, null, 2) + '\n');
});

const lane = ({senderId, targetDeviceId, pairingEpoch, pin}) => ({senderId, targetDeviceId, pairingEpoch, pin});
const id = ({targetDeviceId, pairingEpoch, address, deviceName}) => ({targetDeviceId, pairingEpoch, address, deviceName});
function profileKey(binding) {
  const {senderId, targetDeviceId, pairingEpoch, pin} = lane(binding);
  return sha256(JSON.stringify([senderId, targetDeviceId, pairingEpoch, pin]));
}
const management = audit => audit.bridge.filter(({action}) => ['pair', 'select', 'inspect', 'revoke', 'discover'].includes(action));
const withoutAction = ({action, ...row}) => row;

async function until(check, description) {
  const deadline = Date.now() + 8000;
  while (!await check()) {
    assert.ok(Date.now() < deadline, 'Timed out waiting for ' + description);
    await delay(25);
  }
}

async function withApp(t, name, options, check) {
  const run = await openPointingApp(browser, app, options);
  const record = records[name] = {passed:false, catalogue:Object.fromEntries(Object.entries(run.catalogue).map(([key, row]) => [key, id(row)])), screenshots:[]};
  const shot = async label => {
    if (!evidence) return;
    const file = name + '-' + label + '.png';
    record.screenshots.push({file, sha256:sha256(await run.page.screenshot({path:join(evidence, file), animations:'disabled'}))});
  };
  try {
    await check(run, record, shot);
    assert.deepEqual(run.blocked, [], 'No request outside the isolated application and fixture endpoints');
    assert.deepEqual(run.errors, []);
    record.passed = true;
  } catch (error) {
    record.error = String(error);
    t.diagnostic(JSON.stringify({error:record.error, ui:await run.page.locator('body').innerText().catch(() => ''),
      audit:await run.audit().catch(() => null), errors:run.errors.map(String), blocked:run.blocked}));
    throw error;
  } finally {
    try {
      record.browserAudit = await run.audit().catch(() => null);
      record.timeline = run.timeline;
    } finally { await run.close(); }
  }
}

async function select(sheet, binding) {
  const row = sheet.getByTestId('destination-computer').filter({hasText:binding.address});
  await row.click();
  await row.and(sheet.locator('[aria-checked="true"]')).waitFor();
  assert.equal(await row.getByTestId('computer-row-address').innerText(), binding.address);
}

async function pair(sheet, {code}, binding, count) {
  await buttons(sheet, '手动添加').click();
  await sheet.getByRole('textbox', {name:'地址', exact:true}).fill(binding.address);
  await sheet.getByRole('textbox', {name:'配对码', exact:true}).fill(code);
  await buttons(sheet, '配对').click();
  await text(sheet.getByTestId('computer-counts'), '已配对 ' + count + ' 台 · 在线 ' + count + ' 台').waitFor();
  await sheet.getByTestId('configured-computer').filter({hasText:binding.address}).waitFor();
}

async function enterCalibration(sheet) {
  await buttons(sheet, '指向选机').click();
  const setup = sheet.getByTestId('pointing-setup');
  await buttons(setup, '校准方向').click();
  return setup;
}

async function listen(page, setup, result, deferDecode = false) {
  await page.evaluate(({result, deferDecode}) => Object.assign(pointingEntry, {result, deferDecode}), {result, deferDecode});
  await buttons(setup, '说口令选电脑').click();
  await buttons(setup, '说完了').click();
}

function receiverState(receivers) {
  return Object.values(receivers).map(r => [r.captureCount, r.posts.length, r.writes.length, r.queries.length]);
}

async function unchanged(run, before) {
  const after = await run.audit();
  assert.deepEqual(after.writes, before.writes, 'No settings write');
  assert.deepEqual(after.directions, before.directions, 'No direction sample');
  assert.deepEqual(management(after), management(before), 'No pairing, discovery, revocation, or selection');
  assert.equal(after.microphone, before.microphone, 'No ordinary dictation microphone');
  assert.deepEqual(receiverState(run.receivers), [[0,0,0,0],[0,0,0,0]], 'No capture, delivery, or query');
}

async function checkChosen(run, setup, before) {
  const a = run.catalogue.A;
  await setup.getByRole('textbox', {name:'本机别名'}).waitFor();
  await text(setup, a.address).waitFor();
  await text(setup, a.deviceName + ' · 已确认电脑').waitFor();
  await setup.getByText(/已采集 0\/15/).waitFor();
  assert.equal(await buttons(setup, '保存方向').count(), 0);
  assert.equal(await text(setup, run.catalogue.B.address).count(), 0);
  await unchanged(run, before);
  assert.equal(await run.page.evaluate(() => pointingEntry.selected), 'B');
}

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function sample(page, yaw, pitch = 0) {
  await page.evaluate(direction => pointingEntry.points = [direction], {yaw,pitch});
}

async function measure(run, setup, {yaw, halfWidth, halfHeight}) {
  const positions = [[yaw,0], [yaw-halfWidth,0], [yaw+halfWidth,0], [yaw,halfHeight], [yaw,-halfHeight]];
  await run.page.evaluate(points => { pointingEntry.points = points.flatMap(([yaw,pitch]) =>
    Array.from({length:3}, () => ({yaw,pitch}))); }, positions);
  const labels = ['中心', '左侧', '右侧', '上方', '下方'];
  for (let count = 0; count < 15; count++) {
    await text(setup, '对准' + labels[Math.floor(count / 3)] + ' · 第 ' + (count % 3 + 1) + ' 次（已采集 ' + count + '/15）').waitFor();
    await buttons(setup, '采集方向').click();
  }
  await setup.getByText(/^已采集 15 次/).waitFor();
}

async function trial(run, setup, yaw, expected) {
  const before = (await run.audit()).bridge.length;
  await sample(run.page, yaw);
  await buttons(setup, '试指').click();
  await setup.getByRole('status').filter({hasText:expected}).waitFor();
  await until(() => buttons(setup, '试指').isEnabled(), 'trial complete');
  return (await run.audit()).bridge.slice(before);
}

async function configureSpeech(page) {
  await buttons(page.getByTestId('app-toolbar'), '打开设置').click();
  const settings = page.getByRole('dialog', {name:'设置', exact:true});
  await buttons(settings, '更改地址').click();
  await settings.getByRole('textbox', {name:'识别服务地址', exact:true}).fill(streamUrl);
  await buttons(settings, '应用地址').click();
  const consent = settings.getByRole('switch', {name:'授权此识别服务', exact:true});
  if (!await consent.isChecked()) await consent.click();
  await consent.and(settings.locator('[aria-checked="true"]')).waitFor();
  await buttons(settings, '关闭').click();
  await settings.waitFor({state:'hidden'});
}

async function installSpeech(context) {
  const results = [spokenA, '乙机实时终稿。', '甲机最后终稿。', '这段必须取消。'];
  const streams = [];
  const errors = [];
  await context.routeWebSocket(streamUrl, peer => {
    const stream = {index:streams.length, bytes:0, stops:0};
    streams.push(stream);
    const result = results[stream.index];
    const reply = (value, final) => peer.send(JSON.stringify({mode:'online', wav_name:stream.id,
      text_mode:'snapshot', text:value, is_final:final, through_samples:stream.bytes / 2}));
    stream.reply = reply;
    peer.onMessage(message => {
      try {
        if (typeof message !== 'string') {
          assert.ok(stream.id && stream.stops === 0 && message.length > 0 && message.length % 2 === 0);
          const first = stream.bytes === 0;
          stream.bytes += message.length;
          if (first) reply(result.slice(0, 3), false);
          return;
        }
        const control = JSON.parse(message);
        if (control.is_speaking === true) {
          assert.ok(result && !stream.id && control.wav_name);
          assert.equal(control.wav_format, 'pcm');
          assert.equal(control.audio_fs, 16000);
          stream.id = control.wav_name;
        } else {
          assert.deepEqual(control, {is_speaking:false});
          assert.ok(stream.bytes && !stream.stops);
          stream.stops++;
          if (stream.index < 3) reply(result, true);
        }
      } catch (error) { errors.push(error); peer.close(); }
    });
    peer.onClose(() => { stream.closed = true; });
  });
  return {streams, results, errors};
}

async function watchDelivery(page) {
  await page.evaluate(({overlays, written}) => {
    const changes = window.pointingEntry.delivery = {windows:[], successes:0};
    let previous;
    new MutationObserver(records => {
      const current = document.querySelector('[data-testid="voice-transcript-caption"]')?.textContent;
      if (current?.includes(written) && !previous?.includes(written)) changes.successes++;
      previous = current;
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType === 1 && (node.matches(overlays) || node.querySelector(overlays))) changes.windows.push(node.outerHTML.slice(0,140));
      }
    }).observe(document.body, {childList:true, subtree:true, characterData:true});
  }, {overlays, written});
}

async function touchHold(run) {
  const box = await run.page.getByTestId('voice-pane').boundingBox();
  assert.ok(box);
  const device = await run.context.newCDPSession(run.page);
  const point = {x:Math.round(box.x + box.width / 2), y:Math.round(box.y + box.height / 2)};
  await device.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[point]});
  return {
    async end(type = 'touchEnd') {
      try { await device.send('Input.dispatchTouchEvent', {type, touchPoints:[]}); }
      finally { await device.detach(); }
    },
  };
}

async function verifyDelivery(run, voice, record, shot) {
  const {page, receivers} = run;
  const fields = async () => Object.fromEntries(await Promise.all(Object.entries(receivers).map(async ([key, receiver]) =>
    [key, await receiver.fields.read()])));
  record.dictation = [];
  await watchDelivery(page);
  for (const [index, [key, yaw, tap]] of [['A',-17,false], ['B',17,true], ['A',-17,false]].entries()) {
    const previous = await fields();
    const counts = receiverState(receivers);
    const auditBefore = await run.audit();
    await sample(page, yaw);
    const hold = !tap && await touchHold(run);
    if (tap) await page.getByTestId('voice-transcript').tap();
    const value = voice.results[index];
    const first = value.slice(0, 3), revised = value.slice(0, 5);
    await caption(page).and(text(page, first)).waitFor();
    const stream = voice.streams[index];
    stream.reply(revised, false);
    await caption(page).and(text(page, revised)).waitFor();
    assert.equal(voice.streams.length, index + 1);
    assert.equal(stream.stops, 0);
    const during = (await run.audit());
    assert.equal(during.microphone, auditBefore.microphone + 1);
    assert.deepEqual(during.directions.slice(auditBefore.directions.length), [{yaw,pitch:0}]);
    assert.deepEqual(during.bridge.slice(auditBefore.bridge.length).filter(e => e.action === 'check').map(withoutAction), [id(run.catalogue[key])]);
    assert.deepEqual(management(during), management(auditBefore));
    for (const [i, receiver] of Object.values(receivers).entries()) {
      assert.equal(receiver.captureCount, counts[i][0] + (receiver === receivers[key] ? 1 : 0));
      assert.equal(receiver.posts.length, counts[i][1]);
    }
    assert.deepEqual(await fields(), previous, 'No field mutation before Stop or release');
    await sample(page, -yaw); // The simulated direction changes during the original recording.
    await shot('dictation-' + index + '-partial');
    if (tap) await buttons(page, '停止').tap(); else await hold.end();
    await caption(page).and(page.getByText(written, {exact:false})).waitFor();
    assert.equal(stream.stops, 1);
    assert.equal(await page.locator(overlays).count(), 0);
    assert.deepEqual(await page.evaluate(() => pointingEntry.delivery), {windows:[], successes:index + 1});
    const receiver = receivers[key];
    assert.equal(receiver.posts.length, counts[key === 'A' ? 0 : 1][1] + 1);
    const {wire, receipt} = receiver.writes.at(-1);
    const payload = value; // The voice command here is ordinary dictation.
    assert.equal(wire.payload, payload);
    for (const field of ['senderId','targetDeviceId','pairingEpoch']) assert.equal(wire[field], run.catalogue[key][field]);
    assert.equal(wire.invocationId, receiver.captureLog.at(-1).id);
    assert.equal(receipt.deliveryId, wire.deliveryId);
    assert.equal(receipt.state, 'APPLIED');
    assert.equal(receipt.applyStatus, 'PROVED');
    const actual = await fields();
    const {text:old, start, end} = previous[key].original;
    const expected = old.slice(0, start) + payload + old.slice(end);
    assert.equal(actual[key].original.text, expected);
    assert.deepEqual(actual[key].control, previous[key].control);
    assert.deepEqual(actual[key].alternate, previous[key].alternate);
    assert.equal(actual[key].changes.at(-1).deliveryId, wire.deliveryId);
    const other = key === 'A' ? 'B' : 'A';
    assert.deepEqual(actual[other], previous[other]);
    assert.equal(receivers[other].posts.length, counts[other === 'A' ? 0 : 1][1]);
    const anchor = receipt.appliedAnchor;
    const proved = Buffer.from(actual[key].original.text).subarray(anchor.rangeStart, anchor.rangeEnd);
    assert.equal(proved.toString(), payload);
    assert.equal(sha256(proved), anchor.rangeHash);
    const after = await run.audit();
    assert.deepEqual(after.directions, during.directions, 'No new direction sampled at Stop');
    assert.deepEqual(after.command, during.command, 'The dictation did not invoke command recognition');
    assert.deepEqual(after.writes, during.writes, 'The dictation did not change pointing settings');
    await shot('dictation-' + index + '-success');
    record.dictation.push({gesture:tap?'tap/Stop':'hold/release', target:key, partials:[first,revised],
      final:value, streamId:stream.id, bytes:stream.bytes, stops:stream.stops, expected, actual, receipt});
  }
  assert.equal(new Set(record.dictation.map(r => r.streamId)).size, 3);
  assert.equal(new Set(record.dictation.map(r => r.receipt.deliveryId)).size, 3);

  // Reject an authenticated response for another generation before microphone or exchange.
  const baseline = await run.audit();
  const previous = await fields();
  const priorReceiverState = receiverState(receivers);
  await page.evaluate(() => { pointingEntry.checks.A = 'generation'; });
  await sample(page, -17);
  const bad = await touchHold(run);
  await caption(page).and(page.getByText(/电脑 A 配对不可用/)).waitFor();
  await bad.end();
  await settle(page);
  const rejected = await run.audit();
  assert.equal(rejected.microphone, baseline.microphone);
  const [mismatch] = rejected.checkResponses.slice(baseline.checkResponses.length);
  assert.equal(rejected.checkResponses.length, baseline.checkResponses.length + 1);
  assert.equal(mismatch.requestedEpoch, run.catalogue.A.pairingEpoch);
  assert.notEqual(mismatch.returnedEpoch, mismatch.requestedEpoch);
  assert.equal(mismatch.targetDeviceId, run.catalogue.A.targetDeviceId);
  assert.equal(mismatch.address, run.catalogue.A.address);
  assert.deepEqual(receiverState(receivers), priorReceiverState);
  assert.equal(voice.streams.length, 3);
  assert.deepEqual(await fields(), previous);
  await page.evaluate(() => { delete pointingEntry.checks.A; });
  await shot('wrong-generation');

  const posts = Object.values(receivers).map(r => r.posts.length);
  await sample(page, 17);
  const cancelled = await touchHold(run);
  await caption(page).and(text(page, voice.results[3].slice(0, 3))).waitFor();
  await cancelled.end('touchCancel');
  await until(() => voice.streams[3].closed, 'cancelled socket closed');
  assert.deepEqual(Object.values(receivers).map(r => r.posts.length), posts);
  assert.deepEqual(await fields(), previous);
  assert.deepEqual(voice.errors, []);
  record.dictationNegatives = {generationBlockedBeforeMic:mismatch, cancelledAfterPartial:true, posts, readback:previous};
}

async function confirmManualChoices(run, sheet) {
  const before = (await run.audit()).bridge.length;
  await select(sheet, run.catalogue.A);
  await select(sheet, run.catalogue.B);
  await until(async () => {
    const {writes} = await run.audit();
    return Object.values(run.catalogue).every(row => writes.at(-1)?.receiverProfiles?.[profileKey(row)]?.mode === 'focused');
  }, 'both original pairings have a confirmed destination');
  const selections = (await run.audit()).bridge.slice(before).filter(e => e.action === 'select');
  assert.deepEqual(selections.map(withoutAction), [id(run.catalogue.A), id(run.catalogue.B)]);
}

test('SE13–SE19/C11.2 App menu pairs B/A, calibrates A, and delivers held/tapped dictation A→B→A', {timeout:80_000}, async t => {
  let voice;
  await withApp(t, 'menu', {readback:true, prepare:async context => { voice = await installSpeech(context); }},
    async (run, record, shot) => {
      const {page, catalogue:{A,B}} = run;
      await configureSpeech(page);
      const sheet = await openConnection(page, 'menu');
      await text(sheet.getByTestId('configured-computer-empty'), '尚未配置电脑').waitFor();
      assert.equal(await buttons(sheet, '指向选机').count(), 0);
      await pair(sheet, run, B, 1);
      assert.equal(await buttons(sheet, '指向选机').count(), 0);
      await pair(sheet, run, A, 2);
      const paired = (await run.audit()).bridge.filter(e => e.action === 'pair');
      assert.deepEqual(paired.map(withoutAction), [id(B), id(A)]);
      await confirmManualChoices(run, sheet);
      const baseline = await run.audit();
      assert.deepEqual(baseline.command, []);
      assert.equal(baseline.microphone, 0);
      const setup = await enterCalibration(sheet);
      assert.deepEqual((await run.audit()).command, []);
      await unchanged(run, baseline);
      await listen(page, setup, spokenA);
      await checkChosen(run, setup, baseline);
      assert.deepEqual((await run.audit()).command, ['prepare','start','stop','release','decode']);
      await shot('fixed-command-A');
      record.command = {input:spokenA, chosen:id(A), retained:id(B), automaticSamples:0};

      for (const [index, spec] of profiles.entries()) {
        const binding = run.catalogue[spec.key];
        const before = (await run.audit()).writes;
        if (index) {
          await buttons(setup, '校准方向').click();
          await buttons(setup, '校准 ' + binding.deviceName + ' · ' + binding.address).click();
        }
        await measure(run, setup, spec);
        assert.deepEqual((await run.audit()).writes, before, '15 measurements alone do not save');
        const current = before.at(-1);
        await buttons(setup, '保存方向').click();
        await setup.getByText(binding.address + ' · 已校准', {exact:true}).waitFor();
        const after = (await run.audit()).writes;
        assert.equal(after.length, before.length + 1);
        const key = profileKey(binding);
        const range = {yaw:spec.yaw,pitch:0,halfWidth:spec.halfWidth,halfHeight:spec.halfHeight};
        assert.deepEqual(after.at(-1), {...current, receiverProfiles:{...current.receiverProfiles,
          [key]:{...current.receiverProfiles[key], range}}});
        assert.ok(await buttons(setup, '确认启用').isDisabled());
      }
      record.calibrated = (await run.audit()).writes.at(-1).receiverProfiles;
      assert.equal((await run.audit()).directions.length, 30);
      assert.equal(await page.evaluate(() => pointingEntry.selected), 'B');

      const preTrial = await run.audit();
      await page.evaluate(() => { pointingEntry.checks.A = 'delay'; });
      await sample(page, -17);
      await buttons(setup, '试指').click();
      await setup.getByRole('status').filter({hasText:'正在检查连接'}).waitFor();
      await page.waitForFunction(() => !!pointingEntry.finishCheck);
      await buttons(setup, '取消试指').click();
      await page.evaluate(() => { pointingEntry.finishCheck(); delete pointingEntry.checks.A; });
      await settle(page);
      assert.equal(await setup.getByRole('status').count(), 0);
      await setup.getByText(/已试指 0\/2/).waitFor();
      await page.evaluate(() => { pointingEntry.checks.A = 'offline'; });
      assert.deepEqual((await trial(run, setup, -17, /电脑 A 离线/)).map(withoutAction), [id(A)]);
      await setup.getByText(/已试指 0\/2/).waitFor();
      assert.ok(await buttons(setup, '确认启用').isDisabled());
      await page.evaluate(() => { delete pointingEntry.checks.A; });
      await sample(page, 90);
      const beforeMiss = (await run.audit()).bridge.length;
      await buttons(setup, '试指').click();
      await setup.getByRole('status').filter({hasText:/超出电脑方向范围/}).waitFor();
      assert.equal((await run.audit()).bridge.length, beforeMiss, 'No check for an unmatched angle');
      await sample(page, 0);
      await buttons(setup, '试指').click();
      await setup.getByRole('status').filter({hasText:/方向太接近/}).waitFor();
      assert.equal((await run.audit()).bridge.length, beforeMiss, 'No check for a tied direction');
      assert.deepEqual((await trial(run, setup, -17, A.address)).map(withoutAction), [id(A)]);
      await setup.getByText(/已试指 1\/2/).waitFor();
      assert.deepEqual((await trial(run, setup, -17, A.address)).map(withoutAction), [id(A)]);
      await setup.getByText(/已试指 1\/2/).waitFor();
      assert.ok(await buttons(setup, '确认启用').isDisabled());
      await page.evaluate(() => { pointingEntry.checks.B = 'generation'; });
      assert.deepEqual((await trial(run, setup, 17, /电脑 B 配对不可用/)).map(withoutAction), [id(B)]);
      await setup.getByText(/已试指 1\/2/).waitFor();
      assert.ok(await buttons(setup, '确认启用').isDisabled());
      await page.evaluate(() => { delete pointingEntry.checks.B; });
      assert.deepEqual((await trial(run, setup, 17, B.address)).map(withoutAction), [id(B)]);
      await setup.getByText(/已试指 2\/2/).waitFor();
      const postTrial = await run.audit();
      assert.deepEqual(postTrial.writes, preTrial.writes);
      assert.deepEqual(management(postTrial), management(preTrial));
      assert.equal(postTrial.microphone, 0);
      assert.deepEqual(receiverState(run.receivers), [[0,0,0,0],[0,0,0,0]]);
      assert.equal(await page.evaluate(() => pointingEntry.selected), 'B');
      await shot('trials-ready');
      await buttons(setup, '确认启用').click();
      await buttons(setup, '关闭指向选机').waitFor();
      const enabled = (await run.audit()).writes.at(-1);
      assert.match(enabled.pointingEnabled, /^[a-f0-9]{64}$/);
      assert.deepEqual(enabled.receiverProfiles, postTrial.writes.at(-1).receiverProfiles);
      await shot('enabled');
      record.trials = {checks:postTrial.bridge.slice(preTrial.bridge.length), captures:0, deliveries:0, enabled:enabled.pointingEnabled};
      await buttons(sheet, '关闭').click();
      await sheet.waitFor({state:'hidden'});
      await verifyDelivery(run, voice, record, shot);

      // A real manual choice must clear automatic routing again.
      const reopened = await openConnection(page, 'menu');
      await select(reopened, B);
      await until(async () => !(await run.audit()).writes.at(-1).pointingEnabled, 'manual selection clears pointing');
      await buttons(reopened, '指向选机').click();
      assert.ok(await buttons(reopened, '确认启用').isDisabled());
      record.manualExit = {selected:id(B), pointingEnabled:false};
      const local = reopened.getByTestId('destination-local');
      await local.click();
      await local.and(reopened.locator('[aria-checked="true"]')).waitFor();
      await buttons(reopened, '关闭').click();
      await reopened.waitFor({state:'hidden'});
      // The browser controller journals each committed dictation locally before delivery.
      // Check the whole draft for extra text from setup, trials, or cancellation.
      const draft = await page.getByTestId('draft-content').innerText();
      assert.equal(draft.replace(/\s+/g, ' ').trim(), voice.results.slice(0, 3).join(' '));
      record.localDraftReadback = draft;
    });
});

test('SE13 App settings chooses fixed command A with A/B reversed, rejects unknown and late results', async t => {
  await withApp(t, 'settings', {paired:['A','B']}, async (run, record, shot) => {
    const {page} = run;
    const sheet = await openConnection(page, 'settings');
    await confirmManualChoices(run, sheet);
    const before = await run.audit();
    assert.deepEqual(before.command, []);
    const setup = await enterCalibration(sheet);
    await unchanged(run, before);
    assert.deepEqual((await run.audit()).command, []);
    await listen(page, setup, spokenA);
    await checkChosen(run, setup, before);
    await shot('fixed-command-A');
    await buttons(setup, '取消校准').click();
    await buttons(setup, '校准方向').click();
    await listen(page, setup, '把这个方向设为未配对电脑 C');
    await setup.getByRole('status').filter({hasText:'没听清电脑名'}).waitFor();
    assert.equal(await buttons(setup, '采集方向').count(), 0);
    await unchanged(run, before);
    await shot('unpaired-command');
    await listen(page, setup, spokenA, true);
    await setup.getByRole('status').filter({hasText:'正在本机识别'}).waitFor();
    await page.waitForFunction(() => !!pointingEntry.finishDecode);
    await buttons(setup, '取消校准').click();
    await page.evaluate(() => pointingEntry.finishDecode());
    await settle(page);
    assert.equal(await buttons(setup, '采集方向').count(), 0);
    assert.equal(await setup.getByRole('status').count(), 0);
    assert.deepEqual((await run.audit()).command, [...Array(3).fill(['prepare','start','stop','release','decode']).flat(), 'cancel']);
    await unchanged(run, before);
    assert.equal(await page.evaluate(() => pointingEntry.selected), 'B');
    record.command = {input:spokenA, chosen:id(run.catalogue.A), retained:id(run.catalogue.B), unknownBlocked:true, lateDecodeIgnored:true};
  });
});

test('SE13 App connection rejects two paired identities with the same spoken name', async t => {
  await withApp(t, 'same-name', {paired:['B','A'], deviceNames:{B:'电脑 A'}}, async (run, record, shot) => {
    const {page} = run;
    const sheet = await openConnection(page, 'menu');
    await confirmManualChoices(run, sheet);
    const before = await run.audit();
    const setup = await enterCalibration(sheet);
    assert.deepEqual((await run.audit()).command, []);
    await listen(page, setup, spokenA);
    await setup.getByRole('status').filter({hasText:'有多台电脑同名'}).waitFor();
    assert.equal(await buttons(setup, '采集方向').count(), 0);
    for (const row of Object.values(run.catalogue)) await buttons(setup, '校准 ' + row.deviceName + ' · ' + row.address).waitFor();
    await unchanged(run, before);
    assert.equal(await page.evaluate(() => pointingEntry.selected), 'B');
    await shot('duplicate-rejected');
    record.command = {input:spokenA, chosen:null, retained:id(run.catalogue.B), matchingAddresses:Object.values(run.catalogue).map(row => row.address)};
  });
});
