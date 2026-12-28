// Run against npm run web with VOICE_WEB_ORIGIN and a local Playwright installation.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {mkdir, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {before, after, test} = require('node:test');
const {chromium} = require('playwright');
const {installReceiverProbe, beginDelivery, checkDelivery} = require('./fixtures/receiver-feedback.cjs');

const origin = new URL(process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8096').origin;
const streamEndpoint = 'wss://asr.example.test/live';
const target = {kind: 'macos_ax', id: '11111111-1111-4111-8111-111111111111', label: 'TextEdit · 语音验收 A'};
const other = {kind: 'macos_ax', id: '22222222-2222-4222-8222-222222222222', label: 'TextEdit · 语音验收 B'};
const openDesk = {kind: 'opendesk-panel', id: '88888888-8888-4888-8888-888888888888', label: 'OpenDesk · 面板文稿'};
const openDeskBinding = () => ({...pairing, target: openDesk});
const pairing = {state: 'ACTIVE', online: true, receiveReady: true, applyReady: true, target,
  address: 'receiver.local:8088', deviceName: 'Fixture Mac', senderId: '33333333-3333-4333-8333-333333333333',
  targetDeviceId: '44444444-4444-4444-8444-444444444444', pairingEpoch: '55555555-5555-4555-8555-555555555555',
  pin: 'a'.repeat(64), reason: null};
const replacement = {...pairing, pairingEpoch: '77777777-7777-4777-8777-777777777777', target: other};
const invocationPairing = {...pairing, capabilities: {openDeskInvocation: true}};
const payload = '# 中文 + English 🚀\n\n- **第二行**\n';
const segments = '/v1/voice-input/segments';
const unconfirmed = 'Awaiting confirmation from the computer. The original delivery is saved.';
const receiptUnavailable = 'Could not confirm the receipt. Reconnect and check the original delivery.';
const written = 'Written to the computer';
// The English copy is shared. Panel proof is announced on the transcript, never a second visible result.
const writtenToPanel = {announcement: written};
const writtenToPanelZh = {announcement: '已写入电脑'};
const readyZh = '在线 · 松手或点「停止」后，终稿自动发送到这台电脑。';
const readyEn = 'Online · Release or tap Stop to send the final text to this computer automatically.';
const evidence = process.env.VOICE_RECEIVER_EVIDENCE;
let browser;

before(async () => {
  if (evidence) await mkdir(evidence, {recursive: true});
  browser = await chromium.launch({channel: process.env.VOICE_BROWSER_CHANNEL, args:['--use-fake-device-for-media-stream']});
});
after(async () => { await browser?.close(); });

function receipt(body, state, revision, destination = target) {
  const {payload, kind, formatVersion, ...identity} = body;
  return {...identity, receiptId: '66666666-6666-4666-8666-666666666666', revision, state,
    applyStatus: {RECEIVED: 'HELD', APPLYING: 'IN_PROGRESS', UNKNOWN: 'UNCERTAIN', APPLIED: 'PROVED', NOT_APPLIED: 'REJECTED'}[state],
    ...(state === 'APPLIED' && {appliedAnchor: {documentId: destination.id, documentGeneration: 1, revision, rangeStart: 0,
      rangeEnd: Buffer.byteLength(payload), rangeUnit: 'utf8_bytes', rangeHash: body.payloadHash, targetRef: destination.kind}})};
}

async function withReceiver(width, height, run, {binding = pairing, bindingStatus = 200, hasTouch = false, microphone = false,
  controlledVoice = false, locale = 'en-US', recording, prepare, asrTranscripts} = {}) {
  const recordVideo = evidence && recording ? {dir:evidence, size:{width, height}} : undefined;
  const context = await browser.newContext({viewport: {width, height}, locale, serviceWorkers: 'block', hasTouch, recordVideo});
  let video;
  try {
    if (microphone) await context.grantPermissions(['microphone'], {origin});
    const fixture = {binding, bindingStatus, bindingReads: 0, requests: [], management: [], candidates: [], pairFailure: null,
      pairBinding: pairing, respond: () => ({status: 404, receipt: null})};
    await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
    fixture.discover = () => ({json: {version: 1, candidates: fixture.candidates}});
    await context.route('**/voice-input/receiver-discovery.json', route => route.fulfill(fixture.discover()));
    await context.route('**/voice-input/receiver/*', async route => {
      const request = route.request().postDataJSON();
      const action = new URL(route.request().url()).pathname.split('/').at(-1);
      if (action === 'binding') {
        fixture.bindingReads++;
        if (fixture.checkBinding) await fixture.checkBinding(request);
        return route.fulfill({status: fixture.bindingStatus, contentType: 'application/json', body: JSON.stringify(fixture.binding)});
      }
      if (action !== 'exchange') {
        fixture.management.push([action, request]);
        if (fixture.automatic && (action === 'auto-start' || action === 'auto-finish')) {
          return route.fulfill(await fixture.automatic(action, request));
        }
        if (action === 'inspect') return route.fulfill(fixture.inspect ? await fixture.inspect(request) :
          {json: {address: request.address, pin: pairing.pin, deviceName: pairing.deviceName}});
        if (action === 'pair') {
          await fixture.beforePair?.();
          if (fixture.pairFailure) return route.fulfill(fixture.pairFailure);
          fixture.binding = {...fixture.pairBinding, address: request.address};
          return route.fulfill({json: fixture.binding});
        }
        assert.equal(action, 'revoke');
        fixture.binding = null;
        return route.fulfill({json: {remoteRevoked: true}});
      }
      fixture.requests.push(request);
      const response = await fixture.respond(request);
      if (!response) return route.abort();
      await route.fulfill({json: {attemptId: request.attemptId, verifiedPin: pairing.pin, ...response}});
    });
    if (asrTranscripts) fixture.asr = await installVoiceStream(context, asrTranscripts);
    const page = await context.newPage();
    const forbidden = [];
    await page.exposeFunction('reportDeliveryWindow', label => forbidden.push(label));
    await page.addInitScript(installReceiverProbe);
    video = page.video();
    if (controlledVoice) await page.addInitScript(() => {
      window.recordingStarts = 0;
      window.__voiceInputUiTest = {
        start(update) { window.recordingStarts++; update({phase: 'recording', text: '', message: '录音中'}); },
        finish() {},
      };
    });
    if (microphone) await page.addInitScript(() => {
      window.receiverMicCalls = 0;
      navigator.mediaDevices.getUserMedia = async () => {
        window.receiverMicCalls++;
        const audio = new AudioContext();
        const signal = audio.createOscillator();
        const destination = audio.createMediaStreamDestination();
        signal.connect(destination);
        signal.start();
        await audio.resume();
        const [track] = destination.stream.getAudioTracks();
        const stop = track.stop.bind(track);
        track.stop = () => { stop(); signal.stop(); void audio.close(); };
        return destination.stream;
      };
    });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await prepare?.(context);
    // HTML can load before the Expo bundle, SQLite worker and binding are ready.
    // Keep the 8 s interaction timeout independent from cold development startup.
    const start = Date.now();
    const boot = {width, height, locale, browser:browser.version(), errors};
    try {
      const response = await page.goto(origin, {timeout:60000});
      boot.http = response.status();
      boot.loadedMs = Date.now() - start;
      assert.ok(response.ok(), 'Expo HTML is not ready');
      boot.isolated = await page.evaluate(() => crossOriginIsolated);
      assert.ok(boot.isolated, 'Use the isolated web origin, not the Metro port');
      await page.getByTestId('app-toolbar').waitFor({timeout:30000});
      boot.toolbarMs = Date.now() - start;
      await page.locator('[data-testid="cloud-computer"]:not([aria-disabled="true"]), [aria-controls="device-rail"]:not([aria-disabled="true"])').first().waitFor();
      boot.railMs = Date.now() - start;
    } catch (error) {
      boot.state = await page.evaluate(() => ({ready:document.readyState,
        rail:document.querySelector('[aria-controls="device-rail"]')?.getAttribute('aria-disabled'),
        controls:document.querySelectorAll('[role="button"]').length})).catch(() => null);
      throw error;
    } finally {
      console.info('receiver startup', JSON.stringify({...boot, bindingReads:fixture.bindingReads}));
    }
    await run(page, fixture);
    assert.deepEqual(forbidden, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    if (video) {
      await video.saveAs(join(evidence, recording + '.webm'));
      await video.delete();
    }
  }
}

const button = (parent, name) => parent.getByRole('button', {name, exact: true});
const exact = (parent, value) => parent.getByText(value, {exact: true});

// Playwright terminates the socket locally. Each recording sends PCM before Stop
// and the same socket returns the final after its stop marker.
async function installVoiceStream(context, transcripts) {
  const streams = [], batchRequests = [];
  context.on('request', request => {
    if (new URL(request.url()).pathname === '/recognize') batchRequests.push(request.method());
  });
  await context.routeWebSocket(streamEndpoint, peer => {
    const text = transcripts[streams.length];
    const stream = {id:null, bytes:0, stops:0};
    streams.push(stream);
    const reply = (text, final) => peer.send(JSON.stringify({mode:'online', wav_name:stream.id,
      text_mode:'snapshot', text, is_final:final, through_samples:stream.bytes / 2}));
    peer.onMessage(message => {
      if (typeof message !== 'string') {
        assert.ok(stream.id && !stream.stops && message.byteLength > 0 && message.byteLength % 2 === 0);
        const first = stream.bytes === 0;
        stream.bytes += message.byteLength;
        if (first) reply(text.slice(0, 5), false);
        return;
      }
      const control = JSON.parse(message);
      if (control.is_speaking === true) {
        assert.ok(text && !stream.id && control.wav_name);
        assert.equal(control.wav_format, 'pcm');
        assert.equal(control.audio_fs, 16000);
        stream.id = control.wav_name;
      } else {
        assert.deepEqual(control, {is_speaking:false});
        assert.ok(stream.bytes > 0 && !stream.stops);
        stream.stops++;
        reply(text, true);
      }
    });
  });
  return {
    async partial(page, index = 0) {
      await exact(page.getByTestId('voice-transcript-caption'), transcripts[index].slice(0, 5)).waitFor();
      assert.equal(streams.length, index + 1);
      assert.equal(streams[index].stops, 0);
    },
    check(count) {
      assert.equal(streams.length, count);
      assert.deepEqual(streams.map(({stops}) => stops), Array(count).fill(1));
      assert.deepEqual(batchRequests, [], 'No batch recognition requests');
      return streams;
    },
  };
}
async function expectHeaderRecovery(page, label='检查电脑') {
  await page.getByTestId('app-toolbar').getByTestId('cloud-computer').and(button(page,label)).waitFor();
  assert.equal(await page.getByTestId('cloud-computer').count(), 1);
  assert.equal(await page.getByTestId('voice-computer-action').count(), 0);
}
const configuredLabel = (row, part) => row.getByTestId('destination-computer').or(row.getByTestId('configured-computer-summary'))
  .and(row.getByLabel(part, {exact: false}));
const configuredStatus = (row, status) => row.getByTestId('configured-computer-icon').and(row.locator('[data-status="' + status + '"]'));
const panel = page => page.getByTestId('receiver-delivery');
const sheet = page => page.getByRole('dialog', {name: 'Computers', exact: true});
const discoveries = page => page.getByRole('dialog', {name: 'Discovered computers', exact: true});
const discoveredComputer = (dialog, name, address) => button(dialog, ['Select', name, address].join(', '));
const recoveryMenu = page => page.getByRole('dialog', {name:'More actions', exact:true});
const send = page => button(panel(page), 'Send to computer');
const query = page => button(panel(page), 'Check original delivery');
const retry = page => button(panel(page), 'Retry original delivery');

async function expectCompactComputerRow(row, name, address, {truncated = false, largeText = false, addressFits = false} = {}) {
  await row.waitFor();
  const noSpace = value => value.replace(/\s+/g, '');
  for (const [field, expected] of [['name', name], ['address', address]]) {
    const label = row.getByTestId('computer-row-' + field);
    assert.equal(await label.count(), 1);
    assert.equal(await label.innerText(), expected);
  }
  assert.equal(noSpace(await row.innerText()), noSpace(name + address), 'the row shows only name and address');
  assert.equal(await row.getByTestId('computer-selected-marker').count(), 0);
  const layout = await row.evaluate(element => {
    const measure = node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const style = getComputedStyle(node);
      const rects = [...range.getClientRects()];
      return {
        box: node.getBoundingClientRect().toJSON(), lineHeight: parseFloat(style.lineHeight),
        lineOverlap: Math.min(...rects.map(rect => rect.bottom)) - Math.max(...rects.map(rect => rect.top)),
        rects: rects.length, whiteSpace: style.whiteSpace, overflowX: style.overflowX,
        overflow: node.scrollWidth - node.clientWidth, ellipsis: style.textOverflow,
      };
    };
    return {box: element.getBoundingClientRect().toJSON(),
      name: measure(element.querySelector('[data-testid="computer-row-name"]')),
      address: measure(element.querySelector('[data-testid="computer-row-address"]'))};
  });
  const diagnostics = JSON.stringify(layout);
  const {box, name: title, address: endpoint} = layout;
  assert.ok(box.height >= 48 && box.height <= (largeText ? 56 : 50), diagnostics);
  for (const text of [title, endpoint]) {
    assert.ok(text.box.width > 0 && text.box.left >= box.left && text.box.right <= box.right, diagnostics);
    assert.ok(text.box.height <= text.lineHeight + 1 && text.whiteSpace === 'nowrap', diagnostics);
    assert.ok(text.rects > 0 && text.lineOverlap > 0, diagnostics);
    if (text.overflow > 1) assert.ok(text.ellipsis === 'ellipsis' && text.overflowX === 'hidden', diagnostics);
  }
  assert.ok(title.box.right <= endpoint.box.left && Math.min(title.box.bottom, endpoint.box.bottom) >
    Math.max(title.box.top, endpoint.box.top), diagnostics);
  if (truncated) assert.ok(title.overflow > 1, diagnostics);
  if (addressFits) assert.ok(endpoint.overflow <= 1, 'the fixture address fits in full: ' + diagnostics);
  return layout;
}

for (const entry of ['设置', '更多操作']) {
  test('简中电脑配对 · ' + entry + '电脑管理单行与同 IP 多端口', async () => {
    const name = '长电脑名称 · Long computer name · 日本語のコンピューター'.repeat(4);
    const savedHost = '192.0.2.41';
    const binding = {...pairing, deviceName: name, address: savedHost + ':48448'};
    const first = {name, host: '192.0.2.42', port: 48448, deviceId: other.id};
    const sameIP = {...first, port: 48449, deviceId: replacement.pairingEpoch};
    const sameName = {...first, host: '192.0.2.43', deviceId: openDesk.id};
    const savedIP = {...first, host: savedHost, port: 48450, deviceId: target.id};
    const sameEndpoint = {...first, name: '同一端点的另一个名字', deviceId: replacement.pairingEpoch};
    const entrySlug = entry === '设置' ? 'settings' : 'more';
    await withReceiver(320, 780, async (page, fixture) => {
      const dialog = page.getByRole('dialog', {name: entry === '设置' ? '设置' : '电脑连接', exact: true});
      const saved = dialog.getByTestId('configured-computer');
      const local = dialog.getByTestId('destination-local');
      const rowStatus = saved.getByTestId('configured-computer-icon');
      const edit = button(saved, '编辑电脑');
      const find = button(dialog, '查找电脑');
      const results = page.getByTestId('receiver-discovery-results');
      const rows = results.getByTestId('discovered-computer');
      const accessibleLabel = ({name, host, port}) => '选择, ' + name + ', ' + host + ':' + port;
      const open = async () => {
        await button(page, entry === '设置' ? '打开设置' : entry).click();
        await button(page.getByRole('dialog', {name: entry, exact: true}), '电脑连接').click();
      };
      const expectSaved = async (checked, status = '在线', addressFits = false) => {
        const radio = saved.getByRole('radio', {name: name + ' · ' + binding.address + ' · ' + status, checked});
        await radio.waitFor();
        const layout = await expectCompactComputerRow(saved, name, binding.address, {truncated: true, addressFits});
        assert.equal(await saved.count(), 1);
        assert.equal(await local.getAttribute('aria-checked'), String(!checked));
        assert.equal(await rowStatus.getAttribute('aria-hidden'), 'true');
        assert.equal(await rowStatus.getAttribute('data-status'), status === '在线' ? 'online' : 'offline');
        assert.equal(await saved.getByRole('img').count(), 0);
        assert.deepEqual(await radio.evaluate(node => [...node.children].filter(child => child.getBoundingClientRect().width > 0)
          .map(child => child.matches('[data-testid="configured-computer-icon"]') ? 'status icon' :
            child.querySelector('[data-testid="computer-row-name"]') && child.querySelector('[data-testid="computer-row-address"]')
              ? 'name and address' : 'unexpected decoration')), ['status icon', 'name and address']);
        for (const control of [radio, edit]) {
          assert.ok(await control.isEnabled());
          const box = await control.boundingBox();
          assert.ok(box?.width >= 44 && box.height >= 44, JSON.stringify(box));
        }
        const palette = await saved.evaluate(node => {
          const {backgroundColor, borderTopColor} = getComputedStyle(node);
          return {backgroundColor, borderTopColor};
        });
        return {layout, palette, checked, status};
      };
      const expectDiscoveries = async (expected) => {
        await exact(results, '找到 ' + expected.length + ' 台电脑').waitFor();
        assert.equal(await rows.count(), expected.length);
        assert.equal(await results.getByRole('button', {name: /^选择,/}).count(), expected.length);
        assert.deepEqual(await rows.evaluateAll(elements => elements.map(el => el.getAttribute('aria-label'))),
          expected.map(accessibleLabel));
        const layouts = [];
        for (const candidate of expected) {
          const row = rows.and(button(results, accessibleLabel(candidate)));
          layouts.push(await expectCompactComputerRow(row, candidate.name, candidate.host + ':' + candidate.port,
            {truncated: candidate.name === name, addressFits: true}));
          assert.equal(await row.getByRole('img').count(), 0);
        }
        return layouts;
      };
      await open();
      const radio = saved.getByTestId('destination-computer');
      await local.click();
      const unselected = await expectSaved(false);
      await radio.click();
      const selected = await expectSaved(true);
      for (const field of ['backgroundColor', 'borderTopColor']) assert.notEqual(selected.palette[field], unselected.palette[field]);
      await capture(page, 'compact-row-' + entrySlug + '-configured', selected);
      await page.setViewportSize({width: 390, height: 844});
      await capture(page, 'compact-row-' + entrySlug + '-configured-wide', await expectSaved(true, '在线', true));
      await page.setViewportSize({width: 320, height: 780});
      await edit.press('Enter');
      assert.equal(await dialog.getByRole('textbox', {name: '地址', exact: true}).inputValue(), binding.address);
      await button(dialog, '取消').click();
      await focused(edit);
      await expectSaved(true);

      fixture.candidates = [first, {...sameEndpoint, deviceId: first.deviceId}, sameIP, sameName, savedIP];
      await find.click();
      const discovered = await expectDiscoveries([first, sameIP, sameName, savedIP]);
      await capture(page, 'compact-row-' + entrySlug + '-discovered', {rows: discovered});
      assert.equal(await button(results, accessibleLabel(savedIP)).count(), 1);
      assert.equal(await button(results, accessibleLabel(sameIP)).count(), 1);
      fixture.candidates = [first, sameIP, sameName, savedIP, sameEndpoint];
      await button(results, '重新查找').click();
      await exact(results, '同一地址出现不同的电脑身份，已隐藏该地址。请核对电脑上的连接地址后重新查找。').waitFor();
      await expectDiscoveries([sameIP, sameName, savedIP]);
      assert.equal(await button(results, accessibleLabel(first)).count(), 0);
      fixture.candidates = [first, sameIP, sameName, savedIP];
      await button(results, '重新查找').click();
      await button(results, accessibleLabel(first)).waitFor();
      await expectDiscoveries([first, sameIP, sameName, savedIP]);
      await page.keyboard.press('Escape');
      await focused(find);
      await expectSaved(true);
      await button(dialog, '关闭').click();
      await open();
      await expectSaved(true);
      await page.reload();
      await open();
      await expectSaved(true);
      fixture.binding = {...binding, online: false, receiveReady: false, applyReady: false, reason: 'offline'};
      await button(dialog, '刷新状态').click();
      await expectSaved(true, '离线');
      await exact(dialog.getByTestId('computer-counts'), '已配对 1 台 · 在线 0 台').waitFor();
      assert.deepEqual(fixture.management, []);
      assert.deepEqual(fixture.requests, []);
    }, {binding, locale: 'zh-CN'});
  });
}

test('narrow Chinese settings and device switches keep the voice controls usable', async () => {
  const name = '用于验证省略的超长局域网测试电脑名称';
  await withReceiver(320, 640, async (page, fixture) => {
    const screenshot = async file => {
      if (evidence) await page.screenshot({path: join(evidence, file + '.png')});
    };
    await button(page, '打开设置').click();
    const nav = page.getByTestId('settings-navigation');
    const tabs = await nav.getByRole('button').evaluateAll(nodes => nodes.map(node => {
      const {y, width, height} = node.getBoundingClientRect();
      return {y, width, height};
    }));
    await screenshot('compact-settings');
    const dialog = page.getByRole('dialog', {name: '设置', exact: true});
    await button(nav, '电脑连接').click();
    const destination = dialog.getByTestId('input-destination');
    await destination.waitFor();
    const tail = await destination.evaluate(el => {
      const pane = el.closest('[data-testid="sheet-content"]');
      pane.scrollTop = pane.scrollHeight;
      const {bottom, left} = el.closest('[data-testid="settings-drawer"]').getBoundingClientRect();
      const hit = document.elementFromPoint(left + 8, bottom - 4);
      return {whitespace: pane.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom,
        leftInsideDrawer: !!hit?.closest('[data-testid="settings-drawer"]'),
        scrollRemaining: pane.scrollHeight - pane.clientHeight - pane.scrollTop};
    });
    await screenshot('compact-settings-computers-end');
    await button(dialog, '关闭').click();
    const rail = page.getByTestId('device-rail');
    await button(page, '展开右侧设备').click();
    const local = button(rail, '本地文稿');
    const computer = button(rail, name);
    await local.click();
    await reopenDeviceRail(page, true);
    const card = await local.evaluate(node => ({width: node.offsetWidth, height: node.offsetHeight}));
    const splitHeight = (await page.getByTestId('voice-pane').boundingBox()).height;
    await computer.click();
    await reopenDeviceRail(page, true);
    await rail.getByRole('button', {name, exact: true, pressed: true}).waitFor();
    const isFull = await button(page, '显示文稿').isVisible();
    const fullHeight = (await page.getByTestId('voice-pane').boundingBox()).height;
    const handleReachable = await page.getByTestId('gesture-handle').evaluate(node => {
      const box = node.getBoundingClientRect();
      return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('[data-testid="voice-pane"]');
    });
    const longCard = await computer.evaluate(node => {
      const label = node.lastElementChild;
      return {width: node.offsetWidth, height: node.offsetHeight, truncated: label.scrollWidth > label.clientWidth};
    });
    await screenshot('compact-computer-voice');
    if (evidence) await writeFile(join(evidence, 'compact-layout.json'), JSON.stringify({tabs, tail, card, longCard, isFull, splitHeight, fullHeight, handleReachable}, null, 2)+'\n');
    assert.equal(tabs.length, 4);
    assert.equal(new Set(tabs.map(tab => tab.y)).size, 1);
    assert.ok(tabs.every(tab => tab.height >= 44 && tab.width >= 44));
    assert.ok(Math.abs(tail.whitespace - 12) <= 1 && tail.leftInsideDrawer && tail.scrollRemaining <= 1, JSON.stringify(tail));
    assert.ok(card.width <= 90 && card.height >= 44, JSON.stringify(card));
    assert.ok(longCard.width <= 142 && longCard.height >= 44 && longCard.truncated, JSON.stringify(longCard));
    assert.equal(isFull, true);
    assert.ok(fullHeight > splitHeight && handleReachable);
    await page.setViewportSize({width: 480, height: 844});
    assert.ok((await computer.boundingBox()).width <= 144);
    await local.click();
    await button(page, '全屏语音').waitFor();
    await reopenDeviceRail(page, true);
    assert.equal(await local.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(fixture.requests.filter(request => request.route === segments), []);
    assert.equal(await page.evaluate(() => window.recordingStarts), 0);
  }, {binding: {...pairing, deviceName: name}, locale: 'zh-CN', controlledVoice: true});
});

test('the device rail selects targets by keyboard and restores focus after computer management', async () => {
  await withReceiver(320, 640, async (page, fixture) => {
    const rail = page.getByTestId('device-rail');
    const open = button(page, 'Show device sidebar');
    const close = button(page, 'Hide device sidebar');
    const local = button(rail, 'Local draft');
    const computer = button(rail, pairing.deviceName);
    const manage = button(rail, 'Add or manage computers');
    await page.waitForFunction(() => document.querySelector('[aria-controls="device-rail"]:not([aria-disabled="true"])'));
    await open.press('Enter');
    await rail.getByRole('button', {name: pairing.deviceName, exact: true, pressed: true}).waitFor();
    assert.equal(await close.getAttribute('aria-expanded'), 'true');
    assert.equal(await close.getAttribute('aria-controls'), 'device-rail');
    assert.equal(await rail.getByTestId('device-rail-motion-local').count(), 1);
    await focused(close);
    for (let step = 0; step < 8 && !await local.evaluate(node => node === document.activeElement); step++) {
      await page.keyboard.press('Tab');
    }
    await focused(local);
    await page.keyboard.press('Enter');
    await rail.waitFor({state:'hidden'});
    await focused(open);
    await open.press('Enter');
    await rail.getByRole('button', {name: 'Local draft', exact: true, pressed: true}).waitFor();
    assert.equal(await computer.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.getByRole('dialog').count(), 0);
    for(let step=0;step<8&&!await local.evaluate(node=>node===document.activeElement);step++)await page.keyboard.press('Tab');
    await focused(local);
    await page.keyboard.press('Tab');
    await focused(computer);
    await page.keyboard.press('Enter');
    await rail.waitFor({state:'hidden'});
    await focused(open);
    await open.press('Enter');
    await rail.getByRole('button', {name: pairing.deviceName, exact: true, pressed: true}).waitFor();
    assert.equal(await local.getAttribute('aria-pressed'), 'false');
    assert.equal(await close.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.getByRole('dialog').count(), 0);
    for(let step=0;step<8&&!await computer.evaluate(node=>node===document.activeElement);step++)await page.keyboard.press('Tab');
    await focused(computer);
    await page.keyboard.press('Tab');
    await focused(manage);
    await page.keyboard.press('Enter');
    await sheet(page).waitFor();
    await button(sheet(page), 'Close').click();
    await focused(manage);
    await close.press('Space');
    await rail.waitFor({state: 'hidden'});
    assert.equal(await open.getAttribute('aria-expanded'), 'false');
    await focused(open);
    assert.equal(await computer.count(), 0);
    await openComputers(page);
    await button(sheet(page), 'Close').click();
    await focused(button(page, 'More actions'));
    assert.deepEqual(fixture.management, []);
    assert.deepEqual(fixture.requests, []);

    const toggle = page.locator('[aria-controls="device-rail"]');
    const box = await toggle.boundingBox();
    for (let tap = 0; tap < 21; tap++) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      assert.equal(await toggle.getAttribute('aria-expanded'), String(tap % 2 === 0));
    }
    await computer.waitFor();
    await page.reload();
    await computer.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  });
});

test('touch target choices persist but the popover closes after selection and reload in split and full-screen voice', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    const rail = page.getByTestId('device-rail');
    const draft = page.getByTestId('draft-pane');
    const selected = name => rail.getByRole('button', {name, exact: true, pressed: true});
    const close = button(page, 'Hide device sidebar');
    const computer = button(rail, pairing.deviceName);

    await button(page, 'Show device sidebar').tap();
    await selected(pairing.deviceName).waitFor();
    await computer.tap();
    await reopenDeviceRail(page);
    assert.equal(await selected(pairing.deviceName).count(), 1);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await button(rail, 'Local draft').tap();
    await reopenDeviceRail(page);
    await selected('Local draft').waitFor();
    assert.equal(await selected(pairing.deviceName).count(), 0);
    assert.equal(await close.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await draft.waitFor();

    await page.reload();
    await reopenDeviceRail(page);
    await selected('Local draft').waitFor();
    assert.equal(await selected(pairing.deviceName).count(), 0);
    await button(page, 'Full-screen voice').tap();
    await draft.waitFor({state: 'hidden'});
    await selected('Local draft').waitFor();
    await computer.tap();
    await reopenDeviceRail(page);
    await selected(pairing.deviceName).waitFor();
    assert.equal(await selected('Local draft').count(), 0);
    assert.equal(await close.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await draft.count(), 0);

    await button(page, 'Show draft').tap();
    await draft.waitFor();
    await selected(pairing.deviceName).waitFor();
    await page.reload();
    await reopenDeviceRail(page);
    await selected(pairing.deviceName).waitFor();
    assert.equal(await selected('Local draft').count(), 0);
    assert.deepEqual(fixture.management, []);
    assert.deepEqual(fixture.requests, []);
  }, {hasTouch: true});
});

