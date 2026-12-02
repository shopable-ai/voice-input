// Start the app with npm run web -- 8096 8110, then run:
// NODE_PATH=/path/to/playwright/node_modules node --test tests/web-i18n.acceptance.cjs
// Optionally set VOICE_WEB_ORIGIN or VOICE_BROWSER_CHANNEL (e.g. chrome).
// Set VOICE_FIXTURE_WAV to override the recording fixture.
const assert = require('node:assert/strict');
const { statSync } = require('node:fs');
const { resolve } = require('node:path');
const { before, after, test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');

const origin = new URL(process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8096').origin;
const host = new URL(origin).host;
const endpoint = 'wss://' + host + '/localization-fixture';
const invalidAddress = 'http://127.0.0.1:1/recognize';
const source = '# 简中 English 日本語\n\n- **保持原文** + café\n最後の行 🚀\n';
const viewports = [[320, 568], [360, 640], [390, 844], [844, 390]];
const explicitName = { zh: '简体中文', en: 'English', ja: '日本語' };
const languageTag = { zh: 'zh-Hans', en: 'en', ja: 'ja' };
// Expected copy is independent of the production translation catalog.
const labels = {
  zh: {
    systemLocale: 'zh-CN', title: '本地文稿', empty: '文稿为空', edit: '编辑文稿', save: '保存文稿',
    copy: '复制全文', full: '全屏语音', hideDevices: '收起右侧设备', voice: '语音操作区',
    source: 'Markdown 源文', more: '更多操作', settings: '设置', close: '关闭',
    devices: '电脑连接', clear: '清空文稿', clearPrompt: '清空文稿？', cancel: '取消',
    microphone: '麦克风权限', service: '语音识别服务', address: '识别服务地址', apply: '应用地址',
    invalid: '请填写有效的 WSS 或 HTTPS /recognize 地址。', authorize: '授权此识别服务',
    preferences: '偏好设置', appLanguage: '界面语言', system: '跟随系统', speechLanguage: '识别语言',
    refinement: '语音纠错与处理', streaming: '当前流式服务需要使用中文识别。', switchSpeech: '切换为中文识别',
    format: '下一段格式', plain: '普通文字',
    record: '点击录音', stop: '停止', grantMic: '授权', retry: '重试',
    micDenied: '在浏览器的网站权限中允许麦克风，再点「重试」。',
    micMissing: '未检测到麦克风。连接设备后在设置中重试。',
  },
  en: {
    systemLocale: 'en-US', title: 'Local draft', empty: 'Draft is empty', edit: 'Edit draft', save: 'Save draft',
    copy: 'Copy all', full: 'Full-screen voice', hideDevices: 'Hide device sidebar', voice: 'Voice input area',
    source: 'Markdown source', more: 'More actions', settings: 'Settings', close: 'Close',
    devices: 'Computers', clear: 'Clear draft', clearPrompt: 'Clear draft?', cancel: 'Cancel',
    microphone: 'Microphone access', service: 'Speech recognition service', address: 'Recognition service address', apply: 'Apply address',
    invalid: 'Enter a valid WSS or HTTPS /recognize address.', authorize: 'Authorize this speech recognition service',
    preferences: 'Preferences', appLanguage: 'App language', system: 'System', speechLanguage: 'Speech language',
    refinement: 'Text refinement', writeFailed: 'Could not save settings',
    streaming: 'This streaming service requires Chinese recognition.', switchSpeech: 'Switch recognition to Chinese',
    format: 'Next recording format', plain: 'Plain',
    record: 'Start recording', stop: 'Stop', grantMic: 'Grant access', retry: 'Retry',
    micDenied: 'Allow microphone access in your browser’s site permissions, then select Retry.',
    micMissing: 'No microphone detected. Connect one and retry in Settings.',
  },
  ja: {
    systemLocale: 'ja-JP', title: '下書き', empty: '下書きは空です', edit: '下書きを編集', save: '下書きを保存',
    copy: '全文コピー', full: '全画面音声入力', hideDevices: '右側のデバイス一覧を閉じる', voice: '音声入力エリア',
    source: 'Markdown 原文', more: 'その他の操作', settings: '設定', close: '閉じる',
    devices: 'PC 接続', clear: '下書きを消去', clearPrompt: '下書きを消去しますか？', cancel: 'キャンセル',
    microphone: 'マイクの使用許可', service: '音声認識サービス', address: '音声認識サービスのアドレス', apply: 'アドレスを適用',
    invalid: '有効な WSS または HTTPS /recognize アドレスを入力してください。', authorize: 'この音声認識サービスを許可',
    preferences: '環境設定', appLanguage: '表示言語', system: 'システム', speechLanguage: '認識言語',
    refinement: '音声テキストの補正', writeFailed: '設定を保存できません',
    streaming: 'このストリーミングサービスでは中国語での認識が必要です。', switchSpeech: '認識言語を中国語に切り替え',
    format: '次の録音形式', plain: '通常',
    record: '録音を開始', stop: '停止', grantMic: '許可', retry: '再試行',
    micDenied: 'ブラウザーのサイトの権限でマイクを許可してから、「再試行」を選んでください。',
    micMissing: 'マイクが見つかりません。マイクを接続して設定画面で再試行してください。',
  },
};

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.VOICE_BROWSER_CHANNEL }); });
after(async () => { await browser?.close(); });

