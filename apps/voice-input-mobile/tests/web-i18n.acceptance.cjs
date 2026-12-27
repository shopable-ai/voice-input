// Start the app with npm run web -- 8096 8110, then run:
// NODE_PATH=/path/to/playwright/node_modules node --test tests/web-i18n.acceptance.cjs
// Optionally set VOICE_WEB_ORIGIN or VOICE_BROWSER_CHANNEL (e.g. chrome).
// Set VOICE_SETTINGS_EVIDENCE_DIR to save settings screenshots and measurements.
// Set VOICE_PORTRAIT_EVIDENCE_DIR to save portrait measurements, trees and one preferences screenshot.
// Run only the drawer layout cases with --test-name-pattern='^Settings drawer'.
// Set VOICE_ASR_EVIDENCE_DIR for full ASR fixture screenshots and measurements.
// Run the ASR cases with --test-name-pattern='^ASR'.
// Set VOICE_FIXTURE_WAV to override the recording fixture.
const assert = require('node:assert/strict');
const { mkdirSync, statSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { before, after, test } = require('node:test');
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
    systemLocale: 'zh-CN', title: '电脑直写', localDraft: '本地文稿', empty: '文稿为空', edit: '编辑文稿', save: '保存文稿',
    copy: '复制全文', full: '全屏语音', showDevices: '展开右侧设备', voice: '语音操作区',
    source: 'Markdown 源文', more: '更多操作', settings: '设置', close: '关闭',
    devices: '电脑连接', clear: '清空文稿', clearPrompt: '清空文稿？', cancel: '取消',
    microphone: '麦克风权限', service: '语音识别服务', address: '识别服务地址', apply: '应用地址',
    clearAddress: '清除识别服务地址',
    invalid: '请填写有效的 WSS 或 HTTPS /recognize 地址。', authorize: '授权此识别服务',
    preferences: '偏好设置', appLanguage: '界面语言', system: '跟随系统', speechLanguage: '识别语言',
    openSettings: '打开设置', voiceSettings: '语音服务', textTools: '文字整理', companyHelp: '公司服务使用说明',
    refinement: '语音纠错与处理', streaming: '当前流式服务需要使用中文识别。', switchSpeech: '切换为中文识别',
    streamBlocked: '当前流式服务使用中文识别，请在设置中选择中文',
    record: '免长按录音', stop: '停止', grantMic: '授权', retry: '重试',
    micDenied: '在浏览器的网站权限中允许麦克风，再点「重试」。',
    micMissing: '未检测到麦克风。连接设备后在设置中重试。',
  },
  en: {
    systemLocale: 'en-US', title: 'Computer input', localDraft: 'Local draft', empty: 'Draft is empty', edit: 'Edit draft', save: 'Save draft',
    copy: 'Copy all', full: 'Full-screen voice', showDevices: 'Show device sidebar', voice: 'Voice input area',
    source: 'Markdown source', more: 'More actions', settings: 'Settings', close: 'Close',
    devices: 'Computers', clear: 'Clear draft', clearPrompt: 'Clear draft?', cancel: 'Cancel',
    microphone: 'Microphone access', service: 'Speech recognition service', address: 'Recognition service address', apply: 'Apply address',
    clearAddress: 'Clear recognition service address',
    invalid: 'Enter a valid WSS or HTTPS /recognize address.', authorize: 'Authorize this speech recognition service',
    preferences: 'Preferences', appLanguage: 'App language', system: 'System', speechLanguage: 'Speech language',
    openSettings: 'Open settings', voiceSettings: 'Voice service', textTools: 'Text tools', companyHelp: 'How to use the company service',
    refinement: 'Text refinement', writeFailed: 'Could not save settings',
    streaming: 'This streaming service requires Chinese recognition.', switchSpeech: 'Switch recognition to Chinese',
    streamBlocked: 'Select Chinese in settings for this streaming service',
    record: 'Start recording', stop: 'Stop', grantMic: 'Grant access', retry: 'Retry',
    micDenied: 'Allow microphone access in your browser’s site permissions, then select Retry.',
    micMissing: 'No microphone detected. Connect one and retry in Settings.',
  },
  ja: {
    systemLocale: 'ja-JP', title: 'PC 直接入力', localDraft: '下書き', empty: '下書きは空です', edit: '下書きを編集', save: '下書きを保存',
    copy: '全文コピー', full: '全画面音声入力', showDevices: '右側のデバイス一覧を開く', voice: '音声入力エリア',
    source: 'Markdown 原文', more: 'その他の操作', settings: '設定', close: '閉じる',
    devices: 'PC 接続', clear: '下書きを消去', clearPrompt: '下書きを消去しますか？', cancel: 'キャンセル',
    microphone: 'マイクの使用許可', service: '音声認識サービス', address: '音声認識サービスのアドレス', apply: 'アドレスを適用',
    clearAddress: '音声認識サービスのアドレスを消去',
    invalid: '有効な WSS または HTTPS /recognize アドレスを入力してください。', authorize: 'この音声認識サービスを許可',
    preferences: '環境設定', appLanguage: '表示言語', system: 'システム', speechLanguage: '認識言語',
    openSettings: '設定を開く', voiceSettings: '音声サービス', textTools: 'テキスト整形', companyHelp: '社内サービスの使い方',
    refinement: '音声テキストの補正', writeFailed: '設定を保存できません',
    streaming: 'このストリーミングサービスでは中国語での認識が必要です。', switchSpeech: '認識言語を中国語に切り替え',
    streamBlocked: 'このストリーミングサービスでは設定で中国語を選択してください',
    record: '録音を開始', stop: '停止', grantMic: '許可', retry: '再試行',
    micDenied: 'ブラウザーのサイトの権限でマイクを許可してから、「再試行」を選んでください。',
    micMissing: 'マイクが見つかりません。マイクを接続して設定画面で再試行してください。',
  },
};
const feedbackLabels = {
  zh: ['输入反馈', '方向文字', '识别提示音', '震动反馈', '远档双短震'],
  en: ['Input feedback', 'Gesture labels', 'Recognition sounds', 'Haptic feedback', 'Double pulse for far gestures'],
  ja: ['入力フィードバック', 'ジェスチャーラベル', '音声認識の通知音', '振動フィードバック', '遠距離ジェスチャーで短く2回振動'],
};
const addressLabels = {
  zh: ['更改地址', '填入本机调试地址'],
  en: ['Change address', 'Use local debug address'],
  ja: ['アドレスを変更', 'ローカルデバッグ用アドレスを入力'],
};
const refinementLabels = {
  zh: ['原样输入', '个人错词纠正', '保存整理设置', '已保存整理设置。', '待修复文字', '本地试运行', '最终文字预览', '自动采用 AI 结果', '授权并试运行'],
  en: ['Original text', 'Personal dictionary', 'Save refinement settings', 'Refinement settings saved.', 'Text to refine', 'Local trial', 'Final text preview', 'Auto-accept AI result', 'Authorize and run trial'],
  ja: ['原文入力', '個人辞書補正', '整形設定を保存', '整形設定を保存しました。', '補正するテキスト', 'ローカル試行', '最終テキストのプレビュー', 'AI結果の自動採用', '同意して試行'],
};

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.VOICE_BROWSER_CHANNEL,
  executablePath: process.env.VOICE_BROWSER_EXECUTABLE }); });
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
      window.gestureCueAttempts = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const cue = /voice-(success|failure).mp3/.exec(this.src)?.[1];
        const gesture = /gesture-(near|far|return|cancel).wav/.exec(this.src)?.[1];
        if (cue) window.voiceCueAttempts.push(cue);
        if (gesture) window.gestureCueAttempts.push(gesture);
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
  assert.equal(await page.title(), locale === 'zh' ? '语链' : 'Yulian');
}

async function ready(page, locale) {
  await button(page, labels[locale].edit).click({ trial: true });
  await checkPageLanguage(page, locale);
}

async function selectLocalDraft(page, locale) {
  const toggle=page.getByTestId('app-toolbar').locator('[aria-controls="device-rail"]');
  await toggle.click();
  await button(page.getByTestId('device-rail'), labels[locale].localDraft).click();
  await toggle.click();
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
  const target = button(page.getByTestId('app-toolbar'), t.openSettings);
  if (keyboard) await target.press('Enter');
  else await target.click();
  const dialog = role(page, 'dialog', t.settings);
  await role(dialog, 'heading', t.settings).waitFor();
  return dialog;
}

async function applyAddress(page, dialog, t, address = endpoint) {
  const change = button(dialog, addressLabels[Object.keys(labels).find(locale => labels[locale] === t)][0]);
  if (await change.isVisible()) await change.click();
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
  const pane = dialog.getByTestId('sheet-content');
  const close = button(dialog, t.close);
  const beforeScroll = await hitBox(close, width, height, 44);
  const scroll = await pane.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return { y: el.scrollTop, overflow: el.scrollWidth - el.clientWidth };
  });
  if (height < 450) assert.ok(scroll.y > 0, 'Settings scroll vertically in a short viewport');
  assert.ok(scroll.overflow <= 1, 'Settings have no horizontal overflow');
  assert.deepEqual(await hitBox(close, width, height, 44), beforeScroll, 'Close stays fixed when settings scroll');
  await checkDrawerBounds(page, dialog, 0, width >= 650 ? Math.min(height, 900) : height);
  await checkNoPageOverflow(page, width, height);
}

async function checkDrawerBounds(page, dialog, safeTop, safeBottom) {
  const drawer = dialog.getByTestId('settings-drawer');
  const drawerBox = await drawer.boundingBox();
  const toolbarBox = await page.getByTestId('app-toolbar').boundingBox();
  assert.equal(drawerBox.x, toolbarBox.x, 'Settings open at the left edge of the app');
  assert.ok(Math.abs(drawerBox.width - Math.min(toolbarBox.width * 0.8, 400)) <= 1,
    'Settings use 80% of the app width up to 400px');
  assert.ok(Math.abs(drawerBox.y - safeTop) <= 1, 'The drawer reaches the visible top');
  assert.ok(Math.abs(drawerBox.y + drawerBox.height - safeBottom) <= 1, 'The drawer reaches the visible bottom');
  const x = Math.floor(drawerBox.x + drawerBox.width / 2);
  const y = Math.ceil(safeBottom) - 2;
  assert.ok(await drawer.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), { x, y }),
    'The bottom of the drawer covers its left-side footprint');
  return drawerBox;
}

const pixelTolerance = 1;
const scrollBottomPadding = 12;
const surfaceBottomDivider = 1;

function withinPixel(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) <= pixelTolerance, label + ': ' + actual + ' vs ' + expected);
}