for (const mode of ['split draft', 'full-screen voice']) test('touches on the moving rail do not reach recording in ' + mode, async () => {
  await withReceiver(320, 568, async page => {
    const rail = page.getByTestId('device-rail');
    const open = button(page, 'Show device sidebar');
    const close = button(page, 'Hide device sidebar');
    if (mode === 'full-screen voice') await button(page, 'Full-screen voice').tap();
    await open.tap();
    const manage = button(rail, 'Add or manage computers');
    await manage.waitFor();
    const row = await button(rail, pairing.deviceName).boundingBox();
    const action = await manage.boundingBox();
    await page.clock.install();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 100)));
    await close.tap();
    await page.clock.runFor(32);
    await page.touchscreen.tap(action.x + action.width / 2, action.y + action.height / 2);
    await page.touchscreen.tap(row.x + row.width / 2, row.y + row.height / 2);
    assert.equal(await page.evaluate(() => window.recordingStarts), 0);
    assert.equal(await sheet(page).count(), 0);
    await page.clock.runFor(500);
    await open.tap();
    await page.clock.runFor(16);
    await page.touchscreen.tap(action.x + action.width / 2, action.y + action.height / 2);
    await page.touchscreen.tap(row.x + row.width / 2, row.y + row.height / 2);
    assert.equal(await page.evaluate(() => window.recordingStarts), 0);
    assert.equal(await sheet(page).count(), 0);
    await page.clock.runFor(500);
    await page.clock.resume();
    const voice = await page.getByTestId('voice-pane').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: voice.x + 36, y: voice.y + voice.height / 2}]});
    await page.waitForFunction(() => window.recordingStarts === 1);
    assert.equal(await close.isDisabled(), true);
    assert.equal(await button(rail, 'Local draft').isDisabled(), true);
    assert.equal(await button(rail, pairing.deviceName).isDisabled(), true);
    assert.equal(await manage.isDisabled(), true);
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await page.waitForFunction(() => document.querySelector('[aria-controls="device-rail"]')?.getAttribute('aria-disabled') !== 'true');
  }, {hasTouch: true, controlledVoice: true});
});

// Observe the original UUIDs only during this isolated recording, before any send is possible.
function traceRecordingIds() {
  const ids = [];
  const uuid = crypto.randomUUID.bind(crypto);
  crypto.randomUUID = () => { const id = uuid(); ids.push(id); return id; };
  window.finishSegmentTrace = () => { delete crypto.randomUUID; return ids; };
}

// The selected destination survives a dismissal. Inspect it only after explicitly reopening.
async function reopenDeviceRail(page, chinese=false) {
  const rail=page.getByTestId('device-rail');
  await rail.waitFor({state:'hidden'});
  const label=chinese?'展开右侧设备':'Show device sidebar';
  const trigger=button(page.getByTestId('app-toolbar'),label);
  if(await trigger.isVisible())await trigger.click();
  else await menuAction(page,chinese?'更多操作':'More actions',label);
  await rail.getByRole('button').first().waitFor();
}

async function menuAction(page, menuName, name) {
  await button(page, menuName).click();
  const menu = page.getByRole('dialog', {name:menuName, exact:true});
  await button(menu,name).click();
  await menu.waitFor({state:'detached'});
}

async function editDraft(page, value, chinese = false) {
  const menu = chinese ? '更多操作' : 'More actions';
  await menuAction(page, menu, chinese ? '编辑文稿' : 'Edit draft');
  await page.getByRole('textbox', {name: chinese ? 'Markdown 源文' : 'Markdown source', exact:true}).fill(value);
  await menuAction(page, menu, chinese ? '保存文稿' : 'Save draft');
}

async function openMore(page) {
  await button(page, 'More actions').press('Enter');
  const menu = page.getByRole('dialog', {name: 'More actions', exact: true});
  await menu.waitFor();
  return menu;
}

function voiceResult(page, message) {
  const voice = page.getByTestId('voice-transcript');
  return message.announcement ? voice.getByRole('status', {name:new RegExp(' · ' + message.announcement + '$')}) : exact(voice, message);
}

async function sendDraft(page, expected, action) {
  const sendDraftButton = action ?? button(await openMore(page), 'Send to computer');
  await sendDraftButton.click();
  const voice = page.getByTestId('voice-transcript');
  try {
    await voiceResult(page, expected).waitFor();
  } catch (error) {
    throw new Error('Expected draft send status ' + JSON.stringify(expected) + ', saw ' + JSON.stringify(await voice.innerText()), {cause: error});
  }
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await page.getByTestId('receiver-delivery-preview').count(), 0);
}

async function openComputers(page) {
  const menu = await openMore(page);
  await focused(menu.getByRole('button', {disabled: false}).first());
  await button(menu, 'Computers').press('Enter');
  await sheet(page).waitFor();
}

async function openDelivery(page) {
  await button(await openMore(page), 'View delivery').click();
  await panel(page).waitFor();
  assert.equal(await recoveryMenu(page).getByTestId('receiver-delivery').count(), 1);
  assert.equal(await page.getByTestId('sheet-content').count(), 0);
}

async function refreshDelivery(page) {
  await page.keyboard.press('Escape');
  await recoveryMenu(page).waitFor({state: 'hidden'});
  await openDelivery(page);
}

async function expectDeliverySounds(page, expected) {
  await page.waitForFunction(count => window.deliverySounds.length >= count, expected.length);
  assert.deepEqual(await page.evaluate(() => window.deliverySounds), expected);
}

async function onlyOriginalQuery(page) {
  await query(page).waitFor();
  assert.deepEqual(await panel(page).getByRole('button').allTextContents(), ['Check original delivery']);
}

async function originalText(page, expected, label = 'Copy pending text') {
  await page.evaluate(() => {
    window.copiedReceiverText = undefined;
    navigator.clipboard.writeText = async text => { window.copiedReceiverText = text; };
  });
  await button(panel(page), label).click();
  await page.waitForFunction(value => window.copiedReceiverText === value, expected);
}

async function success(page, message = written) {
  // F5.5 / C11.2. No user dismissal after a proved write, including a GET after reload.
  await page.getByRole('dialog').waitFor({state: 'hidden'});
  await voiceResult(page, message).waitFor();
  assert.equal(await page.getByTestId('receiver-delivery').count(), 0);
  assert.equal(await page.getByTestId('sheet-backdrop').count(), 0);
  assert.equal(await exact(page, message.announcement ?? message).count(), message.announcement ? 0 : 1);
  if (message.announcement) {
    const text = await page.getByTestId('voice-transcript').innerText();
    assert.ok(!text.includes(message.announcement), text);
    assert.doesNotMatch(text, /拖动可练习手势|Drag to practice/);
    assert.equal(await page.getByTestId('voice-panel-transcript').count(), 0);
  }
  assert.equal(await query(page).count(), 0);
  assert.equal(await retry(page).count(), 0);
  assert.equal(await button(panel(page), 'Copy pending text').count(), 0);
}

async function status(page, value) {
  const shown = page.getByTestId('receiver-delivery-status');
  try {
    await shown.and(exact(panel(page), value)).waitFor();
  } catch (error) {
    const messages = await shown.allTextContents();
    throw new Error('Expected delivery status ' + JSON.stringify(value) + '; saw ' + JSON.stringify(messages), {cause: error});
  }
}

test('Mac calls keep the outstanding delivery separate from a new draft on the same pairing', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    await editDraft(page, payload);
    fixture.binding = {...invocationPairing, applyReady: false};
    await sendDraft(page, 'Check the original window and Accessibility permission on the Mac.');
    fixture.binding = {...invocationPairing, applyReady: false, target: {...target, issue: 'focus-required'}};
    await sendDraft(page, 'Return to the original input field on the Mac.');
    fixture.binding = {...invocationPairing, applyReady: false, target: null};
    await sendDraft(page, 'Focus the editable field you want to write to on the Mac, then press ⌃⇧V.');
    assert.deepEqual(fixture.requests, []);

    fixture.binding = invocationPairing;
    await page.reload();
    const action = (await openMore(page)).getByRole('button', {name: 'Send to computer', exact: true, disabled: false});
    await action.waitFor();
    fixture.binding = {...invocationPairing, target: other};
    await sendDraft(page, 'The Mac started a different voice input session. The original text is saved.', action);
    assert.deepEqual(fixture.requests, []);

    fixture.binding = invocationPairing;
    await page.reload();
    fixture.respond = () => null;
    await sendDraft(page, unconfirmed);
    const original = fixture.requests[0].body;
    assert.equal(original.kind, 'draft');
    assert.equal(original.invocationId, target.id);
    assert.equal(original.payload, payload);

    fixture.binding = {...invocationPairing, target: other};
    await page.reload();
    await openDelivery(page);
    await status(page, unconfirmed);
    await query(page).waitFor();
    assert.ok(await retry(page).isDisabled());
    await page.keyboard.press('Escape');
    await recoveryMenu(page).waitFor({state: 'hidden'});
    const second = 'B 👋 ' + payload;
    await editDraft(page, second);
    const menu = await openMore(page);
    assert.ok(await button(menu, 'Send to computer').isDisabled());
    await button(menu, 'View delivery').click();
    await status(page, unconfirmed);
    assert.equal(await button(panel(page), 'Copy pending text').count(), 0);
    assert.equal(await send(page).count(), 0);
    assert.equal(await page.getByTestId('receiver-delivery-preview').count(), 0);
    assert.deepEqual(fixture.requests.map(({method}) => method), ['POST']);

    fixture.respond = request => {
      assert.equal(request.method, 'GET');
      assert.equal(request.route, segments + '/' + original.deliveryId);
      return {status: 200, receipt: receipt(original, 'APPLIED', 2)};
    };
    await query(page).click();
    await success(page);
    await recoveryMenu(page).waitFor({state: 'hidden'});
    fixture.respond = request => {
      assert.equal(request.method, 'POST');
      assert.equal(request.body.kind, 'draft');
      assert.equal(request.body.invocationId, other.id);
      assert.equal(request.body.pairingEpoch, original.pairingEpoch);
      assert.notEqual(request.body.deliveryId, original.deliveryId);
      assert.equal(request.body.payload, second);
      return {status: 200, receipt: receipt(request.body, 'APPLIED', 1, other)};
    };
    await sendDraft(page, written);
    assert.deepEqual(fixture.requests.map(({method}) => method), ['POST', 'GET', 'POST']);
  }, {binding: invocationPairing});
});

test('an offline panel does not turn into focused input when the health reply loses its capabilities', async () => {
  const binding = {...openDeskBinding(), target: {...openDesk, bindingId: openDesk.id}, capabilities: {panelDraftV1: true}};
  await withReceiver(390, 844, async (page, fixture) => {
    const rail = page.getByTestId('device-rail');
    const toolbar = page.getByTestId('app-toolbar');
    const heading = name => toolbar.getByRole('heading', {name, exact: true}).waitFor();
    await menuAction(page, '更多操作', '展开右侧设备');
    await button(rail, binding.deviceName).click();
    await heading(binding.deviceName);
    const offline = {...binding, online: false, receiveReady: false, applyReady: false,
      reason: 'offline', capabilities: {}, target: null};
    fixture.binding = offline;
    await page.reload();
    await heading(binding.deviceName);
    await exact(toolbar, '电脑离线').waitFor();
    fixture.binding = binding;
    await page.reload();
    await heading(binding.deviceName);
    fixture.binding = offline;
    await page.reload();
    await heading(binding.deviceName);
    await exact(toolbar, '电脑离线').waitFor();
    await reopenDeviceRail(page, true);
    await button(rail, '本地文稿').click();
    await heading('本地文稿');
    fixture.binding = binding;
    await page.reload();
    await heading('本地文稿');
    assert.deepEqual(fixture.requests, []);
    assert.deepEqual(fixture.management, []);
  }, {binding, locale: 'zh-CN'});
});

const panelRefresh = '刷新状态只检查连接，不发送文稿。';
const panelPaused = '手机接收已暂停。请在电脑的 OpenDesk 中恢复手机接收。';
for (const scenario of ['same panel', 'changed panel', 'changed pairing', 'changed device', 'no previous choice', 'back to local']) {
  test('offline reselection after cold start: ' + scenario, async () => {
    const binding = {...openDeskBinding(), target: {...openDesk, bindingId: openDesk.id}, capabilities: {panelDraftV1: true}};
    await withReceiver(390, 844, async (page, fixture) => {
      const rail = page.getByTestId('device-rail');
      const local = button(rail, '本地文稿');
      const mac = button(rail, binding.deviceName);
      const check = async (selected, offline = false) => {
        const toolbar = page.getByTestId('app-toolbar');
        await toolbar.getByRole('heading', {name:selected, exact:true}).waitFor();
        if (offline) await exact(toolbar, '电脑离线').waitFor();
        else assert.equal(await exact(toolbar, '电脑离线').count(), 0);
        await reopenDeviceRail(page, true);
        await rail.getByRole('button', {name:selected, exact:true, pressed:true}).waitFor();
        assert.deepEqual(fixture.requests, []);
        assert.deepEqual(fixture.management, []);
      };
      await rail.waitFor({state:'hidden'});
      await check('本地文稿');
      if (scenario !== 'no previous choice') {
        await mac.click();
        await check(binding.deviceName);
      }
      fixture.binding = {...binding, online:false, receiveReady:false, applyReady:false,
        reason:'offline', capabilities:{}, target:null};
      await page.reload();
      if (scenario !== 'no previous choice') {
        await check(binding.deviceName, true);
        await local.click();
      }
      await check('本地文稿');
      await mac.click();
      await check(binding.deviceName, true);
      const checkOffline = async name => {
        const caption = page.getByTestId('voice-transcript-caption');
        const reason = await caption.innerText();
        if (scenario === 'same panel') await capture(page, name, {reason, requests:fixture.requests.length});
        assert.match(reason, /无法连接已配对电脑/);
        await expectHeaderRecovery(page);
      };
      await checkOffline('offline-reselected');
      await page.reload();
      await check(binding.deviceName, true);
      await checkOffline('offline-reloaded');
      if (scenario === 'back to local') {
        await local.click();
        await check('本地文稿');
      }
      fixture.binding = scenario === 'changed panel' ? {...binding, target:{...openDesk, id:other.id, bindingId:other.id}}
        : scenario === 'changed device' ? {...binding, targetDeviceId:other.id}
        : scenario === 'changed pairing' ? {...binding, pairingEpoch:replacement.pairingEpoch} : binding;
      await page.reload();
      if (scenario === 'same panel') await check(binding.deviceName);
      else await check('本地文稿');
      if (scenario === 'same panel' || scenario === 'changed panel') {
        const remote = scenario === 'same panel';
        for (const settings of [true, false]) {
          await button(page, settings ? '打开设置' : '更多操作').click();
          await button(settings ? page.getByTestId('settings-navigation') : page, '电脑连接').click();
          const options = page.getByTestId('input-destination');
          await options.getByRole('radio', {name:/Fixture Mac/, checked:remote}).waitFor();
          await options.getByRole('radio', {name:/本地文稿/, checked:!remote}).waitFor();
          const configured = page.getByTestId('configured-computer');
          assert.equal(await exact(page, panelRefresh).count(), 0);
          assert.equal(await options.getByTestId('configured-computer').count(), 1);
          assert.equal(await options.getByTestId('destination-computer').count(), 1);
          await configuredLabel(configured, readyZh).waitFor();
          assert.doesNotMatch(await options.innerText() + await options.getByTestId('destination-computer').getAttribute('aria-label'), /接收文字|面板|光标|电脑文稿|写入位置|文稿与缓存|测试与缓存/);
          await capture(page, 'offline-' + (remote ? 'restored' : 'changed') + (settings ? '-settings' : '-sheet'),
            {requests:fixture.requests.length, selected:remote ? binding.deviceName : '本地文稿'});
          await button(page, '关闭').click();
        }
        assert.deepEqual(fixture.requests, []);
        assert.deepEqual(fixture.management, []);
      }
    }, {binding, locale:'zh-CN', recording:scenario === 'same panel' ? 'offline' : undefined});
  });
}

for (const outcome of ['resume', 'local', 'replacement', 'already-selected replacement']) {
  test('authenticated panel destination after a readiness change: ' + outcome, async () => {
    const destination = {...openDesk, bindingId: openDesk.id};
    const binding = {...openDeskBinding(), target:destination, capabilities:{panelDraftV1:true}};
    const paused = {...binding, receiveReady:false, applyReady:false, target:null, reason:'receiver-paused'};
    const renamedPanel = {...binding, target:{...destination,id:other.id,bindingId:other.id}};
    const final = '恢复后新录一段。';
    await withReceiver(390, 844, async (page, fixture) => {
      const radio = name => page.getByTestId('input-destination').getByRole('radio',{name});
      const local = radio(/^本地文稿/), computer = radio(/^Fixture Mac/);
      const check = async (selected, expected) => {
        await page.getByTestId('input-destination').getByRole('radio',{name:selected,checked:true}).waitFor();
        await configuredLabel(page.getByTestId('configured-computer'),expected).waitFor();
        assert.equal(fixture.requests.length,0);
        assert.equal(fixture.management.length,0);
      };
      async function settings() {
        await button(page,'打开设置').click();
        await button(page.getByTestId('settings-navigation'),'电脑连接').click();
      }
      const refresh = () => button(page,'刷新状态').click();
      const readyLabel = readyZh;
      const blockedLabel = '已配对 · 在线 · 暂无法使用';
      const original = '暂停前本地文稿。';
      const {asr} = fixture;
      if (outcome === 'resume') {
        await button(page,'编辑文稿').click();
        await page.getByTestId('draft-content').fill(original);
        await button(page,'保存文稿').click();
        await button(page,'打开设置').click();
        await button(page,'更改地址').click();
        await page.getByRole('textbox',{name:'识别服务地址'}).fill(streamEndpoint);
        await button(page,'应用地址').click();
        await page.getByRole('switch',{name:'授权此识别服务'}).click();
        await button(page,'关闭').click();
      }
      await settings();
      await check(/^本地文稿/,readyLabel);
      assert.equal(await exact(page, panelRefresh).count(), 0);
      await computer.click();
      await check(/^Fixture Mac/,readyLabel);
      if (outcome === 'already-selected replacement') {
        fixture.binding = renamedPanel;
      } else {
        await local.click();
        fixture.binding = paused;
        await refresh();
        await check(/^本地文稿/,blockedLabel);
        await exact(page,'已刷新连接状态').waitFor();
        assert.equal(await exact(page,'无法刷新连接状态。请重试。').count(),0);
        await computer.click();
        await check(/^Fixture Mac/,blockedLabel);
        await configuredLabel(page.getByTestId('configured-computer'),panelPaused).waitFor();
        if (outcome === 'resume') {
          await capture(page,'panel-resume-paused',{requests:fixture.requests.length});
          await page.reload();
          const caption = page.getByTestId('voice-transcript-caption');
          const toolbar = page.getByTestId('app-toolbar');
          await toolbar.getByRole('heading',{name:binding.deviceName,exact:true}).waitFor();
          await exact(toolbar,'电脑待检查').waitFor();
          await exact(page.getByTestId('draft-content'),original).waitFor();
          await caption.filter({hasText:panelPaused}).waitFor();
          await expectHeaderRecovery(page);
          assert.deepEqual(await page.evaluate(() => [window.receiverMicCalls, window.receiverEvents.audio.length,
            window.receiverEvents.vibrations.length]), [0,0,0]);
          asr.check(0);
          assert.equal(fixture.requests.length,0);
          await capture(page,'panel-paused-cold',{requests:fixture.requests.length, caption:await caption.innerText()});
          await page.getByTestId('voice-pane').press('Enter');
          await caption.filter({hasText:panelPaused}).waitFor();
          await expectHeaderRecovery(page);
          await expectDeliverySounds(page, ['failure']);
          await page.waitForFunction(() => window.receiverEvents.audio[0]?.ended);
          asr.check(0);
          assert.equal(fixture.requests.length,0);
          assert.equal(await page.evaluate(() => window.receiverMicCalls), 0);
          assert.equal(await button(page,'停止').count(), 0);
          const feedback = await page.evaluate(() => window.receiverEvents);
          assert.ok(feedback.audio[0].peak > 0.001);
          assert.deepEqual(feedback.vibrations.map(v => v.pattern), [[0,120,65,120]]);
          await capture(page,'panel-paused-home',{requests:fixture.requests.length, mic:0, streams:asr.check(0), feedback, reason:await caption.innerText()});
          await button(page,'更多操作').click();
          await button(page,'电脑连接').click();
          await check(/^Fixture Mac/,blockedLabel);
          await configuredLabel(page.getByTestId('configured-computer'),panelPaused).waitFor();
          await capture(page,'panel-paused-sheet',{requests:fixture.requests.length});
          await button(page,'关闭').click();
          await settings();
        }
        if (outcome === 'local') await local.click();
        fixture.binding = outcome === 'replacement' ? renamedPanel : binding;
      }
      await refresh();
      const selected = outcome === 'resume' ? /^Fixture Mac/ : /^本地文稿/;
      await check(selected,readyLabel);
      if (outcome === 'resume') await capture(page,'panel-resume-ready',{requests:fixture.requests.length});
      await page.reload();
      const title = outcome === 'resume' ? binding.deviceName : '本地文稿';
      await page.getByTestId('app-toolbar').getByRole('heading',{name:title,exact:true}).waitFor();
      await settings();
      await check(selected,readyLabel);
      if (outcome === 'resume') {
        await button(page,'关闭').click();
        await exact(page.getByTestId('draft-content'),original).waitFor();
        assert.equal(await button(page,'检查电脑').count(),0);
        await page.getByTestId('cloud-computer').and(button(page,binding.deviceName)).waitFor();
        assert.equal(await page.getByTestId('voice-computer-action').count(),0);
        assert.doesNotMatch(await page.getByTestId('voice-transcript-caption').innerText(),/接收已暂停/);
        asr.check(0);
        assert.equal(await page.evaluate(() => window.receiverMicCalls),0);
        const before = {target:'原面板 A\n', control:'对照字段 B\n'};
        const documents = {...before};
        let applied;
        fixture.respond = request => {
          assert.equal(applied,undefined);
          assert.equal(request.method,'POST');
          assert.equal(request.route,segments);
          assert.equal(request.body.kind,'segment');
          assert.equal(request.body.bindingId,destination.id);
          assert.equal(request.body.pairingEpoch,binding.pairingEpoch);
          assert.equal(request.body.targetDeviceId,binding.targetDeviceId);
          assert.equal(request.body.payload,final+'\n');
          documents.target += request.body.payload;
          applied = receipt(request.body,'APPLIED',1,destination);
          Object.assign(applied.appliedAnchor,{rangeStart:Buffer.byteLength(before.target),rangeEnd:Buffer.byteLength(documents.target)});
          return {status:200,receipt:applied};
        };
        const mark = await beginDelivery(page);
        // A single paired panel must support the same tap-to-start gesture after reconnect.
        await page.getByTestId('voice-transcript').tap();
        await button(page,'停止').waitFor();
        await asr.partial(page);
        assert.equal(fixture.requests.length,0);
        await button(page,'停止').click();
        await success(page,writtenToPanelZh);
        const feedback = await checkDelivery(page,mark,'computer',{recorded:true});
        const streams = asr.check(1);
        assert.equal(fixture.requests.length,1);
        assert.deepEqual(documents,{target:before.target+final+'\n',control:before.control});
        await capture(page,'panel-resume-sent',{before,documents,streams,applied,feedback});
      }
    }, {binding,locale:'zh-CN',microphone:true,hasTouch:true,asrTranscripts:outcome === 'resume' ? [final] : undefined});
  });
}