async function withPage([width, height], locale, run, wavBrowser) {
  const context = await (wavBrowser ?? browser).newContext({ viewport: { width, height }, locale, hasTouch: true, serviceWorkers: 'block' });
  try {
    const unexpected = [];
    // Only the app's HTTP origin and Metro's same-host socket can reach the network.
    await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => {
      unexpected.push(route.request().url());
      return route.abort();
    });
    const metroOrigin = new URL(origin);
    metroOrigin.protocol = metroOrigin.protocol === 'https:' ? 'wss:' : 'ws:';
    await context.routeWebSocket(url => url.origin !== metroOrigin.origin || url.pathname === '/localization-fixture', socket => {
      unexpected.push(socket.url());
      socket.close();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.addInitScript(allowFixtureCapture => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        value: async text => { window.fixtureClipboard = text; },
      });
      window.voiceCues = [];
      window.voiceCueAttempts = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const cue = /voice-(success|failure).mp3/.exec(this.src)?.[1];
        if (cue) window.voiceCueAttempts.push(cue);
        return play.call(this).then(() => { if (cue) window.voiceCues.push(cue); });
      };
      // Same one-shot worker interception as the existing settings-window evidence fixture.
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (window.failNextSettingsWrite && message?.type === 'prepare' && message.data?.source?.includes("INSERT INTO vi_settings VALUES ('ui'")) {
          window.failNextSettingsWrite = false;
          throw new Error('Fixture: settings write failed');
        }
        return post.call(this, message, ...args);
      };
      if (!allowFixtureCapture) {
        navigator.mediaDevices.getUserMedia = () => {
          window.unexpectedMicrophoneRequest = true;
          return Promise.reject(new DOMException('Fixture: microphone capture blocked', 'NotAllowedError'));
        };
      }
    }, Boolean(wavBrowser));
    await run(page, context);
    assert.equal(await page.evaluate(() => Boolean(window.unexpectedMicrophoneRequest)), false);
    assert.deepEqual(unexpected, [], 'Unexpected network requests');
    assert.deepEqual(pageErrors, [], 'Uncaught browser errors');
  } finally {
    await context.close();
  }
}

const role = (scope, type, name) => scope.getByRole(type, { name, exact: true });
const button = (scope, name) => role(scope, 'button', name);
const alert = (scope, text) => scope.getByRole('alert').and(scope.getByText(text, { exact: true }));

async function checkPageLanguage(page, locale) {
  await page.waitForFunction(expected => document.documentElement.lang === expected, languageTag[locale], { timeout: 4000 });
}

async function ready(page, locale) {
  await button(page, labels[locale].edit).click({ trial: true });
  await checkPageLanguage(page, locale);
}

async function selected(group, name) {
  await group.getByRole('radio', { name, exact: true, checked: true }).waitFor();
  assert.equal(await group.getByRole('radio', { checked: true }).count(), 1);
}

