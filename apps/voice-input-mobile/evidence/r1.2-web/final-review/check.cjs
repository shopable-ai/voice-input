const assert = require('node:assert/strict');
const { writeFile, mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const { origin, endpoint, seed, preview, runViewport, launchWithSample } = require('../settings-gate/check.cjs');
const { renderAppend } = require('../../../../../packages/voice-input-core/gesture');

const sizes = [[320, 568], [360, 640], [390, 844], [844, 390]];
const longCaption = '这是一段用于检查实时字幕换行的长文字。录音过程中正文仍然保持原样，字幕框应完整显示两行，不覆盖下方的方向标记和摇杆。松手以后展示完整的待确认终稿，只有明确采用才能写入本地文稿。'.repeat(3);

async function setup({ page, ui, ready, openSettings, microphone, seedDraft }) {
  await microphone('granted');
  await page.goto(origin);
  await ready();
  await seedDraft();
  await openSettings();
  await ui.address.fill(endpoint);
  await ui.authorize.click();
  await ui.save.click();
}

async function settingsAndRecovery(run) {
  const { page, ui, width, height, ready, draw, openSettings, microphone, gesture, subtitle, clipboard, seedDraft } = run;
  const more = ui.button('更多操作');
  const recovery = ui.button('打开语音设置');
  const dialog = page.getByRole('dialog');
  const pane = page.getByTestId('sheet-content');
  const focus = locator => page.waitForFunction(node => node === document.activeElement, locator);
  const expectFocus = async locator => focus(await locator.elementHandle());
  let backOnline = false;
  let sessions = 0;
  let reportStop;
  const stopped = new Promise(resolve => { reportStop = resolve; });
  await page.routeWebSocket(endpoint + '/', socket => {
    let name, frames = 0;
    socket.onMessage(message => {
      if (typeof message === 'string') {
        const data = JSON.parse(message);
        if (data.is_speaking) { name = data.wav_name; sessions++; }
        else reportStop(() => socket.send(JSON.stringify({ mode: 'online', wav_name: name, text: '终稿末尾', is_final: true })));
      } else if (++frames === 2) {
        if (backOnline) socket.send(JSON.stringify({ mode: 'online', wav_name: name, text: longCaption, is_final: false }));
        else socket.close({ code: 1011 });
      }
    });
  });
  await page.addInitScript(() => {
    const request = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = function (constraints) {
      if (!sessionStorage.hasDevice) return Promise.reject(new DOMException('Fixture has no input', 'NotFoundError'));
      return request.call(this, constraints);
    };
  });
  await microphone('granted');
  await page.goto(origin);
  await ready();
  await seedDraft();

  await more.press('Enter');
  await expectFocus(ui.button('清空文稿'));
  await page.keyboard.press('Tab');
  await expectFocus(ui.button('设置'));
  await page.keyboard.press('Enter');
  await expectFocus(ui.save);
  await page.keyboard.press('Tab');
  await expectFocus(ui.button('已授权'));
  await page.keyboard.press('Tab');
  await expectFocus(ui.address);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await expectFocus(more);

  await recovery.press('Enter');
  await expectFocus(ui.save);
  await ui.address.fill('http://127.0.0.1:18767');
  await ui.save.click();
  await expectFocus(ui.address);
  assert.equal(await ui.address.getAttribute('aria-invalid'), 'true');
  await page.getByRole('alert').filter({ hasText: /请填写有效/ }).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await expectFocus(recovery);
  await recovery.click();
  assert.equal(await ui.address.inputValue(), '');
  await ui.address.fill(endpoint);
  await ui.authorize.click();
  await ui.button('已授权').click();
  await page.getByRole('alert').filter({ hasText: /未检测到麦克风/ }).waitFor();
  await ui.save.click();
  await subtitle(/未检测到麦克风/);
  const practice = await gesture();
  await subtitle('手势练习 · 未录音');
  await practice.release();
  assert.equal(sessions, 0);
  await recovery.click();
  if (width === 390 || width === 844) await draw('no-device');
  await page.evaluate(() => { sessionStorage.hasDevice = '1'; });
  await ui.button('重试').click();
  await ui.button('已授权').waitFor();
  if (width === 390 || width === 844) await draw('settings-top');
  const format = page.getByTestId('format-nn');
  await format.scrollIntoViewIfNeeded();
  assert.ok(await pane.evaluate(node => node.scrollTop > 0 && node.scrollHeight > node.clientHeight));
  const closeBox = await ui.save.boundingBox();
  assert.ok(closeBox && closeBox.y >= 0 && closeBox.y + closeBox.height <= height && closeBox.height >= 44);
  assert.ok(await ui.save.evaluate(node => {
    const r = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }));
  if (width === 390 || width === 844) await draw('settings-scrolled');
  await page.getByRole('switch', { name: '远档双短震' }).click();
  await page.getByRole('radio', { name: '简体中文' }).click();
  await ui.save.click();
  await page.reload();
  await ready();
  await openSettings();
  assert.equal(await ui.address.inputValue(), endpoint);
  assert.equal(await ui.authorize.isChecked(), true);
  assert.equal(await ui.button('中文').count(), 1);
  assert.equal(await page.getByRole('radio', { name: '简体中文' }).getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('switch', { name: '远档双短震' }).isChecked(), true);
  await ui.save.click();

  const broken = await gesture();
  await subtitle(/流式识别连接已中断/);
  await broken.release();
  if (width === 390 || width === 844) await draw('disconnect');
  await clipboard(seed);
  backOnline = true;
  const retry = await gesture();
  const caption = page.getByTestId('voice-transcript').getByText(longCaption);
  await caption.waitFor();
  await retry.move(-60, 0);
  const geometry = await caption.evaluate(node => {
    const captionBox = node.getBoundingClientRect();
    const frame = node.closest('[data-testid=voice-transcript]').getBoundingClientRect();
    const line = parseFloat(getComputedStyle(node).lineHeight);
    const board = document.querySelector('[data-testid=gesture-board]').getBoundingClientRect();
    return { lines: captionBox.height / line, visible: captionBox.top >= frame.top && captionBox.bottom <= frame.bottom,
      clear: frame.bottom <= board.top, width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight };
  });
  assert.deepEqual(geometry, { lines: 2, visible: true, clear: true, width, height });
  assert.equal(await ui.draft.innerText(), preview);
  if (width === 390 || width === 844) await draw('two-lines-controlled');
  await retry.release();
  const split = page.getByTestId('draft-splitter');
  const splitterLine = page.getByTestId('draft-splitter-line');
  const divider = await splitterLine.boundingBox();
  assert.equal(await split.getAttribute('aria-disabled'), 'true');
  await page.mouse.move(divider.x + divider.width / 2, divider.y + divider.height / 2);
  await page.mouse.down();
  await page.mouse.move(divider.x + divider.width / 2, divider.y - 28);
  await page.mouse.up();
  assert.equal((await splitterLine.boundingBox()).y, divider.y);
  const reply = await Promise.race([stopped, delay(3000)]);
  assert.equal(typeof reply, 'function');
  reply();
  await ui.write.waitFor();
  await dialog.getByText(longCaption + '终稿末尾', { exact: true }).waitFor();
  if (width === 844) await draw('recovered-controlled');
  await ui.button('取消本段').click();
  await ui.button('放弃').click();
  await subtitle('未确认段已放弃');
  await clipboard(seed);
  assert.equal(sessions, 2);
  console.log(JSON.stringify({ size: width + 'x' + height, suite: 'settings-focus-scroll-device-retry-and-two-lines', sessions, geometry }));
}

async function readSqlite(page, context, width) {
  await page.close();
  const reader = await context.newPage();
  await reader.route(origin + '/evidence-readback', route => route.fulfill({ body: '', contentType: 'text/html' }));
  await reader.goto(origin + '/evidence-readback');
  const databaseName = 'voice-input-mobile-r1.sqlite';
  const files = await reader.evaluate(async name => {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle('expo-sqlite');
    const snapshots = [];
    for await (const [, handle] of directory.entries()) {
      if (handle.kind !== 'file') continue;
      // Expo's AccessHandlePoolVFS stores each logical filename in a 4 KiB header.
      const file = await handle.getFile();
      const header = new Uint8Array(await file.slice(0, 512).arrayBuffer());
      const filename = new TextDecoder().decode(header.subarray(0, header.indexOf(0))).split('/').at(-1);
      if (filename === name || filename === name + '-wal') {
        snapshots.push([filename, Array.from(new Uint8Array(await file.slice(4096).arrayBuffer()))]);
      }
    }
    return snapshots;
  }, databaseName);
  assert.ok(files.some(([name]) => name === databaseName), 'Expo SQLite OPFS file was not found');
  const folder = await mkdtemp(join(tmpdir(), 'voice-r12-sqlite-'));
  const databasePath = join(folder, databaseName);
  for (const [name, bytes] of files) await writeFile(join(folder, name), Uint8Array.from(bytes));
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const result = {
      size: width,
      integrity: Object.values(db.prepare('PRAGMA integrity_check').get())[0],
      committed: db.prepare("SELECT count(*) n FROM vi_operation WHERE status='COMMITTED'").get().n,
      snapshots: { ...db.prepare('SELECT count(*) n, count(DISTINCT raw_text) distinctTexts FROM vi_voice_snapshot').get() },
      pending: db.prepare('SELECT count(*) n FROM vi_confirmation').get().n,
      body: db.prepare("SELECT body FROM vi_document WHERE id='local-draft'").get().body,
    };
    return result;
  } finally { db.close(); }
}