for (const scenario of ['sent','lost','blocked']) test(scenario==='blocked'
  ? 'a panel segment blocked before dispatch can be sent once with its own success sound'
  : scenario==='lost'
  ? 'panel voice keeps the original text and queries the same delivery after losing its receipt'
  : 'a selected panel Mac records after reload and automatically sends only the speech segment', async () => {
  const loseReceipt = scenario==='lost', blocked = scenario==='blocked';
  const destination = {...openDesk, bindingId: openDesk.id};
  const binding = {...openDeskBinding(), target: destination, capabilities: {panelDraftV1: true}};
  const transcript = '面板自动投递语音。';
  await withReceiver(390, 844, async (page, fixture) => {
    const voice = page.getByTestId('voice-pane');
    const rail = page.getByTestId('device-rail');
    const selected = name => rail.getByRole('button', {name, exact: true, pressed: true});
    await button(page, 'Show device sidebar').click();
    await selected('Local draft').waitFor();
    await button(rail, binding.deviceName).click();
    const toolbar = page.getByTestId('app-toolbar');
    await toolbar.getByRole('heading', {name: binding.deviceName, exact: true}).waitFor();
    await reopenDeviceRail(page);
    await button(rail, 'Add or manage computers').click();
    const configured = sheet(page).getByTestId('configured-computer');
    await configuredLabel(configured, readyEn).waitFor();
    assert.doesNotMatch(await configured.getByTestId('destination-computer').getAttribute('aria-label'), /panel draft|cursor|writing position/i);
    await button(sheet(page), 'Close').click();
    await button(rail, 'Local draft').click();
    await toolbar.getByRole('heading', {name: 'Local draft', exact: true}).waitFor();
    await button(page, 'Hide device sidebar').click();
    const before = {target:'',control:'独立对照\n'}, documents = {...before};
    const {asr} = fixture;
    let restored = false;
    let applied;
    fixture.respond = request => {
      if (request.method === 'GET') {
        assert.equal(request.route, segments + '/' + applied.deliveryId);
        return restored ? {status: 200, receipt: applied} : null;
      }
      assert.equal(request.method, 'POST');
      assert.equal(applied, undefined, 'a receipt lookup must never replay the POST');
      assert.equal(request.body.kind, 'segment');
      assert.equal(request.body.bindingId, destination.id);
      assert.equal(request.body.pairingEpoch, binding.pairingEpoch);
      assert.equal(request.body.payload, transcript + '\n');
      documents.target += request.body.payload;
      applied = receipt(request.body, 'APPLIED', 1, destination);
      return loseReceipt ? null : {status: 200, receipt: applied};
    };
    await button(page, 'Open settings').click();
    const settings = page.getByRole('dialog', {name: 'Settings', exact: true});
    await button(settings, 'Change address').click();
    await settings.getByRole('textbox', {name: 'Recognition service address'}).fill(streamEndpoint);
    await button(settings, 'Apply address').click();
    await settings.getByRole('switch', {name: 'Authorize this speech recognition service'}).click();
    await button(settings, 'Close').click();
    if (!loseReceipt) await editDraft(page, payload);
    assert.deepEqual(fixture.requests, []);
    await button(page, 'Show device sidebar').click();
    await selected('Local draft').waitFor();
    await button(rail, pairing.deviceName).click();
    await reopenDeviceRail(page);
    await selected(pairing.deviceName).waitFor();
    await page.reload();
    await reopenDeviceRail(page);
    await selected(pairing.deviceName).waitFor();

    if (blocked) await page.evaluate(traceRecordingIds);
    const sendMark = await beginDelivery(page);
    await voice.press('Enter');
    const stop = button(page, 'Stop');
    await stop.waitFor();
    await asr.partial(page);
    assert.deepEqual(fixture.requests, []);
    if (evidence && scenario==='sent') await page.screenshot({path:join(evidence, 'wss-live.png')});
    if (blocked) fixture.binding = {...binding, receiveReady:false, applyReady:false, reason:'receiver-paused', target:null};
    await stop.click();
    if (blocked) {
      const failure = await checkDelivery(page, sendMark, 'failure', {recorded:true});
      asr.check(1);
      assert.deepEqual(fixture.requests,[]);
      assert.deepEqual(documents,before);
      const generatedBeforeRecovery = await page.evaluate(() => window.finishSegmentTrace());
      await capture(page,'segment-before-dispatch',{streams:asr.check(1),requests:0,documents,generatedBeforeRecovery,feedback:failure});
      fixture.binding = binding;
      await openComputers(page);
      await button(sheet(page),'Refresh status').click();
      await configuredLabel(sheet(page).getByTestId('configured-computer'),readyEn).waitFor();
      await button(sheet(page),'Close').click();
      await openDelivery(page);
      assert.deepEqual(fixture.requests,[]);
      const mark = await beginDelivery(page);
      await button(panel(page),'Send this segment').click();
      await success(page,writtenToPanel);
      const feedback = await checkDelivery(page,mark,'computer');
      await expectDeliverySounds(page,['failure','computer']);
      assert.deepEqual(fixture.requests.map(({method})=>method),['POST']);
      asr.check(1);
      assert.deepEqual(documents,{target:transcript+'\n',control:before.control});
      assert.equal(applied.deliveryId,applied.segmentId);
      assert.ok(generatedBeforeRecovery.includes(applied.deliveryId));
      assert.equal(applied.appliedAnchor.rangeHash,createHash('sha256').update(documents.target).digest('hex'));
      await capture(page,'segment-after-recovery',{streams:asr.check(1),applied,requests:1,before,documents,feedback});
      return;
    }
    await voiceResult(page, loseReceipt ? unconfirmed : writtenToPanel).waitFor();
    await exact(page.getByTestId('voice-transcript'), transcript).waitFor();
    asr.check(1);
    assert.equal(await page.getByRole('dialog').count(), 0);
    if (loseReceipt) {
      await capture(page, 'segment-receipt-lost', {applied, feedback:await checkDelivery(page, sendMark, 'pending', {recorded:true})});
      assert.deepEqual(fixture.requests.map(request => request.method), ['POST', 'GET']);
      await page.reload();
      await reopenDeviceRail(page);
      await selected(pairing.deviceName).waitFor();
      await exact(page.getByTestId('draft-pane'), transcript).waitFor();
      await openComputers(page);
      assert.equal(await sheet(page).getByTestId('open-receiver-delivery').count(), 0);
      await button(sheet(page), 'Close').click();
      await openDelivery(page);
      await status(page, unconfirmed);
      await capture(page, 'segment-pending', {actions:await panel(page).getByRole('button').allTextContents()});
      await onlyOriginalQuery(page);
      restored = true;
      const proofMark = await beginDelivery(page);
      await query(page).click();
      await success(page, writtenToPanel);
      await expectDeliverySounds(page, ['computer']);
      await capture(page, 'segment-resolved', {applied, methods:fixture.requests.map(r => r.method),
        feedback:await checkDelivery(page, proofMark, 'computer')});
      assert.deepEqual(fixture.requests.map(request => request.method), ['POST', 'GET', 'GET']);
    } else {
      await success(page, writtenToPanel);
      await expectDeliverySounds(page, ['computer']);
      await capture(page, 'segment-stop', {applied, methods:fixture.requests.map(r => r.method),
        feedback:await checkDelivery(page, sendMark, 'computer', {recorded:true})});
      const menu = await openMore(page);
      assert.equal(await button(menu, 'View delivery').count(), 0);
      assert.deepEqual(fixture.requests.map(({method}) => method), ['POST']);
    }
  }, {binding, microphone: true, asrTranscripts:[transcript], recording:blocked ? 'segment-recovery' : loseReceipt ? 'segment-lookup' : 'segment-stop'});
});

for (const endsBeforeCapture of [false, true]) test(endsBeforeCapture
  ? 'a Mac call that closes before capture prevents recording and offers computer settings'
  : 'recording resolves the current Mac call before capture and keeps it after ASR and reload', async () => {
  const transcript = '录音中文 English 🚀';
  await withReceiver(390, 844, async (page, fixture) => {
    const {asr} = fixture;
    await button(page, 'Open settings').click();
    const settings = page.getByRole('dialog', {name: 'Settings', exact: true});
    await button(settings, 'Change address').click();
    await settings.getByRole('textbox', {name: 'Recognition service address'}).fill(streamEndpoint);
    await button(settings, 'Apply address').click();
    await settings.getByRole('switch', {name: 'Authorize this speech recognition service'}).click();
    await button(settings, 'Close').click();

    // Web last displayed A. Verify both a fresh B and a disappeared A.
    fixture.binding = endsBeforeCapture ? {...invocationPairing, target: null, applyReady: false}
      : {...invocationPairing, target: other};
    const refreshed = page.waitForResponse(response => response.url() === origin + '/voice-input/receiver/binding');
    await page.getByTestId('voice-pane').press('Enter');
    const capturedBinding = await (await refreshed).json();
    assert.equal(capturedBinding.target?.id, endsBeforeCapture ? undefined : other.id);
    if (endsBeforeCapture) {
      await page.getByTestId('voice-transcript-caption').and(page.getByText('Focus the editable field you want to write to on the Mac, then press ⌃⇧V.', {exact:true})).waitFor();
      await expectHeaderRecovery(page, 'Check computer');
      assert.equal(await button(page, 'Stop').count(), 0);
      asr.check(0);
      assert.deepEqual(fixture.requests, []);
      return;
    }
    const stop = button(page, 'Stop');
    await stop.waitFor().catch(async error => {
      throw new Error((await page.getByTestId('voice-transcript').innerText()) || error.message, {cause: error});
    });
    fixture.binding = invocationPairing;
    await asr.partial(page);
    assert.deepEqual(fixture.requests, []);
    await stop.click();
    await page.getByTestId('voice-transcript').getByText(transcript, {exact: true}).waitFor();
    asr.check(1);

    await page.reload();
    await openDelivery(page);
    await page.getByTestId('receiver-preview-body').waitFor();
    const text = await page.getByTestId('receiver-preview-body').textContent();
    assert.equal(text, transcript);
    assert.ok(await send(page).isDisabled());
    await status(page, 'The Mac started a different voice input session. The original text is saved.');
    assert.deepEqual(fixture.requests, []);
    // The legacy voice preview remains bound to the invocation sampled before capture.
    fixture.binding = {...invocationPairing, target: other};
    await refreshDelivery(page);
    await status(page, 'Review this segment before sending');
    fixture.respond = request => {
      assert.equal(request.body.kind, 'segment');
      assert.equal(request.body.invocationId, other.id);
      assert.equal(request.body.payload, text);
      return {status: 200, receipt: receipt(request.body, 'APPLIED', 1, other)};
    };
    await send(page).click();
    await success(page);
    assert.equal(fixture.requests.length, 1);
  }, {binding: invocationPairing, microphone: true, asrTranscripts:[transcript]});
});

test('Mac invocation retry after reload submits the same wire only on explicit action', async () => {
  await withReceiver(1280, 800, async (page, fixture) => {
    await editDraft(page, payload);
    fixture.respond = () => null;
    await sendDraft(page, unconfirmed);
    const original = fixture.requests[0].body;
    assert.equal(original.kind, 'draft');
    assert.equal(original.invocationId, target.id);
    await page.reload();
    await openDelivery(page);
    await status(page, unconfirmed);
    assert.equal(fixture.requests.length, 1);
    fixture.binding = {...invocationPairing, target: other};
    await refreshDelivery(page);
    fixture.respond = request => {
      assert.equal(request.method, 'GET');
      assert.equal(request.route, segments + '/' + original.deliveryId);
      return {status: 404, receipt: null};
    };
    await query(page).click();
    await status(page, receiptUnavailable);
    assert.ok(await retry(page).isDisabled());
    assert.equal(fixture.requests.length, 2);
    fixture.binding = invocationPairing;
    await refreshDelivery(page);
    const before = {target:'', control:'Independent control'}, documents = {...before};
    const proof = receipt(original, 'APPLIED', 2);
    fixture.respond = request => {
      assert.equal(request.method, 'POST');
      assert.deepEqual(request.body, original);
      documents.target += request.body.payload;
      return {status: 200, receipt: proof};
    };
    assert.deepEqual(fixture.requests.map(({method}) => method), ['POST', 'GET']);
    const retryMark = await beginDelivery(page);
    await retry(page).click();
    await success(page);
    await expectDeliverySounds(page, ['computer']);
    assert.deepEqual(documents, {target:payload,control:before.control});
    await capture(page, 'explicit-retry', {before, documents, proof, id:original.deliveryId, methods:fixture.requests.map(r => r.method),
      feedback:await checkDelivery(page, retryMark, 'computer')});
    assert.deepEqual(fixture.requests.map(({method}) => method), ['POST', 'GET', 'POST']);
  }, {binding: invocationPairing});
});

test('one-click draft send rechecks the pairing and target and distinguishes receipt, uncertainty, refusal and verified write', async () => {
  await withReceiver(1280, 800, async (page, fixture) => {
    await editDraft(page, payload);
    const menu = await openMore(page);
    const action = menu.getByRole('button', {name: 'Send to computer', exact: true, disabled: false});
    await action.waitFor();
    assert.deepEqual(fixture.requests, []);
    // Change only the target after the action is visible, keeping the pairing epoch.
    fixture.binding = {...pairing, target: other};
    await sendDraft(page, 'The destination changed. This delivery still belongs to the original destination.', action);
    await openMore(page);
    await action.waitFor();
    fixture.binding = replacement;
    await sendDraft(page, 'The original pairing is unavailable. Check the computer connection.', action);
    assert.deepEqual(fixture.requests, []);

    fixture.binding = {...pairing, receiveReady: false, applyReady: false, reason: 'receiver-paused'};
    await page.reload();
    await sendDraft(page, 'The computer has paused reception.');
    fixture.binding = {...pairing, applyReady: false};
    await sendDraft(page, 'Check the selected window and receiver permission on the computer.');
    fixture.binding = {...pairing};
    assert.deepEqual(fixture.requests, []);

    let body;
    fixture.respond = request => {
      assert.equal(request.method, 'POST');
      body = request.body;
      return {status: 202, receipt: receipt(body, 'RECEIVED', 1)};
    };
    await sendDraft(page, 'Received by the computer. Waiting for proof of insertion.');
    await openDelivery(page);
    await status(page, 'Received by the computer. Waiting for write confirmation.');
    assert.equal(body.kind, 'draft');
    assert.equal(body.pairingEpoch, pairing.pairingEpoch);
    assert.equal(body.payload, payload);
    assert.equal(body.payloadHash, createHash('sha256').update(payload).digest('hex'));
    assert.deepEqual(Object.keys(body).sort(), ['version', 'deliveryId', 'segmentId', 'senderId', 'targetDeviceId',
      'pairingEpoch', 'sequence', 'kind', 'formatVersion', 'payload', 'payloadHash'].sort());
    fixture.respond = () => ({status: 200, receipt: receipt(body, 'UNKNOWN', 2)});
    await query(page).click();
    await status(page, receiptUnavailable);
    fixture.respond = () => ({status: 200, receipt: receipt(body, 'NOT_APPLIED', 3)});
    await query(page).click();
    await status(page, 'No write to the destination. The original text is saved.');
    // Valid payload proof for another document cannot confirm this delivery.
    fixture.respond = () => ({status: 200, receipt: receipt(body, 'APPLIED', 4, other)});
    await query(page).click();
    await status(page, receiptUnavailable);
    fixture.respond = () => ({status: 200, receipt: receipt(body, 'APPLIED', 4)});
    await query(page).click();
    await success(page);
    assert.deepEqual(fixture.requests.map(({method}) => method), ['POST', 'GET', 'GET', 'GET', 'GET']);
    for (const request of fixture.requests.slice(1)) {
      assert.equal(request.method, 'GET');
      assert.equal(request.route, segments + '/' + body.deliveryId);
      assert.equal(request.body, undefined);
    }
  });
});

test('lost receipt, reload, revoked identity and a new pairing preserve the original outbox entry', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    const deliveryLog = new Map();
    let writeCount = 0;
    fixture.respond = request => {
      if (request.method !== 'POST') return {status: 404, receipt: null};
      const id = request.body.deliveryId;
      const prior = deliveryLog.get(id);
      if (prior) return {status: 200, receipt: prior};
      assert.equal(fixture.binding.target?.id, target.id);
      deliveryLog.set(id, receipt(request.body, 'APPLIED', 1));
      writeCount++;
      return null;
    };
    await editDraft(page, payload);
    await sendDraft(page, unconfirmed);
    const original = fixture.requests[0];
    assert.equal(original.body.kind, 'draft');
    await page.reload();
    await openDelivery(page);
    await status(page, unconfirmed);
    assert.equal(await button(panel(page), 'Copy pending text').count(), 0);
    await query(page).click();
    await status(page, receiptUnavailable);
    assert.equal(fixture.requests[1].route, segments + '/' + original.body.deliveryId);
    fixture.binding = {...pairing, online: false, target: null, reason: 'authorization-revoked'};
    await refreshDelivery(page);
    await query(page).waitFor({state: 'hidden'});
    assert.equal(await query(page).count(), 0);
    assert.equal(await retry(page).count(), 0);

    fixture.binding = replacement;
    await refreshDelivery(page);
    assert.equal(await button(panel(page), 'Copy pending text').count(), 0);
    assert.equal(await query(page).count(), 0);
    assert.equal(await retry(page).count(), 0);
    assert.equal(fixture.requests.length, 2);

    // Restoring the original pairing permits an explicit replay of the same ID.
    fixture.binding = {...pairing};
    await refreshDelivery(page);
    assert.equal(fixture.requests.length, 2);
    await retry(page).click();
    await success(page);
    assert.equal(writeCount, 1);
    assert.deepEqual(fixture.requests.map(({method}) => method), ['POST', 'GET', 'POST']);
    assert.deepEqual(fixture.requests[2].body, original.body);
  });
});

async function focused(locator) {
  await locator.and(locator.page().locator(':focus')).waitFor();
}

async function doubleDialogText(dialog) {
  await dialog.evaluate(element => {
    for (const child of element.querySelectorAll('*')) {
      if (child.dataset.receiverTextScale || !(child.matches('input') ||
        [...child.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))) continue;
      const {fontSize, lineHeight} = getComputedStyle(child);
      child.dataset.receiverTextScale = '200';
      child.style.fontSize = parseFloat(fontSize) * 2 + 'px';
      if (Number.isFinite(parseFloat(lineHeight))) child.style.lineHeight = parseFloat(lineHeight) * 2 + 'px';
    }
  });
}

async function hitTarget(locator) {
  await locator.scrollIntoViewIfNeeded();
  const {rect, hittable} = await locator.evaluate(node => {
    const rect = node.getBoundingClientRect().toJSON();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {rect, hittable: !!hit && node.contains(hit)};
  });
  assert.ok(rect.width >= 44 && rect.height >= 44 && hittable, JSON.stringify({rect, hittable}));
  return {width: rect.width, height: rect.height};
}

async function viewportKeyboard(page, height, offsetTop = 0) {
  await page.evaluate(({height, offsetTop}) => {
    Object.defineProperties(window.visualViewport, {
      height: {configurable: true, get: () => height},
      offsetTop: {configurable: true, get: () => offsetTop},
    });
    window.visualViewport.dispatchEvent(new Event('resize'));
  }, {height, offsetTop});
}

async function withinKeyboardViewport(control) {
  await control.page().waitForFunction(element => {
    const box = element.getBoundingClientRect();
    const {offsetTop, height} = window.visualViewport;
    const content = element.closest('[data-testid="sheet-content"]')?.getBoundingClientRect();
    return box.top >= Math.max(offsetTop, content?.top ?? 0) - 1 &&
      box.bottom <= Math.min(offsetTop + height, content?.bottom ?? Infinity) + 1;
  }, await control.elementHandle());
}

async function checkFieldText(field) {
  const metrics = await field.evaluate(input => {
    const label = input.previousElementSibling;
    const context = document.createElement('canvas').getContext('2d');
    function fits(element, text) {
      const style = getComputedStyle(element);
      context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      const available = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return context.measureText(text).width <= available + 1;
    }
    return {label:fits(label,label.textContent), value:fits(input,input.value || input.placeholder)};
  });
  assert.deepEqual(metrics, {label:true, value:true});
}

async function capture(page, name, data) {
  if (!evidence) return;
  await page.screenshot({path: join(evidence, name + '.png')});
  await writeFile(join(evidence, name + '.json'), JSON.stringify({viewport: page.viewportSize(), sounds:await page.evaluate(() => window.deliverySounds), ...data}, null, 2) + '\n');
}

test('the portrait Computers sheet retries an unavailable bridge and then opens the real pairing form', async () => {
  await withReceiver(320, 568, async (page, fixture) => {
    const toolbar = page.getByTestId('app-toolbar');
    const settings = button(toolbar, 'Open settings');
    await settings.press('Enter');
    const drawer = page.getByRole('dialog', {name: 'Settings', exact: true});
    await button(drawer, 'Computers').press('Enter');
    await exact(drawer, 'Pairing and sending are unavailable. Voice input goes to the local draft.').waitFor();
    assert.equal(await button(drawer, 'Add manually').count(), 0);
    await page.keyboard.press('Escape');
    await drawer.waitFor({state: 'hidden'});
    await focused(settings);

    const more = button(toolbar, 'More actions');
    await more.press('Enter');
    const menu = page.getByRole('dialog', {name: 'More actions', exact: true});
    await button(menu, 'Computers').press('Enter');
    const dialog = sheet(page);
    const frame = dialog.getByTestId('floating-sheet');
    const box = await frame.boundingBox();
    assert.ok(box && box.y > 0 && Math.abs(box.y + box.height - 568) <= 1, 'The separate sheet is content-height and bottom-aligned');
    const retry = button(dialog, 'Retry');
    await retry.waitFor();
    assert.equal(await dialog.getByRole('textbox').count(), 0);
    fixture.bindingStatus = 200;
    await retry.press('Enter');
    const add = button(dialog, 'Add manually');
    await add.waitFor();
    await retry.waitFor({state: 'hidden'});
    await focused(button(dialog, 'Find computers'));
    await add.press('Enter');
    await focused(dialog.getByRole('textbox', {name: 'Address', exact: true}));
    assert.equal(await button(dialog, 'Check computer identity').count(), 0);
    assert.equal(await dialog.getByRole('textbox', {name: 'Pairing code', exact: true}).isEditable(), true);
    await button(dialog, 'Cancel').press('Enter');
    await focused(add);
    await button(dialog, 'Close').press('Enter');
    await dialog.waitFor({state: 'hidden'});
    await focused(more);
    assert.deepEqual(fixture.management, []);
  }, {binding: null, bindingStatus: 503, hasTouch: true});
});