async function focused(locator) {
  await locator.waitFor();
  await locator.page().waitForFunction(el => el === document.activeElement, await locator.elementHandle(), { timeout: 4000 });
}

async function tabTo(dialog, target) {
  const page = dialog.page();
  for (let step = 0; step < 20; step++) {
    if (await target.evaluate(el => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), 'Tab focus stays inside the dialog');
  }
  assert.fail('Target was not reachable by Tab');
}

async function openSettings(page, t, keyboard = false) {
  const more = button(page, t.more);
  const menu = role(page, 'dialog', t.more);
  const target = button(menu, t.settings);
  if (keyboard) {
    await more.press('Enter');
    await focused(button(menu, t.devices));
    await tabTo(menu, target);
    await page.keyboard.press('Enter');
  } else {
    await more.click();
    await target.click();
  }
  const dialog = role(page, 'dialog', t.settings);
  await role(dialog, 'heading', t.settings).waitFor();
  return dialog;
}

async function applyAddress(page, dialog, t, address = endpoint) {
  await role(dialog, 'textbox', t.address).fill(address);
  await button(dialog, t.apply).click();
  assert.equal(await page.getByTestId('active-asr-address').textContent(), address);
  const authorization = role(dialog, 'switch', t.authorize);
  await authorization.click();
  assert.ok(await authorization.isChecked());
}

async function checkNoPageOverflow(page, width, height) {
  assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, crossOriginIsolated,
    document.documentElement.scrollWidth, document.documentElement.scrollHeight, scrollX, scrollY]),
  [width, height, true, width, height, 0, 0]);
}

async function hitBox(locator, width, height, minimum = 0) {
  await locator.waitFor();
  const box = await locator.boundingBox();
  const name = await locator.getAttribute('aria-label') ?? await locator.textContent();
  assert.ok(box && box.width > 0 && box.height > 0 && box.width >= minimum && box.height >= minimum, name + ' hit area');
  assert.ok(box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1,
    name + ' is within the viewport: ' + JSON.stringify(box));
  await locator.click({ trial: true });
  return box;
}

async function checkSettingsGeometry(page, dialog, t, width, height) {
  const sheet = page.getByTestId('floating-sheet');
  const pane = page.getByTestId('sheet-content');
  const close = button(dialog, t.close);
  if (await pane.evaluate(el => el.scrollHeight <= el.clientHeight)) await button(dialog, t.refinement).click();
  const beforeScroll = await hitBox(close, width, height, 44);
  const scroll = await pane.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return { y: el.scrollTop, overflow: el.scrollWidth - el.clientWidth };
  });
  assert.ok(scroll.y > 0, 'Expanded settings scroll vertically');
  assert.ok(scroll.overflow <= 1, 'Settings have no horizontal overflow');
  assert.deepEqual(await hitBox(close, width, height, 44), beforeScroll, 'Close stays fixed when settings scroll');
  const sheetBox = await sheet.boundingBox();
  assert.ok(Math.abs(sheetBox.y + sheetBox.height - height) <= 1, 'Expanded settings reach the viewport bottom');
  await checkNoPageOverflow(page, width, height);
}

async function checkCollapsedSettingsBottom(dialog, t, height) {
  await dialog.getByTestId('sheet-content').evaluate(el => { el.scrollTop = el.scrollHeight; });
  const sheet = await dialog.getByTestId('floating-sheet').boundingBox();
  const last = await button(dialog, t.refinement).boundingBox();
  const bottom = sheet.y + sheet.height;
  assert.ok(Math.abs(bottom - height) <= 1, 'Collapsed settings reach the viewport bottom');
  assert.ok(Math.abs(bottom - last.y - last.height - 12) <= 1, 'Collapsed settings have one bottom inset');
}

