'use strict';
// Run against the loopback Expo Web app with Playwright and Chrome installed.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {mkdir} = require('node:fs/promises');
const {join} = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');
const {installFixture, MODEL_ROUTE, until} = require('./fixtures/text-refinement-web.cjs');

const origin = new URL(process.env.VOICE_WEB_ORIGIN ?? 'http://127.0.0.1:8082').origin;
const service = 'wss://draft-tail.example.test/online';
const evidence = process.env.VOICE_DRAFT_TAIL_EVIDENCE;
const first = '这是用于核对文稿滚动的隔离测试。'.repeat(20) + '第一段的最后一行。';
const second = '追加文本现在也保持可见。';

test('half-screen draft follows overflow during dictation and after both stop actions', {timeout: 120000}, async () => {
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  const browser = await chromium.launch({channel: process.env.VOICE_BROWSER_CHANNEL ?? 'chrome', args: ['--mute-audio']});
  try {
    const context = await browser.newContext({viewport: {width: 390, height: 844}, locale: 'zh-CN',
      permissions: ['microphone'], serviceWorkers: 'block'});
    await context.addInitScript(installFixture, {streamUrl: '', modelRoute: MODEL_ROUTE});
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const takes = [];
    await context.routeWebSocket(service, socket => {
      let take;
      const reply = (value, final) => socket.send(JSON.stringify({mode: 'online', wav_name: take.id,
        text_mode: 'snapshot', text: value, is_final: final, through_samples: take.samples}));
      socket.onMessage(frame => {
        if (typeof frame === 'string') {
          const control = JSON.parse(frame);
          if (control.is_speaking) {
            take = {id: control.wav_name, samples: 0, updates: 0, stops: 0};
            takes.push(take);
          } else {
            take.stops++;
            reply(takes.length === 1 ? first : second, true);
          }
        } else {
          take.samples += frame.byteLength / 2;
          if (take.samples > 3200 && !take.updates) { take.updates++; reply('正在核对', false); }
          if (take.samples > 8400 && take.updates === 1) { take.updates++; reply('正在核对新一行', false); }
        }
      });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const [bundle] = await Promise.all([page.waitForResponse(response => {
      const path = new URL(response.url()).pathname;
      return path === '/index.ts.bundle' || (path.startsWith('/_expo/static/js/web/index-') && path.endsWith('.js'));
    }), page.goto(origin)]);
    const bundleSha256 = createHash('sha256').update(await bundle.body()).digest('hex');
    const button = name => page.getByRole('button', {name, exact: true});
    const draft = page.getByTestId('draft-content');
    const caption = page.getByTestId('voice-transcript-caption');
    const voice = page.getByTestId('voice-pane');
    const getScroll = marker => draft.evaluate((el, word) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let endVisible = !word;
      for (let node; (node = walker.nextNode());) {
        const end = node.textContent.indexOf(word) + word.length;
        if (!word || end < word.length) continue;
        const range = document.createRange();
        range.setStart(node, end - 1);
        range.setEnd(node, end);
        const tail = range.getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        endVisible = tail.top >= rect.top - 1 && tail.bottom <= rect.bottom + 1;
      }
      return {top: el.scrollTop, range: el.scrollHeight - el.clientHeight, endVisible};
    }, marker);
    const atEnd = async marker => {
      try { return await until(() => getScroll(marker), row => row.range > 0 && Math.abs(row.range - row.top) <= 1 && row.endVisible, 'visible draft end', 4000); }
      catch (error) { throw Error(error.message + ' · ' + JSON.stringify(await getScroll(marker))); }
    };
    const waitCaption = async value => {
      try { await until(() => caption.textContent({timeout: 1000}), text => text === value, 'live caption ' + value, 5000); }
      catch (error) { throw Error(error.message + ' · ' + JSON.stringify({caption: await caption.textContent(), takes, errors})); }
    };
    const shot = async name => { if (evidence) await page.screenshot({path: join(evidence, name + '.png')}); };
    if (evidence) await mkdir(evidence, {recursive: true});

    await draft.getByText('文稿为空').waitFor();
    assert.deepEqual(await getScroll(''), {top: 0, range: 0, endVisible: true});
    await button('本地文稿').click();
    await button('打开设置').click();
    await button('更改地址').click();
    await page.getByLabel('识别服务地址', {exact: true}).fill(service);
    await button('应用地址').click();
    await page.getByRole('switch', {name: '授权此识别服务', exact: true}).click();
    await button('关闭').click();

    const handle = await page.getByTestId('gesture-handle').boundingBox();
    assert.ok(handle);
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    try {
      await waitCaption('正在核对');
      await waitCaption('正在核对新一行');
      await draft.getByText('文稿为空').waitFor();
      assert.equal(takes[0].stops, 0);
    } finally { await page.mouse.up(); }
    await draft.getByText(first, {exact: true}).waitFor();
    await shot('first-overflow');
    const firstWrite = await atEnd('第一段的最后一行。');

    await draft.evaluate(el => { el.scrollTop = 0; });
    assert.equal((await getScroll('')).top, 0, 'Idle scrolling can reach the start');
    await voice.press('Enter');
    await waitCaption('正在核对');
    await waitCaption('正在核对新一行');
    const live = await atEnd('第一段的最后一行。');
    assert.equal(await draft.innerText(), first);
    assert.equal(takes[1].stops, 0);
    await shot('live-draft-end');
    await page.getByRole('button', {name: '停止', exact: true}).click();
    await draft.getByText(second, {exact: false}).waitFor();
    const secondWrite = await atEnd(second);
    assert.equal((await draft.innerText()).split(second).length - 1, 1);
    assert.deepEqual(takes.map(({stops, updates}) => [stops, updates]), [[1, 2], [1, 2]]);
    await shot('second-append');

    await button('全屏语音').click();
    await draft.waitFor({state: 'hidden'});
    await button('显示文稿').click();
    await atEnd(second);
    await page.reload();
    await draft.getByText(second, {exact: false}).waitFor();
    const restored = await atEnd(second);
    await shot('reopened-draft');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({bundleSha256, firstWrite, live, secondWrite, restored}));
  } finally { await browser.close(); }
});
