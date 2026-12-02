const assert = require('node:assert/strict');
const { origin, endpoint, seed, launchWithSample, runViewport } = require('../settings-gate/check.cjs');

const sizes = [[320, 568], [360, 640], [390, 844], [844, 390]];

async function settings({ page, ui, width, height, openSettings, microphone, seedDraft, draw, clipboard, gesture, sockets }) {
  const button = ui.button;
  const dialog = page.getByRole('dialog', { name: '设置', exact: true });
  const close = dialog.getByRole('button', { name: '关闭', exact: true });
  const more = button('更多操作');
  const menuSettings = button('设置');
  const recovery = button('打开语音设置');
  const address = page.getByRole('textbox', { name: '识别服务地址' });
  const active = page.getByTestId('active-asr-address');
  const pane = page.getByTestId('sheet-content');
  const settingsFailure = dialog.getByRole('alert').filter({ hasText: '设置保存失败' });
  const guide = dialog.getByRole('switch', { name: '方向文字' });
  const haptic = dialog.getByRole('switch', { name: '震动反馈' });
  const farDouble = dialog.getByRole('switch', { name: '远档双短震' });
  const prefs = button('偏好设置');
  const apply = button('应用地址');
  const authorize = ui.authorize;
  const change = button('更改地址');
  const motion = width === 320 || width === 844 ? 'reduce' : 'no-preference';
  await page.emulateMedia({ reducedMotion: motion });
  const focused = async locator => page.waitForFunction(el => el === document.activeElement, await locator.elementHandle());
  const closeAndReturn = async (target, escape = true) => {
    if (escape) await page.keyboard.press('Escape');
    else await close.click();
    await dialog.waitFor({ state: 'hidden' });
    await focused(target);
  };

  await page.addInitScript(openSettingsFixture);
  await microphone('denied');
  await page.goto(origin);
  assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, crossOriginIsolated]), [width, height, true]);
  await seedDraft();
  await more.press('Enter');
  await focused(button('电脑连接'));
  assert.equal(await button('点击录音').count(), 0);
  assert.equal(await button('下一段格式').count(), 0);
  for (let index = 0; index < 5 && !await menuSettings.evaluate(el => el === document.activeElement); index++) {
    await page.keyboard.press('Tab');
  }
  await focused(menuSettings);
  await page.keyboard.press('Enter');
  await focused(close);
  assert.equal(await close.textContent(), '×');
  const box = await close.boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44 && box.y >= 0 && box.y + box.height <= height);
  assert.equal(await close.evaluate(el => {
    for (let node = el; node; node = node.parentElement) {
      const css = getComputedStyle(node);
      if ([css.animationDuration, css.transitionDuration].some(value => value.split(',').some(duration => parseFloat(duration) > 0))) return false;
    }
    return true;
  }), true);
  await page.keyboard.press('Tab');
  await focused(button('授权'));
  await page.keyboard.press('Tab');
  await focused(address);
  await closeAndReturn(more);
  await recovery.press('Enter');
  await focused(close);
  assert.equal(await guide.count(), 0);
  assert.equal(await dialog.getByRole('radio').count(), 0);
  await draw('setup');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await dialog.evaluate(el => el.contains(document.activeElement) && document.activeElement !== el), true);
  for (let index = 0; index < 12 && !await close.evaluate(el => el === document.activeElement); index++) {
    await page.keyboard.press('Tab');
    assert.equal(await dialog.evaluate(el => el.contains(document.activeElement)), true);
  }
  await focused(close);
  assert.equal(await page.evaluate(() => window.micRequests), 0);

  await button('授权').click();
  await dialog.getByRole('alert').filter({ hasText: '在浏览器的网站权限中允许麦克风，再点「重试」。' }).waitFor();
  if (width === 390) await draw('microphone-denied');
  await microphone('granted');
  await page.evaluate(() => { window.noDevice = true; });
  await button('重试').click();
  await dialog.getByRole('alert').filter({ hasText: /未检测到麦克风/ }).waitFor();
  if (width === 844) await draw('microphone-missing');
  await page.evaluate(() => { window.noDevice = false; });
  await button('重试').click();
  await button('检查麦克风').waitFor();
  assert.equal(await page.evaluate(() => window.micRequests), 3);
  await address.fill('http://127.0.0.1:18767');
  await apply.click();
  await focused(address);
  assert.equal(await address.getAttribute('aria-invalid'), 'true');
  assert.equal(await address.getAttribute('aria-describedby'), 'asr-address-error');
  await dialog.getByRole('alert').filter({ hasText: /请填写有效/ }).waitFor();
  if (width === 390 || width === 844) await draw('address-error');
  await closeAndReturn(recovery);
  await recovery.click();
  await focused(close);
  assert.equal(await address.inputValue(), 'http://127.0.0.1:18767');
  assert.equal(await active.count(), 0);

  await address.fill(endpoint);
  await apply.click();
  assert.equal(await active.textContent(), endpoint + '/');
  assert.equal(await authorize.isChecked(), false);
  await authorize.click();
  assert.equal(await authorize.isChecked(), true);
  await closeAndReturn(more, false);
  await openSettings();
  await focused(close);
  assert.equal(await address.count(), 0);
  if (width === 390 || width === 844) await draw('recovered');
  await prefs.click();
  assert.equal(await prefs.getAttribute('aria-expanded'), 'true');
  if (!await pane.evaluate(el => el.scrollHeight > el.clientHeight)) {
    await dialog.getByRole('button', { name: /语音纠错与处理/ }).click();
  }
  const expandedClose = await close.boundingBox();
  const scrolled = await pane.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  assert.ok(scrolled > 0 && await pane.evaluate(el => el.scrollHeight > el.clientHeight));
  assert.deepEqual(await close.boundingBox(), expandedClose);
  assert.ok(await close.evaluate(el => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return [[left+1, top+1], [right-1, bottom-1]].every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
  }));
  assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight, window.scrollY]), [width, height, 0]);
  await page.evaluate(() => { window.failNextSettingsWrite = true; });
  await guide.click();
  await settingsFailure.waitFor();
  assert.ok(await guide.isChecked());
  if (width === 844) await draw('preference-write-error');
  await guide.click();
  assert.equal(await guide.isChecked(), false);
  await settingsFailure.waitFor({ state: 'hidden' });
  await haptic.click();
  await farDouble.click();
  const speech = page.getByRole('radiogroup', { name: '识别语言' });
  await speech.getByRole('radio', { name: 'English' }).click();
  await button('切换为中文识别').waitFor();
  const interfaceLanguage = page.getByRole('radiogroup', { name: '界面语言' });
  await interfaceLanguage.getByRole('radio', { name: 'English' }).click();
  await page.getByRole('dialog', { name: 'Settings', exact: true }).waitFor();
  await page.getByRole('radiogroup', { name: 'App language' }).getByRole('radio', { name: '简体中文' }).click();
  await closeAndReturn(more);
  assert.equal(await page.getByTestId('anchor-h2').count(), 0);

  await page.reload();
  await more.waitFor();
  await openSettings();
  assert.equal(await active.textContent(), endpoint + '/');
  assert.ok(await authorize.isChecked());
  await prefs.click();
  assert.equal(await interfaceLanguage.getByRole('radio', { name: '简体中文' }).getAttribute('aria-checked'), 'true');
  assert.equal(await speech.getByRole('radio', { name: 'English' }).getAttribute('aria-checked'), 'true');
  assert.equal(await guide.isChecked(), false);
  assert.equal(await haptic.isChecked(), false);
  assert.equal(await farDouble.isChecked(), true);
  await button('切换为中文识别').click();
  assert.equal(await speech.getByRole('radio', { name: '中文' }).getAttribute('aria-checked'), 'true');
  await change.click();
  await focused(address);
  await address.fill('wss://next.invalid/asr');
  await closeAndReturn(more);
  await openSettings();
  assert.equal(await address.inputValue(), 'wss://next.invalid/asr');
  assert.equal(await active.textContent(), endpoint + '/');
  assert.ok(await authorize.isChecked());
  await page.evaluate(() => { window.failNextSettingsWrite = true; });
  await apply.click();
  await settingsFailure.waitFor();
  assert.equal(await active.textContent(), endpoint + '/');
  assert.ok(await authorize.isChecked());
  await apply.click();
  assert.equal(await active.textContent(), 'wss://next.invalid/asr');
  assert.equal(await authorize.isChecked(), false);
  await closeAndReturn(more);
  const practice = await gesture();
  await practice.move(60, 0);
  await page.getByTestId('voice-transcript').getByText('手势练习 · 未录音').waitFor();
  await practice.release();
  assert.equal(sockets.length, 0);
  await clipboard(seed);
  console.log(JSON.stringify({ size: width + 'x' + height, motion, close: [box.width, box.height], scrolled, microphoneRequests: 3, persisted: true, failedWrites: 2, authorizedNewService: false }));
}

function openSettingsFixture() {
  const request = navigator.mediaDevices.getUserMedia;
  navigator.mediaDevices.getUserMedia = function (...args) {
    if (window.noDevice) {
      window.micRequests++;
      return Promise.reject(new DOMException('Fixture: no input device', 'NotFoundError'));
    }
    return request.apply(this, args);
  };
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (message, ...args) {
    if (window.failNextSettingsWrite && message?.type === 'prepare' && /INSERT INTO vi_settings VALUES \('ui'/.test(message.data?.source)) {
      window.failNextSettingsWrite = false;
      throw new Error('Fixture: settings write failed');
    }
    return post.call(this, message, ...args);
  };
}

(async () => {
  const browser = await launchWithSample();
  try {
    for (const size of sizes) {
      if (!process.env.VOICE_SETTINGS_SIZE || process.env.VOICE_SETTINGS_SIZE === size.join('x')) {
        await runViewport(browser, size, settings);
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