async function measureSettingsDrawer(dialog, lastItem) {
  await dialog.getByTestId('settings-drawer-surface').waitFor();
  await lastItem.waitFor();
  return dialog.evaluate((overlay, last) => {
    const drawer = overlay.querySelector('[data-testid="settings-drawer"]');
    const surface = drawer.querySelector('[data-testid="settings-drawer-surface"]');
    const pane = surface.querySelector('[data-testid="sheet-content"]');
    const scrollBody = pane.firstElementChild;
    const backdrop = overlay.querySelector('[data-testid="sheet-backdrop"]');
    // The web press target covers the modal; the adjacent SafeAreaView paints the app-sized scrim.
    const scrim = backdrop.nextElementSibling;
    const app = document.querySelector('[data-testid="app-toolbar"]').parentElement;
    const bounds = el => el.getBoundingClientRect().toJSON();
    const appBounds = bounds(app);
    const drawerBounds = bounds(drawer);
    const surfaceBounds = bounds(surface);
    const paneBounds = bounds(pane);
    const bodyBounds = bounds(scrollBody);
    const lastBounds = bounds(last);
    const lastStyle = getComputedStyle(last);
    const viewport = window.visualViewport;
    const visual = { top: viewport.offsetTop, bottom: viewport.offsetTop + viewport.height,
      left: viewport.offsetLeft, right: viewport.offsetLeft + viewport.width, scale: viewport.scale };
    const available = { top: Math.max(visual.top, appBounds.top), bottom: Math.min(visual.bottom, appBounds.bottom),
      left: Math.max(visual.left, appBounds.left), right: Math.min(visual.right, appBounds.right) };
    // Sample independently of the observed drawer so a short frame still probes its expected footprint.
    const leftX = Math.floor(available.left + Math.min((available.right - available.left) * 0.8, 400) / 2);
    const rightX = Math.floor(available.right - 4);
    const bottomY = Math.floor(available.bottom - 4);
    const hit = (x, y) => {
      const target = document.elementFromPoint(x, y);
      return { x, y, inDrawer: drawer.contains(target), inSurface: surface.contains(target),
        isBackdrop: backdrop.contains(target) };
    };
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const background = element => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = getComputedStyle(element).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    return {
      layoutViewport: { width: innerWidth, height: innerHeight }, visualViewport: visual, appFrame: appBounds, available,
      drawer: drawerBounds, railBackground: background(drawer), surface: surfaceBounds, surfaceBackground: background(surface),
      backdrop: bounds(backdrop), scrim: bounds(scrim), scrimBackground: background(scrim),
      scrollPane: paneBounds, scrollBody: bodyBounds, scrollPaddingBottom: parseFloat(getComputedStyle(scrollBody).paddingBottom),
      scrollTop: pane.scrollTop, maxScroll: pane.scrollHeight - pane.clientHeight, horizontalOverflow: pane.scrollWidth - pane.clientWidth,
      lastItem: { text: last.textContent.trim(), bounds: lastBounds, inScrollBody: scrollBody.contains(last),
        paddingTop: parseFloat(lastStyle.paddingTop), paddingBottom: parseFloat(lastStyle.paddingBottom),
        borderBottom: parseFloat(lastStyle.borderBottomWidth) },
      scrollTail: bodyBounds.bottom - lastBounds.bottom,
      paneTail: paneBounds.bottom - lastBounds.bottom,
      whiteTail: surfaceBounds.bottom - lastBounds.bottom,
      hits: { left: hit(leftX, bottomY), right: hit(rightX, bottomY) },
      outsideVisualViewport: {
        above: visual.top > 4 ? [hit(leftX, visual.top - 4), hit(rightX, visual.top - 4)] : [],
        below: visual.bottom + 4 < innerHeight ? [hit(leftX, visual.bottom + 4), hit(rightX, visual.bottom + 4)] : [],
      },
    };
  }, await lastItem.elementHandle());
}

function assertSettingsDrawerFrame(layout) {
  const { available, drawer, scrim, scrimBackground } = layout;
  withinPixel(drawer.left, available.left, 'The drawer starts at the available left edge');
  withinPixel(drawer.width, Math.min((available.right - available.left) * 0.8, 400), 'Drawer width');
  withinPixel(drawer.top, available.top, 'The drawer reaches the available top');
  withinPixel(drawer.bottom, available.bottom, 'The drawer reaches the available bottom');
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    withinPixel(scrim[edge], available[edge], 'Painted scrim ' + edge);
  }
  assert.ok(scrimBackground[3] > 0 && scrimBackground[3] < 255, 'The right-side scrim is translucent');
}

function assertSettingsDrawerHits({ hits }) {
  assert.ok(hits.left.inDrawer && !hits.left.isBackdrop, 'The bottom left hits the drawer');
  assert.ok(hits.right.isBackdrop && !hits.right.inDrawer, 'The bottom right hits the dismissing backdrop');
}

function assertSettingsScrolling(layout, state, position) {
  const { lastItem, scrollPane, scrollPaddingBottom, scrollTop, maxScroll, horizontalOverflow, scrollTail } = layout;
  assert.ok(lastItem.inScrollBody, 'The last effective item is inside the scroll body');
  assert.ok(horizontalOverflow <= pixelTolerance, 'Settings have no horizontal overflow');
  assert.equal(scrollPaddingBottom, scrollBottomPadding, 'Scroll body keeps its 12px bottom inset');
  withinPixel(scrollTail, scrollBottomPadding, 'Scroll tail from the last item border box');
  if (state === 'short') {
    assert.ok(maxScroll <= pixelTolerance, 'Short contents fit without internal scrolling');
    withinPixel(scrollTop, 0, 'Short contents start at the top');
  } else {
    assert.ok(maxScroll > pixelTolerance, 'Long contents scroll internally');
    withinPixel(layout.surface.bottom, layout.available.bottom, 'Long surface reaches the available bottom');
    if (position === 'top') withinPixel(scrollTop, 0, 'Long contents start at the top');
    if (position === 'end') withinPixel(scrollTop, maxScroll, 'Long contents reach the scroll end');
  }
  if (state === 'short' || position === 'end') {
    assert.ok(lastItem.bounds.top >= scrollPane.top - pixelTolerance, 'The whole last item is visible');
    withinPixel(layout.paneTail, scrollBottomPadding, 'Visible scroll tail');
  }
}

function assertSettingsWhiteTail({ whiteTail }) {
  // The last item's full border box includes its padding and touch area. Only the area below it counts.
  const limit = scrollBottomPadding + surfaceBottomDivider + pixelTolerance;
  assert.ok(whiteTail >= -pixelTolerance && whiteTail <= limit, 'White surface tail exceeds ' + limit + 'px: ' + whiteTail);
}

async function checkSettingsDrawerLayout(dialog, lastItem, { state, position, top = 0, bottom }) {
  const layout = await measureSettingsDrawer(dialog, lastItem);
  withinPixel(layout.available.top, top, 'Expected available top');
  withinPixel(layout.available.bottom, bottom, 'Expected available bottom');
  assertSettingsDrawerFrame(layout);
  assertSettingsDrawerHits(layout);
  assertSettingsScrolling(layout, state, position);
  assert.deepEqual(layout.surfaceBackground, [255, 255, 255, 255], 'Content surface is solid white');
  withinPixel(layout.surface.top, layout.drawer.top, 'Content surface starts at the top of the drawer');
  if (state === 'short' || position === 'end') assertSettingsWhiteTail(layout);
  if (state === 'short') {
    const [red, green, blue, alpha] = layout.railBackground;
    // Allow light tints across hues without hard-coding the production swatch.
    assert.ok(alpha === 255 && Math.min(red, green, blue) >= 192, 'The rail has a light, opaque background');
    assert.notDeepEqual(layout.railBackground, layout.surfaceBackground, 'The rail and white content surface have distinct fills');
    assert.ok(!layout.hits.left.inSurface, 'The bottom-left target is on the rail below the white surface');
  }
  return { ...layout, state, position };
}

async function checkSettingsDrawerDismissal(page, dialog, opener, { hits }, tap = false) {
  const click = point => tap ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y);
  await click(hits.left);
  assert.ok(await dialog.isVisible(), 'Clicking the bottom left keeps Settings open');
  await click(hits.right);
  await dialog.waitFor({ state: 'hidden' });
  await focused(opener);
}

async function checkSettingsDrawerNegativeControls(page, dialog, lastItem, baseline) {
  const tallWhite = await page.addStyleTag({ content: '[data-testid="settings-drawer-surface"] { min-height: 100% !important; }' });
  try {
    const layout = await measureSettingsDrawer(dialog, lastItem);
    assertSettingsDrawerFrame(layout);
    assertSettingsDrawerHits(layout);
    assertSettingsScrolling(layout, 'short');
    withinPixel(layout.surface.bottom, layout.drawer.bottom, 'The injected white surface is full height');
    assert.throws(() => assertSettingsWhiteTail(layout), /White surface tail exceeds/);
    await saveSettingsEvidence(page, '390x844-negative-full-white', { ...layout, expectedFailure: 'White surface tail' });
  } finally {
    await tallWhite.evaluate(el => el.remove());
  }

  const shortFrame = await page.addStyleTag({ content: '[data-testid="settings-drawer"] { height: ' + baseline.surface.height + 'px !important; }' });
  try {
    const layout = await measureSettingsDrawer(dialog, lastItem);
    assertSettingsScrolling(layout, 'short');
    assertSettingsWhiteTail(layout);
    assert.throws(() => assertSettingsDrawerFrame(layout), /drawer reaches the available bottom/);
    assert.throws(() => assertSettingsDrawerHits(layout), /bottom left hits the drawer/);
    assert.ok(layout.hits.left.isBackdrop && layout.hits.right.isBackdrop, 'The injected short frame exposes a horizontal backdrop strip');
    await saveSettingsEvidence(page, '390x844-negative-short-frame', { ...layout, expectedFailure: 'Drawer bottom edge and left hit' });
  } finally {
    await shortFrame.evaluate(el => el.remove());
  }
}

async function saveSettingsEvidence(page, name, measurements, directory = process.env.VOICE_SETTINGS_EVIDENCE_DIR) {
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  await page.screenshot({ path: resolve(directory, name + '.png'), animations: 'disabled' });
  writeFileSync(resolve(directory, name + '.json'), JSON.stringify(measurements, null, 2) + '\n');
}

function savePortraitEvidence(name, measurements) {
  const directory = process.env.VOICE_PORTRAIT_EVIDENCE_DIR;
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, name + '.json'), JSON.stringify(measurements, null, 2) + '\n');
}

test('Settings drawer docks to the left and restores its opening control', async () => {
  const width = 1280, height = 1000;
  await withPage([width, height], 'zh-CN', async page => {
    const t = labels.zh;
    await page.goto(origin);
    await ready(page, 'zh');
    const settingsEntry = button(page, t.openSettings);
    const dialog = await openSettings(page, t, true);
    const close = button(dialog, t.close);

    await focused(close);
    assert.equal(await dialog.getByTestId('input-destination').count(), 0);
    await checkSettingsGeometry(page, dialog, t, width, height);
    await page.keyboard.press('Shift+Tab');
    await focused(button(dialog, t.companyHelp));
    await page.keyboard.press('Tab');
    await focused(close);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await focused(settingsEntry);

    await settingsEntry.click();
    await focused(close);
    await button(dialog, t.companyHelp).click();
    await dialog.getByText(/连接 SO 公司局域网/).waitFor();
    await button(dialog, t.textTools).click();
    assert.equal(await role(dialog, 'combobox', '快速方案').inputValue(), 'raw');
    await button(dialog, t.devices).click();
    await role(dialog, 'heading', '局域网发现').waitFor();
    await dialog.getByText('尚未配置电脑', { exact: true }).waitFor();
    const unpaired = dialog.getByTestId('input-destination');
    const layout = await checkSettingsDrawerLayout(dialog, unpaired, { state: 'short', bottom: 900 });
    assert.deepEqual(layout.layoutViewport, { width, height });
    assert.equal(layout.visualViewport.bottom, height, 'Desktop background is below the app frame, inside the browser viewport');
    await checkNoPageOverflow(page, width, height);
    await saveSettingsEvidence(page, '1280x1000-unpaired', layout);
    await checkSettingsDrawerDismissal(page, dialog, settingsEntry, layout);
  });
});

