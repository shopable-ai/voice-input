const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { after, before, test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { origin, endpoint: loopback, seed, launchWithSample, runViewport } = require('../settings-gate/check.cjs');
const { LocalDraftJournal } = require('../../../../../packages/voice-input-core/localDraftJournal');
const { renderAppend } = require('../../../../../packages/voice-input-core/gesture');

const appHost = new URL(origin).host;
const endpoint = 'wss://' + appHost + '/evidence-voice-asr';
const viewport = [390, 844];
const databaseName = 'voice-input-mobile-r1.sqlite';
const documentId = 'local-draft';
const vfsHeaderSize = 4096;
const legacy = { id: 'voice-evidence-legacy', text: '旧版保留的识别原文。', format: 'h2', revision: 7 };
const recordings = [
  { partial: '第一段实时字幕', tail: '与收尾。', format: 'h2' },
  { partial: '第二段实时字幕', tail: '与收尾。', format: 'plain' },
];
const cancelledRecording = { partial: '上滑取消的实时字幕' };
const disconnectLabels = {
  'zh-Hans': {
    option: '简体中文', more: '更多操作', settings: '设置', close: '关闭', record: '点击录音', stop: '停止',
    error: '流式识别连接已中断，请重说', saved: '已保存到本地文稿',
  },
  en: {
    option: 'English', more: 'More actions', settings: 'Settings', close: 'Close', record: 'Start recording', stop: 'Stop',
    error: 'The live transcription connection was lost. Try speaking again.', saved: 'Saved to local draft',
  },
  ja: {
    option: '日本語', more: 'その他の操作', settings: '設定', close: '閉じる', record: '録音を開始', stop: '停止',
    error: 'ストリーミング接続が切断されました。もう一度話してください。', saved: 'ローカルの下書きに保存しました',
  },
};

let browser;
before(async () => {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/, 'Serve the isolated app on 127.0.0.1');
  process.env.VOICE_FIXTURE_WAV ??= join(__dirname, '../../../../prototype-preview/archive/gamejoypad-preview/sample.wav');
  browser = await launchWithSample();
});
after(async () => { await browser?.close(); });

async function routeRecognition(page, inputs = [...recordings, cancelledRecording]) {
  const context = page.context();
  const sessions = [];
  const unexpected = [];
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await context.routeWebSocket(() => true, socket => {
    const url = new URL(socket.url());
    if (socket.url() !== endpoint) {
      // Metro serves development sockets from the app's loopback origin.
      if (url.origin === 'ws://' + appHost) socket.connectToServer();
      else {
        unexpected.push(socket.url());
        socket.close();
      }
      return;
    }
    const input = inputs[sessions.length];
    if (!input) {
      unexpected.push(socket.url());
      socket.close();
      return;
    }
    const marker = Promise.withResolvers();
    const session = {
      id: null, chunks: 0, stops: 0, marker: marker.promise,
      sendFinal: () => send(input.tail, true),
      disconnect: () => socket.close({ code: 1011, reason: 'fixture failure' }),
    };
    sessions.push(session);

    function send(text, is_final) {
      socket.send(JSON.stringify({ mode: 'online', wav_name: session.id, text, is_final }));
    }
    socket.onMessage(message => {
      if (typeof message !== 'string') {
        if (++session.chunks === 2) send(input.partial, false);
        return;
      }
      const control = JSON.parse(message);
      if (control.is_speaking === true) session.id = control.wav_name;
      if (control.is_speaking === false) {
        session.stops++;
        marker.resolve(true);
      }
    });
  });
  return { sessions, unexpected };
}

async function opfsFiles(page) {
  const files = await page.evaluate(async ({ name, headerSize }) => {
    const root = await navigator.storage.getDirectory();
    const pool = await root.getDirectoryHandle('expo-sqlite');
    const files = [];
    for await (const [poolName, handle] of pool.entries()) {
      if (handle.kind !== 'file') continue;
      const file = await handle.getFile();
      const header = new Uint8Array(await file.slice(0, headerSize).arrayBuffer());
      // AccessHandlePoolVFS prefixes the SQLite bytes with its logical path.
      const path = new TextDecoder().decode(header.subarray(0, header.indexOf(0)));
      const logicalName = path.split('/').at(-1);
      if (logicalName === name || logicalName === name + '-wal') {
        const data = new Uint8Array(await file.slice(headerSize).arrayBuffer());
        files.push({ poolName, logicalName, header: Array.from(header), data: Array.from(data) });
      }
    }
    return files;
  }, { name: databaseName, headerSize: vfsHeaderSize });
  assert.equal(files.filter(file => file.logicalName === databaseName).length, 1, 'Find the draft database in OPFS');
  return files;
}