test('manual address, leading-zero code, rejection and paused pairing with a reduced visual viewport', async () => {
  await withReceiver(320, 568, async (page, fixture) => {
    const menu = button(page, 'More actions');
    await menu.press('Enter');
    await button(page, 'Computers').press('Enter');
    const dialog = sheet(page);
    const close = button(dialog, 'Close');
    const add = button(dialog, 'Add manually');
    const address = dialog.getByRole('textbox', {name: 'Address', exact: true});
    const code = dialog.getByLabel('Pairing code', {exact: true});
    const pairButton = button(dialog, 'Pair');
    await exact(dialog, 'No computers configured').waitFor();
    await focused(close);
    const touches = {close: await hitTarget(close), add: await hitTarget(add)};
    await add.tap();
    await focused(address);
    assert.equal(await code.isVisible(), true);
    assert.equal(await code.isEditable(), true);
    assert.equal(await pairButton.isEnabled(), false);
    await doubleDialogText(dialog);
    await viewportKeyboard(page, 310, 16);
    await withinKeyboardViewport(address);
    touches.address = await hitTarget(address);
    await address.fill('bad-address');
    await address.press('Enter');
    await dialog.getByRole('status').filter({hasText: 'Enter a valid hostname or IP address and port.'}).waitFor();
    assert.deepEqual(fixture.management, []);
    const manual = '192.0.2.42:8088';
    await address.fill(manual);
    await withinKeyboardViewport(address);
    await capture(page, 'manual-address-320-keyboard-200pct', {visualViewport: {height: 310, offsetTop: 16}, touches});
    await address.press('Enter');
    await focused(code);
    await doubleDialogText(dialog);
    await withinKeyboardViewport(code);
    assert.equal(await code.getAttribute('inputmode'), 'numeric');
    touches.code = await hitTarget(code);
    await checkFieldText(code);
    await capture(page, 'manual-empty-code-320-keyboard-200pct', {visualViewport: {height: 310, offsetTop: 16}, touches});
    await code.fill('x0412-34');
    assert.equal(await code.inputValue(), '041234');
    await checkFieldText(address);
    await checkFieldText(code);
    await capture(page, 'manual-pair-320-keyboard-200pct', {visualViewport: {height: 310, offsetTop: 16}, touches});
    for (const [status, error, notice] of [
      [403, 'incorrect-code', 'The six-digit code doesn’t match. Check it and try again.'],
      [410, 'code-unavailable', 'The six-digit code has expired. Generate a new code on the computer.'],
      [429, 'code-locked', 'Too many pairing attempts. Wait, then generate a new code on the computer.'],
    ]) {
      fixture.pairFailure = {status, json: {error}};
      await pairButton.tap();
      await dialog.getByRole('status').filter({hasText: notice}).waitFor();
      await focused(code);
      assert.equal(await code.inputValue(), '');
      assert.equal(fixture.binding, null);
      assert.deepEqual(fixture.requests, []);
      await code.fill('041234');
    }

    fixture.pairFailure = null;
    fixture.pairBinding = {...openDeskBinding(), receiveReady: false, applyReady: false, reason: 'receiver-paused'};
    touches.pair = await hitTarget(pairButton);
    await withinKeyboardViewport(pairButton);
    await pairButton.tap();
    await code.waitFor({state: 'hidden'});
    await exact(dialog.getByTestId('configured-computer'), pairing.deviceName).waitFor();
    await configuredLabel(dialog.getByTestId('configured-computer'), 'Paired · Online · Unavailable').waitFor();
    await focused(button(dialog, 'Add manually'));
    assert.deepEqual(fixture.management, [['inspect', {address: manual}],
      ...Array.from({length: 4}, () => ['pair', {address: manual, code: '041234', pin: pairing.pin}])]);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await focused(menu);
    assert.deepEqual(fixture.requests, []);
    await editDraft(page, payload);
    await openComputers(page);
    await sendDraft(page, 'The computer has paused reception.', button(dialog, 'Send current draft'));
    assert.deepEqual(fixture.requests, []);
  }, {binding: null, hasTouch: true});
});

for (const entry of ['设置页签', '更多操作']) {
  test('简中电脑配对 · ' + entry + '手动添加', async () => {
    await withReceiver(390, 844, async (page, fixture) => {
      const settingsTab = entry === '设置页签';
      async function openEntry() {
        const opener = settingsTab ? '打开设置' : '更多操作';
        const name = settingsTab ? '设置' : '电脑连接';
        await button(page, opener).click();
        await button(page.getByRole('dialog', {name: settingsTab ? '设置' : '更多操作', exact: true}), '电脑连接').click();
        return page.getByRole('dialog', {name, exact: true});
      }
      const dialog = await openEntry();
      const add = button(dialog, '手动添加');
      const address = dialog.getByRole('textbox', {name: '地址', exact: true});
      const code = dialog.getByRole('textbox', {name: '配对码', exact: true});
      const submit = button(dialog, '配对');
      const cancel = button(dialog, '取消');
      const configured = dialog.getByTestId('configured-computer');
      const newAddress = 'new-receiver.local:8088';
      const newName = '测试电脑 B';
      const inspect = ['inspect', {address: newAddress}];
      const pairWith = code => ['pair', {address: newAddress, code, pin: pairing.pin}];
      fixture.pairBinding = {...replacement, targetDeviceId: '44444444-4444-4444-8444-444444444445', deviceName: newName};

      await exact(configured, pairing.deviceName).waitFor();
      await add.click();
      await focused(address);
      assert.equal(await address.inputValue(), '');
      assert.equal(await address.isEditable(), true);
      assert.equal(await code.isEditable(), true);
      assert.equal(await code.getAttribute('type'), 'text');
      assert.equal(await code.getAttribute('inputmode'), 'numeric');
      assert.equal(await button(dialog, '检查电脑身份').count(), 0);
      await page.keyboard.press('Tab');
      await focused(code);
      await code.fill('x0412-34');
      assert.equal(await code.inputValue(), '041234');
      await address.fill('bad-address');
      assert.equal(await submit.isDisabled(), true);
      await code.press('Enter');
      await address.fill(newAddress);
      assert.equal(await code.inputValue(), '041234');
      await address.press('Enter');
      await focused(code);
      assert.equal(await submit.isEnabled(), true);
      await code.fill('04123');
      assert.equal(await submit.isDisabled(), true);
      await code.press('Enter');
      assert.deepEqual(fixture.management, []);
      await cancel.click();
      await focused(add);
      await add.click();
      assert.equal(await address.inputValue(), '');
      assert.equal(await code.inputValue(), '');

      await address.fill(newAddress);
      await code.fill('041234');
      fixture.inspect = () => settingsTab ? {status: 502, json: {error: 'tls-certificate-invalid'}} :
        {json: {address: newAddress, pin: '', deviceName: newName}};
      await submit.click();
      await exact(dialog, '无法核验电脑身份。请检查地址和接收器。').waitFor();
      assert.deepEqual(fixture.management, [inspect]);
      assert.equal(fixture.binding, pairing);
      await exact(configured, pairing.deviceName).waitFor();

      const finishInspection = Promise.withResolvers();
      fixture.inspect = async () => {
        await finishInspection.promise;
        return {json: {address: newAddress, pin: pairing.pin, deviceName: newName}};
      };
      try {
        await code.fill('041234');
        await Promise.all([page.waitForRequest('**/voice-input/receiver/inspect'), submit.click()]);
        await cancel.click();
        await focused(add);
      } finally {
        finishInspection.resolve();
        fixture.inspect = undefined;
      }
      assert.deepEqual(fixture.management, [inspect, inspect]);
      assert.equal(fixture.binding, pairing);
      await exact(configured, pairing.deviceName).waitFor();

      await add.click();
      await address.fill(newAddress);
      await code.fill('041233');
      fixture.pairFailure = {status: 403, json: {error: 'incorrect-code'}};
      await submit.click();
      await exact(dialog, '六位码不匹配，请核对后重试。').waitFor();
      await focused(code);
      assert.equal(await code.inputValue(), '');
      assert.equal(fixture.binding, pairing);
      assert.deepEqual(fixture.management, [inspect, inspect, inspect, pairWith('041233')]);

      fixture.pairFailure = null;
      const finishPair = Promise.withResolvers();
      fixture.beforePair = () => finishPair.promise;
      try {
        await code.fill('041234');
        await Promise.all([page.waitForRequest('**/voice-input/receiver/pair'), submit.click()]);
        assert.equal(await cancel.isDisabled(), true);
        await page.keyboard.press('Escape');
        assert.equal(await dialog.isVisible(), true);
      } finally { finishPair.resolve(); }
      await code.waitFor({state: 'hidden'});
      await exact(configured, newName).waitFor();
      await configuredLabel(configured, newAddress).waitFor();
      assert.deepEqual(fixture.management, [inspect, inspect, inspect, pairWith('041233'), pairWith('041234')]);
      assert.equal(fixture.binding.targetDeviceId, fixture.pairBinding.targetDeviceId);
      assert.equal(fixture.binding.pairingEpoch, fixture.pairBinding.pairingEpoch);
      await page.reload();
      await (await openEntry()).getByTestId('configured-computer').filter({hasText: newName}).waitFor();
      await configuredLabel(configured, newAddress).waitFor();
      assert.deepEqual(fixture.requests, []);
    }, {locale: 'zh-CN'});
  });
}

test('自动配对扫描 · 首次连接支持直写的电脑，保留已选本地文稿并从另一入口读回', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    const pc = {name:'电脑 B', host:'192.168.1.42', port:48448, deviceId:pairing.targetDeviceId};
    const address = pc.host + ':' + pc.port;
    fixture.candidates = [pc];
    fixture.inspect = () => ({json:{address,deviceName:pc.name,deviceId:pc.deviceId,pin:pairing.pin,autoPairingOpen:true}});
    fixture.automatic = action => {
      if (action === 'auto-start') return {json:{requestId:other.id}};
      fixture.binding = {...pairing,address,deviceName:pc.name,target:null,
        capabilities:{directFocusedInput:true,focusedInputCaptureV1:true}};
      return {json:{binding:fixture.binding}};
    };
    await button(page,'打开设置').click();
    await button(page.getByRole('dialog',{name:'设置',exact:true}),'电脑连接').click();
    const local = page.getByRole('radio',{name:/^本地文稿/,checked:true});
    await page.getByTestId('destination-local').click();
    await local.waitFor();
    await button(page,'查找电脑').click();
    await button(page,'选择, 电脑 B, '+address).click();
    const configured = page.getByTestId('configured-computer');
    await exact(configured,pc.name).waitFor();
    await local.waitFor();
    if (evidence) await page.screenshot({path:join(evidence,'local-first.png')});
    await page.reload();
    await button(page,'更多操作').click();
    await button(page.getByRole('dialog',{name:'更多操作',exact:true}),'电脑连接').click();
    await exact(configured,pc.name).waitFor();
    await local.waitFor();
    assert.deepEqual(fixture.management.map(([action])=>action),['inspect','auto-start','auto-finish']);
    assert.deepEqual(fixture.requests,[]);
    assert.equal(await page.evaluate(()=>window.receiverMicCalls),0);
    if (evidence) await page.screenshot({path:join(evidence,'local-reload.png')});
  },{binding:null,locale:'zh-CN',microphone:true});
});

for (const [entry, width] of [['设置', 390], ['更多操作', 320]]) {
  test('自动配对扫描 · ' + entry + '同端点身份冲突先排除，重查后只向所选 48448 申请', async () => {
    await withReceiver(width, 780, async (page, fixture) => {
      const a = {name:'电脑 A', host:'192.168.1.40', port:48448, deviceId:pairing.targetDeviceId};
      const b = {...a, port:48449, deviceId:other.id};
      const address = a.host + ':' + a.port;
      const conflict = {...b, port:a.port};
      const legacy = {...a, deviceId:undefined};
      const results = page.getByTestId('receiver-discovery-results');
      const find = button(page,'查找电脑');
      const retry = button(results,'重新查找');
      const selected = button(results,'选择, 电脑 A, '+address);
      const alternate = button(results,'选择, 电脑 A, '+b.host+':'+b.port);
      const warning = exact(results,'同一地址出现不同的电脑身份，已隐藏该地址。请核对电脑上的连接地址后重新查找。');
      const trace = [];
      const snapshot = async step => {
        if (!evidence) return;
        await page.screenshot({path:join(evidence,step+'-'+width+'.png')});
        trace.push({step,at:new Date(), candidates:fixture.candidates, rows:await results.getByRole('button',{name:/^选择,/}).allTextContents(),
          management:fixture.management.map(([op,{address,deviceId}])=>({op,address,deviceId})),
          paired:!!fixture.binding, deliveries:fixture.requests.length, mic:await page.evaluate(()=>window.receiverMicCalls)});
      };
      await button(page,entry === '设置' ? '打开设置' : entry).click();
      await button(page.getByRole('dialog',{name:entry,exact:true}),'电脑连接').click();
      fixture.candidates = [a,conflict,legacy,a,b];
      await find.click();
      await warning.waitFor();
      await alternate.waitFor();
      assert.equal(await selected.count(),0);
      await snapshot('conflict');
      fixture.candidates = [conflict,a,legacy];
      await retry.click();
      await exact(results,'没有找到电脑。请确认两台设备在同一局域网且电脑已开启接收，再查找或手动填写地址。').waitFor();
      await warning.waitFor();
      assert.equal(await results.getByRole('button',{name:/^选择,/}).count(),0);
      await button(results,'手动填写').waitFor();
      await snapshot('conflict-only');
      fixture.candidates = [legacy,a,b,{...b,host:'192.168.1.41'}];
      await retry.click();
      await selected.waitFor();
      await alternate.waitFor();
      assert.equal(await button(results,'选择, 电脑 A, 192.168.1.41:48449').count(),0);
      assert.equal(await warning.count(),0);
      assert.deepEqual(fixture.management,[]);
      await snapshot('resolved');
      const inspect = ['inspect',{address,deviceId:a.deviceId}];
      const start = ['auto-start',{address,deviceId:a.deviceId,pin:pairing.pin}];
      for (const [step,override,status,error,notice] of [
        ['wrong-port',{address:b.host+':'+b.port},null,null,'无法核验所选电脑。'],
        ['wrong-id',{deviceId:b.deviceId},null,null,'无法核验所选电脑。'],
        ['busy',{},409,'auto-pairing-busy','电脑正在处理另一项配对。'],
        ['limit',{},429,'auto-pairing-rate-limited','配对尝试过多。'],
        ['rejected',{},403,'auto-pairing-rejected','无法核验所选电脑。'],
      ]) {
        fixture.inspect = () => ({json:{address,deviceName:a.name,deviceId:a.deviceId,pin:pairing.pin,autoPairingOpen:true,...override}});
        fixture.automatic = () => ({status,json:{error}});
        await selected.click();
        await page.getByText(notice).waitFor();
        assert.equal(await page.getByRole('textbox',{name:'配对码',exact:true}).count(),0);
        assert.equal(await page.getByRole('textbox',{name:'地址',exact:true}).inputValue(),address);
        assert.equal(fixture.binding,null);
        await snapshot('fixed-'+step);
        assert.deepEqual(fixture.management.splice(0),status ? [inspect,start] : [inspect]);
        await button(page,'取消').click();
        await focused(find);
        await find.click();
        await selected.waitFor();
        assert.deepEqual(fixture.management,[]);
      }
      fixture.automatic = action => {
        if (action === 'auto-start') return {json:{requestId:other.id}};
        fixture.binding = {...pairing, address, deviceName:a.name, target:null, receiveReady:false, applyReady:false,
          capabilities:{panelDraftV1:true}, reason:'panel-draft-unbound'};
        return {json:{binding:fixture.binding}};
      };
      await selected.click();
      await configuredLabel(page.getByTestId('configured-computer'),'已配对 · 在线 · 暂无法使用').waitFor();
      await snapshot('fixed-paired');
      assert.deepEqual(fixture.management,[inspect,start,['auto-finish',{requestId:other.id}]]);
      assert.deepEqual(fixture.requests,[]);
      assert.equal(await page.evaluate(()=>window.receiverMicCalls),0);
      if (evidence) await writeFile(join(evidence,'trace-'+width+'.json'),JSON.stringify(trace,null,2));
    },{binding:null,locale:'zh-CN',microphone:true,recording:'ports-'+width});
  });

  test('自动配对扫描 · ' + entry + '同名同 IP 双端口独立可选，拒绝和限流不弹出配对码', async () => {
    await withReceiver(width, 780, async (page, fixture) => {
      const pc = {name:'电脑 A', host:'192.168.1.40', port:48448, deviceId:pairing.targetDeviceId};
      const selected = {...pc, port:48449, deviceId:other.id};
      const address = selected.host + ':' + selected.port;
      fixture.candidates = [selected, {...pc,deviceId:undefined}, pc, {...pc,host:'192.168.1.41'}];
      fixture.inspect = input => ({json:{address:input.address, deviceName:pc.name,
        deviceId:selected.deviceId, pin:pairing.pin, autoPairingOpen:true}});
      await button(page,entry === '设置' ? '打开设置' : entry).click();
      await button(page.getByRole('dialog',{name:entry,exact:true}),'电脑连接').click();
      const results = page.getByTestId('receiver-discovery-results');
      const find = button(page,'查找电脑');
      const row = button(results,'选择, 电脑 A, '+address);
      for (const [status,error,notice] of [
        [409,'auto-pairing-busy','电脑正在处理另一项配对。请稍后重新查找并选择电脑。'],
        [429,'auto-pairing-rate-limited','配对尝试过多。请稍等片刻，再查找并选择电脑。'],
        [403,'auto-pairing-rejected','无法核验所选电脑。请重新查找，并核对电脑上「连接手机」显示的地址。'],
      ]) {
        fixture.automatic = () => ({status,json:{error}});
        await find.click();
        await row.waitFor();
        assert.equal(await results.getByRole('button',{name:/^选择,/}).count(),2);
        if (evidence && status === 409) await page.screenshot({path:join(evidence,'ports-'+width+'.png')});
        assert.equal(await button(results,'选择, 电脑 A, '+pc.host+':'+pc.port).count(),1);
        assert.equal(await button(results,'选择, 电脑 A, 192.168.1.41:48448').count(),0);
        assert.deepEqual(fixture.management,[]);
        await row.click();
        await exact(page,notice).waitFor();
        assert.equal(await page.getByRole('textbox',{name:'配对码',exact:true}).count(),0);
        assert.equal(await page.getByRole('textbox',{name:'地址',exact:true}).inputValue(),address);
        assert.deepEqual(fixture.management.splice(0),[['inspect',{address,deviceId:selected.deviceId}],['auto-start',{address,deviceId:selected.deviceId,pin:pairing.pin}]]);
        assert.equal(fixture.binding,null);
        if (evidence && status === 429) await page.screenshot({path:join(evidence,'limit-'+width+'.png')});
        await button(page,'取消').click();
        await focused(find);
      }
      assert.deepEqual(fixture.requests,[]);
      assert.equal(await page.evaluate(()=>window.receiverMicCalls),0);
    },{binding:null,locale:'zh-CN',microphone:true});
  });

  for (const port of [48448, 48449]) test('自动配对扫描 · ' + entry +
    (port === 48448 ? '只在点选后授权，过期回到六位码' : '选中先发现的 48449，过期和重新配对均保留所选端点'), async () => {
    await withReceiver(width, 780, async (page, fixture) => {
      const a = {name:'电脑 A', host:'192.168.1.40', port:48448, deviceId:pairing.targetDeviceId};
      const b = {...a, port:48449, deviceId:other.id};
      const candidate = port === 48448 ? a : b;
      const suffix = (port === 48448 ? '-' : '-48449-') + width;
      const address = candidate.host + ':' + candidate.port;
      const requestIds = ['12345678-1234-4234-8234-123456789abc','12345678-1234-4234-8234-123456789abd'];
      const finishStatuses = [];
      fixture.candidates = port === 48448 ? [a, {...a, host:'192.168.1.41', deviceId:other.id}]
        : [b,{...a,deviceId:undefined},a,{...a,host:'192.168.1.41'}];
      fixture.inspect = input => ({json:{address:input.address, deviceName:candidate.name,
        deviceId:candidate.deviceId, pin:pairing.pin, autoPairingOpen:true}});
      let expired = true;
      fixture.automatic = action => {
        if (action === 'auto-start') return {json:{requestId:requestIds[Number(!expired)]}};
        finishStatuses.push(expired ? 410 : 200);
        if (expired) return {status:410,json:{error:'auto-pairing-closed'}};
        fixture.binding = {...pairing, address, targetDeviceId:candidate.deviceId, deviceName:candidate.name, receiveReady:false, applyReady:false,
          capabilities:{panelDraftV1:true}, target:null, reason:'panel-draft-unbound'};
        return {json:{binding:fixture.binding}};
      };
      await button(page,entry === '设置' ? '打开设置' : entry).click();
      await button(page.getByRole('dialog',{name:entry,exact:true}),'电脑连接').click();
      const results = page.getByTestId('receiver-discovery-results');
      const row = button(results,'选择, 电脑 A, '+address);
      const code = page.getByRole('textbox',{name:'配对码',exact:true});
      await button(page,'查找电脑').click();
      await row.waitFor();
      await button(results,'重新查找').click();
      await row.waitFor();
      const rows = await results.getByRole('button',{name:/^选择,/}).evaluateAll(nodes => nodes.map(row => row.getAttribute('aria-label')));
      assert.equal(rows.length,2);
      assert.deepEqual(fixture.management,[]);
      await row.click();
      await exact(page,'自动配对已关闭或过期。请输入电脑上「连接手机」显示的六位码。').waitFor();
      await focused(code);
      if (evidence) await page.screenshot({path:join(evidence,'expired'+suffix+'.png')});
      assert.equal(await page.getByRole('textbox',{name:'地址',exact:true}).inputValue(),address);
      assert.equal(await code.inputValue(),'');
      assert.equal(fixture.binding,null);
      await button(page,'取消').click();
      expired = false;
      await button(page,'查找电脑').click();
      await row.click();
      const configured = page.getByTestId('configured-computer');
      await configuredLabel(configured,'已配对 · 在线 · 暂无法使用').waitFor();
      await configuredLabel(configured,'电脑接收尚未绑定。结果待查时先点「查询原投递」，不要重发。请在电脑「连接手机」窗口点「恢复接收」，旧版可在托盘菜单选「恢复面板接收」。回手机点「刷新状态」。若接收设置已变，请先在电脑上核实，再重新选择电脑。').waitFor();
      await expectCompactComputerRow(configured, candidate.name, address);
      assert.equal(await configured.count(),1);
      assert.equal(await code.count(),0);
      if (evidence) await page.screenshot({path:join(evidence,'connected'+suffix+'.png')});
      assert.equal(await page.getByTestId('input-destination').getByRole('radio',{name:/^本地文稿/,checked:true}).count(),1);
      // Mac96 binds a new panel when the user chooses 恢复接收 on the computer.
      // Refresh must retain the original pairing and the user's local selection.
      const readsBeforeRecovery = fixture.bindingReads;
      fixture.binding = {...fixture.binding, receiveReady:true, applyReady:true, reason:null,
        target:{...openDesk, bindingId:openDesk.id}};
      await button(page,'刷新状态').click();
      await configuredLabel(configured,readyZh).waitFor();
      assert.ok(fixture.bindingReads > readsBeforeRecovery);
      assert.equal(await configured.count(),1);
      assert.equal(await configuredLabel(configured, '电脑接收尚未绑定').count(), 0);
      assert.equal(await page.getByTestId('input-destination').getByRole('radio',{name:/^本地文稿/,checked:true}).count(),1);
      if (evidence) await page.screenshot({path:join(evidence,'recovered'+suffix+'.png')});
      const handshake = requestId => [['inspect',{address,deviceId:candidate.deviceId}],['auto-start',{address,deviceId:candidate.deviceId,pin:pairing.pin}],['auto-finish',{requestId}]];
      assert.deepEqual(fixture.management,requestIds.flatMap(handshake));
      assert.deepEqual(finishStatuses,[410,200]);
      assert.deepEqual(fixture.requests,[]);
      assert.equal(await page.evaluate(()=>window.receiverMicCalls),0);
      if (evidence) await writeFile(join(evidence,'handshake'+suffix+'.json'), JSON.stringify({
        candidates:fixture.candidates, rows, selected:address,
        management:fixture.management.map(([op,{address,deviceId,requestId}])=>({op,address,deviceId,requestId})),
        finishStatuses, binding:{address:fixture.binding.address,deviceId:fixture.binding.targetDeviceId},
      },null,2)+'\n');
    },{binding:null,locale:'zh-CN',microphone:true});
  });
}