for (const [width, height] of [[320, 568], [390, 844]]) {
  test('Settings drawer ends the preferences surface at the recognition language controls at ' + width + 'x' + height, async () => withPage([width, height], 'zh-CN', async page => {
    const t = labels.zh;
    await page.goto(origin);
    await ready(page, 'zh');
    const dialog = await openSettings(page, t);
    await button(dialog, t.preferences).click();
    const feedback = role(dialog, 'group', '输入反馈');
    assert.deepEqual(await feedback.getByRole('switch').evaluateAll(rows => rows.map(row => row.getAttribute('aria-label'))),
      ['方向文字', '识别提示音', '震动反馈', '远档双短震']);
    const farStyle = feedback.getByText('短震近档 / 长震远档', { exact: true });
    const audition = role(dialog, 'heading', '反馈试听');
    const [styleBox, auditionBox] = await Promise.all([farStyle.boundingBox(), audition.boundingBox()]);
    assert.ok(auditionBox.y >= styleBox.y + styleBox.height, 'Feedback audition follows the feedback controls');
    const last = dialog.getByTestId('speech-language-options');
    const lastFocus = role(last, 'radio', '中文');
    const close = button(dialog, t.close);
    const header = await hitBox(close, width, height, 44);
    const short = width === 390;
    const top = await checkSettingsDrawerLayout(dialog, last, short ? { state: 'short', bottom: height }
      : { state: 'long', position: 'top', bottom: height }).catch(async error => {
        if (process.env.VOICE_SETTINGS_EVIDENCE_DIR) await saveSettingsEvidence(page, width+'x'+height+'-preferences-failed',
          await measureSettingsDrawer(dialog, last), process.env.VOICE_SETTINGS_EVIDENCE_DIR);
        throw error;
      });
    if (short) await saveSettingsEvidence(page, '390x844-preferences', top,
      process.env.VOICE_PORTRAIT_EVIDENCE_DIR ?? process.env.VOICE_SETTINGS_EVIDENCE_DIR);
    await close.focus();
    await page.keyboard.press('Shift+Tab');
    await focused(lastFocus);
    const lastBox = await hitBox(lastFocus, width, height, 44);
    if (!short) {
      const pane = dialog.getByTestId('sheet-content');
      await page.mouse.move(lastBox.x + lastBox.width / 2, lastBox.y + lastBox.height / 2);
      await page.mouse.wheel(0, 100);
      await page.waitForFunction(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1, await pane.elementHandle());
    }
    const end = await checkSettingsDrawerLayout(dialog, last, short ? { state: 'short', bottom: height }
      : { state: 'long', position: 'end', bottom: height });
    assert.deepEqual(await close.boundingBox(), header);
    await page.keyboard.press('Tab');
    await focused(close);
    const haptics = role(dialog, 'switch', '震动反馈');
    await haptics.press('Space');
    await role(dialog, 'switch', '远档双短震').waitFor({ state: 'hidden' });
    await focused(haptics);
    await dialog.getByTestId('sheet-content').evaluate(el => { el.scrollTop = 0; });
    const hapticsOff = await checkSettingsDrawerLayout(dialog, last, short ? { state: 'short', bottom: height }
      : { state: 'long', position: 'top', bottom: height });
    await checkSettingsDrawerDismissal(page, dialog, button(page, t.openSettings), hapticsOff, true);
    savePortraitEvidence(width + 'x' + height + '-preferences-geometry', {
      top, end, hapticsOff, close: header, returnedFocus: t.openSettings,
    });
  }));
}

test('Settings drawer stays full height with short contents, scrolling and a reduced keyboard viewport', async () => {
  await withPage([390, 844], 'zh-CN', async page => {
    const t = labels.zh;
    await page.goto(origin);
    await ready(page, 'zh');
    const dialog = await openSettings(page, t);
    await applyAddress(page, dialog, t);
    await button(dialog, t.close).click();
    await dialog.waitFor({ state: 'hidden' });
    await openSettings(page, t);
    const pane = dialog.getByTestId('sheet-content');
    const close = button(dialog, t.close);
    const help = button(dialog, t.companyHelp);
    const opener = button(page, t.openSettings);
    assert.ok(await role(dialog, 'switch', t.authorize).isChecked());
    await hitBox(help, 390, 844, 44);
    const authorized = await checkSettingsDrawerLayout(dialog, help, { state: 'short', bottom: 844 });
    await saveSettingsEvidence(page, '390x844-authorized', authorized);
    await checkSettingsDrawerNegativeControls(page, dialog, help, authorized);

    await help.click();
    // The help card is the last item. Its padding is measured as part of the card.
    const lastHelpParagraph = dialog.getByText(/首次使用请授权麦克风/);
    const helpCard = lastHelpParagraph.locator('xpath=..');
    await lastHelpParagraph.waitFor();
    await page.setViewportSize({ width: 320, height: 568 });
    const header = await hitBox(close, 320, 568, 44);
    const expanded = await checkSettingsDrawerLayout(dialog, helpCard, { state: 'long', position: 'top', bottom: 568 });
    await saveSettingsEvidence(page, '320x568-expanded-top', { ...expanded, close: header });
    await pane.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const scrolled = await checkSettingsDrawerLayout(dialog, helpCard, { state: 'long', position: 'end', bottom: 568 });
    assert.deepEqual(await hitBox(close, 320, 568, 44), header, 'Close stays fixed at the end of the scroll');
    await saveSettingsEvidence(page, '320x568-expanded-end', { ...scrolled, close: header });

    await button(dialog, t.devices).click();
    await dialog.getByText('尚未配置电脑', { exact: true }).waitFor();
    const unpaired = dialog.getByTestId('input-destination');
    // The merged, empty computer list now fits at 568px. Keep a separate
    // shorter viewport to exercise scrolling on this very same page.
    const fits = await checkSettingsDrawerLayout(dialog, unpaired, { state: 'short', bottom: 568 });
    await saveSettingsEvidence(page, '320x568-long-to-unpaired', fits);
    await page.setViewportSize({ width: 320, height: 440 });
    await checkSettingsDrawerLayout(dialog, unpaired, { state: 'long', position: 'top', bottom: 440 });
    await pane.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const compactUnpaired = await checkSettingsDrawerLayout(dialog, unpaired, { state: 'long', position: 'end', bottom: 440 });
    await saveSettingsEvidence(page, '320x440-unpaired-end', compactUnpaired);
    await page.setViewportSize({ width: 390, height: 844 });
    const shortAgain = await checkSettingsDrawerLayout(dialog, unpaired, { state: 'short', bottom: 844 });
    await saveSettingsEvidence(page, '390x844-long-to-unpaired', shortAgain);
    await button(dialog, t.voiceSettings).click();
    if (await lastHelpParagraph.isVisible()) await help.click();

    await button(dialog, '更改地址').click();
    const input = role(dialog, 'textbox', t.address);
    await focused(input);
    // Simulate the keyboard through VisualViewport with a live focused field, leaving innerHeight unchanged.
    await page.evaluate(() => {
      Object.defineProperties(window.visualViewport, {
        height: { configurable: true, get: () => 254 },
        offsetTop: { configurable: true, get: () => 18 },
      });
      window.visualViewport.dispatchEvent(new Event('resize'));
    });
    try {
      await page.waitForFunction(element => {
        const inputBox = element.getBoundingClientRect();
        const contentBox = element.closest('[data-testid="sheet-content"]').getBoundingClientRect();
        return element === document.activeElement && contentBox.bottom <= 273 &&
          inputBox.top >= contentBox.top - 1 && inputBox.bottom <= contentBox.bottom + 1;
      }, await input.elementHandle());
      const temporaryAddress = 'wss://temporary.example/stream';
      await input.fill(temporaryAddress);
      assert.equal(await input.inputValue(), temporaryAddress);
      const keyboard = await checkSettingsDrawerLayout(dialog, help, { state: 'long', top: 18, bottom: 272 });
      assert.deepEqual(keyboard.layoutViewport, { width: 390, height: 844 });
      assert.equal(keyboard.visualViewport.top, 18);
      assert.equal(keyboard.visualViewport.bottom, 272);
      for (const hits of Object.values(keyboard.outsideVisualViewport)) {
        assert.equal(hits.length, 2);
        assert.ok(hits.every(hit => !hit.inDrawer && !hit.isBackdrop), 'Settings and its backdrop stay outside the occluded viewport area');
      }
      const field = await input.boundingBox();
      assert.ok(field.y >= keyboard.scrollPane.top - 1 && field.y + field.height <= keyboard.scrollPane.bottom + 1,
        'The focused field stays fully visible after typing');
      const closeBox = await hitBox(close, 390, 272, 44);
      await saveSettingsEvidence(page, '390x844-simulated-keyboard', { ...keyboard, field, close: closeBox });
      await button(dialog, t.apply).click({ trial: true });
      await close.click();
      await dialog.waitFor({ state: 'hidden' });
      await focused(opener);
    } finally {
      await page.evaluate(() => {
        delete window.visualViewport.height;
        delete window.visualViewport.offsetTop;
        window.visualViewport.dispatchEvent(new Event('resize'));
      });
    }
    await openSettings(page, t);
    assert.equal(await page.getByTestId('active-asr-address').textContent(), endpoint);
    assert.ok(await role(dialog, 'switch', t.authorize).isChecked());
    const restored = await checkSettingsDrawerLayout(dialog, help, { state: 'short', bottom: 844 });
    await checkSettingsDrawerDismissal(page, dialog, opener, restored);
    savePortraitEvidence('voice-drawer-geometry', { authorized, expanded, scrolled, compactUnpaired, shortAgain, restored });
  });
});

