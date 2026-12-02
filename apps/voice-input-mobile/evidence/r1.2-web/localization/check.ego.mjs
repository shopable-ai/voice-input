// Supply spaceId, origin, and outputDir through the Ego script invocation.
await (async () => {
const { default: assert } = await import('node:assert/strict');
const { mkdir, writeFile } = await import('node:fs/promises');
const task = await taskSpace(spaceId);
let page = task.page('p1');
const recordImages = Boolean(outputDir);
if (recordImages) await mkdir(outputDir, { recursive: true });
const sizes = [[320, 568], [360, 640], [390, 844], [844, 390]];
const labels = {
  'zh-Hans': { more: '更多操作', settings: '设置', close: '关闭', preferences: '偏好设置', language: '界面语言',
    edit: '编辑文稿', source: 'Markdown 源文', empty: '文稿为空', address: '识别服务地址', apply: '应用地址',
    invalid: '请填写有效的 WSS 或 HTTPS /recognize 地址。', open: '打开语音设置', format: '下一段格式',
    authorize: '授权此识别服务', start: '点击录音', stop: '停止', controlled: 'UI 测试 · 受控输入' },
  en: { more: 'More actions', settings: 'Settings', close: 'Close', preferences: 'Preferences', language: 'App language',
    edit: 'Edit draft', source: 'Markdown source', empty: 'Draft is empty', address: 'Recognition service address', apply: 'Apply address',
    invalid: 'Enter a valid WSS or HTTPS /recognize address.', open: 'Open voice settings', format: 'Next recording format',
    authorize: 'Authorize this speech recognition service', start: 'Start recording', stop: 'Stop', controlled: 'UI test · controlled input' },
  ja: { more: 'その他の操作', settings: '設定', close: '閉じる', preferences: '環境設定', language: '表示言語',
    edit: '下書きを編集', source: 'Markdown 原文', empty: '下書きは空です', address: '音声認識サービスのアドレス', apply: 'アドレスを適用',
    invalid: '有効な WSS または HTTPS /recognize アドレスを入力してください。', open: '音声設定を開く', format: '次の録音形式',
    authorize: 'この音声認識サービスを許可', start: '録音を開始', stop: '停止', controlled: 'UI テスト · テスト入力' },
};
const named = (role, name) => 'loc=role:' + role + '[name=' + JSON.stringify(name) + ']';
const button = name => named('button', name);
const group = name => '[role=radiogroup][aria-label=' + JSON.stringify(name) + ']';
const radio = (name, tag) => group(name) + ' [role=radio]:not(:first-child):has([lang=' + JSON.stringify(tag) + '])';
const click = (selector, label) => page.click(selector, { label });
const pane = '[data-testid=sheet-content]';
const results = [];
const transcript = '受控字幕 · English · 日本語\nSecond line · 第二行';
const pageLanguage = () => page.evaluate(() => document.documentElement.lang);
const languageReady = (tag) => page.waitForFunction(expected => document.documentElement.lang === expected, tag);
const ready = (tag) => page.waitForFunction(expected => document.querySelector('[data-testid=draft-pane]')?.textContent === expected,
  labels[tag].empty, { timeout: 20000 });
const hasFocus = name => page.waitForFunction(value => {
  const el = document.activeElement;
  return (el?.getAttribute('aria-label') || el?.textContent?.trim()) === value;
}, name, { timeout: 3000 });
const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const blur = () => page.evaluate(() => document.activeElement?.blur());

async function resize(width, height) {
  await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
  await frame();
}
async function capture(name) {
  if (!recordImages) return;
  await frame();
  await page.screenshot({ path: outputDir + '/' + name + '.png' });
}
async function openSettings(t, keyboard = false) {
  if (keyboard) {
    await page.press(button(t.more), 'Enter');
    const found = await page.evaluate(expected => !![...document.querySelectorAll('[role=dialog] button')]
      .find(el => el.textContent.trim() === expected), t.settings);
    assert.ok(found, 'More actions contains Settings');
    for (let i = 0; i < 6; i++) {
      const active = await page.evaluate(() => document.activeElement?.textContent.trim());
      if (active === t.settings) break;
      await page.keyboard.press('Tab');
    }
    await hasFocus(t.settings);
    await page.keyboard.press('Enter');
  } else {
    await click(button(t.open), 'Open voice settings');
  }
  await hasFocus(t.close);
}
async function selectLanguage(tag, expected) {
  let current = labels[await pageLanguage()];
  await openSettings(current, true);
  await click(button(current.preferences), 'Expand language preferences');
  await click(radio(current.language, tag), 'Select application language');
  await languageReady(expected);
  current = labels[expected];
  await page.waitForFunction(selector => {
    const selected = document.querySelector(selector);
    return selected?.getAttribute('aria-checked') === 'true' && selected === document.activeElement;
  }, radio(current.language, tag), { timeout: 3000 });
  await page.keyboard.press('Escape');
  await hasFocus(current.more);
  await page.reload({ timeout: 30000 });
  await languageReady(expected);
  await ready(expected);
}
async function geometry(width, height) {
  const measured = await page.evaluate(() => {
    const voice = document.querySelector('[data-testid=voice-pane]').getBoundingClientRect();
    const toolbar = document.querySelector('[data-testid=app-toolbar]');
    const buttonSizes = [...toolbar.querySelectorAll('button')].map(el => {
      const r = el.getBoundingClientRect();
      return [r.left, r.right, r.width, r.height];
    });
    const caption = document.querySelector('[data-testid=voice-transcript]').getBoundingClientRect();
    const microphone = document.querySelector('[data-testid=gesture-handle]').getBoundingClientRect();
    const action = document.querySelector('[data-testid=voice-pane]+button');
    const actionRight = action?.firstElementChild?.getBoundingClientRect().right;
    return { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
      voiceBottom: voice.bottom, buttonSizes, microphoneWidth: microphone.width, captionRightInset: actionRight ? caption.right - actionRight : null };
  });
  assert.deepEqual([measured.width, measured.height, measured.voiceBottom], [width, height, height]);
  assert.equal(measured.buttonSizes.length, 5);
  assert.ok(measured.buttonSizes.every(([left, right, w, h], index, sizes) => w >= 44 && h >= 44 && right <= width &&
    (index === 0 || left >= sizes[index - 1][1])));
  if (measured.captionRightInset !== null) assert.ok(measured.captionRightInset >= 8);
  if (width > height) assert.ok(measured.microphoneWidth >= 44, 'Landscape microphone graphic is at least 44 CSS px');
  return measured;
}
async function checkSettingsBox(t) {
  const measure = () => page.evaluate(({ pane, title }) => {
    const scroller = document.querySelector(pane);
    const dialog = scroller.closest('[role=dialog]');
    const close = dialog.querySelector('[aria-label=' + JSON.stringify(title) + ']');
    const { x, y, width, height } = close.getBoundingClientRect();
    return { close: [x, y, width, height], scroll: scroller.scrollTop, spill: scroller.scrollWidth - scroller.clientWidth };
  }, { pane, title: t.close });
  const initial = await measure();
  assert.ok(initial.close[2] >= 44 && initial.close[3] >= 44);
  await page.evaluate(selector => { const el = document.querySelector(selector); el.scrollTop = el.scrollHeight; }, pane);
  const scrolled = await measure();
  assert.equal(scrolled.spill, 0);
  assert.deepEqual(scrolled.close, initial.close);
  await page.evaluate(selector => { document.querySelector(selector).scrollTop = 0; }, pane);
  return scrolled;
}
async function invalidAddress(t) {
  await page.fill(named('textbox', t.address), 'http://127.0.0.1:1/recognize');
  await click(button(t.apply), 'Validate the fixture address');
  await page.waitForFunction(expected => [...document.querySelectorAll('[role=alert]')].some(el => el.textContent === expected), t.invalid);
  await hasFocus(t.address);
  assert.ok(await page.evaluate(() => document.activeElement.getAttribute('aria-invalid') === 'true'));
  await page.waitForFunction(expected => {
    const content = document.querySelector('[data-testid=sheet-content]');
    const apply = [...content.querySelectorAll('button')].find(el => el.textContent.trim() === expected);
    if (!apply) return false;
    const clip = content.getBoundingClientRect(), action = apply.getBoundingClientRect();
    return action.top >= clip.top && action.bottom < clip.bottom - 2;
  }, t.apply);
}
async function doubleNewText() {
  // Pin the 2× font and line-height throughout React Native Web layout updates.
  await page.evaluate(() => {
    const sheet = document.querySelector('#evidence-text-scale') ?? document.createElement('style');
    sheet.id = 'evidence-text-scale';
    if (!sheet.isConnected) document.head.append(sheet);
    const textNodes = [...document.querySelectorAll('body *')].filter(el => el instanceof HTMLElement &&
      !el.dataset.evidenceScaled && !el.matches('script,style') && (el.matches('input,textarea') ||
      [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())));
    for (const [el, fontSize, lineHeight] of textNodes.map(node => {
      const style = getComputedStyle(node);
      return [node, parseFloat(style.fontSize), parseFloat(style.lineHeight)];
    })) {
      const index = sheet.sheet.cssRules.length;
      el.dataset.evidenceScaled = String(index);
      const line = Number.isFinite(lineHeight) ? 'line-height:' + lineHeight * 2 + 'px!important;' : '';
      sheet.sheet.insertRule('[data-evidence-scaled="' + index + '"]{font-size:' + fontSize * 2 + 'px!important;' + line + '}', index);
    }
  });
  await frame();
}
async function checkZoomedGuide() {
  const lines = await page.evaluate(() => {
    const caption = document.querySelector('[data-testid=voice-transcript]').getBoundingClientRect();
    return [...document.querySelectorAll('[data-testid^=anchor-]')].flatMap(anchor => {
      const range = document.createRange();
      range.selectNodeContents(anchor.firstElementChild);
      return [...range.getClientRects()].map(({ left, right, top, bottom }) => ({
        label: anchor.textContent, left, right, top, bottom, captionBottom: caption.bottom,
      }));
    });
  });
  assert.equal(lines.length, 11, 'Each zoomed direction label fits on one line');
  for (const [index, line] of lines.entries()) {
    assert.ok(line.left >= 0 && line.right <= 390 && line.top >= line.captionBottom - 1 && line.bottom <= 844,
      'The zoomed direction label stays in the voice area: ' + JSON.stringify(line));
    for (const other of lines.slice(index + 1)) {
      const overlap = Math.min(line.right, other.right) - Math.max(line.left, other.left) > 1 &&
        Math.min(line.bottom, other.bottom) - Math.max(line.top, other.top) > 1;
      assert.ok(!overlap, 'Zoomed direction labels overlap: ' + line.label + ' and ' + other.label);
    }
  }
}
function installControlledInput(text) {
    window.fixtureVoiceEvents = [];
    window.__voiceInputUiTest = {
      start(update) { window.fixtureVoiceEvents.push('start'); update({ phase: 'recording', message: '录音中', text }); },
      finish(format, interrupted) { window.fixtureVoiceEvents.push([format, interrupted]); },
    };
}
async function controlledRecording(tag, t) {
  await page.press(button(t.more), 'Enter');
  await click(button(t.format), 'Choose the next format');
  await click(named('radio', 'H2'), 'Select heading level two');
  await page.keyboard.press('Escape');
  await hasFocus(t.more);
  await page.press(button(t.more), 'Enter');
  await click(button(t.start), 'Start the controlled recording');
  await page.waitForFunction(text => document.querySelector('[data-testid=voice-transcript]')?.innerText === text, transcript);
  await page.waitForFunction(text => document.body.innerText.includes(text), t.controlled);
  await hasFocus(t.stop);
  await capture(tag + '-390x844-recording');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.fixtureVoiceEvents.length === 2);
  assert.deepEqual(await page.evaluate(() => window.fixtureVoiceEvents), ['start', ['h2', false]]);
}

await page.cdp('Page.bringToFront');
await page.goto(origin, { timeout: 40000 });
await page.waitForFunction(values => values.includes(document.querySelector('[data-testid=draft-pane]')?.textContent),
  Object.values(labels).map(t => t.empty), { timeout: 20000 });
assert.ok(await page.evaluate(() => crossOriginIsolated && typeof window.__voiceInputUiTest === 'undefined'));
for (const [tag, t] of Object.entries(labels)) {
  await selectLanguage(tag, tag);
  for (const [width, height] of sizes) {
    await resize(width, height);
    const name = tag + '-' + width + 'x' + height;
    await blur();
    const main = await geometry(width, height);
    await capture(name + '-main');
    await openSettings(t);
    const settings = await checkSettingsBox(t);
    await blur();
    await capture(name + '-settings');
    if (width === 844) {
      await invalidAddress(t);
      await capture(name + '-address-error');
    }
    await page.keyboard.press('Escape');
    await hasFocus(t.open);
    if (width === 844) { await page.reload({ timeout: 30000 }); await ready(tag); }
    results.push({ tag, viewport: [width, height], main, settings });
  }
  await resize(390, 844);
  await openSettings(t);
  await click(button(t.preferences), 'Expand language preferences');
  await page.evaluate(selector => {
    document.querySelector(selector).closest('[role=radiogroup]').scrollIntoView({ block: 'start' });
  }, radio(t.language, tag));
  await blur();
  await capture(tag + '-390x844-preferences');
  await page.keyboard.press('Escape');
  await blur();
  await doubleNewText();
  await geometry(390, 844);
  await checkZoomedGuide();
  await capture(tag + '-390x844-main-200');
  await openSettings(t);
  await click(button(t.preferences), 'Expand language preferences');
  await doubleNewText();
  await checkSettingsBox(t);
  await page.evaluate(selector => {
    document.querySelector(selector).closest('[role=radiogroup]').scrollIntoView({ block: 'start' });
  }, radio(t.language, tag));
  await blur();
  await capture(tag + '-390x844-settings-200');
  await page.reload({ timeout: 30000 });
  await ready(tag);
}
// Keep ordinary setup screenshots and controlled recording data on separate origins.
const fixtureOrigin = new URL(origin);
fixtureOrigin.hostname = 'localhost';
page = (await task.pages()).find(tab => tab.label === 'p2') ?? await task.newPage();
await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
  source: '(' + installControlledInput.toString() + ')(' + JSON.stringify(transcript) + ')',
});
await page.goto(fixtureOrigin.href, { timeout: 40000 });
await resize(390, 844);
await page.waitForFunction(values => values.includes(document.querySelector('[data-testid=draft-pane]')?.textContent),
  Object.values(labels).map(t => t.empty), { timeout: 20000 });
let current = labels[await pageLanguage()];
await openSettings(current, true);
const fixtureAddress = 'wss://' + fixtureOrigin.host + '/localization-ego-fixture';
if (await page.evaluate(() => !document.querySelector('[data-testid=active-asr-address]'))) {
  await page.fill(named('textbox', current.address), fixtureAddress);
  await click(button(current.apply), 'Save isolated fixture address');
}
const authorization = named('switch', current.authorize);
if (!await page.evaluate(() => document.querySelector('input[role=switch]')?.checked === true)) {
  await click(authorization, 'Authorize controlled recording fixture');
}
await page.waitForFunction(() => document.querySelector('input[role=switch]')?.checked === true);
await page.keyboard.press('Escape');
await hasFocus(current.more);
for (const [tag, t] of Object.entries(labels)) {
  await selectLanguage(tag, tag);
  await controlledRecording(tag, t);
}
if (recordImages) await writeFile(outputDir + '/geometry.json', JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify({ space: task.spaceId, origin, combinations: results.length, recordings: 3, errors: 3, text200: 3, images: recordImages }));
})();