for (const [entry, width, selected] of [['设置', 390, true], ['更多操作', 320, false]]) {
  test('简中电脑配对 · ' + entry + '重扫恢复原配对并保留去向', async () => {
    const old = {name:'同名电脑', host:'192.168.1.41', port:48448, deviceId:pairing.targetDeviceId};
    const moved = {...old, host:'192.168.1.43', port:48449};
    const peer = {...moved, port:48450, deviceId:other.id};
    const endpoint = candidate => candidate.host + ':' + candidate.port;
    const binding = {...openDeskBinding(), target:{...openDesk, bindingId:openDesk.id},
      deviceName:old.name, address:endpoint(old), capabilities:{panelDraftV1:true}};
    await withReceiver(width, 844, async (page, fixture) => {
      const title = selected ? '设置' : '电脑连接';
      const dialog = page.getByRole('dialog', {name:title, exact:true});
      const row = dialog.getByTestId('configured-computer');
      const radio = dialog.getByTestId('destination-computer');
      const local = dialog.getByTestId('destination-local');
      const results = page.getByTestId('receiver-discovery-results');
      const portChecks = [];
      const open = async () => {
        await button(page, selected ? '打开设置' : entry).click();
        await button(page.getByRole('dialog', {name:entry, exact:true}), '电脑连接').click();
      };
      const expectRow = async (address, online) => {
        await configuredLabel(row, address).waitFor();
        await exact(dialog.getByTestId('computer-counts'), '已配对 1 台 · 在线 ' + Number(online) + ' 台').waitFor();
        assert.equal(await dialog.getByTestId('configured-computer').count(), 1);
        assert.equal(await radio.count(), 1);
        assert.equal(await radio.getAttribute('aria-checked'), String(selected));
        assert.equal(await local.getAttribute('aria-checked'), String(!selected));
        assert.equal(await page.getByRole('textbox', {name:'配对码'}).count(), 0);
      };
      await open();
      if (selected) {
        await radio.click();
        await dialog.getByRole('radio', {name:/同名电脑/, checked:true}).waitFor();
      }
      await expectRow(endpoint(old), true);
      fixture.binding = {...binding, online:false, receiveReady:false, applyReady:false, reason:'offline'};
      await button(dialog, '刷新状态').click();
      await expectRow(endpoint(old), false);
      fixture.candidates = [old, moved, moved, peer];
      fixture.checkBinding = ({addresses}) => {
        if (!addresses) return;
        portChecks.push(addresses);
        assert.deepEqual([...addresses].sort(), [endpoint(old), endpoint(moved)].sort());
        fixture.binding = {...binding, address:endpoint(moved)};
      };
      const scan = async action => {
        await action.click();
        await exact(results.getByTestId('discovery-refreshed'), '已刷新连接状态').waitFor();
        await exact(results, '找到 1 台电脑').waitFor();
        assert.equal(await results.getByTestId('discovered-computer').count(), 1);
        assert.equal(await button(results, '选择, ' + peer.name + ', ' + endpoint(peer)).count(), 1);
        assert.equal(await button(results, '选择, ' + moved.name + ', ' + endpoint(moved)).count(), 0);
      };
      await scan(button(dialog, '查找电脑'));
      await scan(button(results, '重新查找'));
      assert.equal(portChecks.length, 2);
      await capture(page, 'pc05-discovery-' + width, {portChecks, distinctDiscoveredRows:1});
      await page.keyboard.press('Escape');
      await focused(button(dialog, '查找电脑'));
      await expectRow(endpoint(moved), true);
      assert.equal(await exact(dialog, '无法刷新连接状态。请重试。').count(), 0);
      await capture(page, 'pc05-recovered-' + width, {portChecks, selected, configuredRows:1, online:1});
      fixture.candidates = [];
      await page.reload();
      await open();
      await expectRow(endpoint(moved), true);
      assert.equal(fixture.binding.pairingEpoch, binding.pairingEpoch);
      assert.deepEqual(fixture.management, []);
      assert.deepEqual(fixture.requests, []);
    }, {binding, locale:'zh-CN'});
  });
}

test('简中电脑配对 · 离线重选原行自动换址，编辑遇到同名异机保持原配对', async () => {
  const moved = {name:pairing.deviceName, host:'192.168.1.74', port:48448, deviceId:pairing.targetDeviceId};
  const address = moved.host + ':' + moved.port;
  const binding = {...openDeskBinding(), target:{...openDesk, bindingId:openDesk.id}, capabilities:{panelDraftV1:true}};
  await withReceiver(390, 844, async (page, fixture) => {
    const row = page.getByTestId('configured-computer');
    const radio = row.getByTestId('destination-computer');
    const checks = [];
    await button(page, '打开设置').click();
    await button(page.getByTestId('settings-navigation'), '电脑连接').click();
    await radio.click();
    await row.getByRole('radio', {checked:true}).waitFor();
    fixture.binding = {...binding, online:false, receiveReady:false, applyReady:false, reason:'offline'};
    await button(page, '刷新状态').click();
    await exact(page, '已配对 1 台 · 在线 0 台').waitFor();
    fixture.candidates = [{...moved, deviceId:other.id, port:48449}, moved];
    fixture.checkBinding = ({addresses}) => {
      if (!addresses) return;
      checks.push(addresses);
      fixture.binding = {...binding, address};
    };
    await radio.click();
    await configuredLabel(row, address).waitFor();
    assert.equal(await radio.getAttribute('aria-checked'), 'true');
    assert.deepEqual(checks, [[address]]);
    assert.deepEqual(fixture.management, []);
    await capture(page, 'pc05-reselected', {checks});
    await button(page, '编辑电脑').click();
    const input = page.getByRole('textbox', {name:'地址', exact:true});
    await focused(input);
    const different = moved.host + ':48449';
    await input.fill(different);
    fixture.inspect = () => ({json:{address:different, pin:'b'.repeat(64), deviceId:other.id, deviceName:moved.name}});
    await button(page, '检查电脑身份').click();
    await exact(page, '无法核验电脑身份。请检查地址和接收器。').waitFor();
    assert.equal(await page.getByLabel('配对码', {exact:true}).inputValue(),'');
    assert.ok(fixture.management.every(([action,body])=>action==='inspect' && !('code' in body)));
    await capture(page, 'pc07-rejected', {checks});
    await button(page, '取消').click();
    await focused(button(page, '编辑电脑'));
    await configuredLabel(row, address).waitFor();
    assert.deepEqual(fixture.management.map(([action]) => action), ['inspect']);
    assert.deepEqual(fixture.binding, {...binding, address});
    assert.deepEqual(fixture.requests, []);
  }, {binding, locale:'zh-CN'});
});

test('简中电脑配对 · 扫描选中和编辑原配对', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    await button(page, '打开设置').click();
    const dialog = page.getByRole('dialog', {name: '设置', exact: true});
    await button(dialog, '电脑连接').click();
    const configured = dialog.getByTestId('configured-computer');
    const edit = button(dialog, '编辑电脑');
    const newAddress = 'same-receiver.local:8088';
    const address = dialog.getByRole('textbox', {name: '地址', exact: true});
    const code = dialog.getByRole('textbox', {name: '配对码', exact: true});
    await edit.click();
    await focused(address);
    assert.equal(await address.inputValue(), pairing.address);
    await address.fill(newAddress);
    fixture.inspect = ({address}) => {
      fixture.binding = {...pairing, address};
      return {json: {address, pin: pairing.pin, deviceName: pairing.deviceName, binding: fixture.binding}};
    };
    await button(dialog, '检查电脑身份').click();
    await configuredLabel(configured, newAddress).waitFor();
    await focused(edit);
    assert.equal(fixture.binding.pairingEpoch, pairing.pairingEpoch);
    assert.deepEqual(fixture.management, [['inspect', {address: newAddress, deviceId:pairing.targetDeviceId}]]);

    const candidateAddress = '192.168.1.61:8088';
    fixture.inspect = undefined;
    fixture.candidates = [{name: '扫描电脑', host: '192.168.1.61', port: 8088}];
    fixture.pairBinding = {...replacement, deviceName: '扫描电脑'};
    await button(dialog, '查找电脑').click();
    const row = button(page.getByTestId('receiver-discovery-results'), '选择, 扫描电脑, ' + candidateAddress);
    await expectCompactComputerRow(row, '扫描电脑', candidateAddress);
    await row.click();
    await focused(code);
    assert.equal(await code.getAttribute('type'), 'text');
    assert.equal(await address.inputValue(), candidateAddress);
    await exact(dialog, '名称').waitFor();
    await exact(dialog, '扫描电脑').waitFor();
    assert.equal(await exact(dialog, '身份未验证').count(), 0);
    await code.fill('041234');
    assert.equal(fixture.management.length, 1);
    await button(dialog, '配对').click();
    await exact(configured, '扫描电脑').waitFor();
    assert.deepEqual(fixture.management.slice(1), [['inspect', {address: candidateAddress}],
      ['pair', {address: candidateAddress, code: '041234', pin: pairing.pin}]]);
    assert.deepEqual(fixture.requests, []);
  }, {locale: 'zh-CN'});
});

test('pairing failure shows the reason and requests one failure sound per rejected attempt', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    await page.evaluate(() => {
      window.pairFailureCues = 0;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (/[/]voice-failure(?:[.][a-f0-9]{32})?[.]mp3(?:[?]|$)/.test(decodeURIComponent(this.src))) window.pairFailureCues++;
        return play.call(this);
      };
    });
    await button(page, 'More actions').press('Enter');
    await button(page, 'Computers').press('Enter');
    const dialog = sheet(page);
    await button(dialog, 'Add manually').click();
    const address = dialog.getByRole('textbox', {name: 'Address', exact: true});
    await address.fill(pairing.address);
    await address.press('Enter');
    const code = dialog.getByLabel('Pairing code', {exact: true});
    const submit = button(dialog, 'Pair');
    await code.fill('041234');
    fixture.pairFailure = {status: 403, json: {error: 'incorrect-code'}};
    await submit.click();
    await dialog.getByRole('status').filter({hasText: 'The six-digit code doesn’t match.'}).waitFor();
    await page.waitForFunction(() => window.pairFailureCues === 1);
    assert.equal(fixture.binding, null);

    fixture.pairFailure = null;
    await code.fill('041234');
    await submit.click();
    await code.waitFor({state: 'hidden'});
    await exact(dialog.getByTestId('configured-computer'), pairing.deviceName).waitFor();
    assert.equal(await page.evaluate(() => window.pairFailureCues), 1);
  }, {binding: null});
});

test('discovered computer can be canceled, selected, then unpaired through the landscape settings UI', async () => {
  await withReceiver(844, 390, async (page, fixture) => {
    const settings = button(page, 'Open settings');
    await settings.press('Enter');
    const dialog = page.getByRole('dialog', {name: 'Settings', exact: true});
    await button(dialog, 'Computers').press('Enter');
    fixture.candidates = [{name: pairing.deviceName, host: '192.168.1.62', port: 8088}];
    const advertisedAddress = '192.168.1.62:8088';
    fixture.pairBinding = openDeskBinding();
    const find = button(dialog, 'Find computers');
    const results = discoveries(page);
    const candidate = discoveredComputer(results, pairing.deviceName, advertisedAddress);
    const address = dialog.getByRole('textbox', {name: 'Address', exact: true});
    const code = dialog.getByLabel('Pairing code', {exact: true});
    await find.click();
    await focused(button(results, 'Close discovery results'));
    const touches = {candidate: await hitTarget(candidate)};
    await capture(page, 'discovered-landscape-results', {touches});
    await candidate.press('Enter');
    await results.waitFor({state: 'hidden'});
    await focused(code);
    assert.equal(await address.inputValue(), advertisedAddress);
    await exact(dialog, pairing.deviceName).waitFor();
    assert.equal(await exact(dialog, 'Identity unverified').count(), 0);
    assert.equal(await code.isEditable(), true);
    assert.equal(await code.getAttribute('type'), 'text');
    assert.equal(await button(dialog, 'Check computer identity').count(), 0);
    assert.equal(await button(dialog, 'Remove computer').count(), 0);
    await capture(page, 'discovered-landscape-editor', {address: await address.inputValue()});
    const cancel = button(dialog, 'Cancel');
    await cancel.press('Space');
    await focused(find);
    assert.deepEqual(fixture.management, []);
    await find.press('Enter');
    await candidate.press('Enter');
    await focused(code);
    await viewportKeyboard(page, 235);
    await withinKeyboardViewport(code);
    await code.fill('041234');
    assert.deepEqual(fixture.management, []);
    await code.press('Enter');
    await code.waitFor({state: 'hidden'});
    await candidate.waitFor({state: 'hidden'});
    await exact(dialog.getByTestId('configured-computer'), pairing.deviceName).waitFor();
    await configuredStatus(dialog.getByTestId('configured-computer'), 'online').waitFor();
    await viewportKeyboard(page, 390);
    const edit = button(dialog, 'Edit computer');
    await edit.press('Enter');
    await focused(address);
    await dialog.locator('input[value=' + JSON.stringify(advertisedAddress) + ']').waitFor();
    assert.equal(await address.inputValue(), advertisedAddress);
    assert.equal(await edit.getAttribute('aria-expanded'), 'true');
    const remove = button(dialog, 'Remove computer');
    await remove.press('Enter');
    await focused(cancel);
    await dialog.getByText('Removing this computer unpairs it. Pair it again to use it.', {exact: true}).waitFor();
    await cancel.press('Space');
    await focused(remove);
    assert.deepEqual(fixture.management.map(([action]) => action), ['inspect', 'pair']);
    await remove.press('Enter');
    const confirm = button(dialog, 'Remove');
    touches.confirm = await hitTarget(confirm);
    await capture(page, 'discovered-landscape-unpair', {touches});
    await confirm.press('Enter');
    await exact(dialog, 'No computers configured').waitFor();
    await focused(button(dialog, 'Add manually'));
    assert.deepEqual(fixture.management.map(([action]) => action), ['inspect', 'pair', 'revoke']);
    assert.deepEqual(fixture.requests, []);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await focused(settings);
  }, {binding: null});
});

test('the portrait discovery sheet retries and dismisses independently, and a row tap opens an editable draft', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    const candidate = {name: 'Discovered Mac', host: '192.168.1.63', port: 58214};
    const address = candidate.host + ':' + candidate.port;
    let scanCount = 0;
    fixture.discover = () => {
      scanCount++;
      if (scanCount === 1) return {status: 503};
      return {json: {version: 1, candidates: [candidate, {name: pairing.deviceName, host: '192.168.1.62', port: 8088, deviceId: pairing.targetDeviceId}]}};
    };
    await button(page, 'More actions').tap();
    await button(page.getByRole('dialog', {name: 'More actions', exact: true}), 'Computers').tap();
    const management = sheet(page);
    const find = button(management, 'Find computers');
    await find.tap();
    const results = discoveries(page);
    const close = button(results, 'Close discovery results');
    const rescan = button(results, 'Search again');
    const row = discoveredComputer(results, candidate.name, address);
    await focused(close);
    await exact(results, 'Computer discovery is unavailable. Try again.').waitFor();
    await page.keyboard.press('Tab');
    await focused(rescan);
    await page.keyboard.press('Enter');
    await row.waitFor();
    await focused(rescan);
    assert.equal(await exact(results.getByTestId('receiver-discovery-results'), pairing.deviceName).count(), 0);
    assert.equal(await button(results, 'Edit computer').count(), 0);
    const touches = {close: await hitTarget(close), rescan: await hitTarget(rescan), row: await hitTarget(row)};
    const frame = await results.getByTestId('floating-sheet').filter({has: page.getByTestId('receiver-discovery-results')}).boundingBox();
    assert.ok(frame && frame.y > 0 && Math.abs(frame.y + frame.height - 844) <= 1);
    assert.equal(await results.getByTestId('computer-settings-content').evaluate(node => !!node.closest('[inert]')), true);
    await capture(page, 'discovered-portrait-results', {touches, frame});

    await page.keyboard.press('Escape');
    await focused(find);
    await find.tap();
    await row.tap();
    await results.waitFor({state: 'hidden'});
    const input = management.getByRole('textbox', {name: 'Address', exact: true});
    await focused(management.getByLabel('Pairing code', {exact: true}));
    assert.equal(await input.inputValue(), address);
    await exact(management, candidate.name).waitFor();
    await capture(page, 'discovered-portrait-editor', {address});
    await input.fill('edited.local:8088');
    assert.equal(await input.inputValue(), 'edited.local:8088');
    assert.equal(await exact(management, candidate.name).count(), 0);
    await button(management, 'Cancel').tap();
    await focused(find);
    await find.tap();
    await button(results, 'Enter address manually').tap();
    await results.waitFor({state: 'hidden'});
    await focused(input);
    assert.equal(await input.inputValue(), '');
    await button(management, 'Cancel').tap();
    await focused(find);
    assert.equal(fixture.binding, pairing);
    assert.deepEqual(fixture.management, []);
    assert.deepEqual(fixture.requests, []);
    assert.equal(scanCount, 4);
  }, {hasTouch: true});
});

const panelTarget = {...openDesk, bindingId:openDesk.id};
const panelBinding = {...openDeskBinding(), target:panelTarget, capabilities:{panelDraftV1:true}};

for (const [entry, outcome] of [['设置', 'immediate'], ['更多操作', 'second-port'], ['更多操作', 'lost'], ['更多操作', 'wrong-panel']]) {
  test('自动配对扫描 · PC11 · ' + entry + ' · fixed OpenDesk sends one draft after explicit selection (' + outcome + ')', async t => {
    const {mkdtempSync, writeFileSync, appendFileSync, readFileSync, rmSync} = require('node:fs');
    const folder = mkdtempSync(join(require('node:os').tmpdir(), 'pc11-panel-'));
    t.after(() => rmSync(folder, {recursive:true, force:true}));
    const file = join(folder, 'panel.md'), control = join(folder, 'control.md');
    const documents = new Map([[panelTarget.id, file], [other.id, control]]);
    const hash = value => createHash('sha256').update(value).digest('hex');
    writeFileSync(file, '面板原文\n');
    writeFileSync(control, '独立对照\n');
    const read = () => ({target:readFileSync(file, 'utf8'), control:readFileSync(control, 'utf8')});
    const before = read(), expected = {...before, target:before.target + payload};
    const prefix = 'pc11-panel-' + outcome;
    const needsLookup = outcome === 'lost' || outcome === 'wrong-panel';
    const second = outcome === 'second-port';
    await withReceiver(390, 844, async (page, fixture) => {
      const pc = {name:'电脑 A', host:'192.168.1.40', port:second ? 48449 : 48448, deviceId:pairing.targetDeviceId};
      const address = pc.host + ':' + pc.port;
      const binding = {...panelBinding, address, deviceName:pc.name};
      const requestId = '12345678-1234-4234-8234-123456789abc';
      const handshake = [['inspect',{address,deviceId:pc.deviceId}],
        ['auto-start',{address,deviceId:pc.deviceId,pin:binding.pin}],['auto-finish',{requestId}]];
      const finish = Promise.withResolvers();
      const neighbor = {...pc, port:second ? 48448 : 48449, deviceId:target.id};
      fixture.candidates = second ? [neighbor,pc] : [pc,neighbor];
      fixture.inspect = () => ({json:{address,deviceName:pc.name,deviceId:pc.deviceId,pin:binding.pin,autoPairingOpen:true}});
      fixture.automatic = async action => {
        if (action === 'auto-start') return {json:{requestId}};
        await finish.promise;
        fixture.binding = binding;
        return {json:{binding}};
      };

      // Use the current More menu and a synthetic draft. Selecting a receiver must never send it.
      await editDraft(page, payload, true);
      await button(page,entry === '设置' ? '打开设置' : entry).click();
      await button(page.getByRole('dialog',{name:entry,exact:true}),'电脑连接').click();
      await page.getByTestId('destination-local').click();
      await button(page,'查找电脑').click();
      const results = page.getByTestId('receiver-discovery-results');
      const row = button(results,'选择, 电脑 A, '+address);
      await row.waitFor();
      if (second) {
        const options = results.getByTestId('discovered-computer');
        assert.deepEqual(await options.getByTestId('computer-row-address').allTextContents(),
          [neighbor.host+':'+neighbor.port,address]);
        await capture(page,prefix+'-choice',{address, deliveries:fixture.requests.length});
      }
      assert.equal(await results.getByRole('button',{name:/^选择,/}).count(),2);
      assert.equal(await button(results,'选择, 电脑 A, '+neighbor.host+':'+neighbor.port).count(),1);
      assert.deepEqual(fixture.management,[]);
      const code = page.getByRole('textbox',{name:'配对码',exact:true});
      try {
        await Promise.all([page.waitForRequest('**/voice-input/receiver/auto-finish'), row.click()]);
        await exact(page,'正在配对…').waitFor();
        assert.equal(await code.count(),0);
        assert.equal(await button(page,'配对').count(),0);
        await capture(page,prefix+'-pairing',{address, deliveries:fixture.requests.length});
      } finally { finish.resolve(); }
      const configured = page.getByTestId('configured-computer');
      await configuredLabel(configured,readyZh).waitFor();
      await configuredLabel(configured,address).waitFor();
      assert.equal(await configured.count(),1);
      assert.equal(await code.count(),0);
      assert.deepEqual(fixture.management,handshake);

      const destination = page.getByTestId('destination-computer');
      assert.equal(await page.getByTestId('destination-local').getAttribute('aria-checked'),'true');
      assert.equal(await destination.getAttribute('aria-checked'),'false');
      await page.getByRole('radio',{name:'电脑 A · ' + address + ' · ' + readyZh,exact:true,checked:false}).waitFor();
      await destination.click();
      await page.getByRole('radio',{name:/^电脑 A/,checked:true}).waitFor();
      await capture(page,prefix+'-selected',{address, management:fixture.management.map(([action])=>action),
        deliveries:fixture.requests.length, before});
      if (entry === '设置') {
        await button(page,'关闭').click();
        await page.getByRole('dialog').waitFor({state:'hidden'});
        await button(page,'更多操作').click();
      }
      // The menu's children can mount before React Native Web assigns the dialog role.
      // Include that user-opened dialog in the probe's baseline before the send click.
      const menu = page.getByRole('dialog',{name:'更多操作',exact:true});
      const devices = page.getByRole('dialog',{name:'电脑连接',exact:true});
      const sendAction = entry === '设置' ? button(menu,'发送到电脑') : button(devices,'发送当前文稿');
      await sendAction.waitFor();
      assert.deepEqual(fixture.requests,[]);
      assert.deepEqual(read(),before);

      // Write through the requested binding once. A lookup can only return the saved proof.
      const reads = fixture.bindingReads;
      const reply = Promise.withResolvers();
      let proof, proofSentAt, rejectedProof;
      const sendProof = () => {
        proofSentAt = Date.now();
        return {status:200, receipt:proof};
      };
      fixture.respond = async request => {
        for (const key of ['senderId','targetDeviceId','pairingEpoch']) {
          assert.equal(request[key],binding[key]);
          if (request.method === 'POST') assert.equal(request.body[key],binding[key]);
        }
        assert.equal(request.expectedPin,binding.pin);
        assert.ok(request.attemptId);
        if (request.method === 'GET') {
          assert.equal(request.route,segments+'/'+proof.deliveryId);
          assert.equal(request.body,undefined);
          return sendProof();
        }
        assert.equal(request.method,'POST');
        assert.equal(request.route,segments);
        assert.equal(proof,undefined,'Unexpected repeat draft POST');
        assert.equal(fixture.binding.address,address);
        assert.ok(fixture.bindingReads > reads,'Recheck the selected receiver before sending');
        const {body} = request;
        assert.ok(body.deliveryId && body.segmentId);
        assert.equal(body.kind,'draft');
        assert.equal(body.payload,payload);
        assert.equal(body.payloadHash,hash(payload));
        assert.ok(documents.has(body.bindingId));
        appendFileSync(documents.get(body.bindingId),body.payload);
        const after = read();
        assert.deepEqual(after,expected);
        assert.equal(body.bindingId,panelTarget.id);
        proof = receipt(body,'APPLIED',1,panelTarget);
        Object.assign(proof.appliedAnchor,{rangeStart:Buffer.byteLength(before.target),rangeEnd:Buffer.byteLength(after.target),
          rangeHash:hash(after.target.slice(before.target.length))});
        await reply.promise;
        if (outcome === 'lost') return null;
        if (outcome === 'wrong-panel') {
          rejectedProof = {...proof, appliedAnchor:{...proof.appliedAnchor, documentId:other.id}};
          return {status:200, receipt:rejectedProof};
        }
        return sendProof();
      };

      let mark = await beginDelivery(page);
      try {
        await Promise.all([page.waitForRequest('**/voice-input/receiver/exchange'),sendAction.click()]);
        await voiceResult(page,'正在向电脑发送…').waitFor();
        assert.equal(await page.getByRole('dialog').count(),0);
        assert.deepEqual(await page.evaluate(()=>window.deliverySounds),[]);
      } finally { reply.resolve(); }
      if (needsLookup) {
        await voiceResult(page,'电脑结果待查，已保留原投递。').waitFor();
        const feedback = await checkDelivery(page,mark,'pending');
        assert.equal(await voiceResult(page,writtenToPanelZh).count(),0);
        assert.deepEqual(read(),expected);
        await capture(page,prefix+'-pending',{documents:read(),deliveryId:proof.deliveryId,receipt:rejectedProof ?? null,feedback});
        await button(page,'更多操作').click();
        assert.ok(await button(menu,'发送到电脑').isDisabled());
        await button(menu,'查看投递').click();
        const lookup = button(panel(page),'查询原投递');
        await lookup.waitFor();
        assert.deepEqual(await panel(page).getByRole('button').allTextContents(),['查询原投递']);
        await capture(page,prefix+'-lookup',{deliveryId:proof.deliveryId});
        assert.deepEqual(fixture.requests.map(r=>r.method),['POST']);
        mark = await beginDelivery(page);
        await lookup.click();
      }

      await success(page,writtenToPanelZh);
      const feedback = await checkDelivery(page,mark,'computer');
      assert.ok(feedback.audio[0].request >= proofSentAt,'Success must follow the matching proof');
      await expectDeliverySounds(page,needsLookup ? ['pending','computer'] : ['computer']);
      const methods = needsLookup ? ['POST','GET'] : ['POST'];
      assert.deepEqual(fixture.requests.map(r=>r.method),methods);
      assert.equal(new Set(fixture.requests.map(r=>r.attemptId)).size,methods.length);
      assert.deepEqual(read(),expected);
      await capture(page,prefix+'-proved',{before,documents:read(),proof,proofSentAt,feedback,
        requests:fixture.requests.map(({method,route,attemptId})=>({method,route,attemptId}))});
      assert.equal(await page.evaluate(()=>window.receiverMicCalls),0);

      // Reopening the saved panel must not replay a confirmed delivery or its cue.
      await page.reload();
      await page.getByTestId('app-toolbar').getByRole('heading',{name:binding.deviceName,exact:true}).waitFor();
      assert.equal(await page.getByRole('dialog').count(),0);
      await button(page,'更多操作').click();
      await menu.getByRole('button',{name:'发送到电脑',exact:true,disabled:false}).waitFor();
      assert.equal(await button(menu,'查看投递').count(),0);
      assert.deepEqual(fixture.management,handshake);
      assert.deepEqual(fixture.requests.map(r=>r.method),methods);
      assert.deepEqual(read(),expected);
      assert.deepEqual(await page.evaluate(()=>[window.receiverMicCalls,window.deliverySounds]),[0,[]]);
    },{binding:null,locale:'zh-CN',microphone:true});
  });
}