test('Settings drawer shows one paired computer in landscape with a right-side dismissal target', async () => {
  await withPage([844, 390], 'zh-CN', async page => {
    const requests = [];
    await page.route('**/voice-input/receiver/**', async route => {
      const action = new URL(route.request().url()).pathname.split('/').at(-1);
      requests.push(action);
      if (action !== 'binding') return route.abort();
      await route.fulfill({ json: {
        state: 'ACTIVE', pairingEpoch: 'paired-layout-fixture', targetDeviceId: 'layout-fixture',
        address: 'receiver.layout.invalid:8443', deviceName: '布局验收电脑',
        online: true, receiveReady: true, applyReady: true, target: null,
        capabilities: { directFocusedInput: true, focusedInputCaptureV1: true },
      } });
    });
    await page.goto(origin);
    await ready(page, 'zh');
    const t = labels.zh;
    const dialog = await openSettings(page, t);
    await button(dialog, t.devices).click();
    const computer = dialog.getByTestId('configured-computer');
    const name = computer.getByTestId('computer-row-name');
    const address = computer.getByTestId('computer-row-address');
    await address.waitFor();
    assert.equal(await name.innerText(), '布局验收电脑');
    assert.equal(await address.innerText(), 'receiver.layout.invalid:8443');
    assert.equal((await computer.innerText()).replace(/\s+/g, ''), '布局验收电脑receiver.layout.invalid:8443');
    const [nameBox, addressBox] = await Promise.all([name.boundingBox(), address.boundingBox()]);
    assert.ok(nameBox.x + nameBox.width <= addressBox.x &&
      Math.min(nameBox.y + nameBox.height, addressBox.y + addressBox.height) > Math.max(nameBox.y, addressBox.y));
    assert.equal(await computer.count(), 1);
    await computer.getByRole('radio', {name:/^布局验收电脑 · receiver[.]layout[.]invalid:8443 · 在线/, checked:true}).waitFor();
    const online = computer.getByTestId('configured-computer-icon').and(computer.locator('[data-status="online"]'));
    await online.waitFor();
    assert.match(await online.locator('img').getAttribute('src'), /computer-check[.]png/);
    assert.equal(await online.getAttribute('aria-hidden'), 'true');
    assert.equal(await computer.getByRole('img').count(), 0);
    assert.equal(await computer.getByText('录音时检查输入框', { exact: true }).count(), 0);
    const pane = dialog.getByTestId('sheet-content');
    await pane.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const last = dialog.getByTestId('input-checks').getByRole('button').last();
    const layout = await checkSettingsDrawerLayout(dialog, last, { state: 'long', position:'end', bottom: 390 });
    await saveSettingsEvidence(page, '844x390-paired', layout);
    await checkSettingsDrawerDismissal(page, dialog, button(page, t.openSettings), layout, true);
    assert.ok(requests.length > 0 && requests.every(action => action === 'binding'));
  });
});

const asrDirectoryPath = '/voice-input/asr-discovery.json';
const asrHealthPath = '/voice-input/asr-health.json';
const asrPrimary = { name: '夹具主服务', endpoint: 'wss://primary.asr-fixture.invalid/stream' };
const asrBackup = { name: '夹具旧版服务', endpoint: 'https://backup.asr-fixture.invalid/recognize' };
const asrManual = 'https://manual.asr-fixture.invalid/recognize';
const asrSaved = 'wss://saved.asr-fixture.invalid/stream';
const legacyProtocol = 'HTTPS /recognize · 无法用于实时听写';
const legacyBlocked = '此地址只支持录音后转写，请在语音服务中配置 WSS 实时识别地址';
const asrCopy = {
  find: '自动查找', cancel: '取消查找', change: '更改地址', searching: '正在查找识别服务…',
  filled: '已填入地址。请核对后应用。', choices: '找到多个识别服务，请选择。', empty: /^没有找到识别服务/,
  unavailable: '识别服务目录暂不可用。可重试或手动填写地址。',
  timeout: '查找识别服务超时。可重试或手动填写地址。', cancelled: '已取消查找。',
};

const directoryReply = (...services) => ({ json: { version: 1, services } });
const healthReply = (service, overrides = {}) => ({
  json: { version: 1, service: 'voice-input-asr', ready: true, endpoint: service.endpoint, ...overrides },
});
const healthUrl = service => new URL(asrHealthPath, service.endpoint.replace(/^wss:/, 'https:')).href;
const asrStatus = (dialog, message) => dialog.getByRole('status').and(dialog.getByText(message, { exact: true }));
const asrChoice = (dialog, service) => dialog.getByRole('button').filter({
  has: dialog.page().getByText(service.endpoint, { exact: true }),
});

async function installAsrDiscoveryFixture(page) {
  const fixture = { directory: directoryReply(), health: new Map(), requests: [] };
  await page.addInitScript(({ directoryPath, healthPath }) => {
    const fetch = window.fetch;
    window.asrFixtureFetches = [];
    window.fetch = async function (input, options) {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname !== directoryPath && url.pathname !== healthPath) return fetch.call(this, input, options);
      const request = new Request(input, options);
      const observed = { url: url.href, credentials: request.credentials, redirect: request.redirect,
        aborted: request.signal.aborted, settled: false };
      window.asrFixtureFetches.push(observed);
      request.signal.addEventListener('abort', () => { observed.aborted = true; }, { once: true });
      try {
        return await fetch.call(this, input, options);
      } finally {
        observed.settled = true;
      }
    };
  }, { directoryPath: asrDirectoryPath, healthPath: asrHealthPath });
  async function respond(route, reply, headers = {}) {
    const request = route.request();
    fixture.requests.push({ url: request.url(), method: request.method(), body: request.postData(),
      cookie: await request.headerValue('cookie'), authorization: await request.headerValue('authorization') });
    if (typeof reply === 'function') return reply(route, headers);
    if (reply.abort) return route.abort(reply.abort);
    return route.fulfill({ ...reply, headers: { ...headers, ...reply.headers } });
  }
  await page.route(url => url.origin === origin && url.pathname === asrDirectoryPath,
    route => respond(route, fixture.directory));
  await page.route(url => url.protocol === 'https:' && url.hostname.endsWith('.asr-fixture.invalid') && url.pathname === asrHealthPath,
    route => respond(route, fixture.health.get(route.request().url()) ?? { status: 404 }, {
      'access-control-allow-origin': origin, 'cross-origin-resource-policy': 'cross-origin',
    }));
  return fixture;
}

function holdAsrReply(reply) {
  const gate = Promise.withResolvers();
  const finished = Promise.withResolvers();
  return {
    release: gate.resolve,
    finished: finished.promise,
    async respond(route, headers) {
      try {
        await gate.promise;
        await route.fulfill({ ...reply, headers });
      } catch (error) {
        // Chromium may dispose of an intercepted request after its AbortSignal fires.
        if (!/target.*closed|invalid interception|already handled/i.test(error.message)) throw error;
      } finally {
        finished.resolve();
      }
    },
  };
}

async function checkAsrRequests(page, fixture, candidates, directoryCount) {
  const directory = origin + asrDirectoryPath;
  assert.equal(fixture.requests.filter(request => request.url === directory).length, directoryCount);
  const health = fixture.requests.filter(request => request.url !== directory);
  assert.deepEqual(health.map(request => request.url).sort(), candidates.map(healthUrl).sort());
  for (const request of fixture.requests) {
    assert.deepEqual([request.method, request.body, request.cookie, request.authorization], ['GET', null, null, null]);
  }
  const observed = (await page.evaluate(() => window.asrFixtureFetches)).filter(fetch => fetch.url !== directory);
  assert.equal(observed.length, candidates.length);
  for (const fetch of observed) assert.deepEqual([fetch.credentials, fetch.redirect], ['omit', 'error']);
  return fixture.requests;
}

async function checkAsrSaved(page, dialog, expected, authorized, t = labels.zh) {
  assert.equal(await page.getByTestId('active-asr-address').textContent(), expected);
  assert.equal(await role(dialog, 'switch', t.authorize).isChecked(), authorized);
}

async function reopenAsrSettings(page, dialog) {
  await button(dialog, labels.zh.close).click();
  await dialog.waitFor({ state: 'hidden' });
  return openSettings(page, labels.zh);
}

async function saveAsrEvidence(page, name, measurements) {
  const directory = process.env.VOICE_ASR_EVIDENCE_DIR;
  if (directory) await saveSettingsEvidence(page, name, measurements, directory);
}

test('ASR discovery validates a single draft, deduplicates choices, and saves only after explicit actions', async () =>
  withPage([390, 844], 'zh-CN', async page => {
    const t = labels.zh;
    const fixture = await installAsrDiscoveryFixture(page);
    const duplicate = { name: '夹具重复项', endpoint: asrPrimary.endpoint };
    fixture.health.set(healthUrl(asrPrimary), healthReply(asrPrimary));
    fixture.health.set(healthUrl(asrBackup), healthReply(asrBackup));
    fixture.directory = directoryReply(asrPrimary);
    await page.goto(origin);
    await ready(page, 'zh');
    const dialog = await openSettings(page, t);
    await applyAddress(page, dialog, t, asrSaved);
    await reopenAsrSettings(page, dialog);
    const address = role(dialog, 'textbox', t.address);
    const authorization = role(dialog, 'switch', t.authorize);
    const find = button(dialog, asrCopy.find);
    const help = button(dialog, t.companyHelp);
    const heading = await role(dialog, 'heading', t.service).boundingBox();
    const findBox = await hitBox(find, 390, 844, 44);
    const savedBox = await button(dialog, asrCopy.change).boundingBox();
    assert.ok(findBox.x >= heading.x + heading.width - 1 && findBox.y <= heading.y);
    assert.ok(savedBox.y >= findBox.y + findBox.height, 'Discovery sits beside the heading above the inline address');
    const before = await checkSettingsDrawerLayout(dialog, help, { state: 'short', bottom: 844 });
    await saveAsrEvidence(page, '01-authorized-short', { ...before, saved: asrSaved, authorized: true });
    await checkSettingsDrawerDismissal(page, dialog, button(page, t.openSettings), before, true);
    await openSettings(page, t);
    await find.click();
    await asrStatus(dialog, asrCopy.filled).waitFor();
    assert.equal(await address.inputValue(), asrPrimary.endpoint);
    await checkAsrSaved(page, dialog, asrSaved, true);
    const draft = await checkSettingsDrawerLayout(dialog, help, { state: 'short', bottom: 844 });
    const singleRequests = await checkAsrRequests(page, fixture, [asrPrimary], 1);
    await saveAsrEvidence(page, '02-single-draft', { ...draft, draft: asrPrimary.endpoint,
      saved: asrSaved, authorized: true, requests: singleRequests });

    await address.fill(asrManual);
    fixture.directory = directoryReply(asrPrimary, duplicate, asrBackup);
    await find.click();
    await asrStatus(dialog, asrCopy.choices).waitFor();
    for (const service of [asrPrimary, asrBackup]) {
      const choice = asrChoice(dialog, service);
      assert.equal(await choice.count(), 1);
      await choice.getByText(service.name, { exact: true }).waitFor();
    }
    assert.equal(await dialog.getByText(duplicate.name, { exact: true }).count(), 0);
    await asrChoice(dialog, asrBackup).click();
    assert.equal(await address.inputValue(), asrBackup.endpoint);
    assert.equal(await asrChoice(dialog, asrBackup).getAttribute('aria-pressed'), 'true');
    await checkAsrSaved(page, dialog, asrSaved, true);
    const requests = await checkAsrRequests(page, fixture, [asrPrimary, asrPrimary, asrBackup], 2);
    await saveAsrEvidence(page, '03-deduplicated-choice', { directory: [asrPrimary, duplicate, asrBackup],
      selected: asrBackup.endpoint, saved: asrSaved, authorized: true, requests });

    await button(dialog, t.apply).click();
    await checkAsrSaved(page, dialog, asrBackup.endpoint, false);
    await dialog.getByTestId('asr-protocol').getByText(legacyProtocol, { exact: true }).waitFor();
    await dialog.getByText(legacyBlocked, { exact: true }).waitFor();
    assert.ok(await authorization.isDisabled(), 'Discovered legacy metadata cannot receive a new grant');
    await saveAsrEvidence(page, '04-applied-legacy-incompatible', { saved: asrBackup.endpoint, authorized: false });
    await page.reload();
    await ready(page, 'zh');
    await openSettings(page, t);
    await checkAsrSaved(page, dialog, asrBackup.endpoint, false);
    assert.ok(await authorization.isDisabled());

    await button(dialog, asrCopy.change).click();
    await address.fill(asrPrimary.endpoint);
    await button(dialog, t.apply).click();
    await checkAsrSaved(page, dialog, asrPrimary.endpoint, false);
    await authorization.click();
    await checkAsrSaved(page, dialog, asrPrimary.endpoint, true);
    await page.reload();
    await ready(page, 'zh');
    await openSettings(page, t);
    await checkAsrSaved(page, dialog, asrPrimary.endpoint, true);
    await saveAsrEvidence(page, '05-explicit-authorization-readback', { saved: asrPrimary.endpoint, authorized: true });
  }));

