'use strict';

// Start npm run web, then run this file with node --test and Playwright on NODE_PATH.
// VOICE_HOME_EVIDENCE_DIR optionally saves screenshots, accessibility trees and SQLite readback.
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = new URL(process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8082').origin;
const evidenceDir = process.env.VOICE_HOME_EVIDENCE_DIR;
const literalLines = ['修复文字', '第 7 段', '录音历史原文'];
const prefix = literalLines.join('\n') + '\n';
const original = '旧语音原文 · original 😀';
const replacement = '已编辑的正文 · 日本語 🚀';
const historyControl = /(?:修复文字|文字修复|第\s*\d+\s*段|录音历史|历史转写|^语音段$)/;

async function readStorage(page, seed = false) {
  return page.evaluate(({ seed, prefix, original }) => {
    // Use the Expo dev bundle's Store with the real browser SQLite database.
    const modules = [...globalThis.__r.getModules().values()];
    const exportsOf = name => modules.find(module => module.verboseName === name).publicModule.exports;
    const { Store } = exportsOf('src/storage.ts');
    const { hash } = exportsOf('src/core.ts');
    const store = new Store();
    const id = 'legacy-committed-voice';
    try {
      if (seed) {
        store.edit(store.document(), prefix);
        const identityHash = hash(id);
        const { generation } = store.journal.reserve(store.docId, id, identityHash);
        const result = store.journal.append({
          operationId: id, documentId: store.docId, documentGeneration: generation,
          identityHash, text: original, formatIntent: 'plain', finalRevision: 1,
        });
        if (result.status !== 'committed') throw Error('Fixture append failed');
      }
      return {
        draft: store.document().body,
        snapshot: store.journal.get('SELECT * FROM vi_voice_snapshot WHERE operation_id=?', id),
        range: store.nativeReview.list(store.docId).find(row => row.id === id)?.range ?? null,
      };
    } finally {
      store.close();
    }
  }, { seed, prefix, original });
}

test('Home shows only saved draft text when legacy voice snapshots are anchored, detached or cleared', async t => {
  const browser = await chromium.launch({ channel: process.env.VOICE_BROWSER_CHANNEL });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', hasTouch: true });
  await context.route(url => url.origin !== origin || url.pathname.startsWith('/voice-input/'), route => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const dialog = name => page.getByRole('dialog', { name, exact: true });
  const draft = page.getByTestId('draft-content');

  async function checkHome(stage, lines) {
    for (const line of lines) {
      await draft.getByText(line, { exact: true }).waitFor();
      assert.equal(await page.getByText(line, { exact: true }).count(), 1, line);
    }
    assert.equal(await page.getByRole('button', { name: historyControl }).count(), 0);
    assert.equal(await page.getByTestId('trial-status').count(), 0);
    if (!lines.includes(original)) assert.equal(await page.getByText(original, { exact: false }).count(), 0);
    const tree = await page.locator('body').ariaSnapshot();
    const unexpectedText = lines.reduce((remaining, line) => remaining.replace(line, ''), tree);
    assert.doesNotMatch(unexpectedText, historyControl);
    if (evidenceDir) {
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, stage + '.png') });
      writeFileSync(join(evidenceDir, stage + '.txt'), tree);
      writeFileSync(join(evidenceDir, stage + '.json'), JSON.stringify(await readStorage(page), null, 2));
    }
  }

  await page.goto(origin);
  await draft.getByText('文稿为空', { exact: true }).waitFor();
  const seeded = await readStorage(page, true);
  assert.equal(seeded.draft, prefix + original);
  assert.equal(seeded.snapshot.raw_text, original);
  assert.deepEqual(seeded.range, { start: prefix.length, end: seeded.draft.length });

  await page.reload();
  await checkHome('01-anchored', [...literalLines, original]);
  await button('编辑文稿').tap();
  const source = page.getByRole('textbox', { name: 'Markdown 源文', exact: true });
  assert.equal(await source.inputValue(), seeded.draft);
  await source.fill(prefix + replacement);
  await button('保存文稿').tap();
  await checkHome('02-detached', [...literalLines, replacement]);
  const detached = await readStorage(page);
  assert.equal(detached.draft, prefix + replacement);
  assert.deepEqual(detached.snapshot, seeded.snapshot);
  assert.equal(detached.range, null);

  await page.reload();
  await checkHome('03-reopened', [...literalLines, replacement]);
  assert.deepEqual(await readStorage(page), detached);

  await button('更多操作').tap();
  const more = dialog('更多操作');
  await more.waitFor();
  assert.deepEqual(await more.getByRole('button').allTextContents(), ['发送到电脑', '电脑连接', '设置']);
  assert.equal(await button('发送到电脑', more).isDisabled(), true);
  assert.equal(await more.getByRole('button', { name: historyControl }).count(), 0);
  await page.waitForFunction(() => document.activeElement?.textContent === '电脑连接');
  await page.keyboard.press('Tab');
  assert.equal(await button('设置', more).evaluate(element => element === document.activeElement), true);
  await page.keyboard.press('Enter');
  const settings = dialog('设置');
  await settings.waitFor();
  await button('关闭', settings).tap();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '更多操作');

  await button('编辑文稿').tap();
  const clear = button('清空文稿');
  await clear.tap();
  await button('取消', dialog('清空文稿？')).tap();
  await page.waitForFunction(() => document.activeElement?.textContent === '清空文稿');
  assert.equal(await source.inputValue(), prefix + replacement);
  await clear.tap();
  await button('清空', dialog('清空文稿？')).tap();
  await page.reload();
  await checkHome('04-cleared', ['文稿为空']);
  assert.deepEqual(await readStorage(page), { draft: '', snapshot: null, range: null });
  assert.deepEqual(errors, []);
});