test('fixed OpenDesk sends a second segment and still offers the rejected original after reload', async () => {
  const rejectedText = '校验原段 🚀。', appliedText = '通过的第二段。';
  await withReceiver(390, 844, async (page, fixture) => {
    const receipts = [];
    const originalTarget = '既有面板\n', control = '独立对照\n';
    const documents = {target:originalTarget, control};
    const {asr} = fixture;
    await button(page, 'Open settings').click();
    const settings = page.getByRole('dialog', {name:'Settings', exact:true});
    await button(settings, 'Change address').click();
    await settings.getByRole('textbox', {name:'Recognition service address'}).fill(streamEndpoint);
    await button(settings, 'Apply address').click();
    await settings.getByRole('switch', {name:'Authorize this speech recognition service'}).click();
    await button(settings, 'Close').click();
    await button(page, 'Show device sidebar').click();
    const rail = page.getByTestId('device-rail');
    await button(rail, pairing.deviceName).click();
    await reopenDeviceRail(page);
    await rail.getByRole('button', {name:pairing.deviceName, exact:true, pressed:true}).waitFor();
    fixture.respond = request => {
      assert.equal(request.method, 'POST');
      assert.equal(request.body.kind, 'segment');
      assert.equal(request.body.bindingId, panelTarget.id);
      const second = fixture.requests.length === 2;
      assert.equal(request.body.payload, (second ? appliedText : rejectedText) + '\n');
      if (second) documents.target += request.body.payload;
      const reply = receipt(request.body, second ? 'APPLIED' : 'NOT_APPLIED', 1, panelTarget);
      reply.receiptId = require('node:crypto').randomUUID();
      if (second) Object.assign(reply.appliedAnchor, {rangeStart:Buffer.byteLength(originalTarget), rangeEnd:Buffer.byteLength(documents.target)});
      receipts.push(reply);
      return {status:200, receipt:reply};
    };
    const voice = page.getByTestId('voice-pane');
    const stop = button(page, 'Stop');
    const record = async index => {
      await voice.press('Enter');
      await stop.waitFor();
      await asr.partial(page, index);
      assert.equal(fixture.requests.length, index);
      await stop.click();
    };
    const rejected = await beginDelivery(page);
    await record(0);
    await voiceResult(page, 'The computer did not insert the text. The original is saved.').waitFor();
    assert.deepEqual(documents, {target:originalTarget, control});
    assert.equal(await page.getByRole('dialog').count(), 0);
    await capture(page, 'segment-rejected', {documents, receipt:receipts[0], deliveryId:fixture.requests[0].body.deliveryId,
      feedback:await checkDelivery(page, rejected, 'failure', {recorded:true})});
    const sent = await beginDelivery(page);
    await record(1);
    await success(page, writtenToPanel);
    await expectDeliverySounds(page, ['failure','computer']);
    asr.check(2);
    assert.deepEqual(documents, {target:originalTarget + appliedText + '\n', control});
    const [first, second] = fixture.requests.map(({body}) => body.deliveryId);
    assert.notEqual(first, second);
    await capture(page, 'later-panel-success', {first, second, documents, receipt:receipts[1],
      feedback:await checkDelivery(page, sent, 'computer', {recorded:true})});
    await button(page, 'Show draft').click();
    assert.match(await page.getByTestId('draft-pane').innerText(), /校验原段 🚀。\s+通过的第二段。/);
    await page.reload();
    await reopenDeviceRail(page);
    await rail.getByRole('button', {name:pairing.deviceName, exact:true, pressed:true}).waitFor();
    await openDelivery(page);
    await status(page, 'No write to the destination. The original text is saved.');
    assert.deepEqual(await panel(page).getByRole('button').allTextContents(), ['Copy original segment']);
    await originalText(page, rejectedText + '\n', 'Copy original segment');
    assert.deepEqual(documents, {target:originalTarget + appliedText + '\n', control});
    assert.deepEqual(fixture.requests.map(r => r.method), ['POST','POST']);
    await capture(page, 'earlier-panel-rejection', {first, second, documents, copied:await page.evaluate(() => window.copiedReceiverText)});
  }, {binding:panelBinding, microphone:true, asrTranscripts:[rejectedText, appliedText]});
});

test('fixed OpenDesk sends honor disabled sounds and never reopen the send window on rejection', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    await editDraft(page, payload);
    await button(page, 'Open settings').click();
    const settings = page.getByRole('dialog', {name:'Settings', exact:true});
    await button(settings, 'Preferences').click();
    const sound = settings.getByRole('switch', {name:'Recognition sounds', exact:true});
    assert.ok(await sound.isChecked());
    await sound.click();
    await button(settings, 'Close').click();
    await page.reload();
    await button(page, 'Open settings').click();
    await button(settings, 'Preferences').click();
    assert.equal(await sound.isChecked(), false);
    assert.ok(await settings.getByRole('switch', {name:'Haptic feedback', exact:true}).isChecked());
    await button(settings, 'Close').click();
    const documents = {target:'',control:'Untouched'};
    let reply;
    fixture.respond = request => {
      assert.equal(request.method, 'POST');
      assert.equal(request.body.kind, 'draft');
      assert.equal(request.body.bindingId, panelTarget.id);
      assert.equal(request.body.payload, payload);
      const first = fixture.requests.length === 1;
      if (first) documents.target += request.body.payload;
      reply = receipt(request.body, first ? 'APPLIED' : 'NOT_APPLIED', 1, panelTarget);
      reply.receiptId = require('node:crypto').randomUUID();
      return {status:200, receipt:reply};
    };
    const sendAction = button(await openMore(page), 'Send to computer');
    const sent = await beginDelivery(page);
    await sendDraft(page, writtenToPanel, sendAction);
    await success(page, writtenToPanel);
    assert.deepEqual(documents,{target:payload,control:'Untouched'});
    await capture(page, 'muted-success', {documents,receipt:reply,feedback:await checkDelivery(page, sent, null)});
    const action = button(await openMore(page), 'Send to computer');
    const rejected = await beginDelivery(page);
    await sendDraft(page, 'The computer did not insert the text. The original is saved.', action);
    assert.equal(await page.getByTestId('sheet-backdrop').count(), 0);
    await expectDeliverySounds(page, []);
    assert.deepEqual(documents,{target:payload,control:'Untouched'});
    await capture(page, 'muted-rejected', {documents,receipt:reply,posts:fixture.requests.length, feedback:await checkDelivery(page, rejected, null)});
    assert.equal(fixture.requests.length, 2);
  }, {binding:panelBinding, recording:'muted'});
});

test('fixed OpenDesk sends once and permits copy only after verified rejection', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    let body;
    const lookups = [null, 'RECEIVED', 'APPLYING', 'UNKNOWN', 'NOT_APPLIED'];
    const replies = [];
    fixture.respond = request => {
      if (request.method === 'POST') {
        assert.equal(body, undefined);
        body = request.body;
        assert.equal(body.payload, payload);
        return null;
      }
      assert.equal(request.method, 'GET');
      assert.equal(request.route, segments + '/' + body.deliveryId);
      assert.equal(request.body, undefined);
      const state = lookups.shift();
      const result = state ? {status:200, receipt:receipt(body, state, replies.length + 1, panelTarget)} : {status:404, receipt:null};
      replies.push(result);
      return result;
    };
    await editDraft(page, payload);
    const sendAction = button(await openMore(page), 'Send to computer');
    const pendingMark = await beginDelivery(page);
    await sendDraft(page, unconfirmed, sendAction);
    await capture(page, 'draft-pending-menu', {deliveryId:body.deliveryId, feedback:await checkDelivery(page, pendingMark, 'pending')});
    await button(await openMore(page), 'View delivery').click();
    await status(page, unconfirmed);
    for (const [stage, message] of [['404', receiptUnavailable], ['received', 'Received by the computer. Waiting for write confirmation.'],
      ['applying', 'The computer is inserting the text…'], ['unknown', receiptUnavailable]]) {
      await onlyOriginalQuery(page);
      const mark = await beginDelivery(page);
      await query(page).click();
      await status(page, message);
      await onlyOriginalQuery(page);
      await capture(page, 'draft-' + stage, {result:replies.at(-1), feedback:await checkDelivery(page, mark, null, {menu:true})});
    }
    const failedMark = await beginDelivery(page);
    await query(page).click();
    const rejected = 'No write to the destination. The original text is saved.';
    await status(page, rejected);
    await exact(page.getByTestId('voice-transcript'), rejected).waitFor();
    await expectDeliverySounds(page, ['pending','failure']);
    await capture(page, 'draft-zero-write', {receipt:replies.at(-1).receipt,
      feedback:await checkDelivery(page, failedMark, 'failure', {menu:true})});
    await page.reload();
    await openDelivery(page);
    await status(page, rejected);
    assert.deepEqual(await panel(page).getByRole('button').allTextContents(), ['Copy pending text']);
    await originalText(page, payload);
    assert.deepEqual(fixture.requests.map(r => r.method), ['POST','GET','GET','GET','GET','GET']);
    await capture(page, 'draft-rejected', {payload:body.payload, copied:await page.evaluate(() => window.copiedReceiverText), replies});
  }, {binding:panelBinding, recording:'zero-write'});
});

test('fixed OpenDesk sends only to A and late proof leaves the new settings page open', async () => {
  await withReceiver(390, 844, async (page, fixture) => {
    const gate = Promise.withResolvers();
    let proof;
    fixture.respond = async request => {
      assert.equal(request.targetDeviceId, pairing.targetDeviceId);
      if (request.method === 'POST') {
        assert.equal(proof, undefined);
        proof = receipt(request.body, 'APPLIED', 1, panelTarget);
        return null;
      }
      assert.equal(request.route, segments + '/' + proof.deliveryId);
      await gate.promise;
      return {status:200, receipt:proof};
    };
    await editDraft(page, payload);
    await sendDraft(page, unconfirmed);
    fixture.binding = {...panelBinding, pairingEpoch:replacement.pairingEpoch, targetDeviceId:other.id, deviceName:'Fixture B'};
    await page.reload();
    await openDelivery(page);
    await status(page, 'The original pairing is unavailable. The delivery is saved.');
    assert.equal(await panel(page).getByRole('button').count(), 0);
    assert.equal(fixture.requests.length, 1);
    await capture(page, 'different-computer', {requests:fixture.requests.length});
    fixture.binding = panelBinding;
    await page.reload();
    await button(await openMore(page), 'View delivery').click();
    await onlyOriginalQuery(page);
    const settings = page.getByRole('dialog', {name:'Settings', exact:true});
    try {
      await Promise.all([page.waitForRequest('**/voice-input/receiver/exchange'), query(page).click()]);
      await button(recoveryMenu(page), 'Close').click();
      await button(page, 'Open settings').click();
      await settings.waitFor();
    } finally { gate.resolve(); }
    await voiceResult(page, writtenToPanel).waitFor();
    assert.ok(await settings.isVisible());
    await capture(page, 'late-query', {proof, methods:fixture.requests.map(r => r.method)});
    await button(settings, 'Close').click();
    await success(page, writtenToPanel);
    assert.equal(await button(await openMore(page), 'View delivery').count(), 0);
    assert.deepEqual(fixture.requests.map(r => r.method), ['POST','GET']);
  }, {binding:panelBinding, recording:'late-query'});
});

test('fixed OpenDesk sends the entire draft with one action and only queries a lost receipt', async () => {
  const destination = {...openDesk, bindingId: openDesk.id};
  const binding = {...openDeskBinding(), target: destination, capabilities: {panelDraftV1: true}};
  await withReceiver(390, 844, async (page, fixture) => {
    const draft = '# 标题 🚀\n\n- **完整文稿**\n';
    const previous = 'Fixture existing text\n';
    let applied;
    let panelText = previous;
    fixture.respond = request => {
      if (request.method === 'GET') {
        assert.equal(request.route, segments + '/' + applied.deliveryId);
        assert.equal(request.body, undefined);
        return {status: 200, receipt: applied};
      }
      assert.equal(request.body.kind, 'draft');
      assert.equal(request.body.payload, draft);
      assert.equal(request.body.bindingId, destination.id);
      const rangeStart = Buffer.byteLength(panelText);
      panelText += request.body.payload;
      applied = receipt(request.body, 'APPLIED', fixture.requests.length, destination);
      applied.receiptId = require('node:crypto').randomUUID();
      Object.assign(applied.appliedAnchor, {rangeStart, rangeEnd: Buffer.byteLength(panelText)});
      return fixture.requests.length === 1 ? null : {status: 200, receipt: applied};
    };
    await editDraft(page, draft);
    await button(page, 'More actions').press('Enter');
    const menu = page.getByRole('dialog', {name: 'More actions', exact: true});
    assert.deepEqual(fixture.requests, []);
    await button(menu, 'Send to computer').press('Enter');
    await exact(page.getByTestId('voice-transcript'), unconfirmed).waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await page.getByTestId('receiver-delivery-preview').count(), 0);
    assert.equal(panelText, previous + draft);
    await page.reload();
    await openDelivery(page);
    await status(page, unconfirmed);
    assert.deepEqual(fixture.requests.map(r => r.method), ['POST']);
    await capture(page, 'draft-pending', {actions:await panel(page).getByRole('button').allTextContents()});
    await onlyOriginalQuery(page);
    await query(page).click();
    await success(page, writtenToPanel);
    assert.deepEqual(fixture.requests.map(r => r.method), ['POST', 'GET']);
    assert.equal(panelText, previous + draft);
    await expectDeliverySounds(page, ['computer']);
    await capture(page, 'draft-resolved', {previous, panelText, applied});
    await openComputers(page);
    await button(sheet(page), 'Send current draft').click();
    await success(page, writtenToPanel);
    assert.equal(panelText, previous + draft + draft);
    assert.deepEqual(fixture.requests.map(r => r.method), ['POST', 'GET', 'POST']);
    assert.notEqual(fixture.requests[0].body.deliveryId, fixture.requests[2].body.deliveryId);
    await expectDeliverySounds(page, ['computer','computer']);
    await capture(page, 'draft-second', {previous:previous + draft, panelText, applied});
  }, {binding, recording:'draft-lookup'});
});

test('configured computers can refresh in place and use manual pairing to replace the selected computer', async () => {
  await withReceiver(320, 568, async (page, fixture) => {
    await openComputers(page);
    const dialog = sheet(page);
    const status = value => configuredStatus(computer, value);
    const add = button(dialog, 'Add manually');
    const refresh = button(dialog, 'Refresh status');
    const edit = button(dialog, 'Edit computer');
    const header = dialog.getByRole('heading', {name: 'Destination for the next segment', exact: true});
    const computer = dialog.getByTestId('configured-computer');
    const icon = computer.getByTestId('configured-computer-icon');
    async function readIcon(filename, tint) {
      const source = await icon.locator('img').evaluate(async image => {
        await image.decode();
        return image.currentSrc;
      });
      const url = new URL(source);
      const path = url.searchParams.get('unstable_path') ?? url.pathname;
      assert.ok(path.replace(/[.][a-f0-9]{32}[.]png$/, '.png').endsWith('/' + filename + '.png'), source);
      assert.equal(await icon.getAttribute('aria-hidden'), 'true');
      assert.equal(await computer.getByRole('img').count(), 0);
      assert.equal(await icon.locator('feFlood').getAttribute('flood-color'), tint);
      const box = await icon.boundingBox();
      const name = await computer.getByTestId('computer-row-name').boundingBox();
      assert.ok(box.width >= 20 && box.height >= 20 && box.x + box.width <= name.x);
      return source;
    }
    const address = dialog.getByRole('textbox', {name: 'Address', exact: true});
    const code = dialog.getByLabel('Pairing code', {exact: true});
    const fieldLayout = field => field.evaluate(input => {
      const label = input.previousElementSibling.getBoundingClientRect();
      const box = input.getBoundingClientRect();
      const {borderLeftWidth} = getComputedStyle(input);
      return {gap: box.left - label.right, centerOffset: Math.abs((box.top + box.bottom - label.top - label.bottom) / 2),
        width: box.width, height: box.height, border: parseFloat(borderLeftWidth)};
    });

    await status('online').waitFor();
    await configuredLabel(computer, pairing.address + ' · ' + readyEn).waitFor();
    await expectCompactComputerRow(computer, pairing.deviceName, pairing.address);
    const onlineIcon = await readIcon('computer-check', '#16634c');
    for (const name of ['Manage computer', 'Change computer', 'Unpair']) assert.equal(await button(dialog, name).count(), 0);
    assert.equal(await button(dialog, 'Remove computer').count(), 0);
    const controls = {refresh: await hitTarget(refresh), edit: await hitTarget(edit)};
    const refreshBox = await refresh.boundingBox();
    const headerBox = await header.boundingBox();
    assert.ok(refreshBox.x >= headerBox.x + headerBox.width && refreshBox.y <= headerBox.y);
    assert.ok((await edit.boundingBox()).y >= refreshBox.y + refreshBox.height);
    await capture(page, 'computer-list-online', {onlineIcon, controls});
    const finishRefresh = Promise.withResolvers();
    fixture.checkBinding = () => finishRefresh.promise;
    try {
      await refresh.press('Enter');
      await status('checking').waitFor();
      await configuredLabel(computer, pairing.address + ' · Checking the connection…').waitFor();
      await expectCompactComputerRow(computer, pairing.deviceName, pairing.address);
      await readIcon('computer', '#285987');
    } finally {
      fixture.checkBinding = undefined;
      finishRefresh.resolve();
    }
    await exact(dialog, 'Connection status updated').waitFor();
    await focused(refresh);

    fixture.binding = {...fixture.binding, online: false, receiveReady: false, applyReady: false};
    const reads = fixture.bindingReads;
    await refresh.press('Enter');
    await status('offline').waitFor();
    await exact(dialog, 'Could not refresh the connection status. Try again.').waitFor();
    await focused(refresh);
    assert.equal(fixture.bindingReads, reads + 1);
    const offlineIcon = await readIcon('computer-x', '#54636b');
    await configuredLabel(computer, pairing.address + ' · Offline').waitFor();
    await expectCompactComputerRow(computer, pairing.deviceName, pairing.address);
    await capture(page, 'computer-list-offline', {offlineIcon});

    fixture.binding = {...fixture.binding, online: true, receiveReady: false, applyReady: false};
    await refresh.press('Enter');
    await status('blocked').waitFor();
    await configuredLabel(computer, pairing.address + ' · Paired · Online · Unavailable').waitFor();
    await expectCompactComputerRow(computer, pairing.deviceName, pairing.address);
    const blockedIcon = await readIcon('computer', '#8a5600');
    await capture(page, 'computer-list-blocked', {blockedIcon});
    fixture.binding = {...pairing, online: false, receiveReady: false, applyReady: false};
    await refresh.press('Enter');
    await status('offline').waitFor();

    await edit.press('Enter');
    await focused(address);
    assert.equal(await address.inputValue(), pairing.address);
    assert.equal(await code.count(), 0);
    await button(dialog, 'Remove computer').waitFor();
    await button(dialog, 'Cancel').click();
    await focused(edit);
    assert.equal(await address.count(), 0);
    assert.equal(await button(dialog, 'Remove computer').count(), 0);

    await add.click();
    await focused(address);
    assert.ok((await address.boundingBox()).y < (await edit.boundingBox()).y);
    const newAddress = 'new-receiver.local:8088';
    await address.fill(newAddress);
    await address.press('Enter');
    await focused(code);
    const fields = {address: await fieldLayout(address), code: await fieldLayout(code)};
    await checkFieldText(address);
    await checkFieldText(code);
    for (const layout of Object.values(fields)) {
      assert.ok(layout.gap >= 4 && layout.centerOffset <= 1 && layout.width >= 100 && layout.height >= 44 && layout.border >= 1,
        JSON.stringify(layout));
    }
    await capture(page, 'computer-replacement-fields', {fields});
    await button(dialog, 'Cancel').click();
    await focused(add);
    await exact(computer, pairing.deviceName).waitFor();
    await status('offline').waitFor();
    assert.equal(fixture.binding.targetDeviceId, pairing.targetDeviceId);
    assert.deepEqual(fixture.management, []);
    fixture.pairBinding = {...replacement, deviceName: 'Replacement Mac', targetDeviceId: '44444444-4444-4444-8444-444444444445'};
    await add.click();
    await address.fill(newAddress);
    await address.press('Enter');
    await code.fill('041234');
    await code.press('Enter');
    await exact(computer, 'Replacement Mac').waitFor();
    assert.equal(await exact(computer, pairing.deviceName).count(), 0);
    assert.equal(fixture.binding.targetDeviceId, fixture.pairBinding.targetDeviceId);
    assert.deepEqual(fixture.management.map(([action]) => action), ['inspect', 'pair']);
    assert.deepEqual(fixture.requests, []);
  }, {binding: {...openDeskBinding(), target: {...openDesk, bindingId: openDesk.id}, capabilities: {panelDraftV1: true}}});
});

