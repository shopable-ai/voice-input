// Supply repoRoot and the claimed spaceId before running this file in Ego.
const { default: assert } = await import('node:assert/strict');
const { mkdir, writeFile } = await import('node:fs/promises');
const task = await taskSpace(spaceId);
const tabs = await task.tabs();
const app = tabs.find(tab => tab.label && tab.url === 'http://127.0.0.1:8096/')?.page;
const prototype = tabs.find(tab => tab.label && tab.url === 'http://127.0.0.1:8128/voice-input.html')?.page;
assert.ok(app && prototype, 'Adopt both existing acceptance tabs before running');
const folder = typeof outputDir === 'string' ? outputDir : repoRoot + '/apps/voice-input-mobile/evidence/r1.2-web/final-review';
await mkdir(folder, { recursive: true });
const sel = name => '[aria-label="' + name + '"]';
const save = 'loc=role:button[name="关闭并保存"]';
const labels = ['编辑文稿', '复制全文', '全屏语音', '更多操作', '电脑连接'];
const results = [];
const focused = (page, name) => page.waitForFunction(value => {
  const node = document.activeElement;
  return (node?.getAttribute('aria-label') || node?.textContent?.trim()) === value;
}, name, { timeout: 3000 });

async function resize(page, width, height) {
  await page.cdp('Page.bringToFront');
  await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await page.waitForFunction(([wantWidth, wantHeight]) => innerWidth === wantWidth && innerHeight === wantHeight, [width, height]);
}
async function capture(page, name) {
  const { data } = await page.cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(folder + '/' + name + '.png', Buffer.from(data, 'base64'));
}
await app.cdp('Page.bringToFront');
await app.reload({ timeout: 40000 });
await app.waitForSelector(sel('编辑文稿') + ':not([aria-disabled=true])', { timeout: 18000 });
const canCaptureApp = await app.evaluate(() => document.querySelector('[data-testid=draft-pane]')?.textContent.trim() === '文稿为空');
assert.equal(await app.evaluate(() => typeof window.__voiceInputUiTest), 'undefined');
try {
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [844, 390]]) {
    const size = width + 'x' + height;
    await resize(prototype, width, height);
    await prototype.waitForSelector('#splitter');
    await capture(prototype, 'prototype-' + size);
    await resize(app, width, height);
    await app.waitForFunction(() => [...document.querySelectorAll('[data-testid=app-toolbar] img')].every(img => img.complete && img.naturalWidth));
    const measured = await app.evaluate(() => {
      const header = document.querySelector('[data-testid=app-toolbar]');
      const rect = id => document.querySelector('[data-testid=' + id + ']').getBoundingClientRect();
      const line = rect('draft-splitter-line'), hit = rect('draft-splitter'), caption = rect('voice-transcript');
      return {
        header: header.getBoundingClientRect().height,
        viewport: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
        divider: [line.height, hit.height],
        captionBelowHit: caption.top >= hit.bottom,
        voiceHeight: rect('voice-pane').height,
        draftHeight: rect('draft-pane').height,
        buttons: [...header.querySelectorAll('[aria-label]')].map(node => {
          const { x, y, width, height } = node.getBoundingClientRect();
          const hit = [[1, 1], [width - 2, 1], [1, height - 2], [width - 2, height - 2]].every(([dx, dy]) =>
            node.contains(document.elementFromPoint(x + dx, y + dy)));
          return [node.getAttribute('aria-label'), width, height, hit, !!node.querySelector('img')?.naturalWidth];
        }),
      };
    });
    assert.deepEqual(measured.buttons, labels.map(name => [name, 44, 44, true, true]));
    assert.deepEqual([measured.header, measured.viewport, measured.divider, measured.captionBelowHit], [52, [width, height], [12, 44], true]);
    await app.mouse.click(15, 26, { label: '清除截图前的焦点环' });
    if (canCaptureApp) await capture(app, 'app-' + size);

    await app.press(sel('更多操作'), 'Enter');
    await focused(app, '清空文稿');
    await app.keyboard.press('Tab');
    await focused(app, '设置');
    await app.keyboard.press('Enter');
    await focused(app, '关闭并保存');
    await app.keyboard.press('Tab');
    await focused(app, '授权');
    if (width === 844 || width === 390) {
      // Click the sticky header's sibling-free padding, then wheel the settings content.
      await app.mouse.move(Math.floor(width / 2), height - 38, { label: '指向可滚动的设置内容' });
      await app.mouse.wheel(0, 500);
      await app.waitForFunction(() => document.querySelector('[data-testid=sheet-content]').scrollTop > 0);
      const sticky = await app.evaluate(() => {
        const node = [...document.querySelectorAll('[role=dialog] [role=button]')].find(button => button.textContent.trim() === '关闭并保存');
        const r = node.getBoundingClientRect();
        return r.y >= 0 && r.bottom <= innerHeight && node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      assert.ok(sticky);
    }
    await app.keyboard.press('Escape');
    await focused(app, '更多操作');
    await app.click(sel('打开语音设置'), { label: '打开语音区恢复设置' });
    await app.waitForSelector(save);
    await app.keyboard.press('Escape');
    await focused(app, '打开语音设置');
    await app.click(sel('电脑连接'), { label: '查看当前电脑连接状态' });
    await app.waitForSelector('text=电脑自动发现、安全配对与发送尚未接入');
    await app.click(sel('关闭'), { label: '关闭电脑连接返回首页' });
    results.push({ size, ...measured, settings: 'both entry points, focus, Tab, Escape', appScreenshot: canCaptureApp });
  }
} finally {
  await prototype.cdp('Emulation.clearDeviceMetricsOverride');
  await app.cdp('Emulation.clearDeviceMetricsOverride');
  await app.cdp('Page.bringToFront');
}
await writeFile(folder + '/ego-layout.json', JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify(results));