test('ASR address clears only after explicit removal and preserves the saved grant on failure or cancel', async () =>
  withPage([390, 844], 'en-US', async page => {
    const t = labels.en;
    await page.goto(origin);
    await ready(page, 'en');
    const dialog = await openSettings(page, t);
    const change = button(dialog, addressLabels.en[0]);
    const clear = button(dialog, t.clearAddress);
    const remove = button(dialog, 'Remove address');
    const address = role(dialog, 'textbox', t.address);
    await applyAddress(page, dialog, t, asrSaved);
    const savedBox = await change.boundingBox();

    await clear.click();
    await focused(address);
    const draftBox = await address.boundingBox();
    withinPixel(draftBox.y, savedBox.y, 'The address edits in place');
    assert.equal(await address.inputValue(), '');
    assert.equal(await clear.isEnabled(), false);
    assert.equal(await button(dialog, t.apply).count(), 0);
    await checkAsrSaved(page, dialog, asrSaved, true, t);
    await button(dialog, t.cancel).click();
    await focused(change);
    await checkAsrSaved(page, dialog, asrSaved, true, t);

    await change.click();
    await button(dialog, t.apply).click();
    await checkAsrSaved(page, dialog, asrSaved, true, t);
    await clear.click();
    await page.evaluate(() => { window.failNextSettingsWrite = true; });
    await remove.click();
    await alert(dialog, t.writeFailed).waitFor();
    await checkAsrSaved(page, dialog, asrSaved, true, t);
    assert.equal(await address.inputValue(), '');

    await remove.click();
    await asrStatus(dialog, 'Address removed.').waitFor();
    await focused(change);
    await page.reload();
    await ready(page, 'en');
    await openSettings(page, t);
    assert.equal(await page.getByTestId('active-asr-address').count(), 0);
    assert.equal(await role(dialog, 'switch', t.authorize).count(), 0);
    assert.equal(await clear.isEnabled(), false);
    await change.click();
    await address.fill(asrSaved);
    await button(dialog, t.apply).click();
    await checkAsrSaved(page, dialog, asrSaved, false, t);
  }));

test('ASR preview parity keeps real routes and opens the separate text model selector', async () =>
  withPage([320, 390], 'zh-CN', async page => {
    const t = labels.zh;
    const advancedLabel = '高级选项（语音识别）';
    await page.goto(origin);
    await ready(page, 'zh');
    const dialog = await openSettings(page, t);
    const opener = button(dialog, addressLabels.zh[0]);
    const address = role(dialog, 'textbox', t.address);
    const advanced = button(dialog, advancedLabel);
    const protocol = dialog.getByTestId('asr-protocol');
    const language = dialog.getByTestId('asr-language-options');
    const configure = button(dialog, '去配置文字整理模型');
    const model = role(dialog, 'combobox', '模型服务');
    assert.equal(await protocol.textContent(), '在线听写需要 WSS 实时识别地址。');
    await saveAsrEvidence(page, '15-asr-unconfigured', { protocol: await protocol.textContent() });
    await opener.click();
    for (const value of ['wss://asr.example.invalid:0/ws', 'wss://asr..example.invalid/ws', 'wss://-asr.example.invalid/ws']) {
      await address.fill(value);
      await address.press('Enter');
      await alert(dialog, '识别服务地址格式有误，请检查主机名和端口。').waitFor();
      await focused(address);
      assert.equal(await address.getAttribute('aria-invalid'), 'true');
      assert.equal(await page.getByTestId('active-asr-address').count(), 0);
    }
    await address.fill('wss://asr.example.invalid/ws');
    assert.equal(await protocol.textContent(), 'WSS · 实时转写');
    await address.fill(asrManual);
    assert.equal(await protocol.textContent(), legacyProtocol);
    await address.fill(asrSaved);
    assert.equal(await protocol.textContent(), 'WSS · 实时转写');
    await address.press('Enter');
    const saved = asrStatus(dialog, '地址已应用。');
    await saved.waitFor();
    assert.ok(await saved.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const pane = el.closest('[data-testid="sheet-content"]').getBoundingClientRect();
      return bounds.top >= pane.top && bounds.bottom <= pane.bottom;
    }), 'Keyboard save confirmation is visible inside the short drawer');
    await checkAsrSaved(page, dialog, asrSaved, false);
    await saveAsrEvidence(page, '16-asr-keyboard-save', { saved: asrSaved, authorized: false });
    await role(dialog, 'switch', t.authorize).click();

    await advanced.click();
    assert.equal(await advanced.getAttribute('aria-expanded'), 'true');
    assert.equal(await dialog.getByText('识别模型由语音服务部署决定。', { exact: true }).count(), 1);
    await role(language, 'radio', 'English').click();
    await button(dialog, t.cancel).click();
    await asrStatus(dialog, '未保存的语音设置已放弃。').waitFor();
    assert.equal(await role(language, 'radio', '中文').getAttribute('aria-checked'), 'true');
    await role(language, 'radio', 'English').click();
    await button(dialog, '保存设置').click();
    await asrStatus(dialog, '语音设置已保存。').waitFor();
    await advanced.click();

    await configure.click();
    await focused(model);
    await page.waitForFunction(() => {
      const el = document.activeElement;
      const pane = el?.closest('[data-testid="sheet-content"]')?.getBoundingClientRect();
      if (!pane || el.tagName !== 'SELECT') return false;
      const bounds = el.getBoundingClientRect();
      return bounds.top >= pane.top - 1 && bounds.bottom <= pane.bottom + 1;
    });
    await saveAsrEvidence(page, '17-text-model-link-focus', { saved: asrSaved, authorized: true, focused: '模型服务' });
    await button(dialog, t.voiceSettings).click();
    await checkAsrSaved(page, dialog, asrSaved, true);
    await advanced.click();
    assert.equal(await role(language, 'radio', 'English').getAttribute('aria-checked'), 'true');
    await button(dialog, t.textTools).click();
    assert.equal(await model.count(), 0, 'Ordinary text tools tab opens at its default state');
    await dialog.getByTestId('segment-review-open').click();
    await dialog.getByText('暂无可修复的语音文字', { exact: true }).waitFor();
    await button(dialog, '返回文字整理').click();
    await dialog.getByTestId('segment-review-open').waitFor();
    await button(dialog, t.close).click();
    await focused(button(page, t.openSettings));
  }));

test('ASR discovery rejects a same-origin route mismatch, unrelated service, redirect and failed HTTPS connection', async () =>
  withPage([390, 844], 'zh-CN', async page => {
    const t = labels.zh;
    const fixture = await installAsrDiscoveryFixture(page);
    const mismatch = { name: '夹具路径不匹配', endpoint: 'wss://wrong-route.asr-fixture.invalid:18443/stream' };
    const unrelated = { name: '夹具文字整理服务', endpoint: 'https://text.asr-fixture.invalid/recognize' };
    const unready = { name: '夹具尚未就绪服务', endpoint: 'https://unready.asr-fixture.invalid/recognize' };
    const redirect = { name: '夹具重定向服务', endpoint: 'https://redirect.asr-fixture.invalid/recognize' };
    const failed = { name: '夹具连接失败服务', endpoint: 'https://failed.asr-fixture.invalid/recognize' };
    fixture.health.set(healthUrl(mismatch), healthReply(mismatch, { endpoint: mismatch.endpoint.replace('/stream', '/other') }));
    fixture.health.set(healthUrl(unrelated), healthReply(unrelated, { service: 'voice-input-text' }));
    fixture.health.set(healthUrl(unready), healthReply(unready, { ready: false }));
    fixture.health.set(healthUrl(redirect), { status: 302, headers: { location: healthUrl(asrPrimary) } });
    fixture.health.set(healthUrl(failed), { abort: 'failed' });
    fixture.health.set(healthUrl(asrPrimary), healthReply(asrPrimary));
    const rejected = [mismatch, unrelated, unready, redirect, failed];
    fixture.directory = directoryReply(...rejected, asrPrimary);
    await page.goto(origin);
    await ready(page, 'zh');
    const dialog = await openSettings(page, t);
    const address = role(dialog, 'textbox', t.address);
    const find = button(dialog, asrCopy.find);
    await find.click();
    await asrStatus(dialog, asrCopy.filled).waitFor();
    assert.equal(await address.inputValue(), asrPrimary.endpoint);
    assert.equal(await page.getByTestId('active-asr-address').count(), 0);
    assert.equal(await role(dialog, 'switch', t.authorize).count(), 0);
    fixture.directory = directoryReply(...rejected);
    await address.fill(asrManual);
    await find.click();
    await asrStatus(dialog, asrCopy.empty).waitFor();
    assert.equal(await address.inputValue(), asrManual);
    for (const service of rejected) assert.equal(await asrChoice(dialog, service).count(), 0);
    await button(dialog, t.apply).click({ trial: true });
    const requests = await checkAsrRequests(page, fixture, [...rejected, asrPrimary, ...rejected], 2);
    await saveAsrEvidence(page, '06-rejected-candidates', { directory: rejected, draft: asrManual, requests });
  }));

test('ASR discovery distinguishes an empty directory from a directory failure and leaves manual entry available', async () =>
  withPage([390, 844], 'zh-CN', async page => {
    const t = labels.zh;
    const fixture = await installAsrDiscoveryFixture(page);
    await page.goto(origin);
    await ready(page, 'zh');
    const dialog = await openSettings(page, t);
    const find = button(dialog, asrCopy.find);
    for (const [name, reply, message] of [
      ['07-empty-directory', directoryReply(), asrCopy.empty],
      ['08-directory-failure', { status: 503 }, asrCopy.unavailable],
    ]) {
      fixture.directory = reply;
      await find.click();
      await asrStatus(dialog, message).waitFor();
      await button(dialog, asrCopy.change).waitFor();
      assert.equal(await role(dialog, 'textbox', t.address).count(), 0);
      await saveAsrEvidence(page, name, { reply, requests: fixture.requests });
    }
    await checkAsrRequests(page, fixture, [], 2);
    await button(dialog, asrCopy.change).click();
    await role(dialog, 'textbox', t.address).fill(asrManual);
    await button(dialog, t.apply).click({ trial: true });
  }));