for (const [width, height, doubleText] of [[1280, 800], [390, 844], [844, 390], [320, 640, true]]) {
  const longName = 'Fixture Mac · ' + 'LongComputerName'.repeat(8) + ' · 合成专用测试文稿';
  test(
    'computer settings keyboard and layout at ' + width + '×' + height + (doubleText ? ' with 200% text' : ''),
    async () => withReceiver(width, height, async (page, fixture) => {
      await openComputers(page);
      const dialog = sheet(page);
      const close = button(dialog, 'Close');
      const add = button(dialog, 'Add manually');
      const refresh = button(dialog, 'Refresh status');
      const edit = button(dialog, 'Edit computer');
      await focused(close);
      const computer = dialog.getByTestId('configured-computer');
      await configuredStatus(computer, 'online').waitFor();
      await page.keyboard.press('Shift+Tab');
      await focused(edit);
      assert.ok(await edit.evaluate(node => node.matches(':focus-visible') && getComputedStyle(node).outlineStyle !== 'none'));
      await page.keyboard.press('Shift+Tab');
      await focused(dialog.getByTestId('destination-computer'));
      await page.keyboard.press('Shift+Tab');
      await focused(dialog.getByTestId('destination-local'));
      await page.keyboard.press('Tab');
      await focused(dialog.getByTestId('destination-computer'));
      await page.keyboard.press('Tab');
      await focused(edit);
      await page.keyboard.press('Tab');
      await focused(close);
      await page.keyboard.press('Tab');
      await focused(button(dialog, 'Find computers'));
      await page.keyboard.press('Tab');
      await focused(add);
      await page.keyboard.press('Tab');
      await focused(refresh);
      await page.keyboard.press('Tab');
      await focused(dialog.getByTestId('destination-local'));
      await page.keyboard.press('Tab');
      await focused(dialog.getByTestId('destination-computer'));
      await page.keyboard.press('Tab');
      await focused(edit);
      await page.keyboard.press('Enter');
      await focused(dialog.getByRole('textbox', {name: 'Address', exact: true}));
      await button(dialog, 'Cancel').press('Enter');
      await focused(edit);

      const label = computer.getByTestId('computer-row-name');
      if (doubleText) await doubleDialogText(dialog);
      await label.scrollIntoViewIfNeeded();
      await expectCompactComputerRow(computer, longName, pairing.address, {truncated: true, largeText: doubleText});
      assert.ok((await edit.boundingBox()).height >= 44);
      assert.equal(await page.getByTestId('sheet-content').evaluate(node => node.scrollWidth - node.clientWidth), 0);
      assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), [width, height]);
      await page.keyboard.press('Escape');
      await dialog.waitFor({state: 'hidden'});
      await focused(button(page, 'More actions'));
      assert.deepEqual(fixture.requests, []);
      assert.deepEqual(fixture.management, []);
    }, {binding: {...pairing, deviceName: longName}}),
  );
}