test('Settings sheet fits its collapsed content and docks to the bottom of a tall desktop viewport', async () => {
  const width = 1280, height = 1000;
  await withPage([width, height], 'zh-CN', async page => {
    const t = labels.zh;
    await page.goto(origin);
    await ready(page, 'zh');
    const more = button(page, t.more);
    const gear = page.getByTestId('voice-settings');
    const dialog = await openSettings(page, t, true);
    const close = button(dialog, t.close);
    const last = button(dialog, t.refinement);
    const sheet = page.getByTestId('floating-sheet');
    const pane = page.getByTestId('sheet-content');

    await focused(close);
    const { x, width: sheetWidth } = await sheet.boundingBox();
    assert.equal(x + sheetWidth / 2, width / 2, 'Settings stay centered horizontally');
    assert.ok(await pane.evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'Collapsed settings fit without scrolling');
    await checkCollapsedSettingsBottom(dialog, t, height);
    await page.keyboard.press('Shift+Tab');
    await focused(last);
    await page.keyboard.press('Tab');
    await focused(close);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await focused(more);

    await gear.click();
    await focused(close);
    await last.click();
    await checkSettingsGeometry(page, dialog, t, width, height);
    await page.mouse.click(20, 20);
    await dialog.waitFor({ state: 'hidden' });
    await focused(gear);
  });
});

for (const [width, height] of viewports) {
  test('Voice tray setup and practice at ' + width + 'x' + height, async () => withPage([width, height], 'zh-CN', async page => {
    const t = labels.zh;
    await page.goto(origin);
    await ready(page, 'zh');
    const transcript = page.getByTestId('voice-transcript');
    const gear = button(page, '打开语音设置').and(page.getByTestId('voice-settings'));
    await transcript.getByText('识别服务尚未配置', { exact: true }).waitFor();
    const gearBox = await hitBox(gear, width, height, 44);
    assert.equal(gearBox.width, gearBox.height);
    await gear.tap();
    const settings = role(page, 'dialog', t.settings);
    await role(settings, 'heading', t.microphone).waitFor();
    await checkCollapsedSettingsBottom(settings, t, height);
    await button(settings, t.close).tap();
    await focused(gear);

    const handle = page.getByTestId('gesture-handle');
    await handle.waitFor();
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y, { steps: 5 });
    await transcript.getByText('手势练习 · 未录音', { exact: true }).waitFor();
    await page.getByTestId('gesture-candidate').waitFor();
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
    await page.getByTestId('gesture-candidate').waitFor({ state: 'hidden' });
    assert.equal(await settings.count(), 0, 'Returning to the starting point still counts as a drag');

    await page.touchscreen.tap(x, y);
    await role(settings, 'heading', t.service).waitFor();
    await role(settings, 'textbox', t.address).fill(endpoint);
    await button(settings, t.apply).tap();
    await button(settings, t.close).tap();
    await transcript.getByText('识别服务未授权', { exact: true }).waitFor();
    await page.getByTestId('voice-pane').press('Enter');
    await role(settings, 'switch', t.authorize).tap();
    await button(settings, t.close).tap();
    await transcript.getByText('麦克风未授权', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.voiceCueAttempts), []);
    await page.getByTestId('draft-pane').getByText(t.empty, { exact: true }).waitFor();
  }));
}

