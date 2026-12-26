const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:8096';
const sizes = [[320, 568], [360, 640], [390, 844], [844, 390], [1280, 800]];

async function verify(browser, [width, height]) {
  const hasTouch = width < 900;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch, locale: 'zh-CN' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const outside = [];
    const receiverActions = [];
    // Run the legacy unavailable-bridge form against the same app entry point.
    await page.route('**/voice-input/receiver/**', route => {
      const action = new URL(route.request().url()).pathname.split('/').at(-1);
      receiverActions.push(action);
      return route.fulfill({ status: 503, json: { error: 'receiver-web-unavailable' } });
    });
    page.on('request', request => { if (new URL(request.url()).origin !== origin) outside.push(request.url()); });
    page.on('websocket', socket => { if (new URL(socket.url()).host !== new URL(origin).host) outside.push(socket.url()); });
    await page.goto(origin);
    await page.getByRole('button', { name: '编辑文稿', exact: true }).and(page.locator(':not([disabled]):not([aria-disabled="true"])')).waitFor();
    const button = name => page.getByRole('button', { name, exact: true });
    const more = button('更多操作');
    const expandRail = button('展开右侧设备');
    const collapseRail = button('收起右侧设备');
    const rail = button('添加或管理电脑');
    const recovery = button('打开语音设置');
    const backdrop = page.getByTestId('sheet-backdrop');
    const sheet = page.getByTestId('floating-sheet');
    const deviceDialog = page.getByRole('dialog', { name: '电脑连接', exact: true });
    const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true });
    const close = button('关闭');
    const pane = page.getByTestId('sheet-content');
    const focus = locator => locator.evaluate(el => el === document.activeElement);
    const waitFocus = async locator => page.waitForFunction(el => el === document.activeElement, await locator.elementHandle());
    const point = async (x, y) => hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    const dismissOutside = async (dialog, opener, { x = Math.floor(width / 2), y = 12 } = {}) => {
      assert.equal(await backdrop.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), { x, y }), true);
      await point(x, y);
      await dialog.waitFor({ state: 'hidden' });
      await waitFocus(opener);
    };

    await expandRail.click();
    await rail.click();
    await deviceDialog.waitFor();
    await waitFocus(close);
    assert.equal(await deviceDialog.getByTestId('receiver-delivery').count(), 0);
    assert.equal(await close.textContent(), '×');
    assert.match(await deviceDialog.innerText(), /局域网发现[\s\S]*手动添加[\s\S]*已配置电脑[\s\S]*尚未配置电脑/);
    assert.equal(await button('查找电脑').isEnabled(), true);
    assert.equal(await backdrop.evaluate(el => el.tabIndex), -1);
    assert.equal(await backdrop.getAttribute('aria-hidden'), 'true');
    const rect = await sheet.boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= width && rect.y > 0 && rect.y + rect.height <= height);
    if (width < 900) assert.equal(rect.width, width);
    assert.ok(Math.abs(rect.y + rect.height - height) <= 1, 'Computer sheet reaches the viewport bottom');
    const last = await deviceDialog.getByText('尚未配置电脑', { exact: true }).boundingBox();
    assert.ok(Math.abs(rect.y + rect.height - last.y - last.height - 12) <= 1, 'Computer sheet has one bottom inset');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const closeBox = await close.boundingBox();
    assert.ok(closeBox.width >= 44 && closeBox.height >= 44);

    const target = await rail.boundingBox();
    await dismissOutside(deviceDialog, rail, { x: Math.round(target.x + target.width / 2), y: Math.round(target.y + target.height / 2) });
    assert.equal(await deviceDialog.isVisible(), false);
    await collapseRail.click();
    await more.click();
    await button('电脑连接').click();
    await waitFocus(close);
    await page.keyboard.press('Tab');
    assert.equal(await focus(button('查找电脑')), true);
    await page.keyboard.press('Tab');
    assert.equal(await focus(button('手动添加')), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focus(button('查找电脑')), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focus(close), true);

    if (width === 390) {
      const route = '**/voice-input/receiver-discovery.json';
      const find = button('查找电脑');
      let status = 200;
      let candidates = [];
      let release;
      const firstResponse = new Promise(resolve => { release = resolve; });
      await page.route(route, async request => {
        assert.equal(request.request().method(), 'GET');
        await firstResponse;
        await request.fulfill({ status, json: { version: 1, candidates } });
      });
      await find.click();
      await deviceDialog.getByText('正在查找电脑…', { exact: true }).waitFor();
      assert.equal(await find.isDisabled(), true);
      release();
      await deviceDialog.getByText('没有找到广播语音输入服务的电脑。', { exact: true }).waitFor();

      candidates = [{ name: 'Discovery fixture', host: 'receiver.local', port: 8443 }];
      await find.click();
      await deviceDialog.getByText('Discovery fixture', { exact: true }).waitFor();
      await deviceDialog.getByText('receiver.local:8443', { exact: true }).waitFor();
      await deviceDialog.getByText('身份未验证', { exact: true }).waitFor();
      await deviceDialog.getByText('尚未配置电脑', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Discovery fixture', exact: true }).count(), 0);
      assert.equal(await deviceDialog.getByTestId('receiver-delivery').count(), 0);

      status = 503;
      await find.click();
      await deviceDialog.getByText('暂时无法查找电脑。请重试。', { exact: true }).waitFor();
      assert.equal(await deviceDialog.getByText('Discovery fixture', { exact: true }).count(), 0);
      assert.equal(await find.isEnabled(), true);
      await page.unroute(route);
    }

    await deviceDialog.getByText('局域网发现', { exact: true }).click();
    assert.equal(await deviceDialog.isVisible(), true);
    await button('手动添加').click();
    const address = page.getByRole('textbox', { name: '地址', exact: true });
    await waitFocus(address);
    assert.equal(await page.getByRole('textbox', { name: '配对码' }).isEditable(), false);
    await address.fill('999.168.0.1:8088');
    await button('检查地址').click();
    await deviceDialog.getByText('请输入有效的主机名或 IPv4 地址及端口。').waitFor();
    await address.fill('192.168.1.101:8088');
    await button('检查地址').click();
    await deviceDialog.getByText('地址格式有效。').waitFor();
    assert.equal(await button('保存并选用').isDisabled(), true);
    if (width === 844) {
      assert.ok(await pane.evaluate(el => el.scrollHeight > el.clientHeight));
      const beforeScroll = await close.boundingBox();
      await pane.evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert.ok(await pane.evaluate(el => el.scrollTop > 0));
      assert.deepEqual(await close.boundingBox(), beforeScroll);
    }
    await button('取消').click();
    await waitFocus(button('手动添加'));
    await button('手动添加').click();
    assert.equal(await address.inputValue(), '');
    const inside = await sheet.boundingBox();
    await page.mouse.move(inside.x + 4, inside.y + 14);
    await page.mouse.down();
    await page.mouse.move(width / 2, 4, { steps: 3 });
    await page.mouse.up();
    assert.equal(await deviceDialog.isVisible(), true);
    await dismissOutside(deviceDialog, more);

    await expandRail.click();
    await rail.click();
    await close.click();
    await deviceDialog.waitFor({ state: 'hidden' });
    await waitFocus(rail);
    await rail.click();
    await waitFocus(close);
    await page.keyboard.press('Escape');
    await deviceDialog.waitFor({ state: 'hidden' });
    await waitFocus(rail);
    await collapseRail.click();

    await recovery.click();
    const serviceAddress = page.getByRole('textbox', { name: '识别服务地址' });
    await serviceAddress.fill('wss://voice.example.test/stream');
    const drawer = await settingsDialog.getByTestId('settings-drawer').boundingBox();
    assert.ok(drawer && drawer.x + drawer.width < width, 'Settings leave a dismissible area beside the drawer');
    await dismissOutside(settingsDialog, recovery, { x: Math.floor((drawer.x + drawer.width + width) / 2), y: 12 });
    await recovery.click();
    assert.equal(await serviceAddress.inputValue(), 'wss://voice.example.test/stream');
    await close.click();
    await waitFocus(recovery);

    await button('编辑文稿').click();
    await page.getByRole('textbox', { name: 'Markdown 源文' }).fill('遮罩关闭后保留的文稿');
    await button('保存文稿').click();
    await more.click();
    await button('清空文稿').click();
    const confirmation = page.getByRole('dialog', { name: '清空文稿？' });
    await confirmation.waitFor();
    await dismissOutside(confirmation, more);
    await page.getByText('遮罩关闭后保留的文稿', { exact: true }).waitFor();
    assert.ok(receiverActions.length > 0 && receiverActions.every(action => action === 'binding'));
    assert.deepEqual(outside, []);
    console.log(`PASS ${width}×${height} ${hasTouch ? 'touch' : 'mouse'}: layout, forms, dismissal, focus, no receiver traffic`);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const size of sizes) await verify(browser, size);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
