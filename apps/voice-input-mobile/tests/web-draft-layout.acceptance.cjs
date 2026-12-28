// Start npm run web, then run NODE_PATH=/path/to/playwright/node_modules node --test tests/web-draft-layout.acceptance.cjs.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const origin = process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8082';
const viewports = [[320, 568], [360, 640], [390, 844], [430, 932], [844, 390]];
const firstLine = '第一段需要自动换行，验证文稿在设备栏展开时也能用到接近右侧的空间。'.repeat(4);
const lastLine = '文稿结束';
const draft = [firstLine, ...Array.from({ length: 24 }, (_, index) => '段落 ' + (index + 2)), lastLine].join('\n');

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.VOICE_BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

for (const [width, height] of viewports) {
  test('local draft layout at ' + width + '×' + height, async () => {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'zh-CN', hasTouch: true });
    try {
      const page = await context.newPage();
      await page.goto(origin);
      const button = name => page.getByRole('button', { name, exact: true });
      const pane = page.getByTestId('draft-pane');
      const content = page.getByTestId('draft-content');
      const rail = page.getByTestId('device-rail');
      const localTab = rail.getByText('本地文稿', { exact: true });
      const devices = button('添加或管理电脑');
      const edit = page.getByRole('textbox', { name: 'Markdown 源文' });
      const hide = button('收起右侧设备');
      const expand = button('展开右侧设备');
      const empty = pane.getByText('文稿为空', { exact: true });
      const renderedFirst = pane.getByText(firstLine, { exact: true });

      async function checkLayout(expanded, firstText) {
        const frame = await page.getByTestId('app-toolbar').boundingBox();
        const draftPane = await pane.boundingBox();
        const metrics = await content.evaluate(element => {
          const box = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          const left = parseFloat(style.paddingLeft);
          const right = parseFloat(style.paddingRight);
          return { x: box.left + left, right: box.right - right, left, top: box.top + parseFloat(style.paddingTop),
            rightPadding: right, overflow: element.scrollWidth - element.clientWidth };
        });
        assert.ok(Math.abs(draftPane.x - frame.x) <= 1 && Math.abs(draftPane.width - frame.width) <= 1);
        assert.ok(metrics.right - metrics.x >= frame.width - 32, JSON.stringify(metrics));
        assert.ok(Math.abs(metrics.left - metrics.rightPadding) <= 1, JSON.stringify(metrics));
        assert.ok(Math.abs(metrics.top - draftPane.y - 10) <= 1, JSON.stringify(metrics));
        assert.ok(metrics.overflow <= 1, JSON.stringify(metrics));
        const firstBox = firstText && await firstText.evaluate(element => element.closest('div').getBoundingClientRect().toJSON());
        if (firstBox) {
          assert.ok(Math.abs(firstBox.x - metrics.x) <= 1);
          assert.ok(Math.abs(firstBox.x + firstBox.width - metrics.right) <= 1);
          assert.ok(firstBox.y >= metrics.top - 1 && firstBox.y <= metrics.top + 4);
        }

        if (expanded) {
          await devices.waitFor();
          assert.equal(await rail.evaluate(element => getComputedStyle(element).position), 'absolute');
          const railBox = await rail.boundingBox();
          const buttonBox = await devices.boundingBox();
          const tabBox = await localTab.boundingBox();
          assert.ok(buttonBox.width >= 44 && buttonBox.height >= 44);
          assert.ok(buttonBox.x >= frame.x && Math.abs(frame.x + frame.width - (buttonBox.x + buttonBox.width) - 12) <= 1);
          assert.ok(Math.abs(railBox.y - draftPane.y - 8) <= 1);
          assert.ok(tabBox.y + tabBox.height <= buttonBox.y);
          assert.ok(metrics.top >= railBox.y && metrics.top < railBox.y + railBox.height);
        } else {
          await rail.waitFor({ state: 'hidden' });
          assert.equal(await devices.isVisible(), false);
        }
        const toggle = expanded ? hide : expand;
        const toggleBox = await toggle.boundingBox();
        assert.ok(toggleBox.width >= 44 && toggleBox.height >= 44);
        assert.equal(await toggle.getAttribute('aria-expanded'), String(expanded));
        return { x: metrics.x, right: metrics.right, top: metrics.top, splitter: await page.getByTestId('draft-splitter-line').boundingBox() };
      }

      await empty.waitFor();
      const fullWidth = await checkLayout(false, empty);
      const dialog = page.getByRole('dialog', { name: '电脑连接', exact: true });
      const close = button('关闭');
      await button('更多操作').tap();
      await button('电脑连接').tap();
      await dialog.waitFor();
      await close.tap();
      await dialog.waitFor({ state: 'hidden' });
      assert.deepEqual(await checkLayout(false, empty), fullWidth);

      await expand.tap();
      assert.deepEqual(await checkLayout(true, empty), fullWidth);
      await page.reload();
      await empty.waitFor();
      assert.deepEqual(await checkLayout(false, empty), fullWidth);
      await expand.tap();
      assert.deepEqual(await checkLayout(true, empty), fullWidth);

      await devices.tap();
      await dialog.waitFor();
      await close.tap();
      await dialog.waitFor({ state: 'hidden' });
      await button('编辑文稿').tap();
      await edit.fill(draft);
      assert.deepEqual(await checkLayout(true), fullWidth);
      await hide.tap();
      assert.equal(await edit.inputValue(), draft);
      assert.deepEqual(await checkLayout(false), fullWidth);
      await expand.tap();
      await button('保存文稿').tap();
      await renderedFirst.waitFor();
      assert.deepEqual(await checkLayout(true, renderedFirst), fullWidth);
      assert.ok(await renderedFirst.evaluate(element => {
        const paragraph = element.closest('div');
        return paragraph.getBoundingClientRect().height >= 2 * parseFloat(getComputedStyle(paragraph).lineHeight);
      }));

      const railBeforeScroll = await devices.boundingBox();
      const last = pane.getByText(lastLine, { exact: true });
      await last.scrollIntoViewIfNeeded();
      assert.ok(await content.evaluate(element => element.scrollTop > 0));
      assert.deepEqual(await devices.boundingBox(), railBeforeScroll);
      await hide.tap();
      assert.deepEqual(await checkLayout(false), fullWidth);

      await button('全屏语音').tap();
      await pane.waitFor({ state: 'hidden' });
      await expand.tap();
      await devices.waitFor();
      await button('显示文稿').tap();
      await renderedFirst.waitFor();
      assert.deepEqual(await checkLayout(true, renderedFirst), fullWidth);

      await page.reload();
      await renderedFirst.waitFor();
      assert.deepEqual(await checkLayout(false, renderedFirst), fullWidth);
      await expand.tap();
      await button('编辑文稿').tap();
      assert.equal(await edit.inputValue(), draft);
      assert.deepEqual(await checkLayout(true), fullWidth);
      await hide.tap();
      await page.reload();
      await renderedFirst.waitFor();
      assert.deepEqual(await checkLayout(false, renderedFirst), fullWidth);
    } finally {
      await context.close();
    }
  });
}