for (const [locale, t] of Object.entries(labels)) {
  for (const [width, height] of viewports) {
    test(locale + ' system UI at ' + width + 'x' + height, async () => withPage([width, height], t.systemLocale, async (page, context) => {
      // Permission makes the format menu available once configured. The fixture blocks capture.
      await context.grantPermissions(['microphone'], { origin });
      await page.goto(origin);
      await ready(page, locale);
      const toolbar = page.getByTestId('app-toolbar');
      await role(toolbar, 'heading', t.title).waitFor();
      await page.getByTestId('draft-pane').getByText(t.empty, { exact: true }).waitFor();
      const voice = role(page, 'button', t.voice).and(page.getByTestId('voice-pane'));
      await voice.waitFor();
      const voiceBox = await voice.boundingBox();
      assert.ok(Math.abs(voiceBox.y + voiceBox.height - height) <= 1, 'Voice area reaches the viewport bottom');
      let right = 0;
      for (const name of [t.edit, t.copy, t.full, t.more, t.hideDevices]) {
        const box = await hitBox(button(toolbar, name), width, height, 44);
        assert.ok(box.x >= right - 1, 'Toolbar buttons do not overlap');
        right = box.x + box.width;
      }
      await checkNoPageOverflow(page, width, height);

      const dialog = await openSettings(page, t);
      await role(dialog, 'heading', t.microphone).waitFor();
      await role(dialog, 'heading', t.service).waitFor();
      await button(dialog, t.refinement).waitFor();
      const address = role(dialog, 'textbox', t.address);
      const apply = button(dialog, t.apply);
      await address.fill(invalidAddress);
      await apply.scrollIntoViewIfNeeded();
      await hitBox(apply, width, height, 44);
      await apply.click();
      await alert(dialog, t.invalid).waitFor();
      await focused(address);
      assert.equal(await address.getAttribute('aria-invalid'), 'true');
      const describedBy = await address.getAttribute('aria-describedby');
      assert.ok(describedBy && await alert(dialog, t.invalid).getAttribute('id') === describedBy, 'Address references the localized error');
      await applyAddress(page, dialog, t);
      await alert(dialog, t.invalid).waitFor({ state: 'hidden' });
      await button(dialog, t.preferences).click();
      await selected(role(dialog, 'radiogroup', t.appLanguage), t.system);
      const speech = role(dialog, 'radiogroup', t.speechLanguage);
      await selected(speech, '中文');
      await role(speech, 'radio', 'English').click();
      await alert(dialog, t.streaming).waitFor();
      const switchSpeech = button(dialog, t.switchSpeech);
      await switchSpeech.scrollIntoViewIfNeeded();
      await hitBox(switchSpeech, width, height, 44);
      await checkSettingsGeometry(page, dialog, t, width, height);
      await switchSpeech.click();
      await selected(speech, '中文');
      await alert(dialog, t.streaming).waitFor({ state: 'hidden' });
      await button(dialog, t.close).click();

      await button(toolbar, t.more).click();
      const menu = role(page, 'dialog', t.more);
      await button(menu, t.format).click();
      const formats = role(page, 'dialog', t.format);
      const group = role(formats, 'radiogroup', t.format);
      await selected(group, t.plain);
      const h2 = role(group, 'radio', 'H2');
      await h2.scrollIntoViewIfNeeded();
      await hitBox(h2, width, height);
      await h2.click();
      await selected(group, 'H2');
      await checkNoPageOverflow(page, width, height);
      await button(formats, t.close).click();

      await button(toolbar, t.more).click();
      await button(menu, t.clear).click();
      const clear = role(page, 'dialog', t.clearPrompt);
      await role(clear, 'heading', t.clearPrompt).waitFor();
      await button(clear, t.cancel).click();
      await clear.waitFor({ state: 'hidden' });
      await page.getByTestId('draft-pane').getByText(t.empty, { exact: true }).waitFor();
    }));
  }
}

async function checkClipboard(page, t) {
  await page.evaluate(() => { window.fixtureClipboard = null; });
  await button(page, t.copy).click();
  await page.waitForFunction(expected => window.fixtureClipboard === expected, source, { timeout: 4000 });
}

async function doubleTextSize(page) {
  await page.evaluate(() => {
    // Keep the viewport in CSS pixels. Stretch rendered text without zooming fixed-size controls.
    const items = [...document.querySelectorAll('body *')].filter(el => el instanceof HTMLElement &&
      !el.dataset.fixtureTextExpanded && !el.matches('script,style') &&
      (el.matches('input,textarea') || [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())));
    const sizes = items.map(el => {
      const { fontSize, lineHeight } = getComputedStyle(el);
      return [el, parseFloat(fontSize), parseFloat(lineHeight)];
    });
    for (const [el, fontSize, lineHeight] of sizes) {
      el.dataset.fixtureTextExpanded = 'true';
      el.style.fontSize = 2 * fontSize + 'px';
      if (Number.isFinite(lineHeight)) el.style.lineHeight = 2 * lineHeight + 'px';
    }
  });
}

async function checkUnclippedText(locator) {
  const [text, width, fullWidth, height, fullHeight] = await locator.evaluate(el =>
    [el.textContent, el.clientWidth, el.scrollWidth, el.clientHeight, el.scrollHeight]);
  assert.ok(fullWidth <= width + 1 && fullHeight <= height + 1,
    JSON.stringify(text) + ' needs ' + fullWidth + '×' + fullHeight + ' CSS px and has ' + width + '×' + height);
}