async function withSqliteCopy(page, inspect, { seedLegacy = false } = {}) {
  const files = await opfsFiles(page);
  const directory = await mkdtemp(join(tmpdir(), 'voice-settings-check-'));
  const path = join(directory, databaseName);
  try {
    for (const { logicalName, data } of files) {
      await writeFile(join(directory, logicalName), Uint8Array.from(data));
    }
    const db = new DatabaseSync(path, { readOnly: !seedLegacy });
    let result;
    try {
      if (seedLegacy) {
        // Checkpoint the copy so only its main file needs to be installed back into OPFS.
        db.exec('PRAGMA journal_mode=DELETE');
      }
      result = inspect(db);
    } finally {
      db.close();
    }
    if (seedLegacy) {
      const databaseBytes = Array.from(await readFile(path));
      await page.evaluate(async ({ files, databaseBytes, name }) => {
        const root = await navigator.storage.getDirectory();
        const pool = await root.getDirectoryHandle('expo-sqlite');
        for (const { poolName, logicalName, header } of files) {
          const file = await pool.getFileHandle(poolName);
          const writer = await file.createWritable();
          await writer.write(Uint8Array.from(header));
          if (logicalName === name) await writer.write(Uint8Array.from(databaseBytes));
          await writer.close();
        }
      }, { files, databaseBytes, name: databaseName });
    }
    return result;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function readDraft(db) {
  const doc = db.prepare('SELECT body, revision FROM vi_document WHERE id=?').get(documentId);
  const committed = db.prepare("SELECT count(*) AS n FROM vi_operation WHERE status='COMMITTED'").get().n;
  const snapshots = db.prepare('SELECT raw_text, format_intent FROM vi_voice_snapshot ORDER BY rowid').all();
  return { doc: { ...doc }, committed, snapshots: snapshots.map(row => ({ ...row })) };
}

async function checkBeforeFinal(page, expected, preview) {
  assert.equal(await page.getByTestId('draft-pane').innerText(), preview, 'The draft preview stays unchanged');
  assert.deepEqual(await withSqliteCopy(page, readDraft), expected, 'The persisted draft and committed snapshots stay unchanged');
}

for (const size of [[320, 568], [360, 640], viewport]) {
  test(size.join('×') + ' voice menu, full-width subtitles and one-shot H2', async () => runViewport(browser, size, async run => {
    const { page, ui, ready, openSettings, microphone, gesture, subtitle, candidate, clipboard, seedDraft, draw } = run;
    const { sessions, unexpected } = await routeRecognition(page);
    const renderErrors = [];
    page.on('console', message => {
      if (message.type() === 'error' && message.text().startsWith('Unexpected text node:')) renderErrors.push(message.text());
    });
    const { button } = ui;
    const dialog = page.getByRole('dialog');
    const more = button('更多操作'), record = button('点击录音'), format = button('下一段格式');
    const transcript = page.getByTestId('voice-transcript');
    const focused = async locator => page.waitForFunction(el => el === document.activeElement, await locator.elementHandle());
    const captionPadding = () => transcript.evaluate(el => parseFloat(getComputedStyle(el).paddingRight));
    const checkFullCaption = async () => {
      assert.equal(await page.getByTestId('hands-free').count(), 0);
      for (const name of ['格式', '免长按', '下一段格式', '点击录音']) assert.equal(await button(name).count(), 0);
      assert.equal(await captionPadding(), 9);
    };
    const closeDialog = async () => {
      await dialog.getByRole('button', { name: '关闭', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
    };

    await microphone('granted');
    await page.goto(origin);
    await ready();
    await seedDraft();
    await openSettings();
    await dialog.getByRole('textbox', { name: '识别服务地址', exact: true }).fill(endpoint);
    await dialog.getByRole('button', { name: '应用地址', exact: true }).click();
    const authorize = dialog.getByRole('switch', { name: '授权此识别服务', exact: true });
    await authorize.click();
    assert.equal(await authorize.isChecked(), true);
    await closeDialog();
    await openSettings();
    await button('更改地址').click();
    await dialog.getByRole('textbox', { name: '识别服务地址', exact: true }).fill('wss://' + appHost + '/unapplied');
    assert.equal(await page.getByTestId('active-asr-address').textContent(), endpoint);
    assert.equal(await authorize.isChecked(), true);
    await closeDialog();

    await checkFullCaption();
    await draw('voice-menu-idle');
    await more.press('Enter');
    await focused(record);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await focused(more);

    await page.evaluate(() => {
      const getUserMedia = navigator.mediaDevices.getUserMedia;
      navigator.mediaDevices.getUserMedia = (...args) => new Promise(resolve => {
        navigator.mediaDevices.getUserMedia = getUserMedia;
        window.finishMicStartup = () => resolve(getUserMedia.apply(navigator.mediaDevices, args));
      });
    });
    await page.keyboard.press('Enter');
    await focused(record);
    await page.keyboard.press('Space');
    await dialog.waitFor({ state: 'hidden' });
    await subtitle('启动麦克风…');
    const cancel = button('取消本段');
    await focused(cancel);
    await page.keyboard.press('Enter');
    await subtitle('已取消本段');
    await page.evaluate(() => window.finishMicStartup());
    await focused(more);
    assert.equal(sessions.length, 0);

    await page.keyboard.press('Enter');
    await focused(record);
    await page.keyboard.press('Tab');
    await focused(format);
    await page.keyboard.press('Enter');
    const formatPanel = page.getByRole('dialog', { name: '下一段格式' });
    await focused(formatPanel.getByRole('button', { name: '关闭', exact: true }));
    const h2 = dialog.getByRole('radio', { name: 'H2', exact: true }).and(page.getByTestId('format-h2'));
    const plain = dialog.getByRole('radio', { name: '普通文字', exact: true });
    await page.keyboard.press('Tab');
    await focused(plain);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    assert.equal(await h2.getAttribute('aria-checked'), 'true');
    await focused(h2);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await focused(more);
    await checkFullCaption();

    let expected = await withSqliteCopy(page, readDraft);
    assert.equal(expected.doc.body, seed);
    assert.equal(expected.committed, 0);
    for (const [index, recording] of recordings.entries()) {
      const preview = await ui.draft.innerText();
      let endRecording;
      if (index === 0) {
        await more.click();
        assert.match(await format.innerText(), /已选择 H2/);
        await record.tap();
        endRecording = size[0] === 360 ? () => button('停止').tap() : () => page.keyboard.press('Enter');
      } else {
        await more.click();
        await format.click();
        const plain = dialog.getByRole('radio', { name: '普通文字', exact: true }).and(page.getByTestId('format-plain'));
        assert.equal(await plain.getAttribute('aria-checked'), 'true', 'The next recording starts with ordinary format');
        await closeDialog();
        const hold = await gesture();
        endRecording = hold.release;
      }
      await subtitle(recording.partial);
      if (index === 0) {
        await focused(button('停止'));
        assert.ok(await captionPadding() > 9);
        await draw('voice-menu-recording');
      } else {
        await checkFullCaption();
      }
      assert.equal(sessions.length, index + 1);
      const session = sessions[index];
      assert.ok(session.id && session.chunks >= 2, 'Chrome streamed the WAV fixture as PCM');
      await checkBeforeFinal(page, expected, preview);
      assert.equal(session.stops, 0, 'The fixture has received no end marker before user action');

      await endRecording();
      if (index === 0) await focused(cancel);
      const stopped = await Promise.race([session.marker, delay(5_000, false, { ref: false })]);
      assert.equal(stopped, true, 'Stop or release ends the audio stream');
      assert.equal(session.stops, 1);
      await checkBeforeFinal(page, expected, preview);
      session.sendFinal();

      const rawText = recording.partial + recording.tail;
      const appended = index === 0 ? '\n\n## ' + rawText + '\n' : rawText;
      expected = {
        doc: { body: expected.doc.body + appended, revision: expected.doc.revision + 1 },
        committed: expected.committed + 1,
        snapshots: [...expected.snapshots, { raw_text: rawText, format_intent: recording.format }],
      };
      await page.getByText('已保存到本地文稿', { exact: true }).waitFor();
      await subtitle(rawText);
      await checkFullCaption();
      if (index === 0) {
        await focused(more);
        await draw('voice-menu-committed');
        await more.click();
        await format.click();
        assert.equal(await plain.getAttribute('aria-checked'), 'true', 'A finished recording consumes the format');
        await h2.click();
        await closeDialog();
        await subtitle(rawText);
        await checkFullCaption();
        await more.click();
        await format.click();
        await plain.click();
        await closeDialog();
      }
      await clipboard(expected.doc.body);
      assert.equal(await ui.write.count(), 0, 'A fresh final saves without the legacy confirmation dialog');
    }
    const cancelled = await gesture();
    await subtitle(cancelledRecording.partial);
    await cancelled.move(0, -65);
    await candidate('取消 · 近档 · 松手取消');
    await cancelled.release();
    await subtitle('已取消本段');
    assert.deepEqual(await withSqliteCopy(page, readDraft), expected);
    await page.reload();
    await ready();
    await clipboard(expected.doc.body);
    assert.deepEqual(await withSqliteCopy(page, readDraft), expected);
    assert.deepEqual(sessions.map(session => session.stops), [1, 1, 0]);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(renderErrors, [], 'The finalizing and cancelled states render without invalid text nodes');
  }));
}

for (const [language, labels] of Object.entries(disconnectLabels)) {
  test(language + ' WSS disconnect is localized and only the retry appends', async () => runViewport(browser, viewport, async run => {
    const { page, ui, ready, openSettings, microphone, seedDraft, subtitle } = run;
    const failed = { partial: '断线前の partial' };
    const retry = { partial: '重试 / Retry / 再試行', tail: '。' };
    const { sessions, unexpected } = await routeRecognition(page, [failed, retry]);
    const dialog = page.getByRole('dialog');
    const start = async () => {
      await ui.button(labels.more).click();
      await dialog.getByRole('button', { name: labels.record, exact: true }).click();
    };
    const close = () => dialog.getByRole('button', { name: labels.close, exact: true }).click();

    await microphone('granted');
    await page.goto(origin);
    await ready();
    await seedDraft();
    const initial = await withSqliteCopy(page, readDraft);
    const preview = await ui.draft.innerText();
    await openSettings();
    await dialog.getByRole('textbox', { name: '识别服务地址', exact: true }).fill(endpoint);
    await dialog.getByRole('button', { name: '应用地址', exact: true }).click();
    await dialog.getByRole('switch', { name: '授权此识别服务', exact: true }).click();
    await dialog.getByRole('button', { name: '偏好设置', exact: true }).click();
    await dialog.getByRole('radiogroup', { name: '界面语言', exact: true })
      .getByRole('radio', { name: labels.option, exact: true }).click();
    await page.waitForFunction(lang => document.documentElement.lang === lang, language);
    await close();

    await start();
    await subtitle(failed.partial);
    assert.equal(sessions.length, 1);
    await sessions[0].disconnect();
    await page.getByTestId('voice-transcript').getByText(labels.error, { exact: true }).waitFor();
    await checkBeforeFinal(page, initial, preview);
    await ui.button(labels.more).click();
    await dialog.getByRole('button', { name: labels.settings, exact: true }).click();
    await dialog.getByRole('alert').and(dialog.getByText(labels.error, { exact: true })).waitFor();
    await close();

    await start();
    await subtitle(retry.partial);
    assert.equal(sessions.length, 2);
    assert.ok(sessions.every(session => session.id && session.chunks >= 2), 'Both attempts streamed the WAV fixture');
    assert.notEqual(sessions[0].id, sessions[1].id);
    await ui.button(labels.stop).and(page.getByTestId('hands-free')).click();
    const stopped = await Promise.race([sessions[1].marker, delay(5_000, false, { ref: false })]);
    assert.equal(stopped, true, 'Retry sends the end marker');
    await checkBeforeFinal(page, initial, preview);
    sessions[1].sendFinal();

    const raw = retry.partial + retry.tail;
    const expected = {
      doc: { body: seed + renderAppend(seed, 'plain', raw), revision: initial.doc.revision + 1 },
      committed: 1,
      snapshots: [{ raw_text: raw, format_intent: 'plain' }],
    };
    await page.getByText(labels.saved, { exact: true }).waitFor();
    await subtitle(raw);
    assert.deepEqual(await withSqliteCopy(page, readDraft), expected);
    await page.reload();
    await ui.button(labels.more).waitFor();
    await page.getByTestId('draft-pane').getByText(raw, { exact: false }).waitFor();
    await withSqliteCopy(page, db => {
      assert.deepEqual(readDraft(db), expected);
      const operations = db.prepare('SELECT status FROM vi_operation ORDER BY seq').all();
      assert.deepEqual(operations.map(row => row.status), ['SKIPPED', 'COMMITTED']);
    });
    assert.deepEqual(sessions.map(session => session.stops), [0, 1]);
    assert.deepEqual(unexpected, []);
  }));
}

for (const action of ['append', 'discard']) {
  const append = action === 'append';
  const title = append ? 'legacy OPFS confirmation appends the original exactly once'
    : 'legacy OPFS discard retains the existing draft after reload';
  test(title, async () => runViewport(browser, viewport, async run => {
    const { page, ui, ready, seedDraft, clipboard } = run;
    const { sessions, unexpected } = await routeRecognition(page);
    const scratchUrl = origin + '/evidence-voice-opfs';
    await page.route(scratchUrl, route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><title>Voice OPFS fixture</title>',
      headers: { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' },
    }));

    await page.goto(origin);
    await ready();
    await seedDraft();
    // Navigating away releases the Expo worker's handles before replacing the isolated copy.
    await page.goto(scratchUrl);
    const before = await withSqliteCopy(page, db => {
      const hash = value => createHash('sha256').update(value).digest('hex');
      const journal = new LocalDraftJournal(db, hash, { render: renderAppend });
      journal.reserve(documentId, legacy.id, hash(legacy.id));
      db.prepare('INSERT INTO vi_confirmation VALUES (?, ?, ?, ?)').run(legacy.id, legacy.text, legacy.format, legacy.revision);
      return readDraft(db);
    }, { seedLegacy: true });
    assert.equal(before.doc.body, seed);
    assert.equal(before.committed, 0);

    await page.goto(origin);
    const recover = ui.button('恢复语音段');
    await recover.waitFor();
    await clipboard(seed);
    await recover.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText(legacy.text, { exact: true }).waitFor();
    assert.deepEqual(await withSqliteCopy(page, readDraft), before);

    let expected = before;
    if (append) {
      await ui.write.click();
      await page.getByText('已保存到本地文稿', { exact: true }).waitFor();
      expected = {
        doc: { body: seed + '\n\n## ' + legacy.text + '\n', revision: before.doc.revision + 1 },
        committed: 1,
        snapshots: [{ raw_text: legacy.text, format_intent: legacy.format }],
      };
    } else {
      await dialog.getByRole('button', { name: '关闭', exact: true }).click();
      await ui.button('放弃').click();
      await dialog.getByRole('heading', { name: '放弃未确认段？', exact: true }).waitFor();
      await dialog.getByRole('button', { name: '放弃', exact: true }).click();
      await page.getByText('未确认段已放弃', { exact: true }).waitFor();
    }
    await clipboard(expected.doc.body);
    await page.reload();
    await ready();
    await clipboard(expected.doc.body);
    assert.equal(await recover.count(), 0);
    await withSqliteCopy(page, db => {
      assert.deepEqual(readDraft(db), expected);
      const operation = db.prepare('SELECT status FROM vi_operation WHERE id=?').get(legacy.id);
      assert.equal(operation.status, append ? 'COMMITTED' : 'SKIPPED');
      assert.equal(db.prepare('SELECT count(*) AS n FROM vi_confirmation').get().n, 0);
      assert.equal(db.prepare('SELECT count(*) AS n FROM vi_segment_refinement').get().n, 0);
    });
    assert.equal(sessions.length, 0);
    assert.deepEqual(unexpected, []);
  }));
}

if (process.env.VOICE_REAL_ASR === '1') {
  test('authorized local FunASR appends the terminal H2 after release', async () => {
    await runViewport(browser, [844, 390], async ({ page, ui, ready, openSettings, microphone, seedDraft, gesture, subtitle, candidate, clipboard, sockets, socketTrace }) => {
      await microphone('granted');
      await page.goto(origin);
      await ready();
      await seedDraft();
      await openSettings();
      await page.getByRole('textbox', { name: '识别服务地址' }).fill(loopback);
      await ui.button('应用地址').click();
      await ui.authorize.click();
      await ui.button('关闭').click();
      const hold = await gesture();
      await page.getByTestId('voice-transcript').locator('[aria-label^="录音中"]').waitFor();
      const releaseAt = performance.now() + 4200;
      await subtitle(/你好/);
      await hold.move(-60, 0);
      await candidate('H2 · 近档 · 松手完成');
      assert.equal((await withSqliteCopy(page, readDraft)).doc.body, seed);
      await delay(Math.max(0, releaseAt - performance.now()));
      await hold.release();
      await page.getByText('已保存到本地文稿', { exact: true }).waitFor();
      const saved = await withSqliteCopy(page, readDraft);
      assert.equal(saved.committed, 1);
      assert.equal(saved.snapshots.length, 1);
      const { raw_text: raw, format_intent: format } = saved.snapshots[0];
      assert.match(raw, /你好.*测试.*中文.*识别/);
      assert.equal(format, 'h2');
      assert.equal(saved.doc.body, seed + renderAppend(seed, 'h2', raw));
      assert.deepEqual(sockets, [loopback + '/']);
      assert.ok(socketTrace[0].marker !== null && socketTrace[0].final !== null);
      await page.reload();
      await ready();
      await clipboard(saved.doc.body);
    });
  });
}