for (const stage of ['directory', 'health']) {
  test('ASR discovery reports a timeout with pending ' + stage + ' and can retry', async () =>
    withPage([390, 844], 'zh-CN', async page => {
      const t = labels.zh;
      const fixture = await installAsrDiscoveryFixture(page);
      fixture.directory = directoryReply(asrPrimary);
      fixture.health.set(healthUrl(asrPrimary), healthReply(asrPrimary));
      const held = holdAsrReply(stage === 'directory' ? fixture.directory : healthReply(asrPrimary));
      if (stage === 'directory') fixture.directory = held.respond;
      else fixture.health.set(healthUrl(asrPrimary), held.respond);
      try {
        await page.goto(origin);
        await ready(page, 'zh');
        const dialog = await openSettings(page, t);
        const pendingUrl = stage === 'directory' ? origin + asrDirectoryPath : healthUrl(asrPrimary);
        await Promise.all([page.waitForRequest(pendingUrl), button(dialog, asrCopy.find).click()]);
        await asrStatus(dialog, asrCopy.searching).waitFor();
        await asrStatus(dialog, asrCopy.timeout).waitFor({ timeout: 16_000 });
        held.release();
        await held.finished;
        const pending = await page.evaluate(url => window.asrFixtureFetches.find(fetch => fetch.url === url), pendingUrl);
        assert.ok(pending.aborted, 'The timed-out request was aborted');
        await button(dialog, asrCopy.change).waitFor();
        assert.equal(await role(dialog, 'textbox', t.address).count(), 0);
        const requests = await checkAsrRequests(page, fixture, stage === 'directory' ? [] : [asrPrimary], 1);
        await saveAsrEvidence(page, '09-timeout-' + stage, { stage, pending, requests });

        fixture.directory = directoryReply(asrBackup);
        fixture.health.set(healthUrl(asrBackup), healthReply(asrBackup));
        await button(dialog, asrCopy.find).click();
        await asrStatus(dialog, asrCopy.filled).waitFor();
        assert.equal(await role(dialog, 'textbox', t.address).inputValue(), asrBackup.endpoint);
      } finally {
        held.release();
      }
    }));
}

for (const action of ['cancel', 'close', 'escape', 'manual']) {
  test('ASR discovery discards the pending reply after ' + action + ' and preserves saved data', async () =>
    withPage([390, 844], 'zh-CN', async page => {
      const t = labels.zh;
      const fixture = await installAsrDiscoveryFixture(page);
      fixture.directory = directoryReply(asrPrimary);
      const held = holdAsrReply(healthReply(asrPrimary));
      fixture.health.set(healthUrl(asrPrimary), held.respond);
      fixture.health.set(healthUrl(asrBackup), healthReply(asrBackup));
      try {
        await page.goto(origin);
        await ready(page, 'zh');
        await button(page, t.edit).click();
        await role(page, 'textbox', t.source).fill(source);
        await button(page, t.save).click();
        await checkClipboard(page, t);
        const dialog = await openSettings(page, t);
        const address = role(dialog, 'textbox', t.address);
        const opener = button(page, t.openSettings);
        await applyAddress(page, dialog, t, asrSaved);
        await reopenAsrSettings(page, dialog);
        await checkAsrSaved(page, dialog, asrSaved, true);
        await Promise.all([page.waitForRequest(healthUrl(asrPrimary)), button(dialog, asrCopy.find).click()]);
        await asrStatus(dialog, asrCopy.searching).waitFor();
        await saveAsrEvidence(page, '10-searching-' + action, { saved: asrSaved, authorized: true, requests: fixture.requests });

        if (action === 'cancel') await button(dialog, asrCopy.cancel).click();
        if (action === 'close') await button(dialog, t.close).click();
        if (action === 'escape') await page.keyboard.press('Escape');
        if (action === 'manual') {
          // Opening the editor must cancel even before it receives any input.
          await button(dialog, asrCopy.change).click();
          await focused(address);
        }
        if (action === 'close' || action === 'escape') {
          await dialog.waitFor({ state: 'hidden' });
          await focused(opener);
        }
        held.release();
        await held.finished;
        await page.waitForFunction(url => window.asrFixtureFetches.some(fetch => fetch.url === url && fetch.settled), healthUrl(asrPrimary));
        const pending = await page.evaluate(url => window.asrFixtureFetches.find(fetch => fetch.url === url), healthUrl(asrPrimary));
        assert.ok(pending.aborted, 'The abandoned health check was aborted');
        if (action === 'close' || action === 'escape') {
          await checkClipboard(page, t);
          await saveAsrEvidence(page, '11-after-' + action, { returnedFocus: t.openSettings, draftPreserved: true, pending });
          await openSettings(page, t);
        }
        if (action === 'cancel') await asrStatus(dialog, asrCopy.cancelled).waitFor();
        await button(dialog, asrCopy.find).waitFor();
        for (const message of [asrCopy.searching, asrCopy.filled, asrCopy.choices, asrCopy.empty, asrCopy.unavailable, asrCopy.timeout]) {
          assert.equal(await asrStatus(dialog, message).count(), 0);
        }
        if (action === 'manual') {
          assert.equal(await address.inputValue(), asrSaved);
          await address.fill(asrManual);
          assert.equal(await address.inputValue(), asrManual);
        } else {
          assert.equal(await address.count(), 0);
        }
        await checkAsrSaved(page, dialog, asrSaved, true);
        if (action === 'cancel' || action === 'manual') {
          await saveAsrEvidence(page, '11-after-' + action, { saved: asrSaved, authorized: true, pending,
            ...(action === 'manual' && { manualDraft: asrManual }) });
        }

        fixture.directory = directoryReply(asrBackup);
        await button(dialog, asrCopy.find).click();
        await asrStatus(dialog, asrCopy.filled).waitFor();
        assert.equal(await address.inputValue(), asrBackup.endpoint);
        await checkAsrSaved(page, dialog, asrSaved, true);
        await checkAsrRequests(page, fixture, [asrPrimary, asrBackup], 2);
        await saveAsrEvidence(page, '12-retry-' + action, { draft: asrBackup.endpoint, saved: asrSaved, authorized: true });
        await page.reload();
        await ready(page, 'zh');
        await checkClipboard(page, t);
        await openSettings(page, t);
        await checkAsrSaved(page, dialog, asrSaved, true);
        assert.equal(await address.count(), 0);
        await saveAsrEvidence(page, '12-retry-readback-' + action, { saved: asrSaved, authorized: true, draftPreserved: true });
      } finally {
        held.release();
      }
    }));
}

test('ASR discovery long results scroll inside the drawer with a fixed close control and restored focus', async () =>
  withPage([320, 568], 'zh-CN', async page => {
    const t = labels.zh;
    const fixture = await installAsrDiscoveryFixture(page);
    const services = Array.from({ length: 10 }, (_, index) => {
      const number = String(index + 1).padStart(2, '0');
      return { name: '夹具服务 ' + number, endpoint: 'wss://service-' + number + '.asr-fixture.invalid/stream' };
    });
    fixture.directory = directoryReply(...services);
    for (const service of services) fixture.health.set(healthUrl(service), healthReply(service));
    await page.goto(origin);
    await ready(page, 'zh');
    const dialog = await openSettings(page, t);
    await applyAddress(page, dialog, t, asrSaved);
    await reopenAsrSettings(page, dialog);
    const pane = dialog.getByTestId('sheet-content');
    const close = button(dialog, t.close);
    const help = button(dialog, t.companyHelp);
    const opener = button(page, t.openSettings);
    const header = await hitBox(close, 320, 568, 44);
    await button(dialog, asrCopy.find).click();
    await asrStatus(dialog, asrCopy.choices).waitFor();
    const requests = await checkAsrRequests(page, fixture, services, 1);
    const top = await checkSettingsDrawerLayout(dialog, help, { state: 'long', position: 'top', bottom: 568 });
    await saveAsrEvidence(page, '13-long-results-top', { ...top, close: header, requests });
    const last = asrChoice(dialog, services.at(-1));
    await last.scrollIntoViewIfNeeded();
    await hitBox(last, 320, 568, 44);
    await last.click();
    assert.equal(await role(dialog, 'textbox', t.address).inputValue(), services.at(-1).endpoint);
    await button(dialog, t.apply).click({ trial: true });
    await pane.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const end = await checkSettingsDrawerLayout(dialog, help, { state: 'long', position: 'end', bottom: 568 });
    assert.deepEqual(await hitBox(close, 320, 568, 44), header, 'Close stays fixed while results scroll');
    await saveAsrEvidence(page, '14-long-results-end', { ...end, close: header, selected: services.at(-1).endpoint });
    await checkNoPageOverflow(page, 320, 568);
    await checkSettingsDrawerDismissal(page, dialog, opener, end, true);
    await saveAsrEvidence(page, '15-long-results-closed', { returnedFocus: t.openSettings });
  }));

test('Cancelling discard returns to the old voice segment actions and keeps the original', async () => {
  await withPage([320, 568], 'zh-CN', async page => {
    const original = '未确认原文 · '.repeat(160) + '原文结束。';
    await page.goto(origin);
    await ready(page, 'zh');
    await page.evaluate(text => {
      const modules = [...globalThis.__r.getModules().values()];
      const exportsOf = name => modules.find(module => module.verboseName === name).publicModule.exports;
      const { Store } = exportsOf('src/storage.ts');
      const { hash, uuid } = exportsOf('src/core.ts');
      const store = new Store();
      try {
        const id = uuid();
        store.journal.reserve(store.docId, id, hash(id));
        store.db.runSync('INSERT INTO vi_confirmation VALUES (?, ?, ?, ?)', id, text, 'plain', 1);
      } finally {
        store.close();
      }
    }, original);
    await page.reload();

    const trigger = button(page, '恢复语音段');
    await trigger.click();
    const recovery = role(page, 'dialog', '恢复语音段');
    const discard = button(recovery, '取消本段');
    const content = recovery.getByTestId('sheet-content');
    const atEnd = el => el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 1;
    await content.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await content.evaluate(atEnd));
    for (const escape of [false, true]) {
      await discard.press('Enter');
      const confirmation = role(page, 'dialog', '放弃未确认段？');
      await confirmation.waitFor();
      if (escape) await page.keyboard.press('Escape');
      else await button(confirmation, '取消').click();
      await focused(discard);
      assert.ok(await content.evaluate(atEnd));
    }

    await button(recovery, '采用原文并写入').click();
    await recovery.waitFor({ state: 'hidden' });
    await page.reload();
    await page.getByText(original, { exact: true }).waitFor();
    assert.equal(await trigger.count(), 0);
  });
});