for (const [locale, t] of Object.entries(labels)) {
  test(locale + ' text at 200% at 390x844', async () => withPage([390, 844], t.systemLocale, async page => {
    await page.goto(origin);
    await ready(page, locale);
    const title = role(page.getByTestId('app-toolbar'), 'heading', t.title);
    const fontSize = locator => locator.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const initialSize = await fontSize(title);
    const dialog = await openSettings(page, t);
    await doubleTextSize(page);
    const apply = button(dialog, t.apply);
    await role(dialog, 'textbox', t.address).fill(invalidAddress);
    await apply.scrollIntoViewIfNeeded();
    await hitBox(apply, 390, 844, 44);
    await apply.click();
    const error = alert(dialog, t.invalid);
    await error.waitFor();
    await doubleTextSize(page);
    await error.scrollIntoViewIfNeeded();
    await checkUnclippedText(error);
    await button(dialog, t.preferences).click();
    await selected(role(dialog, 'radiogroup', t.appLanguage), t.system);
    await doubleTextSize(page);
    await checkSettingsGeometry(page, dialog, t, 390, 844);
    await button(dialog, t.close).click();
    assert.equal(await fontSize(title), 2 * initialSize);
    await checkUnclippedText(title);
    await checkNoPageOverflow(page, 390, 844);
  }));
}

test('French fallback, keyboard override and recovery preserve draft and speech settings', async () =>
  withPage([844, 390], 'fr-FR', async (page, context) => {
    const { en, zh, ja } = labels;
    const panel = page.getByRole('dialog');
    const appLanguage = t => role(panel, 'radiogroup', t.appLanguage);
    const option = (t, name) => role(appLanguage(t), 'radio', name);
    async function verifySettings(t, preference) {
      await role(page, 'dialog', t.settings).waitFor();
      assert.equal(await button(panel, t.preferences).getAttribute('aria-expanded'), 'true');
      await selected(appLanguage(t), preference);
      await selected(role(panel, 'radiogroup', t.speechLanguage), 'English');
      await alert(panel, t.streaming).waitFor();
      assert.equal(await page.getByTestId('active-asr-address').textContent(), endpoint);
      assert.ok(await role(panel, 'switch', t.authorize).isChecked());
    }
    async function escapeToMore(t) {
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
      await focused(button(page, t.more));
    }

    await page.goto(origin);
    assert.equal(await page.evaluate(() => navigator.languages[0]), 'fr-FR');
    await ready(page, 'en');
    await button(page, en.edit).click();
    await role(page, 'textbox', en.source).fill(source);
    await button(page, en.save).click();
    await checkClipboard(page, en);
    await openSettings(page, en, true);
    await focused(button(panel, en.close));
    await page.keyboard.press('Shift+Tab');
    assert.ok(await panel.evaluate(el => el.contains(document.activeElement)), 'Shift+Tab stays in settings');
    await tabTo(panel, button(panel, en.close));
    await applyAddress(page, panel, en);
    const preferences = button(panel, en.preferences);
    await preferences.click();
    await selected(appLanguage(en), en.system);
    await role(role(panel, 'radiogroup', en.speechLanguage), 'radio', 'English').click();
    await verifySettings(en, en.system);
    await preferences.focus();
    await page.keyboard.press('Tab');
    await focused(option(en, en.system));

    await page.keyboard.press('ArrowRight');
    await verifySettings(zh, explicitName.zh);
    await focused(option(zh, explicitName.zh));
    await checkPageLanguage(page, 'zh');
    await page.keyboard.press('ArrowDown');
    await verifySettings(en, explicitName.en);
    await focused(option(en, explicitName.en));
    await checkPageLanguage(page, 'en');

    await page.evaluate(() => { window.failNextSettingsWrite = true; });
    await page.keyboard.press('ArrowRight');
    await alert(panel, en.writeFailed).waitFor();
    await verifySettings(en, explicitName.en);
    await checkPageLanguage(page, 'en');
    await focused(option(en, explicitName.ja));
    await page.keyboard.press('Space');
    await verifySettings(ja, explicitName.ja);
    await alert(panel, ja.writeFailed).waitFor({ state: 'hidden' });
    await focused(option(ja, explicitName.ja));
    await checkPageLanguage(page, 'ja');
    await escapeToMore(ja);
    await checkClipboard(page, ja);

    await page.reload();
    await ready(page, 'ja');
    await checkClipboard(page, ja);
    const cdp = await context.newCDPSession(page);
    const userAgent = await page.evaluate(() => navigator.userAgent);
    await cdp.send('Emulation.setUserAgentOverride', { userAgent, acceptLanguage: 'zh-CN' });
    await page.reload();
    assert.equal(await page.evaluate(() => navigator.languages[0]), 'zh-CN');
    await ready(page, 'ja');
    await openSettings(page, ja, true);
    await button(panel, ja.preferences).focus();
    await page.keyboard.press('Enter');
    await verifySettings(ja, explicitName.ja);
    await page.keyboard.press('Tab');
    await focused(option(ja, explicitName.ja));
    await page.keyboard.press('ArrowRight');
    await verifySettings(zh, zh.system);
    await focused(option(zh, zh.system));
    await checkPageLanguage(page, 'zh');
    await escapeToMore(zh);

    await cdp.send('Emulation.setUserAgentOverride', { userAgent, acceptLanguage: 'en-US' });
    await page.evaluate(() => window.dispatchEvent(new Event('languagechange')));
    await ready(page, 'en');
    await page.reload();
    await ready(page, 'en');
    await openSettings(page, en);
    await button(panel, en.preferences).click();
    await verifySettings(en, en.system);
    await escapeToMore(en);
    await checkClipboard(page, en);
    await button(page, en.edit).click();
    assert.equal(await role(page, 'textbox', en.source).inputValue(), source);
  }));

