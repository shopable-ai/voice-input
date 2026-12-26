'use strict';
// Requires an existing Playwright installation. No network access is needed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;

const captures = [
  ['desktop', { width: 1280, height: 900 }],
  ['mobile', { width: 390, height: 844 }],
  ['compact', { width: 320, height: 568 }],
];
const stages = [
  '开始模拟录音', '模拟松手，录完 A 段', '续录 B 段', '录完 B 段', '暂停整场',
  '恢复并续录 C 段', '录完 C 段', '继续录 D 段', '录完 D 段', '结束练习，查看复盘',
];

async function verifyViewport(browser, label, viewport) {
  const context = await browser.newContext({ viewport, offline: true });
  await context.addInitScript(() => {
    window.micRequests = 0;
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia() { ++window.micRequests; throw new Error('Unexpected microphone request'); },
    } });
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('console', message => { if (message.type() === 'error') failures.push(message.text()); });
    page.on('request', request => { if (!request.url().startsWith('file:')) failures.push(request.url()); });
    const click = label => page.getByRole('button', { name: label, exact: true }).click();
    const panel = page.locator('#panel');
    const have = async pattern => assert.match(await panel.innerText(), pattern);
    async function checkLayout() {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow');
      assert.equal(await page.evaluate(() => window.micRequests), 0);
    }
    async function capture(name) {
      await checkLayout();
      if (process.env.WRITE_PREVIEW_SCREENSHOTS === '1') {
        await page.screenshot({ path: path.join(__dirname, label + '-' + name + '.png'), fullPage: true });
      }
    }

    await page.goto(url);
    await capture('record');
    assert.equal(await page.getByRole('button', { name: '打开已保存示例' }).count(), 0);
    for (const stage of stages) {
      if (stage === stages[0] && label === 'compact') {
        await page.getByRole('button', { name: stage, exact: true }).focus();
        await page.keyboard.press('Enter');
      } else await click(stage);
      await checkLayout();
    }
    await have(/总历时\s+126\s+秒\s+录到音频\s+113\s+秒\s+有效发声\s+87\s+秒/);
    await page.locator('[data-part="C"]').click();
    await have(/01:42 切换识别请求，音频连续且只计一次/);
    await capture('timeline');
    await page.locator('[data-part="missing"]').click();
    await have(/缺失 2 秒，没有可回听的音频/);
    await click('练习分析');
    await have(/87 秒发声 \+ 26 秒段内静默 = 113 秒音频/);
    await have(/4 秒松手、7 秒暂停和 2 秒缺失/);
    await have(/语速、连贯性、语调和发音 · 未评估/);
    await capture('analysis');
    const goal = page.locator('#practice-goal');
    const lastGoal = goal.locator('option').last();
    await goal.selectOption(await lastGoal.getAttribute('value'));
    const instruction = await page.locator('#goal-description').innerText();
    await click('再练一轮');
    await have(/准备开始/);
    assert.ok((await panel.innerText()).includes(instruction));

    await page.reload();
    assert.equal(await page.getByRole('button', { name: '打开已保存示例' }).count(), 0);
    await click('直接查看完整示例');
    await click('保存示例到本地');
    await page.reload();
    await click('打开已保存示例');
    await click('查看未来分享');
    await have(/未成年人示例 · 不可公开/);
    await click('模拟授予访问');
    assert.equal(await panel.getByText('已授予访问 · 模拟').count(), 0);
    const form = page.locator('#share-form');
    await form.locator('select[name="person"]').selectOption('teacher');
    await form.locator('select[name="scope"]').selectOption('summary');
    await form.locator('select[name="range"]').selectOption('C');
    await click('模拟授予访问');
    await have(/已授予访问.*模拟/s);
    await have(/周老师/);
    await have(/仅分析摘要/);
    await have(/C 段|录音段 C/);
    await have(/仅包含所选段的复盘。该段共录到 16 秒音频/);
    await have(/授权后 24 小时/);
    await have(/不可下载/);
    await capture('share');
    await click('撤回访问');
    await have(/已撤回访问.*模拟/s);
    await have(/已无法通过这条授权访问/);
    await click('重新选择接收人与范围');
    await page.clock.install();
    await form.locator('select[name="person"]').selectOption('coach');
    await form.locator('select[name="range"]').selectOption('all');
    await form.locator('select[name="scope"]').selectOption('audio');
    await click('模拟授予访问');
    await have(/陈教练/);
    await have(/可回听获准的原音/);
    await page.clock.fastForward(24 * 60 * 60 * 1000 + 1000);
    await have(/访问已到期.*模拟/s);
    await click('返回本次复盘');
    await click('移除本地保存');
    await page.reload();
    assert.equal(await page.getByRole('button', { name: '打开已保存示例' }).count(), 0);
    assert.deepEqual(failures, []);
    console.log('PASS', label, viewport.width + '×' + viewport.height, 'file preview, offline');
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {});
  try {
    for (const [label, viewport] of captures) await verifyViewport(browser, label, viewport);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