// Opt-in companion to the XFYUN loopback fixture. Each session gets a real AudioWorklet
// and gateway, a synthetic source and an isolated, readable panel.
if (process.env.VOICE_IAT_PANEL_PORT) test('IAT live revisions stay out of local and panel drafts until release or Stop', async t => {
  const {installFixture, MODEL_ROUTE} = require('./fixtures/text-refinement-web.cjs');
  const {appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
  const dir = mkdtempSync(join(require('node:os').tmpdir(), 'iat-panel-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const targetFile = join(dir, 'panel.md'), otherFile = join(dir, 'control.md');
  writeFileSync(targetFile, '面板前文\n');
  writeFileSync(otherFile, '独立对照\n');
  const read = () => ({panelText:readFileSync(targetFile, 'utf8'), control:readFileSync(otherFile, 'utf8')});
  const initial = read();
  const port = Number(process.env.VOICE_IAT_PANEL_PORT);
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
  const endpoint = 'wss://route-04.example.test/asr';
  const destination = {...openDesk, bindingId:openDesk.id};
  const binding = {...openDeskBinding(), target:destination, capabilities:{panelDraftV1:true}};
  await withReceiver(390, 844, async (page, fixture) => {
    await page.addInitScript(installFixture, {modelRoute:MODEL_ROUTE, focusedReceiver:true,
      loopbackRoutes:{[endpoint]:'ws://127.0.0.1:' + port + '/asr'}});
    await page.reload();
    const tap = name => button(page, name).click();
    const shot = async name => {if (evidence) await page.screenshot({path:join(evidence, name + '.png')});};
    const rail = page.getByTestId('device-rail');
    const caption = page.getByTestId('voice-transcript-caption');
    const text = '请用马克当格式。';
    const ledger = [], checkpoints = [];
    let draft = '';
    fixture.respond = request => {
      const {body} = request;
      assert.equal(request.method, 'POST');
      assert.equal(body.bindingId, destination.id);
      assert.equal(body.pairingEpoch, binding.pairingEpoch);
      assert.equal(body.kind, ledger.length < 2 ? 'segment' : 'draft');
      assert.equal(body.payload, body.kind === 'segment' ? text + '\n' : draft);
      const before = read().panelText;
      appendFileSync(targetFile, body.payload);
      const {panelText, control} = read();
      assert.equal(control, initial.control);
      assert.equal(panelText, before + body.payload);
      const applied = receipt(body, 'APPLIED', fixture.requests.length, destination);
      applied.receiptId = require('node:crypto').randomUUID();
      Object.assign(applied.appliedAnchor, {rangeStart:Buffer.byteLength(before), rangeEnd:Buffer.byteLength(panelText)});
      assert.equal(createHash('sha256').update(panelText.slice(before.length)).digest('hex'), applied.appliedAnchor.rangeHash);
      ledger.push({before, after:panelText, control, kind:body.kind, id:body.deliveryId, receipt:applied});
      return {status:200, receipt:applied};
    };
    await tap('打开设置'); await tap('更改地址');
    await page.getByTestId('asr-gateway-04').click();
    await tap('应用地址');
    await page.getByRole('switch', {name:'授权此识别服务'}).click(); await tap('关闭');
    await page.reload();
    for (const panelSelected of [false, true]) {
      await tap('展开右侧设备');
      const target = panelSelected ? pairing.deviceName : '本地文稿';
      await button(rail, target).click();
      await reopenDeviceRail(page, true);
      await rail.getByRole('button', {name:target, exact:true, pressed:true}).waitFor();
      await tap('收起右侧设备');
      if (await button(page, '显示文稿').isVisible()) await tap('显示文稿');
      for (const hold of [true, false]) {
        const name = (panelSelected ? 'panel-' : 'local-') + (hold ? 'hold' : 'stop');
        const count = fixture.requests.length;
        const previousPanel = read();
        const previous = await page.getByTestId('draft-pane').innerText();
        const handle = await page.getByTestId('gesture-handle').boundingBox();
        if (hold) {await page.mouse.move(handle.x + handle.width/2, handle.y + handle.height/2); await page.mouse.down();}
        else await page.getByTestId('voice-pane').press('Enter');
        await exact(caption, '请用马克当').waitFor();
        assert.equal(await page.getByTestId('draft-pane').innerText(), previous);
        assert.equal(fixture.requests.length, count);
        assert.deepEqual(read(), previousPanel);
        await shot(name + '-live');
        const release = performance.now();
        if (hold) await page.mouse.up(); else await tap('停止');
        if (panelSelected) await success(page, writtenToPanelZh);
        draft += (draft ? ' ' : '') + text;
        await exact(page.getByTestId('draft-content'), draft).waitFor();
        assert.equal(fixture.requests.length, count + Number(panelSelected));
        assert.equal(await page.getByRole('dialog').count(), 0);
        const row = await page.evaluate(() => window.textRefinementAudit.recordings.at(-1));
        assert.deepEqual(row.replies.map(r => [r.text, r.afterStop, r.is_final]),
          [['请用马克档', false, false], ['请用马克当', false, false], [text, true, true]]);
        assert.equal(row.ends, 1);
        assert.equal(row.replies.at(-1).through_samples, row.bytes/2);
        assert.deepEqual(read(), {...previousPanel, panelText:previousPanel.panelText + (panelSelected ? text + '\n' : '')});
        checkpoints.push({name, id:row.id, draft, ...read(), writes:fixture.requests.length, samples:row.bytes/2,
          stopToReadbackMs:Math.round(performance.now() - release), stops:row.ends});
        await shot(name);
      }
    }
    await tap('更多操作'); await tap('电脑连接'); await tap('发送当前文稿');
    await success(page, writtenToPanelZh);
    assert.deepEqual(ledger.map(r => r.kind), ['segment', 'segment', 'draft']);
    assert.equal(new Set(ledger.map(r => r.id)).size, 3);
    assert.deepEqual(read(), {...initial, panelText:initial.panelText + (text + '\n').repeat(2) + draft});
    await shot('panel-full');
    await tap('更多操作'); await tap('发送到电脑');
    await success(page, writtenToPanelZh);
    assert.equal(await page.getByTestId('receiver-delivery-preview').count(), 0);
    assert.deepEqual(ledger.map(r => r.kind), ['segment', 'segment', 'draft', 'draft']);
    assert.equal(new Set(ledger.map(r => r.id)).size, 4);
    assert.deepEqual(read(), {...initial, panelText:initial.panelText + (text + '\n').repeat(2) + draft.repeat(2)});
    await expectDeliverySounds(page, ['success','success','computer','computer','computer','computer']);
    const sounds = await page.evaluate(() => window.deliverySounds);
    await shot('panel-more');
    await page.reload();
    await exact(page.getByTestId('draft-content'), draft).waitFor();
    assert.equal(fixture.requests.length, 4);
    await shot('panel-reopen');
    if (evidence) await writeFile(join(evidence, 'panel.json'), JSON.stringify({checkpoints, ledger, sounds}, null, 2) + '\n');
  }, {binding, microphone:true, locale:'zh-CN', recording:'panel'});
});

// E01/E02 and S04, followed by the actual recorder, outbox and home feedback.
// Only the audio source, speech peer and receiver are fixtures. Set VOICE_LONG_HOLD=1
// to extend the last press through 52 seconds before cancelling.
test('中文设置恢复、面板连续输入与原笔查证', async t => {
  const {mkdtempSync, writeFileSync, appendFileSync, readFileSync, rmSync} = require('node:fs');
  const folder = mkdtempSync(join(require('node:os').tmpdir(), 'voice-settings-'));
  t.after(() => rmSync(folder, {recursive:true, force:true}));
  const file = join(folder, 'panel.md'), control = join(folder, 'control.md');
  writeFileSync(file, '面板原文\n');
  writeFileSync(control, '独立对照\n');
  const read = () => ({target:readFileSync(file, 'utf8'), control:readFileSync(control, 'utf8')});
  const baseline = read(), firstDraft = '原稿保留。';
  const target = {...openDesk, bindingId:openDesk.id};
  const binding = {...openDeskBinding(), deviceName:'测试电脑', target, capabilities:{panelDraftV1:true}};
  const endpoint = 'wss://asr.example.test/live';
  const audit = {tabs:[], exits:[], images:{}, streams:[], writes:[], lookups:[], baseline};
  const hash = data => createHash('sha256').update(data).digest('hex');
  const finals = ['第一段，周六出发。', '第二段，改到周日。'];
  const written = writtenToPanelZh;
  const long = process.env.VOICE_LONG_HOLD === '1';
  const words = ['今天我们先核对行程，','早上八点从家里出发，','带上两把雨伞和水杯，',
    '经过河边的书店，','沿着小路一直走到桥头，','然后左转，最后在北站见'];
  const samples = long ? [0.4, 10, 20, 30, 40, 52] : [0.4];
  const sendFrame = (peer, row, text, final) => peer.send(JSON.stringify({mode:'online', wav_name:row.id,
    text_mode:'snapshot', text, is_final:final, through_samples:row.samples}));
  const prepare = async context => {
    context.on('response', async response => {
      if (/[/](?:index[.]ts[.]bundle|index-[a-f0-9]{32}[.]js)$/.test(new URL(response.url()).pathname)) audit.bundle = hash(await response.body());
    });
    await context.routeWebSocket(endpoint, peer => {
      const index = audit.streams.length;
      const row = {samples:0, stops:0, partials:[]};
      audit.streams.push(row);
      peer.onMessage(data => {
        if (typeof data === 'string') {
          const msg = JSON.parse(data);
          if (msg.is_speaking) { row.id = msg.wav_name; return; }
          row.stops++;
          if (index < 2) sendFrame(peer, row, finals[index], true);
          return;
        }
        row.samples += data.byteLength / 2;
        const n = row.partials.length;
        if (n >= (index < 2 ? 1 : samples.length) || row.samples < 16000 * samples[n]) return;
        const text = index < 2 ? finals[index].slice(0, 5) : words.slice(0, n + 1).join('');
        row.partials.push({text, samples:row.samples});
        sendFrame(peer, row, text, false);
      });
    });
  };
  await withReceiver(390, 844, async (page, fixture) => {
    const settings = page.getByRole('dialog', {name:'设置', exact:true});
    const devices = page.getByRole('dialog', {name:'电脑连接', exact:true});
    const nav = page.getByTestId('settings-navigation');
    const auth = settings.getByRole('switch', {name:'授权此识别服务'});
    const caption = page.getByTestId('voice-transcript-caption');
    const draft = page.getByTestId('draft-content');
    const tabs = ['语音服务', '电脑连接', '偏好设置', '文字整理'];
    const markers = ['asr-address-state', 'input-destination', 'speech-language-options', 'refinement-panel'];
    const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const shot = async name => {
      if (!evidence) return;
      await frames();
      audit.images[name] = hash(await page.screenshot({path:join(evidence, name + '.png')}));
    };
    const open = async entry => {
      if (entry === '设置' || entry === '电脑连接') await button(page, '更多操作').click();
      await button(page, entry).press('Enter');
      await focused(button(entry === '电脑连接' ? devices : settings, '关闭'));
      if (entry !== '电脑连接') {
        assert.deepEqual(await nav.getByRole('button').allTextContents(), tabs);
        await nav.getByRole('button', {name:tabs[0], pressed:true}).waitFor();
      }
    };
    const exit = async (via, expected) => {
      if (via === '关闭') await button(page, via).click();
      else if (via === '右侧') await page.mouse.click(383, 838);
      else if (via === '上方') await page.mouse.click(195, 12);
      else await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({state:'hidden'});
      await focused(button(page, expected));
      audit.exits.push({via, focus:expected});
    };
    const tab = async index => {
      await button(nav, tabs[index]).click();
      await settings.getByTestId(markers[index]).waitFor();
      await frames();
      assert.deepEqual(await nav.locator('[aria-pressed=true]').allTextContents(), [tabs[index]]);
      const visible = await Promise.all(markers.map(id => settings.getByTestId(id).count()));
      assert.deepEqual(visible, markers.map((_, i) => Number(i === index)));
      const scroll = await settings.getByTestId('sheet-content').evaluate(el => {
        const top = el.scrollTop, max = el.scrollHeight - el.clientHeight;
        const nav = document.querySelector('[data-testid="settings-navigation"]');
        const tabTop = nav.getBoundingClientRect().top;
        el.scrollTop = el.scrollHeight;
        return {top, max, end:el.scrollTop, tabTop, tabAfter:nav.getBoundingClientRect().top,
          overflow:el.scrollWidth - el.clientWidth};
      });
      audit.tabs.push({name:tabs[index], ...scroll});
      assert.equal(scroll.top, 0);
      assert.equal(scroll.end, scroll.max);
      assert.equal(scroll.tabTop, scroll.tabAfter);
      assert.equal(scroll.overflow, 0);
      if (index === 1) assert.equal(await settings.getByTestId('open-receiver-delivery').count(), 0);
    };
    const bounds = async (outer, last) => {
      const result = await last.evaluate((last, outer) => {
        const frame = last.closest('[data-testid="' + outer + '"]');
        const surface = frame.querySelector('[data-testid="settings-drawer-surface"]') || frame;
        const {top, bottom, width} = frame.getBoundingClientRect();
        const white = surface.getBoundingClientRect().bottom, item = last.getBoundingClientRect().bottom;
        return {top,bottom,width,white,item,tail:white-item,space:bottom-white,
          leftInside:frame.contains(document.elementFromPoint(6, innerHeight-5))};
      }, outer);
      assert.equal(result.bottom, 844);
      assert.ok(result.leftInside && Math.abs(result.tail-12) <= 2, JSON.stringify(result));
      return result;
    };
    await button(page, '编辑文稿').click();
    await draft.fill(firstDraft);
    await button(page, '保存文稿').click();
    await page.evaluate(address => {
      // Redact only the two fixture addresses, including in the original-speed video.
      const css = document.createElement('style');
      css.textContent = '[data-testid="active-asr-address"],textarea[aria-label="识别服务地址"],.hidden-endpoint {color:transparent!important;background:#546b64!important}';
      document.head.append(css);
      const mic = navigator.mediaDevices.getUserMedia;
      window.probe = {mic:0, dialogs:[], captions:[]};
      navigator.mediaDevices.getUserMedia = (...args) => {window.probe.mic++; return mic(...args);};
      new MutationObserver(() => {
        for (const node of document.querySelectorAll('[data-testid="configured-computer"] *')) {
          if (!node.children.length && node.textContent === address) node.classList.add('hidden-endpoint');
        }
        const caption = document.querySelector('[data-testid="voice-transcript-caption"]')?.textContent;
        if (caption && caption !== window.probe.captions.at(-1)) window.probe.captions.push(caption);
        if (window.observeDelivery && document.querySelector('[role="dialog"],[data-testid="sheet-backdrop"],[data-testid="receiver-delivery-preview"]')) window.probe.dialogs.push(caption);
      }).observe(document, {subtree:true, childList:true, characterData:true});
    }, binding.address);
    const models = [];
    await page.route('**/__voice_refinement/**', route => {
      if (route.request().method() !== 'GET') models.push(route.request().method());
      return route.fulfill({status:404});
    });
    await open('打开设置');
    await button(settings, '更改地址').click();
    await settings.getByRole('textbox', {name:'识别服务地址'}).fill(endpoint);
    await button(settings, '应用地址').click();
    assert.ok(!await auth.isChecked());
    await exit('关闭', '打开设置');
    await exact(caption, '识别服务未授权').waitFor();
    await shot('blocked');
    assert.equal(await page.getByTestId('voice-transcript').innerText(), '识别服务未授权');
    await open('打开语音设置');
    for (const i of [1,2,3,0]) await tab(i);
    await button(settings, '电脑连接').click();
    await exact(settings.getByTestId('input-checks'), '识别服务未授权').waitFor();
    await exit('Escape', '打开语音设置');
    await exact(caption, '识别服务未授权').waitFor();
    await open('打开语音设置');
    await auth.click();
    assert.ok(await auth.isChecked());
    await exit('关闭', '打开设置');
    assert.equal(await page.getByTestId('voice-settings').count(), 0);
    await exact(draft, firstDraft).waitFor();
    await open('设置');
    assert.ok(await auth.isChecked());
    assert.equal(await settings.getByTestId('active-asr-address').textContent(), endpoint);
    await exact(settings, '已授权').waitFor();
    audit.tabCycle = {};
    for (const key of ['Tab','Shift+Tab']) {
      let count = 0;
      do {
        await page.keyboard.press(key);
        assert.ok(await settings.evaluate(el => el.contains(document.activeElement)));
        assert.ok(++count <= 50);
      } while (!await button(settings, '关闭').evaluate(el => el === document.activeElement));
      assert.ok(count > 4);
      audit.tabCycle[key] = count;
    }
    audit.voice = await bounds('settings-drawer', button(settings, '公司服务使用说明'));
    assert.equal(audit.voice.top, 0);
    assert.ok(audit.voice.space > 0);
    await shot('voice');
    await page.mouse.click(6,839);
    assert.ok(await settings.isVisible());
    await exit('右侧', '更多操作');
    await open('打开设置');
    await button(settings, '更改地址').click();
    await settings.getByRole('textbox', {name:'识别服务地址'}).fill('https://other.example.test/recognize');
    await exact(settings, 'HTTPS /recognize · 无法用于实时听写').waitFor();
    await tab(1);
    assert.match(await settings.getByTestId('input-checks').innerText(), /WSS · 实时转写/);
    await settings.getByTestId('input-checks').getByText('识别方式').click();
    assert.equal(await settings.getByTestId('active-asr-address').textContent(), endpoint);
    assert.ok(await auth.isChecked());
    await tab(1);
    assert.equal(await settings.getByTestId('destination-local').getAttribute('aria-checked'), 'true');
    await settings.getByTestId('destination-computer').click();
    await exit('关闭', '打开设置');
    await button(page, '显示文稿').waitFor();
    await open('打开设置');
    for (const i of [3,2,1,0]) {
      await tab(i);
      if (i === 3) {
        await shot('text-end');
        await settings.getByTestId('sheet-content').evaluate(el => el.scrollTop = 0);
        await exact(settings, '已保存方案为「原样输入」。').waitFor();
        await exact(settings, '未配置 · 仍可使用样例').waitFor();
        await shot('text');
        await settings.getByRole('textbox', {name:'待修复文字'}).fill('仅用于本地试运行。');
        await button(settings, '本地试运行').click();
        await settings.getByTestId('refinement-result').waitFor();
        assert.match(await settings.getByTestId('refinement-result').innerText(), /模型请求尝试.{1,4}0/);
        await button(settings, '电脑直写时自动修复').click();
        await exact(settings, '自动修复未授权').waitFor();
        assert.equal(await settings.getByTestId('refinement-automatic-switch').getAttribute('aria-checked'), 'false');
      } else if (i === 2) {
        audit.preferences = {sound:await settings.getByRole('switch', {name:'识别提示音',exact:true}).isChecked(),
          haptic:await settings.getByRole('switch', {name:'震动反馈',exact:true}).isChecked()};
        assert.deepEqual(audit.preferences, {sound:true, haptic:true});
        await settings.getByTestId('sheet-content').evaluate(el => el.scrollTop = 0);
        await shot('preferences');
      } else if (i === 1) {
        const destination = settings.getByTestId('destination-computer');
        assert.equal(await destination.getAttribute('aria-checked'), 'true');
        await settings.getByRole('radio', {name:/^测试电脑.*松手或点「停止」后，终稿自动发送到这台电脑。$/, checked:true}).waitFor();
        assert.doesNotMatch(await destination.getAttribute('aria-label'), /核对|面板|光标|电脑文稿|写入位置/);
        audit.checks = await settings.getByTestId('input-checks').innerText();
        audit.panel = await bounds('settings-drawer', settings.getByTestId('input-checks').getByRole('button').last());
        await shot('panel');
        assert.match(audit.checks, /实时转写/);
        assert.match(audit.checks, /麦克风权限\s*已授权/);
        assert.match(audit.checks, /提示音已开启/);
      } else assert.ok(await auth.isChecked());
    }
    await exit('Escape', '打开设置');
    await button(page, '显示文稿').click();
    await open('电脑连接');
    const sendDraft = devices.getByTestId('open-receiver-delivery');
    await sendDraft.waitFor();
    assert.equal(await sendDraft.getAttribute('role'), 'button');
    assert.ok(await sendDraft.isEnabled());
    await frames();
    audit.sheet = await bounds('floating-sheet', sendDraft);
    assert.ok(audit.sheet.top > 0 && Math.abs(audit.sheet.tail-12) <= 1);
    await shot('sheet');
    await exit('上方', '更多操作');
    await exact(draft, firstDraft).waitFor();
    assert.deepEqual(fixture.management, []);
    assert.deepEqual(fixture.requests, []);
    audit.before = {draft:await draft.innerText(), mic:await page.evaluate(() => window.probe.mic), writes:fixture.requests.length,
      modelRequests:models.length, pairingChanges:fixture.management.length, ...read()};
    assert.equal(audit.before.mic, 0);
    assert.deepEqual(read(), baseline);
    page.on('console', message => {
      if (!message.text().startsWith('[voice-asr] ')) return;
      const event = JSON.parse(message.text().slice('[voice-asr] '.length));
      const row = audit.streams.find(s => s.id === event.attempt);
      if (row) row.segment = event.id;
    });
    let currentDraft = firstDraft, proofAvailable = false;
    const entries = ['松手','点停止','电脑连接 → 发送当前文稿','更多操作 → 发送到电脑'];
    fixture.respond = request => {
      const at = Date.now();
      for (const key of ['senderId','targetDeviceId','pairingEpoch']) assert.equal(request[key], binding[key]);
      assert.equal(request.expectedPin, binding.pin);
      assert.ok(request.attemptId);
      if (request.method === 'GET') {
        const previous = audit.writes[2];
        assert.equal(request.route, segments + '/' + previous.deliveryId);
        assert.equal(request.body, undefined);
        audit.lookups.push({at, method:request.method, attemptId:request.attemptId, deliveryId:previous.deliveryId,
          proofAvailable, receipt:proofAvailable ? previous.receipt : null, ...read()});
        return proofAvailable ? {status:200, receipt:previous.receipt} : null;
      }
      const {body} = request, index = audit.writes.length;
      assert.ok(index < entries.length, 'Unexpected extra send');
      assert.equal(request.method, 'POST');
      assert.equal(request.route, segments);
      for (const key of ['senderId','targetDeviceId','pairingEpoch']) assert.equal(body[key], binding[key]);
      assert.ok(body.deliveryId && body.segmentId);
      assert.equal(body.payloadHash, hash(body.payload));
      assert.equal(body.bindingId, target.id);
      assert.equal(body.pairingEpoch, binding.pairingEpoch);
      assert.equal(body.kind, index < 2 ? 'segment' : 'draft');
      assert.equal(body.payload, index < 2 ? finals[index] + '\n' : currentDraft);
      const before = read();
      assert.deepEqual(before, {target:baseline.target + audit.writes.map(row => row.payload).join(''), control:baseline.control});
      appendFileSync(file, body.payload);
      const after = read();
      assert.deepEqual(after, {target:before.target + body.payload, control:baseline.control});
      const applied = receipt(body, 'APPLIED', index+1, target);
      applied.receiptId = require('node:crypto').randomUUID();
      Object.assign(applied.appliedAnchor, {rangeStart:Buffer.byteLength(before.target), rangeEnd:Buffer.byteLength(after.target)});
      assert.equal(hash(after.target.slice(before.target.length)), applied.appliedAnchor.rangeHash);
      audit.writes.push({entry:entries[index], at, method:request.method, attemptId:request.attemptId, before:before.target,
        ...after, kind:body.kind, payload:body.payload, deliveryId:body.deliveryId, receipt:applied, responseLost:index === 2});
      return index === 2 ? null : {status:200, receipt:applied};
    };
    const handle = await page.getByTestId('gesture-handle').boundingBox();
    const x = handle.x + handle.width/2, y = handle.y + handle.height/2;
    const hold = async () => {await page.mouse.move(x,y); await page.mouse.down();};
    const startWatch = () => page.evaluate(() => window.observeDelivery = true);
    const endWatch = () => page.evaluate(() => window.observeDelivery = false);
    await startWatch();
    for (const [index, final] of finals.entries()) {
      const before = read();
      const mark = await beginDelivery(page);
      await page.evaluate(traceRecordingIds);
      if (!index) await hold(); else await page.getByTestId('voice-pane').press('Enter');
      await exact(caption, final.slice(0, 5)).waitFor();
      // identify() reserves segment then attempt. Production omits the [voice-asr] console event.
      const ids = await page.evaluate(() => window.finishSegmentTrace());
      const stream = audit.streams[index];
      assert.equal(ids.length, 2);
      assert.notEqual(ids[0], ids[1]);
      assert.equal(ids[1], stream.id);
      if (stream.segment !== undefined) assert.equal(ids[0], stream.segment);
      stream.segment = ids[0];
      assert.equal(await draft.innerText(), currentDraft);
      assert.equal(fixture.requests.length, index);
      assert.deepEqual(read(), before);
      if (!index) await page.mouse.up(); else await button(page, '停止').click();
      await success(page, written);
      currentDraft += ' ' + final;
      await exact(draft, currentDraft).waitFor();
      await shot(index ? 'stop' : 'hold');
      assert.equal(await page.getByTestId('voice-transcript').innerText(), final);
      await expectDeliverySounds(page, Array(index+1).fill('computer'));
      const feedback = audit.writes[index].feedback = await checkDelivery(page, mark, 'computer', {recorded:true});
      assert.ok(feedback.audio[0].request >= audit.writes[index].at);
      assert.equal(audit.streams[index].stops, 1);
      assert.equal(audit.writes.length, index+1);
      assert.equal(audit.writes[index].receipt.segmentId, audit.streams[index].segment);
    }
    const beforeCancel = read();
    const started = Date.now();
    await hold();
    audit.visible = [];
    for (const [n] of samples.entries()) {
      await exact(caption, words.slice(0,n+1).join('')).waitFor({timeout:16000});
      await frames();
      const last = await caption.evaluate(el => {
        const text = el.firstChild;
        const range = document.createRange();
        range.setStart(text, text.length-3);
        range.setEnd(text, text.length);
        const line = range.getBoundingClientRect(), viewport = el.parentElement.parentElement.getBoundingClientRect();
        return {tail:text.textContent.slice(-3), bottom:line.bottom, top:line.top, within:line.top >= viewport.top-1 && line.bottom <= viewport.bottom+1};
      });
      audit.visible.push({ms:Date.now()-started, ...last});
      assert.ok(last.within, JSON.stringify(last));
      assert.equal(await draft.innerText(), currentDraft);
      assert.deepEqual(read(), beforeCancel);
    }
    if (long) await shot('live');
    await page.mouse.move(x,y-120);
    await page.getByTestId('gesture-candidate').getByLabel(/取消本段.*松手取消/).waitFor();
    await page.mouse.up();
    await exact(caption, '已取消本段').waitFor();
    if (long) await shot('cancel');
    assert.deepEqual(read(), beforeCancel);
    assert.equal(await draft.innerText(), currentDraft);
    assert.equal(fixture.requests.length, 2);
    audit.cancel = {ms:Date.now()-started, draft:await draft.innerText(), writes:audit.writes.length, ...read()};
    await endWatch();
    currentDraft = '# 行程 🚀\n\n- **更新** ' + currentDraft + '\n';
    await button(page, '编辑文稿').click();
    await draft.fill(currentDraft);
    await button(page, '保存文稿').click();
    await open('电脑连接');
    const sheetMark = await beginDelivery(page);
    await button(devices, '发送当前文稿').click();
    await exact(caption, '电脑结果待查，已保留原投递。').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await page.getByTestId('sheet-backdrop').count(), 0);
    await shot('pending');
    await expectDeliverySounds(page, ['computer','computer','pending']);
    assert.deepEqual(fixture.requests.map(r => r.method), ['POST','POST','POST']);
    audit.writes[2].feedback = await checkDelivery(page, sheetMark, 'pending');
    assert.ok(audit.writes[2].feedback.audio[0].request >= audit.writes[2].at);
    await focused(button(page, '更多操作'));
    await open('电脑连接');
    assert.equal(await devices.getByTestId('open-receiver-delivery').count(), 0);
    assert.equal(await button(devices, '发送当前文稿').count(), 0);
    assert.equal(await button(devices, '查看投递').count(), 0);
    await shot('pending-sheet');
    await exit('Escape','更多操作');
    await button(page, '更多操作').click();
    assert.equal(await button(page, '查看投递').count(), 1);
    assert.ok(await button(page, '发送到电脑').isDisabled());
    await button(page, '查看投递').click();
    await button(panel(page), '查询原投递').waitFor();
    assert.deepEqual(await panel(page).getByRole('button').allTextContents(), ['查询原投递']);
    await shot('query');
    const queryMark = await beginDelivery(page);
    proofAvailable = true;
    await button(panel(page), '查询原投递').click();
    await success(page, written);
    await shot('proved');
    await focused(button(page, '更多操作'));
    await expectDeliverySounds(page, ['computer','computer','pending','computer']);
    assert.equal(audit.lookups.length, 1);
    assert.equal(audit.lookups[0].proofAvailable, true);
    audit.lookups[0].feedback = await checkDelivery(page, queryMark, 'computer');
    assert.ok(audit.lookups[0].feedback.audio[0].request >= audit.lookups[0].at);
    assert.equal(audit.writes.length, 3);
    assert.deepEqual(read(), {target:beforeCancel.target + currentDraft, control:baseline.control});
    await button(page, '更多操作').click();
    await page.getByRole('button', {name:'发送到电脑', exact:true, disabled:false}).waitFor();
    assert.equal(await button(page, '查看投递').count(), 0);
    const menuMark = await beginDelivery(page);
    await button(page, '发送到电脑').click();
    await success(page, written);
    await shot('menu-sent');
    await expectDeliverySounds(page, ['computer','computer','pending','computer','computer']);
    assert.deepEqual(fixture.requests.map(r => r.method), ['POST','POST','POST','GET','POST']);
    audit.writes[3].feedback = await checkDelivery(page, menuMark, 'computer');
    assert.ok(audit.writes[3].feedback.audio[0].request >= audit.writes[3].at);
    assert.equal(new Set(fixture.requests.map(r => r.attemptId)).size, 5);
    assert.equal(new Set(audit.writes.map(w => w.deliveryId)).size, 4);
    assert.equal(new Set(audit.writes.map(w => w.receipt.receiptId)).size, 4);
    const expectedDocuments = {target:beforeCancel.target + currentDraft.repeat(2), control:baseline.control};
    assert.deepEqual(read(), expectedDocuments);
    // Revoking recognition after a proved draft must replace the previous status immediately.
    await open('打开设置');
    await auth.click();
    assert.ok(!await auth.isChecked());
    await exit('关闭', '打开设置');
    const transcript = page.getByTestId('voice-transcript');
    assert.equal(await transcript.innerText(), '识别服务未授权');
    await startWatch();
    await hold();
    try {
      await exact(caption, '未开始录音 · 识别服务未授权').waitFor();
      assert.equal(await transcript.innerText(), '未开始录音 · 识别服务未授权');
      assert.equal(await voiceResult(page, written).count(), 0);
      await shot('blocked-after-success');
    } finally { await page.mouse.up(); }
    await endWatch();
    await expectDeliverySounds(page, ['computer','computer','pending','computer','computer','failure']);
    assert.equal(fixture.requests.length, 5);
    assert.deepEqual(read(), expectedDocuments);
    await button(page, '编辑文稿').click();
    assert.equal(await draft.inputValue(), currentDraft);
    await button(page, '保存文稿').click();
    audit.after = await page.evaluate(() => ({...window.probe, sounds:window.deliverySounds}));
    assert.deepEqual(audit.after.dialogs, []);
    assert.ok(!audit.after.captions.some(s => s.includes(written.announcement)));
    assert.equal(audit.after.mic, 3);
    assert.equal(audit.streams.length, 3);
    assert.deepEqual(fixture.management, []);
    assert.deepEqual(models, []);
    if (evidence) await writeFile(join(evidence, 'settings.json'), JSON.stringify(audit, null, 2) + '\n');
  }, {binding, microphone:true, locale:'zh-CN', recording:'settings', prepare});
});

test('中文菜单已移到设置或电脑连接的焦点不能被首项夺回', async () => {
  const binding = {...openDeskBinding(), target:{...openDesk, bindingId:openDesk.id}, capabilities:{panelDraftV1:true}};
  await withReceiver(390, 844, async (page, fixture) => {
    await button(page,'编辑文稿').click();
    await page.getByTestId('draft-content').fill('隔离测试，保留原稿。');
    await button(page,'保存文稿').click();
    const checks = [];
    for (const wanted of ['设置','电脑连接','设置','电脑连接']) {
      // Do not wait for the menu's scheduled initial focus before activating a row.
      await page.evaluate(() => {
        const trace = window.focusTrace = [];
        function observe(event) {
          const el = event.target;
          if (!el.closest('[aria-modal="true"]')) return;
          trace.push([event.type, el.getAttribute('aria-label') || el.textContent]);
          if (event.type === 'keydown') {
            document.removeEventListener('focus', observe, true);
            document.removeEventListener('keydown', observe, true);
          }
        }
        document.addEventListener('focus', observe, true);
        document.addEventListener('keydown', observe, true);
      });
      await button(page,'更多操作').click();
      await button(page, wanted).press('Enter');
      await page.waitForFunction(() => document.querySelector('[data-testid="overlay-panel-header"]') ||
        document.querySelector('[data-testid="voice-transcript-caption"]')?.textContent.includes('待查'));
      const result = {wanted, trace:await page.evaluate(() => window.focusTrace),
        posts:fixture.requests.filter(r => r.method === 'POST').length,
        actual:await page.getByRole('dialog').evaluateAll(els => els.map(el => el.getAttribute('aria-label')))};
      checks.push(result);
      if (evidence) await writeFile(join(evidence,'menu-focus.json'), JSON.stringify(checks,null,2)+'\n');
      assert.equal(result.posts, 0);
      assert.deepEqual(result.actual, [wanted]);
      assert.deepEqual(result.trace.find(e => e[0] === 'keydown'), ['keydown', wanted]);
      await button(page,'关闭').click();
      await focused(button(page,'更多操作'));
    }
    assert.deepEqual(fixture.requests, []);
    assert.equal(await page.getByTestId('draft-content').innerText(), '隔离测试，保留原稿。');
  }, {binding, locale:'zh-CN'});
});

// No external receiver or real pairing material. Capture only empty fields.
for (const [entry,width,height] of [['设置',390,844],['更多操作',320,640]]) {
  test('Cloud pairing recovery · '+entry+' distinguishes unconfirmed, failed and usable', async () => {
    await withReceiver(width,height, async (page,fixture)=>{
      await button(page,entry==='设置'?'打开设置':'更多操作').click();
      await button(page.getByRole('dialog',{name:entry,exact:true}),'电脑连接').click();
      const panel=page.getByRole('dialog',{name:entry==='设置'?'设置':'电脑连接',exact:true});
      const code=panel.getByRole('textbox',{name:'配对码',exact:true});
      const address=panel.getByRole('textbox',{name:'地址',exact:true});
      const submit=button(panel,'配对'), edit=button(panel,'编辑电脑');
      const offline={...pairing,online:false,receiveReady:false,applyReady:false,reason:'offline'};
      await edit.click();
      fixture.inspect=()=>({status:503,json:{error:'offline'}});
      await button(panel,'检查电脑身份').click();
      await exact(panel,'无法核验电脑身份。请检查地址和接收器。').waitFor();
      await capture(page,'edit-failed-'+width,{});
      assert.ok(await code.isVisible() && await code.isEditable());
      await code.click();
      await focused(code);
      assert.equal(await code.inputValue(),'');
      assert.equal(await address.inputValue(),pairing.address);
      await code.fill('000123');
      assert.ok(await submit.isEnabled());
      await button(panel,'取消').click();
      assert.deepEqual(fixture.binding,offline);
      assert.deepEqual(fixture.management.map(x=>x[0]),['inspect']);
      await edit.click();
      assert.ok(await code.isVisible() && await code.isEditable());
      await code.click();
      await focused(code);
      await capture(page,'new-code-'+width,{});
      fixture.inspect=({address})=>({json:{address,deviceId:pairing.targetDeviceId,pin:pairing.pin,deviceName:pairing.deviceName}});
      fixture.pairFailure={status:410,json:{error:'code-unavailable'}};
      await code.fill('000456');await submit.click();
      await exact(panel,'六位码已失效，请在电脑上生成新码。').waitFor();
      await focused(code);
      assert.equal(await code.inputValue(),'');
      assert.deepEqual(fixture.binding,offline);
      await capture(page,'expired-'+width,{});
      fixture.pairFailure=null;
      fixture.pairBinding={...pairing,state:'PENDING',pairingEpoch:null,online:false,receiveReady:false,applyReady:false,reason:'pairing-pending'};
      const gate=Promise.withResolvers();
      fixture.beforePair=()=>gate.promise;
      try{
        await code.fill('000789');await submit.click();
        await exact(panel,'正在配对…').waitFor();
        assert.ok(await submit.isDisabled());
      }finally{gate.resolve()}
      await exact(panel,'已保存连接信息，配对待确认。请刷新状态。').waitFor();
      await exact(panel,'已配对 0 台 · 在线 0 台').waitFor();
      await capture(page,'pending-'+width,{});
      fixture.binding=pairing;
      await button(panel,'刷新状态').click();
      await exact(panel,'已配对 · 在线 · 可用').waitFor();
      await capture(page,'ready-'+width,{});
      assert.deepEqual(fixture.requests,[]);
      assert.equal(fixture.management.filter(([action])=>action==='pair').length,2);
    },{binding:{...pairing,online:false,receiveReady:false,applyReady:false,reason:'offline'},locale:'zh-CN'});
  });
}

test('Cloud pairing · first attempt timeout permits retry, a lost confirmation never looks usable',async()=>{
  await withReceiver(375,667,async(page,fixture)=>{
    await button(page,'打开设置').click();
    const panel=page.getByRole('dialog',{name:'设置',exact:true});
    await button(panel,'电脑连接').click();
    await button(panel,'手动添加').click();
    const code=panel.getByRole('textbox',{name:'配对码',exact:true});
    const pair=button(panel,'配对');
    await panel.getByRole('textbox',{name:'地址',exact:true}).fill(pairing.address);
    fixture.pairFailure={status:504,json:{error:'timeout'}};
    await code.fill('000111');await pair.click();
    await exact(panel,'连接超时，请检查电脑后重新输入配对码。').waitFor();
    assert.equal(await code.inputValue(),'');
    assert.ok(await code.isEditable());
    assert.equal(fixture.binding,null);
    fixture.pairFailure=null;
    fixture.pairBinding={...pairing,state:'PENDING',confirmationTimedOut:true,pairingEpoch:null,online:false,
      receiveReady:false,applyReady:false,reason:'pairing-pending'};
    const gate=Promise.withResolvers();fixture.beforePair=()=>gate.promise;
    try {
      await code.fill('000222');await pair.click();
      await exact(panel,'等待电脑响应。如电脑提示确认，请在倒计时内允许。').waitFor();
      assert.equal(await pair.isDisabled(),true);
      await capture(page,'awaiting-375',{});
    } finally {gate.resolve()}
    await exact(panel,'电脑确认超时，结果待查。请刷新状态，暂勿重复配对。').waitFor();
    await exact(panel,'已配对 0 台 · 在线 0 台').waitFor();
    assert.equal(await exact(panel,'已配对 · 在线 · 可用').count(),0);
    await capture(page,'unconfirmed-375',{});
    assert.equal(fixture.management.filter(([a])=>a==='pair').length,2);
    assert.deepEqual(fixture.requests,[]);
  },{binding:null,locale:'zh-CN'});
});

// RP04b. Exercise Edit immediately after opening the existing row. A prior
// check failure, an Offline fixture or Add manually would miss the QA .6 bug.
for (const [entry,width,height] of [['设置',390,844],['更多操作',320,640]]) {
  for (const state of ['blocked','online']) {
    test('Cloud edit code · '+entry+' · '+state+' offers scoped input before a failed check', async () => {
      const blocked=state==='blocked';
      const saved=blocked ? {...pairing,receiveReady:false,applyReady:false,target:null,
        capabilities:{panelDraftV1:true},reason:'panel-draft-unbound'} : {...pairing};
      const original=structuredClone(saved);
      const tag=state+'-'+width;
      await withReceiver(width,height,async(page,fixture)=>{
        await button(page,entry==='设置'?'打开设置':'更多操作').click();
        await button(page.getByRole('dialog',{name:entry,exact:true}),'电脑连接').click();
        const panel=page.getByRole('dialog',{name:entry==='设置'?'设置':'电脑连接',exact:true});
        const edit=button(panel,'编辑电脑'), use=button(panel,'用新码配对'), check=button(panel,'检查电脑身份');
        const code=panel.getByRole('textbox',{name:'配对码',exact:true});
        const address=panel.getByRole('textbox',{name:'地址',exact:true});
        const pair=button(panel,'配对');
        const outcome=blocked?'已配对 · 在线 · 暂无法使用':'已配对 · 在线 · 可用';
        await exact(panel,'已配对 1 台 · 在线 1 台').waitFor();
        if(blocked) await exact(panel,outcome).waitFor();
        await edit.click();
        await focused(address);
        assert.equal(await address.inputValue(),saved.address);
        assert.equal(await use.count(),0,'no reveal step');
        assert.equal(await code.count(),1,'code field on the first edit render');
        assert.ok(await code.isVisible() && await code.isEditable());
        assert.equal(await code.inputValue(),'');
        assert.equal(await code.getAttribute('placeholder'),'选填，六位新码');
        assert.ok(await check.isEnabled());
        const box=await code.boundingBox(), addressBox=await address.boundingBox();
        assert.ok(box && addressBox && box.y>=addressBox.y+addressBox.height-1);
        assert.ok(box.x>=0 && box.x+box.width<=width && box.y+box.height<=height);
        assert.deepEqual(fixture.management,[]);
        await capture(page,'edit-'+tag,{state,box});
        // On a valid binding, Check verifies the original identity and closes
        // Edit without requiring any code or firing a new pairing request.
        fixture.inspect=({address,deviceId})=>{
          assert.equal(deviceId,saved.targetDeviceId);
          return {json:{address,deviceId,pin:saved.pin,deviceName:saved.deviceName,binding:saved}};
        };
        await check.click();
        await focused(edit);
        await exact(panel,outcome).waitFor();
        assert.equal(await code.count(),0);
        assert.deepEqual(fixture.management.map(([k])=>k),['inspect']);
        await capture(page,'checked-'+tag,{state});
        await edit.click();
        await focused(address);
        await address.press('Enter');
        await focused(code);
        assert.deepEqual(fixture.management.map(([k])=>k),['inspect']);
        assert.equal(await code.inputValue(),'');
        assert.equal(await code.isEditable(),true);
        assert.ok(await check.isEnabled());
        await capture(page,'empty-'+tag,{state});
        await code.pressSequentially('00123');
        assert.equal((await code.inputValue()).length,5);
        assert.ok(await pair.isDisabled());
        await code.fill('001234');
        assert.ok(await pair.isEnabled());
        await address.fill('receiver.local:8089');
        assert.equal(await code.inputValue(),'');
        await button(panel,'取消').click();
        await focused(edit);
        assert.deepEqual(fixture.binding,original);
        assert.deepEqual(fixture.management.map(([k])=>k),['inspect']);
        await edit.click();
        await code.click();
        await focused(code);
        assert.equal(await address.inputValue(),saved.address);
        assert.equal(await code.inputValue(),'');
        await code.fill('000234');
        await pair.click();
        await focused(edit);
        await exact(panel,outcome).waitFor();
        await exact(panel,'已沿用原配对，未使用新码。').waitFor();
        assert.deepEqual(fixture.management.map(([k])=>k),['inspect','inspect']);
        assert.ok(fixture.management.every(([,body])=>!('code' in body)));
        assert.deepEqual(fixture.binding,original);
        assert.deepEqual(fixture.requests,[]);
        assert.equal(await page.getByTestId('configured-computer').count(),1);
        await capture(page,'reuse-'+tag,{state,actions:fixture.management.map(([k])=>k)});
      },{binding:saved,locale:'zh-CN'});
    });
  }
}

test('Cloud edit code · blocked row refuses wrong identity and permits a new attempt after an expired code', async()=>{
  const saved={...pairing,online:true,receiveReady:false,applyReady:false,reason:'receiver-paused',target:null};
  await withReceiver(375,667,async(page,fixture)=>{
    await button(page,'更多操作').click();
    await button(page.getByRole('dialog',{name:'更多操作'}),'电脑连接').click();
    const panel=page.getByRole('dialog',{name:'电脑连接',exact:true});
    await exact(panel,'已配对 · 在线 · 暂无法使用').waitFor();
    await panel.getByTestId('destination-local').click();
    const local=panel.getByRole('radio',{name:/^本地文稿/,checked:true});
    await local.waitFor();
    await button(panel,'编辑电脑').click();
    const code=panel.getByRole('textbox',{name:'配对码',exact:true});
    const submit=button(panel,'配对');
    fixture.inspect=({address})=>({json:{address,pin:'c'.repeat(64),deviceId:other.id,deviceName:saved.deviceName}});
    await code.fill('000211');await submit.click();
    await exact(panel,'无法核验电脑身份。请检查地址和接收器。').waitFor();
    await focused(code);
    assert.equal(await code.inputValue(),'');
    assert.deepEqual(fixture.management.map(([k])=>k),['inspect']);
    assert.deepEqual(fixture.binding,saved);
    await capture(page,'identity-375',{});
    // The controlled bridge now reports the original device with no reusable grant.
    fixture.inspect=({address,deviceId})=>({json:{address,pin:saved.pin,deviceId,deviceName:saved.deviceName}});
    fixture.pairFailure={status:410,json:{error:'code-unavailable'}};
    await code.fill('000212');await submit.click();
    await exact(panel,'六位码已失效，请在电脑上生成新码。').waitFor();
    await focused(code);
    assert.equal(await code.inputValue(),'');
    assert.ok(await code.isEditable());
    assert.deepEqual(fixture.binding,saved);
    await capture(page,'expired-edit-375',{});
    fixture.pairFailure=null;
    fixture.pairBinding=replacement;
    await code.fill('000213');await submit.click();
    await exact(panel,'已配对 · 在线 · 可用').waitFor();
    assert.equal(await exact(panel,'已沿用原配对，未使用新码。').count(),0);
    assert.equal(fixture.binding.pairingEpoch,replacement.pairingEpoch);
    assert.deepEqual(fixture.management.map(([k])=>k),['inspect','inspect','pair','inspect','pair']);
    assert.ok(fixture.management.filter(([k])=>k==='inspect').every(([,v])=>v.deviceId===saved.targetDeviceId && !('code' in v)));
    assert.deepEqual(fixture.requests,[]);
    await capture(page,'renewed-375',{});
    assert.ok(await local.isVisible(),'Pairing from Edit must not opt an explicitly local draft into automatic delivery');
    await page.reload();
    await button(page,'更多操作').click();
    await button(page.getByRole('dialog',{name:'更多操作',exact:true}),'电脑连接').click();
    await local.waitFor();
    assert.deepEqual(fixture.requests,[]);
  },{binding:saved,locale:'zh-CN'});
});