test('L10N-03 HTTPS /recognize keeps the speech language across UI flips', async t => {
  const sample = process.env.VOICE_FIXTURE_WAV ?? resolve(__dirname, '../../prototype-preview/archive/gamejoypad-preview/sample.wav');
  assert.ok(statSync(sample, { throwIfNoEntry: false })?.isFile(), 'Missing WAV fixture at ' + sample);
  const wavBrowser = await chromium.launch({ channel: process.env.VOICE_BROWSER_CHANNEL, args: [
    '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve(sample),
  ] });
  t.after(() => wavBrowser.close());

  const recognize = 'https://asr.example.test/recognize';
  for (const [lang, speechName] of [['zh', '中文'], ['en', 'English']]) {
    await t.test('speech ' + lang + ' with Chinese, English and Japanese UI', async () =>
      withPage([390, 844], labels.zh.systemLocale, async (page, context) => {
        await context.grantPermissions(['microphone'], { origin });
        const transcript = number => 'Fixture transcript ' + number;
        let requestCount = 0;
        let failRecognition = false;
        // The page route fulfills the fixture before the context blocks external traffic.
        await page.route(recognize, route => {
          requestCount++;
          return route.fulfill({
            headers: { 'access-control-allow-origin': origin }, status: failRecognition ? 503 : 200,
            json: { lang, is_final: true, text: transcript(requestCount) },
          });
        });
        await page.goto(origin);
        await ready(page, 'zh');
        let current = labels.zh;
        let settings = await openSettings(page, current);
        await applyAddress(page, settings, current, recognize);
        await button(settings, current.preferences).click();
        await role(role(settings, 'radiogroup', current.speechLanguage), 'radio', speechName).click();

        for (const [index, locale] of ['zh', 'en', 'ja'].entries()) {
          if (index > 0) {
            settings = await openSettings(page, current);
            await button(settings, current.preferences).click();
            await role(role(settings, 'radiogroup', current.appLanguage), 'radio', explicitName[locale]).click();
            await checkPageLanguage(page, locale);
            current = labels[locale];
            settings = role(page, 'dialog', current.settings);
          }
          await selected(role(settings, 'radiogroup', current.speechLanguage), speechName);
          assert.equal(await page.getByTestId('active-asr-address').textContent(), recognize);
          assert.ok(await role(settings, 'switch', current.authorize).isChecked());
          await button(settings, current.close).click();

          await button(page, current.more).click();
          await button(role(page, 'dialog', current.more), current.record).tap();
          const stop = button(page, current.stop);
          await stop.waitFor();
          await delay(400); // Let the AudioWorklet collect PCM from the fixture before stopping.
          const [request] = await Promise.all([page.waitForRequest(recognize), stop.tap()]);
          assert.equal(request.method(), 'POST');
          const body = await new Response(request.postDataBuffer(), {
            headers: { 'content-type': request.headers()['content-type'] },
          }).formData();
          assert.deepEqual(body.getAll('lang'), [lang], 'Multipart lang with ' + locale + ' UI');
          const audio = body.get('audio');
          assert.ok(audio instanceof File && audio.type === 'audio/wav' && audio.size > 44, 'The POST includes recorded WAV data');
          const header = Buffer.from(await audio.slice(0, 12).arrayBuffer());
          assert.equal(header.toString('ascii', 0, 4), 'RIFF');
          assert.equal(header.toString('ascii', 8, 12), 'WAVE');
          await page.getByTestId('draft-pane').getByText(transcript(index + 1)).waitFor();
          await page.waitForFunction(count => window.voiceCues.length === count, index + 1);
          assert.equal(requestCount, index + 1, 'One upload per recording');
        }
        assert.deepEqual(await page.evaluate(() => window.voiceCueAttempts), ['success', 'success', 'success']);
        if (lang !== 'zh') return;

        const caption = page.getByTestId('voice-transcript');
        const draft = page.getByTestId('draft-pane');
        const handle = await page.getByTestId('gesture-handle').boundingBox();
        const x = handle.x + handle.width / 2;
        const y = handle.y + handle.height / 2;
        const startHold = async () => {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await caption.getByText('録音中', { exact: true }).waitFor();
          await delay(400);
        };
        await startHold();
        await page.mouse.move(x, y - 90, { steps: 5 });
        await page.mouse.up();
        await caption.getByText('区間をキャンセルしました', { exact: true }).waitFor();
        assert.equal(requestCount, 3, 'A cancelled recording does not upload');
        assert.deepEqual(await page.evaluate(() => window.voiceCues), ['success', 'success', 'success']);

        failRecognition = true;
        const original = await draft.textContent();
        await startHold();
        await page.mouse.up();
        await page.waitForFunction(() => window.voiceCues.length === 4);
        assert.deepEqual(await page.evaluate(() => window.voiceCues), ['success', 'success', 'success', 'failure']);
        assert.equal(await draft.textContent(), original);
        assert.equal(requestCount, 4);
        const gear = button(page, '音声設定を開く').and(page.getByTestId('voice-settings'));
        await gear.tap();
        settings = role(page, 'dialog', current.settings);
        await button(settings, current.preferences).tap();
        const soundSwitch = role(settings, 'switch', '音声認識の通知音');
        await soundSwitch.tap();
        assert.equal(await soundSwitch.isChecked(), false);

        await page.reload();
        await ready(page, 'ja');
        settings = await openSettings(page, current);
        await button(settings, current.preferences).tap();
        assert.equal(await soundSwitch.isChecked(), false);
        await button(settings, current.close).tap();
        failRecognition = false;
        await startHold();
        await page.mouse.up();
        await draft.getByText(transcript(5)).waitFor();
        assert.deepEqual(await page.evaluate(() => window.voiceCueAttempts), []);
      }, wavBrowser));
  }
});

for (const [locale, t] of Object.entries(labels)) {
  test('L10N-05 ' + locale + ' microphone denial and no-device retry', async () =>
    withPage([390, 844], t.systemLocale, async page => {
      await page.goto(origin);
      await ready(page, locale);
      await page.evaluate(() => {
        const errors = ['NotAllowedError', 'NotFoundError'];
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Fixture microphone failure', errors.shift()));
      });
      const dialog = await openSettings(page, t);
      await button(dialog, t.grantMic).click();
      await alert(dialog, t.micDenied).waitFor();
      await button(dialog, t.retry).click();
      await alert(dialog, t.micMissing).waitFor();
      await alert(dialog, t.micDenied).waitFor({ state: 'hidden' });
      assert.ok(await button(dialog, t.retry).isEnabled());
    }));
}