for (const [width, height] of viewports) {
  test('Voice tray setup and practice at ' + width + 'x' + height, async () => withPage([width, height], 'zh-CN', async page => {
    const t = labels.zh;
    await page.goto(origin);
    await ready(page, 'zh');
    await selectLocalDraft(page, 'zh');
    const transcript = page.getByTestId('voice-transcript');
    const gear = button(page, '打开语音设置').and(page.getByTestId('voice-settings'));
    await transcript.getByText('识别服务尚未配置', { exact: true }).waitFor();
    const gearBox = await hitBox(gear, width, height, 44);
    assert.equal(gearBox.width, gearBox.height);
    await gear.tap();
    const settings = role(page, 'dialog', t.settings);
    await role(settings, 'heading', t.microphone).waitFor();
    const help = button(settings, t.companyHelp);
    if (height < 450) await help.tap();
    await checkSettingsGeometry(page, settings, t, width, height);
    await button(settings, t.close).tap();
    await focused(gear);
    assert.deepEqual(await page.evaluate(() => window.voiceCueAttempts), []);

    const handle = page.getByTestId('gesture-handle');
    await handle.waitFor();
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await transcript.getByText('未开始录音 · 识别服务尚未配置', { exact: true }).waitFor();
    await page.waitForFunction(() => window.voiceCueAttempts.length === 1);
    await page.mouse.move(x + 60, y, { steps: 5 });
    await transcript.getByText('手势练习 · 未录音', { exact: true }).waitFor();
    await transcript.getByText('识别服务尚未配置', { exact: true }).waitFor();
    await page.getByTestId('gesture-candidate').waitFor();
    await page.waitForFunction(() => window.gestureCueAttempts.includes('near'));
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
    await page.getByTestId('gesture-candidate').waitFor({ state: 'hidden' });
    assert.equal(await settings.count(), 0, 'Returning to the starting point still counts as a drag');

    const resting = await handle.boundingBox();
    await page.touchscreen.tap(resting.x + resting.width / 2, resting.y + resting.height / 2);
    await page.waitForFunction(() => window.voiceCueAttempts.length === 2);
    assert.equal(await settings.count(), 0);
    await gear.tap();
    await role(settings, 'heading', t.service).waitFor();
    await button(settings, '更改地址').tap();
    await role(settings, 'textbox', t.address).fill(endpoint);
    await button(settings, t.apply).tap();
    await button(settings, t.close).tap();
    await transcript.getByText('识别服务未授权', { exact: true }).waitFor();
    await page.getByTestId('voice-pane').press('Enter');
    await page.waitForFunction(() => window.voiceCueAttempts.length === 3);
    assert.equal(await settings.count(), 0);
    await gear.tap();
    await role(settings, 'switch', t.authorize).tap();
    await button(settings, t.close).tap();
    await transcript.getByText('麦克风未授权', { exact: true }).waitFor();
    // Dragging, a tap, and a keyboard activation each start one refused attempt.
    assert.deepEqual(await page.evaluate(() => window.voiceCueAttempts), ['failure', 'failure', 'failure']);
    await page.getByTestId('draft-pane').getByText(t.empty, { exact: true }).waitFor();
  }));
}