async function consecutiveReal(run, input) {
  const { page, ui, width, height, ready, draw, gesture, subtitle, candidate, clipboard, sockets, socketTrace, metrics } = run;
  await setup(run);
  const split = page.getByTestId('draft-splitter');
  const dialog = page.getByRole('dialog');
  const context = page.context();
  let expected = seed;
  const finals = [];
  const ratio = await split.getAttribute('aria-valuenow');
  for (let index = 0; index < 3; index++) {
    const cancelled = await gesture();
    await subtitle(/你好/);
    await cancelled.move(0, -65);
    await candidate('取消 · 近档 · 松手取消');
    await cancelled.release();
    await subtitle('已取消本段');
    const hold = await gesture();
    await page.getByTestId('voice-transcript').locator('[aria-label^="录音中"]').waitFor();
    const releaseAt = performance.now() + 4200;
    await subtitle(/你好/);
    assert.equal(await split.getAttribute('aria-disabled'), 'true');
    await hold.move(-60, 0);
    await candidate('H2 · 近档 · 松手识别');
    await Promise.all([
      index === 0 && input === 'touch' && width === 844 ? draw('real-live') : null,
      delay(Math.max(0, releaseAt - performance.now())).then(() => hold.release()),
    ]);
    await ui.write.waitFor();
    const final = (await dialog.innerText()).match(/原始转写\n([^\n]+)/)?.[1];
    assert.match(final, /你好.*测试.*中文.*识别/);
    finals.push(final);
    if (index === 0 && input === 'touch') await draw('real-confirm');
    await ui.button('关闭').click();
    await clipboard(expected);
    await ui.button('查看并确认终稿').click();
    await ui.write.click();
    expected += renderAppend(expected, 'h2', final);
    await page.getByText('已保存到本地文稿', { exact: true }).waitFor();
    await clipboard(expected);
  }
  assert.equal(new Set(finals).size, 1, 'Same recorded Chinese sentence yields equal final text in three independent confirmations');
  const leave = await context.newPage();
  // Playwright otherwise forces every page to stay focused and visible.
  for (const tab of [page, leave]) {
    const session = await context.newCDPSession(tab);
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  }
  await page.bringToFront();
  await page.waitForFunction(() => document.hasFocus() && !document.hidden, undefined, { polling: 50 });
  await gesture();
  await page.getByTestId('voice-transcript').locator('[aria-label^="录音中"]').waitFor();
  await leave.bringToFront();
  // Timers in the hidden renderer can be suspended. Read visibility from Node.
  let hidden = false;
  for (let tries = 0; tries < 20 && !hidden; tries++) {
    hidden = await page.evaluate(() => document.hidden || !document.hasFocus());
    if (!hidden) await delay(50);
  }
  assert.ok(hidden, 'The switched-away tab became hidden or lost focus');
  await page.bringToFront();
  await leave.close();
  await subtitle('录音已中断');
  await page.waitForFunction(() => !document.querySelector('[data-testid=gesture-candidate]'));
  assert.notEqual(await split.getAttribute('aria-disabled'), 'true');
  assert.equal(await split.getAttribute('aria-valuenow'), ratio);
  assert.equal(await page.getByTestId('gesture-candidate').count(), 0);
  assert.ok(socketTrace.at(-1).closed !== null && socketTrace.at(-1).marker === null);
  if (input === 'touch') await draw('focus-recovered');
  await split.press('ArrowUp');
  assert.notEqual(await split.getAttribute('aria-valuenow'), ratio);
  await split.press('Home');
  assert.equal(await split.getAttribute('aria-valuenow'), ratio);
  await clipboard(expected);
  await page.reload();
  await ready();
  await clipboard(expected);
  assert.equal(sockets.length, 7);
  const trace = metrics.filter(([kind]) => kind === 'voice-asr').map(([, sample]) => sample);
  assert.equal(trace.length, 3);
  const sqlite = await readSqlite(page, context, width + 'x' + height);
  assert.deepEqual(sqlite, { size: width + 'x' + height, integrity: 'ok', committed: 3,
    snapshots: { n: 3, distinctTexts: 1 }, pending: 0, body: expected });
  console.log(JSON.stringify({ size: width + 'x' + height, suite: 'same-page-real', input, sockets: sockets.length, trace, socketTrace, sqlite }));
}

(async () => {
  if (process.env.VOICE_REVIEW_ONLY !== 'settings') process.env.VOICE_HEADED = '1';
  const browser = await launchWithSample();
  try {
    if (process.env.VOICE_REVIEW_ONLY !== 'real') {
      for (const size of sizes) await runViewport(browser, size, settingsAndRecovery);
    }
    if (process.env.VOICE_REVIEW_ONLY !== 'settings') {
      for (const [size, input] of [[[844, 390], 'touch'], [[844, 390], 'mouse'], [[390, 844], 'touch']]) {
        await runViewport(browser, size, run => consecutiveReal(run, input), input === 'touch');
      }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