test('Text model settings keep credentials and authorization independent of the ASR settings', async () =>
  withPage([390, 844], 'zh-CN', async page => {
    const t = labels.zh;
    let modelRequests = 0;
    await page.route('**/__voice_refinement/mac96', route => {
      if (route.request().method() !== 'GET') modelRequests++;
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto(origin);
    await ready(page, 'zh');
    const dialog = await openSettings(page, t);
    await applyAddress(page, dialog, t, asrSaved);
    await button(dialog, '去配置文字整理模型').click();
    const modelMode = role(dialog, 'combobox', '模型服务');
    await focused(modelMode);
    assert.equal(await modelMode.inputValue(), 'none');
    await modelMode.selectOption('mac96');
    const config = dialog.getByTestId('refinement-model-settings');
    for (const detail of ['qwen2.5:1.5b', 'chat-completions-json-edits-v1', '模型未核验，当前无法传输文字']) {
      await config.getByText(detail, { exact: true }).waitFor();
    }
    await modelMode.selectOption('custom');
    const address = role(config, 'textbox', '模型接口地址');
    const model = role(config, 'textbox', '模型 ID');
    const auth = role(config, 'combobox', '认证方式');
    const save = button(dialog, '保存整理设置');
    await address.fill('https://model.example.test:0/v1/chat/completions');
    await save.click();
    await focused(address);
    await config.getByRole('alert').getByText('请输入有效的 HTTPS 模型接口地址。').waitFor();
    await address.fill('HTTPS://MODEL.EXAMPLE.TEST:443/v1/chat/completions');
    await save.click();
    await focused(model);
    await model.fill('qwen2.5:1.5b');
    await auth.selectOption('bearer');
    assert.equal(await config.locator('input[type=password]').count(), 0);
    await modelMode.selectOption('mac96');
    await modelMode.selectOption('custom');
    assert.equal(await model.inputValue(), 'qwen2.5:1.5b');
    await save.click();
    await dialog.getByText('已保存整理设置。', { exact: true }).waitFor();
    await page.reload();
    await ready(page, 'zh');
    await openSettings(page, t);
    await checkAsrSaved(page, dialog, asrSaved, true);
    await button(dialog, '去配置文字整理模型').click();
    assert.equal(await modelMode.inputValue(), 'custom');
    assert.equal(await address.inputValue(), 'https://model.example.test/v1/chat/completions');
    assert.equal(await auth.inputValue(), 'bearer');
    await button(dialog, t.close).click();
    await focused(button(page, t.openSettings));
    await page.getByTestId('draft-pane').getByText(t.empty, { exact: true }).waitFor();
    assert.equal(modelRequests, 0);
  }));

for (const [locale, t] of Object.entries(labels)) {
  for (const [width, height] of viewports) {
    test(locale + ' system UI at ' + width + 'x' + height, async () => withPage([width, height], t.systemLocale, async (page, context) => {
      // Permission keeps the configured voice UI available. The fixture blocks capture.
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
      for (const name of [t.openSettings, t.edit, t.copy, t.full, t.more, t.showDevices]) {
        const box = await hitBox(button(toolbar, name), width, height, 44);
        assert.ok(box.x >= right - 1, 'Toolbar buttons do not overlap');
        right = box.x + box.width;
      }
      await checkNoPageOverflow(page, width, height);

      const dialog = await openSettings(page, t);
      await role(dialog, 'heading', t.microphone).waitFor();
      await role(dialog, 'heading', t.service).waitFor();
      const address = role(dialog, 'textbox', t.address);
      const apply = button(dialog, t.apply);
      const [change, debugAddress] = addressLabels[locale];
      assert.equal(await button(dialog, debugAddress).count(), 0, 'The Web editor has no debug shortcut');
      assert.equal(await button(dialog, t.clearAddress).isEnabled(), false, 'There is no address to clear');
      await button(dialog, change).click();
      await address.fill(invalidAddress);
      await apply.scrollIntoViewIfNeeded();
      await hitBox(apply, width, height, 44);
      await apply.click();
      await alert(dialog, t.invalid).waitFor();
      await focused(address);
      assert.equal(await address.getAttribute('aria-invalid'), 'true');
      const describedBy = await address.getAttribute('aria-describedby');
      const errorId = await alert(dialog, t.invalid).getAttribute('id');
      assert.ok(errorId && describedBy?.split(/\s+/).includes(errorId), 'Address references the localized error');
      await applyAddress(page, dialog, t);
      await alert(dialog, t.invalid).waitFor({ state: 'hidden' });
      await button(dialog, change).click();
      await address.fill(invalidAddress);
      await apply.click();
      await alert(dialog, t.invalid).waitFor();
      await button(dialog, t.cancel).click();
      await focused(button(dialog, change));
      assert.equal(await address.count(), 0);
      await checkAsrSaved(page, dialog, endpoint, true, t);
      await button(dialog, change).click();
      assert.equal(await address.inputValue(), endpoint);
      await address.fill('wss://unsaved.example.test/online');
      await button(dialog, t.preferences).click();
      const [feedbackLabel, guide, sound, haptics, farDouble] = feedbackLabels[locale];
      const feedback = role(dialog, 'group', feedbackLabel);
      assert.equal(await feedback.getByRole('switch').count(), 4);
      for (const [name, checked] of [[guide, true], [sound, true], [haptics, true], [farDouble, false]]) {
        assert.equal(await role(feedback, 'switch', name).isChecked(), checked);
      }
      await selected(role(dialog, 'radiogroup', t.appLanguage), t.system);
      const speech = role(dialog, 'radiogroup', t.speechLanguage);
      await selected(speech, '中文');
      await role(speech, 'radio', 'English').click();
      await button(dialog, t.voiceSettings).click();
      assert.equal(await address.count(), 0, 'Leaving the tab discards the uncommitted address');
      await alert(dialog, t.streaming).waitFor();
      const switchSpeech = button(dialog, t.switchSpeech);
      await switchSpeech.scrollIntoViewIfNeeded();
      await hitBox(switchSpeech, width, height, 44);
      await checkSettingsGeometry(page, dialog, t, width, height);
      await switchSpeech.click();
      await alert(dialog, t.streaming).waitFor({ state: 'hidden' });
      await button(dialog, t.preferences).click();
      await selected(speech, '中文');
      const preferencesTree = await dialog.ariaSnapshot();
      let refinementTree;
      if (height === 844 || height === 568) {
        await button(dialog, t.textTools).click();
        const [rawPreset, dictionary, save, saved, input, localTrial, preview, autoAdopt, remoteTrial] = refinementLabels[locale];
        const preset = dialog.getByTestId('refinement-preset').getByRole('combobox');
        assert.equal(await preset.evaluate(el => el.selectedOptions[0].label), rawPreset);
        assert.equal(await role(dialog, 'switch', autoAdopt).count(), 0);
        assert.equal(await button(dialog, remoteTrial).count(), 0);
        assert.equal(await role(dialog, 'textbox', 'HTTPS URL').count(), 0);
        await preset.selectOption({label: dictionary});
        assert.equal(await preset.inputValue(), 'dictionary');
        const contextualTrial = locale === 'zh' && width === 390;
        if (contextualTrial) {
          await button(dialog, '个人词库').click();
          await button(dialog, '新增词条').click();
          await role(dialog, 'textbox', '误识别别名（每行一个）').fill('库伯内提斯');
          await role(dialog, 'textbox', '标准写法').fill('Kubernetes');
          await button(dialog, '语境匹配').click();
          await role(dialog, 'textbox', '语境关键词（每行一个）').fill('容器');
          await button(dialog, '确认词条').click();
        }
        await button(dialog, save).click();
        await dialog.getByText(saved, { exact: true }).waitFor();
        await button(dialog, t.preferences).click();
        await button(dialog, t.textTools).click();
        assert.equal(await preset.inputValue(), 'dictionary');
        const trialText = contextualTrial ? '容器使用库伯内提斯 2 次，不修改 /tmp/sample。' : source;
        await role(dialog, 'textbox', input).fill(trialText);
        await button(dialog, localTrial).click();
        await dialog.getByText(preview, { exact: true }).waitFor();
        if (contextualTrial) {
          await dialog.getByText('容器使用Kubernetes 2 次，不修改 /tmp/sample。', { exact: true }).first().waitFor();
          assert.equal(await role(dialog, 'textbox', input).inputValue(), trialText);
        }
        refinementTree = await dialog.ariaSnapshot();
        await checkSettingsGeometry(page, dialog, t, width, height);
      }
      await button(dialog, t.close).click();

      assert.equal(await button(page, t.record).count(), 0);
      await button(toolbar, t.more).click();
      const menu = role(page, 'dialog', t.more);
      const menuButtons = [t.devices, t.settings];
      for (const name of menuButtons) await hitBox(button(menu, name), width, height, 44);
      assert.equal(await button(menu, t.record).count(), 0);
      const menuTree = await menu.ariaSnapshot();
      await focused(button(menu, t.devices));
      await page.keyboard.press('Tab');
      await focused(button(menu, t.settings));
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      await focused(button(toolbar, t.more));
      await button(toolbar, t.edit).click();
      await button(page, t.clear).click();
      const clear = role(page, 'dialog', t.clearPrompt);
      await role(clear, 'heading', t.clearPrompt).waitFor();
      await button(clear, t.cancel).click();
      await clear.waitFor({ state: 'hidden' });
      await button(toolbar, t.save).click();
      await page.getByTestId('draft-pane').getByText(t.empty, { exact: true }).waitFor();
      if (refinementTree) savePortraitEvidence(locale + '-' + width + 'x' + height + '-trees', {
        preferences: preferencesTree, refinement: refinementTree, moreActions: menuTree,
      });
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
    await button(dialog, addressLabels[locale][0]).click();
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
  withPage([390, 844], 'fr-FR', async (page, context) => {
    const { en, zh, ja } = labels;
    const panel = page.getByRole('dialog');
    const appLanguage = t => role(panel, 'radiogroup', t.appLanguage);
    const option = (t, name) => role(appLanguage(t), 'radio', name);
    async function verifySettings(t, preference) {
      await role(page, 'dialog', t.settings).waitFor();
      assert.equal(await button(panel, t.preferences).getAttribute('aria-pressed'), 'true');
      await selected(appLanguage(t), preference);
      await selected(role(panel, 'radiogroup', t.speechLanguage), 'English');
    }
    async function verifyService(t) {
      await button(panel, t.voiceSettings).click();
      await alert(panel, t.streaming).waitFor();
      assert.equal(await page.getByTestId('active-asr-address').textContent(), endpoint);
      assert.ok(await role(panel, 'switch', t.authorize).isChecked());
    }
    async function escapeToSettingsButton(t) {
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
      await focused(button(page, t.openSettings));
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
    await tabTo(panel, option(en, en.system));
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
    await verifyService(ja);
    await escapeToSettingsButton(ja);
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
    await tabTo(panel, option(ja, explicitName.ja));
    await focused(option(ja, explicitName.ja));
    await page.keyboard.press('ArrowRight');
    await verifySettings(zh, zh.system);
    await focused(option(zh, zh.system));
    await checkPageLanguage(page, 'zh');
    await escapeToSettingsButton(zh);

    await cdp.send('Emulation.setUserAgentOverride', { userAgent, acceptLanguage: 'en-US' });
    await page.evaluate(() => window.dispatchEvent(new Event('languagechange')));
    await ready(page, 'en');
    await page.reload();
    await ready(page, 'en');
    await openSettings(page, en);
    await button(panel, en.preferences).click();
    await verifySettings(en, en.system);
    await verifyService(en);
    await escapeToSettingsButton(en);
    await checkClipboard(page, en);
    await button(page, en.edit).click();
    assert.equal(await role(page, 'textbox', en.source).inputValue(), source);
  }));

test('L10N-03 WSS keeps the speech language across UI flips', async t => {
  const sample = process.env.VOICE_FIXTURE_WAV ?? resolve(__dirname, '../../prototype-preview/archive/gamejoypad-preview/sample.wav');
  assert.ok(statSync(sample, { throwIfNoEntry: false })?.isFile(), 'Missing WAV fixture at ' + sample);
  const wavBrowser = await chromium.launch({ channel: process.env.VOICE_BROWSER_CHANNEL, executablePath: process.env.VOICE_BROWSER_EXECUTABLE, args: [
    '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve(sample),
  ] });
  t.after(() => wavBrowser.close());

  for (const [lang, speechName] of [['zh', '中文'], ['en', 'English']]) {
    await t.test('speech ' + lang + ' with Chinese, English and Japanese UI', { timeout: 90_000 }, async () =>
      withPage([390, 844], labels.zh.systemLocale, async (page, context) => {
        await context.grantPermissions(['microphone'], { origin });
        const transcript = number => 'Fixture transcript ' + number;
        const partial = number => 'Live fixture ' + number;
        const streams = [];
        let stopCount = 0;
        let failRecognition = false;
        let pendingStop;
        await context.routeWebSocket(endpoint, socket => {
          const stream = { id: null, bytes: 0, stopped: false };
          streams.push(stream);
          const index = streams.length;
          const reply = (text, final) => socket.send(JSON.stringify({ mode: 'online', wav_name: stream.id,
            text_mode: 'snapshot', text, is_final: final, through_samples: stream.bytes / 2 }));
          socket.onMessage(message => {
            if (typeof message !== 'string') {
              assert.ok(stream.id && !stream.stopped && message.byteLength > 0 && message.byteLength % 2 === 0);
              const before = stream.bytes;
              stream.bytes += message.byteLength;
              // Chromium can deliver a quiet lead-in on a fresh page. Let the
              // real capture activity gate see audio before posting snapshots.
              if (before < 12_800 && stream.bytes >= 12_800) reply(partial(index), false);
              if (before < 25_600 && stream.bytes >= 25_600) reply(partial(index) + ' continued', false);
              return;
            }
            const control = JSON.parse(message);
            if (control.is_speaking === true) {
              assert.ok(!stream.id && control.wav_name && !streams.some(other => other.id === control.wav_name));
              assert.equal(control.wav_format, 'pcm');
              assert.equal(control.audio_fs, 16000);
              stream.id = control.wav_name;
            } else {
              assert.deepEqual(control, { is_speaking: false });
              assert.ok(stream.bytes > 0 && !stream.stopped);
              stream.stopped = true;
              const number = ++stopCount;
              if (pendingStop) pendingStop.resolve();
              else if (failRecognition) socket.close({ code: 1011 });
              else reply(transcript(number), true);
            }
          });
        });
        const checkPartial = async index => {
          const caption = page.getByTestId('voice-transcript-caption');
          await caption.getByText(new RegExp('^' + partial(index) + '( continued)?$')).waitFor();
          assert.equal(streams.length, index);
          assert.equal(streams.at(-1).stopped, false);
          assert.ok(streams.at(-1).bytes > 0);
        };
        await page.goto(origin);
        await ready(page, 'zh');
        await selectLocalDraft(page, 'zh');
        let current = labels.zh;
        let settings = await openSettings(page, current);
        await applyAddress(page, settings, current);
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
          await button(settings, current.voiceSettings).click();
          assert.equal(await page.getByTestId('active-asr-address').textContent(), endpoint);
          assert.ok(await role(settings, 'switch', current.authorize).isChecked());
          if (lang !== 'zh') await alert(settings, current.streaming).waitFor();
          await button(settings, current.close).click();

          const pane = page.getByTestId('voice-pane');
          const key = index % 2 === 0 ? 'Enter' : 'Space';
          await pane.press(key);
          const stop = button(page, current.stop);
          const draft = page.getByTestId('draft-pane');
          if (lang !== 'zh') {
            await page.getByTestId('voice-transcript-caption').getByText(current.streamBlocked).waitFor();
            assert.equal(await stop.count(), 0);
            assert.equal(streams.length, 0, 'Unsupported English preference must not start an ASR stream');
            assert.equal(await draft.getByText(transcript(1)).count(), 0);
            continue;
          }
          await stop.waitFor();
          await checkPartial(index + 1);
          if (index === 0) await page.getByTestId('voice-transcript-caption')
            .getByText(partial(1) + ' continued', { exact: true }).waitFor();
          assert.equal(await draft.getByText(partial(index + 1)).count(), 0);
          assert.equal(stopCount, index);
          await pane.press(key);
          await draft.getByText(transcript(index + 1)).waitFor();
          await page.waitForFunction(count => window.voiceCues.length === count, index + 1);
          assert.equal(stopCount, index + 1, 'One stop marker per recording');
        }
        if (lang !== 'zh') return;
        assert.deepEqual(await page.evaluate(() => window.voiceCueAttempts), ['success', 'success', 'success']);

        const caption = page.getByTestId('voice-transcript');
        const draft = page.getByTestId('draft-pane');
        const startHold = async () => {
          const index = streams.length + 1;
          const handle = await page.getByTestId('gesture-handle').boundingBox();
          assert.ok(handle);
          const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await checkPartial(index).catch(async error => {
            throw new Error('Expected live caption on stream ' + index + '. Found ' + await caption.innerText() +
              '. PCM bytes received: ' + (streams[index - 1]?.bytes ?? 0), { cause: error });
          });
          return {x, y};
        };
        const cancelHold = await startHold();
        await page.mouse.move(cancelHold.x, cancelHold.y - 90, { steps: 5 });
        await page.mouse.up();
        await caption.getByText('区間をキャンセルしました', { exact: true }).waitFor();
        assert.equal(stopCount, 3, 'Cancelling a live recording sends no stop marker');
        assert.deepEqual(await page.evaluate(() => window.voiceCues), ['success', 'success', 'success']);

        failRecognition = true;
        const original = await draft.textContent();
        await startHold();
        await page.mouse.up();
        await page.waitForFunction(() => window.voiceCues.length === 4);
        assert.deepEqual(await page.evaluate(() => window.voiceCues), ['success', 'success', 'success', 'failure']);
        assert.equal(await draft.textContent(), original);
        assert.equal(stopCount, 4);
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
        const {x, y} = await startHold();
        const candidate = page.getByTestId('gesture-candidate');
        for (const [dx, label] of [[45, /^H3/], [80, /^H4/], [69, /^H4/], [60, /^H3/],
          [-45, /^H2/], [0, /標準/], [-50, /^H2/]]) {
          await page.mouse.move(x + dx, y);
          await candidate.getByText(label).waitFor();
          assert.equal(stopCount, 4);
          assert.equal(streams.length, 6, 'Changing candidates keeps recording on the same socket');
        }
        await page.mouse.up();
        await draft.getByText(transcript(5), { exact: true }).waitFor();
        assert.equal(stopCount, 5);
        await button(page, current.edit).click();
        const markdown = await role(page, 'textbox', current.source).inputValue();
        assert.ok(markdown.endsWith('\n\n## ' + transcript(5) + '\n'), 'Release saved the final H2 candidate as Markdown');
        await button(page, current.save).click();
        assert.deepEqual(await page.evaluate(() => window.voiceCueAttempts), []);

        const voice = button(page, current.voice);
        for (const activate of [() => voice.press('Enter'), () => voice.press('Space'), () => voice.evaluate(el => el.click())]) {
          const number = stopCount + 1;
          const index = streams.length + 1;
          await activate();
          await button(page, current.stop).waitFor();
          await checkPartial(index);
          await activate();
          await draft.getByText(transcript(number)).waitFor();
          assert.equal(stopCount, number, 'One stop marker per keyboard or accessibility activation pair');
        }

        // The peer withholds the final so the user can cancel while it is pending.
        pendingStop = Promise.withResolvers();
        await voice.press('Enter');
        await button(page, current.stop).waitFor();
        await checkPartial(10);
        await Promise.all([pendingStop.promise, voice.press('Enter')]);
        await button(page, '区間をキャンセル').tap();
        await caption.getByText('区間をキャンセルしました', { exact: true }).waitFor();
        assert.equal(stopCount, 9);
        await page.reload();
        await ready(page, 'ja');
        assert.equal(await page.getByRole('dialog').count(), 0);
        await button(page, current.edit).click();
        const expected = [1, 2, 3].map(transcript).join(' ') + '\n\n## ' + transcript(5) + '\n' + [6, 7, 8].map(transcript).join(' ');
        assert.equal(await role(page, 'textbox', current.source).inputValue(), expected);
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
